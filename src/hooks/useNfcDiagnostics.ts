import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
  newNfcSession,
  NFC_END_TEXT,
  NFC_SCAN_MAX_MS,
  nfcChecks,
  NfcCheck,
  NfcScanFacts,
  NfcSession,
  NO_NFC_SCAN,
  reduceNfcEvent,
} from '../core/nfc';
import { buildNfcSnapshot } from '../core/nfcHistory';
import { getNfcStatus, NfcEvent, NfcScanStartResult, NfcStatus, onNfcEvent, openNfcSettings, startNfcScan, stopNfcScan } from '../native/nfcInfo';
import { useNfcStore } from '../store/nfcStore';

/** Everything the hook touches outside itself. Defaults to the real thing; tests pass fakes. */
export type NfcDeps = {
  getStatus: () => Promise<NfcStatus | null>;
  startScan: (scanId: number, maxMs: number) => Promise<NfcScanStartResult>;
  stopScan: () => void;
  onEvent: (cb: (e: NfcEvent) => void) => { remove: () => void };
  openSettings: () => Promise<'opened' | 'unavailable'>;
  now: () => number;
};

export const realNfcDeps: NfcDeps = {
  getStatus: getNfcStatus,
  startScan: startNfcScan,
  stopScan: stopNfcScan,
  onEvent: onNfcEvent,
  openSettings: openNfcSettings,
  now: () => Date.now(),
};

const BLOCK_NOTICE: Record<string, string> = {
  unsupported: 'This phone does not report NFC hardware, so it cannot scan for tags. That is unsupported hardware, not a switched-off setting.',
  nfcDisabled: 'NFC is switched off. Switch it on in Android settings; this app never does it for you.',
  noActivity: 'The app has no foreground screen, which reader mode needs. Try again with the app open.',
  failed: 'Android could not start reader mode.',
};
export const MANUAL_NFC_STEPS = 'Open Android Settings, then Connected devices (or Connection and sharing, or search for "NFC"), and switch NFC on.';

/**
 * NFC analyzer state.
 *
 * - Opening the screen makes one read of hardware, adapter and enabled state. Nothing is scanned or requested.
 * - Reader mode runs only between startScan() and stopScan(), both reached only from buttons. NFC needs no runtime permission.
 * - A scan ends on Stop, the time limit, leaving the screen, leaving the foreground, NFC switching off, the screen closing and
 *   unmounting. Only one session exists; events from an older session are ignored (stale-callback guard).
 * - Detected tags are held in memory only. Nothing is saved unless the user taps Save, and then only the check results.
 */
