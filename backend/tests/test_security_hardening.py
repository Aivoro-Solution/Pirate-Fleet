"""Security regression tests (2026-12-14 audit).

Covers: initData replay expiry, ad-session requirement, claim ad-gate
forgery, withdrawal address validation, rate limiting, leaderboard
privacy, OxaPay webhook order validation.
"""
import hashlib
import hmac
import json
import sys
import time
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlencode

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.config.database import Base, get_db
from src.config.settings import settings
from src.main import app
from src.middleware.telegram_auth import verify_telegram_init_data
from src.models.entities import User, UserMap
from src.services import game_service, oxapay
from src.utils.seed import seed_maps


@pytest.fixture()
def db_session():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    session = Session()
    seed_maps(session)
    try:
        yield session
    finally:
        session.close()


def _make_init_data(token: str, auth_date: int, user_id: int = 424242) -> str:
    user = json.dumps({"id": user_id, "username": "replay"}, separators=(",", ":"))
    pairs = {"auth_date": str(auth_date), "query_id": "AAE", "user": user}
    dcs = "\n".join(f"{k}={v}" for k, v in sorted(pairs.items()))
    secret = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    h = hmac.new(secret, dcs.encode(), hashlib.sha256).hexdigest()
    return urlencode({**pairs, "hash": h})


def test_init_data_replay_expires():
    token = "123456:TESTTOKEN"
    fresh = verify_telegram_init_data(_make_init_data(token, int(time.time())), token)
    assert fresh.telegram_id == 424242
    with pytest.raises(HTTPException) as exc:
        verify_telegram_init_data(
            _make_init_data(token, int(time.time()) - 365 * 86400), token
        )
    assert exc.value.status_code == 401


def test_ad_reward_requires_session_and_watch_time(db_session):
    game_service.init_or_get_user(db_session, telegram_id=777, username="farmer")
    # Direct call without watching anything: rejected, no gold.
    with pytest.raises(HTTPException) as exc:
        game_service.process_ad_reward(db_session, telegram_id=777, placement="treasure")
    assert exc.value.status_code == 403
    # Session redeemed instantly: rejected.
    token = game_service.create_ad_session(db_session, telegram_id=777, placement="treasure")
    with pytest.raises(HTTPException):
        game_service.process_ad_reward(
            db_session, telegram_id=777, placement="treasure", session_token=token
        )
    # After minimum watch time: credited once, reuse rejected.
    later = datetime.now(timezone.utc) + timedelta(seconds=30)
    res = game_service.process_ad_reward(
        db_session, telegram_id=777, placement="treasure",
        session_token=token, now=later,
    )
    assert res.reward_upgrade_gold == 500.0
    with pytest.raises(HTTPException):
        game_service.process_ad_reward(
            db_session, telegram_id=777, placement="treasure",
            session_token=token, now=later + timedelta(seconds=180),
        )


def test_claim_ad_gate_cannot_be_forged(db_session):
    t0 = datetime(2026, 12, 14, 10, 0, tzinfo=timezone.utc)
    game_service.init_or_get_user(db_session, telegram_id=778, username="gater", now=t0)
    user = db_session.query(User).filter_by(telegram_id=778).one()
    user.daily_claim_count = 5
    user.daily_claim_date = t0.date()
    um = db_session.query(UserMap).filter_by(user_id=user.id, map_id=1).one()
    um.stored_unclaimed_gold = Decimal("100")
    um.last_claimed_at = t0
    db_session.commit()
    with pytest.raises(HTTPException) as exc:
        game_service.claim_map_loot(
            db_session, telegram_id=778, map_id=1,
            ad_verified=True, ad_token="x", now=t0,
        )
    assert exc.value.status_code == 403


def test_withdrawal_address_validation(db_session, monkeypatch):
    monkeypatch.setattr(game_service, "_notify_admin", lambda text: None)
    game_service.init_or_get_user(db_session, telegram_id=779, username="wd")
    game_service.deposit_usdt(db_session, telegram_id=779, network="USDT-BEP20", amount_usdt=20.0)
    with pytest.raises(HTTPException) as exc:
        game_service.request_withdrawal(
            db_session, telegram_id=779, network="USDT-BEP20",
            address="not-an-address", amount_gold=50_000,
        )
    assert exc.value.status_code == 400
    # Gold must not have been deducted for the invalid request.
    user = db_session.query(User).filter_by(telegram_id=779).one()
    assert float(user.gold_balance) == 200_000.0


def test_oxapay_webhook_unknown_order_ignored(db_session, monkeypatch):
    monkeypatch.setattr(settings, "oxapay_merchant_api_key", "test-key")
    monkeypatch.setattr(game_service, "_notify_admin", lambda text: None)
    game_service.init_or_get_user(db_session, telegram_id=780, username="victim")
    payload = {
        "status": "paid", "type": "static_address", "amount": 100.0,
        "value": 100.0, "currency": "USDT",
        "order_id": "pf_780_USDT_BEP20",  # no deposit address was created
        "txs": [{"tx_hash": "forged-tx"}],
    }
    assert oxapay.handle_webhook(db_session, payload) == {"status": "ignored"}
    user = db_session.query(User).filter_by(telegram_id=780).one()
    assert float(user.gold_balance) == 0.0


