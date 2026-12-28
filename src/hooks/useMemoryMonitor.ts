import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { buildRamBreakdown } from '../core/memory';
import { getMemoryInfo, MemoryInfo } from '../native/memoryInfo';

const HISTORY = 60;

export type MemoryMonitor = {
  info: MemoryInfo | null;
  /** Rolling history of real RAM-used percentages for the chart. */
  usedHistory: number[];
  error: string | null;
};

/** Polls memory and storage while `enabled` and the app is in the foreground. */
export function useMemoryMonitor(intervalMs = 2000, enabled = true): MemoryMonitor {
  const [state, setState] = useState<MemoryMonitor>({ info: null, usedHistory: [], error: null });

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;

    const tick = () =>
      getMemoryInfo()
        .then(info => {
          if (cancelled) return;
          const used = buildRamBreakdown(info).usedPercent;
          setState(s => ({ info, usedHistory: [...s.usedHistory, used].slice(-HISTORY), error: null }));
        })
        .catch(e => !cancelled && setState(s => ({ ...s, error: String(e?.message ?? e) })));

    const start = () => {
      if (timer) return;
      tick();
      timer = setInterval(tick, intervalMs);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };

    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', s => (s === 'active' ? start() : stop()));
    return () => {
      cancelled = true;
      stop();
      sub.remove();
    };
  }, [intervalMs, enabled]);

  return state;
}
