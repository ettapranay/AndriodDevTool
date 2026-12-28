import { useEffect, useState } from 'react';

/**
 * Loads a value when `active` becomes true, and again every `refreshMs` (if given) while active.
 * Stops while inactive so nothing is polled behind another screen.
 */
export function useLoaded<T>(load: () => Promise<T>, active: boolean, refreshMs?: number) {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const run = () =>
      load()
        .then(v => !cancelled && (setValue(v), setError(null)))
        .catch(e => !cancelled && setError(String(e?.message ?? e)));
    run();
    const timer = refreshMs ? setInterval(run, refreshMs) : null;
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, refreshMs]);

  return { value, error };
}
