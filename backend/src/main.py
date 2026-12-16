import asyncio
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import inspect, text

from src.config.database import Base, SessionLocal, engine
from src.config.settings import settings
from src.routes.api import router as api_router
from src.utils.seed import seed_maps


def _ensure_new_user_columns() -> None:
    """Safely add newly introduced User columns on existing local/dev databases."""
    inspector = inspect(engine)
    if "users" not in inspector.get_table_names():
        return
    existing_cols = {col["name"] for col in inspector.get_columns("users")}
    migrations = [
        ("total_ad_count", "INTEGER NOT NULL DEFAULT 0"),
        ("daily_streak", "INTEGER NOT NULL DEFAULT 1"),
        ("daily_streak_claimed_date", "DATE"),
        ("daily_bonus_ad_count", "INTEGER NOT NULL DEFAULT 0"),
        ("daily_free_crew_ad_count", "INTEGER NOT NULL DEFAULT 0"),
        ("daily_hold_fill_ad_count", "INTEGER NOT NULL DEFAULT 0"),
        ("hold_fill_progress", "INTEGER NOT NULL DEFAULT 0"),
        ("hold_fill_last_ad_at", "TIMESTAMP WITH TIME ZONE"),
        ("daily_extra_treasure_ad_count", "INTEGER NOT NULL DEFAULT 0"),
        ("unlock_discount_map_id", "INTEGER"),
        ("unlock_discount_expires_at", "TIMESTAMP WITH TIME ZONE"),
        ("first_name", "VARCHAR(128)"),
        ("last_name", "VARCHAR(128)"),
    ]
    with engine.begin() as conn:
        for col_name, col_def in migrations:
            if col_name not in existing_cols:
                conn.execute(text(f"ALTER TABLE users ADD COLUMN {col_name} {col_def}"))
        if "withdrawals" in inspector.get_table_names():
            withdrawal_cols = {c["name"] for c in inspector.get_columns("withdrawals")}
            if "payout_track_id" not in withdrawal_cols:
                conn.execute(
                    text("ALTER TABLE withdrawals ADD COLUMN payout_track_id VARCHAR(64)")
                )
            for col_name in ("fee_usdt", "net_amount_usdt"):
                if col_name not in withdrawal_cols:
                    conn.execute(
                        text(f"ALTER TABLE withdrawals ADD COLUMN {col_name} NUMERIC(12, 6)")
                    )
            if "rejected_at" not in withdrawal_cols:
                conn.execute(
                    text("ALTER TABLE withdrawals ADD COLUMN rejected_at TIMESTAMP WITH TIME ZONE")
                )
            if "reject_reason" not in withdrawal_cols:
                conn.execute(
                    text("ALTER TABLE withdrawals ADD COLUMN reject_reason VARCHAR(256)")
                )
        if "wallet_transactions" in inspector.get_table_names():
            wallet_cols = {c["name"] for c in inspector.get_columns("wallet_transactions")}
            if "withdrawal_id" not in wallet_cols:
                conn.execute(
                    text(
                        "ALTER TABLE wallet_transactions ADD COLUMN withdrawal_id INTEGER "
                        "REFERENCES withdrawals(id)"
                    )
                )
            # Widen USDT amount columns to 6 decimals so tiny withdrawals
            # are stored exactly instead of rounding to zero.
            if engine.dialect.name == "postgresql":
                for col_name in ("amount_usdt", "fee_usdt", "net_amount_usdt"):
                    conn.execute(
                        text(
                            f"ALTER TABLE withdrawals ALTER COLUMN {col_name} "
                            "TYPE NUMERIC(12, 6)"
                        )
                    )
        if "crew_contracts" in inspector.get_table_names():
            contract_cols = {c["name"] for c in inspector.get_columns("crew_contracts")}
            if "kind" not in contract_cols:
                conn.execute(
                    text("ALTER TABLE crew_contracts ADD COLUMN kind VARCHAR(24) NOT NULL DEFAULT 'hire'")
                )


NAME_FLAG_CHECK_INTERVAL_SECONDS = 6 * 60 * 60


def _run_name_flag_check() -> None:
    from src.services.game_service import enforce_name_flag_quest

    db = SessionLocal()
    try:
        enforce_name_flag_quest(db)
    except Exception:
        db.rollback()
    finally:
        db.close()


async def _name_flag_check_loop() -> None:
    """Every 6 hours, verify Fly the Pirate Flag claimants still carry
    @PirateFleetX_bot in their Telegram name."""
    await asyncio.sleep(60)
    while True:
        await asyncio.to_thread(_run_name_flag_check)
        await asyncio.sleep(NAME_FLAG_CHECK_INTERVAL_SECONDS)


def _run_ton_payout_reconcile() -> None:
    from src.services.ton_payout import reconcile_claimed_payouts

    db = SessionLocal()
    try:
        reconcile_claimed_payouts(db)
    except Exception:
        db.rollback()
    finally:
        db.close()


async def _ton_payout_reconcile_loop() -> None:
    """Every minute, finish any auto payout whose transfer landed on
    chain but whose confirmation was interrupted (crash/restart)."""
    await asyncio.sleep(30)
    while True:
        await asyncio.to_thread(_run_ton_payout_reconcile)
        await asyncio.sleep(60)


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    _ensure_new_user_columns()
    db = SessionLocal()
    try:
        seed_maps(db)
    finally:
        db.close()
    task = asyncio.create_task(_name_flag_check_loop())
    payout_task = asyncio.create_task(_ton_payout_reconcile_loop())
    try:
        yield
    finally:
        task.cancel()
        payout_task.cancel()


app = FastAPI(
    title="Pirate Fleet API",
    version="1.0.0",
    lifespan=lifespan,
    # API docs only in dev; production exposes no schema to probe.
    docs_url="/docs" if settings.allow_dev_auth else None,
    redoc_url=None,
    openapi_url="/openapi.json" if settings.allow_dev_auth else None,
)


# --- Rate limiting (in-memory, per client IP + route bucket) ---
# Stops scripted farming/spam bursts; normal play is far below these caps.
_RATE_LIMITS: list[tuple[str, int, int]] = [
    # (path prefix, max requests, window seconds)
    ("/api/support/tickets", 5, 3600),
    ("/api/wallet/withdraw", 10, 3600),
    ("/api/wallet/deposit/address", 30, 3600),
    ("/api/wallet/tonconnect/", 60, 3600),
    ("/api/ads/", 60, 3600),
    ("/api/auth/init", 60, 60),
    ("/api/oxapay/webhook", 300, 60),
    ("/api/telegram/webhook", 300, 60),
    ("/api/", 600, 60),
]
_rate_buckets: dict[str, deque] = defaultdict(deque)


@app.middleware("http")
async def rate_limit_and_security_headers(request: Request, call_next):
    path = request.url.path
    client_ip = (
        request.headers.get("x-real-ip")
        or (request.client.host if request.client else "unknown")
    )
    now = time.monotonic()
    for prefix, limit, window in _RATE_LIMITS:
        if path.startswith(prefix):
            key = f"{prefix}|{client_ip}"
            bucket = _rate_buckets[key]
            while bucket and bucket[0] <= now - window:
                bucket.popleft()
            if len(bucket) >= limit:
                return JSONResponse(
                    status_code=429,
                    content={"detail": "Too many requests, please slow down."},
                )
            bucket.append(now)
            break
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    if path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
