import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { buildObservation, ChargingObservation } from '../core/charging';
import { advance, ChargingSession, needsSave } from '../core/chargingSession';
import { BatteryInfo, getBatteryInfo } from '../native/batteryInfo';
import { useChargingStore } from '../store/chargingStore';
import { useSettingsStore } from '../store/settingsStore';

/** What a reading needs. Defaults to the app's real native wrapper; tests pass fakes. */
export type ChargingDeps = { getBatteryInfo: () => Promise<BatteryInfo>; now: () => number };
export const realChargingDeps: ChargingDeps = { getBatteryInfo, now: () => Date.now() };

/**
 * The session being followed right now. It lives in memory so it survives leaving and re-opening the screen
 * (no duplicate sessions). When monitoring is on, a throttled copy is also saved so a restart can close it honestly.
 */
let working: ChargingSession | null = null;
/** The copy last given to the store. */
let saved: ChargingSession | null = null;

/** For tests: forget the in-memory session, as after a restart. */
export function resetChargingTracker() {
  working = null;
  saved = null;
}

/**
 * Switches automatic monitoring on or off. Switching off ends a running session at its last real reading and keeps it
 * as an incomplete session. Nothing is recorded in the background either way.
 */
export function setChargingMonitoring(on: boolean) {
  const store = useChargingStore.getState();
  if (on) {
    store.setMonitoring(true);
    if (working) {
      store.setActive(working);
      saved = working;
    }
    return;
  }
  if (store.monitoring && working) store.setActive(working);
  store.setMonitoring(false);
  working = null;
  saved = null;
}

export type ChargingTracker = {
  /** Latest reading, or null before the first one. */
  info: BatteryInfo | null;
  obs: ChargingObservation | null;
  /** The session in progress (null when not charging). */
  active: ChargingSession | null;
  /** The phone gave no usable percentage and state. */
  unavailable: boolean;
  error: string | null;
};

/**
 * Reads the battery and follows charging sessions.
 *
 * - It polls only while `focused` AND the app is in the foreground, and the interval is stopped the moment either is false.
 * - It uses the app's existing battery reader. There is no background service, receiver, or new permission.
 * - Sessions are SAVED to the history only when the user has turned automatic monitoring on. With it off, the screen still
 *   shows the live reading and the session in progress (in memory), but nothing is written.
 * - Finished sessions are added once (the engine closes each one exactly once).
 */
export function useChargingTracker(focused = true, deps: ChargingDeps = realChargingDeps): ChargingTracker {
  const refreshMs = useSettingsStore(s => s.refreshMs);
  const intervalMs = Math.max(2000, refreshMs);
  const [state, setState] = useState<ChargingTracker>(() => ({ info: null, obs: null, active: working, unavailable: false, error: null }));
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const depsRef = useRef(deps);
  depsRef.current = deps;

  useEffect(() => {
    const sub = AppState.addEventListener('change', s => setAppActive(s === 'active'));
    return () => sub.remove();
  }, []);

  const running = focused && appActive;
  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    let inFlight = false;

    const tick = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const info = await depsRef.current.getBatteryInfo();
        if (cancelled) return;
        const obs = buildObservation(info, depsRef.current.now());
        if (!obs) return;
        const store = useChargingStore.getState();
        if (!working && store.monitoring && store.active) {
          working = store.active; // after a restart: carry on, or close it as incomplete if it is too old
          saved = store.active;
        }
        const res = advance(working, obs);
        working = res.active;
        if (store.monitoring) {
          if (res.finished.length) {
            store.addFinished(res.finished);
            store.setActive(res.active);
            saved = res.active;
          } else if (needsSave(saved, res.active)) {
            store.setActive(res.active);
            saved = res.active;
          }
        }
        setState({ info, obs, active: working, unavailable: obs.percent === null && obs.status === 'unknown', error: null });
      } catch (e) {
        if (!cancelled) setState(s => ({ ...s, error: String((e as Error)?.message ?? e) }));
      } finally {
        inFlight = false;
      }
    };

    tick();
    const timer = setInterval(tick, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [running, intervalMs]);

  return state;
}
