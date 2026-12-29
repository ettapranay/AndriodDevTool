import { buildSnapshot, HEALTH_LIMIT, HealthSnapshot } from '../src/core/health';

/** Startup with bad saved data: the stores must come up with safe values, never crash. */
function loadStores(saved: Record<string, string | null>) {
  const written: Record<string, string> = {};
  const writes = { count: 0 };
  let stores!: { settings: any; tests: any; health: any };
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
