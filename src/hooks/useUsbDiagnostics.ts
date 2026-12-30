import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { cleanDevices, usbChecks, UsbCheck } from '../core/usb';
import { buildUsbSnapshot } from '../core/usbHistory';
import type { UsbDeviceInfo } from '../native/usbInfo';
import {
  getUsbDevices,
  getUsbStatus,
  onUsbEvent,
  requestUsbPermission,
  startUsbMonitoring,
  stopUsbMonitoring,
  UsbDevicesResult,
  UsbEvent,
  UsbMonitorResult,
  UsbPermissionResult,
  UsbStatus,
} from '../native/usbInfo';
import { useUsbStore } from '../store/usbStore';

/** Everything the hook touches outside itself. Defaults to the real thing; tests pass fakes. */
export type UsbDeps = {
  getStatus: () => Promise<UsbStatus | null>;
  getDevices: () => Promise<UsbDevicesResult>;
  startMonitoring: (sessionId: number) => Promise<UsbMonitorResult>;
  stopMonitoring: () => void;
  onEvent: (cb: (e: UsbEvent) => void) => { remove: () => void };
  requestPermission: (deviceKey: number) => Promise<UsbPermissionResult>;
  now: () => number;
};

export const realUsbDeps: UsbDeps = {
  getStatus: getUsbStatus,
  getDevices: getUsbDevices,
  startMonitoring: startUsbMonitoring,
  stopMonitoring: stopUsbMonitoring,
  onEvent: onUsbEvent,
  requestPermission: requestUsbPermission,
  now: () => Date.now(),
};

export const ACCESS_NOTICE: Record<string, string> = {
  granted: 'Android granted this app access to the device. The app has not opened it or sent anything to it.',
  denied: 'Access was refused. That is your choice, not a hardware failure, and nothing else changes.',
  deviceGone: 'The device was disconnected before access could be decided.',
  busy: 'Another access request is already waiting. Answer Android\'s dialog first.',
  unsupported: 'This phone does not offer USB host support, so there is nothing to ask access for.',
  failed: 'Android could not show the access request.',
};

/**
 * USB analyzer state.
 *
 * - While the screen is in front and the app is active, one attach/detach listener runs (Android broadcasts, no polling).
 *   It stops on blur, background and unmount. The device list is re-read only when an event arrives, when the app returns
 *   to the foreground, and on Refresh. Devices are only listed; none is ever opened.
 * - Access is asked only by checkAccess(key), reached only from a button for one chosen device. One request at a time.
 * - Events from an older monitoring session, and list results older than the latest request, are ignored (stale-callback guards).
 * - Nothing is saved unless the user taps Save, and then only counts, categories and check results.
 */
