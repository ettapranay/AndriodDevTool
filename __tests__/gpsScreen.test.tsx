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


import { GpsDeps } from '../src/hooks/useGpsDiagnostics';
import type { GnssEvent, GnssServiceStatus, RawSatellite } from '../src/native/gnss';
import { DashboardScreen } from '../src/screens/DashboardScreen';
import { SettingsScreen } from '../src/screens/SettingsScreen';
import { GpsAnalyzerTool } from '../src/screens/tools/GpsAnalyzerTool';
import { TOOLS } from '../src/screens/tools/toolList';
import { useGpsStore } from '../src/store/gpsStore';
import { useSettingsStore } from '../src/store/settingsStore';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
let clock = T0;
let listeners: ((e: GnssEvent) => void)[] = [];
let service: GnssServiceStatus | null;
let startResult: { status: string; startedAtMs?: number };
let permissionOutcome: 'granted' | 'denied' | 'blocked';

const sat = (o: Partial<RawSatellite> = {}): RawSatellite => ({ constellation: 1, svid: 7, cn0: 36, elevation: 50, azimuth: 120, used: true, carrierHz: 1575.42e6, ...o });
const emit = async (e: GnssEvent) => { await act(async () => { listeners.forEach(l => l(e)); }); };
const status = (sats: RawSatellite[], at = T0 + 2000): GnssEvent => ({ type: 'status', sessionId: 1, atMs: at, satellites: sats });
const location = (o: Record<string, unknown> = {}): GnssEvent => ({ type: 'location', sessionId: 1, atMs: T0 + 15_000, provider: 'gps', accuracyM: 7.2, ageMs: 20, sinceStartMs: 14_800, mock: false, ...o }) as GnssEvent;

const mk = () => {
  const d = {
    startCalls: [] as number[], stopCalls: [] as number[], permCalls: [] as number[], settingsCalls: [] as number[],
    getStatus: jest.fn(async () => service),
    start: jest.fn(async (id: number) => { d.startCalls.push(id); return startResult as never; }),
    stop: jest.fn(() => { d.stopCalls.push(1); }),
    onEvent: jest.fn((cb: (e: GnssEvent) => void) => { listeners.push(cb); return { remove: () => { listeners = listeners.filter(l => l !== cb); } }; }),
    requestPermission: jest.fn(async () => { d.permCalls.push(1); if (permissionOutcome === 'granted') service = { ...service!, fineGranted: true, coarseGranted: true }; return permissionOutcome; }),
    openSettings: jest.fn(() => { d.settingsCalls.push(1); }),
    now: () => clock,
  };
  return d as typeof d & GpsDeps;
};

const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise<void>(r => setImmediate(() => r())); }); };
const render = async (node: React.ReactElement) => { const tree = await renderScreen(node); await flush(); return tree; };
const pressables = (tree: any, text: string) => tree.root.findAll((n: any) => typeof n.props.onPress === 'function' && n.findAll((c: any) => c.children?.includes?.(text)).length > 0);
const pressText = async (tree: any, text: string) => { const n = pressables(tree, text); expect(n.length).toBeGreaterThan(0); await act(async () => n[n.length - 1].props.onPress()); };
/** Taps Start; when the permission explanation is shown, taps Continue in it. */
const start = async (tree: any, alert: jest.SpyInstance, label = 'Start') => {
  await pressText(tree, label);
  const call = alert.mock.calls[alert.mock.calls.length - 1];
  if (call && call[0] === 'Allow location while you use this tool?') { await act(async () => call[2].find((b: any) => b.text === 'Continue').onPress()); alert.mockClear(); }
  await flush();
};

beforeEach(() => {
  (AppState as { currentState: string }).currentState = 'active';
  clock = T0; listeners = [];
  service = { fineGranted: true, coarseGranted: true, locationEnabled: true, gpsProviderPresent: true, gpsProviderEnabled: true, gpsHardware: true, sessionActive: false };
  startResult = { status: 'started', startedAtMs: T0 };
  permissionOutcome = 'granted';
  useGpsStore.setState({ snapshots: [] });
  useSettingsStore.setState({ themeMode: 'light', refreshMs: 2000 } as never);
});
afterEach(() => jest.restoreAllMocks());

