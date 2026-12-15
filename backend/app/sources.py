"""Demo/live data-source switching on top of one shared Strava client implementation."""

from __future__ import annotations

import logging
import secrets
import time

import httpx

from app.analytics.common import AthleteProfile
from app.config import Settings
from app.demo.transport import DEMO_ACCESS_TOKEN, DEMO_BASE_URL, DemoStravaApi
from app.schemas import AuthStatusResponse, DataSourceMode, EnvChecklist
from app.strava.client import StravaApiClient
from app.strava.errors import StravaAuthError
from app.strava.oauth import StravaOAuth
from app.strava.rate_limit import RateLimitTracker

logger = logging.getLogger(__name__)

OAUTH_STATE_TTL_SEC = 600


async def _demo_token() -> str:
    return DEMO_ACCESS_TOKEN


class DataSources:
    """Holds the live and demo Strava clients and which one currently serves requests."""

    def __init__(
        self,
        settings: Settings,
        live_http: httpx.AsyncClient,
        demo_api: DemoStravaApi | None = None,
    ) -> None:
        self.settings = settings
        self.profile = AthleteProfile(
            max_hr=settings.athlete_max_hr,
            resting_hr=settings.athlete_resting_hr,
            threshold_pace_sec_km=settings.athlete_threshold_pace_sec_km,
        )
        self.oauth = StravaOAuth(settings, live_http)
        self.live = StravaApiClient(
            live_http, self.oauth.get_valid_access_token, settings.strava_api_base_url
        )
        self.demo_api = demo_api or DemoStravaApi()
        self._demo_http = httpx.AsyncClient(transport=self.demo_api.transport())
        self.demo = StravaApiClient(
            self._demo_http, _demo_token, DEMO_BASE_URL, RateLimitTracker(100, 1000)
        )
        self.mode: DataSourceMode = "live" if self.oauth.can_use_live else "demo"
        self._oauth_states: dict[str, float] = {}
        logger.info("Data source initialised in %s mode", self.mode)

    @property
    def client(self) -> StravaApiClient:
        return self.live if self.mode == "live" else self.demo

    def set_mode(self, mode: DataSourceMode) -> None:
        if mode == "live" and not self.oauth.can_use_live:
            raise StravaAuthError(
                "Cannot switch to live Strava mode without STRAVA_CLIENT_ID, "
                "STRAVA_CLIENT_SECRET, and an OAuth session or STRAVA_REFRESH_TOKEN.",
                400,
            )
        self.mode = mode
        logger.info("Data source mode set to %s", mode)

    def logout(self) -> None:
        self.oauth.clear()
        self.live.clear_cache()
        self.live.last_synced_at = None
        self.live.athlete = None
        self.mode = "demo"

    # ------------------------------------------------------------------ OAuth CSRF state

    def issue_oauth_state(self) -> str:
        now = time.monotonic()
        self._oauth_states = {s: t for s, t in self._oauth_states.items() if t > now}
        state = secrets.token_urlsafe(24)
        self._oauth_states[state] = now + OAUTH_STATE_TTL_SEC
        return state

    def consume_oauth_state(self, state: str | None) -> bool:
        expires_at = self._oauth_states.pop(state or "", None)
        return expires_at is not None and expires_at > time.monotonic()

    # ------------------------------------------------------------------ status

    def status(self) -> AuthStatusResponse:
        tokens = self.oauth.tokens
        return AuthStatusResponse(
            mode=self.mode,
            strava_configured=self.settings.strava_configured,
            live_connected=self.mode == "live" and self.oauth.can_use_live,
            can_switch_to_live=self.oauth.can_use_live,
            env_checklist=EnvChecklist(
                client_id_set=bool(self.settings.strava_client_id),
                client_secret_set=bool(self.settings.strava_client_secret),
                refresh_token_set=bool(tokens.refresh_token),
                redirect_uri=self.settings.strava_redirect_uri,
                scopes=self.settings.strava_scopes,
            ),
            rate_limit=self.client.rate_limit.snapshot(),
            athlete_summary=self.client.athlete or self.oauth.athlete_summary,
            last_synced_at=self.client.last_synced_at,
        )

    async def aclose(self) -> None:
        await self._demo_http.aclose()
