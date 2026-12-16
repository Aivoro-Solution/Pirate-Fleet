"""Every completed withdrawal posts payout proof to @PirateFleetPayments:
Gold amount, payout method, blockchain tx link, Enter Pirate Fleet
button, and never the player's identity. Verified by capturing the
Telegram payload instead of posting to the real channel."""

import sys
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.config.database import Base
from src.config.settings import settings
from src.models.entities import User, WalletTransaction, Withdrawal
from src.services import game_service, oxapay_payout
from src.utils.seed import seed_maps

NOW = datetime(2026, 12, 16, 12, 0, tzinfo=timezone.utc)
TON_ADDR = "UQAzlLbQPqQl2SMDfQN2zOiuTu3bSxtz5ggD9WfyF0pIU298"


@pytest.fixture()
def db_session(monkeypatch):
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    session = Session()
    seed_maps(session)
    monkeypatch.setattr(settings, "telegram_bot_token", "test-token")
    try:
        yield session
    finally:
        session.close()


@pytest.fixture()
def captured_posts(monkeypatch):
    """Only posts to @PirateFleetPayments; admin-channel notifications
    (a different chat_id) are ignored."""
    posts = []

    class FakeResponse:
        def json(self):
            return {"ok": True}

    def fake_post(url, json=None, timeout=None):
        if json and json.get("chat_id") == oxapay_payout.PAYMENTS_CHANNEL_ID:
            posts.append({"url": url, "json": json})
        return FakeResponse()

    monkeypatch.setattr(oxapay_payout.httpx, "post", fake_post)
    return posts


def _funded_user(db, telegram_id=111, username="secretcaptain"):
    game_service.init_or_get_user(db, telegram_id=telegram_id, username=username)
    game_service.deposit_usdt(
        db,
        telegram_id=telegram_id,
        network="USDT-TON",
        amount_usdt=10.0,
        now=NOW,
        tx_hash=f"seed-{telegram_id}",
    )


def test_tonconnect_withdrawal_completion_posts_proof(db_session, captured_posts):
    _funded_user(db_session)
    game_service.request_withdrawal(
        db_session,
        telegram_id=111,
        network="USDT-TON",
        address=TON_ADDR,
        amount_gold=50_000,
        now=NOW,
        via_ton_connect=True,
    )
    wd = db_session.query(Withdrawal).one()
    assert Decimal(wd.fee_usdt) == Decimal("0")

    tx_hash = "ab" * 32
    done = oxapay_payout.complete_withdrawal(db_session, wd.id, tx_hash)
    assert done.status == "COMPLETED"
    assert done.tx_hash == tx_hash

    assert len(captured_posts) == 1
    payload = captured_posts[0]["json"]
    assert payload["chat_id"] == oxapay_payout.PAYMENTS_CHANNEL_ID
    text = payload["text"]
    assert "🎉 Payout sent!" in text
    assert "Amount in coins: 50 000" in text
    assert "Payout method: USDT TON" in text
    assert f"https://tonviewer.com/transaction/{tx_hash}" in text
    assert "secretcaptain" not in text
    assert "111" not in text
    button = payload["reply_markup"]["inline_keyboard"][0][0]
    assert button["text"] == "⚓ Enter Pirate Fleet"
    assert button["url"] == "https://t.me/piratefleetx_bot"

    wallet_tx = (
        db_session.query(WalletTransaction).filter_by(tx_type="withdraw").one()
    )
    assert wallet_tx.status == "COMPLETED"
    assert wallet_tx.tx_hash == tx_hash


def test_bep20_withdrawal_completion_posts_proof(db_session, captured_posts):
    _funded_user(db_session)
    game_service.request_withdrawal(
        db_session,
        telegram_id=111,
        network="USDT-BEP20",
        address="0x" + "1" * 40,
        amount_gold=50_000,
        now=NOW,
    )
    wd = db_session.query(Withdrawal).one()
    oxapay_payout.complete_withdrawal(db_session, wd.id, "cd" * 32)
    assert len(captured_posts) == 1
    text = captured_posts[0]["json"]["text"]
    assert "Payout method: USDT BEP20" in text
    assert f"https://bscscan.com/tx/{'cd' * 32}" in text


def test_duplicate_completion_never_posts_twice(db_session, captured_posts):
    _funded_user(db_session)
    game_service.request_withdrawal(
        db_session,
        telegram_id=111,
        network="USDT-TON",
        address=TON_ADDR,
        amount_gold=50_000,
        now=NOW,
        via_ton_connect=True,
    )
    wd = db_session.query(Withdrawal).one()
    oxapay_payout.complete_withdrawal(db_session, wd.id, "ab" * 32)
    oxapay_payout.complete_withdrawal(db_session, wd.id, "ab" * 32)
    assert len(captured_posts) == 1


def test_oxapay_callback_completion_posts_proof(db_session, captured_posts):
    user = User(telegram_id=777, username="oxacaptain")
    db_session.add(user)
    db_session.flush()
    wd = Withdrawal(
        user_id=user.id,
        amount_gold=Decimal("50000"),
        amount_usdt=Decimal("1"),
        fee_usdt=Decimal("0.20"),
        net_amount_usdt=Decimal("0.80"),
        network="USDT-Polygon",
        address="0x" + "2" * 40,
        status="PENDING",
        payout_track_id="424242",
    )
    db_session.add(wd)
    db_session.commit()

    oxapay_payout.handle_payout_callback(
        db_session,
        {
            "type": "payout",
            "track_id": "424242",
            "status": "Confirmed",
            "tx_hash": "ef" * 32,
        },
    )
    db_session.refresh(wd)
    assert wd.status == "COMPLETED"
    assert len(captured_posts) == 1
    text = captured_posts[0]["json"]["text"]
    assert "Payout method: USDT Polygon" in text
    assert f"https://polygonscan.com/tx/{'ef' * 32}" in text
    assert "oxacaptain" not in text