export function useUsbDiagnostics(focused = true, deps: UsbDeps = realUsbDeps) {
  const [status, setStatus] = useState<UsbStatus | null>(null);
  const [statusRead, setStatusRead] = useState(false);
  const [devices, setDevices] = useState<UsbDeviceInfo[] | null>(null);
  const [selectedKey, setSelectedKey] = useState<number | null>(null);
  const [monitoring, setMonitoring] = useState(false);
  const [ranAt, setRanAt] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingKey, setPendingKey] = useState<number | null>(null);
  const [goneWhileSelected, setGoneWhileSelected] = useState(false);

  const depsRef = useRef(deps);
  depsRef.current = deps;
  const mounted = useRef(true);
  const sessionRef = useRef(0);
  const sessionCounter = useRef(0);
  const reqRef = useRef(0);
  const selectedRef = useRef<number | null>(null);
  selectedRef.current = selectedKey;
  const pendingRef = useRef<number | null>(null);
  const devicesRef = useRef<UsbDeviceInfo[] | null>(null);

  const applyDevices = useCallback((list: UsbDeviceInfo[] | null) => {
    devicesRef.current = list;
    setDevices(list);
    const sel = selectedRef.current;
    if (sel !== null && list && !list.some(d => d.key === sel)) {
      setSelectedKey(null);
      setGoneWhileSelected(true);
      setNotice('The device you selected was disconnected.');
    }
  }, []);

  /** Re-reads the device list. A result older than the newest request is dropped. */
  const refreshDevices = useCallback(async () => {
    const req = ++reqRef.current;
    const r = await depsRef.current.getDevices();
    if (!mounted.current || req !== reqRef.current) return;
    applyDevices(r.status === 'ok' ? cleanDevices(r.devices) : null);
  }, [applyDevices]);

  const refresh = useCallback(async () => {
    const req = ++reqRef.current;
    const [st, dv] = await Promise.all([depsRef.current.getStatus(), depsRef.current.getDevices()]);
    if (!mounted.current || req !== reqRef.current) return;
    setStatus(st);
    setStatusRead(true);
    applyDevices(dv.status === 'ok' ? cleanDevices(dv.devices) : null);
  }, [applyDevices]);

  const stopListening = useCallback(() => {
    sessionRef.current = 0;
    subRef.current?.remove();
    subRef.current = null;
    depsRef.current.stopMonitoring();
    if (mounted.current) setMonitoring(false);
  }, []);
  const subRef = useRef<{ remove: () => void } | null>(null);

  const startListening = useCallback(async () => {
    if (sessionRef.current !== 0) return;
    const d = depsRef.current;
    const sid = ++sessionCounter.current;
    sessionRef.current = sid;
    const sub = d.onEvent(e => {
      if (e.sessionId !== sessionRef.current || !mounted.current) return; // another session's event: ignored
      if (e.kind === 'detached' && e.deviceKey !== null && e.deviceKey === selectedRef.current) {
        setGoneWhileSelected(true);
        setSelectedKey(null);
        setNotice('The device you selected was disconnected.');
      }
      refreshDevices().catch(() => {});
      d.getStatus().then(st => { if (mounted.current && sessionRef.current === sid) setStatus(st); }).catch(() => {});
    });
    subRef.current = sub;
    const res = await d.startMonitoring(sid);
    if (sessionRef.current !== sid) {
      // stopped while Android was registering the receiver
      sub.remove();
      d.stopMonitoring();
      return;
    }
    if (res.status !== 'started') {
      sub.remove();
      subRef.current = null;
      sessionRef.current = 0;
      return;
    }
    if (mounted.current) setMonitoring(true);
  }, [refreshDevices]);

  // Foreground only: listen while focused and active; stop on blur and background; read again when coming back.
  useEffect(() => {
    if (!focused) return;
    const begin = () => {
      refresh().catch(() => {});
      startListening().catch(() => {});
    };
    begin();
    const s = AppState.addEventListener('change', st => {
      if (st === 'active') begin();
      else stopListening();
    });
    return () => {
      s.remove();
      stopListening();
    };
  }, [focused, refresh, startListening, stopListening]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      subRef.current?.remove();
      subRef.current = null;
      sessionRef.current = 0;
      depsRef.current.stopMonitoring();
    };
  }, []);

  const select = useCallback((key: number | null) => {
    setSelectedKey(key);
    setGoneWhileSelected(false);
    setNotice(null);
  }, []);

  /** Asks Android for access to ONE chosen device. Only from a button; one request at a time. */
  const checkAccess = useCallback(
    async (key: number) => {
      if (pendingRef.current !== null) return;
      if (!devicesRef.current?.some(d => d.key === key)) {
        setNotice(ACCESS_NOTICE.deviceGone);
        return;
      }
      pendingRef.current = key;
      setPendingKey(key);
      setNotice(null);
      try {
        const r = await depsRef.current.requestPermission(key);
        if (!mounted.current) return;
        if (r.status === 'deviceGone') {
          setGoneWhileSelected(true);
          if (selectedRef.current === key) {
            selectedRef.current = null; // so the refresh below does not replace this notice
            setSelectedKey(null);
          }
        }
        setNotice(ACCESS_NOTICE[r.status] ?? ACCESS_NOTICE.failed);
        await refreshDevices();
      } finally {
        pendingRef.current = null;
        if (mounted.current) setPendingKey(null);
      }
    },
    [refreshDevices],
  );

  const runDiagnostic = useCallback(async () => {
    setNotice(null);
    await refresh();
    if (mounted.current) setRanAt(depsRef.current.now());
  }, [refresh]);

  const checks: UsbCheck[] = usbChecks({ status, devices, ran: ranAt !== null });

  /** Saves the current diagnostic as one history record (counts, categories and check results only). Explicit user action only. */
  const saveResult = (): 'added' | 'unchanged' | 'rejected' | 'noData' => {
    if (ranAt === null) return 'noData';
    const snap = buildUsbSnapshot(status, devices, checks, depsRef.current.now());
    if (!snap) return 'noData';
    const r = useUsbStore.getState().addSnapshot(snap);
    return r.added ? 'added' : r.reason === 'unchanged' ? 'unchanged' : 'rejected';
  };

  return { status, statusRead, devices, selectedKey, select, monitoring, notice, pendingKey, goneWhileSelected, ran: ranAt !== null, checks, refresh, runDiagnostic, checkAccess, saveResult };
}

/** One read of USB state for the Dashboard card. No listener, no timer, no permission request. */
export function useUsbStatus(focused: boolean, getStatus: () => Promise<UsbStatus | null> = getUsbStatus) {
  const [status, setStatus] = useState<UsbStatus | null>(null);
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
