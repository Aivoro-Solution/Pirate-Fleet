import { AlertTriangle, Check, CheckCircle2, Clock, Coins, Copy, Share2, Users } from 'lucide-react';
import { useState } from 'react';
import { shareInviteLink } from '../../services/telegram';
import { CrewMate } from '../../types/game';
import {
  MIN_PARTNER_TRANSFER_GOLD,
  REFERRAL_REQUIRED_CLAIMS_FOR_BONUS,
  REFERRAL_SIGNUP_BONUS_GOLD,
} from '../../utils/economy';

interface CrewTabProps {
  userId: number;
  partnerBalance: number;
  crewMates: CrewMate[];
  onClaimPartnerBonus: () => number;
}

export function CrewTab({
  userId,
  partnerBalance,
  crewMates,
  onClaimPartnerBonus,
}: CrewTabProps) {
  const [copied, setCopied] = useState(false);
  const referralLink = `https://t.me/piratefleetx_bot?startapp=ref_${userId}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(referralLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <div className="space-y-2 max-h-[310px] overflow-y-auto pirate-scroll pr-1">
      {/* Partner Balance 50/50 Transfer Card */}
      <div className="wood-plank flex items-center justify-between gap-2 rounded-xl p-2.5">
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-amber-200/90">
            Partner Balance
          </p>
          <p className="mt-0.5 flex items-center gap-1 font-display text-base text-yellow-300 text-outline-gold tabular-nums">
            <Coins className="h-4 w-4 text-yellow-300" />
            {partnerBalance.toFixed(4)} GOLD
          </p>
        </div>

        <button
          type="button"
          disabled={partnerBalance < MIN_PARTNER_TRANSFER_GOLD}
          onClick={onClaimPartnerBonus}
          className="rounded-lg bg-gradient-to-b from-amber-300 to-amber-500 px-2.5 py-1.5 font-display text-[10px] text-amber-950 shadow active:scale-95 transition-transform disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer text-center leading-tight"
        >
          {partnerBalance < MIN_PARTNER_TRANSFER_GOLD
            ? 'MIN 1 GOLD'
            : 'TRANSFER (50% G / 50% UPG)'}
        </button>
      </div>

      {/* Referral Deep Link (@piratefleetx_bot) */}
      <div className="scroll-badge rounded-xl p-2.5 text-amber-950 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1 font-display text-[11px] text-amber-950">
            <Users className="h-3.5 w-3.5 text-amber-800" />
            +{REFERRAL_SIGNUP_BONUS_GOLD}G (3 CLAIMS) • 10% (60D) • 5% DEP
          </span>
        </div>

        <div className="flex items-center gap-1.5 rounded-lg bg-amber-950/10 px-2 py-1.5 border border-amber-800/30">
          <span className="truncate font-mono text-[10px] font-bold text-amber-950 flex-1">
            {referralLink}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="flex shrink-0 items-center gap-1 rounded-md bg-amber-800 px-2 py-1 text-[10px] font-bold text-amber-50 active:scale-95 cursor-pointer"
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copied ? 'COPIED' : 'COPY'}
          </button>
        </div>

        <button
          type="button"
          onClick={() => shareInviteLink(referralLink)}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-b from-sky-400 to-blue-600 py-1.5 font-display text-xs text-white text-outline-dark shadow active:scale-95 cursor-pointer"
        >
          <Share2 className="h-3.5 w-3.5" />
          INVITE VIA @piratefleetx_bot
        </button>
      </div>

      {/* Crew Roster with Active / Pending (3-claim) / Flagged Status */}
      <div className="space-y-1">
        {crewMates.map((mate) => (
          <div
            key={mate.id}
            className="wood-plank-dark flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px]"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {mate.flagged ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
              ) : mate.bonusUnlocked ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              ) : (
                <Clock className="h-3.5 w-3.5 shrink-0 text-amber-300" />
              )}
              <div className="min-w-0">
                <p className="truncate font-extrabold text-amber-100">{mate.handle}</p>
                <p className="text-[9px] font-bold text-amber-200/75">
                  {mate.flagged
                    ? 'IP Guard Flagged'
                    : mate.bonusUnlocked
                      ? 'Active • 3+ claims verified'
                      : `Pending (${mate.claimsCompleted}/${REFERRAL_REQUIRED_CLAIMS_FOR_BONUS} claims)`}
                </p>
              </div>
            </div>
            <span className="font-display text-yellow-300 tabular-nums shrink-0">
              +{mate.contributedGold.toFixed(2)} G
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
