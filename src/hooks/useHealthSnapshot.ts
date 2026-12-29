import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { buildSnapshot, DiagnosisSummary, HealthSnapshot, SnapshotSource, waitMs } from '../core/health';
import { getBatteryInfo } from '../native/batteryInfo';
import { getCpuSample } from '../native/cpuInfo';
import { getMemoryInfo } from '../native/memoryInfo';
import { useHealthStore } from '../store/healthStore';

/** Everything a snapshot reads. Defaults to the app's real native wrappers; tests pass fakes. */
export type HealthDeps = {
  getBatteryInfo: typeof getBatteryInfo;
  getMemoryInfo: typeof getMemoryInfo;
  getCpuSample: typeof getCpuSample;
  /** Android API level. Used only to explain why a value is missing. */
  apiLevel: number;
  now: () => number;
};

export const realDeps: HealthDeps = {
  getBatteryInfo,
  getMemoryInfo,
  getCpuSample,
  apiLevel: typeof Platform.Version === 'number' ? Platform.Version : Number(Platform.Version) || 0,
  now: () => Date.now(),
};

/** Optional automatic recording. Only these two intervals are offered. */
export const AUTO_INTERVALS = [15 * 60_000, 60 * 60_000] as const;
export type AutoInterval = (typeof AUTO_INTERVALS)[number];

export type CaptureResult =
  | { status: 'added'; snapshot: HealthSnapshot }
  | { status: 'tooSoon'; waitMs: number }
  | { status: 'duplicate' }
  | { status: 'nothingRead' }
  | { status: 'busy' }
  /** The history refused it (invalid, or older than all 200 saved ones). */
  | { status: 'rejected' };

/** Plain-language text for the result of a capture. */
export function describeCapture(r: CaptureResult): string {
  switch (r.status) {
    case 'added':
      return 'Snapshot saved.';
    case 'tooSoon':
      return `A snapshot was saved a moment ago. Try again in ${Math.max(1, Math.ceil(r.waitMs / 1000))} s.`;
    case 'duplicate':
      return 'This snapshot was already saved.';
    case 'nothingRead':
      return 'The battery and memory could not be read, so nothing was saved.';
    case 'busy':
      return 'A snapshot is already being taken.';
    case 'rejected':
      return 'This snapshot could not be saved.';
  }
}

/**
 * Takes health snapshots from the app's existing native readings and saves them to the history.
 *
 * - A snapshot reads the battery and memory once, plus ONE CPU sample for Android's thermal status.
 *   It does not wait between CPU samples, so it is instant and does not measure CPU load.
 * - Nothing runs by itself. capture() runs only when called (the Take snapshot button, or a finished
 *   diagnosis). Optional automatic recording is OFF whenever the screen opens and is never remembered.
 * - Automatic recording runs only while it is switched on AND the screen is focused AND the app is active.
 *   It stops the moment any of those stops, and when the screen closes. There is no background work.
 *
 * `focused` is passed in (the screen supplies useIsFocused()), so this hook needs no navigation context.
 */
export function useHealthSnapshot(focused: boolean = true, deps: HealthDeps = realDeps) {
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<CaptureResult | null>(null);
  const [autoEnabled, setAutoEnabledState] = useState(false);
  const [intervalMs, setIntervalState] = useState<AutoInterval>(AUTO_INTERVALS[0]);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');

  const mounted = useRef(true);
  const busyRef = useRef(false);
  const depsRef = useRef(deps);
  depsRef.current = deps;
  // Refs mirror the live values so a timer that fires just as the screen stops cannot record anything.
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

  const capture = useCallback(async (source: SnapshotSource, diagnosis?: DiagnosisSummary): Promise<CaptureResult> => {
    if (busyRef.current) return { status: 'busy' };
    busyRef.current = true;
    if (mounted.current) setBusy(true);
    let result: CaptureResult;
    try {
      const d = depsRef.current;
      const at = d.now();
      const store = useHealthStore.getState();
      // Do not read the hardware at all when the history would refuse the snapshot anyway.
      const wait = source === 'diagnosis' ? 0 : waitMs(store.snapshots, at);
      if (wait > 0) {
        result = { status: 'tooSoon', waitMs: wait };
      } else {
        // Promise.resolve().then(...) turns a synchronous native error into an ordinary rejection.
        const [battery, memory, cpu] = await Promise.allSettled([
          Promise.resolve().then(() => d.getBatteryInfo()),
          Promise.resolve().then(() => d.getMemoryInfo()),
          Promise.resolve().then(() => d.getCpuSample()),
        ]);
        const snapshot = buildSnapshot({
          at,
          source,
          battery: battery.status === 'fulfilled' ? battery.value : null,
          memory: memory.status === 'fulfilled' ? memory.value : null,
          // null = the phone reported none; undefined = the read itself failed.
          thermal: cpu.status === 'fulfilled' ? (cpu.value?.thermalStatus ?? null) : undefined,
          apiLevel: d.apiLevel,
          diagnosis,
        });
        if (!snapshot) {
          result = { status: 'nothingRead' };
        } else {
          // The store write does not depend on the screen still being mounted: a reading that was taken is kept.
          const added = useHealthStore.getState().addSnapshot(snapshot);
          result = added.added
            ? { status: 'added', snapshot }
            : added.reason === 'duplicate'
              ? { status: 'duplicate' }
              : added.reason === 'tooSoon'
                ? { status: 'tooSoon', waitMs: waitMs(useHealthStore.getState().snapshots, at) }
                : { status: 'rejected' };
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
  }, []);

  const setAutoEnabled = useCallback((on: boolean) => {
    if (on) immediateRef.current = true; // record once right away when the user switches it on
    setAutoEnabledState(on);
  }, []);
  const setAutoInterval = useCallback((ms: AutoInterval) => {
    if (AUTO_INTERVALS.includes(ms)) {
      immediateRef.current = true;
      setIntervalState(ms);
    }
  }, []);

  const running = autoEnabled && focused && appActive;
  useEffect(() => {
    if (!running) return;
    const tick = () => {
      if (focusedRef.current && appActiveRef.current) capture('auto').catch(() => {}); // capture never rejects; this only satisfies the linter
    };
    if (immediateRef.current) {
      immediateRef.current = false;
      tick();
    }
    const id = setInterval(tick, intervalMs);
    return () => clearInterval(id);
  }, [running, intervalMs, capture]);

  return {
    capture,
    busy,
    lastResult,
    auto: { enabled: autoEnabled, running, intervalMs, setEnabled: setAutoEnabled, setIntervalMs: setAutoInterval },
  };
}
