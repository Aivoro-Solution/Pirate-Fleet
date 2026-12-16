"""Test-suite safety net: tests must NEVER reach the real Telegram API.

On the VM the real bot token lives in backend/.env, so any test that
triggers a payout confirmation, an admin notification, or a webhook
reply would otherwise post to the real @PirateFleetPayments /
@PirateFleetX channels (this happened: fake 0xabc123 payout posts from
test runs). This autouse fixture hard-blocks every httpx call to
api.telegram.org for the whole suite. Tests that verify Telegram
payloads (test_payout_post.py) replace httpx.post with their own fake
via monkeypatch, which stacks on top of this guard and is undone
before it, so they keep working.
"""

import sys
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

TELEGRAM_HOST = "api.telegram.org"


def _blocked(url, *args, **kwargs):
    raise AssertionError(
        f"Test tried to call the real Telegram API ({url}). "
        "Mock the Telegram sender in the test instead."
    )


@pytest.fixture(autouse=True)
def block_real_telegram(monkeypatch):
    real_post = httpx.post
    real_get = httpx.get
    real_request = httpx.request

    def guarded_post(url, *args, **kwargs):
        if TELEGRAM_HOST in str(url):
            return _blocked(url)
        return real_post(url, *args, **kwargs)

    def guarded_get(url, *args, **kwargs):
        if TELEGRAM_HOST in str(url):
            return _blocked(url)
        return real_get(url, *args, **kwargs)

    def guarded_request(method, url, *args, **kwargs):
        if TELEGRAM_HOST in str(url):
            return _blocked(url)
        return real_request(method, url, *args, **kwargs)

    monkeypatch.setattr(httpx, "post", guarded_post)
    monkeypatch.setattr(httpx, "get", guarded_get)
    monkeypatch.setattr(httpx, "request", guarded_request)

    real_async_client = httpx.AsyncClient

    class GuardedAsyncClient(real_async_client):
        async def request(self, method, url, *args, **kwargs):
            if TELEGRAM_HOST in str(url):
                return _blocked(url)
            return await super().request(method, url, *args, **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", GuardedAsyncClient)
    yield
