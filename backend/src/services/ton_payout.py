"""Automatic TON Connect payouts from the owner's hot payout wallet.

When a player withdraws via TON Connect (USDT-TON, zero player fee), the
backend pays out automatically from a dedicated hot wallet
(``TON_PAYOUT_ADDRESS``) whose seed phrase lives only in the VM's .env
(``TON_PAYOUT_MNEMONIC``, entered by the owner through a hidden-prompt
script — never in chat, logs, or the repo).

Safety rules:
- No seed configured -> auto-payout is off; withdrawals stay manual.
- A withdrawal is claimed exactly once (``payout_track_id`` marker set
  under a row lock before anything is sent), so it can never be paid
  twice by the auto path.
- Daily auto-payout cap (``TON_AUTO_PAYOUT_DAILY_CAP_USDT``): anything
  above the cap stays PENDING for manual payout, with an admin alert.
- Insufficient USDT/GRAM in the payout wallet -> PENDING + admin alert.
- Ambiguous send failures (timeout after broadcast may have happened)
  keep the claim marker and alert the admin to check manually instead
  of risking a second payment.
- On a confirmed on-chain transfer, ``complete_withdrawal`` runs, which
  marks the withdrawal COMPLETED and posts the proof to
  @PirateFleetPayments.
"""

import asyncio
import threading
import time
from datetime import datetime, timezone
from decimal import Decimal

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from src.config.settings import settings
from src.models.entities import Withdrawal
from src.services.tonconnect import (
    USDT_DECIMALS,
    _tx_hash_hex,
    friendly_ton_address,
    normalize_ton_address,
)

# GRAM attached to the jetton transfer to cover network fees; the unused
# part returns to the payout wallet. The player always receives the full
# USDT amount.
ATTACH_NANO = 50_000_000  # 0.05 GRAM
MIN_GRAM_NANO = 60_000_000  # keep a small buffer above the attach amount
POLL_SECONDS = 90
CLAIM_PREFIX = "TONAUTO"


class PayoutError(Exception):
    """Payout could not be completed. ``ambiguous`` means the transfer
    may already be on its way and must be checked manually."""

    def __init__(self, message: str, ambiguous: bool = False):
        super().__init__(message)
        self.ambiguous = ambiguous


def auto_payout_configured() -> bool:
    return len((settings.ton_payout_mnemonic or "").split()) >= 12


def _payout_raw() -> str:
    raw = normalize_ton_address(settings.ton_payout_address)
    if raw is None:
        raise PayoutError("Payout wallet address is misconfigured.")
    return raw


def _toncenter_get(path: str, params: dict) -> dict:
    try:
        response = httpx.get(
            f"{settings.toncenter_api_base.rstrip('/')}{path}",
            params=params,
            timeout=15.0,
        )
        response.raise_for_status()
        data = response.json()
    except Exception:
        raise PayoutError("Could not reach the TON network.")
    return data if isinstance(data, dict) else {}


def fetch_payout_balances() -> tuple[Decimal, int]:
    """(USDT balance, GRAM balance in nano) of the payout wallet."""
    data = _toncenter_get(
        "/jetton/wallets",
        {
            "owner_address": settings.ton_payout_address,
            "jetton_address": settings.ton_usdt_jetton_master,
        },
    )
    wallets = data.get("jetton_wallets") or []
    usdt = Decimal("0")
    if wallets:
        try:
            usdt = Decimal(str(wallets[0].get("balance") or "0")) / Decimal(
                10**USDT_DECIMALS
            )
        except Exception:
            usdt = Decimal("0")
    account = _toncenter_get("/account", {"address": settings.ton_payout_address})
    try:
        gram_nano = int(str(account.get("balance") or "0"))
    except (TypeError, ValueError):
        gram_nano = 0
    return usdt, gram_nano


def fetch_payout_jetton_wallet() -> str:
    data = _toncenter_get(
        "/jetton/wallets",
        {
            "owner_address": settings.ton_payout_address,
            "jetton_address": settings.ton_usdt_jetton_master,
        },
    )
    wallets = data.get("jetton_wallets") or []
    if not wallets:
        raise PayoutError("Payout wallet holds no USDT jetton wallet yet.")
    raw_wallet = wallets[0].get("address") or ""
    friendly = (data.get("address_book") or {}).get(raw_wallet, {}).get("user_friendly")
    if friendly:
        return friendly
    try:
        return friendly_ton_address(raw_wallet)
    except ValueError:
        raise PayoutError("Could not read the payout USDT wallet.")


