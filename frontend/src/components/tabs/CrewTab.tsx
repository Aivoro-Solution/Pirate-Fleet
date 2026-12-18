import { AlertTriangle, Check, CheckCircle2, Clock, Copy, Share2, Users } from 'lucide-react';
import { useState } from 'react';
import { shareInviteLink } from '../../services/telegram';
import { CrewMate } from '../../types/game';
import {
  MIN_PARTNER_TRANSFER_GOLD,
  REFERRAL_REQUIRED_CLAIMS_FOR_BONUS,
  REFERRAL_SIGNUP_BONUS_GOLD,
} from '../../utils/economy';
import { CoinDisc, ScreenHeader, SectionLabel } from '../ui';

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
  const referralLink = `https://t.me/piratefleetx_bot?start=ref_${userId}`;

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

  const activeCount = crewMates.filter((m) => m.bonusUnlocked && !m.flagged).length;

  return (
    <div className="space-y-3 px-2.5 pb-3 pt-2">
      <ScreenHeader
        title="CREW & REFERRALS"
        goldWord="& REFERRALS"
        subtitle="Invite friends, grow your fleet, earn together."
      />

      {/* Partner Balance */}
      <div className="pf-panel rounded-3xl p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-widest text-amber-200/90">
              Partner Balance
            </p>
            <p className="mt-1 flex items-center gap-1.5 font-display text-[22px] leading-none text-white tabular-nums">
              <CoinDisc className="h-6 w-6" />
              {partnerBalance.toFixed(4)} GOLD
            </p>
          </div>
          <button
            type="button"
            disabled={partnerBalance < MIN_PARTNER_TRANSFER_GOLD}
            onClick={onClaimPartnerBonus}
            className="btn-gold shrink-0 rounded-2xl px-3 py-2.5 text-center font-display text-[11px] leading-tight active:scale-95 transition-transform disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            {partnerBalance < MIN_PARTNER_TRANSFER_GOLD
              ? 'MIN 1 GOLD'
              : 'TRANSFER (50% G / 50% UPG)'}
          </button>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-1.5 text-center">
          <div className="pf-inset rounded-2xl px-1 py-2">
            <p className="font-display text-[13px] text-amber-300">+{REFERRAL_SIGNUP_BONUS_GOLD} G</p>
            <p className="text-[8px] font-extrabold uppercase tracking-wide text-sky-200/75">
              Friend's 3 claims
            </p>
          </div>
          <div className="pf-inset rounded-2xl px-1 py-2">
            <p className="font-display text-[13px] text-amber-300">10%</p>
            <p className="text-[8px] font-extrabold uppercase tracking-wide text-sky-200/75">
              Claims • 60 days
            </p>
          </div>
          <div className="pf-inset rounded-2xl px-1 py-2">
            <p className="font-display text-[13px] text-amber-300">5%</p>
            <p className="text-[8px] font-extrabold uppercase tracking-wide text-sky-200/75">
              Deposits
            </p>
          </div>
        </div>
      </div>

      {/* Referral link */}
      <div className="pf-card rounded-3xl p-3.5">
        <p className="flex items-center gap-1.5 font-display text-[13px] text-white">
          <Users className="h-4 w-4 text-sky-300" />
          YOUR INVITE LINK
        </p>
        <div className="pf-inset mt-2 flex items-center gap-1.5 rounded-2xl px-2.5 py-2">
          <span className="min-w-0 flex-1 truncate font-mono text-[10px] font-bold text-sky-100">
            {referralLink}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="btn-gold flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-[10px] font-extrabold active:scale-95 cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'COPIED' : 'COPY'}
          </button>
        </div>
        <button
          type="button"
          onClick={() => shareInviteLink(referralLink)}
          className="btn-blue mt-2.5 flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-2xl font-display text-[14px] active:scale-[0.98] cursor-pointer"
        >
          <Share2 className="h-4.5 w-4.5" />
          INVITE VIA @piratefleetx_bot
        </button>
        <p className="mt-2 text-center text-[10px] font-bold text-sky-100/75">
          Referral bonus unlocks after your friend completes {REFERRAL_REQUIRED_CLAIMS_FOR_BONUS}{' '}
          claims.
        </p>
      </div>

      {/* Crew roster */}
      <SectionLabel>
        Your Crew Mates ({crewMates.length}){activeCount > 0 ? ` • ${activeCount} active` : ''}
      </SectionLabel>
      <div className="space-y-2">
        {crewMates.length === 0 && (
          <div className="pf-card rounded-3xl px-4 py-5 text-center">
            <Users className="mx-auto h-8 w-8 text-sky-300/70" />
            <p className="mt-2 font-display text-[13px] text-white">No crew mates yet</p>
            <p className="mt-1 text-[11px] font-bold text-sky-100/75">
              Share your invite link — your first friend earns you +{REFERRAL_SIGNUP_BONUS_GOLD}{' '}
              Gold after 3 claims.
            </p>
          </div>
        )}
        {crewMates.map((mate) => (
          <div key={mate.id} className="pf-card flex items-center justify-between gap-2 rounded-3xl px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 ${
                  mate.flagged
                    ? 'border-rose-400/60 bg-rose-500/15 text-rose-300'
                    : mate.bonusUnlocked
                      ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300'
                      : 'border-amber-400/60 bg-amber-400/15 text-amber-300'
                }`}
              >
                {mate.flagged ? (
                  <AlertTriangle className="h-5 w-5" />
                ) : mate.bonusUnlocked ? (
                  <CheckCircle2 className="h-5 w-5" />
                ) : (
                  <Clock className="h-5 w-5" />
                )}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[12px] font-extrabold text-white">{mate.handle}</p>
                <p className="text-[10px] font-bold text-sky-200/75">
                  {mate.flagged
                    ? 'IP Guard Flagged'
                    : mate.bonusUnlocked
                      ? 'Active • 3+ claims verified'
                      : `Pending (${mate.claimsCompleted}/${REFERRAL_REQUIRED_CLAIMS_FOR_BONUS} claims)`}
                </p>
              </div>
            </div>
            <span className="flex shrink-0 items-center gap-1 font-display text-[13px] text-amber-300 tabular-nums">
              <CoinDisc className="h-4 w-4" />+{mate.contributedGold.toFixed(2)} G
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
