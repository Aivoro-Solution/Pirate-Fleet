from datetime import datetime, timedelta, timezone
import sys
from pathlib import Path
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.config.database import Base, get_db
from src.main import app
from src.models.entities import MapConfig, TreasuryLedger, User
from src.services import game_service
from src.services.economy import (
    calc_bulk_crew_cost,
    calc_fill_duration_hours,
    calc_hold_capacity,
    calc_hold_upgrade_cost,
    calc_max_affordable_crew,
    calc_pirate_cost,
    round_to_25,
)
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


def test_seed_and_round_to_25_formulas(db_session):
    maps = db_session.query(MapConfig).order_by(MapConfig.id.asc()).all()
    assert len(maps) == 6
    assert round_to_25(156.25) == 150
    assert round_to_25(162.5) == 175

    # Hold capacity +25% per level, rounded to multiple of 25 (half-up)
    assert calc_hold_capacity(125, 1) == 125
    assert calc_hold_capacity(125, 2) == 150  # 156.25 -> 150
    assert calc_hold_capacity(125, 3) == 200  # 187.5 -> 7.5 rounds half-up to 8 * 25 = 200
    assert calc_hold_capacity(125, 10) == 400  # 125 * 3.25 = 406.25 -> 400

    # Hold upgrade cost +50% per level, rounded to multiple of 25
    assert calc_hold_upgrade_cost(100, 1) == 100
    assert calc_hold_upgrade_cost(100, 2) == 150
    assert calc_hold_upgrade_cost(100, 3) == 225
    assert calc_hold_upgrade_cost(100, 4) == 350  # 337.5 -> 350

    assert calc_pirate_cost(60, 0, 50) == 60
    assert calc_pirate_cost(60, 25, 50) == 75
    assert calc_bulk_crew_cost(60, 10, 10, 50) == sum(calc_pirate_cost(60, i, 50) for i in range(10, 20))
    qty, cost = calc_max_affordable_crew(60, 10, 50, 250)
    assert qty > 0 and cost <= 250
    assert calc_fill_duration_hours(125, 10, 15) == 20.0


def test_dual_balance_80_20_claim_and_treasury_ledger(db_session):
    t0 = datetime(2026, 12, 12, 10, 0, tzinfo=timezone.utc)
    game_service.init_or_get_user(db_session, telegram_id=101, username="alice", now=t0)

    # Deposit $10 USDT-BEP20 -> 100,000 Gold + 70/10/20 Treasury Ledger
    dep = game_service.deposit_usdt(
        db_session, telegram_id=101, network="USDT-BEP20", amount_usdt=10.0, now=t0, tx_hash="economy_and_protection-1")
    assert dep.gold_balance == 100_000.0
    ledger = db_session.query(TreasuryLedger).one()
    assert float(ledger.prize_pool_usdt) == pytest.approx(7.0)
    assert float(ledger.referral_pool_usdt) == pytest.approx(1.0)
    assert float(ledger.admin_margin_usdt) == pytest.approx(2.0)

    # Advance 16 hours -> 100 Gold accrued (capped at 125). Claim splits 80% / 20%.
    t1 = t0 + timedelta(hours=16)
    claim = game_service.claim_map_loot(db_session, telegram_id=101, map_id=1, now=t1)
    assert claim.claimed_gold == pytest.approx(100.0, abs=0.01)
    assert claim.gold_credited == pytest.approx(80.0, abs=0.01)
    assert claim.upgrade_gold_credited == pytest.approx(20.0, abs=0.01)
    assert claim.upgrade_gold_balance == pytest.approx(20.0, abs=0.01)

    # Upgrade hold (cost 1,000): spends all 20 upgrade_gold_balance first, then 980 from gold_balance
    after_hold = game_service.upgrade_hold(db_session, telegram_id=101, map_id=1, now=t1)
    assert after_hold.upgrade_gold_balance == 0.0
    assert after_hold.gold_balance == pytest.approx(99_100.0, abs=0.02)
    assert after_hold.maps[0].hold_level == 2
    assert after_hold.maps[0].hold_capacity == 150


