import hashlib
import hmac
import logging
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from decimal import ROUND_FLOOR, Decimal
from fastapi import HTTPException, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from src.config.settings import settings
from src.models.entities import (
    AdSession,
    AdView,
    ClaimLog,
    CrewContract,
    MapConfig,
    QuestClaim,
    ReferralCommission,
    SupportTicket,
    TonDepositIntent,
    TreasuryLedger,
    User,
    UserMap,
    WalletTransaction,
    Withdrawal,
)
from src.models.schemas import (
    AdRewardResponse,
    ClaimResponse,
    GameStateResponse,
    LeaderboardEntryResponse,
    LeaderboardResponse,
    MapStateResponse,
    QuestStateResponse,
    ReferralFriendResponse,
    SupportTicketResponse,
    DepositHistoryEntry,
    TransactionResponse,
    WalletHistoryResponse,
    WithdrawalHistoryEntry,
    TreasuryEntryResponse,
)
from src.services.economy import (
    AD_COOLDOWN_SECONDS,
    BOOST_DURATION_SECONDS,
    BOOST_ELIGIBLE_MAP_IDS,
    CREW_CONTRACT_DAYS,
    DEPOSIT_GOLD_PER_USDT,
    FREE_DAILY_CLAIM_LIMIT,
    DAILY_BONUS_AD_REWARD_GOLD,
    EXTRA_TREASURE_AD_REWARD_GOLD,
    FREE_CREW_AD_CREW,
    FREE_CREW_AD_DURATION_SECONDS,
    MAX_BOOST_ADS_PER_DAY,
    MAX_DAILY_BONUS_ADS_PER_DAY,
    MAX_EXTRA_TREASURE_ADS_PER_DAY,
    MAX_FREE_CREW_ADS_PER_DAY,
    HOLD_FILL_AD_COOLDOWN_SECONDS,
    HOLD_FILL_ADS_REQUIRED,
    MAX_HOLD_FILLS_PER_DAY,
    MAX_HOLD_LEVEL,
    MAX_TOTAL_ADS_PER_DAY,
    MAX_TREASURE_ADS_PER_DAY,
    MIN_DEPOSIT_USDT,
    MIN_PARTNER_TRANSFER_GOLD,
    MIN_DEPOSIT_FOR_WITHDRAW_USDT,
    MIN_NET_WITHDRAW_USDT,
    MIN_WITHDRAW_GOLD,
    is_owner,
    REFERRAL_CLAIM_COMMISSION_RATE,
    REFERRAL_COMMISSION_WINDOW_DAYS,
    REFERRAL_DEPOSIT_COMMISSION_RATE,
    REFERRAL_IP_FLAG_THRESHOLD,
    REFERRAL_REQUIRED_CLAIMS_FOR_BONUS,
    REFERRAL_SIGNUP_BONUS_GOLD,
    STREAK_LADDER_UPGRADE_GOLD,
    TREASURE_AD_REWARD_GOLD,
    UNLOCK_DISCOUNT_RATE,
    UNLOCK_DISCOUNT_TTL_SECONDS,
    TREASURY_ADMIN_MARGIN_PCT,
    TREASURY_PRIZE_POOL_PCT,
    TREASURY_REFERRAL_POOL_PCT,
    WITHDRAW_COOLDOWN_SECONDS,
    WITHDRAWAL_NETWORK_FEES_USDT,
    WITHDRAW_GOLD_PER_USDT,
    calc_bulk_crew_cost,
    calc_fill_duration_hours,
    calc_hold_capacity,
    calc_hold_upgrade_cost,
    calc_max_affordable_crew,
    compute_pending_gold,
    ensure_utc,
    snapshot_accrue_user_map,
    split_claim_80_20,
    split_spend_balances,
    to_gold_decimal,
    to_usdt_decimal,
)

BOT_DEEP_LINK_BASE = "https://t.me/piratefleetx_bot?start=ref_"

QUEST_CATALOG: list[dict] = [
    {
        "id": "q1",
        "title": "First Haul of Booty",
        "description": "Claim your ship chest 1 time at any harbor",
        "reward_gold": 100,
        "reward_type": "gold",
        "target": 1,
        "icon": "coins",
    },
    {
        "id": "q_name_flag",
        "title": "Fly the Pirate Flag",
        "description": "Add @PirateFleetX_bot to your Telegram name and claim 10 extra crew members. Keep it in your name — removing it removes the 10 crew.",
        "reward_gold": 10,
        "reward_type": "crew",
        "target": 1,
        "icon": "users",
    },
    {
        "id": "q_map2",
        "title": "Open Skull Island (2/6)",
        "description": "Unlock Skull Island harbor to claim Gold",
        "reward_gold": 1_500,
        "reward_type": "gold",
        "target": 1,
        "icon": "compass",
    },
    {
        "id": "q_map3",
        "title": "Open Tortuga Port (3/6)",
        "description": "Unlock Tortuga Port harbor to claim Gold",
        "reward_gold": 5_000,
        "reward_type": "gold",
        "target": 1,
        "icon": "compass",
    },
    {
        "id": "q_map4",
        "title": "Open Kraken Bay (4/6)",
        "description": "Unlock Kraken Bay harbor to claim Gold",
        "reward_gold": 15_000,
        "reward_type": "gold",
        "target": 1,
        "icon": "compass",
    },
    {
        "id": "q_map5",
        "title": "Open Ghost Fleet (5/6)",
        "description": "Unlock Ghost Fleet harbor to claim Gold",
        "reward_gold": 40_000,
        "reward_type": "gold",
        "target": 1,
        "icon": "compass",
    },
    {
        "id": "q_map6",
        "title": "Conquer El Dorado (6/6)",
        "description": "Unlock the final El Dorado harbor for massive Gold",
        "reward_gold": 100_000,
        "reward_type": "gold",
        "target": 1,
        "icon": "compass",
    },
    {
        "id": "q2",
        "title": "Expand the Crew",
        "description": "Hire at least 20 pirates on any harbor",
        "reward_gold": 250,
        "reward_type": "upgrade_gold",
        "target": 20,
        "icon": "users",
    },
    {
        "id": "q_crew50",
        "title": "Full Battle Crew",
        "description": "Command 50 pirates on any single harbor",
        "reward_gold": 1_000,
        "reward_type": "gold",
        "target": 50,
        "icon": "users",
    },
    {
        "id": "q4",
        "title": "Reinforce Cargo Hold",
        "description": "Upgrade any Cargo Hold to Level 2+",
        "reward_gold": 150,
        "reward_type": "upgrade_gold",
        "target": 2,
        "icon": "anchor",
    },
    {
        "id": "q_hold5",
        "title": "Master Shipwright",
        "description": "Upgrade any Cargo Hold to Level 5+",
        "reward_gold": 2_500,
        "reward_type": "gold",
        "target": 5,
        "icon": "anchor",
    },
    {
        "id": "q_claims10",
        "title": "Seasoned Raider",
        "description": "Complete 10 total Hold Booty claims",
        "reward_gold": 500,
        "reward_type": "gold",
        "target": 10,
        "icon": "coins",
    },
    {
        "id": "q_ads3",
        "title": "Treasure Explorer",
        "description": "Watch 3 rewarded ads",
        "reward_gold": 300,
        "reward_type": "upgrade_gold",
        "target": 3,
        "icon": "coins",
    },
    {
        "id": "q_first_deposit",
        "title": "First Deposit",
        "description": "Make your first confirmed deposit",
        "reward_gold": 1_000,
        "reward_type": "gold",
        "target": 1,
        "icon": "wallet",
        "category": "wallet",
        "unit": "count",
    },
    {
        "id": "q_deposit_10",
        "title": "Deposit $10 Total",
        "description": "Deposit a total of $10 across all deposits",
        "reward_gold": 2_500,
        "reward_type": "gold",
        "target": 10,
        "icon": "wallet",
        "category": "wallet",
        "unit": "usd",
    },
    {
        "id": "q_deposit_50",
        "title": "Deposit $50 Total",
        "description": "Deposit a total of $50 across all deposits",
        "reward_gold": 10_000,
        "reward_type": "gold",
        "target": 50,
        "icon": "wallet",
        "category": "wallet",
        "unit": "usd",
    },
    {
        "id": "q_deposits_3",
        "title": "Make 3 Deposits",
        "description": "Complete 3 separate confirmed deposits",
        "reward_gold": 2_000,
        "reward_type": "gold",
        "target": 3,
        "icon": "wallet",
        "category": "wallet",
        "unit": "count",
    },
    {
        "id": "q_first_withdrawal",
        "title": "First Withdrawal",
        "description": "Complete your first withdrawal payout",
        "reward_gold": 1_000,
        "reward_type": "gold",
        "target": 1,
        "icon": "wallet",
        "category": "wallet",
        "unit": "count",
    },
    {
        "id": "q_withdraw_10",
        "title": "Withdraw $10 Total",
        "description": "Withdraw a total of $10 in completed payouts",
        "reward_gold": 2_500,
        "reward_type": "gold",
        "target": 10,
        "icon": "wallet",
        "category": "wallet",
        "unit": "usd",
    },
]

_MAP_UNLOCK_QUEST_MAP = {
    "q_map2": 2,
    "q_map3": 3,
    "q_map4": 4,
    "q_map5": 5,
    "q_map6": 6,
}


def _wallet_quest_stats(db: Session, user_id: int) -> dict[str, float]:
    """Real deposit/withdrawal totals for wallet quests.

    Deposits count only confirmed wallet_transactions; withdrawals count
    only COMPLETED payouts, so a pending request never completes a quest.
    """
    dep_count, dep_total = db.execute(
        select(
            func.count(WalletTransaction.id),
            func.coalesce(func.sum(WalletTransaction.amount_usdt), 0),
        ).where(
            WalletTransaction.user_id == user_id,
            WalletTransaction.tx_type == "deposit",
            WalletTransaction.status == "Confirmed",
        )
    ).one()
    wd_count, wd_total = db.execute(
        select(
            func.count(Withdrawal.id),
            func.coalesce(func.sum(Withdrawal.amount_usdt), 0),
        ).where(
            Withdrawal.user_id == user_id,
            Withdrawal.status == "COMPLETED",
        )
    ).one()
    return {
        "deposit_count": int(dep_count or 0),
        "deposit_total_usd": float(Decimal(dep_total)),
        "withdraw_count": int(wd_count or 0),
        "withdraw_total_usd": float(Decimal(wd_total)),
    }


_WALLET_QUEST_STAT = {
    "q_first_deposit": "deposit_count",
    "q_deposits_3": "deposit_count",
    "q_deposit_10": "deposit_total_usd",
    "q_deposit_50": "deposit_total_usd",
    "q_first_withdrawal": "withdraw_count",
    "q_withdraw_10": "withdraw_total_usd",
}


NAME_FLAG_QUEST_ID = "q_name_flag"
NAME_FLAG_CREW_REWARD = 10


def _has_pirate_flag(first_name: str | None, last_name: str | None) -> bool:
    """True when the Telegram display name carries @PirateFleetX_bot."""
    name = f"{first_name or ''} {last_name or ''}".lower()
    return "piratefleetx_bot" in name


NAME_FLAG_CONTRACT_KINDS = ("name_flag", "quest")  # "quest" = pre-tracking claims


def _fetch_telegram_name(telegram_id: int) -> tuple[str | None, str | None] | None:
    """Current Telegram display name via bot getChat.

    Returns None on any failure (blocked bot, network, API error) so the
    caller never removes crew on an uncertain result.
    """
    if not settings.telegram_bot_token:
        return None
    try:
        import httpx

        resp = httpx.get(
            f"https://api.telegram.org/bot{settings.telegram_bot_token}/getChat",
            params={"chat_id": telegram_id},
            timeout=15,
        )
        data = resp.json()
        if not data.get("ok"):
            return None
        chat = data.get("result") or {}
        return chat.get("first_name"), chat.get("last_name")
    except Exception:
        return None


def enforce_name_flag_quest(db: Session, fetch_name=None, now: datetime | None = None) -> dict:
    """6-hourly check: claimants who removed @PirateFleetX_bot from their
    Telegram name lose the 10 quest crew and the quest resets so they can
    claim again after re-adding it. Failed lookups change nothing."""
    fetch_name = fetch_name or _fetch_telegram_name
    now = now or _now_utc()
    claims = db.execute(
        select(QuestClaim).where(QuestClaim.quest_id == NAME_FLAG_QUEST_ID)
    ).scalars().all()
    result = {"checked": 0, "removed": 0, "skipped": 0}
    for claim in claims:
        user = db.get(User, claim.user_id)
        if user is None:
            continue
        name = fetch_name(user.telegram_id)
        if name is None:
            result["skipped"] += 1
            continue
        result["checked"] += 1
        first_name, last_name = name
        user.first_name = first_name
        user.last_name = last_name
        if _has_pirate_flag(first_name, last_name):
            continue
        contracts = db.execute(
            select(CrewContract).where(
                CrewContract.user_id == user.id,
                CrewContract.kind.in_(NAME_FLAG_CONTRACT_KINDS),
                CrewContract.settled_expired.is_(False),
            ).with_for_update()
        ).scalars().all()
        for contract in contracts:
            user_map = _lock_user_map(db, user.id, contract.map_id)
            map_cfg = db.get(MapConfig, contract.map_id)
            if user_map is not None and map_cfg is not None:
                _settle_expired_contracts(db, user_map, map_cfg, now)
                snapshot_accrue_user_map(user_map, map_cfg, now)
                user_map.crew_count = max(
                    map_cfg.free_initial_crew, user_map.crew_count - contract.quantity
                )
            db.delete(contract)
        db.delete(claim)
        result["removed"] += 1
    db.commit()
    return result


