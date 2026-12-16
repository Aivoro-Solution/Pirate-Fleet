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
    # TON Connect auto-payouts come from a dedicated hot wallet. The seed
    # phrase is set on the VM only (hidden-prompt script); empty = manual.
    ton_payout_address: str = "UQBC3D0mZTtKy0m5HYcwa11ORUCwU6CpgGn1TVWGHz6ukXYq"
    ton_payout_mnemonic: str = ""
    # How the payout seed derives its key: "ton-native" (24-word TON
    # phrase) or "bip39-slip10-44-607-0" / "bip39-slip10-44-607-0-0"
    # (12-word BIP39 phrase). Set by the seed script after it verifies
    # the derived address matches; empty = try every derivation.
    ton_payout_derivation: str = ""
    ton_auto_payout_daily_cap_usdt: float = 50.0

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
