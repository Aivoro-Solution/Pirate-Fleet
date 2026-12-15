import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.config.database import Base
from src.models.entities import CrewContract, QuestClaim, User, UserMap
from src.services import game_service
from src.utils.seed import seed_maps

T0 = datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc)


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


def _quest(state, qid="q_name_flag"):
    return next(q for q in state.quests if q.id == qid)


def _crew(db, telegram_id, map_id=1):
    user = db.query(User).filter_by(telegram_id=telegram_id).one()
    um = db.query(UserMap).filter_by(user_id=user.id, map_id=map_id).one()
    return user, um


def test_name_flag_quest_grants_10_crew_with_90_day_contract(db_session):
    state = game_service.init_or_get_user(
        db_session, telegram_id=701, username="cap",
        first_name="Lalit", last_name="@PirateFleetX_bot", now=T0,
    )
    q = _quest(state)
    assert q.title == "Fly the Pirate Flag"
    assert q.reward_type == "crew" and q.reward_gold == 10
    assert q.progress == 1 and q.claimed is False

    _, um = _crew(db_session, 701)
    before = um.crew_count
    state = game_service.claim_quest(
        db_session, telegram_id=701, quest_id="q_name_flag", now=T0,
        first_name="Lalit", last_name="@piratefleetx_bot", map_id=1,
    )
    _, um = _crew(db_session, 701)
    assert um.crew_count == before + 10
    assert _quest(state).claimed is True

    contract = (
        db_session.query(CrewContract)
        .filter_by(user_id=um.user_id, map_id=1, kind="name_flag")
        .one()
    )
    assert contract.quantity == 10
    assert contract.is_permanent is False
    assert contract.expires_at.replace(tzinfo=timezone.utc) == T0 + timedelta(days=90)


def test_name_flag_quest_without_name_in_name_is_rejected(db_session):
    game_service.init_or_get_user(
        db_session, telegram_id=702, username="cap2",
        first_name="Plain", last_name="Captain", now=T0,
    )
    _, um = _crew(db_session, 702)
    before = um.crew_count
    with pytest.raises(HTTPException) as exc:
        game_service.claim_quest(
            db_session, telegram_id=702, quest_id="q_name_flag", now=T0,
            first_name="Plain", last_name="Captain", map_id=1,
        )
    assert "@PirateFleetX_bot" in exc.value.detail
    assert "reopen the game" in exc.value.detail
    _, um = _crew(db_session, 702)
    assert um.crew_count == before
    assert db_session.query(QuestClaim).count() == 0


def test_name_flag_quest_cannot_be_claimed_twice(db_session):
    game_service.init_or_get_user(
        db_session, telegram_id=703, username="cap3",
        first_name="PirateFleetX_bot", last_name=None, now=T0,
    )
    game_service.claim_quest(
        db_session, telegram_id=703, quest_id="q_name_flag", now=T0,
        first_name="PirateFleetX_bot", last_name=None, map_id=1,
    )
    _, um = _crew(db_session, 703)
    before = um.crew_count
    with pytest.raises(HTTPException) as exc:
        game_service.claim_quest(
            db_session, telegram_id=703, quest_id="q_name_flag", now=T0,
            first_name="PirateFleetX_bot", last_name=None, map_id=1,
        )
    assert "already claimed" in exc.value.detail
    _, um = _crew(db_session, 703)
    assert um.crew_count == before


def test_name_flag_quest_blocked_when_harbor_has_no_room(db_session):
    game_service.init_or_get_user(
        db_session, telegram_id=704, username="cap4",
        first_name="Cap", last_name="@PirateFleetX_bot", now=T0,
    )
    user, um = _crew(db_session, 704)
    um.crew_count = 45  # Small Harbor max is 50, only 5 slots free
    db_session.commit()
    with pytest.raises(HTTPException) as exc:
        game_service.claim_quest(
            db_session, telegram_id=704, quest_id="q_name_flag", now=T0,
            first_name="Cap", last_name="@PirateFleetX_bot", map_id=1,
        )
    assert "does not have room" in exc.value.detail
    _, um = _crew(db_session, 704)
    assert um.crew_count == 45
    # Quest is not wasted: no claim row was written.
    assert db_session.query(QuestClaim).filter_by(user_id=user.id).count() == 0


def _claim_flag(db, telegram_id):
    game_service.init_or_get_user(
        db, telegram_id=telegram_id, username=f"cap{telegram_id}",
        first_name="Cap", last_name="@PirateFleetX_bot", now=T0,
    )
    game_service.claim_quest(
        db, telegram_id=telegram_id, quest_id="q_name_flag", now=T0,
        first_name="Cap", last_name="@PirateFleetX_bot", map_id=1,
    )


def test_name_removed_removes_quest_crew_and_resets_claim(db_session):
    _claim_flag(db_session, 711)
    user, um = _crew(db_session, 711)
    # normal hired crew on the same harbor must survive
    db_session.add(CrewContract(
        user_id=user.id, map_id=1, quantity=5, kind="hire",
        is_permanent=False, hired_at=T0,
        expires_at=T0 + timedelta(days=90), settled_expired=False,
    ))
    um.crew_count += 5
    db_session.commit()
    before = um.crew_count

    result = game_service.enforce_name_flag_quest(
        db_session, fetch_name=lambda tid: ("Cap", "Plain"), now=T0 + timedelta(hours=6)
    )
    assert result["removed"] == 1
    _, um = _crew(db_session, 711)
    assert um.crew_count == before - 10
    assert db_session.query(QuestClaim).filter_by(quest_id="q_name_flag").count() == 0
    kinds = [c.kind for c in db_session.query(CrewContract).filter_by(user_id=user.id)]
    assert "name_flag" not in kinds and "hire" in kinds

    # re-adding the name lets them claim again
    game_service.claim_quest(
        db_session, telegram_id=711, quest_id="q_name_flag", now=T0 + timedelta(hours=7),
        first_name="Cap", last_name="@PirateFleetX_bot", map_id=1,
    )
    _, um = _crew(db_session, 711)
    assert um.crew_count == before


def test_name_kept_and_lookup_failure_change_nothing(db_session):
    _claim_flag(db_session, 712)
    _, um = _crew(db_session, 712)
    before = um.crew_count

    result = game_service.enforce_name_flag_quest(
        db_session, fetch_name=lambda tid: ("Cap", "@piratefleetx_bot"), now=T0 + timedelta(hours=6)
    )
    assert result["removed"] == 0 and result["checked"] == 1

    result = game_service.enforce_name_flag_quest(
        db_session, fetch_name=lambda tid: None, now=T0 + timedelta(hours=12)
    )
    assert result["removed"] == 0 and result["skipped"] == 1

    _, um = _crew(db_session, 712)
    assert um.crew_count == before
    assert db_session.query(QuestClaim).filter_by(quest_id="q_name_flag").count() == 1