def _compute_quest_progress(
    quest_id: str,
    user: User,
    user_maps: list[UserMap],
    unlocked_ids: set[int],
    wallet_stats: dict[str, float] | None = None,
) -> float:
    if quest_id in _WALLET_QUEST_STAT:
        if not wallet_stats:
            return 0
        return wallet_stats[_WALLET_QUEST_STAT[quest_id]]
    if quest_id in _MAP_UNLOCK_QUEST_MAP:
        return 1 if _MAP_UNLOCK_QUEST_MAP[quest_id] in unlocked_ids else 0
    if quest_id in ("q1", "q_claims10"):
        return user.total_claim_count
    if quest_id in ("q2", "q_crew50"):
        return max((um.crew_count for um in user_maps), default=0)
    if quest_id in ("q4", "q_hold5"):
        return max((um.hold_level for um in user_maps), default=1)
    if quest_id == "q_ads3":
        return user.total_ad_count
    if quest_id == NAME_FLAG_QUEST_ID:
        return 1 if _has_pirate_flag(user.first_name, user.last_name) else 0
    return 0


def _build_quest_states(
    db: Session,
    user: User,
    user_maps: list[UserMap],
    unlocked_ids: set[int],
) -> list[QuestStateResponse]:
    claimed_ids = set(
        db.execute(select(QuestClaim.quest_id).where(QuestClaim.user_id == user.id)).scalars().all()
    )
    wallet_stats = _wallet_quest_stats(db, user.id)
    items: list[QuestStateResponse] = []
    for cfg in QUEST_CATALOG:
        raw_prog = _compute_quest_progress(
            cfg["id"], user, user_maps, unlocked_ids, wallet_stats
        )
        items.append(
            QuestStateResponse(
                id=cfg["id"],
                title=cfg["title"],
                description=cfg["description"],
                reward_gold=float(cfg["reward_gold"]),
                reward_type=cfg["reward_type"],
                progress=round(min(cfg["target"], raw_prog), 2),
                target=cfg["target"],
                claimed=cfg["id"] in claimed_ids,
                icon=cfg["icon"],
                category=cfg.get("category", "milestone"),
                unit=cfg.get("unit", "count"),
            )
        )
    return items


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _reset_daily_counters_if_needed(user: User, now: datetime) -> None:
    # Daily counters refresh at midnight UTC.
    today = ensure_utc(now).date()
    if user.daily_claim_date != today:
        user.daily_claim_date = today
        user.daily_claim_count = 0
    if user.daily_ad_date != today:
        user.daily_ad_date = today
        user.daily_ad_count = 0
        user.daily_treasure_ad_count = 0
        user.daily_boost_ad_count = 0
        user.daily_bonus_ad_count = 0
        user.daily_free_crew_ad_count = 0
        user.daily_hold_fill_ad_count = 0
        user.daily_extra_treasure_ad_count = 0
        # Instant Hold Fill refreshes daily: yesterday's partial
        # progress and cooldown do not carry into the new day.
        # Progress now lives per harbor on user_maps and resets
        # lazily by its UTC date stamp; the legacy user-level
        # columns are kept at zero.
        user.hold_fill_progress = 0
        user.hold_fill_last_ad_at = None
    # Ad claim credits expire at UTC midnight (audit Low): credits
    # earned on an earlier UTC day never unlock a later day's claims.
    if user.ad_claim_credits_date != today:
        user.ad_claim_credits = 0
        user.ad_claim_credits_date = today


def _lock_user(db: Session, telegram_id: int) -> User:
    user = db.execute(
        select(User).where(User.telegram_id == telegram_id).with_for_update()
    ).scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not initialized")
    return user


def _lock_user_map(db: Session, user_id: int, map_id: int) -> UserMap | None:
    return db.execute(
        select(UserMap)
        .where(UserMap.user_id == user_id, UserMap.map_id == map_id)
        .with_for_update()
    ).scalar_one_or_none()


def _streak_state(user: User, now: datetime) -> dict:
    """7-day check-in streak state derived from the stored columns.

    Storage semantics are unchanged from the original streak mechanic:
    ``daily_streak`` is (consecutive days claimed including the last
    claim) + 1, and ``daily_streak_claimed_date`` is the UTC date of
    the last claim. Existing players therefore keep their running
    streak under the new ladder with no migration: a player whose last
    claim was yesterday continues at the next ladder day, a player who
    missed exactly yesterday can restore with one rewarded ad, and a
    longer gap restarts at Day 1.
    """
    today = ensure_utc(now).date()
    claimed_date = user.daily_streak_claimed_date
    claimed_today = claimed_date == today
    if claimed_date is None:
        consecutive = 0
        broken_days = 0
        gap_days = None
    else:
        gap_days = (today - claimed_date).days
        stored_consecutive = max(0, user.daily_streak - 1)
        # Claimed today or yesterday: the run is alive. Exactly one
        # missed day (gap 2): the run is broken for today's claim
        # (Day 1) but one rewarded ad can bridge it back. Longer gaps
        # restart at Day 1 with no restore.
        consecutive = stored_consecutive if gap_days <= 1 else 0
        broken_days = stored_consecutive if gap_days == 2 else 0
    today_day = (consecutive % 7) + 1
    restore_available = (
        gap_days == 2
        and broken_days > 0
        and not claimed_today
        and user.streak_restore_date != today
    )
    return {
        "consecutive_days": consecutive,
        "broken_days": broken_days,
        "today_day": today_day,
        "today_reward": STREAK_LADDER_UPGRADE_GOLD[today_day - 1],
        "claimed_today": claimed_today,
        "restore_available": restore_available,
        "gap_days": gap_days,
    }


def _credit_referral_commission(
    db: Session,
    referrer: User,
    friend: User,
    source_type: str,
    source_ref: str,
    amount: Decimal,
    now: datetime,
) -> Decimal:
    """Credit one referral earning to the referrer's main Gold balance.

    Idempotent: the (friend, source_type, source_ref) ledger key means
    reprocessing the same claim or deposit credits nothing twice.
    Returns the amount actually credited (0 when already recorded).
    """
    amount = to_gold_decimal(amount)
    if amount <= 0:
        return Decimal("0")
    existing = db.execute(
        select(ReferralCommission).where(
            ReferralCommission.friend_id == friend.id,
            ReferralCommission.source_type == source_type,
            ReferralCommission.source_ref == source_ref,
        )
    ).scalar_one_or_none()
    if existing is not None:
        return Decimal("0")
    db.add(
        ReferralCommission(
            referrer_id=referrer.id,
            friend_id=friend.id,
            source_type=source_type,
            source_ref=source_ref,
            amount_gold=amount,
            credited_to="gold",
            created_at=now,
        )
    )
    # Flush so the unique ledger key is visible to any repeat credit in
    # the same session/transaction, not only after commit.
    db.flush()
    referrer.gold_balance = Decimal(referrer.gold_balance) + amount
    return amount


def backfill_referral_bonus_ledger(db: Session) -> int:
    """Record pre-ledger signup bonuses in the referral ledger.

    Friends whose +50 Gold bonus was already paid into partner_balance
    before the ledger existed get a 'partner_legacy' row so their
    per-friend total is honest; no balance moves. Idempotent.
    """
    friends = db.execute(
        select(User).where(
            User.referral_bonus_paid.is_(True),
            User.referred_by_id.is_not(None),
        )
    ).scalars().all()
    added = 0
    for friend in friends:
        existing = db.execute(
            select(ReferralCommission).where(
                ReferralCommission.friend_id == friend.id,
                ReferralCommission.source_type == "bonus",
                ReferralCommission.source_ref == "signup_bonus",
            )
        ).scalar_one_or_none()
        if existing is None:
            db.add(
                ReferralCommission(
                    referrer_id=friend.referred_by_id,
                    friend_id=friend.id,
                    source_type="bonus",
                    source_ref="signup_bonus",
                    # Historical amount: legacy bonuses were paid at 50 Gold
                    # before the bonus rose to 500; record what was paid.
                    amount_gold=Decimal("50"),
                    credited_to="partner_legacy",
                    created_at=ensure_utc(friend.created_at),
                )
            )
            added += 1
    if added:
        db.commit()
    return added


def _friend_responses(
    friends: list[User], friend_earnings: dict[int, dict[str, Decimal]]
) -> list[ReferralFriendResponse]:
    """Per-friend referral rows whose total always equals the breakdown.

    Each part is rounded first and the total is the sum of the rounded
    parts, so Bonus + Claims + Deposits can never disagree with the
    row total (legacy partner bonuses sit in the bonus part).
    """
    rows: list[ReferralFriendResponse] = []
    for f in friends:
        bucket = friend_earnings.get(f.id, {})
        bonus_gold = round(float(bucket.get("bonus", Decimal("0"))), 4)
        claim_gold = round(float(bucket.get("claim", Decimal("0"))), 4)
        deposit_gold = round(float(bucket.get("deposit", Decimal("0"))), 4)
        rows.append(
            ReferralFriendResponse(
                telegram_id=f.telegram_id,
                username=f.username,
                claims_completed=f.total_claim_count,
                bonus_unlocked=f.referral_bonus_paid,
                flagged=f.referral_flagged,
                joined_at=f.created_at,
                earnings_gold=round(bonus_gold + claim_gold + deposit_gold, 4),
                bonus_gold=bonus_gold,
                claim_commission_gold=claim_gold,
                deposit_commission_gold=deposit_gold,
            )
        )
    return rows


def _parse_referrer_telegram_id(referral_code: str | None) -> int | None:
    if not referral_code:
        return None
    cleaned = referral_code.strip()
    if cleaned.startswith("ref_"):
        cleaned = cleaned[4:]
    if cleaned.isdigit():
        return int(cleaned)
    return None


def _is_free_tier_user(user_maps: list[UserMap]) -> bool:
    unlocked_ids = {um.map_id for um in user_maps}
    return unlocked_ids == {1}


def _settle_expired_contracts(
    db: Session,
    user_map: UserMap,
    map_cfg: MapConfig,
    now: datetime,
) -> bool:
    """
    Settle any 90-day crew contracts that expired <= now:
    chronologically accrue loot up to each contract's expires_at, then reduce crew_count.
    """
    now_utc = ensure_utc(now)
    expired = db.execute(
        select(CrewContract)
        .where(
            CrewContract.user_id == user_map.user_id,
            CrewContract.map_id == user_map.map_id,
            CrewContract.is_permanent.is_(False),
            CrewContract.settled_expired.is_(False),
            CrewContract.expires_at <= now_utc,
        )
        .order_by(CrewContract.expires_at.asc())
        .with_for_update()
    ).scalars().all()

    if not expired:
        return False

    for contract in expired:
        exp_at = ensure_utc(contract.expires_at) if contract.expires_at else now_utc
        if exp_at > ensure_utc(user_map.last_claimed_at):
            snapshot_accrue_user_map(user_map, map_cfg, exp_at)
        user_map.crew_count = max(map_cfg.free_initial_crew, user_map.crew_count - contract.quantity)
        contract.settled_expired = True

    return True


def _total_deposited_usdt(db: Session, user_id: int) -> Decimal:
    total = db.execute(
        select(func.coalesce(func.sum(WalletTransaction.amount_usdt), 0)).where(
            WalletTransaction.user_id == user_id,
            WalletTransaction.tx_type == "deposit",
            WalletTransaction.status == "Confirmed",
        )
    ).scalar_one()
    return Decimal(total)

def _compute_withdraw_cooldown_seconds(db: Session, user_id: int, now: datetime) -> int:
    """24h cooldown measured from the last COMPLETED payout's
    completion time (audit M1). A PENDING withdrawal blocks new
    requests outright (see request_withdrawal), so it never needs to
    feed the cooldown clock."""
    cutoff = ensure_utc(now) - timedelta(seconds=WITHDRAW_COOLDOWN_SECONDS)
    latest = db.execute(
        select(Withdrawal)
        .where(
            Withdrawal.user_id == user_id,
            Withdrawal.status == "COMPLETED",
            Withdrawal.completed_at > cutoff,
        )
        .order_by(Withdrawal.completed_at.desc())
        .limit(1)
    ).scalar_one_or_none()
    if latest is None or latest.completed_at is None:
        return 0
    unlock_at = ensure_utc(latest.completed_at) + timedelta(seconds=WITHDRAW_COOLDOWN_SECONDS)
    return max(0, int((unlock_at - ensure_utc(now)).total_seconds()))


def _today_withdrawn_usdt(db: Session, user_id: int, now: datetime) -> Decimal:
    """UTC-day withdrawal total for the daily limit (audit M1): payouts
    completed today plus requests still pending from today."""
    day_start = ensure_utc(now).replace(hour=0, minute=0, second=0, microsecond=0)
    day_end = day_start + timedelta(days=1)
    rows = db.execute(
        select(Withdrawal).where(
            Withdrawal.user_id == user_id,
            Withdrawal.status.in_(("COMPLETED", "PENDING")),
        )
    ).scalars().all()
    total = Decimal("0")
    for w in rows:
        if w.status == "COMPLETED":
            when = w.completed_at or w.created_at
        else:
            when = w.created_at
        if day_start <= ensure_utc(when) < day_end:
            total += Decimal(w.amount_usdt)
    return total


def _compute_ad_cooldown_seconds(user: User, now: datetime) -> int:
    if user.last_ad_at is None:
        return 0
    unlock_at = ensure_utc(user.last_ad_at) + timedelta(seconds=AD_COOLDOWN_SECONDS)
    return max(0, int((unlock_at - ensure_utc(now)).total_seconds()))


