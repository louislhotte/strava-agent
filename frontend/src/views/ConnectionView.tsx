import { useState } from 'react';
import { CheckCircle2, CircleDashed, ExternalLink, Link2, LogOut, PlugZap, Server } from 'lucide-react';
import { logoutStrava, switchDataMode } from '../api/client';
import { Card, CardHeader, ErrorBanner } from '../components/ui';
import type { AuthStatusResponse, DataSourceMode, RateLimitStatus } from '../types/api';

interface ConnectionViewProps {
  status: AuthStatusResponse | null;
  onStatusChange: (status: AuthStatusResponse) => void;
}

function QuotaBar({ label, usage, limit, hint }: { label: string; usage: number; limit: number; hint: string }) {
  const pct = limit > 0 ? Math.min(100, (usage / limit) * 100) : 0;
  const tone = pct >= 80 ? 'bg-rose-500' : pct >= 50 ? 'bg-amber-400' : 'bg-emerald-500';
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-medium text-slate-700">{label}</span>
        <span className="font-mono tabular-nums text-slate-900">
          {usage} / {limit}
        </span>
      </div>
      <div
        className="mt-1.5 h-2 rounded-full bg-slate-100 overflow-hidden"
        role="meter"
        aria-label={label}
        aria-valuenow={usage}
        aria-valuemin={0}
        aria-valuemax={limit}
      >
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-slate-500">{hint}</p>
    </div>
  );
}

function RateLimitCard({ quota }: { quota: RateLimitStatus }) {
  return (
    <Card>
      <CardHeader
        title="Strava API Rate Limits"
        subtitle="Read quota from X-ReadRateLimit-* headers · the backend refuses calls locally before Strava would answer 429"
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <QuotaBar
          label="15-minute window"
          usage={quota.short_term_usage}
          limit={quota.short_term_limit}
          hint="Resets at :00, :15, :30 and :45"
        />
        <QuotaBar
          label="Daily window"
          usage={quota.daily_usage}
          limit={quota.daily_limit}
          hint="Resets at 00:00 UTC"
        />
      </div>
      <p className="mt-4 text-[11px] text-slate-500">
        {quota.updated_at
          ? `Last header update ${new Date(quota.updated_at).toLocaleTimeString()}`
          : 'No Strava requests made yet in this session'}{' '}
        · responses are cached for 5 minutes to save quota.
      </p>
    </Card>
  );
}

export function ConnectionView({ status, onStatusChange }: ConnectionViewProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!status) return null;

  async function run(action: () => Promise<AuthStatusResponse>): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      onStatusChange(await action());
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('Connection action failed:', message);
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  const setMode = (mode: DataSourceMode) => void run(() => switchDataMode(mode));
  const checklist = [
    { key: 'STRAVA_CLIENT_ID', ok: status.env_checklist.client_id_set },
    { key: 'STRAVA_CLIENT_SECRET', ok: status.env_checklist.client_secret_set },
    { key: 'Refresh token (OAuth or .env)', ok: status.env_checklist.refresh_token_set },
  ];

  return (
    <>
      {error && <ErrorBanner message={error} />}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader
            title="Data Source"
            subtitle="Demo and live share one client: same endpoints, schemas, pagination, and analytics"
          />
          <div role="radiogroup" aria-label="Data source" className="grid grid-cols-2 gap-3">
            {(['demo', 'live'] as const).map((mode) => {
              const active = status.mode === mode;
              const disabled = busy || (mode === 'live' && !status.can_switch_to_live);
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={disabled}
                  onClick={() => setMode(mode)}
                  className={`text-left rounded-lg border p-3.5 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                    active
                      ? 'border-[#fc4c02] bg-orange-50/60 ring-1 ring-[#fc4c02]/30'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    {mode === 'demo' ? <Server className="w-4 h-4" /> : <PlugZap className="w-4 h-4" />}
                    {mode === 'demo' ? 'Demo Mode' : 'Strava Live'}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {mode === 'demo'
                      ? 'In-process mock of the Strava v3 API. No key needed.'
                      : 'Your real activities via OAuth2 with automatic token refresh.'}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {status.live_connected ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(logoutStrava)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                <LogOut className="w-4 h-4" /> Disconnect Strava
              </button>
            ) : (
              <a
                href="/api/auth/login"
                aria-disabled={!status.strava_configured}
                onClick={(e) => {
                  if (!status.strava_configured) e.preventDefault();
                }}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold text-white ${
                  status.strava_configured
                    ? 'bg-[#fc4c02] hover:bg-[#e04300]'
                    : 'bg-slate-300 cursor-not-allowed'
                }`}
              >
                <Link2 className="w-4 h-4" /> Connect with Strava
              </a>
            )}
            {status.athlete_summary && status.mode === 'live' && (
              <span className="text-xs text-slate-600">
                Connected as{' '}
                <strong>
                  {status.athlete_summary.firstname} {status.athlete_summary.lastname}
                </strong>
              </span>
            )}
            {status.last_synced_at && (
              <span className="text-xs text-slate-500">
                Last sync {new Date(status.last_synced_at).toLocaleString()}
              </span>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Environment Checklist (.env)"
            subtitle="Secrets live only in the repo-root .env (git-ignored) and backend/.strava_session.json (0600)"
          />
          <ul className="space-y-2">
            {checklist.map((item) => (
              <li
                key={item.key}
                className="flex items-center justify-between px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs"
              >
                <span className="font-mono text-slate-700">{item.key}</span>
                {item.ok ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Set
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-slate-500 font-medium">
                    <CircleDashed className="w-3.5 h-3.5" /> Not set
                  </span>
                )}
              </li>
            ))}
          </ul>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
            <dt className="text-slate-500">Redirect URI</dt>
            <dd className="font-mono text-slate-800 break-all">{status.env_checklist.redirect_uri}</dd>
            <dt className="text-slate-500">Scopes</dt>
            <dd className="font-mono text-slate-800">{status.env_checklist.scopes}</dd>
          </dl>
        </Card>
      </div>

      <RateLimitCard quota={status.rate_limit} />

      <Card>
        <CardHeader title="Connect your own Strava account" subtitle="One-time setup, about two minutes" />
        <ol className="list-decimal pl-5 space-y-2 text-sm text-slate-700">
          <li>
            Create an API application at{' '}
            <a
              href="https://www.strava.com/settings/api"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[#fc4c02] hover:underline"
            >
              strava.com/settings/api <ExternalLink className="w-3 h-3" />
            </a>{' '}
            and set <strong>Authorization Callback Domain</strong> to <code className="font-mono text-xs bg-slate-100 px-1 rounded">localhost</code>.
          </li>
          <li>
            Copy <code className="font-mono text-xs bg-slate-100 px-1 rounded">.env.example</code> to{' '}
            <code className="font-mono text-xs bg-slate-100 px-1 rounded">.env</code> and fill in{' '}
            <code className="font-mono text-xs bg-slate-100 px-1 rounded">STRAVA_CLIENT_ID</code> and{' '}
            <code className="font-mono text-xs bg-slate-100 px-1 rounded">STRAVA_CLIENT_SECRET</code>, then restart{' '}
            <code className="font-mono text-xs bg-slate-100 px-1 rounded">make dev</code>.
          </li>
          <li>
            Click <strong>Connect with Strava</strong> and approve the{' '}
            <code className="font-mono text-xs bg-slate-100 px-1 rounded">activity:read_all</code> scope. You will
            land back here in live mode; tokens refresh automatically and survive restarts.
          </li>
        </ol>
      </Card>
    </>
  );
}
