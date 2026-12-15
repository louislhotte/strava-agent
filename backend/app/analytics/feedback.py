"""Rule-based coaching feedback. Zero LLM calls.

Every signal carries the metric that fired it and the rule/formula behind it, so the
athlete (or an external AI they paste the brief into) can audit each recommendation.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.analytics.common import AthleteProfile
from app.analytics.training_load import (
    classify_acwr_zone,
    classify_form_status,
    compute_activity_load,
)
from app.analytics.zones import polarized_ratios
from app.schemas import (
    ActivitySplit,
    DailyLoadPoint,
    FeedbackSignal,
    StravaActivitySummary,
    WeeklyVolumePoint,
    ZoneTimeBreakdown,
)

HARD_DAY_LOAD = 80
KEY_SESSION_LOAD = 110


@dataclass(frozen=True)
class FeedbackInput:
    pmc_series: list[DailyLoadPoint]
    weekly_volume: list[WeeklyVolumePoint]
    zone_distribution: list[ZoneTimeBreakdown]
    efficiency_delta_pct: float | None
    current_streak_weeks: int


def _signed(value: float) -> str:
    return f"+{value}" if value >= 0 else f"{value}"


def _acwr_signal(latest: DailyLoadPoint) -> FeedbackSignal:
    acwr = f"{latest.acwr:.2f}"
    zone = classify_acwr_zone(latest.acwr)
    common = {
        "category": "load_management",
        "metric_label": "ACWR (ATL / CTL)",
        "metric_value": acwr,
    }
    if zone == "high_risk":
        return FeedbackSignal(
            id="acwr-high-risk",
            severity="warning",
            title="High injury-risk load spike detected",
            summary=f"Your 7-day acute load ({latest.atl}) is running {latest.acwr * 100:.0f}% "
            f"of your 42-day chronic base ({latest.ctl}).",
            recommendation="Trim volume by 20–30% over the next 4–5 days and replace one quality "
            "session with easy Zone 1–2 recovery.",
            formula_explanation="ACWR = 7-day EWMA (ATL) / 42-day EWMA (CTL). Thresholds: <0.80 "
            "undertraining, 0.80–1.30 sweet spot, 1.31–1.50 caution, >1.50 elevated injury risk "
            "(Gabbett).",
            **common,
        )
    if zone == "caution":
        return FeedbackSignal(
            id="acwr-caution",
            severity="caution",
            title="Load ramp entering caution band",
            summary=f"Recent 7-day fatigue ({latest.atl}) has climbed ahead of your chronic "
            f"fitness ({latest.ctl}), putting ACWR at {acwr}.",
            recommendation="Hold volume steady for 5–7 days without adding intensity so connective "
            "tissues adapt before the next build block.",
            formula_explanation="ACWR between 1.31 and 1.50 signals rapid short-term progression "
            "above the 0.80–1.30 optimal adaptation zone.",
            **common,
        )
    if zone == "sweet_spot":
        return FeedbackSignal(
            id="acwr-sweet-spot",
            severity="positive",
            title="Training load is in the adaptation sweet spot",
            summary=f"Your acute load ({latest.atl}) is well matched to your 42-day chronic base "
            f"({latest.ctl}) at an ACWR of {acwr}.",
            recommendation="Maintain current progression (+5–10% weekly load max) and keep key "
            "quality sessions spaced by at least 48 hours.",
            formula_explanation="ACWR in [0.80, 1.30] balances training stimulus with low "
            "acute-spike injury probability.",
            **common,
        )
    return FeedbackSignal(
        id="acwr-undertraining",
        severity="info",
        title="Recent load is below your chronic baseline",
        summary=f"ACWR is {acwr}, indicating a taper, recovery week, or reduced recent volume.",
        recommendation="If this is an intentional deload or taper, enjoy the freshness. Otherwise, "
        "re-introduce 2–3 aerobic base sessions before resuming hard intervals.",
        formula_explanation="ACWR < 0.80 indicates acute 7-day load is more than 20% below "
        "42-day CTL.",
        **common,
    )


def generate_training_feedback(data: FeedbackInput) -> list[FeedbackSignal]:
    if not data.pmc_series:
        return []
    latest = data.pmc_series[-1]
    signals = [_acwr_signal(latest)]

    # Form / freshness (TSB)
    form = classify_form_status(latest.tsb)
    if form == "fresh":
        signals.append(
            FeedbackSignal(
                id="form-fresh",
                category="recovery",
                severity="positive",
                title="Fresh legs — primed for a benchmark or race effort",
                summary=f"Training Stress Balance (TSB) is +{latest.tsb:.1f}, meaning fitness "
                "outpaces short-term fatigue.",
                recommendation="Ideal window for a time trial, threshold test, or race-pace "
                "progression run while fatigue is low.",
                metric_label="Form (TSB = CTL − ATL)",
                metric_value=f"+{latest.tsb:.1f}",
                formula_explanation="TSB >= +5 indicates positive freshness after reduced acute "
                "fatigue.",
            )
        )
    elif form == "overreaching":
        signals.append(
            FeedbackSignal(
                id="form-overreaching",
                category="recovery",
                severity="warning",
                title="Deep accumulated fatigue (functional overreaching)",
                summary=f"TSB has dipped to {latest.tsb:.1f}, signaling heavy accumulated fatigue "
                "relative to baseline fitness.",
                recommendation="Schedule a 3–5 day deload with sleep priority and easy Z1/Z2 "
                "movement so supercompensation can occur.",
                metric_label="Form (TSB = CTL − ATL)",
                metric_value=f"{latest.tsb:.1f}",
                formula_explanation="TSB < -25 reflects high acute fatigue relative to 42-day CTL.",
            )
        )

    # 80/20 polarized intensity balance
    ratios = polarized_ratios(data.zone_distribution)
    if ratios.moderate_pct >= 24:
        signals.append(
            FeedbackSignal(
                id="intensity-grey-zone",
                category="intensity_balance",
                severity="caution",
                title='High Zone 3 ("grey zone") time detected',
                summary=f"{ratios.moderate_pct}% of recorded HR time sits in Zone 3 tempo, with "
                f"{ratios.easy_pct}% easy (Z1–Z2) and {ratios.hard_pct}% hard (Z4–Z5).",
                recommendation="Slow down easy runs by 15–25 sec/km to stay under your Z2 HR "
                "ceiling so you arrive fresher for true Z4/Z5 quality work.",
                metric_label="Easy / Mod / Hard",
                metric_value=f"{ratios.easy_pct}% / {ratios.moderate_pct}% / {ratios.hard_pct}%",
                formula_explanation="Polarized (80/20) research (Seiler) favors ~75–85% Z1–Z2, "
                "<15–20% Z3, and ~10–15% Z4–Z5 for endurance gains with lower fatigue.",
            )
        )
    elif ratios.easy_pct >= 72:
        signals.append(
            FeedbackSignal(
                id="intensity-polarized-strong",
                category="intensity_balance",
                severity="positive",
                title="Well-disciplined aerobic base distribution",
                summary=f"{ratios.easy_pct}% of your training time is spent in Z1–Z2 aerobic "
                f"zones, keeping grey-zone drift low ({ratios.moderate_pct}%).",
                recommendation="Continue protecting easy days so your 1–2 weekly threshold/VO2max "
                "sessions hit target speeds.",
                metric_label="Z1–Z2 Easy Share",
                metric_value=f"{ratios.easy_pct}%",
                formula_explanation="Triggered when Z1+Z2 share >= 72% and Z3 grey-zone share "
                "< 24%.",
            )
        )

    # Aerobic efficiency trend
    delta = data.efficiency_delta_pct
    if delta is not None and delta >= 2.0:
        signals.append(
            FeedbackSignal(
                id="ef-improving",
                category="aerobic_trend",
                severity="positive",
                title="Aerobic efficiency is trending upward",
                summary=f"Running Efficiency Factor (speed per heartbeat) improved by +{delta}% "
                "in the second half of this window.",
                recommendation="Your aerobic engine is adapting well—consider re-testing threshold "
                "pace in 2–3 weeks to keep training zones current.",
                metric_label="EF Progression",
                metric_value=f"+{delta}%",
                formula_explanation="EF = (Speed in m/min) / Avg HR across steady road runs "
                ">= 25 min. Compares first-half mean EF vs second-half mean EF.",
            )
        )
    elif delta is not None and delta <= -2.5:
        signals.append(
            FeedbackSignal(
                id="ef-declining",
                category="aerobic_trend",
                severity="caution",
                title="Cardiac cost rising at equivalent pace",
                summary=f"Aerobic Efficiency Factor dipped {delta}% recently—pace is costing "
                "more heartbeats than earlier in the block.",
                recommendation="Check cumulative fatigue, heat/hydration, and sleep quality; "
                "insert 2 easy recovery days and monitor resting HR.",
                metric_label="EF Progression",
                metric_value=f"{delta}%",
                formula_explanation="A >= 2.5% drop in mean EF (speed/HR) often flags accumulated "
                "fatigue, heat stress, or early illness.",
            )
        )

    # Recovery spacing: consecutive high-load days in the last 14 days
    longest = current = 0
    for day in data.pmc_series[-14:]:
        current = current + 1 if day.load >= HARD_DAY_LOAD else 0
        longest = max(longest, current)
    if longest >= 3:
        signals.append(
            FeedbackSignal(
                id="recovery-consec-hard",
                category="recovery",
                severity="caution",
                title=f"{longest} consecutive high-load days in the last 2 weeks",
                summary=f"You stacked {longest} back-to-back days with daily load >= "
                f"{HARD_DAY_LOAD} without an easy or rest buffer.",
                recommendation="Alternate hard/long days with < 45-load recovery days to maximize "
                "glycogen replenishment and neuromuscular recovery.",
                metric_label="Max Hard Streak",
                metric_value=f"{longest} days",
                formula_explanation=f"Counts consecutive days in the trailing 14-day window with "
                f"TRIMP-normalized load >= {HARD_DAY_LOAD}.",
            )
        )

    # Weekly volume ramp: last completed week vs the 3 weeks before it
    if len(data.weekly_volume) >= 5:
        completed = data.weekly_volume[-5:-1]
        latest_week = completed[-1]
        prior_avg = sum(w.total_distance_km for w in completed[:3]) / 3
        if prior_avg > 10:
            ramp = round((latest_week.total_distance_km - prior_avg) / prior_avg * 100, 1)
            if ramp >= 18:
                signals.append(
                    FeedbackSignal(
                        id="volume-ramp-high",
                        category="load_management",
                        severity="caution",
                        title=f"Last completed week jumped +{ramp}% vs 3-week average",
                        summary=f"You logged {latest_week.total_distance_km} km vs a "
                        f"{prior_avg:.1f} km prior 3-week average.",
                        recommendation="Consolidate near this volume for a week rather than adding "
                        "another double-digit jump.",
                        metric_label="Weekly Volume Jump",
                        metric_value=f"+{ramp}%",
                        formula_explanation="Compares most recent completed week distance against "
                        "trailing 3-week mean; >15–18% triggers consolidation advisory.",
                    )
                )

    # Consistency streak
    if data.current_streak_weeks >= 4:
        weeks = data.current_streak_weeks
        signals.append(
            FeedbackSignal(
                id="consistency-streak",
                category="consistency",
                severity="positive",
                title=f"{weeks}-week training consistency streak",
                summary=f"You have logged at least 2 sessions every single week for {weeks} "
                "consecutive weeks.",
                recommendation="Consistency is the #1 driver of endurance progression—plan a "
                "proactive deload every 4th week to sustain it.",
                metric_label="Active Streak",
                metric_value=f"{weeks} wks",
                formula_explanation="Counts consecutive rolling 7-day blocks with >= 2 recorded "
                "Strava activities.",
            )
        )

    return signals


def generate_activity_insights(
    activity: StravaActivitySummary,
    splits: list[ActivitySplit],
    decoupling_pct: float | None,
    profile: AthleteProfile,
) -> list[FeedbackSignal]:
    insights: list[FeedbackSignal] = []
    load = compute_activity_load(activity, profile)

    if decoupling_pct is not None:
        if decoupling_pct <= 5.0:
            insights.append(
                FeedbackSignal(
                    id="act-decoupling-good",
                    category="aerobic_trend",
                    severity="positive",
                    title="Strong aerobic durability (low cardiac drift)",
                    summary=f"Heart rate drifted only {decoupling_pct}% relative to pace between "
                    "the first and second half.",
                    recommendation="Pace was well supported by your current aerobic base—no signs "
                    "of late-session fade.",
                    metric_label="Pa:Hr Decoupling",
                    metric_value=f"{decoupling_pct}%",
                    formula_explanation="Pa:Hr = ((EF_first_half - EF_second_half) / "
                    "EF_first_half) * 100. <= 5% indicates strong aerobic coupling.",
                )
            )
        else:
            insights.append(
                FeedbackSignal(
                    id="act-decoupling-high",
                    category="aerobic_trend",
                    severity="caution",
                    title="Elevated cardiac drift in second half",
                    summary=f"Efficiency dropped {decoupling_pct}% in the second half of this "
                    "session.",
                    recommendation="Consider slightly more conservative opening splits, better "
                    "fueling/hydration, or additional Z2 aerobic volume.",
                    metric_label="Pa:Hr Decoupling",
                    metric_value=f"{decoupling_pct}%",
                    formula_explanation="Pa:Hr > 5% indicates heart rate rose faster than pace in "
                    "the second half.",
                )
            )

    full_splits = [s for s in splits if s.distance >= 900 and s.average_speed > 0]
    if len(full_splits) >= 4:
        mid = len(full_splits) // 2
        first = sum(s.average_speed for s in full_splits[:mid]) / mid
        second = sum(s.average_speed for s in full_splits[mid:]) / (len(full_splits) - mid)
        split_delta = round((second - first) / first * 100, 1)
        if split_delta >= 2.0:
            insights.append(
                FeedbackSignal(
                    id="act-negative-split",
                    category="pacing",
                    severity="positive",
                    title="Executed a strong negative split",
                    summary=f"Second half was {split_delta}% faster than the first half across "
                    f"{len(full_splits)} km splits.",
                    recommendation="Disciplined pacing—great execution for long runs and "
                    "race-specific builds.",
                    metric_label="2nd Half vs 1st Half",
                    metric_value=f"+{split_delta}% speed",
                    formula_explanation="Compares mean split velocity of second half vs first half "
                    "of metric splits.",
                )
            )
        elif split_delta <= -4.0:
            insights.append(
                FeedbackSignal(
                    id="act-positive-split",
                    category="pacing",
                    severity="caution",
                    title="Noticeable second-half fade (positive split)",
                    summary=f"Average velocity dropped {abs(split_delta)}% in the second half.",
                    recommendation="Start 5–10 sec/km slower on early kilometers to sustain "
                    "stronger finishing mechanics.",
                    metric_label="2nd Half vs 1st Half",
                    metric_value=f"{_signed(split_delta)}% speed",
                    formula_explanation="Triggered when second-half average split speed drops more "
                    "than 4% below first half.",
                )
            )

    is_key = load >= KEY_SESSION_LOAD
    insights.append(
        FeedbackSignal(
            id="act-load-summary",
            category="load_management",
            severity="caution" if is_key else "info",
            title="High-stimulus key session" if is_key else "Moderate / aerobic training stimulus",
            summary=f"This session contributed {load} TRIMP-normalized training load points.",
            recommendation="Allow 24–48 hours of easy recovery or rest before your next "
            "high-intensity workout."
            if is_key
            else "Easily absorbable stimulus that supports daily consistency without excessive "
            "fatigue.",
            metric_label="Computed Load",
            metric_value=f"{load} pts",
            formula_explanation="Banister exponential TRIMP normalized to a 0–250 TSS-equivalent "
            "scale.",
        )
    )
    return insights