def _hold_fill_map_state(user_map: UserMap | None, now: datetime) -> tuple[int, int]:
    """(progress, cooldown seconds) for one harbor's Hold Fill today.

    Progress is per user+harbor (audit Low) and stamped with its UTC
    date: a stamp from an earlier day reads as zero progress with no
    cooldown, and the next ad rewrites the stamp."""
    if user_map is None:
        return 0, 0
    today = ensure_utc(now).date()
    if user_map.hold_fill_date != today:
        return 0, 0
    cooldown = 0
    if user_map.hold_fill_last_ad_at is not None:
        unlock_at = ensure_utc(user_map.hold_fill_last_ad_at) + timedelta(
            seconds=HOLD_FILL_AD_COOLDOWN_SECONDS
        )
        cooldown = max(0, int((unlock_at - ensure_utc(now)).total_seconds()))
    return min(user_map.hold_fill_progress, HOLD_FILL_ADS_REQUIRED), cooldown


def _compute_hold_fill_cooldown_seconds(user: User, now: datetime) -> int:
    """Legacy user-level cooldown reader kept for compatibility; the
    per-harbor cooldown lives in _hold_fill_map_state."""
    if user.hold_fill_last_ad_at is None:
        return 0
    unlock_at = ensure_utc(user.hold_fill_last_ad_at) + timedelta(
        seconds=HOLD_FILL_AD_COOLDOWN_SECONDS
    )
    return max(0, int((unlock_at - ensure_utc(now)).total_seconds()))


def build_game_state(db: Session, user: User, now: datetime | None = None) -> GameStateResponse:
    now = now or _now_utc()
    _reset_daily_counters_if_needed(user, now)

    maps = db.execute(select(MapConfig).order_by(MapConfig.id.asc())).scalars().all()
    user_maps_list = db.execute(select(UserMap).where(UserMap.user_id == user.id)).scalars().all()
    user_maps_by_id = {um.map_id: um for um in user_maps_list}
    unlocked_ids = set(user_maps_by_id.keys())
    maps_by_id = {m.id: m for m in maps}

    settled_any = False
    for um in user_maps_list:
        m_cfg = maps_by_id.get(um.map_id)
        if m_cfg and _settle_expired_contracts(db, um, m_cfg, now):
            settled_any = True
    if settled_any:
        db.commit()

    highest_limit_usd = max(
        (m.daily_withdraw_limit_usd for m in maps if m.id in unlocked_ids),
        default=1,
    )
    owner = is_owner(user.telegram_id)
    cooldown_sec = _compute_withdraw_cooldown_seconds(db, user.id, now)
    ad_cooldown_sec = _compute_ad_cooldown_seconds(user, now)
    free_tier = _is_free_tier_user(user_maps_list)
    requires_ad = (
        free_tier
        and user.daily_claim_count >= FREE_DAILY_CLAIM_LIMIT
        and user.ad_claim_credits <= 0
    )

    total_spendable = Decimal(user.gold_balance) + Decimal(user.upgrade_gold_balance)
    total_hourly_rate = 0.0

    # Active non-permanent contracts grouped by map_id
    active_contracts = db.execute(
        select(CrewContract)
        .where(
            CrewContract.user_id == user.id,
            CrewContract.is_permanent.is_(False),
            CrewContract.settled_expired.is_(False),
        )
        .order_by(CrewContract.expires_at.asc())
    ).scalars().all()
    contracts_by_map: dict[int, list[CrewContract]] = {}
    for c in active_contracts:
        contracts_by_map.setdefault(c.map_id, []).append(c)

    map_responses: list[MapStateResponse] = []
    for m in maps:
        um = user_maps_by_id.get(m.id)
        unlocked = um is not None
        prev_unlocked = m.id == 1 or (m.id - 1) in unlocked_ids
        crew_count = um.crew_count if um else m.free_initial_crew
        hold_level = um.hold_level if um else 1
        hold_cap = calc_hold_capacity(m.base_hold, hold_level)
        next_cap = (
            calc_hold_capacity(m.base_hold, hold_level + 1)
            if hold_level < MAX_HOLD_LEVEL
            else None
        )
        upgrade_cost = (
            calc_hold_upgrade_cost(m.base_hold_upgrade_cost, hold_level)
            if hold_level < MAX_HOLD_LEVEL
            else None
        )
        boost_remaining = 0
        boost_active = False
        if um and um.boost_expires_at is not None:
            rem = int((ensure_utc(um.boost_expires_at) - ensure_utc(now)).total_seconds())
            if rem > 0:
                boost_active = True
                boost_remaining = rem

        multiplier = 2.0 if boost_active else 1.0
        if unlocked:
            total_hourly_rate += (crew_count * m.loot_per_pirate_per_day * multiplier) / 24.0

        stored = Decimal(um.stored_unclaimed_gold) if um else Decimal("0")
        pending = (
            compute_pending_gold(
                stored_unclaimed_gold=stored,
                last_claimed_at=um.last_claimed_at,
                crew_count=crew_count,
                loot_per_pirate_per_day=m.loot_per_pirate_per_day,
                hold_capacity=hold_cap,
                now=now,
                boost_expires_at=um.boost_expires_at,
            )
            if um
            else Decimal("0")
        )
        total_claimable = min(Decimal(hold_cap), stored + pending)
        fill_hours = calc_fill_duration_hours(
            hold_cap, crew_count, m.loot_per_pirate_per_day, multiplier
        )

        bulk_costs = {
            "1": calc_bulk_crew_cost(m.base_pirate_cost, crew_count, 1, m.max_crew),
            "10": calc_bulk_crew_cost(m.base_pirate_cost, crew_count, 10, m.max_crew),
            "50": calc_bulk_crew_cost(m.base_pirate_cost, crew_count, 50, m.max_crew),
        }
        max_qty, max_cost = calc_max_affordable_crew(
            m.base_pirate_cost, crew_count, m.max_crew, total_spendable
        )
        map_contracts = sorted(
            contracts_by_map.get(m.id, []),
            key=lambda c: ensure_utc(c.expires_at) if c.expires_at else ensure_utc(now),
        )
        next_exp = map_contracts[0].expires_at if map_contracts else None
        free_crew_contracts = [
            c for c in map_contracts
            if getattr(c, "kind", "hire") == "ad_free"
            and c.expires_at is not None
            and ensure_utc(c.expires_at) > ensure_utc(now)
        ]
        free_crew_count = sum(c.quantity for c in free_crew_contracts)
        free_crew_remaining = (
            max(0, int((ensure_utc(free_crew_contracts[0].expires_at) - ensure_utc(now)).total_seconds()))
            if free_crew_contracts else 0
        )
        map_hold_fill_progress, map_hold_fill_cooldown = _hold_fill_map_state(um, now)
        discount_active = (
            not unlocked
            and user.unlock_discount_map_id == m.id
            and user.unlock_discount_expires_at is not None
            and ensure_utc(user.unlock_discount_expires_at) > ensure_utc(now)
        )
        discounted_cost = (
            int((Decimal(m.unlock_cost) * (Decimal("1") - UNLOCK_DISCOUNT_RATE)).to_integral_value(rounding="ROUND_CEILING"))
            if discount_active
            else None
        )

        map_responses.append(
            MapStateResponse(
                id=m.id,
                name=m.name,
                unlocked=unlocked,
                can_unlock=(not unlocked) and prev_unlocked and total_spendable >= Decimal(m.unlock_cost),
                unlock_cost=m.unlock_cost,
                max_crew=m.max_crew,
                crew_count=crew_count,
                loot_per_pirate_per_day=m.loot_per_pirate_per_day,
                base_pirate_cost=m.base_pirate_cost,
                hold_level=hold_level,
                max_hold_level=MAX_HOLD_LEVEL,
                hold_capacity=hold_cap,
                next_hold_capacity=next_cap,
                hold_upgrade_cost=upgrade_cost,
                fill_duration_hours=fill_hours,
                stored_unclaimed_gold=round(float(stored), 4),
                pending_gold=round(float(pending), 4),
                total_claimable_gold=round(float(total_claimable), 4),
                daily_withdraw_limit_usd=m.daily_withdraw_limit_usd,
                bulk_hire_costs=bulk_costs,
                max_affordable_crew=max_qty,
                max_affordable_cost=max_cost,
                boost_active=boost_active,
                boost_remaining_seconds=boost_remaining,
                boost_eligible=(m.id in BOOST_ELIGIBLE_MAP_IDS),
                unlock_discount_active=discount_active,
                discounted_unlock_cost=discounted_cost,
                unlock_discount_expires_at=(
                    ensure_utc(user.unlock_discount_expires_at) if discount_active else None
                ),
                next_contract_expires_at=next_exp,
                next_contract_quantity=map_contracts[0].quantity if map_contracts else None,
                active_contract_count=len(map_contracts),
                free_crew_count=free_crew_count,
                free_crew_remaining_seconds=free_crew_remaining,
                hold_fill_progress=map_hold_fill_progress,
                hold_fill_cooldown_remaining_seconds=map_hold_fill_cooldown,
            )
        )

    friends = db.execute(
        select(User).where(User.referred_by_id == user.id).order_by(User.created_at.desc()).limit(25)
    ).scalars().all()

    # Real per-friend referral earnings from the commission ledger.
    friend_earnings: dict[int, dict[str, Decimal]] = {}
    if friends:
        earning_rows = db.execute(
            select(
                ReferralCommission.friend_id,
                ReferralCommission.source_type,
                func.coalesce(func.sum(ReferralCommission.amount_gold), 0),
            )
            .where(ReferralCommission.referrer_id == user.id)
            .group_by(ReferralCommission.friend_id, ReferralCommission.source_type)
        ).all()
        for friend_id, source_type, total in earning_rows:
            bucket = friend_earnings.setdefault(
                friend_id, {"bonus": Decimal("0"), "claim": Decimal("0"), "deposit": Decimal("0")}
            )
            if source_type in bucket:
                bucket[source_type] += Decimal(total)

    # Top-level Hold Fill mirrors the harbor the player most
    # recently watched a Hold Fill ad for (per-harbor detail rides
    # on each map entry).
    current_hold_fill_progress, current_hold_fill_cooldown = 0, 0
    _hf_candidates = [
        um
        for um in user_maps_list
        if um.hold_fill_date == ensure_utc(now).date()
        and um.hold_fill_last_ad_at is not None
    ]
    if _hf_candidates:
        _hf_current = max(
            _hf_candidates, key=lambda um: ensure_utc(um.hold_fill_last_ad_at)
        )
        current_hold_fill_progress, current_hold_fill_cooldown = _hold_fill_map_state(
            _hf_current, now
        )

    streak = _streak_state(user, now)

    txs = db.execute(
        select(WalletTransaction)
        .where(WalletTransaction.user_id == user.id)
        .order_by(WalletTransaction.created_at.desc())
        .limit(10)
    ).scalars().all()

    treasury_rows = db.execute(
        select(TreasuryLedger)
        .where(TreasuryLedger.user_id == user.id)
        .order_by(TreasuryLedger.created_at.desc())
        .limit(8)
    ).scalars().all()

    latest_wd = db.execute(
        select(Withdrawal)
        .where(
            Withdrawal.user_id == user.id,
            Withdrawal.status.in_(("PENDING", "COMPLETED")),
        )
        .order_by(Withdrawal.created_at.desc())
        .limit(1)
    ).scalar_one_or_none()

    quest_states = _build_quest_states(db, user, user_maps_list, unlocked_ids)

    return GameStateResponse(
        telegram_id=user.telegram_id,
        username=user.username,
        gold_balance=round(float(user.gold_balance), 4),
        upgrade_gold_balance=round(float(user.upgrade_gold_balance), 4),
        total_spendable_gold=round(float(total_spendable), 4),
        usdt_equivalent=round(float(user.gold_balance) / WITHDRAW_GOLD_PER_USDT, 4),
        total_hourly_gold_rate=round(total_hourly_rate, 4),
        partner_balance=round(float(user.partner_balance), 4),
        partner_transfer_min_gold=float(MIN_PARTNER_TRANSFER_GOLD),
        deposit_gold_per_usdt=DEPOSIT_GOLD_PER_USDT,
        withdraw_gold_per_usdt=WITHDRAW_GOLD_PER_USDT,
        min_deposit_usdt=MIN_DEPOSIT_USDT,
        is_owner=owner,
        min_withdraw_gold=MIN_WITHDRAW_GOLD,
        total_deposited_usdt=round(float(_total_deposited_usdt(db, user.id)), 4),
        min_deposit_for_withdraw_usdt=float(MIN_DEPOSIT_FOR_WITHDRAW_USDT),
        daily_withdraw_limit_usd=highest_limit_usd,
        withdraw_cooldown_remaining_seconds=cooldown_sec,
        total_claim_count=user.total_claim_count,
        daily_claim_count=user.daily_claim_count,
        free_claim_limit=FREE_DAILY_CLAIM_LIMIT,
        requires_ad_for_next_claim=requires_ad,
        ad_claim_credits=user.ad_claim_credits,
        daily_ad_count=user.daily_ad_count,
        max_daily_ads=MAX_TOTAL_ADS_PER_DAY,
        daily_treasure_ad_count=user.daily_treasure_ad_count,
        max_treasure_ads_per_day=MAX_TREASURE_ADS_PER_DAY,
        daily_boost_ad_count=user.daily_boost_ad_count,
        max_boost_ads_per_day=MAX_BOOST_ADS_PER_DAY,
        daily_bonus_ad_count=user.daily_bonus_ad_count,
        max_daily_bonus_ads_per_day=MAX_DAILY_BONUS_ADS_PER_DAY,
        daily_free_crew_ad_count=user.daily_free_crew_ad_count,
        max_free_crew_ads_per_day=MAX_FREE_CREW_ADS_PER_DAY,
        daily_hold_fill_ad_count=user.daily_hold_fill_ad_count,
        max_hold_fill_ads_per_day=MAX_HOLD_FILLS_PER_DAY,
        hold_fill_progress=current_hold_fill_progress,
        hold_fill_ads_required=HOLD_FILL_ADS_REQUIRED,
        hold_fill_cooldown_remaining_seconds=current_hold_fill_cooldown,
        daily_extra_treasure_ad_count=user.daily_extra_treasure_ad_count,
        max_extra_treasure_ads_per_day=MAX_EXTRA_TREASURE_ADS_PER_DAY,
        ad_cooldown_remaining_seconds=ad_cooldown_sec,
        daily_streak=user.daily_streak,
        daily_streak_claimed_date=(
            user.daily_streak_claimed_date.isoformat() if user.daily_streak_claimed_date else None
        ),
        streak_consecutive_days=streak["consecutive_days"],
        streak_today_day=streak["today_day"],
        streak_today_reward=float(streak["today_reward"]),
        streak_claimed_today=streak["claimed_today"],
        streak_restore_available=streak["restore_available"],
        streak_broken_days=streak["broken_days"],
        streak_ladder=[float(v) for v in STREAK_LADDER_UPGRADE_GOLD],
        last_withdraw_at=ensure_utc(latest_wd.created_at) if latest_wd else None,
        referral_link=f"{BOT_DEEP_LINK_BASE}{user.telegram_id}",
        friends=_friend_responses(friends, friend_earnings),
        maps=map_responses,
        quests=quest_states,
        transactions=[
            TransactionResponse(
                id=t.id,
                tx_type=t.tx_type,
                network=t.network,
                amount_usdt=float(t.amount_usdt),
                amount_gold=float(t.amount_gold),
                status=t.status,
                created_at=t.created_at,
            )
            for t in txs
        ],
        treasury_ledger=[
            TreasuryEntryResponse(
                id=tr.id,
                deposit_usdt=float(tr.deposit_usdt),
                prize_pool_usdt=float(tr.prize_pool_usdt),
                referral_pool_usdt=float(tr.referral_pool_usdt),
                admin_margin_usdt=float(tr.admin_margin_usdt),
                created_at=tr.created_at,
            )
            for tr in treasury_rows
        ],
    )


