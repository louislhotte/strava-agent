# Strava Pulse

[![CI](https://github.com/louislhotte/strava-agent/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/louislhotte/strava-agent/actions/workflows/ci.yml?query=branch%3Amain)

A local Strava training dashboard: athlete stats and activities from the **Strava API v3**,
deterministic sports-science analytics (CTL/ATL/TSB, ACWR, HR zones, aerobic efficiency),
and rule-based coaching feedback. **No AI calls.** When you want an AI's opinion, export a
Coach Brief (Markdown or JSON) and paste it into the assistant of your choice.

![Training overview](demo/screenshots/10-overview-final-fastapi-demo.png)

- **Monorepo:** `frontend/` React 19 + TypeScript + Vite + Tailwind v4 + Recharts + Leaflet ·
  `backend/` FastAPI + httpx + Pydantic (Python ≥ 3.11, managed with `uv`)
- **Live mode:** OAuth2 authorization-code flow, automatic token refresh, rotated tokens
  persisted locally, rate-limit tracking with a local guard that stops before Strava would
  return HTTP 429
- **Demo Mode:** works with no API key. An in-process mock of the Strava API serves 400 days
  of realistic training data in Strava's exact JSON schemas, so demo and live use the same
  client code

## Quick start (Demo Mode, no Strava key needed)

Prerequisites: Node ≥ 20, [uv](https://docs.astral.sh/uv/), and `make`.

```bash
make install   # uv sync (backend) + npm install (frontend)
make dev       # FastAPI on :8000, Vite on :5173
```

Open <http://localhost:5173>. The interactive API docs are at <http://localhost:8000/docs>.

## Connect your real Strava account

1. Create an API application at <https://www.strava.com/settings/api> and set
   **Authorization Callback Domain** to `localhost`.
2. `cp .env.example .env`, then set `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET`.
3. Restart `make dev`, open **Strava Connection**, and click **Connect with Strava**.
   Approve the `activity:read_all` scope; you are sent back to the dashboard in live mode.

Tokens refresh automatically 60 s before they expire. Strava rotates refresh tokens, so the
latest token set is written to `backend/.strava_session.json` (mode `0600`, git-ignored) and
reused after restarts. **Disconnect** deletes it. If you already have a refresh token, you can
set `STRAVA_REFRESH_TOKEN` in `.env` instead of using the OAuth flow.

| Variable | Default | Purpose |
| --- | --- | --- |
| `STRAVA_CLIENT_ID` / `STRAVA_CLIENT_SECRET` | — | Strava API application credentials |
| `STRAVA_REDIRECT_URI` | `http://localhost:8000/api/auth/callback` | OAuth callback (backend) |
| `STRAVA_SCOPES` | `read,activity:read_all,profile:read_all` | Requested OAuth scopes |
| `STRAVA_REFRESH_TOKEN` | — | Optional: start directly in live mode |
| `STRAVA_TOKEN_STORE_PATH` | `backend/.strava_session.json` | Rotated-token store; `off` disables it |
| `ATHLETE_MAX_HR` / `ATHLETE_RESTING_HR` | `192` / `50` | Anchors for HR zones and TRIMP |
| `ATHLETE_THRESHOLD_PACE_SEC_KM` | `255` | Threshold pace (sec/km) |
| `FRONTEND_URL` | `http://localhost:5173` | CORS origin and post-OAuth redirect |

## Architecture

```mermaid
flowchart LR
  UI["React SPA<br/>(Vite :5173)"] -- "/api proxy" --> API["FastAPI<br/>(:8000)"]
  API --> SRC["DataSources<br/>demo | live"]
  SRC --> CLIENT["StravaApiClient<br/>pagination · cache · rate-limit guard"]
  CLIENT -- "live: OAuth2 Bearer" --> STRAVA[("strava.com<br/>/api/v3")]
  CLIENT -- "demo: httpx.MockTransport" --> DEMO[("Demo Strava API<br/>same paths, schemas, headers")]
  API --> ENGINE["Deterministic analytics<br/>load · zones · efficiency · feedback · brief"]
```

Demo Mode and live mode share one `StravaApiClient`. In demo mode it gets an
`httpx.MockTransport` that answers `/athlete`, `/athletes/{id}/stats`, `/athlete/activities`,
`/activities/{id}`, and `/activities/{id}/streams` with Strava-shaped JSON. That includes
`resource_state`, `key_by_type` streams, 404/401 fault bodies, the ascending sort Strava uses
when only `after` is given, and `X-RateLimit-*` headers. Pagination, normalization, caching,
and quota tracking therefore run the same code against demo and real data.

```
backend/app/
  strava/      oauth.py · client.py · rate_limit.py · normalize.py · token_store.py
  demo/        dataset.py (Strava-schema generator) · transport.py (mock API)
  analytics/   training_load.py · zones.py · efficiency.py · feedback.py · brief.py
  routes/      auth.py · dashboard.py          main.py · sources.py · schemas.py
frontend/src/
  views/       Overview · Activities · ActivityDetail · Analytics · CoachBrief · Connection
  components/  charts, map, heatmap, feedback cards, shared UI
```

## Analytics reference (all deterministic)

| Metric | Formula / rule |
| --- | --- |
| Training load | Banister TRIMP: `min × HRR × 0.64·e^(1.92·HRR)`, normalized so ~60 min at threshold ≈ 100. Without HR: `min × sport factor + elevation bonus` |
| CTL / ATL | 42-day / 7-day exponentially weighted averages of daily load, warmed up over 180 days |
| TSB (form) | `CTL − ATL`: ≥ +5 fresh · −10…+5 optimal · −25…−10 productive fatigue · < −25 overreaching |
| ACWR | `ATL / max(CTL, 12)`: < 0.8 undertraining · 0.8–1.3 sweet spot · 1.3–1.5 caution · > 1.5 high risk |
| HR zones | Z1 < 68% · Z2 68–78% · Z3 78–85% · Z4 85–92% · Z5 > 92% of max HR; time-weighted from streams |
| 80/20 split | Z1+Z2 vs Z3 vs Z4+Z5; > 24% Z3 triggers the grey-zone rule |
| Efficiency Factor | `speed (m/min) ÷ avg HR` on steady road runs ≥ 25 min; trend = mean of second half vs first half of runs |
| Pa:Hr decoupling | `(EF₁ − EF₂) / EF₁` between session halves; ≤ 5% = aerobically durable |
| Weekly ramp | Last completed week vs mean of the 3 weeks before; ≥ 18% triggers a consolidation advisory |

Every feedback signal includes the metric that fired, the threshold, and the formula, so
each recommendation can be checked by hand.

## API

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Liveness + whether Strava credentials are configured |
| `GET` | `/api/auth/status` | Mode, connection, `.env` checklist, rate-limit snapshot |
| `GET` | `/api/auth/login` · `/api/auth/callback` | OAuth2 authorization-code flow (single-use `state`) |
| `POST` | `/api/auth/mode` · `/api/auth/logout` | Switch demo/live · drop the live session |
| `GET` | `/api/dashboard?days=14..365` | KPIs, PMC series, weekly volume, zones, feedback, recent sessions |
| `GET` | `/api/activities?days&sport&search` | Filtered activities with load and EF |
| `GET` | `/api/activities/{id}` | Detail: polyline, splits, streams, zones, decoupling, insights |
| `GET` | `/api/analytics?days=30..365` | EF trend, consistency heatmap, best efforts, sport mix |
| `GET` | `/api/coach-brief?days=7..180` | Zero-AI Coach Brief as Markdown + structured JSON |
| `POST` | `/api/sync` | Clear the cache and refetch from the active source |

## Development

```bash
make test        # pytest: demo transport, Strava client/OAuth, analytics, API contract
make lint        # ruff check + ruff format --check
make typecheck   # tsc --noEmit (frontend)
make build       # production frontend bundle
```

CI (GitHub Actions) runs all four on every pull request.

## Demo materials

Milestone screenshots captured during the build, in [`demo/screenshots/`](demo/screenshots):

| # | Milestone |
| --- | --- |
| 01 | App shell and backend connection |
| 02 | Overview: PMC, weekly volume, HR zones |
| 03 | Deterministic feedback engine |
| 04 | FastAPI OpenAPI contract |
| 05 | Activities explorer with route thumbnails |
| 06 | Activity detail: route map, synced streams, splits |
| 07 | Analytics: consistency calendar, EF trend, best efforts |
| 08 | Coach Brief export (Markdown / JSON) |
| 09 | Strava connection, OAuth, and rate-limit gauges |
| 10 | Final overview on FastAPI + Demo Mode |

## Privacy

Analytics run locally. Strava data is fetched only with your token and is never sent to
any other service. The app makes no AI or LLM calls; the Coach Brief is an explicit,
user-initiated export.

## License

[MIT](LICENSE)
