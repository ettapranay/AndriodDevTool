import { buildSnapshot, HEALTH_LIMIT, HealthSnapshot } from '../src/core/health';

/** Startup with bad saved data: the stores must come up with safe values, never crash. */
function loadStores(saved: Record<string, string | null>) {
  const written: Record<string, string> = {};
  const writes = { count: 0 };
  let stores!: { settings: any; tests: any; health: any; charging: any; storage: any; network: any; gps: any; bluetooth: any; nfc: any; usb: any };
  jest.isolateModules(() => {
    jest.doMock('../src/native/appStorage', () => ({
      appStorage: {
        getItem: (k: string) => (k in saved ? saved[k] : null),
        setItem: (k: string, v: string) => {
          written[k] = v;
          writes.count += 1;
        },
        removeItem: () => {},
      },
    }));
    stores = {
      settings: require('../src/store/settingsStore').useSettingsStore,
      tests: require('../src/store/testStore').useTestStore,
      health: require('../src/store/healthStore').useHealthStore,
      charging: require('../src/store/chargingStore').useChargingStore,
      storage: require('../src/store/storageStore').useStorageStore,
      network: require('../src/store/networkStore').useNetworkStore,
      gps: require('../src/store/gpsStore').useGpsStore,
      bluetooth: require('../src/store/bluetoothStore').useBluetoothStore,
      nfc: require('../src/store/nfcStore').useNfcStore,
      usb: require('../src/store/usbStore').useUsbStore,
    };
  });
  return { ...stores, written, writes };
}

describe('stores with saved data', () => {
  it('first launch (nothing saved) uses defaults', () => {
    const { settings, tests } = loadStores({});
    expect(settings.getState().themeMode).toBe('system');
    expect(settings.getState().refreshMs).toBe(2000);
    expect(tests.getState().results).toEqual({});
  });

  it('restores valid saved settings and results', () => {
    const { settings, tests } = loadStores({
      'andriodcheck-settings': JSON.stringify({ state: { themeMode: 'dark', designCapacityMah: 5200, unitSystem: 'binary', refreshMs: 5000, temperatureUnit: 'fahrenheit' }, version: 1 }),
      'andriodcheck-tests': JSON.stringify({ state: { results: { touch: { outcome: 'passed', at: 1 } } }, version: 1 }),
    });
    expect(settings.getState()).toMatchObject({ themeMode: 'dark', designCapacityMah: 5200, unitSystem: 'binary', refreshMs: 5000, temperatureUnit: 'fahrenheit' });
    expect(tests.getState().results.touch.outcome).toBe('passed');
  });

  it('survives invalid JSON', () => {
    const { settings, tests } = loadStores({ 'andriodcheck-settings': '{not json', 'andriodcheck-tests': '\u0000\u0001' });
    expect(settings.getState().themeMode).toBe('system');
    expect(tests.getState().results).toEqual({});
  });

  it('repairs out-of-range and wrong-type values field by field', () => {
    const { settings, tests } = loadStores({
      'andriodcheck-settings': JSON.stringify({ state: { themeMode: 'neon', designCapacityMah: -5, unitSystem: 'binary', refreshMs: 7, temperatureUnit: 3 }, version: 1 }),
      'andriodcheck-tests': JSON.stringify({ state: { results: { touch: 'passed', nonsense: { outcome: 'passed', at: 1 }, speaker: { outcome: 'confirmed', at: 9 } } }, version: 1 }),
    });
    expect(settings.getState()).toMatchObject({ themeMode: 'system', designCapacityMah: null, unitSystem: 'binary', refreshMs: 2000, temperatureUnit: 'celsius' });
    expect(Object.keys(tests.getState().results)).toEqual(['speaker']);
  });

  it('writes changes back to storage', () => {
    const { settings, written } = loadStores({});
    settings.getState().setRefreshMs(1000);
    expect(JSON.parse(written['andriodcheck-settings']).state.refreshMs).toBe(1000);
  });

  it('reset restores defaults', () => {
    const { settings } = loadStores({ 'andriodcheck-settings': JSON.stringify({ state: { themeMode: 'dark' }, version: 1 }) });
    expect(settings.getState().themeMode).toBe('dark');
    settings.getState().resetSettings();
    expect(settings.getState().themeMode).toBe('system');
  });
});

// ---- device health history ----------------------------------------------------------------------------------

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
const MIN = 60_000;
const HEALTH_KEY = 'andriodcheck-health';

/** A real snapshot, built the way the app builds one. */
const mkSnap = (at: number, percent = 80, source: HealthSnapshot['source'] = 'manual'): HealthSnapshot => {
  const battery = { percent, status: 'discharging', health: 'good', temperatureC: 31, voltageMv: 4000, stateOfHealthPercent: null, chargeCounterUah: null, cycleCount: null };
  const s = buildSnapshot({ at, source, battery: battery as any, memory: null, thermal: 'none', apiLevel: 35 });
  if (!s) throw new Error('fixture did not build');
  return s;
};
const saved = (state: unknown, version = 1) => JSON.stringify({ state, version });
const savedHistory = (snapshots: unknown[]) => ({ [HEALTH_KEY]: saved({ snapshots }) });