def _jetton_transfer_body(destination: str, amount_nano: int, query_id: int):
    from pytoniq_core import Address, begin_cell

    return (
        begin_cell()
        .store_uint(0xF8A7EA5, 32)  # jetton transfer op
        .store_uint(query_id, 64)
        .store_coins(amount_nano)
        .store_address(Address(destination))
        .store_address(Address(settings.ton_payout_address))  # excess back here
        .store_bit(0)  # no custom payload
        .store_coins(1)  # forward 1 nano so the recipient gets a notification
        .store_bit(0)  # forward payload inline (empty)
        .end_cell()
    )


def _load_pytoniq():
    from pytoniq import LiteBalancer, WalletV4R2, WalletV5R1

    return LiteBalancer, WalletV4R2, WalletV5R1


async def _select_wallet(balancer, words: list[str], wallet_classes):
    """Derive the wallet for the configured seed. pytoniq's
    ``from_mnemonic`` is a coroutine and MUST be awaited; the derived
    address must equal the configured payout address."""
    for wallet_cls in wallet_classes:
        candidate = await wallet_cls.from_mnemonic(balancer, words)
        if normalize_ton_address(candidate.address.to_str()) == _payout_raw():
            return candidate
    raise PayoutError(
        "Seed phrase does not match the payout wallet address. "
        "Auto-payout stopped; check the seed on the VM."
    )


async def _send_async(destination: str, amount_nano: int, query_id: int) -> None:
    LiteBalancer, WalletV4R2, WalletV5R1 = _load_pytoniq()

    words = settings.ton_payout_mnemonic.split()
    balancer = LiteBalancer.from_mainnet_config()
    await balancer.start_up()
    try:
        wallet = await _select_wallet(balancer, words, (WalletV4R2, WalletV5R1))
        jetton_wallet = fetch_payout_jetton_wallet()
        body = _jetton_transfer_body(destination, amount_nano, query_id)
        try:
            # A fresh payout wallet may still be undeployed on chain:
            # get_seqno fails there and the external message must carry
            # the state_init or the network drops it. seqno is 0.
            try:
                seqno = await wallet.get_seqno()
            except Exception:
                if not getattr(wallet, "is_uninitialized", False):
                    raise
                seqno = 0
            wallet_message = wallet.create_wallet_internal_message(
                destination=jetton_wallet, value=ATTACH_NANO, body=body
            )
            transfer_msg = wallet.raw_create_transfer_msg(
                private_key=wallet.private_key,
                seqno=seqno,
                wallet_id=wallet.wallet_id,
                messages=[wallet_message],
            )
            await wallet.send_external(
                state_init=(
                    wallet.state_init
                    if getattr(wallet, "is_uninitialized", False)
                    else None
                ),
                body=transfer_msg,
            )
        except PayoutError:
            raise
        except Exception as exc:
            raise PayoutError(
                f"TON transfer send failed: {type(exc).__name__}", ambiguous=True
            )
    finally:
        await balancer.close_all()


def _match_transfer(
    tr: dict,
    destination_raw: str,
    amount_nano: int,
    query_id: int,
    start_utime: int,
) -> str | None:
    """Tx hash when a Toncenter jetton transfer is exactly this payout:
    sent by the payout wallet, to the destination, for the amount, and
    carrying this withdrawal's query_id. Matching on query_id+source
    keeps a same-amount manual transfer from being mistaken for ours."""
    if not isinstance(tr, dict) or tr.get("transaction_aborted"):
        return None
    if str(tr.get("query_id") or "") != str(query_id):
        return None
    if normalize_ton_address(str(tr.get("source") or "")) != _payout_raw():
        return None
    if normalize_ton_address(str(tr.get("destination") or "")) != destination_raw:
        return None
    try:
        if int(str(tr.get("amount") or "0")) != amount_nano:
            return None
        if int(tr.get("transaction_now") or 0) < start_utime:
            return None
    except (TypeError, ValueError):
        return None
    tx_hash = _tx_hash_hex(str(tr.get("transaction_hash") or ""))
    return tx_hash or None


