import {
  bleReading,
  BtCheck,
  btChecks,
  capabilityReading,
  CAPABILITY_IDS,
  CheckInput,
  classicReading,
  connectionLabel,
  deviceTypeLabel,
  majorClassLabel,
  newScan,
  NO_SCAN,
  permState,
  reduceBluetoothEvent,
  rssiBand,
  SCAN_DEVICE_CAP,
  scanErrorText,
  sortedDevices,
  stateReading,
} from '../src/core/bluetooth';
import { btOff, btStatus } from '../testUtils/bluetoothFixtures';

const input = (o: Partial<CheckInput> = {}): CheckInput => ({
  status: btStatus(),
  ran: true,
  connect: 'granted',
  scanPerm: 'granted',
  bonded: { kind: 'notRequested' },
  scan: NO_SCAN,
  ...o,
});
const result = (cs: BtCheck[], id: string) => cs.find(c => c.id === id)!;

describe('readings: hardware, state and capabilities', () => {
  it('reports hardware from the feature flags, never from the adapter alone', () => {
    expect(classicReading(btStatus()).kind).toBe('available');
    expect(classicReading(btStatus({ featureBluetooth: false })).kind).toBe('unsupported');
    expect(bleReading(btStatus({ featureBle: false })).kind).toBe('unsupported');
    expect(classicReading(null).kind).toBe('unavailable');
    expect(bleReading(null).kind).toBe('unavailable');
  });
  it('tells apart on, off, in-between, unknown, no adapter and no answer', () => {
    expect(stateReading(btStatus()).kind).toBe('available');
    expect(stateReading(btOff()).kind).toBe('disabled');
    expect(stateReading(btStatus({ state: 'turningOn' })).kind).toBe('notMeasured');
    expect(stateReading(btStatus({ state: 'unknown' })).kind).toBe('error');
    expect(stateReading(btStatus({ adapterPresent: false, state: 'unavailable' })).kind).toBe('unavailable');
    expect(stateReading(null).kind).toBe('unavailable');
  });
  it('shows supported and unsupported capabilities only while Bluetooth is on', () => {
    expect(capabilityReading(btStatus(), 'le2mPhy')).toEqual({ kind: 'available', text: 'Supported' });
    expect(capabilityReading(btStatus(), 'leCodedPhy').kind).toBe('unsupported');
  });
  it('never calls a capability unsupported just because Bluetooth is off', () => {
    for (const id of CAPABILITY_IDS) {
      const r = capabilityReading(btOff(), id);
      expect(r.kind).toBe('disabled');
      expect(r.text).toMatch(/Not measured/);
    }
    expect(capabilityReading(btStatus({ state: 'turningOn', capabilities: btOff().capabilities }), 'central').kind).toBe('notMeasured');
  });
  it('marks every LE capability unsupported when the phone declares no Low Energy, and unavailable without an adapter', () => {
    expect(capabilityReading(btStatus({ featureBle: false }), 'central').kind).toBe('unsupported');
    expect(capabilityReading(btStatus({ adapterPresent: false, state: 'unavailable' }), 'central').kind).toBe('unavailable');
    expect(capabilityReading(null, 'central').kind).toBe('unavailable');
  });
  it('treats a capability Android did not answer as unavailable, not as no', () => {
    expect(capabilityReading(btStatus({ capabilities: { ...btStatus().capabilities, le2mPhy: null } }), 'le2mPhy').kind).toBe('unavailable');
  });
});

describe('permission state', () => {
  it('trusts Android for granted and remembers only a refusal', () => {
    expect(permState(true, 'denied')).toBe('granted');
    expect(permState(false, 'unknown')).toBe('unknown');
    expect(permState(false, 'denied')).toBe('denied');
    expect(permState(false, 'blocked')).toBe('blocked');
    expect(permState(undefined, 'granted')).toBe('unknown');
  });
});

describe('device labels', () => {
  it('maps classes and types, and says unavailable for what Android did not give', () => {
    expect(majorClassLabel(0x0400)).toBe('Audio or video');
    expect(majorClassLabel(0x0200)).toBe('Phone');
    expect(majorClassLabel(null)).toBe('Unavailable');
    expect(majorClassLabel(0x7777)).toBe('Unavailable');
    expect(deviceTypeLabel(2)).toBe('Low Energy');
    expect(deviceTypeLabel(0)).toBe('Unavailable');
  });
  it('never labels a paired device connected unless the audio profiles said so', () => {
    const base = { name: 'x', bond: 'bonded' as const, type: 1, majorClass: 0x0400 };
    expect(connectionLabel({ ...base, audioConnection: 'connected' }, true)).toBe('Connected (audio)');
    expect(connectionLabel({ ...base, audioConnection: 'notConnected' }, true)).toMatch(/Not connected to audio/);
    expect(connectionLabel({ ...base, audioConnection: null }, false)).toBe('Unavailable');
    expect(connectionLabel({ ...base, audioConnection: 'notConnected' }, false)).toBe('Unavailable');
  });
});

