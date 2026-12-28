import { useCallback, useEffect, useState } from 'react';
import { AppState, PermissionsAndroid, Permission } from 'react-native';
import { getNetworkInfo, getWifiIdentity, NetworkInfo, WifiIdentity } from '../native/networkInfo';

export type NetworkMonitor = {
  info: NetworkInfo | null;
  error: string | null;
};

/** Polls the connection while `enabled` and the app is in the foreground (cheap system calls). */
export function useNetworkMonitor(intervalMs = 2000, enabled = true): NetworkMonitor {
  const [state, setState] = useState<NetworkMonitor>({ info: null, error: null });

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;

    const tick = () =>
      getNetworkInfo()
        .then(info => !cancelled && setState({ info, error: null }))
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

export type RevealState =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'shown'; ssid: string | null; bssid: string | null }
  | { kind: 'permissionDenied' }
  | { kind: 'locationOff' }
  | { kind: 'unavailable' };

/**
 * Reveals the Wi-Fi name / access-point address on demand. The values live only in component
 * state: they are never stored, and `hide()` (also called when the tab loses focus) clears them.
 */
export function useWifiIdentityReveal(active: boolean) {
  const [state, setState] = useState<RevealState>({ kind: 'hidden' });

  useEffect(() => {
    if (!active) setState({ kind: 'hidden' });
  }, [active]);

  const apply = (id: WifiIdentity) => {
    if (id.status === 'ok') setState({ kind: 'shown', ssid: id.ssid, bssid: id.bssid });
    else if (id.status === 'locationOff') setState({ kind: 'locationOff' });
    else setState({ kind: 'unavailable' });
  };

  const reveal = useCallback(async () => {
    setState({ kind: 'loading' });
    try {
      let id = await getWifiIdentity();
      if (id.status === 'permissionRequired') {
        // Android 12+ requires precise and approximate location to be requested together.
        const precise = id.permission as Permission;
        const result = await PermissionsAndroid.requestMultiple([
          precise,
          PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
        ]);
        if (result[precise] !== PermissionsAndroid.RESULTS.GRANTED) {
          setState({ kind: 'permissionDenied' });
          return;
        }
        id = await getWifiIdentity();
      }
      apply(id);
    } catch {
      setState({ kind: 'unavailable' });
    }
  }, []);

  const hide = useCallback(() => setState({ kind: 'hidden' }), []);

  return { state, reveal, hide };
}
