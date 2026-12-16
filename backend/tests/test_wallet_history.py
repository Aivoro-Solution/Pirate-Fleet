import sys
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.config.database import Base
from src.models.entities import TonDepositIntent, User, WalletTransaction, Withdrawal
from src.services import game_service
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


def test_wallet_history_only_own_entries_latest_first(db_session):
    game_service.init_or_get_user(db_session, telegram_id=111, username="a")
    game_service.init_or_get_user(db_session, telegram_id=222, username="b")
    u1 = db_session.query(User).filter_by(telegram_id=111).one()
    u2 = db_session.query(User).filter_by(telegram_id=222).one()
    for i in range(3):
        db_session.add(WalletTransaction(
            user_id=u1.id, tx_type="deposit", network="DOGE-Dogecoin",
            amount_usdt=Decimal("2"), amount_gold=Decimal("20000"),
            status="Confirmed", tx_hash=f"dep{i}",
        ))
    db_session.add(WalletTransaction(
        user_id=u2.id, tx_type="deposit", network="USDT-BEP20",
        amount_usdt=Decimal("9"), amount_gold=Decimal("90000"),
        status="Confirmed", tx_hash="other",
    ))
    db_session.add(Withdrawal(
        user_id=u1.id, amount_gold=Decimal("50000"), amount_usdt=Decimal("1"),
        fee_usdt=Decimal("0.20"), net_amount_usdt=Decimal("0.80"),
        network="USDT-Polygon", address="0x" + "1" * 40, status="PENDING",
    ))
    db_session.commit()

    hist = game_service.get_wallet_history(db_session, telegram_id=111)
    assert len(hist.deposits) == 3
    assert hist.deposits[0].currency == "DOGE"
    assert hist.deposits[0].network == "Dogecoin"
    assert hist.deposits[0].status == "Completed"
    assert hist.deposits[0].gold_credited == 20000
    assert len(hist.withdrawals) == 1
    assert hist.withdrawals[0].network == "Polygon"
    assert hist.withdrawals[0].fee_usd == 0.20
    assert hist.withdrawals[0].net_received_usd == 0.80
    assert hist.withdrawals[0].status == "Pending"


def test_wallet_history_empty(db_session):
    game_service.init_or_get_user(db_session, telegram_id=333, username="c")
    hist = game_service.get_wallet_history(db_session, telegram_id=333)
    assert hist.deposits == []
    assert hist.withdrawals == []


def test_wallet_history_ton_intent_statuses(db_session):
    game_service.init_or_get_user(db_session, telegram_id=444, username="d")
    user = db_session.query(User).filter_by(telegram_id=444).one()
    now = datetime.now(timezone.utc)
    # Fresh intent: still verifiable -> Pending.
    db_session.add(TonDepositIntent(
        user_id=user.id, sender_address="0:AA", amount_usdt=Decimal("2"),
        status="PENDING", created_at=now, expires_at=now + timedelta(minutes=30),
    ))
    # Long-expired intent: no transfer landed -> Rejected (lazily expired).
    db_session.add(TonDepositIntent(
        user_id=user.id, sender_address="0:BB", amount_usdt=Decimal("3"),
        status="PENDING",
        created_at=now - timedelta(hours=2), expires_at=now - timedelta(hours=1),
    ))
    # Confirmed intent already credited: shown once, via the wallet tx.
    db_session.add(WalletTransaction(
        user_id=user.id, tx_type="deposit", network="USDT-TON",
        amount_usdt=Decimal("1"), amount_gold=Decimal("10000"),
        status="Confirmed", tx_hash="tonhash1", created_at=now,
    ))
    db_session.add(TonDepositIntent(
        user_id=user.id, sender_address="0:CC", amount_usdt=Decimal("1"),
        status="CONFIRMED", tx_hash="tonhash1",
        created_at=now, expires_at=now + timedelta(minutes=30),
    ))
    db_session.commit()

    hist = game_service.get_wallet_history(db_session, telegram_id=444)
    statuses = sorted((d.amount_usd, d.status) for d in hist.deposits)
    assert statuses == [(1.0, "Completed"), (2.0, "Pending"), (3.0, "Rejected")]
    pending = next(d for d in hist.deposits if d.status == "Pending")
    assert pending.gold_credited == 0
    assert pending.status_detail
    rejected = next(d for d in hist.deposits if d.status == "Rejected")
    assert rejected.gold_credited == 0
    expired = db_session.query(TonDepositIntent).filter_by(sender_address="0:BB").one()
    assert expired.status == "EXPIRED"
