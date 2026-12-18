import { ArrowUpCircle, Check, Clock, Lock, Package, Play, Tv, Users, Zap } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { HARBORS } from '../../data/harbors';
import { HarborConfig, HarborProgress } from '../../types/game';
import { formatDaysRemaining, MAX_HOLD_LEVEL, MAX_TOTAL_ADS_PER_DAY, UNLOCK_DISCOUNT_RATE } from '../../utils/economy';
import { CoinDisc, ProgressBar, ScreenHeader } from '../ui';

const HARBOR_ART: Record<number, string> = {
  1: '/art/harbor-small.webp',
  2: '/art/harbor-skull.webp',
  3: '/art/harbor-tortuga.webp',
  4: '/art/harbor-kraken.webp',
  5: '/art/harbor-ghost.webp',
  6: '/art/harbor-eldorado.webp',
};

interface HarborsTabProps {
  harbor: HarborConfig;
  nowMs: number;
  isUnlocked: boolean;
  unlockedHarborIds: number[];
  harborProgress: Record<number, HarborProgress>;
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
  unlockDiscountMapId: number | null;
  unlockDiscountExpiresAt: number | null;
  dailyAdCount: number;
  adCooldownSeconds: number;
  onSwitchHarbor: (direction: -1 | 1) => void;
  onSelectHarbor: (index: number) => void;
  onUnlockHarbor: (harborId: number, useDiscount?: boolean) => void;
  onWatchDiscountAd: (harborId: number) => Promise<{ ok: boolean; error?: string }>;
  onHireCrew: (quantity: 1 | 10 | 50 | 'max') => void;
  onUpgradeHold: () => void;
  onGoHome: () => void;
  /** When true (UPGRADE HOLD tapped on home), scroll the Cargo Hold card into view. */
  scrollToHold?: boolean;
}

