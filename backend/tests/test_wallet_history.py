import sys
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.config.database import Base
from src.models.entities import User, WalletTransaction, Withdrawal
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
    assert hist.deposits[0].status == "Credited"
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
