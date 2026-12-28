import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { normalizeCurrent } from '../core/battery';
import { BatteryInfo, getBatteryInfo } from '../native/batteryInfo';

const HISTORY = 60;

export type BatteryMonitor = {
  info: BatteryInfo | null;
  /** Normalised current in mA (positive = charging); null if the device does not report it. */
  currentMa: number | null;
  /** Rolling history of real current readings for the chart. */
  currentHistory: number[];
  error: string | null;
};

/** Polls the battery while `enabled` and the app is in the foreground. */
export function useBatteryMonitor(intervalMs = 2000, enabled = true): BatteryMonitor {
  const [state, setState] = useState<BatteryMonitor>({
    info: null,
    currentMa: null,
    currentHistory: [],
    error: null,
  });

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;

    const tick = () =>
      getBatteryInfo()
        .then(info => {
          if (cancelled) return;
          const mA = normalizeCurrent(info.currentNowRaw, info.status);
          setState(s => ({
            info,
            currentMa: mA,
            currentHistory: mA == null ? s.currentHistory : [...s.currentHistory, mA].slice(-HISTORY),
            error: null,
          }));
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
