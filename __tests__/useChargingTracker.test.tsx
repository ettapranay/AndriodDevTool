import React from 'react';
import { AppState } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import type { BatteryInfo } from '../src/native/batteryInfo';

jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}));
jest.mock('../src/native/batteryInfo', () => ({ getBatteryInfo: jest.fn() }));

import { ChargingDeps, resetChargingTracker, setChargingMonitoring, useChargingTracker } from '../src/hooks/useChargingTracker';
import { useChargingStore } from '../src/store/chargingStore';
import { useSettingsStore } from '../src/store/settingsStore';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
const MIN = 60_000;

let clock = T0;
let current: Partial<BatteryInfo> = {};
const reading = (): BatteryInfo =>
  ({ percent: 50, status: 'charging', health: 'good', chargingSources: ['ac'], technology: 'Li-ion', voltageMv: 4000, temperatureC: 30, currentNowRaw: 1_000_000, ...current }) as unknown as BatteryInfo;
const getBatteryInfo = jest.fn(async () => reading());
const deps: ChargingDeps = { getBatteryInfo, now: () => clock };

let api!: ReturnType<typeof useChargingTracker>;
function Probe({ focused }: { focused: boolean }) {
  api = useChargingTracker(focused, deps);
  return null;
}
let tree: ReactTestRenderer | null = null;
const mount = async (focused = true) => {
  await act(async () => {
    tree = create(<Probe focused={focused} />);
  });
  await flush();
};
const setFocused = async (focused: boolean) => {
  await act(async () => {
    tree!.update(<Probe focused={focused} />);
  });
  await flush();
};
const flush = () =>
  act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  });
const advanceTime = async (ms: number) => {
  await act(async () => {
    clock += ms;
    jest.advanceTimersByTime(ms);
  });
  await flush();
};

const liveIntervals = new Set<unknown>();
const appStateListeners: ((s: string) => void)[] = [];
let removeCalls = 0;
const setAppState = async (state: 'active' | 'background') => {
  (AppState as { currentState: string }).currentState = state;
  await act(async () => {
    appStateListeners.slice().forEach(cb => cb(state));
  });
  await flush();
};

beforeEach(() => {
  jest.useFakeTimers();
  liveIntervals.clear();
  const realSet = globalThis.setInterval;
  const realClear = globalThis.clearInterval;
  jest.spyOn(globalThis, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => {
    const id = realSet(fn, ms);
    liveIntervals.add(id);
    return id;
  }) as never);
  jest.spyOn(globalThis, 'clearInterval').mockImplementation(((id: never) => {
    liveIntervals.delete(id);
    realClear(id);
  }) as never);
  clock = T0;
  current = {};
  tree = null;
  appStateListeners.length = 0;
  removeCalls = 0;
  getBatteryInfo.mockClear();
  getBatteryInfo.mockImplementation(async () => reading());
  (AppState as { currentState: string }).currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_t: string, cb: (s: string) => void) => {
    appStateListeners.push(cb);
    return {
      remove: () => {
        removeCalls += 1;
        appStateListeners.splice(appStateListeners.indexOf(cb), 1);
      },
    };
  }) as never);
  resetChargingTracker();
  useChargingStore.setState({ monitoring: false, sessions: [], active: null });
  useSettingsStore.setState({ refreshMs: 2000 } as never);
});

afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const store = () => useChargingStore.getState();

describe('charging tracker: reading and monitoring off', () => {
  it('reads once on mount and shows the live session, but saves nothing while monitoring is off', async () => {
    await mount();
    expect(getBatteryInfo).toHaveBeenCalledTimes(1);
    expect(api.obs).toMatchObject({ percent: 50, status: 'charging' });
    expect(api.active).not.toBeNull(); // the screen can still show a running session
    await advanceTime(2000);
    expect(api.active!.observations).toBe(2);
    expect(store().active).toBeNull();
    expect(store().sessions).toEqual([]);
  });

  it('polls at the refresh interval but never faster than 2 seconds', async () => {
    useSettingsStore.setState({ refreshMs: 1000 } as never);
    await mount();
    await advanceTime(1000);
    expect(getBatteryInfo).toHaveBeenCalledTimes(1);
    await advanceTime(1000);
    expect(getBatteryInfo).toHaveBeenCalledTimes(2);
  });

  it('reports unavailable when the phone gives no percentage and no state', async () => {
    current = { percent: null as never, status: 'unknown', chargingSources: [] };
    await mount();
    expect(api.unavailable).toBe(true);
    expect(api.active).toBeNull();
  });

  it('shows an error without crashing when the reading fails', async () => {
    getBatteryInfo.mockRejectedValueOnce(new Error('no battery'));
    await mount();
    expect(api.error).toBe('no battery');
    await advanceTime(2000);
    expect(api.error).toBeNull();
  });
});

