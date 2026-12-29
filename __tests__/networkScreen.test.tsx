import React from 'react';
import { Alert, AppState } from 'react-native';
import { act } from 'react-test-renderer';
import { renderScreen, textOf } from '../testUtils/helpers';
import type { NetworkInfo } from '../src/native/networkInfo';

jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  getAppInfo: () => null,
}));
jest.mock('../src/native/networkTest', () => ({ dnsTest: jest.fn(), latencyTest: jest.fn(), gatewayTest: jest.fn(), downloadTest: jest.fn(), uploadTest: jest.fn(), cancelTests: jest.fn() }));
jest.mock('../src/native/networkInfo', () => ({ getNetworkInfo: jest.fn(), getWifiIdentity: jest.fn() }));
jest.mock('../src/native/storageInfo', () => ({ getStorageInfo: jest.fn() }));
jest.mock('../src/native/memoryInfo', () => ({ getMemoryInfo: jest.fn() }));
jest.mock('../src/native/batteryInfo', () => ({ getBatteryInfo: jest.fn() }));
jest.mock('../src/native/cpuInfo', () => ({ getCpuSample: jest.fn(), getCpuStatic: jest.fn() }));
jest.mock('../src/native/deviceInfo', () => ({ getStaticInfo: jest.fn(), getLiveStatus: jest.fn() }));
jest.mock('../src/native/cameraInfo', () => ({ getCameras: jest.fn() }));
jest.mock('../src/native/displayInfo', () => ({ getDisplayInfo: jest.fn() }));
jest.mock('../src/native/morsePlayer', () => ({}));
jest.mock('../src/native/hardwareTest', () => ({}));
jest.mock('../src/native/sensorInfo', () => ({ getSensors: jest.fn(), startSensor: jest.fn(), stopSensor: jest.fn(), onSensorEvent: jest.fn() }));
jest.mock('../src/native/sensorProbe', () => ({ probeSensors: jest.fn() }));
jest.mock('../src/hooks/useDeviceInfo', () => ({
  useStaticInfo: () => ({ info: null, error: null }),
  useLiveStatus: () => ({ status: { totalRamBytes: 4e9, availableRamBytes: 2e9, storageTotalBytes: 100e9, storageAvailableBytes: 60e9, batteryPercent: 50, batteryTempC: 30, batteryStatus: 'discharging' }, error: null }),
}));
jest.mock('../src/hooks/useCpuMonitor', () => ({ useCpuMonitor: () => ({ totalLoad: null, history: [], sample: null, loadUnavailable: false }) }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));

import * as netInfo from '../src/native/networkInfo';
import { NetworkTestDeps } from '../src/hooks/useNetworkAnalyzer';
import { DashboardScreen } from '../src/screens/DashboardScreen';
import { SettingsScreen } from '../src/screens/SettingsScreen';
import { NetworkAnalyzerTool } from '../src/screens/tools/NetworkAnalyzerTool';
import { TOOLS } from '../src/screens/tools/toolList';
import { useNetworkStore } from '../src/store/networkStore';
import { useSettingsStore } from '../src/store/settingsStore';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
let clock = T0;
let current: NetworkInfo | null = null;
let infoReads = 0;

const wifiInfo = (o: Partial<NetworkInfo> = {}): NetworkInfo =>
  ({
    airplaneMode: false, wifiEnabled: true, connected: true, transports: ['wifi'], hasInternet: true, validated: true, metered: false, networkId: 'n1',
    link: { interfaceName: 'wlan0', ipv4: ['192.168.1.20'], ipv6: [], ipv4Prefix: 24, dns: ['192.168.1.1'], gatewayV4: '192.168.1.1', gatewayV6: null, mtu: 1500, privateDnsActive: false, privateDnsName: null, hasProxy: false },
    onWifi: true,
    wifi: { rssiDbm: -55, linkSpeedMbps: 144, frequencyMhz: 5180, txSpeedMbps: 144, rxSpeedMbps: 130, standard: 6, dhcpServer: null, dhcpLeaseSeconds: null, security: 'wpa-psk' },
    cellular: null,
    ...o,
  }) as NetworkInfo;

