import {
  CheckResult,
  DEFAULT_FORMATTERS as F,
  errorResult,
  evaluateBattery,
  evaluateCamera,
  evaluateCpu,
  evaluateDisplay,
  evaluateMemory,
  evaluateNetwork,
  evaluateSensors,
  evaluateSoftware,
  evaluateStorage,
  overallResult,
} from '../src/core/diagnosis';

const NOW = new Date('2026-12-23T00:00:00Z');

const device = (patch: string | null) =>
  ({ manufacturer: 'Acme', model: 'X1', androidVersion: '15', apiLevel: 35, securityPatch: patch, is64Bit: true, supportedAbis: ['arm64-v8a'] }) as any;

describe('software check', () => {
  it('passes for a recent patch and warns for an old one', () => {
    expect(evaluateSoftware(device('2026-10-01'), NOW).status).toBe('passed');
    expect(evaluateSoftware(device('2025-01-01'), NOW).status).toBe('warning');
  });
  it('is unavailable (not passed) when the patch is missing, unreadable or in the future', () => {
    expect(evaluateSoftware(device(null), NOW).status).toBe('unavailable');
    expect(evaluateSoftware(device('soon'), NOW).status).toBe('unavailable');
    expect(evaluateSoftware(device('2027-06-01'), NOW).status).toBe('unavailable');
  });
});

const stat = (n = 4) => ({ cores: Array.from({ length: n }, (_, index) => ({ index })), features: [], supportedAbis: [], is64Bit: true, cpuinfoReadable: true }) as any;
const sample = (t: number, idleUs: number | null, thermal: any = null) =>
  ({ timestampUs: t, cores: [0, 1, 2, 3].map(index => ({ index, curKhz: 1_000_000, idleUs })), thermalStatus: thermal, thermalHeadroom: null }) as any;

describe('cpu check', () => {
  it('passes at moderate load', () => {
    expect(evaluateCpu(stat(), sample(0, 0), sample(1_000_000, 500_000)).status).toBe('passed');
  });
  it('warns when the processor is almost fully busy', () => {
    expect(evaluateCpu(stat(), sample(0, 0), sample(1_000_000, 20_000)).status).toBe('warning');
  });
  it('fails on a serious thermal state and warns on moderate', () => {
    expect(evaluateCpu(stat(), sample(0, 0), sample(1_000_000, 500_000, 'severe')).status).toBe('failed');
    expect(evaluateCpu(stat(), sample(0, 0), sample(1_000_000, 500_000, 'moderate')).status).toBe('warning');
  });
  it('is unavailable when neither load nor thermal state can be read', () => {
    const r = evaluateCpu(stat(), sample(0, null), sample(1_000_000, null));
    expect(r.status).toBe('unavailable');
    expect(r.reason).toBe('restrictedByAndroid');
  });
  it('is unavailable with no cores listed or no samples at all', () => {
    expect(evaluateCpu(stat(0), null, null).status).toBe('unavailable');
    expect(evaluateCpu(stat(), null, null).status).toBe('unavailable');
  });
});

const battery = (o: Partial<Record<string, any>> = {}) =>
  ({
    percent: 80, status: 'discharging', health: 'good', temperatureC: 30, voltageMv: 4000, cycleCount: null,
    chargeCounterUah: null, stateOfHealthPercent: null, ...o,
  }) as any;

