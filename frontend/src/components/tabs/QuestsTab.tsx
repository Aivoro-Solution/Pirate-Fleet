import { Anchor, CheckCircle2, Coins, Compass, Flame, Gift, Package, Tv, Users, Wallet, Zap } from 'lucide-react';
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
    return `$${progress.toFixed(2)}/$${quest.target}`;
  }
  return `${progress}/${quest.target}`;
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
        daily_bonus: `+${DAILY_BONUS_AD_REWARD_GOLD.toLocaleString()} Upgrade Gold credited!`,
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

  return (
    <div className="space-y-2 max-h-[310px] overflow-y-auto pirate-scroll pr-1">
      {/* Daily Streak Card */}
      <div className="wood-plank flex items-center justify-between gap-2 rounded-xl p-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-950/60 text-orange-300">
            <Flame className="h-4.5 w-4.5" />
          </div>
          <div>
            <p className="font-display text-xs text-amber-100 text-outline-dark">
              DAILY STREAK • DAY {dailyStreak}
            </p>
            <p className="text-[10px] font-bold text-amber-200/85">
              Bonus +{Math.min(100, dailyStreak * 15 + 10)} Upgrade Gold
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={dailyStreakClaimedToday}
          onClick={onClaimDailyStreak}
          className="rounded-lg bg-gradient-to-b from-amber-300 to-amber-500 px-2.5 py-1.5 font-display text-[11px] text-amber-950 shadow active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
        >
          {dailyStreakClaimedToday ? 'CLAIMED' : 'CHECK IN'}
        </button>
      </div>

      {/* Daily Treasure & 2x Speed Booster */}
      <div className="wood-plank-dark rounded-xl p-2.5 space-y-2">
        <div className="flex items-center justify-between text-[10px] font-extrabold text-cyan-200">
          <span className="flex items-center gap-1">
            <Tv className="h-3.5 w-3.5" />
            DAILY AD REWARDS ({dailyAdCount}/{MAX_TOTAL_ADS_PER_DAY} TODAY)
          </span>
          <span>{onCooldown ? `Cooldown ${adCooldownSeconds}s` : '2m cooldown'}</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {/* Treasure Ad */}
          <button
            type="button"
            disabled={
              maxAdsReached ||
              onCooldown ||
              dailyTreasureAdCount >= MAX_TREASURE_ADS_PER_DAY
            }
            onClick={() => handleWatch('treasure')}
            className="scroll-badge flex flex-col items-start rounded-lg p-2 text-left text-amber-950 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span className="font-display text-[11px] text-amber-950">
              TREASURE AD ({dailyTreasureAdCount}/{MAX_TREASURE_ADS_PER_DAY})
            </span>
            <span className="mt-0.5 text-[10px] font-extrabold text-emerald-800">
              +{TREASURE_AD_REWARD_GOLD} Upgrade Gold
            </span>
          </button>

          {/* 2x Speed Boost Ad (Maps 1 & 2 only) */}
          <button
            type="button"
            disabled={
              !boostEligible ||
              maxAdsReached ||
              onCooldown ||
              dailyBoostAdCount >= MAX_BOOST_ADS_PER_DAY
            }
            onClick={() => handleWatch('boost')}
            className="scroll-badge flex flex-col items-start rounded-lg p-2 text-left text-amber-950 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span className="flex items-center gap-1 font-display text-[11px] text-amber-950">
              <Zap className="h-3 w-3 text-amber-700" />
              2X BOOST ({dailyBoostAdCount}/{MAX_BOOST_ADS_PER_DAY})
            </span>
            <span className="mt-0.5 text-[10px] font-extrabold text-amber-900">
              {isBoostActiveOnActiveMap
                ? `Active ${formatCooldownHMS(boostRemainingSeconds)}`
                : BOOST_ELIGIBLE_MAP_IDS.includes(activeHarbor.id)
                  ? '1h • Maps 1 & 2'
                  : 'Maps 1 & 2 only'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {/* Daily Bonus Ad */}
          <button
            type="button"
            disabled={maxAdsReached || onCooldown || dailyBonusAdCount >= MAX_DAILY_BONUS_ADS_PER_DAY}
            onClick={() => handleWatch('daily_bonus')}
            className="scroll-badge flex flex-col items-start rounded-lg p-2 text-left text-amber-950 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span className="flex items-center gap-1 font-display text-[11px] text-amber-950">
              <Gift className="h-3 w-3 text-amber-700" />
              DAILY BONUS ({dailyBonusAdCount}/{MAX_DAILY_BONUS_ADS_PER_DAY})
            </span>
            <span className="mt-0.5 text-[10px] font-extrabold text-emerald-800">
              +{DAILY_BONUS_AD_REWARD_GOLD.toLocaleString()} Upgrade Gold
            </span>
          </button>

          {/* Extra Treasure Ad (after 5 Treasure Ads) */}
          <button
            type="button"
            disabled={
              maxAdsReached ||
              onCooldown ||
              dailyTreasureAdCount < MAX_TREASURE_ADS_PER_DAY ||
              dailyExtraTreasureAdCount >= MAX_EXTRA_TREASURE_ADS_PER_DAY
            }
            onClick={() => handleWatch('extra_treasure')}
            className="scroll-badge flex flex-col items-start rounded-lg p-2 text-left text-amber-950 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span className="font-display text-[11px] text-amber-950">
              EXTRA TREASURE ({dailyExtraTreasureAdCount}/{MAX_EXTRA_TREASURE_ADS_PER_DAY})
            </span>
            <span className="mt-0.5 text-[10px] font-extrabold text-emerald-800">
              {dailyTreasureAdCount < MAX_TREASURE_ADS_PER_DAY
                ? `After ${MAX_TREASURE_ADS_PER_DAY} Treasure Ads`
                : `+${EXTRA_TREASURE_AD_REWARD_GOLD} Upgrade Gold`}
            </span>
          </button>

          {/* Free Crew Ad */}
          <button
            type="button"
            disabled={
              !isCurrentHarborUnlocked ||
              maxAdsReached ||
              onCooldown ||
              dailyFreeCrewAdCount >= MAX_FREE_CREW_ADS_PER_DAY
            }
            onClick={() => handleWatch('free_crew')}
            className="scroll-badge flex flex-col items-start rounded-lg p-2 text-left text-amber-950 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span className="flex items-center gap-1 font-display text-[11px] text-amber-950">
              <Users className="h-3 w-3 text-amber-700" />
              FREE CREW ({dailyFreeCrewAdCount}/{MAX_FREE_CREW_ADS_PER_DAY})
            </span>
            <span className="mt-0.5 text-[10px] font-extrabold text-amber-900">
              {freeCrewCount > 0
                ? `+${freeCrewCount} crew active now`
                : `+${FREE_CREW_AD_CREW} crew • 1h`}
            </span>
          </button>

          {/* Instant Hold Fill: watch 10 ads to fill this Hold */}
          <button
            type="button"
            disabled={
              !isCurrentHarborUnlocked ||
              holdFillCooldownSeconds > 0 ||
              dailyHoldFillAdCount >= MAX_HOLD_FILLS_PER_DAY
            }
            onClick={() => handleWatch('hold_fill')}
            className="scroll-badge flex flex-col items-start rounded-lg p-2 text-left text-amber-950 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span className="flex items-center gap-1 font-display text-[11px] text-amber-950">
              <Package className="h-3 w-3 text-amber-700" />
              INSTANT HOLD FILL ({holdFillProgress}/{HOLD_FILL_ADS_REQUIRED})
            </span>
            <span className="mt-0.5 text-[10px] font-extrabold text-amber-900">
              {dailyHoldFillAdCount >= MAX_HOLD_FILLS_PER_DAY
                ? 'Done for today'
                : holdFillCooldownSeconds > 0
                  ? `Next ad in ${holdFillCooldownSeconds}s`
                  : `Watch ${HOLD_FILL_ADS_REQUIRED} ads to fill your Hold (${holdFillProgress}/${HOLD_FILL_ADS_REQUIRED})`}
            </span>
            <span className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-amber-950/20">
              <span
                className="block h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-500 transition-all duration-300"
                style={{ width: `${Math.round((holdFillProgress / HOLD_FILL_ADS_REQUIRED) * 100)}%` }}
              />
            </span>
            <span className="mt-0.5 text-[9px] font-bold text-amber-800/80">
              Refreshes daily at midnight (IST)
            </span>
          </button>
        </div>

        {adFeedback && (
          <p
            className={`text-center text-[10px] font-extrabold ${
              adFeedback.isError ? 'text-rose-300' : 'text-emerald-300'
            }`}
          >
            {adFeedback.text}
          </p>
        )}
      </div>

      {questFeedback && (
        <p
          className={`rounded-lg px-2 py-1.5 text-center text-[10px] font-extrabold ${
            questFeedback.isError
              ? 'bg-rose-950/70 text-rose-200'
              : 'bg-emerald-950/70 text-emerald-200'
          }`}
        >
          {questFeedback.text}
        </p>
      )}

      {/* Milestone Quests */}
      {milestoneQuests.map(renderQuest)}

      {/* Wallet Quests */}
      {walletQuests.length > 0 && (
        <p className="flex items-center gap-1 px-0.5 pt-1 text-[10px] font-extrabold tracking-wide text-amber-200">
          <Wallet className="h-3.5 w-3.5" />
          WALLET QUESTS
        </p>
      )}
      {walletQuests.map(renderQuest)}
    </div>
  );

  function renderQuest(quest: QuestItem) {
        const Icon = ICONS[quest.icon];
        const ratio = Math.min(1, quest.progress / quest.target);
        const isComplete = quest.progress >= quest.target;
        const isMainGold = quest.rewardType === 'gold';
        const isCrewQuest = quest.rewardType === 'crew';

        return (
          <div
            key={quest.id}
            className="scroll-badge flex items-center justify-between gap-2.5 rounded-xl p-2 text-amber-950"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg wood-plank text-amber-200">
                <Icon className="h-4 w-4" />
              </div>

              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-xs text-amber-950">{quest.title}</p>
                <p className="text-[10px] font-bold leading-snug text-amber-900/80">
                  {quest.description}
                </p>

                <div className="mt-1 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-amber-950/20">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-500 transition-all duration-300"
                      style={{ width: `${Math.round(ratio * 100)}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-extrabold text-amber-900 tabular-nums">
                    {formatQuestProgress(quest)}
                  </span>
                </div>
              </div>
            </div>

            {quest.claimed ? (
              <span className="flex shrink-0 items-center gap-1 rounded-lg bg-emerald-700/15 px-2 py-1 text-[10px] font-extrabold text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5" />
                CLAIMED
              </span>
            ) : (
              <button
                type="button"
                disabled={!isComplete && !isCrewQuest}
                onClick={() => handleClaimQuest(quest)}
                className={`shrink-0 rounded-lg px-2.5 py-1.5 font-display text-[10px] shadow border active:scale-95 transition-transform disabled:opacity-45 cursor-pointer ${
                  isMainGold
                    ? 'bg-gradient-to-b from-yellow-300 to-amber-500 text-amber-950 border-amber-700/40'
                    : 'bg-gradient-to-b from-cyan-300 to-sky-500 text-slate-950 border-sky-700/40'
                }`}
              >
                +{quest.rewardGold.toLocaleString()} {isCrewQuest ? 'CREW' : isMainGold ? 'GOLD' : 'UPG'}
              </button>
            )}
          </div>
        );
  }
}
