import sys
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.config.database import Base
from src.models.entities import User, Withdrawal
from src.services import game_service
from src.services.economy import OWNER_TELEGRAM_ID
from src.utils.seed import seed_maps

BEP20_ADDR = "0x" + "2" * 40
TON_ADDR = "UQAzlLbQPqQl2SMDfQN2zOiuTu3bSxtz5ggD9WfyF0pIU298"


@pytest.fixture()
def db_session(monkeypatch):
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    session = Session()
    seed_maps(session)
    monkeypatch.setattr(game_service, "_notify_admin", lambda text: None)
    try:
        yield session
    finally:
        session.close()


def _give_gold(db, telegram_id, gold):
    user = db.query(User).filter(User.telegram_id == telegram_id).one()
    user.gold_balance = gold
    db.commit()


def test_owner_state_flag_but_standard_gates(db_session):
    state = game_service.init_or_get_user(
        db_session, telegram_id=OWNER_TELEGRAM_ID, username="owner"
    )
    # The flag still identifies the admin account...
    assert state.is_owner is True
    # ...but every gate value matches a regular player's.
    assert state.min_deposit_usdt == 1.0
    assert state.min_withdraw_gold == 50_000
    assert state.min_deposit_for_withdraw_usdt == 10
    assert state.withdraw_cooldown_remaining_seconds == 0

    other = game_service.init_or_get_user(db_session, telegram_id=424242, username="player")
    assert other.is_owner is False
    assert other.min_deposit_usdt == 1.0
    assert other.min_withdraw_gold == 50_000
    assert other.min_deposit_for_withdraw_usdt == 10


def test_owner_small_deposit_rejected_like_player(db_session):
    game_service.init_or_get_user(db_session, telegram_id=OWNER_TELEGRAM_ID, username="owner")
    with pytest.raises(HTTPException) as exc:
        game_service.deposit_usdt(
            db_session, telegram_id=OWNER_TELEGRAM_ID, network="USDT-TON", amount_usdt=0.25
        )
    assert exc.value.status_code == 400
    assert "Minimum deposit" in str(exc.value.detail)

    game_service.init_or_get_user(db_session, telegram_id=424242, username="player")
    with pytest.raises(HTTPException) as exc:
        game_service.deposit_usdt(
            db_session, telegram_id=424242, network="USDT-TON", amount_usdt=0.25
        )
    assert exc.value.status_code == 400


def test_owner_withdrawal_gates_apply(db_session):
    game_service.init_or_get_user(db_session, telegram_id=OWNER_TELEGRAM_ID, username="owner")
    _give_gold(db_session, OWNER_TELEGRAM_ID, 500_000)

    # $10 deposit gate applies to the owner too.
    with pytest.raises(HTTPException) as exc:
        game_service.request_withdrawal(
            db_session,
            telegram_id=OWNER_TELEGRAM_ID,
            network="USDT-TON",
            address=TON_ADDR,
            amount_gold=50_000,
            via_ton_connect=True,
        )
    assert exc.value.detail["code"] == "DEPOSIT_REQUIRED"

    game_service.deposit_usdt(
        db_session, telegram_id=OWNER_TELEGRAM_ID, network="USDT-TON", amount_usdt=10
    )
    # 50,000 Gold minimum applies.
    with pytest.raises(HTTPException) as exc:
        game_service.request_withdrawal(
            db_session,
            telegram_id=OWNER_TELEGRAM_ID,
            network="USDT-TON",
            address=TON_ADDR,
            amount_gold=10_000,
            via_ton_connect=True,
        )
    assert "Minimum withdrawal" in str(exc.value.detail)

    # Daily harbor limit ($1 on Small Harbor) applies.
    with pytest.raises(HTTPException) as exc:
        game_service.request_withdrawal(
            db_session,
            telegram_id=OWNER_TELEGRAM_ID,
            network="USDT-TON",
            address=TON_ADDR,
            amount_gold=100_000,
            via_ton_connect=True,
        )
    assert "daily withdrawal limit" in str(exc.value.detail)

    # A valid withdrawal works, then the 24h cooldown applies.
    game_service.request_withdrawal(
        db_session,
        telegram_id=OWNER_TELEGRAM_ID,
        network="USDT-TON",
        address=TON_ADDR,
        amount_gold=50_000,
        via_ton_connect=True,
    )
    with pytest.raises(HTTPException) as exc:
        game_service.request_withdrawal(
            db_session,
            telegram_id=OWNER_TELEGRAM_ID,
            network="USDT-TON",
            address=TON_ADDR,
            amount_gold=50_000,
            via_ton_connect=True,
        )
    assert exc.value.detail["code"] == "WITHDRAW_COOLDOWN"


