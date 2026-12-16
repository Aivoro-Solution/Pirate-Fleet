import base64
import sys
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.config.database import Base
from src.config.settings import settings
from src.models.entities import TonDepositIntent, User, WalletTransaction, Withdrawal
from src.services import game_service, tonconnect
from src.utils.seed import seed_maps

NOW = datetime(2026, 12, 16, 12, 0, tzinfo=timezone.utc)
SENDER_RAW = "0:" + "A" * 64
SENDER_FRIENDLY = tonconnect.friendly_ton_address(SENDER_RAW, bounceable=False)
OTHER_RAW = "0:" + "B" * 64


@pytest.fixture()
def db_session(monkeypatch):
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    session = Session()
    seed_maps(session)
    monkeypatch.setattr(
        tonconnect, "fetch_jetton_wallet", lambda addr: "EQsenderJettonWallet"
    )
    try:
        yield session
    finally:
        session.close()


def _transfer(
    *,
    source=SENDER_RAW,
    destination=None,
    master=None,
    amount_nano=1_000_000,
    tx_now=None,
    tx_hash_b64=None,
    aborted=False,
):
    return {
        "source": source,
        "destination": destination or tonconnect.owner_raw_address(),
        "jetton_master": master or tonconnect.usdt_master_raw(),
        "amount": str(amount_nano),
        "transaction_hash": tx_hash_b64 or base64.b64encode(b"\x01" * 32).decode(),
        "transaction_now": tx_now if tx_now is not None else int(NOW.timestamp()) + 60,
        "transaction_aborted": aborted,
    }


def _intent(db, monkeypatch, transfers, amount=1.0):
    game_service.init_or_get_user(db, telegram_id=111, username="a")
    resp = tonconnect.create_deposit_intent(
        db, telegram_id=111, sender_address=SENDER_FRIENDLY, amount_usdt=amount, now=NOW
    )
    monkeypatch.setattr(
        tonconnect, "fetch_incoming_usdt_transfers", lambda start: transfers
    )
    return resp


def _gold(db, telegram_id=111):
    user = db.query(User).filter_by(telegram_id=telegram_id).one()
    return Decimal(user.gold_balance)


def test_address_normalize_roundtrip():
    assert tonconnect.normalize_ton_address(SENDER_FRIENDLY) == SENDER_RAW
    assert tonconnect.normalize_ton_address(SENDER_RAW.lower()) == SENDER_RAW
    assert tonconnect.normalize_ton_address(settings.ton_owner_address) == (
        "0:3394B6D03EA425D923037D0376CCE8AE4EEDDB4B1B73E60803F567F2174A4853"
    )
    assert tonconnect.normalize_ton_address("not-an-address") is None


def test_tonconnect_deposit_credits_full_gold_no_fee(db_session, monkeypatch):
    resp = _intent(db_session, monkeypatch, [_transfer()])
    assert resp.owner_address == settings.ton_owner_address
    state = tonconnect.verify_deposit_intent(
        db_session, telegram_id=111, intent_id=resp.intent_id, now=NOW + timedelta(minutes=2)
    )
    assert _gold(db_session) == Decimal("10000")  # 1 USDT = full 10,000 Gold
    assert state.gold_balance == 10000
    tx = db_session.query(WalletTransaction).filter_by(tx_type="deposit").one()
    assert tx.network == "USDT-TON"
    assert Decimal(tx.amount_usdt) == Decimal("1")


def test_tonconnect_verify_is_idempotent_no_double_credit(db_session, monkeypatch):
    resp = _intent(db_session, monkeypatch, [_transfer()])
    tonconnect.verify_deposit_intent(
        db_session, telegram_id=111, intent_id=resp.intent_id, now=NOW + timedelta(minutes=2)
    )
    tonconnect.verify_deposit_intent(
        db_session, telegram_id=111, intent_id=resp.intent_id, now=NOW + timedelta(minutes=3)
    )
    assert _gold(db_session) == Decimal("10000")
    assert db_session.query(WalletTransaction).filter_by(tx_type="deposit").count() == 1


def test_tonconnect_rejects_wrong_sender(db_session, monkeypatch):
    resp = _intent(db_session, monkeypatch, [_transfer(source=OTHER_RAW)])
    with pytest.raises(HTTPException) as exc:
        tonconnect.verify_deposit_intent(
            db_session, telegram_id=111, intent_id=resp.intent_id, now=NOW + timedelta(minutes=2)
        )
    assert exc.value.status_code == 404
    assert _gold(db_session) == 0