describe('health store: loading saved data', () => {
  it('first launch (nothing saved) has an empty history', () => {
    const { health } = loadStores({});
    expect(health.getState().snapshots).toEqual([]);
    expect(health.getState().getLatestSnapshot()).toBeNull();
  });

  it('restores valid saved history, newest first, whatever order it was saved in', () => {
    const a = mkSnap(T0, 70);
    const b = mkSnap(T0 + 5 * MIN, 60);
    const c = mkSnap(T0 + 10 * MIN, 50);
    const { health } = loadStores(savedHistory([a, c, b]));
    expect(health.getState().snapshots.map((s: HealthSnapshot) => s.at)).toEqual([c.at, b.at, a.at]);
    expect(health.getState().getLatestSnapshot()).toEqual(c);
  });

  it('survives invalid JSON and other text', () => {
    for (const text of ['{not json', '\u0000\u0001', '', 'undefined', '[1,2', '{"state":']) {
      const { health } = loadStores({ [HEALTH_KEY]: text });
      expect(health.getState().snapshots).toEqual([]);
    }
  });

  it('survives valid JSON of the wrong shape', () => {
    for (const text of ['null', '[]', '"text"', '42', 'true', '{}', saved(null), saved([]), saved('x'), saved({}), saved({ snapshots: 'x' }), saved({ snapshots: { 0: mkSnap(T0) } }), saved({ snapshots: null }), saved({ snapshots: 7 })]) {
      const { health } = loadStores({ [HEALTH_KEY]: text });
      expect(health.getState().snapshots).toEqual([]);
    }
  });

  it('drops damaged records and keeps the good ones', () => {
    const good = mkSnap(T0 + MIN, 55);
    const { health } = loadStores(
      savedHistory([null, 5, 'x', {}, { at: 'now', source: 'manual' }, { at: T0, source: 'robot' }, { at: NaN, source: 'manual' }, good, { at: T0, source: 'manual', batteryPercent: 900 }]),
    );
    const list: HealthSnapshot[] = health.getState().snapshots;
    expect(list.map(s => s.at)).toEqual([good.at, T0]);
    expect(list[1].batteryPercent).toBeNull(); // out of range: not kept, and not clamped to 100
    expect(list[1].na?.batteryPercent).toBe('notReported');
  });

  it('keeps only the newest 200 of an oversized saved history', () => {
    const many = Array.from({ length: 300 }, (_, i) => mkSnap(T0 + i * MIN));
    const { health } = loadStores(savedHistory(many));
    const list: HealthSnapshot[] = health.getState().snapshots;
    expect(list).toHaveLength(HEALTH_LIMIT);
    expect(list[0].at).toBe(T0 + 299 * MIN);
    expect(list[list.length - 1].at).toBe(T0 + 100 * MIN);
  });

  it('keeps one record per timestamp', () => {
    const { health } = loadStores(savedHistory([mkSnap(T0, 10), mkSnap(T0, 20)]));
    expect(health.getState().snapshots).toHaveLength(1);
  });

  it('ignores data saved by a different version instead of guessing (no migration exists yet)', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { health } = loadStores({ [HEALTH_KEY]: saved({ snapshots: [mkSnap(T0)] }, 2) });
      expect(health.getState().snapshots).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });

  it('damaged health data does not affect the settings or test results', () => {
    const { settings, tests, health } = loadStores({
      [HEALTH_KEY]: '{not json',
      'andriodcheck-settings': saved({ themeMode: 'dark' }),
      'andriodcheck-tests': saved({ results: { touch: { outcome: 'passed', at: 1 } } }),
    });
    expect(health.getState().snapshots).toEqual([]);
    expect(settings.getState().themeMode).toBe('dark');
    expect(tests.getState().results.touch.outcome).toBe('passed');
  });
});

