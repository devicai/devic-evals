import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiError } from '../api';

export interface Resource<T> {
  data?: T;
  error?: ApiError;
  loading: boolean;
  reload: () => void;
}

/**
 * Loads a resource and, while `refreshMs` returns a number, keeps it fresh.
 * `key` identifies the resource: data from a previous key is never returned.
 * A failed refresh keeps the last data next to the error.
 */
export function useResource<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
  refreshMs?: (data: T) => number | false,
): Resource<T> {
  const [state, setState] = useState<{
    key: string;
    data?: T;
    error?: ApiError;
    loading: boolean;
  }>({ key, loading: true });
  const [attempt, setAttempt] = useState(0);
  const latest = useRef({ load, refreshMs });
  useEffect(() => {
    latest.current = { load, refreshMs };
  });

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let data: T | undefined;

    const run = async () => {
      setState((previous) =>
        previous.key === key
          ? { ...previous, loading: true }
          : { key, loading: true },
      );
      let error: ApiError | undefined;
      try {
        data = await latest.current.load(controller.signal);
      } catch (reason) {
        error = reason as ApiError;
      }
      if (controller.signal.aborted) return;
      setState((previous) => ({
        key,
        data: error ? (previous.key === key ? previous.data : undefined) : data,
        error,
        loading: false,
      }));
      const delay =
        data === undefined ? false : (latest.current.refreshMs?.(data) ?? false);
      if (delay) timer = setTimeout(run, delay);
    };
    run();

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [key, attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  return state.key === key
    ? { data: state.data, error: state.error, loading: state.loading, reload }
    : { loading: true, reload };
}
