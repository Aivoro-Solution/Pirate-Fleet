import { AnimatePresence, motion } from 'framer-motion';
import { Clock, Tv } from 'lucide-react';
import { useState } from 'react';
import { formatCooldownHMS } from '../utils/economy';
import { TranslationBundle } from '../utils/i18n';

interface ClaimBootyButtonProps {
  unclaimedBooty: number;
  holdCapacity: number;
  holdPercent: number;
  timeToFullSeconds: number | null;
  disabled?: boolean;
  requiresAd?: boolean;
  freeClaimsRemaining?: number | null;
  t: TranslationBundle;
  onClaim: () => {
    claimed: number;
    mainGold: number;
    upgradeGold: number;
    adRequired: boolean;
  };
  onRequireAd: () => void;
}

interface FloatingBurst {
  id: number;
  mainGold: number;
  upgradeGold: number;
}

export function ClaimBootyButton({
  unclaimedBooty,
  holdCapacity,
  holdPercent,
  timeToFullSeconds,
  disabled = false,
  requiresAd = false,
  freeClaimsRemaining = null,
  t,
  onClaim,
  onRequireAd,
}: ClaimBootyButtonProps) {
  const [bursts, setBursts] = useState<FloatingBurst[]>([]);

  const handlePress = () => {
    if (disabled || unclaimedBooty <= 0) return;
    if (requiresAd) {
      onRequireAd();
      return;
    }
    const res = onClaim();
    if (res.adRequired) {
      onRequireAd();
      return;
    }
    if (res.claimed > 0) {
      const id = Date.now() + Math.random();
      setBursts((prev) => [
        ...prev.slice(-3),
        { id, mainGold: res.mainGold, upgradeGold: res.upgradeGold },
      ]);
      window.setTimeout(() => {
        setBursts((prev) => prev.filter((b) => b.id !== id));
      }, 1250);
    }
  };

  return (
    <div className="relative flex flex-col items-center w-full max-w-[285px]">
      {/* Floating 80/20 +GOLD feedback bursts */}
      <AnimatePresence>
        {bursts.map((burst) => (
          <motion.div
            key={burst.id}
            initial={{ opacity: 0, y: 6, scale: 0.78 }}
            animate={{ opacity: 1, y: -52, scale: 1.06 }}
            exit={{ opacity: 0, y: -76 }}
            transition={{ duration: 1.05, ease: 'easeOut' }}
            className="pointer-events-none absolute -top-5 z-30 flex flex-col items-center whitespace-nowrap"
          >
            <span className="font-display text-sm text-yellow-300 text-outline-gold">
              +{burst.mainGold.toFixed(4)} GOLD (80%)
            </span>
            <span className="font-display text-[11px] text-cyan-200 text-outline-dark">
              +{burst.upgradeGold.toFixed(4)} UPG (20%)
            </span>
          </motion.div>
        ))}
      </AnimatePresence>

      {/* Live Hold Filling Progress Bar + Time-to-Full Countdown */}
      {!disabled && (
        <div className="mb-1.5 w-full rounded-full wood-plank-dark px-2.5 py-1">
          <div className="flex items-center justify-between text-[9px] font-extrabold text-amber-100/90 leading-none mb-1">
            <span className="tabular-nums">
              {unclaimedBooty.toFixed(2)} / {holdCapacity.toLocaleString()} G ({holdPercent}%)
            </span>
            <span className="flex items-center gap-0.5 text-cyan-200 tabular-nums">
              <Clock className="h-2.5 w-2.5" />
              {timeToFullSeconds === 0
                ? t.claim.holdFull
                : timeToFullSeconds !== null
                  ? `Full in ${formatCooldownHMS(timeToFullSeconds)}`
                  : 'No crew'}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-amber-950/80 border border-amber-800/40">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-emerald-400 to-yellow-300 transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(2, holdPercent))}%` }}
            />
          </div>
        </div>
      )}

      {/* Rope-bound wooden oval CTA */}
      <motion.button
        type="button"
        disabled={disabled || unclaimedBooty <= 0}
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.94 }}
        onClick={handlePress}
        className="rope-oval-btn group relative flex items-center gap-2.5 rounded-full px-5 py-2 pr-6 disabled:opacity-65 cursor-pointer"
      >
        <span className="pointer-events-none absolute -left-1.5 top-1/2 h-4 w-2.5 -translate-y-1/2 rounded-full bg-amber-300/90 border border-amber-900 shadow" />
        <span className="pointer-events-none absolute -right-1.5 top-1/2 h-4 w-2.5 -translate-y-1/2 rounded-full bg-amber-300/90 border border-amber-900 shadow" />

        <motion.div
          animate={{ scale: [1, 1.06, 1] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          className="relative -ml-1 flex h-11 w-11 shrink-0 items-center justify-center"
        >
          <div className="pointer-events-none absolute inset-1 rounded-full bg-amber-300/35 blur-md" />
          <img
            src="/assets/chest.webp"
            alt="Treasure Chest"
            className="relative h-11 w-11 object-contain drop-shadow-[0_3px_5px_rgba(0,0,0,0.6)]"
            draggable={false}
          />
        </motion.div>

        <div className="flex flex-col items-start text-left">
          <span className="flex items-center gap-1 font-display text-sm leading-none tracking-wide text-amber-100 text-outline-dark">
            {disabled ? (
              t.claim.harborLocked
            ) : requiresAd ? (
              <>
                <Tv className="h-3.5 w-3.5 text-cyan-300" />
                {t.claim.watchAdClaim}
              </>
            ) : (
              t.claim.claimBooty
            )}
          </span>
          <span className="mt-0.5 font-display text-xs leading-none text-yellow-300 text-outline-gold tabular-nums">
            {disabled ? t.claim.unlockWithGold : `${unclaimedBooty.toFixed(4)} GOLD`}
          </span>
          {!disabled && (
            <span className="mt-0.5 text-[9px] font-extrabold text-amber-100/80 leading-none">
              {requiresAd
                ? '80% Gold / 20% UPG • Ad required'
                : freeClaimsRemaining !== null
                  ? `80/20 Split • ${freeClaimsRemaining}/5 free left`
                  : t.claim.splitHint}
            </span>
          )}
        </div>
      </motion.button>
    </div>
  );
}