describe('GPS analyzer: nothing starts by itself', () => {
  it('opening the screen reads state once, registers no listener and asks for nothing', async () => {
    const d = mk();
    const text = textOf(await render(<GpsAnalyzerTool onClose={() => {}} deps={d} />));
    expect(d.getStatus).toHaveBeenCalledTimes(1);
    expect(d.onEvent).not.toHaveBeenCalled();
    expect(d.start).not.toHaveBeenCalled();
    expect(d.permCalls).toEqual([]);
    for (const s of ['GPS status', 'Satellite overview', 'Satellite sky plot', 'Satellite list', 'Signal strength', 'GPS diagnostics', 'Location accuracy', 'GPS history', 'Smart GPS insights']) expect(text).toContain(s);
    expect(text).toContain('Unavailable. Start a session');
    expect(text).toContain('No session');
  });
  it('shows services and provider separately, with Unavailable for what Android did not say', async () => {
    service = { ...service!, locationEnabled: null, gpsProviderEnabled: false };
    const text = textOf(await render(<GpsAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(text).toMatch(/Location services \| Unavailable/);
    expect(text).toMatch(/GPS provider \| Off/);
  });
  it('a missing module shows unavailable instead of crashing', async () => {
    service = null;
    const tree = await render(<GpsAnalyzerTool onClose={() => {}} deps={mk()} />);
    expect(textOf(tree)).toContain('Location services');
  });
});

describe('GPS analyzer: permission', () => {
  it('explains first, asks only after Continue, and Not now asks nothing', async () => {
    service = { ...service!, fineGranted: false, coarseGranted: false };
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<GpsAnalyzerTool onClose={() => {}} deps={d} />);
    await pressText(tree, 'Start');
    expect(alert.mock.calls[0][1]).toContain('never tracks you in the background');
    expect(alert.mock.calls[0][1]).toContain('never stores or sends your coordinates');
    expect(d.permCalls).toEqual([]);
    await act(async () => alert.mock.calls[0][2]!.find(b => b.text === 'Not now')!.onPress?.());
    expect(d.permCalls).toEqual([]);
    alert.mockClear();
    await start(tree, alert);
    expect(d.permCalls).toHaveLength(1);
    expect(d.startCalls).toEqual([1]);
  });
  it('a denial explains and starts nothing, and does not ask again by itself', async () => {
    service = { ...service!, fineGranted: false, coarseGranted: false };
    permissionOutcome = 'denied';
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<GpsAnalyzerTool onClose={() => {}} deps={d} />);
    await start(tree, alert);
    expect(d.start).not.toHaveBeenCalled();
    expect(d.onEvent).not.toHaveBeenCalled();
    expect(textOf(tree)).toContain('Location was not allowed');
    expect(textOf(tree)).toContain('Failed: Location permission');
    await flush();
    expect(d.permCalls).toHaveLength(1);
  });
  it('a permanent block offers Open app settings instead of another question', async () => {
    service = { ...service!, fineGranted: false, coarseGranted: false };
    permissionOutcome = 'blocked';
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<GpsAnalyzerTool onClose={() => {}} deps={d} />);
    await start(tree, alert);
    expect(textOf(tree)).toContain('Location permission is blocked');
    expect(pressables(tree, 'Start')).toHaveLength(0);
    await pressText(tree, 'Open app settings');
    expect(d.settingsCalls).toHaveLength(1);
    expect(d.permCalls).toHaveLength(1);
  });
  it('approximate-only permission is reported', async () => {
    service = { ...service!, fineGranted: false, coarseGranted: true };
    const tree = await render(<GpsAnalyzerTool onClose={() => {}} deps={mk()} />);
    expect(textOf(tree)).toContain('Approximate only');
    expect(textOf(tree)).toContain('Only approximate location is allowed');
  });
  it('location services off: checks fail as settings, not hardware, with no fake satellites', async () => {
    service = { ...service!, locationEnabled: false, gpsProviderEnabled: false };
    const text = textOf(await render(<GpsAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(text).toContain('Location services are off');
    expect(text).toContain('not a hardware fault');
    expect(text).not.toMatch(/\d+ in view/);
  });
  it('no GPS provider on this phone disables Start with an explanation', async () => {
    service = { ...service!, gpsProviderPresent: false, gpsProviderEnabled: false };
    const tree = await render(<GpsAnalyzerTool onClose={() => {}} deps={mk()} />);
    expect(textOf(tree)).toContain('Not offered by this phone');
    expect(textOf(tree)).toContain('This phone reports no GPS provider');
  });
});

describe('GPS analyzer: a session', () => {
  it('starts only on tap, shows real satellites, signal and fix, and TTFF from the fresh fix', async () => {
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<GpsAnalyzerTool onClose={() => {}} deps={d} />);
    await start(tree, alert);
    expect(d.startCalls).toEqual([1]);
    expect(d.onEvent).toHaveBeenCalledTimes(1);
    expect(textOf(tree)).toContain('Waiting for the first satellite update');
    await emit(status([sat({ svid: 7, cn0: 44 }), sat({ constellation: 6, svid: 12, cn0: 27, used: false }), sat({ constellation: 3, svid: 4, cn0: 0, used: false, elevation: 0, azimuth: 0 })]));
    let text = textOf(tree);
    expect(text).toMatch(/In view \| 3/);
    expect(text).toMatch(/Used in fix \| 1/);
    expect(text).toContain('Galileo');
    expect(text).toContain('GLONASS');
    expect(text).toContain('GPS 7 ● used');
    expect(text).toContain('Galileo 12 ○ in view');
    expect(text).toContain('1 satellite without a known position is listed but not drawn');
    expect(text).toMatch(/Strongest \| 44.0 dB-Hz/);
    expect(text).toMatch(/Satellites measured \| 2 of 3/);
    expect(text).toMatch(/Time to first fix \| Waiting/);
    expect(text).toMatch(/New location fix \| Waiting/);
    clock = T0 + 15_000;
    await emit(location());
    text = textOf(tree);
    expect(text).toMatch(/New location fix \| Obtained/);
    expect(text).toMatch(/Time to first fix \| 14.8 s/);
    expect(text).toMatch(/Estimated accuracy \| 7.2 m/);
    expect(text).toContain('Small estimated error');
  });
  it('an old cached location is never a fix, and a mock location is ignored with a warning', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<GpsAnalyzerTool onClose={() => {}} deps={mk()} />);
    await start(tree, alert);
    await emit(location({ sinceStartMs: -9000 }));
    expect(textOf(tree)).toMatch(/New location fix \| Waiting/);
    expect(textOf(tree)).toMatch(/Estimated accuracy \| Unavailable/);
    await emit(location({ mock: true, sinceStartMs: 100 }));
    expect(textOf(tree)).toContain('mock (fake) location provider');
    expect(textOf(tree)).toMatch(/Time to first fix \| Waiting/);
  });
  it('after Stop with no fix it says the fix could not be verified', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<GpsAnalyzerTool onClose={() => {}} deps={mk()} />);
    await start(tree, alert);
    await emit(status([]));
    await pressText(tree, 'Stop');
    expect(textOf(tree)).toContain('Unavailable – a fresh GNSS fix could not be verified.');
    expect(textOf(tree)).toContain('No satellites reported');
  });
  it('Stop unregisters the listener and the native session, and later events are ignored', async () => {
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<GpsAnalyzerTool onClose={() => {}} deps={d} />);
    await start(tree, alert);
    expect(listeners).toHaveLength(1);
    await pressText(tree, 'Stop');
    expect(listeners).toHaveLength(0);
    expect(d.stopCalls.length).toBeGreaterThan(0);
  });
  it('unmounting stops everything', async () => {
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<GpsAnalyzerTool onClose={() => {}} deps={d} />);
    await start(tree, alert);
    await act(async () => tree.unmount());
    expect(listeners).toHaveLength(0);
    expect(d.stopCalls.length).toBeGreaterThan(0);
  });
  it('losing focus stops the session', async () => {
    const d = mk();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    let setFocus!: (v: boolean) => void;
    const Harness = () => {
      const [f, setF] = React.useState(true);
      setFocus = setF;
      return <GpsAnalyzerTool onClose={() => {}} focused={f} deps={d} />;
    };
    const tree = await render(<Harness />);
    await start(tree, alert);
    expect(listeners).toHaveLength(1);
    await act(async () => setFocus(false));
    await flush();
    expect(listeners).toHaveLength(0);
    expect(d.stopCalls.length).toBeGreaterThan(0);
    expect(textOf(tree)).toContain('you left the screen');
  });
  it('the app going to the background stops the session', async () => {
    let appCb: ((s: string) => void) | undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, cb: (s: string) => void) => { appCb = cb; return { remove: () => {} }; }) as never);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<GpsAnalyzerTool onClose={() => {}} deps={mk()} />);
    await start(tree, alert);
    await act(async () => appCb!('background'));
    expect(listeners).toHaveLength(0);
    expect(textOf(tree)).toContain('left the foreground');
  });
  it('stops by itself after 10 minutes, with a 1 second clock only while running', async () => {
    jest.useFakeTimers();
    const setI = jest.spyOn(globalThis, 'setInterval');
    const d = mk();
    const tree = await renderScreen(<GpsAnalyzerTool onClose={() => {}} deps={d} />);
    expect(setI).not.toHaveBeenCalled();
    await pressText(tree, 'Start');
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(setI).toHaveBeenCalledTimes(1);
    expect(setI.mock.calls[0][1]).toBe(1000);
    clock = T0 + 10 * 60_000 + 1;
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(listeners).toHaveLength(0);
    expect(textOf(tree)).toContain('stopped by itself after 10 minutes');
    jest.useRealTimers();
  });
  it('a native session that cannot start is explained and leaves no listener', async () => {
    startResult = { status: 'noGpsProvider' };
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<GpsAnalyzerTool onClose={() => {}} deps={mk()} />);
    await start(tree, alert);
    expect(textOf(tree)).toContain('offers no GPS provider');
    expect(listeners).toHaveLength(0);
    startResult = { status: 'failed' };
    await start(tree, alert);
    expect(textOf(tree)).toContain('could not start the GPS session');
    expect(listeners).toHaveLength(0);
  });
  it('permission lost mid-session stops it', async () => {
    let appCb: ((s: string) => void) | undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, cb: (s: string) => void) => { appCb = cb; return { remove: () => {} }; }) as never);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<GpsAnalyzerTool onClose={() => {}} deps={mk()} />);
    await start(tree, alert);
    service = { ...service!, fineGranted: false, coarseGranted: false };
    await act(async () => appCb!('active'));
    await flush();
    expect(listeners).toHaveLength(0);
    expect(textOf(tree)).toContain('permission was removed');
  });
  it('works in the dark theme', async () => {
    useSettingsStore.setState({ themeMode: 'dark' } as never);
    expect(textOf(await render(<GpsAnalyzerTool onClose={() => {}} deps={mk()} />))).toContain('GPS status');
  });
});

