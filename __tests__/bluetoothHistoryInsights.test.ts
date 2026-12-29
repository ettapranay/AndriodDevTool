import { BtCheck, btChecks, NO_SCAN } from '../src/core/bluetooth';
import {
  appendBluetoothSnapshot,
  BLUETOOTH_HISTORY_LIMIT,
  buildBluetoothSnapshot,
  checkTally,
  sameBluetoothState,
  sanitizeBluetoothHistory,
  sanitizeBluetoothSnapshot,
} from '../src/core/bluetoothHistory';
import { bluetoothInsights, BluetoothInsightInput } from '../src/core/bluetoothInsights';
import { btOff, btStatus } from '../testUtils/bluetoothFixtures';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
const checksFor = (status = btStatus(), extra: Partial<Parameters<typeof btChecks>[0]> = {}): BtCheck[] =>
  btChecks({ status, ran: true, connect: 'granted', scanPerm: 'granted', bonded: { kind: 'notRequested' }, scan: NO_SCAN, ...extra });
const snap = (at = T0, status = btStatus()) => buildBluetoothSnapshot(status, checksFor(status), at)!;

describe('building a snapshot', () => {
  it('holds state, capabilities and check results only', () => {
    const s = snap();
    expect(Object.keys(s).sort()).toEqual(['adapterPresent', 'at', 'capabilities', 'checks', 'featureBle', 'featureBluetooth', 'id', 'sdk', 'state']);
    expect(s.state).toBe('on');
    expect(s.capabilities.le2mPhy).toBe(true);
    expect(s.checks.hardware).toBe('passed');
  });
  it('stores capabilities as not measured while Bluetooth is off, even if the native layer said false', () => {
    const s = snap(T0, btStatus({ state: 'off', capabilities: { ...btStatus().capabilities, central: false } }));
    expect(Object.values(s.capabilities).every(v => v === null)).toBe(true);
  });
  it('returns nothing when Android gave no status or the time is invalid', () => {
    expect(buildBluetoothSnapshot(null, [], T0)).toBeNull();
    expect(buildBluetoothSnapshot(btStatus(), [], 5)).toBeNull();
  });
  it('has no place for an address, a name or a scan result', () => {
    expect(JSON.stringify(snap())).not.toMatch(/address|mac|name|device|rssi/i);
  });
});

describe('validating saved records', () => {
  it('accepts a valid record and rejects (never clamps) bad ones', () => {
    const ok = snap();
    expect(sanitizeBluetoothSnapshot(ok)).toEqual(ok);
    for (const bad of [null, 5, 'x', {}, { ...ok, id: '' }, { ...ok, id: 'x'.repeat(65) }, { ...ok, at: 1 }, { ...ok, at: NaN }, { ...ok, state: 'weird' }, { ...ok, checks: null }, { ...ok, checks: { ...ok.checks, scan: 'great' } }]) {
      expect(sanitizeBluetoothSnapshot(bad)).toBeNull();
    }
  });
  it('drops unknown fields, and turns a wrong-typed capability or feature into not measured', () => {
    const s = sanitizeBluetoothSnapshot({ ...snap(), address: 'AA:BB', capabilities: { central: 'yes', peripheral: true }, featureBle: 'x', sdk: 500 })!;
    expect(s).not.toHaveProperty('address');
    expect(s.capabilities.central).toBeNull();
    expect(s.capabilities.peripheral).toBe(true);
    expect(s.featureBle).toBeNull();
    expect(s.sdk).toBeNull();
  });
  it('sanitises a list: drops bad and duplicate records, sorts newest first, caps the size', () => {
    const a = snap(T0);
    const list = sanitizeBluetoothHistory([a, 'x', snap(T0 + 5000), { ...snap(T0 + 9000), id: a.id }, { ...snap(T0), id: 'other-id' }]);
    expect(list.map(s => s.at)).toEqual([T0 + 5000, T0]);
    expect(sanitizeBluetoothHistory('nope')).toEqual([]);
    const many = Array.from({ length: BLUETOOTH_HISTORY_LIMIT + 30 }, (_, i) => ({ ...snap(T0 + i * 1000), id: `i${i}` }));
    expect(sanitizeBluetoothHistory(many)).toHaveLength(BLUETOOTH_HISTORY_LIMIT);
  });
});

