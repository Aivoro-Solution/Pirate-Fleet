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
from src.models.entities import User, Withdrawal
from src.services import game_service, ton_payout
from src.utils.seed import seed_maps

NOW = datetime(2026, 12, 16, 12, 0, tzinfo=timezone.utc)
DEST = "UQAzlLbQPqQl2SMDfQN2zOiuTu3bSxtz5ggD9WfyF0pIU298"
FAKE_TX = "ab" * 32


@pytest.fixture()
def db_session(monkeypatch):
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    session = Session()
    seed_maps(session)
    monkeypatch.setattr(settings, "ton_payout_mnemonic", " ".join(["word"] * 24))
    monkeypatch.setattr(
        ton_payout, "fetch_payout_balances", lambda: (Decimal("100"), 10**9)
    )
    posts = []
    monkeypatch.setattr(
        "src.services.oxapay_payout.post_payout_confirmation",
        lambda w: posts.append(w.id) or True,
    )
    session.posts = posts
    try:
        yield session
    finally:
        session.close()


def _make_withdrawal(db, amount_usdt="2", fee="0", network="USDT-TON", status="PENDING"):
    game_service.init_or_get_user(db, telegram_id=111, username="a")
    user = db.query(User).filter_by(telegram_id=111).one()
    w = Withdrawal(
        user_id=user.id,
        amount_gold=Decimal(amount_usdt) * 50000,
        amount_usdt=Decimal(amount_usdt),
        fee_usdt=Decimal(fee),
        net_amount_usdt=Decimal(amount_usdt) - Decimal(fee),
        network=network,
        address=DEST,
        status=status,
        created_at=NOW,
    )
    db.add(w)
    db.commit()
    return w


def test_auto_payout_completes_and_posts(db_session, monkeypatch):
    w = _make_withdrawal(db_session)
    sent = []
    monkeypatch.setattr(
        ton_payout,
        "send_usdt",
        lambda dest, amount, query_id: sent.append((dest, amount)) or FAKE_TX,
    )
    assert ton_payout.try_auto_payout(db_session, w.id, now=NOW) == "completed"
    db_session.refresh(w)
    assert w.status == "COMPLETED"
    assert w.tx_hash == FAKE_TX
    assert sent == [(DEST, Decimal("2"))]
    assert db_session.posts == [w.id]


def test_auto_payout_never_pays_twice(db_session, monkeypatch):
    w = _make_withdrawal(db_session)
    calls = []
    monkeypatch.setattr(
        ton_payout, "send_usdt", lambda *a, **k: calls.append(1) or FAKE_TX
    )
    assert ton_payout.try_auto_payout(db_session, w.id, now=NOW) == "completed"
    assert ton_payout.try_auto_payout(db_session, w.id, now=NOW) == "skipped"
    assert calls == [1]
    assert db_session.posts == [w.id]


def test_auto_payout_failure_stays_pending(db_session, monkeypatch):
    w = _make_withdrawal(db_session)

    def boom(*a, **k):
        raise ton_payout.PayoutError("network down")

    monkeypatch.setattr(ton_payout, "send_usdt", boom)
    assert ton_payout.try_auto_payout(db_session, w.id, now=NOW) == "manual"
    db_session.refresh(w)
    assert w.status == "PENDING"
    assert w.payout_track_id is None  # claim released, manual path open
    assert db_session.posts == []


def test_ambiguous_failure_keeps_claim(db_session, monkeypatch):
    w = _make_withdrawal(db_session)

    def boom(*a, **k):
        raise ton_payout.PayoutError("sent but unconfirmed", ambiguous=True)

    monkeypatch.setattr(ton_payout, "send_usdt", boom)
    assert ton_payout.try_auto_payout(db_session, w.id, now=NOW) == "manual"
    db_session.refresh(w)
    assert w.status == "PENDING"
    assert w.payout_track_id == f"TONAUTO-{w.id}"  # no auto retry -> no double pay
    # A second attempt is skipped while the claim marker stands.
    assert ton_payout.try_auto_payout(db_session, w.id, now=NOW) == "skipped"


def test_daily_cap_keeps_manual(db_session, monkeypatch):
    done = _make_withdrawal(db_session, amount_usdt="49", status="COMPLETED")
    done.completed_at = NOW
    db_session.commit()
    w = _make_withdrawal(db_session, amount_usdt="2")  # 49 + 2 > 50 cap
    monkeypatch.setattr(
        ton_payout, "send_usdt", lambda *a, **k: pytest.fail("must not send")
    )
    assert ton_payout.try_auto_payout(db_session, w.id, now=NOW) == "manual"
    db_session.refresh(w)
    assert w.status == "PENDING"
    assert w.payout_track_id is None


def test_low_balance_stays_pending(db_session, monkeypatch):
    w = _make_withdrawal(db_session, amount_usdt="5")
    monkeypatch.setattr(
        ton_payout, "fetch_payout_balances", lambda: (Decimal("1"), 10**9)
    )
    monkeypatch.setattr(
        ton_payout, "send_usdt", lambda *a, **k: pytest.fail("must not send")
    )
    assert ton_payout.try_auto_payout(db_session, w.id, now=NOW) == "manual"
    db_session.refresh(w)
    assert w.status == "PENDING"


