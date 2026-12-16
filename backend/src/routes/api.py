import hmac
import json
import re

import httpx
from fastapi.responses import PlainTextResponse
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from src.config.database import get_db
from src.config.settings import settings
from src.middleware.telegram_auth import AuthenticatedTelegramUser, get_current_telegram_user
from src.models.schemas import (
    AdRewardResponse,
    AdSessionRequest,
    AdSessionResponse,
    AuthInitRequest,
    ClaimMapRequest,
    ClaimQuestRequest,
    ClaimResponse,
    DepositAddressRequest,
    DepositAddressResponse,
    DepositRequest,
    GameStateResponse,
    HireCrewRequest,
    LeaderboardResponse,
    SupportTicketRequest,
    SupportTicketResponse,
    TonDepositIntentRequest,
    TonDepositIntentResponse,
    TonDepositVerifyRequest,
    UnlockMapRequest,
    WalletHistoryResponse,
    WithdrawRequest,
)
from src.services import game_service, oxapay, oxapay_payout, tonconnect

router = APIRouter(prefix="/api", tags=["pirate-fleet"])


def _extract_client_ip(request: Request) -> str | None:
    # nginx sets X-Real-IP from the actual TCP peer; the first
    # X-Forwarded-For entry is client-supplied and spoofable, which would
    # let referral farms dodge the same-IP guard.
    real_ip = request.headers.get("x-real-ip")
    if real_ip:
        return real_ip.strip()
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[-1].strip()
    return request.client.host if request.client else None


@router.get("/prices")
def public_prices() -> dict:
    """Public USD prices for deposit currencies (no auth), so the deposit
    page can show the minimum in coin amount instead of dollars."""
    return {"prices": oxapay.get_prices()}



