import React from 'react';
import { Alert, AppState, Switch } from 'react-native';
import { act } from 'react-test-renderer';
import { renderScreen, textOf } from '../testUtils/helpers';
import type { BatteryInfo } from '../src/native/batteryInfo';

jest.mock('../src/native/storageInfo', () => ({ getStorageInfo: jest.fn() }));
jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  getAppInfo: () => null,
}));
jest.mock('../src/native/batteryInfo', () => ({ getBatteryInfo: jest.fn() }));
jest.mock('../src/native/memoryInfo', () => ({ getMemoryInfo: jest.fn() }));
jest.mock('../src/native/cpuInfo', () => ({ getCpuSample: jest.fn(), getCpuStatic: jest.fn() }));
jest.mock('../src/native/deviceInfo', () => ({ getStaticInfo: jest.fn(), getLiveStatus: jest.fn() }));
jest.mock('../src/native/cameraInfo', () => ({ getCameras: jest.fn() }));
jest.mock('../src/native/displayInfo', () => ({ getDisplayInfo: jest.fn() }));
jest.mock('../src/native/networkTest', () => ({ dnsTest: jest.fn(), latencyTest: jest.fn(), gatewayTest: jest.fn(), downloadTest: jest.fn(), uploadTest: jest.fn(), cancelTests: jest.fn() }));
jest.mock('../src/native/networkInfo', () => ({ getNetworkInfo: jest.fn(() => Promise.resolve(null)), getWifiIdentity: jest.fn() }));
jest.mock('../src/native/morsePlayer', () => ({}));
jest.mock('../src/native/hardwareTest', () => ({}));
jest.mock('../src/native/sensorInfo', () => ({ getSensors: jest.fn(), startSensor: jest.fn(), stopSensor: jest.fn(), onSensorEvent: jest.fn() }));
jest.mock('../src/native/sensorProbe', () => ({ probeSensors: jest.fn() }));
jest.mock('../src/hooks/useDeviceInfo', () => ({
  useStaticInfo: () => ({ info: null, error: null }),
  useLiveStatus: () => ({ status: { batteryPercent: 64, batteryStatus: 'charging', batteryTempC: 31 }, error: null }),
}));
jest.mock('../src/hooks/useCpuMonitor', () => ({
  useCpuMonitor: () => ({ totalLoad: null, history: [], sample: null, loadUnavailable: false }),
}));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));

import { buildObservation } from '../src/core/charging';
import { advance, ChargingSession } from '../src/core/chargingSession';
import { resetChargingTracker, ChargingDeps } from '../src/hooks/useChargingTracker';
import { ChargingAnalyzerTool } from '../src/screens/tools/ChargingAnalyzerTool';
import { DashboardScreen } from '../src/screens/DashboardScreen';
import { SettingsScreen } from '../src/screens/SettingsScreen';
import { TOOLS } from '../src/screens/tools/toolList';
import { useChargingStore } from '../src/store/chargingStore';
import { useSettingsStore } from '../src/store/settingsStore';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
const MIN = 60_000;
let clock = T0;
let current: Partial<BatteryInfo> = {};
const reading = (): BatteryInfo =>
  ({ percent: 50, status: 'charging', health: 'good', chargingSources: ['ac'], technology: 'Li-ion', voltageMv: 4000, temperatureC: 30, currentNowRaw: 1_000_000, ...current }) as unknown as BatteryInfo;
const deps = (): ChargingDeps => ({ getBatteryInfo: async () => reading(), now: () => clock });

const flush = async () => {
  for (let i = 0; i < 8; i++) await act(async () => { await new Promise<void>(r => setImmediate(() => r())); });
};
const render = async (node = <ChargingAnalyzerTool onClose={() => {}} deps={deps()} />) => {
  const tree = await renderScreen(node);
  await flush();
  return tree;
};
const pressables = (tree: any, text: string) =>
  tree.root.findAll((n: any) => typeof n.props.onPress === 'function' && n.findAll((c: any) => c.children?.includes?.(text)).length > 0);
const pressText = async (tree: any, text: string) => {
  const nodes = pressables(tree, text);
  expect(nodes.length).toBeGreaterThan(0);
  await act(async () => nodes[nodes.length - 1].props.onPress());
};

