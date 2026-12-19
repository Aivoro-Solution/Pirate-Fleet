import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';
import {
  ArrowUpFromLine,
  ChevronLeft,
  ChevronRight,
  Clock,
  Gift,
  Package,
  Play,
  Users,
  Zap,
} from 'lucide-react';
import { HarborConfig } from '../types/game';
import { formatCooldownHMS } from '../utils/economy';
import { TranslationBundle } from '../utils/i18n';
import { ClaimBootyButton } from './ClaimBootyButton';
import { HireCrewModal } from './HireCrewModal';
import { UpgradeHoldModal } from './UpgradeHoldModal';
import { CoinDisc, fmtInt, ProgressBar } from './ui';

interface HomeScreenProps {
  harbor: HarborConfig;
  isUnlocked: boolean;
  crewCount: number;
  dailyGoldRate: number;
  isBoostActive: boolean;
  boostRemainingSeconds: number;
  unclaimedBooty: number;
  holdCapacity: number;
  holdPercent: number;
  timeToFullSeconds: number | null;
  requiresAd: boolean;
  freeClaimsRemaining: number | null;
  /** Streak bonus (Upgrade Gold) when today's check-in is still open. */
  streakBonus: number | null;
  /** True when the Daily Bonus ad (+2,000 Upgrade Gold) is still unused today. */
  dailyBonusAdReady: boolean;
  hireCrewCost: number;
  bulkHireCosts: {
    1: number;
    10: number;
    50: number;
    max: { quantity: number; cost: number };
  };
  totalSpendableGold: number;
  goldBalance: number;
  upgradeGoldBalance: number;
  nextContractExpiresAt: number | null;
  nowMs: number;
  holdUpgradeCost: number | null;
  holdLevel: number;
  nextHoldCapacity: number | null;
  fillDurationHours: number | null;
  t: TranslationBundle;
  onSwitchHarbor: (direction: -1 | 1) => void;
  onOpenHarbors: () => void;
  onHireCrew: (quantity: 1 | 10 | 50 | 'max') => void;
  onUpgradeHold: () => void;
  onClaimStreak: () => void;
  onWatchDailyBonus: () => void;
  onClaim: () => { claimed: number; mainGold: number; upgradeGold: number; adRequired: boolean };
  onRequireAd: () => void;
}