def test_owner_pays_network_fee_except_ton_connect(db_session):
    game_service.init_or_get_user(db_session, telegram_id=OWNER_TELEGRAM_ID, username="owner")
    game_service.deposit_usdt(
        db_session, telegram_id=OWNER_TELEGRAM_ID, network="USDT-BEP20", amount_usdt=10
    )

    # Plain BEP20 path: the owner pays the same $0.25 fee as a player.
    game_service.request_withdrawal(
        db_session,
        telegram_id=OWNER_TELEGRAM_ID,
        network="USDT-BEP20",
        address=BEP20_ADDR,
        amount_gold=50_000,
    )
    row = db_session.query(Withdrawal).one()
    assert Decimal(row.fee_usdt) == Decimal("0.25")
    assert Decimal(row.net_amount_usdt) == Decimal("0.75")


def test_owner_ton_connect_withdrawal_still_fee_free(db_session):
    game_service.init_or_get_user(db_session, telegram_id=OWNER_TELEGRAM_ID, username="owner")
    game_service.deposit_usdt(
        db_session, telegram_id=OWNER_TELEGRAM_ID, network="USDT-TON", amount_usdt=10
    )

    # Connected-wallet TON payouts are fee-free for every player,
    # including the owner.
    game_service.request_withdrawal(
        db_session,
        telegram_id=OWNER_TELEGRAM_ID,
        network="USDT-TON",
        address=TON_ADDR,
        amount_gold=50_000,
        via_ton_connect=True,
    )
    row = db_session.query(Withdrawal).one()
    assert Decimal(row.fee_usdt) == 0
    assert Decimal(row.net_amount_usdt) == Decimal("1")


def test_player_fee_and_net_minimum_still_apply(db_session):
    game_service.init_or_get_user(db_session, telegram_id=424242, username="player")
    _give_gold(db_session, 424242, 500_000)
    game_service.deposit_usdt(
        db_session, telegram_id=424242, network="USDT-BEP20", amount_usdt=10
    )

    # $1 on BEP20: $0.25 fee leaves $0.75, at or above the $0.50 net floor.
    game_service.request_withdrawal(
        db_session,
        telegram_id=424242,
        network="USDT-BEP20",
        address=BEP20_ADDR,
        amount_gold=50_000,
    )
    row = db_session.query(Withdrawal).one()
    assert Decimal(row.fee_usdt) == Decimal("0.25")
    assert Decimal(row.net_amount_usdt) == Decimal("0.75")


def test_owner_still_needs_balance_and_valid_address(db_session):
    game_service.init_or_get_user(db_session, telegram_id=OWNER_TELEGRAM_ID, username="owner")
    game_service.deposit_usdt(
        db_session, telegram_id=OWNER_TELEGRAM_ID, network="USDT-TON", amount_usdt=10
    )
    _give_gold(db_session, OWNER_TELEGRAM_ID, 40_000)

    with pytest.raises(HTTPException) as exc:
        game_service.request_withdrawal(
            db_session,
            telegram_id=OWNER_TELEGRAM_ID,
            network="USDT-TON",
            address=TON_ADDR,
            amount_gold=50_000,
            via_ton_connect=True,
        )
    assert "Insufficient" in str(exc.value.detail)

    with pytest.raises(HTTPException) as exc:
        game_service.request_withdrawal(
            db_session,
            telegram_id=OWNER_TELEGRAM_ID,
            network="USDT-BEP20",
            address="not-an-address",
            amount_gold=50_000,
        )
    assert "Invalid BEP20 address" in str(exc.value.detail)


def test_player_gates_still_apply(db_session):
    game_service.init_or_get_user(db_session, telegram_id=424242, username="player")
    _give_gold(db_session, 424242, 500_000)

    # $10 deposit gate.
    with pytest.raises(HTTPException) as exc:
        game_service.request_withdrawal(
            db_session,
            telegram_id=424242,
            network="USDT-BEP20",
            address=BEP20_ADDR,
            amount_gold=50_000,
        )
    assert exc.value.detail["code"] == "DEPOSIT_REQUIRED"

    game_service.deposit_usdt(
        db_session, telegram_id=424242, network="USDT-BEP20", amount_usdt=10
    )
    # 50,000 Gold minimum.
    with pytest.raises(HTTPException) as exc:
        game_service.request_withdrawal(
            db_session,
            telegram_id=424242,
            network="USDT-BEP20",
            address=BEP20_ADDR,
            amount_gold=10_000,
        )
    assert "Minimum withdrawal" in str(exc.value.detail)

    # Daily harbor limit ($1 on Small Harbor).
    with pytest.raises(HTTPException) as exc:
        game_service.request_withdrawal(
            db_session,
            telegram_id=424242,
            network="USDT-BEP20",
            address=BEP20_ADDR,
            amount_gold=100_000,
        )
    assert "daily withdrawal limit" in str(exc.value.detail)

    # First withdrawal works, second hits the 24h cooldown.
    game_service.request_withdrawal(
        db_session,
        telegram_id=424242,
        network="USDT-BEP20",
        address=BEP20_ADDR,
        amount_gold=50_000,
    )
    with pytest.raises(HTTPException) as exc:
        game_service.request_withdrawal(
            db_session,
            telegram_id=424242,
            network="USDT-BEP20",
            address=BEP20_ADDR,
            amount_gold=50_000,
        )
    assert exc.value.detail["code"] == "WITHDRAW_COOLDOWN"