def test_tonconnect_rejects_wrong_recipient_and_master(db_session, monkeypatch):
    resp = _intent(
        db_session,
        monkeypatch,
        [
            _transfer(destination=OTHER_RAW),
            _transfer(master=OTHER_RAW, tx_hash_b64=base64.b64encode(b"\x02" * 32).decode()),
        ],
    )
    with pytest.raises(HTTPException) as exc:
        tonconnect.verify_deposit_intent(
            db_session, telegram_id=111, intent_id=resp.intent_id, now=NOW + timedelta(minutes=2)
        )
    assert exc.value.status_code == 404
    assert _gold(db_session) == 0


def test_tonconnect_rejects_old_and_amount_mismatch(db_session, monkeypatch):
    old_tx = _transfer(tx_now=int(NOW.timestamp()) - 3600)
    wrong_amount = _transfer(
        amount_nano=2_000_000, tx_hash_b64=base64.b64encode(b"\x03" * 32).decode()
    )
    resp = _intent(db_session, monkeypatch, [old_tx, wrong_amount])
    with pytest.raises(HTTPException) as exc:
        tonconnect.verify_deposit_intent(
            db_session, telegram_id=111, intent_id=resp.intent_id, now=NOW + timedelta(minutes=2)
        )
    assert exc.value.status_code == 404
    assert _gold(db_session) == 0


def test_tonconnect_rejects_tx_credited_to_another_user(db_session, monkeypatch):
    game_service.init_or_get_user(db_session, telegram_id=222, username="b")
    game_service.deposit_usdt(
        db_session,
        telegram_id=222,
        network="USDT-TON",
        amount_usdt=1.0,
        now=NOW,
        tx_hash="01" * 32,
    )
    resp = _intent(db_session, monkeypatch, [_transfer()])
    with pytest.raises(HTTPException) as exc:
        tonconnect.verify_deposit_intent(
            db_session, telegram_id=111, intent_id=resp.intent_id, now=NOW + timedelta(minutes=2)
        )
    assert exc.value.status_code == 404
    assert _gold(db_session) == 0


def test_tonconnect_expired_intent_rejected(db_session, monkeypatch):
    resp = _intent(db_session, monkeypatch, [_transfer()])
    with pytest.raises(HTTPException) as exc:
        tonconnect.verify_deposit_intent(
            db_session,
            telegram_id=111,
            intent_id=resp.intent_id,
            now=NOW + timedelta(minutes=45),
        )
    assert exc.value.status_code == 400
    intent = db_session.query(TonDepositIntent).one()
    assert intent.status == "EXPIRED"


def _funded_user(db, telegram_id=111):
    game_service.init_or_get_user(db, telegram_id=telegram_id, username="a")
    game_service.deposit_usdt(
        db,
        telegram_id=telegram_id,
        network="USDT-TON",
        amount_usdt=10.0,
        now=NOW,
        tx_hash=f"seed-{telegram_id}",
    )


def test_tonconnect_withdrawal_has_zero_fee(db_session):
    _funded_user(db_session)
    game_service.request_withdrawal(
        db_session,
        telegram_id=111,
        network="USDT-TON",
        address=SENDER_FRIENDLY,
        amount_gold=50_000,
        now=NOW,
        via_ton_connect=True,
    )
    wd = db_session.query(Withdrawal).one()
    assert Decimal(wd.fee_usdt) == Decimal("0")
    assert Decimal(wd.net_amount_usdt) == Decimal(wd.amount_usdt) == Decimal("1")


def test_tonconnect_withdrawal_rejected_on_other_networks(db_session):
    _funded_user(db_session)
    with pytest.raises(HTTPException) as exc:
        game_service.request_withdrawal(
            db_session,
            telegram_id=111,
            network="USDT-BEP20",
            address="0x" + "1" * 40,
            amount_gold=50_000,
            now=NOW,
            via_ton_connect=True,
        )
    assert exc.value.status_code == 400


def test_plain_ton_withdrawal_keeps_fee(db_session):
    _funded_user(db_session)
    game_service.request_withdrawal(
        db_session,
        telegram_id=111,
        network="USDT-TON",
        address=SENDER_FRIENDLY,
        amount_gold=50_000,
        now=NOW,
    )
    wd = db_session.query(Withdrawal).one()
    assert Decimal(wd.fee_usdt) == Decimal("0.25")
    assert Decimal(wd.net_amount_usdt) == Decimal("0.75")
