import React from 'react';
import { Alert, AppState } from 'react-native';
import { act } from 'react-test-renderer';
import { renderScreen, textOf } from '../testUtils/helpers';

jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  getAppInfo: () => null,
}));
jest.mock('../src/native/networkTest', () => ({ dnsTest: jest.fn(), latencyTest: jest.fn(), gatewayTest: jest.fn(), downloadTest: jest.fn(), uploadTest: jest.fn(), cancelTests: jest.fn() }));
jest.mock('../src/native/networkInfo', () => ({ getNetworkInfo: jest.fn(() => Promise.resolve(null)), getWifiIdentity: jest.fn() }));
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



import { BluetoothDeps } from '../src/hooks/useBluetoothDiagnostics';
import type { BluetoothEvent, BluetoothStatus, BondedDevice, BondedResult, ScanStartResult } from '../src/native/bluetoothInfo';
import { DashboardScreen } from '../src/screens/DashboardScreen';
import { SettingsScreen } from '../src/screens/SettingsScreen';
import { BluetoothAnalyzerTool } from '../src/screens/tools/BluetoothAnalyzerTool';
import { TOOLS } from '../src/screens/tools/toolList';
import { useBluetoothStore } from '../src/store/bluetoothStore';
import { useSettingsStore } from '../src/store/settingsStore';
import { btOff, btStatus } from '../testUtils/bluetoothFixtures';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
let clock = T0;
let listeners: ((e: BluetoothEvent) => void)[] = [];
let status: BluetoothStatus | null;
let bonded: BondedResult;
let startResult: ScanStartResult;
let outcome: 'granted' | 'denied' | 'blocked';

const buds: BondedDevice = { name: 'Test Buds', bond: 'bonded', type: 1, majorClass: 0x0400, audioConnection: 'connected' };
const watch: BondedDevice = { name: 'Test Watch', bond: 'bonded', type: 3, majorClass: 0x0700, audioConnection: 'notConnected' };
const emit = async (e: BluetoothEvent) => { await act(async () => { listeners.forEach(l => l(e)); }); };
const results = (...devs: Partial<{ key: number; name: string | null; rssi: number }>[]): BluetoothEvent => ({
  type: 'results', scanId: 1, devices: devs.map(d => ({ key: 1, name: 'Beacon', rssi: -58, connectable: true, txPower: -4, serviceCount: 2, ...d })),
});

const mk = () => {
  const d = {
    startCalls: [] as number[], stopCalls: [] as number[], permCalls: [] as string[], settingsCalls: [] as number[],
    getStatus: jest.fn(async () => status),
    getBonded: jest.fn(async () => bonded),
    startScan: jest.fn(async (id: number) => { d.startCalls.push(id); return startResult; }),
    stopScan: jest.fn(() => { d.stopCalls.push(1); }),
    onEvent: jest.fn((cb: (e: BluetoothEvent) => void) => { listeners.push(cb); return { remove: () => { listeners = listeners.filter(l => l !== cb); } }; }),
    requestPermission: jest.fn(async (kind: string) => {
      d.permCalls.push(kind);
      if (outcome === 'granted') status = { ...status!, connectGranted: kind === 'connect' ? true : status!.connectGranted, scanGranted: kind === 'scan' ? true : status!.scanGranted };
      return outcome;
    }),
    openSettings: jest.fn(() => { d.settingsCalls.push(1); }),
    now: () => clock,
  };
  return d as typeof d & BluetoothDeps;
};

const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise<void>(r => setImmediate(() => r())); }); };
const render = async (node: React.ReactElement) => { const tree = await renderScreen(node); await flush(); return tree; };
const pressables = (tree: any, text: string) => tree.root.findAll((n: any) => typeof n.props.onPress === 'function' && n.findAll((c: any) => c.children?.includes?.(text)).length > 0);
const pressText = async (tree: any, text: string) => { const n = pressables(tree, text); expect(n.length).toBeGreaterThan(0); await act(async () => n[n.length - 1].props.onPress()); };
const lastAlert = (alert: jest.SpyInstance) => alert.mock.calls[alert.mock.calls.length - 1];
/** Taps a button; when an explanation Alert appears, reads it, and taps Continue (or the given button) in it. */
const tapThrough = async (tree: any, alert: jest.SpyInstance, label: string, button = 'Continue') => {
  alert.mockClear();
  await pressText(tree, label);
  const call = lastAlert(alert);
  if (call && Array.isArray(call[2])) { await act(async () => call[2].find((b: any) => b.text === button).onPress?.()); }
  await flush();
  return call;
};

