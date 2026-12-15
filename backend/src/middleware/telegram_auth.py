import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from urllib.parse import parse_qsl
from fastapi import Header, HTTPException, status

from src.config.settings import settings


@dataclass(frozen=True)
class AuthenticatedTelegramUser:
    telegram_id: int
    username: str | None
    first_name: str | None = None
    last_name: str | None = None


def verify_telegram_init_data(init_data: str, bot_token: str) -> AuthenticatedTelegramUser:
    """Validate Telegram Mini App initData signature per official Bot API HMAC-SHA256 spec."""
    parsed = dict(parse_qsl(init_data, keep_blank_values=True))
    received_hash = parsed.pop("hash", None)
    if not received_hash:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Telegram initData hash",
        )

    data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(parsed.items()))
    secret_key = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
    expected_hash = hmac.new(
        secret_key, data_check_string.encode("utf-8"), hashlib.sha256
    ).hexdigest()

    if not hmac.compare_digest(expected_hash, received_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Telegram initData signature",
        )

    # Reject stale/replayed initData: Telegram issues a fresh auth_date on
    # every Mini App open, so anything older than 24h is a replay.
    try:
        auth_date = int(parsed.get("auth_date") or 0)
    except ValueError:
        auth_date = 0
    now_ts = int(time.time())
    if not auth_date or now_ts - auth_date > 24 * 3600 or auth_date - now_ts > 300:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Telegram initData expired, please reopen the game",
        )

    raw_user = parsed.get("user")
    if not raw_user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing user payload in Telegram initData",
        )
    user_obj = json.loads(raw_user)
    return AuthenticatedTelegramUser(
        telegram_id=int(user_obj["id"]),
        username=user_obj.get("username") or user_obj.get("first_name"),
        first_name=user_obj.get("first_name"),
        last_name=user_obj.get("last_name"),
    )


def get_current_telegram_user(
    x_telegram_init_data: str | None = Header(default=None),
    x_telegram_user_id: int | None = Header(default=None),
    x_telegram_username: str | None = Header(default=None),
) -> AuthenticatedTelegramUser:
    """Resolve authenticated Telegram user from initData HMAC or dev header fallback."""
    if x_telegram_init_data and settings.telegram_bot_token:
        return verify_telegram_init_data(x_telegram_init_data, settings.telegram_bot_token)

    if settings.allow_dev_auth:
        return AuthenticatedTelegramUser(
            telegram_id=x_telegram_user_id or 7742091,
            username=x_telegram_username or "pirate_captain",
        )

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Telegram authentication required",
    )
