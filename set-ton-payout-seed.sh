#!/usr/bin/env bash
# Set the TON payout wallet seed phrase for Pirate Fleet auto-payouts.
# The seed is read with a hidden prompt and written only to the backend
# .env (mode 600). It is never printed, logged, or sent anywhere.
set -euo pipefail

ENV_FILE="$HOME/Pirate-Fleet/backend/.env"

echo "Pirate Fleet — TON payout seed setup"
echo "Payout wallet: UQBC3D0mZTtKy0m5HYcwa11ORUCwU6CpgGn1TVWGHz6ukXYq"
echo "Paste the 24-word seed phrase of THIS wallet (input stays hidden):"
read -r -s SEED
echo

WORDS=$(printf '%s' "$SEED" | wc -w)
if [ "$WORDS" -ne 24 ]; then
  echo "Expected 24 words, got $WORDS. Nothing was saved." >&2
  exit 1
fi

# Verify the seed really belongs to the payout wallet before saving.
cd "$HOME/Pirate-Fleet/backend"
MATCH=$(SEED_CHECK="$SEED" ./venv/bin/python - <<'PY'
import asyncio
import os

from pytoniq import LiteBalancer, WalletV4R2, WalletV5R1

from src.services.tonconnect import normalize_ton_address

words = os.environ["SEED_CHECK"].split()
target = normalize_ton_address("UQBC3D0mZTtKy0m5HYcwa11ORUCwU6CpgGn1TVWGHz6ukXYq")


async def check() -> str:
    # pytoniq's from_mnemonic is a coroutine: it must be awaited, with
    # the balancer started, or derivation silently fails.
    balancer = LiteBalancer.from_mainnet_config()
    await balancer.start_up()
    try:
        for cls in (WalletV4R2, WalletV5R1):
            try:
                wallet = await cls.from_mnemonic(balancer, words)
            except Exception:
                continue
            if normalize_ton_address(wallet.address.to_str()) == target:
                return "MATCH"
        return "NOMATCH"
    finally:
        await balancer.close_all()


print(asyncio.run(check()))
PY
)
if [ "$MATCH" != "MATCH" ]; then
  echo "This seed does not match the payout wallet address. Nothing was saved." >&2
  exit 1
fi

# Replace or append TON_PAYOUT_MNEMONIC in .env without echoing it.
SEED_VALUE="$SEED" python3 - "$ENV_FILE" <<'PY'
import os
import sys

path, seed = sys.argv[1], os.environ["SEED_VALUE"]
lines = []
try:
    with open(path) as fh:
        lines = fh.read().splitlines()
except FileNotFoundError:
    pass
lines = [ln for ln in lines if not ln.startswith("TON_PAYOUT_MNEMONIC=")]
lines.append(f"TON_PAYOUT_MNEMONIC={seed}")
with open(path, "w") as fh:
    fh.write("\n".join(lines) + "\n")
PY
chmod 600 "$ENV_FILE"
unset SEED

sudo systemctl restart pirate-api
sleep 2
if curl -s http://127.0.0.1:8000/health | grep -q '"ok"'; then
  echo "Seed saved and service restarted. Auto-payout is ON."
  echo "Keep USDT and a little GRAM in the payout wallet."
else
  echo "Service did not come back healthy. Check: journalctl -u pirate-api -n 50" >&2
  exit 1
fi
