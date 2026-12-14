import { useEffect } from 'react';
import { AnimatePresence, motion, PanInfo } from 'framer-motion';
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { HARBORS } from '../data/harbors';
import { HarborConfig } from '../types/game';

interface HarborSceneProps {
  harbor: HarborConfig;
  harborIndex: number;
  slideDirection: 1 | -1;
  isUnlocked: boolean;
  unlockedHarborIds: number[];
  goldBalance: number;
  holdPercent: number;
  showSlideControls?: boolean;
  onSwitchHarbor: (direction: -1 | 1) => void;
  onSelectHarbor: (index: number) => void;
  unlockDiscountActive?: boolean;
  onUnlock: (harborId: number, useDiscount?: boolean) => void;
}

const slideVariants = {
  enter: (direction: 1 | -1) => ({
    x: direction > 0 ? '100%' : '-100%',
    opacity: 0.85,
  }),
  center: {
    x: '0%',
    opacity: 1,
  },
  exit: (direction: 1 | -1) => ({
    x: direction > 0 ? '-100%' : '100%',
    opacity: 0.85,
  }),
};

export function HarborScene({
  harbor,
  harborIndex,
  slideDirection,
  isUnlocked,
  unlockedHarborIds,
  goldBalance,
  holdPercent,
  showSlideControls = true,
  onSwitchHarbor,
  onSelectHarbor,
  unlockDiscountActive = false,
  onUnlock,
}: HarborSceneProps) {
  const previousHarbor = HARBORS.find((h) => h.level === harbor.level - 1);
  const isPreviousUnlocked = !previousHarbor || unlockedHarborIds.includes(previousHarbor.id);
  const effectiveUnlockCost = unlockDiscountActive
    ? Math.ceil(harbor.unlockCost * 0.8)
    : harbor.unlockCost;
  const canAffordUnlock = isPreviousUnlocked && goldBalance >= effectiveUnlockCost;
  const maxDailyGold = harbor.maxCrew * harbor.lootPerPiratePerDay;
  const maxDailyUsdt = (maxDailyGold / 50_000).toFixed(2);
  const canSlidePrev = harborIndex > 0;
  const canSlideNext = harborIndex < HARBORS.length - 1;

  // Preload neighbouring harbors after first paint so swiping stays instant
  // without downloading every harbor image on initial load.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      [harborIndex - 1, harborIndex + 1].forEach((i) => {
        const neighbor = HARBORS[i];
        if (neighbor) {
          new Image().src = neighbor.backgroundImg;
          new Image().src = neighbor.shipImg;
        }
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [harborIndex]);

  const handlePanEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if ((info.offset.x < -45 || info.velocity.x < -300) && canSlideNext) {
      onSwitchHarbor(1);
    } else if ((info.offset.x > 45 || info.velocity.x > 300) && canSlidePrev) {
      onSwitchHarbor(-1);
    }
  };

  return (
    <motion.div
      onPanEnd={handlePanEnd}
      className="absolute inset-0 overflow-hidden select-none touch-pan-y cursor-grab active:cursor-grabbing"
    >
      {/* Horizontal 6-Page Slider (Background + Floating Ship + Bubble slide together) */}
      <AnimatePresence initial={false} custom={slideDirection} mode="sync">
        <motion.div
          key={harbor.id}
          custom={slideDirection}
          variants={slideVariants}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ type: 'spring', stiffness: 280, damping: 30, mass: 0.9 }}
          className="absolute inset-0"
        >
          {/* Full-screen 2.5D Isometric Harbor Background */}
          <img
            src={harbor.backgroundImg}
            fetchPriority="high"
            decoding="async"
            alt={harbor.name}
            className={`h-full w-full object-cover object-center transition-all duration-300 ${
              isUnlocked ? '' : 'brightness-50 saturate-50'
            }`}
            draggable={false}
          />

          {/* Atmospheric vignette */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                harbor.ambientGlow === 'torch'
                  ? 'linear-gradient(180deg, rgba(6,16,28,0.42) 0%, rgba(0,0,0,0) 28%, rgba(0,0,0,0) 64%, rgba(6,16,24,0.72) 100%)'
                  : 'linear-gradient(180deg, rgba(6,24,38,0.34) 0%, rgba(0,0,0,0) 26%, rgba(0,0,0,0) 65%, rgba(6,20,30,0.68) 100%)',
            }}
          />

          {/* Locked overlay if harbor is locked */}
          {!isUnlocked && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center px-10 pb-20">
              <div className="wood-plank rounded-2xl px-5 py-4 text-center max-w-[270px] w-full">
                <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-amber-950/75 border-2 border-amber-400/70 text-amber-300 shadow-inner">
                  <Lock className="h-5 w-5" />
                </div>
                <p className="font-display text-lg text-amber-100 text-outline-dark leading-tight">
                  {harbor.name}
                </p>
                <p className="mt-0.5 text-[11px] font-bold text-amber-200/85">
                  Up to {maxDailyGold.toLocaleString()} G/day (${maxDailyUsdt})
                </p>
                <p className="mt-0.5 text-[10px] font-extrabold text-amber-100/80">
                  Cost: {effectiveUnlockCost.toLocaleString()} GOLD{unlockDiscountActive ? ' (20% OFF)' : ''}
                </p>
                <p className="mt-0.5 text-[10px] font-bold text-amber-100/75">
                  Max Crew: {harbor.maxCrew} • Base Hold: {harbor.baseHold.toLocaleString()} • ${harbor.dailyWithdrawLimitUsd}/day limit
                </p>
                <button
                  type="button"
                  disabled={!canAffordUnlock}
                  onClick={(e) => {
                    e.stopPropagation();
                    onUnlock(harbor.id, unlockDiscountActive);
                  }}
                  className="mt-3 w-full rounded-xl bg-gradient-to-b from-amber-300 to-amber-500 px-3 py-2 font-display text-xs sm:text-sm text-amber-950 shadow-md active:scale-95 transition-transform border border-amber-200 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {!isPreviousUnlocked && previousHarbor
                    ? `OPEN ${previousHarbor.name} (${previousHarbor.level}/6) FIRST`
                    : canAffordUnlock
                      ? `UNLOCK FOR ${effectiveUnlockCost.toLocaleString()} GOLD`
                      : `NEED ${effectiveUnlockCost.toLocaleString()} GOLD`}
                </button>
              </div>
            </div>
          )}

          {/* 2.5D Floating Ship + Translucent Hold Bubble */}
          {isUnlocked && (
            <div
              className="pointer-events-none absolute z-10 -translate-x-1/2"
              style={{
                bottom: `${harbor.shipPosition.bottomPct}%`,
                left: `${harbor.shipPosition.leftPct}%`,
                width: `${harbor.shipPosition.widthPct}%`,
              }}
            >
              {/* Floating Translucent Water Bubble over or beside the ship */}
              <motion.div
                animate={{ y: [0, -5, 0] }}
                transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
                className={
                  harbor.bubblePlacement === 'left'
                    ? 'absolute -left-14 top-1/2 -translate-y-1/2 z-20 flex w-fit flex-col items-center'
                    : 'mx-auto mb-0.5 flex w-fit flex-col items-center'
                }
              >
                <div className="relative flex h-14 w-14 flex-col items-center justify-center overflow-hidden rounded-full border-2 border-cyan-100/80 bg-cyan-400/20 backdrop-blur-md shadow-[0_6px_20px_rgba(34,211,238,0.45),inset_0_2px_6px_rgba(255,255,255,0.65)]">
                  <motion.div
                    animate={{ height: `${Math.max(12, holdPercent)}%` }}
                    transition={{ duration: 0.35, ease: 'easeOut' }}
                    className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-cyan-500/80 via-teal-400/60 to-cyan-200/45"
                  />
                  <div className="pointer-events-none absolute top-1.5 left-2 h-2.5 w-4 -rotate-25 rounded-full bg-white/55 blur-[0.5px]" />
                  <span className="relative z-10 text-[8px] font-extrabold tracking-wider text-cyan-50 text-outline-dark leading-none">
                    HOLD
                  </span>
                  <span className="relative z-10 font-display text-sm text-white text-outline-dark leading-tight">
                    {holdPercent}%
                  </span>
                </div>
                <div className="mt-0.5 h-1.5 w-1.5 rounded-full border border-cyan-100/80 bg-cyan-300/45" />
                <div className="mt-0.5 h-1 w-1 rounded-full bg-cyan-200/55" />
              </motion.div>

              {/* Gently floating isometric ship sprite */}
              <motion.div
                animate={{
                  y: [0, -6, 0],
                  rotate: [-1.5, 1.5, -1.5],
                }}
                transition={{
                  y: { duration: 3.4, repeat: Infinity, ease: 'easeInOut' },
                  rotate: { duration: 4.5, repeat: Infinity, ease: 'easeInOut' },
                }}
                className="relative"
              >
                <img
                  src={harbor.shipImg}
                  alt={harbor.shipName}
                  className="w-full h-auto drop-shadow-[0_10px_12px_rgba(0,0,0,0.55)]"
                  draggable={false}
                />
              </motion.div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      {/* Main Screen Left/Right Slide Arrows + 6-Page Dots */}
      {showSlideControls && (
        <>
          <button
            type="button"
            disabled={!canSlidePrev}
            aria-label="Slide left to previous harbor"
            onClick={(e) => {
              e.stopPropagation();
              if (canSlidePrev) onSwitchHarbor(-1);
            }}
            className="wood-plank absolute left-2 top-[43%] z-20 flex h-10 w-8 -translate-y-1/2 items-center justify-center rounded-xl text-amber-100/95 opacity-90 hover:opacity-100 active:scale-90 transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            <ChevronLeft className="h-5 w-5" strokeWidth={2.8} />
          </button>

          <button
            type="button"
            disabled={!canSlideNext}
            aria-label="Slide right to next harbor"
            onClick={(e) => {
              e.stopPropagation();
              if (canSlideNext) onSwitchHarbor(1);
            }}
            className="wood-plank absolute right-2 top-[43%] z-20 flex h-10 w-8 -translate-y-1/2 items-center justify-center rounded-xl text-amber-100/95 opacity-90 hover:opacity-100 active:scale-90 transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            <ChevronRight className="h-5 w-5" strokeWidth={2.8} />
          </button>

          {/* 6-Page Slide Indicator Pills on Main Screen */}
          <div className="absolute bottom-[202px] left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-amber-950/65 px-2.5 py-1 backdrop-blur-sm border border-amber-600/45 shadow-md">
            {HARBORS.map((item, idx) => {
              const isActive = item.id === harbor.id;
              const itemUnlocked = unlockedHarborIds.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-label={`Slide to Harbor ${item.level}: ${item.name}${itemUnlocked ? '' : ' (Locked)'}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectHarbor(idx);
                  }}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    isActive
                      ? itemUnlocked
                        ? 'w-6 bg-gradient-to-r from-yellow-300 to-amber-500 shadow-[0_0_8px_rgba(251,191,36,0.8)]'
                        : 'w-6 bg-slate-300/85 shadow-[0_0_6px_rgba(203,213,225,0.6)]'
                      : itemUnlocked
                        ? 'w-2 bg-amber-200/65 hover:bg-amber-200/90'
                        : 'w-2 bg-slate-400/40 hover:bg-slate-300/65'
                  }`}
                />
              );
            })}
          </div>
        </>
      )}
    </motion.div>
  );
}