describe('health store: changing the history', () => {
  it('addSnapshot saves a valid snapshot and reports it', () => {
    const { health, written } = loadStores({});
    const r = health.getState().addSnapshot(mkSnap(T0));
    expect(r.added).toBe(true);
    expect(health.getState().snapshots).toHaveLength(1);
    expect(JSON.parse(written[HEALTH_KEY]).state.snapshots).toHaveLength(1);
  });

  it('writes only the history under its own key, in the usual { state, version } envelope', () => {
    const { health, written } = loadStores({});
    health.getState().addSnapshot(mkSnap(T0));
    const saved1 = JSON.parse(written[HEALTH_KEY]);
    expect(saved1.version).toBe(1);
    expect(Object.keys(saved1.state)).toEqual(['snapshots']);
    expect(Object.keys(written)).toEqual([HEALTH_KEY]); // the settings, test and Morse keys are never touched
  });

  it('a rejected snapshot changes nothing and causes no storage write', () => {
    const { health, writes } = loadStores({});
    expect(health.getState().addSnapshot(mkSnap(T0)).added).toBe(true);
    const after = health.getState().snapshots;
    const writesAfterFirst = writes.count;

    expect(health.getState().addSnapshot(mkSnap(T0))).toMatchObject({ added: false, reason: 'duplicate' });
    expect(health.getState().addSnapshot(mkSnap(T0 + 10_000))).toMatchObject({ added: false, reason: 'tooSoon' });
    expect(health.getState().addSnapshot({ ...mkSnap(T0 + MIN), at: NaN })).toMatchObject({ added: false, reason: 'invalid' });

    expect(health.getState().snapshots).toBe(after);
    expect(writes.count).toBe(writesAfterFirst);
  });

  it('a diagnosis snapshot is kept even right after another snapshot', () => {
    const { health } = loadStores({});
    health.getState().addSnapshot(mkSnap(T0));
    expect(health.getState().addSnapshot(mkSnap(T0 + 10_000, 80, 'diagnosis')).added).toBe(true);
    expect(health.getState().snapshots).toHaveLength(2);
  });

  it('keeps the newest 200 when more are added, and removes the oldest', () => {
    const { health } = loadStores({});
    for (let i = 0; i < 250; i++) health.getState().addSnapshot(mkSnap(T0 + i * MIN));
    const list: HealthSnapshot[] = health.getState().snapshots;
    expect(list).toHaveLength(HEALTH_LIMIT);
    expect(list[0].at).toBe(T0 + 249 * MIN);
    expect(list[list.length - 1].at).toBe(T0 + 50 * MIN);
  });

  it('stays small enough for the private store at the limit (under 100 KB)', () => {
    const { health, written } = loadStores({});
    for (let i = 0; i < 250; i++) health.getState().addSnapshot(mkSnap(T0 + i * MIN));
    expect(written[HEALTH_KEY].length).toBeLessThan(100_000);
  });

  it('getLatestSnapshot is the newest, even when it was added out of order', () => {
    const { health } = loadStores({});
    health.getState().addSnapshot(mkSnap(T0 + 10 * MIN, 50));
    health.getState().addSnapshot(mkSnap(T0, 90));
    expect(health.getState().getLatestSnapshot()?.at).toBe(T0 + 10 * MIN);
  });

  it('clearHistory empties the history and the saved copy, and leaves the other stores alone', () => {
    const { health, settings, tests, written } = loadStores({
      'andriodcheck-settings': saved({ themeMode: 'dark' }),
      'andriodcheck-tests': saved({ results: { touch: { outcome: 'passed', at: 1 } } }),
    });
    health.getState().addSnapshot(mkSnap(T0));
    health.getState().clearHistory();
    expect(health.getState().snapshots).toEqual([]);
    expect(health.getState().getLatestSnapshot()).toBeNull();
    expect(JSON.parse(written[HEALTH_KEY]).state.snapshots).toEqual([]);
    expect(settings.getState().themeMode).toBe('dark');
    expect(tests.getState().results.touch.outcome).toBe('passed');
    expect(Object.keys(written)).toEqual([HEALTH_KEY]);
  });

  it('adding to a history does not change the other stores either', () => {
    const { health, settings, tests } = loadStores({});
    health.getState().addSnapshot(mkSnap(T0));
    expect(settings.getState().themeMode).toBe('system');
    expect(tests.getState().results).toEqual({});
  });

  it('what the store saves loads back identically after a restart', () => {
    const first = loadStores({});
    first.health.getState().addSnapshot(mkSnap(T0, 70));
    first.health.getState().addSnapshot(mkSnap(T0 + 5 * MIN, 60, 'diagnosis'));
    first.health.getState().addSnapshot(mkSnap(T0 + 10 * MIN, 50, 'auto'));
    const second = loadStores({ [HEALTH_KEY]: first.written[HEALTH_KEY] });
    expect(second.health.getState().snapshots).toEqual(first.health.getState().snapshots);
  });

  it('the action functions are never saved', () => {
    const { health, written } = loadStores({});
    health.getState().addSnapshot(mkSnap(T0));
    expect(written[HEALTH_KEY]).not.toMatch(/addSnapshot|clearHistory|getLatestSnapshot/);
  });
});

describe('health store: when the phone storage itself fails', () => {
  afterEach(() => jest.dontMock('../src/native/NativeAppStorage'));

  it('loads an empty history and keeps working in memory (the app never crashes on a storage error)', () => {
    let store!: any;
    jest.isolateModules(() => {
      jest.doMock('../src/native/NativeAppStorage', () => ({
        __esModule: true,
        default: {
          getItem: () => {
            throw new Error('read failed');
          },
          setItem: () => {
            throw new Error('write failed');
          },
          removeItem: () => {
            throw new Error('remove failed');
          },
          getAppInfo: () => {
            throw new Error('info failed');
          },
        },
      }));
      store = require('../src/store/healthStore').useHealthStore;
    });
    expect(store.getState().snapshots).toEqual([]);
    expect(store.getState().addSnapshot(mkSnap(T0)).added).toBe(true);
    expect(store.getState().snapshots).toHaveLength(1);
    expect(() => store.getState().clearHistory()).not.toThrow();
    expect(store.getState().snapshots).toEqual([]);
  });
});

// ---- charging history ---------------------------------------------------------------------------------------

import { buildObservation } from '../src/core/charging';
import { advance, ChargingSession, MAX_SESSIONS } from '../src/core/chargingSession';

const CHARGING_KEY = 'andriodcheck-charging';
const CMIN = 60_000;
const crow = (at: number, percent: number, status = 'charging', sources: string[] = ['ac']) =>
  buildObservation({ percent, status, chargingSources: sources, voltageMv: 4000, temperatureC: 30, currentNowRaw: 1_000_000 } as any, at)!;
const finishedSession = (offsetMin = 0): ChargingSession => {
  let a: ChargingSession | null = null;
  const out: ChargingSession[] = [];
  for (const [m, p, st, src] of [[0, 50, 'charging', ['ac']], [5, 53, 'charging', ['ac']], [6, 53, 'discharging', []]] as const) {
    const r = advance(a, crow(T0 + (offsetMin + m) * CMIN, p, st, [...src]), at => `t${at}`);
    a = r.active;
    out.push(...r.finished);
  }
  return out[0];
};
const activeSession = (): ChargingSession => advance(null, crow(T0, 50), () => 'live1').active!;
const savedCharging = (state: object, version = 1) => ({ [CHARGING_KEY]: JSON.stringify({ state, version }) });

