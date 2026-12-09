from functools import lru_cache
from zoneinfo import ZoneInfo

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration, read from the environment or `backend/.env`."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # ── Core ────────────────────────────────────────────────────────────
    environment: str = "development"  # development | production | test
    database_url: str = "mysql+pymysql://aathlytx:aathlytx@127.0.0.1:3306/aathlytx?charset=utf8mb4"
    sql_echo: bool = False
    api_docs: bool | None = None  # /docs + /openapi.json; default on except in production (~7 MB RSS)
    db_pool_size: int = 5

    # ── Auth ────────────────────────────────────────────────────────────
    jwt_secret: str = "dev-only-change-me-to-a-long-random-string"
    jwt_expires_minutes: int = 60 * 12
    cors_origins: list[str] = ["http://localhost:3000"]

    # ── Gym ─────────────────────────────────────────────────────────────
    gym_name: str = "Man of Steel"
    gym_branch: str = "Coimbatore"
    gym_city: str = "Tamil Nadu"
    time_zone: str = "Asia/Kolkata"
    floor_capacity: int = 160
    open_hour: int = 5
    close_hour: int = 23

    # ── Membership rules ───────────────────────────────────────────────
    expiring_days: int = 10  # a membership ending within N days is "expiring"
    invoice_due_days: int = 7  # payment terms for invoices raised at the desk
    gst_rate: float = 0.18  # prices are GST-inclusive
    renewal_reminder_days: list[int] = [7, 3, 0]  # days before expiry
    winback_after_days: int = 3  # days after expiry
    dues_reminder_every_days: int = 3
    max_stay_hours: float = 5  # auto check-out anyone who forgot to punch out
    photo_max_bytes: int = 2 * 1024 * 1024  # member photos (stored as MEDIUMBLOB, ≤16 MB hard limit)

    # ── Integrations ───────────────────────────────────────────────────
    biometric_webhook_secret: str | None = None
    adms_auto_register: bool = True  # accept ADMS pushes from unknown serials (registers them)
    # "none": reminders stay queued in the outbox until a provider is wired in.
    # "log":  mark them sent and write them to the log (development).
    reminder_sender: str = "none"
    enable_scheduler: bool = False
    floor_simulator: bool = False  # demo/training: synthetic punches through the real gate pipeline  # run daily jobs inside the API process (single worker only)

    @property
    def tz(self) -> ZoneInfo:
        return ZoneInfo(self.time_zone)

    @property
    def is_production(self) -> bool:
        return self.environment == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
