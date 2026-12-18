import { AnimatePresence, motion } from 'framer-motion';
import { Tv } from 'lucide-react';
import { useState } from 'react';
import { TranslationBundle } from '../utils/i18n';
import { CoinDisc } from './ui';

interface ClaimBootyButtonProps {
  unclaimedBooty: number;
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
    <div className="relative w-full">
      {/* Floating 80/20 +GOLD feedback bursts */}
      <AnimatePresence>
        {bursts.map((burst) => (
          <motion.div
            key={burst.id}
            initial={{ opacity: 0, y: 6, scale: 0.78 }}
            animate={{ opacity: 1, y: -56, scale: 1.06 }}
            exit={{ opacity: 0, y: -82 }}
            transition={{ duration: 1.05, ease: 'easeOut' }}
            className="pointer-events-none absolute -top-6 left-1/2 z-30 flex -translate-x-1/2 flex-col items-center whitespace-nowrap"
          >
            <span className="font-display text-base text-yellow-300 text-outline-gold">
              +{burst.mainGold.toFixed(4)} GOLD (80%)
            </span>
            <span className="font-display text-xs text-cyan-200 text-outline-dark">
              +{burst.upgradeGold.toFixed(4)} UPG (20%)
            </span>
          </motion.div>
        ))}
      </AnimatePresence>

      <motion.button
        type="button"
        disabled={disabled || unclaimedBooty <= 0}
        whileHover={{ scale: 1.015 }}
        whileTap={{ scale: 0.96 }}
        onClick={handlePress}
        className="btn-gold relative flex w-full items-center justify-center gap-3 rounded-[26px] px-5 py-3 disabled:opacity-60 cursor-pointer"
      >
        <motion.span
          animate={{ scale: [1, 1.07, 1], rotate: [-2, 2, -2] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
          className="relative shrink-0"
        >
          <img
            src="/assets/chest.webp"
            alt=""
            aria-hidden="true"
            className="h-12 w-12 object-contain drop-shadow-[0_4px_6px_rgba(0,0,0,0.5)]"
            draggable={false}
          />
        </motion.span>

        <span className="flex flex-col items-center">
          <span className="flex items-center gap-1.5 font-display text-[22px] leading-none tracking-wide">
            {disabled ? (
              t.claim.harborLocked
            ) : requiresAd ? (
              <>
                <Tv className="h-5 w-5" />
                {t.claim.watchAdClaim}
              </>
            ) : (
              t.claim.claimBooty
            )}
          </span>
          <span className="mt-1 flex items-center gap-1.5 font-display text-[15px] leading-none tabular-nums">
            {disabled ? (
              t.claim.unlockWithGold
            ) : (
              <>
                <CoinDisc className="h-5 w-5" />+{unclaimedBooty.toFixed(2)}
              </>
            )}
          </span>
          {!disabled && (
            <span className="mt-1 text-[9px] font-extrabold uppercase tracking-wide opacity-75">
              {requiresAd
                ? '80% Gold / 20% UPG • Ad required'
                : freeClaimsRemaining !== null
                  ? `80/20 Split • ${freeClaimsRemaining}/5 free left`
                  : t.claim.splitHint}
            </span>
          )}
        </span>

        <span className="w-12 shrink-0" aria-hidden="true" />
      </motion.button>
    </div>
  );
}
