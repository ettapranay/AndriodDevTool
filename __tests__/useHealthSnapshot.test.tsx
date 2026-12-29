import React from 'react';
import { AppState } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import type { CpuSample } from '../src/native/cpuInfo';
import type { BatteryInfo } from '../src/native/batteryInfo';
import type { MemoryInfo } from '../src/native/memoryInfo';

jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}));
jest.mock('../src/native/batteryInfo', () => ({ getBatteryInfo: jest.fn() }));
jest.mock('../src/native/memoryInfo', () => ({ getMemoryInfo: jest.fn() }));
jest.mock('../src/native/cpuInfo', () => ({ getCpuSample: jest.fn(), getCpuStatic: jest.fn() }));

import { summarizeDiagnosis } from '../src/core/health';
import { AUTO_INTERVALS, describeCapture, HealthDeps, useHealthSnapshot } from '../src/hooks/useHealthSnapshot';
import { useHealthStore } from '../src/store/healthStore';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
const MIN = 60_000;
const [FIFTEEN_MIN, ONE_HOUR] = AUTO_INTERVALS;

const battery = (): BatteryInfo =>
  ({ percent: 80, status: 'discharging', health: 'good', voltageMv: 4000, temperatureC: 31, stateOfHealthPercent: null, chargeCounterUah: 3_200_000, cycleCount: null }) as unknown as BatteryInfo;
const memory = (): MemoryInfo =>
  ({
    totalRamBytes: 4e9,
    availableRamBytes: 1.6e9,
    lowMemory: false,
    procMeminfoKb: null,
    volumes: [{ kind: 'internal', totalBytes: 54e9, availableBytes: 12e9 }],
  }) as unknown as MemoryInfo;
const cpuSample = (thermalStatus: CpuSample['thermalStatus'] = 'light'): CpuSample => ({ timestampUs: 1, cores: [], thermalStatus, thermalHeadroom: null });

let clock = T0;
const fakes = () => ({
  getBatteryInfo: jest.fn(async () => battery()),
  getMemoryInfo: jest.fn(async () => memory()),
  getCpuSample: jest.fn(async () => cpuSample()),
});
type Fakes = ReturnType<typeof fakes>;
const makeDeps = (f: Fakes, apiLevel = 35): HealthDeps => ({ ...f, apiLevel, now: () => clock });

let api!: ReturnType<typeof useHealthSnapshot>;
function Probe({ focused, deps }: { focused: boolean; deps: HealthDeps }) {
  api = useHealthSnapshot(focused, deps);
  return null;
}

let tree: ReactTestRenderer | null = null;
const mount = async (deps: HealthDeps, focused = true) => {
  await act(async () => {
    tree = create(<Probe focused={focused} deps={deps} />);
  });
};
const setFocused = async (deps: HealthDeps, focused: boolean) => {
  await act(async () => {
    tree!.update(<Probe focused={focused} deps={deps} />);
  });
};
const flush = () =>
  act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  });
/** Moves the app clock and the timers forward together, like real time. */
const advance = async (ms: number) => {
  await act(async () => {
    clock += ms;
    jest.advanceTimersByTime(ms);
  });
  await flush();
};

/** The hook's own repeating timers that are still running (React's test environment has timers of its own, so jest.getTimerCount() is no use). */
const liveIntervals = new Set<unknown>();
const activeIntervals = () => liveIntervals.size;

const appStateListeners: ((s: string) => void)[] = [];
let removeCalls = 0;
const setAppState = async (state: 'active' | 'background' | 'inactive') => {
  (AppState as { currentState: string }).currentState = state;
  await act(async () => {
    appStateListeners.slice().forEach(cb => cb(state));
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  liveIntervals.clear();
  const realSetInterval = globalThis.setInterval;
  const realClearInterval = globalThis.clearInterval;
  jest.spyOn(globalThis, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => {
    const id = realSetInterval(fn, ms);
    liveIntervals.add(id);
    return id;
  }) as never);
  jest.spyOn(globalThis, 'clearInterval').mockImplementation(((id: never) => {
    liveIntervals.delete(id);
    realClearInterval(id);
  }) as never);
  clock = T0;
  tree = null;
  appStateListeners.length = 0;
  removeCalls = 0;
  (AppState as { currentState: string }).currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, cb: (s: string) => void) => {
    appStateListeners.push(cb);
    return {
      remove: () => {
        removeCalls += 1;
        appStateListeners.splice(appStateListeners.indexOf(cb), 1);
      },
    };
  }) as never);
  useHealthStore.setState({ snapshots: [] });
});

afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const saved = () => useHealthStore.getState().snapshots;

describe('capture()', () => {
  it('reads the battery, memory and one CPU sample, and saves one snapshot', async () => {
    const f = fakes();
    await mount(makeDeps(f));
    let r!: Awaited<ReturnType<typeof api.capture>>;
    await act(async () => {
      r = await api.capture('manual');
    });
    expect(r.status).toBe('added');
    expect(saved()).toHaveLength(1);
    expect(saved()[0]).toMatchObject({ at: T0, source: 'manual', batteryPercent: 80, ramAvailablePercent: 40, storageUsedPercent: 77.8, thermal: 'light' });
    expect(f.getBatteryInfo).toHaveBeenCalledTimes(1);
    expect(f.getMemoryInfo).toHaveBeenCalledTimes(1);
    expect(f.getCpuSample).toHaveBeenCalledTimes(1); // one sample: no 1-second wait, no CPU-load measurement
    expect(api.busy).toBe(false);
    expect(api.lastResult?.status).toBe('added');
  });

  it('reports busy while a read is in progress, and takes only one snapshot', async () => {
    const f = fakes();
    let release!: () => void;
    f.getBatteryInfo.mockImplementation(() => new Promise<BatteryInfo>(res => (release = () => res(battery()))));
    await mount(makeDeps(f));
    let first!: Promise<unknown>;
    let second!: Awaited<ReturnType<typeof api.capture>>;
    await act(async () => {
      first = api.capture('manual');
      second = await api.capture('manual');
    });
    expect(second.status).toBe('busy');
    expect(api.busy).toBe(true);
    await act(async () => {
      release();
      await first;
    });
    expect(saved()).toHaveLength(1);
    expect(api.busy).toBe(false);
  });

  it('refuses a second snapshot within 30 seconds WITHOUT reading the hardware again', async () => {
    const f = fakes();
    await mount(makeDeps(f));
    await act(async () => {
      await api.capture('manual');
    });
    clock += 10_000;
    let r!: Awaited<ReturnType<typeof api.capture>>;
    await act(async () => {
      r = await api.capture('manual');
    });
    expect(r).toEqual({ status: 'tooSoon', waitMs: 20_000 });
    expect(f.getBatteryInfo).toHaveBeenCalledTimes(1);
    expect(saved()).toHaveLength(1);
    expect(describeCapture(r)).toBe('A snapshot was saved a moment ago. Try again in 20 s.');
    clock += 20_000;
    await act(async () => {
      r = await api.capture('manual');
    });
    expect(r.status).toBe('added');
    expect(saved()).toHaveLength(2);
  });

  it('saves a diagnosis snapshot with its summary, even right after another snapshot', async () => {
    const f = fakes();
    await mount(makeDeps(f));
    await act(async () => {
      await api.capture('manual');
    });
    clock += 5_000;
    const ids = ['software', 'cpu', 'battery', 'memory', 'storage', 'network', 'display', 'camera', 'sensors'] as const;
    const diagnosis = summarizeDiagnosis({
      startedAt: clock,
      durationMs: 2700,
      results: ids.map(id => ({ id, title: id, status: 'passed' as const, summary: '', details: [] })),
      overall: { status: 'passed', counts: { passed: 9, warning: 0, failed: 0, unavailable: 0 }, headline: '', note: null },
    })!;
    let r!: Awaited<ReturnType<typeof api.capture>>;
    await act(async () => {
      r = await api.capture('diagnosis', diagnosis);
    });
    expect(r.status).toBe('added');
    expect(saved()).toHaveLength(2);
    expect(saved()[0]).toMatchObject({ source: 'diagnosis', diagnosis: { overall: 'passed' } });
  });

  it('saves nothing when every read fails', async () => {
    const f = fakes();
    f.getBatteryInfo.mockRejectedValue(new Error('no battery'));
    f.getMemoryInfo.mockRejectedValue(new Error('no memory'));
    f.getCpuSample.mockRejectedValue(new Error('no cpu'));
    await mount(makeDeps(f));
    let r!: Awaited<ReturnType<typeof api.capture>>;
    await act(async () => {
      r = await api.capture('manual');
    });
    expect(r.status).toBe('nothingRead');
    expect(saved()).toEqual([]);
    expect(describeCapture(r)).toMatch(/nothing was saved/);
    expect(api.busy).toBe(false); // the lock is released: it can try again
  });

  it('copes with a native module that throws straight away (not through a promise)', async () => {
    const f = fakes();
    f.getBatteryInfo.mockImplementation(() => {
      throw new Error('module missing');
    });
    f.getMemoryInfo.mockImplementation(() => {
      throw new Error('module missing');
    });
    f.getCpuSample.mockImplementation(() => {
      throw new Error('module missing');
    });
    await mount(makeDeps(f));
    let r!: Awaited<ReturnType<typeof api.capture>>;
    await act(async () => {
      r = await api.capture('manual');
    });
    expect(r.status).toBe('nothingRead');
  });

  it('still saves what could be read when one source fails, and records why the rest is missing', async () => {
    const f = fakes();
    f.getBatteryInfo.mockRejectedValue(new Error('no battery'));
    f.getCpuSample.mockRejectedValue(new Error('no cpu'));
    await mount(makeDeps(f));
    await act(async () => {
      await api.capture('manual');
    });
    expect(saved()).toHaveLength(1);
    expect(saved()[0]).toMatchObject({ batteryPercent: null, thermal: null, ramAvailablePercent: 40 });
    expect(saved()[0].na).toMatchObject({ batteryPercent: 'notReported', thermal: 'notReported' });
  });

  it('records a missing heat status with the right reason for the Android version', async () => {
    const f = fakes();
    f.getCpuSample.mockResolvedValue(cpuSample(null));
    await mount(makeDeps(f, 28));
    await act(async () => {
      await api.capture('manual');
    });
    expect(saved()[0].thermal).toBeNull();
    expect(saved()[0].na?.thermal).toBe('requiresNewerAndroid');
  });

  it('keeps a reading that finishes after the screen was closed (nothing that was read is lost)', async () => {
    const f = fakes();
    let release!: () => void;
    f.getBatteryInfo.mockImplementation(() => new Promise<BatteryInfo>(res => (release = () => res(battery()))));
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    await mount(makeDeps(f));
    let pending!: Promise<unknown>;
    await act(async () => {
      pending = api.capture('manual');
    });
    await act(async () => tree!.unmount());
    tree = null;
    await act(async () => {
      release();
      await pending;
    });
    expect(saved()).toHaveLength(1);
    expect(errors).not.toHaveBeenCalled(); // no "state update on an unmounted component"
  });

  it('describes every result in plain words', () => {
    expect(describeCapture({ status: 'busy' })).toMatch(/already being taken/);
    expect(describeCapture({ status: 'duplicate' })).toMatch(/already saved/);
    expect(describeCapture({ status: 'rejected' })).toMatch(/could not be saved/);
    expect(describeCapture({ status: 'tooSoon', waitMs: 100 })).toMatch(/1 s/);
  });
});

