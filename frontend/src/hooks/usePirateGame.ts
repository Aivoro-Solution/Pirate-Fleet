import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  HARBORS,
  INITIAL_CREW_MATES,
  INITIAL_QUESTS,
  INITIAL_TRANSACTIONS,
  INITIAL_TREASURY_LEDGER,
} from '../data/harbors';
import {
  ApiError,
  ApiGameState,
  authInitApi,
  claimDailyStreakApi,
  claimMapApi,
  claimQuestApi,
  depositUsdtApi,
  devResetApi,
  hireCrewApi,
  transferPartnerApi,
  triggerAdsgramRewardApi,
  unlockMapApi,
  upgradeHoldApi,
  withdrawUsdtApi,
} from '../services/api';
import { triggerHaptic } from '../services/telegram';
import { showAdsgramAd } from '../services/adsgram';
import {
  CrewContractItem,
  GameState,
  HarborConfig,
  HarborProgress,
  TreasuryEntry,
  WalletNetwork,
  WalletTx,
} from '../types/game';
import {
  AD_COOLDOWN_SECONDS,
  BOOST_DURATION_SECONDS,
  BOOST_ELIGIBLE_MAP_IDS,
  calcBulkCrewCost,
  calcFillDurationHours,
  calcHoldCapacity,
  calcHoldUpgradeCost,
  calcLootRatePerSec,
  calcMaxAffordableCrew,
  CREW_CONTRACT_DAYS,
  DEPOSIT_GOLD_PER_USDT,
  FREE_DAILY_CLAIM_LIMIT,
  MAX_BOOST_ADS_PER_DAY,
  MAX_HOLD_LEVEL,
  MAX_TOTAL_ADS_PER_DAY,
  MAX_TREASURE_ADS_PER_DAY,
  MIN_DEPOSIT_USDT,
  MIN_PARTNER_TRANSFER_GOLD,
  MIN_WITHDRAW_GOLD,
  splitClaim8020,
  splitSpendBalances,
  TREASURE_AD_REWARD_GOLD,
  TREASURY_ADMIN_MARGIN_PCT,
  TREASURY_PRIZE_POOL_PCT,
  TREASURY_REFERRAL_POOL_PCT,
  WITHDRAW_COOLDOWN_SECONDS,
  WITHDRAW_GOLD_PER_USDT,
} from '../utils/economy';

const STORAGE_KEY = 'pirate_fleet_state_v10';

const MAP_UNLOCK_QUEST_ID: Record<number, string> = {
  2: 'q_map2',
  3: 'q_map3',
  4: 'q_map4',
  5: 'q_map5',
  6: 'q_map6',
};

function getUtcDateKey(ms: number = Date.now()): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function buildInitialHarborProgress(nowMs: number = Date.now()): Record<number, HarborProgress> {
  const progress: Record<number, HarborProgress> = {};
  for (const h of HARBORS) {
    progress[h.id] = {
      crewCount: h.initialCrew,
      holdLevel: 1,
      storedUnclaimedGold: h.initialBooty,
      lastClaimedAt: nowMs,
      boostExpiresAt: null,
    };
  }
  return progress;
}

function buildInitialContracts(nowMs: number = Date.now()): CrewContractItem[] {
  return [
    {
      id: 'starter-map1',
      mapId: 1,
      quantity: 10,
      isPermanent: true,
      hiredAt: nowMs,
      expiresAt: null,
    },
  ];
}

function createDefaultState(nowMs: number = Date.now(), referredBy: string | null = null): GameState {
  const todayUtc = getUtcDateKey(nowMs);
  return {
    activeHarborIndex: 0,
    unlockedHarborIds: [1],
    goldBalance: 350,
    upgradeGoldBalance: 150,
    harborProgress: buildInitialHarborProgress(nowMs),
    crewContracts: buildInitialContracts(nowMs),
    totalClaimedCount: 0,
    dailyClaimCount: 0,
    dailyClaimDate: todayUtc,
    dailyAdCount: 0,
    dailyAdDate: todayUtc,
    dailyTreasureAdCount: 0,
    dailyBoostAdCount: 0,
    lastAdAt: null,
    adClaimCredits: 0,
    dailyStreak: 1,
    dailyStreakClaimedDate: null,
    lastWithdrawAt: null,
    partnerBalance: 5.5,
    totalDepositedUsdt: 0,
    referredBy,
    quests: INITIAL_QUESTS,
    transactions: INITIAL_TRANSACTIONS,
    treasuryLedger: INITIAL_TREASURY_LEDGER,
    crewMates: INITIAL_CREW_MATES,
  };
}

const PENDING_RESET_KEY = 'pirate_fleet_pending_reset_v1';
let inFlightBootPromise: Promise<ApiGameState> | null = null;

function hasResetQueryParam(): boolean {
  try {
    return typeof window !== 'undefined' && window.location.search.includes('reset=1');
  } catch {
    return false;
  }
}

function loadInitialState(initialStartParam?: string, forceReset = false): GameState {
  const nowMs = Date.now();
  const referredBy =
    initialStartParam && initialStartParam.startsWith('ref_') ? initialStartParam : null;
  const defaults = createDefaultState(nowMs, referredBy);
  try {
    if (forceReset || hasResetQueryParam()) {
      localStorage.removeItem(STORAGE_KEY);
      sessionStorage.setItem(PENDING_RESET_KEY, '1');
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', window.location.pathname);
      }
      return defaults;
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GameState>;
    const mergedProgress: Record<number, HarborProgress> = { ...defaults.harborProgress };
    if (parsed.harborProgress) {
      for (const h of HARBORS) {
        if (parsed.harborProgress[h.id]) {
          mergedProgress[h.id] = {
            ...defaults.harborProgress[h.id],
            ...parsed.harborProgress[h.id],
          };
        }
      }
    }
    const todayUtc = getUtcDateKey(nowMs);
    const sameClaimDay = parsed.dailyClaimDate === todayUtc;
    const sameAdDay = parsed.dailyAdDate === todayUtc;
    const existingQuestsById = new Map((parsed.quests ?? []).map((q) => [q.id, q]));
    const mergedQuests = defaults.quests.map((defQ) => existingQuestsById.get(defQ.id) ?? defQ);

    return {
      ...defaults,
      ...parsed,
      referredBy: parsed.referredBy ?? referredBy,
      dailyClaimCount: sameClaimDay ? (parsed.dailyClaimCount ?? 0) : 0,
      dailyClaimDate: todayUtc,
      dailyAdCount: sameAdDay ? (parsed.dailyAdCount ?? 0) : 0,
      dailyAdDate: todayUtc,
      dailyTreasureAdCount: sameAdDay ? (parsed.dailyTreasureAdCount ?? 0) : 0,
      dailyBoostAdCount: sameAdDay ? (parsed.dailyBoostAdCount ?? 0) : 0,
      harborProgress: mergedProgress,
      crewContracts: parsed.crewContracts?.length ? parsed.crewContracts : defaults.crewContracts,
      quests: mergedQuests,
      transactions: parsed.transactions?.length ? parsed.transactions : defaults.transactions,
      treasuryLedger: parsed.treasuryLedger?.length
        ? parsed.treasuryLedger
        : defaults.treasuryLedger,
      crewMates: parsed.crewMates?.length ? parsed.crewMates : defaults.crewMates,
    };
  } catch {
    return defaults;
  }
}

