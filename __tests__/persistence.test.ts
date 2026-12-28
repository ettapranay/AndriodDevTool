/** Startup with bad saved data: the stores must come up with safe values, never crash. */
function loadStores(saved: Record<string, string | null>) {
  const written: Record<string, string> = {};
  let stores!: { settings: any; tests: any };
  jest.isolateModules(() => {
    jest.doMock('../src/native/appStorage', () => ({
      appStorage: {
        getItem: (k: string) => (k in saved ? saved[k] : null),
        setItem: (k: string, v: string) => {
          written[k] = v;
        },
        removeItem: () => {},
      },
    }));
    stores = {
      settings: require('../src/store/settingsStore').useSettingsStore,
      tests: require('../src/store/testStore').useTestStore,
    };
  });
  return { ...stores, written };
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
