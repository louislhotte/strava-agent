"""FastAPI application factory for the Strava Pulse backend."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime

import httpx
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import Settings, get_settings
from app.demo.transport import DemoStravaApi
from app.routes import auth, dashboard
from app.schemas import HealthResponse
from app.sources import DataSources
from app.strava.errors import StravaError, StravaRateLimitError

logger = logging.getLogger("app")

HTTP_TIMEOUT = httpx.Timeout(20.0, connect=5.0)


def configure_logging() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="[%(asctime)s] [%(levelname)s] %(name)s: %(message)s",
    )


def create_app(
    settings: Settings | None = None,
    live_transport: httpx.AsyncBaseTransport | None = None,
    demo_api: DemoStravaApi | None = None,
) -> FastAPI:
    """Build the app. Tests inject ``live_transport`` to fake the real Strava API."""
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, transport=live_transport) as live_http:
            sources = DataSources(settings, live_http, demo_api)
            app.state.sources = sources
            logger.info(
                "Strava Pulse backend ready (mode=%s, strava_configured=%s)",
                sources.mode,
                settings.strava_configured,
            )
            try:
                yield
            finally:
                await sources.aclose()

    app = FastAPI(
        title="Strava Pulse API",
        version="0.2.0",
        summary="Strava API v3 telemetry with deterministic, zero-AI training analytics.",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.frontend_url],
        allow_credentials=True,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
    )

    @app.exception_handler(StravaError)
    async def strava_error_handler(_: Request, exc: StravaError) -> JSONResponse:
        logger.error("%s (%s): %s", type(exc).__name__, exc.status_code, exc.message)
        headers = (
            {"Retry-After": str(exc.retry_after_sec)}
            if isinstance(exc, StravaRateLimitError)
            else None
        )
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": type(exc).__name__, "message": exc.message},
            headers=headers,
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
        message = "; ".join(
            f"{'.'.join(str(p) for p in err['loc'])}: {err['msg']}" for err in exc.errors()
        )
        logger.error("Request validation error: %s", message)
        return JSONResponse(
            status_code=422, content={"error": "ValidationError", "message": message}
        )

    @app.get("/api/health", response_model=HealthResponse, tags=["meta"])
    async def health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            service="strava-pulse-backend",
            timestamp=datetime.now(UTC).isoformat(),
            strava_configured=settings.strava_configured,
        )

    app.include_router(auth.router)
    app.include_router(dashboard.router)
    return app


configure_logging()
app = create_app()
