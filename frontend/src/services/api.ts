import WebApp from '@twa-dev/sdk';
import { WalletNetwork } from '../types/game';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || '';

function buildHeaders(): HeadersInit {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (WebApp.initData) {
    headers['X-Telegram-Init-Data'] = WebApp.initData;
  } else {
    headers['X-Telegram-User-Id'] = String(WebApp.initDataUnsafe?.user?.id ?? 7742091);
    headers['X-Telegram-Username'] = WebApp.initDataUnsafe?.user?.username ?? 'pirate_captain';
  }
  return headers;
}

export interface ApiReferralFriend {
  telegram_id: number;
  username: string | null;
  claims_completed: number;
  bonus_unlocked: boolean;
  flagged: boolean;
  joined_at: string;
}

export interface ApiMapState {
  id: number;
  name: string;
  unlocked: boolean;
  can_unlock: boolean;
  unlock_cost: number;
  max_crew: number;
  crew_count: number;
  loot_per_pirate_per_day: number;
  base_pirate_cost: number;
  hold_level: number;
  max_hold_level: number;
  hold_capacity: number;
  next_hold_capacity: number | null;
  hold_upgrade_cost: number | null;
  fill_duration_hours: number | null;
  stored_unclaimed_gold: number;
  pending_gold: number;
  total_claimable_gold: number;
  daily_withdraw_limit_usd: number;
  bulk_hire_costs: Record<string, number>;
  max_affordable_crew: number;
  max_affordable_cost: number;
  boost_active: boolean;
  boost_remaining_seconds: number;
  boost_eligible: boolean;
  unlock_discount_active?: boolean;
  discounted_unlock_cost?: number | null;
  unlock_discount_expires_at?: string | null;
  next_contract_expires_at: string | null;
  next_contract_quantity?: number | null;
  active_contract_count: number;
  free_crew_count?: number;
  free_crew_remaining_seconds?: number;
}

export interface ApiQuestState {
  id: string;
  title: string;
  description: string;
  reward_gold: number;
  reward_type: 'gold' | 'upgrade_gold' | 'crew';
  progress: number;
  target: number;
  claimed: boolean;
  icon: 'anchor' | 'coins' | 'compass' | 'users' | 'wallet';
  category?: 'milestone' | 'wallet';
  unit?: 'count' | 'usd';
}

export interface ApiTransaction {
  id: number;
  tx_type: 'deposit' | 'withdraw';
  network: WalletNetwork;
  amount_usdt: number;
  amount_gold: number;
  status: 'Confirmed' | 'PENDING' | 'COMPLETED' | 'REJECTED';
  created_at: string;
}

export interface ApiTreasuryEntry {
  id: number;
  deposit_usdt: number;
  prize_pool_usdt: number;
  referral_pool_usdt: number;
  admin_margin_usdt: number;
  created_at: string;
}

export interface ApiGameState {
  telegram_id: number;
  username: string | null;
  gold_balance: number;
  upgrade_gold_balance: number;
  total_spendable_gold: number;
  usdt_equivalent: number;
  total_hourly_gold_rate: number;
  partner_balance: number;
  partner_transfer_min_gold: number;
  deposit_gold_per_usdt: number;
  withdraw_gold_per_usdt: number;
  min_deposit_usdt: number;
  is_owner?: boolean;
  min_withdraw_gold: number;
  total_deposited_usdt: number;
  min_deposit_for_withdraw_usdt: number;
  daily_withdraw_limit_usd: number;
  withdraw_cooldown_remaining_seconds: number;
  total_claim_count: number;
  daily_claim_count: number;
  free_claim_limit: number;
  requires_ad_for_next_claim: boolean;
  ad_claim_credits: number;
  daily_ad_count: number;
  max_daily_ads: number;
  daily_treasure_ad_count: number;
  max_treasure_ads_per_day: number;
  daily_boost_ad_count: number;
  max_boost_ads_per_day: number;
  daily_bonus_ad_count?: number;
  daily_free_crew_ad_count?: number;
  daily_hold_fill_ad_count?: number;
  hold_fill_progress?: number;
  hold_fill_ads_required?: number;
  hold_fill_cooldown_remaining_seconds?: number;
  daily_extra_treasure_ad_count?: number;
  ad_cooldown_remaining_seconds: number;
  daily_streak: number;
  daily_streak_claimed_date: string | null;
  last_withdraw_at: string | null;
  referral_link: string;
  friends: ApiReferralFriend[];
  maps: ApiMapState[];
  quests: ApiQuestState[];
  transactions: ApiTransaction[];
  treasury_ledger: ApiTreasuryEntry[];
}

