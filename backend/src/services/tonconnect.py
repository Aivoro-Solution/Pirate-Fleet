"""TON Connect deposits: players pay USDT on TON from their own wallet
straight to the owner's wallet. The backend verifies the transfer on
chain (Toncenter v3 jetton transfers) before crediting Gold:

- recipient must be the owner's wallet,
- jetton must be the official USDT master,
- sender must be the wallet that opened the deposit intent,
- amount must equal the intent amount and be at least $1,
- the transaction must be fresh (inside the intent window) and never
  credited before (wallet_transactions.tx_hash is unique).

No fee is charged on this path: 1 USDT credits the full 10,000 Gold.
"""

import base64
import re
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import httpx
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from src.config.settings import settings
from src.models.entities import TonDepositIntent, User, WalletTransaction
from src.models.schemas import GameStateResponse, TonDepositIntentResponse
from src.services import game_service

USDT_DECIMALS = 6
INTENT_TTL_SECONDS = 30 * 60
# A transfer signed just before the intent row landed still counts.
INTENT_TIME_SKEW_SECONDS = 300
# Verify may arrive a little after the intent expired (slow wallet).
INTENT_VERIFY_GRACE_SECONDS = 10 * 60

_RAW_RE = re.compile(r"^(-?\d+):([0-9a-fA-F]{64})$")
_FRIENDLY_RE = re.compile(r"^[A-Za-z0-9_-]{48}$")


def _crc16_xmodem(data: bytes) -> int:
    crc = 0
    for byte in data:
        crc ^= byte << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc


def normalize_ton_address(address: str) -> str | None:
    """Return the raw ``workchain:HEX`` form, or None if unparseable."""
    addr = (address or "").strip()
    raw_match = _RAW_RE.match(addr)
    if raw_match:
        return f"{int(raw_match.group(1))}:{raw_match.group(2).upper()}"
    if not _FRIENDLY_RE.match(addr):
        return None
    try:
        decoded = base64.urlsafe_b64decode(addr + "=" * (-len(addr) % 4))
    except Exception:
        return None
    if len(decoded) != 36:
        return None
    tag, workchain_byte = decoded[0], decoded[1]
    if tag not in (0x11, 0x51, 0x91, 0xD1):  # bounceable/non-bounceable, mainnet/testnet
        return None
    if _crc16_xmodem(decoded[:34]) != int.from_bytes(decoded[34:], "big"):
        return None
    workchain = workchain_byte - 256 if workchain_byte > 127 else workchain_byte
    return f"{workchain}:{decoded[2:34].hex().upper()}"


def friendly_ton_address(raw_address: str, bounceable: bool = True) -> str:
    """Encode a raw ``workchain:HEX`` address in friendly form."""
    match = _RAW_RE.match(raw_address.strip())
    if not match:
        raise ValueError("Invalid raw TON address")
    workchain = int(match.group(1))
    payload = bytes([0x11 if bounceable else 0x51, workchain & 0xFF]) + bytes.fromhex(
        match.group(2)
    )
    payload += _crc16_xmodem(payload).to_bytes(2, "big")
    return base64.urlsafe_b64encode(payload).decode().rstrip("=")


def owner_raw_address() -> str:
    raw = normalize_ton_address(settings.ton_owner_address)
    if raw is None:  # misconfiguration; fail loudly instead of crediting blind
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="TON wallet deposits are being set up, please try again later.",
        )
    return raw


def usdt_master_raw() -> str:
    raw = normalize_ton_address(settings.ton_usdt_jetton_master)
    if raw is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="TON wallet deposits are being set up, please try again later.",
        )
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
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not reach the TON network. Please try again in a moment.",
        )
    return data if isinstance(data, dict) else {}


def fetch_jetton_wallet(owner_address: str) -> str:
    """Friendly address of the owner's USDT jetton wallet (tx destination)."""
    data = _toncenter_get(
        "/jetton/wallets",
        {"owner_address": owner_address, "jetton_address": settings.ton_usdt_jetton_master},
    )
    wallets = data.get("jetton_wallets") or []
    if not wallets:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Your TON wallet holds no USDT yet. Add USDT on the TON network first.",
        )
    raw_wallet = wallets[0].get("address") or ""
    friendly = (data.get("address_book") or {}).get(raw_wallet, {}).get("user_friendly")
    if friendly:
        return friendly
    try:
        return friendly_ton_address(raw_wallet)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not read your USDT wallet. Please try again in a moment.",
        )


def fetch_incoming_usdt_transfers(start_utime: int) -> list[dict]:
    """Recent incoming USDT jetton transfers to the owner's wallet."""
    data = _toncenter_get(
        "/jetton/transfers",
        {
            "owner_address": settings.ton_owner_address,
            "jetton_master": settings.ton_usdt_jetton_master,
            "direction": "in",
            "limit": 50,
            "start_utime": start_utime,
        },
    )
    transfers = data.get("jetton_transfers")
    return transfers if isinstance(transfers, list) else []


