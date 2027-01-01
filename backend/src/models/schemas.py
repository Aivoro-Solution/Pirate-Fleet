from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


class AuthInitRequest(BaseModel):
    referral_code: str | None = Field(default=None, description="Optional start_param e.g. ref_12345")


class HireCrewRequest(BaseModel):
    quantity: Literal[1, 10, 50] | None = None
    mode: Literal["fixed", "max"] = "fixed"


class ClaimMapRequest(BaseModel):
    ad_verified: bool = False
    ad_token: str | None = None


class DepositRequest(BaseModel):
    network: Literal["USDT-BEP20", "USDT-TON"]
    amount_usdt: float = Field(..., ge=1.0)


class DepositAddressRequest(BaseModel):
    currency: str = Field(..., min_length=2, max_length=16)
    network: str = Field(..., min_length=2, max_length=24)


class DepositAddressResponse(BaseModel):
    currency: str
    network: str
    address: str


class TonProofDomain(BaseModel):
    length_bytes: int = Field(..., alias="lengthBytes", ge=0, le=256)
    value: str = Field(..., min_length=1, max_length=256)

    model_config = {"populate_by_name": True}


class TonProofItem(BaseModel):
    timestamp: int = Field(..., ge=0)
    domain: TonProofDomain
    payload: str = Field(..., min_length=1, max_length=256)
    signature: str = Field(..., min_length=1, max_length=256)  # base64 Ed25519 signature


class TonProofSubmission(BaseModel):
    """Wallet ownership proof from TON Connect (account + signed proof)."""

    address: str = Field(..., min_length=6, max_length=128)
    public_key: str = Field(..., min_length=32, max_length=128)  # hex
    wallet_state_init: str = Field(..., min_length=1, max_length=8192)  # base64 BoC
    proof: TonProofItem


class TonProofPayloadResponse(BaseModel):
    payload: str
    expires_at: datetime


class WithdrawRequest(BaseModel):
    network: Literal["USDT-BEP20", "USDT-TON", "USDT-Polygon"]
    address: str = Field(..., min_length=6, max_length=128)
    # Minimum is enforced in the service.
    amount_gold: float = Field(..., gt=0, le=100_000_000, allow_inf_nan=False)
    # TON Connect payout to the connected wallet: no network fee is taken
    # from the player on this path (USDT-TON only). The flag alone is
    # never enough — a verified ton_proof for the destination wallet is
    # required, otherwise the request is rejected.
    via_ton_connect: bool = False
    ton_proof: TonProofSubmission | None = None


class TonDepositIntentRequest(BaseModel):
    # The sender wallet is derived from the verified ton_proof, never
    # from a client-supplied address.
    ton_proof: TonProofSubmission
    # Minimum is enforced in the service.
    amount_usdt: float = Field(..., gt=0, le=10_000.0, allow_inf_nan=False)


class TonDepositIntentResponse(BaseModel):
    intent_id: int
    owner_address: str
    jetton_master: str
    sender_jetton_wallet: str
    amount_usdt: float
    # Unique per intent; the frontend puts the memo in the jetton
    # transfer's text comment and the query_id in its query_id field,
    # so the player never types anything by hand.
    memo: str
    query_id: str
    expires_at: datetime


class TonDepositVerifyRequest(BaseModel):
    intent_id: int = Field(..., ge=1)


AD_PLACEMENTS = Literal[
    "claim",
    "treasure",
    "boost",
    "daily_bonus",
    "unlock_discount",
    "free_crew",
    "hold_fill",
    "extra_treasure",
    "streak_restore",
]


class UnlockMapRequest(BaseModel):
    use_discount: bool = False


class AdSessionRequest(BaseModel):
    placement: AD_PLACEMENTS
    map_id: int | None = None


