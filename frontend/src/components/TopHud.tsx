import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Coins,
  Lock,
  Music,
  RotateCcw,
  ScrollText,
  TrendingUp,
  Users,
  VolumeX,
} from 'lucide-react';
import { HarborConfig } from '../types/game';
import { TranslationBundle } from '../utils/i18n';

interface TopHudProps {
  harbor: HarborConfig;
  goldBalance: number;
  upgradeGoldBalance: number;
  usdtEquivalent: number;
  totalHourlyGoldRate: number;
  crewCount: number;
  maxCrew: number;
  holdCapacity: number;
  isMusicMuted: boolean;
  isMusicPlaying: boolean;
  t: TranslationBundle;
  onToggleMusic: () => void;
  onResetGame: () => void;
}

function formatGoldShort(val: number): string {
  return val.toLocaleString(undefined, {
    minimumFractionDigits: val >= 1000 ? 0 : 2,
    maximumFractionDigits: val >= 1000 ? 0 : 2,
  });
}

export function TopHud({
  harbor,
  goldBalance,
  upgradeGoldBalance,
  usdtEquivalent,
  totalHourlyGoldRate,
  crewCount,
  maxCrew,
  holdCapacity,
  isMusicMuted,
  isMusicPlaying,
  t,
  onToggleMusic,
  onResetGame,
}: TopHudProps) {
  const [confirmReset, setConfirmReset] = useState(false);
  const confirmTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
    },
    []
  );

  const handleRestartClick = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
      confirmTimer.current = window.setTimeout(() => setConfirmReset(false), 3000);
      return;
    }
    if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
    setConfirmReset(false);
    onResetGame();
  };
  return (
    <header className="pointer-events-none relative z-20 flex flex-col px-3 pt-2 gap-1.5">
      {/* Row 1: Hanging Harbor Plank (Left) + Main Gold / USDT & Music Toggle (Top-Right) */}
      <div className="flex items-center justify-between gap-1.5">
        <motion.div
          animate={{ rotate: [-0.8, 0.8, -0.8] }}
          transition={{ duration: 5.5, repeat: Infinity, ease: 'easeInOut' }}
          className="relative origin-top pt-2"
        >
          <div className="absolute top-0 left-4 h-3 w-1 bg-gradient-to-b from-amber-700 to-amber-500 rounded-full shadow-sm" />
          <div className="absolute top-0 right-4 h-3 w-1 bg-gradient-to-b from-amber-700 to-amber-500 rounded-full shadow-sm" />

          <div className="wood-plank relative rounded-xl px-2.5 py-1.5">
            <span className="absolute top-1 left-1 h-1.5 w-1.5 rounded-full bg-amber-300/80 shadow-inner" />
            <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-amber-300/80 shadow-inner" />
            <span className="absolute bottom-1 left-1 h-1.5 w-1.5 rounded-full bg-amber-300/80 shadow-inner" />
            <span className="absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full bg-amber-300/80 shadow-inner" />

            <p className="font-display text-[12px] leading-tight tracking-wide text-amber-100 text-outline-dark whitespace-nowrap">
              {harbor.name} ({harbor.level}/{harbor.totalLevels})
            </p>
          </div>
        </motion.div>

        <div className="pointer-events-auto flex items-center gap-1.5 pt-1.5">
          <div className="wood-plank flex items-center gap-1.5 rounded-full px-2.5 py-1">
            <span className="flex h-4.5 w-4.5 items-center justify-center rounded-full bg-gradient-to-b from-yellow-300 to-amber-500 border border-amber-800 shadow-inner">
              <Coins className="h-2.5 w-2.5 text-amber-950" strokeWidth={2.6} />
            </span>
            <span className="font-display text-[11px] text-yellow-200 text-outline-dark tabular-nums whitespace-nowrap">
              {formatGoldShort(goldBalance)} G
            </span>
            <span className="text-[9px] font-extrabold text-emerald-300 tabular-nums whitespace-nowrap">
              (${usdtEquivalent.toFixed(2)})
            </span>
          </div>

          <button
            type="button"
            aria-label={isMusicMuted ? 'Unmute background music' : 'Mute background music'}
            onClick={onToggleMusic}
            className="wood-plank flex items-center gap-1 rounded-full px-2 py-1 active:scale-95 transition-transform cursor-pointer"
          >
            {isMusicMuted ? (
              <VolumeX className="h-3.5 w-3.5 text-rose-300" strokeWidth={2.5} />
            ) : (
              <Music
                className={`h-3.5 w-3.5 ${
                  isMusicPlaying ? 'text-yellow-300 animate-pulse' : 'text-amber-100'
                }`}
                strokeWidth={2.5}
              />
            )}
            <span className="font-display text-[10px] tracking-wide text-amber-100 text-outline-dark">
              {isMusicMuted ? 'OFF' : 'ON'}
            </span>
          </button>
        </div>
      </div>

      {/* Row 2: Crew + Locked Upgrade Gold (Left) & Enlarged Hold Scroll (Right) */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <div className="wood-plank-dark flex items-center gap-1 rounded-xl px-2.5 py-1.5">
            <Users className="h-3.5 w-3.5 text-sky-300" strokeWidth={2.5} />
            <span className="font-display text-[12px] text-amber-50 text-outline-dark tabular-nums whitespace-nowrap">
              {t.hud.crew}: {crewCount}/{maxCrew}
            </span>
          </div>

          <div
            title="Locked Upgrade Gold (unlocks, crew & hold upgrades only)"
            className="wood-plank-dark flex items-center gap-1 rounded-xl px-2 py-1.5 border border-cyan-400/40"
          >
            <Lock className="h-3 w-3 text-cyan-300" strokeWidth={2.5} />
            <span className="font-display text-[11px] text-cyan-200 text-outline-dark tabular-nums whitespace-nowrap">
              {t.hud.upg}: {formatGoldShort(upgradeGoldBalance)}
            </span>
          </div>
        </div>

        <div className="scroll-badge relative flex items-center gap-1.5 rounded-xl px-3.5 py-1.5">
          <span className="absolute -left-1.5 top-0.5 bottom-0.5 w-2 rounded-full bg-gradient-to-b from-amber-700 to-amber-900 border border-amber-950 shadow-sm" />
          <span className="absolute -right-1.5 top-0.5 bottom-0.5 w-2 rounded-full bg-gradient-to-b from-amber-700 to-amber-900 border border-amber-950 shadow-sm" />

          <ScrollText className="h-4 w-4 text-amber-900" strokeWidth={2.6} />
          <span className="font-display text-[13px] text-amber-950 tabular-nums whitespace-nowrap">
            {t.hud.hold}: {holdCapacity.toLocaleString()}
          </span>
        </div>
      </div>

      {/* Row 3: Restart (Left, two-step confirm) & Total Hourly Gold Rate (Right) */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label={confirmReset ? 'Confirm restart game' : 'Restart game'}
          onClick={handleRestartClick}
          className={`pointer-events-auto flex items-center gap-1 rounded-full px-2.5 py-0.5 active:scale-95 transition-transform cursor-pointer ${
            confirmReset
              ? 'border border-rose-300/70 bg-rose-950/80 shadow'
              : 'wood-plank-dark'
          }`}
        >
          <RotateCcw
            className={`h-3 w-3 ${confirmReset ? 'text-rose-200' : 'text-amber-200'}`}
            strokeWidth={2.5}
          />
          <span
            className={`font-display text-[10px] tracking-wide text-outline-dark whitespace-nowrap ${
              confirmReset ? 'text-rose-100' : 'text-amber-100'
            }`}
          >
            {confirmReset ? t.hud.confirm : t.hud.restart}
          </span>
        </button>

        <div className="wood-plank-dark flex items-center gap-1 rounded-full px-2.5 py-0.5">
          <TrendingUp className="h-3 w-3 text-emerald-300" strokeWidth={2.5} />
          <span className="font-display text-[10px] text-emerald-200 text-outline-dark tabular-nums whitespace-nowrap">
            +{totalHourlyGoldRate.toFixed(2)} G/hr
          </span>
        </div>
      </div>
    </header>
  );
}
