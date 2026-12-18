import { motion } from 'framer-motion';
import { ArrowUpCircle, Clock, Lock, Package, X } from 'lucide-react';
import { HarborConfig } from '../types/game';
import { calcFillDurationHours, MAX_HOLD_LEVEL } from '../utils/economy';
import { CoinDisc, GemDisc, ProgressBar } from './ui';

const HARBOR_ART: Record<number, string> = {
  1: '/art/harbor-small.webp',
  2: '/art/harbor-skull.webp',
  3: '/art/harbor-tortuga.webp',
  4: '/art/harbor-kraken.webp',
  5: '/art/harbor-ghost.webp',
  6: '/art/harbor-eldorado.webp',
};

interface UpgradeHoldModalProps {
  harbor: HarborConfig;
  isUnlocked: boolean;
  holdLevel: number;
  holdCapacity: number;
  nextHoldCapacity: number | null;
  holdUpgradeCost: number | null;
  fillDurationHours: number | null;
  timeToFullSeconds: number | null;
  unclaimedBooty: number;
  holdPercent: number;
  crewCount: number;
  isBoostActive: boolean;
  totalSpendableGold: number;
  goldBalance: number;
  upgradeGoldBalance: number;
  onUpgradeHold: () => void;
  onOpenHarbors: () => void;
  onClose: () => void;
}