export function HomeScreen({
  harbor,
  isUnlocked,
  crewCount,
  dailyGoldRate,
  isBoostActive,
  boostRemainingSeconds,
  unclaimedBooty,
  holdCapacity,
  holdPercent,
  timeToFullSeconds,
  requiresAd,
  freeClaimsRemaining,
  streakBonus,
  dailyBonusAdReady,
  hireCrewCost,
  bulkHireCosts,
  totalSpendableGold,
  goldBalance,
  upgradeGoldBalance,
  nextContractExpiresAt,
  nowMs,
  holdUpgradeCost,
  holdLevel,
  nextHoldCapacity,
  fillDurationHours,
  t,
  onSwitchHarbor,
  onOpenHarbors,
  onHireCrew,
  onUpgradeHold,
  onClaimStreak,
  onWatchDailyBonus,
  onClaim,
  onRequireAd,
}: HomeScreenProps) {
  const showStreakBanner = streakBonus !== null;
  const showBonusBanner = !showStreakBanner && dailyBonusAdReady;
  const [showHireCrew, setShowHireCrew] = useState(false);
  const [showUpgradeHold, setShowUpgradeHold] = useState(false);

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col px-2.5 pb-2 pt-2">
      {/* Daily Bonus banner */}
      {(showStreakBanner || showBonusBanner) && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="pf-panel pointer-events-auto relative overflow-hidden rounded-3xl px-3 py-2.5"
        >
          <img
            src="/assets/chest.webp"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute -left-1 bottom-0 h-16 w-16 object-contain opacity-90 drop-shadow-[0_4px_8px_rgba(0,0,0,0.6)]"
            draggable={false}
          />
          <div className="relative flex items-center gap-2 pl-14">
            <div className="min-w-0 flex-1">
              <p className="font-display text-[11px] tracking-[0.18em] text-amber-300">
                DAILY BONUS
              </p>
              <p className="font-display text-[20px] leading-none text-white text-outline-dark">
                READY
              </p>
              <p className="mt-0.5 truncate text-[10px] font-bold text-sky-100/85">
                {showStreakBanner
                  ? `Check in for +${streakBonus} Upgrade Gold`
                  : 'Watch one ad for +2,000 Upgrade Gold'}
              </p>
            </div>
            <button
              type="button"
              onClick={showStreakBanner ? onClaimStreak : onWatchDailyBonus}
              className="btn-gold flex shrink-0 items-center gap-1 rounded-2xl px-4 py-2.5 font-display text-sm active:scale-95 transition-transform cursor-pointer"
            >
              {showStreakBanner ? (
                <>
                  <Gift className="h-4 w-4" /> CLAIM
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" /> WATCH
                </>
              )}
            </button>
          </div>
        </motion.div>
      )}

      {/* Harbor selector pill + boost chip */}
      <div className="pointer-events-auto mt-2 flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Previous harbor"
            disabled={harbor.level <= 1}
            onClick={() => onSwitchHarbor(-1)}
            className="pf-pill flex h-9 w-9 items-center justify-center rounded-full text-white active:scale-90 transition-transform disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronLeft className="h-5 w-5" strokeWidth={2.8} />
          </button>
          <button
            type="button"
            onClick={onOpenHarbors}
            aria-label="Open Harbors and Upgrades"
            className="pf-pill flex items-center gap-2 rounded-full px-3.5 py-2 active:scale-95 transition-transform cursor-pointer"
          >
            <span className="font-display text-[13px] tracking-wide text-white">
              {harbor.name}
            </span>
            <span className="font-display text-[13px] text-amber-300 tabular-nums">
              {harbor.level}/{harbor.totalLevels}
            </span>
          </button>
          <button
            type="button"
            aria-label="Next harbor"
            disabled={harbor.level >= harbor.totalLevels}
            onClick={() => onSwitchHarbor(1)}
            className="pf-pill flex h-9 w-9 items-center justify-center rounded-full text-white active:scale-90 transition-transform disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronRight className="h-5 w-5" strokeWidth={2.8} />
          </button>
        </div>

        {isBoostActive && (
          <span className="flex items-center gap-1 rounded-full border border-emerald-400/60 bg-emerald-600/85 px-2.5 py-1.5 text-[10px] font-black text-white shadow tabular-nums">
            <Zap className="h-3.5 w-3.5" />
            2X {formatCooldownHMS(boostRemainingSeconds)}
          </span>
        )}
      </div>

      {/* Floating crew card */}
      {isUnlocked && (
        <div className="pointer-events-none -mt-14 flex justify-end">
          <button
            type="button"
            onClick={() => setShowHireCrew(true)}
            aria-label="Hire crew"
            className="pf-panel pointer-events-auto rounded-2xl px-3 py-2 text-left active:scale-95 transition-transform cursor-pointer"
          >
            <span className="flex items-center gap-1.5 text-[11px] font-extrabold text-sky-100">
              <Users className="h-4 w-4 text-sky-300" />
              Crew
            </span>
            <span className="font-display text-[15px] leading-tight text-white tabular-nums">
              {crewCount}/{harbor.maxCrew}
            </span>
            <span className="mt-0.5 flex items-center gap-1.5 text-[11px] font-extrabold text-amber-200 tabular-nums">
              <CoinDisc className="h-4 w-4" />+{dailyGoldRate.toLocaleString('en-US')} Gold/day
            </span>
          </button>
        </div>
      )}

      <div className="flex-1" />

      {/* Cargo Hold card — tap to open the upgrade panel */}
      {isUnlocked && (
        <div
          className="pf-panel pointer-events-auto cursor-pointer rounded-3xl px-3.5 py-2.5 active:scale-[0.99] transition-transform"
          onClick={() => setShowUpgradeHold(true)}
          role="button"
          aria-label="Upgrade cargo hold"
        >
          <div className="flex items-center gap-3">
            <span className="pf-inset flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-amber-300">
              <Package className="h-6 w-6" strokeWidth={2.2} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-display text-[13px] tracking-wide text-white">
                  CARGO HOLD
                  <span className="ml-1.5 text-[10px] text-amber-300">Lv. {holdLevel}</span>
                </p>
                <p className="text-[11px] font-extrabold text-sky-100/90 tabular-nums">
                  {fmtInt(unclaimedBooty)} / {fmtInt(holdCapacity)} ({holdPercent}%)
                </p>
              </div>
              <ProgressBar ratio={holdPercent / 100} className="mt-1.5 h-3" />
              <div className="mt-1 flex items-center justify-between text-[10px] font-bold text-sky-100/80 tabular-nums">
                <span>
                  {holdPercent >= 100
                    ? 'Hold is full — claim now!'
                    : timeToFullSeconds === null
                      ? 'Hire crew to start looting'
                      : 'Crew is filling your hold'}
                </span>
                <span className="flex items-center gap-1 text-cyan-200">
                  <Clock className="h-3 w-3" />
                  {timeToFullSeconds === 0
                    ? t.claim.holdFull
                    : timeToFullSeconds !== null
                      ? `Full in ${formatCooldownHMS(timeToFullSeconds)}`
                      : 'No crew'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Claim + actions */}
      <div className="pointer-events-auto mt-2 space-y-2">
        <ClaimBootyButton
          unclaimedBooty={unclaimedBooty}
          disabled={!isUnlocked}
          requiresAd={requiresAd}
          freeClaimsRemaining={freeClaimsRemaining}
          t={t}
          onClaim={onClaim}
          onRequireAd={onRequireAd}
        />
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setShowHireCrew(true)}
            className="btn-navy flex items-center justify-center gap-2 rounded-2xl px-3 py-2.5 active:scale-95 transition-transform cursor-pointer"
          >
            <Users className="h-5 w-5 text-sky-300" />
            <span className="flex flex-col items-start leading-none">
              <span className="font-display text-[13px] tracking-wide">HIRE CREW</span>
              <span className="mt-0.5 text-[9px] font-extrabold text-amber-200/90 tabular-nums">
                {isUnlocked ? `${hireCrewCost.toLocaleString('en-US')} G each` : 'Unlock harbor first'}
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => setShowUpgradeHold(true)}
            className="btn-navy flex items-center justify-center gap-2 rounded-2xl px-3 py-2.5 active:scale-95 transition-transform cursor-pointer"
          >
            <ArrowUpFromLine className="h-5 w-5 text-amber-300" />
            <span className="flex flex-col items-start leading-none">
              <span className="font-display text-[13px] tracking-wide">UPGRADE HOLD</span>
              <span className="mt-0.5 text-[9px] font-extrabold text-amber-200/90 tabular-nums">
                {!isUnlocked
                  ? 'Unlock harbor first'
                  : holdUpgradeCost === null
                    ? 'Max level'
                    : `${holdUpgradeCost.toLocaleString('en-US')} G`}
              </span>
            </span>
          </button>
        </div>
      </div>

      {/* Upgrade Hold panel — opens immediately, same as Hire Crew */}
      <AnimatePresence>
        {showUpgradeHold && (
          <div className="pointer-events-auto">
            <UpgradeHoldModal
              harbor={harbor}
              isUnlocked={isUnlocked}
              holdLevel={holdLevel}
              holdCapacity={holdCapacity}
              nextHoldCapacity={nextHoldCapacity}
              holdUpgradeCost={holdUpgradeCost}
              fillDurationHours={fillDurationHours}
              timeToFullSeconds={timeToFullSeconds}
              unclaimedBooty={unclaimedBooty}
              holdPercent={holdPercent}
              crewCount={crewCount}
              isBoostActive={isBoostActive}
              totalSpendableGold={totalSpendableGold}
              goldBalance={goldBalance}
              upgradeGoldBalance={upgradeGoldBalance}
              onUpgradeHold={onUpgradeHold}
              onOpenHarbors={() => {
                setShowUpgradeHold(false);
                onOpenHarbors();
              }}
              onClose={() => setShowUpgradeHold(false)}
            />
          </div>
        )}
      </AnimatePresence>

      {/* Hire Crew panel — opens immediately so hiring is never buried */}
      <AnimatePresence>
        {showHireCrew && (
          <div className="pointer-events-auto">
            <HireCrewModal
              harbor={harbor}
              isUnlocked={isUnlocked}
              crewCount={crewCount}
              bulkHireCosts={bulkHireCosts}
              totalSpendableGold={totalSpendableGold}
              goldBalance={goldBalance}
              upgradeGoldBalance={upgradeGoldBalance}
              nextContractExpiresAt={nextContractExpiresAt}
              nowMs={nowMs}
              onHireCrew={onHireCrew}
              onOpenHarbors={() => {
                setShowHireCrew(false);
                onOpenHarbors();
              }}
              onClose={() => setShowHireCrew(false)}
            />
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