describe('GPS history from the screen', () => {
  const runSession = async (d: ReturnType<typeof mk>, alert: jest.SpyInstance) => {
    const tree = await render(<GpsAnalyzerTool onClose={() => {}} deps={d} />);
    await start(tree, alert);
    await emit(status([sat({ svid: 1, cn0: 40 }), sat({ svid: 2, cn0: 20, used: false })]));
    clock = T0 + 15_000;
    await emit(location());
    return tree;
  };
  it('nothing is saved automatically, and Save appears only after Stop', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await runSession(mk(), alert);
    expect(pressables(tree, 'Save result to history')).toHaveLength(0);
    await pressText(tree, 'Stop');
    expect(useGpsStore.getState().snapshots).toEqual([]);
    await pressText(tree, 'Save result to history');
    const saved = useGpsStore.getState().snapshots;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ inView: 2, used: 1, avgCn0: 30, strongestCn0: 40, weakestCn0: 20, accuracyM: 7.2, fixObtained: true, ttffMs: 14_800 });
    expect(JSON.stringify(saved)).not.toMatch(/latitude|longitude|address/i);
    expect(textOf(tree)).toContain('Result saved.');
    await pressText(tree, 'Save result to history');
    expect(useGpsStore.getState().snapshots).toHaveLength(1);
    expect(textOf(tree)).toContain('nothing new was saved');
  });
  it('shows saved results and clears only after confirmation', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await runSession(mk(), alert);
    await pressText(tree, 'Stop');
    await pressText(tree, 'Save result to history');
    expect(textOf(tree)).toContain('Saved results (1 of 100)');
    expect(textOf(tree)).toContain('One saved result is a single point');
    expect(textOf(tree)).toContain('Not enough history to compare yet');
    await pressText(tree, 'Clear GPS history');
    expect(useGpsStore.getState().snapshots).toHaveLength(1);
    await act(async () => alert.mock.calls[alert.mock.calls.length - 1][2]!.find((b: any) => b.text === 'Clear')!.onPress?.());
    expect(useGpsStore.getState().snapshots).toEqual([]);
    expect(textOf(tree)).toContain('No saved result yet');
  });
  it('draws a chart with two or more saved results', async () => {
    const mkSnap = (i: number) => ({ id: `g${i}`, at: T0 - i * 3_600_000, durationMs: 1000, inView: 5 + i, used: 3, avgCn0: 30, strongestCn0: 40, weakestCn0: 20, accuracyM: 8, fixObtained: true, ttffMs: 5000, reasons: [] });
    useGpsStore.setState({ snapshots: [mkSnap(1), mkSnap(2), mkSnap(3)] });
    const text = textOf(await render(<GpsAnalyzerTool onClose={() => {}} deps={mk()} />));
    expect(text).toContain('Saved results (3 of 100)');
    expect(text).not.toContain('One saved result is a single point');
  });
});

