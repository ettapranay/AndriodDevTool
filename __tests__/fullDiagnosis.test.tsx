import React from 'react';
import { act } from 'react-test-renderer';
import { renderScreen, textOf } from '../testUtils/helpers';

// Native wrappers are mocked only so the modules can be imported; the tests inject fake data through `deps`.
jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  getAppInfo: () => null,
}));
jest.mock('../src/native/batteryInfo', () => ({ getBatteryInfo: jest.fn() }));
jest.mock('../src/native/cameraInfo', () => ({ getCameras: jest.fn() }));
jest.mock('../src/native/cpuInfo', () => ({ getCpuStatic: jest.fn(), getCpuSample: jest.fn() }));
jest.mock('../src/native/deviceInfo', () => ({ getStaticInfo: jest.fn(), getLiveStatus: jest.fn() }));
jest.mock('../src/native/displayInfo', () => ({ getDisplayInfo: jest.fn() }));
jest.mock('../src/native/memoryInfo', () => ({ getMemoryInfo: jest.fn() }));
jest.mock('../src/native/networkTest', () => ({ dnsTest: jest.fn(), latencyTest: jest.fn(), gatewayTest: jest.fn(), downloadTest: jest.fn(), uploadTest: jest.fn(), cancelTests: jest.fn() }));
jest.mock('../src/native/networkInfo', () => ({ getNetworkInfo: jest.fn(() => Promise.resolve(null)), getWifiIdentity: jest.fn() }));
jest.mock('../src/native/sensorInfo', () => ({ getSensors: jest.fn(), startSensor: jest.fn(), stopSensor: jest.fn(), onSensorEvent: jest.fn() }));
jest.mock('../src/native/sensorProbe', () => ({ probeSensors: jest.fn() }));

import { FullDiagnosisScreen } from '../src/screens/FullDiagnosisScreen';
import { DiagnosisDeps } from '../src/hooks/useFullDiagnosis';
import { useHealthStore } from '../src/store/healthStore';

// The health history is one shared store; every test starts with it empty.
beforeEach(() => useHealthStore.setState({ snapshots: [] }));

const flush = async () => {
  for (let i = 0; i < 12; i++) await act(async () => { await new Promise<void>(r => setImmediate(() => r())); });
};

const pressText = async (tree: any, text: string) => {
  const nodes = tree.root.findAll((n: any) => typeof n.props.onPress === 'function' && n.findAll((c: any) => c.children?.includes?.(text)).length > 0);
  expect(nodes.length).toBeGreaterThan(0);
  await act(async () => nodes[nodes.length - 1].props.onPress());
};

const goodDeps = (over: Partial<DiagnosisDeps> = {}): DiagnosisDeps => ({
  getStaticInfo: async () => ({ manufacturer: 'Acme', model: 'X1', androidVersion: '15', apiLevel: 35, securityPatch: '2026-10-01', is64Bit: true, supportedAbis: ['arm64-v8a'] }) as any,
  getCpuStatic: async () => ({ cores: [{ index: 0 }], features: [], supportedAbis: [], is64Bit: true, cpuinfoReadable: true }) as any,
  getCpuSample: jest.fn()
    .mockResolvedValueOnce({ timestampUs: 0, cores: [{ index: 0, curKhz: 1, idleUs: 0 }], thermalStatus: 'none', thermalHeadroom: null })
    .mockResolvedValue({ timestampUs: 1_000_000, cores: [{ index: 0, curKhz: 1, idleUs: 500_000 }], thermalStatus: 'none', thermalHeadroom: null }) as any,
  getBatteryInfo: async () => ({ percent: 80, status: 'discharging', health: 'good', temperatureC: 30, voltageMv: 4000, cycleCount: null, chargeCounterUah: null, stateOfHealthPercent: null }) as any,
  getMemoryInfo: async () => ({ totalRamBytes: 4e9, availableRamBytes: 2e9, lowMemory: false, isLowRamDevice: false, procMeminfoKb: null, volumes: [{ kind: 'internal', totalBytes: 100e9, availableBytes: 50e9 }] }) as any,
  getNetworkInfo: async () => ({ airplaneMode: false, wifiEnabled: true, connected: true, transports: ['wifi'], hasInternet: true, validated: true, onWifi: true, wifi: { rssiDbm: -50 }, cellular: null, link: null }) as any,
  getDisplayInfo: async () => ({ widthPx: 720, heightPx: 1640, densityDpi: 272, refreshRate: 60, modes: [], hdrTypes: [], brightness: 100 }) as any,
  getCameras: async () => [{ id: '0', facing: 1, maxJpeg: { width: 4000, height: 3000 }, pixelArray: null, flash: true }] as any,
  getSensors: async () => [{ id: 0, type: 1, reportingMode: 0, isDynamic: false, name: 'acc', stringType: 'android.sensor.accelerometer' }] as any,
  probeSensors: async () => [{ id: 0, status: 'started', events: 30, allFinite: true }],
  now: () => Date.parse('2026-12-23T10:00:00Z'),
  sleep: async () => {},
  ...over,
});