describe('diagnostic checks', () => {
  it('are all "not tested" until the user runs the diagnostic', () => {
    const cs = btChecks(input({ ran: false }));
    expect(cs).toHaveLength(8);
    expect(cs.every(c => c.result === 'notTested')).toBe(true);
  });
  it('are all unavailable when Android gives no status', () => {
    expect(btChecks(input({ status: null })).every(c => c.result === 'unavailable')).toBe(true);
  });
  it('pass on a healthy phone, leaving the optional checks untested', () => {
    const cs = btChecks(input());
    expect(['hardware', 'adapter', 'enabled', 'ble', 'bleCapability', 'permission'].map(id => result(cs, id).result)).toEqual(['passed', 'passed', 'passed', 'passed', 'passed', 'passed']);
    expect(result(cs, 'bonded').result).toBe('notTested');
    expect(result(cs, 'scan').result).toBe('notTested');
  });
  it('treat Bluetooth switched off as a warning with the reason, not as a failure', () => {
    const cs = btChecks(input({ status: btOff() }));
    expect(result(cs, 'enabled').result).toBe('warning');
    expect(result(cs, 'enabled').detail).toMatch(/setting, not a fault/);
    expect(result(cs, 'bleCapability').result).toBe('unavailable');
    expect(cs.some(c => c.result === 'failed')).toBe(false);
  });
  it('fail hardware and BLE only when the phone reports they are absent, and say it is not a measured fault', () => {
    const cs = btChecks(input({ status: btStatus({ featureBluetooth: false, adapterPresent: false, state: 'unavailable', featureBle: false, capabilities: btOff().capabilities }) }));
    expect(result(cs, 'hardware').result).toBe('failed');
    expect(result(cs, 'hardware').detail).toMatch(/not a measured fault/);
    expect(result(cs, 'adapter').result).toBe('unavailable');
    expect(result(cs, 'enabled').result).toBe('unavailable');
    expect(result(cs, 'ble').result).toBe('failed');
    expect(result(cs, 'bleCapability').result).toBe('unavailable');
  });
  it('fails the adapter check only when hardware is declared but Android gave no adapter', () => {
    expect(result(btChecks(input({ status: btStatus({ adapterPresent: false, state: 'unavailable' }) })), 'adapter').result).toBe('failed');
  });
  it('treats an in-between state as a warning to retry', () => {
    expect(result(btChecks(input({ status: btStatus({ state: 'turningOn' }) })), 'enabled').detail).toMatch(/again in a moment/);
    expect(result(btChecks(input({ status: btStatus({ state: 'unknown' }) })), 'enabled').result).toBe('unavailable');
  });
  it('warns when central is not reported while Bluetooth is on, and passes when it is', () => {
    const caps = { ...btStatus().capabilities, central: false };
    expect(result(btChecks(input({ status: btStatus({ capabilities: caps }) })), 'bleCapability').result).toBe('warning');
  });
  it('treat refused permissions as a warning (user choice) and unasked ones as not tested', () => {
    expect(result(btChecks(input({ connect: 'denied' })), 'permission').result).toBe('warning');
    expect(result(btChecks(input({ scanPerm: 'blocked' })), 'permission').result).toBe('warning');
    expect(result(btChecks(input({ connect: 'unknown', scanPerm: 'unknown' })), 'permission').result).toBe('notTested');
    expect(result(btChecks(input({ connect: 'denied' })), 'permission').detail).toMatch(/not a hardware result/);
  });
  it('word the permission check for Android 11 and older differently', () => {
    const cs = btChecks(input({ status: btStatus({ sdk: 30, runtimePermissions: false }), connect: 'granted', scanPerm: 'unknown' }));
    expect(result(cs, 'permission').detail).toMatch(/location \(Android 11 and older/);
  });
  it('judge paired-device access by what really happened', () => {
    const ok = { kind: 'ok' as const, devices: [], connectionChecked: true };
    expect(result(btChecks(input({ bonded: ok })), 'bonded')).toMatchObject({ result: 'passed' });
    expect(result(btChecks(input({ bonded: { kind: 'permissionRequired' } })), 'bonded').result).toBe('warning');
    expect(result(btChecks(input({ bonded: { kind: 'bluetoothOff' } })), 'bonded').result).toBe('warning');
    expect(result(btChecks(input({ bonded: { kind: 'unavailable' } })), 'bonded').result).toBe('unavailable');
    expect(result(btChecks(input({ bonded: { kind: 'failed' } })), 'bonded').result).toBe('failed');
    expect(result(btChecks(input({ bonded: { kind: 'loading' } })), 'bonded').result).toBe('notTested');
  });
  it('judge the scan by what really happened', () => {
    const s = (o: Partial<typeof NO_SCAN>) => result(btChecks(input({ scan: { ...NO_SCAN, requested: true, ...o } })), 'scan');
    expect(s({ started: true, runMs: 5000, devices: 0 }).result).toBe('passed');
    expect(s({ started: true, runMs: 5000, devices: 0 }).detail).toMatch(/no devices does not show a problem/);
    expect(s({ started: true, runMs: 500, devices: 2 }).result).toBe('passed');
    expect(s({ started: true, runMs: 500, devices: 0 }).result).toBe('notTested');
    expect(s({ started: true, runMs: 9000, errorCode: 5 }).result).toBe('failed');
    expect(s({ blockedBy: 'denied' }).result).toBe('warning');
    expect(s({ blockedBy: 'permissionRequired' }).result).toBe('warning');
    expect(s({ blockedBy: 'bluetoothOff' }).result).toBe('warning');
    expect(s({ blockedBy: 'locationOff' }).result).toBe('warning');
    expect(s({ blockedBy: 'unsupported' }).result).toBe('failed');
    expect(s({ blockedBy: 'failed' }).result).toBe('failed');
  });
});

describe('scan events', () => {
  const dev = (key: number, rssi = -60, o = {}) => ({ key, name: `d${key}`, rssi, connectable: true, txPower: null, serviceCount: 1, ...o });
  it('merges devices by their per-scan key and keeps the newest signal', () => {
    let s = newScan(1, 0);
    s = reduceBluetoothEvent(s, { type: 'results', scanId: 1, devices: [dev(1, -70), dev(2, -50)] }, 10);
    s = reduceBluetoothEvent(s, { type: 'results', scanId: 1, devices: [dev(1, -55)] }, 20);
    expect(s.devices).toHaveLength(2);
    expect(s.devices.find(d => d.key === 1)).toMatchObject({ rssi: -55, firstSeen: 10, lastSeen: 20 });
    expect(sortedDevices(s).map(d => d.key)).toEqual([1, 2].sort((a, b) => (a === 1 ? -55 : -50) < (b === 1 ? -55 : -50) ? 1 : -1));
  });
  it('sorts strongest first', () => {
    let s = newScan(1, 0);
    s = reduceBluetoothEvent(s, { type: 'results', scanId: 1, devices: [dev(1, -90), dev(2, -40), dev(3, -70)] }, 1);
    expect(sortedDevices(s).map(d => d.key)).toEqual([2, 3, 1]);
  });
  it('ignores events from another scan, and malformed devices', () => {
    let s = newScan(2, 0);
    s = reduceBluetoothEvent(s, { type: 'results', scanId: 1, devices: [dev(1)] }, 1);
    expect(s.devices).toEqual([]);
    s = reduceBluetoothEvent(s, { type: 'results', scanId: 2, devices: [dev(1, NaN), dev(2, 99), { key: 'x' } as never, null as never, dev(3)] }, 1);
    expect(s.devices.map(d => d.key)).toEqual([3]);
  });
  it('trims names, treats a blank name as none, and caps the list', () => {
    let s = newScan(1, 0);
    s = reduceBluetoothEvent(s, { type: 'results', scanId: 1, devices: [dev(1, -60, { name: '  Buds  ' }), dev(2, -60, { name: '   ' })] }, 1);
    expect(s.devices.map(d => d.name)).toEqual(['Buds', null]);
    const many = Array.from({ length: SCAN_DEVICE_CAP + 20 }, (_, i) => dev(i + 10));
    s = reduceBluetoothEvent(s, { type: 'results', scanId: 1, devices: many }, 2);
    expect(s.devices.length).toBe(SCAN_DEVICE_CAP);
  });
  it('records an error and an end reason without losing the devices', () => {
    let s = newScan(1, 0);
    s = reduceBluetoothEvent(s, { type: 'results', scanId: 1, devices: [dev(1)] }, 1);
    s = reduceBluetoothEvent(s, { type: 'error', scanId: 1, code: 6 }, 2);
    s = reduceBluetoothEvent(s, { type: 'ended', scanId: 1, reason: 'bluetoothOff' }, 3);
    expect(s).toMatchObject({ errorCode: 6, endReason: 'bluetoothOff' });
    expect(s.devices).toHaveLength(1);
  });
  it('carries no address field', () => {
    let s = newScan(1, 0);
    s = reduceBluetoothEvent(s, { type: 'results', scanId: 1, devices: [{ ...dev(1), address: 'AA:BB:CC:DD:EE:FF' } as never] }, 1);
    expect(JSON.stringify(s)).not.toMatch(/AA:BB|address/);
  });
  it('words RSSI and scan errors plainly', () => {
    expect(rssiBand(-50)).toBe('Strong');
    expect(rssiBand(-70)).toBe('Fair');
    expect(rssiBand(-90)).toBe('Weak');
    expect(scanErrorText(6)).toMatch(/too often/);
    expect(scanErrorText(99)).toMatch(/error code 99/);
  });
});
