"""OxaPay Payout API preparation (auto-payout OFF by default).

Docs (docs.oxapay.com / oxapay.com payout service):
- Create payout: POST https://api.oxapay.com/v1/payout with header
  ``payout_api_key``; body requires address, currency, amount; network is
  required for multi-network coins; optional callback_url, memo, description.
  Response returns ``track_id``.
- Payout info: GET https://api.oxapay.com/v1/payout/{track_id}
- Callbacks are signed HMAC-SHA512 over the raw POST body keyed with the
  Payout API Key (header ``HMAC``); payout statuses: Confirming (sent,
  awaiting network), Confirmed (paid), Failed. Response must be 200 "ok".

Nothing here runs automatically: withdrawals stay manual until the owner
sets OXAPAY_AUTO_PAYOUT=true AND wires the trigger. The callback endpoint
only completes a withdrawal that already has a payout_track_id stored.
"""

import hashlib
import hmac
from datetime import datetime, timezone
from decimal import Decimal

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from src.config.settings import settings
from src.models.entities import Withdrawal

OXAPAY_API_BASE = "https://api.oxapay.com/v1"
PAYOUT_CALLBACK_URL = "https://pirate-api.cortexflow.tech/api/oxapay/payout-webhook"
PAYMENTS_CHANNEL_ID = -1006014091464  # @PirateFleetPayments

# Game withdrawal network label -> OxaPay network name.
PAYOUT_NETWORKS = {
    "USDT-BEP20": "BSC",
    "USDT-TON": "TON",
    "USDT-Polygon": "Polygon",
    # Legacy short labels.
    "BEP20": "BSC",
    "TON": "TON",
    "Polygon": "Polygon",
}


def payout_configured() -> bool:
    return bool(settings.oxapay_payout_api_key)


def verify_payout_signature(raw_body: bytes, hmac_header: str | None) -> bool:
    """HMAC-SHA512 of raw body keyed with the Payout API Key."""
    if not settings.oxapay_payout_api_key or not hmac_header:
        return False
    expected = hmac.new(
        settings.oxapay_payout_api_key.encode(), raw_body, hashlib.sha512
    ).hexdigest()
    return hmac.compare_digest(expected, hmac_header.strip().lower())


def create_payout(db: Session, withdrawal: Withdrawal) -> str:
    """Create an OxaPay payout for a PENDING withdrawal; store track_id.

    Raises RuntimeError when the key is missing or OxaPay rejects, so the
    manual flow remains the fallback. Never called automatically while
    OXAPAY_AUTO_PAYOUT is false.
    """
    if not payout_configured():
        raise RuntimeError("Payout API key is not configured.")
    network = PAYOUT_NETWORKS.get(withdrawal.network)
    if network is None:
        raise RuntimeError(f"Unsupported payout network: {withdrawal.network}")
    response = httpx.post(
        f"{OXAPAY_API_BASE}/payout",
        headers={"payout_api_key": settings.oxapay_payout_api_key},
        json={
            "address": withdrawal.address,
            "currency": "USDT",
            "amount": float(withdrawal.net_amount_usdt or withdrawal.amount_usdt),
            "network": network,
            "callback_url": PAYOUT_CALLBACK_URL,
            "description": f"Pirate Fleet withdrawal #{withdrawal.id}",
        },
        timeout=30,
    )
    response.raise_for_status()
    data = response.json().get("data") or {}
    track_id = str(data.get("track_id") or "")
    if not track_id:
        raise RuntimeError("OxaPay payout response had no track_id.")
    withdrawal.payout_track_id = track_id
    db.commit()
    return track_id


def get_payout_status(track_id: str) -> dict:
    if not payout_configured():
        raise RuntimeError("Payout API key is not configured.")
    response = httpx.get(
        f"{OXAPAY_API_BASE}/payout/{track_id}",
        headers={"payout_api_key": settings.oxapay_payout_api_key},
        timeout=30,
    )
    response.raise_for_status()
    return response.json().get("data") or {}


GAME_URL = "https://piratefleet.cortexflow.tech/"
EXPLORER_TX_URLS = {
    "BEP20": "https://bscscan.com/tx/",
    "TON": "https://tonviewer.com/transaction/",
    "Polygon": "https://polygonscan.com/tx/",
}


def format_coins(amount_gold) -> str:
    """1507 -> '1 507', 50000 -> '50 000' (space thousand separator)."""
    whole = int(Decimal(str(amount_gold)).to_integral_value())
    return f"{whole:,}".replace(",", " ")


def payout_confirmation_text(withdrawal: Withdrawal) -> str:
    network_label = withdrawal.network.replace("USDT-", "")
    explorer = EXPLORER_TX_URLS.get(network_label, "")
    tx_line = f"{explorer}{withdrawal.tx_hash}" if explorer and withdrawal.tx_hash else (withdrawal.tx_hash or "")
    return (
        "🎉 Payout sent!\n\n"
        f"Amount in coins: {format_coins(withdrawal.amount_gold)}\n"
        f"Payout method: USDT {network_label}\n\n"
        "Blockchain transaction\n"
        f"{tx_line}"
    )


def _post_payout_confirmation(db: Session, withdrawal: Withdrawal) -> None:
    """English confirmation to @PirateFleetPayments (best-effort, no user identity)."""
    if not settings.telegram_bot_token:
        return
    try:
        httpx.post(
            f"https://api.telegram.org/bot{settings.telegram_bot_token}/sendMessage",
            json={
                "chat_id": PAYMENTS_CHANNEL_ID,
                "text": payout_confirmation_text(withdrawal),
                "reply_markup": {
                    "inline_keyboard": [
                        [{"text": "⚓ Enter Pirate Fleet", "web_app": {"url": GAME_URL}}]
                    ]
                },
            },
            timeout=10,
        )
    except Exception:
        pass


def handle_payout_callback(db: Session, payload: dict) -> None:
    """Apply a verified OxaPay payout callback. Duplicate-safe."""
    if str(payload.get("type", "")).lower() != "payout":
        return
    track_id = str(payload.get("track_id") or "")
    if not track_id:
        return
    withdrawal = db.execute(
        select(Withdrawal).where(Withdrawal.payout_track_id == track_id).with_for_update()
    ).scalar_one_or_none()
    if withdrawal is None or withdrawal.status == "COMPLETED":
        return  # unknown or duplicate callback: no-op
    status_value = str(payload.get("status", "")).strip().lower()
    if status_value == "confirmed":
        withdrawal.status = "COMPLETED"
        withdrawal.tx_hash = str(payload.get("tx_hash") or withdrawal.tx_hash or track_id)
        withdrawal.completed_at = datetime.now(timezone.utc)
        db.commit()
        _post_payout_confirmation(db, withdrawal)
    elif status_value in {"failed", "rejected", "canceled", "cancelled"}:
        # Leave PENDING for manual handling; alert the admin channel.
        db.rollback()
        from src.services.game_service import _notify_admin

        _notify_admin(
            f"⚠️ OxaPay payout {status_value} for withdrawal #{withdrawal.id} "
            f"({withdrawal.amount_usdt} USDT). Manual payout needed."
        )
    else:
        db.rollback()  # confirming/processing: wait for final callback
