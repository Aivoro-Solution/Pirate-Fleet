"""OxaPay multi-currency static-address deposits.

Each player gets one static deposit address per currency/network pair.
OxaPay static addresses are created per network (no currency field), so the
same network address can receive any supported coin on that network; we still
create one address per game option so the order_id identifies the player and
the option they picked. OxaPay sends an HMAC-SHA512-signed webhook when a
payment lands; we credit Gold via game_service.deposit_usdt for the GROSS
amount the player sent — the provider fee is covered by us, so sending
1 USDT always credits the full 10,000 Gold.
"""

import hashlib
import hmac
import re
import time

import httpx
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from src.config.settings import settings
from src.models.entities import DepositAddress, User
from src.models.schemas import DepositAddressResponse

OXAPAY_API_BASE = "https://api.oxapay.com/v1"
WEBHOOK_URL = "https://api.piratefleet.space/api/oxapay/webhook"
SETUP_MESSAGE = "Deposits are being set up, please try again later."

# (currency, network label shown in game) -> OxaPay network name
# (network keys from GET /v1/common/currencies; display names like
# "Binance Smart Chain" are rejected with invalid_network).
DEPOSIT_OPTIONS: dict[tuple[str, str], str] = {
    ("USDT", "BEP20"): "BSC",
    ("USDT", "Polygon"): "Polygon",
    ("USDT", "Solana"): "Solana",
    ("USDT", "TON"): "TON",
    ("USDT", "TRC20"): "Tron",
    ("TRX", "TRC20"): "Tron",
    ("TON", "TON"): "TON",
    ("BNB", "BEP20"): "BSC",
    ("DOGE", "Dogecoin"): "Dogecoin",
    ("LTC", "Litecoin"): "Litecoin",
    ("SOL", "Solana"): "Solana",
    ("POL", "Polygon"): "Polygon",
}

_ORDER_ID_RE = re.compile(r"^pf_(\d+)_([A-Z]+)_(.+)$")


def verify_webhook_signature(raw_body: bytes, hmac_header: str | None) -> bool:
    """HMAC-SHA512 of the raw POST body, keyed with the merchant API key."""
    if not settings.oxapay_merchant_api_key or not hmac_header:
        return False
    expected = hmac.new(
        settings.oxapay_merchant_api_key.encode(), raw_body, hashlib.sha512
    ).hexdigest()
    return hmac.compare_digest(expected, hmac_header.strip().lower())