function accrueBetween(
  hp: HarborProgress,
  harbor: HarborConfig,
  tStartMs: number,
  tEndMs: number
): HarborProgress {
  const capacity = calcHoldCapacity(harbor.baseHold, hp.holdLevel);
  const stored = Math.max(0, hp.storedUnclaimedGold);
  if (stored >= capacity || hp.crewCount <= 0 || tEndMs <= tStartMs) {
    return {
      ...hp,
      storedUnclaimedGold: Math.min(capacity, stored),
      lastClaimedAt: tEndMs,
    };
  }
  let boostedSec = 0;
  if (hp.boostExpiresAt && hp.boostExpiresAt > tStartMs) {
    const overlapEnd = Math.min(tEndMs, hp.boostExpiresAt);
    boostedSec = Math.max(0, (overlapEnd - tStartMs) / 1000);
  }
  const totalSec = (tEndMs - tStartMs) / 1000;
  const normalSec = Math.max(0, totalSec - boostedSec);
  const baseRate = calcLootRatePerSec(hp.crewCount, harbor.lootPerPiratePerDay, 1);
  const accrued = normalSec * baseRate + boostedSec * (baseRate * 2);
  return {
    ...hp,
    storedUnclaimedGold: Number(Math.min(capacity, stored + accrued).toFixed(6)),
    lastClaimedAt: tEndMs,
  };
}

/**
 * Settle any expired 75-day crew contracts on a harbor before snapshot accrual.
 */
function settleAndAccrue(
  hp: HarborProgress,
  harbor: HarborConfig,
  contracts: CrewContractItem[],
  nowMs: number
): { nextProgress: HarborProgress; remainingContracts: CrewContractItem[] } {
  const expired = contracts
    .filter((c) => c.mapId === harbor.id && !c.isPermanent && c.expiresAt !== null && c.expiresAt <= nowMs)
    .sort((a, b) => (a.expiresAt ?? 0) - (b.expiresAt ?? 0));

  let curHp = { ...hp };
  for (const c of expired) {
    const expMs = c.expiresAt ?? nowMs;
    if (expMs > curHp.lastClaimedAt) {
      curHp = accrueBetween(curHp, harbor, curHp.lastClaimedAt, expMs);
    }
    curHp.crewCount = Math.max(harbor.initialCrew, curHp.crewCount - c.quantity);
  }
  curHp = accrueBetween(curHp, harbor, curHp.lastClaimedAt, nowMs);

  const expiredIds = new Set(expired.map((c) => c.id));
  return {
    nextProgress: curHp,
    remainingContracts: contracts.filter((c) => !expiredIds.has(c.id)),
  };
}

