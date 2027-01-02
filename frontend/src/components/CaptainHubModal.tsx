import { motion } from 'framer-motion';
import {
  Anchor,
  BookOpen,
  Check,
  Crown,
  Globe,
  Headphones,
  Loader2,
  MessageSquare,
  Music,
  Volume2,
  Send,
  ShieldCheck,
  Trophy,
  User,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ApiLeaderboardResponse,
  createSupportTicketApi,
  getLeaderboardApi,
} from '../services/api';
import { openTelegramUrl, TelegramUserContext } from '../services/telegram';
import { BackendStatus } from '../types/game';
import { AppLanguage, LANGUAGE_OPTIONS, TranslationBundle } from '../utils/i18n';

export type CaptainMenuSection = 'profile' | 'ranking' | 'contacts' | 'language' | 'guide';

interface CaptainHubModalProps {
  initialSection: CaptainMenuSection;
  tgUser: TelegramUserContext;
  isBackendConnected: boolean;
  backendStatus?: BackendStatus;
  onRetryBackend?: () => void;
  goldBalance: number;
  upgradeGoldBalance: number;
  partnerBalance: number;
  unlockedCount: number;
  totalClaims: number;
  dailyWithdrawLimitUsd: number;
  totalHourlyGoldRate: number;
  language: AppLanguage;
  t: TranslationBundle;
  isMusicMuted: boolean;
  onToggleMusic: () => void;
  isSfxMuted: boolean;
  onToggleSfx: () => void;
  onChangeLanguage: (lang: AppLanguage) => void;
  onClose: () => void;
}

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
  backendStatus = 'connected',
  onRetryBackend,
  goldBalance,
  upgradeGoldBalance,
  partnerBalance,
  unlockedCount,
  totalClaims,
  dailyWithdrawLimitUsd,
  totalHourlyGoldRate,
  language,
  t,
  isMusicMuted,
  onToggleMusic,
  isSfxMuted,
  onToggleSfx,
  onChangeLanguage,
  onClose,
}: CaptainHubModalProps) {
  const [section, setSection] = useState<CaptainMenuSection>(initialSection);
  const [supportTopic, setSupportTopic] = useState('Deposit / Withdraw');
  const [supportMsg, setSupportMsg] = useState('');
  const [ticketSent, setTicketSent] = useState<string | null>(null);
  const [liveLeaderboard, setLiveLeaderboard] = useState<ApiLeaderboardResponse | null>(null);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardFailed, setLeaderboardFailed] = useState(false);

  const loadLeaderboard = useCallback(async () => {
    setLeaderboardLoading(true);
    try {
      const data = await getLeaderboardApi(20);
      setLiveLeaderboard(data);
      setLeaderboardFailed(false);
    } catch {
      setLeaderboardFailed(true);
    } finally {
      setLeaderboardLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isBackendConnected) return;
    void loadLeaderboard();
  }, [isBackendConnected, loadLeaderboard]);

  // Try again reconnects the backend first when it never connected;
  // once connected it simply refetches the leaderboard.
  const handleRetryRanking = useCallback(() => {
    if (!isBackendConnected) {
      onRetryBackend?.();
      return;
    }
    void loadLeaderboard();
  }, [isBackendConnected, loadLeaderboard, onRetryBackend]);

  const pirateRank = RANKS[Math.min(RANKS.length - 1, Math.max(0, unlockedCount - 1))];
  const myTotalGold = Number((goldBalance + upgradeGoldBalance).toFixed(2));

  const leaderboard = useMemo(() => {
    if (!liveLeaderboard || liveLeaderboard.entries.length === 0) return [];
    return liveLeaderboard.entries.map((e) => ({
      id: `rank-${e.rank}`,
      handle: e.username.startsWith('@') ? e.username : `@${e.username}`,
      totalGold: e.total_gold,
      unlocked: e.unlocked_maps,
      claims: e.total_claims,
      isMe: e.is_current_user,
      rank: e.rank,
    }));
  }, [liveLeaderboard]);

  const myRank: number | null =
    liveLeaderboard?.current_user_rank ?? leaderboard.find((x) => x.isMe)?.rank ?? null;
  const myRankLabel = myRank !== null ? `#${myRank}` : leaderboardLoading ? '...' : '-';

  const isPreview = !tgUser.isTelegramEnv;

  const handleSendSupport = async () => {
    const trimmed = supportMsg.trim();
    if (!trimmed) return;
    if (!isBackendConnected) {
      // No account connection: never fake a submitted ticket.
      setTicketSent(
        'Support tickets need the Telegram app. Open Pirate Fleet in Telegram or message @PirateFleetSupport.'
      );
      window.setTimeout(() => setTicketSent(null), 4500);
      return;
    }
    if (trimmed.length >= 3) {
      try {
        const res = await createSupportTicketApi(supportTopic, trimmed);
        setSupportMsg('');
        setTicketSent(`Ticket #${res.ticket_code} submitted (${res.topic}).`);
        window.setTimeout(() => setTicketSent(null), 3500);
        return;
      } catch {
        setTicketSent('Could not send your ticket. Please try again.');
        window.setTimeout(() => setTicketSent(null), 3500);
      }
    }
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
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/75 px-3 py-4 backdrop-blur-xs"
    >
      <motion.div
        initial={{ scale: 0.94, y: 16 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.94, y: 12 }}
        transition={{ duration: 0.2 }}
        className="pf-panel flex max-h-full w-full flex-col rounded-3xl p-3 shadow-2xl"
      >
        {/* Header */}
        <div className="mb-2 flex items-center justify-between border-b border-amber-400/35 pb-2">
          <div className="flex items-center gap-2">
            <Crown className="h-4.5 w-4.5 text-yellow-300" />
            <h2 className="font-display text-[15px] tracking-wide text-white text-outline-dark">
              {t.menu.title}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close captain menu"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center pf-pill rounded-full text-sky-100 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 5 Sub-Tabs */}
        <div className="mb-2.5 grid grid-cols-5 gap-1 pf-inset rounded-2xl p-1">
          {SECTIONS.map(({ id, label, Icon }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={`flex flex-col items-center justify-center rounded-lg py-1.5 transition-all cursor-pointer ${
                  active
                    ? 'btn-gold shadow'
                    : 'text-sky-100/80 hover:bg-white/5'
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
              {isPreview ? (
                <div className="pf-card rounded-3xl px-4 py-6 text-center">
                  <Anchor className="mx-auto h-9 w-9 text-amber-300/80" />
                  <p className="mt-2 font-display text-[14px] text-white">Web Preview</p>
                  <p className="mt-1 text-[11px] font-bold leading-snug text-sky-100/75">
                    Open Pirate Fleet in Telegram to see your captain profile, rank and balances.
                  </p>
                </div>
              ) : (
                <>
              {backendStatus === 'loading' && (
                <div className="pf-card mb-2 flex items-center justify-center gap-2 rounded-2xl px-3 py-2.5 text-center text-[11px] font-bold text-sky-100/85">
                  <Loader2 className="h-4 w-4 animate-spin text-sky-300/80" />
                  Loading your profile…
                </div>
              )}
              {backendStatus === 'failed' && (
                <div className="pf-card mb-2 rounded-2xl px-3 py-2.5 text-center text-[11px] font-bold text-sky-100/85">
                  <p>Could not load your profile. Check your connection and try again.</p>
                  <button
                    type="button"
                    onClick={onRetryBackend}
                    className="btn-gold mt-2 rounded-2xl px-5 py-2 font-display text-[11px] active:scale-95 transition-transform cursor-pointer"
                  >
                    Try again
                  </button>
                </div>
              )}
              <div className="pf-card flex items-center gap-3 rounded-3xl p-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-amber-400 bg-[#0a2547] shadow-md">
                  <Anchor className="h-6 w-6 text-amber-300" strokeWidth={2.5} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-base text-white text-outline-dark">
                    {tgUser.firstName} {tgUser.username ? `(@${tgUser.username})` : ''}
                  </p>
                  <p className="text-[11px] font-extrabold text-yellow-300">
                    {pirateRank} • Global Rank {myRankLabel}
                  </p>
                  <p className="text-[10px] font-bold text-sky-200/80">
                    TG ID: {tgUser.id} • {tgUser.isTelegramEnv ? 'Telegram Mini App' : 'Web Preview'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="pf-inset rounded-2xl p-2.5 text-white">
                  <p className="text-[10px] font-extrabold uppercase text-sky-200/75">Main Gold</p>
                  <p className="font-display text-sm tabular-nums">
                    {goldBalance.toLocaleString('en-US', { maximumFractionDigits: 2 })} G
                  </p>
                </div>
                <div className="pf-inset rounded-2xl p-2.5 text-white">
                  <p className="text-[10px] font-extrabold uppercase text-sky-200/75">
                    Upgrade Gold
                  </p>
                  <p className="font-display text-sm tabular-nums text-cyan-200">
                    {upgradeGoldBalance.toLocaleString('en-US', { maximumFractionDigits: 2 })} G
                  </p>
                </div>
                <div className="pf-inset rounded-2xl p-2.5 text-white">
                  <p className="text-[10px] font-extrabold uppercase text-sky-200/75">
                    Harbors Unlocked
                  </p>
                  <p className="font-display text-sm">{unlockedCount} / 6</p>
                </div>
                <div className="pf-inset rounded-2xl p-2.5 text-white">
                  <p className="text-[10px] font-extrabold uppercase text-sky-200/75">
                    Daily Withdraw Cap
                  </p>
                  <p className="font-display text-sm">${dailyWithdrawLimitUsd} USDT / day</p>
                </div>
                <div className="pf-inset rounded-2xl p-2.5 text-white">
                  <p className="text-[10px] font-extrabold uppercase text-sky-200/75">
                    Fleet Mining Rate
                  </p>
                  <p className="font-display text-sm">+{totalHourlyGoldRate.toFixed(2)} G/hr</p>
                </div>
                <div className="pf-inset rounded-2xl p-2.5 text-white">
                  <p className="text-[10px] font-extrabold uppercase text-sky-200/75">
                    Partner / Claims
                  </p>
                  <p className="font-display text-sm">
                    {partnerBalance.toFixed(2)} G • {totalClaims}
                  </p>
                </div>
              </div>
                </>
              )}

              <div className="pf-card rounded-3xl p-3">
                <p className="mb-2 font-display text-xs tracking-wide text-white text-outline-dark">
                  SOUND
                </p>
                <div className="space-y-2">
                  <div className="flex items-center gap-3">
                    <Music className="h-5 w-5 shrink-0 text-amber-300" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-extrabold text-white">Music</p>
                      <p className="text-[10px] font-bold text-sky-200/80">
                        Background music & weather sounds
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!isMusicMuted}
                      aria-label="Toggle music"
                      onClick={onToggleMusic}
                      className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors cursor-pointer ${
                        isMusicMuted
                          ? 'border-slate-500 bg-slate-700'
                          : 'border-emerald-400 bg-emerald-600'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                          isMusicMuted ? 'left-0.5' : 'left-[26px]'
                        }`}
                      />
                    </button>
                    <span className="w-8 text-[11px] font-extrabold text-white">
                      {isMusicMuted ? 'OFF' : 'ON'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <Volume2 className="h-5 w-5 shrink-0 text-amber-300" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-extrabold text-white">Sound Effects</p>
                      <p className="text-[10px] font-bold text-sky-200/80">
                        Claim coins, buttons & rewards
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!isSfxMuted}
                      aria-label="Toggle sound effects"
                      onClick={onToggleSfx}
                      className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors cursor-pointer ${
                        isSfxMuted
                          ? 'border-slate-500 bg-slate-700'
                          : 'border-emerald-400 bg-emerald-600'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                          isSfxMuted ? 'left-0.5' : 'left-[26px]'
                        }`}
                      />
                    </button>
                    <span className="w-8 text-[11px] font-extrabold text-white">
                      {isSfxMuted ? 'OFF' : 'ON'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {section === 'ranking' && (
            <div className="space-y-2">
              <div className="pf-card flex items-center justify-between rounded-2xl px-3 py-2">
                <span className="font-display text-xs text-white text-outline-dark">
                  YOUR LIVE FLEET RANK
                </span>
                <span className="font-display text-sm text-yellow-300 text-outline-gold">
                  {isBackendConnected
                    ? `${myRankLabel} • ${myTotalGold.toLocaleString('en-US')} G`
                    : '—'}
                </span>
              </div>

              <div className="space-y-1.5">
                {leaderboard.length === 0 && (
                  <div className="pf-card rounded-2xl px-3 py-3 text-center text-[11px] font-bold text-sky-100/85">
                    {isPreview ? (
                      'Live rankings are unavailable right now.'
                    ) : backendStatus === 'loading' || leaderboardLoading ? (
                      <span className="flex items-center justify-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-sky-300/80" />
                        Loading live rankings...
                      </span>
                    ) : backendStatus === 'failed' || leaderboardFailed ? (
                      <>
                        <p>
                          Could not load live rankings. Check your connection and try again.
                        </p>
                        <button
                          type="button"
                          onClick={handleRetryRanking}
                          className="btn-gold mt-2.5 rounded-2xl px-5 py-2 font-display text-[11px] active:scale-95 transition-transform cursor-pointer"
                        >
                          Try again
                        </button>
                      </>
                    ) : (
                      'No captains on the leaderboard yet.'
                    )}
                  </div>
                )}
                {leaderboard.map((row) => (
                  <div
                    key={row.id}
                    className={`flex items-center justify-between rounded-xl px-2.5 py-2 text-xs ${
                      row.isMe
                        ? 'pf-card text-white ring-2 ring-amber-400/80'
                        : 'pf-inset text-sky-50'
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
                                : 'bg-[#0a2547] text-amber-200 border border-amber-400/40'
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
                            row.isMe ? 'text-sky-200/85' : 'text-sky-200/70'
                          }`}
                        >
                          {row.unlocked}/6 Harbors
                        </p>
                      </div>
                    </div>
                    <span
                      className={`font-display text-xs tabular-nums shrink-0 ${
                        'text-amber-300'
                      }`}
                    >
                      {row.totalGold.toLocaleString('en-US')} G
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {section === 'contacts' && (
            <div className="space-y-2.5">
              <div className="pf-inset rounded-2xl p-2.5 text-white space-y-2">
                <p className="font-display text-[13px] text-white">OFFICIAL CHANNELS & SUPPORT</p>
                {[
                  { key: 'bot', label: 'Game Bot', value: '@piratefleetx_bot', url: 'https://t.me/piratefleetx_bot', button: 'OPEN BOT' },
                  { key: 'support', label: '24/7 Support Desk', value: '@PirateFleetSupport', url: 'https://t.me/PirateFleetSupport', button: 'OPEN SUPPORT' },
                  { key: 'channel', label: 'News & Payouts', value: '@PirateFleetPayments', url: 'https://t.me/PirateFleetPayments', button: 'OPEN CHANNEL' },
                ].map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => openTelegramUrl(item.url)}
                    className="flex w-full items-center justify-between gap-2 pf-inset rounded-2xl px-2.5 py-2 text-left active:scale-[0.98] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-[10px] font-extrabold text-sky-200/75">{item.label}</p>
                      <p className="truncate font-mono text-[11px] font-bold text-white">
                        {item.value}
                      </p>
                    </div>
                    <span className="flex shrink-0 items-center gap-1 rounded-md btn-blue rounded-xl px-2.5 py-1.5 text-[10px] font-bold text-white">
                      {item.button}
                    </span>
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-center gap-1.5 text-[10px] font-bold text-sky-100/80">
                {[
                  { label: 'Terms', url: '/terms' },
                  { label: 'Privacy', url: '/privacy' },
                  { label: 'Refund', url: '/refund' },
                  { label: 'Contact', url: '/contact' },
                ].map((link, i) => (
                  <span key={link.label} className="flex items-center gap-1.5">
                    {i > 0 && <span className="text-amber-100/40">·</span>}
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noreferrer"
                      className="underline decoration-sky-200/40 underline-offset-2 active:scale-95"
                    >
                      {link.label}
                    </a>
                  </span>
                ))}
              </div>

              <div className="pf-card rounded-3xl p-3 space-y-2">
                <p className="flex items-center gap-1.5 font-display text-xs text-white text-outline-dark">
                  <MessageSquare className="h-3.5 w-3.5 text-cyan-300" />
                  CONTACT SUPPORT
                </p>
                <select
                  value={supportTopic}
                  onChange={(e) => setSupportTopic(e.target.value)}
                  className="w-full rounded-lg pf-inset px-2.5 py-2 text-xs font-bold text-white outline-none"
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
                  className="w-full rounded-lg pf-inset px-2.5 py-2 text-xs text-white placeholder:text-sky-200/45 outline-none resize-none"
                />
                <button
                  type="button"
                  onClick={handleSendSupport}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg btn-green py-2 font-display text-[13px] active:scale-95 cursor-pointer"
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
              <p className="text-[11px] font-bold text-sky-100/85 px-1">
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
                          ? 'pf-card text-white ring-2 ring-amber-400/80'
                          : 'pf-inset text-sky-50'
                      }`}
                    >
                      <div>
                        <p className="font-display text-sm">{opt.native}</p>
                        <p
                          className={`text-[10px] font-bold ${
                            'text-sky-200/75'
                          }`}
                        >
                          {opt.label}
                        </p>
                      </div>
                      {selected && <Check className="h-4 w-4 text-emerald-300" strokeWidth={3} />}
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
                  body: 'Deposit at 10,000 Gold per 1 USDT (minimum $1; USDT-TRC20 minimum $5). Withdrawals unlock after $10 total deposits and convert back at 50,000 Gold = $1 (minimum $1). Daily limits run $1–$25 by your highest harbor, with a 24h cooldown and a $0.50 minimum received after fee. Fees: connected TON wallet — no fee; BEP20 — $0.25; Polygon — $0.20; TON without a connected wallet — $0.25. TON Connect payouts are automatic up to $5 per day in total; above that they are reviewed and sent manually.',
                },
                {
                  title: '3. Sequential Harbors, Holds & 90-Day Crew',
                  body: 'Unlock Maps 1 → 6 in order. Cargo Hold upgrades Lv. 1–10 add +25% capacity (+50% cost, rounded to 25). Map 1’s 10 starter pirates are permanent; hired pirates work for 90 days. On a locked harbor, watch one ad for 20% OFF the unlock price — the discount stays active for 10 minutes and can be used once.',
                },
                {
                  title: '4. Ad Rewards & Fair-Play Limits',
                  body: 'You get 5 free claims per UTC day; the 6th and later claims need a rewarded ad. Treasure Ads pay +500 Upgrade Gold (5/day), then Extra Treasure pays +250 Upgrade Gold (1/day). The Daily Bonus ad pays +2,000 Upgrade Gold (1/day). Free Crew adds +5 crew for 1 hour (2/day). 2X Boost doubles earnings for 1 hour on Maps 1–2 (3/day). Instant Hold Fill fills your current Hold after 3 ads (once a day). Max 8 ads/day with a 15-second cooldown; Hold Fill ads use the same 15-second cooldown but do not count toward the 8. All daily counters reset at midnight UTC (05:30 IST).',
                },
                {
                  title: '5. Daily Check-In Streak',
                  body: 'Claim your check-in on the Quests page every day to climb the 7-day ladder: 200 → 400 → 600 → 900 → 1,200 → 1,600 → 2,000 Upgrade Gold, then it wraps back to Day 1. Miss a day? Watch one ad to restore your streak. Resets at midnight UTC (05:30 IST).',
                },
                {
                  title: '6. Fly the Pirate Flag — 10 Free Crew',
                  body: 'Add @PirateFleetX_bot to your Telegram name and claim 10 extra crew members on the Quests page. They work for 90 days — but keep the name: if you remove it, the 10 crew are removed too.',
                },
                {
                  title: '7. Referral Program (@piratefleetx_bot)',
                  body: 'Earn +500 Gold once your friend completes 3 Hold Claims, plus 10% commission on the main Gold from their claims for 60 days and 5% commission on their deposits — all credited straight to your Gold balance. Older Partner Balance earnings (1 G minimum) can still be transferred with a 50% Gold / 50% Upgrade split.',
                },
                {
                  title: '8. Living Harbor Weather',
                  body: 'The harbor sky is alive — sunshine, golden hour, clouds, rain and storms roll through, changing every 15 minutes. Weather is purely visual and does not change your earnings.',
                },
              ].map((card) => (
                <div
                  key={card.title}
                  className="pf-inset rounded-2xl p-2.5 text-white space-y-1"
                >
                  <p className="flex items-center gap-1 font-display text-[13px] text-white">
                    <ShieldCheck className="h-3.5 w-3.5 text-amber-300 shrink-0" />
                    {card.title}
                  </p>
                  <p className="text-[11px] font-semibold leading-snug text-sky-100/85">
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
