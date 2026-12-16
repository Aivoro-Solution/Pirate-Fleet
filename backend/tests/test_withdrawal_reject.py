import sys
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.config.database import Base
from src.models.entities import User, WalletTransaction, Withdrawal
from src.services import game_service, oxapay_payout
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


def _pending_withdrawal(db, telegram_id=555, gold="50000", track_id=None):
    game_service.init_or_get_user(db, telegram_id=telegram_id, username="p")
    user = db.query(User).filter_by(telegram_id=telegram_id).one()
    user.gold_balance = Decimal("100000")
    withdrawal = Withdrawal(
        user_id=user.id, amount_gold=Decimal(gold), amount_usdt=Decimal("1"),
        fee_usdt=Decimal("0.25"), net_amount_usdt=Decimal("0.75"),
        network="USDT-TON", address="UQ" + "A" * 46, status="PENDING",
        payout_track_id=track_id,
    )
    db.add(withdrawal)
    db.flush()
    db.add(WalletTransaction(
        user_id=user.id, withdrawal_id=withdrawal.id, tx_type="withdraw",
        network="USDT-TON", amount_usdt=Decimal("1"), amount_gold=Decimal(gold),
        status="PENDING",
    ))
    # Gold was deducted when the request was made.
    user.gold_balance = Decimal("100000") - Decimal(gold)
    db.commit()
    return user, withdrawal


def test_reject_refunds_gold_and_marks_rejected(db_session, monkeypatch):
    notified = []
    monkeypatch.setattr(
        oxapay_payout, "notify_user_withdrawal_rejected",
        lambda tid, wd: notified.append((tid, wd.id)) or True,
    )
    user, withdrawal = _pending_withdrawal(db_session)
    assert user.gold_balance == Decimal("50000")

    done = oxapay_payout.reject_withdrawal(db_session, withdrawal.id, reason="Wrong address")
    assert done.status == "REJECTED"
    assert done.reject_reason == "Wrong address"
    assert done.rejected_at is not None
    db_session.refresh(user)
    assert user.gold_balance == Decimal("100000")  # full refund
    tx = db_session.query(WalletTransaction).filter_by(withdrawal_id=withdrawal.id).one()
    assert tx.status == "REJECTED"
    assert notified == [(555, withdrawal.id)]

    hist = game_service.get_wallet_history(db_session, telegram_id=555)
    assert hist.withdrawals[0].status == "Rejected"
    assert hist.withdrawals[0].reject_reason == "Wrong address"
    assert hist.withdrawals[0].rejected_at is not None


def test_double_reject_never_refunds_twice(db_session):
    user, withdrawal = _pending_withdrawal(db_session)
    oxapay_payout.reject_withdrawal(db_session, withdrawal.id, notify=False)
    again = oxapay_payout.reject_withdrawal(db_session, withdrawal.id, notify=False)
    assert again.status == "REJECTED"
    db_session.refresh(user)
    assert user.gold_balance == Decimal("100000")


def test_rejected_withdrawal_cannot_complete(db_session, monkeypatch):
    posted = []
    monkeypatch.setattr(
        oxapay_payout, "post_payout_confirmation", lambda wd: posted.append(wd.id) or True
    )
    user, withdrawal = _pending_withdrawal(db_session)
    oxapay_payout.reject_withdrawal(db_session, withdrawal.id, notify=False)
    result = oxapay_payout.complete_withdrawal(db_session, withdrawal.id, "txhash123")
    assert result.status == "REJECTED"
    assert result.tx_hash is None
    assert posted == []
    db_session.refresh(user)
    assert user.gold_balance == Decimal("100000")


def test_completed_withdrawal_cannot_be_rejected(db_session, monkeypatch):
    monkeypatch.setattr(oxapay_payout, "post_payout_confirmation", lambda wd: True)
    user, withdrawal = _pending_withdrawal(db_session)
    oxapay_payout.complete_withdrawal(db_session, withdrawal.id, "txhash123")
    with pytest.raises(ValueError, match="COMPLETED"):
        oxapay_payout.reject_withdrawal(db_session, withdrawal.id, notify=False)
    db_session.refresh(user)
    assert user.gold_balance == Decimal("50000")  # no refund after payout


def test_reject_refused_while_payout_in_flight(db_session):
    user, withdrawal = _pending_withdrawal(db_session, track_id="TONAUTO-1")
    with pytest.raises(ValueError, match="in flight"):
        oxapay_payout.reject_withdrawal(db_session, withdrawal.id, notify=False)
    db_session.refresh(withdrawal)
    db_session.refresh(user)
    assert withdrawal.status == "PENDING"
    assert user.gold_balance == Decimal("50000")


def test_reject_missing_withdrawal_returns_none(db_session):
    assert oxapay_payout.reject_withdrawal(db_session, 9999, notify=False) is None
