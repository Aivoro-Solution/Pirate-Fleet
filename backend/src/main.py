from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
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
    ]
    with engine.begin() as conn:
        for col_name, col_def in migrations:
            if col_name not in existing_cols:
                conn.execute(text(f"ALTER TABLE users ADD COLUMN {col_name} {col_def}"))


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    _ensure_new_user_columns()
    db = SessionLocal()
    try:
        seed_maps(db)
    finally:
        db.close()
    yield


app = FastAPI(title="Pirate Fleet API", version="1.0.0", lifespan=lifespan)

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