class AdSessionResponse(BaseModel):
    session_token: str
    min_watch_seconds: int
    # Server-issued Monetag ymid for this ad show; the frontend
    # passes it to show_XXX({ ymid, requestVar }) so the S2S
    # postback can be matched back to this session.
    ymid: str
    # True when rewards credit only from the Monetag postback; the
    # frontend then shows "Reward processing…" and polls game state.
    s2s_required: bool = False


class AdRewardRequest(BaseModel):
    """In-game ad reward redemption. The one-time session token
    travels in the POST body, never in a URL query string where it
    would land in access logs (audit Low)."""

    placement: AD_PLACEMENTS
    map_id: int | None = None
    transaction_id: str | None = None
    session_token: str | None = None


class ReferralFriendResponse(BaseModel):
    telegram_id: int
    username: str | None
    claims_completed: int
    bonus_unlocked: bool
    flagged: bool
    joined_at: datetime
    # Real per-friend earnings credited to the referrer (signup bonus +
    # claim commission + deposit commission) from the referral ledger.
    earnings_gold: float = 0.0
    bonus_gold: float = 0.0
    claim_commission_gold: float = 0.0
    deposit_commission_gold: float = 0.0


class MapStateResponse(BaseModel):
    id: int
    name: str
    unlocked: bool
    can_unlock: bool
    unlock_cost: int
    max_crew: int
    crew_count: int
    loot_per_pirate_per_day: int
    base_pirate_cost: int
    hold_level: int
    max_hold_level: int
    hold_capacity: int
    next_hold_capacity: int | None
    hold_upgrade_cost: int | None
    fill_duration_hours: float | None
    stored_unclaimed_gold: float
    pending_gold: float
    total_claimable_gold: float
    daily_withdraw_limit_usd: int
    bulk_hire_costs: dict[str, int]
    max_affordable_crew: int
    max_affordable_cost: int
    boost_active: bool
    boost_remaining_seconds: int
    boost_eligible: bool
    unlock_discount_active: bool = False
    discounted_unlock_cost: int | None = None
    unlock_discount_expires_at: datetime | None = None
    next_contract_expires_at: datetime | None
    next_contract_quantity: int | None = None
    active_contract_count: int
    free_crew_count: int = 0
    free_crew_remaining_seconds: int = 0
    # Per-harbor Instant Hold Fill progress (audit Low).
    hold_fill_progress: int = 0
    hold_fill_cooldown_remaining_seconds: int = 0


class TransactionResponse(BaseModel):
    id: int
    tx_type: str
    network: str
    amount_usdt: float
    amount_gold: float
    status: str
    created_at: datetime


class DepositHistoryEntry(BaseModel):
    id: int
    currency: str
    network: str
    amount_usd: float
    gold_credited: float
    # Pending | Completed | Rejected
    status: str
    status_detail: str | None = None
    tx_hash: str | None = None
    created_at: datetime


class WithdrawalHistoryEntry(BaseModel):
    id: int
    network: str
    amount_usd: float
    fee_usd: float
    net_received_usd: float
    gold_deducted: float
    # Pending | Completed | Rejected
    status: str
    reject_reason: str | None = None
    tx_hash: str | None = None
    created_at: datetime
    completed_at: datetime | None = None
    rejected_at: datetime | None = None


class WalletHistoryResponse(BaseModel):
    deposits: list[DepositHistoryEntry]
    withdrawals: list[WithdrawalHistoryEntry]


class TreasuryEntryResponse(BaseModel):
    id: int
    deposit_usdt: float
    prize_pool_usdt: float
    referral_pool_usdt: float
    admin_margin_usdt: float
    created_at: datetime


class QuestStateResponse(BaseModel):
    id: str
    title: str
    description: str
    reward_gold: float
    reward_type: Literal["gold", "upgrade_gold", "crew"]
    progress: float
    target: float
    claimed: bool
    icon: Literal["anchor", "coins", "compass", "users", "wallet"]
    category: Literal["milestone", "wallet"] = "milestone"
    unit: Literal["count", "usd"] = "count"


class ClaimQuestRequest(BaseModel):
    map_id: int | None = None