def _tx_hash_hex(base64_hash: str) -> str:
    try:
        return base64.b64decode(base64_hash).hex()
    except Exception:
        return base64_hash


def _amount_nano(amount_usdt: Decimal) -> int:
    return int((amount_usdt * (10**USDT_DECIMALS)).to_integral_value())


def create_deposit_intent(
    db: Session,
    telegram_id: int,
    sender_address: str,
    amount_usdt: float,
    now: datetime | None = None,
) -> TonDepositIntentResponse:
    now = now or datetime.now(timezone.utc)
    sender_raw = normalize_ton_address(sender_address)
    if sender_raw is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid TON wallet address. Please reconnect your wallet.",
        )
    amount_dec = Decimal(str(amount_usdt)).quantize(Decimal("0.000001"))
    if amount_dec <= 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Enter a valid USDT amount",
        )
    if telegram_id != game_service.OWNER_TELEGRAM_ID and amount_dec < Decimal("1"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Minimum deposit is $1.00 USDT",
        )
    user = db.execute(select(User).where(User.telegram_id == telegram_id)).scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not initialized")

    sender_jetton_wallet = fetch_jetton_wallet(sender_address.strip())
    intent = TonDepositIntent(
        user_id=user.id,
        sender_address=sender_raw,
        amount_usdt=amount_dec,
        status="PENDING",
        created_at=now,
        expires_at=now + timedelta(seconds=INTENT_TTL_SECONDS),
    )
    db.add(intent)
    db.commit()
    db.refresh(intent)
    return TonDepositIntentResponse(
        intent_id=intent.id,
        owner_address=settings.ton_owner_address,
        jetton_master=settings.ton_usdt_jetton_master,
        sender_jetton_wallet=sender_jetton_wallet,
        amount_usdt=float(amount_dec),
        expires_at=intent.expires_at,
    )


def verify_deposit_intent(
    db: Session,
    telegram_id: int,
    intent_id: int,
    now: datetime | None = None,
) -> GameStateResponse:
    now = now or datetime.now(timezone.utc)
    user = db.execute(select(User).where(User.telegram_id == telegram_id)).scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not initialized")
    intent = db.execute(
        select(TonDepositIntent).where(TonDepositIntent.id == intent_id)
    ).scalar_one_or_none()
    if intent is None or intent.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Deposit session not found.")
    if intent.status == "CONFIRMED":
        # Idempotent: a retried verify never credits twice.
        return game_service.build_game_state(db, user, now)
    created_at = intent.created_at
    if created_at.tzinfo is None:
        created_at = created_at.replace(tzinfo=timezone.utc)
    expires_at = intent.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if now > expires_at + timedelta(seconds=INTENT_VERIFY_GRACE_SECONDS):
        intent.status = "EXPIRED"
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This deposit session expired. Start the deposit again.",
        )

    window_start = int(created_at.timestamp()) - INTENT_TIME_SKEW_SECONDS
    transfers = fetch_incoming_usdt_transfers(window_start)
    owner_raw = owner_raw_address()
    master_raw = usdt_master_raw()
    wanted_nano = _amount_nano(Decimal(intent.amount_usdt))

    candidates = []
    for tr in transfers:
        if not isinstance(tr, dict) or tr.get("transaction_aborted"):
            continue
        if normalize_ton_address(str(tr.get("destination") or "")) != owner_raw:
            continue
        if normalize_ton_address(str(tr.get("jetton_master") or "")) != master_raw:
            continue
        if normalize_ton_address(str(tr.get("source") or "")) != intent.sender_address:
            continue
        try:
            amount_nano = int(str(tr.get("amount") or "0"))
            tx_now = int(tr.get("transaction_now") or 0)
        except (TypeError, ValueError):
            continue
        if amount_nano != wanted_nano or tx_now < window_start:
            continue
        tx_hash = _tx_hash_hex(str(tr.get("transaction_hash") or ""))
        if tx_hash:
            candidates.append((tx_now, tx_hash, amount_nano))
    candidates.sort()

    for _, tx_hash, amount_nano in candidates:
        existing = db.execute(
            select(WalletTransaction).where(WalletTransaction.tx_hash == tx_hash)
        ).scalar_one_or_none()
        if existing is not None:
            if existing.user_id == user.id and existing.tx_type == "deposit":
                intent.status = "CONFIRMED"
                intent.tx_hash = tx_hash
                db.commit()
                return game_service.build_game_state(db, user, now)
            continue  # someone else's credited tx never counts here
        amount_usdt = Decimal(amount_nano) / Decimal(10**USDT_DECIMALS)
        state = game_service.deposit_usdt(
            db,
            telegram_id=telegram_id,
            network="USDT-TON",
            amount_usdt=float(amount_usdt),
            now=now,
            tx_hash=tx_hash,
            gross_amount_usdt=float(amount_usdt),
        )
        intent.status = "CONFIRMED"
        intent.tx_hash = tx_hash
        db.commit()
        return state

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="Deposit transaction not found yet. Please wait a few seconds and try again.",
    )
