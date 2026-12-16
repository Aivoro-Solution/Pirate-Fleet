import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Clock,
  Coins,
  Copy,
  ShieldAlert,
  TriangleAlert,
  Wallet,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ApiGameState,
  ApiWalletHistory,
  getDepositAddressApi,
  getPricesApi,
  getWalletHistoryApi,
} from '../../services/api';

const TonWalletSection = lazy(() => import('./TonWalletSection'));
import { DEPOSIT_GOLD_PER_USDT, WITHDRAW_GOLD_PER_USDT } from '../../data/harbors';
import { TreasuryEntry, WalletNetwork, WalletTx } from '../../types/game';
import { formatCooldownHMS, MIN_DEPOSIT_FOR_WITHDRAW_USDT, MIN_DEPOSIT_USDT } from '../../utils/economy';

interface DepositOption {
  currency: string;
  network: string;
  label: string;
  symbol: string;
  color: string;
}

const NETWORK_HINTS: Record<string, string> = {
  BEP20: 'BNB Smart Chain',
  Polygon: 'Polygon',
  Solana: 'Solana',
  TON: 'The Open Network',
  TRC20: 'Tron',
  Dogecoin: 'Dogecoin',
  Litecoin: 'Litecoin',
};

const DEPOSIT_OPTIONS: DepositOption[] = [
  { currency: 'USDT', network: 'BEP20', label: 'USDT', symbol: '₮', color: '#26a17b' },
  { currency: 'USDT', network: 'Polygon', label: 'USDT', symbol: '₮', color: '#26a17b' },
  { currency: 'USDT', network: 'Solana', label: 'USDT', symbol: '₮', color: '#26a17b' },
  { currency: 'USDT', network: 'TON', label: 'USDT', symbol: '₮', color: '#26a17b' },
  { currency: 'USDT', network: 'TRC20', label: 'USDT', symbol: '₮', color: '#26a17b' },
  { currency: 'TRX', network: 'TRC20', label: 'TRX', symbol: '◆', color: '#eb0029' },
  { currency: 'TON', network: 'TON', label: 'GRAM', symbol: '◆', color: '#0098ea' },
  { currency: 'BNB', network: 'BEP20', label: 'BNB', symbol: '◆', color: '#f0b90b' },
  { currency: 'DOGE', network: 'Dogecoin', label: 'DOGE', symbol: 'Ð', color: '#c2a633' },
  { currency: 'LTC', network: 'Litecoin', label: 'LTC', symbol: 'Ł', color: '#345d9d' },
  { currency: 'SOL', network: 'Solana', label: 'SOL', symbol: '◎', color: '#9945ff' },
  { currency: 'POL', network: 'Polygon', label: 'POL', symbol: '⬡', color: '#8247e5' },
];

interface WalletTabProps {
  goldBalance: number;
  totalDepositedUsdt: number;
  dailyWithdrawLimitUsd: number;
  withdrawCooldownSeconds: number;
  transactions: WalletTx[];
  treasuryLedger: TreasuryEntry[];
  onSubmitTx: (
    type: 'deposit' | 'withdraw',
    network: WalletNetwork,
    amountUsdt: number,
    address?: string,
    viaTonConnect?: boolean
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
  onGameStateUpdate: (state: ApiGameState) => void;
}

/** Minimum deposit in coin amount for a USD minimum, with a small buffer
 *  so fees/price moves don't drop it below the minimum. Rounded up to
 *  3 significant figures (21.6 DOGE, 3.70 TRX, 0.00231 BNB...). */
function formatMinCoinAmount(minUsd: number, priceUsd: number): string {
  const raw = (minUsd / priceUsd) * 1.03;
  const magnitude = Math.floor(Math.log10(raw));
  const step = Math.pow(10, magnitude - 2);
  const rounded = Math.ceil(raw / step) * step;
  const decimals = Math.max(0, 2 - magnitude);
  return rounded.toFixed(decimals);
}

function truncateAddress(address: string): string {
  if (address.length <= 22) return address;
  return `${address.slice(0, 11)}…${address.slice(-9)}`;
}

function formatHistoryDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) +
    ', ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** Status badge for history cards: Pending (yellow), Completed/Paid
 *  (green), Rejected (red). `completedLabel` is "Credited" for deposits
 *  and "Paid" for withdrawals. */
