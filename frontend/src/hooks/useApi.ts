import { useEffect, useState } from 'react';

export interface ApiState<T> {
  data: T | null;
  error: string | null;
  isLoading: boolean;
}

/**
 * Runs `load` whenever `deps` change, ignoring responses from superseded requests.
 * Keeps showing the previous data while a refresh is in flight.
 */
export function useApi<T>(load: () => Promise<T>, deps: readonly unknown[]): ApiState<T> {
  const [state, setState] = useState<ApiState<T>>({ data: null, error: null, isLoading: true });

  useEffect(() => {
    let cancelled = false;
    setState((prev) => ({ ...prev, error: null, isLoading: true }));
    load()
      .then((data) => {
        if (!cancelled) setState({ data, error: null, isLoading: false });
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        console.error('API load failed:', message);
        if (!cancelled) setState((prev) => ({ ...prev, error: message, isLoading: false }));
      });
    return () => {
      cancelled = true;
    };
  }, deps);

  return state;
}