/** A finished session built by the real engine. */
function finished(start: number, rows: [number, number, number?][], tail: Partial<BatteryInfo> = { status: 'discharging', chargingSources: [] }): ChargingSession {
  let a: ChargingSession | null = null;
  const out: ChargingSession[] = [];
  const all = [...rows, [rows[rows.length - 1][0] + 1, rows[rows.length - 1][1], 30] as [number, number, number]];
  all.forEach(([m, p, t = 30], i) => {
    const extra = i === all.length - 1 ? tail : {};
    const o = buildObservation({ ...reading(), percent: p, temperatureC: t, ...extra } as BatteryInfo, start + m * MIN)!;
    const r = advance(a, o, at => `t${at}`);
    a = r.active;
    out.push(...r.finished);
  });
  return out[0];
}

beforeEach(() => {
  (AppState as { currentState: string }).currentState = 'active';
  clock = T0;
  current = {};
  resetChargingTracker();
  useChargingStore.setState({ monitoring: false, sessions: [], active: null });
  useSettingsStore.setState({ themeMode: 'light', temperatureUnit: 'celsius', refreshMs: 2000 } as never);
});
afterEach(() => jest.restoreAllMocks());

describe('Charging analyzer screen', () => {
  it('shows live status, electrical values and the empty history, with monitoring OFF', async () => {
    const text = textOf(await render());
    expect(text).toContain('Live charging status');
    expect(text).toContain('50%');
    expect(text).toContain('Charging');
    expect(text).toContain('AC adapter');
    expect(text).toContain('30.0 °C');
    expect(text).toContain('4.00 V');
    expect(text).toContain('1000 mA');
    expect(text).toContain('Status: Off');
    expect(text).toContain('Nothing saved yet');
    expect(text).toContain('Collecting charging data...');
  });

  it('does not save anything or switch monitoring on by itself', async () => {
    await render();
    expect(useChargingStore.getState()).toMatchObject({ monitoring: false, sessions: [], active: null });
  });

  it('says why current and power are unavailable instead of inventing them', async () => {
    current = { currentNowRaw: 0 };
    const text = textOf(await render());
    expect(text).toContain('Unavailable');
    expect(text).toContain('does not mean the phone is not charging');
    expect(text).toContain('never estimated from the battery percentage');
    current = { currentNowRaw: null as never };
    expect(textOf(await render())).toContain('does not expose the battery current');
  });

  it('shows a clear message when the phone gives no battery data', async () => {
    current = { percent: null as never, status: 'unknown', chargingSources: [], voltageMv: null as never, temperatureC: null as never };
    const text = textOf(await render());
    expect(text).toContain('--');
    expect(text).toContain('no usable battery percentage');
    expect(text).toContain('Charging data is not available on this phone right now');
  });

  it('shows the discharging state with no session in progress', async () => {
    current = { status: 'discharging', chargingSources: [], currentNowRaw: -400_000 };
    const text = textOf(await render());
    expect(text).toContain('Discharging');
    expect(text).toContain('No session in progress');
    expect(text).toContain('None (on battery)');
  });

  it('warns about a warm battery in words, without claiming damage', async () => {
    current = { temperatureC: 47 };
    const text = textOf(await render());
    expect(text).toContain('Warm');
    expect(text).toContain('does not show that anything is wrong');
  });

  it('uses Fahrenheit when chosen', async () => {
    useSettingsStore.setState({ temperatureUnit: 'fahrenheit' } as never);
    expect(textOf(await render())).toContain('86');
  });

  it('works in the dark theme', async () => {
    useSettingsStore.setState({ themeMode: 'dark' } as never);
    expect(textOf(await render())).toContain('Live charging status');
  });

  it('lists saved sessions, marks complete and incomplete ones, and shows a selected session in full', async () => {
    const done = finished(T0 - 5 * 3600_000, [[0, 40, 30], [5, 42, 31], [10, 44, 31], [15, 46, 32]]);
    const lost = finished(T0 - 3 * 3600_000, [[0, 20], [5, 22]], { status: 'charging' }); // never closed by an unplug
    expect(lost).toBeUndefined(); // sanity: a session with no end is not "finished"
    const gap = (() => {
      let a: ChargingSession | null = null;
      const out: ChargingSession[] = [];
      for (const [m, p] of [[0, 20], [5, 22], [300, 90]] as const) {
        const r = advance(a, buildObservation({ ...reading(), percent: p } as BatteryInfo, T0 - 8 * 3600_000 + m * MIN)!, at => `g${at}`);
        a = r.active;
        out.push(...r.finished);
      }
      return out[0];
    })();
    useChargingStore.setState({ sessions: [done, gap] });
    const tree = await render();
    let text = textOf(tree);
    expect(text).toContain('✓ Complete');
    expect(text).toContain('! Incomplete');
    await pressText(tree, '! Incomplete');
    text = textOf(tree);
    expect(text).toContain('Selected session');
    expect(text).toContain('No readings for a while');
    expect(text).toContain('not seen to the end');
    expect(text).toContain('Show the current session');
  });

  it('asks before clearing history, and Cancel keeps it', async () => {
    useChargingStore.setState({ sessions: [finished(T0 - 3600_000, [[0, 40], [5, 42]])] });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render();
    await pressText(tree, 'Clear charging history');
    expect(alert).toHaveBeenCalledTimes(1);
    const buttons = alert.mock.calls[0][2]!;
    expect(useChargingStore.getState().sessions).toHaveLength(1);
    await act(async () => buttons.find(b => b.text === 'Cancel')!.onPress?.());
    expect(useChargingStore.getState().sessions).toHaveLength(1);
    await act(async () => buttons.find(b => b.text === 'Clear')!.onPress?.());
    expect(useChargingStore.getState().sessions).toEqual([]);
  });

  it('the monitoring switch turns recording on and off, and explains the limits', async () => {
    const tree = await render();
    const sw = () => tree.root.findByType(Switch);
    expect(sw().props.value).toBe(false);
    await act(async () => sw().props.onValueChange(true));
    expect(useChargingStore.getState().monitoring).toBe(true);
    expect(textOf(tree)).toContain('only while this screen is open');
    await act(async () => sw().props.onValueChange(false));
    expect(useChargingStore.getState().monitoring).toBe(false);
  });

  it('shows saved sessions even when no live data is available', async () => {
    const saved = finished(T0 - 3600_000, [[0, 40], [5, 43]]);
    current = { percent: null as never, status: 'unknown', chargingSources: [] };
    useChargingStore.setState({ sessions: [saved] });
    expect(textOf(await render())).toContain('✓ Complete');
  });
});