beforeEach(() => {
  (AppState as { currentState: string }).currentState = 'active';
  clock = T0; listeners = [];
  status = btStatus();
  bonded = { status: 'ok', devices: [buds, watch], connectionChecked: true };
  startResult = { status: 'started', startedAtMs: T0 };
  outcome = 'granted';
  useBluetoothStore.setState({ snapshots: [] });
  useSettingsStore.setState({ themeMode: 'light', refreshMs: 2000 } as never);
});
afterEach(() => jest.restoreAllMocks());

describe('Bluetooth analyzer: nothing starts by itself', () => {
  it('opening the screen reads state once and lists, scans and asks for nothing', async () => {
    const d = mk();
    const text = textOf(await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />));
    expect(d.getStatus).toHaveBeenCalledTimes(1);
    expect(d.getBonded).not.toHaveBeenCalled();
    expect(d.onEvent).not.toHaveBeenCalled();
    expect(d.startScan).not.toHaveBeenCalled();
    expect(d.permCalls).toEqual([]);
    for (const s of ['Bluetooth overview', 'Bluetooth capabilities', 'Paired devices', 'Bluetooth diagnostics', 'Nearby BLE scan', 'Bluetooth history', 'Smart Bluetooth insights']) expect(text).toContain(s);
    expect(text).toMatch(/Adapter state \| Available: On/);
    expect(text).toMatch(/Bluetooth name \| Not shown, by design/);
    expect(text).toMatch(/Bluetooth version and chipset \| Unavailable/);
    expect(text).toMatch(/Not tested: Bluetooth hardware|Not tested yet\. Tap Run diagnostic/);
    expect(text).toMatch(/Scan \| Not started/);
  });
  it('shows supported and unsupported capabilities from the phone', async () => {
    const text = textOf(await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(text).toMatch(/LE 2M PHY \| Available: Supported/);
    expect(text).toMatch(/LE Coded PHY \| Unsupported: Not supported by this phone/);
    expect(text).toMatch(/Classic Bluetooth \| Available/);
  });
  it('with Bluetooth off, says so and shows capabilities as not measured, not unsupported', async () => {
    status = btOff();
    const text = textOf(await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(text).toMatch(/Adapter state \| Bluetooth off: Off/);
    expect(text).toMatch(/Bluetooth on \| No/);
    expect(text).toContain('Bluetooth is switched off');
    expect(text).toMatch(/LE 2M PHY \| Bluetooth off: Not measured: Bluetooth is off/);
    expect(text).not.toMatch(/LE 2M PHY \| Unsupported/);
    expect(text).toContain('Bluetooth is currently switched off');
  });
  it('on a phone without Bluetooth hardware, says unsupported and does not crash', async () => {
    status = btStatus({ featureBluetooth: false, featureBle: false, adapterPresent: false, state: 'unavailable', capabilities: btOff().capabilities });
    const text = textOf(await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(text).toMatch(/Bluetooth hardware \| Unsupported/);
    expect(text).toMatch(/Adapter \| Unavailable/);
    expect(text).toMatch(/Bluetooth Low Energy \(BLE\) \| Unsupported/);
    expect(text).toContain('This phone does not report Bluetooth hardware');
  });
  it('a missing native module shows unavailable instead of crashing', async () => {
    status = null;
    const text = textOf(await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(text).toMatch(/Bluetooth hardware \| Unavailable: Android did not answer/);
    expect(text).toContain('Not enough information for a conclusion');
  });
  it('Refresh reads state again, without any request', async () => {
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    status = btOff();
    await pressText(tree, 'Refresh');
    await flush();
    expect(d.getStatus).toHaveBeenCalledTimes(2);
    expect(textOf(tree)).toMatch(/Adapter state \| Bluetooth off/);
    expect(d.permCalls).toEqual([]);
  });
});

describe('Bluetooth analyzer: diagnostic and history', () => {
  it('Run diagnostic judges the checks with reasons and asks for no permission', async () => {
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    await pressText(tree, 'Run diagnostic');
    await flush();
    const text = textOf(tree);
    expect(text).toContain('✓ Passed: Bluetooth hardware');
    expect(text).toContain('✓ Passed: Bluetooth enabled');
    expect(text).toContain('– Not tested: Paired-device access');
    expect(text).toContain('– Not tested: BLE scan');
    expect(text).toContain('Bluetooth diagnostic completed');
    expect(d.permCalls).toEqual([]);
    expect(d.getBonded).not.toHaveBeenCalled();
    expect(d.startScan).not.toHaveBeenCalled();
  });
  it('with Bluetooth off the check is a warning, not a failure', async () => {
    status = btOff();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />);
    await pressText(tree, 'Run diagnostic');
    await flush();
    const text = textOf(tree);
    expect(text).toContain('! Warning: Bluetooth enabled');
    expect(text).toContain('setting, not a fault');
    expect(text).not.toContain('✕ Failed');
  });
  it('saves nothing automatically; Save appears after a run, saves once, and refuses an unchanged repeat', async () => {
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />);
    expect(pressables(tree, 'Save result to history')).toHaveLength(0);
    await pressText(tree, 'Run diagnostic');
    await flush();
    expect(useBluetoothStore.getState().snapshots).toEqual([]);
    await pressText(tree, 'Save result to history');
    const saved = useBluetoothStore.getState().snapshots;
    expect(saved).toHaveLength(1);
    expect(saved[0].state).toBe('on');
    expect(saved[0].checks.hardware).toBe('passed');
    expect(textOf(tree)).toContain('Result saved.');
    clock = T0 + 60_000;
    await pressText(tree, 'Save result to history');
    expect(useBluetoothStore.getState().snapshots).toHaveLength(1);
    expect(textOf(tree)).toContain('Nothing has changed since the last saved result');
  });
  it('saves again after a real change (Bluetooth switched off)', async () => {
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />);
    await pressText(tree, 'Run diagnostic');
    await pressText(tree, 'Save result to history');
    status = btOff();
    clock = T0 + 120_000;
    await pressText(tree, 'Run diagnostic again');
    await flush();
    await pressText(tree, 'Save result to history');
    expect(useBluetoothStore.getState().snapshots.map(s => s.state)).toEqual(['off', 'on']);
  });
  it('never saves device names, addresses or scan results', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />);
    await tapThrough(tree, alert, 'Show paired devices');
    await tapThrough(tree, alert, 'Start scan');
    await emit(results({ key: 1, name: 'Secret Beacon' }));
    await pressText(tree, 'Run diagnostic');
    await pressText(tree, 'Save result to history');
    const json = JSON.stringify(useBluetoothStore.getState().snapshots);
    expect(json).not.toMatch(/Test Buds|Test Watch|Secret Beacon|rssi|address/i);
  });
  it('shows saved results and clears only after confirmation', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />);
    await pressText(tree, 'Run diagnostic');
    await pressText(tree, 'Save result to history');
    expect(textOf(tree)).toContain('Saved results (1 of 100)');
    await pressText(tree, 'Clear Bluetooth history');
    expect(useBluetoothStore.getState().snapshots).toHaveLength(1);
    await act(async () => lastAlert(alert)[2].find((b: any) => b.text === 'Clear').onPress());
    expect(useBluetoothStore.getState().snapshots).toEqual([]);
    expect(textOf(tree)).toContain('No saved results yet.');
  });
  it('Cancel in the confirmation keeps the history', async () => {
    useBluetoothStore.setState({ snapshots: [{ id: 'b1', at: T0, sdk: 35, featureBluetooth: true, featureBle: true, adapterPresent: true, state: 'on', capabilities: btStatus().capabilities, checks: { hardware: 'passed', adapter: 'passed', enabled: 'passed', ble: 'passed', bleCapability: 'passed', permission: 'notTested', bonded: 'notTested', scan: 'notTested' } }] });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />);
    await pressText(tree, 'Clear Bluetooth history');
    await act(async () => lastAlert(alert)[2].find((b: any) => b.text === 'Cancel').onPress?.());
    expect(useBluetoothStore.getState().snapshots).toHaveLength(1);
  });
});