def test_no_seed_means_skipped(db_session, monkeypatch):
    monkeypatch.setattr(settings, "ton_payout_mnemonic", "")
    w = _make_withdrawal(db_session)
    assert ton_payout.try_auto_payout(db_session, w.id, now=NOW) == "skipped"
    assert ton_payout.start_auto_payout(w.id) is False


def test_plain_ton_with_fee_not_auto_paid(db_session, monkeypatch):
    w = _make_withdrawal(db_session, fee="0.25")
    monkeypatch.setattr(
        ton_payout, "send_usdt", lambda *a, **k: pytest.fail("must not send")
    )
    assert ton_payout.try_auto_payout(db_session, w.id, now=NOW) == "skipped"


def _transfer(query_id="7", source=None, destination=DEST, amount="2000000"):
    import base64

    return {
        "query_id": query_id,
        "source": source or settings.ton_payout_address,
        "destination": destination,
        "amount": amount,
        "transaction_hash": base64.b64encode(bytes.fromhex(FAKE_TX)).decode(),
        "transaction_now": int(NOW.timestamp()),
        "transaction_aborted": False,
    }


def test_match_transfer_requires_query_id_and_source():
    dest_raw = ton_payout.normalize_ton_address(DEST)
    start = int(NOW.timestamp()) - 600
    assert ton_payout._match_transfer(_transfer(), dest_raw, 2_000_000, 7, start) == FAKE_TX
    # Same amount/destination but another withdrawal's query_id: no match.
    assert ton_payout._match_transfer(_transfer(query_id="8"), dest_raw, 2_000_000, 7, start) is None
    # A manual transfer from the owner's main wallet: no match.
    assert (
        ton_payout._match_transfer(_transfer(source=DEST), dest_raw, 2_000_000, 7, start)
        is None
    )


def test_select_wallet_awaits_async_from_mnemonic(monkeypatch):
    import asyncio

    class FakeAddress:
        def to_str(self):
            return settings.ton_payout_address

    class FakeWallet:
        address = FakeAddress()

    class FakeCls:
        @classmethod
        async def from_mnemonic(cls, balancer, words):
            return FakeWallet()

    wallet = asyncio.run(ton_payout._select_wallet(None, ["w"] * 24, (FakeCls,)))
    assert isinstance(wallet, FakeWallet)


def test_send_async_deploys_uninitialized_wallet(monkeypatch):
    import asyncio

    sent = {}

    class FakeAddress:
        def to_str(self):
            return settings.ton_payout_address

    class FakeWallet:
        address = FakeAddress()
        is_uninitialized = True
        state_init = "STATE_INIT"
        private_key = b"k"
        wallet_id = 42

        async def get_seqno(self):
            raise RuntimeError("account not active")

        def create_wallet_internal_message(self, destination, value, body):
            return ("msg", destination, value)

        def raw_create_transfer_msg(self, private_key, seqno, wallet_id, messages):
            sent["seqno"] = seqno
            return "BODY"

        async def send_external(self, state_init=None, body=None):
            sent["state_init"] = state_init
            sent["body"] = body

    class FakeCls:
        @classmethod
        async def from_mnemonic(cls, balancer, words):
            return FakeWallet()

    class FakeBalancer:
        @classmethod
        def from_mainnet_config(cls):
            return cls()

        async def start_up(self):
            pass

        async def close_all(self):
            pass

    monkeypatch.setattr(
        ton_payout, "_load_pytoniq", lambda: (FakeBalancer, FakeCls, FakeCls)
    )
    monkeypatch.setattr(
        ton_payout, "fetch_payout_jetton_wallet", lambda: "EQjettonwallet"
    )
    monkeypatch.setattr(
        ton_payout, "_jetton_transfer_body", lambda d, a, q: "JETTON_BODY"
    )
    asyncio.run(ton_payout._send_async(DEST, 2_000_000, 7))
    assert sent == {"seqno": 0, "state_init": "STATE_INIT", "body": "BODY"}


def test_reconcile_completes_claimed_payout(db_session, monkeypatch):
    w = _make_withdrawal(db_session)
    w.payout_track_id = f"TONAUTO-{w.id}"
    db_session.commit()
    monkeypatch.setattr(
        ton_payout,
        "_find_transfer",
        lambda dest, amount, qid, start: FAKE_TX if qid == w.id else None,
    )
    assert ton_payout.reconcile_claimed_payouts(db_session) == 1
    db_session.refresh(w)
    assert w.status == "COMPLETED"
    assert w.tx_hash == FAKE_TX
    assert db_session.posts == [w.id]
    # Nothing left to recover; never completes twice.
    assert ton_payout.reconcile_claimed_payouts(db_session) == 0
    assert db_session.posts == [w.id]


def test_reconcile_leaves_unlanded_claim_pending(db_session, monkeypatch):
    w = _make_withdrawal(db_session)
    w.payout_track_id = f"TONAUTO-{w.id}"
    db_session.commit()
    monkeypatch.setattr(ton_payout, "_find_transfer", lambda *a: None)
    assert ton_payout.reconcile_claimed_payouts(db_session) == 0
    db_session.refresh(w)
    assert w.status == "PENDING"
    assert w.payout_track_id == f"TONAUTO-{w.id}"