def test_90_day_crew_contract_expiry_and_anti_exploit(db_session):
    t0 = datetime(2026, 12, 12, 10, 0, tzinfo=timezone.utc)
    game_service.init_or_get_user(db_session, telegram_id=201, username="contract_user", now=t0)
    game_service.deposit_usdt(db_session, telegram_id=201, network="USDT-TON", amount_usdt=1.0, now=t0, tx_hash="economy_and_protection-2")

    # Hire +10 pirates on Map 1 (90-day contract), starter 10 remain permanent
    hired = game_service.hire_crew(db_session, telegram_id=201, map_id=1, quantity=10, mode="fixed", now=t0)
    assert hired.maps[0].crew_count == 20
    assert hired.maps[0].active_contract_count == 1

    # Upgrade hold at day 10 -> hired pirates expire only at day 90
    t_mid = t0 + timedelta(days=10)
    state_mid = game_service.build_game_state(
        db_session, db_session.query(User).filter_by(telegram_id=201).one(), now=t_mid
    )
    assert state_mid.maps[0].crew_count == 20
    assert state_mid.maps[0].stored_unclaimed_gold + state_mid.maps[0].pending_gold == pytest.approx(125.0)

    # Past 90 days -> hired 10 expire cleanly, leaving 10 permanent starter pirates
    t_exp = t0 + timedelta(days=90, minutes=5)
    state_exp = game_service.build_game_state(
        db_session, db_session.query(User).filter_by(telegram_id=201).one(), now=t_exp
    )
    assert state_exp.maps[0].crew_count == 10
    assert state_exp.maps[0].active_contract_count == 0


def test_ad_monetization_cooldown_and_limits(db_session):
    t = datetime(2026, 12, 12, 2, 0, tzinfo=timezone.utc)
    game_service.init_or_get_user(db_session, telegram_id=301, username="ad_player", now=t)

    # 1. Treasure ad grants +500 upgrade_gold_balance
    r1 = game_service.process_ad_reward(db_session, require_session=False, telegram_id=301, placement="treasure", transaction_id="tx_ad_1", now=t
    )
    assert r1.reward_upgrade_gold == 500.0
    assert r1.state.upgrade_gold_balance == 500.0

    # 2. 15-second cooldown enforced
    with pytest.raises(HTTPException) as exc_cd:
        game_service.process_ad_reward(db_session, require_session=False, telegram_id=301, placement="treasure", now=t + timedelta(seconds=10)
        )
    assert exc_cd.value.status_code == 429

    # 3. 2x Speed Boost enabled on Map 1, rejected on Map 3
    t2 = t + timedelta(minutes=3)
    with pytest.raises(HTTPException) as exc_map3:
        game_service.process_ad_reward(db_session, require_session=False, telegram_id=301, placement="boost", map_id=3, now=t2
        )
    assert exc_map3.value.status_code == 400

    r_boost = game_service.process_ad_reward(db_session, require_session=False, telegram_id=301, placement="boost", map_id=1, now=t2
    )
    assert r_boost.boost_expires_at is not None
    assert r_boost.state.maps[0].boost_active is True

    # 4. Max 8 total ads per day enforced
    cur_t = t2
    for i in range(6):  # already watched 2, watch 6 more = 8 total
        cur_t += timedelta(minutes=3)
        placement = "treasure" if i < 4 else "boost"
        game_service.process_ad_reward(db_session, require_session=False, telegram_id=301, placement=placement, map_id=1, now=cur_t
        )
    with pytest.raises(HTTPException) as exc_max:
        game_service.process_ad_reward(db_session, require_session=False, telegram_id=301, placement="claim", now=cur_t + timedelta(minutes=3)
        )
    assert exc_max.value.status_code == 429


