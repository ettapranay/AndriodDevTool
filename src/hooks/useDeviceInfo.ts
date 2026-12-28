import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import {
  getLiveStatus,
  getStaticInfo,
  LiveStatus,
  StaticDeviceInfo,
} from '../native/deviceInfo';

/** Static device facts, read once. */
export function useStaticInfo() {
  const [info, setInfo] = useState<StaticDeviceInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getStaticInfo()
      .then(setInfo)
      .catch(e => setError(String(e?.message ?? e)));
  }, []);
  return { info, error };
}

/**
 * Live values, re-read every `intervalMs`. Polling stops while the app is in the background
 * (saves battery) and resumes when it returns to the foreground.
 */
export function useLiveStatus(intervalMs = 2000, enabled = true) {
  const [status, setStatus] = useState<LiveStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;

    const read = () =>
      getLiveStatus()
        .then(s => !cancelled && setStatus(s))
        .catch(e => !cancelled && setError(String(e?.message ?? e)));

    const start = () => {
      if (timer) return;
      read();
      timer = setInterval(read, intervalMs);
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

  return { status, error };
}