describe('integration', () => {
  it('is listed as a tool', () => {
    const t = TOOLS.find(x => x.id === 'charging');
    expect(t).toMatchObject({ title: 'Charging analyzer' });
    expect(TOOLS).toHaveLength(21);
  });

  it('Dashboard has a compact charging card that reuses the existing reading and opens the analyzer', async () => {
    const tree = await render(<DashboardScreen /> as never);
    const text = textOf(tree);
    expect(text).toContain('64%, Charging');
    expect(text).toContain('Automatic monitoring is off.');
    expect(text).toContain('No saved charging session.');
    expect(text).toContain('Run full diagnosis'); // existing cards untouched
    await pressText(tree, 'Open charging analyzer');
    await flush();
    expect(textOf(tree)).toContain('Live charging status');
  });

  it('Settings has the monitoring switch (off by default) and a confirmed clear', async () => {
    useChargingStore.setState({ sessions: [finished(T0 - 3600_000, [[0, 40], [5, 43]])] });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<SettingsScreen /> as never);
    const text = textOf(tree);
    expect(text).toContain('Automatic charging monitoring');
    expect(text).toContain('Off by default');
    expect(text).toContain('1 (newest 100 are kept)');
    const sw = tree.root.findAll(n => n.type === Switch && n.props.accessibilityLabel === 'Automatic charging monitoring')[0];
    expect(sw.props.value).toBe(false);
    await act(async () => sw.props.onValueChange(true));
    expect(useChargingStore.getState().monitoring).toBe(true);
    await pressText(tree, 'Clear charging history');
    expect(alert).toHaveBeenCalled();
    expect(useChargingStore.getState().sessions).toHaveLength(1);
    await act(async () => alert.mock.calls[0][2]!.find(b => b.text === 'Clear')!.onPress?.());
    expect(useChargingStore.getState().sessions).toEqual([]);
  });

  it('"Reset settings and results" leaves charging history alone', async () => {
    useChargingStore.setState({ monitoring: true, sessions: [finished(T0 - 3600_000, [[0, 40], [5, 43]])] });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<SettingsScreen /> as never);
    await pressText(tree, 'Reset settings and results');
    await act(async () => alert.mock.calls[0][2]!.find(b => b.text === 'Reset')!.onPress?.());
    expect(useChargingStore.getState().sessions).toHaveLength(1);
    expect(useChargingStore.getState().monitoring).toBe(true);
  });
});
