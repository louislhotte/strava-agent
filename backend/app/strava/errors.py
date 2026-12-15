"""Typed errors raised by the Strava integration layer and mapped to HTTP responses."""

from __future__ import annotations


class StravaError(Exception):
    """Base class: carries the HTTP status code the API should surface."""

    status_code: int = 500

    def __init__(self, message: str, status_code: int | None = None) -> None:
        super().__init__(message)
        self.message = message
        if status_code is not None:
            self.status_code = status_code


class StravaAuthError(StravaError):
    """OAuth configuration, code exchange, or token refresh failure."""

    status_code = 401


class StravaApiError(StravaError):
    """Non-2xx response from the Strava REST API."""

    status_code = 502


class StravaRateLimitError(StravaError):
    """Local guard or Strava 429: the 15-minute or daily read quota is exhausted."""

    status_code = 429

    def __init__(self, message: str, retry_after_sec: int) -> None:
        super().__init__(message, 429)
        self.retry_after_sec = retry_after_sec