describe('battery check', () => {
  it('passes for a healthy, cool, charged battery', () => {
    expect(evaluateBattery(battery(), F, null).status).toBe('passed');
  });
  it('fails when Android reports overheating or a dead battery', () => {
    expect(evaluateBattery(battery({ health: 'overheat' }), F, null).status).toBe('failed');
    expect(evaluateBattery(battery({ health: 'dead' }), F, null).status).toBe('failed');
  });
  it('warns on low level (only while not charging), warm and cold', () => {
    expect(evaluateBattery(battery({ percent: 10 }), F, null).status).toBe('warning');
    expect(evaluateBattery(battery({ percent: 10, status: 'charging' }), F, null).status).toBe('passed');
    expect(evaluateBattery(battery({ temperatureC: 47 }), F, null).status).toBe('warning');
    expect(evaluateBattery(battery({ health: 'cold' }), F, null).status).toBe('warning');
  });
  it('fails at a very high temperature', () => {
    expect(evaluateBattery(battery({ temperatureC: 61 }), F, null).status).toBe('failed');
  });
  it('compares the estimated capacity only against a design value the user entered', () => {
    // 3000 mAh counter at 50% = 6000 mAh estimate.
    const info = battery({ percent: 50, chargeCounterUah: 3_000_000 });
    expect(evaluateBattery(info, F, 10_000).status).toBe('warning'); // 60% of 10,000
    expect(evaluateBattery(info, F, 6_500).status).toBe('passed'); // 92%
    const noDesign = evaluateBattery(info, F, null);
    expect(noDesign.status).toBe('passed');
    expect(noDesign.details.some(d => d.label.startsWith('Estimated full capacity'))).toBe(true);
  });
  it('ignores an impossible cycle count instead of showing it', () => {
    const r = evaluateBattery(battery({ cycleCount: 109124 }), F, null);
    expect(r.details.find(d => d.label === 'Charge cycles')?.status).toBe('unavailable');
  });
  it('is unavailable when the phone reports nothing usable', () => {
    const r = evaluateBattery(battery({ percent: null, health: 'unknown', temperatureC: null }), F, null);
    expect(r.status).toBe('unavailable');
  });
});

const mem = (o: Partial<Record<string, any>> = {}) =>
  ({ totalRamBytes: 4e9, availableRamBytes: 2e9, lowMemoryThresholdBytes: 1e8, lowMemory: false, isLowRamDevice: false, procMeminfoKb: null, volumes: [], ...o }) as any;

describe('memory check', () => {
  it('passes with plenty of free RAM', () => expect(evaluateMemory(mem(), F).status).toBe('passed'));
  it('warns on little free RAM or Android\'s own low-memory signal', () => {
    expect(evaluateMemory(mem({ availableRamBytes: 2e8 }), F).status).toBe('warning');
    expect(evaluateMemory(mem({ lowMemory: true }), F).status).toBe('warning');
  });
  it('is unavailable when the total is unknown', () => expect(evaluateMemory(mem({ totalRamBytes: 0 }), F).status).toBe('unavailable'));
});

describe('storage check', () => {
  const vol = (usedFraction: number) => mem({ volumes: [{ kind: 'internal', totalBytes: 100e9, availableBytes: 100e9 * (1 - usedFraction) }] });
  it('passes, warns and fails by how full the storage is', () => {
    expect(evaluateStorage(vol(0.5), F).status).toBe('passed');
    expect(evaluateStorage(vol(0.92), F).status).toBe('warning');
    expect(evaluateStorage(vol(0.98), F).status).toBe('failed');
  });
  it('never rates the read-only system partition, which is always full', () => {
    const info = mem({ volumes: [
      { kind: 'internal', totalBytes: 100e9, availableBytes: 50e9 },
      { kind: 'system', totalBytes: 1.35e9, availableBytes: 0 },
    ] });
    expect(evaluateStorage(info, F).status).toBe('passed');
    const onlySystem = mem({ volumes: [{ kind: 'system', totalBytes: 1.35e9, availableBytes: 0 }] });
    expect(evaluateStorage(onlySystem, F).status).toBe('unavailable');
  });
  it('is unavailable with no volumes', () => expect(evaluateStorage(mem(), F).status).toBe('unavailable'));
});

const net = (o: Partial<Record<string, any>> = {}) =>
  ({ airplaneMode: false, wifiEnabled: true, connected: true, transports: ['wifi'], hasInternet: true, validated: true, link: null, onWifi: true,
    wifi: { rssiDbm: -50 }, cellular: null, ...o }) as any;

describe('network check', () => {
  it('passes when connected and verified with a good signal', () => expect(evaluateNetwork(net()).status).toBe('passed'));
  it('warns (not fails) when offline, in airplane mode, unverified or weak', () => {
    expect(evaluateNetwork(net({ connected: false, airplaneMode: true, transports: [], onWifi: false, wifi: null })).status).toBe('warning');
    expect(evaluateNetwork(net({ validated: false })).status).toBe('warning');
    expect(evaluateNetwork(net({ wifi: { rssiDbm: -85 } })).status).toBe('warning');
  });
});