describe('charging store: loading saved data', () => {
  it('starts with monitoring OFF and no history on first launch', () => {
    const { charging } = loadStores({});
    expect(charging.getState()).toMatchObject({ monitoring: false, sessions: [], active: null });
  });

  it('restores monitoring, history and the running session', () => {
    const done = finishedSession();
    const live = activeSession();
    const { charging } = loadStores(savedCharging({ monitoring: true, sessions: [done], active: live }));
    expect(charging.getState().monitoring).toBe(true);
    expect(charging.getState().sessions).toEqual([done]);
    expect(charging.getState().active).toEqual(live);
  });

  it('never restores a running session when monitoring is off', () => {
    const { charging } = loadStores(savedCharging({ monitoring: false, sessions: [], active: activeSession() }));
    expect(charging.getState().active).toBeNull();
  });

  it('monitoring is only ever on when saved as exactly true', () => {
    for (const v of ['true', 1, 'on', {}]) {
      const { charging } = loadStores(savedCharging({ monitoring: v, sessions: [] }));
      expect(charging.getState().monitoring).toBe(false);
    }
  });

  it('survives corrupted storage and keeps the other stores intact', () => {
    for (const text of ['{not json', '', 'null', '[]', '42', '"x"', '\u0000']) {
      const { charging } = loadStores({ [CHARGING_KEY]: text });
      expect(charging.getState()).toMatchObject({ monitoring: false, sessions: [], active: null });
    }
    const { settings, tests, health, charging } = loadStores({
      'andriodcheck-settings': JSON.stringify({ state: { themeMode: 'dark', refreshMs: 5000 }, version: 1 }),
      'andriodcheck-health': JSON.stringify({ state: { snapshots: [mkSnap(T0)] }, version: 1 }),
      [CHARGING_KEY]: '{broken',
    });
    expect(settings.getState().themeMode).toBe('dark');
    expect(health.getState().snapshots).toHaveLength(1);
    expect(tests.getState().results).toEqual({});
    expect(charging.getState().sessions).toEqual([]);
  });

  it('drops invalid sessions, keeps valid ones and caps the list', () => {
    const good = finishedSession();
    const { charging } = loadStores(savedCharging({ monitoring: false, sessions: [good, 'x', null, { id: 'bad' }, { ...good, startedAt: 'never' }] }));
    expect(charging.getState().sessions).toEqual([good]);
    const many = Array.from({ length: MAX_SESSIONS + 30 }, (_, i) => finishedSession(i * 30));
    const { charging: c2 } = loadStores(savedCharging({ monitoring: false, sessions: many }));
    expect(c2.getState().sessions.length).toBeLessThanOrEqual(MAX_SESSIONS);
  });

  it('a saved "running" session that already has an end is not restored as running', () => {
    const { charging } = loadStores(savedCharging({ monitoring: true, sessions: [], active: finishedSession() }));
    expect(charging.getState().active).toBeNull();
  });
});

describe('charging store: changing it', () => {
  it('writes only its own key', () => {
    const { charging, written } = loadStores({});
    charging.getState().setMonitoring(true);
    expect(Object.keys(written)).toEqual([CHARGING_KEY]);
    expect(JSON.parse(written[CHARGING_KEY]).state.monitoring).toBe(true);
  });

  it('setting the same value, or an unchanged session, causes no write', () => {
    const { charging, writes } = loadStores({});
    charging.getState().setMonitoring(true);
    const n = writes.count;
    charging.getState().setMonitoring(true);
    const live = activeSession();
    charging.getState().setActive(live);
    const n2 = writes.count;
    charging.getState().setActive(live);
    expect(writes.count).toBe(n2);
    expect(n2).toBeGreaterThan(n);
    charging.getState().addFinished([]);
    expect(writes.count).toBe(n2);
  });

  it('does not keep a running session while monitoring is off', () => {
    const { charging } = loadStores({});
    charging.getState().setActive(activeSession());
    expect(charging.getState().active).toBeNull();
  });

  it('switching monitoring off saves the running session as incomplete', () => {
    const { charging } = loadStores({});
    charging.getState().setMonitoring(true);
    charging.getState().setActive(activeSession());
    charging.getState().setMonitoring(false);
    expect(charging.getState().active).toBeNull();
    expect(charging.getState().sessions).toHaveLength(1);
    expect(charging.getState().sessions[0]).toMatchObject({ endReason: 'monitoringOff' });
  });

  it('does not store the same finished session twice and keeps at most the maximum', () => {
    const { charging } = loadStores({});
    const s = finishedSession();
    charging.getState().addFinished([s]);
    charging.getState().addFinished([s]);
    expect(charging.getState().sessions).toHaveLength(1);
    charging.getState().addFinished(Array.from({ length: MAX_SESSIONS + 10 }, (_, i) => finishedSession((i + 1) * 30)));
    expect(charging.getState().sessions).toHaveLength(MAX_SESSIONS);
  });

  it('clearing removes sessions and the running one, but not monitoring or other stores', () => {
    const { charging, settings, health } = loadStores({});
    health.getState().addSnapshot(mkSnap(T0));
    settings.getState().setThemeMode('dark');
    charging.getState().setMonitoring(true);
    charging.getState().addFinished([finishedSession()]);
    charging.getState().setActive(activeSession());
    charging.getState().clearHistory();
    expect(charging.getState()).toMatchObject({ sessions: [], active: null, monitoring: true });
    expect(health.getState().snapshots).toHaveLength(1);
    expect(settings.getState().themeMode).toBe('dark');
    expect(() => charging.getState().clearHistory()).not.toThrow();
  });
});

// ---- storage history ----------------------------------------------------------------------------------------

import { STORAGE_HISTORY_LIMIT, StorageSnapshot } from '../src/core/storageHistory';

const STORAGE_KEY = 'andriodcheck-storage';
const SGB = 1e9;
const sSnap = (i: number, availGb = 40): StorageSnapshot => ({
  id: `s${i}`,
  at: T0 + i * 10 * MIN,
  source: 'manual',
  totalBytes: 100 * SGB,
  usedBytes: (100 - availGb) * SGB,
  availableBytes: availGb * SGB,
  usedPercent: 100 - availGb,
  availablePercent: availGb,
  appCodeBytes: null,
  appDataBytes: null,
  appCacheBytes: null,
  categories: { available: false, reason: 'test' },
});
const savedStorage = (snapshots: unknown, version = 1) => ({ [STORAGE_KEY]: JSON.stringify({ state: { snapshots }, version }) });

