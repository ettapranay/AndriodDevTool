import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, PermissionsAndroid } from 'react-native';
import {
  GpsSession,
  newSession,
  PermissionState,
  reduceGnssEvent,
  SESSION_MAX_MS,
  summarizeSatellites,
} from '../core/gps';
import { buildGpsSnapshot } from '../core/gpsHistory';
import { getGnssStatus, GnssEvent, GnssServiceStatus, onGnssEvent, startGnssSession, stopGnssSession } from '../native/gnss';
import { useGpsStore } from '../store/gpsStore';

export type PermissionOutcome = 'granted' | 'denied' | 'blocked';

/** Everything the hook touches outside itself. Defaults to the real thing; tests pass fakes. */
export type GpsDeps = {
  getStatus: () => Promise<GnssServiceStatus | null>;
  start: (sessionId: number) => ReturnType<typeof startGnssSession>;
  stop: () => void;
  onEvent: (cb: (e: GnssEvent) => void) => { remove: () => void };
  /** Shows Android's permission dialog. Called only after the user tapped Start and read the explanation. */
  requestPermission: () => Promise<PermissionOutcome>;
  openSettings: () => void;
  now: () => number;
};

export const realGpsDeps: GpsDeps = {
  getStatus: getGnssStatus,
  start: startGnssSession,
  stop: stopGnssSession,
  onEvent: onGnssEvent,
  requestPermission: async () => {
    // Android 12+ asks for precise and approximate together; precise is the one GPS needs.
    const fine = PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION;
    const result = await PermissionsAndroid.requestMultiple([fine, PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION]);
    const r = result[fine];
    return r === PermissionsAndroid.RESULTS.GRANTED ? 'granted' : r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'blocked' : 'denied';
  },
  openSettings: () => {
    Linking.openSettings().catch(() => {});
  },
  now: () => Date.now(),
};

export type RunNotice = string | null;

/**
 * GPS diagnostic session state.
 *
 * - Nothing is registered or requested when the screen opens: it makes one read of permission and provider state.
 * - start() is called only from the Start button. It asks for permission only if needed, then starts the native session.
 * - The native listeners live only while a session runs. They are stopped by stop(), by the 10 minute limit, when the
 *   screen loses focus, when the app leaves the foreground, when permission is lost, and when the screen unmounts.
 * - Nothing is saved unless the user taps Save: coordinates are never even sent to JavaScript.
 */