export function HarborsTab({
  harbor,
  nowMs,
  isUnlocked,
  unlockedHarborIds,
  harborProgress,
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
  unlockDiscountMapId,
  unlockDiscountExpiresAt,
  dailyAdCount,
  adCooldownSeconds,
  onSelectHarbor,
  onUnlockHarbor,
  onWatchDiscountAd,
  onHireCrew,
  onUpgradeHold,
  onGoHome,
  scrollToHold = false,
}: HarborsTabProps) {
  const holdCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!scrollToHold) return;
    // Wait for the tab slide-in animation, then bring the Cargo Hold card into view.
    const timer = window.setTimeout(() => {
      holdCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [scrollToHold]);

  const [discountFeedback, setDiscountFeedback] = useState<{ text: string; isError?: boolean } | null>(null);
  const [discountBusyId, setDiscountBusyId] = useState<number | null>(null);

  const handleDiscountAd = async (target: HarborConfig) => {
    if (discountBusyId !== null) return;
    setDiscountBusyId(target.id);
    const res = await onWatchDiscountAd(target.id);
    setDiscountBusyId(null);
    const discounted = Math.ceil(target.unlockCost * (1 - UNLOCK_DISCOUNT_RATE));
    setDiscountFeedback(
      res.ok
        ? { text: `20% off active for 10 minutes — unlock ${target.name} for ${discounted.toLocaleString('en-US')} Gold!` }
        : { text: res.error ?? 'Ad was not completed, so no discount was applied', isError: true }
    );
    window.setTimeout(() => setDiscountFeedback(null), 4000);
  };

  const canUpgradeHold =
    isUnlocked && holdUpgradeCost !== null && totalSpendableGold >= holdUpgradeCost;
  const remainingSlots = harbor.maxCrew - crewCount;
  const activeDailyGold = crewCount * harbor.lootPerPiratePerDay * (isBoostActive ? 2 : 1);

  return (
    <div className="space-y-3 px-2.5 pb-3 pt-2">
      <ScreenHeader
        title="HARBORS & UPGRADES"
        goldWord="& UPGRADES"
        subtitle={`${harbor.name} (${harbor.level}/${harbor.totalLevels}) • ${activeDailyGold.toLocaleString('en-US')} Gold/day`}
      />

      {discountFeedback && (
        <p
          className={`rounded-2xl px-3 py-2 text-center text-[11px] font-extrabold ${
            discountFeedback.isError
              ? 'border border-rose-400/50 bg-rose-950/70 text-rose-200'
              : 'border border-emerald-400/50 bg-emerald-950/70 text-emerald-200'
          }`}
        >
          {discountFeedback.text}
        </p>
      )}

      {/* Harbor cards */}
      <div className="space-y-2.5">
        {HARBORS.map((item, idx) => {
          const itemUnlocked = unlockedHarborIds.includes(item.id);
          const isActive = item.id === harbor.id;
          const progress = harborProgress[item.id];
          const itemCrew = progress?.crewCount ?? 0;
          const itemDailyGold =
            itemCrew * item.lootPerPiratePerDay * (isActive && isBoostActive ? 2 : 1);
          const previous = HARBORS.find((h) => h.level === item.level - 1);
          const prevUnlocked = !previous || unlockedHarborIds.includes(previous.id);
          const discountedCost = Math.ceil(item.unlockCost * (1 - UNLOCK_DISCOUNT_RATE));
          const discountLive =
            unlockDiscountMapId === item.id &&
            unlockDiscountExpiresAt !== null &&
            unlockDiscountExpiresAt > nowMs;
          const effectiveCost = discountLive ? discountedCost : item.unlockCost;
          const canUnlock = prevUnlocked && totalSpendableGold >= effectiveCost;
          const discountMinutesLeft = discountLive
            ? Math.max(1, Math.ceil(((unlockDiscountExpiresAt ?? nowMs) - nowMs) / 60000))
            : 0;

          return (
            <div
              key={item.id}
              className={`pf-card overflow-hidden rounded-3xl ${isActive ? 'ring-2 ring-amber-400/70' : ''}`}
            >
              <div className="flex items-stretch gap-0">
                <button
                  type="button"
                  onClick={() => onSelectHarbor(idx)}
                  className="relative w-[34%] shrink-0 cursor-pointer"
                  aria-label={`Select ${item.name}`}
                >
                  <img
                    src={HARBOR_ART[item.id]}
                    alt={item.name}
                    loading="lazy"
                    decoding="async"
                    className={`h-full min-h-[104px] w-full object-cover ${itemUnlocked ? '' : 'brightness-75 saturate-75'}`}
                    draggable={false}
                  />
                  {!itemUnlocked && (
                    <span className="absolute bottom-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full border border-amber-400/70 bg-[#071a33]/85 text-amber-300">
                      <Lock className="h-3.5 w-3.5" />
                    </span>
                  )}
                </button>

                <div className="flex min-w-0 flex-1 flex-col justify-center px-3 py-2.5">
                  <p className="flex items-center gap-1.5 truncate font-display text-[15px] text-white">
                    {item.name}
                    {isActive && isBoostActive && (
                      <span className="flex items-center gap-0.5 rounded bg-emerald-600 px-1 py-0.5 text-[8px] font-black text-white">
                        <Zap className="h-2.5 w-2.5" /> 2X
                      </span>
                    )}
                  </p>

                  {itemUnlocked ? (
                    <>
                      <p className="mt-1 flex items-center gap-1.5 text-[11px] font-bold text-sky-100/90 tabular-nums">
                        <Users className="h-3.5 w-3.5 text-sky-300" />
                        Crew {itemCrew}/{item.maxCrew}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-[11px] font-extrabold text-amber-200 tabular-nums">
                        <CoinDisc className="h-4 w-4" />+{itemDailyGold.toLocaleString('en-US')} Gold/day
                      </p>
                    </>
                  ) : (
                    <p className="mt-1 flex items-center gap-1.5 text-[11px] font-bold text-sky-100/80">
                      <Lock className="h-3.5 w-3.5" />
                      Locked • up to {(item.maxCrew * item.lootPerPiratePerDay).toLocaleString('en-US')} Gold/day
                    </p>
                  )}

                  <div className="mt-2">
                    {itemUnlocked && isActive ? (
                      <span className="btn-green inline-flex items-center gap-1 rounded-xl px-4 py-1.5 font-display text-[12px]">
                        ACTIVE <Check className="h-4 w-4" strokeWidth={3.2} />
                      </span>
                    ) : itemUnlocked ? (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectHarbor(idx);
                          onGoHome();
                        }}
                        className="btn-gold inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 font-display text-[12px] active:scale-95 transition-transform cursor-pointer"
                      >
                        PLAY <Play className="h-4 w-4" fill="currentColor" />
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!canUnlock}
                          onClick={() => onUnlockHarbor(item.id, discountLive)}
                          className="btn-gold inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-display text-[12px] active:scale-95 transition-transform disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {!prevUnlocked && previous
                            ? `OPEN ${previous.name} FIRST`
                            : `Unlock ${effectiveCost.toLocaleString('en-US')} G`}
                        </button>
                        {prevUnlocked && !discountLive && (
                          <button
                            type="button"
                            disabled={
                              discountBusyId !== null ||
                              dailyAdCount >= MAX_TOTAL_ADS_PER_DAY ||
                              adCooldownSeconds > 0
                            }
                            onClick={() => void handleDiscountAd(item)}
                            className="btn-green inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 font-display text-[11px] active:scale-95 transition-transform disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <Tv className="h-3.5 w-3.5" />
                            {adCooldownSeconds > 0 ? `Ad in ${adCooldownSeconds}s` : '-20% with ad'}
                          </button>
                        )}
                        {discountLive && (
                          <span className="text-[10px] font-extrabold text-emerald-300">
                            20% off • {discountMinutesLeft} min left
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Cargo Hold + Hire Crew for the selected harbor */}
      <div ref={holdCardRef} className="pf-panel scroll-mt-14 rounded-3xl p-3">
        <div className="flex items-center gap-3">
          <span className="pf-inset flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-amber-300">
            <Package className="h-8 w-8" strokeWidth={2} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-[14px] text-white">
              CARGO HOLD{' '}
              <span className="text-[11px] text-amber-300">
                Level {holdLevel}/{MAX_HOLD_LEVEL}
              </span>
            </p>
            <p className="mt-0.5 flex items-center gap-1.5 text-[11px] font-bold text-sky-100/90 tabular-nums">
              Capacity {holdCapacity.toLocaleString('en-US')}
              {nextHoldCapacity !== null && (
                <span className="text-emerald-300">→ {nextHoldCapacity.toLocaleString('en-US')}</span>
              )}
              <span className="ml-auto flex items-center gap-1 text-cyan-200">
                <Clock className="h-3 w-3" />
                {fillDurationHours !== null ? `Fills in ${fillDurationHours}h` : 'Hire crew to loot'}
              </span>
            </p>
            <div className="mt-1.5">
              <ProgressBar ratio={holdLevel / MAX_HOLD_LEVEL} className="h-2.5" />
            </div>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!canUpgradeHold}
            onClick={onUpgradeHold}
            className="btn-gold flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 font-display text-[13px] active:scale-95 transition-transform disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            <ArrowUpCircle className="h-4.5 w-4.5" />
            {!isUnlocked
              ? 'LOCKED'
              : holdUpgradeCost === null
                ? 'MAX LEVEL'
                : `UPGRADE ${holdUpgradeCost.toLocaleString('en-US')} G`}
          </button>
          <div className="pf-inset flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 text-[11px] font-extrabold text-sky-100 tabular-nums">
            <Users className="h-4 w-4 text-sky-300" />
            Crew {crewCount}/{harbor.maxCrew}
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <p className="font-display text-[13px] text-white">HIRE CREW</p>
          <p className="text-[10px] font-extrabold text-sky-100/80">
            {nextContractExpiresAt
              ? `90d Contract: ${formatDaysRemaining(nextContractExpiresAt, nowMs)}`
              : harbor.id === 1
                ? '10 Starter Permanent'
                : '90d Contract'}
          </p>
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
                className="btn-green flex flex-col items-center justify-center rounded-2xl px-1 py-2 active:scale-95 transition-transform disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <span className="font-display text-[13px] leading-none">+{qty}</span>
                <span className="mt-0.5 text-[9px] font-extrabold leading-none tabular-nums">
                  {remainingSlots < qty ? 'FULL' : `${cost.toLocaleString('en-US')} G`}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            disabled={!isUnlocked || remainingSlots <= 0 || bulkHireCosts.max.quantity <= 0}
            onClick={() => onHireCrew('max')}
            className="btn-gold flex flex-col items-center justify-center rounded-2xl px-1 py-2 active:scale-95 transition-transform disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <span className="font-display text-[13px] leading-none">
              MAX{bulkHireCosts.max.quantity > 0 ? ` (${bulkHireCosts.max.quantity})` : ''}
            </span>
            <span className="mt-0.5 text-[9px] font-extrabold leading-none tabular-nums">
              {bulkHireCosts.max.quantity > 0 ? `${bulkHireCosts.max.cost.toLocaleString('en-US')} G` : '0 G'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