def init_or_get_user(
    db: Session,
    telegram_id: int,
    username: str | None,
    first_name: str | None = None,
    last_name: str | None = None,
    referral_code: str | None = None,
    signup_ip: str | None = None,
    now: datetime | None = None,
) -> GameStateResponse:
    """
    Create user + Map 1 (10 permanent starter pirates).
    - referred_by is immutable and blocks self-referral.
    - IP abuse guard flags referrals when > 3 accounts share signup_ip under one referrer.
    - +500 Gold referral bonus is deferred until the friend completes 3 Hold Claims.
    """
    now = now or _now_utc()
    existing = db.execute(
        select(User).where(User.telegram_id == telegram_id).with_for_update()
    ).scalar_one_or_none()
    if existing is not None:
        changed = False
        if username and existing.username != username:
            existing.username = username
            changed = True
        # Refresh the display name on every open so the name-flag quest
        # progress follows the player's current Telegram name.
        if first_name is not None and existing.first_name != first_name:
            existing.first_name = first_name
            changed = True
        if last_name is not None and existing.last_name != last_name:
            existing.last_name = last_name
            changed = True
        if changed:
            db.commit()
        return build_game_state(db, existing, now)

    referrer: User | None = None
    ref_tg_id = _parse_referrer_telegram_id(referral_code)
    if ref_tg_id and ref_tg_id != telegram_id:
        referrer = db.execute(
            select(User).where(User.telegram_id == ref_tg_id).with_for_update()
        ).scalar_one_or_none()

    flagged = False
    if referrer is not None and signup_ip:
        same_ip_count = db.execute(
            select(func.count(User.id)).where(
                User.referred_by_id == referrer.id,
                User.signup_ip == signup_ip,
            )
        ).scalar_one()
        # More than 3 accounts registering from the same IP under a single referrer -> flag
        if (same_ip_count + 1) > REFERRAL_IP_FLAG_THRESHOLD:
            flagged = True

    user = User(
        telegram_id=telegram_id,
        username=username,
        first_name=first_name,
        last_name=last_name,
        gold_balance=Decimal("0"),
        upgrade_gold_balance=Decimal("0"),
        partner_balance=Decimal("0"),
        referred_by_id=referrer.id if referrer else None,
        referral_bonus_paid=False,
        referral_flagged=flagged,
        signup_ip=signup_ip,
        total_claim_count=0,
        daily_claim_count=0,
        daily_claim_date=ensure_utc(now).date(),
        daily_ad_count=0,
        daily_ad_date=ensure_utc(now).date(),
        daily_treasure_ad_count=0,
        daily_boost_ad_count=0,
        daily_bonus_ad_count=0,
        daily_free_crew_ad_count=0,
        daily_hold_fill_ad_count=0,
        daily_extra_treasure_ad_count=0,
        ad_claim_credits=0,
        created_at=now,
    )
    try:
        db.add(user)
        db.flush()

        map1 = db.execute(select(MapConfig).where(MapConfig.id == 1)).scalar_one()
        db.add(
            UserMap(
                user_id=user.id,
                map_id=1,
                crew_count=map1.free_initial_crew,
                hold_level=1,
                stored_unclaimed_gold=Decimal("0"),
                last_claimed_at=now,
                unlocked_at=now,
            )
        )
        db.add(
            CrewContract(
                user_id=user.id,
                map_id=1,
                quantity=map1.free_initial_crew,
                is_permanent=True,
                hired_at=now,
                expires_at=None,
                settled_expired=False,
            )
        )
        db.commit()
        db.refresh(user)
        return build_game_state(db, user, now)
    except IntegrityError:
        db.rollback()
        concurrent_user = db.execute(
            select(User).where(User.telegram_id == telegram_id)
        ).scalar_one()
        return build_game_state(db, concurrent_user, now)


def unlock_map(
    db: Session,
    telegram_id: int,
    map_id: int,
    use_discount: bool = False,
    now: datetime | None = None,
) -> GameStateResponse:
    now = now or _now_utc()
    user = _lock_user(db, telegram_id)
    map_cfg = db.get(MapConfig, map_id)
    if map_cfg is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Map not found")

    if _lock_user_map(db, user.id, map_id) is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Map already unlocked")

    if map_id > 1:
        prev_um = _lock_user_map(db, user.id, map_id - 1)
        if prev_um is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unlock map {map_id - 1} first",
            )

    cost_dec = Decimal(map_cfg.unlock_cost)
    if use_discount:
        discount_valid = (
            user.unlock_discount_map_id == map_id
            and user.unlock_discount_expires_at is not None
            and ensure_utc(user.unlock_discount_expires_at) > ensure_utc(now)
        )
        if not discount_valid:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Harbor discount expired. Watch an ad again to get 20% off.",
            )
        cost_dec = (cost_dec * (Decimal("1") - UNLOCK_DISCOUNT_RATE)).quantize(
            Decimal("1"), rounding="ROUND_CEILING"
        )
    try:
        next_upgrade, next_main = split_spend_balances(
            user.upgrade_gold_balance, user.gold_balance, cost_dec
        )
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Insufficient Gold")

    user.upgrade_gold_balance = next_upgrade
    user.gold_balance = next_main
    if user.unlock_discount_map_id == map_id:
        user.unlock_discount_map_id = None
        user.unlock_discount_expires_at = None
    db.add(
        UserMap(
            user_id=user.id,
            map_id=map_id,
            crew_count=map_cfg.free_initial_crew,
            hold_level=1,
            stored_unclaimed_gold=Decimal("0"),
            last_claimed_at=now,
            unlocked_at=now,
        )
    )
    db.commit()
    return build_game_state(db, user, now)


def hire_crew(
    db: Session,
    telegram_id: int,
    map_id: int,
    quantity: int | None,
    mode: str = "fixed",
    now: datetime | None = None,
) -> GameStateResponse:
    """
    Hire +1/+10/+50 or MAX affordable crew under row locks:
    - Settle expired 90-day contracts & snapshot pending gold before incrementing crew_count.
    - Deduct cost from upgrade_gold_balance first, then gold_balance.
    - Create a 90-day CrewContract row for the newly hired batch.
    """
    now = now or _now_utc()
    user = _lock_user(db, telegram_id)
    map_cfg = db.get(MapConfig, map_id)
    if map_cfg is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Map not found")

    user_map = _lock_user_map(db, user.id, map_id)
    if user_map is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Map is locked")

    _settle_expired_contracts(db, user_map, map_cfg, now)
    snapshot_accrue_user_map(user_map, map_cfg, now)

    remaining_slots = map_cfg.max_crew - user_map.crew_count
    if remaining_slots <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Crew is already maxed")

    total_spendable = Decimal(user.upgrade_gold_balance) + Decimal(user.gold_balance)
    if mode == "max":
        hire_qty, total_cost = calc_max_affordable_crew(
            map_cfg.base_pirate_cost,
            user_map.crew_count,
            map_cfg.max_crew,
            total_spendable,
        )
        if hire_qty <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Insufficient Gold for 1 pirate",
            )
    else:
        req_qty = quantity or 1
        if req_qty > remaining_slots:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Only {remaining_slots} crew slots remaining",
            )
        hire_qty = req_qty
        total_cost = calc_bulk_crew_cost(
            map_cfg.base_pirate_cost, user_map.crew_count, hire_qty, map_cfg.max_crew
        )

    cost_dec = Decimal(total_cost)
    try:
        next_upgrade, next_main = split_spend_balances(
            user.upgrade_gold_balance, user.gold_balance, cost_dec
        )
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Insufficient Gold")

    user.upgrade_gold_balance = next_upgrade
    user.gold_balance = next_main
    user_map.crew_count += hire_qty
    db.add(
        CrewContract(
            user_id=user.id,
            map_id=map_id,
            quantity=hire_qty,
            is_permanent=False,
            hired_at=now,
            expires_at=ensure_utc(now) + timedelta(days=CREW_CONTRACT_DAYS),
            settled_expired=False,
        )
    )
    db.commit()
    return build_game_state(db, user, now)


def upgrade_hold(
    db: Session,
    telegram_id: int,
    map_id: int,
    now: datetime | None = None,
) -> GameStateResponse:
    """
    Upgrade Cargo Hold (1..10) under row locks:
    - Settle expired contracts & snapshot pending gold before incrementing hold_level.
    - Deduct cost from upgrade_gold_balance first, then gold_balance.
    """
    now = now or _now_utc()
    user = _lock_user(db, telegram_id)
    map_cfg = db.get(MapConfig, map_id)
    if map_cfg is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Map not found")

    user_map = _lock_user_map(db, user.id, map_id)
    if user_map is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Map is locked")

    _settle_expired_contracts(db, user_map, map_cfg, now)
    snapshot_accrue_user_map(user_map, map_cfg, now)

    if user_map.hold_level >= MAX_HOLD_LEVEL:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Hold is at max level")

    cost_dec = Decimal(calc_hold_upgrade_cost(map_cfg.base_hold_upgrade_cost, user_map.hold_level))
    try:
        next_upgrade, next_main = split_spend_balances(
            user.upgrade_gold_balance, user.gold_balance, cost_dec
        )
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Insufficient Gold")

    user.upgrade_gold_balance = next_upgrade
    user.gold_balance = next_main
    user_map.hold_level += 1
    db.commit()
    return build_game_state(db, user, now)


def claim_map_loot(
    db: Session,
    telegram_id: int,
    map_id: int,
    ad_verified: bool = False,
    ad_token: str | None = None,
    now: datetime | None = None,
) -> ClaimResponse:
    """
    Claim Hold gold under row locks:
    - Enforces rewarded ad gate for solo Map 1 users at >= 5 daily claims.
    - Applies 80% gold_balance / 20% upgrade_gold_balance split.
    - Triggers +500 Gold referral bonus once friend completes 3 Hold Claims, plus
      10% commission on the claim's main Gold for 60 days post-signup into the
      referrer's Gold balance (ledgered per claim, idempotent).
    """
    now = now or _now_utc()
    user = _lock_user(db, telegram_id)
    _reset_daily_counters_if_needed(user, now)

    map_cfg = db.get(MapConfig, map_id)
    if map_cfg is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Map not found")

    all_user_maps = db.execute(
        select(UserMap).where(UserMap.user_id == user.id).with_for_update()
    ).scalars().all()
    user_map = next((um for um in all_user_maps if um.map_id == map_id), None)
    if user_map is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Map is locked")

    if _is_free_tier_user(all_user_maps) and user.daily_claim_count >= FREE_DAILY_CLAIM_LIMIT:
        # Only a server-issued ad credit (earned via a verified ad session)
        # unlocks the claim. Client-supplied ad_verified/ad_token flags are
        # ignored — they were trivially forgeable.
        if user.ad_claim_credits > 0:
            user.ad_claim_credits -= 1
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "AD_REQUIRED",
                    "message": "Watch a rewarded ad to claim after 5 free daily claims.",
                },
            )

    _settle_expired_contracts(db, user_map, map_cfg, now)
    snapshot_accrue_user_map(user_map, map_cfg, now)
    claimed_dec = to_gold_decimal(user_map.stored_unclaimed_gold)
    if claimed_dec <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No gold ready to claim")

    main_share, upgrade_share = split_claim_80_20(claimed_dec)
    user.gold_balance = Decimal(user.gold_balance) + main_share
    user.upgrade_gold_balance = Decimal(user.upgrade_gold_balance) + upgrade_share
    user.daily_claim_count += 1
    user.total_claim_count += 1
    user_map.stored_unclaimed_gold = Decimal("0")
    user_map.last_claimed_at = now
    db.add(
        ClaimLog(
            user_id=user.id,
            map_id=map_id,
            claimed_gold=claimed_dec,
            main_gold=main_share,
            upgrade_gold=upgrade_share,
            created_at=now,
        )
    )

    commission = Decimal("0")
    bonus_triggered = False
    if user.referred_by_id is not None:
        referrer = db.execute(
            select(User).where(User.id == user.referred_by_id).with_for_update()
        ).scalar_one_or_none()
        if referrer is not None and not user.referral_flagged:
            # +500 Gold one-time bonus unlocked ONLY after 3 Hold Claims,
            # credited straight to the referrer's Gold balance.
            if (
                not user.referral_bonus_paid
                and user.total_claim_count >= REFERRAL_REQUIRED_CLAIMS_FOR_BONUS
            ):
                credited = _credit_referral_commission(
                    db,
                    referrer,
                    user,
                    source_type="bonus",
                    source_ref="signup_bonus",
                    amount=REFERRAL_SIGNUP_BONUS_GOLD,
                    now=now,
                )
                user.referral_bonus_paid = True
                bonus_triggered = credited > 0

            # 10% commission on the claim's main Gold for 60 days
            # post-signup, credited to the referrer's Gold balance.
            commission_cutoff = ensure_utc(user.created_at) + timedelta(
                days=REFERRAL_COMMISSION_WINDOW_DAYS
            )
            if ensure_utc(now) <= commission_cutoff:
                commission = _credit_referral_commission(
                    db,
                    referrer,
                    user,
                    source_type="claim",
                    source_ref=f"claim:{user.total_claim_count}",
                    amount=main_share * REFERRAL_CLAIM_COMMISSION_RATE,
                    now=now,
                )

    db.commit()
    state = build_game_state(db, user, now)
    return ClaimResponse(
        claimed_gold=round(float(claimed_dec), 4),
        gold_credited=round(float(main_share), 4),
        upgrade_gold_credited=round(float(upgrade_share), 4),
        gold_balance=state.gold_balance,
        upgrade_gold_balance=state.upgrade_gold_balance,
        daily_claim_count=state.daily_claim_count,
        requires_ad_for_next_claim=state.requires_ad_for_next_claim,
        partner_commission_credited=round(float(commission), 4),
        referral_signup_bonus_triggered=bonus_triggered,
        state=state,
    )