describe('storage store: loading saved data', () => {
  it('starts empty on first launch', () => {
    expect(loadStores({}).storage.getState().snapshots).toEqual([]);
  });
  it('restores saved snapshots newest first', () => {
    const { storage } = loadStores(savedStorage([sSnap(1), sSnap(3), sSnap(2)]));
    expect(storage.getState().snapshots.map((s: StorageSnapshot) => s.id)).toEqual(['s3', 's2', 's1']);
  });
  it('survives corrupted storage and leaves the other stores alone', () => {
    for (const text of ['{nope', '', 'null', '[]', '7', '\u0000']) {
      expect(loadStores({ [STORAGE_KEY]: text }).storage.getState().snapshots).toEqual([]);
    }
    const { settings, health, charging, storage } = loadStores({
      'andriodcheck-settings': JSON.stringify({ state: { themeMode: 'dark' }, version: 1 }),
      'andriodcheck-health': JSON.stringify({ state: { snapshots: [mkSnap(T0)] }, version: 1 }),
      [CHARGING_KEY]: JSON.stringify({ state: { monitoring: true, sessions: [] }, version: 1 }),
      [STORAGE_KEY]: '{broken',
    });
    expect(storage.getState().snapshots).toEqual([]);
    expect(settings.getState().themeMode).toBe('dark');
    expect(health.getState().snapshots).toHaveLength(1);
    expect(charging.getState().monitoring).toBe(true);
  });
  it('drops bad records, repairs inconsistent ones and caps the list', () => {
    const lie = { ...sSnap(1), usedBytes: 5, usedPercent: 3 };
    const { storage } = loadStores(savedStorage([sSnap(2), 'x', null, { id: 'bad' }, { ...sSnap(3), at: 'never' }, lie]));
    const list: StorageSnapshot[] = storage.getState().snapshots;
    expect(list.map(s => s.id)).toEqual(['s2', 's1']);
    expect(list[1].usedBytes).toBe(60 * SGB);
    const many = Array.from({ length: STORAGE_HISTORY_LIMIT + 40 }, (_, i) => sSnap(i, 30 + (i % 7)));
    expect(loadStores(savedStorage(many)).storage.getState().snapshots).toHaveLength(STORAGE_HISTORY_LIMIT);
  });
  it('data saved by a different version is not trusted (same rule as the health store)', () => {
    expect(loadStores(savedStorage([sSnap(1)], 9)).storage.getState().snapshots).toEqual([]);
  });
});

describe('storage store: changing it', () => {
  it('writes only its own key', () => {
    const { storage, written } = loadStores({});
    expect(storage.getState().addSnapshot(sSnap(1)).added).toBe(true);
    expect(Object.keys(written)).toEqual([STORAGE_KEY]);
    expect(JSON.parse(written[STORAGE_KEY]).state.snapshots).toHaveLength(1);
  });
  it('a rejected snapshot or an empty clear causes no write', () => {
    const { storage, writes } = loadStores({});
    storage.getState().addSnapshot(sSnap(1));
    const n = writes.count;
    expect(storage.getState().addSnapshot(sSnap(1)).added).toBe(false);
    expect(storage.getState().addSnapshot({ ...sSnap(2), at: sSnap(1).at + 1000 }).added).toBe(false); // within 30 s
    expect(writes.count).toBe(n);
    storage.getState().clearHistory();
    const m = writes.count;
    storage.getState().clearHistory();
    expect(writes.count).toBe(m);
  });
  it('clearing removes only the storage history', () => {
    const { storage, health, settings } = loadStores({});
    health.getState().addSnapshot(mkSnap(T0));
    settings.getState().setThemeMode('dark');
    storage.getState().addSnapshot(sSnap(1));
    storage.getState().clearHistory();
    expect(storage.getState().snapshots).toEqual([]);
    expect(health.getState().snapshots).toHaveLength(1);
    expect(settings.getState().themeMode).toBe('dark');
  });
});

// ---- network history ----------------------------------------------------------------------------------------
import { NETWORK_HISTORY_LIMIT, NetworkSnapshot } from '../src/core/networkHistory';

const NETWORK_KEY = 'andriodcheck-network';
const nSnap = (i: number, o: Record<string, unknown> = {}) => ({
  id: `n${i}`, at: T0 + i * MIN, source: 'manual', connection: 'wifi', reachability: 'internet', rssiDbm: -60, linkSpeedMbps: 100, frequencyMhz: 5180,
  latency: null, dns: null, gateway: null, speed: null, changedDuringRun: false, reasons: [], ...o,
});
const savedNetwork = (snapshots: unknown[], version = 1) => ({ [NETWORK_KEY]: JSON.stringify({ state: { snapshots }, version }) });