const ok = { ok: true, cancelled: false, error: null };
const fake = (over: Partial<NetworkTestDeps> = {}): NetworkTestDeps => ({
  dnsTest: jest.fn(async () => ({ ...ok, durationMs: 20, addressCount: 2 })),
  latencyTest: jest.fn(async () => ({ ...ok, samples: [30, 40, 50, null, 35] })),
  gatewayTest: jest.fn(async () => ({ ...ok, reachable: true, durationMs: 2 })),
  downloadTest: jest.fn(async () => ({ ...ok, totalBytes: 5e6, measuredBytes: 4.9e6, measuredMs: 4000, ttfbMs: 50 })),
  uploadTest: jest.fn(async () => ({ ...ok, measuredBytes: 2e6, measuredMs: 2000, complete: true })),
  cancelTests: jest.fn(),
  getNetworkInfo: jest.fn(async () => current as NetworkInfo),
  now: () => clock,
  ...over,
});

const flush = async () => {
  for (let i = 0; i < 8; i++) await act(async () => { await new Promise<void>(r => setImmediate(() => r())); });
};
const render = async (node: React.ReactElement) => {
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
/** Taps a button, then taps the named button in the confirmation dialog. */
const confirm = async (tree: any, button: string, alert: jest.SpyInstance) => {
  await pressText(tree, button);
  const call = alert.mock.calls[alert.mock.calls.length - 1];
  await act(async () => call[2].find((b: any) => b.text === 'Run').onPress());
  await flush();
};

beforeEach(() => {
  (AppState as { currentState: string }).currentState = 'active';
  clock = T0;
  current = wifiInfo();
  infoReads = 0;
  (netInfo.getNetworkInfo as jest.Mock).mockImplementation(async () => {
    infoReads += 1;
    return current;
  });
  useNetworkStore.setState({ snapshots: [] });
  useSettingsStore.setState({ themeMode: 'light', refreshMs: 2000 } as never);
});
afterEach(() => jest.restoreAllMocks());

describe('Network analyzer: overview, Wi-Fi, addresses', () => {
  it('shows the connection, Android validation, Wi-Fi link and addresses from real readings', async () => {
    const text = textOf(await render(<NetworkAnalyzerTool onClose={() => {}} deps={fake()} />));
    for (const s of ['Network overview', 'Wi-Fi diagnostics', 'IP and DNS information', 'Connectivity tests', 'Speed test', 'Network history', 'Smart network insights']) expect(text).toContain(s);
    expect(text).toContain('Internet access confirmed by Android');
    expect(text).toContain('-55 dBm');
    expect(text).toContain('Good (');
    expect(text).toContain('144 Mbps');
    expect(text).toContain('5 GHz');
    expect(text).toContain('WPA/WPA2 Personal');
    expect(text).toContain('192.168.1.20');
    expect(text).toContain('private (local network)');
    expect(text).toContain('Hidden by Android');
    expect(text).toContain('does not mean the internet works');
  });
  it('does not call connected "online" when Android has not validated it', async () => {
    current = wifiInfo({ validated: false, captivePortal: true });
    const text = textOf(await render(<NetworkAnalyzerTool onClose={() => {}} deps={fake()} />));
    expect(text).toContain('Connected, but Android has not confirmed internet access');
    expect(text).toContain('sign-in page');
  });
  it('shows unavailable with reasons when not on Wi-Fi, and never a quality', async () => {
    current = wifiInfo({ transports: ['cellular'], onWifi: false, wifi: null, link: null });
    const text = textOf(await render(<NetworkAnalyzerTool onClose={() => {}} deps={fake()} />));
    expect(text).toContain('Mobile data');
    expect(text).toContain('not using Wi-Fi right now');
    expect(text).toContain('did not share the network configuration');
    expect(text).not.toContain('Excellent');
  });
  it('handles no connection and a read error', async () => {
    current = wifiInfo({ connected: false, transports: [], onWifi: false, wifi: null, link: null });
    const tree = await render(<NetworkAnalyzerTool onClose={() => {}} deps={fake()} />);
    expect(textOf(tree)).toContain('Not connected');
    expect(textOf(tree)).toContain('The phone is not connected to a network');
    const run = pressables(tree, 'Run connectivity tests');
    expect(run[run.length - 1].props.disabled ?? run[run.length - 1].props.accessibilityState?.disabled).toBeTruthy();
    (netInfo.getNetworkInfo as jest.Mock).mockRejectedValue(new Error('denied'));
    expect(textOf(await render(<NetworkAnalyzerTool onClose={() => {}} deps={fake()} />))).toContain('could not be read: denied');
  });
  it('works in the dark theme', async () => {
    useSettingsStore.setState({ themeMode: 'dark' } as never);
    expect(textOf(await render(<NetworkAnalyzerTool onClose={() => {}} deps={fake()} />))).toContain('Network overview');
  });
});

describe('Network analyzer: tests start only when the user confirms', () => {
  it('runs nothing by itself', async () => {
    const d = fake();
    await render(<NetworkAnalyzerTool onClose={() => {}} deps={d} />);
    for (const k of ['dnsTest', 'latencyTest', 'gatewayTest', 'downloadTest', 'uploadTest'] as const) expect(d[k]).not.toHaveBeenCalled();
    expect(useNetworkStore.getState().snapshots).toEqual([]);
  });
  it('names the endpoints and data before the connectivity tests, and Cancel runs nothing', async () => {
    const d = fake();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NetworkAnalyzerTool onClose={() => {}} deps={d} />);
    await pressText(tree, 'Run connectivity tests');
    const msg = alert.mock.calls[0][1] as string;
    expect(msg).toContain('example.com');
    expect(msg).toContain('1.1.1.1');
    expect(msg).toContain('Cloudflare');
    await act(async () => alert.mock.calls[0][2]!.find(b => b.text === 'Cancel')!.onPress?.());
    expect(d.dnsTest).not.toHaveBeenCalled();
  });
  it('runs DNS, gateway and latency, shows the results and saves one snapshot', async () => {
    const d = fake();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NetworkAnalyzerTool onClose={() => {}} deps={d} />);
    await confirm(tree, 'Run connectivity tests', alert);
    expect(d.dnsTest).toHaveBeenCalledWith(expect.any(Number), 'example.com', expect.any(Number));
    expect(d.latencyTest).toHaveBeenCalledWith(expect.any(Number), '1.1.1.1', 443, 5, expect.any(Number));
    expect(d.gatewayTest).toHaveBeenCalledWith(expect.any(Number), '192.168.1.1', expect.any(Number));
    const text = textOf(tree);
    expect(text).toContain('Worked, 20.0 ms');
    expect(text).toContain('Answered, 2.0 ms');
    expect(text).toContain('37.5 ms median');
    expect(text).toContain('4 of 5');
    const saved = useNetworkStore.getState().snapshots;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ source: 'diagnostics', latency: { sent: 5, lost: 1 } });
  });
  it('shows a failed DNS test as failed with its reason and a warning insight', async () => {
    const d = fake({ dnsTest: jest.fn(async () => ({ ok: false, cancelled: false, error: 'timeout' as const })) });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NetworkAnalyzerTool onClose={() => {}} deps={d} />);
    await confirm(tree, 'Run connectivity tests', alert);
    const text = textOf(tree);
    expect(text).toContain('Failed: No answer within the time limit');
    expect(text).toContain('The DNS test failed');
  });
  it('a gateway that does not answer is "No answer", with an explanation, not a failure', async () => {
    const d = fake({ gatewayTest: jest.fn(async () => ({ ...ok, reachable: false })) });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NetworkAnalyzerTool onClose={() => {}} deps={d} />);
    await confirm(tree, 'Run connectivity tests', alert);
    expect(textOf(tree)).toContain('No answer');
    expect(textOf(tree)).toContain('does not mean a problem');
  });
  it('flags a connection change during the run', async () => {
    let calls = 0;
    const d = fake({ getNetworkInfo: jest.fn(async () => (++calls ? wifiInfo({ networkId: 'other', transports: ['cellular'] }) : null) as NetworkInfo) });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NetworkAnalyzerTool onClose={() => {}} deps={d} />);
    await confirm(tree, 'Run connectivity tests', alert);
    expect(textOf(tree)).toContain('The connection changed while the tests ran');
    expect(useNetworkStore.getState().snapshots[0].changedDuringRun).toBe(true);
  });
  it('speed test: discloses endpoint and data, shows real numbers, saves a snapshot', async () => {
    const d = fake();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NetworkAnalyzerTool onClose={() => {}} deps={d} />);
    await pressText(tree, 'Run speed test');
    const msg = alert.mock.calls[0][1] as string;
    expect(msg).toContain('speed.cloudflare.com');
    expect(msg).toContain('7.0 MB');
    expect(msg).not.toContain('metered');
    await act(async () => alert.mock.calls[0][2]!.find(b => b.text === 'Run')!.onPress?.());
    await flush();
    const text = textOf(tree);
    expect(text).toContain('9.8 Mbps');
    expect(text).toContain('8.0 Mbps');
    expect(useNetworkStore.getState().snapshots[0]).toMatchObject({ source: 'speed', speed: { downloadMbps: 9.8, uploadMbps: 8 } });
  });
  it('speed test warns on a metered connection', async () => {
    current = wifiInfo({ metered: true });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NetworkAnalyzerTool onClose={() => {}} deps={fake()} />);
    await pressText(tree, 'Run speed test');
    expect(alert.mock.calls[0][1]).toContain('metered');
  });
  it('speed test with too little data shows no invented speed', async () => {
    const d = fake({ downloadTest: jest.fn(async () => ({ ...ok, totalBytes: 40_000, measuredBytes: 40_000, measuredMs: 500 })) });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NetworkAnalyzerTool onClose={() => {}} deps={d} />);
    await confirm(tree, 'Run speed test', alert);
    expect(textOf(tree)).toContain('Not enough data for a speed');
  });
  it('Cancel stops a running test, tells the native side, and saves nothing', async () => {
    let release!: () => void;
    const d = fake({ dnsTest: jest.fn(() => new Promise(r => { release = () => r({ ok: false, cancelled: true, error: 'cancelled' as const }); })) as never });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NetworkAnalyzerTool onClose={() => {}} deps={d} />);
    await confirm(tree, 'Run connectivity tests', alert);
    expect(textOf(tree)).toContain('Looking up a name');
    await pressText(tree, 'Cancel');
    expect(d.cancelTests).toHaveBeenCalledTimes(1);
    await act(async () => release());
    await flush();
    expect(d.latencyTest).not.toHaveBeenCalled();
    expect(useNetworkStore.getState().snapshots).toEqual([]);
    expect(textOf(tree)).toContain('(cancelled)');
  });
  it('leaving the screen cancels a running test', async () => {
    let release!: () => void;
    const d = fake({ dnsTest: jest.fn(() => new Promise(r => { release = () => r({ ok: false, cancelled: true, error: 'cancelled' as const }); })) as never });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NetworkAnalyzerTool onClose={() => {}} deps={d} />);
    await confirm(tree, 'Run connectivity tests', alert);
    await act(async () => tree.unmount());
    expect(d.cancelTests).toHaveBeenCalled();
    await act(async () => release());
  });
});