def test_referral_bot_filter_60d_5pct_deposit_5050_transfer_and_ip_guard(db_session):
    t0 = datetime(2026, 12, 12, 8, 0, tzinfo=timezone.utc)
    game_service.init_or_get_user(db_session, telegram_id=401, username="cap_ref", now=t0)

    # Friend joins -> +500 Gold NOT paid until 3 claims completed
    game_service.init_or_get_user(
        db_session,
        telegram_id=402,
        username="friend1",
        referral_code="ref_401",
        signup_ip="1.2.3.4",
        now=t0,
    )
    ref_user = db_session.query(User).filter_by(telegram_id=401).one()
    assert float(ref_user.partner_balance) == 0.0

    # Friend deposits $10 (100,000 Gold) -> 5% deposit commission = 5,000 Gold
    # credited straight to the referrer's main Gold balance.
    game_service.deposit_usdt(
        db_session, telegram_id=402, network="USDT-TON", amount_usdt=10.0, now=t0, tx_hash="economy_and_protection-3")
    db_session.refresh(ref_user)
    assert float(ref_user.gold_balance) == pytest.approx(5_000.0)
    assert float(ref_user.partner_balance) == 0.0

    # Claims 1 & 2: +500 bonus still NOT triggered; 10% commission on the
    # claim's main Gold (5 Gold claim -> 4 main -> 0.4 commission) IS credited
    t_c = t0
    for i in range(2):
        t_c += timedelta(minutes=48)  # 5 Gold per claim
        res = game_service.claim_map_loot(db_session, telegram_id=402, map_id=1, now=t_c)
        assert res.referral_signup_bonus_triggered is False
        assert res.partner_commission_credited == pytest.approx(0.4, abs=0.01)

    # Claim 3: +500 Gold signup bonus triggers!
    t_c += timedelta(minutes=48)
    res3 = game_service.claim_map_loot(db_session, telegram_id=402, map_id=1, now=t_c)
    assert res3.referral_signup_bonus_triggered is True
    db_session.refresh(ref_user)
    # 5000 (deposit) + 0.4 * 3 (claims) + 500 (signup bonus) = 5501.2 main Gold
    assert float(ref_user.gold_balance) == pytest.approx(5_501.2, abs=0.05)

    # Per-friend earnings are reported from the commission ledger
    ref_state = game_service.build_game_state(db_session, ref_user, now=t_c)
    friend_row = next(f for f in ref_state.friends if f.telegram_id == 402)
    assert friend_row.earnings_gold == pytest.approx(5_501.2, abs=0.05)
    assert friend_row.bonus_gold == pytest.approx(500.0)
    assert friend_row.claim_commission_gold == pytest.approx(1.2, abs=0.05)
    assert friend_row.deposit_commission_gold == pytest.approx(5_000.0)

    # 61 days later -> 10% claim commission expired (> 60 days)
    t_day61 = t0 + timedelta(days=61)
    res_late = game_service.claim_map_loot(db_session, telegram_id=402, map_id=1, now=t_day61)
    assert res_late.partner_commission_credited == 0.0

    # Legacy partner_balance (pre-ledger earnings) still transfers 50/50
    ref_user.partner_balance = 100
    db_session.commit()
    transferred = game_service.transfer_partner_balance(db_session, telegram_id=401, now=t_day61)
    assert transferred.partner_balance == 0.0
    assert transferred.gold_balance == pytest.approx(5_501.2 + 50.0, abs=0.05)
    assert transferred.upgrade_gold_balance == pytest.approx(50.0, abs=0.05)

    # IP Abuse Guard: 4th account from same IP 1.2.3.4 under referrer 401 is flagged
    game_service.init_or_get_user(db_session, telegram_id=403, username="f2", referral_code="ref_401", signup_ip="1.2.3.4", now=t0)
    game_service.init_or_get_user(db_session, telegram_id=404, username="f3", referral_code="ref_401", signup_ip="1.2.3.4", now=t0)
    game_service.init_or_get_user(db_session, telegram_id=405, username="f4", referral_code="ref_401", signup_ip="1.2.3.4", now=t0)
    f3 = db_session.query(User).filter_by(telegram_id=404).one()
    f4 = db_session.query(User).filter_by(telegram_id=405).one()
    assert f3.referral_flagged is False
    assert f4.referral_flagged is True


