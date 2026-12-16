from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = "sqlite:///./pirate_fleet_local.db"
    telegram_bot_token: str = ""
    ad_postback_secret: str = ""
    ad_require_token: bool = True
    allow_dev_auth: bool = False  # fail closed; enable only via env for local dev
    admin_telegram_id: int = 0
    oxapay_merchant_api_key: str = ""
    telegram_webhook_secret: str = ""
    # OxaPay Payout API (separate key from merchant key; set on VM only).
    oxapay_payout_api_key: str = ""
    # Auto-payout stays OFF until the owner explicitly enables it.
    oxapay_auto_payout: bool = False
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    # TON Connect deposits land in the owner's own TON wallet (public
    # address only; the seed phrase never touches the server).
    ton_owner_address: str = "UQAzlLbQPqQl2SMDfQN2zOiuTu3bSxtz5ggD9WfyF0pIU298"
    ton_usdt_jetton_master: str = "EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs"
    toncenter_api_base: str = "https://toncenter.com/api/v3"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