describe('network store: loading saved data', () => {
  it('starts empty on first launch and restores valid data newest first', () => {
    expect(loadStores({}).network.getState().snapshots).toEqual([]);
    expect(loadStores(savedNetwork([nSnap(1), nSnap(3), nSnap(2)])).network.getState().snapshots.map((s: NetworkSnapshot) => s.id)).toEqual(['n3', 'n2', 'n1']);
  });
  it('survives corrupted storage and leaves the other stores alone', () => {
    for (const text of ['{not json', '[]', 'null', '{"state":5,"version":1}', '']) {
      expect(loadStores({ [NETWORK_KEY]: text }).network.getState().snapshots).toEqual([]);
    }
    const { settings, network } = loadStores({ [NETWORK_KEY]: '{oops', 'andriodcheck-settings': JSON.stringify({ state: { themeMode: 'dark', designCapacityMah: null, unitSystem: 'decimal', refreshMs: 2000, temperatureUnit: 'celsius' }, version: 1 }) });
    expect(network.getState().snapshots).toEqual([]);
    expect(settings.getState().themeMode).toBe('dark');
  });
  it('keeps good records and drops bad ones, and discards a wrong version', () => {
    const list: NetworkSnapshot[] = loadStores(savedNetwork([nSnap(2), 'x', null, { id: 'bad' }, nSnap(2), { ...nSnap(3), at: 'never' }])).network.getState().snapshots;
    expect(list.map(s => s.id)).toEqual(['n2']);
    expect(loadStores(savedNetwork([nSnap(1)], 99)).network.getState().snapshots).toEqual([]);
  });
  it('writes only to its own key, caps at the limit, and a refused snapshot causes no write', () => {
    const { network, written, writes } = loadStores({});
    network.getState().addSnapshot(nSnap(1));
    expect(Object.keys(written)).toEqual([NETWORK_KEY]);
    const n = writes.count;
    expect(network.getState().addSnapshot(nSnap(1)).added).toBe(false);
    expect(writes.count).toBe(n);
    for (let i = 2; i < NETWORK_HISTORY_LIMIT + 5; i++) network.getState().addSnapshot(nSnap(i));
    expect(network.getState().snapshots).toHaveLength(NETWORK_HISTORY_LIMIT);
    network.getState().clearHistory();
    expect(network.getState().snapshots).toEqual([]);
  });
});

// ---- GPS history ----------------------------------------------------------------------------------------------
import { GPS_HISTORY_LIMIT, GpsSnapshot } from '../src/core/gpsHistory';

const GPS_KEY = 'andriodcheck-gps';
const gSnap = (i: number, o: Record<string, unknown> = {}) => ({
  id: `g${i}`, at: T0 + i * MIN, durationMs: 60_000, inView: 9, used: 6, avgCn0: 31, strongestCn0: 44, weakestCn0: 18, accuracyM: 8, fixObtained: true, ttffMs: 12_000, reasons: [], ...o,
});
const savedGps = (snapshots: unknown[], version = 1) => ({ [GPS_KEY]: JSON.stringify({ state: { snapshots }, version }) });

describe('gps store: loading saved data', () => {
  it('starts empty and restores valid data newest first', () => {
    expect(loadStores({}).gps.getState().snapshots).toEqual([]);
    expect(loadStores(savedGps([gSnap(1), gSnap(3), gSnap(2)])).gps.getState().snapshots.map((s: GpsSnapshot) => s.id)).toEqual(['g3', 'g2', 'g1']);
  });
  it('survives corrupted storage without touching the other stores', () => {
    for (const text of ['{not json', '[]', 'null', '{"state":5,"version":1}', '']) expect(loadStores({ [GPS_KEY]: text }).gps.getState().snapshots).toEqual([]);
    const { settings, gps } = loadStores({ [GPS_KEY]: '{oops', 'andriodcheck-settings': JSON.stringify({ state: { themeMode: 'dark', designCapacityMah: null, unitSystem: 'decimal', refreshMs: 2000, temperatureUnit: 'celsius' }, version: 1 }) });
    expect(gps.getState().snapshots).toEqual([]);
    expect(settings.getState().themeMode).toBe('dark');
  });
  it('drops bad records, discards a wrong version, and never keeps coordinates even if they were saved', () => {
    const list: GpsSnapshot[] = loadStores(savedGps([gSnap(2), 'x', null, { id: 'bad' }, gSnap(2), { ...gSnap(3), at: 'never' }, { ...gSnap(4), latitude: 12.9, longitude: 77.5, lat: 1, lng: 2, address: 'x' }])).gps.getState().snapshots;
    expect(list.map(s => s.id)).toEqual(['g4', 'g2']);
    expect(JSON.stringify(list)).not.toMatch(/latitude|longitude|"lat"|"lng"|address/i);
    expect(loadStores(savedGps([gSnap(1)], 99)).gps.getState().snapshots).toEqual([]);
  });
  it('writes only to its own key, caps at the limit, and a refused snapshot causes no write', () => {
    const { gps, written, writes } = loadStores({});
    gps.getState().addSnapshot(gSnap(1));
    expect(Object.keys(written)).toEqual([GPS_KEY]);
    const n = writes.count;
    expect(gps.getState().addSnapshot(gSnap(1)).added).toBe(false);
    expect(writes.count).toBe(n);
    for (let i = 2; i < GPS_HISTORY_LIMIT + 5; i++) gps.getState().addSnapshot(gSnap(i));
    expect(gps.getState().snapshots).toHaveLength(GPS_HISTORY_LIMIT);
    gps.getState().clearHistory();
    expect(gps.getState().snapshots).toEqual([]);
  });
});

// ---- Bluetooth history ----------------------------------------------------------------------------------------
import { BLUETOOTH_HISTORY_LIMIT, BluetoothSnapshot } from '../src/core/bluetoothHistory';

const BT_KEY = 'andriodcheck-bluetooth';
const CHECKS = { hardware: 'passed', adapter: 'passed', enabled: 'passed', ble: 'passed', bleCapability: 'passed', permission: 'notTested', bonded: 'notTested', scan: 'notTested' };
const CAPS = { central: true, peripheral: true, multipleAdvertisement: true, extendedAdvertising: true, periodicAdvertising: true, le2mPhy: true, leCodedPhy: false, offloadedFiltering: true };
const bSnap = (i: number, o: Record<string, unknown> = {}) => ({
  id: `b${i}`, at: T0 + i * MIN, sdk: 35, featureBluetooth: true, featureBle: true, adapterPresent: true, state: i % 2 ? 'on' : 'off', capabilities: CAPS, checks: CHECKS, ...o,
});
const savedBt = (snapshots: unknown[], version = 1) => ({ [BT_KEY]: JSON.stringify({ state: { snapshots }, version }) });