def test_fastapi_http_endpoints_and_withdrawal_protection():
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
    from src.config.settings import settings as _settings
    _settings.allow_dev_auth = True
    client = TestClient(app)
    headers = {"X-Telegram-User-Id": "7701", "X-Telegram-Username": "cap_jack"}
    try:
        r_init = client.post("/api/auth/init", json={}, headers=headers)
        assert r_init.status_code == 200
        assert r_init.json()["referral_link"] == "https://t.me/piratefleetx_bot?start=ref_7701"

        # Ad reward requires a one-time ad session (direct call = 403)
        r_direct = client.post(
            "/api/ads/reward", json={"placement": "treasure"}, headers=headers
        )
        assert r_direct.status_code == 403
        r_session = client.post("/api/ads/session", json={"placement": "treasure"}, headers=headers)
        assert r_session.status_code == 200
        _tok = r_session.json()["session_token"]
        # Too-fast redemption (ad not watched) is rejected
        r_fast = client.post(
            "/api/ads/reward",
            json={"placement": "treasure", "session_token": _tok},
            headers=headers,
        )
        assert r_fast.status_code == 403
        # Backdate the session past the minimum watch time, then redeem
        from datetime import timedelta as _td
        from src.models.entities import AdSession as _AdSession
        _s2 = Session()
        _row = _s2.query(_AdSession).one()
        _row.created_at = _row.created_at - _td(seconds=30)
        _s2.commit(); _s2.close()
        r_ad = client.post(
            "/api/ads/reward",
            json={"placement": "treasure", "session_token": _tok},
            headers=headers,
        )
        assert r_ad.status_code == 200
        # Same token cannot be redeemed twice: the second redeem
        # reports already_credited and pays nothing again (the
        # shared credit state machine, Batch 3).
        r_reuse = client.post(
            "/api/ads/reward",
            json={"placement": "treasure", "session_token": _tok},
            headers=headers,
        )
        assert r_reuse.status_code == 200
        assert r_reuse.json()["status"] == "already_credited"
        assert r_reuse.json()["state"]["upgrade_gold_balance"] == 500.0
        assert r_ad.json()["state"]["upgrade_gold_balance"] == 500.0

        # Direct deposit endpoint is closed (TON Connect verify only)
        r_dep = client.post(
            "/api/wallet/deposit",
            json={"network": "USDT-BEP20", "amount_usdt": 10.0},
            headers=headers,
        )
        assert r_dep.status_code == 400
        # Credit $10 via service (as TON verify does) -> 100,000 Gold
        _s = Session()
        dep_state = game_service.deposit_usdt(
            _s, telegram_id=7701, network="USDT-TON", amount_usdt=10.0,
            tx_hash="test-event-7701",
        )
        _s.close()
        assert dep_state.gold_balance == 100_000.0

        # Withdraw $1 (50,000 Gold) on USDT-BEP20 -> succeeds; second within 24h -> 429
        r_w1 = client.post(
            "/api/wallet/withdraw",
            json={"network": "USDT-BEP20", "address": "0x" + "1" * 40, "amount_gold": 50_000},
            headers=headers,
        )
        assert r_w1.status_code == 200
        # Cooldown runs from completion (audit M1); while the payout is
        # PENDING the next request is blocked as WITHDRAW_PENDING.
        assert r_w1.json()["withdraw_cooldown_remaining_seconds"] == 0

        r_w2 = client.post(
            "/api/wallet/withdraw",
            json={"network": "USDT-TON", "address": "UQAzlLbQPqQl2SMDfQN2zOiuTu3bSxtz5ggD9WfyF0pIU298", "amount_gold": 50_000},
            headers=headers,
        )
        assert r_w2.status_code == 429

        # Leaderboard endpoint
        r_lb = client.get("/api/leaderboard", headers=headers)
        assert r_lb.status_code == 200
        lb_body = r_lb.json()
        assert lb_body["current_user_rank"] == 1
        assert lb_body["entries"][0]["username"] == "cap_jack"

        # Daily streak check-in + duplicate protection (7-day ladder: Day 1 = 200)
        r_streak1 = client.post("/api/streak/claim", headers=headers)
        assert r_streak1.status_code == 200
        assert r_streak1.json()["daily_streak"] == 2
        assert r_streak1.json()["upgrade_gold_balance"] == 700.0  # 500 ad + 200 Day-1 streak
        assert r_streak1.json()["streak_consecutive_days"] == 1
        assert r_streak1.json()["streak_claimed_today"] is True
        assert r_streak1.json()["streak_today_day"] == 2
        assert r_streak1.json()["streak_today_reward"] == 400.0
        assert r_streak1.json()["streak_ladder"] == [200.0, 400.0, 600.0, 900.0, 1200.0, 1600.0, 2000.0]

        r_streak_dup = client.post("/api/streak/claim", headers=headers)
        assert r_streak_dup.status_code == 400

        # Unlock Map 2 (15,000 G) -> completes q_map2 -> claim +1,500 GOLD
        r_unlock2 = client.post("/api/maps/2/unlock", headers=headers)
        assert r_unlock2.status_code == 200
        q_map2 = next(q for q in r_unlock2.json()["quests"] if q["id"] == "q_map2")
        assert q_map2["progress"] == 1 and q_map2["claimed"] is False

        r_qclaim = client.post("/api/quests/q_map2/claim", headers=headers)
        assert r_qclaim.status_code == 200
        q_map2_after = next(q for q in r_qclaim.json()["quests"] if q["id"] == "q_map2")
        assert q_map2_after["claimed"] is True
        # Day-1 streak pays 200 Upgrade Gold (was 25), so the unlock spends
        # 175 more Upgrade Gold and leaves 175 more main Gold than before.
        assert r_qclaim.json()["gold_balance"] == pytest.approx(37_200.0, abs=0.1)

        # Support ticket creation
        r_ticket = client.post(
            "/api/support/tickets",
            json={"topic": "Deposit / Withdraw", "message": "Need help verifying my TON transfer"},
            headers=headers,
        )
        assert r_ticket.status_code == 200
        assert r_ticket.json()["ticket_code"].startswith("PF-")
        assert r_ticket.json()["status"] == "OPEN"

        # Initialize second user for S2S ad postback test (avoids 15s cooldown from 7701's ad above)
        r_init2 = client.post(
            "/api/auth/init",
            json={},
            headers={"X-Telegram-User-Id": "7702", "X-Telegram-Username": "s2s_pirate"},
        )
        assert r_init2.status_code == 200

        # The old userid-based GET callback is gone (Batch 3): it
        # credited whoever the caller named, with no ad-session
        # binding. Monetag now calls GET /api/ads/postback with a
        # server-issued ymid.
        r_spoof = client.get("/api/ads/reward?userid=7702&placement=treasure", headers=headers)
        assert r_spoof.status_code == 405

        # S2S postback: session first (ymid issued server-side),
        # then Monetag's valued postback credits without any
        # Telegram headers.
        from src.config.settings import settings

        old_secret = settings.ad_postback_secret
        old_dev_auth = settings.allow_dev_auth
        try:
            settings.ad_postback_secret = "s2s_secret_123"
            settings.allow_dev_auth = True
            headers2 = {"X-Telegram-User-Id": "7702", "X-Telegram-Username": "s2s_pirate"}
            r_s2s_session = client.post(
                "/api/ads/session", json={"placement": "claim"}, headers=headers2
            )
            assert r_s2s_session.status_code == 200
            _ymid = r_s2s_session.json()["ymid"]
            settings.allow_dev_auth = False

            postback = (
                f"/api/ads/postback?ymid={_ymid}&zone_id=12492096"
                "&event_type=impression&reward_event_type=valued&telegram_id=7702"
            )
            r_bad_secret = client.get(postback + "&secret=wrong")
            assert r_bad_secret.status_code == 403

            r_s2s = client.get(postback + "&secret=s2s_secret_123")
            assert r_s2s.status_code == 200
            assert r_s2s.json()["status"] == "credited"

            settings.allow_dev_auth = True
            r_state2 = client.get("/api/state", headers=headers2)
            assert r_state2.json()["ad_claim_credits"] == 1
        finally:
            settings.ad_postback_secret = old_secret
            settings.allow_dev_auth = old_dev_auth
    finally:
        app.dependency_overrides.clear()


