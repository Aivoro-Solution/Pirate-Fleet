from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = "sqlite:///./pirate_fleet_local.db"
    telegram_bot_token: str = ""
    adsgram_secret: str = ""
    adsgram_require_token: bool = True
    allow_dev_auth: bool = False  # fail closed; enable only via env for local dev
    admin_telegram_id: int = 0
    oxapay_merchant_api_key: str = ""
    telegram_webhook_secret: str = ""
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
