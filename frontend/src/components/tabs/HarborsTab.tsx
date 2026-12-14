import { ArrowUpCircle, ChevronLeft, ChevronRight, Clock, Lock, Package, Tv, Users, Zap } from 'lucide-react';
import { useState } from 'react';
import { HARBORS } from '../../data/harbors';
import { HarborConfig } from '../../types/game';
import { formatDaysRemaining, MAX_HOLD_LEVEL, MAX_TOTAL_ADS_PER_DAY, UNLOCK_DISCOUNT_RATE } from '../../utils/economy';

interface HarborsTabProps {
  harbor: HarborConfig;
  nowMs: number;
  isUnlocked: boolean;
  unlockedHarborIds: number[];
  totalSpendableGold: number;
  crewCount: number;
  holdLevel: number;
  holdCapacity: number;
  nextHoldCapacity: number | null;
  holdUpgradeCost: number | null;
  fillDurationHours: number | null;
  isBoostActive: boolean;
  nextContractExpiresAt: number | null;
  bulkHireCosts: {
    1: number;
    10: number;
    50: number;
    max: { quantity: number; cost: number };
  };
  unlockDiscountActive: boolean;
  unlockDiscountExpiresAt: number | null;
  dailyAdCount: number;
  adCooldownSeconds: number;
  onSwitchHarbor: (direction: -1 | 1) => void;
  onSelectHarbor: (index: number) => void;
  onUnlockHarbor: (harborId: number, useDiscount?: boolean) => void;
  onWatchDiscountAd: (harborId: number) => Promise<{ ok: boolean; error?: string }>;
  onHireCrew: (quantity: 1 | 10 | 50 | 'max') => void;
  onUpgradeHold: () => void;
}