def test_withdrawal_requires_10_usdt_total_deposit(db_session):
    state = game_service.init_or_get_user(db_session, telegram_id=424242, username="gate_test")
    assert state.total_deposited_usdt == 0
    assert state.min_deposit_for_withdraw_usdt == 10

    with pytest.raises(HTTPException) as exc:
        game_service.request_withdrawal(
            db_session, telegram_id=424242, network="USDT-BEP20",
            address="0x" + "2" * 40, amount_gold=50_000,
        )
    assert exc.value.status_code == 403
    assert exc.value.detail["code"] == "DEPOSIT_REQUIRED"

    game_service.deposit_usdt(db_session, telegram_id=424242, network="USDT-BEP20", amount_usdt=6, tx_hash="economy_and_protection-4")
    with pytest.raises(HTTPException) as exc:
        game_service.request_withdrawal(
            db_session, telegram_id=424242, network="USDT-BEP20",
            address="0x" + "2" * 40, amount_gold=50_000,
        )
    assert exc.value.detail["code"] == "DEPOSIT_REQUIRED"

    state = game_service.deposit_usdt(db_session, telegram_id=424242, network="USDT-BEP20", amount_usdt=4, tx_hash="economy_and_protection-5")
    assert state.total_deposited_usdt == 10
    state = game_service.request_withdrawal(
        db_session, telegram_id=424242, network="USDT-BEP20",
        address="0x" + "2" * 40, amount_gold=50_000,
    )
    assert state.transactions[0].tx_type == "withdraw"


