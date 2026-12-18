import { Music, Plus, Settings, VolumeX } from 'lucide-react';
import { CoinDisc, GemDisc, fmtGold } from './ui';

interface TopHudProps {
  goldBalance: number;
  upgradeGoldBalance: number;
  /** Captain level = harbors unlocked (real progression, 1–6). */
  captainLevel: number;
  isMusicMuted: boolean;
  isMusicPlaying: boolean;
  onToggleMusic: () => void;
  onOpenWallet: () => void;
  onOpenQuests: () => void;
  onOpenSettings: () => void;
}

export function TopHud({
  goldBalance,
  upgradeGoldBalance,
  captainLevel,
  isMusicMuted,
  isMusicPlaying,
  onToggleMusic,
  onOpenWallet,
  onOpenQuests,
  onOpenSettings,
}: TopHudProps) {
  return (
    <header className="relative z-30 px-2.5 pt-2">
      <div className="flex items-center gap-1.5">
        {/* Captain avatar + level */}
        <button
          type="button"
          aria-label="Open captain profile"
          onClick={onOpenSettings}
          className="relative shrink-0 cursor-pointer active:scale-95 transition-transform"
        >
          <span className="block h-11 w-11 overflow-hidden rounded-full border-2 border-amber-400 shadow-[0_3px_10px_rgba(0,0,0,0.55),inset_0_0_0_2px_rgba(0,0,0,0.35)]">
            <img
              src="/assets/pirate-fleet-icon-512.png"
              alt="Captain"
              className="h-full w-full object-cover"
              draggable={false}
            />
          </span>
          <span className="absolute -bottom-1 -right-1 rounded-md border border-amber-500 bg-[#0a2547] px-1 py-px font-display text-[9px] leading-none text-amber-300 shadow">
            Lv {captainLevel}
          </span>
        </button>

        {/* Gold pill */}
        <div className="pf-pill flex min-w-0 flex-1 items-center gap-1.5 rounded-full py-1 pl-1.5 pr-1">
          <CoinDisc className="h-6 w-6" />
          <span className="min-w-0 flex-1 truncate font-display text-[13px] text-white tabular-nums">
            {fmtGold(goldBalance)}
          </span>
          <button
            type="button"
            aria-label="Get more Gold"
            onClick={onOpenWallet}
            className="btn-green flex h-6 w-6 shrink-0 items-center justify-center rounded-full cursor-pointer active:scale-90 transition-transform"
          >
            <Plus className="h-4 w-4" strokeWidth={3.2} />
          </button>
        </div>

        {/* Upgrade Gold pill */}
        <div
          className="pf-pill flex min-w-0 flex-1 items-center gap-1.5 rounded-full py-1 pl-1.5 pr-1"
          title="Upgrade Gold — for crew, hold upgrades and harbor unlocks"
        >
          <GemDisc className="h-6 w-6" />
          <span className="min-w-0 flex-1 truncate font-display text-[13px] text-white tabular-nums">
            {fmtGold(upgradeGoldBalance)}
          </span>
          <button
            type="button"
            aria-label="Earn Upgrade Gold"
            onClick={onOpenQuests}
            className="btn-green flex h-6 w-6 shrink-0 items-center justify-center rounded-full cursor-pointer active:scale-90 transition-transform"
          >
            <Plus className="h-4 w-4" strokeWidth={3.2} />
          </button>
        </div>

        {/* Music + settings */}
        <button
          type="button"
          aria-label={isMusicMuted ? 'Unmute background music' : 'Mute background music'}
          onClick={onToggleMusic}
          className="pf-pill flex h-9 w-9 shrink-0 items-center justify-center rounded-full cursor-pointer active:scale-95 transition-transform"
        >
          {isMusicMuted ? (
            <VolumeX className="h-4 w-4 text-rose-300" strokeWidth={2.5} />
          ) : (
            <Music
              className={`h-4 w-4 ${isMusicPlaying ? 'text-amber-300 animate-pulse' : 'text-sky-100'}`}
              strokeWidth={2.5}
            />
          )}
        </button>
        <button
          type="button"
          aria-label="Open settings and captain menu"
          onClick={onOpenSettings}
          className="pf-pill flex h-9 w-9 shrink-0 items-center justify-center rounded-full cursor-pointer active:scale-95 transition-transform"
        >
          <Settings className="h-4.5 w-4.5 text-sky-100" strokeWidth={2.4} />
        </button>
      </div>
    </header>
  );
}
