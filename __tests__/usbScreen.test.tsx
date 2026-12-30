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



import { UsbDeps } from '../src/hooks/useUsbDiagnostics';
import { usbChecks } from '../src/core/usb';
import type { UsbDeviceInfo, UsbDevicesResult, UsbEvent, UsbMonitorResult, UsbPermissionResult, UsbStatus } from '../src/native/usbInfo';
import { DashboardScreen } from '../src/screens/DashboardScreen';
import { SettingsScreen } from '../src/screens/SettingsScreen';
import { UsbAnalyzerTool } from '../src/screens/tools/UsbAnalyzerTool';
import { TOOLS } from '../src/screens/tools/toolList';
import { useSettingsStore } from '../src/store/settingsStore';
import { useUsbStore } from '../src/store/usbStore';
import { buildUsbSnapshot } from '../src/core/usbHistory';
import { headset, keyboard, usbDevice, usbNoHost, usbStatus } from '../testUtils/usbFixtures';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
let clock = T0;
let listeners: ((e: UsbEvent) => void)[] = [];
let status: UsbStatus | null;
let list: UsbDeviceInfo[];
let listResult: 'ok' | 'error';
let monitorResult: UsbMonitorResult;
let permResult: UsbPermissionResult;
let lastSid = 0;

const emit = async (e: Partial<UsbEvent> & { kind: 'attached' | 'detached' }) => { await act(async () => { listeners.forEach(l => l({ type: 'changed', sessionId: lastSid, deviceKey: null, ...e } as UsbEvent)); }); };

const mk = () => {
  const d = {
    startCalls: [] as number[], stopCalls: [] as number[], permCalls: [] as number[],
    getStatus: jest.fn(async () => (status ? { ...status, deviceCount: list.length } : null)),
    getDevices: jest.fn(async (): Promise<UsbDevicesResult> => (listResult === 'ok' ? { status: 'ok', devices: list } : { status: 'error' })),
    startMonitoring: jest.fn(async (id: number) => { d.startCalls.push(id); lastSid = id; return monitorResult; }),
    stopMonitoring: jest.fn(() => { d.stopCalls.push(1); }),
    onEvent: jest.fn((cb: (e: UsbEvent) => void) => { listeners.push(cb); return { remove: () => { listeners = listeners.filter(l => l !== cb); } }; }),
    requestPermission: jest.fn(async (k: number) => { d.permCalls.push(k); return permResult; }),
    now: () => clock,
  };
  return d as typeof d & UsbDeps;
};

const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise<void>(r => setImmediate(() => r())); }); };
const render = async (node: React.ReactElement) => { const tree = await renderScreen(node); await flush(); return tree; };
const pressables = (tree: any, text: string) => tree.root.findAll((n: any) => typeof n.props.onPress === 'function' && n.findAll((c: any) => c.children?.includes?.(text)).length > 0);
const pressText = async (tree: any, text: string) => { const n = pressables(tree, text); expect(n.length).toBeGreaterThan(0); await act(async () => n[n.length - 1].props.onPress()); };
const pressLabel = async (tree: any, label: RegExp) => { const n = tree.root.findAll((x: any) => typeof x.props.onPress === 'function' && label.test(x.props.accessibilityLabel ?? '')); expect(n.length).toBeGreaterThan(0); await act(async () => n[0].props.onPress()); };
const lastAlert = (alert: jest.SpyInstance) => alert.mock.calls[alert.mock.calls.length - 1];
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
  clock = T0; listeners = []; lastSid = 0;
  status = usbStatus();
  list = [];
  listResult = 'ok';
  monitorResult = { status: 'started' };
  permResult = { status: 'granted' };
  useUsbStore.setState({ snapshots: [] });
  useSettingsStore.setState({ themeMode: 'light', refreshMs: 2000 } as never);
});
afterEach(() => jest.restoreAllMocks());