def test_oxapay_webhook_signature_credit_and_duplicate(db_session, monkeypatch):
    import hashlib
    import hmac as hmac_mod
    import json as json_mod

    from src.config.settings import settings
    from src.services import oxapay

    monkeypatch.setattr(settings, "oxapay_merchant_api_key", "test-merchant-key")
    # Avoid real Telegram notification in tests.
    monkeypatch.setattr(game_service, "_notify_admin", lambda text: None)

    game_service.init_or_get_user(db_session, telegram_id=515151, username="oxapay_test")
    from src.models.entities import DepositAddress
    _u = db_session.query(User).filter_by(telegram_id=515151).one()
    db_session.add(DepositAddress(
        user_id=_u.id, currency="USDT", network="BEP20",
        address="0x" + "a" * 40, order_id="pf_515151_USDT_BEP20",
    ))
    db_session.commit()
    payload = {
        "track_id": "151811887",
        "status": "Paid",
        "type": "static_address",
        "amount": 5.0,
        "value": 4.9,  # net after 2% fee; gross $5 credits full 50,000 Gold
        "currency": "USDT",
        "order_id": "pf_515151_USDT_BEP20",
        "txs": [{"status": "confirmed", "tx_hash": "test-tx-1", "received_amount": 4.98,
                 "value": 5.0, "currency": "USDT", "network": "Binance Smart Chain"}],
    }
    raw = json_mod.dumps(payload).encode()
    good_hmac = hmac_mod.new(b"test-merchant-key", raw, hashlib.sha512).hexdigest()
    assert oxapay.verify_webhook_signature(raw, good_hmac) is True
    assert oxapay.verify_webhook_signature(raw, "0" * 128) is False
    assert oxapay.verify_webhook_signature(raw, None) is False

    result = oxapay.handle_webhook(db_session, payload)
    assert result == {"status": "credited"}
    user = db_session.query(User).filter_by(telegram_id=515151).one()
    assert float(user.gold_balance) == 50_000.0

    # Duplicate delivery must not credit twice.
    result = oxapay.handle_webhook(db_session, payload)
    assert result == {"status": "duplicate"}
    db_session.refresh(user)
    assert float(user.gold_balance) == 50_000.0

    # $1 sent, $0.98 net after OxaPay 2% fee: fee is on us, so the
    # full 10,000 Gold must credit.
    one_dollar = dict(payload, track_id="4", amount=1.0, value=0.98,
                      txs=[{"status": "confirmed", "tx_hash": "test-tx-4"}])
    assert oxapay.handle_webhook(db_session, one_dollar) == {"status": "credited"}
    db_session.refresh(user)
    assert float(user.gold_balance) == 60_000.0
    assert oxapay.handle_webhook(db_session, one_dollar) == {"status": "duplicate"}
    db_session.refresh(user)
    assert float(user.gold_balance) == 60_000.0

    # Below-minimum and unpaid webhooks are ignored.
    small = dict(payload, track_id="2", amount=0.5, value=0.49,
                 txs=[{"status": "confirmed", "tx_hash": "test-tx-2"}])
    assert oxapay.handle_webhook(db_session, small) == {"status": "ignored"}
    unpaid = dict(payload, track_id="3", status="Paying",
                  txs=[{"status": "confirming", "tx_hash": "test-tx-3"}])
    assert oxapay.handle_webhook(db_session, unpaid) == {"status": "ignored"}




