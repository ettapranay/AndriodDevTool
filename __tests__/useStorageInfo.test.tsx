import React from 'react';
import { AppState } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import type { StorageInfo } from '../src/native/storageInfo';

jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}));
jest.mock('../src/native/storageInfo', () => ({ getStorageInfo: jest.fn() }));
jest.mock('../src/native/memoryInfo', () => ({ getMemoryInfo: jest.fn() }));

import { describeStorageCapture, StorageDeps, STORAGE_AUTO_INTERVALS, useStorageInfo } from '../src/hooks/useStorageInfo';
import { useStorageStore } from '../src/store/storageStore';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
const MIN = 60_000;
const GB = 1e9;
let clock = T0;
let avail = 40 * GB;
let failInfo = false;
const storageInfo = (): StorageInfo => ({
  data: { totalBytes: 100 * GB, availableBytes: avail },
  statsManager: null,
  filesystem: 'f2fs',
  removable: [],
  app: { source: 'storageStats', codeBytes: 1, dataBytes: 2, cacheBytes: 3 },
  appReason: null,
});
const getStorageInfo = jest.fn(async () => {
  if (failInfo) throw new Error('boom');
  return storageInfo();
});
const getMemoryInfo = jest.fn(async () => ({ volumes: [] }) as never);
const deps: StorageDeps = { getStorageInfo: getStorageInfo as never, getMemoryInfo: getMemoryInfo as never, now: () => clock };

let api!: ReturnType<typeof useStorageInfo>;
function Probe({ focused }: { focused: boolean }) {
  api = useStorageInfo(focused, deps);
  return null;
}
let tree: ReactTestRenderer | null = null;
const flush = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
const mount = async (focused = true) => {
  await act(async () => { tree = create(<Probe focused={focused} />); });
  await flush();
};
const setFocused = async (focused: boolean) => {
  await act(async () => { tree!.update(<Probe focused={focused} />); });
  await flush();
};
const advance = async (ms: number) => {
  await act(async () => { clock += ms; jest.advanceTimersByTime(ms); });
  await flush();
};
const liveIntervals = new Set<unknown>();
const listeners: ((s: string) => void)[] = [];
let removed = 0;
const setAppState = async (state: 'active' | 'background') => {
  (AppState as { currentState: string }).currentState = state;
  await act(async () => { listeners.slice().forEach(cb => cb(state)); });
  await flush();
};

beforeEach(() => {
  jest.useFakeTimers();
  liveIntervals.clear();
  const rs = globalThis.setInterval;
  const rc = globalThis.clearInterval;
  jest.spyOn(globalThis, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => { const id = rs(fn, ms); liveIntervals.add(id); return id; }) as never);
  jest.spyOn(globalThis, 'clearInterval').mockImplementation(((id: never) => { liveIntervals.delete(id); rc(id); }) as never);
  clock = T0;
  avail = 40 * GB;
  failInfo = false;
  tree = null;
  listeners.length = 0;
  removed = 0;
  getStorageInfo.mockClear();
  getMemoryInfo.mockReset();
  getMemoryInfo.mockResolvedValue({ volumes: [] } as never);
  (AppState as { currentState: string }).currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_t: string, cb: (s: string) => void) => {
    listeners.push(cb);
    return { remove: () => { removed += 1; listeners.splice(listeners.indexOf(cb), 1); } };
  }) as never);
  useStorageStore.setState({ snapshots: [] });
});
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const saved = () => useStorageStore.getState().snapshots;

