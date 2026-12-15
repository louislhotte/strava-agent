"""FastAPI dependencies."""

from __future__ import annotations

from fastapi import Request

from app.sources import DataSources


def get_sources(request: Request) -> DataSources:
    return request.app.state.sources
