from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = "sqlite:///./pirate_fleet_local.db"
    telegram_bot_token: str = ""
    adsgram_secret: str = ""
    adsgram_require_token: bool = True
    allow_dev_auth: bool = True
    admin_telegram_id: int = 0
    heleket_merchant_id: str = ""
    heleket_payment_api_key: str = ""
    ton_deposit_wallet: str = "UQAzlLbQPqQl2SMDfQN2zOiuTu3bSxtz5ggD9WfyF0pIU298"
    ton_usdt_master: str = "EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs"
    ton_usdt_master_raw: str = "0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe"
    ton_deposit_wallet_raw: str = "0:3394b6d03ea425d923037d0376cce8ae4eeddb4b1b73e60803f567f2174a4853"
    telegram_webhook_secret: str = ""
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
