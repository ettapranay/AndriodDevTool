import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, PermissionsAndroid } from 'react-native';
import {
  BondedState,
  BtCheck,
  btChecks,
  NO_SCAN,
  newScan,
  PermState,
  permState,
  reduceBluetoothEvent,
  ScanFacts,
  ScanSession,
  SCAN_END_TEXT,
  SCAN_MAX_MS,
  scanErrorText,
} from '../core/bluetooth';
import { buildBluetoothSnapshot } from '../core/bluetoothHistory';
import {
  BluetoothEvent,
  BluetoothStatus,
  getBluetoothStatus,
  getBondedDevices,
  onBluetoothEvent,
  ScanStartResult,
  startBluetoothScan,
  stopBluetoothScan,
} from '../native/bluetoothInfo';
import { useBluetoothStore } from '../store/bluetoothStore';

export type PermissionOutcome = 'granted' | 'denied' | 'blocked';
export type PermissionKind = 'connect' | 'scan';

/** Everything the hook touches outside itself. Defaults to the real thing; tests pass fakes. */
export type BluetoothDeps = {
  getStatus: () => Promise<BluetoothStatus | null>;
  getBonded: () => ReturnType<typeof getBondedDevices>;
  startScan: (scanId: number, maxMs: number) => Promise<ScanStartResult>;
  stopScan: () => void;
  onEvent: (cb: (e: BluetoothEvent) => void) => { remove: () => void };
  /** Shows Android's permission dialog. Called only after the user tapped a button and read the explanation. */
  requestPermission: (kind: PermissionKind, sdk: number) => Promise<PermissionOutcome>;
  openSettings: () => void;
  now: () => number;
};

const outcomeOf = (r: string | undefined): PermissionOutcome =>
  r === PermissionsAndroid.RESULTS.GRANTED ? 'granted' : r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'blocked' : 'denied';

export const realBluetoothDeps: BluetoothDeps = {
  getStatus: getBluetoothStatus,
  getBonded: getBondedDevices,
  startScan: startBluetoothScan,
  stopScan: stopBluetoothScan,
  onEvent: onBluetoothEvent,
  requestPermission: async (kind, sdk) => {
    // Android 12+: one "Nearby devices" permission per feature, and only the one that feature needs.
    // Android 11 and older: paired devices need nothing at runtime; a scan needs location.
    const P = PermissionsAndroid.PERMISSIONS;
    const perm = sdk >= 31 ? (kind === 'connect' ? P.BLUETOOTH_CONNECT : P.BLUETOOTH_SCAN) : kind === 'scan' ? P.ACCESS_FINE_LOCATION : null;
    if (!perm) return 'granted';
    return outcomeOf(await PermissionsAndroid.request(perm));
  },
  openSettings: () => {
    Linking.openSettings().catch(() => {});
  },
  now: () => Date.now(),
};

const BLOCK_NOTICE: Record<string, string> = {
  bluetoothOff: 'Bluetooth is off. Switch it on in Android settings; this app never does it for you.',
  locationOff: 'Android 11 and older return no scan results while location services are off. Switch them on in Android settings; this app never does.',
  unsupported: 'This phone reports no Bluetooth Low Energy scanner, so it cannot scan.',
  failed: 'Android could not start the scan.',
  permissionRequired: 'The permission needed for scanning was not given.',
};

/**
 * Bluetooth analyzer state.
 *
 * - Opening the screen makes one read of hardware, adapter and permission state. Nothing is scanned, listed or requested.
 * - Paired devices are read only by showBonded(); a scan runs only between startScan() and stopScan(); both are called
 *   only from buttons. Permissions are asked only inside those two actions, and only the one that action needs.
 * - A scan is stopped by Stop, the time limit, leaving the screen, leaving the foreground, losing the permission, Bluetooth
 *   turning off and unmounting. Scan results and paired-device names are held in memory only: nothing is saved but the
 *   diagnostic summary, and only when the user taps Save.
 */
