import type {
  ActivitySplit,
  DailyLoadPoint,
  FeedbackSignal,
  StravaActivitySummary,
  WeeklyVolumePoint,
  ZoneTimeBreakdown,
} from '../types.js';
import { classifyAcwrZone, classifyFormStatus, computeActivityLoad } from './trainingLoad.js';
import { computePolarizedRatios } from './zones.js';

export interface FeedbackEngineInput {
  pmcSeries: DailyLoadPoint[];
  weeklyVolume: WeeklyVolumePoint[];
  zoneDistribution: ZoneTimeBreakdown[];
  efficiencyDeltaPct: number | null;
  currentStreakWeeks: number;
  recentActivities: StravaActivitySummary[];
}

/**
 * 100% Deterministic, rule-based coaching feedback engine.
 * Zero LLM / AI calls — every signal exposes the exact metric and sports-science rule that triggered it.
 */
export function generateTrainingFeedback(input: FeedbackEngineInput): FeedbackSignal[] {
  const signals: FeedbackSignal[] = [];
  const latest = input.pmcSeries[input.pmcSeries.length - 1];

  if (!latest) {
    return signals;
  }

  // 1. Acute:Chronic Workload Ratio (ACWR) Guardrail
  const acwrZone = classifyAcwrZone(latest.acwr);
  if (acwrZone === 'high_risk') {
    signals.push({
      id: 'acwr-high-risk',
      category: 'load_management',
      severity: 'warning',
      title: 'High injury-risk load spike detected',
      summary: `Your 7-day acute load (${latest.atl}) is running ${(latest.acwr * 100).toFixed(0)}% of your 42-day chronic base (${latest.ctl}).`,
      recommendation:
        'Trim volume by 20–30% over the next 4–5 days and replace one quality session with easy Zone 1–2 recovery.',
      metric_label: 'ACWR (ATL / CTL)',
      metric_value: latest.acwr.toFixed(2),
      formula_explanation:
        'ACWR = 7-day EWMA (ATL) / 42-day EWMA (CTL). Thresholds: <0.80 undertraining, 0.80–1.30 sweet spot, 1.31–1.50 caution, >1.50 elevated injury risk (Gabbett).',
    });
  } else if (acwrZone === 'caution') {
    signals.push({
      id: 'acwr-caution',
      category: 'load_management',
      severity: 'caution',
      title: 'Load ramp entering caution band',
      summary: `Recent 7-day fatigue (${latest.atl}) has climbed ahead of your chronic fitness (${latest.ctl}), putting ACWR at ${latest.acwr.toFixed(2)}.`,
      recommendation:
        'Hold volume steady for 5–7 days without adding intensity so connective tissues adapt before the next build block.',
      metric_label: 'ACWR (ATL / CTL)',
      metric_value: latest.acwr.toFixed(2),
      formula_explanation:
        'ACWR between 1.31 and 1.50 signals rapid short-term progression above the 0.80–1.30 optimal adaptation zone.',
    });
  } else if (acwrZone === 'sweet_spot') {
    signals.push({
      id: 'acwr-sweet-spot',
      category: 'load_management',
      severity: 'positive',
      title: 'Training load is in the adaptation sweet spot',
      summary: `Your acute load (${latest.atl}) is well matched to your 42-day chronic base (${latest.ctl}) at an ACWR of ${latest.acwr.toFixed(2)}.`,
      recommendation:
        'Maintain current progression (+5–10% weekly load max) and keep key quality sessions spaced by at least 48 hours.',
      metric_label: 'ACWR (ATL / CTL)',
      metric_value: latest.acwr.toFixed(2),
      formula_explanation:
        'ACWR in [0.80, 1.30] balances training stimulus with low acute-spike injury probability.',
    });
  } else {
    signals.push({
      id: 'acwr-undertraining',
      category: 'load_management',
      severity: 'info',
      title: 'Recent load is below your chronic baseline',
      summary: `ACWR is ${latest.acwr.toFixed(2)}, indicating a taper, recovery week, or reduced recent volume.`,
      recommendation:
        'If this is an intentional deload or taper, enjoy the freshness. Otherwise, re-introduce 2–3 aerobic base sessions before resuming hard intervals.',
      metric_label: 'ACWR (ATL / CTL)',
      metric_value: latest.acwr.toFixed(2),
      formula_explanation: 'ACWR < 0.80 indicates acute 7-day load is more than 20% below 42-day CTL.',
    });
  }

  // 2. Form / Freshness (TSB)
  const formStatus = classifyFormStatus(latest.tsb);
  if (formStatus === 'fresh') {
    signals.push({
      id: 'form-fresh',
      category: 'recovery',
      severity: 'positive',
      title: 'Fresh legs — primed for a benchmark or race effort',
      summary: `Training Stress Balance (TSB) is +${latest.tsb.toFixed(1)}, meaning fitness outpaces short-term fatigue.`,
      recommendation:
        'Ideal window for a time trial, threshold test, or race-pace progression run while fatigue is low.',
      metric_label: 'Form (TSB = CTL − ATL)',
      metric_value: `+${latest.tsb.toFixed(1)}`,
      formula_explanation: 'TSB >= +5 indicates positive freshness after reduced acute fatigue.',
    });
  } else if (formStatus === 'overreaching') {
    signals.push({
      id: 'form-overreaching',
      category: 'recovery',
      severity: 'warning',
      title: 'Deep accumulated fatigue (functional overreaching)',
      summary: `TSB has dipped to ${latest.tsb.toFixed(1)}, signaling heavy accumulated fatigue relative to baseline fitness.`,
      recommendation:
        'Schedule a 3–5 day deload with sleep priority and easy Z1/Z2 movement so supercompensation can occur.',
      metric_label: 'Form (TSB = CTL − ATL)',
      metric_value: latest.tsb.toFixed(1),
      formula_explanation: 'TSB < -25 reflects high acute fatigue relative to 42-day CTL.',
    });
  }

  // 3. 80/20 Polarized Intensity Balance
  const { easyPct, moderatePct, hardPct } = computePolarizedRatios(input.zoneDistribution);
  if (moderatePct >= 24) {
    signals.push({
      id: 'intensity-grey-zone',
      category: 'intensity_balance',
      severity: 'caution',
      title: 'High Zone 3 ("grey zone") time detected',
      summary: `${moderatePct}% of recorded HR time sits in Zone 3 tempo, with ${easyPct}% easy (Z1–Z2) and ${hardPct}% hard (Z4–Z5).`,
      recommendation:
        'Slow down easy runs by 15–25 sec/km to stay under your Z2 HR ceiling so you arrive fresher for true Z4/Z5 quality work.',
      metric_label: 'Easy / Mod / Hard',
      metric_value: `${easyPct}% / ${moderatePct}% / ${hardPct}%`,
      formula_explanation:
        'Polarized (80/20) research (Seiler) favors ~75–85% Z1–Z2, <15–20% Z3, and ~10–15% Z4–Z5 for endurance gains with lower fatigue.',
    });
  } else if (easyPct >= 72) {
    signals.push({
      id: 'intensity-polarized-strong',
      category: 'intensity_balance',
      severity: 'positive',
      title: 'Well-disciplined aerobic base distribution',
      summary: `${easyPct}% of your training time is spent in Z1–Z2 aerobic zones, keeping grey-zone drift low (${moderatePct}%).`,
      recommendation:
        'Continue protecting easy days so your 1–2 weekly threshold/VO2max sessions hit target speeds.',
      metric_label: 'Z1–Z2 Easy Share',
      metric_value: `${easyPct}%`,
      formula_explanation: 'Triggered when Z1+Z2 share >= 72% and Z3 grey-zone share < 24%.',
    });
  }

  // 4. Aerobic Efficiency Trend
  if (input.efficiencyDeltaPct !== null) {
    if (input.efficiencyDeltaPct >= 2.0) {
      signals.push({
        id: 'ef-improving',
        category: 'aerobic_trend',
        severity: 'positive',
        title: 'Aerobic efficiency is trending upward',
        summary: `Running Efficiency Factor (speed per heartbeat) improved by +${input.efficiencyDeltaPct}% in the second half of this window.`,
        recommendation:
          'Your aerobic engine is adapting well—consider re-testing threshold pace in 2–3 weeks to keep training zones current.',
        metric_label: 'EF Progression',
        metric_value: `+${input.efficiencyDeltaPct}%`,
        formula_explanation:
          'EF = (Speed in m/min) / Avg HR across steady runs >= 25 min. Compares first-half mean EF vs second-half mean EF.',
      });
    } else if (input.efficiencyDeltaPct <= -2.5) {
      signals.push({
        id: 'ef-declining',
        category: 'aerobic_trend',
        severity: 'caution',
        title: 'Cardiac cost rising at equivalent pace',
        summary: `Aerobic Efficiency Factor dipped ${input.efficiencyDeltaPct}% recently—pace is costing more heartbeats than earlier in the block.`,
        recommendation:
          'Check cumulative fatigue, heat/hydration, and sleep quality; insert 2 easy recovery days and monitor resting HR.',
        metric_label: 'EF Progression',
        metric_value: `${input.efficiencyDeltaPct}%`,
        formula_explanation:
          'A >= 2.5% drop in mean EF (speed/HR) often flags accumulated fatigue, heat stress, or early illness.',
      });
    }
  }

  // 5. Recovery Spacing: Check consecutive high-load days in last 14 days
  const last14 = input.pmcSeries.slice(-14);
  let maxConsecHard = 0;
  let runningHard = 0;
  for (const day of last14) {
    if (day.load >= 80) {
      runningHard += 1;
      maxConsecHard = Math.max(maxConsecHard, runningHard);
    } else {
      runningHard = 0;
    }
  }
  if (maxConsecHard >= 3) {
    signals.push({
      id: 'recovery-consec-hard',
      category: 'recovery',
      severity: 'caution',
      title: `${maxConsecHard} consecutive high-load days in the last 2 weeks`,
      summary: `You stacked ${maxConsecHard} back-to-back days with daily load >= 80 without an easy or rest buffer.`,
      recommendation:
        'Alternate hard/long days with < 45-load recovery days to maximize glycogen replenishment and neuromuscular recovery.',
      metric_label: 'Max Hard Streak',
      metric_value: `${maxConsecHard} days`,
      formula_explanation: 'Counts consecutive days in the trailing 14-day window with TRIMP-normalized load >= 80.',
    });
  }

  // 6. Weekly Volume Ramp Rate (comparing last completed week vs prior 3-week average)
  if (input.weeklyVolume.length >= 5) {
    const completed = input.weeklyVolume.slice(-5, -1); // 4 most recent completed weeks
    const latestCompleted = completed[completed.length - 1];
    const prior3Avg =
      completed.slice(0, 3).reduce((s, w) => s + w.total_distance_km, 0) / 3;
    if (prior3Avg > 10) {
      const rampVs3w = Number(
        (((latestCompleted.total_distance_km - prior3Avg) / prior3Avg) * 100).toFixed(1),
      );
      if (rampVs3w >= 18) {
        signals.push({
          id: 'volume-ramp-high',
          category: 'load_management',
          severity: 'caution',
          title: `Last completed week jumped +${rampVs3w}% vs 3-week average`,
          summary: `You logged ${latestCompleted.total_distance_km} km vs a ${prior3Avg.toFixed(1)} km prior 3-week average.`,
          recommendation:
            'Consolidate near this volume for a week rather than adding another double-digit jump.',
          metric_label: 'Weekly Volume Jump',
          metric_value: `+${rampVs3w}%`,
          formula_explanation:
            'Compares most recent completed week distance against trailing 3-week mean; >15–18% triggers consolidation advisory.',
        });
      }
    }
  }

  // 7. Consistency Streak
  if (input.currentStreakWeeks >= 4) {
    signals.push({
      id: 'consistency-streak',
      category: 'consistency',
      severity: 'positive',
      title: `${input.currentStreakWeeks}-week training consistency streak`,
      summary: `You have logged at least 2 sessions every single week for ${input.currentStreakWeeks} consecutive weeks.`,
      recommendation:
        'Consistency is the #1 driver of endurance progression—plan a proactive deload every 4th week to sustain it.',
      metric_label: 'Active Streak',
      metric_value: `${input.currentStreakWeeks} wks`,
      formula_explanation: 'Counts consecutive rolling 7-day blocks with >= 2 recorded Strava activities.',
    });
  }

  return signals;
}

