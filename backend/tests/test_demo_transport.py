"""Demo Mode must be indistinguishable from the Strava API v3 at the HTTP level."""

from __future__ import annotations

import asyncio
import itertools
from datetime import datetime

import httpx
import pytest

from app.demo.dataset import DEMO_ATHLETE_ID, PARIS, build_demo_dataset
from app.demo.transport import DEMO_ACCESS_TOKEN, DEMO_BASE_URL, DemoStravaApi
from app.polyline import decode_polyline
from app.strava.client import StravaApiClient
from app.strava.normalize import STREAM_KEYS

NOW = datetime(2026, 12, 15, 12, 0, tzinfo=PARIS)

# Required keys of Strava's SummaryActivity / DetailedActivity / ActivityStats resources.
SUMMARY_KEYS = {
    "id",
    "resource_state",
    "athlete",
    "name",
    "distance",
    "moving_time",
    "elapsed_time",
    "total_elevation_gain",
    "type",
    "sport_type",
    "workout_type",
    "start_date",
    "start_date_local",
    "timezone",
    "utc_offset",
    "achievement_count",
    "kudos_count",
    "comment_count",
    "athlete_count",
    "photo_count",
    "map",
    "trainer",
    "commute",
    "manual",
    "private",
    "visibility",
    "flagged",
    "gear_id",
    "start_latlng",
    "end_latlng",
    "average_speed",
    "max_speed",
    "has_heartrate",
    "average_heartrate",
    "max_heartrate",
    "elev_high",
    "elev_low",
    "upload_id",
    "external_id",
    "pr_count",
    "total_photo_count",
    "has_kudoed",
    "suffer_score",
}
DETAIL_KEYS = SUMMARY_KEYS | {
    "description",
    "calories",
    "gear",
    "splits_metric",
    "laps",
    "best_efforts",
    "segment_efforts",
    "device_name",
    "embed_token",
    "photos",
}
STATS_KEYS = {
    "biggest_ride_distance",
    "biggest_climb_elevation_gain",
    *(
        f"{scope}_{sport}_totals"
        for scope in ("recent", "ytd", "all")
        for sport in ("run", "ride", "swim")
    ),
}


@pytest.fixture(scope="module")
def api() -> DemoStravaApi:
    return DemoStravaApi(lambda: build_demo_dataset(NOW))


def get(api: DemoStravaApi, path: str, token: str = DEMO_ACCESS_TOKEN, **params) -> httpx.Response:
    request = httpx.Request(
        "GET",
        f"{DEMO_BASE_URL}{path}",
        params=params,
        headers={"Authorization": f"Bearer {token}"},
    )
    return api.handle(request)


def test_dataset_is_deterministic_for_a_given_day() -> None:
    first = build_demo_dataset(NOW)
    second = build_demo_dataset(NOW)
    assert first.activities == second.activities
    assert first.detail_and_streams(first.activities[0]["id"]) == second.detail_and_streams(
        second.activities[0]["id"]
    )


def test_unauthenticated_requests_get_strava_fault(api: DemoStravaApi) -> None:
    response = get(api, "/athlete", token="nope")
    assert response.status_code == 401
    assert response.json()["message"] == "Authorization Error"


def test_resources_match_strava_schemas(api: DemoStravaApi) -> None:
    athlete = get(api, "/athlete").json()
    assert athlete["id"] == DEMO_ATHLETE_ID and athlete["resource_state"] == 3

    stats = get(api, f"/athletes/{DEMO_ATHLETE_ID}/stats").json()
    assert stats.keys() >= STATS_KEYS
    assert stats["all_run_totals"]["count"] > stats["ytd_run_totals"]["count"] > 0

    summaries = get(api, "/athlete/activities", per_page=200).json()
    assert len(summaries) == 200
    assert all(a.keys() >= SUMMARY_KEYS for a in summaries)
    assert all(a["resource_state"] == 2 and a["start_date"].endswith("Z") for a in summaries)

    detail = get(api, f"/activities/{summaries[0]['id']}").json()
    assert detail.keys() >= DETAIL_KEYS
    assert detail["resource_state"] == 3


def test_other_athletes_stats_are_forbidden(api: DemoStravaApi) -> None:
    assert get(api, "/athletes/1/stats").status_code == 403


def test_pagination_and_after_ordering(api: DemoStravaApi) -> None:
    newest_first = get(api, "/athlete/activities", per_page=5).json()
    starts = [a["start_date"] for a in newest_first]
    assert starts == sorted(starts, reverse=True)

    after = int(datetime(2026, 11, 1, tzinfo=PARIS).timestamp())
    ascending = get(api, "/athlete/activities", after=after, per_page=200).json()
    starts = [a["start_date"] for a in ascending]
    assert starts == sorted(starts)
    assert starts[0] >= "2026-10-31"

    beyond = get(api, "/athlete/activities", per_page=200, page=99).json()
    assert beyond == []
    assert get(api, "/athlete/activities", per_page=500).status_code == 400


