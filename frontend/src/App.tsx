import { useEffect, useState } from 'react';
import { Activity, CheckCircle2, FileText, Flame, LineChart, Link2, ShieldCheck } from 'lucide-react';

interface HealthPayload {
  status: string;
  service: string;
  timestamp: string;
  strava_configured: boolean;
}

interface AuthStatusPayload {
  mode: 'demo' | 'live';
  strava_configured: boolean;
  live_connected: boolean;
  env_checklist: {
    client_id_set: boolean;
    client_secret_set: boolean;
    refresh_token_set: boolean;
    redirect_uri: string;
    scopes: string;
  };
  rate_limit: {
    short_term_usage: number;
    short_term_limit: number;
    daily_usage: number;
    daily_limit: number;
  };
}

export function App() {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusPayload | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    async function loadInitialStatus(): Promise<void> {
      const [healthRes, authRes] = await Promise.all([
        fetch('/api/health'),
        fetch('/api/auth/status'),
      ]);
      if (!healthRes.ok) {
        const text = await healthRes.text();
        console.error('Backend /api/health request failed', healthRes.status, text);
        throw new Error(`Health check failed (${healthRes.status}): ${text}`);
      }
      if (!authRes.ok) {
        const text = await authRes.text();
        console.error('Backend /api/auth/status request failed', authRes.status, text);
        throw new Error(`Auth status failed (${authRes.status}): ${text}`);
      }
      setHealth((await healthRes.json()) as HealthPayload);
      setAuthStatus((await authRes.json()) as AuthStatusPayload);
    }

    loadInitialStatus().catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('Initial backend bootstrap failed:', msg);
      setErrorMessage(msg);
    });
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      <aside className="w-64 bg-slate-950 text-slate-100 flex flex-col border-r border-slate-800 shrink-0">
        <div className="px-6 py-5 border-b border-slate-800/80 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#fc4c02] flex items-center justify-center shadow-sm">
            <Flame className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="font-semibold text-sm tracking-tight text-white">Strava Pulse</div>
            <div className="text-[11px] text-slate-400">Deterministic Telemetry</div>
          </div>
        </div>

        <nav className="p-3 space-y-1 flex-1">
          {[
            { label: 'Overview', icon: Activity, active: true },
            { label: 'Activities', icon: LineChart, active: false },
            { label: 'Analytics & Trends', icon: ShieldCheck, active: false },
            { label: 'Coach Brief Export', icon: FileText, active: false },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.label}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                  item.active
                    ? 'bg-[#fc4c02]/15 text-[#ff7338] border border-[#fc4c02]/30'
                    : 'text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </div>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 text-xs text-slate-400 space-y-2">
          <div className="flex items-center justify-between">
            <span>Zero-AI Engine</span>
            <span className="text-emerald-400 font-mono">100% Local</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Strava API v3</span>
            <span className="text-slate-300 font-mono">
              {authStatus?.mode === 'live' ? 'Live OAuth' : 'Demo Ready'}
            </span>
          </div>
        </div>
      </aside>

      <main className="flex-1 flex flex-col">
        <header className="min-h-16 py-3 bg-white border-b border-slate-200 px-8 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">
              Training Telemetry Workspace
            </h1>
            <p className="text-xs text-slate-500">
              Monorepo scaffold connected — React + TypeScript frontend & Express Strava API backend
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              {authStatus?.mode === 'live' ? 'Strava Live Mode' : 'Demo Mode (No API Key Needed)'}
            </span>
          </div>
        </header>

        <div className="p-8 max-w-5xl space-y-6">
          {errorMessage && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">
              <strong>Backend connection error:</strong> {errorMessage}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 uppercase tracking-wider">
                <span>Backend API</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="mt-3 text-2xl font-semibold tabular-nums text-slate-900">
                {health ? health.status.toUpperCase() : 'Connecting...'}
              </div>
              <p className="mt-1 text-xs text-slate-500 font-mono">
                {health ? health.service : '/api/health'}
              </p>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 uppercase tracking-wider">
                <span>Strava Rate Quota</span>
                <Link2 className="w-4 h-4 text-[#fc4c02]" />
              </div>
              <div className="mt-3 text-2xl font-semibold tabular-nums text-slate-900">
                {authStatus
                  ? `${authStatus.rate_limit.short_term_usage} / ${authStatus.rate_limit.short_term_limit}`
                  : '—'}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Free tier: 200 req / 15m · 2,000 req / day
              </p>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 uppercase tracking-wider">
                <span>Analytics Mode</span>
                <ShieldCheck className="w-4 h-4 text-blue-600" />
              </div>
              <div className="mt-3 text-2xl font-semibold text-slate-900">Deterministic</div>
              <p className="mt-1 text-xs text-slate-500">
                Zero AI queries · Export brief for external advice
              </p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">
              Strava API Environment Checklist (.env)
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Secrets stay exclusively in your local <code className="font-mono">.env</code> and are
              never committed. Demo mode lets you inspect every chart without credentials.
            </p>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              {[
                {
                  key: 'STRAVA_CLIENT_ID',
                  ok: authStatus?.env_checklist.client_id_set ?? false,
                },
                {
                  key: 'STRAVA_CLIENT_SECRET',
                  ok: authStatus?.env_checklist.client_secret_set ?? false,
                },
                {
                  key: 'STRAVA_REFRESH_TOKEN',
                  ok: authStatus?.env_checklist.refresh_token_set ?? false,
                },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50"
                >
                  <span className="font-mono text-slate-700">{item.key}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full font-medium ${
                      item.ok
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {item.ok ? 'Set' : 'Optional'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
