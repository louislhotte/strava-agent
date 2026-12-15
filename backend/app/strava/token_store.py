"""Local persistence for the rotating Strava OAuth token set.

Strava may issue a new refresh token on every refresh, and the previous one stops
working once the new access token is used. Keeping only the value from ``.env`` in
memory would make live mode break after the first restart following a rotation, so
the latest token set is written to a git-ignored, owner-only (0600) JSON file.
"""

from __future__ import annotations

import json
import logging
import os
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)


@dataclass
class StoredSession:
    access_token: str | None
    refresh_token: str | None
    expires_at: int | None
    athlete: dict[str, Any] | None = None


class TokenStore:
    def __init__(self, path: Path) -> None:
        self.path = path

    def load(self) -> StoredSession | None:
        if not self.path.exists():
            return None
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
            session = StoredSession(
                access_token=raw.get("access_token"),
                refresh_token=raw.get("refresh_token"),
                expires_at=raw.get("expires_at"),
                athlete=raw.get("athlete"),
            )
        except (OSError, ValueError, AttributeError) as exc:
            logger.error("Ignoring unreadable Strava token store %s: %s", self.path, exc)
            return None
        if not session.refresh_token and not session.access_token:
            return None
        return session

    def save(self, session: StoredSession) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(asdict(session), handle, indent=2)
        os.replace(tmp, self.path)  # atomic: never leave a half-written token file
        logger.info("Persisted Strava token set to %s", self.path)

    def clear(self) -> None:
        try:
            self.path.unlink()
            logger.info("Deleted Strava token store %s", self.path)
        except FileNotFoundError:
            pass
