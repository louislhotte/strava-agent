"""OAuth2 connect/callback, data-mode switching, and connection status."""

from __future__ import annotations

import logging
from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query
from fastapi.responses import RedirectResponse

from app.routes.deps import get_sources
from app.schemas import AuthStatusResponse, ModeRequest
from app.sources import DataSources
from app.strava.errors import StravaAuthError

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/auth", tags=["auth"])

Sources = Annotated[DataSources, Depends(get_sources)]


@router.get("/status", response_model=AuthStatusResponse)
async def auth_status(sources: Sources) -> AuthStatusResponse:
    return sources.status()


@router.get("/login", response_class=RedirectResponse, status_code=307)
async def oauth_login(sources: Sources) -> RedirectResponse:
    """Redirect the browser to Strava's consent screen."""
    state = sources.issue_oauth_state()
    return RedirectResponse(sources.oauth.authorize_url(state), status_code=307)


@router.get("/callback", response_class=RedirectResponse, status_code=307)
async def oauth_callback(
    sources: Sources,
    code: Annotated[str | None, Query()] = None,
    state: Annotated[str | None, Query()] = None,
    error: Annotated[str | None, Query()] = None,
) -> RedirectResponse:
    frontend = sources.settings.frontend_url.rstrip("/")
    if error:
        logger.error("Strava OAuth authorization denied: %s", error)
        return RedirectResponse(f"{frontend}/?oauth_error={quote(error)}", status_code=307)
    if not sources.consume_oauth_state(state):
        raise StravaAuthError(
            "OAuth state is missing, unknown, or expired. Restart the login.", 400
        )
    if not code or not code.strip():
        raise StravaAuthError("Missing OAuth authorization code in Strava callback.", 400)

    await sources.oauth.exchange_code(code.strip())
    sources.live.clear_cache()
    sources.set_mode("live")
    return RedirectResponse(f"{frontend}/?connected=1", status_code=307)


@router.post("/mode", response_model=AuthStatusResponse)
async def set_mode(body: ModeRequest, sources: Sources) -> AuthStatusResponse:
    sources.set_mode(body.mode)
    return sources.status()


@router.post("/logout", response_model=AuthStatusResponse)
async def logout(sources: Sources) -> AuthStatusResponse:
    sources.logout()
    return sources.status()
