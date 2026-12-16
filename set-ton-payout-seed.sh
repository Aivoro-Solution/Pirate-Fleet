#!/usr/bin/env bash
# Set the TON payout wallet seed phrase for Pirate Fleet auto-payouts.
# The seed is read with a hidden prompt and written only to the backend
# .env (mode 600). It is never printed, logged, or sent anywhere.
set -euo pipefail

ENV_FILE="$HOME/Pirate-Fleet/backend/.env"

echo "Pirate Fleet — TON payout seed setup"
echo "Payout wallet: UQBC3D0mZTtKy0m5HYcwa11ORUCwU6CpgGn1TVWGHz6ukXYq"
echo "Paste the seed phrase of THIS wallet — 12 or 24 words (input stays hidden):"
read -r -s SEED
echo

WORDS=$(printf '%s' "$SEED" | wc -w)
if [ "$WORDS" -ne 12 ] && [ "$WORDS" -ne 24 ]; then
  echo "Expected 12 or 24 words, got $WORDS. Nothing was saved." >&2
  exit 1
fi

# Verify the seed really belongs to the payout wallet before saving.
# Tries TON-native and BIP39/SLIP-0010 derivations (12-word phrases
# are BIP39) and prints MATCH:<derivation> only when a derived
# address equals the payout wallet. TON_PAYOUT_DERIVATION is cleared
# so a previously saved derivation cannot block a new seed.
cd "$HOME/Pirate-Fleet/backend"
MATCH=$(SEED_CHECK="$SEED" TON_PAYOUT_DERIVATION= ./venv/bin/python - <<'PY'
import os

from pytoniq import WalletV3R2, WalletV4R2, WalletV5R1

from src.services.ton_payout import PayoutError, match_payout_derivation

words = os.environ["SEED_CHECK"].split()

# Address derivation is computed offline (contract code+data hash),
# so verification does not depend on lite-server availability.
try:
    derivation, _cls, _key = match_payout_derivation(
        words, (WalletV4R2, WalletV5R1, WalletV3R2)
    )
    print(f"MATCH:{derivation}")
except PayoutError:
    print("NOMATCH")
PY
)
case "$MATCH" in
  MATCH:*)
    DERIVATION="${MATCH#MATCH:}"
    ;;
  *)
    echo "This seed does not match the payout wallet address. Nothing was saved." >&2
    echo "Check that the phrase is the payout wallet's own seed (12 or 24 words, in order)." >&2
    exit 1
    ;;
esac

# Replace or append the seed and its derivation in .env without
# echoing either.
SEED_VALUE="$SEED" DERIVATION_VALUE="$DERIVATION" python3 - "$ENV_FILE" <<'PY'
import os
import sys

path, seed = sys.argv[1], os.environ["SEED_VALUE"]
derivation = os.environ["DERIVATION_VALUE"]
lines = []
try:
    with open(path) as fh:
        lines = fh.read().splitlines()
except FileNotFoundError:
    pass
lines = [
    ln
    for ln in lines
    if not ln.startswith("TON_PAYOUT_MNEMONIC=")
    and not ln.startswith("TON_PAYOUT_DERIVATION=")
]
lines.append(f"TON_PAYOUT_MNEMONIC={seed}")
lines.append(f"TON_PAYOUT_DERIVATION={derivation}")
with open(path, "w") as fh:
    fh.write("\n".join(lines) + "\n")
PY
echo "Seed verified for the payout wallet (derivation: $DERIVATION)."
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
