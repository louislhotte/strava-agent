from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def test_health_reports_ok_and_strava_configuration(settings: Settings) -> None:
    with TestClient(create_app(settings)) as client:
        body = client.get("/api/health").json()
    assert body["status"] == "ok"
    assert body["service"] == "strava-pulse-backend"
    assert body["strava_configured"] is False


def test_settings_treat_blank_credentials_as_unset() -> None:
    settings = Settings(_env_file=None, strava_client_id="  ", strava_client_secret="")
    assert settings.strava_client_id is None
    assert settings.strava_configured is False


def test_openapi_schema_is_published(settings: Settings) -> None:
    with TestClient(create_app(settings)) as client:
        schema = client.get("/openapi.json").json()
    assert schema["info"]["title"] == "Strava Pulse API"
    assert "/api/health" in schema["paths"]