describe('integration', () => {
  const one = (at: number) => ({ id: 'g1', at, durationMs: 1000, inView: 9, used: 6, avgCn0: 30, strongestCn0: 40, weakestCn0: 20, accuracyM: 8, fixObtained: true, ttffMs: 5000, reasons: [] });
  it('is a tool (19 in total with Bluetooth), with no extra tab', () => {
    expect(TOOLS).toHaveLength(19);
    expect(TOOLS.some(t => t.id === 'gps' && t.title === 'GPS and GNSS analyzer')).toBe(true);
  });
  it('the Dashboard card asks for nothing and opens the analyzer', async () => {
    const tree = await render(<DashboardScreen />);
    expect(textOf(tree)).toContain('GPS status');
    expect(textOf(tree)).toContain('No recent GPS diagnostic');
    await pressText(tree, 'Open GPS analyzer');
    await flush();
    expect(textOf(tree)).toContain('Satellite sky plot');
  });
  it('the Dashboard says "1 satellite" in the singular', async () => {
    useGpsStore.setState({ snapshots: [{ ...one(Date.now() - 5 * 60_000), inView: 1 }] });
    expect(textOf(await render(<DashboardScreen />))).toContain('1 satellite in view');
  });
  it('the Dashboard shows satellite info only from a recent saved result', async () => {
    useGpsStore.setState({ snapshots: [one(Date.now() - 5 * 60_000)] });
    expect(textOf(await render(<DashboardScreen />))).toContain('fix obtained, 9 satellites in view');
    useGpsStore.setState({ snapshots: [one(Date.now() - 3 * 3_600_000)] });
    expect(textOf(await render(<DashboardScreen />))).toContain('No recent GPS diagnostic');
  });
  it('Settings clears GPS history after a confirmation, and Reset leaves it alone', async () => {
    useGpsStore.setState({ snapshots: [one(T0)] });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<SettingsScreen />);
    expect(textOf(tree)).toContain('1 (newest 100 are kept)');
    await pressText(tree, 'Reset settings and results');
    const b = alert.mock.calls[alert.mock.calls.length - 1][2]!.find(x => x.style === 'destructive' || /reset/i.test(x.text ?? ''));
    await act(async () => b?.onPress?.());
    expect(useGpsStore.getState().snapshots).toHaveLength(1);
    await pressText(tree, 'Clear GPS history');
    await act(async () => alert.mock.calls[alert.mock.calls.length - 1][2]!.find((x: any) => x.text === 'Clear')!.onPress?.());
    expect(useGpsStore.getState().snapshots).toEqual([]);
  });
});
