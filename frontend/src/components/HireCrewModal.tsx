import { motion } from 'framer-motion';
import { Clock, Lock, Users, X } from 'lucide-react';
import { HarborConfig } from '../types/game';
import { formatDaysRemaining } from '../utils/economy';
import { CoinDisc, GemDisc, ProgressBar } from './ui';

const HARBOR_ART: Record<number, string> = {
  1: '/art/harbor-small.webp',
  2: '/art/harbor-skull.webp',
  3: '/art/harbor-tortuga.webp',
  4: '/art/harbor-kraken.webp',
  5: '/art/harbor-ghost.webp',
  6: '/art/harbor-eldorado.webp',
};

interface HireCrewModalProps {
  harbor: HarborConfig;
  isUnlocked: boolean;
  crewCount: number;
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
  onHireCrew: (quantity: 1 | 10 | 50 | 'max') => void;
  onOpenHarbors: () => void;
  onClose: () => void;
}

export function HireCrewModal({
  harbor,
  isUnlocked,
  crewCount,
  bulkHireCosts,
  totalSpendableGold,
  goldBalance,
  upgradeGoldBalance,
  nextContractExpiresAt,
  nowMs,
  onHireCrew,
  onOpenHarbors,
  onClose,
}: HireCrewModalProps) {
  const remainingSlots = harbor.maxCrew - crewCount;
  const crewFull = isUnlocked && remainingSlots <= 0;
  const cannotAffordOne =
    isUnlocked && !crewFull && (bulkHireCosts[1] <= 0 || totalSpendableGold < bulkHireCosts[1]);
  const dailyEarnings = crewCount * harbor.lootPerPiratePerDay;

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
        aria-label="Hire crew"
      >
        {/* Header */}
        <div className="flex items-center gap-2.5">
          <span className="pf-inset flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-sky-300">
            <Users className="h-5 w-5" strokeWidth={2.4} />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-[17px] leading-none text-white text-outline-dark">
              HIRE CREW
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
            aria-label="Close hire crew"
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

        {/* Crew stats */}
        <div className="mt-3">
          <div className="flex items-baseline justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[12px] font-extrabold text-sky-100">
              <Users className="h-4 w-4 text-sky-300" /> Crew
            </p>
            <p className="font-display text-[14px] text-white tabular-nums">
              {crewCount}/{harbor.maxCrew}
            </p>
          </div>
          <ProgressBar
            ratio={harbor.maxCrew > 0 ? crewCount / harbor.maxCrew : 0}
            className="mt-1.5 h-3"
          />
          <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] font-extrabold tabular-nums">
            <span className="pf-inset flex items-center gap-1.5 rounded-xl px-2 py-1.5 text-amber-200">
              <CoinDisc className="h-4 w-4" />
              {harbor.lootPerPiratePerDay.toLocaleString('en-US')} G / crew / day
            </span>
            <span className="pf-inset flex items-center gap-1.5 rounded-xl px-2 py-1.5 text-amber-200">
              <CoinDisc className="h-4 w-4" />+{dailyEarnings.toLocaleString('en-US')} G / day now
            </span>
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-[10px] font-extrabold text-sky-100/80">
            <Clock className="h-3.5 w-3.5 text-cyan-200" />
            {nextContractExpiresAt
              ? `90d Contract: next crew retires in ${formatDaysRemaining(nextContractExpiresAt, nowMs)}`
              : harbor.id === 1
                ? 'Hired crew work on a 90d Contract • your 10 starter crew are permanent'
                : 'Hired crew work on a 90d Contract, then retire'}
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

        {/* Hire buttons */}
        <div className="mt-3 grid grid-cols-4 gap-1.5">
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
                className="btn-green flex flex-col items-center justify-center rounded-2xl px-1 py-2.5 active:scale-95 transition-transform disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <span className="font-display text-[14px] leading-none">+{qty}</span>
                <span className="mt-1 text-[9px] font-extrabold leading-none tabular-nums">
                  {isUnlocked && remainingSlots < qty
                    ? 'FULL'
                    : `${cost.toLocaleString('en-US')} G`}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            disabled={!isUnlocked || remainingSlots <= 0 || bulkHireCosts.max.quantity <= 0}
            onClick={() => onHireCrew('max')}
            className="btn-gold flex flex-col items-center justify-center rounded-2xl px-1 py-2.5 active:scale-95 transition-transform disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <span className="font-display text-[14px] leading-none">
              MAX{bulkHireCosts.max.quantity > 0 ? ` (${bulkHireCosts.max.quantity})` : ''}
            </span>
            <span className="mt-1 text-[9px] font-extrabold leading-none tabular-nums">
              {bulkHireCosts.max.quantity > 0
                ? `${bulkHireCosts.max.cost.toLocaleString('en-US')} G`
                : '0 G'}
            </span>
          </button>
        </div>

        {/* Status / next step */}
        {!isUnlocked ? (
          <>
            <p className="mt-3 text-center text-[11px] font-bold text-sky-100/90">
              Unlock {harbor.name} first to hire crew here.
            </p>
            <button
              type="button"
              onClick={onOpenHarbors}
              className="btn-gold mt-2 w-full rounded-2xl py-2.5 font-display text-[13px] cursor-pointer active:scale-95 transition-transform"
            >
              VIEW HARBORS
            </button>
          </>
        ) : crewFull ? (
          <p className="mt-3 text-center text-[11px] font-extrabold text-emerald-300">
            Crew is full at {harbor.name} — every berth is taken.
          </p>
        ) : cannotAffordOne ? (
          <p className="mt-3 text-center text-[11px] font-bold text-amber-200">
            Not enough Gold yet — claim booty or watch ads to earn more.
          </p>
        ) : (
          <p className="mt-3 text-center text-[10px] font-bold text-sky-100/75 tabular-nums">
            {remainingSlots} berth{remainingSlots === 1 ? '' : 's'} free • tap a button to hire
            instantly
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
