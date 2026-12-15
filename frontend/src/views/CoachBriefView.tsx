import { useEffect, useState } from 'react';
import { Bot, Check, Copy, Download, FileJson, FileText, ShieldCheck } from 'lucide-react';
import { fetchCoachBrief } from '../api/client';
import { MarkdownPreview } from '../components/brief/MarkdownPreview';
import { Card, CardHeader, ErrorBanner, SkeletonBlocks, StatTile } from '../components/ui';
import { useApi } from '../hooks/useApi';

type BriefTab = 'preview' | 'markdown' | 'json';

interface CoachBriefViewProps {
  windowDays: number;
  refreshKey: number;
  onLoaded: () => void;
}

function download(filename: string, content: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function CoachBriefView({ windowDays, refreshKey, onLoaded }: CoachBriefViewProps) {
  const { data: brief, error, isLoading } = useApi(
    () => fetchCoachBrief(windowDays),
    [windowDays, refreshKey],
  );
  const [tab, setTab] = useState<BriefTab>('preview');
  const [copied, setCopied] = useState<'markdown' | 'json' | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);

  useEffect(() => {
    if (brief) onLoaded();
  }, [brief, onLoaded]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (error && !brief) return <ErrorBanner message={error} />;
  if (isLoading && !brief) return <SkeletonBlocks count={3} height="h-40" />;
  if (!brief) return null;

  const markdown = brief.markdown;
  const json = JSON.stringify(brief.structured, null, 2);
  const stamp = brief.generated_at.slice(0, 10);
  const baseName = `strava-pulse-brief-${stamp}-${brief.window_days}d`;
  const s = brief.structured;

  async function copy(kind: 'markdown' | 'json'): Promise<void> {
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(kind === 'markdown' ? markdown : json);
      setCopied(kind);
    } catch (err) {
      console.error('Clipboard write failed', err);
      setCopyError('Clipboard access was denied by the browser — use Download instead.');
    }
  }

  const tabButton = (id: BriefTab, label: string, Icon: typeof FileText) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
        tab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
      }`}
    >
      <Icon className="w-3.5 h-3.5" /> {label}
    </button>
  );

  const actionButton = (label: string, Icon: typeof Copy, onClick: () => void, primary = false) => (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer border ${
        primary
          ? 'bg-[#fc4c02] border-[#fc4c02] text-white hover:bg-[#e04300]'
          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
      }`}
    >
      <Icon className="w-3.5 h-3.5" /> {label}
    </button>
  );

  return (
    <>
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 flex flex-wrap items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0" />
        <div className="flex-1 min-w-64 text-sm text-emerald-900">
          <p className="font-semibold">Zero-AI by design</p>
          <p className="text-xs text-emerald-800 mt-0.5 leading-relaxed">
            Every number below is computed locally with documented formulas — no data leaves this
            machine. Copy the brief into the AI assistant of your choice when you want qualitative
            interpretation or a next-week plan.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {actionButton(copied === 'markdown' ? 'Copied!' : 'Copy Markdown', copied === 'markdown' ? Check : Copy, () => void copy('markdown'), true)}
          {actionButton(copied === 'json' ? 'Copied!' : 'Copy JSON', copied === 'json' ? Check : Copy, () => void copy('json'))}
          {actionButton('.md', Download, () => download(`${baseName}.md`, markdown, 'text/markdown'))}
          {actionButton('.json', Download, () => download(`${baseName}.json`, json, 'application/json'))}
        </div>
      </div>
      {copyError && <ErrorBanner message={copyError} />}

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <StatTile label="Fitness CTL" value={s.load_state.ctl_fitness} />
        <StatTile label="Fatigue ATL" value={s.load_state.atl_fatigue} />
        <StatTile
          label="Form TSB"
          value={s.load_state.tsb_form > 0 ? `+${s.load_state.tsb_form}` : s.load_state.tsb_form}
          hint={s.load_state.form_status.replace('_', ' ')}
        />
        <StatTile label="ACWR" value={s.load_state.acwr.toFixed(2)} hint={s.load_state.acwr_zone.replace('_', ' ')} />
        <StatTile
          label="Volume"
          value={s.volume_summary.total_distance_km.toFixed(0)}
          unit="km"
          hint={`${s.volume_summary.total_activities} sessions · ${s.volume_summary.avg_weekly_distance_km} km/wk`}
        />
        <StatTile
          label="80/20 Split"
          value={`${s.intensity_distribution.easy_z1_z2_pct.toFixed(0)}%`}
          unit="easy"
          hint={`${s.intensity_distribution.moderate_z3_pct}% Z3 · ${s.intensity_distribution.hard_z4_z5_pct}% Z4–5`}
        />
      </div>

      <Card>
        <CardHeader
          title={`Coach Brief — last ${brief.window_days} days`}
          subtitle={`Generated ${new Date(brief.generated_at).toLocaleString()} · source: ${brief.mode} · ${s.deterministic_flags.length} deterministic flags`}
          actions={
            <div role="tablist" className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {tabButton('preview', 'Preview', FileText)}
              {tabButton('markdown', 'Markdown', Bot)}
              {tabButton('json', 'JSON', FileJson)}
            </div>
          }
        />
        {tab === 'preview' && (
          <div className="max-w-4xl">
            <MarkdownPreview markdown={markdown} />
          </div>
        )}
        {tab === 'markdown' && (
          <pre className="max-h-[36rem] overflow-auto rounded-lg bg-slate-950 text-slate-100 p-4 text-[11px] leading-relaxed font-mono whitespace-pre-wrap">
            {markdown}
          </pre>
        )}
        {tab === 'json' && (
          <pre className="max-h-[36rem] overflow-auto rounded-lg bg-slate-950 text-emerald-200 p-4 text-[11px] leading-relaxed font-mono">
            {json}
          </pre>
        )}
      </Card>
    </>
  );
}
