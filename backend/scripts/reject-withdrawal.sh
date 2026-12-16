#!/bin/bash
# Pirate Fleet — reject a pending withdrawal payout.
#
# Usage:
#   ./reject-withdrawal.sh list
#       Show all withdrawals (id, user, amount, network, address, status, date).
#   ./reject-withdrawal.sh <withdrawal_id> [reason]
#       Mark the withdrawal REJECTED, return the deducted Gold to the
#       player, and send the player a bot message. The reason is shown
#       to the player in the message and in Withdrawal History.
#
# A withdrawal with a payout already in flight (auto-payout claim or
# OxaPay payout) cannot be rejected — check the payout wallet first.
set -euo pipefail
cd "$HOME/Pirate-Fleet/backend"
exec ./venv/bin/python - "$@" <<'PYEOF'
import sys

from sqlalchemy import select

from src.config.database import SessionLocal
from src.models.entities import User, Withdrawal
from src.services.oxapay_payout import notify_user_withdrawal_rejected, reject_withdrawal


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


def cmd_reject(db, withdrawal_id: int, reason: str | None) -> int:
    wd = db.get(Withdrawal, withdrawal_id)
    if wd is None:
        print(f"ERROR: withdrawal #{withdrawal_id} not found. Run: ./reject-withdrawal.sh list")
        return 1
    if wd.status == "REJECTED":
        print(f"Withdrawal #{wd.id} is already REJECTED. Nothing changed.")
        return 1
    user = db.get(User, wd.user_id)
    try:
        done = reject_withdrawal(db, withdrawal_id, reason=reason, notify=False)
    except ValueError as exc:
        print(f"ERROR: {exc}")
        return 1
    print(
        f"Withdrawal #{done.id} marked REJECTED. "
        f"{done.amount_gold} Gold returned to the player."
    )
    if user is not None and notify_user_withdrawal_rejected(user.telegram_id, done):
        print("Player notified by bot message.")
    else:
        print("WARNING: could not notify the player by bot message.")
    return 0


def main() -> int:
    args = sys.argv[1:]
    db = SessionLocal()
    try:
        if args == ["list"]:
            return cmd_list(db)
        if len(args) >= 1 and args[0].isdigit():
            reason = " ".join(args[1:]).strip() or None
            return cmd_reject(db, int(args[0]), reason)
        print("Usage: ./reject-withdrawal.sh list")
        print("       ./reject-withdrawal.sh <withdrawal_id> [reason]")
        return 2
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
PYEOF