def transfer_partner_balance(
    db: Session,
    telegram_id: int,
    now: datetime | None = None,
) -> GameStateResponse:
    """
    Transfer partner_balance >= 1.0000 Gold with 50/50 split:
    50% -> withdrawable gold_balance, 50% -> locked upgrade_gold_balance.
    """
    now = now or _now_utc()
    user = _lock_user(db, telegram_id)
    partner_dec = to_gold_decimal(user.partner_balance)
    if partner_dec < MIN_PARTNER_TRANSFER_GOLD:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Minimum 1.0000 Gold required in partner_balance to transfer",
        )
    half_main = to_gold_decimal(partner_dec * Decimal("0.50"))
    half_upgrade = to_gold_decimal(partner_dec - half_main)
    user.gold_balance = Decimal(user.gold_balance) + half_main
    user.upgrade_gold_balance = Decimal(user.upgrade_gold_balance) + half_upgrade
    user.partner_balance = Decimal("0")
    db.commit()
    return build_game_state(db, user, now)


# Interim hardening (audit H1): a longer minimum watch, one
# outstanding session per user+placement, and map binding on
# redemption. Batch 3 adds the S2S half: every session carries an
# unguessable Monetag ymid, and one shared credit state machine
# (pending -> credited exactly once) serves both the interim client
# redeem path and the Monetag postback path, so the two can never
# double-credit. With AD_S2S_REQUIRED on, only a valued postback
# credits; the client redeem call just reports the session state.
AD_SESSION_MIN_WATCH_SECONDS = 20
AD_SESSION_MAX_AGE_SECONDS = 600
# Monetag retries a failed postback for ~38h; a valued postback
# landing inside that window still credits a real watched ad.
AD_POSTBACK_MAX_AGE_SECONDS = 48 * 3600

ad_logger = logging.getLogger("pirate-fleet.ads")


def issue_ad_session(
    db: Session,
    telegram_id: int,
    placement: str,
    map_id: int | None = None,
    now: datetime | None = None,
) -> tuple[str, str]:
    """Issue a one-time ad-watch session: returns (session token,
    Monetag ymid). The token is stored hashed; the ymid is the
    unguessable per-show id the frontend hands to Monetag so its
    S2S postback can be matched back to this exact session."""
    now = now or _now_utc()
    user = _lock_user(db, telegram_id)
    _reset_daily_counters_if_needed(user, now)
    # Fail fast so the player never watches an ad that cannot pay out
    # (daily cap, cooldown, placement limit or ineligible map).
    _validate_ad_placement(db, user, placement, map_id, now)
    # One outstanding session per user+placement: issuing a new one
    # burns every earlier unused token for that placement, so tokens
    # cannot be stockpiled and redeemed in a burst.
    outstanding = db.execute(
        select(AdSession).where(
            AdSession.user_id == user.id,
            AdSession.placement == placement,
            AdSession.used_at.is_(None),
        )
    ).scalars().all()
    for old in outstanding:
        old.used_at = ensure_utc(now)
        if old.status == "pending":
            old.status = "superseded"
    token = secrets.token_urlsafe(32)
    # uuid4 hex: 32 chars of [0-9a-f], inside Monetag's ymid charset
    # (letters/digits/-_. — Monetag does not URL-encode the ymid).
    ymid = uuid.uuid4().hex
    db.add(
        AdSession(
            user_id=user.id,
            token_hash=hashlib.sha256(token.encode()).hexdigest(),
            ymid=ymid,
            status="pending",
            placement=placement,
            map_id=map_id,
            created_at=now,
        )
    )
    db.commit()
    return token, ymid


def create_ad_session(
    db: Session,
    telegram_id: int,
    placement: str,
    map_id: int | None = None,
    now: datetime | None = None,
) -> str:
    """Issue a one-time ad-watch session token (stored hashed)."""
    token, _ymid = issue_ad_session(db, telegram_id, placement, map_id=map_id, now=now)
    return token


def _load_ad_session(
    db: Session,
    user: User,
    placement: str,
    session_token: str | None,
    map_id: int | None = None,
) -> AdSession:
    """Load and lock the session a client redeem call names: it must
    exist and belong to this user, placement and map. Status and
    watch-time rules are the caller's job (they differ between the
    interim client path and S2S mode)."""
    if not session_token:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Ad session required. Please watch the ad in the game.",
        )
    token_hash = hashlib.sha256(session_token.encode()).hexdigest()
    row = db.execute(
        select(AdSession).where(AdSession.token_hash == token_hash).with_for_update()
    ).scalar_one_or_none()
    if (
        row is None
        or row.user_id != user.id
        or row.placement != placement
        or row.map_id != map_id
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid or already used ad session.",
        )
    return row


def _ad_reward_status_response(
    db: Session, user: User, placement: str, status_value: str, now: datetime
) -> AdRewardResponse:
    """A no-credit ad-reward answer carrying the fresh game state:
    already_credited / pending / no_reward / rejected."""
    state = build_game_state(db, user, now)
    return AdRewardResponse(
        placement=placement,
        status=status_value,
        reward_upgrade_gold=0.0,
        reward_gold=0.0,
        boost_expires_at=None,
        ad_claim_credits=state.ad_claim_credits,
        daily_ad_count=state.daily_ad_count,
        state=state,
    )


AD_PLACEMENTS = (
    "claim",
    "treasure",
    "boost",
    "daily_bonus",
    "unlock_discount",
    "free_crew",
    "hold_fill",
    "extra_treasure",
    "streak_restore",
)


def _validate_ad_placement(
    db: Session, user: User, placement: str, map_id: int | None, now: datetime
) -> dict:
    """Check total cap, cooldown and placement-specific eligibility.

    Raises HTTPException with a player-facing English message. Returns a
    context dict with the locked map rows the reward will need. Called
    both when the ad session is issued and again before the reward is
    credited, so an ineligible ad is never shown and a session token is
    never burned on a reward that cannot pay out.
    """
    if placement not in AD_PLACEMENTS:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid ad placement")
    if placement == "hold_fill":
        # Hold Fill ads are counted separately (3 ads = 1 fill/day)
        # and use their own 10-second per-harbor cooldown instead of
        # the 2-minute one; the cooldown is checked below once the
        # target harbor row is locked.
        pass
    else:
        if user.daily_ad_count >= MAX_TOTAL_ADS_PER_DAY:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Daily limit of 8 rewarded ads reached",
            )
        cooldown = _compute_ad_cooldown_seconds(user, now)
        if cooldown > 0:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Ad cooldown active ({cooldown}s remaining)",
            )

    ctx: dict = {}
    if placement == "treasure":
        if user.daily_treasure_ad_count >= MAX_TREASURE_ADS_PER_DAY:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Daily limit of 5 Treasure Ads reached",
            )
    elif placement == "daily_bonus":
        if user.daily_bonus_ad_count >= MAX_DAILY_BONUS_ADS_PER_DAY:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Daily Bonus already claimed today",
            )
    elif placement == "streak_restore":
        if not _streak_state(user, now)["restore_available"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No broken streak to restore right now",
            )
    elif placement == "extra_treasure":
        if user.daily_treasure_ad_count < MAX_TREASURE_ADS_PER_DAY:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Extra Treasure unlocks after 5 Treasure Ads today",
            )
        if user.daily_extra_treasure_ad_count >= MAX_EXTRA_TREASURE_ADS_PER_DAY:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Extra Treasure already claimed today",
            )
    elif placement in ("boost", "free_crew", "hold_fill", "unlock_discount"):
        target_map_id = map_id or 1
        map_cfg = db.get(MapConfig, target_map_id)
        if map_cfg is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Map not found")
        user_map = _lock_user_map(db, user.id, target_map_id)
        ctx["map_cfg"] = map_cfg
        ctx["user_map"] = user_map
        ctx["target_map_id"] = target_map_id
        if placement == "boost":
            if user.daily_boost_ad_count >= MAX_BOOST_ADS_PER_DAY:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Daily limit of 3 Speed Boost Ads reached",
                )
            if target_map_id not in BOOST_ELIGIBLE_MAP_IDS:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="2x Speed Booster ad is enabled ONLY on Maps 1 and 2",
                )
            if user_map is None:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Map is locked")
        elif placement == "free_crew":
            if user.daily_free_crew_ad_count >= MAX_FREE_CREW_ADS_PER_DAY:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Daily limit of 2 Free Crew Ads reached",
                )
            if user_map is None:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Map is locked")
            if user_map.crew_count >= map_cfg.max_crew:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Crew is already maxed on this harbor",
                )
        elif placement == "hold_fill":
            _hf_progress, _hf_cooldown = _hold_fill_map_state(user_map, now)
            if _hf_cooldown > 0:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Wait {_hf_cooldown}s before the next Hold Fill ad",
                )
            if user.daily_hold_fill_ad_count >= MAX_HOLD_FILLS_PER_DAY:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Instant Hold Fill already used today. Come back tomorrow.",
                )
            if user_map is None:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Map is locked")
            cap = calc_hold_capacity(map_cfg.base_hold, user_map.hold_level)
            stored = Decimal(user_map.stored_unclaimed_gold)
            pending = compute_pending_gold(
                stored_unclaimed_gold=stored,
                last_claimed_at=user_map.last_claimed_at,
                crew_count=user_map.crew_count,
                loot_per_pirate_per_day=map_cfg.loot_per_pirate_per_day,
                hold_capacity=cap,
                now=now,
                boost_expires_at=user_map.boost_expires_at,
            )
            if stored + pending >= Decimal(cap):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Hold is already full. Claim your Gold first.",
                )
        elif placement == "unlock_discount":
            if user_map is not None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST, detail="Map already unlocked"
                )
            if target_map_id > 1 and _lock_user_map(db, user.id, target_map_id - 1) is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Unlock map {target_map_id - 1} first",
                )
            if (
                user.unlock_discount_map_id == target_map_id
                and user.unlock_discount_expires_at is not None
                and ensure_utc(user.unlock_discount_expires_at) > ensure_utc(now)
            ):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="20% harbor discount is already active",
                )
    return ctx