describe('nothing runs by itself', () => {
  it('reads no hardware and starts no timer when the screen opens, however long it stays open', async () => {
    const f = fakes();
    await mount(makeDeps(f));
    expect(activeIntervals()).toBe(0);
    await advance(3 * ONE_HOUR);
    expect(f.getBatteryInfo).not.toHaveBeenCalled();
    expect(f.getMemoryInfo).not.toHaveBeenCalled();
    expect(f.getCpuSample).not.toHaveBeenCalled();
    expect(saved()).toEqual([]);
  });

  it('automatic recording is off by default, at 15 minutes', async () => {
    await mount(makeDeps(fakes()));
    expect(api.auto.enabled).toBe(false);
    expect(api.auto.running).toBe(false);
    expect(api.auto.intervalMs).toBe(FIFTEEN_MIN);
  });

  it('offers only the 15-minute and 1-hour intervals', () => {
    expect(AUTO_INTERVALS).toEqual([15 * MIN, 60 * MIN]);
  });
});

describe('automatic recording', () => {
  const enable = async () => {
    await act(async () => api.auto.setEnabled(true));
    await flush();
  };

  it('records once when switched on, then once per interval', async () => {
    const f = fakes();
    await mount(makeDeps(f));
    await enable();
    expect(api.auto.running).toBe(true);
    expect(saved()).toHaveLength(1);
    expect(saved()[0].source).toBe('auto');
    await advance(FIFTEEN_MIN - 1000);
    expect(saved()).toHaveLength(1);
    await advance(1000);
    expect(saved()).toHaveLength(2);
    await advance(FIFTEEN_MIN);
    expect(saved()).toHaveLength(3);
  });

  it('uses a timer only while it is running', async () => {
    await mount(makeDeps(fakes()));
    expect(activeIntervals()).toBe(0);
    await enable();
    expect(activeIntervals()).toBe(1);
    await act(async () => api.auto.setEnabled(false));
    expect(activeIntervals()).toBe(0);
  });

  it('can be switched to 1 hour, and ignores any other interval', async () => {
    const f = fakes();
    await mount(makeDeps(f));
    await enable();
    await act(async () => api.auto.setIntervalMs(5000 as never));
    expect(api.auto.intervalMs).toBe(FIFTEEN_MIN);
    clock += 31_000; // clear the 30-second guard so the change-of-interval snapshot is allowed
    await act(async () => api.auto.setIntervalMs(ONE_HOUR));
    await flush();
    expect(api.auto.intervalMs).toBe(ONE_HOUR);
    const before = saved().length;
    await advance(FIFTEEN_MIN * 3);
    expect(saved()).toHaveLength(before); // not at 15-minute intervals any more
    await advance(ONE_HOUR - FIFTEEN_MIN * 3);
    expect(saved()).toHaveLength(before + 1);
  });

  it('stops at once when the screen loses focus, and carries on (without an extra snapshot) when it is back', async () => {
    const f = fakes();
    const deps = makeDeps(f);
    await mount(deps);
    await enable();
    expect(saved()).toHaveLength(1);

    await setFocused(deps, false);
    expect(api.auto.running).toBe(false);
    expect(activeIntervals()).toBe(0);
    await advance(3 * ONE_HOUR);
    expect(saved()).toHaveLength(1);

    await setFocused(deps, true);
    expect(api.auto.running).toBe(true);
    expect(saved()).toHaveLength(1); // coming back does not record by itself
    await advance(FIFTEEN_MIN);
    expect(saved()).toHaveLength(2);
  });

  it('stops at once when the app becomes inactive or goes to the background, and resumes when active again', async () => {
    const f = fakes();
    await mount(makeDeps(f));
    await enable();
    expect(saved()).toHaveLength(1);

    await setAppState('inactive');
    expect(api.auto.running).toBe(false);
    expect(activeIntervals()).toBe(0);
    await advance(2 * ONE_HOUR);
    expect(saved()).toHaveLength(1);

    await setAppState('background');
    await advance(ONE_HOUR);
    expect(saved()).toHaveLength(1);

    await setAppState('active');
    expect(api.auto.running).toBe(true);
    await advance(FIFTEEN_MIN);
    expect(saved()).toHaveLength(2);
  });

  it('records nothing from a timer that fires after the app has gone inactive but before React re-rendered', async () => {
    const f = fakes();
    await mount(makeDeps(f));
    await enable();
    const before = saved().length;
    // The state change and the timer arrive in the same instant: the timer must lose.
    await act(async () => {
      (AppState as { currentState: string }).currentState = 'background';
      appStateListeners.slice().forEach(cb => cb('background'));
      clock += FIFTEEN_MIN;
      jest.advanceTimersByTime(FIFTEEN_MIN);
    });
    await flush();
    expect(saved()).toHaveLength(before);
  });

  it('stops for good when the screen closes: no timer, no listener, no more snapshots', async () => {
    const f = fakes();
    await mount(makeDeps(f));
    await enable();
    expect(activeIntervals()).toBe(1);
    expect(appStateListeners).toHaveLength(1);
    await act(async () => tree!.unmount());
    tree = null;
    expect(activeIntervals()).toBe(0);
    expect(removeCalls).toBe(1);
    expect(appStateListeners).toHaveLength(0);
    const before = saved().length;
    await advance(5 * ONE_HOUR);
    expect(saved()).toHaveLength(before);
  });

  it('is off again each time the screen opens (the setting is never remembered)', async () => {
    const f = fakes();
    await mount(makeDeps(f));
    await enable();
    await act(async () => tree!.unmount());
    tree = null;
    await mount(makeDeps(f));
    expect(api.auto.enabled).toBe(false);
    expect(api.auto.running).toBe(false);
    expect(activeIntervals()).toBe(0);
  });

  it('does not start recording when it is switched on while the screen is not focused', async () => {
    const f = fakes();
    await mount(makeDeps(f), false);
    await enable();
    expect(api.auto.enabled).toBe(true);
    expect(api.auto.running).toBe(false);
    expect(activeIntervals()).toBe(0);
    expect(f.getBatteryInfo).not.toHaveBeenCalled();
  });

  it('automatic snapshots respect the 30-second guard', async () => {
    const f = fakes();
    await mount(makeDeps(f));
    await act(async () => {
      await api.capture('manual');
    });
    clock += 5_000; // the user just took a snapshot, then switches recording on
    await enable();
    expect(saved()).toHaveLength(1);
    expect(api.lastResult?.status).toBe('tooSoon');
  });
});
