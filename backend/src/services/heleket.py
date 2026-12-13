"""Heleket multi-currency static-wallet deposits.

Each player gets one static deposit address per currency/network pair.
Heleket sends a signed webhook when a payment lands; we credit Gold via
game_service.deposit_usdt using the USD value of the payment.
"""

import base64
import hashlib
import hmac
import json
import re

import httpx
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from src.config.settings import settings
from src.models.entities import DepositAddress, User
from src.models.schemas import DepositAddressResponse

HELEKET_API_BASE = "https://api.heleket.com"
WEBHOOK_URL = "https://pirate-api.cortexflow.tech/api/heleket/webhook"
SETUP_MESSAGE = "Deposits are being set up, please try again later."

# (currency, network label shown in game) -> (Heleket currency, Heleket network)
DEPOSIT_OPTIONS: dict[tuple[str, str], tuple[str, str]] = {
    ("USDT", "BEP20"): ("USDT", "BSC"),
    ("USDT", "Polygon"): ("USDT", "POLYGON"),
    ("USDT", "Solana"): ("USDT", "SOLANA"),
    ("USDT", "TON"): ("USDT", "TON"),
    ("USDT", "TRC20"): ("USDT", "TRON"),
    ("TRX", "TRC20"): ("TRX", "TRON"),
    ("TON", "TON"): ("TON", "TON"),
    ("BNB", "BEP20"): ("BNB", "BSC"),
    ("DOGE", "Dogecoin"): ("DOGE", "DOGE"),
    ("LTC", "Litecoin"): ("LTC", "LTC"),
    ("SOL", "Solana"): ("SOL", "SOLANA"),
    ("POL", "Polygon"): ("POL", "POLYGON"),
}

_ORDER_ID_RE = re.compile(r"^pf_(\d+)_([A-Z]+)_(.+)$")


def _php_json_encode(data: dict) -> str:
    """Encode like PHP json_encode: compact, unicode + slash escaped."""
    return json.dumps(data, separators=(",", ":"), ensure_ascii=True).replace("/", "\\/")


def sign_payload(data: dict, api_key: str) -> str:
    encoded = base64.b64encode(_php_json_encode(data).encode()).decode()
    return hashlib.md5((encoded + api_key).encode()).hexdigest()


def verify_webhook_signature(payload: dict) -> bool:
    if not settings.heleket_payment_api_key:
        return False
    sign = payload.get("sign")
    if not sign or not isinstance(sign, str):
        return False
    data = {k: v for k, v in payload.items() if k != "sign"}
    expected = sign_payload(data, settings.heleket_payment_api_key)
    return hmac.compare_digest(expected, sign)


def get_or_create_deposit_address(
    db: Session, telegram_id: int, currency: str, network: str
) -> DepositAddressResponse:
    currency = currency.strip().upper()
    network = network.strip()
    option = DEPOSIT_OPTIONS.get((currency, network))
    if option is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This currency/network is not supported.",
        )
    user = db.execute(select(User).where(User.telegram_id == telegram_id)).scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not initialized")

    cached = db.execute(
        select(DepositAddress).where(
            DepositAddress.user_id == user.id,
            DepositAddress.currency == currency,
            DepositAddress.network == network,
        )
    ).scalar_one_or_none()
    if cached is not None:
        return DepositAddressResponse(currency=currency, network=network, address=cached.address)

    if not settings.heleket_merchant_id or not settings.heleket_payment_api_key:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=SETUP_MESSAGE)

    heleket_currency, heleket_network = option
    order_id = f"pf_{telegram_id}_{currency}_{network}"
    body = {
        "currency": heleket_currency,
        "network": heleket_network,
        "order_id": order_id,
        "url_callback": WEBHOOK_URL,
    }
    try:
        resp = httpx.post(
            f"{HELEKET_API_BASE}/v1/wallet",
            json=body,
            headers={
                "merchant": settings.heleket_merchant_id,
                "sign": sign_payload(body, settings.heleket_payment_api_key),
                "Content-Type": "application/json",
            },
            timeout=20,
        )
        resp.raise_for_status()
        result = resp.json().get("result") or {}
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not create a deposit address, please try again later.",
        )
    address = result.get("address")
    if not address:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not create a deposit address, please try again later.",
        )

    row = DepositAddress(
        user_id=user.id,
        currency=currency,
        network=network,
        address=address,
        heleket_uuid=result.get("uuid"),
        order_id=order_id,
    )
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        cached = db.execute(
            select(DepositAddress).where(DepositAddress.order_id == order_id)
        ).scalar_one_or_none()
        if cached is not None:
            return DepositAddressResponse(
                currency=currency, network=network, address=cached.address
            )
        raise
    return DepositAddressResponse(currency=currency, network=network, address=address)


def handle_webhook(db: Session, payload: dict) -> dict:
    """Credit Gold for a verified Heleket payment webhook. Always safe to retry."""
    from src.services import game_service

    if payload.get("status") not in ("paid", "paid_over"):
        return {"status": "ignored"}

    match = _ORDER_ID_RE.match(str(payload.get("order_id") or ""))
    if not match:
        return {"status": "ignored"}
    telegram_id = int(match.group(1))
    currency, network = match.group(2), match.group(3)

    amount_usd_raw = payload.get("payment_amount_usd")
    if amount_usd_raw in (None, "") and str(payload.get("currency") or "").upper() == "USDT":
        amount_usd_raw = payload.get("payment_amount")
    try:
        amount_usd = float(amount_usd_raw)
    except (TypeError, ValueError):
        return {"status": "ignored"}
    if amount_usd < 1:
        return {"status": "ignored"}

    tx_hash = str(payload.get("txid") or payload.get("uuid") or "") or None
    try:
        state = game_service.deposit_usdt(
            db=db,
            telegram_id=telegram_id,
            network=f"{currency}-{network}",
            amount_usdt=amount_usd,
            tx_hash=tx_hash,
        )
    except HTTPException as exc:
        # Duplicate delivery or unknown user: acknowledge so Heleket stops retrying.
        if exc.status_code in (status.HTTP_409_CONFLICT, status.HTTP_404_NOT_FOUND):
            db.rollback()
            return {"status": "duplicate" if exc.status_code == 409 else "ignored"}
        raise

    username = f"@{state.username}" if state.username else "(no username)"
    game_service._notify_admin(
        f"💰 Deposit received\n"
        f"From: {username} (id {telegram_id})\n"
        f"Amount: ${amount_usd:.2f} via {currency} ({network})\n"
        f"Gold credited: {round(amount_usd * 10000):,}"
    )
    return {"status": "credited"}
