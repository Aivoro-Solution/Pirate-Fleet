"""Tests for the 5 new rewarded ad placements (2026-12-14):
daily_bonus, unlock_discount, free_crew, hold_fill, extra_treasure.
Each checks reward, daily limit and session-token requirement.
"""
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
from src.models.entities import CrewContract, User, UserMap
from src.services import game_service
from src.utils.seed import seed_maps

T0 = datetime(2026, 12, 14, 10, 0, tzinfo=timezone.utc)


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


def _watch(db, tg_id, placement, map_id=None, now=T0):
    """Issue a session and redeem it after the minimum watch time."""
    token = game_service.create_ad_session(
        db, telegram_id=tg_id, placement=placement, map_id=map_id, now=now
    )
    return game_service.process_ad_reward(
        db,
        telegram_id=tg_id,
        placement=placement,
        map_id=map_id,
        session_token=token,
        now=now + timedelta(seconds=30),
    )


def _user(db, tg_id):
    return db.query(User).filter_by(telegram_id=tg_id).one()


def test_daily_bonus_reward_limit_and_token(db_session):
    game_service.init_or_get_user(db_session, telegram_id=901, username="bonus", now=T0)
    # No session token: rejected, no gold.
    with pytest.raises(HTTPException) as exc:
        game_service.process_ad_reward(
            db_session, telegram_id=901, placement="daily_bonus", now=T0
        )
    assert exc.value.status_code == 403
    assert float(_user(db_session, 901).upgrade_gold_balance) == 0.0

    res = _watch(db_session, 901, "daily_bonus")
    assert res.reward_gold == 0.0
    assert res.reward_upgrade_gold == 2000.0
    assert res.state.gold_balance == 0.0
    assert res.state.upgrade_gold_balance == 2000.0
    assert res.state.daily_bonus_ad_count == 1

    # Second time the same day: session issue itself is refused.
    later = T0 + timedelta(minutes=5)
    with pytest.raises(HTTPException) as exc:
        game_service.create_ad_session(
            db_session, telegram_id=901, placement="daily_bonus", now=later
        )
    assert exc.value.status_code == 429


def test_extra_treasure_only_after_five_treasure_ads(db_session):
    game_service.init_or_get_user(db_session, telegram_id=902, username="extra", now=T0)
    # Locked until 5 Treasure Ads are done.
    with pytest.raises(HTTPException):
        game_service.create_ad_session(
            db_session, telegram_id=902, placement="extra_treasure", now=T0
        )
    user = _user(db_session, 902)
    user.daily_treasure_ad_count = 5
    user.daily_ad_count = 5
    user.daily_ad_date = T0.date()
    db_session.commit()

    res = _watch(db_session, 902, "extra_treasure")
    assert res.reward_upgrade_gold == 250.0
    assert res.state.upgrade_gold_balance == 250.0
    assert res.state.daily_extra_treasure_ad_count == 1

    later = T0 + timedelta(minutes=5)
    with pytest.raises(HTTPException) as exc:
        game_service.create_ad_session(
            db_session, telegram_id=902, placement="extra_treasure", now=later
        )
    assert exc.value.status_code == 429


def test_free_crew_adds_20_for_one_hour_and_expires(db_session):
    game_service.init_or_get_user(db_session, telegram_id=903, username="crew", now=T0)
    res = _watch(db_session, 903, "free_crew", map_id=1)
    assert res.free_crew_added == 20
    map_state = res.state.maps[0]
    assert map_state.crew_count == 30  # 10 starter + 20 free
    assert map_state.free_crew_count == 20

    user = _user(db_session, 903)
    contract = (
        db_session.query(CrewContract)
        .filter_by(user_id=user.id, map_id=1, kind="ad_free")
        .one()
    )
    assert contract.quantity == 20

    # After expiry the crew is settled back down.
    after = T0 + timedelta(hours=2)
    state = game_service.build_game_state(db_session, user, after)
    assert state.maps[0].crew_count == 10
    assert state.maps[0].free_crew_count == 0

    # Limit: 2/day.
    user.daily_free_crew_ad_count = 2
    user.daily_ad_date = T0.date()
    user.last_ad_at = None
    db_session.commit()
    with pytest.raises(HTTPException) as exc:
        game_service.create_ad_session(
            db_session, telegram_id=903, placement="free_crew", map_id=1, now=T0
        )
    assert exc.value.status_code == 429


def test_hold_fill_needs_3_ads_then_fills_once_per_day(db_session):
    game_service.init_or_get_user(db_session, telegram_id=904, username="hold", now=T0)
    user = _user(db_session, 904)
    um = db_session.query(UserMap).filter_by(user_id=user.id, map_id=1).one()
    um.stored_unclaimed_gold = Decimal("10")
    um.last_claimed_at = T0
    db_session.commit()

    # No session token: rejected, progress does not move.
    with pytest.raises(HTTPException) as exc:
        game_service.process_ad_reward(
            db_session, telegram_id=904, placement="hold_fill", map_id=1, now=T0
        )
    assert exc.value.status_code == 403
    assert _user(db_session, 904).hold_fill_progress == 0

    # Ads 1-2 only build progress; the Hold is not filled yet.
    now = T0
    for i in range(1, 3):
        res = _watch(db_session, 904, "hold_fill", map_id=1, now=now)
        assert res.hold_fill_progress == i
        assert res.hold_filled is False
        assert res.state.maps[0].total_claimable_gold < res.state.maps[0].hold_capacity
        # Hold Fill ads do not eat into the 8/day rewarded-ad cap.
        assert res.state.daily_ad_count == 0
        now = now + timedelta(seconds=60)

    # 3rd ad fills the current Hold to capacity (never above) and
    # resets progress; one fill per day.
    res = _watch(db_session, 904, "hold_fill", map_id=1, now=now)
    assert res.hold_filled is True
    assert res.hold_fill_progress == 0
    map_state = res.state.maps[0]
    assert map_state.total_claimable_gold == map_state.hold_capacity
    assert res.state.daily_hold_fill_ad_count == 1

    # Already filled today: session issue refused so no ad is wasted.
    later = now + timedelta(minutes=5)
    with pytest.raises(HTTPException) as exc:
        game_service.create_ad_session(
            db_session, telegram_id=904, placement="hold_fill", map_id=1, now=later
        )
    assert exc.value.status_code == 429