export function useGpsDiagnostics(focused = true, deps: GpsDeps = realGpsDeps) {
  const [service, setService] = useState<GnssServiceStatus | null>(null);
  const [serviceRead, setServiceRead] = useState(false);
  const [permission, setPermission] = useState<PermissionState>('unknown');
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [session, setSession] = useState<GpsSession | null>(null);
  const [endedAt, setEndedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => deps.now());
  const [notice, setNotice] = useState<RunNotice>(null);

  const depsRef = useRef(deps);
  depsRef.current = deps;
  const mounted = useRef(true);
  const sub = useRef<{ remove: () => void } | null>(null);
  const runningRef = useRef(false);
  const idRef = useRef(0);
  const startedRef = useRef(0);

  const applyService = useCallback((st: GnssServiceStatus | null) => {
    if (!mounted.current) return;
    setService(st);
    setServiceRead(true);
    if (st) {
      setPermission(p => (st.fineGranted ? 'granted' : st.coarseGranted ? 'approximate' : p === 'blocked' || p === 'denied' ? p : 'unknown'));
    }
  }, []);

  const refresh = useCallback(async () => {
    applyService(await depsRef.current.getStatus());
  }, [applyService]);

  const stopListening = useCallback(() => {
    sub.current?.remove();
    sub.current = null;
    depsRef.current.stop();
  }, []);

  const stop = useCallback(
    (why?: string) => {
      if (!runningRef.current) return;
      runningRef.current = false;
      stopListening();
      if (!mounted.current) return;
      setRunning(false);
      setEndedAt(depsRef.current.now());
      if (why) setNotice(why);
    },
    [stopListening],
  );

  // One read when the screen is in front, and again when the app comes back to the foreground. No timer, no listener.
  useEffect(() => {
    if (!focused) return;
    refresh().catch(() => {});
    const s = AppState.addEventListener('change', st => {
      if (st === 'active') {
        refresh().catch(() => {});
      } else {
        stop('The session was stopped because the app left the foreground.');
      }
    });
    return () => s.remove();
  }, [focused, refresh, stop]);

  // Losing focus stops the session and its location updates.
  useEffect(() => {
    if (!focused) stop('The session was stopped because you left the screen.');
  }, [focused, stop]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (runningRef.current) runningRef.current = false;
      stopListening();
    };
  }, [stopListening]);

  // The only timer: a 1 second clock while a session runs, for the duration and the 10 minute limit.
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      const n = depsRef.current.now();
      setNow(n);
      if (n - startedRef.current >= SESSION_MAX_MS) stop('The session stopped by itself after 10 minutes to save battery.');
    }, 1000);
    return () => clearInterval(t);
  }, [running, stop]);

  const start = useCallback(async () => {
    if (runningRef.current || starting) return;
    setNotice(null);
    setStarting(true);
    try {
      const d = depsRef.current;
      let st = await d.getStatus();
      applyService(st);
      if (!st?.fineGranted) {
        const outcome = await d.requestPermission();
        if (!mounted.current) return;
        if (outcome !== 'granted') {
          setPermission(outcome === 'blocked' ? 'blocked' : 'denied');
          return;
        }
        st = await d.getStatus();
        applyService(st);
        if (st && !st.fineGranted) {
          setPermission(st.coarseGranted ? 'approximate' : 'denied');
          return;
        }
      }
      setPermission('granted');
      const id = ++idRef.current;
      let current: GpsSession = newSession(id, d.now());
      // Listen before starting so the first event cannot be missed.
      sub.current?.remove();
      sub.current = d.onEvent(e => {
        if (!runningRef.current || !mounted.current) return;
        current = reduceGnssEvent(current, e);
        setSession(current);
      });
      runningRef.current = true;
      const res = await d.start(id);
      if (res.status !== 'started') {
        runningRef.current = false;
        stopListening();
        if (mounted.current) {
          if (res.status === 'permissionRequired') setPermission('denied');
          else if (res.status === 'fineRequired') setPermission('approximate');
          setNotice(
            res.status === 'noGpsProvider'
              ? 'This phone offers no GPS provider to apps, so satellite readings are not possible.'
              : res.status === 'failed'
                ? 'Android could not start the GPS session.'
                : 'Precise location permission is needed to read satellites.',
          );
        }
        return;
      }
      current = { ...current, startedAt: res.startedAtMs };
      startedRef.current = res.startedAtMs;
      if (!mounted.current) {
        stopListening();
        return;
      }
      setSession(current);
      setEndedAt(null);
      setNow(d.now());
      setRunning(true);
    } finally {
      if (mounted.current) setStarting(false);
    }
  }, [applyService, starting, stopListening]);

  // Permission taken away while a session runs: stop and say so.
  useEffect(() => {
    if (running && service && !service.fineGranted) stop('Location permission was removed, so the session stopped.');
  }, [running, service, stop]);

  /** Saves the current/last session as one history record. Explicit user action only. */
  const saveResult = useCallback((): 'added' | 'rejected' | 'noData' => {
    if (!session || (session.statusEvents === 0 && !session.location)) return 'noData';
    const at = depsRef.current.now();
    const snap = buildGpsSnapshot(session, at, endedAt ?? at);
    if (!snap) return 'noData';
    return useGpsStore.getState().addSnapshot(snap).added ? 'added' : 'rejected';
  }, [session, endedAt]);

  const summary = session?.satellites ? summarizeSatellites(session.satellites) : null;
  const sessionMs = session ? Math.max(0, (running ? now : (endedAt ?? now)) - session.startedAt) : 0;

  return { service, serviceRead, permission, running, starting, session, summary, sessionMs, now, notice, start, stop, refresh, saveResult, openSettings: () => depsRef.current.openSettings() };
}

/** One read of location-services state for the Dashboard card. No listener, no timer, no permission request. */
export function useLocationServices(focused: boolean, getStatus: () => Promise<GnssServiceStatus | null> = getGnssStatus) {
  const [status, setStatus] = useState<GnssServiceStatus | null>(null);
  const [read, setRead] = useState(false);
  useEffect(() => {
    if (!focused) return;
    let cancelled = false;
    const load = () =>
      getStatus()
        .then(s => {
          if (!cancelled) {
            setStatus(s);
            setRead(true);
          }
        })
        .catch(() => {});
    load().catch(() => {});
    const sub = AppState.addEventListener('change', st => {
      if (st === 'active') load().catch(() => {});
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [focused, getStatus]);
  return { status, read };
}