def _find_transfer(
    destination_raw: str, amount_nano: int, query_id: int, start_utime: int
) -> str | None:
    data = _toncenter_get(
        "/jetton/transfers",
        {
            "owner_address": settings.ton_payout_address,
            "jetton_master": settings.ton_usdt_jetton_master,
            "direction": "out",
            "limit": 50,
            "start_utime": start_utime,
        },
    )
    for tr in data.get("jetton_transfers") or []:
        tx_hash = _match_transfer(tr, destination_raw, amount_nano, query_id, start_utime)
        if tx_hash:
            return tx_hash
    return None


def _poll_tx_hash(
    destination_raw: str, amount_nano: int, start_utime: int, query_id: int
) -> str | None:
    deadline = time.time() + POLL_SECONDS
    while time.time() < deadline:
        try:
            tx_hash = _find_transfer(destination_raw, amount_nano, query_id, start_utime)
        except PayoutError:
            tx_hash = None
        if tx_hash:
            return tx_hash
        time.sleep(5)
    return None


def send_usdt(destination: str, amount_usdt: Decimal, query_id: int) -> str:
    """Send USDT from the payout wallet; return the on-chain tx hash.

    Raises PayoutError (ambiguous=True when the transfer may already be
    on its way and only manual checking can tell)."""
    destination_raw = normalize_ton_address(destination)
    if destination_raw is None:
        raise PayoutError("Invalid destination TON address.")
    amount_nano = int((amount_usdt * (10**USDT_DECIMALS)).to_integral_value())
    if amount_nano <= 0:
        raise PayoutError("Payout amount is too small.")
    start_utime = int(time.time()) - 10
    asyncio.run(_send_async(destination, amount_nano, query_id))
    tx_hash = _poll_tx_hash(destination_raw, amount_nano, start_utime, query_id)
    if tx_hash is None:
        raise PayoutError(
            "Transfer was sent but not confirmed on chain yet. "
            "Check the payout wallet manually before paying again.",
            ambiguous=True,
        )
    return tx_hash


def _notify(text: str) -> None:
    from src.services.game_service import _notify_admin

    _notify_admin(text)


def _today_auto_paid_usdt(db: Session, now: datetime) -> Decimal:
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    rows = db.execute(
        select(Withdrawal).where(
            Withdrawal.status == "COMPLETED",
            Withdrawal.network == "USDT-TON",
            Withdrawal.fee_usdt == 0,
            Withdrawal.completed_at >= start,
        )
    ).scalars().all()
    return sum(
        (Decimal(w.net_amount_usdt or w.amount_usdt) for w in rows), Decimal("0")
    )


def try_auto_payout(db: Session, withdrawal_id: int, now: datetime | None = None) -> str:
    """Attempt the automatic TON payout for one withdrawal.

    Returns "completed", "manual" (stays PENDING for the owner), or
    "skipped" (not an auto-payout candidate / already claimed)."""
    now = now or datetime.now(timezone.utc)
    if not auto_payout_configured():
        return "skipped"
    withdrawal = db.execute(
        select(Withdrawal).where(Withdrawal.id == withdrawal_id).with_for_update()
    ).scalar_one_or_none()
    if withdrawal is None or withdrawal.status != "PENDING":
        db.rollback()
        return "skipped"
    if withdrawal.network != "USDT-TON" or Decimal(withdrawal.fee_usdt or 0) != 0:
        db.rollback()
        return "skipped"  # only TON Connect (zero-fee) withdrawals auto-pay
    if withdrawal.payout_track_id:
        db.rollback()
        return "skipped"  # already claimed by an earlier attempt

    amount = Decimal(withdrawal.net_amount_usdt or withdrawal.amount_usdt)
    cap = Decimal(str(settings.ton_auto_payout_daily_cap_usdt))
    if _today_auto_paid_usdt(db, now) + amount > cap:
        db.rollback()
        _notify(
            f"⚠️ Withdrawal #{withdrawal.id} (${amount} USDT) is above today's "
            f"auto-payout cap (${cap}). It stays PENDING — send it manually "
            f"and complete it with ./complete-withdrawal.sh {withdrawal.id} <tx_hash>."
        )
        return "manual"

    # Claim exactly once before sending anything.
    withdrawal.payout_track_id = f"{CLAIM_PREFIX}-{withdrawal.id}"
    db.commit()

    try:
        usdt_balance, gram_nano = fetch_payout_balances()
        if usdt_balance < amount:
            raise PayoutError(
                f"Payout wallet has ${usdt_balance} USDT, needs ${amount}. "
                "Top up the payout wallet."
            )
        if gram_nano < MIN_GRAM_NANO:
            raise PayoutError(
                "Payout wallet needs a little GRAM for network fees. "
                "Top up the payout wallet."
            )
        tx_hash = send_usdt(withdrawal.address, amount, query_id=withdrawal.id)
    except PayoutError as exc:
        if not exc.ambiguous:
            # Nothing was sent: release the claim so a later manual
            # completion (or a retry after topping up) stays possible.
            withdrawal.payout_track_id = None
            db.commit()
        _notify(
            f"⚠️ Auto-payout failed for withdrawal #{withdrawal.id} "
            f"(${amount} USDT to {withdrawal.address}).\n{exc}\n"
            f"It stays PENDING — pay manually and complete it with "
            f"./complete-withdrawal.sh {withdrawal.id} <tx_hash>."
        )
        return "manual"
    except Exception as exc:  # never let the worker die silently
        _notify(
            f"⚠️ Auto-payout error for withdrawal #{withdrawal.id} "
            f"(${amount} USDT): {type(exc).__name__}. "
            "Check the payout wallet manually before paying again."
        )
        return "manual"

    from src.services.oxapay_payout import complete_withdrawal

    complete_withdrawal(db, withdrawal.id, tx_hash)
    _notify(
        f"✅ Auto-payout sent for withdrawal #{withdrawal.id}: "
        f"${amount} USDT to {withdrawal.address}.\n"
        f"Tx: https://tonviewer.com/transaction/{tx_hash}\n"
        "Proof posted to @PirateFleetPayments."
    )
    return "completed"


