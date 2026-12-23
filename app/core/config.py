from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Substrings that mark a value as an example/placeholder rather than a real
# secret. A production start must never run with one of these in SECRET_KEY.
SECRET_KEY_PLACEHOLDER_MARKERS = (
    "your-",
    "your_",
    "change-in-production",
    "change_in_production",
    "change-me",
    "change_me",
    "changeme",
    "your-super-secret",
    "placeholder",
)

# A signing key shorter than this is brute-forceable; HS256 needs real entropy.
_MIN_SECRET_KEY_LENGTH = 32


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    # Application
    APP_NAME: str = "MyLofi"
    APP_VERSION: str = "1.0.0"
    DEBUG: bool = False
    ENVIRONMENT: str = "development"
    LOG_LEVEL: str = "INFO"

    # Server
    HOST: str = "0.0.0.0"
    PORT: int = 8000

    # Database
    DATABASE_URL: str
    DATABASE_ECHO: bool = False

    # JWT
    SECRET_KEY: str
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 120
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30

    @field_validator("SECRET_KEY")
    @classmethod
    def _validate_secret_key(cls, value: str) -> str:
        """Reject empty, placeholder, or too-short signing secrets.

        The field has no default, so a missing value already fails startup. This
        guards the other failure mode: a value that is present but is the
        example placeholder (or simply too short), which would let anyone forge
        access/refresh JWTs.
        """
        if not value or len(value) < _MIN_SECRET_KEY_LENGTH:
            raise ValueError(
                f"SECRET_KEY must be at least {_MIN_SECRET_KEY_LENGTH} characters long"
            )
        lowered = value.lower().replace("-", "_")
        for marker in SECRET_KEY_PLACEHOLDER_MARKERS:
            if marker.replace("-", "_") in lowered:
                raise ValueError(
                    "SECRET_KEY is a placeholder value; generate a real secret "
                    'with: python -c "import secrets;print(secrets.token_urlsafe(48))"'
                )
        return value

    # CORS
    CORS_ORIGINS: list[str] = ["http://localhost:8000", "http://127.0.0.1:8000"]

    # Vision API (legacy)
    VISION_API_URL: str = "http://localhost:8001/analyze"
    VISION_API_KEY: str = ""

    # AI Vision Cascade (Cloudflare Worker Proxy)
    WORKER_URL: str = ""
    GEMINI_API_KEY: str = ""
    OPEN_ROUTER_API_KEY: str = ""

    # Web Push (VAPID)
    VAPID_PRIVATE_KEY: str = ""
    VAPID_PUBLIC_KEY: str = ""
    VAPID_CLAIMS_SUB: str = "mailto:admin@mylofi.app"

    # Telegram Mini App (InspectorAI bot)
    # Bot token is server-only: it is used to verify WebApp initData and must
    # never be exposed to the frontend.
    TELEGRAM_BOT_TOKEN: str = ""
    TELEGRAM_BOT_USERNAME: str = ""
    TELEGRAM_WEBAPP_URL: str = "https://mylofi.live"
    TELEGRAM_AUTH_MAX_AGE_SECONDS: int = 600

    # Email (Brevo API)
    BREVO_API_KEY: str = ""
    BREVO_SENDER_EMAIL: str = "classname1984@gmail.com"
    BREVO_SENDER_NAME: str = "MyLofi"

    # File upload
    MAX_FILE_SIZE_MB: int = 10
    UPLOAD_DIR: str = "./uploads"


@lru_cache
def get_settings() -> Settings:
    return Settings()