export interface ApiClaimResponse {
  claimed_gold: number;
  gold_credited: number;
  upgrade_gold_credited: number;
  gold_balance: number;
  upgrade_gold_balance: number;
  daily_claim_count: number;
  requires_ad_for_next_claim: boolean;
  partner_commission_credited: number;
  referral_signup_bonus_triggered: boolean;
  state: ApiGameState;
}

export type AdPlacement =
  | 'claim'
  | 'treasure'
  | 'boost'
  | 'daily_bonus'
  | 'unlock_discount'
  | 'free_crew'
  | 'hold_fill'
  | 'extra_treasure';

export interface ApiAdRewardResponse {
  placement: AdPlacement;
  reward_upgrade_gold: number;
  reward_gold?: number;
  boost_expires_at: string | null;
  discount_map_id?: number | null;
  free_crew_added?: number;
  hold_fill_progress?: number;
  hold_filled?: boolean;
  ad_claim_credits: number;
  daily_ad_count: number;
  state: ApiGameState;
}

export interface ApiLeaderboardEntry {
  rank: number;
  username: string;
  total_gold: number;
  unlocked_maps: number;
  total_claims: number;
  is_current_user: boolean;
}

export interface ApiLeaderboardResponse {
  entries: ApiLeaderboardEntry[];
  current_user_rank: number;
}

export interface ApiSupportTicketResponse {
  ticket_code: string;
  topic: string;
  status: string;
  created_at: string;
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...buildHeaders(),
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const detail = errBody?.detail;
    if (detail && typeof detail === 'object') {
      throw new ApiError(detail.message || JSON.stringify(detail), res.status, detail.code);
    }
    throw new ApiError(typeof detail === 'string' ? detail : `HTTP ${res.status}`, res.status);
  }
  return (await res.json()) as T;
}

export const authInitApi = (referralCode?: string | null) =>
  apiRequest<ApiGameState>('/api/auth/init', {
    method: 'POST',
    body: JSON.stringify({ referral_code: referralCode || null }),
  });

export const unlockMapApi = (mapId: number, useDiscount = false) =>
  apiRequest<ApiGameState>(`/api/maps/${mapId}/unlock`, {
    method: 'POST',
    body: JSON.stringify({ use_discount: useDiscount }),
  });