export function useBluetoothDiagnostics(focused = true, deps: BluetoothDeps = realBluetoothDeps) {
  const [status, setStatus] = useState<BluetoothStatus | null>(null);
  const [statusRead, setStatusRead] = useState(false);
  const [connectRefusal, setConnectRefusal] = useState<PermState>('unknown');
  const [scanRefusal, setScanRefusal] = useState<PermState>('unknown');
  const [ranAt, setRanAt] = useState<number | null>(null);
  const [bonded, setBonded] = useState<BondedState>({ kind: 'notRequested' });
  const [scan, setScan] = useState<ScanSession | null>(null);
  const [scanning, setScanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [scanBlock, setScanBlock] = useState<ScanFacts['blockedBy']>(null);
  const [scanRequested, setScanRequested] = useState(false);
  const [scanEndedAt, setScanEndedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => deps.now());
  const [notice, setNotice] = useState<string | null>(null);

  const depsRef = useRef(deps);
  depsRef.current = deps;
  const mounted = useRef(true);
  const sub = useRef<{ remove: () => void } | null>(null);
  const scanningRef = useRef(false);
  const idRef = useRef(0);
  const startedRef = useRef(0);

  const applyStatus = useCallback((st: BluetoothStatus | null) => {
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

  // One read when the screen is in front, and again when the app comes back. Leaving the foreground stops the scan.
  useEffect(() => {
    if (!focused) return;
    refresh().catch(() => {});
    const s = AppState.addEventListener('change', st => {
      if (st === 'active') refresh().catch(() => {});
      else stopScan('The scan was stopped because the app left the foreground.');
    });
    return () => s.remove();
  }, [focused, refresh, stopScan]);

  // Losing focus stops the scan and releases its callback.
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
      if (n - startedRef.current >= SCAN_MAX_MS) stopScan(SCAN_END_TEXT.timeLimit);
    }, 1000);
    return () => clearInterval(t);
  }, [scanning, stopScan]);

  const connect = permState(status?.connectGranted, connectRefusal);
  const scanPerm = permState(status?.scanGranted, scanRefusal);

  /** Asks Android for one permission. Returns true only if it is now granted. */
  const ask = useCallback(
    async (kind: PermissionKind, sdk: number): Promise<boolean> => {
      const d = depsRef.current;
      const outcome = await d.requestPermission(kind, sdk);
      if (!mounted.current) return false;
      (kind === 'connect' ? setConnectRefusal : setScanRefusal)(outcome === 'granted' ? 'unknown' : outcome);
      const st = await d.getStatus();
      applyStatus(st);
      return outcome === 'granted';
    },
    [applyStatus],
  );

  /** Run diagnostic: one fresh read, no permission request, no scan. */
  const runDiagnostic = useCallback(async () => {
    setNotice(null);
    const st = await depsRef.current.getStatus();
    applyStatus(st);
    if (mounted.current) setRanAt(depsRef.current.now());
  }, [applyStatus]);

  /** Show paired devices. Only from the button. */
  const showBonded = useCallback(async () => {
    setNotice(null);
    const d = depsRef.current;
    setBonded({ kind: 'loading' });
    let st = await d.getStatus();
    applyStatus(st);
    if (!st || !st.adapterPresent) {
      setBonded({ kind: 'unavailable' });
      return;
    }
    if (st.state !== 'on') {
      setBonded({ kind: 'bluetoothOff' });
      return;
    }
    if (!st.connectGranted) {
      if (!(await ask('connect', st.sdk))) {
        if (mounted.current) setBonded({ kind: 'permissionRequired' });
        return;
      }
    }
    const res = await d.getBonded();
    if (!mounted.current) return;
    setBonded(res.status === 'ok' ? { kind: 'ok', devices: res.devices, connectionChecked: res.connectionChecked } : { kind: res.status });
  }, [applyStatus, ask]);

  const hideBonded = useCallback(() => setBonded({ kind: 'notRequested' }), []);

  /** Start scan. Only from the button. */
  const startScan = useCallback(async () => {
    if (scanningRef.current || starting) return;
    setNotice(null);
    setStarting(true);
    setScanRequested(true);
    setScanBlock(null);
    try {
      const d = depsRef.current;
      let st = await d.getStatus();
      applyStatus(st);
      if (!st || !st.adapterPresent || !st.featureBle) {
        setScanBlock('unsupported');
        setNotice(BLOCK_NOTICE.unsupported);
        return;
      }
      if (st.state !== 'on') {
        setScanBlock('bluetoothOff');
        setNotice(BLOCK_NOTICE.bluetoothOff);
        return;
      }
      if (!st.scanGranted) {
        const ok = await ask('scan', st.sdk);
        if (!mounted.current) return;
        st = await d.getStatus();
        applyStatus(st);
        if (!ok || !st?.scanGranted) {
          setScanBlock('permissionRequired');
          setNotice(BLOCK_NOTICE.permissionRequired);
          return;
        }
      }
      const id = ++idRef.current;
      let current: ScanSession = newScan(id, d.now());
      // Listen before starting so the first results cannot be missed.
      sub.current?.remove();
      sub.current = d.onEvent(e => {
        if (!scanningRef.current || !mounted.current) return;
        current = reduceBluetoothEvent(current, e, d.now());
        setScan(current);
        if (e.type === 'error') stopScan(scanErrorText(e.code));
        else if (e.type === 'ended') stopScan(SCAN_END_TEXT[e.reason]);
      });
      scanningRef.current = true;
      const res = await d.startScan(id, SCAN_MAX_MS);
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
      if (!mounted.current) {
        stopListening();
        return;
      }
      setScan(current);
      setScanEndedAt(null);
      setNow(d.now());
      setScanning(true);
    } finally {
      if (mounted.current) setStarting(false);
    }
  }, [applyStatus, ask, starting, stopListening, stopScan]);

  // Permission taken away, or Bluetooth switched off, while a scan runs: stop and say so.
  useEffect(() => {
    if (scanning && status && !status.scanGranted) stopScan(SCAN_END_TEXT.permissionLost);
    else if (scanning && status && status.state !== 'on') stopScan(SCAN_END_TEXT.bluetoothOff);
  }, [scanning, status, stopScan]);

  const scanMs = scan ? Math.max(0, (scanning ? now : (scanEndedAt ?? now)) - scan.startedAt) : 0;
  const scanFacts: ScanFacts = {
    requested: scanRequested,
    blockedBy: scanBlock ?? (scanPerm === 'denied' || scanPerm === 'blocked' ? scanPerm : null),
    started: scan !== null,
    runMs: scanMs,
    devices: scan?.devices.length ?? 0,
    errorCode: scan?.errorCode ?? null,
  };
  // A scan that was never requested must not report a block from an old refusal.
  const facts = scanRequested ? scanFacts : NO_SCAN;
  const checks: BtCheck[] = btChecks({ status, ran: ranAt !== null, connect, scanPerm, bonded, scan: facts });

  /** Saves the current diagnostic as one history record (capability and check results only). Explicit user action only. */
  const saveResult = (): 'added' | 'unchanged' | 'rejected' | 'noData' => {
    if (ranAt === null) return 'noData';
    const snap = buildBluetoothSnapshot(status, checks, depsRef.current.now());
    if (!snap) return 'noData';
    const r = useBluetoothStore.getState().addSnapshot(snap);
    return r.added ? 'added' : r.reason === 'unchanged' ? 'unchanged' : 'rejected';
  };

  return {
    status,
    statusRead,
    connect,
    scanPerm,
    ran: ranAt !== null,
    bonded,
    scan,
    scanning,
    starting,
    scanMs,
    scanFacts: facts,
    checks,
    now,
    notice,
    refresh,
    runDiagnostic,
    showBonded,
    hideBonded,
    startScan,
    stopScan,
    saveResult,
    openSettings: () => depsRef.current.openSettings(),
  };
}

/** One read of Bluetooth state for the Dashboard card. No listener, no timer, no permission request, no scan. */
export function useBluetoothStatus(focused: boolean, getStatus: () => Promise<BluetoothStatus | null> = getBluetoothStatus) {
  const [status, setStatus] = useState<BluetoothStatus | null>(null);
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
