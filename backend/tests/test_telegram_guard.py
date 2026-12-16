"""The conftest guard must make real Telegram calls impossible in tests,
even with a bot token configured (on the VM the real token is in .env).
Production behaviour is unchanged: outside pytest the guard does not
exist and payout confirmations post normally."""

import sys
from decimal import Decimal
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.config.settings import settings
from src.models.entities import Withdrawal
from src.services import oxapay_payout


def test_httpx_telegram_call_is_blocked():
    with pytest.raises(AssertionError, match="real Telegram API"):
        httpx.post("https://api.telegram.org/botTEST/sendMessage", json={})


def test_payout_confirmation_cannot_reach_telegram(monkeypatch):
    monkeypatch.setattr(settings, "telegram_bot_token", "test-token")
    w = Withdrawal(
        user_id=1,
        amount_gold=Decimal("50000"),
        amount_usdt=Decimal("1"),
        network="USDT-BEP20",
        address="0x" + "a" * 40,
        status="COMPLETED",
        tx_hash="0xabc123",
    )
    # The guard blocks the HTTP call; the sender swallows it and reports
    # failure instead of posting to the real channel.
    assert oxapay_payout.post_payout_confirmation(w) is False
