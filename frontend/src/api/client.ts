import type {
  ActivitiesListResponse,
  AnalyticsResponse,
  AuthStatusResponse,
  CoachBriefResponse,
  DashboardResponse,
  DataSourceMode,
  StravaActivityDetail,
} from '../types/api';

async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!response.ok) {
    const rawBody = await response.text();
    console.error(`API request failed [${response.status}] ${url}:`, rawBody);
    throw new Error(`API error (${response.status}) on ${url}: ${rawBody}`);
  }

  return (await response.json()) as T;
}

export function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return apiRequest<AuthStatusResponse>('/api/auth/status');
}

export function switchDataMode(mode: DataSourceMode): Promise<AuthStatusResponse> {
  return apiRequest<AuthStatusResponse>('/api/auth/mode', {
    method: 'POST',
    body: JSON.stringify({ mode }),
  });
}

export function logoutStrava(): Promise<AuthStatusResponse> {
  return apiRequest<AuthStatusResponse>('/api/auth/logout', { method: 'POST' });
}

export function fetchDashboard(days: number): Promise<DashboardResponse> {
  return apiRequest<DashboardResponse>(`/api/dashboard?days=${days}`);
}

export function fetchActivities(params: {
  days: number;
  sport?: string;
  search?: string;
}): Promise<ActivitiesListResponse> {
  const query = new URLSearchParams({ days: String(params.days) });
  if (params.sport && params.sport !== 'All') {
    query.set('sport', params.sport);
  }
  if (params.search && params.search.trim().length > 0) {
    query.set('search', params.search.trim());
  }
  return apiRequest<ActivitiesListResponse>(`/api/activities?${query.toString()}`);
}

export function fetchActivityDetail(activityId: number): Promise<StravaActivityDetail> {
  return apiRequest<StravaActivityDetail>(`/api/activities/${activityId}`);
}

export function fetchAnalytics(days: number): Promise<AnalyticsResponse> {
  return apiRequest<AnalyticsResponse>(`/api/analytics?days=${days}`);
}

export function fetchCoachBrief(days: number): Promise<CoachBriefResponse> {
  return apiRequest<CoachBriefResponse>(`/api/coach-brief?days=${days}`);
}

export function triggerSync(): Promise<{ status: string; activities_loaded: number }> {
  return apiRequest<{ status: string; activities_loaded: number }>('/api/sync', {
    method: 'POST',
  });
}
