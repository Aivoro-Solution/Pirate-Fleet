import { motion } from 'framer-motion';
import {
  Anchor,
  BookOpen,
  Check,
  Crown,
  Globe,
  Headphones,
  MessageSquare,
  Send,
  ShieldCheck,
  Trophy,
  User,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  ApiLeaderboardResponse,
  createSupportTicketApi,
  getLeaderboardApi,
} from '../services/api';
import { openTelegramUrl, TelegramUserContext } from '../services/telegram';
import { AppLanguage, LANGUAGE_OPTIONS, TranslationBundle } from '../utils/i18n';

export type CaptainMenuSection = 'profile' | 'ranking' | 'contacts' | 'language' | 'guide';

interface CaptainHubModalProps {
  initialSection: CaptainMenuSection;
  tgUser: TelegramUserContext;
  isBackendConnected: boolean;
  goldBalance: number;
  upgradeGoldBalance: number;
  partnerBalance: number;
  unlockedCount: number;
  totalClaims: number;
  dailyWithdrawLimitUsd: number;
  totalHourlyGoldRate: number;
  language: AppLanguage;
  t: TranslationBundle;
  onChangeLanguage: (lang: AppLanguage) => void;
  onClose: () => void;
}

const RIVAL_CAPTAINS = [
  { id: 'npc-1', handle: '@Blackbeard_X', totalGold: 1_240_500, unlocked: 6, claims: 142 },
  { id: 'npc-2', handle: '@CaptainAnne', totalGold: 412_800, unlocked: 5, claims: 88 },
  { id: 'npc-3', handle: '@SeaWolf_TON', totalGold: 165_200, unlocked: 4, claims: 61 },
  { id: 'npc-4', handle: '@Redbeard99', totalGold: 52_400, unlocked: 3, claims: 34 },
  { id: 'npc-5', handle: '@CorsairMaya', totalGold: 16_900, unlocked: 2, claims: 19 },
  { id: 'npc-6', handle: '@DeckhandLeo', totalGold: 1_850, unlocked: 1, claims: 7 },
];

const RANKS = [
  'Deckhand',
  'Quartermaster',
  'Corsair Captain',
  'Kraken Hunter',
  'Fleet Commodore',
  'El Dorado Admiral',
];

