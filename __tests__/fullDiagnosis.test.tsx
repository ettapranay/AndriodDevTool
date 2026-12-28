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
jest.mock('../src/native/networkInfo', () => ({ getNetworkInfo: jest.fn(), getWifiIdentity: jest.fn() }));
jest.mock('../src/native/sensorInfo', () => ({ getSensors: jest.fn(), startSensor: jest.fn(), stopSensor: jest.fn(), onSensorEvent: jest.fn() }));
jest.mock('../src/native/sensorProbe', () => ({ probeSensors: jest.fn() }));

import { FullDiagnosisScreen } from '../src/screens/FullDiagnosisScreen';
import { DiagnosisDeps } from '../src/hooks/useFullDiagnosis';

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
