import { Coins, Gem } from 'lucide-react';
import { ReactNode } from 'react';

/** Shared navy/gold UI pieces for the redesigned Pirate Fleet screens. */

/**
 * HUD balance format: whole Gold with en-US thousands separators, no decimals,
 * so the full value always fits the top pills. Exact decimals live in Wallet.
 */
export function fmtGold(val: number): string {
  return Math.floor(val).toLocaleString('en-US');
}

export function fmtInt(val: number): string {
  return Math.floor(val).toLocaleString('en-US');
}

export function CoinDisc({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <span
      className={`coin-disc flex shrink-0 items-center justify-center rounded-full ${className}`}
      aria-hidden="true"
    >
      <Coins className="h-[62%] w-[62%]" strokeWidth={2.8} />
    </span>
  );
}

export function GemDisc({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <span
      className={`gem-disc flex shrink-0 items-center justify-center rounded-full ${className}`}
      aria-hidden="true"
    >
      <Gem className="h-[62%] w-[62%]" strokeWidth={2.8} />
    </span>
  );
}

/** Screen header in the sample style: big chunky title over a navy band. */
export function ScreenHeader({
  title,
  goldWord,
  subtitle,
}: {
  title: string;
  goldWord?: string;
  subtitle?: string;
}) {
  const parts = goldWord ? title.split(goldWord) : [title];
  return (
    <div className="relative overflow-hidden rounded-2xl pf-panel px-4 py-3">
      <img
        src="/art/scene-main.webp"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[50%_18%] opacity-35"
        draggable={false}
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#061831]/85 via-[#061831]/55 to-transparent" />
      <div className="relative">
        <h2 className="screen-title text-[22px] leading-tight uppercase">
          {goldWord ? (
            <>
              {parts[0]}
              <span className="title-gold">{goldWord}</span>
              {parts[1] ?? ''}
            </>
          ) : (
            title
          )}
        </h2>
        {subtitle && (
          <p className="mt-0.5 text-[11px] font-bold text-sky-100/85">{subtitle}</p>
        )}
      </div>
    </div>
  );
}

export function ProgressBar({
  ratio,
  tone = 'gold',
  className = 'h-3.5',
  label,
}: {
  ratio: number;
  tone?: 'gold' | 'green' | 'cyan';
  className?: string;
  label?: string;
}) {
  const fill =
    tone === 'green'
      ? 'pf-progress-fill-green'
      : tone === 'cyan'
        ? 'pf-progress-fill-cyan'
        : 'pf-progress-fill-gold';
  return (
    <div className={`pf-progress relative w-full rounded-full ${className}`}>
      <div
        className={`${fill} h-full rounded-full transition-all duration-500`}
        style={{ width: `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%` }}
      />
      {label && (
        <span className="absolute inset-0 flex items-center justify-center text-[9px] font-black tracking-wide text-white text-outline-dark tabular-nums">
          {label}
        </span>
      )}
    </div>
  );
}

export function RewardChip({
  amount,
  kind,
}: {
  amount: number;
  kind: 'gold' | 'upgrade_gold' | 'crew';
}) {
  return (
    <span className="pf-inset flex shrink-0 items-center gap-1.5 rounded-xl px-2 py-1">
      {kind === 'upgrade_gold' ? <GemDisc className="h-4 w-4" /> : <CoinDisc className="h-4 w-4" />}
      <span className="flex flex-col leading-none">
        <span className="font-display text-[13px] text-white tabular-nums">
          {amount.toLocaleString('en-US')}
        </span>
        <span className="text-[8px] font-extrabold uppercase tracking-wide text-sky-200/80">
          {kind === 'crew' ? 'Free Crew' : kind === 'gold' ? 'Gold' : 'Upgrade Gold'}
        </span>
      </span>
    </span>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 px-1 pt-1 text-[11px] font-black uppercase tracking-[0.14em] text-amber-200/90">
      <span className="h-px flex-1 bg-gradient-to-r from-transparent via-amber-400/50 to-amber-400/50" />
      {children}
      <span className="h-px flex-1 bg-gradient-to-l from-transparent via-amber-400/50 to-amber-400/50" />
    </p>
  );
}