@router.post("/auth/init", response_model=GameStateResponse)
def auth_init(
    request: Request,
    payload: AuthInitRequest | None = None,
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> GameStateResponse:
    return game_service.init_or_get_user(
        db=db,
        telegram_id=tg_user.telegram_id,
        username=tg_user.username,
        first_name=tg_user.first_name,
        last_name=tg_user.last_name,
        referral_code=payload.referral_code if payload else None,
        signup_ip=_extract_client_ip(request),
    )



GAME_WEB_APP_URL = "https://piratefleet.space/"


@router.post("/telegram/webhook")
async def telegram_webhook(request: Request) -> dict[str, bool]:
    """Handle bot updates: /start [ref_<telegram_id>] replies with a Play button.

    Referral links use t.me/<bot>?start=ref_<id> because startapp deep links
    only work when a Main Mini App is configured in BotFather. The Play
    button carries the referral code into the web app as ?startapp=ref_<id>,
    which the frontend forwards to /api/auth/init.
    """
    if settings.telegram_webhook_secret:
        received = request.headers.get("x-telegram-bot-api-secret-token", "")
        if not hmac.compare_digest(received, settings.telegram_webhook_secret):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid webhook secret")

    update = await request.json()
    message = update.get("message") or {}
    chat_id = (message.get("chat") or {}).get("id")
    text = (message.get("text") or "").strip()
    if not chat_id or not text.startswith("/start"):
        return {"ok": True}

    match = re.search(r"ref_\d+", text)
    game_url = GAME_WEB_APP_URL + (f"?startapp={match.group(0)}" if match else "")
    payload = {
        "chat_id": chat_id,
        "text": "Ahoy, Captain! 🏴‍☠️ Welcome to Pirate Fleet. Tap Play below and build your fleet!",
        "reply_markup": {
            "inline_keyboard": [[{"text": "🎮 Play Pirate Fleet", "web_app": {"url": game_url}}]]
        },
    }
    if settings.telegram_bot_token:
        async with httpx.AsyncClient(timeout=15) as client:
            await client.post(
                f"https://api.telegram.org/bot{settings.telegram_bot_token}/sendMessage",
                json=payload,
            )
    return {"ok": True}

@router.get("/state", response_model=GameStateResponse)
def get_state(
    request: Request,
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> GameStateResponse:
    return game_service.init_or_get_user(
        db=db,
        telegram_id=tg_user.telegram_id,
        username=tg_user.username,
        first_name=tg_user.first_name,
        last_name=tg_user.last_name,
        signup_ip=_extract_client_ip(request),
    )


@router.post("/maps/{map_id}/unlock", response_model=GameStateResponse)
def unlock_map(
    map_id: int,
    payload: UnlockMapRequest | None = None,
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> GameStateResponse:
    return game_service.unlock_map(
        db=db,
        telegram_id=tg_user.telegram_id,
        map_id=map_id,
        use_discount=bool(payload and payload.use_discount),
    )


@router.post("/maps/{map_id}/hire", response_model=GameStateResponse)
def hire_crew(
    map_id: int,
    payload: HireCrewRequest,
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> GameStateResponse:
    return game_service.hire_crew(
        db=db,
        telegram_id=tg_user.telegram_id,
        map_id=map_id,
        quantity=payload.quantity,
        mode=payload.mode,
    )


@router.post("/maps/{map_id}/upgrade-hold", response_model=GameStateResponse)
def upgrade_hold(
    map_id: int,
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> GameStateResponse:
    return game_service.upgrade_hold(db=db, telegram_id=tg_user.telegram_id, map_id=map_id)


@router.post("/maps/{map_id}/claim", response_model=ClaimResponse)
def claim_map(
    map_id: int,
    payload: ClaimMapRequest | None = None,
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> ClaimResponse:
    req = payload or ClaimMapRequest()
    return game_service.claim_map_loot(
        db=db,
        telegram_id=tg_user.telegram_id,
        map_id=map_id,
        ad_verified=req.ad_verified,
        ad_token=req.ad_token,
    )


@router.post("/referral/transfer", response_model=GameStateResponse)
def transfer_partner(
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> GameStateResponse:
    return game_service.transfer_partner_balance(db=db, telegram_id=tg_user.telegram_id)


@router.post("/ads/session", response_model=AdSessionResponse)
def create_ad_session_endpoint(
    payload: AdSessionRequest,
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> AdSessionResponse:
    token = game_service.create_ad_session(
        db=db,
        telegram_id=tg_user.telegram_id,
        placement=payload.placement,
        map_id=payload.map_id,
    )
    return AdSessionResponse(
        session_token=token,
        min_watch_seconds=game_service.AD_SESSION_MIN_WATCH_SECONDS,
    )


@router.get("/ads/reward", response_model=AdRewardResponse)
def ad_reward_callback(
    userid: int | None = Query(default=None, description="telegram_id (postback mode only)"),
    placement: str = Query(default="treasure", description="ad placement"),
    map_id: int | None = Query(default=None),
    transaction_id: str | None = Query(default=None),
    secret: str | None = Query(default=None),
    session_token: str | None = Query(default=None),
    x_telegram_init_data: str | None = Header(default=None),
    x_telegram_user_id: int | None = Header(default=None),
    x_telegram_username: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> AdRewardResponse:
    # Server-to-server postback mode: shared secret + explicit userid and no
    # Telegram auth headers. In-game calls always go through Telegram auth
    # and must present a one-time ad session token, even if a postback
    # secret is configured.
    is_postback = bool(
        settings.ad_postback_secret
        and secret
        and hmac.compare_digest(secret, settings.ad_postback_secret)
        and not x_telegram_init_data
    )
    if secret and not is_postback:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid ad postback secret")
    if is_postback:
        if userid is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Missing userid for ad postback callback",
            )
        target_tg_id = userid
    else:
        tg_user = get_current_telegram_user(
            x_telegram_init_data=x_telegram_init_data,
            x_telegram_user_id=x_telegram_user_id,
            x_telegram_username=x_telegram_username,
        )
        if userid is not None and userid != tg_user.telegram_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Cannot trigger ad reward for another user",
            )
        target_tg_id = tg_user.telegram_id

    return game_service.process_ad_reward(
        db=db,
        telegram_id=target_tg_id,
        placement=placement,
        map_id=map_id,
        transaction_id=transaction_id,
        secret=secret,
        session_token=session_token,
        # Server-to-server ad postbacks (secret mode) are already
        # authenticated by the shared secret; in-game rewards must present
        # a one-time ad session token instead.
        require_session=not is_postback,
    )


@router.post("/wallet/deposit", response_model=GameStateResponse)
def wallet_deposit(
    payload: DepositRequest,
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> GameStateResponse:
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Direct deposit is disabled. Use the deposit address shown in the Wallet tab.",
    )


@router.post("/wallet/deposit/address", response_model=DepositAddressResponse)
def wallet_deposit_address(
    payload: DepositAddressRequest,
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> DepositAddressResponse:
    return oxapay.get_or_create_deposit_address(
        db=db,
        telegram_id=tg_user.telegram_id,
        currency=payload.currency,
        network=payload.network,
    )


@router.post("/wallet/tonconnect/deposit-intent", response_model=TonDepositIntentResponse)
def wallet_tonconnect_deposit_intent(
    payload: TonDepositIntentRequest,
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> TonDepositIntentResponse:
    return tonconnect.create_deposit_intent(
        db=db,
        telegram_id=tg_user.telegram_id,
        sender_address=payload.sender_address,
        amount_usdt=payload.amount_usdt,
    )


@router.post("/wallet/tonconnect/verify", response_model=GameStateResponse)
def wallet_tonconnect_verify(
    payload: TonDepositVerifyRequest,
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> GameStateResponse:
    return tonconnect.verify_deposit_intent(
        db=db,
        telegram_id=tg_user.telegram_id,
        intent_id=payload.intent_id,
    )


@router.post("/oxapay/webhook")
async def oxapay_webhook(request: Request, db: Session = Depends(get_db)) -> PlainTextResponse:
    raw_body = await request.body()
    if not oxapay.verify_webhook_signature(raw_body, request.headers.get("hmac")):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid signature")
    try:
        payload = json.loads(raw_body)
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid JSON")
    if isinstance(payload, dict):
        oxapay.handle_webhook(db, payload)
    # OxaPay expects HTTP 200 with body "ok" to stop retrying.
    return PlainTextResponse("ok")


@router.post("/oxapay/payout-webhook")
async def oxapay_payout_webhook(request: Request, db: Session = Depends(get_db)) -> PlainTextResponse:
    raw_body = await request.body()
    if not oxapay_payout.verify_payout_signature(raw_body, request.headers.get("hmac")):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid signature")
    try:
        payload = json.loads(raw_body)
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid JSON")
    if isinstance(payload, dict):
        oxapay_payout.handle_payout_callback(db, payload)
    return PlainTextResponse("ok")


@router.get("/leaderboard", response_model=LeaderboardResponse)
def get_leaderboard(
    limit: int = Query(default=20, ge=1, le=50),
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> LeaderboardResponse:
    return game_service.get_leaderboard(db=db, current_telegram_id=tg_user.telegram_id, limit=limit)


@router.get("/wallet/history", response_model=WalletHistoryResponse)
def wallet_history(
    limit: int = Query(default=20, ge=1, le=50),
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> WalletHistoryResponse:
    return game_service.get_wallet_history(db=db, telegram_id=tg_user.telegram_id, limit=limit)


@router.post("/wallet/withdraw", response_model=GameStateResponse)
def wallet_withdraw(
    payload: WithdrawRequest,
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> GameStateResponse:
    return game_service.request_withdrawal(
        db=db,
        telegram_id=tg_user.telegram_id,
        network=payload.network,
        address=payload.address,
        amount_gold=payload.amount_gold,
        via_ton_connect=payload.via_ton_connect,
    )


@router.post("/quests/{quest_id}/claim", response_model=GameStateResponse)
def claim_quest_endpoint(
    quest_id: str,
    payload: ClaimQuestRequest | None = None,
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> GameStateResponse:
    return game_service.claim_quest(
        db=db,
        telegram_id=tg_user.telegram_id,
        quest_id=quest_id,
        first_name=tg_user.first_name,
        last_name=tg_user.last_name,
        map_id=payload.map_id if payload else None,
    )


@router.post("/streak/claim", response_model=GameStateResponse)
def claim_daily_streak_endpoint(
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> GameStateResponse:
    return game_service.claim_daily_streak(db=db, telegram_id=tg_user.telegram_id)


@router.post("/support/tickets", response_model=SupportTicketResponse)
def create_support_ticket_endpoint(
    payload: SupportTicketRequest,
    tg_user: AuthenticatedTelegramUser = Depends(get_current_telegram_user),
    db: Session = Depends(get_db),
) -> SupportTicketResponse:
    return game_service.create_support_ticket(
        db=db,
        telegram_id=tg_user.telegram_id,
        topic=payload.topic,
        message=payload.message,
    )