describe('Network analyzer: monitoring lifecycle', () => {
  it('reads the connection only while focused and active, and stops on unmount', async () => {
    jest.useFakeTimers();
    const setI = jest.spyOn(globalThis, 'setInterval');
    const clearI = jest.spyOn(globalThis, 'clearInterval');
    let sub: ((s: string) => void) | undefined;
    const remove = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, cb: (s: string) => void) => { sub = cb; return { remove }; }) as never);
    const tree = await renderScreen(<NetworkAnalyzerTool onClose={() => {}} deps={fake()} />);
    expect(setI).toHaveBeenCalledTimes(1);
    act(() => sub!('background'));
    expect(clearI).toHaveBeenCalled();
    act(() => sub!('active'));
    expect(setI).toHaveBeenCalledTimes(2);
    act(() => tree.unmount());
    expect(remove).toHaveBeenCalled();
    const before = infoReads;
    await act(async () => { jest.advanceTimersByTime(60_000); });
    expect(infoReads).toBe(before);
    jest.useRealTimers();
  });
  it('does not read the connection when not focused', async () => {
    const before = infoReads;
    await render(<NetworkAnalyzerTool onClose={() => {}} focused={false} deps={fake()} />);
    expect(infoReads).toBe(before);
  });
});

describe('Network history, charts, clearing', () => {
  it('Save snapshot saves once, refuses a double tap, and the snapshot has no identifiers', async () => {
    const tree = await render(<NetworkAnalyzerTool onClose={() => {}} deps={fake()} />);
    expect(textOf(tree)).toContain('No snapshots yet.');
    expect(textOf(tree)).toContain('No saved reading yet');
    await pressText(tree, 'Save snapshot');
    expect(useNetworkStore.getState().snapshots).toHaveLength(1);
    expect(textOf(tree)).toContain('Snapshot saved.');
    await pressText(tree, 'Save snapshot');
    expect(useNetworkStore.getState().snapshots).toHaveLength(1);
    expect(textOf(tree)).toContain('nothing new was saved');
    expect(textOf(tree)).toContain('Saved snapshots (1 of 100)');
    expect(textOf(tree)).toContain('One reading is a single dot');
    expect(JSON.stringify(useNetworkStore.getState().snapshots)).not.toMatch(/192\.168|wlan0/);
  });
  it('clear needs a confirmation and erases only network history', async () => {
    const tree = await render(<NetworkAnalyzerTool onClose={() => {}} deps={fake()} />);
    await pressText(tree, 'Save snapshot');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await pressText(tree, 'Clear network history');
    expect(useNetworkStore.getState().snapshots).toHaveLength(1);
    await act(async () => alert.mock.calls[0][2]!.find(b => b.text === 'Clear')!.onPress?.());
    expect(useNetworkStore.getState().snapshots).toEqual([]);
  });
});