describe('Bluetooth analyzer: paired devices', () => {
  it('explains first, then asks for the one permission it needs, then lists devices', async () => {
    status = btStatus({ connectGranted: false, scanGranted: false });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    alert.mockClear();
    await pressText(tree, 'Show paired devices');
    expect(lastAlert(alert)[0]).toBe('Show your paired devices?');
    expect(lastAlert(alert)[1]).toMatch(/never saved or sent/);
    expect(d.permCalls).toEqual([]);
    expect(d.getBonded).not.toHaveBeenCalled();
    await act(async () => lastAlert(alert)[2].find((b: any) => b.text === 'Continue').onPress());
    await flush();
    expect(d.permCalls).toEqual(['connect']);
    expect(d.requestPermission).toHaveBeenCalledWith('connect', 35);
    expect(d.getBonded).toHaveBeenCalledTimes(1);
    const text = textOf(tree);
    expect(text).toContain('Test Buds');
    expect(text).toContain('Test Watch');
  });
  it('Not now asks for nothing', async () => {
    status = btStatus({ connectGranted: false });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Show paired devices', 'Not now');
    expect(d.permCalls).toEqual([]);
    expect(d.getBonded).not.toHaveBeenCalled();
  });
  it('with the permission already granted, lists directly', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    alert.mockClear();
    await pressText(tree, 'Show paired devices');
    await flush();
    expect(alert).not.toHaveBeenCalled();
    expect(d.permCalls).toEqual([]);
    expect(textOf(tree)).toContain('Test Buds');
  });
  it('labels a device connected only when audio says so; never from the list alone', async () => {
    bonded = { status: 'ok', devices: [buds, watch, { ...watch, name: 'Unknown state', audioConnection: null }], connectionChecked: true };
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />);
    await pressText(tree, 'Show paired devices');
    await flush();
    const text = textOf(tree);
    expect(text).toMatch(/Test Buds[\s\S]*Connection: Connected \(audio\)/);
    expect(text).toMatch(/Test Watch[\s\S]*Connection: Not connected to audio/);
    expect(text).toMatch(/Unknown state[\s\S]*Connection: Unavailable/);
    expect(text.match(/Connected \(audio\)/g)).toHaveLength(1);
    expect(text).toMatch(/Paired \| Audio or video \| Classic/);
  });
  it('shows an unavailable name and an empty list honestly', async () => {
    bonded = { status: 'ok', devices: [{ ...buds, name: null, majorClass: null, type: 0 }], connectionChecked: false };
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />);
    await pressText(tree, 'Show paired devices');
    await flush();
    expect(textOf(tree)).toContain('Name unavailable');
    expect(textOf(tree)).toMatch(/Paired \| Unavailable \| Unavailable/);
    bonded = { status: 'ok', devices: [], connectionChecked: true };
    await pressText(tree, 'Refresh paired devices');
    await flush();
    expect(textOf(tree)).toContain('No paired devices');
  });
  it('a refused permission is explained as your choice, and the check is a warning', async () => {
    status = btStatus({ connectGranted: false });
    outcome = 'denied';
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Show paired devices');
    expect(d.getBonded).not.toHaveBeenCalled();
    expect(textOf(tree)).toContain('Permission required');
    expect(textOf(tree)).toContain('not a Bluetooth fault');
    await pressText(tree, 'Run diagnostic');
    await flush();
    expect(textOf(tree)).toContain('! Warning: Paired-device access');
    expect(textOf(tree)).toContain('Paired-device information is unavailable');
  });
  it('a blocked permission offers Open app settings', async () => {
    status = btStatus({ connectGranted: false });
    outcome = 'blocked';
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Show paired devices');
    expect(textOf(tree)).toContain('permission is blocked');
    await pressText(tree, 'Open app settings');
    expect(d.settingsCalls).toHaveLength(1);
  });
  it('with Bluetooth off, asks for no permission and says the list was not read', async () => {
    status = btOff({ connectGranted: false });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Show paired devices');
    expect(d.permCalls).toEqual([]);
    expect(d.getBonded).not.toHaveBeenCalled();
    expect(textOf(tree)).toContain('Bluetooth is off, so the paired-device list was not read');
  });
  it('shows native errors and hides the list on request', async () => {
    bonded = { status: 'failed' };
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />);
    await pressText(tree, 'Show paired devices');
    await flush();
    expect(textOf(tree)).toContain('Error: Android returned an error');
    bonded = { status: 'ok', devices: [buds], connectionChecked: true };
    await pressText(tree, 'Show paired devices');
    await flush();
    await pressText(tree, 'Hide paired devices');
    expect(textOf(tree)).not.toContain('Test Buds');
  });
  it('an older Android needs no runtime permission for the list, and says so', async () => {
    status = btStatus({ sdk: 30, runtimePermissions: false, connectGranted: true, scanGranted: false, locationServicesOn: true });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    expect(textOf(tree)).toContain('Granted when the app was installed');
    await pressText(tree, 'Show paired devices');
    await flush();
    expect(alert).not.toHaveBeenCalled();
    expect(textOf(tree)).toContain('Test Buds');
  });
});

