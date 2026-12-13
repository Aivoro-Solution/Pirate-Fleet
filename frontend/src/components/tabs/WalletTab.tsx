import { ArrowDownLeft, ArrowUpRight, Clock, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { TonConnectButton, useTonAddress, useTonConnectUI } from '@tonconnect/ui-react';
import { buildUsdtTransferPayload, getSenderJettonWallet } from '../../services/ton';
import { DEPOSIT_GOLD_PER_USDT, WITHDRAW_GOLD_PER_USDT } from '../../data/harbors';
import { TreasuryEntry, WalletNetwork, WalletTx } from '../../types/game';
import { formatCooldownHMS, MIN_DEPOSIT_FOR_WITHDRAW_USDT, MIN_DEPOSIT_USDT } from '../../utils/economy';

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
    address?: string
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
  telegramId: number;
  onVerifyTonDeposit: (amountUsdt: number) => Promise<{ ok: boolean; error?: string }>;
}

export function WalletTab({
  goldBalance,
  totalDepositedUsdt,
  dailyWithdrawLimitUsd,
  withdrawCooldownSeconds,
  transactions,
  treasuryLedger,
  onSubmitTx,
  telegramId,
  onVerifyTonDeposit,
}: WalletTabProps) {
  const [tonConnectUI] = useTonConnectUI();
  const tonAddress = useTonAddress();
  const [depositBusy, setDepositBusy] = useState(false);
  const [mode, setMode] = useState<'deposit' | 'withdraw'>('deposit');
  const [network, setNetwork] = useState<WalletNetwork>('USDT-TON');
  const [amount, setAmount] = useState('1.5');
  const [withdrawAddr, setWithdrawAddr] = useState('');
  const [feedback, setFeedback] = useState<{ text: string; isError?: boolean } | null>(null);
  const [showDepositPopup, setShowDepositPopup] = useState(false);

  const usdtEstimate = (goldBalance / WITHDRAW_GOLD_PER_USDT).toFixed(2);
  const parsedAmount = Number(amount) || 0;
  const withdrawGoldCost = Math.round(parsedAmount * WITHDRAW_GOLD_PER_USDT);
  const isCooldownActive = withdrawCooldownSeconds > 0;
  const latestTreasury = treasuryLedger[0];

  const handleTonDeposit = async () => {
    if (!tonAddress) {
      setFeedback({ text: 'Pehle TON wallet connect karo', isError: true });
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount < MIN_DEPOSIT_USDT) {
      setFeedback({ text: 'Minimum deposit is $1.00 USDT', isError: true });
      return;
    }
    setDepositBusy(true);
    setFeedback({ text: 'Wallet me payment confirm karo...' });
    try {
      const jettonWallet = await getSenderJettonWallet(tonAddress);
      await tonConnectUI.sendTransaction({
        validUntil: Math.floor(Date.now() / 1000) + 600,
        messages: [
          {
            address: jettonWallet,
            amount: '60000000',
            payload: buildUsdtTransferPayload(parsedAmount, telegramId, tonAddress),
          },
        ],
      });
      setFeedback({ text: 'Payment bhej diya, blockchain par verify ho raha hai...' });
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const res = await onVerifyTonDeposit(parsedAmount);
        if (res.ok) {
          setFeedback({
            text: `Deposited $${parsedAmount} (${(parsedAmount * DEPOSIT_GOLD_PER_USDT).toLocaleString()} G)`,
          });
          setDepositBusy(false);
          return;
        }
        await new Promise((r) => window.setTimeout(r, 5000));
      }
      setFeedback({
        text: 'Deposit abhi verify nahi hua. 1 minute baad phir DEPOSIT dabakar check karo, paisa safe hai.',
        isError: true,
      });
    } catch (err) {
      setFeedback({
        text: err instanceof Error ? err.message : 'Payment cancel / fail ho gaya',
        isError: true,
      });
    }
    setDepositBusy(false);
  };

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
    if (mode === 'withdraw' && withdrawAddr.trim().length < 6) {
      setFeedback({ text: `Enter a valid ${network} wallet address`, isError: true });
      window.setTimeout(() => setFeedback(null), 2400);
      return;
    }

    const res = await onSubmitTx(mode, network, parsedAmount, withdrawAddr.trim());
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
    <div className="space-y-2 max-h-[310px] overflow-y-auto pirate-scroll pr-0.5">
      {/* Withdrawal Protection Summary Banner */}
      <div className="wood-plank flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5">
        <div className="flex items-center gap-1.5">
          <ShieldAlert className="h-3.5 w-3.5 text-amber-300 shrink-0" />
          <span className="font-display text-[11px] text-amber-100 text-outline-dark">
            Daily Limit: ${dailyWithdrawLimitUsd} USDT
          </span>
        </div>
        <span className="flex items-center gap-1 text-[10px] font-extrabold text-cyan-200 tabular-nums">
          <Clock className="h-3 w-3" />
          {isCooldownActive
            ? `Cooldown ${formatCooldownHMS(withdrawCooldownSeconds)}`
            : 'Ready (Min $1 / 50k G)'}
        </span>
      </div>

      {/* Mode & Network Switch (USDT-BEP20 / USDT-TON) */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="grid grid-cols-2 rounded-xl wood-plank-dark p-1 flex-1">
          {(['deposit', 'withdraw'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setMode(tab);
                setAmount(tab === 'deposit' ? '1.5' : '1');
              }}
              className={`rounded-lg py-1 font-display text-[11px] uppercase transition-all cursor-pointer ${
                mode === tab
                  ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow'
                  : 'text-amber-100/80'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="flex gap-1">
          {(['USDT-BEP20', 'USDT-TON'] as const).map((net) => (
            <button
              key={net}
              type="button"
              onClick={() => setNetwork(net)}
              className={`rounded-lg px-2 py-1 font-display text-[10px] border transition-all cursor-pointer ${
                network === net
                  ? 'bg-cyan-400/25 border-cyan-300 text-cyan-100'
                  : 'bg-amber-950/50 border-amber-800/60 text-amber-200/70'
              }`}
            >
              {net === 'USDT-BEP20' ? 'BEP20' : 'TON'}
            </button>
          ))}
        </div>
      </div>

      {/* Deposit or Withdraw Form */}
      <div className="scroll-badge rounded-xl p-2.5 text-amber-950 space-y-2">
        <div className="flex items-center justify-between text-[11px] font-extrabold text-amber-900">
          <span>Withdrawable: ≈ ${usdtEstimate}</span>
          <span>
            {mode === 'deposit'
              ? `$1 = ${DEPOSIT_GOLD_PER_USDT.toLocaleString()} G (Min $1)`
              : `${WITHDRAW_GOLD_PER_USDT.toLocaleString()} G = $1`}
          </span>
        </div>

        {mode === 'deposit' ? (
          <>
            <div className="flex items-center justify-center">
              <TonConnectButton />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="1"
                step="0.5"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-24 rounded-lg border border-amber-800/40 bg-white/75 px-2 py-1 text-xs font-extrabold text-amber-950 outline-none"
                placeholder="USDT"
              />
              <button
                type="button"
                disabled={depositBusy || !tonAddress}
                onClick={handleTonDeposit}
                className="flex-1 rounded-lg bg-gradient-to-b from-emerald-400 to-emerald-600 py-1.5 font-display text-xs text-white text-outline-dark shadow active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {depositBusy
                  ? 'PROCESSING...'
                  : tonAddress
                    ? `DEPOSIT $${parsedAmount || 0} USDT (TON)`
                    : 'WALLET CONNECT KARO'}
              </button>
            </div>
            <p className="text-[9px] font-extrabold text-amber-900/75 text-center">
              USDT (TON network) se deposit hoga, blockchain verify ke baad Gold milega.
            </p>
            {latestTreasury && (
              <p className="text-[9px] font-extrabold text-amber-900/75 text-center">
                Treasury Split (70/10/20): ${latestTreasury.prizePoolUsdt.toFixed(2)} Prize • $
                {latestTreasury.referralPoolUsdt.toFixed(2)} Ref • $
                {latestTreasury.adminMarginUsdt.toFixed(2)} Margin
              </p>
            )}
          </>
        ) : (
          <div className="space-y-1.5">
            <input
              type="text"
              value={withdrawAddr}
              onChange={(e) => setWithdrawAddr(e.target.value)}
              placeholder={`Your ${network} address...`}
              className="w-full rounded-lg border border-amber-800/40 bg-white/80 px-2.5 py-1 text-xs font-bold text-amber-950 outline-none"
            />
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="1"
                step="1"
                max={dailyWithdrawLimitUsd}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-20 rounded-lg border border-amber-800/40 bg-white/80 px-2 py-1 text-xs font-extrabold text-amber-950 outline-none"
                placeholder="USDT"
              />
              <button
                type="button"
                disabled={isCooldownActive}
                onClick={handleSubmit}
                className="flex-1 rounded-lg bg-gradient-to-b from-amber-300 to-amber-500 py-1.5 font-display text-xs text-amber-950 shadow border border-amber-700/40 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isCooldownActive
                  ? `COOLDOWN ${formatCooldownHMS(withdrawCooldownSeconds)}`
                  : `WITHDRAW (${withdrawGoldCost.toLocaleString()} G)`}
              </button>
            </div>
          </div>
        )}

        {feedback && (
          <p
            className={`text-center text-[11px] font-extrabold ${
              feedback.isError ? 'text-rose-700' : 'text-emerald-800'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>

      {/* Recent Transactions */}
      <div className="space-y-1">
        {transactions.slice(0, 2).map((tx) => (
          <div
            key={tx.id}
            className="wood-plank-dark flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px]"
          >
            <div className="flex items-center gap-1.5">
              {tx.type === 'deposit' ? (
                <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <ArrowUpRight className="h-3.5 w-3.5 text-amber-300" />
              )}
              <span className="font-bold text-amber-100 capitalize">
                {tx.type} ({tx.network}) • {tx.status}
              </span>
            </div>
            <span className="font-display text-amber-200 tabular-nums">
              {tx.type === 'deposit' ? '+' : '-'}${tx.amountUsdt.toFixed(2)}
            </span>
          </div>
        ))}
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
                className="rounded-lg bg-amber-950/60 py-2 font-display text-[11px] text-amber-100 active:scale-95 cursor-pointer"
              >
                CLOSE
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDepositPopup(false);
                  setMode('deposit');
                }}
                className="rounded-lg bg-gradient-to-b from-emerald-400 to-emerald-600 py-2 font-display text-[11px] text-white text-outline-dark shadow active:scale-95 cursor-pointer"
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