describe('appending', () => {
  it('adds a first record, refuses duplicates and records identical to the newest', () => {
    const a = snap(T0);
    const first = appendBluetoothSnapshot([], a);
    expect(first.added).toBe(true);
    const list = first.list;
    expect(appendBluetoothSnapshot(list, a)).toMatchObject({ added: false, reason: 'duplicate' });
    expect(appendBluetoothSnapshot(list, snap(T0 + 60_000))).toMatchObject({ added: false, reason: 'unchanged' });
  });
  it('adds a record after a meaningful change, including a change back to an older state', () => {
    let list = appendBluetoothSnapshot([], snap(T0)).list;
    const off = snap(T0 + 60_000, btOff());
    const r = appendBluetoothSnapshot(list, off);
    expect(r.added).toBe(true);
    list = r.list;
    expect(appendBluetoothSnapshot(list, snap(T0 + 120_000)).added).toBe(true);
  });
  it('counts a changed check result as a change', () => {
    const a = snap(T0);
    const b = { ...snap(T0 + 1000), checks: { ...a.checks, scan: 'passed' as const } };
    expect(sameBluetoothState(a, b)).toBe(false);
    expect(appendBluetoothSnapshot([a], b).added).toBe(true);
  });
  it('keeps at most 100, newest first', () => {
    let list: ReturnType<typeof snap>[] = [];
    for (let i = 0; i < BLUETOOTH_HISTORY_LIMIT + 10; i++) list = appendBluetoothSnapshot(list, snap(T0 + i * 60_000, i % 2 ? btOff() : btStatus())).list;
    expect(list).toHaveLength(BLUETOOTH_HISTORY_LIMIT);
    expect(list[0].at).toBeGreaterThan(list[1].at);
  });
  it('rejects an invalid record', () => {
    expect(appendBluetoothSnapshot([], { ...snap(), state: 'bad' as never })).toMatchObject({ added: false, reason: 'invalid' });
  });
  it('tallies passed and tested checks', () => {
    expect(checkTally(snap())).toEqual({ passed: 6, tested: 6 });
  });
});