describe('Bluetooth analyzer: BLE scan', () => {
  it('explains first, asks for the scan permission only after Continue, then scans and lists results', async () => {
    status = btStatus({ scanGranted: false });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    alert.mockClear();
    await pressText(tree, 'Start scan');
    expect(lastAlert(alert)[0]).toBe('Scan for nearby Bluetooth devices?');
    expect(lastAlert(alert)[1]).toMatch(/not used to find your location/);
    expect(lastAlert(alert)[1]).toMatch(/never saved or sent/);
    expect(d.permCalls).toEqual([]);
    expect(d.startScan).not.toHaveBeenCalled();
    await act(async () => lastAlert(alert)[2].find((b: any) => b.text === 'Continue').onPress());
    await flush();
    expect(d.permCalls).toEqual(['scan']);
    expect(d.startScan).toHaveBeenCalledTimes(1);
    expect((d.startScan.mock.calls[0] as unknown as [number, number])[1]).toBe(30_000);
    expect(listeners).toHaveLength(1);
    expect(textOf(tree)).toMatch(/Scan \| Running/);
    expect(textOf(tree)).toContain('no device has been seen yet');
    await emit(results({ key: 1, name: 'Beacon', rssi: -58 }, { key: 2, name: null, rssi: -80 }));
    const text = textOf(tree);
    expect(text).toMatch(/Devices seen \| 2/);
    expect(text).toContain('Beacon');
    expect(text).toContain('No name advertised');
    expect(text).toContain('Signal -58 dBm (Strong)');
    expect(text).toContain('Signal -80 dBm (Weak)');
    expect(text).toContain('Low Energy advertiser');
    expect(text.indexOf('Beacon')).toBeLessThan(text.indexOf('No name advertised'));
  });
  it('with the permission already granted, scans directly; Stop releases the callback', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    alert.mockClear();
    await pressText(tree, 'Start scan');
    await flush();
    expect(alert).not.toHaveBeenCalled();
    expect(listeners).toHaveLength(1);
    await pressText(tree, 'Stop scan');
    expect(listeners).toHaveLength(0);
    expect(d.stopCalls.length).toBeGreaterThan(0);
    expect(textOf(tree)).toMatch(/Scan \| Stopped/);
    expect(pressables(tree, 'Start a new scan').length).toBeGreaterThan(0);
  });
  it('an empty result is a clear empty state, not an error', async () => {
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />);
    await pressText(tree, 'Start scan');
    await flush();
    clock = T0 + 5000;
    await pressText(tree, 'Stop scan');
    const text = textOf(tree);
    expect(text).toContain('No devices were discovered');
    expect(text).toContain('does not show a Bluetooth problem');
    await pressText(tree, 'Run diagnostic');
    await flush();
    expect(textOf(tree)).toContain('✓ Passed: BLE scan');
    expect(textOf(tree)).toContain('No devices were discovered during the scan');
  });
  it('a refused scan permission starts nothing and explains it', async () => {
    status = btStatus({ scanGranted: false });
    outcome = 'denied';
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Start scan');
    expect(d.startScan).not.toHaveBeenCalled();
    expect(listeners).toHaveLength(0);
    expect(textOf(tree)).toContain('permission needed for scanning was not given');
    await pressText(tree, 'Run diagnostic');
    await flush();
    expect(textOf(tree)).toContain('! Warning: BLE scan');
  });
  it('a blocked scan permission offers Open app settings', async () => {
    status = btStatus({ scanGranted: false });
    outcome = 'blocked';
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Start scan');
    expect(textOf(tree)).toContain('scan permission is blocked');
    await pressText(tree, 'Open app settings');
    expect(d.settingsCalls).toHaveLength(1);
  });
  it('with Bluetooth off, asks for nothing and says to switch it on yourself', async () => {
    status = btOff({ scanGranted: false });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Start scan');
    expect(d.permCalls).toEqual([]);
    expect(d.startScan).not.toHaveBeenCalled();
    expect(textOf(tree)).toContain('this app never does it for you');
  });
  it('explains each reason the native side refused to start, and leaves no listener', async () => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />);
    for (const [status_, expected] of [['locationOff', 'location services are off'], ['unsupported', 'no Bluetooth Low Energy scanner'], ['failed', 'could not start the scan'], ['bluetoothOff', 'Bluetooth is off']] as const) {
      startResult = { status: status_ } as ScanStartResult;
      await pressText(tree, 'Start scan');
      await flush();
      expect(textOf(tree)).toContain(expected);
      expect(listeners).toHaveLength(0);
    }
  });
  it('an Android 11 phone is told it needs location for a scan, and that the app uses it only for that', async () => {
    status = btStatus({ sdk: 30, runtimePermissions: false, connectGranted: true, scanGranted: false, locationServicesOn: true });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    alert.mockClear();
    await pressText(tree, 'Start scan');
    expect(lastAlert(alert)[1]).toMatch(/Android 11 and older, Android requires the location permission/);
    expect(lastAlert(alert)[1]).toMatch(/your location is never read/);
    await act(async () => lastAlert(alert)[2].find((b: any) => b.text === 'Continue').onPress());
    await flush();
    expect(d.requestPermission).toHaveBeenCalledWith('scan', 30);
    expect(textOf(tree)).toMatch(/Location services \| On/);
  });
  it('an Android error code stops the scan and is shown', async () => {
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />);
    await pressText(tree, 'Start scan');
    await flush();
    await emit({ type: 'error', scanId: 1, code: 6 });
    expect(listeners).toHaveLength(0);
    expect(textOf(tree)).toContain('started too often');
    await pressText(tree, 'Run diagnostic');
    await flush();
    expect(textOf(tree)).toContain('✕ Failed: BLE scan');
    expect(textOf(tree)).toContain('Scanning was not possible');
  });
  it('the native end events (Bluetooth off, permission lost) stop the scan with a message', async () => {
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />);
    await pressText(tree, 'Start scan');
    await flush();
    await emit({ type: 'ended', scanId: 1, reason: 'bluetoothOff' });
    expect(listeners).toHaveLength(0);
    expect(textOf(tree)).toContain('switched off');
  });
  it('ignores events from a different scan', async () => {
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={mk()} />);
    await pressText(tree, 'Start scan');
    await flush();
    await emit({ ...results({ key: 5, name: 'Ghost' }), scanId: 99 } as BluetoothEvent);
    expect(textOf(tree)).not.toContain('Ghost');
  });
  it('unmounting stops the scan and removes the listener', async () => {
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    await pressText(tree, 'Start scan');
    await flush();
    expect(listeners).toHaveLength(1);
    d.stopCalls.length = 0;
    await act(async () => tree.unmount());
    expect(listeners).toHaveLength(0);
    expect(d.stopCalls.length).toBeGreaterThan(0);
  });
  it('losing focus stops the scan', async () => {
    const d = mk();
    let setFocus!: (v: boolean) => void;
    const Harness = () => {
      const [f, setF] = React.useState(true);
      setFocus = setF;
      return <BluetoothAnalyzerTool onClose={() => {}} focused={f} deps={d} />;
    };
    const tree = await render(<Harness />);
    await pressText(tree, 'Start scan');
    await flush();
    expect(listeners).toHaveLength(1);
    await act(async () => setFocus(false));
    await flush();
    expect(listeners).toHaveLength(0);
    expect(d.stopCalls.length).toBeGreaterThan(0);
    expect(textOf(tree)).toContain('you left the screen');
  });
  it('the app going to the background stops the scan', async () => {
    let appCb: ((s: string) => void) | undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, cb: (s: string) => void) => { appCb = cb; return { remove: () => {} }; }) as never);
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    await pressText(tree, 'Start scan');
    await flush();
    await act(async () => appCb!('background'));
    expect(listeners).toHaveLength(0);
    expect(d.stopCalls.length).toBeGreaterThan(0);
    expect(textOf(tree)).toContain('left the foreground');
  });
  it('stops by itself after 30 seconds, with a 1 second clock only while scanning', async () => {
    jest.useFakeTimers();
    const setI = jest.spyOn(globalThis, 'setInterval');
    const d = mk();
    const tree = await renderScreen(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    expect(setI).not.toHaveBeenCalled();
    await pressText(tree, 'Start scan');
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(setI).toHaveBeenCalledTimes(1);
    expect(setI.mock.calls[0][1]).toBe(1000);
    clock = T0 + 30_001;
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(listeners).toHaveLength(0);
    expect(textOf(tree)).toContain('stopped by itself after 30 seconds');
    expect(textOf(tree).match(/stopped by itself after 30 seconds/g)).toHaveLength(1);
    jest.useRealTimers();
  });
  it('a second tap on Start while starting or running does not start a second scan', async () => {
    const d = mk();
    const tree = await render(<BluetoothAnalyzerTool onClose={() => {}} deps={d} />);
    await pressText(tree, 'Start scan');
    await flush();
    expect(pressables(tree, 'Start scan')).toHaveLength(0);
    expect(d.startScan).toHaveBeenCalledTimes(1);
  });
});