export function UpgradeHoldModal({
  harbor,
  isUnlocked,
  holdLevel,
  holdCapacity,
  nextHoldCapacity,
  holdUpgradeCost,
  fillDurationHours,
  timeToFullSeconds,
  unclaimedBooty,
  holdPercent,
  crewCount,
  isBoostActive,
  totalSpendableGold,
  goldBalance,
  upgradeGoldBalance,
  onUpgradeHold,
  onOpenHarbors,
  onClose,
}: UpgradeHoldModalProps) {
  const isMaxLevel = holdLevel >= MAX_HOLD_LEVEL || holdUpgradeCost === null;
  const canUpgrade =
    isUnlocked && !isMaxLevel && holdUpgradeCost !== null && totalSpendableGold >= holdUpgradeCost;
  const cannotAfford =
    isUnlocked && !isMaxLevel && holdUpgradeCost !== null && totalSpendableGold < holdUpgradeCost;
  const capacityGain =
    nextHoldCapacity !== null ? Math.max(0, nextHoldCapacity - holdCapacity) : 0;
  const nextFillDurationHours =
    nextHoldCapacity !== null
      ? calcFillDurationHours(
          nextHoldCapacity,
          crewCount,
          harbor.lootPerPiratePerDay,
          isBoostActive ? 2 : 1
        )
      : null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="absolute inset-0 z-40 flex items-end justify-center bg-black/70 px-3 pb-3 backdrop-blur-xs sm:items-center sm:pb-0"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.94, y: 16 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.94, y: 16 }}
        transition={{ duration: 0.18, ease: 'easeOut' }}
        className="pf-panel max-h-[92%] w-full max-w-[360px] overflow-y-auto rounded-3xl p-4 pirate-scroll"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Upgrade cargo hold"
      >
        {/* Header */}
        <div className="flex items-center gap-2.5">
          <span className="pf-inset flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-amber-300">
            <Package className="h-5 w-5" strokeWidth={2.4} />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-[17px] leading-none text-white text-outline-dark">
              UPGRADE HOLD
            </h3>
            <p className="mt-1 truncate text-[11px] font-extrabold text-amber-200">
              {harbor.name}{' '}
              <span className="text-sky-100/80 tabular-nums">
                {harbor.level}/{harbor.totalLevels}
              </span>
            </p>
          </div>
          <button
            type="button"
            aria-label="Close upgrade hold"
            onClick={onClose}
            className="pf-pill flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sky-100 cursor-pointer active:scale-90 transition-transform"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Harbor art */}
        <div className="relative mt-3 overflow-hidden rounded-2xl">
          <img
            src={HARBOR_ART[harbor.id]}
            alt={harbor.name}
            className={`h-24 w-full object-cover ${isUnlocked ? '' : 'brightness-75 saturate-75'}`}
            draggable={false}
          />
          {!isUnlocked && (
            <span className="absolute inset-0 flex items-center justify-center gap-1.5 bg-[#071a33]/45 font-display text-[13px] text-white text-outline-dark">
              <Lock className="h-4 w-4" /> LOCKED
            </span>
          )}
        </div>

        {/* Hold level + capacity */}
        <div className="mt-3">
          <div className="flex items-baseline justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[12px] font-extrabold text-sky-100">
              <Package className="h-4 w-4 text-amber-300" /> Cargo Hold
            </p>
            <p className="font-display text-[14px] text-white tabular-nums">
              Level {holdLevel}/{MAX_HOLD_LEVEL}
            </p>
          </div>
          <ProgressBar ratio={holdLevel / MAX_HOLD_LEVEL} className="mt-1.5 h-3" />
          <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] font-extrabold tabular-nums">
            <span className="pf-inset flex items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-sky-100">
              Capacity {holdCapacity.toLocaleString('en-US')}
              {nextHoldCapacity !== null && (
                <span className="text-emerald-300">
                  → {nextHoldCapacity.toLocaleString('en-US')}
                </span>
              )}
            </span>
            <span className="pf-inset flex items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-cyan-200">
              <Clock className="h-3.5 w-3.5" />
              {timeToFullSeconds === 0
                ? 'Hold full now'
                : fillDurationHours !== null
                  ? `Fills in ${fillDurationHours}h${
                      nextFillDurationHours !== null ? ` → ${nextFillDurationHours}h` : ''
                    }`
                  : 'Hire crew to loot'}
            </span>
          </div>
          <p className="mt-2 text-[10px] font-extrabold text-sky-100/80 tabular-nums">
            Stored now {Math.floor(unclaimedBooty).toLocaleString('en-US')} /{' '}
            {holdCapacity.toLocaleString('en-US')} ({holdPercent}%)
            {!isMaxLevel && capacityGain > 0
              ? ` • Next level holds +${capacityGain.toLocaleString('en-US')} more Gold`
              : ''}
          </p>
        </div>

        {/* Spendable Gold */}
        <div className="pf-inset mt-3 rounded-2xl px-3 py-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[11px] font-extrabold uppercase tracking-wide text-sky-100/85">
              Spendable Gold
            </p>
            <p className="font-display text-[16px] text-white tabular-nums">
              {Math.floor(totalSpendableGold).toLocaleString('en-US')} G
            </p>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px] font-extrabold tabular-nums">
            <span className="flex items-center gap-1 rounded-lg bg-white/5 px-2 py-1 text-amber-200">
              <CoinDisc className="h-3.5 w-3.5" />
              {Math.floor(goldBalance).toLocaleString('en-US')} Gold
            </span>
            <span className="flex items-center gap-1 rounded-lg bg-white/5 px-2 py-1 text-sky-200">
              <GemDisc className="h-3.5 w-3.5" />
              {Math.floor(upgradeGoldBalance).toLocaleString('en-US')} Upgrade Gold
            </span>
          </div>
          <p className="mt-1.5 text-[9px] font-bold text-sky-100/70">
            Upgrade Gold is spent first, then Gold.
          </p>
        </div>

        {/* Upgrade action */}
        {isUnlocked && (
          <button
            type="button"
            disabled={!canUpgrade}
            onClick={onUpgradeHold}
            className="btn-gold mt-3 flex w-full items-center justify-center gap-2 rounded-2xl py-3 font-display text-[15px] active:scale-95 transition-transform disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <ArrowUpCircle className="h-5 w-5" />
            {isMaxLevel
              ? 'MAX LEVEL'
              : `UPGRADE ${holdUpgradeCost?.toLocaleString('en-US')} G → Level ${holdLevel + 1}`}
          </button>
        )}

        {/* Status / next step */}
        {!isUnlocked ? (
          <>
            <p className="mt-3 text-center text-[11px] font-bold text-sky-100/90">
              Unlock {harbor.name} first to upgrade the hold here.
            </p>
            <button
              type="button"
              onClick={onOpenHarbors}
              className="btn-gold mt-2 w-full rounded-2xl py-2.5 font-display text-[13px] cursor-pointer active:scale-95 transition-transform"
            >
              VIEW HARBORS
            </button>
          </>
        ) : isMaxLevel ? (
          <p className="mt-3 text-center text-[11px] font-extrabold text-emerald-300">
            Cargo Hold is at max level ({MAX_HOLD_LEVEL}/{MAX_HOLD_LEVEL}) — the biggest hold at{' '}
            {harbor.name}.
          </p>
        ) : cannotAfford ? (
          <p className="mt-3 text-center text-[11px] font-bold text-amber-200">
            Not enough Gold yet — claim booty or watch ads to earn more.
          </p>
        ) : (
          <p className="mt-3 text-center text-[10px] font-bold text-sky-100/75">
            Upgrade instantly — the bigger hold starts working right away.
          </p>
        )}

        <button
          type="button"
          onClick={onClose}
          className="btn-navy mt-3 w-full rounded-2xl py-2.5 font-display text-[13px] cursor-pointer active:scale-95 transition-transform"
        >
          DONE
        </button>
      </motion.div>
    </motion.div>
  );
}