class SupportTicketRequest(BaseModel):
    topic: str = Field(..., min_length=2, max_length=64)
    message: str = Field(..., min_length=3, max_length=1000)


class SupportTicketResponse(BaseModel):
    ticket_code: str
    topic: str
    status: str
    created_at: datetime


class GameStateResponse(BaseModel):
    telegram_id: int
    username: str | None
    gold_balance: float
    upgrade_gold_balance: float
    total_spendable_gold: float
    usdt_equivalent: float
    total_hourly_gold_rate: float
    partner_balance: float
    partner_transfer_min_gold: float
    deposit_gold_per_usdt: int
    withdraw_gold_per_usdt: int
    min_deposit_usdt: float
    is_owner: bool = False
    min_withdraw_gold: int
    total_deposited_usdt: float
    min_deposit_for_withdraw_usdt: float
    daily_withdraw_limit_usd: int
    withdraw_cooldown_remaining_seconds: int
    total_claim_count: int
    daily_claim_count: int
    free_claim_limit: int
    requires_ad_for_next_claim: bool
    ad_claim_credits: int
    daily_ad_count: int
    max_daily_ads: int
    daily_treasure_ad_count: int
    max_treasure_ads_per_day: int
    daily_boost_ad_count: int
    max_boost_ads_per_day: int
    daily_bonus_ad_count: int = 0
    max_daily_bonus_ads_per_day: int = 1
    daily_free_crew_ad_count: int = 0
    max_free_crew_ads_per_day: int = 2
    daily_hold_fill_ad_count: int = 0
    max_hold_fill_ads_per_day: int = 1
    hold_fill_progress: int = 0
    hold_fill_ads_required: int = 3
    hold_fill_cooldown_remaining_seconds: int = 0
    daily_extra_treasure_ad_count: int = 0
    max_extra_treasure_ads_per_day: int = 1
    ad_cooldown_remaining_seconds: int
    daily_streak: int
    daily_streak_claimed_date: str | None
    # 7-day check-in streak ladder state (UTC days).
    streak_consecutive_days: int = 0
    streak_today_day: int = 1
    streak_today_reward: float = 200.0
    streak_claimed_today: bool = False
    streak_restore_available: bool = False
    streak_broken_days: int = 0
    streak_ladder: list[float] = []
    last_withdraw_at: datetime | None
    referral_link: str
    friends: list[ReferralFriendResponse]
    maps: list[MapStateResponse]
    quests: list[QuestStateResponse]
    transactions: list[TransactionResponse]
    treasury_ledger: list[TreasuryEntryResponse]


class ClaimResponse(BaseModel):
    claimed_gold: float
    gold_credited: float
    upgrade_gold_credited: float
    gold_balance: float
    upgrade_gold_balance: float
    daily_claim_count: int
    requires_ad_for_next_claim: bool
    partner_commission_credited: float
    referral_signup_bonus_triggered: bool
    state: GameStateResponse


class AdRewardResponse(BaseModel):
    placement: str
    # credited | already_credited | pending | no_reward | rejected.
    # "pending" (S2S mode): the ad counted on the client but the
    # reward lands only when Monetag's valued postback arrives.
    status: str = "credited"
    reward_upgrade_gold: float
    reward_gold: float = 0
    boost_expires_at: datetime | None
    discount_map_id: int | None = None
    discount_expires_at: datetime | None = None
    free_crew_added: int = 0
    free_crew_expires_at: datetime | None = None
    hold_fill_progress: int = 0
    hold_filled: bool = False
    streak_restored: bool = False
    ad_claim_credits: int
    daily_ad_count: int
    state: GameStateResponse


class LeaderboardEntryResponse(BaseModel):
    rank: int
    username: str
    total_gold: float
    unlocked_maps: int
    total_claims: int
    is_current_user: bool


class LeaderboardResponse(BaseModel):
    entries: list[LeaderboardEntryResponse]
    current_user_rank: int