def test_hold_fill_15_second_cooldown_and_progress_kept(db_session):
    game_service.init_or_get_user(db_session, telegram_id=907, username="cool", now=T0)
    res = _watch(db_session, 907, "hold_fill", map_id=1, now=T0)
    assert res.hold_fill_progress == 1
    # Reward landed at T0+30s; 14s later the next session is refused...
    with pytest.raises(HTTPException) as exc:
        game_service.create_ad_session(
            db_session, telegram_id=907, placement="hold_fill", map_id=1,
            now=T0 + timedelta(seconds=44),
        )
    assert exc.value.status_code == 429
    # ...and 16s later it is allowed.
    token = game_service.create_ad_session(
        db_session, telegram_id=907, placement="hold_fill", map_id=1,
        now=T0 + timedelta(seconds=46),
    )
    assert token
    # Progress refreshes daily: next day it starts again from 0.
    user = _user(db_session, 907)
    state = game_service.build_game_state(db_session, user, T0 + timedelta(days=1))
    assert state.hold_fill_progress == 0
    assert state.daily_hold_fill_ad_count == 0


def test_hold_fill_refreshes_at_utc_midnight(db_session):
    # T0 is 2026-12-14 10:00 UTC. Use the fill and leave partial progress.
    game_service.init_or_get_user(db_session, telegram_id=909, username="refresh", now=T0)
    res = _watch(db_session, 909, "hold_fill", map_id=1, now=T0)
    assert res.hold_fill_progress == 1
    user = _user(db_session, 909)
    user.daily_hold_fill_ad_count = 1
    # Progress lives per harbor now (audit Low).
    um = db_session.query(UserMap).filter_by(user_id=user.id, map_id=1).one()
    um.hold_fill_progress = 2
    db_session.commit()
    # 2026-12-14 23:59 UTC: still the same UTC day, no refresh.
    state = game_service.build_game_state(
        db_session, user, datetime(2026, 12, 14, 23, 59, tzinfo=timezone.utc)
    )
    assert state.hold_fill_progress == 2
    assert state.daily_hold_fill_ad_count == 1
    # 2026-12-15 00:01 UTC: daily refresh.
    state = game_service.build_game_state(
        db_session, user, datetime(2026, 12, 15, 0, 1, tzinfo=timezone.utc)
    )
    assert state.hold_fill_progress == 0
    assert state.daily_hold_fill_ad_count == 0
    # And the fill can be earned again on the new day.
    res = _watch(
        db_session, 909, "hold_fill", map_id=1,
        now=datetime(2026, 12, 15, 0, 2, tzinfo=timezone.utc),
    )
    assert res.hold_fill_progress == 1


def test_hold_fill_refused_when_hold_already_full(db_session):
    game_service.init_or_get_user(db_session, telegram_id=908, username="full", now=T0)
    user = _user(db_session, 908)
    um = db_session.query(UserMap).filter_by(user_id=user.id, map_id=1).one()
    um.stored_unclaimed_gold = Decimal("100000")
    um.last_claimed_at = T0
    db_session.commit()
    with pytest.raises(HTTPException) as exc:
        game_service.create_ad_session(
            db_session, telegram_id=908, placement="hold_fill", map_id=1, now=T0
        )
    assert exc.value.status_code == 400


def test_unlock_discount_server_side_one_time(db_session):
    game_service.init_or_get_user(db_session, telegram_id=905, username="disc", now=T0)
    user = _user(db_session, 905)
    user.gold_balance = Decimal("20000")
    db_session.commit()

    # Without watching an ad there is no discount to use.
    with pytest.raises(HTTPException):
        game_service.unlock_map(
            db_session, telegram_id=905, map_id=2, use_discount=True, now=T0
        )

    res = _watch(db_session, 905, "unlock_discount", map_id=2)
    assert res.discount_map_id == 2
    map2 = res.state.maps[1]
    assert map2.unlock_discount_active is True
    assert map2.discounted_unlock_cost == 12000  # 15,000 - 20%

    # Wrong map cannot use it.
    with pytest.raises(HTTPException):
        game_service.unlock_map(
            db_session, telegram_id=905, map_id=3, use_discount=True, now=T0
        )

    state = game_service.unlock_map(
        db_session, telegram_id=905, map_id=2, use_discount=True, now=T0 + timedelta(minutes=2)
    )
    assert state.gold_balance == 8000.0  # 20,000 - 12,000
    assert state.maps[1].unlocked is True
    # Discount cleared after use.
    user = _user(db_session, 905)
    assert user.unlock_discount_map_id is None


def test_unlock_discount_expires(db_session):
    game_service.init_or_get_user(db_session, telegram_id=906, username="exp", now=T0)
    user = _user(db_session, 906)
    user.gold_balance = Decimal("20000")
    db_session.commit()
    _watch(db_session, 906, "unlock_discount", map_id=2)
    with pytest.raises(HTTPException):
        game_service.unlock_map(
            db_session,
            telegram_id=906,
            map_id=2,
            use_discount=True,
            now=T0 + timedelta(minutes=11),
        )