def process_ad_reward(
    db: Session,
    telegram_id: int,
    placement: str,
    map_id: int | None = None,
    transaction_id: str | None = None,
    secret: str | None = None,
    session_token: str | None = None,
    require_session: bool = True,
    now: datetime | None = None,
) -> AdRewardResponse:
    """
    In-game ad reward redemption (Monetag zone 12492096). With
    AD_S2S_REQUIRED off this is the interim credit path (session +
    20s watch); with it on, this only reports the session state
    and Monetag's valued postback (process_ad_postback) credits.
    - Enforces max 8 total ads/day (UTC reset) and 2-minute cooldown.
    - claim: +1 ad claim credit. treasure: 5/day, +500 Upgrade Gold.
    - boost: 3/day, 2x mining 1h on Maps 1 & 2.
    - daily_bonus: 1/day, +2,000 Upgrade Gold. extra_treasure: 1/day after the
      5 Treasure Ads, +250 Upgrade Gold.
    - free_crew: 2/day, +5 crew for 1h on the chosen harbor.
    - hold_fill: watch 3 ads (15s cooldown, not counted in the 8/day
      cap) to fill the chosen harbor's Hold; 1 fill/day. Progress is
      per harbor and resets at UTC midnight, like every daily
      counter.
    - unlock_discount: 20% off the chosen harbor unlock for 10 minutes,
      stored server-side and cleared on use.
    """
    now = now or _now_utc()
    if secret is not None and not hmac.compare_digest(secret, settings.ad_postback_secret):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid ad postback secret")
    if placement not in AD_PLACEMENTS:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid ad placement")

    user = _lock_user(db, telegram_id)
    _reset_daily_counters_if_needed(user, now)

    if transaction_id:
        # Dedupe is scoped to this player (audit Low): another
        # player's transaction_id neither blocks this reward nor
        # leaks its amount into the response.
        dup = db.execute(
            select(AdView).where(
                AdView.user_id == user.id,
                AdView.transaction_id == transaction_id,
            )
        ).scalar_one_or_none()
        if dup is not None:
            state = build_game_state(db, user, now)
            return AdRewardResponse(
                placement=placement,
                status="already_credited",
                reward_upgrade_gold=float(dup.reward_gold),
                boost_expires_at=None,
                ad_claim_credits=state.ad_claim_credits,
                daily_ad_count=state.daily_ad_count,
                state=state,
            )

    if not require_session:
        # Internal/test-only direct credit; the HTTP layer always
        # requires a session, and S2S mode closes this path too.
        if settings.ad_s2s_required:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Ad rewards require server verification.",
            )
        return _apply_ad_reward(db, user, placement, map_id, transaction_id, now)

    session_row = _load_ad_session(db, user, placement, session_token, map_id=map_id)
    # One credit state machine for both paths: whichever of the
    # client redeem or the Monetag postback arrives second finds
    # the session already credited and credits nothing again.
    if session_row.status == "credited":
        return _ad_reward_status_response(db, user, placement, "already_credited", now)
    if session_row.status in ("no_reward", "rejected"):
        return _ad_reward_status_response(db, user, placement, session_row.status, now)
    if session_row.status != "pending" or session_row.used_at is not None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid or already used ad session.",
        )
    if settings.ad_s2s_required:
        # S2S mode: the client's "valued" is UI-only. No credit
        # here — Monetag's valued postback is the only credit path.
        # Watch-time rules do not apply to a no-credit answer; the
        # postback enforces caps and the 48h window at credit time.
        return _ad_reward_status_response(db, user, placement, "pending", now)
    # Interim client path: watched long enough, not expired. Then
    # placement eligibility inside _apply_ad_reward, and the token
    # burns only once both pass.
    age = (ensure_utc(now) - ensure_utc(session_row.created_at)).total_seconds()
    if age < AD_SESSION_MIN_WATCH_SECONDS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Ad was not watched long enough.",
        )
    if age > AD_SESSION_MAX_AGE_SECONDS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Ad session expired, please watch again.",
        )
    return _apply_ad_reward(
        db, user, placement, map_id, transaction_id, now, session_row=session_row
    )


def _apply_ad_reward(
    db: Session,
    user: User,
    placement: str,
    map_id: int | None,
    transaction_id: str | None,
    now: datetime,
    session_row: AdSession | None = None,
) -> AdRewardResponse:
    """The single credit core shared by the interim client redeem
    and the Monetag postback. Re-validates caps/cooldown/placement
    eligibility at credit time, flips the session pending ->
    credited, applies the reward and commits once. Raises
    HTTPException (nothing committed) when the reward cannot pay
    out right now."""
    ctx = _validate_ad_placement(db, user, placement, map_id, now)
    if session_row is not None:
        session_row.status = "credited"
        session_row.used_at = ensure_utc(now)

    reward_upgrade = Decimal("0")
    reward_main = Decimal("0")
    boost_until: datetime | None = None
    discount_expires: datetime | None = None
    free_crew_added = 0
    hold_filled = False
    streak_restored = False
    free_crew_expires: datetime | None = None
    map_cfg = ctx.get("map_cfg")
    user_map = ctx.get("user_map")
    target_map_id = ctx.get("target_map_id", map_id)

    if placement == "treasure":
        reward_upgrade = TREASURE_AD_REWARD_GOLD
        user.upgrade_gold_balance = Decimal(user.upgrade_gold_balance) + reward_upgrade
        user.daily_treasure_ad_count += 1
    elif placement == "extra_treasure":
        reward_upgrade = EXTRA_TREASURE_AD_REWARD_GOLD
        user.upgrade_gold_balance = Decimal(user.upgrade_gold_balance) + reward_upgrade
        user.daily_extra_treasure_ad_count += 1
    elif placement == "daily_bonus":
        reward_upgrade = DAILY_BONUS_AD_REWARD_GOLD
        user.upgrade_gold_balance = Decimal(user.upgrade_gold_balance) + reward_upgrade
        user.daily_bonus_ad_count += 1
    elif placement == "boost":
        _settle_expired_contracts(db, user_map, map_cfg, now)
        snapshot_accrue_user_map(user_map, map_cfg, now)
        boost_until = ensure_utc(now) + timedelta(seconds=BOOST_DURATION_SECONDS)
        user_map.boost_expires_at = boost_until
        user.daily_boost_ad_count += 1
    elif placement == "free_crew":
        _settle_expired_contracts(db, user_map, map_cfg, now)
        snapshot_accrue_user_map(user_map, map_cfg, now)
        free_crew_added = min(FREE_CREW_AD_CREW, map_cfg.max_crew - user_map.crew_count)
        if free_crew_added <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Crew is already maxed on this harbor",
            )
        free_crew_expires = ensure_utc(now) + timedelta(seconds=FREE_CREW_AD_DURATION_SECONDS)
        user_map.crew_count += free_crew_added
        db.add(
            CrewContract(
                user_id=user.id,
                map_id=target_map_id,
                quantity=free_crew_added,
                kind="ad_free",
                is_permanent=False,
                hired_at=now,
                expires_at=free_crew_expires,
                settled_expired=False,
            )
        )
        user.daily_free_crew_ad_count += 1
    elif placement == "hold_fill":
        today_utc = ensure_utc(now).date()
        if user_map.hold_fill_date != today_utc:
            user_map.hold_fill_progress = 0
            user_map.hold_fill_date = today_utc
        user_map.hold_fill_progress += 1
        user_map.hold_fill_last_ad_at = ensure_utc(now)
        if user_map.hold_fill_progress >= HOLD_FILL_ADS_REQUIRED:
            _settle_expired_contracts(db, user_map, map_cfg, now)
            snapshot_accrue_user_map(user_map, map_cfg, now)
            cap = calc_hold_capacity(map_cfg.base_hold, user_map.hold_level)
            user_map.stored_unclaimed_gold = Decimal(cap)
            user_map.last_claimed_at = ensure_utc(now)
            user.daily_hold_fill_ad_count += 1
            user_map.hold_fill_progress = 0
            hold_filled = True
    elif placement == "unlock_discount":
        discount_expires = ensure_utc(now) + timedelta(seconds=UNLOCK_DISCOUNT_TTL_SECONDS)
        user.unlock_discount_map_id = target_map_id
        user.unlock_discount_expires_at = discount_expires
    elif placement == "claim":
        user.ad_claim_credits += 1
        user.ad_claim_credits_date = ensure_utc(now).date()
    elif placement == "streak_restore":
        # Bridge the one missed UTC day so today's check-in continues
        # the run. No Gold is paid for the missed day itself; the
        # player still claims today's ladder reward separately.
        today_utc = ensure_utc(now).date()
        user.daily_streak_claimed_date = today_utc - timedelta(days=1)
        user.streak_restore_date = today_utc
        streak_restored = True

    if placement != "hold_fill":
        user.daily_ad_count += 1
        user.last_ad_at = ensure_utc(now)
    user.total_ad_count += 1
    db.add(
        AdView(
            user_id=user.id,
            placement=placement,
            map_id=target_map_id,
            reward_gold=reward_upgrade + reward_main,
            transaction_id=transaction_id,
            created_at=now,
        )
    )
    try:
        db.commit()
    except IntegrityError:
        # Concurrent duplicate (same player + transaction_id): the
        # reward already landed exactly once; answer with the
        # duplicate response instead of a 500 (audit Low).
        db.rollback()
        user = _lock_user(db, user.telegram_id)
        dup = None
        if transaction_id:
            dup = db.execute(
                select(AdView).where(
                    AdView.user_id == user.id,
                    AdView.transaction_id == transaction_id,
                )
            ).scalar_one_or_none()
        if dup is None:
            raise
        state = build_game_state(db, user, now)
        return AdRewardResponse(
            placement=placement,
            status="already_credited",
            reward_upgrade_gold=float(dup.reward_gold),
            boost_expires_at=None,
            ad_claim_credits=state.ad_claim_credits,
            daily_ad_count=state.daily_ad_count,
            state=state,
        )
    state = build_game_state(db, user, now)
    return AdRewardResponse(
        placement=placement,
        status="credited",
        reward_upgrade_gold=float(reward_upgrade),
        reward_gold=float(reward_main),
        boost_expires_at=boost_until,
        discount_map_id=target_map_id if placement == "unlock_discount" else None,
        discount_expires_at=discount_expires,
        free_crew_added=free_crew_added,
        free_crew_expires_at=free_crew_expires,
        hold_fill_progress=(
            _hold_fill_map_state(user_map, now)[0]
            if placement == "hold_fill"
            else state.hold_fill_progress
        ),
        hold_filled=hold_filled,
        streak_restored=streak_restored,
        ad_claim_credits=state.ad_claim_credits,
        daily_ad_count=state.daily_ad_count,
        state=state,
    )

def _log_ad_postback(outcome: str, **fields: object) -> None:
    """One log line per postback. The secret and the raw query
    string are never logged; estimated_price is publisher earnings
    and is recorded for visibility only, never trusted."""
    rendered = " ".join(f"{key}={value}" for key, value in fields.items())
    ad_logger.info("ad postback outcome=%s %s", outcome, rendered)


def process_ad_postback(
    db: Session,
    *,
    secret: str | None,
    ymid: str | None,
    zone_id: str | None = None,
    sub_zone_id: str | None = None,
    request_var: str | None = None,
    telegram_id: str | None = None,
    event_type: str | None = None,
    reward_event_type: str | None = None,
    estimated_price: str | None = None,
    now: datetime | None = None,
) -> tuple[int, str]:
    """Monetag S2S postback (audit H1+M9). Returns (HTTP status,
    outcome). Monetag signs nothing and dedupes nothing: the static
    secret authenticates the call, the ymid names the exact ad
    session, and the session's pending -> credited transition is
    the once-only credit. Placement, map and amounts always come
    from the server-side session, never from postback params.

    Response contract: 503 when no secret is configured
    (fail-closed), 403 on secret mismatch, and 200 for everything
    else — including unknown ymids and wrong zones — so Monetag
    does not retry-storm us for events that will never credit.
    Caps/cooldowns are re-enforced at credit time; a valued
    postback that cannot pay out (cap full, cooldown, placement
    no longer eligible) marks the session terminally `rejected`
    and logs the reason, rather than staying pending across a UTC
    day boundary. A valued postback credits at most once per
    ymid: impression + click + retries all land on the same
    session and only the first one credits.
    """
    now = now or _now_utc()
    if not settings.ad_postback_secret:
        ad_logger.warning("ad postback rejected: AD_POSTBACK_SECRET is not configured")
        return 503, "not_configured"
    if not secret or not hmac.compare_digest(
        secret.encode("utf-8"), settings.ad_postback_secret.encode("utf-8")
    ):
        ad_logger.warning("ad postback rejected: secret mismatch")
        return 403, "bad_secret"

    log_fields = {
        "ymid": ymid or "-",
        "zone_id": zone_id or "-",
        "event_type": event_type or "-",
        "reward_event_type": reward_event_type or "-",
        "estimated_price": estimated_price or "-",
    }
    if not ymid:
        _log_ad_postback("missing_ymid", **log_fields)
        return 200, "missing_ymid"
    if str(zone_id or "") != str(settings.ad_zone_id):
        _log_ad_postback("wrong_zone", **log_fields)
        return 200, "wrong_zone"

    row = db.execute(
        select(AdSession).where(AdSession.ymid == ymid).with_for_update()
    ).scalar_one_or_none()
    if row is None:
        _log_ad_postback("unknown_ymid", **log_fields)
        return 200, "unknown_ymid"
    user = db.execute(
        select(User).where(User.id == row.user_id).with_for_update()
    ).scalar_one_or_none()
    if user is None:
        _log_ad_postback("unknown_user", **log_fields)
        return 200, "unknown_user"
    log_fields["user_id"] = user.id
    log_fields["placement"] = row.placement
    if request_var and request_var != row.placement:
        # The server session is authoritative; a mismatch is a
        # frontend wiring bug worth seeing, not a credit blocker.
        ad_logger.warning(
            "ad postback request_var=%s differs from session placement=%s ymid=%s",
            request_var,
            row.placement,
            ymid,
        )
    # telegram_id may arrive empty; identity comes from the ymid ->
    # session mapping. A present-but-different telegram_id means
    # this postback does not belong to the session's player.
    if telegram_id and telegram_id.strip():
        try:
            postback_tg_id = int(telegram_id.strip())
        except ValueError:
            postback_tg_id = None
        if postback_tg_id != user.telegram_id:
            _log_ad_postback("telegram_mismatch", **log_fields)
            return 200, "telegram_mismatch"

    if row.status == "credited":
        _log_ad_postback("duplicate", **log_fields)
        return 200, "duplicate"
    if row.status != "pending":
        _log_ad_postback(f"terminal_{row.status}", **log_fields)
        return 200, f"terminal_{row.status}"

    if reward_event_type == "non_valued":
        row.status = "no_reward"
        row.used_at = ensure_utc(now)
        db.commit()
        _log_ad_postback("no_reward", **log_fields)
        return 200, "no_reward"
    if reward_event_type != "valued":
        _log_ad_postback("ignored_event", **log_fields)
        return 200, "ignored_event"

    age = (ensure_utc(now) - ensure_utc(row.created_at)).total_seconds()
    if age > AD_POSTBACK_MAX_AGE_SECONDS:
        row.status = "expired"
        row.used_at = ensure_utc(now)
        db.commit()
        _log_ad_postback("expired", **log_fields)
        return 200, "expired"

    _reset_daily_counters_if_needed(user, now)
    try:
        _apply_ad_reward(
            db,
            user,
            row.placement,
            row.map_id,
            transaction_id=f"ymid:{ymid}",
            now=now,
            session_row=row,
        )
    except HTTPException as exc:
        db.rollback()
        fresh = db.execute(
            select(AdSession).where(AdSession.ymid == ymid).with_for_update()
        ).scalar_one_or_none()
        if fresh is not None and fresh.status == "pending":
            fresh.status = "rejected"
            fresh.used_at = ensure_utc(now)
            db.commit()
        _log_ad_postback("rejected", reason=str(exc.detail), **log_fields)
        return 200, "rejected"
    _log_ad_postback("credited", **log_fields)
    return 200, "credited"