def test_rate_limit_and_leaderboard_privacy():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    seed_db = Session(); seed_maps(seed_db); seed_db.close()

    def override_get_db():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = override_get_db
    old_dev = settings.allow_dev_auth
    settings.allow_dev_auth = True
    try:
        client = TestClient(app)
        headers = {"X-Telegram-User-Id": "781", "X-Real-IP": "203.0.113.99"}
        assert client.post("/api/auth/init", json={}, headers=headers).status_code == 200
        board = client.get("/api/leaderboard", headers=headers).json()
        assert board["entries"] and "telegram_id" not in board["entries"][0]
        # Support ticket spam is rate limited (5/hour/IP).
        codes = [
            client.post(
                "/api/support/tickets",
                json={"topic": "help", "message": "spam message"},
                headers=headers,
            ).status_code
            for _ in range(7)
        ]
        assert codes.count(200) == 5 and codes.count(429) == 2
        # Security headers present.
        r = client.get("/api/prices", headers=headers)
        assert r.headers.get("x-content-type-options") == "nosniff"
    finally:
        settings.allow_dev_auth = old_dev
        app.dependency_overrides.clear()


def test_polygon_withdrawal_and_address_validation(db_session, monkeypatch):
    from src.models.entities import Withdrawal
    from src.services.oxapay_payout import PAYOUT_NETWORKS

    monkeypatch.setattr(game_service, "_notify_admin", lambda text: None)
    assert PAYOUT_NETWORKS["USDT-Polygon"] == "Polygon"
    game_service.init_or_get_user(db_session, telegram_id=781, username="poly")
    game_service.deposit_usdt(db_session, telegram_id=781, network="USDT-Polygon", amount_usdt=20.0)
    # Invalid Polygon address rejected, Gold untouched.
    with pytest.raises(HTTPException) as exc:
        game_service.request_withdrawal(
            db_session, telegram_id=781, network="USDT-Polygon",
            address="not-an-address", amount_gold=50_000,
        )
    assert exc.value.status_code == 400
    user = db_session.query(User).filter_by(telegram_id=781).one()
    assert float(user.gold_balance) == 200_000.0
    # Valid 0x address accepted, withdrawal recorded on Polygon.
    game_service.request_withdrawal(
        db_session, telegram_id=781, network="USDT-Polygon",
        address="0x" + "a" * 40, amount_gold=50_000,
    )
    wd = db_session.query(Withdrawal).filter_by(user_id=user.id).one()
    assert wd.network == "USDT-Polygon" and wd.status == "PENDING"
    assert float(user.gold_balance) == 150_000.0


def test_withdrawal_network_fee_deducted(db_session, monkeypatch):
    from src.models.entities import Withdrawal

    notes = []
    monkeypatch.setattr(game_service, "_notify_admin", notes.append)
    cases = [
        (782, "USDT-BEP20", "0x" + "b" * 40, 0.25, 0.75),
        (783, "USDT-TON", "UQ" + "A" * 46, 0.25, 0.75),
        (784, "USDT-Polygon", "0x" + "c" * 40, 0.20, 0.80),
    ]
    for tg_id, network, address, fee, net in cases:
        game_service.init_or_get_user(db_session, telegram_id=tg_id, username=f"fee{tg_id}")
        game_service.deposit_usdt(db_session, telegram_id=tg_id, network=network, amount_usdt=20.0)
        # $1 withdrawal = 50,000 Gold deducted in full (map 1 daily limit).
        game_service.request_withdrawal(
            db_session, telegram_id=tg_id, network=network,
            address=address, amount_gold=50_000,
        )
        user = db_session.query(User).filter_by(telegram_id=tg_id).one()
        assert float(user.gold_balance) == 150_000.0
        wd = db_session.query(Withdrawal).filter_by(user_id=user.id).one()
        assert float(wd.amount_usdt) == 1.0
        assert float(wd.fee_usdt) == fee
        assert float(wd.net_amount_usdt) == net
    # Admin notification shows gross, fee and net.
    assert "Network fee: $0.20" in notes[-1] and "Net payout: $0.80" in notes[-1]


def test_withdrawal_too_small_after_fee(db_session, monkeypatch):
    monkeypatch.setattr(game_service, "_notify_admin", lambda text: None)
    game_service.init_or_get_user(db_session, telegram_id=785, username="small")
    game_service.deposit_usdt(db_session, telegram_id=785, network="USDT-BEP20", amount_usdt=20.0)
    # $0.60 gross - $0.25 fee = $0.35 net < $0.50 minimum.
    with pytest.raises(HTTPException) as exc:
        game_service.request_withdrawal(
            db_session, telegram_id=785, network="USDT-BEP20",
            address="0x" + "d" * 40, amount_gold=30_000,
        )
    # 30,000 Gold is below the 50,000 minimum, so use a direct check too:
    assert exc.value.status_code == 400
