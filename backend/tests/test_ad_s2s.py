"""Security Batch 3 tests: Monetag S2S ad postback (audit H1+M9).

The valued postback — not the client — is the credit authority
once AD_S2S_REQUIRED is on. These tests replay the audit's H1
probe (session + wait, zero Monetag interaction) against both
flag states, and pin the postback contract: secret fail-closed,
ymid dedupe, zone/telegram binding, caps re-enforced at credit
time, and exactly one credit across the client and postback
paths combined.
"""

import re
import sys
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.config.database import Base, get_db
from src.config.settings import settings
from src.main import app
from src.models.entities import AdSession, AdView, User
from src.services import game_service
from src.utils.seed import seed_maps

NOW = datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc)
SECRET = "test-postback-secret"
ZONE = "12492096"


@pytest.fixture()
def db_session(monkeypatch):
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    session = Session()
    seed_maps(session)
    monkeypatch.setattr(settings, "ad_postback_secret", SECRET)
    monkeypatch.setattr(settings, "ad_zone_id", ZONE)
    monkeypatch.setattr(settings, "ad_s2s_required", False)
    monkeypatch.setattr(game_service, "_notify_admin", lambda text: None)
    try:
        yield session
    finally:
        session.close()


def _issue(db, tg_id=111, placement="treasure", map_id=None, now=NOW):
    game_service.init_or_get_user(db, telegram_id=tg_id, username=f"u{tg_id}", now=now)
    return game_service.issue_ad_session(
        db, telegram_id=tg_id, placement=placement, map_id=map_id, now=now
    )


def _postback(db, ymid, now=None, **overrides):
    params = {
        "secret": SECRET,
        "ymid": ymid,
        "zone_id": ZONE,
        "sub_zone_id": "7",
        "request_var": "treasure",
        "telegram_id": "111",
        "event_type": "impression",
        "reward_event_type": "valued",
        "estimated_price": "0.0042",
        "now": now or (NOW + timedelta(seconds=30)),
    }
    params.update(overrides)
    return game_service.process_ad_postback(db, **params)


def _user(db, tg_id=111):
    return db.query(User).filter_by(telegram_id=tg_id).one()


def _session(db, ymid):
    return db.query(AdSession).filter_by(ymid=ymid).one()


def _upgrade(db, tg_id=111):
    return Decimal(_user(db, tg_id).upgrade_gold_balance)


# ---------------------------------------------------------- issuance

def test_ymid_issued_unique_and_charset_safe(db_session):
    _token, ymid = _issue(db_session)
    assert re.fullmatch(r"[A-Za-z0-9._-]+", ymid)
    row = _session(db_session, ymid)
    assert row.status == "pending"
    _token2, ymid2 = _issue(db_session, placement="daily_bonus")
    assert ymid2 != ymid


def test_superseded_session_postback_never_credits(db_session):
    _token, old_ymid = _issue(db_session)
    _token2, _new_ymid = _issue(db_session)  # burns the first session
    assert _session(db_session, old_ymid).status == "superseded"
    code, outcome = _postback(db_session, old_ymid)
    assert (code, outcome) == (200, "terminal_superseded")
    assert _upgrade(db_session) == 0


# ------------------------------------------------------------- secret

def test_postback_without_configured_secret_fails_closed(db_session, monkeypatch):
    _token, ymid = _issue(db_session)
    monkeypatch.setattr(settings, "ad_postback_secret", "")
    code, outcome = _postback(db_session, ymid)
    assert (code, outcome) == (503, "not_configured")
    assert _upgrade(db_session) == 0
    assert _session(db_session, ymid).status == "pending"


def test_postback_wrong_or_missing_secret_rejected(db_session):
    _token, ymid = _issue(db_session)
    assert _postback(db_session, ymid, secret="wrong") == (403, "bad_secret")
    assert _postback(db_session, ymid, secret=None) == (403, "bad_secret")
    assert _upgrade(db_session) == 0
    assert _session(db_session, ymid).status == "pending"


# ------------------------------------------------------------- credit

def test_valued_postback_credits_once(db_session):
    _token, ymid = _issue(db_session)
    code, outcome = _postback(db_session, ymid)
    assert (code, outcome) == (200, "credited")
    assert _upgrade(db_session) == Decimal("500")
    user = _user(db_session)
    assert user.daily_ad_count == 1
    assert user.daily_treasure_ad_count == 1
    assert _session(db_session, ymid).status == "credited"
    view = db_session.query(AdView).one()
    assert view.transaction_id == f"ymid:{ymid}"
    assert Decimal(view.reward_gold) == Decimal("500")


