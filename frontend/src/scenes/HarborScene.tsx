import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Lock, Tv, Zap } from 'lucide-react';
import { HARBORS } from '../data/harbors';
import { HarborConfig } from '../types/game';
import { MAX_TOTAL_ADS_PER_DAY, UNLOCK_DISCOUNT_RATE } from '../utils/economy';
import { CoinDisc } from '../components/ui';
import { WeatherOverlay } from './WeatherOverlay';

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
  unlockDiscountExpiresAt?: number | null;
  nowMs?: number;
  dailyAdCount?: number;
  adCooldownSeconds?: number;
  onUnlock: (harborId: number, useDiscount?: boolean) => void;
  onWatchDiscountAd?: (harborId: number) => Promise<{ ok: boolean; error?: string }>;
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

/** New painted sunset scene for Small Harbor; other harbors keep their art. */
function sceneArtFor(harbor: HarborConfig): string {
  return harbor.id === 1 ? '/art/scene-main.webp' : harbor.backgroundImg;
}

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
  unlockDiscountActive = false,
  unlockDiscountExpiresAt = null,
  nowMs = 0,
  dailyAdCount = 0,
  adCooldownSeconds = 0,
  onUnlock,
  onWatchDiscountAd,
}: HarborSceneProps) {
  const [discountBusy, setDiscountBusy] = useState(false);
  const [discountFeedback, setDiscountFeedback] = useState<{ text: string; isError?: boolean } | null>(null);
  const previousHarbor = HARBORS.find((h) => h.level === harbor.level - 1);
  const isPreviousUnlocked = !previousHarbor || unlockedHarborIds.includes(previousHarbor.id);
  const effectiveUnlockCost = unlockDiscountActive
    ? Math.ceil(harbor.unlockCost * (1 - UNLOCK_DISCOUNT_RATE))
    : harbor.unlockCost;
  const canAffordUnlock = isPreviousUnlocked && goldBalance >= effectiveUnlockCost;
  const discountMinutesLeft =
    unlockDiscountActive && unlockDiscountExpiresAt !== null
      ? Math.max(1, Math.ceil((unlockDiscountExpiresAt - nowMs) / 60000))
      : 0;

  const handleDiscountAd = async () => {
    if (discountBusy || !onWatchDiscountAd) return;
    setDiscountBusy(true);
    const res = await onWatchDiscountAd(harbor.id);
    setDiscountBusy(false);
    setDiscountFeedback(
      res.ok
        ? { text: `20% off active for 10 minutes — unlock ${harbor.name} for ${Math.ceil(harbor.unlockCost * (1 - UNLOCK_DISCOUNT_RATE)).toLocaleString('en-US')} Gold!` }
        : { text: res.error ?? 'Ad was not completed, so no discount was applied', isError: true }
    );
    window.setTimeout(() => setDiscountFeedback(null), 4000);
  };
  const canSlidePrev = harborIndex > 0;
  const canSlideNext = harborIndex < HARBORS.length - 1;

  // Preload neighbouring harbors after first paint so swiping stays instant.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      [harborIndex - 1, harborIndex + 1].forEach((i) => {
        const neighbor = HARBORS[i];
        if (neighbor) {
          new Image().src = sceneArtFor(neighbor);
          new Image().src = neighbor.shipImg;
        }
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [harborIndex]);

  const lastSwitchAt = useRef(0);
  const switchOnce = (direction: -1 | 1) => {
    const now = Date.now();
    if (now - lastSwitchAt.current < 450) return;
    lastSwitchAt.current = now;
    onSwitchHarbor(direction);
  };

  // Native swipe via window listeners: React/framer handlers on the scene
  // missed gestures inside Telegram and under overlay layers. Any
  // horizontal drag that does not start on a button/control counts.
  const swipeState = useRef<{ x: number; y: number } | null>(null);
  const canSlideRef = useRef({ prev: canSlidePrev, next: canSlideNext });
  canSlideRef.current = { prev: canSlidePrev, next: canSlideNext };
  const swipeEnabledRef = useRef(showSlideControls);
  swipeEnabledRef.current = showSlideControls;
  const switchRef = useRef(switchOnce);
  switchRef.current = switchOnce;

  useEffect(() => {
    const isControl = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      return Boolean(
        target.closest('button, a, input, select, textarea, [data-no-swipe]'),
      );
    };
    const onDown = (e: PointerEvent) => {
      if (!swipeEnabledRef.current || isControl(e.target)) {
        swipeState.current = null;
        return;
      }
      swipeState.current = { x: e.clientX, y: e.clientY };
    };
    const onMove = (e: PointerEvent) => {
      const start = swipeState.current;
      if (!start) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      swipeState.current = null;
      if (dx < 0 && canSlideRef.current.next) switchRef.current(1);
      else if (dx > 0 && canSlideRef.current.prev) switchRef.current(-1);
    };
    const onUp = (e: PointerEvent) => {
      onMove(e);
      swipeState.current = null;
    };
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('pointercancel', onUp, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  return (
    <motion.div className="absolute inset-0 overflow-hidden select-none touch-none">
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
          <img
            src={sceneArtFor(harbor)}
            fetchPriority="high"
            decoding="async"
            alt={harbor.name}
            className={`h-full w-full object-cover object-center transition-all duration-300 ${
              isUnlocked ? '' : 'brightness-50 saturate-50'
            }`}
            draggable={false}
          />

          {/* Time-of-day weather (changes every 3 UTC hours) */}
          <WeatherOverlay />

          {/* Navy vignette so HUD and cards stay readable */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(5,15,34,0.55) 0%, rgba(5,15,34,0) 24%, rgba(5,15,34,0) 58%, rgba(5,15,34,0.78) 100%)',
            }}
          />

          {/* Locked overlay */}
          {!isUnlocked && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center px-8 pb-24">
              <div className="pf-panel w-full max-w-[290px] rounded-3xl px-5 py-4 text-center">
                <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full border-2 border-amber-400/80 bg-[#0a2547] text-amber-300 shadow-inner">
                  <Lock className="h-5 w-5" />
                </div>
                <p className="font-display text-xl leading-tight text-white text-outline-dark">
                  {harbor.name}
                </p>
                <p className="mt-1.5 flex items-center justify-center gap-1.5 text-[12px] font-extrabold text-amber-200 tabular-nums">
                  <CoinDisc className="h-4 w-4" />
                  {unlockDiscountActive ? (
                    <>
                      {effectiveUnlockCost.toLocaleString('en-US')} GOLD
                      <span className="text-sky-100/60 line-through">
                        {harbor.unlockCost.toLocaleString('en-US')}
                      </span>
                    </>
                  ) : (
                    <>{effectiveUnlockCost.toLocaleString('en-US')} GOLD</>
                  )}
                </p>
                {unlockDiscountActive ? (
                  <span className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/60 bg-emerald-600/25 px-3 py-1.5 text-[11px] font-black text-emerald-200 tabular-nums">
                    <Zap className="h-3.5 w-3.5" />
                    20% OFF active • {discountMinutesLeft} min left
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={
                      !isPreviousUnlocked ||
                      discountBusy ||
                      dailyAdCount >= MAX_TOTAL_ADS_PER_DAY ||
                      adCooldownSeconds > 0
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDiscountAd();
                    }}
                    className="btn-green mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 font-display text-[12px] active:scale-95 transition-transform disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Tv className="h-4 w-4" />
                    {!isPreviousUnlocked
                      ? 'Watch Ad — 20% OFF Unlock'
                      : discountBusy
                        ? 'Loading ad…'
                        : adCooldownSeconds > 0
                          ? `Ad in ${adCooldownSeconds}s`
                          : 'Watch Ad — 20% OFF Unlock'}
                  </button>
                )}
                {discountFeedback && (
                  <p
                    className={`mt-2 rounded-xl px-2 py-1.5 text-[10px] font-extrabold ${
                      discountFeedback.isError
                        ? 'border border-rose-400/50 bg-rose-950/70 text-rose-200'
                        : 'border border-emerald-400/50 bg-emerald-950/70 text-emerald-200'
                    }`}
                  >
                    {discountFeedback.text}
                  </p>
                )}
                <button
                  type="button"
                  disabled={!canAffordUnlock}
                  onClick={(e) => {
                    e.stopPropagation();
                    onUnlock(harbor.id, unlockDiscountActive);
                  }}
                  className="btn-gold mt-2.5 w-full rounded-2xl px-3 py-2.5 font-display text-sm active:scale-95 transition-transform disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {!isPreviousUnlocked && previousHarbor
                    ? `OPEN ${previousHarbor.name} FIRST`
                    : canAffordUnlock
                      ? `UNLOCK ${effectiveUnlockCost.toLocaleString('en-US')} G`
                      : `NEED ${effectiveUnlockCost.toLocaleString('en-US')} GOLD`}
                </button>
              </div>
            </div>
          )}

          {/* Floating ship + hold bubble (harbors 2–6; Small Harbor art has its own ships) */}
          {isUnlocked && harbor.id !== 1 && (
            <div
              className="pointer-events-none absolute z-10 -translate-x-1/2"
              style={{
                bottom: `${harbor.shipPosition.bottomPct}%`,
                left: `${harbor.shipPosition.leftPct}%`,
                width: `${harbor.shipPosition.widthPct}%`,
              }}
            >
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
    </motion.div>
  );
}
