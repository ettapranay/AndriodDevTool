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



import { NfcDeps } from '../src/hooks/useNfcDiagnostics';
import type { NfcEvent, NfcScanStartResult, NfcStatus } from '../src/native/nfcInfo';
import { DashboardScreen } from '../src/screens/DashboardScreen';
import { SettingsScreen } from '../src/screens/SettingsScreen';
import { NfcAnalyzerTool } from '../src/screens/tools/NfcAnalyzerTool';
import { TOOLS } from '../src/screens/tools/toolList';
import { useNfcStore } from '../src/store/nfcStore';
import { useSettingsStore } from '../src/store/settingsStore';
import { nfcNone, nfcOff, nfcStatus } from '../testUtils/nfcFixtures';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
let clock = T0;
let listeners: ((e: NfcEvent) => void)[] = [];
let status: NfcStatus | null;
let startResult: NfcScanStartResult;
let settingsResult: 'opened' | 'unavailable';

const emit = async (e: NfcEvent) => { await act(async () => { listeners.forEach(l => l(e)); }); };
const tagEv = (o: Record<string, unknown> = {}): NfcEvent => ({ type: 'tag', scanId: 1, atMs: 1, techs: ['NfcA', 'Ndef'], ndef: { ndefType: 'org.nfcforum.ndef.type2', maxSize: 137, writable: false, records: ['wellKnownUri'], usedBytes: 20 }, formatable: false, mifareClassicSize: null, isoDep: false, ...o } as NfcEvent);

const mk = () => {
  const d = {
    startCalls: [] as number[], stopCalls: [] as number[], settingsCalls: [] as number[],
    getStatus: jest.fn(async () => status),
    startScan: jest.fn(async (id: number) => { d.startCalls.push(id); return startResult; }),
    stopScan: jest.fn(() => { d.stopCalls.push(1); }),
    onEvent: jest.fn((cb: (e: NfcEvent) => void) => { listeners.push(cb); return { remove: () => { listeners = listeners.filter(l => l !== cb); } }; }),
    openSettings: jest.fn(async () => { d.settingsCalls.push(1); return settingsResult; }),
    now: () => clock,
  };
  return d as typeof d & NfcDeps;
};

const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise<void>(r => setImmediate(() => r())); }); };
const render = async (node: React.ReactElement) => { const tree = await renderScreen(node); await flush(); return tree; };
const pressables = (tree: any, text: string) => tree.root.findAll((n: any) => typeof n.props.onPress === 'function' && n.findAll((c: any) => c.children?.includes?.(text)).length > 0);
const pressText = async (tree: any, text: string) => { const n = pressables(tree, text); expect(n.length).toBeGreaterThan(0); await act(async () => n[n.length - 1].props.onPress()); };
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
  clock = T0; listeners = [];
  status = nfcStatus();
  startResult = { status: 'started', startedAtMs: T0 };
  settingsResult = 'opened';
  useNfcStore.setState({ snapshots: [] });
  useSettingsStore.setState({ themeMode: 'light', refreshMs: 2000 } as never);
});
afterEach(() => jest.restoreAllMocks());

describe('NFC analyzer: nothing starts by itself', () => {
  it('opening the screen reads state once and scans, listens and opens nothing', async () => {
    const d = mk();
    const text = textOf(await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />));
    expect(d.getStatus).toHaveBeenCalledTimes(1);
    expect(d.onEvent).not.toHaveBeenCalled();
    expect(d.startScan).not.toHaveBeenCalled();
    expect(d.openSettings).not.toHaveBeenCalled();
    expect(text).toContain('NFC overview');
    expect(text).toContain('Available: The phone declares NFC hardware');
    expect(text).toContain('Not started');
    expect(text).toContain('Android does not tell apps these');
  });
  it('is the 20th tool (USB follows) with no extra tab', () => {
    expect(TOOLS).toHaveLength(21);
    expect(TOOLS[19]).toMatchObject({ id: 'nfc', title: 'NFC analyzer' });
  });
});