export function HarborsTab({
  harbor,
  nowMs,
  isUnlocked,
  unlockedHarborIds,
  totalSpendableGold,
  crewCount,
  holdLevel,
  holdCapacity,
  nextHoldCapacity,
  holdUpgradeCost,
  fillDurationHours,
  isBoostActive,
  nextContractExpiresAt,
  bulkHireCosts,
  unlockDiscountActive,
  unlockDiscountExpiresAt,
  dailyAdCount,
  adCooldownSeconds,
  onSwitchHarbor,
  onSelectHarbor,
  onUnlockHarbor,
  onWatchDiscountAd,
  onHireCrew,
  onUpgradeHold,
}: HarborsTabProps) {
  const [discountFeedback, setDiscountFeedback] = useState<{ text: string; isError?: boolean } | null>(null);
  const [discountBusy, setDiscountBusy] = useState(false);
  const previousHarbor = HARBORS.find((h) => h.level === harbor.level - 1);
  const isPreviousUnlocked = !previousHarbor || unlockedHarborIds.includes(previousHarbor.id);
  const discountedCost = Math.ceil(harbor.unlockCost * (1 - UNLOCK_DISCOUNT_RATE));
  const discountLive =
    unlockDiscountActive && unlockDiscountExpiresAt !== null && unlockDiscountExpiresAt > nowMs;
  const effectiveUnlockCost = discountLive ? discountedCost : harbor.unlockCost;
  const canUnlockCurrent = isPreviousUnlocked && totalSpendableGold >= effectiveUnlockCost;
  const discountMinutesLeft = discountLive
    ? Math.max(1, Math.ceil((unlockDiscountExpiresAt - nowMs) / 60000))
    : 0;

  const handleDiscountAd = async () => {
    if (discountBusy) return;
    setDiscountBusy(true);
    const res = await onWatchDiscountAd(harbor.id);
    setDiscountBusy(false);
    setDiscountFeedback(
      res.ok
        ? { text: `20% off active for 10 minutes — unlock for ${discountedCost.toLocaleString()} Gold!` }
        : { text: res.error ?? 'Ad was not completed, so no discount was applied', isError: true }
    );
    window.setTimeout(() => setDiscountFeedback(null), 4000);
  };
  const canUpgradeHold =
    isUnlocked && holdUpgradeCost !== null && totalSpendableGold >= holdUpgradeCost;
  const canSlidePrev = harbor.level > 1;
  const canSlideNext = harbor.level < harbor.totalLevels;

  const mult = isBoostActive ? 2 : 1;
  const dailyGold = crewCount * harbor.lootPerPiratePerDay * mult;
  const dailyUsdt = (dailyGold / 50_000).toFixed(2);
  const remainingSlots = harbor.maxCrew - crewCount;

  return (
    <div className="space-y-2 max-h-[310px] overflow-y-auto pirate-scroll pr-0.5">
      {/* Sequential Map Switcher */}
      <div className="scroll-badge rounded-xl p-2 text-amber-950">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={!canSlidePrev}
            aria-label="Previous harbor"
            onClick={() => onSwitchHarbor(-1)}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg wood-plank text-amber-100 active:scale-95 transition-transform cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="h-4.5 w-4.5" strokeWidth={2.6} />
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-2">
            <img
              src={harbor.shipImg}
              loading="lazy"
              decoding="async"
              alt={harbor.shipName}
              className="h-10 w-10 shrink-0 rounded-lg bg-sky-900/20 p-1 object-contain border border-amber-800/40"
              draggable={false}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="truncate font-display text-xs text-amber-950">
                  {harbor.name} ({harbor.level}/{harbor.totalLevels})
                </p>
                {!isUnlocked && <Lock className="h-3 w-3 shrink-0 text-amber-800" />}
                {isBoostActive && (
                  <span className="flex items-center gap-0.5 rounded bg-emerald-600 px-1 py-0.5 text-[8px] font-black text-white">
                    <Zap className="h-2.5 w-2.5" /> 2X
                  </span>
                )}
              </div>
              <p className="truncate text-[10px] font-extrabold text-amber-900/85">
                {dailyGold.toLocaleString()} G/day (${dailyUsdt}) • Limit ${harbor.dailyWithdrawLimitUsd}/day
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!canSlideNext}
            aria-label="Next harbor"
            onClick={() => onSwitchHarbor(1)}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg wood-plank text-amber-100 active:scale-95 transition-transform cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <ChevronRight className="h-4.5 w-4.5" strokeWidth={2.6} />
          </button>
        </div>

        <div className="mt-1.5 grid grid-cols-6 gap-1">
          {HARBORS.map((item, idx) => {
            const active = item.id === harbor.id;
            const itemUnlocked = unlockedHarborIds.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                aria-label={`Select Harbor ${item.level}: ${item.name}`}
                onClick={() => onSelectHarbor(idx)}
                className={`flex items-center justify-center gap-0.5 rounded-md py-1 font-display text-[10px] transition-all cursor-pointer active:scale-95 ${
                  active
                    ? 'wood-plank text-yellow-200 text-outline-dark'
                    : 'bg-amber-950/15 text-amber-900 hover:bg-amber-950/25 border border-amber-800/25'
                }`}
              >
                {!itemUnlocked && <Lock className="h-2.5 w-2.5 shrink-0 opacity-75" />}
                <span>{item.level}/6</span>
              </button>
            );
          })}
        </div>

        {!isUnlocked && (
          <>
            <button
              type="button"
              disabled={!canUnlockCurrent}
              onClick={() => onUnlockHarbor(harbor.id, discountLive)}
              className="mt-2 w-full rounded-lg bg-gradient-to-b from-amber-400 to-amber-600 py-1.5 font-display text-xs text-amber-950 shadow disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {!isPreviousUnlocked && previousHarbor
                ? `OPEN ${previousHarbor.name} (${previousHarbor.level}/6) FIRST`
                : discountLive
                  ? `UNLOCK HARBOR — ${discountedCost.toLocaleString()} GOLD (20% OFF)`
                  : `UNLOCK HARBOR — ${harbor.unlockCost.toLocaleString()} GOLD`}
            </button>
            {isPreviousUnlocked && !discountLive && (
              <button
                type="button"
                disabled={
                  discountBusy || dailyAdCount >= MAX_TOTAL_ADS_PER_DAY || adCooldownSeconds > 0
                }
                onClick={handleDiscountAd}
                className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-b from-cyan-300 to-sky-500 py-1.5 font-display text-[11px] text-slate-950 shadow active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Tv className="h-3.5 w-3.5" />
                {adCooldownSeconds > 0
                  ? `AD COOLDOWN ${adCooldownSeconds}s`
                  : `WATCH AD FOR 20% OFF — ${discountedCost.toLocaleString()} GOLD`}
              </button>
            )}
            {discountLive && (
              <p className="mt-1 text-center text-[10px] font-extrabold text-emerald-800">
                20% discount active — {discountMinutesLeft} min left
              </p>
            )}
            {discountFeedback && (
              <p
                className={`mt-1 text-center text-[10px] font-extrabold ${
                  discountFeedback.isError ? 'text-rose-700' : 'text-emerald-800'
                }`}
              >
                {discountFeedback.text}
              </p>
            )}
          </>
        )}
      </div>

      {/* Cargo Hold Upgrade Panel (Lv. 1..10, multiples of 25) */}
      <div className="wood-plank rounded-xl p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-display text-xs text-amber-100 text-outline-dark">
            <Package className="h-4 w-4 text-amber-300" />
            HOLD Lv. {holdLevel} / {MAX_HOLD_LEVEL}
          </span>
          <span className="flex items-center gap-1 text-[10px] font-extrabold text-cyan-200">
            <Clock className="h-3 w-3" />
            {fillDurationHours !== null ? `Fills in ${fillDurationHours}h` : 'Hire crew to loot'}
          </span>
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-2">
          <div className="text-[11px] font-bold text-amber-100/90 leading-tight">
            <span>Cap: {holdCapacity.toLocaleString()}</span>
            {nextHoldCapacity !== null && (
              <span className="text-emerald-300"> → {nextHoldCapacity.toLocaleString()}</span>
            )}
          </div>

          <button
            type="button"
            disabled={!canUpgradeHold}
            onClick={onUpgradeHold}
            className="flex shrink-0 items-center gap-1 rounded-lg bg-gradient-to-b from-amber-300 to-amber-500 px-3 py-1.5 font-display text-[11px] text-amber-950 shadow active:scale-95 transition-transform disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            <ArrowUpCircle className="h-3.5 w-3.5" />
            {!isUnlocked
              ? 'LOCKED'
              : holdUpgradeCost === null
                ? 'MAX LVL'
                : `UPGRADE • ${holdUpgradeCost.toLocaleString()} G`}
          </button>
        </div>
      </div>

      {/* Progressive Crew Bulk Hiring (+1, +10, +50, MAX) + 100-day Contract Expiry */}
      <div className="wood-plank rounded-xl p-2.5">
        <div className="flex items-center justify-between gap-1">
          <span className="flex items-center gap-1 font-display text-xs text-amber-100 text-outline-dark">
            <Users className="h-4 w-4 text-sky-300" />
            HIRE CREW ({crewCount} / {harbor.maxCrew})
          </span>
          <span className="text-[10px] font-extrabold text-amber-200/90">
            {nextContractExpiresAt
              ? `100d Contract: ${formatDaysRemaining(nextContractExpiresAt, nowMs)}`
              : harbor.id === 1
                ? '10 Starter Permanent'
                : '100d Contract'}
          </span>
        </div>

        <div className="mt-2 grid grid-cols-4 gap-1.5">
          {([1, 10, 50] as const).map((qty) => {
            const cost = bulkHireCosts[qty];
            const disabled =
              !isUnlocked || remainingSlots < qty || cost <= 0 || totalSpendableGold < cost;
            return (
              <button
                key={qty}
                type="button"
                disabled={disabled}
                onClick={() => onHireCrew(qty)}
                className="flex flex-col items-center justify-center rounded-lg bg-gradient-to-b from-emerald-400 to-emerald-600 px-1 py-1.5 text-white shadow active:scale-95 transition-transform disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <span className="font-display text-xs leading-none text-outline-dark">+{qty}</span>
                <span className="mt-0.5 text-[9px] font-extrabold leading-none text-emerald-50 tabular-nums">
                  {remainingSlots < qty ? 'FULL' : `${cost.toLocaleString()} G`}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            disabled={!isUnlocked || remainingSlots <= 0 || bulkHireCosts.max.quantity <= 0}
            onClick={() => onHireCrew('max')}
            className="flex flex-col items-center justify-center rounded-lg bg-gradient-to-b from-amber-300 to-amber-500 px-1 py-1.5 text-amber-950 shadow active:scale-95 transition-transform disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <span className="font-display text-xs leading-none">
              MAX{bulkHireCosts.max.quantity > 0 ? ` (${bulkHireCosts.max.quantity})` : ''}
            </span>
            <span className="mt-0.5 text-[9px] font-extrabold leading-none text-amber-950 tabular-nums">
              {bulkHireCosts.max.quantity > 0
                ? `${bulkHireCosts.max.cost.toLocaleString()} G`
                : '0 G'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
