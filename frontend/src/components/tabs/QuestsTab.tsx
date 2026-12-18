import {
  Anchor,
  Check,
  Coins,
  Compass,
  Flame,
  Gift,
  Lock,
  Package,
  Play,
  Send,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { HarborConfig, QuestItem } from '../../types/game';
import {
  BOOST_ELIGIBLE_MAP_IDS,
  DAILY_BONUS_AD_REWARD_GOLD,
  EXTRA_TREASURE_AD_REWARD_GOLD,
  FREE_CREW_AD_CREW,
  MAX_BOOST_ADS_PER_DAY,
  MAX_DAILY_BONUS_ADS_PER_DAY,
  MAX_EXTRA_TREASURE_ADS_PER_DAY,
  MAX_FREE_CREW_ADS_PER_DAY,
  HOLD_FILL_ADS_REQUIRED,
  MAX_HOLD_FILLS_PER_DAY,
  MAX_TOTAL_ADS_PER_DAY,
  MAX_TREASURE_ADS_PER_DAY,
  TREASURE_AD_REWARD_GOLD,
  formatCooldownHMS,
} from '../../utils/economy';
import { AdPlacement } from '../../services/api';
import { CoinDisc, ProgressBar, RewardChip, ScreenHeader, SectionLabel } from '../ui';

interface QuestsTabProps {
  activeHarbor: HarborConfig;
  isCurrentHarborUnlocked: boolean;
  quests: QuestItem[];
  dailyStreak: number;
  dailyStreakClaimedToday: boolean;
  dailyAdCount: number;
  dailyTreasureAdCount: number;
  dailyBoostAdCount: number;
  dailyBonusAdCount: number;
  dailyFreeCrewAdCount: number;
  dailyHoldFillAdCount: number;
  holdFillProgress: number;
  holdFillCooldownSeconds: number;
  dailyExtraTreasureAdCount: number;
  freeCrewCount: number;
  adCooldownSeconds: number;
  isBoostActiveOnActiveMap: boolean;
  boostRemainingSeconds: number;
  onClaimQuest: (questId: string) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
  onClaimDailyStreak: () => Promise<boolean> | boolean;
  onWatchAd: (
    placement: AdPlacement,
    mapId?: number
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
}

const ICONS = {
  anchor: Anchor,
  coins: Coins,
  compass: Compass,
  users: Users,
  wallet: Wallet,
};

function formatQuestProgress(quest: QuestItem): string {
  const progress = Math.min(quest.progress, quest.target);
  if (quest.unit === 'usd') {
    return `$${progress.toFixed(2)} / $${quest.target}`;
  }
  return `${progress.toLocaleString('en-US')} / ${quest.target.toLocaleString('en-US')}`;
}

export function QuestsTab({
  activeHarbor,
  isCurrentHarborUnlocked,
  quests,
  dailyStreak,
  dailyStreakClaimedToday,
  dailyAdCount,
  dailyTreasureAdCount,
  dailyBoostAdCount,
  dailyBonusAdCount,
  dailyFreeCrewAdCount,
  dailyHoldFillAdCount,
  holdFillProgress,
  holdFillCooldownSeconds,
  dailyExtraTreasureAdCount,
  freeCrewCount,
  adCooldownSeconds,
  isBoostActiveOnActiveMap,
  boostRemainingSeconds,
  onClaimQuest,
  onClaimDailyStreak,
  onWatchAd,
}: QuestsTabProps) {
  const [adFeedback, setAdFeedback] = useState<{ text: string; isError?: boolean } | null>(null);
  const [questFeedback, setQuestFeedback] = useState<{ text: string; isError?: boolean } | null>(null);

  const handleClaimQuest = async (quest: QuestItem) => {
    const res = await onClaimQuest(quest.id);
    if (res.ok) {
      if (quest.rewardType === 'crew') {
        setQuestFeedback({
          text: `+${quest.rewardGold} crew joined ${activeHarbor.name} for 90 days!`,
        });
        window.setTimeout(() => setQuestFeedback(null), 4000);
      }
    } else if (res.error) {
      setQuestFeedback({ text: res.error, isError: true });
      window.setTimeout(() => setQuestFeedback(null), 6000);
    }
  };
  const boostEligible = BOOST_ELIGIBLE_MAP_IDS.includes(activeHarbor.id) && isCurrentHarborUnlocked;
  const maxAdsReached = dailyAdCount >= MAX_TOTAL_ADS_PER_DAY;
  const onCooldown = adCooldownSeconds > 0;

  const handleWatch = async (placement: AdPlacement) => {
    const res = await onWatchAd(placement, activeHarbor.id);
    if (res.ok) {
      const messages: Partial<Record<AdPlacement, string>> = {
        treasure: `+${TREASURE_AD_REWARD_GOLD} Upgrade Gold credited!`,
        extra_treasure: `+${EXTRA_TREASURE_AD_REWARD_GOLD} Upgrade Gold credited!`,
        daily_bonus: `+${DAILY_BONUS_AD_REWARD_GOLD.toLocaleString('en-US')} Upgrade Gold credited!`,
        boost: `2x Mining Boost active on ${activeHarbor.name} for 1h!`,
        free_crew: `+${FREE_CREW_AD_CREW} free crew on ${activeHarbor.name} for 1h!`,
        hold_fill:
          holdFillProgress + 1 >= HOLD_FILL_ADS_REQUIRED
            ? `Hold filled on ${activeHarbor.name} — claim your Gold!`
            : `Hold Fill progress ${holdFillProgress + 1}/${HOLD_FILL_ADS_REQUIRED} — keep watching!`,
      };
      setAdFeedback({ text: messages[placement] ?? 'Reward credited!' });
    } else {
      setAdFeedback({ text: res.error ?? 'Ad unavailable', isError: true });
    }
    window.setTimeout(() => setAdFeedback(null), 2600);
  };

  const sortQuests = (list: QuestItem[]) =>
    [...list].sort((a, b) => {
      const aReady = !a.claimed && a.progress >= a.target ? 0 : a.claimed ? 2 : 1;
      const bReady = !b.claimed && b.progress >= b.target ? 0 : b.claimed ? 2 : 1;
      return aReady - bReady;
    });
  const milestoneQuests = sortQuests(quests.filter((q) => q.category !== 'wallet'));
  const walletQuests = sortQuests(quests.filter((q) => q.category === 'wallet'));

  // 7-day streak strip: today's circle is the current streak day (wraps weekly).
  const streakBonus = Math.min(100, dailyStreak * 15 + 10);
  const todayIndex = dailyStreakClaimedToday
    ? (Math.max(1, dailyStreak) - 1) % 7
    : Math.max(0, dailyStreak) % 7;

  return (
    <div className="space-y-3 px-2.5 pb-3 pt-2">
      <ScreenHeader title="QUESTS & REWARDS" goldWord="& REWARDS" subtitle="Finish quests, keep your streak, earn bonus Gold every day." />

      {/* Daily Streak */}
      <div className="pf-panel rounded-3xl p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 font-display text-[13px] tracking-wide text-white">
            <Flame className="h-4 w-4 text-orange-400" />
            DAILY STREAK
          </p>
          <span className="flex items-center gap-1 rounded-full border border-orange-400/50 bg-orange-500/15 px-2 py-0.5 text-[10px] font-black text-orange-200">
            <Flame className="h-3 w-3" />
            {dailyStreak} Day Streak!
          </span>
        </div>

        <div className="mt-3 flex items-start justify-between px-0.5">
          {Array.from({ length: 7 }, (_, i) => {
            const isToday = i === todayIndex;
            const isDone = i < todayIndex || (isToday && dailyStreakClaimedToday);
            return (
              <div key={i} className="flex flex-col items-center gap-1">
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-full border-2 ${
                    isDone
                      ? 'border-amber-400 bg-gradient-to-b from-amber-300 to-amber-500 text-emerald-800 shadow-[0_0_10px_rgba(245,185,33,0.45)]'
                      : isToday
                        ? 'border-amber-300 bg-gradient-to-b from-amber-200 to-amber-400 text-amber-900 shadow-[0_0_16px_rgba(245,185,33,0.85)]'
                        : 'border-sky-200/25 bg-[#0a2547] text-sky-200/60'
                  }`}
                >
                  {isDone ? (
                    <Check className="h-5 w-5" strokeWidth={3.2} />
                  ) : isToday ? (
                    <CoinDisc className="h-6 w-6" />
                  ) : (
                    <Lock className="h-4 w-4" />
                  )}
                </span>
                <span className={`text-[9px] font-extrabold ${isToday ? 'text-amber-300' : 'text-sky-100/70'}`}>
                  Day {i + 1}
                </span>
                {isToday && (
                  <span className="rounded bg-amber-400 px-1 py-px text-[7px] font-black tracking-wider text-amber-950">
                    TODAY
                  </span>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[11px] font-bold text-sky-100/90">
            <CoinDisc className="h-5 w-5" />
            {dailyStreakClaimedToday
              ? 'Checked in today — come back tomorrow!'
              : `Day ${dailyStreak + 1} streak — claim +${streakBonus} Upgrade Gold`}
          </p>
          <button
            type="button"
            disabled={dailyStreakClaimedToday}
            onClick={onClaimDailyStreak}
            className="btn-gold shrink-0 rounded-2xl px-4 py-2 font-display text-[13px] active:scale-95 transition-transform disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            {dailyStreakClaimedToday ? 'CLAIMED' : 'CLAIM'}
          </button>
        </div>
      </div>

      {questFeedback && (
        <p
          className={`rounded-2xl px-3 py-2 text-center text-[11px] font-extrabold ${
            questFeedback.isError
              ? 'border border-rose-400/50 bg-rose-950/70 text-rose-200'
              : 'border border-emerald-400/50 bg-emerald-950/70 text-emerald-200'
          }`}
        >
          {questFeedback.text}
        </p>
      )}

      {/* Milestone Quests */}
      <div className="space-y-2">{milestoneQuests.map(renderQuest)}</div>

      {/* Wallet Quests */}
      {walletQuests.length > 0 && (
        <>
          <SectionLabel>Wallet Quests</SectionLabel>
          <div className="space-y-2">{walletQuests.map(renderQuest)}</div>
        </>
      )}

      {/* Daily Ad Rewards */}
      <SectionLabel>Daily Ad Rewards</SectionLabel>
      <div className="pf-panel rounded-3xl p-3">
        <div className="flex items-center justify-between text-[10px] font-extrabold text-sky-200">
          <span>
            ADS TODAY ({dailyAdCount}/{MAX_TOTAL_ADS_PER_DAY})
          </span>
          <span>{onCooldown ? `Cooldown ${adCooldownSeconds}s` : '2m cooldown between ads'}</span>
        </div>

        <div className="mt-2.5 grid grid-cols-3 gap-2">
          {renderAdCard({
            title: 'Treasure Ad',
            reward: `+${TREASURE_AD_REWARD_GOLD.toLocaleString('en-US')}`,
            sub: `${dailyTreasureAdCount}/${MAX_TREASURE_ADS_PER_DAY} today`,
            icon: <img src="/assets/chest.webp" alt="" aria-hidden="true" className="h-10 w-10 object-contain" draggable={false} />,
            disabled: maxAdsReached || onCooldown || dailyTreasureAdCount >= MAX_TREASURE_ADS_PER_DAY,
            onClick: () => handleWatch('treasure'),
          })}
          {renderAdCard({
            title: 'Daily Bonus',
            reward: `+${DAILY_BONUS_AD_REWARD_GOLD.toLocaleString('en-US')}`,
            sub: `${dailyBonusAdCount}/${MAX_DAILY_BONUS_ADS_PER_DAY} today`,
            icon: <Gift className="h-9 w-9 text-amber-300" />,
            disabled: maxAdsReached || onCooldown || dailyBonusAdCount >= MAX_DAILY_BONUS_ADS_PER_DAY,
            onClick: () => handleWatch('daily_bonus'),
          })}
          {renderAdCard({
            title: 'Instant Hold Fill',
            reward: `${holdFillProgress} / ${HOLD_FILL_ADS_REQUIRED}`,
            sub:
              dailyHoldFillAdCount >= MAX_HOLD_FILLS_PER_DAY
                ? 'Done for today'
                : holdFillCooldownSeconds > 0
                  ? `Next ad in ${holdFillCooldownSeconds}s`
                  : `Watch ${HOLD_FILL_ADS_REQUIRED} ads to fill your Hold`,
            icon: <Package className="h-9 w-9 text-amber-300" />,
            disabled:
              !isCurrentHarborUnlocked ||
              holdFillCooldownSeconds > 0 ||
              dailyHoldFillAdCount >= MAX_HOLD_FILLS_PER_DAY,
            onClick: () => handleWatch('hold_fill'),
            progress: holdFillProgress / HOLD_FILL_ADS_REQUIRED,
          })}
        </div>

        <div className="mt-2 grid grid-cols-3 gap-2">
          {renderAdCard({
            title: '2X Boost',
            reward: isBoostActiveOnActiveMap ? formatCooldownHMS(boostRemainingSeconds) : '1 hour',
            sub: `${dailyBoostAdCount}/${MAX_BOOST_ADS_PER_DAY} • Maps 1 & 2`,
            icon: <Zap className="h-9 w-9 text-amber-300" />,
            disabled: !boostEligible || maxAdsReached || onCooldown || dailyBoostAdCount >= MAX_BOOST_ADS_PER_DAY,
            onClick: () => handleWatch('boost'),
          })}
          {renderAdCard({
            title: 'Free Crew',
            reward: `+${FREE_CREW_AD_CREW} crew`,
            sub: freeCrewCount > 0 ? `+${freeCrewCount} active now` : `${dailyFreeCrewAdCount}/${MAX_FREE_CREW_ADS_PER_DAY} • 1h`,
            icon: <Users className="h-9 w-9 text-sky-300" />,
            disabled:
              !isCurrentHarborUnlocked ||
              maxAdsReached ||
              onCooldown ||
              dailyFreeCrewAdCount >= MAX_FREE_CREW_ADS_PER_DAY,
            onClick: () => handleWatch('free_crew'),
          })}
          {renderAdCard({
            title: 'Extra Treasure',
            reward: `+${EXTRA_TREASURE_AD_REWARD_GOLD.toLocaleString('en-US')}`,
            sub:
              dailyTreasureAdCount < MAX_TREASURE_ADS_PER_DAY
                ? `After ${MAX_TREASURE_ADS_PER_DAY} Treasure Ads`
                : `${dailyExtraTreasureAdCount}/${MAX_EXTRA_TREASURE_ADS_PER_DAY} today`,
            icon: <Coins className="h-9 w-9 text-amber-300" />,
            disabled:
              maxAdsReached ||
              onCooldown ||
              dailyTreasureAdCount < MAX_TREASURE_ADS_PER_DAY ||
              dailyExtraTreasureAdCount >= MAX_EXTRA_TREASURE_ADS_PER_DAY,
            onClick: () => handleWatch('extra_treasure'),
          })}
        </div>

        <p className="mt-2 text-center text-[9px] font-bold text-sky-100/60">
          Instant Hold Fill refreshes daily at midnight (UTC)
        </p>

        {adFeedback && (
          <p
            className={`mt-2 rounded-xl px-2 py-1.5 text-center text-[11px] font-extrabold ${
              adFeedback.isError
                ? 'border border-rose-400/50 bg-rose-950/70 text-rose-200'
                : 'border border-emerald-400/50 bg-emerald-950/70 text-emerald-200'
            }`}
          >
            {adFeedback.text}
          </p>
        )}
      </div>
    </div>
  );

  function renderAdCard(args: {
    title: string;
    reward: string;
    sub: string;
    icon: React.ReactNode;
    disabled: boolean;
    onClick: () => void;
    progress?: number;
  }) {
    return (
      <button
        type="button"
        disabled={args.disabled}
        onClick={args.onClick}
        className="pf-card flex flex-col items-center rounded-3xl px-1.5 py-2.5 text-center active:scale-95 transition-transform disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
      >
        <span className="flex h-11 items-center justify-center">{args.icon}</span>
        <span className="mt-1 font-display text-[11px] leading-tight text-white">{args.title}</span>
        <span className="font-display text-[13px] leading-tight text-amber-300 tabular-nums">{args.reward}</span>
        {args.progress !== undefined && (
          <span className="mt-1.5 w-full px-1">
            <ProgressBar ratio={args.progress} tone="green" className="h-2" />
          </span>
        )}
        <span className="mt-1.5 flex h-8 w-8 items-center justify-center rounded-full border-2 border-amber-400 bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow-[0_0_12px_rgba(245,185,33,0.5)]">
          <Play className="h-4 w-4 translate-x-px" fill="currentColor" />
        </span>
        <span className="mt-1 text-[8px] font-extrabold uppercase tracking-wide text-sky-100/70">
          {args.sub}
        </span>
      </button>
    );
  }

  function renderQuest(quest: QuestItem) {
    const isNameQuest = quest.rewardType === 'crew';
    const Icon = isNameQuest ? Send : ICONS[quest.icon];
    const ratio = Math.min(1, quest.progress / quest.target);
    const isComplete = quest.progress >= quest.target;

    return (
      <div key={quest.id} className="pf-card flex items-center gap-2.5 rounded-3xl p-2.5">
        <span
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border-2 ${
            isNameQuest
              ? 'border-sky-300/60 bg-gradient-to-b from-sky-400 to-sky-600 text-white'
              : 'border-amber-400/50 bg-[#0a2547] text-amber-300'
          }`}
        >
          <Icon className="h-5 w-5" strokeWidth={2.4} />
        </span>

        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-[13px] text-white">{quest.title}</p>
          <p className="text-[10px] font-bold leading-snug text-sky-100/75">{quest.description}</p>
          <div className="mt-1.5">
            <ProgressBar
              ratio={ratio}
              tone={isComplete ? 'green' : 'gold'}
              className="h-3.5"
              label={formatQuestProgress(quest)}
            />
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <RewardChip amount={quest.rewardGold} kind={quest.rewardType} />
          {quest.claimed ? (
            <span className="btn-green flex items-center gap-1 rounded-xl px-3 py-1.5 font-display text-[11px]">
              <Check className="h-3.5 w-3.5" strokeWidth={3.2} />
              CLAIMED
            </span>
          ) : isNameQuest ? (
            <button
              type="button"
              onClick={() => handleClaimQuest(quest)}
              className="btn-blue rounded-xl px-4 py-1.5 font-display text-[11px] active:scale-95 transition-transform cursor-pointer"
            >
              CHECK
            </button>
          ) : isComplete ? (
            <button
              type="button"
              onClick={() => handleClaimQuest(quest)}
              className="btn-green rounded-xl px-4 py-1.5 font-display text-[11px] active:scale-95 transition-transform cursor-pointer"
            >
              CLAIM
            </button>
          ) : (
            <span className="btn-dim rounded-xl px-3 py-1.5 font-display text-[10px]">IN PROGRESS</span>
          )}
        </div>
      </div>
    );
  }
}
