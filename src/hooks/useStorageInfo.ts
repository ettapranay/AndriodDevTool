import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { Breakdown, buildBreakdown, buildOverview, Overview } from '../core/storage';
import { buildStorageSnapshot, StorageSnapshot, StorageSource, waitMs } from '../core/storageHistory';
import { getMemoryInfo } from '../native/memoryInfo';
import { getStorageInfo, StorageInfo } from '../native/storageInfo';
import { useStorageStore } from '../store/storageStore';

/** Everything a reading needs. Defaults to the app's real native wrappers; tests pass fakes. */
export type StorageDeps = {
  getStorageInfo: typeof getStorageInfo;
  getMemoryInfo: typeof getMemoryInfo;
  now: () => number;
};
export const realStorageDeps: StorageDeps = { getStorageInfo, getMemoryInfo, now: () => Date.now() };

/** Optional automatic recording. Only these two intervals are offered. */
export const STORAGE_AUTO_INTERVALS = [15 * 60_000, 60 * 60_000] as const;
export type StorageAutoInterval = (typeof STORAGE_AUTO_INTERVALS)[number];

export type StorageCaptureResult =
  | { status: 'added'; snapshot: StorageSnapshot }
  | { status: 'tooSoon'; waitMs: number }
  | { status: 'duplicate' }
  | { status: 'unchanged' }
  | { status: 'nothingRead' }
  | { status: 'busy' }
  | { status: 'rejected' };

export function describeStorageCapture(r: StorageCaptureResult): string {
  switch (r.status) {
    case 'added':
      return 'Snapshot saved.';
    case 'tooSoon':
      return `A snapshot was saved a moment ago. Try again in ${Math.max(1, Math.ceil(r.waitMs / 1000))} s.`;
    case 'duplicate':
      return 'This snapshot was already saved.';
    case 'unchanged':
      return 'Nothing changed since the last snapshot, so nothing new was saved.';
    case 'nothingRead':
      return 'The storage could not be read, so nothing was saved.';
    case 'busy':
      return 'A reading is already in progress.';
    case 'rejected':
      return 'This snapshot could not be saved.';
  }
}

export type StorageReading = {
  status: 'loading' | 'ready' | 'unavailable' | 'error';
  info: StorageInfo | null;
  overview: Overview | null;
  breakdown: Breakdown;
  error: string | null;
};

const EMPTY_BREAKDOWN = buildBreakdown(null);

/**
 * Reads the storage and saves snapshots.
 *
 * - It reads once when the screen opens and again on refresh. It does NOT poll.
 * - Nothing is saved by itself. A snapshot is saved only when capture() is called (the Take snapshot button) or while the
 *   optional automatic recording is on. That switch is OFF every time the screen opens and is never remembered.
 * - Automatic recording runs only while it is on AND the screen is focused AND the app is active. The timer stops the
 *   moment any of those stops, and when the screen closes. There is no background work and no permission.
 */
export function useStorageInfo(focused = true, deps: StorageDeps = realStorageDeps) {
  const [reading, setReading] = useState<StorageReading>({ status: 'loading', info: null, overview: null, breakdown: EMPTY_BREAKDOWN, error: null });
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<StorageCaptureResult | null>(null);
  const [autoEnabled, setAutoEnabledState] = useState(false);
  const [intervalMs, setIntervalState] = useState<StorageAutoInterval>(STORAGE_AUTO_INTERVALS[0]);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');

  const mounted = useRef(true);
  const busyRef = useRef(false);
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const focusedRef = useRef(focused);
  focusedRef.current = focused;
  const appActiveRef = useRef(AppState.currentState === 'active');
  const immediateRef = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', s => {
      appActiveRef.current = s === 'active';
      setAppActive(s === 'active');
    });
    return () => sub.remove();
  }, []);

  /** One real reading. A failure of either native call is tolerated if the other gives the internal size. */
  const read = useCallback(async (): Promise<{ reading: StorageReading; at: number }> => {
    const d = depsRef.current;
    const at = d.now();
    const [info, memory] = await Promise.allSettled([Promise.resolve().then(() => d.getStorageInfo()), Promise.resolve().then(() => d.getMemoryInfo())]);
    const i = info.status === 'fulfilled' ? info.value : null;
    const m = memory.status === 'fulfilled' ? memory.value : null;
    const overview = buildOverview(i, m, at);
    const error = info.status === 'rejected' && memory.status === 'rejected' ? String((info.reason as Error)?.message ?? info.reason) : null;
    return {
      at,
      reading: {
        status: overview ? 'ready' : error ? 'error' : 'unavailable',
        info: i,
        overview,
        breakdown: buildBreakdown(i),
        error,
      },
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const { reading: r } = await read();
      if (mounted.current) setReading(r);
      return r;
    } catch (e) {
      const r: StorageReading = { status: 'error', info: null, overview: null, breakdown: EMPTY_BREAKDOWN, error: String((e as Error)?.message ?? e) };
      if (mounted.current) setReading(r);
      return r;
    }
  }, [read]);

  // read once when the screen is in front, and again whenever it comes back to the front
  useEffect(() => {
    if (focused && appActive) refresh().catch(() => {});
  }, [focused, appActive, refresh]);

  const capture = useCallback(
    async (source: StorageSource): Promise<StorageCaptureResult> => {
      if (busyRef.current) return { status: 'busy' };
      busyRef.current = true;
      if (mounted.current) setBusy(true);
      let result: StorageCaptureResult;
      try {
        const at = depsRef.current.now();
        const wait = waitMs(useStorageStore.getState().snapshots, at);
        if (wait > 0) {
          result = { status: 'tooSoon', waitMs: wait };
        } else {
          const { reading: r, at: readAt } = await read();
          if (mounted.current) setReading(r);
          const snap = r.overview ? buildStorageSnapshot(r.overview, r.breakdown, source, readAt) : null;
          if (!snap) {
            result = { status: 'nothingRead' };
          } else {
            const added = useStorageStore.getState().addSnapshot(snap);
            result = added.added ? { status: 'added', snapshot: snap } : added.reason === 'duplicate' ? { status: 'duplicate' } : added.reason === 'unchanged' ? { status: 'unchanged' } : added.reason === 'tooSoon' ? { status: 'tooSoon', waitMs: waitMs(useStorageStore.getState().snapshots, readAt) } : { status: 'rejected' };
          }
        }
      } catch {
        result = { status: 'rejected' };
      } finally {
        busyRef.current = false;
      }
      if (mounted.current) {
        setBusy(false);
        setLastResult(result);
      }
      return result;
    },
    [read],
  );

  const setAutoEnabled = useCallback((on: boolean) => {
    if (on) immediateRef.current = true;
    setAutoEnabledState(on);
  }, []);
  const setAutoInterval = useCallback((ms: StorageAutoInterval) => {
    if (STORAGE_AUTO_INTERVALS.includes(ms)) {
      immediateRef.current = true;
      setIntervalState(ms);
    }
  }, []);

  const running = autoEnabled && focused && appActive;
  useEffect(() => {
    if (!running) return;
    const tick = () => {
      if (focusedRef.current && appActiveRef.current) capture('auto').catch(() => {});
    };
    if (immediateRef.current) {
      immediateRef.current = false;
      tick();
    }
    const id = setInterval(tick, intervalMs);
    return () => clearInterval(id);
  }, [running, intervalMs, capture]);

  return {
    reading,
    refresh,
    capture,
    busy,
    lastResult,
    auto: { enabled: autoEnabled, running, intervalMs, setEnabled: setAutoEnabled, setIntervalMs: setAutoInterval },
  };
}