def deposit_usdt(
    db: Session,
    telegram_id: int,
    network: str,
    amount_usdt: float,
    now: datetime | None = None,
    tx_hash: str | None = None,
    gross_amount_usdt: float | None = None,
    provider_track_id: str | None = None,
) -> GameStateResponse:
    """
    Confirm USDT deposit ($1.00 min gross, $1 = 10,000 Gold; amount_usdt is
    the net credited after provider fees, gross_amount_usdt is what the
    player sent and is what the minimum is checked against):
    - Logs 70% Prize Pool / 10% Referral Pool / 20% Admin Net Margin in treasury_ledger.
    - Credits 5% referral deposit commission to the referrer's Gold balance.

    Every credit needs a dedupe key (audit H3): the chain tx_hash is
    mandatory, and a provider track_id, when present, is unique in its
    own column. A deposit with no tx_hash is rejected, never credited.
    """
    now = now or _now_utc()
    # No tolerance (audit Low): $0.999 is below the $1 minimum. The
    # 6-decimal quantize only strips float dust, never real value.
    gross_dec = Decimal(
        str(gross_amount_usdt if gross_amount_usdt is not None else amount_usdt)
    ).quantize(Decimal("0.000001"))
    if gross_dec < Decimal(str(MIN_DEPOSIT_USDT)):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Minimum deposit is $1.00 USDT",
        )
    if not tx_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Deposit transaction hash is required",
        )
    user = _lock_user(db, telegram_id)
    existing = db.execute(
        select(WalletTransaction).where(WalletTransaction.tx_hash == tx_hash)
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This deposit transaction was already credited",
        )
    if provider_track_id:
        existing_track = db.execute(
            select(WalletTransaction).where(
                WalletTransaction.provider_track_id == provider_track_id
            )
        ).scalar_one_or_none()
        if existing_track is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This deposit transaction was already credited",
            )
    # Credit floors to whole cents (audit Low): sub-cent dust from
    # provider fee reversal never becomes Gold.
    usdt_dec = Decimal(str(amount_usdt)).quantize(
        Decimal("0.01"), rounding=ROUND_FLOOR
    )
    if usdt_dec <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Minimum deposit is $1.00 USDT",
        )
    gold_added = to_gold_decimal(usdt_dec * DEPOSIT_GOLD_PER_USDT)

    user.gold_balance = Decimal(user.gold_balance) + gold_added
    tx = WalletTransaction(
        user_id=user.id,
        tx_type="deposit",
        network=network,
        amount_usdt=usdt_dec,
        amount_gold=gold_added,
        status="Confirmed",
        tx_hash=tx_hash,
        provider_track_id=provider_track_id,
        created_at=now,
    )
    db.add(tx)
    db.flush()

    prize_usdt = to_usdt_decimal(usdt_dec * TREASURY_PRIZE_POOL_PCT)
    ref_usdt = to_usdt_decimal(usdt_dec * TREASURY_REFERRAL_POOL_PCT)
    admin_usdt = to_usdt_decimal(usdt_dec - prize_usdt - ref_usdt)
    db.add(
        TreasuryLedger(
            user_id=user.id,
            wallet_tx_id=tx.id,
            deposit_usdt=usdt_dec,
            prize_pool_usdt=prize_usdt,
            referral_pool_usdt=ref_usdt,
            admin_margin_usdt=admin_usdt,
            created_at=now,
        )
    )

    if user.referred_by_id is not None and not user.referral_flagged:
        referrer = db.execute(
            select(User).where(User.id == user.referred_by_id).with_for_update()
        ).scalar_one_or_none()
        if referrer is not None:
            # 5% deposit commission on the deposited Gold, credited to
            # the referrer's Gold balance; the ledger key on the wallet
            # transaction keeps it to exactly one credit per deposit.
            _credit_referral_commission(
                db,
                referrer,
                user,
                source_type="deposit",
                source_ref=f"wallet_tx:{tx.id}",
                amount=gold_added * REFERRAL_DEPOSIT_COMMISSION_RATE,
                now=now,
            )

    db.commit()
    return build_game_state(db, user, now)


def request_withdrawal(
    db: Session,
    telegram_id: int,
    network: str,
    address: str,
    amount_gold: float,
    now: datetime | None = None,
    via_ton_connect: bool = False,
    ton_proof=None,
) -> GameStateResponse:
    """
    Protected USDT withdrawal (USDT-BEP20 / USDT-TON / USDT-Polygon):
    - Uses withdrawable gold_balance only (never upgrade_gold_balance).
    - Minimum 50,000 Gold ($1.00 USDT).
    - Enforces highest unlocked map's daily_withdraw_limit_usd ($1..$25)
      on the UTC day's COMPLETED+PENDING total plus the new amount.
    - Rejects while another withdrawal is PENDING, and for 24 hours
      after a payout completes (cooldown from completed_at).
    - Requires at least $10 total confirmed deposits before any withdrawal.
    - TON Connect payouts (connected wallet, USDT-TON only) take no fee
      from the player; the owner covers the tiny network fee. The
      fee-free/auto path requires a verified ton_proof for the
      destination wallet — the client flag alone never suffices.
      Every other path keeps its network fee.
    """
    now = now or _now_utc()
    if via_ton_connect and network != "USDT-TON":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="TON wallet withdrawals are available on the TON network only.",
        )
    # Validate the payout address format for the chosen network, so Gold is
    # never deducted for a payout that can never be sent.
    addr = address.strip()
    if network in ("USDT-BEP20", "USDT-Polygon") and not re.fullmatch(
        r"0x[0-9a-fA-F]{40}", addr
    ):
        label = "BEP20" if network == "USDT-BEP20" else "Polygon"
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid {label} address. It must start with 0x and be 42 characters.",
        )
    if network == "USDT-TON":
        # Full CRC validation (audit Low): a regex-shaped address
        # with a bad checksum would deduct Gold for a payout that
        # can never land.
        from src.services.tonconnect import normalize_ton_address

        if normalize_ton_address(addr) is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid TON address. Please check and paste it again.",
            )
    user = _lock_user(db, telegram_id)

    if via_ton_connect:
        # Fee-free + auto-payout only to a wallet whose ownership the
        # player just proved, and only to that same wallet.
        from src.services.tonconnect import normalize_ton_address, verify_ton_proof

        if ton_proof is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Reconnect your TON wallet to withdraw without a fee.",
            )
        proven_raw = verify_ton_proof(db, user, ton_proof, now)
        if normalize_ton_address(addr) != proven_raw:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Fee-free withdrawal is available only to your connected TON wallet.",
            )

    pending = db.execute(
        select(Withdrawal).where(
            Withdrawal.user_id == user.id, Withdrawal.status == "PENDING"
        )
    ).scalar_one_or_none()
    if pending is not None:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={
                "code": "WITHDRAW_PENDING",
                "message": "You already have a withdrawal in progress. Please wait for it to complete.",
            },
        )

    total_deposited = _total_deposited_usdt(db, user.id)
    if total_deposited < MIN_DEPOSIT_FOR_WITHDRAW_USDT:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "DEPOSIT_REQUIRED",
                "message": (
                    f"Deposit at least ${MIN_DEPOSIT_FOR_WITHDRAW_USDT} to unlock "
                    f"withdrawals (deposited so far: ${total_deposited})"
                ),
                "total_deposited_usdt": float(total_deposited),
                "min_deposit_for_withdraw_usdt": float(MIN_DEPOSIT_FOR_WITHDRAW_USDT),
            },
        )

    gold_dec = to_gold_decimal(amount_gold)
    if gold_dec < Decimal(MIN_WITHDRAW_GOLD):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Minimum withdrawal is 50,000 Gold ($1.00 USDT)",
        )

    cooldown_remaining = _compute_withdraw_cooldown_seconds(db, user.id, now)
    if cooldown_remaining > 0:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={
                "code": "WITHDRAW_COOLDOWN",
                "message": "Only 1 withdrawal allowed every 24 hours.",
                "cooldown_remaining_seconds": cooldown_remaining,
            },
        )

    if Decimal(user.gold_balance) < gold_dec:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Insufficient withdrawable Gold",
        )
    # The deduction below is a conditional UPDATE, not this read:
    # concurrent requests can never deduct more than the balance
    # even if a future code path forgets the row lock (audit M3).

    unlocked_map_ids = db.execute(
        select(UserMap.map_id).where(UserMap.user_id == user.id)
    ).scalars().all()
    if not unlocked_map_ids:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No unlocked harbor")

    maps = db.execute(select(MapConfig).where(MapConfig.id.in_(unlocked_map_ids))).scalars().all()
    daily_limit_usd = max(m.daily_withdraw_limit_usd for m in maps)

    # 6 decimals (USDT's own precision) so amounts keep a representable
    # value instead of rounding to zero.
    usdt_amount = (gold_dec / Decimal(WITHDRAW_GOLD_PER_USDT)).quantize(Decimal("0.000001"))
    if usdt_amount <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Enter a valid Gold amount.",
        )
    # TON Connect payouts are fee-free for every player; every other
    # path keeps its network fee.
    fee_usdt = (
        Decimal("0")
        if via_ton_connect
        else WITHDRAWAL_NETWORK_FEES_USDT.get(network, Decimal("0"))
    )
    net_amount_usdt = usdt_amount - fee_usdt
    if net_amount_usdt <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Amount too small after network fee. Please withdraw a larger amount.",
        )
    if net_amount_usdt < MIN_NET_WITHDRAW_USDT:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Amount too small after network fee. "
                f"You would receive ${net_amount_usdt} after the ${fee_usdt} network fee; "
                f"at least ${MIN_NET_WITHDRAW_USDT} must remain."
            ),
        )
    if _today_withdrawn_usdt(db, user.id, now) + usdt_amount > Decimal(daily_limit_usd):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Exceeds your map-tier daily withdrawal limit of ${daily_limit_usd} USDT",
        )

    deducted = db.execute(
        update(User)
        .where(User.id == user.id, User.gold_balance >= gold_dec)
        .values(gold_balance=User.gold_balance - gold_dec)
    )
    if deducted.rowcount != 1:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Insufficient withdrawable Gold",
        )
    db.expire(user, ["gold_balance"])
    withdrawal = Withdrawal(
        user_id=user.id,
        amount_gold=gold_dec,
        amount_usdt=usdt_amount,
        fee_usdt=fee_usdt,
        net_amount_usdt=net_amount_usdt,
        network=network,
        address=address.strip(),
        status="PENDING",
        created_at=now,
    )
    db.add(withdrawal)
    db.flush()
    db.add(
        WalletTransaction(
            user_id=user.id,
            withdrawal_id=withdrawal.id,
            tx_type="withdraw",
            network=network,
            amount_usdt=usdt_amount,
            amount_gold=gold_dec,
            status="PENDING",
            created_at=now,
        )
    )
    db.commit()
    auto_started = False
    if via_ton_connect:
        from src.services.ton_payout import start_auto_payout

        auto_started = start_auto_payout(withdrawal.id)
    username = f"@{user.username}" if user.username else "(no username)"
    if via_ton_connect and auto_started:
        status_line = "Status: auto-payout in progress from the payout wallet"
    elif via_ton_connect:
        status_line = (
            "Status: PENDING — send the full amount manually from your "
            "TON wallet (auto-payout seed not set yet)"
        )
    else:
        status_line = "Status: PENDING — send payout manually"
    _notify_admin(
        f"💸 New withdrawal request\n"
        f"From: {username} (id {user.telegram_id})\n"
        f"Amount: ${usdt_amount} USDT ({gold_dec} Gold)\n"
        f"Network fee: ${fee_usdt} USDT\n"
        f"Net payout: ${net_amount_usdt} USDT\n"
        f"Network: {network}\n"
        f"Address: {address.strip()}\n"
        + (
            "Via TON Connect — no fee taken from the player.\n"
            if via_ton_connect
            else ""
        )
        + status_line
    )
    return build_game_state(db, user, now)


def get_leaderboard(
    db: Session,
    current_telegram_id: int,
    limit: int = 20,
) -> LeaderboardResponse:
    """Return top pirate captains ordered by total gold (gold_balance + upgrade_gold_balance)."""
    users = db.execute(select(User)).scalars().all()
    counts_rows = db.execute(
        select(UserMap.user_id, func.count(UserMap.id)).group_by(UserMap.user_id)
    ).all()
    unlocked_counts = {uid: cnt for uid, cnt in counts_rows}

    ranked = sorted(
        users,
        key=lambda u: (
            float(u.gold_balance) + float(u.upgrade_gold_balance),
            u.total_claim_count,
        ),
        reverse=True,
    )

    entries: list[LeaderboardEntryResponse] = []
    current_rank = 1
    for idx, u in enumerate(ranked, start=1):
        if u.telegram_id == current_telegram_id:
            current_rank = idx
        if idx <= limit:
            entries.append(
                LeaderboardEntryResponse(
                    rank=idx,
                    username=u.username or f"Captain_{str(u.telegram_id)[-4:]}",
                    total_gold=round(float(u.gold_balance) + float(u.upgrade_gold_balance), 2),
                    unlocked_maps=unlocked_counts.get(u.id, 1),
                    total_claims=u.total_claim_count,
                    is_current_user=(u.telegram_id == current_telegram_id),
                )
            )
    return LeaderboardResponse(entries=entries, current_user_rank=current_rank)


