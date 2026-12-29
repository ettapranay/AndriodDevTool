import React from 'react';
import { Alert, AppState, Switch } from 'react-native';
import { act } from 'react-test-renderer';
import { renderScreen, textOf } from '../testUtils/helpers';
import type { StorageInfo } from '../src/native/storageInfo';

jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  getAppInfo: () => null,
}));
jest.mock('../src/native/storageInfo', () => ({ getStorageInfo: jest.fn() }));
jest.mock('../src/native/memoryInfo', () => ({ getMemoryInfo: jest.fn() }));
jest.mock('../src/native/batteryInfo', () => ({ getBatteryInfo: jest.fn() }));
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
let mockLive: { storageTotalBytes: number; storageAvailableBytes: number } = { storageTotalBytes: 100e9, storageAvailableBytes: 60e9 };
jest.mock('../src/hooks/useDeviceInfo', () => ({
  useStaticInfo: () => ({ info: null, error: null }),
  useLiveStatus: () => ({ status: { totalRamBytes: 4e9, availableRamBytes: 2e9, batteryPercent: 50, batteryTempC: 30, batteryStatus: 'discharging', ...mockLive }, error: null }),
}));
jest.mock('../src/hooks/useCpuMonitor', () => ({
  useCpuMonitor: () => ({ totalLoad: null, history: [], sample: null, loadUnavailable: false }),
}));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));

import { buildBreakdown, buildOverview } from '../src/core/storage';
import { buildStorageSnapshot, StorageSnapshot } from '../src/core/storageHistory';
import { StorageDeps } from '../src/hooks/useStorageInfo';
import { DashboardScreen } from '../src/screens/DashboardScreen';
import { SettingsScreen } from '../src/screens/SettingsScreen';
import { StorageAnalyzerTool } from '../src/screens/tools/StorageAnalyzerTool';
import { TOOLS } from '../src/screens/tools/toolList';
import { useSettingsStore } from '../src/store/settingsStore';
import { useStorageStore } from '../src/store/storageStore';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
const GB = 1e9;
const DAY = 86_400_000;
let clock = T0;
let current: Partial<StorageInfo> | 'fail' = {};
let memVolumes: unknown[] = [];
const storageInfo = (): StorageInfo => ({
  data: { totalBytes: 100 * GB, availableBytes: 40 * GB },
  statsManager: { totalBytes: 128 * GB, availableBytes: 40 * GB },
  filesystem: 'f2fs',
  removable: [],
  app: { source: 'storageStats', codeBytes: 20e6, dataBytes: 5e6, cacheBytes: 1e6 },
  appReason: null,
  ...(current === 'fail' ? {} : current),
});
const deps = (): StorageDeps => ({
  getStorageInfo: (async () => {
    if (current === 'fail') throw new Error('no storage');
    return storageInfo();
  }) as never,
  getMemoryInfo: (async () => ({ volumes: memVolumes })) as never,
  now: () => clock,
});