describe('NFC analyzer: hardware states', () => {
  it('unsupported hardware is shown as unsupported, not disabled, and the scan button is unusable', async () => {
    status = nfcNone();
    const d = mk();
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    const text = textOf(tree);
    expect(text).toContain('Unsupported: This phone does not declare NFC hardware');
    expect(text).toContain('unsupported here');
    expect(text).not.toContain('NFC disabled');
    expect(text).not.toContain('Open NFC settings');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const btn = pressables(tree, 'Start NFC scan');
    expect(btn[btn.length - 1].props.disabled).toBeTruthy();
    expect(d.startScan).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
  });
  it('NFC switched off shows "NFC disabled" and a settings button that opens the settings screen on tap only', async () => {
    status = nfcOff();
    const d = mk();
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    expect(textOf(tree)).toContain('NFC disabled');
    expect(d.openSettings).not.toHaveBeenCalled();
    await pressText(tree, 'Open NFC settings');
    await flush();
    expect(d.openSettings).toHaveBeenCalledTimes(1);
    expect(textOf(tree)).toContain('Switch NFC on there');
  });
  it('shows manual steps when the settings screen cannot be opened', async () => {
    status = nfcOff();
    settingsResult = 'unavailable';
    const d = mk();
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    await pressText(tree, 'Open NFC settings');
    await flush();
    expect(textOf(tree)).toContain('Android could not open the NFC settings screen');
    expect(textOf(tree)).toContain('Connected devices');
  });
  it('Refresh picks up a state change made in Android settings', async () => {
    status = nfcOff();
    const d = mk();
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    expect(textOf(tree)).toContain('NFC disabled');
    status = nfcStatus();
    await pressText(tree, 'Refresh');
    await flush();
    expect(textOf(tree)).toContain('NFC is switched on');
  });
  it('says Android did not answer when the status is unavailable', async () => {
    status = null;
    const text = textOf(await render(<NfcAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(text).toContain('Unavailable. Android did not answer');
  });
  it('shows reader mode and capabilities honestly', async () => {
    const text = textOf(await render(<NfcAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(text).toContain('Confirmed only when a scan starts');
    expect(text).toContain('Not measured. Android lists them only for a tag you scan.');
    expect(text).toContain('Not measured. It is visible only on a detected tag.');
    expect(text).toContain('Supported, currently switched off');
  });
});

describe('NFC analyzer: scanning', () => {
  it('explains first, and starts reader mode only after Continue', async () => {
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    alert.mockClear();
    await pressText(tree, 'Start NFC scan');
    expect(d.startScan).not.toHaveBeenCalled();
    const call = lastAlert(alert);
    expect(call[0]).toContain('Scan for an NFC tag');
    expect(call[1]).toMatch(/never reads the tag's identifier or content/);
    expect(call[1]).toMatch(/never opens a link/);
    expect(call[1]).toMatch(/never writes to, formats or emulates/);
    await act(async () => call[2].find((b: any) => b.text === 'Not now').onPress?.());
    await flush();
    expect(d.startScan).not.toHaveBeenCalled();
    await tapThrough(tree, alert, 'Start NFC scan');
    expect(d.startScan).toHaveBeenCalledTimes(1);
    expect(textOf(tree)).toContain('Running');
    expect(listeners).toHaveLength(1);
  });
  it('shows a detected tag with technologies and NDEF metadata but never content or ids', async () => {
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Start NFC scan');
    expect(textOf(tree)).toContain('No tag detected yet');
    await emit(tagEv({ uid: '04A1B2C3', payload: 'https://secret.example' }));
    const text = textOf(tree);
    expect(text).toContain('Detected (1 report this scan)');
    expect(text).toContain('NFC-A (ISO 14443-3A)');
    expect(text).toContain('NFC Forum Type 2');
    expect(text).toContain('Record 1: Well-known: URI (address not shown)');
    expect(text).toContain('Read-only');
    expect(text).toContain('137 bytes');
    expect(text).not.toMatch(/04A1B2C3|secret\.example/);
  });
  it('a tag without NDEF is shown as such, not as a failure', async () => {
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Start NFC scan');
    await emit(tagEv({ ndef: null, techs: ['NfcA'], mifareClassicSize: null }));
    const text = textOf(tree);
    expect(text).toContain('Not present on this tag');
    expect(text).toContain('Unavailable. Android does not expose it for this tag.');
    expect(text).not.toContain('✕ Failed');
  });
  it('warns about ISO-DEP cards and says the app does not talk to them', async () => {
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Start NFC scan');
    await emit(tagEv({ techs: ['IsoDep', 'NfcA'], ndef: null, isoDep: true }));
    expect(textOf(tree)).toContain('does not open or talk to it');
  });
  it('Stop ends the scan, removes the listener and calls native stop', async () => {
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Start NFC scan');
    d.stopCalls.length = 0;
    await pressText(tree, 'Stop NFC scan');
    await flush();
    expect(listeners).toHaveLength(0);
    expect(d.stopCalls.length).toBeGreaterThan(0);
    expect(textOf(tree)).toContain('Stopped');
    expect(textOf(tree)).toContain('No tag was detected');
  });
  it('rapid start/stop leaves nothing registered', async () => {
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    for (let i = 0; i < 3; i++) {
      await tapThrough(tree, alert, i === 0 ? 'Start NFC scan' : 'Start a new NFC scan');
      await pressText(tree, 'Stop NFC scan');
      await flush();
    }
    expect(listeners).toHaveLength(0);
    expect(d.startCalls).toEqual([1, 2, 3]);
  });
  it('prevents a duplicate session when start is triggered twice at once', async () => {
    const d = mk();
    let release!: () => void;
    d.startScan.mockImplementationOnce(async (id: number) => { d.startCalls.push(id); await new Promise<void>(r => { release = r; }); return startResult; });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    alert.mockClear();
    await pressText(tree, 'Start NFC scan');
    const cont = lastAlert(alert)[2].find((b: any) => b.text === 'Continue');
    await act(async () => { cont.onPress(); cont.onPress(); });
    await act(async () => release());
    await flush();
    expect(d.startCalls).toHaveLength(1);
    expect(listeners).toHaveLength(1);
  });
  it('ignores events from an older scan (stale callbacks)', async () => {
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Start NFC scan');
    await emit(tagEv({ scanId: 99 }));
    expect(textOf(tree)).toContain('No tag detected yet');
    expect(textOf(tree)).not.toContain('Detected (');
  });
  it('a scan blocked because NFC is off says why and offers settings, without a failure', async () => {
    status = nfcOff();
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Start NFC scan');
    expect(d.startScan).not.toHaveBeenCalled();
    const text = textOf(tree);
    expect(text).toContain('NFC is switched off. Switch it on in Android settings');
    expect(listeners).toHaveLength(0);
  });
  it('a refused native start leaves no listener and shows the reason', async () => {
    startResult = { status: 'noActivity' };
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Start NFC scan');
    expect(listeners).toHaveLength(0);
    expect(textOf(tree)).toContain('no foreground screen');
  });
  it('NFC being switched off during a scan ends it with an explanation', async () => {
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Start NFC scan');
    await emit({ type: 'ended', scanId: 1, reason: 'nfcDisabled' });
    await flush();
    expect(listeners).toHaveLength(0);
    expect(textOf(tree)).toContain('because NFC was switched off');
  });
  it('the time limit stops the scan by itself, with a 1 second clock only while scanning', async () => {
    jest.useFakeTimers();
    const setI = jest.spyOn(globalThis, 'setInterval');
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await renderScreen(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    expect(setI).not.toHaveBeenCalled();
    alert.mockClear();
    await pressText(tree, 'Start NFC scan');
    await act(async () => { lastAlert(alert)[2].find((b: any) => b.text === 'Continue').onPress(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(setI).toHaveBeenCalledTimes(1);
    expect(setI.mock.calls[0][1]).toBe(1000);
    clock = T0 + 60_001;
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(listeners).toHaveLength(0);
    expect(textOf(tree).match(/stopped by itself after 60 seconds/g)).toHaveLength(1);
    jest.useRealTimers();
  });
  it('unmounting stops the scan and removes the listener', async () => {
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Start NFC scan');
    d.stopCalls.length = 0;
    await act(async () => tree.unmount());
    expect(listeners).toHaveLength(0);
    expect(d.stopCalls.length).toBeGreaterThan(0);
  });
  it('losing focus stops the scan', async () => {
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    let setFocus!: (v: boolean) => void;
    const Harness = () => {
      const [f, setF] = React.useState(true);
      setFocus = setF;
      return <NfcAnalyzerTool onClose={() => {}} focused={f} deps={d} />;
    };
    const tree = await render(<Harness />);
    await tapThrough(tree, alert, 'Start NFC scan');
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
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    await tapThrough(tree, alert, 'Start NFC scan');
    await act(async () => appCb!('background'));
    expect(listeners).toHaveLength(0);
    expect(d.stopCalls.length).toBeGreaterThan(0);
    expect(textOf(tree)).toContain('left the foreground');
  });
});

describe('NFC analyzer: diagnostics and history', () => {
  it('shows eight checks as not tested until run, then judges them', async () => {
    const d = mk();
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    expect(textOf(tree).match(/– Not tested:/g)).toHaveLength(8);
    await pressText(tree, 'Run diagnostic');
    await flush();
    const text = textOf(tree);
    expect(text).toContain('✓ Passed: NFC hardware');
    expect(text).toContain('✓ Passed: Scan readiness');
    expect(text).toContain('– Not tested: Tag detection');
    expect(d.startScan).not.toHaveBeenCalled();
  });
  it('an unsupported phone gets unavailable scan checks, never a failed scan', async () => {
    status = nfcNone();
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={mk()} />);
    await pressText(tree, 'Run diagnostic');
    await flush();
    const text = textOf(tree);
    expect(text).toContain('✕ Failed: NFC hardware');
    expect(text).toContain('i Unavailable: Scan readiness');
    expect(text).not.toContain('Failed: Tag detection');
  });
  it('saves a result on request, refuses an unchanged one, and keeps no tag data', async () => {
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={d} />);
    expect(pressables(tree, 'Save result to history')).toHaveLength(0);
    await tapThrough(tree, alert, 'Start NFC scan');
    await emit(tagEv({ uid: '04A1B2C3' }));
    await pressText(tree, 'Run diagnostic');
    await flush();
    expect(useNfcStore.getState().snapshots).toHaveLength(0);
    await pressText(tree, 'Save result to history');
    expect(useNfcStore.getState().snapshots).toHaveLength(1);
    expect(JSON.stringify(useNfcStore.getState().snapshots)).not.toMatch(/04A1B2C3|NfcA|Ndef"|techs/);
    expect(textOf(tree)).toContain('Result saved.');
    clock += 60_000;
    await pressText(tree, 'Save result to history');
    expect(useNfcStore.getState().snapshots).toHaveLength(1);
    expect(textOf(tree)).toContain('Nothing has changed');
  });
  it('clearing history asks first, and Cancel keeps it', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    useNfcStore.getState().addSnapshot(require('../src/core/nfcHistory').buildNfcSnapshot(nfcStatus(), require('../src/core/nfc').nfcChecks({ status: nfcStatus(), ran: true, scan: require('../src/core/nfc').NO_NFC_SCAN }), T0));
    const tree = await render(<NfcAnalyzerTool onClose={() => {}} deps={mk()} />);
    expect(textOf(tree)).toContain('Saved results (1 of 100)');
    alert.mockClear();
    await pressText(tree, 'Clear NFC history');
    expect(lastAlert(alert)[0]).toBe('Clear NFC history?');
    await act(async () => lastAlert(alert)[2].find((b: any) => b.text === 'Cancel').onPress?.());
    expect(useNfcStore.getState().snapshots).toHaveLength(1);
    await act(async () => lastAlert(alert)[2].find((b: any) => b.text === 'Clear').onPress());
    expect(useNfcStore.getState().snapshots).toHaveLength(0);
  });
  it('shows smart insights with their basis', async () => {
    const text = textOf(await render(<NfcAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(text).toContain('NFC is supported and enabled');
  });
});

describe('Dashboard and Settings', () => {
  it('Dashboard shows NFC state, reads once, and scans nothing', async () => {
    const text = textOf(await render(<DashboardScreen />));
    expect(text).toContain('NFC status');
    expect(text).toContain('Open NFC analyzer');
    expect(text).toContain('Nothing is scanned until you start a scan');
  });
  it('Settings shows the NFC history card and its confirmed clear', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<SettingsScreen />);
    expect(textOf(tree)).toContain('NFC history');
    expect(textOf(tree)).toContain('never tag identifiers');
    const btn = pressables(tree, 'Clear NFC history');
    expect(btn[btn.length - 1].props.disabled).toBeTruthy();
    useNfcStore.getState().addSnapshot(require('../src/core/nfcHistory').buildNfcSnapshot(nfcStatus(), require('../src/core/nfc').nfcChecks({ status: nfcStatus(), ran: true, scan: require('../src/core/nfc').NO_NFC_SCAN }), T0));
    await flush();
    alert.mockClear();
    await pressText(tree, 'Clear NFC history');
    expect(lastAlert(alert)[0]).toBe('Clear NFC history?');
    await act(async () => lastAlert(alert)[2].find((b: any) => b.text === 'Clear').onPress());
    expect(useNfcStore.getState().snapshots).toHaveLength(0);
  });
});
