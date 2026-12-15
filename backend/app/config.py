"""Runtime configuration loaded from the repository-root ``.env`` file and environment."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]
ROOT_ENV_PATH = REPO_ROOT / ".env"
DEFAULT_TOKEN_STORE = REPO_ROOT / "backend" / ".strava_session.json"


class Settings(BaseSettings):
    """All settings are optional: with no Strava credentials the app runs in Demo Mode."""

    model_config = SettingsConfigDict(
        env_file=ROOT_ENV_PATH,
        env_file_encoding="utf-8",
        env_ignore_empty=True,
        extra="ignore",
    )

    backend_port: int = 8000
    frontend_url: str = "http://localhost:5173"

    strava_client_id: str | None = None
    strava_client_secret: str | None = None
    strava_redirect_uri: str = "http://localhost:8000/api/auth/callback"
    strava_scopes: str = "read,activity:read_all,profile:read_all"
    strava_refresh_token: str | None = None
    strava_access_token: str | None = None
    strava_token_expires_at: int | None = None
    strava_api_base_url: str = "https://www.strava.com/api/v3"
    strava_oauth_token_url: str = "https://www.strava.com/oauth/token"
    strava_oauth_authorize_url: str = "https://www.strava.com/oauth/authorize"
    # Where rotated OAuth tokens are persisted (git-ignored). Set to "off" to disable.
    strava_token_store_path: Path | None = DEFAULT_TOKEN_STORE

    athlete_max_hr: int = Field(default=192, ge=120, le=230)
    athlete_resting_hr: int = Field(default=50, ge=30, le=100)
    athlete_threshold_pace_sec_km: int = Field(default=255, ge=150, le=600)

    @field_validator(
        "strava_client_id",
        "strava_client_secret",
        "strava_refresh_token",
        "strava_access_token",
        mode="before",
    )
    @classmethod
    def _blank_to_none(cls, value: object) -> object:
        if isinstance(value, str) and not value.strip():
            return None
        return value.strip() if isinstance(value, str) else value

    @field_validator("strava_token_store_path", mode="before")
    @classmethod
    def _empty_path_disables_store(cls, value: object) -> object:
        disabled = {"", "off", "none", "false"}
        return None if isinstance(value, str) and value.strip().lower() in disabled else value

    @property
    def strava_configured(self) -> bool:
        return bool(self.strava_client_id and self.strava_client_secret)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