describe('bluetooth store: loading saved data', () => {
  it('starts empty and restores valid data newest first', () => {
    expect(loadStores({}).bluetooth.getState().snapshots).toEqual([]);
    expect(loadStores(savedBt([bSnap(1), bSnap(3), bSnap(2)])).bluetooth.getState().snapshots.map((s: BluetoothSnapshot) => s.id)).toEqual(['b3', 'b2', 'b1']);
  });
  it('survives corrupted storage without touching the other stores', () => {
    for (const text of ['{not json', '[]', 'null', '{"state":5,"version":1}', '']) expect(loadStores({ [BT_KEY]: text }).bluetooth.getState().snapshots).toEqual([]);
    const { settings, bluetooth } = loadStores({ [BT_KEY]: '{oops', 'andriodcheck-settings': JSON.stringify({ state: { themeMode: 'dark', designCapacityMah: null, unitSystem: 'decimal', refreshMs: 2000, temperatureUnit: 'celsius' }, version: 1 }) });
    expect(bluetooth.getState().snapshots).toEqual([]);
    expect(settings.getState().themeMode).toBe('dark');
  });
  it('drops bad records, discards a wrong version, and never keeps addresses or names even if they were saved', () => {
    const list: BluetoothSnapshot[] = loadStores(savedBt([bSnap(2), 'x', null, { id: 'bad' }, bSnap(2), { ...bSnap(3), at: 'never' }, { ...bSnap(5), state: 'exploded' }, { ...bSnap(6), checks: { hardware: 'passed' } }, { ...bSnap(4), address: 'AA:BB:CC:DD:EE:FF', mac: 'x', deviceName: 'My Buds', devices: [{ name: 'Buds' }] }])).bluetooth.getState().snapshots;
    expect(list.map(s => s.id)).toEqual(['b4', 'b2']);
    expect(JSON.stringify(list)).not.toMatch(/AA:BB|mac|deviceName|My Buds|Buds|address|devices/i);
    expect(loadStores(savedBt([bSnap(1)], 99)).bluetooth.getState().snapshots).toEqual([]);
  });
  it('writes only to its own key, caps at the limit, refuses unchanged and duplicate results, and clears', () => {
    const { bluetooth, written, writes } = loadStores({});
    bluetooth.getState().addSnapshot(bSnap(1));
    expect(Object.keys(written)).toEqual([BT_KEY]);
    const n = writes.count;
    expect(bluetooth.getState().addSnapshot(bSnap(1)).added).toBe(false);
    expect(bluetooth.getState().addSnapshot(bSnap(3, { id: 'same-state' })).added).toBe(false); // same state as the newest: nothing changed
    expect(writes.count).toBe(n);
    for (let i = 2; i < BLUETOOTH_HISTORY_LIMIT + 5; i++) bluetooth.getState().addSnapshot(bSnap(i));
    expect(bluetooth.getState().snapshots).toHaveLength(BLUETOOTH_HISTORY_LIMIT);
    bluetooth.getState().clearHistory();
    expect(bluetooth.getState().snapshots).toEqual([]);
  });
});

// ---- NFC history ----------------------------------------------------------------------------------------------
import { NFC_HISTORY_LIMIT, NfcSnapshot } from '../src/core/nfcHistory';

const NFC_KEY = 'andriodcheck-nfc';
const NFC_CHECKS = { hardware: 'passed', adapter: 'passed', enabled: 'passed', readerMode: 'passed', scanReady: 'passed', tagDetection: 'notTested', tagTech: 'notTested', ndef: 'notTested' };
const nfcSnap = (i: number, o: Record<string, unknown> = {}) => ({
  id: `n${i}`, at: T0 + i * MIN, sdk: 35, featureNfc: true, featureHce: true, adapterPresent: true, state: i % 2 ? 'on' : 'off', secureNfcSupported: true, readerOptionSupported: false, checks: NFC_CHECKS, ...o,
});
const savedNfc = (snapshots: unknown[], version = 1) => ({ [NFC_KEY]: JSON.stringify({ state: { snapshots }, version }) });

