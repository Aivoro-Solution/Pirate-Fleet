import { Address, beginCell, toNano } from '@ton/core';
import {
  TonConnectUIProvider,
  useTonConnectUI,
  useTonWallet,
} from '@tonconnect/ui-react';
import { Check, Coins, Unplug, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  ApiError,
  ApiGameState,
  createTonDepositIntentApi,
  verifyTonDepositApi,
} from '../../services/api';
import { DEPOSIT_GOLD_PER_USDT } from '../../data/harbors';
import { triggerHaptic } from '../../services/telegram';

const MANIFEST_URL = 'https://piratefleet.space/tonconnect-manifest.json';

interface TonWalletSectionProps {
  isOwner?: boolean;
  variant: 'deposit' | 'withdraw';
  onGameStateUpdate: (state: ApiGameState) => void;
  onWalletChange: (address: string | null) => void;
}

function truncateAddress(address: string): string {
  if (address.length <= 22) return address;
  return `${address.slice(0, 11)}…${address.slice(-9)}`;
}

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

function TonWalletInner({ isOwner = false, variant, onGameStateUpdate, onWalletChange }: TonWalletSectionProps) {
  const [tonConnectUI] = useTonConnectUI();
  const wallet = useTonWallet();
  const [amount, setAmount] = useState('1');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; isError?: boolean } | null>(null);

  const walletAddress = wallet?.account.address ?? null;

  useEffect(() => {
    onWalletChange(walletAddress);
  }, [walletAddress, onWalletChange]);

  const handlePay = async () => {
    const parsed = Number(amount) || 0;
    if (!walletAddress) {
      await tonConnectUI.openModal();
      return;
    }
    if (!Number.isFinite(parsed) || parsed <= 0 || (!isOwner && parsed < 1)) {
      setStatus({
        text: isOwner ? 'Enter a valid USDT amount' : 'Minimum deposit is $1.00 USDT',
        isError: true,
      });
      return;
    }
    setBusy(true);
    setStatus({ text: 'Preparing your deposit...' });
    try {
      const intent = await createTonDepositIntentApi(walletAddress, parsed);
      const nanoAmount = BigInt(Math.round(intent.amount_usdt * 1_000_000));
      const payload = beginCell()
        .storeUint(0x0f8a7ea5, 32) // jetton transfer
        .storeUint(BigInt(Date.now()), 64) // query_id
        .storeCoins(nanoAmount)
        .storeAddress(Address.parse(intent.owner_address))
        .storeAddress(Address.parse(walletAddress)) // response destination
        .storeBit(0) // no custom payload
        .storeCoins(1n) // forward TON amount
        .storeBit(0) // no forward payload
        .endCell();
      setStatus({ text: 'Confirm the payment in your wallet...' });
      await tonConnectUI.sendTransaction({
        validUntil: Math.floor(Date.now() / 1000) + 600,
        messages: [
          {
            address: intent.sender_jetton_wallet,
            amount: toNano('0.05').toString(),
            payload: payload.toBoc().toString('base64'),
          },
        ],
      });
      setStatus({ text: 'Payment sent. Waiting for confirmation...' });
      let credited = false;
      for (let attempt = 0; attempt < 15; attempt++) {
        try {
          const state = await verifyTonDepositApi(intent.intent_id);
          onGameStateUpdate(state);
          credited = true;
          break;
        } catch (err) {
          const retryable =
            err instanceof ApiError && (err.status === 404 || err.status === 502);
          if (!retryable) throw err;
          await sleep(3000);
        }
      }
      if (credited) {
        triggerHaptic('success');
        setStatus({
          text: `Deposit confirmed! ${(parsed * DEPOSIT_GOLD_PER_USDT).toLocaleString()} Gold added.`,
        });
      } else {
        setStatus({
          text: 'Payment is still confirming. Your Gold will appear shortly — reopen the Wallet tab in a minute.',
        });
      }
    } catch (err) {
      triggerHaptic('medium');
      const message =
        err instanceof ApiError
          ? err.message
          : err instanceof Error && /reject|cancel|declin/i.test(err.message)
            ? 'Payment cancelled in your wallet.'
            : 'Payment failed. Please try again.';
      setStatus({ text: message, isError: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border-2 border-cyan-700/40 bg-cyan-500/10 px-3 py-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[11px] font-extrabold text-cyan-950">
          <Wallet className="h-4 w-4 text-cyan-700" />
          TON Wallet
        </p>
        <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-white">
          No fee
        </span>
      </div>

      {!walletAddress ? (
        <>
          <p className="mt-1.5 text-[10px] font-bold leading-snug text-cyan-950/80">
            {variant === 'deposit'
              ? 'No fee — pay with your TON wallet. You receive Gold for the full amount you send.'
              : 'Connect your TON wallet to withdraw USDT-TON with no fee — you receive the full amount.'}
          </p>
          <button
            type="button"
            onClick={() => void tonConnectUI.openModal()}
            className="mt-2 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-b from-sky-400 to-sky-600 font-display text-[13px] text-white shadow active:scale-[0.98] cursor-pointer"
          >
            <Wallet className="h-4 w-4" />
            Connect TON Wallet
          </button>
        </>
      ) : (
        <>
          <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl bg-white/60 px-2.5 py-1.5">
            <span className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] font-bold text-cyan-950">
              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
              <span className="truncate">{truncateAddress(walletAddress)}</span>
            </span>
            <button
              type="button"
              onClick={() => void tonConnectUI.disconnect()}
              className="flex shrink-0 items-center gap-1 rounded-lg bg-cyan-950/10 px-2 py-1 text-[10px] font-extrabold text-cyan-950 active:scale-95 cursor-pointer"
            >
              <Unplug className="h-3 w-3" />
              Disconnect
            </button>
          </div>

          {variant === 'deposit' && (
            <>
              <label className="mt-2.5 block text-[10px] font-extrabold uppercase tracking-widest text-cyan-950/80">
                Amount (USDT on TON)
              </label>
              <input
                type="number"
                min={isOwner ? '0' : '1'}
                step="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-cyan-800/35 bg-white/85 px-3 text-base font-extrabold text-cyan-950 outline-none focus:border-cyan-600 tabular-nums"
                placeholder="USDT"
              />
              <p className="mt-1.5 flex items-center gap-1 text-[11px] font-bold text-cyan-950/85 tabular-nums">
                <Coins className="h-3.5 w-3.5 text-amber-600" />
                You receive{' '}
                {((Number(amount) || 0) * DEPOSIT_GOLD_PER_USDT).toLocaleString()} Gold — no
                fee taken.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePay()}
                className="mt-2 flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-b from-sky-400 to-sky-600 font-display text-sm text-white shadow active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Wallet className="h-4 w-4" />
                {busy ? 'PROCESSING...' : 'PAY WITH TON WALLET'}
              </button>
              <p className="mt-1.5 text-[9px] font-bold leading-snug text-cyan-950/70">
                Your wallet needs USDT on the TON network plus a little GRAM (TON) for the
                network fee. Gold is credited after on-chain confirmation.
              </p>
            </>
          )}
        </>
      )}

      {status && (
        <p
          className={`mt-2 rounded-lg px-2 py-1.5 text-center text-[11px] font-extrabold ${
            status.isError
              ? 'bg-rose-500/15 text-rose-800'
              : 'bg-emerald-500/15 text-emerald-900'
          }`}
        >
          {status.text}
        </p>
      )}
    </div>
  );
}

export default function TonWalletSection(props: TonWalletSectionProps) {
  return (
    <TonConnectUIProvider manifestUrl={MANIFEST_URL}>
      <TonWalletInner {...props} />
    </TonConnectUIProvider>
  );
}