describe('charging tracker: monitoring on', () => {
  beforeEach(() => store().setMonitoring(true));

  it('saves the running session, throttled, and the finished one once', async () => {
    await mount();
    expect(store().active).not.toBeNull();
    const id = store().active!.id;
    await advanceTime(2000);
    await advanceTime(2000);
    expect(store().active!.id).toBe(id); // same session, not a new one per reading
    current = { percent: 51 };
    await advanceTime(2000);
    expect(store().active!.endPercent).toBe(51);
    current = { status: 'discharging', chargingSources: [], percent: 51 };
    await advanceTime(2000);
    expect(store().active).toBeNull();
    expect(store().sessions).toHaveLength(1);
    expect(store().sessions[0]).toMatchObject({ id, endReason: 'unplugged', startPercent: 50, endPercent: 51 });
    await advanceTime(2000);
    await advanceTime(2000);
    expect(store().sessions).toHaveLength(1); // no duplicate
  });

  it('leaving and re-opening the screen continues the same session', async () => {
    await mount();
    const id = store().active!.id;
    await act(async () => tree!.unmount());
    tree = null;
    await advanceTime(60_000); // a minute away: well inside the gap limit
    await mount();
    expect(store().active!.id).toBe(id);
    expect(store().sessions).toEqual([]);
  });

  it('after a restart, a saved running session that is too old ends as incomplete at its last reading', async () => {
    await mount();
    const last = store().active!;
    await act(async () => tree!.unmount());
    tree = null;
    resetChargingTracker(); // the app was closed: memory is gone, storage remains
    await advanceTime(3 * 60 * MIN);
    await mount();
    const [old] = store().sessions;
    expect(old).toMatchObject({ id: last.id, endReason: 'gap', endedAt: last.lastAt });
    expect(store().active!.id).not.toBe(last.id); // the new charge is a new session
    expect(store().active!.startedAt).toBe(clock);
  });

  it('turning monitoring on mid-session saves the session that is already running', async () => {
    store().setMonitoring(false);
    await mount();
    expect(store().active).toBeNull();
    const id = api.active!.id;
    await act(async () => setChargingMonitoring(true));
    expect(store().active!.id).toBe(id);
  });

  it('turning monitoring off ends the running session as incomplete', async () => {
    await mount();
    await advanceTime(2000);
    await act(async () => setChargingMonitoring(false));
    expect(store().monitoring).toBe(false);
    expect(store().active).toBeNull();
    expect(store().sessions[0]).toMatchObject({ endReason: 'monitoringOff' });
    await advanceTime(2000);
    expect(store().sessions).toHaveLength(1);
  });
});

describe('charging tracker: lifecycle', () => {
  const polling = () => liveIntervals.size;

  it('stops when the screen loses focus and resumes without a second timer', async () => {
    await mount();
    expect(polling()).toBe(1);
    await setFocused(false);
    expect(polling()).toBe(0);
    const calls = getBatteryInfo.mock.calls.length;
    await advanceTime(30_000);
    expect(getBatteryInfo).toHaveBeenCalledTimes(calls);
    await setFocused(true);
    expect(polling()).toBe(1);
  });

  it('stops in the background and resumes when the app is active again', async () => {
    store().setMonitoring(true);
    await mount();
    await setAppState('background');
    expect(polling()).toBe(0);
    const calls = getBatteryInfo.mock.calls.length;
    await advanceTime(60_000);
    expect(getBatteryInfo).toHaveBeenCalledTimes(calls);
    await setAppState('active');
    expect(polling()).toBe(1);
    expect(getBatteryInfo.mock.calls.length).toBeGreaterThan(calls);
  });

  it('does not start when mounted unfocused', async () => {
    await mount(false);
    expect(polling()).toBe(0);
    expect(getBatteryInfo).not.toHaveBeenCalled();
  });

  it('cleans up the timer and the app-state listener on unmount', async () => {
    await mount();
    await act(async () => tree!.unmount());
    tree = null;
    expect(polling()).toBe(0);
    expect(removeCalls).toBeGreaterThanOrEqual(1);
    expect(appStateListeners).toHaveLength(0);
  });

  it('a reading that arrives after unmount changes nothing', async () => {
    let release!: () => void;
    getBatteryInfo.mockImplementationOnce(() => new Promise<BatteryInfo>(r => { release = () => r(reading()); }));
    store().setMonitoring(true);
    await mount();
    await act(async () => tree!.unmount());
    tree = null;
    await act(async () => release());
    await flush();
    expect(store().active).toBeNull();
  });
});