def test_rate_limit_headers_count_requests() -> None:
    api = DemoStravaApi(lambda: build_demo_dataset(NOW))
    get(api, "/athlete")
    response = get(api, "/athlete")
    assert response.headers["X-ReadRateLimit-Limit"] == "100,1000"
    assert response.headers["X-ReadRateLimit-Usage"] == "2,2"


def test_streams_are_consistent_with_the_summary(api: DemoStravaApi) -> None:
    run = next(
        a for a in get(api, "/athlete/activities", per_page=50).json() if a["sport_type"] == "Run"
    )
    streams = get(
        api, f"/activities/{run['id']}/streams", keys=",".join(STREAM_KEYS), key_by_type="true"
    ).json()
    assert {"time", "distance", "latlng", "altitude", "heartrate", "velocity_smooth"} <= set(
        streams
    )
    assert "watts" not in streams  # runs have no power meter
    time_data = streams["time"]["data"]
    distance_data = streams["distance"]["data"]
    hr_data = streams["heartrate"]["data"]
    assert time_data[-1] == run["moving_time"]
    assert distance_data[-1] == pytest.approx(run["distance"], rel=1e-3)
    assert distance_data == sorted(distance_data)
    assert sum(hr_data) / len(hr_data) == pytest.approx(run["average_heartrate"], abs=2.5)
    assert max(hr_data) <= run["max_heartrate"]

    detail = get(api, f"/activities/{run['id']}").json()
    route = decode_polyline(detail["map"]["polyline"])
    assert len(route) == len(streams["latlng"]["data"])
    splits = detail["splits_metric"]
    assert sum(s["distance"] for s in splits) == pytest.approx(run["distance"], abs=1)
    assert sum(s["moving_time"] for s in splits) == pytest.approx(
        run["moving_time"], abs=len(splits)
    )

    as_list = get(api, f"/activities/{run['id']}/streams", keys="heartrate").json()
    assert [s["type"] for s in as_list] == ["time", "distance", "heartrate"]


def test_pool_swims_have_no_gps(api: DemoStravaApi) -> None:
    summaries = get(api, "/athlete/activities", per_page=200).json()
    swim = next(a for a in summaries if a["sport_type"] == "Swim")
    assert swim["map"]["summary_polyline"] == ""
    assert swim["start_latlng"] == []
    streams = get(
        api, f"/activities/{swim['id']}/streams", keys="latlng,altitude", key_by_type="true"
    ).json()
    assert set(streams) == {"time", "distance"}


def test_production_client_runs_against_demo_transport() -> None:
    api = DemoStravaApi(lambda: build_demo_dataset(NOW))

    async def token() -> str:
        return DEMO_ACCESS_TOKEN

    async def run():
        async with httpx.AsyncClient(transport=api.transport()) as http:
            client = StravaApiClient(http, token, DEMO_BASE_URL)
            athlete = await client.get_athlete()
            activities = await client.list_activities(400)
            detail = await client.get_activity_detail(activities[0].id)
            return athlete, activities, detail, client.rate_limit.snapshot()

    athlete, activities, detail, quota = asyncio.run(run())
    assert athlete.firstname == "Louis"
    assert len(activities) > 200  # forces a second page at per_page=200
    assert detail.streams and detail.activity.id == activities[0].id
    assert quota.short_term_usage == 5
    assert quota.short_term_limit == 100


def test_missing_activity_is_404(api: DemoStravaApi) -> None:
    assert get(api, "/activities/123").status_code == 404
    assert get(api, "/activities/123/streams").status_code == 404


def test_terrain_stays_above_the_valley_floor(api: DemoStravaApi) -> None:
    from app.demo.dataset import ROUTES, TEMPLATES

    summaries = get(api, "/athlete/activities", per_page=200).json()
    for sport in ("Ride", "Run", "TrailRun"):
        activity = next(a for a in summaries if a["sport_type"] == sport)
        template = TEMPLATES[api.dataset.template_by_id[activity["id"]]]
        floor = ROUTES[template.route_key].base_altitude_m
        _detail, streams = api.dataset.detail_and_streams(activity["id"])
        altitudes = streams["altitude"]["data"]
        assert min(altitudes) >= floor - 0.5
        gain = sum(max(0.0, b - a) for a, b in itertools.pairwise(altitudes))
        assert gain == pytest.approx(activity["total_elevation_gain"], rel=0.2)
