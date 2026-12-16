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
    done = _make_withdrawal(db_session, amount_usdt="4", status="COMPLETED")
    done.completed_at = NOW
    db_session.commit()
    w = _make_withdrawal(db_session, amount_usdt="2")  # 4 + 2 > 5 cap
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


TEST_12_WORDS = ("abandon " * 11 + "about").split()
# V4R2 address of TEST_12_WORDS under BIP39 + SLIP-0010 m/44'/607'/0'.
TEST_12_ADDRESS = "UQAzWZa6nM5mJev91wGc7VCSfBoIsYRqKJpV78N8Add9-RKY"


def _real_wallet_classes():
    return ton_payout._load_pytoniq()[1]


def test_bip39_slip10_known_vector(monkeypatch):
    from pytoniq_core.crypto.keys import private_key_to_public_key

    # The VM .env sets TON_PAYOUT_DERIVATION, which filters candidates.
    monkeypatch.setattr(settings, "ton_payout_derivation", "")
    candidates = dict(ton_payout.derive_candidate_keys(TEST_12_WORDS))
    assert (
        private_key_to_public_key(
            candidates[ton_payout.DERIVATION_BIP39_SLIP10]
        ).hex()
        == "7952e94118f34607c75e23258dd9220d66ccac5a3ee074125c25068e8107bfbf"
    )
    assert (
        private_key_to_public_key(
            candidates[ton_payout.DERIVATION_BIP39_SLIP10_00]
        ).hex()
        == "bb274b806799c95172bbfb9a06038eb133c02ac70d0e3361aed6a5bac2c91d54"
    )


def test_match_accepts_12_word_bip39(monkeypatch):
    monkeypatch.setattr(settings, "ton_payout_address", TEST_12_ADDRESS)
    monkeypatch.setattr(settings, "ton_payout_derivation", "")
    derivation, wallet_cls, _key = ton_payout.match_payout_derivation(
        TEST_12_WORDS, _real_wallet_classes()
    )
    assert derivation == ton_payout.DERIVATION_BIP39_SLIP10
    assert wallet_cls.__name__ == "WalletV4R2"


def test_match_rejects_wrong_seed(monkeypatch):
    monkeypatch.setattr(settings, "ton_payout_address", TEST_12_ADDRESS)
    monkeypatch.setattr(settings, "ton_payout_derivation", "")
    wrong = "legal winner thank year wave sausage worth useful legal winner thank yellow".split()
    with pytest.raises(ton_payout.PayoutError):
        ton_payout.match_payout_derivation(wrong, _real_wallet_classes())


def test_select_wallet_builds_live_wallet(monkeypatch):
    import asyncio

    class FakeAddress:
        def to_str(self):
            return settings.ton_payout_address

    class FakeWallet:
        address = FakeAddress()

    class FakeCls:
        VERSION = "v4r2"

        @classmethod
        def offline_address(cls, public_key):
            return settings.ton_payout_address

        @classmethod
        async def from_private_key(cls, balancer, secret_key, version="v4r2"):
            return FakeWallet()

    monkeypatch.setattr(settings, "ton_payout_derivation", "")
    wallet, derivation = asyncio.run(
        ton_payout.select_payout_wallet(None, TEST_12_WORDS, (FakeCls,))
    )
    assert isinstance(wallet, FakeWallet)
    assert derivation == ton_payout.DERIVATION_TON_NATIVE


def test_configured_derivation_filters_candidates(monkeypatch):
    monkeypatch.setattr(
        settings, "ton_payout_derivation", ton_payout.DERIVATION_BIP39_SLIP10
    )
    candidates = ton_payout.derive_candidate_keys(TEST_12_WORDS)
    assert [name for name, _ in candidates] == [ton_payout.DERIVATION_BIP39_SLIP10]


def test_fetch_seqno_uninitialized_wallet(monkeypatch):
    monkeypatch.setattr(
        ton_payout, "_toncenter_get", lambda path, params: {"status": "uninit"}
    )
    assert ton_payout._fetch_seqno() == (0, True)


def test_fetch_seqno_active_wallet(monkeypatch):
    monkeypatch.setattr(
        ton_payout, "_toncenter_get", lambda path, params: {"status": "active"}
    )
    monkeypatch.setattr(
        ton_payout,
        "_toncenter_post",
        lambda path, payload: {
            "exit_code": 0,
            "stack": [{"type": "num", "value": "0x5"}],
        },
    )
    assert ton_payout._fetch_seqno() == (5, False)


def test_send_via_toncenter_posts_boc(monkeypatch):
    sent = {}
    monkeypatch.setattr(ton_payout, "_fetch_seqno", lambda: (0, True))
    monkeypatch.setattr(
        ton_payout,
        "_build_payout_boc",
        lambda d, a, q, seqno, uninit: f"BOC-{seqno}-{uninit}",
    )

    def fake_post(path, payload):
        sent["path"] = path
        sent["payload"] = payload
        return {"message_hash": "abc"}

    monkeypatch.setattr(ton_payout, "_toncenter_post", fake_post)
    ton_payout._send_via_toncenter(DEST, 2_000_000, 7)
    assert sent == {"path": "/message", "payload": {"boc": "BOC-0-True"}}


def test_build_payout_boc_deploys_uninitialized_wallet(monkeypatch):
    import base64

    from pytoniq_core import Cell

    monkeypatch.setattr(settings, "ton_payout_address", TEST_12_ADDRESS)
    monkeypatch.setattr(settings, "ton_payout_derivation", "")
    monkeypatch.setattr(
        settings, "ton_payout_mnemonic", " ".join(TEST_12_WORDS)
    )
    monkeypatch.setattr(
        ton_payout, "fetch_payout_jetton_wallet", lambda: TEST_12_ADDRESS
    )
    boc_uninit = ton_payout._build_payout_boc(DEST, 2_000_000, 7, 0, True)
    boc_active = ton_payout._build_payout_boc(DEST, 2_000_000, 7, 3, False)
    cell_uninit = Cell.one_from_boc(base64.b64decode(boc_uninit))
    cell_active = Cell.one_from_boc(base64.b64decode(boc_active))
    # The uninitialized variant carries a state_init ref (deploy on
    # first payout); the active variant does not.
    assert len(cell_uninit.refs) > len(cell_active.refs)


def test_toncenter_rejection_surfaces_detail(monkeypatch):
    class FakeResponse:
        status_code = 400

        def json(self):
            return {"error": "invalid boc: cannot deserialize"}

    monkeypatch.setattr(
        ton_payout.httpx, "post", lambda *a, **k: FakeResponse()
    )
    with pytest.raises(ton_payout.PayoutError) as excinfo:
        ton_payout._toncenter_post("/message", {"boc": "x"})
    assert "cannot deserialize" in str(excinfo.value)
    assert excinfo.value.ambiguous is False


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
