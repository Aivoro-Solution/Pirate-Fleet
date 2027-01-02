import math
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

DEPOSIT_GOLD_PER_USDT = 10_000
WITHDRAW_GOLD_PER_USDT = 50_000
MIN_DEPOSIT_USDT = 1.0
MIN_WITHDRAW_GOLD = 50_000
MIN_DEPOSIT_FOR_WITHDRAW_USDT = Decimal("10")
# OxaPay payout network fees, deducted from the user's withdrawal amount.
WITHDRAWAL_NETWORK_FEES_USDT = {
    "USDT-BEP20": Decimal("0.25"),
    "USDT-TON": Decimal("0.25"),
    "USDT-Polygon": Decimal("0.20"),
}
MIN_NET_WITHDRAW_USDT = Decimal("0.50")

# The game owner's Telegram account. This only identifies the admin
# account; every deposit minimum, withdrawal gate, limit, cooldown and
# fee applies to it exactly as to any other player.
OWNER_TELEGRAM_ID = 7559134196


def is_owner(telegram_id: int) -> bool:
    return telegram_id == OWNER_TELEGRAM_ID

CLAIM_MAIN_SPLIT = Decimal("0.80")
CLAIM_UPGRADE_SPLIT = Decimal("0.20")

TREASURY_PRIZE_POOL_PCT = Decimal("0.70")
TREASURY_REFERRAL_POOL_PCT = Decimal("0.10")
TREASURY_ADMIN_MARGIN_PCT = Decimal("0.20")

REFERRAL_SIGNUP_BONUS_GOLD = Decimal("500")
REFERRAL_REQUIRED_CLAIMS_FOR_BONUS = 3
REFERRAL_CLAIM_COMMISSION_RATE = Decimal("0.10")
REFERRAL_COMMISSION_WINDOW_DAYS = 60
REFERRAL_DEPOSIT_COMMISSION_RATE = Decimal("0.05")
REFERRAL_IP_FLAG_THRESHOLD = 3
MIN_PARTNER_TRANSFER_GOLD = Decimal("1.0000")

# 7-day check-in streak ladder (Upgrade Gold, one reward per UTC day).
# After Day 7 the cycle wraps back to Day 1.
STREAK_LADDER_UPGRADE_GOLD = (
    Decimal("200"),
    Decimal("400"),
    Decimal("600"),
    Decimal("900"),
    Decimal("1200"),
    Decimal("1600"),
    Decimal("2000"),
)

MAX_HOLD_LEVEL = 10
CREW_CONTRACT_DAYS = 90
FREE_DAILY_CLAIM_LIMIT = 5
MAX_TOTAL_ADS_PER_DAY = 8
MAX_TREASURE_ADS_PER_DAY = 5
MAX_BOOST_ADS_PER_DAY = 3
TREASURE_AD_REWARD_GOLD = Decimal("500")
MAX_DAILY_BONUS_ADS_PER_DAY = 1
DAILY_BONUS_AD_REWARD_GOLD = Decimal("2000")
MAX_FREE_CREW_ADS_PER_DAY = 2
FREE_CREW_AD_CREW = 5
FREE_CREW_AD_DURATION_SECONDS = 3600
# Instant Hold Fill: watch this many ads to fill the current Hold once;
# these ads do not count toward MAX_TOTAL_ADS_PER_DAY.
HOLD_FILL_ADS_REQUIRED = 3
MAX_HOLD_FILLS_PER_DAY = 1
HOLD_FILL_AD_COOLDOWN_SECONDS = 15
MAX_EXTRA_TREASURE_ADS_PER_DAY = 1
EXTRA_TREASURE_AD_REWARD_GOLD = Decimal("250")
UNLOCK_DISCOUNT_RATE = Decimal("0.20")
UNLOCK_DISCOUNT_TTL_SECONDS = 600
AD_COOLDOWN_SECONDS = 15
BOOST_DURATION_SECONDS = 3600
BOOST_ELIGIBLE_MAP_IDS = {1, 2}

WITHDRAW_COOLDOWN_SECONDS = 24 * 3600
SECONDS_PER_DAY = 86_400


def to_gold_decimal(value: float | int | Decimal) -> Decimal:
    return Decimal(str(value)).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)


def to_usdt_decimal(value: float | int | Decimal) -> Decimal:
    return Decimal(str(value)).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)


def round_half_up_int(val: float) -> int:
    """Half-up integer rounding matching JS Math.round(val) for non-negative values."""
    return int(math.floor(val + 0.5))


def round_to_25(val: float) -> int:
    """Half-up multiple-of-25 rounding matching JS Math.round(val / 25) * 25."""
    return int(math.floor((val / 25.0) + 0.5) * 25)


def calc_hold_capacity(base_hold: int, level: int) -> int:
    """hold_capacity(L) = round_to_25(base_hold * (1 + 0.25 * (L - 1))) for L in 1..10."""
    clamped = max(1, min(level, MAX_HOLD_LEVEL))
    return round_to_25(base_hold * (1.0 + 0.25 * (clamped - 1)))


def calc_hold_upgrade_cost(base_hold_upgrade_cost: int, current_level: int) -> int:
    """hold_upgrade_cost(L -> L+1) = round_to_25(base_cost * (1.50 ** (L - 1)))."""
    if current_level >= MAX_HOLD_LEVEL:
        raise ValueError("Hold is already at maximum level")
    return round_to_25(base_hold_upgrade_cost * (1.50 ** (current_level - 1)))


