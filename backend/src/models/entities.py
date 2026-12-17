from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.config.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def utc_today() -> date:
    return datetime.now(timezone.utc).date()


# Daily counters refresh at midnight IST (Asia/Kolkata has no DST).
IST_TZ = timezone(timedelta(hours=5, minutes=30))


def ist_today() -> date:
    return datetime.now(IST_TZ).date()


class MapConfig(Base):
    """Static configuration for the 6 Pirate Fleet harbors."""

    __tablename__ = "maps"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    unlock_cost: Mapped[int] = mapped_column(Integer, nullable=False)
    max_crew: Mapped[int] = mapped_column(Integer, nullable=False)
    free_initial_crew: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    loot_per_pirate_per_day: Mapped[int] = mapped_column(Integer, nullable=False)
    base_pirate_cost: Mapped[int] = mapped_column(Integer, nullable=False)
    base_hold: Mapped[int] = mapped_column(Integer, nullable=False)
    base_hold_upgrade_cost: Mapped[int] = mapped_column(Integer, nullable=False)
    daily_withdraw_limit_usd: Mapped[int] = mapped_column(Integer, nullable=False)


class User(Base):
    """Telegram Mini App player account with dual Gold balances & anti-abuse tracking."""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    telegram_id: Mapped[int] = mapped_column(BigInteger, unique=True, index=True, nullable=False)
    username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    first_name: Mapped[str | None] = mapped_column(String(128), nullable=True)
    last_name: Mapped[str | None] = mapped_column(String(128), nullable=True)
    gold_balance: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("0"))
    upgrade_gold_balance: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("0"))
    partner_balance: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("0"))
    referred_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    referral_bonus_paid: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    referral_flagged: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    signup_ip: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    total_claim_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    daily_claim_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    daily_claim_date: Mapped[date] = mapped_column(Date, nullable=False, default=ist_today)
    daily_ad_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    daily_ad_date: Mapped[date] = mapped_column(Date, nullable=False, default=ist_today)
    daily_treasure_ad_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    daily_boost_ad_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    daily_bonus_ad_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    daily_free_crew_ad_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    daily_hold_fill_ad_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # Instant Hold Fill progress toward HOLD_FILL_ADS_REQUIRED ads; refreshes
    # daily at midnight IST (progress and the once-a-day fill both reset).
    hold_fill_progress: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    hold_fill_last_ad_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    daily_extra_treasure_ad_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # Server-side harbor unlock discount earned by watching an ad:
    # bound to one map, expires, and is cleared on use.
    unlock_discount_map_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    unlock_discount_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    total_ad_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    ad_claim_credits: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_ad_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    daily_streak: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    daily_streak_claimed_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    maps: Mapped[list["UserMap"]] = relationship("UserMap", back_populates="user", cascade="all, delete-orphan")


class UserMap(Base):
    """Per-user unlocked harbor progress with snapshot accrual timestamps and 2x boost."""

    __tablename__ = "user_maps"
    __table_args__ = (UniqueConstraint("user_id", "map_id", name="uq_user_map"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    map_id: Mapped[int] = mapped_column(ForeignKey("maps.id"), nullable=False, index=True)
    crew_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    hold_level: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    stored_unclaimed_gold: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("0"))
    last_claimed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    boost_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    unlocked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    user: Mapped["User"] = relationship("User", back_populates="maps")
    map_config: Mapped["MapConfig"] = relationship("MapConfig")


class CrewContract(Base):
    """90-day validity contracts for hired crew batches (Map 1 starter 10 are permanent)."""

    __tablename__ = "crew_contracts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    map_id: Mapped[int] = mapped_column(ForeignKey("maps.id"), nullable=False, index=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    kind: Mapped[str] = mapped_column(String(24), nullable=False, default="hire")
    is_permanent: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    hired_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    settled_expired: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)