describe('insights', () => {
  const base = (o: Partial<BluetoothInsightInput> = {}): BluetoothInsightInput => ({
    status: btStatus(), ran: false, connect: 'granted', scanPerm: 'granted', bonded: { kind: 'notRequested' }, scan: NO_SCAN, checks: checksFor(), ...o,
  });
  const ids = (i: BluetoothInsightInput, h = [] as ReturnType<typeof snap>[]) => bluetoothInsights(i, h, T0).findings.map(f => f.id);

  it('says there is not enough information when Android gave no status', () => {
    const r = bluetoothInsights(base({ status: null }), [], T0);
    expect(r.findings.map(f => f.id)).toEqual(['insufficient-information']);
    expect(r.findings[0].limitations.join(' ')).toMatch(/does not mean Bluetooth is faulty/);
  });
  it('reports Bluetooth on and available, with its basis', () => {
    const f = bluetoothInsights(base(), [], T0).findings.find(x => x.id === 'bluetooth-ready')!;
    expect(f.evidence.map(e => e.label)).toContain('Adapter state');
    expect(f.limitations.length).toBeGreaterThan(0);
  });
  it('reports Bluetooth disabled as information, never as a defect', () => {
    const r = bluetoothInsights(base({ status: btOff() }), [], T0);
    const f = r.findings.find(x => x.id === 'bluetooth-disabled')!;
    expect(f.severity).toBe('info');
    expect(JSON.stringify(r)).not.toMatch(/defective|broken|faulty hardware/i);
    expect(ids(base({ status: btOff() }))).not.toContain('bluetooth-ready');
  });
  it('reports missing hardware and unsupported BLE from what the phone declares', () => {
    expect(ids(base({ status: btStatus({ featureBluetooth: false, adapterPresent: false, state: 'unavailable' }) }))).toContain('hardware-unavailable');
    expect(ids(base({ status: btStatus({ featureBle: false }) }))).toContain('ble-unsupported');
  });
  it('reports a refused permission as a choice, only when refused', () => {
    expect(ids(base())).not.toContain('permission-unavailable');
    expect(ids(base({ connect: 'unknown', scanPerm: 'unknown' }))).not.toContain('permission-unavailable');
    const r = bluetoothInsights(base({ scanPerm: 'blocked' }), [], T0);
    expect(r.findings.find(f => f.id === 'permission-unavailable')!.limitations.join(' ')).toMatch(/your choice/);
  });
  it('reports unavailable paired-device information for each reason', () => {
    for (const kind of ['permissionRequired', 'bluetoothOff', 'unavailable', 'failed'] as const) expect(ids(base({ bonded: { kind } }))).toContain('paired-unavailable');
    expect(ids(base({ bonded: { kind: 'ok', devices: [], connectionChecked: true } }))).not.toContain('paired-unavailable');
  });
  it('reports scan unavailable and no-devices-found, without blaming Bluetooth', () => {
    expect(ids(base({ scan: { ...NO_SCAN, requested: true, blockedBy: 'bluetoothOff' } }))).toContain('scan-unavailable');
    expect(ids(base({ scan: { ...NO_SCAN, requested: true, started: true, runMs: 1000, errorCode: 5 } }))).toContain('scan-unavailable');
    const none = bluetoothInsights(base({ scan: { ...NO_SCAN, requested: true, started: true, runMs: 12_000 } }), [], T0);
    const f = none.findings.find(x => x.id === 'scan-no-devices')!;
    expect(f.limitations.join(' ')).toMatch(/not proof of a problem/);
    expect(ids(base({ scan: { ...NO_SCAN, requested: true, started: true, runMs: 12_000, devices: 3 } }))).not.toContain('scan-no-devices');
    expect(ids(base({ scan: { ...NO_SCAN, requested: true, started: true, runMs: 1000 } }))).not.toContain('scan-no-devices');
  });
  it('summarises a completed diagnostic only after it was run', () => {
    expect(ids(base())).not.toContain('diagnostic-complete');
    const r = bluetoothInsights(base({ ran: true }), [], T0);
    expect(r.findings.find(f => f.id === 'diagnostic-complete')!.explanation).toMatch(/6 of 8 checks were tested: 6 passed/);
    expect(bluetoothInsights(base(), [], T0).notes[0]).toMatch(/Run the diagnostic/);
  });
  it('notes a change since the last saved diagnostic', () => {
    const saved = [snap(T0 - 3600_000)];
    expect(ids(base({ status: btOff() }), saved)).toContain('state-changed');
    expect(ids(base(), saved)).not.toContain('state-changed');
  });
  it('falls back to "not enough information" for an in-between state, and sorts by severity', () => {
    expect(ids(base({ status: btStatus({ state: 'turningOn' }) }))).toEqual(['insufficient-information']);
    const r = bluetoothInsights(base({ status: btStatus({ featureBluetooth: false, adapterPresent: false, state: 'unavailable' }), ran: true }), [], T0).findings;
    expect(r[0].severity).toBe('warning');
  });
  it('never names a device or an address in any finding', () => {
    const r = bluetoothInsights(base({ ran: true, bonded: { kind: 'ok', devices: [{ name: 'Secret Buds', bond: 'bonded', type: 1, majorClass: 0x0400, audioConnection: 'connected' }], connectionChecked: true }, scan: { ...NO_SCAN, requested: true, started: true, runMs: 9000, devices: 2 } }), [], T0);
    expect(JSON.stringify(r)).not.toMatch(/Secret Buds|AA:BB/);
  });
});