def calc_pirate_cost(base_pirate_cost: int, pirate_index: int, max_crew: int) -> int:
    """Progressive 1.0x -> 1.5x linear cost for pirate at index i."""
    if max_crew <= 0:
        return base_pirate_cost
    return round_half_up_int(base_pirate_cost * (1.0 + 0.50 * (pirate_index / max_crew)))


def calc_bulk_crew_cost(
    base_pirate_cost: int,
    current_crew: int,
    quantity: int,
    max_crew: int,
) -> int:
    """Exact total Gold cost to hire `quantity` pirates starting from `current_crew`."""
    if quantity <= 0:
        return 0
    end_idx = min(max_crew, current_crew + quantity)
    return sum(calc_pirate_cost(base_pirate_cost, i, max_crew) for i in range(current_crew, end_idx))


def calc_max_affordable_crew(
    base_pirate_cost: int,
    current_crew: int,
    max_crew: int,
    total_spendable_gold: float | Decimal,
) -> tuple[int, int]:
    """Compute (max_quantity, total_cost) affordable using upgrade_gold + gold_balance."""
    budget = float(total_spendable_gold)
    total_cost = 0
    hired = 0
    for idx in range(current_crew, max_crew):
        next_cost = calc_pirate_cost(base_pirate_cost, idx, max_crew)
        if total_cost + next_cost > budget:
            break
        total_cost += next_cost
        hired += 1
    return hired, total_cost


def split_spend_balances(
    upgrade_gold_balance: Decimal,
    gold_balance: Decimal,
    cost: Decimal,
) -> tuple[Decimal, Decimal]:
    """Deduct from upgrade_gold_balance first, then gold_balance for any remainder."""
    total_avail = Decimal(upgrade_gold_balance) + Decimal(gold_balance)
    if total_avail < cost:
        raise ValueError("Insufficient Gold")
    from_upgrade = min(Decimal(upgrade_gold_balance), cost)
    from_main = cost - from_upgrade
    return Decimal(upgrade_gold_balance) - from_upgrade, Decimal(gold_balance) - from_main


def split_claim_80_20(claimed_gold: Decimal) -> tuple[Decimal, Decimal]:
    """Credit 80% to withdrawable gold_balance and 20% to locked upgrade_gold_balance."""
    main_share = to_gold_decimal(claimed_gold * CLAIM_MAIN_SPLIT)
    upgrade_share = to_gold_decimal(claimed_gold - main_share)
    return main_share, upgrade_share


def calc_loot_rate_per_sec(
    crew_count: int,
    loot_per_pirate_per_day: int,
    multiplier: float = 1.0,
) -> float:
    return (max(0, crew_count) * loot_per_pirate_per_day * multiplier) / SECONDS_PER_DAY


def calc_fill_duration_hours(
    capacity: int,
    crew_count: int,
    loot_per_pirate_per_day: int,
    multiplier: float = 1.0,
) -> float | None:
    """Hours required to fill an empty Hold at current crew count and boost multiplier."""
    daily_loot = max(0, crew_count) * loot_per_pirate_per_day * multiplier
    if daily_loot <= 0:
        return None
    return round(capacity / (daily_loot / 24.0), 2)


def ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def compute_pending_gold(
    stored_unclaimed_gold: Decimal,
    last_claimed_at: datetime,
    crew_count: int,
    loot_per_pirate_per_day: int,
    hold_capacity: int,
    now: datetime,
    boost_expires_at: datetime | None = None,
) -> Decimal:
    """
    Compute unclaimed gold accrued between last_claimed_at and now,
    applying 2x boost only over the overlapping boost window and capping at hold_capacity.
    """
    stored = max(Decimal("0"), Decimal(stored_unclaimed_gold))
    capacity_dec = Decimal(hold_capacity)
    if stored >= capacity_dec or crew_count <= 0:
        return Decimal("0")

    t_start = ensure_utc(last_claimed_at)
    t_end = ensure_utc(now)
    if t_end <= t_start:
        return Decimal("0")

    boosted_seconds = 0.0
    if boost_expires_at is not None:
        b_end = ensure_utc(boost_expires_at)
        if b_end > t_start:
            overlap_end = min(t_end, b_end)
            boosted_seconds = max(0.0, (overlap_end - t_start).total_seconds())

    total_seconds = (t_end - t_start).total_seconds()
    normal_seconds = max(0.0, total_seconds - boosted_seconds)
    base_rate = calc_loot_rate_per_sec(crew_count, loot_per_pirate_per_day, 1.0)
    accrued = to_gold_decimal(normal_seconds * base_rate + boosted_seconds * (base_rate * 2.0))
    room = capacity_dec - stored
    return min(room, accrued)


def snapshot_accrue_user_map(user_map, map_cfg, now: datetime) -> Decimal:
    """
    Anti-exploit snapshot: accrue pending loot up to `now` under the existing
    crew_count & hold_level into stored_unclaimed_gold and advance last_claimed_at.
    """
    cap = calc_hold_capacity(map_cfg.base_hold, user_map.hold_level)
    pending = compute_pending_gold(
        stored_unclaimed_gold=user_map.stored_unclaimed_gold,
        last_claimed_at=user_map.last_claimed_at,
        crew_count=user_map.crew_count,
        loot_per_pirate_per_day=map_cfg.loot_per_pirate_per_day,
        hold_capacity=cap,
        now=now,
        boost_expires_at=user_map.boost_expires_at,
    )
    user_map.stored_unclaimed_gold = min(
        Decimal(cap),
        Decimal(user_map.stored_unclaimed_gold) + pending,
    )
    user_map.last_claimed_at = ensure_utc(now)
    return pending