export const hireCrewApi = (mapId: number, payload: { quantity?: 1 | 10 | 50; mode: 'fixed' | 'max' }) =>
  apiRequest<ApiGameState>(`/api/maps/${mapId}/hire`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const upgradeHoldApi = (mapId: number) =>
  apiRequest<ApiGameState>(`/api/maps/${mapId}/upgrade-hold`, {
    method: 'POST',
  });

export const claimMapApi = (mapId: number) =>
  apiRequest<ApiClaimResponse>(`/api/maps/${mapId}/claim`, {
    method: 'POST',
    body: JSON.stringify({}),
  });

export const transferPartnerApi = () =>
  apiRequest<ApiGameState>('/api/referral/transfer', {
    method: 'POST',
  });

export const createAdSessionApi = (
  placement: AdPlacement,
  mapId?: number
) =>
  apiRequest<{ session_token: string; min_watch_seconds: number }>('/api/ads/session', {
    method: 'POST',
    body: JSON.stringify({ placement, map_id: mapId ?? null }),
  });

export const triggerAdRewardApi = (
  placement: AdPlacement,
  mapId?: number,
  sessionToken?: string
) => {
  const params = new URLSearchParams({
    placement,
    transaction_id: `web-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  });
  if (sessionToken) {
    params.set('session_token', sessionToken);
  }
  if (mapId !== undefined) {
    params.set('map_id', String(mapId));
  }
  return apiRequest<ApiAdRewardResponse>(`/api/ads/reward?${params.toString()}`);
};

export interface ApiDepositAddress {
  currency: string;
  network: string;
  address: string;
}

export interface ApiDepositHistoryEntry {
  id: number;
  currency: string;
  network: string;
  amount_usd: number;
  gold_credited: number;
  status: string;
  status_detail: string | null;
  tx_hash: string | null;
  created_at: string;
}

export interface ApiWithdrawalHistoryEntry {
  id: number;
  network: string;
  amount_usd: number;
  fee_usd: number;
  net_received_usd: number;
  gold_deducted: number;
  status: string;
  reject_reason: string | null;
  tx_hash: string | null;
  created_at: string;
  completed_at: string | null;
  rejected_at: string | null;
}

export interface ApiWalletHistory {
  deposits: ApiDepositHistoryEntry[];
  withdrawals: ApiWithdrawalHistoryEntry[];
}

export const getWalletHistoryApi = (limit = 20) =>
  apiRequest<ApiWalletHistory>(`/api/wallet/history?limit=${limit}`);

export const getPricesApi = () =>
  apiRequest<{ prices: Record<string, number> }>('/api/prices');

export const getDepositAddressApi = (currency: string, network: string) =>
  apiRequest<ApiDepositAddress>('/api/wallet/deposit/address', {
    method: 'POST',
    body: JSON.stringify({ currency, network }),
  });

export const withdrawUsdtApi = (
  network: WalletNetwork,
  address: string,
  amountGold: number,
  viaTonConnect = false
) =>
  apiRequest<ApiGameState>('/api/wallet/withdraw', {
    method: 'POST',
    body: JSON.stringify({
      network,
      address,
      amount_gold: amountGold,
      via_ton_connect: viaTonConnect,
    }),
  });

export interface ApiTonDepositIntent {
  intent_id: number;
  owner_address: string;
  jetton_master: string;
  sender_jetton_wallet: string;
  amount_usdt: number;
  expires_at: string;
}

export const createTonDepositIntentApi = (senderAddress: string, amountUsdt: number) =>
  apiRequest<ApiTonDepositIntent>('/api/wallet/tonconnect/deposit-intent', {
    method: 'POST',
    body: JSON.stringify({ sender_address: senderAddress, amount_usdt: amountUsdt }),
  });

export const verifyTonDepositApi = (intentId: number) =>
  apiRequest<ApiGameState>('/api/wallet/tonconnect/verify', {
    method: 'POST',
    body: JSON.stringify({ intent_id: intentId }),
  });

export const claimQuestApi = (questId: string, mapId?: number) =>
  apiRequest<ApiGameState>(`/api/quests/${questId}/claim`, {
    method: 'POST',
    body: JSON.stringify({ map_id: mapId ?? null }),
  });

export const claimDailyStreakApi = () =>
  apiRequest<ApiGameState>('/api/streak/claim', {
    method: 'POST',
  });

export const getLeaderboardApi = (limit = 20) =>
  apiRequest<ApiLeaderboardResponse>(`/api/leaderboard?limit=${limit}`);

export const createSupportTicketApi = (topic: string, message: string) =>
  apiRequest<ApiSupportTicketResponse>('/api/support/tickets', {
    method: 'POST',
    body: JSON.stringify({ topic, message }),
  });
