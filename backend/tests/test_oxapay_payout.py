"""OxaPay payout preparation tests: callback HMAC, duplicate safety,
and manual flow unaffected when no payout key is configured."""
import hashlib
import hmac
import json
import sys
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.config.database import Base
from src.config.settings import settings
from src.models.entities import User, Withdrawal
from src.services import oxapay_payout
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


def _withdrawal(db, track_id="999001"):
    user = User(telegram_id=555, username="captain")
    db.add(user)
    db.flush()
    w = Withdrawal(
        user_id=user.id,
        amount_gold=Decimal("50000"),
        amount_usdt=Decimal("1"),
        network="BEP20",
        address="0x" + "a" * 40,
        status="PENDING",
        payout_track_id=track_id,
    )
    db.add(w)
    db.commit()
    return w


def _sign(body: bytes, key: str) -> str:
    return hmac.new(key.encode(), body, hashlib.sha512).hexdigest()


def test_payout_signature_and_callback(db_session, monkeypatch):
    monkeypatch.setattr(settings, "oxapay_payout_api_key", "test-payout-key")
    # Never post to the real @PirateFleetPayments channel from a test:
    # capture the confirmation instead of sending it.
    posted = []
    monkeypatch.setattr(
        oxapay_payout,
        "post_payout_confirmation",
        lambda withdrawal: posted.append(withdrawal.id) or True,
    )
    w = _withdrawal(db_session)
    payload = {
        "track_id": "999001",
        "status": "Confirmed",
        "type": "payout",
        "tx_hash": "0xabc123",
        "amount": 1,
        "currency": "USDT",
        "network": "BSC",
    }
    body = json.dumps(payload).encode()
    assert oxapay_payout.verify_payout_signature(body, _sign(body, "test-payout-key"))
    assert not oxapay_payout.verify_payout_signature(body, _sign(body, "wrong-key"))
    assert not oxapay_payout.verify_payout_signature(body, None)

    oxapay_payout.handle_payout_callback(db_session, payload)
    db_session.refresh(w)
    assert w.status == "COMPLETED"
    assert w.tx_hash == "0xabc123"
    assert w.completed_at is not None
    assert posted == [w.id]  # exactly one (mocked) channel confirmation

    # Duplicate callback is a no-op (no error, state unchanged, no repost).
    oxapay_payout.handle_payout_callback(db_session, payload)
    db_session.refresh(w)
    assert w.status == "COMPLETED"
    assert posted == [w.id]


def test_confirming_does_not_complete(db_session, monkeypatch):
    monkeypatch.setattr(settings, "oxapay_payout_api_key", "test-payout-key")
    w = _withdrawal(db_session, track_id="999002")
    oxapay_payout.handle_payout_callback(
        db_session,
        {"track_id": "999002", "status": "Confirming", "type": "payout", "tx_hash": "0xdef"},
    )
    db_session.refresh(w)
    assert w.status == "PENDING"


def test_missing_key_keeps_manual_flow(db_session, monkeypatch):
    monkeypatch.setattr(settings, "oxapay_payout_api_key", "")
    assert settings.oxapay_auto_payout is False
    assert not oxapay_payout.payout_configured()
    assert not oxapay_payout.verify_payout_signature(b"{}", "anything")
    w = _withdrawal(db_session, track_id=None)
    with pytest.raises(RuntimeError):
        oxapay_payout.create_payout(db_session, w)
    db_session.refresh(w)
    assert w.status == "PENDING"  # manual complete-withdrawal flow untouched


def test_payout_confirmation_format():
    from decimal import Decimal
    from src.models.entities import Withdrawal as W
    w = W(user_id=1, amount_gold=Decimal("50000"), amount_usdt=Decimal("1"),
          network="USDT-TON", address="UQtest", status="COMPLETED", tx_hash="abc123")
    text = oxapay_payout.payout_confirmation_text(w)
    assert text.startswith("🎉 Payout sent!")
    assert "Amount in coins: 50 000" in text
    assert "Payout method: USDT TON" in text
    assert "https://tonviewer.com/transaction/abc123" in text
    assert oxapay_payout.format_coins(1507) == "1 507"