function formatIsoTimeLabel(isoStr: string): string {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return 'Recent';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function mapApiStateToGameState(api: ApiGameState, prev: GameState): GameState {
  const nowMs = Date.now();
  const todayUtc = getUtcDateKey(nowMs);
  const unlockedHarborIds = api.maps.filter((m) => m.unlocked).map((m) => m.id);
  const harborProgress: Record<number, HarborProgress> = { ...prev.harborProgress };
  const crewContracts: CrewContractItem[] = [
    {
      id: 'starter-map1',
      mapId: 1,
      quantity: 10,
      isPermanent: true,
      hiredAt: nowMs,
      expiresAt: null,
    },
  ];

  for (const h of HARBORS) {
    const m = api.maps.find((x) => x.id === h.id);
    if (!m) continue;
    harborProgress[h.id] = {
      crewCount: m.crew_count,
      holdLevel: m.hold_level,
      storedUnclaimedGold: m.total_claimable_gold,
      lastClaimedAt: nowMs,
      boostExpiresAt:
        m.boost_active && m.boost_remaining_seconds > 0
          ? nowMs + m.boost_remaining_seconds * 1000
          : null,
    };
    if (m.next_contract_expires_at && m.active_contract_count > 0) {
      const expMs = Date.parse(m.next_contract_expires_at);
      if (!Number.isNaN(expMs)) {
        crewContracts.push({
          id: `api-contract-${h.id}`,
          mapId: h.id,
          quantity: Math.max(1, m.crew_count - h.initialCrew),
          isPermanent: false,
          hiredAt: expMs - CREW_CONTRACT_DAYS * 86_400 * 1000,
          expiresAt: expMs,
        });
      }
    }
  }

  return {
    ...prev,
    activeHarborIndex: Math.max(0, Math.min(prev.activeHarborIndex, HARBORS.length - 1)),
    unlockedHarborIds: unlockedHarborIds.length > 0 ? unlockedHarborIds : [1],
    goldBalance: api.gold_balance,
    upgradeGoldBalance: api.upgrade_gold_balance,
    harborProgress,
    crewContracts,
    totalClaimedCount: api.total_claim_count,
    dailyClaimCount: api.daily_claim_count,
    dailyClaimDate: todayUtc,
    dailyAdCount: api.daily_ad_count,
    dailyAdDate: todayUtc,
    dailyTreasureAdCount: api.daily_treasure_ad_count,
    dailyBoostAdCount: api.daily_boost_ad_count,
    lastAdAt:
      api.ad_cooldown_remaining_seconds > 0
        ? nowMs - (AD_COOLDOWN_SECONDS - api.ad_cooldown_remaining_seconds) * 1000
        : null,
    adClaimCredits: api.ad_claim_credits,
    dailyStreak: api.daily_streak,
    dailyStreakClaimedDate: api.daily_streak_claimed_date,
    lastWithdrawAt: api.last_withdraw_at ? Date.parse(api.last_withdraw_at) : null,
    partnerBalance: api.partner_balance,
    totalDepositedUsdt: api.total_deposited_usdt ?? prev.totalDepositedUsdt,
    quests: api.quests.map((q) => ({
      id: q.id,
      title: q.title,
      description: q.description,
      rewardGold: q.reward_gold,
      rewardType: q.reward_type,
      progress: q.progress,
      target: q.target,
      claimed: q.claimed,
      icon: q.icon,
    })),
    transactions: api.transactions.map((t) => ({
      id: String(t.id),
      type: t.tx_type,
      network: t.network,
      amountUsdt: t.amount_usdt,
      amountGold: t.amount_gold,
      status: t.status,
      timestamp: formatIsoTimeLabel(t.created_at),
    })),
    treasuryLedger: api.treasury_ledger.map((tr) => ({
      id: String(tr.id),
      depositUsdt: tr.deposit_usdt,
      prizePoolUsdt: tr.prize_pool_usdt,
      referralPoolUsdt: tr.referral_pool_usdt,
      adminMarginUsdt: tr.admin_margin_usdt,
      timestamp: formatIsoTimeLabel(tr.created_at),
    })),
    crewMates: api.friends.map((f) => ({
      id: String(f.telegram_id),
      handle: f.username ? `@${f.username}` : `Captain_${String(f.telegram_id).slice(-4)}`,
      claimsCompleted: f.claims_completed,
      bonusUnlocked: f.bonus_unlocked,
      flagged: f.flagged,
      contributedGold: 0,
      joinedAgo: formatIsoTimeLabel(f.joined_at),
    })),
  };
}

export function usePirateGame(initialStartParam?: string) {
  const initialResetRef = useRef<boolean>(hasResetQueryParam());
  const [state, setState] = useState<GameState>(() =>
    loadInitialState(initialStartParam, initialResetRef.current)
  );
  const stateRef = useRef<GameState>(state);
  stateRef.current = state;
  const [isBackendConnected, setIsBackendConnected] = useState<boolean>(false);
  const backendConnectedRef = useRef<boolean>(false);
  const [slideDirection, setSlideDirection] = useState<1 | -1>(1);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Sync with FastAPI backend on mount; deduplicate StrictMode double-mount & honor ?reset=1
  useEffect(() => {
    let active = true;
    const bootBackend = async () => {
      if (!inFlightBootPromise) {
        inFlightBootPromise = (async () => {
          let apiState = await authInitApi(initialStartParam);
          let needsReset = false;
          try {
            needsReset = sessionStorage.getItem(PENDING_RESET_KEY) === '1';
            if (needsReset) sessionStorage.removeItem(PENDING_RESET_KEY);
          } catch {
            // Ignore sessionStorage errors
          }
          if (needsReset) {
            try {
              apiState = await devResetApi();
            } catch {
              // Ignore if dev reset disabled in prod
            }
          }
          return apiState;
        })().finally(() => {
          inFlightBootPromise = null;
        });
      }
      try {
        const apiState = await inFlightBootPromise;
        if (!active) return;
        backendConnectedRef.current = true;
        setIsBackendConnected(true);
        setState((prev) => mapApiStateToGameState(apiState, prev));
      } catch {
        // Offline / static preview fallback
      }
    };
    void bootBackend();
    return () => {
      active = false;
    };
  }, [initialStartParam]);

  const activeHarbor: HarborConfig = useMemo(() => {
    const idx = Math.max(0, Math.min(state.activeHarborIndex, HARBORS.length - 1));
    return HARBORS[idx];
  }, [state.activeHarborIndex]);

  const activeProgress: HarborProgress = useMemo(() => {
    return (
      state.harborProgress[activeHarbor.id] ?? {
        crewCount: activeHarbor.initialCrew,
        holdLevel: 1,
        storedUnclaimedGold: activeHarbor.initialBooty,
        lastClaimedAt: nowMs,
        boostExpiresAt: null,
      }
    );
  }, [state.harborProgress, activeHarbor, nowMs]);

  const isCurrentHarborUnlocked = state.unlockedHarborIds.includes(activeHarbor.id);

  // Persist state
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state]);

  // 250ms ticker: live 4-decimal UI clock + UTC midnight reset + 75d contract expiry checks
  useEffect(() => {
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      const todayUtc = getUtcDateKey(current);
      setState((prev) => {
        const hasExpired = prev.crewContracts.some(
          (c) => !c.isPermanent && c.expiresAt !== null && c.expiresAt <= current
        );
        const needClaimReset = prev.dailyClaimDate !== todayUtc;
        const needAdReset = prev.dailyAdDate !== todayUtc;
        if (!hasExpired && !needClaimReset && !needAdReset) return prev;

        let nextProgress = { ...prev.harborProgress };
        let nextContracts = prev.crewContracts;
        if (hasExpired) {
          for (const hId of prev.unlockedHarborIds) {
            const hCfg = HARBORS.find((h) => h.id === hId);
            const hp = nextProgress[hId];
            if (hCfg && hp) {
              const settled = settleAndAccrue(hp, hCfg, nextContracts, current);
              nextProgress[hId] = settled.nextProgress;
              nextContracts = settled.remainingContracts;
            }
          }
        }
        return {
          ...prev,
          harborProgress: nextProgress,
          crewContracts: nextContracts,
          dailyClaimDate: todayUtc,
          dailyClaimCount: needClaimReset ? 0 : prev.dailyClaimCount,
          dailyAdDate: todayUtc,
          dailyAdCount: needAdReset ? 0 : prev.dailyAdCount,
          dailyTreasureAdCount: needAdReset ? 0 : prev.dailyTreasureAdCount,
          dailyBoostAdCount: needAdReset ? 0 : prev.dailyBoostAdCount,
        };
      });
    }, 250);
    return () => window.clearInterval(interval);
  }, []);

  const totalSpendableGold = useMemo(
    () => Number((state.goldBalance + state.upgradeGoldBalance).toFixed(4)),
    [state.goldBalance, state.upgradeGoldBalance]
  );

  const usdtEquivalent = useMemo(
    () => Number((state.goldBalance / WITHDRAW_GOLD_PER_USDT).toFixed(4)),
    [state.goldBalance]
  );

  const isBoostActiveOnActiveMap = Boolean(
    activeProgress.boostExpiresAt && activeProgress.boostExpiresAt > nowMs
  );

  const boostRemainingSeconds = useMemo(() => {
    if (!activeProgress.boostExpiresAt || activeProgress.boostExpiresAt <= nowMs) return 0;
    return Math.ceil((activeProgress.boostExpiresAt - nowMs) / 1000);
  }, [activeProgress.boostExpiresAt, nowMs]);

  const totalHourlyGoldRate = useMemo(() => {
    let total = 0;
    for (const hId of state.unlockedHarborIds) {
      const h = HARBORS.find((item) => item.id === hId);
      const hp = state.harborProgress[hId];
      if (!h || !hp) continue;
      const mult = hp.boostExpiresAt && hp.boostExpiresAt > nowMs ? 2 : 1;
      total += (hp.crewCount * h.lootPerPiratePerDay * mult) / 24;
    }
    return Number(total.toFixed(2));
  }, [state.unlockedHarborIds, state.harborProgress, nowMs]);

  const holdCapacity = useMemo(
    () => calcHoldCapacity(activeHarbor.baseHold, activeProgress.holdLevel),
    [activeHarbor.baseHold, activeProgress.holdLevel]
  );

  const nextHoldCapacity = useMemo(
    () =>
      activeProgress.holdLevel < MAX_HOLD_LEVEL
        ? calcHoldCapacity(activeHarbor.baseHold, activeProgress.holdLevel + 1)
        : null,
    [activeHarbor.baseHold, activeProgress.holdLevel]
  );

  const holdUpgradeCost = useMemo(
    () => calcHoldUpgradeCost(activeHarbor.baseHoldUpgradeCost, activeProgress.holdLevel),
    [activeHarbor.baseHoldUpgradeCost, activeProgress.holdLevel]
  );

  const liveUnclaimedBooty = useMemo(() => {
    if (!isCurrentHarborUnlocked) return 0;
    const accrued = accrueBetween(activeProgress, activeHarbor, activeProgress.lastClaimedAt, nowMs);
    return accrued.storedUnclaimedGold;
  }, [isCurrentHarborUnlocked, activeProgress, activeHarbor, nowMs]);

  const holdPercent = useMemo(() => {
    if (holdCapacity <= 0) return 0;
    const pct = (liveUnclaimedBooty / holdCapacity) * 100;
    if (pct > 0 && pct < 1) return Number(pct.toFixed(1));
    return Math.min(100, Math.max(0, Math.round(pct)));
  }, [liveUnclaimedBooty, holdCapacity]);

  const timeToFullSeconds = useMemo(() => {
    if (!isCurrentHarborUnlocked || activeProgress.crewCount <= 0) return null;
    const room = Math.max(0, holdCapacity - liveUnclaimedBooty);
    if (room <= 0) return 0;
    const mult = isBoostActiveOnActiveMap ? 2 : 1;
    const ratePerSec = calcLootRatePerSec(
      activeProgress.crewCount,
      activeHarbor.lootPerPiratePerDay,
      mult
    );
    if (ratePerSec <= 0) return null;
    return Math.ceil(room / ratePerSec);
  }, [
    isCurrentHarborUnlocked,
    activeProgress.crewCount,
    holdCapacity,
    liveUnclaimedBooty,
    isBoostActiveOnActiveMap,
    activeHarbor.lootPerPiratePerDay,
  ]);

  const fillDurationHours = useMemo(
    () =>
      calcFillDurationHours(
        holdCapacity,
        activeProgress.crewCount,
        activeHarbor.lootPerPiratePerDay,
        isBoostActiveOnActiveMap ? 2 : 1
      ),
    [holdCapacity, activeProgress.crewCount, activeHarbor.lootPerPiratePerDay, isBoostActiveOnActiveMap]
  );

  const bulkHireCosts = useMemo(
    () => ({
      1: calcBulkCrewCost(
        activeHarbor.basePirateCost,
        activeProgress.crewCount,
        1,
        activeHarbor.maxCrew
      ),
      10: calcBulkCrewCost(
        activeHarbor.basePirateCost,
        activeProgress.crewCount,
        10,
        activeHarbor.maxCrew
      ),
      50: calcBulkCrewCost(
        activeHarbor.basePirateCost,
        activeProgress.crewCount,
        50,
        activeHarbor.maxCrew
      ),
      max: calcMaxAffordableCrew(
        activeHarbor.basePirateCost,
        activeProgress.crewCount,
        activeHarbor.maxCrew,
        totalSpendableGold
      ),
    }),
    [activeHarbor.basePirateCost, activeHarbor.maxCrew, activeProgress.crewCount, totalSpendableGold]
  );

  const nextContractExpiresAt = useMemo(() => {
    const active = state.crewContracts
      .filter((c) => c.mapId === activeHarbor.id && !c.isPermanent && c.expiresAt && c.expiresAt > nowMs)
      .sort((a, b) => (a.expiresAt ?? 0) - (b.expiresAt ?? 0));
    return active[0]?.expiresAt ?? null;
  }, [state.crewContracts, activeHarbor.id, nowMs]);

  const dailyWithdrawLimitUsd = useMemo(
    () =>
      Math.max(
        ...HARBORS.filter((h) => state.unlockedHarborIds.includes(h.id)).map(
          (h) => h.dailyWithdrawLimitUsd
        ),
        1
      ),
    [state.unlockedHarborIds]
  );

  const withdrawCooldownSeconds = useMemo(() => {
    if (!state.lastWithdrawAt) return 0;
    const unlockAt = state.lastWithdrawAt + WITHDRAW_COOLDOWN_SECONDS * 1000;
    return Math.max(0, Math.ceil((unlockAt - nowMs) / 1000));
  }, [state.lastWithdrawAt, nowMs]);

  const adCooldownSeconds = useMemo(() => {
    if (!state.lastAdAt) return 0;
    const unlockAt = state.lastAdAt + AD_COOLDOWN_SECONDS * 1000;
    return Math.max(0, Math.ceil((unlockAt - nowMs) / 1000));
  }, [state.lastAdAt, nowMs]);

  const isFreeTierOnly = useMemo(
    () => state.unlockedHarborIds.length === 1 && state.unlockedHarborIds[0] === 1,
    [state.unlockedHarborIds]
  );

  const requiresAdForClaim =
    isFreeTierOnly &&
    state.dailyClaimCount >= FREE_DAILY_CLAIM_LIMIT &&
    state.adClaimCredits <= 0;

  const claimBooty = useCallback(
    (options?: { adVerified?: boolean }): {
      claimed: number;
      mainGold: number;
      upgradeGold: number;
      adRequired: boolean;
    } => {
      const clickNow = Date.now();
      const todayUtc = getUtcDateKey(clickNow);
      const current = stateRef.current;
      const harbor = HARBORS[current.activeHarborIndex] ?? HARBORS[0];
      const hp = current.harborProgress[harbor.id];
      if (!hp || !current.unlockedHarborIds.includes(harbor.id)) {
        return { claimed: 0, mainGold: 0, upgradeGold: 0, adRequired: false };
      }

      const currentDailyCount = current.dailyClaimDate === todayUtc ? current.dailyClaimCount : 0;
      const freeOnly =
        current.unlockedHarborIds.length === 1 && current.unlockedHarborIds[0] === 1;
      if (
        freeOnly &&
        currentDailyCount >= FREE_DAILY_CLAIM_LIMIT &&
        current.adClaimCredits <= 0 &&
        !options?.adVerified
      ) {
        triggerHaptic('medium');
        return { claimed: 0, mainGold: 0, upgradeGold: 0, adRequired: true };
      }

      const settled = settleAndAccrue(hp, harbor, current.crewContracts, clickNow);
      const claimedAmt = Number(settled.nextProgress.storedUnclaimedGold.toFixed(4));
      if (claimedAmt <= 0) {
        return { claimed: 0, mainGold: 0, upgradeGold: 0, adRequired: false };
      }
      const { mainGold, upgradeGold } = splitClaim8020(claimedAmt);

      setState((prev) => {
        const pHarbor = HARBORS[prev.activeHarborIndex] ?? HARBORS[0];
        const pHp = prev.harborProgress[pHarbor.id];
        if (!pHp || !prev.unlockedHarborIds.includes(pHarbor.id)) return prev;

        const pDailyCount = prev.dailyClaimDate === todayUtc ? prev.dailyClaimCount : 0;
        const pFreeOnly = prev.unlockedHarborIds.length === 1 && prev.unlockedHarborIds[0] === 1;
        let nextAdCredits = prev.adClaimCredits;
        if (pFreeOnly && pDailyCount >= FREE_DAILY_CLAIM_LIMIT) {
          if (nextAdCredits > 0) {
            nextAdCredits -= 1;
          } else if (!options?.adVerified) {
            return prev;
          }
        }

        const s = settleAndAccrue(pHp, pHarbor, prev.crewContracts, clickNow);
        const amt = Number(s.nextProgress.storedUnclaimedGold.toFixed(4));
        if (amt <= 0) return prev;
        const split = splitClaim8020(amt);
        const nextClaimCount = prev.totalClaimedCount + 1;

        return {
          ...prev,
          goldBalance: Number((prev.goldBalance + split.mainGold).toFixed(4)),
          upgradeGoldBalance: Number((prev.upgradeGoldBalance + split.upgradeGold).toFixed(4)),
          totalClaimedCount: nextClaimCount,
          dailyClaimCount: pDailyCount + 1,
          dailyClaimDate: todayUtc,
          adClaimCredits: nextAdCredits,
          crewContracts: s.remainingContracts,
          harborProgress: {
            ...prev.harborProgress,
            [pHarbor.id]: {
              ...s.nextProgress,
              storedUnclaimedGold: 0,
              lastClaimedAt: clickNow,
            },
          },
          quests: prev.quests.map((q) =>
            q.id === 'q1' || q.id === 'q_claims10'
              ? { ...q, progress: Math.min(q.target, nextClaimCount) }
              : q
          ),
        };
      });

      triggerHaptic('success');
      if (backendConnectedRef.current) {
        void claimMapApi(
          harbor.id,
          Boolean(options?.adVerified),
          options?.adVerified ? 'web-verified-ad' : undefined
        )
          .then((res) => {
            setState((prev) => mapApiStateToGameState(res.state, prev));
          })
          .catch(() => {
            void authInitApi(stateRef.current.referredBy)
              .then((apiState) => setState((prev) => mapApiStateToGameState(apiState, prev)))
              .catch(() => {});
          });
      }
      return { claimed: claimedAmt, mainGold, upgradeGold, adRequired: false };
    },
    []
  );

  const watchAdsGramAd = useCallback(
    async (
      placement: 'claim' | 'treasure' | 'boost',
      targetMapId?: number
    ): Promise<{ ok: boolean; error?: string }> => {
      const clickNow = Date.now();
      const todayUtc = getUtcDateKey(clickNow);
      const current = stateRef.current;

      const curTotalAds = current.dailyAdDate === todayUtc ? current.dailyAdCount : 0;
      const curTreasureAds = current.dailyAdDate === todayUtc ? current.dailyTreasureAdCount : 0;
      const curBoostAds = current.dailyAdDate === todayUtc ? current.dailyBoostAdCount : 0;

      if (curTotalAds >= MAX_TOTAL_ADS_PER_DAY) {
        return { ok: false, error: 'Daily limit of 8 AdsGram ads reached' };
      }
      if (current.lastAdAt && clickNow - current.lastAdAt < AD_COOLDOWN_SECONDS * 1000) {
        const rem = Math.ceil((current.lastAdAt + AD_COOLDOWN_SECONDS * 1000 - clickNow) / 1000);
        return { ok: false, error: `Wait ${rem}s cooldown before next ad` };
      }
      if (placement === 'treasure' && curTreasureAds >= MAX_TREASURE_ADS_PER_DAY) {
        return { ok: false, error: 'Daily limit of 5 Treasure Ads reached' };
      }
      const boostMapId = targetMapId ?? (HARBORS[current.activeHarborIndex]?.id ?? 1);
      if (placement === 'boost') {
        if (curBoostAds >= MAX_BOOST_ADS_PER_DAY) {
          return { ok: false, error: 'Daily limit of 3 Speed Boost Ads reached' };
        }
        if (!BOOST_ELIGIBLE_MAP_IDS.includes(boostMapId)) {
          return { ok: false, error: '2x Speed Boost is enabled ONLY on Maps 1 and 2' };
        }
        if (!current.unlockedHarborIds.includes(boostMapId)) {
          return { ok: false, error: 'Unlock this harbor first' };
        }
      }

      const adShown = await showAdsgramAd();
      if (!adShown) {
        return { ok: false, error: 'Ad load nahi hua, thodi der baad phir try karo' };
      }

      if (backendConnectedRef.current) {
        try {
          const res = await triggerAdsgramRewardApi(
            placement,
            placement === 'boost' ? boostMapId : undefined
          );
          setState((prev) => mapApiStateToGameState(res.state, prev));
          triggerHaptic('success');
          return { ok: true };
        } catch (err) {
          if (err instanceof ApiError) {
            return { ok: false, error: err.message };
          }
          return { ok: false, error: 'AdsGram verification failed' };
        }
      }

      setState((prev) => {
        const pTotal = prev.dailyAdDate === todayUtc ? prev.dailyAdCount : 0;
        const pTreasure = prev.dailyAdDate === todayUtc ? prev.dailyTreasureAdCount : 0;
        const pBoost = prev.dailyAdDate === todayUtc ? prev.dailyBoostAdCount : 0;

        let nextUpgrade = prev.upgradeGoldBalance;
        let nextClaimCredits = prev.adClaimCredits;
        let nextTreasureCount = pTreasure;
        let nextBoostCount = pBoost;
        const nextProgress = { ...prev.harborProgress };
        let nextContracts = prev.crewContracts;

        if (placement === 'treasure') {
          nextUpgrade = Number((nextUpgrade + TREASURE_AD_REWARD_GOLD).toFixed(4));
          nextTreasureCount += 1;
        } else if (placement === 'boost') {
          const mCfg = HARBORS.find((h) => h.id === boostMapId);
          const hp = nextProgress[boostMapId];
          if (mCfg && hp) {
            const s = settleAndAccrue(hp, mCfg, nextContracts, clickNow);
            nextProgress[boostMapId] = {
              ...s.nextProgress,
              boostExpiresAt: clickNow + BOOST_DURATION_SECONDS * 1000,
            };
            nextContracts = s.remainingContracts;
          }
          nextBoostCount += 1;
        } else if (placement === 'claim') {
          nextClaimCredits += 1;
        }

        return {
          ...prev,
          upgradeGoldBalance: nextUpgrade,
          adClaimCredits: nextClaimCredits,
          dailyAdDate: todayUtc,
          dailyAdCount: pTotal + 1,
          dailyTreasureAdCount: nextTreasureCount,
          dailyBoostAdCount: nextBoostCount,
          lastAdAt: clickNow,
          harborProgress: nextProgress,
          crewContracts: nextContracts,
          quests: prev.quests.map((q) =>
            q.id === 'q_ads3' ? { ...q, progress: Math.min(q.target, q.progress + 1) } : q
          ),
        };
      });

      triggerHaptic('success');
      return { ok: true };
    },
    []
  );

  const claimDailyStreak = useCallback(async (): Promise<boolean> => {
    const clickNow = Date.now();
    const todayUtc = getUtcDateKey(clickNow);
    const current = stateRef.current;
    if (current.dailyStreakClaimedDate === todayUtc) return false;
    if (backendConnectedRef.current) {
      try {
        const apiState = await claimDailyStreakApi();
        setState((prev) => mapApiStateToGameState(apiState, prev));
        triggerHaptic('success');
        return true;
      } catch {
        return false;
      }
    }
    const bonus = Math.min(100, current.dailyStreak * 15 + 10);
    setState((prev) => {
      if (prev.dailyStreakClaimedDate === todayUtc) return prev;
      return {
        ...prev,
        upgradeGoldBalance: Number((prev.upgradeGoldBalance + bonus).toFixed(4)),
        dailyStreak: prev.dailyStreak + 1,
        dailyStreakClaimedDate: todayUtc,
      };
    });
    triggerHaptic('success');
    return true;
  }, []);

  const switchHarbor = useCallback((direction: -1 | 1) => {
    setState((prev) => {
      const nextIndex = Math.max(0, Math.min(HARBORS.length - 1, prev.activeHarborIndex + direction));
      if (nextIndex === prev.activeHarborIndex) return prev;
      triggerHaptic('light');
      setSlideDirection(direction);
      return {
        ...prev,
        activeHarborIndex: nextIndex,
      };
    });
  }, []);

  const selectHarbor = useCallback((index: number) => {
    triggerHaptic('light');
    setState((prev) => {
      const safeIndex = Math.max(0, Math.min(index, HARBORS.length - 1));
      if (safeIndex !== prev.activeHarborIndex) {
        setSlideDirection(safeIndex > prev.activeHarborIndex ? 1 : -1);
      }
      return {
        ...prev,
        activeHarborIndex: safeIndex,
      };
    });
  }, []);

  const unlockHarbor = useCallback((harborId: number) => {
    const target = HARBORS.find((h) => h.id === harborId);
    if (!target) return false;
    const prevHarbor = HARBORS.find((h) => h.level === target.level - 1);
    const current = stateRef.current;
    if (current.unlockedHarborIds.includes(harborId)) return false;
    if (prevHarbor && !current.unlockedHarborIds.includes(prevHarbor.id)) return false;
    const spend = splitSpendBalances(
      current.upgradeGoldBalance,
      current.goldBalance,
      target.unlockCost
    );
    if (!spend) return false;

    const clickNow = Date.now();
    setState((prev) => {
      const s = splitSpendBalances(prev.upgradeGoldBalance, prev.goldBalance, target.unlockCost);
      if (!s || prev.unlockedHarborIds.includes(harborId)) return prev;
      return {
        ...prev,
        upgradeGoldBalance: s.upgradeGoldBalance,
        goldBalance: s.goldBalance,
        unlockedHarborIds: [...prev.unlockedHarborIds, harborId],
        harborProgress: {
          ...prev.harborProgress,
          [harborId]: {
            ...prev.harborProgress[harborId],
            lastClaimedAt: clickNow,
          },
        },
        quests: prev.quests.map((q) =>
          q.id === MAP_UNLOCK_QUEST_ID[harborId] ? { ...q, progress: 1 } : q
        ),
      };
    });
    triggerHaptic('success');
    if (backendConnectedRef.current) {
      void unlockMapApi(harborId)
        .then((apiState) => setState((prev) => mapApiStateToGameState(apiState, prev)))
        .catch(() => {
          void authInitApi(stateRef.current.referredBy)
            .then((apiState) => setState((prev) => mapApiStateToGameState(apiState, prev)))
            .catch(() => {});
        });
    }
    return true;
  }, []);

  const hireCrew = useCallback((quantity: 1 | 10 | 50 | 'max') => {
    const clickNow = Date.now();
    const current = stateRef.current;
    const harbor = HARBORS[current.activeHarborIndex] ?? HARBORS[0];
    const hp = current.harborProgress[harbor.id];
    if (!hp || !current.unlockedHarborIds.includes(harbor.id)) return false;

    const settled = settleAndAccrue(hp, harbor, current.crewContracts, clickNow);
    const remaining = harbor.maxCrew - settled.nextProgress.crewCount;
    if (remaining <= 0) return false;

    const totalAvail = current.upgradeGoldBalance + current.goldBalance;
    const { quantity: qty, cost } =
      quantity === 'max'
        ? calcMaxAffordableCrew(
            harbor.basePirateCost,
            settled.nextProgress.crewCount,
            harbor.maxCrew,
            totalAvail
          )
        : {
            quantity: quantity,
            cost: calcBulkCrewCost(
              harbor.basePirateCost,
              settled.nextProgress.crewCount,
              quantity,
              harbor.maxCrew
            ),
          };

    if (qty <= 0 || qty > remaining || totalAvail < cost) return false;

    setState((prev) => {
      const pHarbor = HARBORS[prev.activeHarborIndex] ?? HARBORS[0];
      const pHp = prev.harborProgress[pHarbor.id];
      if (!pHp || !prev.unlockedHarborIds.includes(pHarbor.id)) return prev;
      const pSettled = settleAndAccrue(pHp, pHarbor, prev.crewContracts, clickNow);
      const pRemaining = pHarbor.maxCrew - pSettled.nextProgress.crewCount;
      const pAvail = prev.upgradeGoldBalance + prev.goldBalance;
      const calc =
        quantity === 'max'
          ? calcMaxAffordableCrew(
              pHarbor.basePirateCost,
              pSettled.nextProgress.crewCount,
              pHarbor.maxCrew,
              pAvail
            )
          : {
              quantity: quantity,
              cost: calcBulkCrewCost(
                pHarbor.basePirateCost,
                pSettled.nextProgress.crewCount,
                quantity,
                pHarbor.maxCrew
              ),
            };
      if (calc.quantity <= 0 || calc.quantity > pRemaining) return prev;
      const spend = splitSpendBalances(prev.upgradeGoldBalance, prev.goldBalance, calc.cost);
      if (!spend) return prev;

      const nextCrew = pSettled.nextProgress.crewCount + calc.quantity;
      const nextProgressMap: Record<number, HarborProgress> = {
        ...prev.harborProgress,
        [pHarbor.id]: {
          ...pSettled.nextProgress,
          crewCount: nextCrew,
        },
      };
      const newContract: CrewContractItem = {
        id: `c-${clickNow}-${Math.random().toString(36).slice(2, 6)}`,
        mapId: pHarbor.id,
        quantity: calc.quantity,
        isPermanent: false,
        hiredAt: clickNow,
        expiresAt: clickNow + CREW_CONTRACT_DAYS * 86_400 * 1000,
      };
      const maxCrewAcross = Math.max(...Object.values(nextProgressMap).map((x) => x.crewCount));

      return {
        ...prev,
        upgradeGoldBalance: spend.upgradeGoldBalance,
        goldBalance: spend.goldBalance,
        harborProgress: nextProgressMap,
        crewContracts: [...pSettled.remainingContracts, newContract],
        quests: prev.quests.map((q) =>
          q.id === 'q2' || q.id === 'q_crew50'
            ? { ...q, progress: Math.min(q.target, maxCrewAcross) }
            : q
        ),
      };
    });

    triggerHaptic('medium');
    if (backendConnectedRef.current) {
      void hireCrewApi(
        harbor.id,
        quantity === 'max' ? { mode: 'max' } : { mode: 'fixed', quantity }
      )
        .then((apiState) => setState((prev) => mapApiStateToGameState(apiState, prev)))
        .catch(() => {
          void authInitApi(stateRef.current.referredBy)
            .then((apiState) => setState((prev) => mapApiStateToGameState(apiState, prev)))
            .catch(() => {});
        });
    }
    return true;
  }, []);

  const upgradeHold = useCallback(() => {
    const clickNow = Date.now();
    const current = stateRef.current;
    const harbor = HARBORS[current.activeHarborIndex] ?? HARBORS[0];
    const hp = current.harborProgress[harbor.id];
    if (!hp || !current.unlockedHarborIds.includes(harbor.id)) return false;
    if (hp.holdLevel >= MAX_HOLD_LEVEL) return false;
    const cost = calcHoldUpgradeCost(harbor.baseHoldUpgradeCost, hp.holdLevel);
    if (cost === null || current.upgradeGoldBalance + current.goldBalance < cost) return false;

    setState((prev) => {
      const pHarbor = HARBORS[prev.activeHarborIndex] ?? HARBORS[0];
      const pHp = prev.harborProgress[pHarbor.id];
      if (!pHp || pHp.holdLevel >= MAX_HOLD_LEVEL) return prev;
      const c = calcHoldUpgradeCost(pHarbor.baseHoldUpgradeCost, pHp.holdLevel);
      if (c === null) return prev;
      const spend = splitSpendBalances(prev.upgradeGoldBalance, prev.goldBalance, c);
      if (!spend) return prev;

      const s = settleAndAccrue(pHp, pHarbor, prev.crewContracts, clickNow);
      const nextLevel = pHp.holdLevel + 1;
      const nextProgressMap: Record<number, HarborProgress> = {
        ...prev.harborProgress,
        [pHarbor.id]: {
          ...s.nextProgress,
          holdLevel: nextLevel,
        },
      };
      const maxLevelAcross = Math.max(...Object.values(nextProgressMap).map((x) => x.holdLevel));
      return {
        ...prev,
        upgradeGoldBalance: spend.upgradeGoldBalance,
        goldBalance: spend.goldBalance,
        harborProgress: nextProgressMap,
        crewContracts: s.remainingContracts,
        quests: prev.quests.map((q) =>
          q.id === 'q4' || q.id === 'q_hold5'
            ? { ...q, progress: Math.min(q.target, maxLevelAcross) }
            : q
        ),
      };
    });

    triggerHaptic('medium');
    if (backendConnectedRef.current) {
      void upgradeHoldApi(harbor.id)
        .then((apiState) => setState((prev) => mapApiStateToGameState(apiState, prev)))
        .catch(() => {
          void authInitApi(stateRef.current.referredBy)
            .then((apiState) => setState((prev) => mapApiStateToGameState(apiState, prev)))
            .catch(() => {});
        });
    }
    return true;
  }, []);

  const claimQuest = useCallback((questId: string) => {
    const current = stateRef.current;
    const target = current.quests.find((q) => q.id === questId);
    if (!target || target.claimed || target.progress < target.target) return 0;

    setState((prev) => {
      const t = prev.quests.find((q) => q.id === questId);
      if (!t || t.claimed || t.progress < t.target) return prev;
      return {
        ...prev,
        goldBalance:
          t.rewardType === 'gold'
            ? Number((prev.goldBalance + t.rewardGold).toFixed(4))
            : prev.goldBalance,
        upgradeGoldBalance:
          t.rewardType === 'upgrade_gold'
            ? Number((prev.upgradeGoldBalance + t.rewardGold).toFixed(4))
            : prev.upgradeGoldBalance,
        quests: prev.quests.map((q) => (q.id === questId ? { ...q, claimed: true } : q)),
      };
    });
    triggerHaptic('success');
    if (backendConnectedRef.current) {
      void claimQuestApi(questId)
        .then((apiState) => setState((prev) => mapApiStateToGameState(apiState, prev)))
        .catch(() => {
          void authInitApi(stateRef.current.referredBy)
            .then((apiState) => setState((prev) => mapApiStateToGameState(apiState, prev)))
            .catch(() => {});
        });
    }
    return target.rewardGold;
  }, []);

  const claimPartnerBonus = useCallback(() => {
    const current = stateRef.current;
    if (current.partnerBalance < MIN_PARTNER_TRANSFER_GOLD) return 0;
    const amt = current.partnerBalance;
    setState((prev) => {
      if (prev.partnerBalance < MIN_PARTNER_TRANSFER_GOLD) return prev;
      const halfMain = Number((prev.partnerBalance * 0.5).toFixed(4));
      const halfUpgrade = Number((prev.partnerBalance - halfMain).toFixed(4));
      return {
        ...prev,
        goldBalance: Number((prev.goldBalance + halfMain).toFixed(4)),
        upgradeGoldBalance: Number((prev.upgradeGoldBalance + halfUpgrade).toFixed(4)),
        partnerBalance: 0,
      };
    });
    triggerHaptic('success');
    if (backendConnectedRef.current) {
      void transferPartnerApi()
        .then((apiState) => setState((prev) => mapApiStateToGameState(apiState, prev)))
        .catch(() => {
          void authInitApi(stateRef.current.referredBy)
            .then((apiState) => setState((prev) => mapApiStateToGameState(apiState, prev)))
            .catch(() => {});
        });
    }
    return amt;
  }, []);

  const submitWalletTx = useCallback(
    async (
      type: 'deposit' | 'withdraw',
      network: WalletNetwork,
      amountUsdt: number,
      address?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!Number.isFinite(amountUsdt) || amountUsdt <= 0) {
        return { ok: false, error: 'Enter a valid USDT amount' };
      }
      const clickNow = Date.now();
      const current = stateRef.current;

      if (type === 'deposit') {
        if (amountUsdt < MIN_DEPOSIT_USDT) {
          triggerHaptic('medium');
          return { ok: false, error: 'Minimum deposit is $1.00 USDT' };
        }
        if (backendConnectedRef.current) {
          try {
            const apiState = await depositUsdtApi(network, amountUsdt);
            setState((prev) => mapApiStateToGameState(apiState, prev));
            triggerHaptic('success');
            return { ok: true };
          } catch (err) {
            triggerHaptic('medium');
            return { ok: false, error: err instanceof ApiError ? err.message : 'Deposit failed' };
          }
        }
        const goldAdded = Number((amountUsdt * DEPOSIT_GOLD_PER_USDT).toFixed(4));
        const prizeUsdt = Number((amountUsdt * TREASURY_PRIZE_POOL_PCT).toFixed(4));
        const refUsdt = Number((amountUsdt * TREASURY_REFERRAL_POOL_PCT).toFixed(4));
        const adminUsdt = Number((amountUsdt * TREASURY_ADMIN_MARGIN_PCT).toFixed(4));

        setState((prev) => {
          const newTx: WalletTx = {
            id: `tx-${clickNow}`,
            type: 'deposit',
            network,
            amountUsdt,
            amountGold: goldAdded,
            status: 'Confirmed',
            timestamp: 'Just now',
          };
          const newTreasury: TreasuryEntry = {
            id: `tr-${clickNow}`,
            depositUsdt: amountUsdt,
            prizePoolUsdt: prizeUsdt,
            referralPoolUsdt: refUsdt,
            adminMarginUsdt: adminUsdt,
            timestamp: 'Just now',
          };
          return {
            ...prev,
            goldBalance: Number((prev.goldBalance + goldAdded).toFixed(4)),
            transactions: [newTx, ...prev.transactions].slice(0, 8),
            treasuryLedger: [newTreasury, ...prev.treasuryLedger].slice(0, 8),
          };
        });
        triggerHaptic('success');
        return { ok: true };
      }

      const goldRequired = Math.round(amountUsdt * WITHDRAW_GOLD_PER_USDT);
      if (goldRequired < MIN_WITHDRAW_GOLD) {
        triggerHaptic('medium');
        return { ok: false, error: 'Minimum withdrawal is 50,000 GOLD ($1.00 USDT)' };
      }
      if (
        current.lastWithdrawAt &&
        clickNow - current.lastWithdrawAt < WITHDRAW_COOLDOWN_SECONDS * 1000
      ) {
        triggerHaptic('medium');
        return { ok: false, error: '24-hour withdrawal cooldown is active' };
      }
      const limitUsd = Math.max(
        ...HARBORS.filter((h) => current.unlockedHarborIds.includes(h.id)).map(
          (h) => h.dailyWithdrawLimitUsd
        ),
        1
      );
      if (amountUsdt > limitUsd) {
        triggerHaptic('medium');
        return { ok: false, error: `Exceeds daily map-tier limit of $${limitUsd} USDT` };
      }
      if (current.goldBalance < goldRequired) {
        triggerHaptic('medium');
        return {
          ok: false,
          error: `Insufficient withdrawable GOLD (need ${goldRequired.toLocaleString()} G)`,
        };
      }

      if (backendConnectedRef.current) {
        try {
          const apiState = await withdrawUsdtApi(
            network,
            (address || '').trim() || '0xPirateWallet',
            goldRequired
          );
          setState((prev) => mapApiStateToGameState(apiState, prev));
          triggerHaptic('success');
          return { ok: true };
        } catch (err) {
          triggerHaptic('medium');
          return { ok: false, error: err instanceof ApiError ? err.message : 'Withdraw rejected' };
        }
      }

      setState((prev) => {
        if (prev.goldBalance < goldRequired) return prev;
        const newTx: WalletTx = {
          id: `tx-${clickNow}`,
          type: 'withdraw',
          network,
          amountUsdt,
          amountGold: goldRequired,
          status: 'PENDING',
          timestamp: 'Just now',
        };
        return {
          ...prev,
          goldBalance: Number((prev.goldBalance - goldRequired).toFixed(4)),
          lastWithdrawAt: clickNow,
          transactions: [newTx, ...prev.transactions].slice(0, 8),
        };
      });

      triggerHaptic('success');
      return { ok: true };
    },
    []
  );

  const resetGame = useCallback(() => {
    triggerHaptic('medium');
    const nowReset = Date.now();
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setSlideDirection(-1);
    setNowMs(nowReset);
    setState(createDefaultState(nowReset, stateRef.current.referredBy));
    if (backendConnectedRef.current) {
      void devResetApi()
        .then((apiState) => setState((prev) => mapApiStateToGameState(apiState, prev)))
        .catch(() => {});
    }
  }, []);

  return {
    state,
    isBackendConnected,
    nowMs,
    activeHarbor,
    activeProgress,
    totalSpendableGold,
    usdtEquivalent,
    totalHourlyGoldRate,
    holdCapacity,
    nextHoldCapacity,
    holdUpgradeCost,
    liveUnclaimedBooty,
    timeToFullSeconds,
    fillDurationHours,
    bulkHireCosts,
    nextContractExpiresAt,
    isBoostActiveOnActiveMap,
    boostRemainingSeconds,
    dailyWithdrawLimitUsd,
    withdrawCooldownSeconds,
    adCooldownSeconds,
    isFreeTierOnly,
    requiresAdForClaim,
    slideDirection,
    isCurrentHarborUnlocked,
    holdPercent,
    claimBooty,
    watchAdsGramAd,
    claimDailyStreak,
    switchHarbor,
    selectHarbor,
    unlockHarbor,
    hireCrew,
    upgradeHold,
    claimQuest,
    claimPartnerBonus,
    submitWalletTx,
    resetGame,
  };
}
