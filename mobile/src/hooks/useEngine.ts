import { useCallback, useEffect, useRef, useState } from 'react';

import { EngineError } from '../services/engine';
import { useSession } from '../state/session';

/**
 * Load data from the engine and reload whenever the session's data version changes (after
 * any write) or the dependencies change.
 */
export function useEngineQuery<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const { version } = useSession();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);

  const run = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    try {
      const d = await load();
      if (mine === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (mine === seq.current) setError(errorMessage(e));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, ...deps]);

  useEffect(() => {
    void run();
  }, [run]);

  return { data, error, loading, reload: run };
}

export function errorMessage(e: unknown): string {
  if (e instanceof EngineError) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}

/** Field-level error from an engine validation error, for showing under the right input. */
export function fieldOf(e: unknown): string | undefined {
  return e instanceof EngineError ? e.field : undefined;
}