describe('storage hook: reading', () => {
  it('reads once when it opens, does not poll, and saves nothing by itself', async () => {
    await mount();
    expect(api.reading.status).toBe('ready');
    expect(api.reading.overview!.internal.usedPercent).toBe(60);
    expect(getStorageInfo).toHaveBeenCalledTimes(1);
    await advance(10 * MIN);
    expect(getStorageInfo).toHaveBeenCalledTimes(1);
    expect(saved()).toEqual([]);
    expect(liveIntervals.size).toBe(0);
  });
  it('refresh reads again', async () => {
    await mount();
    avail = 30 * GB;
    await act(async () => { await api.refresh(); });
    expect(api.reading.overview!.internal.usedPercent).toBe(70);
  });
  it('tolerates one native read failing when the other gives the internal size', async () => {
    failInfo = true;
    getMemoryInfo.mockResolvedValueOnce({ volumes: [{ kind: 'internal', totalBytes: 50 * GB, availableBytes: 10 * GB }] } as never);
    await mount();
    expect(api.reading.status).toBe('ready');
    expect(api.reading.overview!.internalSource).toBe('memoryInfo');
  });
  it('is unavailable (not a made-up number) when nothing gives a size', async () => {
    failInfo = true;
    getMemoryInfo.mockResolvedValue({ volumes: [] } as never);
    await mount();
    expect(api.reading.status).toBe('unavailable');
    expect(api.reading.overview).toBeNull();
  });
  it('shows an error when both native reads throw', async () => {
    failInfo = true;
    getMemoryInfo.mockRejectedValue(new Error('mem boom') as never);
    await mount();
    expect(api.reading.status).toBe('error');
    expect(api.reading.error).toBe('boom');
  });
  it('does not read while unfocused, and reads again when it comes back', async () => {
    await mount(false);
    expect(getStorageInfo).not.toHaveBeenCalled();
    await setFocused(true);
    expect(getStorageInfo).toHaveBeenCalledTimes(1);
  });
});

describe('storage hook: snapshots', () => {
  it('saves a manual snapshot and refuses a second one within 30 s', async () => {
    await mount();
    let r!: Awaited<ReturnType<typeof api.capture>>;
    await act(async () => { r = await api.capture('manual'); });
    expect(r.status).toBe('added');
    expect(saved()).toHaveLength(1);
    expect(saved()[0]).toMatchObject({ source: 'manual', usedPercent: 60, appCodeBytes: 1 });
    await advance(10_000);
    await act(async () => { r = await api.capture('manual'); });
    expect(r.status).toBe('tooSoon');
    expect(saved()).toHaveLength(1);
    expect(describeStorageCapture(r)).toMatch(/Try again in/);
  });
  it('saves nothing when the storage cannot be read', async () => {
    failInfo = true;
    getMemoryInfo.mockResolvedValue({ volumes: [] } as never);
    await mount();
    let r!: Awaited<ReturnType<typeof api.capture>>;
    await act(async () => { r = await api.capture('manual'); });
    expect(r.status).toBe('nothingRead');
    expect(saved()).toEqual([]);
  });
});

describe('storage hook: automatic recording', () => {
  it('is off by default and starts only when switched on, recording once immediately', async () => {
    await mount();
    expect(api.auto.enabled).toBe(false);
    expect(liveIntervals.size).toBe(0);
    await act(async () => api.auto.setEnabled(true));
    await flush();
    expect(api.auto.running).toBe(true);
    expect(liveIntervals.size).toBe(1);
    expect(saved()).toHaveLength(1);
    expect(saved()[0].source).toBe('auto');
  });
  it('records on each interval only when something changed, and skips unchanged readings', async () => {
    await mount();
    await act(async () => api.auto.setEnabled(true));
    await flush();
    await advance(STORAGE_AUTO_INTERVALS[0]);
    expect(saved()).toHaveLength(1); // unchanged
    avail = 39 * GB;
    await advance(STORAGE_AUTO_INTERVALS[0]);
    expect(saved()).toHaveLength(2);
  });
  it('stops when the screen loses focus or the app goes to the background, and resumes without a second timer', async () => {
    await mount();
    await act(async () => api.auto.setEnabled(true));
    await flush();
    await setFocused(false);
    expect(liveIntervals.size).toBe(0);
    avail = 10 * GB;
    await advance(2 * STORAGE_AUTO_INTERVALS[0]);
    expect(saved()).toHaveLength(1);
    await setFocused(true);
    expect(liveIntervals.size).toBe(1);
    await setAppState('background');
    expect(liveIntervals.size).toBe(0);
    await setAppState('active');
    expect(liveIntervals.size).toBe(1);
  });
  it('cleans up the timer and the app-state listener on unmount', async () => {
    await mount();
    await act(async () => api.auto.setEnabled(true));
    await flush();
    await act(async () => tree!.unmount());
    tree = null;
    expect(liveIntervals.size).toBe(0);
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(listeners).toHaveLength(0);
  });
  it('only the two documented intervals are accepted', async () => {
    await mount();
    await act(async () => api.auto.setIntervalMs(12345 as never));
    expect(api.auto.intervalMs).toBe(STORAGE_AUTO_INTERVALS[0]);
    await act(async () => api.auto.setIntervalMs(STORAGE_AUTO_INTERVALS[1]));
    expect(api.auto.intervalMs).toBe(STORAGE_AUTO_INTERVALS[1]);
  });
});