export function generateActivityInsights(
  activity: StravaActivitySummary,
  splits: ActivitySplit[],
  decouplingPct: number | null,
): FeedbackSignal[] {
  const insights: FeedbackSignal[] = [];
  const load = computeActivityLoad(activity);

  if (decouplingPct !== null) {
    if (decouplingPct <= 5.0) {
      insights.push({
        id: 'act-decoupling-good',
        category: 'aerobic_trend',
        severity: 'positive',
        title: 'Strong aerobic durability (low cardiac drift)',
        summary: `Heart rate drifted only ${decouplingPct}% relative to pace between the first and second half.`,
        recommendation: 'Pace was well supported by your current aerobic base—no signs of late-session fade.',
        metric_label: 'Pa:Hr Decoupling',
        metric_value: `${decouplingPct}%`,
        formula_explanation: 'Pa:Hr = ((EF_first_half - EF_second_half) / EF_first_half) * 100. <= 5% indicates strong aerobic coupling.',
      });
    } else {
      insights.push({
        id: 'act-decoupling-high',
        category: 'aerobic_trend',
        severity: 'caution',
        title: 'Elevated cardiac drift in second half',
        summary: `Efficiency dropped ${decouplingPct}% in the second half of this session.`,
        recommendation:
          'Consider slightly more conservative opening splits, better fueling/hydration, or additional Z2 aerobic volume.',
        metric_label: 'Pa:Hr Decoupling',
        metric_value: `${decouplingPct}%`,
        formula_explanation: 'Pa:Hr > 5% indicates heart rate rose faster than pace in the second half.',
      });
    }
  }

  if (splits.length >= 4) {
    const mid = Math.floor(splits.length / 2);
    const firstAvgSpeed =
      splits.slice(0, mid).reduce((s, sp) => s + sp.average_speed, 0) / mid;
    const secondAvgSpeed =
      splits.slice(mid).reduce((s, sp) => s + sp.average_speed, 0) / (splits.length - mid);
    const splitDeltaPct = Number((((secondAvgSpeed - firstAvgSpeed) / firstAvgSpeed) * 100).toFixed(1));

    if (splitDeltaPct >= 2.0) {
      insights.push({
        id: 'act-negative-split',
        category: 'pacing',
        severity: 'positive',
        title: 'Executed a strong negative split',
        summary: `Second half was ${splitDeltaPct}% faster than the first half across ${splits.length} km splits.`,
        recommendation: 'Disciplined pacing—great execution for long runs and race-specific builds.',
        metric_label: '2nd Half vs 1st Half',
        metric_value: `+${splitDeltaPct}% speed`,
        formula_explanation: 'Compares mean split velocity of second half vs first half of metric splits.',
      });
    } else if (splitDeltaPct <= -4.0) {
      insights.push({
        id: 'act-positive-split',
        category: 'pacing',
        severity: 'caution',
        title: 'Noticeable second-half fade (positive split)',
        summary: `Average velocity dropped ${Math.abs(splitDeltaPct)}% in the second half.`,
        recommendation: 'Start 5–10 sec/km slower on early kilometers to sustain stronger finishing mechanics.',
        metric_label: '2nd Half vs 1st Half',
        metric_value: `${splitDeltaPct}% speed`,
        formula_explanation: 'Triggered when second-half average split speed drops more than 4% below first half.',
      });
    }
  }

  insights.push({
    id: 'act-load-summary',
    category: 'load_management',
    severity: load >= 110 ? 'caution' : 'info',
    title: load >= 110 ? 'High-stimulus key session' : 'Moderate / aerobic training stimulus',
    summary: `This session contributed ${load} TRIMP-normalized training load points.`,
    recommendation:
      load >= 110
        ? 'Allow 24–48 hours of easy recovery or rest before your next high-intensity workout.'
        : 'Easily absorbable stimulus that supports daily consistency without excessive fatigue.',
    metric_label: 'Computed Load',
    metric_value: `${load} pts`,
    formula_explanation: 'Banister exponential TRIMP normalized to a 0–250 TSS-equivalent scale.',
  });

  return insights;
}