def test_wallet_quests_progress_and_claim(db_session):
    from decimal import Decimal as D
    from src.models.entities import Withdrawal

    t0 = datetime(2026, 12, 14, tzinfo=timezone.utc)
    game_service.init_or_get_user(db_session, telegram_id=601, username="wallet_q", now=t0)

    def quest(state, qid):
        return next(q for q in state.quests if q.id == qid)

    state = game_service.deposit_usdt(
        db_session, telegram_id=601, network="USDT-BEP20", amount_usdt=4.2, now=t0, tx_hash="economy_and_protection-6")
    assert quest(state, "q_first_deposit").progress == 1
    assert quest(state, "q_deposit_10").progress == 4.2
    assert quest(state, "q_deposit_10").category == "wallet"
    assert quest(state, "q_deposit_10").unit == "usd"
    assert quest(state, "q_deposits_3").progress == 1

    # Claim first-deposit reward once; second claim is rejected.
    before = state.gold_balance
    state = game_service.claim_quest(db_session, telegram_id=601, quest_id="q_first_deposit", now=t0)
    assert state.gold_balance == before + 1_000
    assert quest(state, "q_first_deposit").claimed is True
    with pytest.raises(HTTPException):
        game_service.claim_quest(db_session, telegram_id=601, quest_id="q_first_deposit", now=t0)

    # $10 total not met yet.
    with pytest.raises(HTTPException):
        game_service.claim_quest(db_session, telegram_id=601, quest_id="q_deposit_10", now=t0)

    game_service.deposit_usdt(
        db_session, telegram_id=601, network="USDT-BEP20", amount_usdt=5.8, now=t0, tx_hash="economy_and_protection-7")
    state = game_service.deposit_usdt(
        db_session, telegram_id=601, network="USDT-BEP20", amount_usdt=1.0, now=t0, tx_hash="economy_and_protection-8")
    assert quest(state, "q_deposit_10").progress == 10
    assert quest(state, "q_deposits_3").progress == 3

    # Pending withdrawal does not count; completed does.
    user = db_session.query(User).filter_by(telegram_id=601).one()
    wd = Withdrawal(user_id=user.id, amount_gold=D("500000"), amount_usdt=D("10"),
                    network="USDT-BEP20", address="0xabc", status="PENDING")
    db_session.add(wd)
    db_session.commit()
    state = game_service.build_game_state(db_session, user, t0)
    assert quest(state, "q_first_withdrawal").progress == 0
    assert quest(state, "q_withdraw_10").progress == 0
    with pytest.raises(HTTPException):
        game_service.claim_quest(db_session, telegram_id=601, quest_id="q_first_withdrawal", now=t0)

    wd.status = "COMPLETED"
    db_session.commit()
    state = game_service.build_game_state(db_session, user, t0)
    assert quest(state, "q_first_withdrawal").progress == 1
    assert quest(state, "q_withdraw_10").progress == 10
    state = game_service.claim_quest(db_session, telegram_id=601, quest_id="q_withdraw_10", now=t0)
    assert quest(state, "q_withdraw_10").claimed is True
