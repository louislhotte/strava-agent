"""Zero-AI Coach Brief: a Markdown + JSON snapshot to paste into any external AI assistant."""

from __future__ import annotations

from datetime import UTC, datetime

from app.analytics.common import AthleteProfile, is_run, local_day
from app.analytics.training_load import (
    classify_acwr_zone,
    classify_form_status,
    compute_activity_load,
)
from app.analytics.zones import polarized_ratios
from app.schemas import (
    BriefAthlete,
    BriefIntensity,
    BriefLoadState,
    BriefSession,
    BriefVolumeSummary,
    CoachBriefResponse,
    CoachBriefStructured,
    DailyLoadPoint,
    DataSourceMode,
    FeedbackSignal,
    StravaActivitySummary,
    StravaAthlete,
    WeeklyVolumePoint,
    ZoneTimeBreakdown,
)

RECENT_SESSIONS = 10


def format_pace(sec_per_km: int | None) -> str:
    if not sec_per_km or sec_per_km <= 0:
        return "N/A"
    minutes, seconds = divmod(round(sec_per_km), 60)
    return f"{minutes}:{seconds:02d}/km"


def _md_cell(text: str) -> str:
    return text.replace("|", "\\|").replace("\n", " ")


def build_coach_brief(
    *,
    mode: DataSourceMode,
    window_days: int,
    athlete: StravaAthlete,
    activities: list[StravaActivitySummary],
    pmc_series: list[DailyLoadPoint],
    weekly_volume: list[WeeklyVolumePoint],
    zone_distribution: list[ZoneTimeBreakdown],
    efficiency_delta_pct: float | None,
    feedback: list[FeedbackSignal],
    profile: AthleteProfile,
    generated_at: datetime | None = None,
) -> CoachBriefResponse:
    generated_at = generated_at or datetime.now(UTC)
    latest = pmc_series[-1] if pmc_series else None
    ctl, atl, tsb, acwr = (
        (latest.ctl, latest.atl, latest.tsb, latest.acwr) if latest else (0.0, 0.0, 0.0, 0.0)
    )
    acwr_zone = classify_acwr_zone(acwr)
    form = classify_form_status(tsb)

    total_km = round(sum(a.distance for a in activities) / 1000, 1)
    total_hours = round(sum(a.moving_time for a in activities) / 3600, 1)
    total_elev = round(sum(a.total_elevation_gain for a in activities))
    avg_weekly_km = round(total_km / max(1.0, window_days / 7), 1)
    ratios = polarized_ratios(zone_distribution)

    sessions = [
        BriefSession(
            date=local_day(a).isoformat(),
            name=a.name,
            sport_type=a.sport_type,
            distance_km=round(a.distance / 1000, 1),
            moving_time_min=round(a.moving_time / 60),
            elevation_m=round(a.total_elevation_gain),
            avg_hr=round(a.average_heartrate) if a.average_heartrate else None,
            avg_pace_sec_km=round(1000 / a.average_speed)
            if is_run(a) and a.average_speed > 0.5
            else None,
            load=compute_activity_load(a, profile),
        )
        for a in activities[:RECENT_SESSIONS]
    ]

    flag_lines = (
        "\n".join(
            f"- **[{f.severity.upper()}] {f.title}** ({f.metric_label}: `{f.metric_value}`) — "
            f"{f.summary} _Suggested action:_ {f.recommendation}"
            for f in feedback
        )
        or "- No deterministic alerts triggered."
    )
    session_rows = "\n".join(
        f"| {s.date} | {s.sport_type} | {_md_cell(s.name)} | {s.distance_km} km | "
        f"{s.moving_time_min} min | {s.elevation_m} m | "
        f"{f'{s.avg_hr} bpm' if s.avg_hr else '—'} | {format_pace(s.avg_pace_sec_km)} | {s.load} |"
        for s in sessions
    )
    ef_text = (
        f"{'+' if efficiency_delta_pct >= 0 else ''}{efficiency_delta_pct}%"
        if efficiency_delta_pct is not None
        else "Insufficient steady run samples"
    )

    markdown = f"""# Strava Training Telemetry Brief (Last {window_days} Days)

> Generated deterministically by **Strava Pulse** on {generated_at.date().isoformat()} \
(Source: `{mode}`, Zero-AI local math).
> Paste this brief into an AI assistant whenever you want qualitative coaching \
interpretation or next-week workout planning.

## 1. Athlete & Load State
- **Athlete:** {athlete.firstname} {athlete.lastname} ({athlete.city}, {athlete.country})
- **Configured HR Reference:** Max HR {profile.max_hr} bpm · Resting HR {profile.resting_hr} bpm
- **Fitness (CTL, 42d EWMA):** {ctl}
- **Fatigue (ATL, 7d EWMA):** {atl}
- **Form (TSB = CTL − ATL):** {f"+{tsb}" if tsb >= 0 else tsb} (`{form}`)
- **ACWR (ATL / CTL):** {acwr:.2f} (`{acwr_zone}`)

## 2. Volume & Intensity Summary ({window_days}d)
- **Total Sessions:** {len(activities)}
- **Total Distance:** {total_km} km (avg **{avg_weekly_km} km/wk**)
- **Total Moving Time:** {total_hours} hrs · **Elevation Gain:** {total_elev} m
- **HR Zone Split (80/20):** Easy Z1–Z2 **{ratios.easy_pct}%** · Moderate Z3 \
**{ratios.moderate_pct}%** · Hard Z4–Z5 **{ratios.hard_pct}%**
- **Aerobic Efficiency (EF) Trend:** {ef_text}

## 3. Deterministic Rule-Based Flags
{flag_lines}

## 4. Recent Sessions
| Date | Sport | Session | Dist | Time | Elev | Avg HR | Pace | Load |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
{session_rows}

---
**Suggested prompt for external coaching advice:**
_"Based on my load state (CTL/ATL/TSB/ACWR), 80/20 intensity distribution, and recent \
sessions above, what adjustments should I make for next week's training block?"_
"""

    return CoachBriefResponse(
        mode=mode,
        generated_at=generated_at.isoformat(),
        window_days=window_days,
        markdown=markdown,
        structured=CoachBriefStructured(
            athlete=BriefAthlete(
                name=f"{athlete.firstname} {athlete.lastname}",
                location=f"{athlete.city}, {athlete.country}",
                max_hr=profile.max_hr,
                resting_hr=profile.resting_hr,
            ),
            period_days=window_days,
            load_state=BriefLoadState(
                ctl_fitness=ctl,
                atl_fatigue=atl,
                tsb_form=tsb,
                acwr=acwr,
                acwr_zone=acwr_zone,
                form_status=form,
            ),
            volume_summary=BriefVolumeSummary(
                total_activities=len(activities),
                total_distance_km=total_km,
                total_time_hours=total_hours,
                total_elevation_m=total_elev,
                avg_weekly_distance_km=avg_weekly_km,
                latest_week_ramp_pct=weekly_volume[-1].ramp_rate_pct if weekly_volume else None,
            ),
            intensity_distribution=BriefIntensity(
                easy_z1_z2_pct=ratios.easy_pct,
                moderate_z3_pct=ratios.moderate_pct,
                hard_z4_z5_pct=ratios.hard_pct,
            ),
            aerobic_efficiency_delta_pct=efficiency_delta_pct,
            deterministic_flags=feedback,
            recent_key_sessions=sessions,
        ),
    )
