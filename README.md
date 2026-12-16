# Strava Pulse

[![CI](https://github.com/louislhotte/strava-agent/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/louislhotte/strava-agent/actions/workflows/ci.yml?query=branch%3Amain)

A local training dashboard for Strava. It reads your activities from the Strava API v3,
computes established sports-science metrics (CTL/ATL/TSB, ACWR, HR zones, aerobic
efficiency), and turns them into rule-based coaching feedback. Everything runs on your
machine, and the app makes no AI calls.

![Training overview: KPI tiles and performance management chart](demo/screenshots/overview-hero.png)

- **Transparent analytics:** each feedback signal shows the metric, threshold, and formula
  behind it.
- **Demo Mode:** no API key needed. An in-process mock of the Strava API serves 400 days of
  training data in Strava's JSON schemas, through the same client code as live mode.
- **Live mode:** OAuth2 with automatic token refresh, persisted token rotation, and a
  rate-limit guard that stops before Strava returns HTTP 429.
- **Coach Brief:** export a Markdown or JSON summary to paste into any AI assistant.

**Stack:** React 19, TypeScript, Vite, Tailwind v4, Recharts, Leaflet · FastAPI, httpx,
Pydantic (Python ≥ 3.11, managed with `uv`).

## Quick start

Requires Node ≥ 20, [uv](https://docs.astral.sh/uv/), and `make`.

```bash
make install   # uv sync (backend) + npm install (frontend)
make dev       # FastAPI on :8000, Vite on :5173
```

Open <http://localhost:5173>; the app starts in Demo Mode. API docs are at
<http://localhost:8000/docs>.

## Connect Strava

1. Create an API application at <https://www.strava.com/settings/api> with
   **Authorization Callback Domain** set to `localhost`.
2. Run `cp .env.example .env` and set `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET`.
3. Restart `make dev`, open **Strava Connection**, and click **Connect with Strava**.

Rotated tokens are saved to `backend/.strava_session.json` (mode `0600`, git-ignored) and
reused across restarts; **Disconnect** deletes the file. To skip the OAuth flow, set
`STRAVA_REFRESH_TOKEN` instead.

<details>
<summary>Environment variables</summary>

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

</details>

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

Both modes share one `StravaApiClient`. In Demo Mode it is given an `httpx.MockTransport`
that reproduces Strava's endpoints, sort order, error bodies, and `X-RateLimit-*` headers,
so pagination, normalization, caching, and quota tracking run the same code path either way.

<details>
<summary>Analytics reference</summary>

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

</details>

<details>
<summary>API endpoints</summary>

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

</details>

## Development

```bash
make test        # pytest: demo transport, Strava client/OAuth, analytics, API contract
make lint        # ruff check + ruff format --check
make typecheck   # tsc --noEmit (frontend)
make build       # production frontend bundle
```

CI runs all four on every pull request and on every push to `main`. More screenshots are in
[`demo/screenshots/`](demo/screenshots).

## Privacy

Strava data is fetched only with your token, processed locally, and never sent to another
service. The Coach Brief is an explicit, user-initiated export.

## License

[MIT](LICENSE)
