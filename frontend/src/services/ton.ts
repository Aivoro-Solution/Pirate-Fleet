import { Address, beginCell, toNano } from '@ton/core';

// Game deposit wallet (USDT on TON) and official USDT jetton master.
export const GAME_TON_WALLET =
  'UQAzlLbQPqQl2SMDfQN2zOiuTu3bSxtz5ggD9WfyF0pIU298';
export const USDT_JETTON_MASTER =
  'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
const USDT_JETTON_MASTER_RAW =
  '0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe';

/** Resolve the sender's USDT jetton wallet address via TonAPI. */
export async function getSenderJettonWallet(ownerAddress: string): Promise<string> {
  const res = await fetch(
    `https://tonapi.io/v2/accounts/${ownerAddress}/jettons`
  );
  if (!res.ok) throw new Error('Wallet check failed');
  const data = await res.json();
  const balance = (data.balances ?? []).find(
    (b: { jetton?: { address?: string } }) =>
      (b.jetton?.address ?? '').toLowerCase() === USDT_JETTON_MASTER_RAW
  );
  const walletAddress = balance?.wallet_address?.address;
  if (!walletAddress) {
    throw new Error('No USDT found in this wallet. Send USDT (TON) to this wallet first.');
  }
  return walletAddress as string;
}

/** Build a jetton transfer payload: USDT -> game wallet, comment PF:<telegram_id>. */
export function buildUsdtTransferPayload(
  amountUsdt: number,
  telegramId: number,
  responseAddress: string
): string {
  const amountMicro = BigInt(Math.round(amountUsdt * 1_000_000));
  const comment = beginCell()
    .storeUint(0, 32)
    .storeStringTail(`PF:${telegramId}`)
    .endCell();
  const body = beginCell()
    .storeUint(0xf8a7ea5, 32) // jetton transfer op
    .storeUint(0, 64) // query_id
    .storeCoins(amountMicro)
    .storeAddress(Address.parse(GAME_TON_WALLET))
    .storeAddress(Address.parse(responseAddress))
    .storeBit(false) // no custom payload
    .storeCoins(toNano('0.01')) // forward amount so comment is delivered
    .storeBit(true) // forward payload in ref
    .storeRef(comment)
    .endCell();
  return body.toBoc().toString('base64');
}