describe('integration', () => {
  it('is the 17th tool, and the list now has 18 entries, with no extra tab', () => {
    expect(TOOLS).toHaveLength(18);
    expect(TOOLS.some(t => t.id === 'network' && t.title === 'Network analyzer')).toBe(true);
  });
  it('Dashboard has a compact Network status card that reuses the local reading and opens the analyzer', async () => {
    const d = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<DashboardScreen />);
    const text = textOf(tree);
    expect(text).toContain('Network status');
    expect(text).toContain('Wi-Fi');
    expect(text).toContain('Wi-Fi signal: Good (-55 dBm)');
    await pressText(tree, 'Open network analyzer');
    await flush();
    expect(textOf(tree)).toContain('Network overview');
    d.mockRestore();
  });
  it('Dashboard shows a warning only with real data', async () => {
    current = wifiInfo({ validated: false });
    expect(textOf(await render(<DashboardScreen />))).toContain('! Connected, but Android has not confirmed internet access');
    current = wifiInfo();
    expect(textOf(await render(<DashboardScreen />))).not.toContain('! Connected, but');
  });
  it('Settings can clear network history, after a confirmation', async () => {
    const tree0 = await render(<NetworkAnalyzerTool onClose={() => {}} deps={fake()} />);
    await pressText(tree0, 'Save snapshot');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<SettingsScreen />);
    expect(textOf(tree)).toContain('1 (newest 100 are kept)');
    await pressText(tree, 'Clear network history');
    expect(useNetworkStore.getState().snapshots).toHaveLength(1);
    await act(async () => alert.mock.calls[0][2]!.find(b => b.text === 'Clear')!.onPress?.());
    expect(useNetworkStore.getState().snapshots).toEqual([]);
  });
  it('"Reset settings and results" leaves network history alone', async () => {
    const tree0 = await render(<NetworkAnalyzerTool onClose={() => {}} deps={fake()} />);
    await pressText(tree0, 'Save snapshot');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<SettingsScreen />);
    await pressText(tree, 'Reset settings and results');
    const call = alert.mock.calls[alert.mock.calls.length - 1];
    const b = call[2]!.find(x => x.style === 'destructive' || /reset/i.test(x.text ?? ''));
    await act(async () => b?.onPress?.());
    expect(useNetworkStore.getState().snapshots).toHaveLength(1);
  });
});