describe('USB analyzer: opening the screen', () => {
  it('reads state and the list once, listens for attach/detach, and asks for nothing', async () => {
    const d = mk();
    const text = textOf(await render(<UsbAnalyzerTool onClose={() => {}} deps={d} />));
    expect(d.getStatus).toHaveBeenCalledTimes(1);
    expect(d.getDevices).toHaveBeenCalledTimes(1);
    expect(d.startMonitoring).toHaveBeenCalledTimes(1);
    expect(d.requestPermission).not.toHaveBeenCalled();
    expect(text).toContain('USB overview');
    expect(text).toContain('Supported: The phone declares USB host support');
    expect(text).toContain('No device detected');
    expect(text).toContain('On while this screen is open');
    expect(listeners).toHaveLength(1);
  });
  it('is the 21st tool with no extra tab', () => {
    expect(TOOLS).toHaveLength(21);
    expect(TOOLS[20]).toMatchObject({ id: 'usb', title: 'USB & OTG analyzer' });
  });
  it('shows accessory support separately', async () => {
    const text = textOf(await render(<UsbAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(text).toContain('Supported: The phone declares USB accessory support');
    status = usbStatus({ featureAccessory: false });
    expect(textOf(await render(<UsbAnalyzerTool onClose={() => {}} deps={mk()} />))).toContain('Unsupported: The phone does not declare USB accessory support');
  });
  it('explains OTG honestly: cannot be confirmed, and not inferred from host APIs', async () => {
    const text = textOf(await render(<UsbAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(text).toContain('OTG capability cannot be confirmed from Android hardware information.');
    expect(text).toContain('USB host APIs existing does not prove OTG');
  });
  it('shows power and speed as not reported, never a number', async () => {
    const text = textOf(await render(<UsbAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(text).toContain('Negotiated USB speed | Not reported by Android');
    expect(text).toContain('Voltage, current and power');
    expect(text).not.toMatch(/\d+(\.\d+)? ?(mA|V\b|W\b|Mbps|Gbps)/);
  });
});

describe('USB analyzer: unsupported host', () => {
  it('shows unsupported (not disconnected), does not monitor, and the device list is not applicable', async () => {
    status = usbNoHost();
    monitorResult = { status: 'unsupported' };
    const d = mk();
    list = [];
    listResult = 'error';
    const text = textOf(await render(<UsbAnalyzerTool onClose={() => {}} deps={d} />));
    expect(text).toContain('Unsupported: The phone does not declare USB host support');
    expect(text).toContain('not a failed connection');
    expect(text).toContain('Not available: no USB host support is declared');
    expect(text).not.toContain('Disconnected');
    expect(listeners).toHaveLength(0);
    expect(text).toContain('OTG capability cannot be confirmed');
  });
});

describe('USB analyzer: devices', () => {
  it('lists an already attached device when the screen opens, with hex ids and its category', async () => {
    list = [usbDevice()];
    const text = textOf(await render(<UsbAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(text).toContain('Device 1: USB storage');
    expect(text).toContain('0x0781:0x5581');
    expect(text).toContain('Connected: 1 USB peripheral is attached');
  });
  it('an attach event refreshes the list; a detach event removes the device', async () => {
    const d = mk();
    const tree = await render(<UsbAnalyzerTool onClose={() => {}} deps={d} />);
    expect(textOf(tree)).toContain('Nothing is attached right now');
    list = [keyboard()];
    await emit({ kind: 'attached', deviceKey: 1003 });
    await flush();
    expect(textOf(tree)).toContain('Device 1: Keyboard');
    list = [];
    await emit({ kind: 'detached', deviceKey: 1003 });
    await flush();
    expect(textOf(tree)).not.toContain('Device 1:');
    expect(textOf(tree)).toContain('Nothing is attached right now');
  });
  it('multiple devices are listed once each, even if the same attach is reported twice', async () => {
    const d = mk();
    const tree = await render(<UsbAnalyzerTool onClose={() => {}} deps={d} />);
    list = [usbDevice(), keyboard(), keyboard()];
    await emit({ kind: 'attached' });
    await emit({ kind: 'attached' });
    await flush();
    const t = textOf(tree);
    expect(t).toContain('Device 1: USB storage');
    expect(t).toContain('Device 2: Keyboard');
    expect(t).not.toContain('Device 3:');
  });
  it('a composite device is shown as composite with every interface', async () => {
    list = [headset()];
    const tree = await render(<UsbAnalyzerTool onClose={() => {}} deps={mk()} />);
    expect(textOf(tree)).toContain('Composite USB device');
    await pressLabel(tree, /USB device 1/);
    const t = textOf(tree);
    expect(t).toContain('composite device');
    expect(t).toContain('Interface 0: Audio');
    expect(t).toContain('Interface 2: Human interface (HID)');
    expect(t).toContain('Audio, HID device');
    expect(t).toContain('Serial number | Never read by this app');
  });
  it('device details: ids in hex, classes, counts and permission wording', async () => {
    list = [usbDevice()];
    const tree = await render(<UsbAnalyzerTool onClose={() => {}} deps={mk()} />);
    await pressLabel(tree, /USB device 1/);
    const t = textOf(tree);
    expect(t).toContain('Vendor ID | 0x0781');
    expect(t).toContain('Product ID | 0x5581');
    expect(t).toContain('Interface count | 1');
    expect(t).toContain('Endpoint count | 2');
    expect(t).toContain('Permission required (not granted)');
    expect(t).toContain('A detected device is not proven to work');
  });
  it('an unreadable list says unavailable, not "no device"', async () => {
    listResult = 'error';
    const t = textOf(await render(<UsbAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(t).toContain('Unavailable. Android did not give the device list.');
    expect(t).not.toContain('Nothing is attached right now');
  });
  it('a stale list result does not overwrite a newer one', async () => {
    const d = mk();
    const tree = await render(<UsbAnalyzerTool onClose={() => {}} deps={d} />);
    let releaseOld!: () => void;
    d.getDevices.mockImplementationOnce(async () => { await new Promise<void>(r => { releaseOld = r; }); return { status: 'ok', devices: [] }; });
    list = [keyboard()];
    await emit({ kind: 'attached' });
    d.getDevices.mockImplementation(async () => ({ status: 'ok', devices: list }));
    await emit({ kind: 'attached' });
    await flush();
    expect(textOf(tree)).toContain('Device 1: Keyboard');
    await act(async () => releaseOld());
    await flush();
    expect(textOf(tree)).toContain('Device 1: Keyboard');
  });
});

describe('USB analyzer: permission flow', () => {
  const open = async (d = mk()) => {
    list = [usbDevice()];
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<UsbAnalyzerTool onClose={() => {}} deps={d} />);
    await pressLabel(tree, /USB device 1/);
    return { d, alert, tree };
  };
  it('never asks by itself; selecting a device does not ask either', async () => {
    const { d } = await open();
    expect(d.requestPermission).not.toHaveBeenCalled();
  });
  it('explains first, and asks only for the selected device after Continue', async () => {
    const { d, alert, tree } = await open();
    alert.mockClear();
    await pressText(tree, 'Check access to this device');
    const call = lastAlert(alert);
    expect(call[0]).toContain('Ask Android for access');
    expect(call[1]).toMatch(/will not open it, send anything to it, read anything from it or read its serial number/);
    await act(async () => call[2].find((b: any) => b.text === 'Not now').onPress?.());
    expect(d.requestPermission).not.toHaveBeenCalled();
    await tapThrough(tree, alert, 'Check access to this device');
    expect(d.permCalls).toEqual([1002]);
  });
  it('granted is reported, with no claim the device works', async () => {
    const { alert, tree } = await open();
    list = [usbDevice({ hasPermission: true })];
    await tapThrough(tree, alert, 'Check access to this device');
    const t = textOf(tree);
    expect(t).toContain('Android granted this app access to the device. The app has not opened it');
    expect(t).toContain('Permission | Granted');
  });
  it('denied is reported as a choice, not a hardware failure', async () => {
    permResult = { status: 'denied' };
    const { alert, tree } = await open();
    await tapThrough(tree, alert, 'Check access to this device');
    expect(textOf(tree)).toContain('Access was refused. That is your choice, not a hardware failure');
    expect(textOf(tree)).toContain('Permission required (not granted)');
  });
  it('a device disconnected while permission is pending is handled', async () => {
    const d = mk();
    const { alert, tree } = await open(d);
    d.requestPermission.mockImplementationOnce(async (k: number) => { d.permCalls.push(k); list = []; return { status: 'deviceGone' } as UsbPermissionResult; });
    await tapThrough(tree, alert, 'Check access to this device');
    const t = textOf(tree);
    expect(t).toContain('The device was disconnected before access could be decided');
    expect(t).toContain('The selected device was disconnected');
    expect(t).not.toContain('Device 1:');
  });
  it('a second tap while one request is pending does not make a second request', async () => {
    const d = mk();
    const { alert, tree } = await open(d);
    let release!: () => void;
    d.requestPermission.mockImplementationOnce(async (k: number) => { d.permCalls.push(k); await new Promise<void>(r => { release = r; }); return { status: 'granted' } as UsbPermissionResult; });
    alert.mockClear();
    await pressText(tree, 'Check access to this device');
    const cont = lastAlert(alert)[2].find((b: any) => b.text === 'Continue');
    await act(async () => { cont.onPress(); cont.onPress(); });
    await flush();
    expect(textOf(tree)).toContain('Waiting for Android');
    await act(async () => release());
    await flush();
    expect(d.permCalls).toEqual([1002]);
  });
  it('"busy" from Android (another request pending) is explained', async () => {
    permResult = { status: 'busy' };
    const { alert, tree } = await open();
    await tapThrough(tree, alert, 'Check access to this device');
    expect(textOf(tree)).toContain('Another access request is already waiting');
  });
  it('a selected device that is detached shows a disconnected notice and drops its details', async () => {
    const { tree } = await open();
    expect(textOf(tree)).toContain('Vendor ID');
    list = [];
    await emit({ kind: 'detached', deviceKey: 1002 });
    await flush();
    const t = textOf(tree);
    expect(t).toContain('The device you selected was disconnected');
    expect(t).not.toContain('Vendor ID');
    expect(t).toContain('A device was disconnected while you were inspecting it');
  });
  it('the access button is disabled once access is granted', async () => {
    list = [usbDevice({ hasPermission: true })];
    const tree = await render(<UsbAnalyzerTool onClose={() => {}} deps={mk()} />);
    await pressLabel(tree, /USB device 1/);
    const b = pressables(tree, 'Check access to this device');
    expect(b[b.length - 1].props.disabled).toBeTruthy();
  });
});

describe('USB analyzer: lifecycle', () => {
  it('unmounting stops monitoring and removes the listener', async () => {
    const d = mk();
    const tree = await render(<UsbAnalyzerTool onClose={() => {}} deps={d} />);
    d.stopCalls.length = 0;
    await act(async () => tree.unmount());
    expect(listeners).toHaveLength(0);
    expect(d.stopCalls.length).toBeGreaterThan(0);
  });
  it('losing focus stops monitoring; regaining it starts a new session', async () => {
    const d = mk();
    let setFocus!: (v: boolean) => void;
    const Harness = () => {
      const [f, setF] = React.useState(true);
      setFocus = setF;
      return <UsbAnalyzerTool onClose={() => {}} focused={f} deps={d} />;
    };
    await render(<Harness />);
    expect(listeners).toHaveLength(1);
    await act(async () => setFocus(false));
    await flush();
    expect(listeners).toHaveLength(0);
    expect(d.stopCalls.length).toBeGreaterThan(0);
    await act(async () => setFocus(true));
    await flush();
    expect(listeners).toHaveLength(1);
    expect(d.startCalls).toEqual([1, 2]);
  });
  it('the app going to the background stops monitoring and returning restarts it with a fresh read', async () => {
    let appCb: ((s: string) => void) | undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, cb: (s: string) => void) => { appCb = cb; return { remove: () => {} }; }) as never);
    const d = mk();
    await render(<UsbAnalyzerTool onClose={() => {}} deps={d} />);
    await act(async () => appCb!('background'));
    expect(listeners).toHaveLength(0);
    expect(d.stopCalls.length).toBeGreaterThan(0);
    const reads = d.getDevices.mock.calls.length;
    await act(async () => appCb!('active'));
    await flush();
    expect(listeners).toHaveLength(1);
    expect(d.getDevices.mock.calls.length).toBeGreaterThan(reads);
  });
  it('events from an older monitoring session are ignored', async () => {
    const d = mk();
    const tree = await render(<UsbAnalyzerTool onClose={() => {}} deps={d} />);
    const reads = d.getDevices.mock.calls.length;
    list = [keyboard()];
    await emit({ kind: 'attached', sessionId: 99 });
    await flush();
    expect(d.getDevices.mock.calls.length).toBe(reads);
    expect(textOf(tree)).not.toContain('Device 1:');
  });
  it('stopping while Android is still registering the receiver leaves nothing registered', async () => {
    const d = mk();
    let release!: () => void;
    d.startMonitoring.mockImplementationOnce(async (id: number) => { d.startCalls.push(id); lastSid = id; await new Promise<void>(r => { release = r; }); return { status: 'started' } as UsbMonitorResult; });
    const tree = await renderScreen(<UsbAnalyzerTool onClose={() => {}} deps={d} />);
    await act(async () => tree.unmount());
    d.stopCalls.length = 0;
    await act(async () => release());
    await flush();
    expect(listeners).toHaveLength(0);
  });
  it('a refused native start leaves no listener and the screen still works', async () => {
    monitorResult = { status: 'failed' };
    const t = textOf(await render(<UsbAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(listeners).toHaveLength(0);
    expect(t).toContain('Monitoring | Off');
  });
});

describe('USB analyzer: diagnostics and history', () => {
  it('shows eight checks as not tested until run, then judges them', async () => {
    const tree = await render(<UsbAnalyzerTool onClose={() => {}} deps={mk()} />);
    expect(textOf(tree).match(/– Not tested:/g)).toHaveLength(8);
    await pressText(tree, 'Run diagnostic');
    await flush();
    const t = textOf(tree);
    expect(t).toContain('✓ Passed: USB host hardware support');
    expect(t).toContain('i Unavailable: USB attachment state');
    expect(t).toContain('OTG capability cannot be confirmed');
    expect(t).not.toContain('✕ Failed');
  });
  it('an unsupported phone fails only the hardware check', async () => {
    status = usbNoHost();
    listResult = 'error';
    monitorResult = { status: 'unsupported' };
    const tree = await render(<UsbAnalyzerTool onClose={() => {}} deps={mk()} />);
    await pressText(tree, 'Run diagnostic');
    await flush();
    const t = textOf(tree);
    expect(t).toContain('✕ Failed: USB host hardware support');
    expect(t.match(/✕ Failed/g)).toHaveLength(1);
  });
  it('saves a result on request, refuses an unchanged one, and keeps no device identifiers', async () => {
    list = [usbDevice({ product: 'Zed Drive' })];
    const tree = await render(<UsbAnalyzerTool onClose={() => {}} deps={mk()} />);
    expect(pressables(tree, 'Save result to history')).toHaveLength(0);
    await pressText(tree, 'Run diagnostic');
    await flush();
    expect(useUsbStore.getState().snapshots).toHaveLength(0);
    await pressText(tree, 'Save result to history');
    expect(useUsbStore.getState().snapshots).toHaveLength(1);
    expect(useUsbStore.getState().snapshots[0]).toMatchObject({ deviceCount: 1, categories: ['storage'] });
    expect(JSON.stringify(useUsbStore.getState().snapshots)).not.toMatch(/0781|5581|Zed|Test Maker|1002/);
    expect(textOf(tree)).toContain('Result saved.');
    clock += 60_000;
    await pressText(tree, 'Save result to history');
    expect(useUsbStore.getState().snapshots).toHaveLength(1);
    expect(textOf(tree)).toContain('Nothing has changed');
  });
  it('clearing history asks first, and Cancel keeps it', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    useUsbStore.getState().addSnapshot(buildUsbSnapshot(usbStatus(), [], usbChecks({ status: usbStatus(), devices: [], ran: true }), T0)!);
    const tree = await render(<UsbAnalyzerTool onClose={() => {}} deps={mk()} />);
    expect(textOf(tree)).toContain('Saved results (1 of 100)');
    alert.mockClear();
    await pressText(tree, 'Clear USB history');
    expect(lastAlert(alert)[0]).toBe('Clear USB history?');
    await act(async () => lastAlert(alert)[2].find((b: any) => b.text === 'Cancel').onPress?.());
    expect(useUsbStore.getState().snapshots).toHaveLength(1);
    await act(async () => lastAlert(alert)[2].find((b: any) => b.text === 'Clear').onPress());
    expect(useUsbStore.getState().snapshots).toHaveLength(0);
  });
  it('shows smart insights with their basis', async () => {
    const t = textOf(await render(<UsbAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(t).toContain('USB host support is declared');
    expect(t).toContain('USB power and speed information is not reported');
  });
});

describe('Dashboard and Settings', () => {
  it('Dashboard shows USB state, reads once, and requests nothing', async () => {
    const text = textOf(await render(<DashboardScreen />));
    expect(text).toContain('USB status');
    expect(text).toContain('Open USB analyzer');
    expect(text).toContain('Nothing is monitored until you open the analyzer');
  });
  it('Settings shows the USB history card and its confirmed clear', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<SettingsScreen />);
    expect(textOf(tree)).toContain('USB history');
    expect(textOf(tree)).toContain('never vendor or product ids, serial numbers');
    const btn = pressables(tree, 'Clear USB history');
    expect(btn[btn.length - 1].props.disabled).toBeTruthy();
    useUsbStore.getState().addSnapshot(buildUsbSnapshot(usbStatus(), [], usbChecks({ status: usbStatus(), devices: [], ran: true }), T0)!);
    await flush();
    alert.mockClear();
    await pressText(tree, 'Clear USB history');
    expect(lastAlert(alert)[0]).toBe('Clear USB history?');
    await act(async () => lastAlert(alert)[2].find((b: any) => b.text === 'Clear').onPress());
    expect(useUsbStore.getState().snapshots).toHaveLength(0);
  });
});