class Withdrawal(Base):
    """Player USDT withdrawal requests subject to map-tier caps and 24h cooldown."""

    __tablename__ = "withdrawals"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    amount_gold: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    amount_usdt: Mapped[Decimal] = mapped_column(Numeric(12, 6), nullable=False)
    fee_usdt: Mapped[Decimal | None] = mapped_column(Numeric(12, 6), nullable=True)
    net_amount_usdt: Mapped[Decimal | None] = mapped_column(Numeric(12, 6), nullable=True)
    network: Mapped[str] = mapped_column(String(24), nullable=False)
    address: Mapped[str] = mapped_column(String(128), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="PENDING", index=True)
    tx_hash: Mapped[str | None] = mapped_column(String(128), nullable=True)
    payout_track_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now, index=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    rejected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reject_reason: Mapped[str | None] = mapped_column(String(256), nullable=True)


class WalletTransaction(Base):
    """Audit log for USDT deposits and withdrawals."""

    __tablename__ = "wallet_transactions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    withdrawal_id: Mapped[int | None] = mapped_column(
        ForeignKey("withdrawals.id"), nullable=True, index=True
    )
    tx_type: Mapped[str] = mapped_column(String(16), nullable=False)
    network: Mapped[str] = mapped_column(String(24), nullable=False)
    amount_usdt: Mapped[Decimal] = mapped_column(Numeric(12, 4), nullable=False)
    amount_gold: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    tx_hash: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class TreasuryLedger(Base):
    """Internal 70% Prize Pool / 10% Referral Pool / 20% Admin Margin split on USDT deposits."""

    __tablename__ = "treasury_ledger"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    wallet_tx_id: Mapped[int | None] = mapped_column(ForeignKey("wallet_transactions.id"), nullable=True)
    deposit_usdt: Mapped[Decimal] = mapped_column(Numeric(12, 4), nullable=False)
    prize_pool_usdt: Mapped[Decimal] = mapped_column(Numeric(12, 4), nullable=False)
    referral_pool_usdt: Mapped[Decimal] = mapped_column(Numeric(12, 4), nullable=False)
    admin_margin_usdt: Mapped[Decimal] = mapped_column(Numeric(12, 4), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class AdView(Base):
    """Server-verified rewarded ad audit log."""

    __tablename__ = "ad_views"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    placement: Mapped[str] = mapped_column(String(24), nullable=False)
    map_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reward_gold: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("0"))
    transaction_id: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now, index=True)


class AdSession(Base):
    """One-time ad-watch session: issued before the ad shows, redeemed for
    the reward only after a minimum watch time. Stops direct API calls
    from farming ad rewards without watching anything."""

    __tablename__ = "ad_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    placement: Mapped[str] = mapped_column(String(24), nullable=False)
    map_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class QuestClaim(Base):
    """Tracks one-time milestone quest claims per user."""

    __tablename__ = "quest_claims"
    __table_args__ = (UniqueConstraint("user_id", "quest_id", name="uq_user_quest_claim"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    quest_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    reward_gold: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    reward_type: Mapped[str] = mapped_column(String(24), nullable=False)
    claimed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class SupportTicket(Base):
    """Player support requests submitted from Captain's Log Contacts."""

    __tablename__ = "support_tickets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ticket_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    topic: Mapped[str] = mapped_column(String(64), nullable=False)
    message: Mapped[str] = mapped_column(String(1000), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="OPEN")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)


class TonDepositIntent(Base):
    """One TON Connect deposit attempt: the wallet and amount the player
    promised to send. The backend credits Gold only when a matching,
    fresh, never-credited USDT transfer lands in the owner's wallet."""

    __tablename__ = "ton_deposit_intents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    sender_address: Mapped[str] = mapped_column(String(80), nullable=False)  # raw wc:HEX form
    amount_usdt: Mapped[Decimal] = mapped_column(Numeric(12, 6), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="PENDING", index=True)
    tx_hash: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class DepositAddress(Base):
    """Per-user static OxaPay deposit address for one currency/network pair."""

    __tablename__ = "deposit_addresses"
    __table_args__ = (
        UniqueConstraint("user_id", "currency", "network", name="uq_deposit_address_user_currency_network"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    currency: Mapped[str] = mapped_column(String(16), nullable=False)
    network: Mapped[str] = mapped_column(String(24), nullable=False)
    address: Mapped[str] = mapped_column(String(256), nullable=False)
    provider_track_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    order_id: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
