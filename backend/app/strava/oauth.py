"""Strava OAuth2 authorization-code flow with automatic access-token refresh."""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode

import httpx

from app.config import Settings
from app.schemas import StravaAthlete
from app.strava.errors import StravaAuthError
from app.strava.normalize import normalize_athlete
from app.strava.token_store import StoredSession, TokenStore

logger = logging.getLogger(__name__)

# Refresh slightly before expiry so an in-flight request never carries a dead token.
REFRESH_MARGIN_SEC = 60


@dataclass
class TokenSet:
    access_token: str | None = None
    refresh_token: str | None = None
    expires_at: int | None = None

    @property
    def has_any(self) -> bool:
        return bool(self.access_token or self.refresh_token)


class StravaOAuth:
    """Owns the live Strava session: authorize URL, code exchange, and token refresh."""

    def __init__(self, settings: Settings, http: httpx.AsyncClient) -> None:
        self._settings = settings
        self._http = http
        self._tokens = TokenSet(
            access_token=settings.strava_access_token,
            refresh_token=settings.strava_refresh_token,
            expires_at=settings.strava_token_expires_at,
        )
        self._refresh_lock = asyncio.Lock()
        self.athlete_summary: StravaAthlete | None = None
        self._store = (
            TokenStore(settings.strava_token_store_path)
            if settings.strava_token_store_path
            else None
        )
        self._restore_persisted_session()

    @property
    def tokens(self) -> TokenSet:
        return self._tokens

    @property
    def can_use_live(self) -> bool:
        return self._settings.strava_configured and self._tokens.has_any

    def authorize_url(self, state: str) -> str:
        self._require_app_credentials("start Strava OAuth")
        params = {
            "client_id": self._settings.strava_client_id,
            "redirect_uri": self._settings.strava_redirect_uri,
            "response_type": "code",
            "approval_prompt": "auto",
            "scope": self._settings.strava_scopes,
            "state": state,
        }
        return f"{self._settings.strava_oauth_authorize_url}?{urlencode(params)}"

    async def exchange_code(self, code: str) -> None:
        self._require_app_credentials("exchange an OAuth code")
        payload = await self._post_token(
            {
                "client_id": self._settings.strava_client_id,
                "client_secret": self._settings.strava_client_secret,
                "code": code,
                "grant_type": "authorization_code",
            },
            action="code exchange",
        )
        self._apply_token_payload(payload)
        logger.info(
            "Strava OAuth code exchanged (athlete=%s, expires_at=%s)",
            (payload.get("athlete") or {}).get("id"),
            payload.get("expires_at"),
        )

    async def get_valid_access_token(self) -> str:
        if self._is_access_token_fresh():
            assert self._tokens.access_token is not None
            return self._tokens.access_token

        if not self._tokens.refresh_token:
            # A bare access token without expiry info: trust it and let Strava reject it.
            if self._tokens.access_token and self._tokens.expires_at is None:
                return self._tokens.access_token
            raise StravaAuthError(
                "No valid Strava access token or refresh token. Connect via OAuth "
                "(GET /api/auth/login) or set STRAVA_REFRESH_TOKEN in .env.",
                401,
            )

        async with self._refresh_lock:
            # Another coroutine may have refreshed while we waited for the lock.
            if self._is_access_token_fresh():
                assert self._tokens.access_token is not None
                return self._tokens.access_token
            return await self._refresh()

    def clear(self) -> None:
        self._tokens = TokenSet()
        self.athlete_summary = None
        if self._store:
            self._store.clear()
        logger.info("Cleared Strava OAuth session")

    # ------------------------------------------------------------------ internals

    def _is_access_token_fresh(self) -> bool:
        return bool(
            self._tokens.access_token
            and self._tokens.expires_at is not None
            and self._tokens.expires_at - time.time() > REFRESH_MARGIN_SEC
        )

    async def _refresh(self) -> str:
        self._require_app_credentials("refresh the Strava access token")
        payload = await self._post_token(
            {
                "client_id": self._settings.strava_client_id,
                "client_secret": self._settings.strava_client_secret,
                "grant_type": "refresh_token",
                "refresh_token": self._tokens.refresh_token,
            },
            action="token refresh",
        )
        self._apply_token_payload(payload)
        logger.info("Strava access token refreshed (expires_at=%s)", payload.get("expires_at"))
        assert self._tokens.access_token is not None
        return self._tokens.access_token

    async def _post_token(self, body: dict[str, Any], action: str) -> dict[str, Any]:
        try:
            response = await self._http.post(self._settings.strava_oauth_token_url, json=body)
        except httpx.HTTPError as exc:
            raise StravaAuthError(f"Strava OAuth {action} request failed: {exc}", 502) from exc
        if response.status_code >= 400:
            raise StravaAuthError(
                f"Strava OAuth {action} failed ({response.status_code}): {response.text}",
                response.status_code,
            )
        data = response.json()
        if not isinstance(data, dict) or "access_token" not in data:
            raise StravaAuthError(f"Strava OAuth {action} returned no access_token", 502)
        return data

    def _apply_token_payload(self, data: dict[str, Any]) -> None:
        self._tokens = TokenSet(
            access_token=data["access_token"],
            refresh_token=data.get("refresh_token") or self._tokens.refresh_token,
            expires_at=int(data["expires_at"]) if data.get("expires_at") is not None else None,
        )
        athlete = data.get("athlete")
        if isinstance(athlete, dict) and athlete.get("id") is not None:
            self.athlete_summary = normalize_athlete(athlete)
        if self._store:
            self._store.save(
                StoredSession(
                    access_token=self._tokens.access_token,
                    refresh_token=self._tokens.refresh_token,
                    expires_at=self._tokens.expires_at,
                    athlete=self.athlete_summary.model_dump() if self.athlete_summary else None,
                )
            )

    def _restore_persisted_session(self) -> None:
        """Prefer the persisted (most recently rotated) tokens over static .env values."""
        stored = self._store.load() if self._store else None
        if stored is None:
            return
        self._tokens = TokenSet(stored.access_token, stored.refresh_token, stored.expires_at)
        if stored.athlete:
            self.athlete_summary = normalize_athlete(stored.athlete)
        logger.info("Restored persisted Strava session (expires_at=%s)", stored.expires_at)

    def _require_app_credentials(self, action: str) -> None:
        if not self._settings.strava_configured:
            raise StravaAuthError(
                f"STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET must be set in .env to {action}.",
                400,
            )