describe('Full diagnosis screen', () => {
  it('runs every check on open and shows the overall result and each check', async () => {
    const tree = await renderScreen(<FullDiagnosisScreen onClose={() => {}} deps={goodDeps()} />);
    await flush();
    const text = textOf(tree);
    for (const t of ['Software and security patch', 'Processor (CPU)', 'Battery', 'Memory (RAM)', 'Storage', 'Network', 'Display', 'Cameras', 'Sensors']) {
      expect(text).toContain(t);
    }
    expect(text).toContain('Everything that could be checked passed');
    expect(text).toContain('9 passed');
    expect(text).toContain('cannot find every fault'); // the honesty note
    expect(text).toContain('You have not run any hardware tests yet.');
  });

  it('keeps going when one read throws, and marks only that check unavailable', async () => {
    const deps = goodDeps({ getBatteryInfo: async () => { throw new Error('battery service died'); } });
    const tree = await renderScreen(<FullDiagnosisScreen onClose={() => {}} deps={deps} />);
    await flush();
    const text = textOf(tree);
    expect(text).toContain('This check could not run: battery service died');
    expect(text).toContain('8 passed');
    expect(text).toContain('1 unavailable');
    expect(text).toContain('could not be completed');
  });

  it('shows warnings and failures from real-looking data', async () => {
    const deps = goodDeps({
      getBatteryInfo: async () => ({ percent: 80, status: 'discharging', health: 'overheat', temperatureC: 30, voltageMv: 4000 }) as any,
      getNetworkInfo: async () => ({ airplaneMode: true, wifiEnabled: false, connected: false, transports: [], onWifi: false, wifi: null, cellular: null, link: null }) as any,
    });
    const tree = await renderScreen(<FullDiagnosisScreen onClose={() => {}} deps={deps} />);
    await flush();
    const text = textOf(tree);
    expect(text).toContain('1 problem found');
    expect(text).toContain('1 failed');
    expect(text).toContain('1 warning');
  });

  it('expands a check to show its readings', async () => {
    const tree = await renderScreen(<FullDiagnosisScreen onClose={() => {}} deps={goodDeps()} />);
    await flush();
    expect(textOf(tree)).not.toContain('Total RAM');
    await pressText(tree, 'Memory (RAM)');
    expect(textOf(tree)).toContain('Total RAM');
  });

  it('can be cancelled mid-run and does not count unfinished checks as passed', async () => {
    const never = () => new Promise<any>(() => {});
    const tree = await renderScreen(<FullDiagnosisScreen onClose={() => {}} deps={goodDeps({ getBatteryInfo: never })} />);
    await flush();
    expect(textOf(tree)).toContain('Checking your phone...');
    await pressText(tree, 'Cancel');
    const text = textOf(tree);
    expect(text).toContain('You stopped the diagnosis');
    expect(text).toContain('not counted as passed');
    expect(text).not.toContain('Everything that could be checked passed');
  });

  it('can run again after finishing', async () => {
    const deps = goodDeps();
    const tree = await renderScreen(<FullDiagnosisScreen onClose={() => {}} deps={deps} />);
    await flush();
    await pressText(tree, 'Run again');
    await flush();
    expect(textOf(tree)).toContain('Everything that could be checked passed');
  });
});