const flush = async () => {
  for (let i = 0; i < 8; i++) await act(async () => { await new Promise<void>(r => setImmediate(() => r())); });
};
const render = async (node: React.ReactElement = <StorageAnalyzerTool onClose={() => {}} deps={deps()} />) => {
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
const snap = (at: number, availGb = 40): StorageSnapshot => {
  const o = buildOverview({ ...storageInfo(), data: { totalBytes: 100 * GB, availableBytes: availGb * GB } }, null, at)!;
  return buildStorageSnapshot(o, buildBreakdown(storageInfo()), 'manual', at)!;
};

beforeEach(() => {
  (AppState as { currentState: string }).currentState = 'active';
  clock = T0;
  current = {};
  memVolumes = [];
  mockLive = { storageTotalBytes: 100e9, storageAvailableBytes: 60e9 };
  useStorageStore.setState({ snapshots: [] });
  useSettingsStore.setState({ themeMode: 'light', unitSystem: 'decimal', temperatureUnit: 'celsius' } as never);
});
afterEach(() => jest.restoreAllMocks());

describe('Storage analyzer screen', () => {
  it('shows the overview with correct used/available numbers and its source', async () => {
    const text = textOf(await render());
    expect(text).toContain('Storage overview');
    expect(text).toContain('60.0% used');
    expect(text).toContain('40.0% available');
    expect(text).toContain('100.00 GB');
    expect(text).toContain('60.00 GB');
    expect(text).toContain('40.00 GB');
    expect(text).toContain('f2fs');
    expect(text).toContain('StatFs');
    expect(text).toContain('As Android Settings counts it');
    expect(text).toContain('128.00 GB');
    expect(text).toContain('This is storage, not RAM');
  });

  it('shows this app only in the breakdown, and lists what is unavailable and why', async () => {
    const text = textOf(await render());
    expect(text).toContain('This app (installed code)');
    expect(text).toContain('This is not a full breakdown');
    expect(text).toContain('Other apps and their caches');
    expect(text).toContain('Photos, videos, audio and documents');
    expect(text).toContain('does not scan personal files');
    expect(text).not.toContain('Total used by apps');
  });

  it('is clear when the app statistics are unavailable (partial data)', async () => {
    current = { app: null, appReason: 'Android refused to share this app\'s statistics.', filesystem: null, statsManager: null };
    const text = textOf(await render());
    expect(text).toContain("This app's own storage is unavailable");
    expect(text).toContain('refused');
    expect(text).toContain('Unavailable'); // file system
    expect(text).toContain('Android does not let this app read the file system type');
    expect(text).toContain('Storage overview');
    expect(text).toContain('60.0% used'); // the main numbers are still there
  });

  it('shows an unavailable state, not made-up numbers, when nothing can be read', async () => {
    current = 'fail';
    const text = textOf(await render());
    expect(text).toContain('The phone did not report a usable internal-storage size');
    expect(text).toContain('Storage information is not available right now');
    expect(text).not.toContain('% used');
  });

  it('falls back to the Memory reading for the size', async () => {
    current = { data: null };
    memVolumes = [{ kind: 'internal', totalBytes: 50 * GB, availableBytes: 10 * GB }];
    const text = textOf(await render());
    expect(text).toContain('80.0% used');
    expect(text).toContain('Memory reading');
  });

  it('shows the loading state first', async () => {
    const slow: StorageDeps = { ...deps(), getStorageInfo: (() => new Promise(() => {})) as never };
    const tree = await renderScreen(<StorageAnalyzerTool onClose={() => {}} deps={slow} />);
    expect(textOf(tree)).toContain('Reading the storage...');
    expect(textOf(tree)).not.toContain('% used');
  });

  it('shows empty-history states and charts that explain themselves', async () => {
    const text = textOf(await render());
    expect(text).toContain('No snapshots yet');
    expect(text).toContain('nothing to draw');
    expect(text).toContain('Storage insights');
    expect(text).toContain('Not enough history to compare yet');
  });

  it('Take snapshot saves a real snapshot, which then appears with charts', async () => {
    const tree = await render();
    await pressText(tree, 'Take snapshot');
    await flush();
    const text = textOf(tree);
    expect(useStorageStore.getState().snapshots).toHaveLength(1);
    expect(text).toContain('Snapshot saved.');
    expect(text).toContain('Saved snapshots (1 of 100)');
    expect(text).toContain('One snapshot is a single dot');
  });

  it('lets you inspect a past snapshot, including missing app numbers', async () => {
    const noApp = buildStorageSnapshot(buildOverview(storageInfo(), null, T0 - DAY)!, buildBreakdown({ ...storageInfo(), app: null, appReason: 'nope' }), 'auto', T0 - DAY)!;
    useStorageStore.setState({ snapshots: [snap(T0 - 2 * DAY, 45), noApp].sort((a, b) => b.at - a.at) });
    const tree = await render();
    let text = textOf(tree);
    expect(text).toContain('Saved snapshots (2 of 100)');
    expect(text).toContain('Automatic');
    const rows = tree.root.findAll((n: any) => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Snapshot ') && typeof n.props.onPress === 'function');
    await act(async () => rows[0].props.onPress());
    text = textOf(tree);
    expect(text).toContain('Selected snapshot');
    expect(text).toContain('Automatic recording');
    expect(text).toContain("This app's own storage was not measured. nope");
  });

  it('draws charts from real snapshots', async () => {
    useStorageStore.setState({ snapshots: [snap(T0 - DAY, 38), snap(T0 - 2 * DAY, 40), snap(T0 - 3 * DAY, 42)] });
    const tree = await render();
    const labels = tree.root.findAll((n: any) => typeof n.props.accessibilityLabel === 'string' && /chart\. 3 snapshots/.test(n.props.accessibilityLabel));
    expect(labels.length).toBeGreaterThanOrEqual(3);
    expect(textOf(tree)).toContain('Used storage (GB)');
  });

  it('uses binary units when chosen', async () => {
    useSettingsStore.setState({ unitSystem: 'binary' } as never);
    const text = textOf(await render());
    expect(text).toContain('GiB');
    expect(text).toContain('Used storage (GiB)');
  });

  it('works in the dark theme', async () => {
    useSettingsStore.setState({ themeMode: 'dark' } as never);
    expect(textOf(await render())).toContain('Storage overview');
  });

  it('warns clearly but calmly when space is low', async () => {
    current = { data: { totalBytes: 100 * GB, availableBytes: 3 * GB } };
    const text = textOf(await render());
    expect(text).toContain('Available storage is critically low');
    expect(text).toContain('not a measure of the health of the storage chip');
  });

  it('asks before clearing the history and Cancel keeps it', async () => {
    useStorageStore.setState({ snapshots: [snap(T0 - DAY)] });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render();
    await pressText(tree, 'Clear storage history');
    expect(alert).toHaveBeenCalledTimes(1);
    const buttons = alert.mock.calls[0][2]!;
    await act(async () => buttons.find(b => b.text === 'Cancel')!.onPress?.());
    expect(useStorageStore.getState().snapshots).toHaveLength(1);
    await act(async () => buttons.find(b => b.text === 'Clear')!.onPress?.());
    expect(useStorageStore.getState().snapshots).toEqual([]);
  });

  it('automatic recording is off by default and explains its limits', async () => {
    const tree = await render();
    const sw = tree.root.findByType(Switch);
    expect(sw.props.value).toBe(false);
    expect(textOf(tree)).toContain('Status: Off');
    expect(textOf(tree)).toContain('never runs in the background');
    await act(async () => sw.props.onValueChange(true));
    await flush();
    expect(textOf(tree)).toContain('Recording now');
    expect(useStorageStore.getState().snapshots).toHaveLength(1);
  });

  it('Refresh reads again', async () => {
    const tree = await render();
    current = { data: { totalBytes: 100 * GB, availableBytes: 10 * GB } };
    await pressText(tree, 'Refresh');
    await flush();
    expect(textOf(tree)).toContain('90.0% used');
  });
});

describe('integration', () => {
  it('is listed as a tool, and the tool count is 18', () => {
    expect(TOOLS.find(x => x.id === 'storage')).toMatchObject({ title: 'Storage analyzer' });
    expect(TOOLS).toHaveLength(18);
  });

  it('Dashboard has a compact storage card from the existing reading, and it opens the analyzer', async () => {
    const tree = await render(<DashboardScreen />);
    const text = textOf(tree);
    expect(text).toContain('Storage overview');
    expect(text).toContain('40.0% used');
    expect(text).not.toContain('getting low');
    expect(text).toContain('Run full diagnosis'); // existing cards untouched
    expect(text).toContain('Open charging analyzer');
  });

  it('Dashboard shows a clear low-storage warning only when justified', async () => {
    mockLive = { storageTotalBytes: 100e9, storageAvailableBytes: 12e9 };
    expect(textOf(await render(<DashboardScreen />))).toContain('getting low (under 15%)');
    mockLive = { storageTotalBytes: 100e9, storageAvailableBytes: 3e9 };
    expect(textOf(await render(<DashboardScreen />))).toContain('critically low (under 5%)');
  });

  it('Dashboard card opens the Storage analyzer', async () => {
    const tree = await render(<DashboardScreen />);
    await pressText(tree, 'Open storage analyzer');
    await flush();
    expect(textOf(tree)).toContain('Storage breakdown');
  });

  it('Settings can clear storage history, after a confirmation', async () => {
    useStorageStore.setState({ snapshots: [snap(T0 - DAY)] });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<SettingsScreen />);
    expect(textOf(tree)).toContain('1 (newest 100 are kept)');
    await pressText(tree, 'Clear storage history');
    expect(useStorageStore.getState().snapshots).toHaveLength(1);
    await act(async () => alert.mock.calls[0][2]!.find(b => b.text === 'Clear')!.onPress?.());
    expect(useStorageStore.getState().snapshots).toEqual([]);
  });

  it('"Reset settings and results" leaves storage history alone', async () => {
    useStorageStore.setState({ snapshots: [snap(T0 - DAY)] });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<SettingsScreen />);
    await pressText(tree, 'Reset settings and results');
    await act(async () => alert.mock.calls[0][2]!.find(b => b.text === 'Reset')!.onPress?.());
    expect(useStorageStore.getState().snapshots).toHaveLength(1);
  });
});