const display = (o: Partial<Record<string, any>> = {}) =>
  ({ widthPx: 720, heightPx: 1640, densityDpi: 272, refreshRate: 60, modes: [{ id: 1, width: 720, height: 1640, refreshRate: 60 }], hdrTypes: [], brightness: 100, ...o }) as any;

describe('display check', () => {
  it('passes for a valid mode and says it cannot find dead pixels', () => {
    const r = evaluateDisplay(display());
    expect(r.status).toBe('passed');
    expect(r.summary).toContain('dead pixels');
  });
  it('is unavailable for a zero-size display', () => expect(evaluateDisplay(display({ widthPx: 0 })).status).toBe('unavailable'));
});

describe('camera check', () => {
  const cam = (o: Partial<Record<string, any>> = {}) => ({ id: '0', facing: 1, maxJpeg: { width: 4000, height: 3000 }, pixelArray: null, flash: true, ...o }) as any;
  it('is unavailable with no cameras', () => expect(evaluateCamera([]).status).toBe('unavailable'));
  it('passes when sizes are reported and warns when one is missing', () => {
    expect(evaluateCamera([cam()]).status).toBe('passed');
    expect(evaluateCamera([cam(), cam({ id: '1', maxJpeg: null })]).status).toBe('warning');
  });
});

describe('sensor check', () => {
  const accel = { id: 0, type: 1, reportingMode: 0, isDynamic: false, name: 'acc', stringType: 'android.sensor.accelerometer' } as any;
  const prox = { id: 1, type: 8, reportingMode: 1, isDynamic: false, name: 'prox', stringType: 'android.sensor.proximity' } as any;
  const probe = (o: Partial<Record<string, any>> = {}) => ({ id: 0, status: 'started', events: 20, allFinite: true, ...o }) as any;

  it('passes when a continuous sensor delivers real readings', () => {
    expect(evaluateSensors([accel], [probe()], 1500).status).toBe('passed');
  });
  it('warns when a listed continuous sensor delivers nothing', () => {
    expect(evaluateSensors([accel], [probe({ events: 0 })], 1500).status).toBe('warning');
  });
  it('fails when a sensor sends invalid numbers', () => {
    expect(evaluateSensors([accel], [probe({ allFinite: false })], 1500).status).toBe('failed');
  });
  it('does not count a sensor that needs a permission as tested', () => {
    expect(evaluateSensors([accel], [probe({ status: 'permissionRequired', events: 0 })], 1500).status).toBe('unavailable');
  });
  it('is unavailable (never passed) when only on-change sensors exist, and lists missing sensors', () => {
    const r = evaluateSensors([prox], [], 1500);
    expect(r.status).toBe('unavailable');
    expect(r.details.find(d => d.label === 'Not on this phone')?.value).toContain('Gyroscope');
  });
  it('is unavailable with no sensors', () => expect(evaluateSensors([], [], 1500).status).toBe('unavailable'));
});

describe('overall result', () => {
  const r = (status: CheckResult['status']) => ({ id: 'cpu', title: 't', status, summary: '', details: [] }) as CheckResult;
  it('failed beats warning beats passed', () => {
    expect(overallResult([r('passed'), r('warning'), r('failed')]).status).toBe('failed');
    expect(overallResult([r('passed'), r('warning')]).status).toBe('warning');
    expect(overallResult([r('passed'), r('passed')]).status).toBe('passed');
  });
  it('never counts unavailable checks as passed', () => {
    const o = overallResult([r('passed'), r('unavailable'), r('unavailable')]);
    expect(o.status).toBe('passed');
    expect(o.counts.unavailable).toBe(2);
    expect(o.note).toContain('2 checks could not be completed');
    expect(overallResult([r('unavailable')]).status).toBe('unavailable');
  });
  it('turns a thrown read into an unavailable check with the message', () => {
    const e = errorResult('battery', 'boom');
    expect(e.status).toBe('unavailable');
    expect(e.summary).toContain('boom');
  });
});