def test_same_ymid_retry_and_click_do_not_double_credit(db_session):
    _token, ymid = _issue(db_session)
    assert _postback(db_session, ymid) == (200, "credited")
    # Monetag retry of the impression, then the click event: same
    # ymid, no second credit either time.
    assert _postback(db_session, ymid) == (200, "duplicate")
    assert _postback(db_session, ymid, event_type="click") == (200, "duplicate")
    assert _upgrade(db_session) == Decimal("500")
    assert db_session.query(AdView).count() == 1


def test_non_valued_postback_is_terminal_no_reward(db_session):
    _token, ymid = _issue(db_session)
    code, outcome = _postback(db_session, ymid, reward_event_type="non_valued")
    assert (code, outcome) == (200, "no_reward")
    assert _upgrade(db_session) == 0
    assert _session(db_session, ymid).status == "no_reward"
    # A later valued event for the same ymid cannot revive it.
    code, outcome = _postback(db_session, ymid, event_type="click")
    assert (code, outcome) == (200, "terminal_no_reward")
    assert _upgrade(db_session) == 0


def test_empty_telegram_id_still_credits_from_ymid_binding(db_session):
    _token, ymid = _issue(db_session)
    assert _postback(db_session, ymid, telegram_id="") == (200, "credited")
    assert _upgrade(db_session) == Decimal("500")


def test_telegram_mismatch_never_credits(db_session):
    _token, ymid = _issue(db_session)
    code, outcome = _postback(db_session, ymid, telegram_id="999")
    assert (code, outcome) == (200, "telegram_mismatch")
    assert _upgrade(db_session) == 0
    # The mismatch does not burn the session: the real postback
    # for the session's player still credits.
    assert _session(db_session, ymid).status == "pending"
    assert _postback(db_session, ymid) == (200, "credited")
    assert _upgrade(db_session) == Decimal("500")


def test_wrong_zone_never_credits(db_session):
    _token, ymid = _issue(db_session)
    code, outcome = _postback(db_session, ymid, zone_id="555")
    assert (code, outcome) == (200, "wrong_zone")
    assert _upgrade(db_session) == 0
    assert _session(db_session, ymid).status == "pending"
    assert _postback(db_session, ymid) == (200, "credited")


def test_unknown_ymid_200_no_credit(db_session):
    _issue(db_session)
    code, outcome = _postback(db_session, "deadbeef" * 4)
    assert (code, outcome) == (200, "unknown_ymid")
    assert _upgrade(db_session) == 0


def test_postback_credits_session_placement_and_map_not_params(db_session):
    # request_var is client-supplied to Monetag; the server session
    # decides what pays out (daily_bonus = 2,000, not treasure 500).
    _token, ymid = _issue(db_session, placement="daily_bonus")
    code, outcome = _postback(db_session, ymid, request_var="treasure")
    assert (code, outcome) == (200, "credited")
    assert _upgrade(db_session) == Decimal("2000")
    assert _user(db_session).daily_bonus_ad_count == 1


def test_expired_postback_beyond_retry_window_no_credit(db_session):
    _token, ymid = _issue(db_session)
    code, outcome = _postback(db_session, ymid, now=NOW + timedelta(hours=49))
    assert (code, outcome) == (200, "expired")
    assert _upgrade(db_session) == 0
    assert _session(db_session, ymid).status == "expired"


# ------------------------------------------- caps at credit time

def test_cap_full_at_credit_time_rejects_without_credit(db_session):
    _token, ymid = _issue(db_session)
    user = _user(db_session)
    user.daily_ad_count = 8
    user.daily_ad_date = NOW.date()
    db_session.commit()
    code, outcome = _postback(db_session, ymid)
    assert (code, outcome) == (200, "rejected")
    assert _upgrade(db_session) == 0
    assert _session(db_session, ymid).status == "rejected"
    assert db_session.query(AdView).count() == 0


def test_cooldown_at_credit_time_rejects_without_credit(db_session):
    _token, ymid = _issue(db_session)
    user = _user(db_session)
    # Another ad credited 5s ago (different placement interleaved):
    # the 15-second cooldown is re-enforced at postback credit time.
    user.last_ad_at = NOW + timedelta(seconds=25)
    user.daily_ad_date = NOW.date()
    db_session.commit()
    code, outcome = _postback(db_session, ymid)
    assert (code, outcome) == (200, "rejected")
    assert _upgrade(db_session) == 0
    assert _session(db_session, ymid).status == "rejected"


# -------------------------------------- flag OFF: one credit total

def test_flag_off_client_first_then_postback_is_duplicate(db_session):
    token, ymid = _issue(db_session)
    resp = game_service.process_ad_reward(
        db_session, telegram_id=111, placement="treasure",
        session_token=token, now=NOW + timedelta(seconds=30),
    )
    assert resp.status == "credited"
    assert resp.reward_upgrade_gold == 500
    assert _postback(db_session, ymid, now=NOW + timedelta(seconds=40)) == (200, "duplicate")
    assert _upgrade(db_session) == Decimal("500")
    assert db_session.query(AdView).count() == 1


