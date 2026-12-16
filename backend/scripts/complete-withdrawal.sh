#!/bin/bash
# Pirate Fleet — complete a manual withdrawal payout.
#
# Usage:
#   ./complete-withdrawal.sh list
#       Show all withdrawals (id, user, amount, network, address, status, date).
#   ./complete-withdrawal.sh <withdrawal_id> <tx_hash>
#       Mark the withdrawal COMPLETED with its on-chain tx hash, then post a
#       public confirmation to the @PirateFleetPayments Telegram channel.
#
# Run this only AFTER you have actually sent the USDT to the player.
# Works for every manual payout: TON Connect withdrawals (send the full
# amount from your TON wallet) and OxaPay-network withdrawals alike.
set -euo pipefail
cd "$HOME/Pirate-Fleet/backend"
exec ./venv/bin/python - "$@" <<'PYEOF'
import sys

from sqlalchemy import select

from src.config.database import SessionLocal
from src.models.entities import User, Withdrawal
from src.services.oxapay_payout import complete_withdrawal, post_payout_confirmation

CHANNEL = "@PirateFleetPayments"


def cmd_list(db) -> int:
    rows = db.execute(
        select(Withdrawal, User)
        .join(User, User.id == Withdrawal.user_id)
        .order_by(Withdrawal.id.desc())
        .limit(50)
    ).all()
    if not rows:
        print("No withdrawals yet.")
        return 0
    print(f"{'ID':<5} {'USER':<24} {'AMOUNT':<12} {'NETWORK':<12} {'STATUS':<10} {'DATE':<12} ADDRESS")
    for wd, user in rows:
        name = f"@{user.username}" if user.username else f"id {user.telegram_id}"
        date = wd.created_at.strftime("%Y-%m-%d") if wd.created_at else "-"
        print(
            f"{wd.id:<5} {name:<24} {float(wd.amount_usdt):<12.2f} {wd.network:<12} "
            f"{wd.status:<10} {date:<12} {wd.address}"
        )
    return 0


def cmd_complete(db, withdrawal_id: int, tx_hash: str) -> int:
    wd = db.get(Withdrawal, withdrawal_id)
    if wd is None:
        print(f"ERROR: withdrawal #{withdrawal_id} not found. Run: ./complete-withdrawal.sh list")
        return 1
    if wd.status == "COMPLETED":
        print(f"Withdrawal #{wd.id} is already COMPLETED (tx: {wd.tx_hash}). Nothing changed.")
        return 1
    if wd.status == "REJECTED":
        print(
            f"Withdrawal #{wd.id} is REJECTED and the Gold was returned "
            "to the player. It cannot be completed."
        )
        return 1

    # Completes the withdrawal and posts the payout proof to the channel.
    done = complete_withdrawal(db, withdrawal_id, tx_hash, post_confirmation=False)
    print(f"Withdrawal #{done.id} marked COMPLETED (tx: {done.tx_hash}).")
    if post_payout_confirmation(done):
        print(f"Confirmation posted to {CHANNEL}.")
    else:
        print(
            f"WARNING: could not post to {CHANNEL}. The payout is still marked "
            "COMPLETED in the database. Make sure the bot is an admin of "
            f"{CHANNEL}, then post the confirmation manually."
        )
    return 0


def main() -> int:
    args = sys.argv[1:]
    db = SessionLocal()
    try:
        if args == ["list"]:
            return cmd_list(db)
        if len(args) == 2 and args[0].isdigit():
            return cmd_complete(db, int(args[0]), args[1].strip())
        print("Usage: ./complete-withdrawal.sh list")
        print("       ./complete-withdrawal.sh <withdrawal_id> <tx_hash>")
        return 2
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
PYEOF