function StatusBadge({ status, completedLabel }: { status: string; completedLabel: string }) {
  const normalized = status.trim().toLowerCase();
  const style =
    normalized === 'completed'
      ? 'border-emerald-700/40 bg-emerald-500/20 text-emerald-900'
      : normalized === 'rejected'
        ? 'border-rose-700/40 bg-rose-500/20 text-rose-900'
        : 'border-yellow-700/40 bg-yellow-400/25 text-yellow-950';
  const label =
    normalized === 'completed' ? completedLabel : normalized === 'rejected' ? 'Rejected' : 'Pending';
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider ${style}`}
    >
      {label}
    </span>
  );
}

const EXPLORERS: Record<string, string> = {
  BEP20: 'https://bscscan.com/tx/',
  Polygon: 'https://polygonscan.com/tx/',
  TON: 'https://tonviewer.com/transaction/',
  TRC20: 'https://tronscan.org/#/transaction/',
  Solana: 'https://solscan.io/tx/',
};

export function WalletTab({
  goldBalance,
  totalDepositedUsdt,
  dailyWithdrawLimitUsd,
  withdrawCooldownSeconds,
  treasuryLedger,
  onSubmitTx,
  onGameStateUpdate,
}: WalletTabProps) {
  const [mode, setMode] = useState<'deposit' | 'withdraw'>('deposit');
  const [network, setNetwork] = useState<WalletNetwork>('USDT-TON');
  const [amount, setAmount] = useState('1.5');
  const [withdrawAddr, setWithdrawAddr] = useState('');
  const [feedback, setFeedback] = useState<{ text: string; isError?: boolean } | null>(null);
  const [showDepositPopup, setShowDepositPopup] = useState(false);
  const [depositOption, setDepositOption] = useState<DepositOption>(DEPOSIT_OPTIONS[0]);
  const [depositAddress, setDepositAddress] = useState<string | null>(null);
  const [addressLoading, setAddressLoading] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [history, setHistory] = useState<ApiWalletHistory | null>(null);
  const [tonWalletAddress, setTonWalletAddress] = useState<string | null>(null);
  const [useTonWallet, setUseTonWallet] = useState(false);

  const handleTonWalletChange = useCallback((address: string | null) => {
    setTonWalletAddress(address);
    if (!address) setUseTonWallet(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    getWalletHistoryApi(20)
      .then((res) => { if (!cancelled) setHistory(res); })
      .catch(() => { if (!cancelled) setHistory({ deposits: [], withdrawals: [] }); });
    return () => { cancelled = true; };
  }, [mode, totalDepositedUsdt]);

  useEffect(() => {
    if (mode !== 'deposit') return;
    let cancelled = false;
    setAddressLoading(true);
    setAddressError(null);
    setDepositAddress(null);
    getDepositAddressApi(depositOption.currency, depositOption.network)
      .then((res) => {
        if (!cancelled) setDepositAddress(res.address);
      })
      .catch((err) => {
        if (!cancelled) {
          setAddressError(
            err instanceof Error ? err.message : 'Could not load deposit address.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setAddressLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, depositOption]);

useEffect(() => {
    if (mode !== 'deposit') return;
    let cancelled = false;
    getPricesApi()
      .then((res) => {
        if (!cancelled && res.prices) setPrices(res.prices);
      })
      .catch(() => {
        // Prices are optional; the minimum text falls back to dollars.
      });
    return () => {
      cancelled = true;
    };
  }, [mode]);

  const handleCopyAddress = async () => {
    if (!depositAddress) return;
    try {
      await navigator.clipboard.writeText(depositAddress);
    } catch {
      // Clipboard may be unavailable in some webviews.
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const usdtEstimate = (goldBalance / WITHDRAW_GOLD_PER_USDT).toFixed(2);
  const parsedAmount = Number(amount) || 0;
  const withdrawGoldCost = Math.round(parsedAmount * WITHDRAW_GOLD_PER_USDT);
  const viaTonConnect = network === 'USDT-TON' && useTonWallet && !!tonWalletAddress;
  // Connected-wallet TON payouts are fee-free; other paths keep their fee.
  const networkFeeUsd = viaTonConnect ? 0 : network === 'USDT-Polygon' ? 0.2 : 0.25;
  const netReceiveUsd = Math.max(parsedAmount - networkFeeUsd, 0);
  const fmtUsd = (v: number) => `$${v.toFixed(2)}`;
  const isCooldownActive = withdrawCooldownSeconds > 0;
  const latestTreasury = treasuryLedger[0];
  const maxWithdrawUsd = Math.floor(
    Math.min(dailyWithdrawLimitUsd, goldBalance / WITHDRAW_GOLD_PER_USDT)
  );

  const handleSubmit = async () => {
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFeedback({ text: 'Enter a valid USDT amount', isError: true });
      window.setTimeout(() => setFeedback(null), 2400);
      return;
    }
    if (mode === 'deposit' && parsedAmount < MIN_DEPOSIT_USDT) {
      setFeedback({ text: 'Minimum deposit is $1.00 USDT', isError: true });
      window.setTimeout(() => setFeedback(null), 2400);
      return;
    }
    if (mode === 'withdraw' && totalDepositedUsdt < MIN_DEPOSIT_FOR_WITHDRAW_USDT) {
      setShowDepositPopup(true);
      return;
    }
    const effectiveAddress = viaTonConnect ? (tonWalletAddress ?? '') : withdrawAddr.trim();
    if (mode === 'withdraw' && effectiveAddress.length < 6) {
      setFeedback({ text: `Enter a valid ${network} wallet address`, isError: true });
      window.setTimeout(() => setFeedback(null), 2400);
      return;
    }

    const res = await onSubmitTx(mode, network, parsedAmount, effectiveAddress, viaTonConnect);
    if (res.ok) {
      setFeedback({
        text:
          mode === 'deposit'
            ? `Deposited $${parsedAmount} (${(parsedAmount * DEPOSIT_GOLD_PER_USDT).toLocaleString()} G)`
            : `Withdrawal of $${parsedAmount} (${withdrawGoldCost.toLocaleString()} G) queued`,
      });
    } else {
      setFeedback({ text: res.error ?? 'Transaction rejected', isError: true });
    }
    window.setTimeout(() => setFeedback(null), 2800);
  };

  return (
    <div className="space-y-2.5 max-h-[310px] overflow-y-auto pirate-scroll pr-0.5 pb-1">
      {/* Balance card */}
      <div className="wood-plank rounded-2xl px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-widest text-amber-200/85">
            <Wallet className="h-3.5 w-3.5" />
            Gold Balance
          </span>
          <span className="flex items-center gap-1 rounded-full bg-black/25 px-2 py-0.5 text-[10px] font-extrabold text-cyan-200 tabular-nums">
            <Clock className="h-3 w-3" />
            {isCooldownActive
              ? `Cooldown ${formatCooldownHMS(withdrawCooldownSeconds)}`
              : 'Withdrawals ready'}
          </span>
        </div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="flex items-center gap-1.5 font-display text-[26px] leading-none text-amber-100 text-outline-dark tabular-nums">
            <Coins className="h-5 w-5 text-amber-300" />
            {Math.floor(goldBalance).toLocaleString()} G
          </span>
          <span className="text-xs font-extrabold text-amber-200/85 tabular-nums">
            ≈ ${usdtEstimate}
          </span>
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-black/25 px-2.5 py-1.5">
            <p className="text-[9px] font-extrabold uppercase tracking-wider text-amber-200/70">
              Withdrawable
            </p>
            <p className="font-display text-sm text-amber-100 tabular-nums">≈ ${usdtEstimate}</p>
          </div>
          <div className="rounded-xl bg-black/25 px-2.5 py-1.5">
            <p className="text-[9px] font-extrabold uppercase tracking-wider text-amber-200/70">
              Daily Limit
            </p>
            <p className="font-display text-sm text-amber-100 tabular-nums">
              {`$${dailyWithdrawLimitUsd} USDT`}
            </p>
          </div>
        </div>
      </div>

      {/* Mode segmented control */}
      <div className="grid grid-cols-2 gap-1 rounded-2xl wood-plank-dark p-1">
        {(['deposit', 'withdraw'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => {
              setMode(tab);
              setAmount(tab === 'deposit' ? '1.5' : '1');
            }}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl font-display text-[13px] uppercase tracking-wide transition-all cursor-pointer ${
              mode === tab
                ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow-[0_2px_8px_rgba(0,0,0,0.45)]'
                : 'text-amber-100/75 active:bg-white/5'
            }`}
          >
            {tab === 'deposit' ? (
              <ArrowDownLeft className="h-4 w-4" />
            ) : (
              <ArrowUpRight className="h-4 w-4" />
            )}
            {tab}
          </button>
        ))}
      </div>

      {/* Deposit or Withdraw panel */}
      <div className="scroll-badge rounded-2xl p-3 text-amber-950">
        <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold text-amber-900">
          <span>
            {mode === 'deposit' ? 'Top up your Gold' : 'Cash out your Gold'}
          </span>
          <span className="rounded-full bg-amber-950/10 px-2 py-0.5 tabular-nums">
            {mode === 'deposit'
              ? `$1 = ${DEPOSIT_GOLD_PER_USDT.toLocaleString()} G`
              : `${WITHDRAW_GOLD_PER_USDT.toLocaleString()} G = $1`}
          </span>
        </div>

        {mode === 'deposit' ? (
          <div className="mt-2.5 space-y-2.5">
            <Suspense
              fallback={
                <div className="rounded-2xl border-2 border-cyan-700/40 bg-cyan-500/10 px-3 py-3 text-center text-[11px] font-bold text-cyan-950/75">
                  Loading TON wallet...
                </div>
              }
            >
              <TonWalletSection
                variant="deposit"
                onGameStateUpdate={onGameStateUpdate}
                onWalletChange={handleTonWalletChange}
              />
            </Suspense>

            <p className="text-center text-[10px] font-extrabold uppercase tracking-widest text-amber-900/60">
              — or deposit with other currencies —
            </p>

            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-widest text-amber-900/80">
                Currency
              </p>
              <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                {DEPOSIT_OPTIONS.filter(
                  (opt, i, arr) => arr.findIndex((o) => o.label === opt.label) === i
                ).map((opt) => {
                  const selected = opt.label === depositOption.label;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() =>
                        setDepositOption(
                          DEPOSIT_OPTIONS.find((o) => o.label === opt.label) ?? opt
                        )
                      }
                      className={`flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-xl border-2 px-0.5 py-2 transition-all active:scale-95 cursor-pointer ${
                        selected
                          ? 'border-amber-600 bg-amber-300/80 shadow-[0_0_0_2px_rgba(217,119,6,0.45),0_4px_10px_rgba(146,64,14,0.35)]'
                          : 'border-amber-800/25 bg-white/55'
                      }`}
                    >
                      <span
                        className="flex h-8 w-8 items-center justify-center rounded-full text-sm font-extrabold text-white shadow-inner"
                        style={{ backgroundColor: opt.color }}
                      >
                        {opt.symbol}
                      </span>
                      <span className="text-[11px] font-extrabold leading-none text-amber-950">
                        {opt.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-widest text-amber-900/80">
                Network
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {DEPOSIT_OPTIONS.filter((opt) => opt.label === depositOption.label).map(
                  (opt) => {
                    const selected = opt.network === depositOption.network;
                    return (
                      <button
                        key={opt.network}
                        type="button"
                        onClick={() => setDepositOption(opt)}
                        className={`flex min-h-[44px] flex-col items-center justify-center rounded-full border-2 px-3.5 py-1 transition-all active:scale-95 cursor-pointer ${
                          selected
                            ? 'border-amber-600 bg-amber-300/80 shadow-[0_0_0_2px_rgba(217,119,6,0.45),0_4px_10px_rgba(146,64,14,0.35)]'
                            : 'border-amber-800/25 bg-white/55'
                        }`}
                      >
                        <span className="text-[11px] font-extrabold leading-tight text-amber-950">
                          {opt.network}
                        </span>
                        {NETWORK_HINTS[opt.network] &&
                          NETWORK_HINTS[opt.network] !== opt.network && (
                            <span className="text-[8px] font-bold leading-tight text-amber-900/70">
                              {NETWORK_HINTS[opt.network]}
                            </span>
                          )}
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            {/* QR + address card */}
            <div className="rounded-2xl border border-amber-800/30 bg-white/70 px-3 py-3">
              <p className="text-center font-display text-xs text-amber-950">
                {depositOption.label} · {depositOption.network}
              </p>
              <div className="mt-2 flex justify-center">
                {depositAddress ? (
                  <div className="rounded-xl bg-white p-2 shadow-[0_2px_10px_rgba(120,72,20,0.25)]">
                    <QRCodeSVG value={depositAddress} size={124} />
                  </div>
                ) : (
                  <div className="flex h-[140px] w-[140px] items-center justify-center rounded-xl bg-amber-950/10 text-center text-[10px] font-bold text-amber-900/70">
                    {addressLoading ? 'Loading...' : 'QR'}
                  </div>
                )}
              </div>
              {addressLoading && (
                <p className="mt-2 text-center text-[11px] font-bold text-amber-900/75">
                  Loading your deposit address...
                </p>
              )}
              {addressError && (
                <p className="mt-2 text-center text-[11px] font-bold text-rose-700">
                  {addressError}
                </p>
              )}
              {depositAddress && (
                <>
                  <p
                    title={depositAddress}
                    className="mt-2.5 break-all text-center font-mono text-[11px] font-bold leading-snug text-amber-950"
                  >
                    {truncateAddress(depositAddress)}
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyAddress}
                    className="mt-2 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-b from-amber-300 to-amber-500 font-display text-[13px] text-amber-950 shadow active:scale-[0.98] cursor-pointer"
                  >
                    {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    {copied ? 'Copied' : 'Copy address'}
                  </button>
                  <p className="mt-2.5 flex items-start gap-1.5 rounded-lg bg-amber-500/15 px-2 py-1.5 text-[10px] font-bold leading-snug text-amber-900">
                    <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0 text-amber-700" />
                    <span>
                      Send at least{' '}
                      <b>
                        {(() => {
                          const minUsd =
                            depositOption.currency === 'USDT' && depositOption.network === 'TRC20'
                              ? 5
                              : 1;
                          const priceKey =
                            depositOption.currency === 'TON' ? 'GRAM' : depositOption.currency;
                          const price = prices[priceKey];
                          if (depositOption.currency === 'USDT') {
                            return `${minUsd} USDT (~$${minUsd})`;
                          }
                          if (price && price > 0) {
                            return `${formatMinCoinAmount(minUsd, price)} ${depositOption.label} (~$${minUsd})`;
                          }
                          return `$${minUsd} worth of ${depositOption.label}`;
                        })()}
                      </b>{' '}
                      on the{' '}
                      <b>{depositOption.network}</b> network only. Sending on the wrong
                      network will lose your funds.
                    </span>
                  </p>
                </>
              )}
            </div>

            <p className="text-center text-[10px] font-bold text-amber-900/75">
              Gold is credited automatically once confirmed on the network — this screen
              refreshes by itself.
            </p>

            {/* Deposit history stats */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-amber-800/25 bg-white/60 px-3 py-2 text-center">
                <p className="text-[9px] font-extrabold uppercase tracking-wider text-amber-900/70">
                  Credited all-time
                </p>
                <p className="font-display text-base text-emerald-800 tabular-nums">
                  ${totalDepositedUsdt.toFixed(2)}
                </p>
              </div>
              <div className="rounded-xl border border-amber-800/25 bg-white/60 px-3 py-2 text-center">
                <p className="text-[9px] font-extrabold uppercase tracking-wider text-amber-900/70">
                  Pending
                </p>
                <p className="font-display text-base text-amber-950 tabular-nums">
                  $
                  {(history?.deposits
                    .filter((d) => d.status === 'Pending')
                    .reduce((sum, d) => sum + d.amount_usd, 0) ?? 0
                  ).toFixed(2)}
                </p>
              </div>
            </div>

            {latestTreasury && (
              <p className="text-[9px] font-extrabold text-amber-900/70 text-center tabular-nums">
                Treasury Split (70/10/20): ${latestTreasury.prizePoolUsdt.toFixed(2)} Prize • $
                {latestTreasury.referralPoolUsdt.toFixed(2)} Ref • $
                {latestTreasury.adminMarginUsdt.toFixed(2)} Margin
              </p>
            )}

            {/* Deposit History */}
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-widest text-amber-900/80">
                Deposit History
              </p>
              <div className="mt-1.5 space-y-1.5">
                {history === null && (
                  <p className="rounded-xl border border-amber-800/25 bg-white/55 px-3 py-2 text-center text-[11px] font-bold text-amber-900/70">
                    Loading...
                  </p>
                )}
                {history !== null && history.deposits.length === 0 && (
                  <p className="rounded-xl border border-amber-800/25 bg-white/55 px-3 py-2 text-center text-[11px] font-bold text-amber-900/70">
                    No deposits yet.
                  </p>
                )}
                {history?.deposits.map((d) => (
                  <div key={d.id} className="rounded-xl border border-amber-800/25 bg-white/60 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[11px] font-extrabold text-amber-950">
                          {d.currency} · {d.network}
                        </p>
                        <p className="text-[10px] font-bold text-amber-900/70 tabular-nums">
                          {formatHistoryDate(d.created_at)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <div className="text-right">
                          <p className="font-display text-[13px] text-emerald-800 tabular-nums">
                            +${d.amount_usd.toFixed(2)}
                          </p>
                          <p className="text-[10px] font-bold text-amber-900/70 tabular-nums">
                            {d.status === 'Completed'
                              ? `+${Math.floor(d.gold_credited).toLocaleString()} G`
                              : d.status === 'Rejected'
                                ? 'No Gold credited'
                                : 'Gold not credited yet'}
                          </p>
                        </div>
                        <StatusBadge status={d.status} completedLabel="Credited" />
                      </div>
                    </div>
                    {d.status_detail && (
                      <p className="mt-1 text-[10px] font-bold text-amber-900/75">{d.status_detail}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-2.5 space-y-2.5">
            {/* Network toggle */}
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-widest text-amber-900/80">
                Payout Network
              </p>
              <div className="mt-1 grid grid-cols-3 gap-1.5">
                {(['USDT-BEP20', 'USDT-TON', 'USDT-Polygon'] as const).map((net) => (
                  <button
                    key={net}
                    type="button"
                    onClick={() => setNetwork(net)}
                    className={`min-h-[44px] rounded-xl border-2 font-display text-xs transition-all active:scale-[0.98] cursor-pointer ${
                      network === net
                        ? 'border-cyan-600 bg-cyan-500/25 text-cyan-950 shadow-[0_0_0_2px_rgba(8,145,178,0.35)]'
                        : 'border-amber-800/25 bg-white/55 text-amber-900/75'
                    }`}
                  >
                    {net === 'USDT-BEP20' ? 'USDT · BEP20' : net === 'USDT-TON' ? 'USDT · TON' : 'USDT · Polygon'}
                  </button>
                ))}
              </div>
            </div>

            {network === 'USDT-TON' && (
              <>
                <Suspense
                  fallback={
                    <div className="rounded-2xl border-2 border-cyan-700/40 bg-cyan-500/10 px-3 py-3 text-center text-[11px] font-bold text-cyan-950/75">
                      Loading TON wallet...
                    </div>
                  }
                >
                  <TonWalletSection
                        variant="withdraw"
                    onGameStateUpdate={onGameStateUpdate}
                    onWalletChange={handleTonWalletChange}
                  />
                </Suspense>
                {tonWalletAddress && (
                  <button
                    type="button"
                    onClick={() => setUseTonWallet((v) => !v)}
                    className={`flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-2 font-display text-[12px] transition-all active:scale-[0.98] cursor-pointer ${
                      useTonWallet
                        ? 'border-emerald-600 bg-emerald-500/20 text-emerald-950'
                        : 'border-cyan-700/40 bg-white/55 text-cyan-950'
                    }`}
                  >
                    {useTonWallet ? <Check className="h-4 w-4" /> : <Wallet className="h-4 w-4" />}
                    {useTonWallet
                      ? 'Withdrawing to connected wallet — No fee'
                      : 'Withdraw to connected wallet — No fee'}
                  </button>
                )}
              </>
            )}

            <div>
              <label className="block text-[10px] font-extrabold uppercase tracking-widest text-amber-900/80">
                Your {network} address
              </label>
              <input
                type="text"
                value={viaTonConnect ? (tonWalletAddress ?? '') : withdrawAddr}
                onChange={(e) => setWithdrawAddr(e.target.value)}
                disabled={viaTonConnect}
                placeholder={`Your ${network} address...`}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-amber-800/35 bg-white/85 px-3 font-mono text-xs font-bold text-amber-950 outline-none focus:border-amber-600 disabled:opacity-70"
              />
              {viaTonConnect && (
                <p className="mt-1 text-[10px] font-bold text-emerald-800">
                  No fee on this withdrawal — you receive the full amount.
                </p>
              )}
            </div>

            <div>
              <label className="block text-[10px] font-extrabold uppercase tracking-widest text-amber-900/80">
                Amount (USDT)
              </label>
              <div className="mt-1 flex items-stretch gap-2">
                <input
                  type="number"
                  min="1"
                  step="1"
                  max={dailyWithdrawLimitUsd}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-amber-800/35 bg-white/85 px-3 text-base font-extrabold text-amber-950 outline-none focus:border-amber-600 tabular-nums"
                  placeholder="USDT"
                />
                <button
                  type="button"
                  disabled={maxWithdrawUsd <= 0}
                  onClick={() => setAmount(String(maxWithdrawUsd))}
                  className="min-h-[44px] shrink-0 rounded-xl border-2 border-amber-700/50 bg-amber-300/70 px-3.5 font-display text-xs text-amber-950 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  MAX
                </button>
              </div>
              <p className="mt-1.5 text-[11px] font-bold text-amber-900/85 tabular-nums">
                {parsedAmount > 0
                  ? `$${parsedAmount} = ${withdrawGoldCost.toLocaleString()} G will be deducted`
                  : `Enter an amount — ${WITHDRAW_GOLD_PER_USDT.toLocaleString()} G = $1`}
              </p>
            </div>

            <ul className="space-y-1 rounded-xl border border-amber-800/25 bg-white/55 px-3 py-2 text-[10px] font-bold text-amber-900/85 tabular-nums">
              <li className="flex items-center justify-between">
                <span>Minimum withdrawal</span>
                <span>{`$1 (${WITHDRAW_GOLD_PER_USDT.toLocaleString()} G)`}</span>
              </li>
              <li className="flex items-center justify-between">
                <span>Network fee</span>
                <span>{fmtUsd(networkFeeUsd)}</span>
              </li>
              <li className="flex items-center justify-between text-[11px] text-cyan-950">
                <span>You receive</span>
                <span>{fmtUsd(netReceiveUsd)} USDT</span>
              </li>
              <li className="flex items-center justify-between">
                <span>Daily limit</span>
                <span>{`$${dailyWithdrawLimitUsd} USDT`}</span>
              </li>
              <li className="flex items-center justify-between">
                <span>Withdrawable now</span>
                <span>≈ ${usdtEstimate}</span>
              </li>
              <li className="flex items-center justify-between">
                <span>Status</span>
                <span>
                  {isCooldownActive
                    ? `Cooldown ${formatCooldownHMS(withdrawCooldownSeconds)}`
                    : 'Ready'}
                </span>
              </li>
            </ul>

            <button
              type="button"
              disabled={isCooldownActive}
              onClick={handleSubmit}
              className="flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-b from-amber-300 to-amber-500 font-display text-sm text-amber-950 shadow border border-amber-700/40 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <ArrowUpRight className="h-4 w-4" />
              {isCooldownActive
                ? `COOLDOWN ${formatCooldownHMS(withdrawCooldownSeconds)}`
                : `WITHDRAW (${withdrawGoldCost.toLocaleString()} G)`}
            </button>

            {/* Withdrawal History */}
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-widest text-amber-900/80">
                Withdrawal History
              </p>
              <div className="mt-1.5 space-y-1.5">
                {history === null && (
                  <p className="rounded-xl border border-amber-800/25 bg-white/55 px-3 py-2 text-center text-[11px] font-bold text-amber-900/70">
                    Loading...
                  </p>
                )}
                {history !== null && history.withdrawals.length === 0 && (
                  <p className="rounded-xl border border-amber-800/25 bg-white/55 px-3 py-2 text-center text-[11px] font-bold text-amber-900/70">
                    No withdrawals yet.
                  </p>
                )}
                {history?.withdrawals.map((w) => (
                  <div key={w.id} className="rounded-xl border border-amber-800/25 bg-white/60 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[11px] font-extrabold text-amber-950">
                          USDT · {w.network}
                        </p>
                        <p className="text-[10px] font-bold text-amber-900/70 tabular-nums">
                          {formatHistoryDate(w.created_at)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <div className="text-right">
                          <p className="font-display text-[13px] text-amber-950 tabular-nums">
                            -${w.amount_usd.toFixed(2)}
                          </p>
                          <p className="text-[10px] font-bold text-amber-900/70 tabular-nums">
                            {w.status === 'Rejected'
                              ? `${Math.floor(w.gold_deducted).toLocaleString()} G returned`
                              : `Fee $${w.fee_usd.toFixed(2)} • Received $${w.net_received_usd.toFixed(2)}`}
                          </p>
                        </div>
                        <StatusBadge status={w.status} completedLabel="Paid" />
                      </div>
                    </div>
                    {w.status === 'Rejected' && (
                      <p className="mt-1 text-[10px] font-bold text-rose-900/85">
                        Withdrawal rejected — your Gold was returned to your balance.
                        {w.reject_reason ? ` Reason: ${w.reject_reason}` : ''}
                      </p>
                    )}
                    {w.status === 'Completed' && w.tx_hash && EXPLORERS[w.network] && (
                      <a
                        href={`${EXPLORERS[w.network]}${w.tx_hash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 block truncate font-mono text-[10px] font-bold text-cyan-800 underline"
                      >
                        Tx: {w.tx_hash.slice(0, 10)}…{w.tx_hash.slice(-8)}
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {feedback && (
          <p
            className={`mt-2.5 rounded-lg px-2 py-1.5 text-center text-[11px] font-extrabold ${
              feedback.isError
                ? 'bg-rose-500/15 text-rose-800'
                : 'bg-emerald-500/15 text-emerald-900'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>

      {showDepositPopup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-6">
          <div className="wood-plank w-full max-w-[300px] rounded-2xl p-4 text-center space-y-3">
            <ShieldAlert className="mx-auto h-8 w-8 text-amber-300" />
            <p className="font-display text-sm text-amber-100 text-outline-dark">
              WITHDRAWAL LOCKED
            </p>
            <p className="text-[11px] font-bold text-amber-100/90">
              Deposit at least ${MIN_DEPOSIT_FOR_WITHDRAW_USDT} to unlock
              withdrawals.
            </p>
            <p className="text-[11px] font-extrabold text-cyan-200 tabular-nums">
              Deposited so far: ${totalDepositedUsdt.toFixed(2)} / $
              {MIN_DEPOSIT_FOR_WITHDRAW_USDT}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowDepositPopup(false)}
                className="min-h-[44px] rounded-xl bg-amber-950/60 font-display text-[11px] text-amber-100 active:scale-95 cursor-pointer"
              >
                CLOSE
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDepositPopup(false);
                  setMode('deposit');
                }}
                className="min-h-[44px] rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 font-display text-[11px] text-white text-outline-dark shadow active:scale-95 cursor-pointer"
              >
                DEPOSIT NOW
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