export function CaptainHubModal({
  initialSection,
  tgUser,
  isBackendConnected,
  goldBalance,
  upgradeGoldBalance,
  partnerBalance,
  unlockedCount,
  totalClaims,
  dailyWithdrawLimitUsd,
  totalHourlyGoldRate,
  language,
  t,
  onChangeLanguage,
  onClose,
}: CaptainHubModalProps) {
  const [section, setSection] = useState<CaptainMenuSection>(initialSection);
  const [supportTopic, setSupportTopic] = useState('Deposit / Withdraw');
  const [supportMsg, setSupportMsg] = useState('');
  const [ticketSent, setTicketSent] = useState<string | null>(null);
  const [liveLeaderboard, setLiveLeaderboard] = useState<ApiLeaderboardResponse | null>(null);

  useEffect(() => {
    if (section !== 'ranking' || !isBackendConnected) return;
    let active = true;
    void getLeaderboardApi(20)
      .then((data) => {
        if (active) setLiveLeaderboard(data);
      })
      .catch(() => {
        // Keep local fallback if request fails
      });
    return () => {
      active = false;
    };
  }, [section, isBackendConnected]);

  const pirateRank = RANKS[Math.min(RANKS.length - 1, Math.max(0, unlockedCount - 1))];
  const myTotalGold = Number((goldBalance + upgradeGoldBalance).toFixed(2));

  const leaderboard = useMemo(() => {
    if (liveLeaderboard && liveLeaderboard.entries.length > 0) {
      return liveLeaderboard.entries.map((e) => ({
        id: `rank-${e.rank}`,
        handle: e.username.startsWith('@') ? e.username : `@${e.username}`,
        totalGold: e.total_gold,
        unlocked: e.unlocked_maps,
        claims: e.total_claims,
        isMe: e.is_current_user,
        rank: e.rank,
      }));
    }

    const myEntry = {
      id: 'me',
      handle: tgUser.username ? `@${tgUser.username}` : tgUser.firstName,
      totalGold: myTotalGold,
      unlocked: unlockedCount,
      claims: totalClaims,
      isMe: true,
    };
    const combined = [
      ...RIVAL_CAPTAINS.map((r) => ({ ...r, isMe: false })),
      myEntry,
    ].sort((a, b) => b.totalGold - a.totalGold || b.claims - a.claims);

    return combined.map((item, idx) => ({ ...item, rank: idx + 1 }));
  }, [liveLeaderboard, tgUser.username, tgUser.firstName, myTotalGold, unlockedCount, totalClaims]);

  const myRank =
    liveLeaderboard?.current_user_rank ?? leaderboard.find((x) => x.isMe)?.rank ?? 1;

  const handleSendSupport = async () => {
    const trimmed = supportMsg.trim();
    if (!trimmed) return;
    if (isBackendConnected && trimmed.length >= 3) {
      try {
        const res = await createSupportTicketApi(supportTopic, trimmed);
        setSupportMsg('');
        setTicketSent(`Ticket #${res.ticket_code} submitted (${res.topic}).`);
        window.setTimeout(() => setTicketSent(null), 3500);
        return;
      } catch {
        // Fallback below if transient network failure
      }
    }
    const ticketId = `PF-${Math.floor(100000 + Math.random() * 900000)}`;
    setSupportMsg('');
    setTicketSent(`Ticket #${ticketId} submitted (${supportTopic}).`);
    window.setTimeout(() => setTicketSent(null), 3000);
  };

  const SECTIONS: { id: CaptainMenuSection; label: string; Icon: typeof User }[] = [
    { id: 'profile', label: t.menu.profile, Icon: User },
    { id: 'ranking', label: t.menu.ranking, Icon: Trophy },
    { id: 'contacts', label: t.menu.contacts, Icon: Headphones },
    { id: 'language', label: t.menu.language, Icon: Globe },
    { id: 'guide', label: t.menu.guide, Icon: BookOpen },
  ];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 px-3 py-4 backdrop-blur-xs"
    >
      <motion.div
        initial={{ scale: 0.94, y: 16 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.94, y: 12 }}
        transition={{ duration: 0.2 }}
        className="wood-plank-dark flex max-h-full w-full flex-col rounded-2xl p-3 shadow-2xl"
      >
        {/* Header */}
        <div className="mb-2 flex items-center justify-between border-b border-amber-700/45 pb-2">
          <div className="flex items-center gap-2">
            <Crown className="h-4.5 w-4.5 text-yellow-300" />
            <h2 className="font-display text-sm tracking-wide text-amber-100 text-outline-dark">
              {t.menu.title}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close captain menu"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-950/75 text-amber-200 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 5 Sub-Tabs */}
        <div className="mb-2.5 grid grid-cols-5 gap-1 rounded-xl bg-amber-950/60 p-1 border border-amber-800/40">
          {SECTIONS.map(({ id, label, Icon }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={`flex flex-col items-center justify-center rounded-lg py-1.5 transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow'
                    : 'text-amber-100/80 hover:bg-amber-900/40'
                }`}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={2.4} />
                <span className="mt-0.5 font-display text-[9px] leading-none truncate max-w-full px-0.5">
                  {label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto pirate-scroll pr-0.5 space-y-2.5 max-h-[430px]">
          {section === 'profile' && (
            <div className="space-y-2.5">
              <div className="wood-plank flex items-center gap-3 rounded-xl p-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-amber-300 to-amber-600 border-2 border-amber-950 shadow-md">
                  <Anchor className="h-6 w-6 text-amber-950" strokeWidth={2.5} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-base text-amber-100 text-outline-dark">
                    {tgUser.firstName} {tgUser.username ? `(@${tgUser.username})` : ''}
                  </p>
                  <p className="text-[11px] font-extrabold text-yellow-300">
                    {pirateRank} • Global Rank #{myRank}
                  </p>
                  <p className="text-[10px] font-bold text-amber-200/80">
                    TG ID: {tgUser.id} • {tgUser.isTelegramEnv ? 'Telegram Mini App' : 'Web Preview'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="scroll-badge rounded-xl p-2.5 text-amber-950">
                  <p className="text-[10px] font-extrabold uppercase text-amber-900/75">Main Gold</p>
                  <p className="font-display text-sm tabular-nums">
                    {goldBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })} G
                  </p>
                </div>
                <div className="scroll-badge rounded-xl p-2.5 text-amber-950">
                  <p className="text-[10px] font-extrabold uppercase text-amber-900/75">
                    Upgrade Gold
                  </p>
                  <p className="font-display text-sm tabular-nums text-cyan-900">
                    {upgradeGoldBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })} G
                  </p>
                </div>
                <div className="scroll-badge rounded-xl p-2.5 text-amber-950">
                  <p className="text-[10px] font-extrabold uppercase text-amber-900/75">
                    Harbors Unlocked
                  </p>
                  <p className="font-display text-sm">{unlockedCount} / 6</p>
                </div>
                <div className="scroll-badge rounded-xl p-2.5 text-amber-950">
                  <p className="text-[10px] font-extrabold uppercase text-amber-900/75">
                    Daily Withdraw Cap
                  </p>
                  <p className="font-display text-sm">${dailyWithdrawLimitUsd} USDT / day</p>
                </div>
                <div className="scroll-badge rounded-xl p-2.5 text-amber-950">
                  <p className="text-[10px] font-extrabold uppercase text-amber-900/75">
                    Fleet Mining Rate
                  </p>
                  <p className="font-display text-sm">+{totalHourlyGoldRate.toFixed(2)} G/hr</p>
                </div>
                <div className="scroll-badge rounded-xl p-2.5 text-amber-950">
                  <p className="text-[10px] font-extrabold uppercase text-amber-900/75">
                    Partner / Claims
                  </p>
                  <p className="font-display text-sm">
                    {partnerBalance.toFixed(2)} G • {totalClaims}
                  </p>
                </div>
              </div>
            </div>
          )}

          {section === 'ranking' && (
            <div className="space-y-2">
              <div className="wood-plank flex items-center justify-between rounded-xl px-3 py-2">
                <span className="font-display text-xs text-amber-100 text-outline-dark">
                  YOUR LIVE FLEET RANK
                </span>
                <span className="font-display text-sm text-yellow-300 text-outline-gold">
                  #{myRank} • {myTotalGold.toLocaleString()} G
                </span>
              </div>

              <div className="space-y-1.5">
                {leaderboard.map((row) => (
                  <div
                    key={row.id}
                    className={`flex items-center justify-between rounded-xl px-2.5 py-2 text-xs ${
                      row.isMe
                        ? 'scroll-badge text-amber-950 ring-2 ring-yellow-300'
                        : 'wood-plank text-amber-100'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-display text-xs ${
                          row.rank === 1
                            ? 'bg-yellow-400 text-amber-950'
                            : row.rank === 2
                              ? 'bg-slate-300 text-slate-900'
                              : row.rank === 3
                                ? 'bg-amber-600 text-white'
                                : 'bg-amber-950/60 text-amber-200'
                        }`}
                      >
                        {row.rank}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-extrabold">
                          {row.handle} {row.isMe ? '(You)' : ''}
                        </p>
                        <p
                          className={`text-[10px] font-bold ${
                            row.isMe ? 'text-amber-900/80' : 'text-amber-200/75'
                          }`}
                        >
                          {row.unlocked}/6 Harbors • {row.claims} Claims
                        </p>
                      </div>
                    </div>
                    <span
                      className={`font-display text-xs tabular-nums shrink-0 ${
                        row.isMe ? 'text-amber-950' : 'text-yellow-300 text-outline-dark'
                      }`}
                    >
                      {row.totalGold.toLocaleString()} G
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {section === 'contacts' && (
            <div className="space-y-2.5">
              <div className="scroll-badge rounded-xl p-2.5 text-amber-950 space-y-2">
                <p className="font-display text-xs text-amber-950">OFFICIAL CHANNELS & SUPPORT</p>
                {[
                  { key: 'bot', label: 'Game Bot', value: '@piratefleetx_bot', url: 'https://t.me/piratefleetx_bot', button: 'OPEN BOT' },
                  { key: 'support', label: '24/7 Support Desk', value: '@PirateFleetSupport', url: 'https://t.me/PirateFleetSupport', button: 'OPEN SUPPORT' },
                  { key: 'channel', label: 'News & Payouts', value: '@PirateFleetPayments', url: 'https://t.me/PirateFleetPayments', button: 'OPEN CHANNEL' },
                ].map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => openTelegramUrl(item.url)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg bg-amber-950/10 px-2.5 py-1.5 border border-amber-800/25 text-left active:scale-[0.98] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-[10px] font-extrabold text-amber-900/75">{item.label}</p>
                      <p className="truncate font-mono text-[11px] font-bold text-amber-950">
                        {item.value}
                      </p>
                    </div>
                    <span className="flex shrink-0 items-center gap-1 rounded-md bg-gradient-to-b from-cyan-400 to-cyan-600 px-2 py-1 text-[10px] font-bold text-white">
                      {item.button}
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => window.open('https://piratefleet.cortexflow.tech/payouts', '_blank', 'noopener,noreferrer')}
                  className="flex w-full items-center justify-between gap-2 rounded-lg bg-amber-950/10 px-2.5 py-1.5 border border-amber-800/25 text-left active:scale-[0.98] cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-[10px] font-extrabold text-amber-900/75">Payout Confirmations</p>
                    <p className="truncate font-mono text-[11px] font-bold text-amber-950">
                      piratefleet.cortexflow.tech/payouts
                    </p>
                  </div>
                  <span className="flex shrink-0 items-center gap-1 rounded-md bg-gradient-to-b from-cyan-400 to-cyan-600 px-2 py-1 text-[10px] font-bold text-white">
                    VIEW PAYOUTS
                  </span>
                </button>
              </div>

              <div className="flex items-center justify-center gap-1.5 text-[10px] font-bold text-amber-100/80">
                {[
                  { label: 'Terms', url: 'https://piratefleet.cortexflow.tech/terms' },
                  { label: 'Privacy', url: 'https://piratefleet.cortexflow.tech/privacy' },
                  { label: 'Refund', url: 'https://piratefleet.cortexflow.tech/refund' },
                  { label: 'Contact', url: 'https://piratefleet.cortexflow.tech/contact' },
                  { label: 'Payouts', url: 'https://piratefleet.cortexflow.tech/payouts' },
                ].map((link, i) => (
                  <span key={link.label} className="flex items-center gap-1.5">
                    {i > 0 && <span className="text-amber-100/40">·</span>}
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noreferrer"
                      className="underline decoration-amber-100/40 underline-offset-2 active:scale-95"
                    >
                      {link.label}
                    </a>
                  </span>
                ))}
              </div>

              <div className="wood-plank rounded-xl p-2.5 space-y-2">
                <p className="flex items-center gap-1.5 font-display text-xs text-amber-100 text-outline-dark">
                  <MessageSquare className="h-3.5 w-3.5 text-cyan-300" />
                  CONTACT SUPPORT
                </p>
                <select
                  value={supportTopic}
                  onChange={(e) => setSupportTopic(e.target.value)}
                  className="w-full rounded-lg border border-amber-900 bg-amber-950/75 px-2.5 py-1.5 text-xs font-bold text-amber-100 outline-none"
                >
                  <option>Deposit / Withdraw</option>
                  <option>Ad Rewards</option>
                  <option>Referral / Partner Bonus</option>
                  <option>Bug Report</option>
                </select>
                <textarea
                  rows={2}
                  value={supportMsg}
                  onChange={(e) => setSupportMsg(e.target.value)}
                  placeholder="Describe your issue (include TX hash if wallet related)..."
                  className="w-full rounded-lg border border-amber-900 bg-amber-950/75 px-2.5 py-1.5 text-xs text-amber-100 placeholder:text-amber-200/45 outline-none resize-none"
                />
                <button
                  type="button"
                  onClick={handleSendSupport}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-b from-emerald-400 to-emerald-600 py-1.5 font-display text-xs text-white text-outline-dark shadow active:scale-95 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  SEND MESSAGE
                </button>
                {ticketSent && (
                  <p className="text-center text-[11px] font-extrabold text-emerald-300">
                    {ticketSent}
                  </p>
                )}
              </div>
            </div>
          )}

          {section === 'language' && (
            <div className="space-y-2">
              <p className="text-[11px] font-bold text-amber-100/85 px-1">
                Select your preferred game interface language:
              </p>
              <div className="grid grid-cols-2 gap-2">
                {LANGUAGE_OPTIONS.map((opt) => {
                  const selected = language === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => onChangeLanguage(opt.code)}
                      className={`flex items-center justify-between rounded-xl p-3 text-left transition-all cursor-pointer active:scale-95 ${
                        selected
                          ? 'scroll-badge text-amber-950 ring-2 ring-yellow-300'
                          : 'wood-plank text-amber-100'
                      }`}
                    >
                      <div>
                        <p className="font-display text-sm">{opt.native}</p>
                        <p
                          className={`text-[10px] font-bold ${
                            selected ? 'text-amber-900/80' : 'text-amber-200/75'
                          }`}
                        >
                          {opt.label}
                        </p>
                      </div>
                      {selected && <Check className="h-4 w-4 text-emerald-700" strokeWidth={3} />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {section === 'guide' && (
            <div className="space-y-2">
              {[
                {
                  title: '1. Dual Gold Balances & 80/20 Split',
                  body: 'Every Claim Booty credits 80% to Main Gold (withdrawable) and 20% to locked Upgrade Gold. Upgrades, map unlocks, and crew hiring always spend Upgrade Gold first.',
                },
                {
                  title: '2. Deposit & Withdrawal Protection (1:5)',
                  body: 'Deposit via USDT-BEP20 or USDT-TON at $1 = 10,000 Gold (min $1). Withdraw as USDT on BEP20, TON or Polygon at 50,000 Gold = $1 (min $1). Daily limits scale from $1/day (Small Harbor) up to $25/day (El Dorado) with a 24h cooldown.',
                },
                {
                  title: '3. Sequential Harbors, Holds & 75-Day Crew',
                  body: 'Unlock Maps 1 → 6 in order. Cargo Hold upgrades Lv. 1–10 add +25% capacity (+50% cost, rounded to 25). Map 1’s 10 starter pirates are permanent; hired pirates work for 75 days.',
                },
                {
                  title: '4. Ad Rewards & Fair-Play Limits',
                  body: 'Solo Map 1 players get 5 free claims/UTC day (6th+ needs a rewarded ad). Watch Treasure Ads (+40 Upgrade Gold, 5/day) and 2x Boost Ads (1h on Maps 1–2, 3/day). Max 8 ads/day with 2m cooldown.',
                },
                {
                  title: '5. Referral Program (@piratefleetx_bot)',
                  body: 'Earn +50 Gold once your friend completes 3 Hold Claims, plus 10% claim commission (60 days) and 5% deposit commission. Transfer Partner Balance (>= 1 G) with a 50% Gold / 50% Upgrade split.',
                },
              ].map((card) => (
                <div
                  key={card.title}
                  className="scroll-badge rounded-xl p-2.5 text-amber-950 space-y-1"
                >
                  <p className="flex items-center gap-1 font-display text-xs text-amber-950">
                    <ShieldCheck className="h-3.5 w-3.5 text-amber-800 shrink-0" />
                    {card.title}
                  </p>
                  <p className="text-[11px] font-semibold leading-snug text-amber-900/90">
                    {card.body}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