export function useNfcDiagnostics(focused = true, deps: NfcDeps = realNfcDeps) {
  const [status, setStatus] = useState<NfcStatus | null>(null);
  const [statusRead, setStatusRead] = useState(false);
  const [ranAt, setRanAt] = useState<number | null>(null);
  const [scan, setScan] = useState<NfcSession | null>(null);
  const [scanning, setScanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [scanBlock, setScanBlock] = useState<NfcScanFacts['blockedBy']>(null);
  const [scanRequested, setScanRequested] = useState(false);
  const [scanEndedAt, setScanEndedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => deps.now());
  const [notice, setNotice] = useState<string | null>(null);

  const depsRef = useRef(deps);
  depsRef.current = deps;
  const mounted = useRef(true);
  const sub = useRef<{ remove: () => void } | null>(null);
  const scanningRef = useRef(false);
  const startingRef = useRef(false);
  const idRef = useRef(0);
  const startedRef = useRef(0);

  const applyStatus = useCallback((st: NfcStatus | null) => {
    if (!mounted.current) return;
    setStatus(st);
    setStatusRead(true);
  }, []);

  const refresh = useCallback(async () => {
    applyStatus(await depsRef.current.getStatus());
  }, [applyStatus]);

  const stopListening = useCallback(() => {
    sub.current?.remove();
    sub.current = null;
    depsRef.current.stopScan();
  }, []);

  const stopScan = useCallback(
    (why?: string) => {
      if (!scanningRef.current) return;
      scanningRef.current = false;
      stopListening();
      if (!mounted.current) return;
      setScanning(false);
      setScanEndedAt(depsRef.current.now());
      if (why) setNotice(why);
    },
    [stopListening],
  );

  // One read when the screen is in front, and again when the app comes back (for example from NFC settings).
  useEffect(() => {
    if (!focused) return;
    refresh().catch(() => {});
    const s = AppState.addEventListener('change', st => {
      if (st === 'active') refresh().catch(() => {});
      else stopScan(NFC_END_TEXT.background);
    });
    return () => s.remove();
  }, [focused, refresh, stopScan]);

  useEffect(() => {
    if (!focused) stopScan('The scan was stopped because you left the screen.');
  }, [focused, stopScan]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      scanningRef.current = false;
      stopListening();
    };
  }, [stopListening]);

  // The only timer: a 1 second clock while a scan runs, for its length and the time limit.
  useEffect(() => {
    if (!scanning) return;
    const t = setInterval(() => {
      const n = depsRef.current.now();
      setNow(n);
      if (n - startedRef.current >= NFC_SCAN_MAX_MS) stopScan(NFC_END_TEXT.timeLimit);
    }, 1000);
    return () => clearInterval(t);
  }, [scanning, stopScan]);

  const runDiagnostic = useCallback(async () => {
    setNotice(null);
    applyStatus(await depsRef.current.getStatus());
    if (mounted.current) setRanAt(depsRef.current.now());
  }, [applyStatus]);

  /** Start NFC scan. Only from the button. */
  const startScan = useCallback(async () => {
    if (scanningRef.current || startingRef.current) return;
    startingRef.current = true;
    setNotice(null);
    setStarting(true);
    setScanRequested(true);
    setScanBlock(null);
    try {
      const d = depsRef.current;
      const st = await d.getStatus();
      applyStatus(st);
      if (!st || !st.featureNfc || !st.adapterPresent) {
        setScanBlock('unsupported');
        setNotice(BLOCK_NOTICE.unsupported);
        return;
      }
      if (st.state !== 'on') {
        setScanBlock('nfcDisabled');
        setNotice(BLOCK_NOTICE.nfcDisabled);
        return;
      }
      const id = ++idRef.current;
      let current: NfcSession = newNfcSession(id, d.now());
      // Listen before starting so a tag held ready on the phone cannot be missed.
      sub.current?.remove();
      sub.current = d.onEvent(e => {
        if (!scanningRef.current || !mounted.current) return;
        const next = reduceNfcEvent(current, e, d.now());
        if (next === current) return; // another session's event: ignored
        current = next;
        setScan(current);
        if (e.type === 'ended') stopScan(NFC_END_TEXT[e.reason]);
      });
      scanningRef.current = true;
      const res = await d.startScan(id, NFC_SCAN_MAX_MS);
      if (res.status !== 'started') {
        scanningRef.current = false;
        stopListening();
        if (mounted.current) {
          setScanBlock(res.status);
          setNotice(BLOCK_NOTICE[res.status] ?? BLOCK_NOTICE.failed);
        }
        return;
      }
      current = { ...current, startedAt: res.startedAtMs };
      startedRef.current = res.startedAtMs;
      if (!mounted.current || !scanningRef.current) {
        // stopped or unmounted while Android was starting reader mode
        stopListening();
        return;
      }
      setScan(current);
      setScanEndedAt(null);
      setNow(d.now());
      setScanning(true);
    } finally {
      startingRef.current = false;
      if (mounted.current) setStarting(false);
    }
  }, [applyStatus, stopListening, stopScan]);

  // NFC switched off while a scan runs: stop and say so.
  useEffect(() => {
    if (scanning && status && status.state !== 'on') stopScan(NFC_END_TEXT.nfcDisabled);
  }, [scanning, status, stopScan]);

  /** Opens Android's NFC settings screen. The user changes the setting; the app never does. */
  const openSettings = useCallback(async () => {
    const r = await depsRef.current.openSettings();
    if (mounted.current) setNotice(r === 'opened' ? 'Switch NFC on there, then come back and tap Refresh.' : `Android could not open the NFC settings screen. ${MANUAL_NFC_STEPS}`);
  }, []);

  const scanMs = scan ? Math.max(0, (scanning ? now : (scanEndedAt ?? now)) - scan.startedAt) : 0;
  const latest = scan?.detections[0] ?? null;
  const facts: NfcScanFacts = scanRequested
    ? { requested: true, blockedBy: scanBlock, started: scan !== null, runMs: scanMs, detections: scan?.detectionCount ?? 0, latest, readError: scan?.readError ?? false }
    : NO_NFC_SCAN;
  const checks: NfcCheck[] = nfcChecks({ status, ran: ranAt !== null, scan: facts });

  /** Saves the current diagnostic as one history record (capability and check results only). Explicit user action only. */
  const saveResult = (): 'added' | 'unchanged' | 'rejected' | 'noData' => {
    if (ranAt === null) return 'noData';
    const snap = buildNfcSnapshot(status, checks, depsRef.current.now());
    if (!snap) return 'noData';
    const r = useNfcStore.getState().addSnapshot(snap);
    return r.added ? 'added' : r.reason === 'unchanged' ? 'unchanged' : 'rejected';
  };

  return { status, statusRead, ran: ranAt !== null, scan, scanning, starting, scanMs, scanFacts: facts, checks, now, notice, refresh, runDiagnostic, startScan, stopScan, openSettings, saveResult };
}

/** One read of NFC state for the Dashboard card. No listener, no timer, no scan. */
export function useNfcStatus(focused: boolean, getStatus: () => Promise<NfcStatus | null> = getNfcStatus) {
  const [status, setStatus] = useState<NfcStatus | null>(null);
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