def get_or_create_deposit_address(
    db: Session, telegram_id: int, currency: str, network: str
) -> DepositAddressResponse:
    currency = currency.strip().upper()
    network = network.strip()
    oxapay_network = DEPOSIT_OPTIONS.get((currency, network))
    if oxapay_network is None:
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

    if not settings.oxapay_merchant_api_key:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=SETUP_MESSAGE)

    order_id = f"pf_{telegram_id}_{currency}_{network}"
    body = {
        "network": oxapay_network,
        "callback_url": WEBHOOK_URL,
        "order_id": order_id,
        "description": f"Pirate Fleet deposit {currency} ({network})",
    }
    try:
        resp = httpx.post(
            f"{OXAPAY_API_BASE}/payment/static-address",
            json=body,
            headers={
                "merchant_api_key": settings.oxapay_merchant_api_key,
                "Content-Type": "application/json",
            },
            timeout=20,
        )
        resp.raise_for_status()
        data = resp.json().get("data") or {}
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not create a deposit address, please try again later.",
        )
    address = data.get("address")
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
        provider_track_id=str(data.get("track_id") or "") or None,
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
    """Credit Gold for a verified OxaPay payment webhook. Always safe to retry."""
    from src.services import game_service

    if str(payload.get("status") or "").lower() != "paid":
        return {"status": "ignored"}
    if str(payload.get("type") or "") not in ("static_address", ""):
        return {"status": "ignored"}

    match = _ORDER_ID_RE.match(str(payload.get("order_id") or ""))
    if not match:
        return {"status": "ignored"}
    telegram_id = int(match.group(1))
    currency, network = match.group(2), match.group(3)
    # The order must be a deposit option we offer AND an address we actually
    # created for this player — never credit an arbitrary order_id.
    if (currency, network) not in DEPOSIT_OPTIONS:
        return {"status": "ignored"}
    known = db.execute(
        select(DepositAddress).where(DepositAddress.order_id == str(payload.get("order_id")))
    ).scalar_one_or_none()
    if known is None:
        return {"status": "ignored"}

    # "value" is the net USD value after OxaPay fees (2% + any fixed fee);
    # "amount" is the crypto amount. Gold is credited on what the player
    # SENT (gross) — we cover the provider fee, so $1 sent arriving as
    # $0.98 net still credits the full 10,000 Gold. Gross is estimated by
    # reversing the known fees (works for every currency, since "value" is
    # already USD), and for stablecoins the crypto amount itself is exact.
    # Dust below $1 gross is ignored.
    try:
        amount_usd = float(payload.get("value"))
    except (TypeError, ValueError):
        return {"status": "ignored"}
    if amount_usd <= 0 or amount_usd > 1_000_000:
        return {"status": "ignored"}
    fixed_fee = 0.46 if (currency == "USDT" and network == "TRC20") else 0.0
    gross_usd = (amount_usd + fixed_fee) / 0.98
    paid_currency = str(payload.get("currency") or currency).upper()
    if paid_currency in ("USDT", "USDC"):
        try:
            gross_usd = max(gross_usd, float(payload.get("amount")))
        except (TypeError, ValueError):
            pass
    # USDT on TRC20 carries a 0.46 USDT fixed fee, so the minimum deposit
    # there is $5 gross; everywhere else the minimum is $1 gross.
    min_gross_usd = 5.0 if fixed_fee else 1.0
    if telegram_id != game_service.OWNER_TELEGRAM_ID and gross_usd < min_gross_usd - 0.001:
        return {"status": "ignored"}
    # Credit the gross amount (fee is on us), rounded to cents so fee
    # reversal never credits 9,999.99 Gold for a $1 deposit. The owner
    # may deposit below a cent, so keep full precision there.
    credit_usd = (
        round(gross_usd, 6)
        if telegram_id == game_service.OWNER_TELEGRAM_ID
        else round(gross_usd, 2)
    )
    fee_usd = max(0.0, credit_usd - amount_usd)

    txs = payload.get("txs") or []
    tx_hash = None
    if txs and isinstance(txs[0], dict):
        tx_hash = str(txs[0].get("tx_hash") or "") or None
    if not tx_hash:
        tx_hash = str(payload.get("track_id") or "") or None
    try:
        state = game_service.deposit_usdt(
            db=db,
            telegram_id=telegram_id,
            network=f"{currency}-{network}",
            amount_usdt=credit_usd,
            gross_amount_usdt=credit_usd,
            tx_hash=tx_hash,
        )
    except HTTPException as exc:
        # Duplicate delivery or unknown user: acknowledge so OxaPay stops retrying.
        if exc.status_code in (status.HTTP_409_CONFLICT, status.HTTP_404_NOT_FOUND):
            db.rollback()
            return {"status": "duplicate" if exc.status_code == 409 else "ignored"}
        raise

    username = f"@{state.username}" if state.username else "(no username)"
    game_service._notify_admin(
        f"💰 Deposit received\n"
        f"From: {username} (id {telegram_id})\n"
        f"Sent: ${credit_usd:.2f} via {paid_currency} ({network})\n"
        f"Provider fee (covered by us): ${fee_usd:.2f}, net received: ${amount_usd:.2f}\n"
        f"Gold credited: {round(credit_usd * 10000):,}"
    )
    return {"status": "credited"}


# Game currencies shown on the deposit page; TON's price is keyed as GRAM
# on OxaPay. Prices are USD per coin.
PRICE_SYMBOLS = ("USDT", "TRX", "GRAM", "BNB", "DOGE", "LTC", "SOL", "POL")
_PRICES_CACHE: dict = {"at": 0.0, "prices": {}}
_PRICES_TTL_SECONDS = 300


def get_prices() -> dict[str, float]:
    """USD prices for the game's deposit currencies (5-minute cache).

    Returns an empty dict on any OxaPay failure so the game never breaks;
    the frontend falls back to "$1 worth of X" text then.
    """
    now = time.monotonic()
    if _PRICES_CACHE["prices"] and now - _PRICES_CACHE["at"] < _PRICES_TTL_SECONDS:
        return _PRICES_CACHE["prices"]
    if not settings.oxapay_merchant_api_key:
        return {}
    try:
        resp = httpx.get(
            f"{OXAPAY_API_BASE}/common/prices",
            headers={"merchant_api_key": settings.oxapay_merchant_api_key},
            timeout=10,
        )
        resp.raise_for_status()
        data = resp.json().get("data") or {}
        prices = {}
        for symbol in PRICE_SYMBOLS:
            try:
                price = float(data.get(symbol))
            except (TypeError, ValueError):
                continue
            if price > 0:
                prices[symbol] = price
    except Exception:
        return _PRICES_CACHE["prices"] or {}
    if prices:
        _PRICES_CACHE.update(at=now, prices=prices)
    return prices