describe('nfc store: loading saved data', () => {
  it('starts empty and restores valid data newest first', () => {
    expect(loadStores({}).nfc.getState().snapshots).toEqual([]);
    expect(loadStores(savedNfc([nfcSnap(1), nfcSnap(3), nfcSnap(2)])).nfc.getState().snapshots.map((s: NfcSnapshot) => s.id)).toEqual(['n3', 'n2', 'n1']);
  });
  it('survives corrupted storage without touching the other stores', () => {
    for (const text of ['{not json', '[]', 'null', '{"state":5,"version":1}', '']) expect(loadStores({ [NFC_KEY]: text }).nfc.getState().snapshots).toEqual([]);
    const { settings, nfc } = loadStores({ [NFC_KEY]: '{oops', 'andriodcheck-settings': JSON.stringify({ state: { themeMode: 'dark', designCapacityMah: null, unitSystem: 'decimal', refreshMs: 2000, temperatureUnit: 'celsius' }, version: 1 }) });
    expect(nfc.getState().snapshots).toEqual([]);
    expect(settings.getState().themeMode).toBe('dark');
  });
  it('drops bad records, discards a wrong version, and never keeps tag ids, techs or payloads even if they were saved', () => {
    const list: NfcSnapshot[] = loadStores(savedNfc([nfcSnap(2), 'x', null, { id: 'bad' }, nfcSnap(2), { ...nfcSnap(3), at: 'never' }, { ...nfcSnap(5), state: 'exploded' }, { ...nfcSnap(6), checks: { hardware: 'passed' } }, { ...nfcSnap(4), uid: '04:A1:B2:C3', tagId: 'x', techs: ['NfcA'], payload: 'https://secret.example', ndef: { records: [] } }])).nfc.getState().snapshots;
    expect(list.map(s => s.id)).toEqual(['n4', 'n2']);
    expect(JSON.stringify(list)).not.toMatch(/uid|tagId|04:A1|techs|NfcA|payload|secret|"records"/i);
    expect(loadStores(savedNfc([nfcSnap(1)], 99)).nfc.getState().snapshots).toEqual([]);
  });
  it('writes only to its own key, caps at the limit, refuses unchanged and duplicate results, and clears', () => {
    const { nfc, written, writes } = loadStores({});
    nfc.getState().addSnapshot(nfcSnap(1));
    expect(Object.keys(written)).toEqual([NFC_KEY]);
    const n = writes.count;
    expect(nfc.getState().addSnapshot(nfcSnap(1)).added).toBe(false);
    expect(nfc.getState().addSnapshot(nfcSnap(3, { id: 'same-state' })).added).toBe(false);
    expect(writes.count).toBe(n);
    for (let i = 2; i < NFC_HISTORY_LIMIT + 5; i++) nfc.getState().addSnapshot(nfcSnap(i));
    expect(nfc.getState().snapshots).toHaveLength(NFC_HISTORY_LIMIT);
    nfc.getState().clearHistory();
    expect(nfc.getState().snapshots).toEqual([]);
  });
});

// ---- USB history ----------------------------------------------------------------------------------------------
import { USB_HISTORY_LIMIT, UsbSnapshot } from '../src/core/usbHistory';

const USB_KEY = 'andriodcheck-usb';
const USB_CHECKS = { hostHw: 'passed', accessoryHw: 'unavailable', hostApi: 'passed', attachment: 'unavailable', discovery: 'notTested', permission: 'notTested', interfaces: 'notTested', otg: 'unavailable' };
const usbSnap = (i: number, o: Record<string, unknown> = {}) => ({
  id: `u${i}`, at: T0 + i * MIN, sdk: 35, featureHost: true, featureAccessory: false, managerAvailable: true, deviceCount: i % 2, categories: i % 2 ? ['storage'] : [], plugged: 'none', checks: USB_CHECKS, ...o,
});
const savedUsb = (snapshots: unknown[], version = 1) => ({ [USB_KEY]: JSON.stringify({ state: { snapshots }, version }) });

describe('usb store: loading saved data', () => {
  it('starts empty and restores valid data newest first', () => {
    expect(loadStores({}).usb.getState().snapshots).toEqual([]);
    expect(loadStores(savedUsb([usbSnap(1), usbSnap(3), usbSnap(2)])).usb.getState().snapshots.map((s: UsbSnapshot) => s.id)).toEqual(['u3', 'u2', 'u1']);
  });
  it('survives corrupted storage without touching the other stores', () => {
    for (const text of ['{not json', '[]', 'null', '{"state":5,"version":1}', '']) expect(loadStores({ [USB_KEY]: text }).usb.getState().snapshots).toEqual([]);
    const { settings, usb } = loadStores({ [USB_KEY]: '{oops', 'andriodcheck-settings': JSON.stringify({ state: { themeMode: 'dark', designCapacityMah: null, unitSystem: 'decimal', refreshMs: 2000, temperatureUnit: 'celsius' }, version: 1 }) });
    expect(usb.getState().snapshots).toEqual([]);
    expect(settings.getState().themeMode).toBe('dark');
  });
  it('drops bad records, discards a wrong version, and never keeps ids, serials, names or file info even if they were saved', () => {
    const list: UsbSnapshot[] = loadStores(savedUsb([usbSnap(2), 'x', null, { id: 'bad' }, usbSnap(2), { ...usbSnap(3), at: 'never' }, { ...usbSnap(5), plugged: 'exploded' }, { ...usbSnap(6), checks: { hostHw: 'passed' } }, { ...usbSnap(4), vendorId: 1234, productId: 5678, serial: 'SN123', deviceName: 'My Drive', files: ['secret.txt'] }])).usb.getState().snapshots;
    expect(list.map(s => s.id)).toEqual(['u4', 'u2']);
    expect(JSON.stringify(list)).not.toMatch(/vendor|product|serial|SN123|My Drive|secret|files|deviceName/i);
    expect(loadStores(savedUsb([usbSnap(1)], 99)).usb.getState().snapshots).toEqual([]);
  });
  it('writes only to its own key, caps at the limit, refuses unchanged and duplicate results, and clears', () => {
    const { usb, written, writes } = loadStores({});
    usb.getState().addSnapshot(usbSnap(1));
    expect(Object.keys(written)).toEqual([USB_KEY]);
    const n = writes.count;
    expect(usb.getState().addSnapshot(usbSnap(1)).added).toBe(false);
    expect(usb.getState().addSnapshot(usbSnap(3, { id: 'same-state' })).added).toBe(false);
    expect(writes.count).toBe(n);
    for (let i = 2; i < USB_HISTORY_LIMIT + 5; i++) usb.getState().addSnapshot(usbSnap(i));
    expect(usb.getState().snapshots).toHaveLength(USB_HISTORY_LIMIT);
    usb.getState().clearHistory();
    expect(usb.getState().snapshots).toEqual([]);
  });
});