describe('Full diagnosis: saving to the health history', () => {
  /** A clock that moves on a minute every time it is read, so two runs never share a timestamp. */
  const ticking = () => {
    let t = Date.parse('2026-12-23T10:00:00Z');
    return () => (t += 60_000);
  };
  const saved = () => useHealthStore.getState().snapshots;

  it('saves one snapshot when a diagnosis completes, with the real readings and the result summary', async () => {
    const tree = await renderScreen(<FullDiagnosisScreen onClose={() => {}} deps={goodDeps({ now: ticking() })} />);
    await flush();
    expect(textOf(tree)).toContain('9 passed');
    expect(saved()).toHaveLength(1);
    const s = saved()[0];
    expect(s.source).toBe('diagnosis');
    expect(s).toMatchObject({ batteryPercent: 80, batteryTempC: 30, ramAvailablePercent: 50, storageUsedPercent: 50, thermal: 'none', chargeStatus: 'discharging' });
    expect(s.diagnosis).toMatchObject({ overall: 'passed', counts: { passed: 9, warning: 0, failed: 0, unavailable: 0 } });
    expect(Object.keys(s.diagnosis!.checks)).toHaveLength(9);
  });

  it('records problems and unavailable checks exactly as the diagnosis reported them', async () => {
    const deps = goodDeps({
      now: ticking(),
      getBatteryInfo: async () => ({ percent: 80, status: 'discharging', health: 'overheat', temperatureC: 30, voltageMv: 4000 }) as any,
      getNetworkInfo: async () => {
        throw new Error('network service died');
      },
    });
    const tree = await renderScreen(<FullDiagnosisScreen onClose={() => {}} deps={deps} />);
    await flush();
    expect(textOf(tree)).toContain('1 failed');
    const d = saved()[0].diagnosis!;
    expect(d.overall).toBe('failed');
    expect(d.counts).toEqual({ passed: 7, warning: 0, failed: 1, unavailable: 1 });
    expect(d.checks.battery).toBe('failed');
    expect(d.checks.network).toBe('unavailable');
    expect(saved()[0].batteryHealth).toBe('overheat');
  });

  it('saves nothing when the diagnosis is cancelled', async () => {
    const never = () => new Promise<any>(() => {});
    const tree = await renderScreen(<FullDiagnosisScreen onClose={() => {}} deps={goodDeps({ now: ticking(), getBatteryInfo: never })} />);
    await flush();
    await pressText(tree, 'Cancel');
    await flush();
    expect(textOf(tree)).toContain('You stopped the diagnosis');
    expect(saved()).toEqual([]);
  });

  it('saves nothing when the screen is closed in the middle of a run', async () => {
    const never = () => new Promise<any>(() => {});
    const tree = await renderScreen(<FullDiagnosisScreen onClose={() => {}} deps={goodDeps({ now: ticking(), getMemoryInfo: never })} />);
    await flush();
    await act(async () => tree.unmount());
    await flush();
    expect(saved()).toEqual([]);
  });

  it('saves a second snapshot when the diagnosis is run again', async () => {
    const tree = await renderScreen(<FullDiagnosisScreen onClose={() => {}} deps={goodDeps({ now: ticking() })} />);
    await flush();
    expect(saved()).toHaveLength(1);
    await pressText(tree, 'Run again');
    await flush();
    expect(saved()).toHaveLength(2);
    expect(saved()[0].at).toBeGreaterThan(saved()[1].at);
  });

  it('does not save the same finished report again when the screen redraws', async () => {
    const tree = await renderScreen(<FullDiagnosisScreen onClose={() => {}} deps={goodDeps({ now: ticking() })} />);
    await flush();
    expect(saved()).toHaveLength(1);
    await pressText(tree, 'Memory (RAM)'); // expands a row: a redraw with the same report
    await pressText(tree, 'Memory (RAM)');
    await flush();
    expect(saved()).toHaveLength(1);
  });

  it('still records the diagnosis when none of the readings can be taken, and the screen is unaffected', async () => {
    const fail = async () => {
      throw new Error('unreadable');
    };
    const deps = goodDeps({ now: ticking(), getBatteryInfo: fail as any, getMemoryInfo: fail as any });
    // the CPU sample is also used by the snapshot: after the diagnosis's own two reads it fails
    deps.getCpuSample = jest.fn().mockResolvedValueOnce({ timestampUs: 0, cores: [], thermalStatus: 'none', thermalHeadroom: null }).mockResolvedValueOnce({ timestampUs: 1, cores: [], thermalStatus: 'none', thermalHeadroom: null }).mockRejectedValue(new Error('unreadable')) as any;
    const tree = await renderScreen(<FullDiagnosisScreen onClose={() => {}} deps={deps} />);
    await flush();
    const text = textOf(tree);
    expect(text).toContain('3 unavailable'); // battery, plus memory and storage (they share one read)
    expect(text).toContain('6 passed');
    expect(saved()).toHaveLength(1);
    expect(saved()[0].batteryPercent).toBeNull();
    expect(saved()[0].na?.batteryPercent).toBe('notReported');
    expect(saved()[0].diagnosis?.counts).toMatchObject({ passed: 6, unavailable: 3 });
  });

  it('a failure to save never changes what the diagnosis screen shows', async () => {
    const original = useHealthStore.getState().addSnapshot;
    useHealthStore.setState({
      addSnapshot: () => {
        throw new Error('disk full');
      },
    });
    try {
      const tree = await renderScreen(<FullDiagnosisScreen onClose={() => {}} deps={goodDeps({ now: ticking() })} />);
      await flush();
      const text = textOf(tree);
      expect(text).toContain('Everything that could be checked passed');
      expect(text).toContain('9 passed');
      expect(saved()).toEqual([]);
    } finally {
      useHealthStore.setState({ addSnapshot: original });
    }
  });

  it('keeps the existing diagnosis screen text unchanged (nothing new is shown)', async () => {
    const tree = await renderScreen(<FullDiagnosisScreen onClose={() => {}} deps={goodDeps({ now: ticking() })} />);
    await flush();
    expect(textOf(tree)).not.toMatch(/health history|snapshot/i);
  });
});
