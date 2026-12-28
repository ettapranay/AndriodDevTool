import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { averageLoad, computeCoreLoads } from '../core/cpu';
import { CpuSample, CpuStatic, getCpuSample, getCpuStatic } from '../native/cpuInfo';

const HISTORY = 60; // points kept for the chart

export type CpuMonitor = {
  sample: CpuSample | null;
  coreLoads: (number | null)[];
  /** Latest average load, or null if Android gave no usable idle data. */
  totalLoad: number | null;
  /** Rolling history of total load (0-100) for the chart. */
  history: number[];
  /** True once two samples were taken and none produced a load. */
  loadUnavailable: boolean;
  error: string | null;
};

/** Static CPU facts, read once. */
export function useCpuStatic() {
  const [info, setInfo] = useState<CpuStatic | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getCpuStatic()
      .then(setInfo)
      .catch(e => setError(String(e?.message ?? e)));
  }, []);
  return { info, error };
}

/**
 * Samples the CPU every `intervalMs` while `enabled` and the app is in the foreground.
 * Pass enabled=false for screens that are not visible so they cost no battery.
 */
export function useCpuMonitor(intervalMs = 1000, enabled = true): CpuMonitor {
  const [state, setState] = useState<CpuMonitor>({
    sample: null,
    coreLoads: [],
    totalLoad: null,
    history: [],
    loadUnavailable: false,
    error: null,
  });
  const prev = useRef<CpuSample | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;

    const tick = async () => {
      try {
        const next = await getCpuSample();
        if (cancelled) return;
        const before = prev.current;
        prev.current = next;
        setState(s => {
          if (!before) return { ...s, sample: next, error: null };
          const loads = computeCoreLoads(before, next);
          const total = averageLoad(loads);
          return {
            sample: next,
            coreLoads: loads,
            totalLoad: total,
            history: total == null ? s.history : [...s.history, total].slice(-HISTORY),
            loadUnavailable: total == null,
            error: null,
          };
        });
      } catch (e: any) {
        if (!cancelled) setState(s => ({ ...s, error: String(e?.message ?? e) }));
      }
    };

    const start = () => {
      if (timer) return;
      prev.current = null; // do not diff across a pause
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