def claim_quest(
    db: Session,
    telegram_id: int,
    quest_id: str,
    now: datetime | None = None,
    first_name: str | None = None,
    last_name: str | None = None,
    map_id: int | None = None,
) -> GameStateResponse:
    """Validate milestone quest completion and credit its reward under row lock."""
    now = now or _now_utc()
    cfg = next((q for q in QUEST_CATALOG if q["id"] == quest_id), None)
    if cfg is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quest not found")

    user = _lock_user(db, telegram_id)
    existing = db.execute(
        select(QuestClaim)
        .where(QuestClaim.user_id == user.id, QuestClaim.quest_id == quest_id)
        .with_for_update()
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Quest already claimed")

    user_maps = db.execute(select(UserMap).where(UserMap.user_id == user.id)).scalars().all()
    unlocked_ids = {um.map_id for um in user_maps}

    if quest_id == NAME_FLAG_QUEST_ID:
        # The name in this request's signed initData is authoritative;
        # fall back to the stored name only when none was supplied.
        check_first = first_name if first_name is not None else user.first_name
        check_last = last_name if last_name is not None else user.last_name
        if not _has_pirate_flag(check_first, check_last):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "Add @PirateFleetX_bot to your Telegram name first, "
                    "then reopen the game and claim again."
                ),
            )
        user.first_name = check_first
        user.last_name = check_last
        # Crew goes to the harbor the player is viewing; if that harbor
        # is locked or unknown, use their highest unlocked harbor.
        target_map_id = map_id if map_id in unlocked_ids else max(unlocked_ids, default=1)
        user_map = _lock_user_map(db, user.id, target_map_id)
        map_cfg = db.get(MapConfig, target_map_id)
        if user_map is None or map_cfg is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Map is locked")
        _settle_expired_contracts(db, user_map, map_cfg, now)
        snapshot_accrue_user_map(user_map, map_cfg, now)
        if map_cfg.max_crew - user_map.crew_count < NAME_FLAG_CREW_REWARD:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"{map_cfg.name} does not have room for "
                    f"{NAME_FLAG_CREW_REWARD} more crew. Open a harbor with at "
                    f"least {NAME_FLAG_CREW_REWARD} free crew slots and claim again."
                ),
            )
        user_map.crew_count += NAME_FLAG_CREW_REWARD
        db.add(
            CrewContract(
                user_id=user.id,
                map_id=target_map_id,
                quantity=NAME_FLAG_CREW_REWARD,
                kind="name_flag",
                is_permanent=False,
                hired_at=now,
                expires_at=ensure_utc(now) + timedelta(days=CREW_CONTRACT_DAYS),
                settled_expired=False,
            )
        )
    else:
        progress = _compute_quest_progress(
            quest_id, user, user_maps, unlocked_ids, _wallet_quest_stats(db, user.id)
        )
        if progress < cfg["target"]:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Quest requirements not met")

        reward_dec = to_gold_decimal(cfg["reward_gold"])
        if cfg["reward_type"] == "gold":
            user.gold_balance = Decimal(user.gold_balance) + reward_dec
        else:
            user.upgrade_gold_balance = Decimal(user.upgrade_gold_balance) + reward_dec

    reward_dec = to_gold_decimal(cfg["reward_gold"])

    db.add(
        QuestClaim(
            user_id=user.id,
            quest_id=quest_id,
            reward_gold=reward_dec,
            reward_type=cfg["reward_type"],
            claimed_at=now,
        )
    )
    db.commit()
    return build_game_state(db, user, now)


def claim_daily_streak(
    db: Session,
    telegram_id: int,
    now: datetime | None = None,
) -> GameStateResponse:
    """Claim today's check-in reward from the 7-day streak ladder.

    One claim per UTC day. The ladder day follows the player's running
    streak (Day 1..7, then wraps); a gap of 2+ days restarts at Day 1
    unless the streak was restored with a rewarded ad (see the
    streak_restore ad placement). Storage keeps the original column
    semantics, so streaks earned before the ladder carry over.
    """
    now = now or _now_utc()
    today_utc = ensure_utc(now).date()
    user = _lock_user(db, telegram_id)
    streak = _streak_state(user, now)
    if streak["claimed_today"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Daily streak already claimed today",
        )
    bonus = streak["today_reward"]
    user.upgrade_gold_balance = Decimal(user.upgrade_gold_balance) + bonus
    # Stored value stays "consecutive days claimed including today, +1".
    user.daily_streak = streak["consecutive_days"] + 2
    user.daily_streak_claimed_date = today_utc
    db.commit()
    return build_game_state(db, user, now)


def _notify_admin(text: str) -> None:
    """Best-effort Telegram message to the admin channel/chat."""
    if not settings.admin_telegram_id or not settings.telegram_bot_token:
        return
    try:
        import httpx

        httpx.post(
            f"https://api.telegram.org/bot{settings.telegram_bot_token}/sendMessage",
            json={"chat_id": settings.admin_telegram_id, "text": text},
            timeout=10,
        )
    except Exception:
        pass


def _notify_admin_support_ticket(user: User, ticket: SupportTicket) -> None:
    username = f"@{user.username}" if user.username else "(no username)"
    _notify_admin(
        f"🆘 New support ticket {ticket.ticket_code}\n"
        f"From: {username} (id {user.telegram_id})\n"
        f"Topic: {ticket.topic}\n\n"
        f"{ticket.message}"
    )

def create_support_ticket(
    db: Session,
    telegram_id: int,
    topic: str,
    message: str,
    now: datetime | None = None,
) -> SupportTicketResponse:
    """Persist a Captain's Log support ticket and return confirmation metadata."""
    now = now or _now_utc()
    user = _lock_user(db, telegram_id)
    code = f"PF-{secrets.randbelow(900000) + 100000}"
    ticket = SupportTicket(
        ticket_code=code,
        user_id=user.id,
        topic=topic.strip(),
        message=message.strip(),
        status="OPEN",
        created_at=now,
    )
    db.add(ticket)
    db.commit()
    _notify_admin_support_ticket(user, ticket)
    return SupportTicketResponse(
        ticket_code=ticket.ticket_code,
        topic=ticket.topic,
        status=ticket.status,
        created_at=ensure_utc(ticket.created_at),
    )


def dev_reset_user(
    db: Session,
    telegram_id: int,
    now: datetime | None = None,
) -> GameStateResponse:
    """Reset a dev user's DB state cleanly (only reachable when ALLOW_DEV_AUTH=True)."""
    now = now or _now_utc()
    user = _lock_user(db, telegram_id)
    for model in (
        AdSession,
        QuestClaim,
        SupportTicket,
        AdView,
        CrewContract,
        TreasuryLedger,
        WalletTransaction,
        Withdrawal,
        UserMap,
    ):
        db.execute(delete(model).where(model.user_id == user.id))

    user.gold_balance = Decimal("0")
    user.upgrade_gold_balance = Decimal("0")
    user.partner_balance = Decimal("0")
    user.total_claim_count = 0
    user.daily_claim_count = 0
    user.daily_claim_date = ensure_utc(now).date()
    user.daily_ad_count = 0
    user.daily_ad_date = ensure_utc(now).date()
    user.daily_treasure_ad_count = 0
    user.daily_boost_ad_count = 0
    user.daily_bonus_ad_count = 0
    user.daily_free_crew_ad_count = 0
    user.daily_hold_fill_ad_count = 0
    user.daily_extra_treasure_ad_count = 0
    user.hold_fill_progress = 0
    user.hold_fill_last_ad_at = None
    user.ad_claim_credits_date = None
    user.unlock_discount_map_id = None
    user.unlock_discount_expires_at = None
    user.total_ad_count = 0
    user.ad_claim_credits = 0
    user.last_ad_at = None
    user.daily_streak = 1
    user.daily_streak_claimed_date = None

    map1 = db.execute(select(MapConfig).where(MapConfig.id == 1)).scalar_one()
    db.add(
        UserMap(
            user_id=user.id,
            map_id=1,
            crew_count=map1.free_initial_crew,
            hold_level=1,
            stored_unclaimed_gold=Decimal("0"),
            last_claimed_at=now,
            unlocked_at=now,
        )
    )
    db.add(
        CrewContract(
            user_id=user.id,
            map_id=1,
            quantity=map1.free_initial_crew,
            is_permanent=True,
            hired_at=now,
            expires_at=None,
            settled_expired=False,
        )
    )
    db.commit()
    return build_game_state(db, user, now)



# Matches tonconnect.INTENT_VERIFY_GRACE_SECONDS: a deposit intent stays
# verifiable (Pending) this long past its expiry before it counts Rejected.
INTENT_VERIFY_GRACE_SECONDS = 10 * 60


def _history_status(raw: str) -> str:
    """Normalize stored statuses to Pending | Completed | Rejected."""
    value = (raw or "").strip().upper()
    if value in {"CONFIRMED", "COMPLETED", "PAID", "CREDITED"}:
        return "Completed"
    if value in {"REJECTED", "FAILED", "EXPIRED", "CANCELLED", "CANCELED"}:
        return "Rejected"
    return "Pending"


def get_wallet_history(db: Session, telegram_id: int, limit: int = 20) -> WalletHistoryResponse:
    """Own deposit + withdrawal history, latest first (auth user only).

    Every entry carries a clear status: Pending, Completed or Rejected.
    TON Connect deposit intents appear too: Pending while verification is
    still possible, Completed once credited (shown through the credited
    wallet transaction, never twice), Rejected once the session expired
    without a matching transfer.
    """
    user = db.execute(select(User).where(User.telegram_id == telegram_id)).scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    limit = max(1, min(limit, 50))
    now = _now_utc()
    deposits = db.execute(
        select(WalletTransaction)
        .where(WalletTransaction.user_id == user.id, WalletTransaction.tx_type == "deposit")
        .order_by(WalletTransaction.created_at.desc(), WalletTransaction.id.desc())
        .limit(limit)
    ).scalars().all()
    intents = db.execute(
        select(TonDepositIntent)
        .where(TonDepositIntent.user_id == user.id)
        .order_by(TonDepositIntent.created_at.desc(), TonDepositIntent.id.desc())
        .limit(limit)
    ).scalars().all()
    withdrawals = db.execute(
        select(Withdrawal)
        .where(Withdrawal.user_id == user.id)
        .order_by(Withdrawal.created_at.desc(), Withdrawal.id.desc())
        .limit(limit)
    ).scalars().all()

    def split_network(label: str) -> tuple[str, str]:
        if "-" in label:
            cur, net = label.split("-", 1)
            return cur, net
        return "USDT", label

    deposit_entries: list[DepositHistoryEntry] = [
        DepositHistoryEntry(
            id=t.id,
            currency=split_network(t.network)[0],
            network=split_network(t.network)[1],
            amount_usd=float(t.amount_usdt),
            gold_credited=float(t.amount_gold),
            status=_history_status(t.status),
            status_detail=(
                "Gold credited to your balance."
                if _history_status(t.status) == "Completed"
                else None
            ),
            tx_hash=t.tx_hash,
            created_at=t.created_at,
        )
        for t in deposits
    ]
    credited_hashes = {t.tx_hash for t in deposits if t.tx_hash}
    expired_any = False
    for intent in intents:
        if intent.status == "CONFIRMED" and intent.tx_hash in credited_hashes:
            continue  # already shown as the credited wallet transaction
        intent_status = _history_status(intent.status)
        detail: str | None = None
        if intent_status == "Pending":
            expires_at = ensure_utc(intent.expires_at)
            if now > expires_at + timedelta(seconds=INTENT_VERIFY_GRACE_SECONDS):
                intent.status = "EXPIRED"
                expired_any = True
                intent_status = "Rejected"
                detail = "Deposit session expired before the transfer was confirmed."
            else:
                detail = "Waiting for on-chain confirmation."
        elif intent_status == "Rejected":
            detail = "Deposit session expired before the transfer was confirmed."
        elif intent_status == "Completed":
            detail = "Gold credited to your balance."
        deposit_entries.append(
            DepositHistoryEntry(
                id=-intent.id,
                currency="USDT",
                network="TON",
                amount_usd=float(intent.amount_usdt),
                gold_credited=(
                    float(Decimal(intent.amount_usdt) * DEPOSIT_GOLD_PER_USDT)
                    if intent_status == "Completed"
                    else 0.0
                ),
                status=intent_status,
                status_detail=detail,
                tx_hash=intent.tx_hash,
                created_at=intent.created_at,
            )
        )
    if expired_any:
        db.commit()
    deposit_entries.sort(key=lambda e: (ensure_utc(e.created_at), e.id), reverse=True)
    deposit_entries = deposit_entries[:limit]

    return WalletHistoryResponse(
        deposits=deposit_entries,
        withdrawals=[
            WithdrawalHistoryEntry(
                id=w.id,
                network=w.network.replace("USDT-", ""),
                amount_usd=float(w.amount_usdt),
                fee_usd=float(w.fee_usdt or 0),
                net_received_usd=float(
                    w.net_amount_usdt if w.net_amount_usdt is not None else w.amount_usdt
                ),
                gold_deducted=float(w.amount_gold),
                status=_history_status(w.status),
                reject_reason=w.reject_reason,
                tx_hash=w.tx_hash,
                created_at=w.created_at,
                completed_at=w.completed_at,
                rejected_at=w.rejected_at,
            )
            for w in withdrawals
        ],
    )
