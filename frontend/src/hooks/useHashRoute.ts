import { useCallback, useEffect, useState } from 'react';

export const TABS = ['overview', 'activities', 'analytics', 'brief', 'connection'] as const;
export type Tab = (typeof TABS)[number];

export interface Route {
  tab: Tab;
  /** Selected activity when the URL is `#/activities/<id>`. */
  activityId: number | null;
}

function isTab(value: string | undefined): value is Tab {
  return (TABS as readonly string[]).includes(value ?? '');
}

export function parseHash(hash: string): Route {
  const [first, second] = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const tab: Tab = isTab(first) ? first : 'overview';
  const activityId =
    tab === 'activities' && second !== undefined && /^\d+$/.test(second) ? Number(second) : null;
  return { tab, activityId };
}

export function toHash(route: Route): string {
  return route.activityId !== null
    ? `#/${route.tab}/${route.activityId}`
    : `#/${route.tab}`;
}

/** Minimal hash router: views are deep-linkable without a routing dependency. */
export function useHashRoute(): { route: Route; navigate: (next: Route) => void } {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));

  useEffect(() => {
    const onHashChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((next: Route) => {
    window.location.hash = toHash(next);
    window.scrollTo({ top: 0 });
  }, []);

  return { route, navigate };
}