def reconcile_claimed_payouts(db: Session) -> int:
    """Recover claimed-but-unfinished auto payouts from chain evidence.

    A crash or restart between broadcast and confirmation leaves the
    withdrawal PENDING with its claim marker. If the transfer is on
    chain (matched by query_id), complete it and post the proof. If it
    is not on chain, leave it claimed for manual checking — never pay
    again from here. Returns how many withdrawals were completed."""
    claimed = db.execute(
        select(Withdrawal).where(
            Withdrawal.status == "PENDING",
            Withdrawal.network == "USDT-TON",
            Withdrawal.fee_usdt == 0,
            Withdrawal.payout_track_id.like(f"{CLAIM_PREFIX}-%"),
        )
    ).scalars().all()
    completed = 0
    for withdrawal in claimed:
        destination_raw = normalize_ton_address(withdrawal.address)
        if destination_raw is None:
            continue
        amount = Decimal(withdrawal.net_amount_usdt or withdrawal.amount_usdt)
        amount_nano = int((amount * (10**USDT_DECIMALS)).to_integral_value())
        created_at = withdrawal.created_at
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        start_utime = int(created_at.timestamp()) - 600
        try:
            tx_hash = _find_transfer(
                destination_raw, amount_nano, withdrawal.id, start_utime
            )
        except PayoutError:
            continue
        if not tx_hash:
            continue
        from src.services.oxapay_payout import complete_withdrawal

        complete_withdrawal(db, withdrawal.id, tx_hash)
        completed += 1
        _notify(
            f"✅ Auto-payout recovered for withdrawal #{withdrawal.id}: "
            f"${amount} USDT to {withdrawal.address}.\n"
            f"Tx: https://tonviewer.com/transaction/{tx_hash}\n"
            "Proof posted to @PirateFleetPayments."
        )
    return completed


# One send at a time: parallel threads would race on the wallet seqno.
_SEND_LOCK = threading.Lock()


def _worker(withdrawal_id: int) -> None:
    from src.config.database import SessionLocal

    with _SEND_LOCK:
        db = SessionLocal()
        try:
            try_auto_payout(db, withdrawal_id)
        except Exception:
            pass  # try_auto_payout already alerts the admin on known paths
        finally:
            db.close()


def start_auto_payout(withdrawal_id: int) -> bool:
    """Kick off the auto-payout in a background thread. Returns False
    when auto-payout is not configured (manual flow applies)."""
    if not auto_payout_configured():
        return False
    threading.Thread(target=_worker, args=(withdrawal_id,), daemon=True).start()
    return True