def test_flag_off_postback_first_then_client_redeem_already_credited(db_session):
    token, ymid = _issue(db_session)
    assert _postback(db_session, ymid) == (200, "credited")
    resp = game_service.process_ad_reward(
        db_session, telegram_id=111, placement="treasure",
        session_token=token, now=NOW + timedelta(seconds=40),
    )
    assert resp.status == "already_credited"
    assert resp.reward_upgrade_gold == 0
    assert resp.state.upgrade_gold_balance == 500
    assert _upgrade(db_session) == Decimal("500")
    assert db_session.query(AdView).count() == 1


# --------------------------------------- flag ON: postback or nothing

def test_flag_on_h1_probe_client_only_redeem_credits_nothing(db_session, monkeypatch):
    monkeypatch.setattr(settings, "ad_s2s_required", True)
    token, ymid = _issue(db_session)
    # The audit H1 probe: session + 30s wait, zero Monetag calls.
    resp = game_service.process_ad_reward(
        db_session, telegram_id=111, placement="treasure",
        session_token=token, now=NOW + timedelta(seconds=30),
    )
    assert resp.status == "pending"
    assert resp.reward_upgrade_gold == 0
    assert _upgrade(db_session) == 0
    assert _session(db_session, ymid).status == "pending"
    # Only the valued postback credits.
    assert _postback(db_session, ymid, now=NOW + timedelta(seconds=35)) == (200, "credited")
    assert _upgrade(db_session) == Decimal("500")
    resp = game_service.process_ad_reward(
        db_session, telegram_id=111, placement="treasure",
        session_token=token, now=NOW + timedelta(seconds=40),
    )
    assert resp.status == "already_credited"
    assert _upgrade(db_session) == Decimal("500")


def test_flag_on_client_redeem_reports_no_reward_after_non_valued(db_session, monkeypatch):
    monkeypatch.setattr(settings, "ad_s2s_required", True)
    token, ymid = _issue(db_session)
    assert _postback(db_session, ymid, reward_event_type="non_valued") == (200, "no_reward")
    resp = game_service.process_ad_reward(
        db_session, telegram_id=111, placement="treasure",
        session_token=token, now=NOW + timedelta(seconds=40),
    )
    assert resp.status == "no_reward"
    assert _upgrade(db_session) == 0


# ------------------------------------------------------------- HTTP

def test_http_postback_flow(monkeypatch):
    from fastapi.testclient import TestClient

    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    seed_db = Session()
    seed_maps(seed_db)
    seed_db.close()

    def override_get_db():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = override_get_db
    monkeypatch.setattr(settings, "allow_dev_auth", True)
    monkeypatch.setattr(settings, "ad_postback_secret", "")
    monkeypatch.setattr(settings, "ad_zone_id", ZONE)
    monkeypatch.setattr(settings, "ad_s2s_required", False)
    client = TestClient(app)
    headers = {"X-Telegram-User-Id": "8801", "X-Telegram-Username": "s2s_http"}
    try:
        assert client.post("/api/auth/init", json={}, headers=headers).status_code == 200
        r_session = client.post(
            "/api/ads/session", json={"placement": "treasure"}, headers=headers
        )
        assert r_session.status_code == 200
        body = r_session.json()
        ymid = body["ymid"]
        assert re.fullmatch(r"[A-Za-z0-9._-]+", ymid)
        assert body["s2s_required"] is False

        postback = (
            f"/api/ads/postback?ymid={ymid}&zone_id={ZONE}"
            "&event_type=impression&reward_event_type=valued&telegram_id=8801"
        )
        # No secret configured: fail-closed 503, nothing credits.
        assert client.get(postback + "&secret=whatever").status_code == 503

        monkeypatch.setattr(settings, "ad_postback_secret", SECRET)
        assert client.get(postback + "&secret=wrong").status_code == 403

        r_ok = client.get(postback + f"&secret={SECRET}")
        assert r_ok.status_code == 200
        assert r_ok.json() == {"status": "credited"}

        r_dup = client.get(postback + f"&secret={SECRET}&event_type=click")
        assert r_dup.status_code == 200
        assert r_dup.json() == {"status": "duplicate"}

        state = client.get("/api/state", headers=headers).json()
        assert state["upgrade_gold_balance"] == 500
        assert state["daily_ad_count"] == 1

        # The old userid-based GET callback is gone for good.
        assert client.get("/api/ads/reward?userid=8801&placement=treasure").status_code == 405
    finally:
        app.dependency_overrides.clear()