describe('integration', () => {
  it('is the 19th tool, titled Bluetooth analyzer, with no extra tab (NFC follows it)', () => {
    expect(TOOLS).toHaveLength(21);
    expect(TOOLS[18]).toMatchObject({ id: 'bluetooth', title: 'Bluetooth analyzer' });
  });
  it('the Dashboard card asks for nothing and opens the analyzer', async () => {
    const tree = await render(<DashboardScreen />);
    expect(textOf(tree)).toContain('Bluetooth status');
    expect(textOf(tree)).toContain('Nothing is scanned until you start a scan');
    await pressText(tree, 'Open Bluetooth analyzer');
    await flush();
    expect(textOf(tree)).toContain('Nearby BLE scan');
  });
  it('the Dashboard shows the last saved diagnostic time', async () => {
    useBluetoothStore.setState({ snapshots: [{ id: 'b1', at: T0, sdk: 35, featureBluetooth: true, featureBle: true, adapterPresent: true, state: 'on', capabilities: btStatus().capabilities, checks: { hardware: 'passed', adapter: 'passed', enabled: 'passed', ble: 'passed', bleCapability: 'passed', permission: 'notTested', bonded: 'notTested', scan: 'notTested' } }] });
    expect(textOf(await render(<DashboardScreen />))).toContain('Last saved diagnostic:');
  });
  it('Settings clears Bluetooth history after a confirmation, and Reset leaves it alone', async () => {
    useBluetoothStore.setState({ snapshots: [{ id: 'b1', at: T0, sdk: 35, featureBluetooth: true, featureBle: true, adapterPresent: true, state: 'on', capabilities: btStatus().capabilities, checks: { hardware: 'passed', adapter: 'passed', enabled: 'passed', ble: 'passed', bleCapability: 'passed', permission: 'notTested', bonded: 'notTested', scan: 'notTested' } }] });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<SettingsScreen />);
    expect(textOf(tree)).toMatch(/Bluetooth history[\s\S]*Saved results \| 1 \(newest 100 are kept\)/);
    await pressText(tree, 'Reset settings and results');
    const b = lastAlert(alert)[2].find((x: any) => x.style === 'destructive' || /reset/i.test(x.text ?? ''));
    await act(async () => b?.onPress?.());
    expect(useBluetoothStore.getState().snapshots).toHaveLength(1);
    await pressText(tree, 'Clear Bluetooth history');
    expect(useBluetoothStore.getState().snapshots).toHaveLength(1);
    await act(async () => lastAlert(alert)[2].find((x: any) => x.text === 'Clear').onPress?.());
    expect(useBluetoothStore.getState().snapshots).toEqual([]);
  });
});
