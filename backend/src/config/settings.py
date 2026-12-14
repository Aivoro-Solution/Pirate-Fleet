from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = "sqlite:///./pirate_fleet_local.db"
    telegram_bot_token: str = ""
    ad_postback_secret: str = ""
    ad_require_token: bool = True
    allow_dev_auth: bool = False  # fail closed; enable only via env for local dev
    admin_telegram_id: int = 0
    # Telegram IDs allowed to use the in-game RESTART (test) button in prod.
    test_reset_telegram_ids: str = "7559134196"
    oxapay_merchant_api_key: str = ""
    telegram_webhook_secret: str = ""
    # OxaPay Payout API (separate key from merchant key; set on VM only).
    oxapay_payout_api_key: str = ""
    # Auto-payout stays OFF until the owner explicitly enables it.
    oxapay_auto_payout: bool = False
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
