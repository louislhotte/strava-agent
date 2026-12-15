from __future__ import annotations

import pytest

from app.config import Settings


@pytest.fixture
def settings() -> Settings:
    """Settings isolated from the developer's real .env file."""
    return Settings(_env_file=None)
