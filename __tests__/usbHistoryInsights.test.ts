import { usbChecks, UsbCheck } from '../src/core/usb';
import { appendUsbSnapshot, buildUsbSnapshot, sameUsbState, sanitizeUsbHistory, sanitizeUsbSnapshot, USB_HISTORY_LIMIT, usbCheckTally } from '../src/core/usbHistory';
import { usbInsights, UsbInsightInput } from '../src/core/usbInsights';
import type { UsbDeviceInfo, UsbStatus } from '../src/native/usbInfo';
import { headset, keyboard, usbDevice, usbNoHost, usbStatus } from '../testUtils/usbFixtures';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
const checksFor = (status: UsbStatus | null = usbStatus(), devices: UsbDeviceInfo[] | null = []): UsbCheck[] => usbChecks({ status, devices, ran: true });
const snap = (at = T0, status = usbStatus(), devices: UsbDeviceInfo[] | null = []) => buildUsbSnapshot(status, devices, checksFor(status, devices), at)!;

describe('building a snapshot', () => {
  it('holds flags, a count, categories and check results only', () => {
    const s = snap(T0, usbStatus({ deviceCount: 2 }), [usbDevice(), headset()]);
    expect(Object.keys(s).sort()).toEqual(['at', 'categories', 'checks', 'deviceCount', 'featureAccessory', 'featureHost', 'id', 'managerAvailable', 'plugged', 'sdk']);
    expect(s.deviceCount).toBe(2);
    expect(s.categories).toEqual(['storage', 'audio', 'hid']);
  });
  it('has no place for vendor or product ids, serials, names or file information', () => {
    const s = snap(T0, usbStatus({ deviceCount: 1 }), [usbDevice({ product: 'Secret Drive', manufacturer: 'Secret Co' })]);
    expect(JSON.stringify(s)).not.toMatch(/vendor|product|serial|name|manufacturer|Secret|0781|1921|file/i);
  });
  it('returns nothing when Android gave no status or the time is invalid', () => {
    expect(buildUsbSnapshot(null, [], [], T0)).toBeNull();
    expect(buildUsbSnapshot(usbStatus(), [], [], 5)).toBeNull();
  });
  it('records an unsupported phone and an unreadable list', () => {
    expect(snap(T0, usbNoHost(), null)).toMatchObject({ featureHost: false, deviceCount: null });
  });
});

describe('validating saved records', () => {
  it('accepts a valid record and rejects (never clamps) bad ones', () => {
    const ok = snap();
    expect(sanitizeUsbSnapshot(ok)).toEqual(ok);
    for (const bad of [null, 5, {}, { ...ok, id: '' }, { ...ok, at: 1 }, { ...ok, plugged: 'lava' }, { ...ok, checks: null }, { ...ok, checks: { ...ok.checks, otg: 'great' } }]) {
      expect(sanitizeUsbSnapshot(bad)).toBeNull();
    }
  });
  it('drops unknown fields and nulls wrong-typed values', () => {
    const s = sanitizeUsbSnapshot({ ...snap(), vendorId: 1, serial: 'S', deviceName: 'x', deviceCount: -4, categories: ['storage', 'hacker'], featureHost: 'x' })!;
    expect(s).not.toHaveProperty('vendorId');
    expect(s).not.toHaveProperty('serial');
    expect(s.deviceCount).toBeNull();
    expect(s.categories).toEqual(['storage']);
    expect(s.featureHost).toBeNull();
  });
  it('sanitises a list: drops bad and duplicate records, sorts newest first, caps the size', () => {
    const a = snap(T0);
    const list = sanitizeUsbHistory([a, 'x', snap(T0 + 5000), { ...snap(T0 + 9000), id: a.id }, { ...snap(T0), id: 'other' }]);
    expect(list.map(s => s.at)).toEqual([T0 + 5000, T0]);
    expect(sanitizeUsbHistory('nope')).toEqual([]);
    const many = Array.from({ length: USB_HISTORY_LIMIT + 30 }, (_, i) => ({ ...snap(T0 + i * 1000), id: `i${i}` }));
    expect(sanitizeUsbHistory(many)).toHaveLength(USB_HISTORY_LIMIT);
  });
});

describe('appending', () => {
  it('adds a first record, refuses duplicates and records identical to the newest', () => {
    const a = snap(T0);
    const first = appendUsbSnapshot([], a);
    expect(first.added).toBe(true);
    expect(appendUsbSnapshot(first.list, a)).toMatchObject({ added: false, reason: 'duplicate' });
    expect(appendUsbSnapshot(first.list, snap(T0 + 60_000))).toMatchObject({ added: false, reason: 'unchanged' });
  });
  it('adds a record after a meaningful change (a device attached)', () => {
    const list = appendUsbSnapshot([], snap(T0)).list;
    const r = appendUsbSnapshot(list, snap(T0 + 60_000, usbStatus({ deviceCount: 1 }), [usbDevice()]));
    expect(r.added).toBe(true);
    expect(sameUsbState(list[0], r.list[0])).toBe(false);
  });
  it('keeps at most 100 and rejects an invalid record', () => {
    let list: ReturnType<typeof snap>[] = [];
    for (let i = 0; i < USB_HISTORY_LIMIT + 10; i++) list = appendUsbSnapshot(list, snap(T0 + i * 60_000, usbStatus({ deviceCount: i % 2 }), i % 2 ? [usbDevice()] : [])).list;
    expect(list).toHaveLength(USB_HISTORY_LIMIT);
    expect(appendUsbSnapshot([], { ...snap(), plugged: 'bad' as never })).toMatchObject({ added: false, reason: 'invalid' });
  });
  it('tallies passed and tested checks', () => {
    expect(usbCheckTally(snap())).toEqual({ passed: 3, tested: 5 });
  });
});

describe('insights', () => {
  const base = (o: Partial<UsbInsightInput> = {}): UsbInsightInput => ({ status: usbStatus(), devices: [], ran: false, checks: checksFor(), goneWhileSelected: false, ...o });
  const ids = (i: UsbInsightInput, h = [] as ReturnType<typeof snap>[]) => usbInsights(i, h, T0).findings.map(f => f.id);

  it('says there is not enough information when Android gave no status', () => {
    expect(ids(base({ status: null }))).toEqual(['insufficient-information']);
  });
  it('host supported / unsupported, with their basis and limits', () => {
    const sup = usbInsights(base(), [], T0).findings.find(f => f.id === 'host-supported')!;
    expect(sup.limitations.join(' ')).toMatch(/not a test/);
    expect(sup.evidence.length).toBeGreaterThan(0);
    const uns = usbInsights(base({ status: usbNoHost(), devices: null }), [], T0);
    expect(uns.findings.map(f => f.id)).toContain('host-unsupported');
    expect(uns.findings.map(f => f.id)).not.toContain('host-supported');
    expect(uns.findings.map(f => f.id)).not.toContain('no-peripheral');
    expect(JSON.stringify(uns)).not.toMatch(/defective|broken|faulty (port|cable)/i);
  });
  it('accessory support unavailable', () => {
    expect(ids(base({ status: usbStatus({ featureAccessory: false }) }))).toContain('accessory-unavailable');
    expect(ids(base())).not.toContain('accessory-unavailable');
  });
  it('no peripheral attached: informational and not blamed on the port', () => {
    const f = usbInsights(base(), [], T0).findings.find(x => x.id === 'no-peripheral')!;
    expect(f.severity).toBe('info');
    expect(f.limitations.join(' ')).toMatch(/nothing about the port or cable/);
    expect(ids(base({ devices: null }))).not.toContain('no-peripheral');
  });
  it('peripheral detected, device info available, permission required', () => {
    const r = ids(base({ status: usbStatus({ deviceCount: 2 }), devices: [usbDevice({ hasPermission: false }), keyboard({ hasPermission: true })] }));
    expect(r).toEqual(expect.arrayContaining(['peripheral-detected', 'device-info-available', 'permission-required']));
    expect(r).not.toContain('no-peripheral');
    expect(ids(base({ devices: [usbDevice({ hasPermission: true })] }))).not.toContain('permission-required');
  });
  it('device disconnected during inspection', () => {
    expect(ids(base({ goneWhileSelected: true }))).toContain('device-disconnected');
    expect(ids(base())).not.toContain('device-disconnected');
  });
  it('OTG cannot be confirmed unless a peripheral is attached', () => {
    const f = usbInsights(base(), [], T0).findings.find(x => x.id === 'otg-unconfirmed')!;
    expect(f.title).toBe('OTG capability cannot be confirmed from Android hardware information.');
    expect(ids(base({ devices: [usbDevice()] }))).not.toContain('otg-unconfirmed');
  });
  it('power information is stated as not reported', () => {
    const f = usbInsights(base({ status: usbStatus({ plugged: 'unknown' }) }), [], T0).findings.find(x => x.id === 'power-unavailable')!;
    expect(f.evidence.map(e => e.value)).toContain('Not reported by Android');
  });
  it('never puts ids, names or serials in a finding\'s text beyond the on-screen evidence labels', () => {
    const r = usbInsights(base({ ran: true, devices: [usbDevice({ product: 'Zed Drive' })] }), [], T0);
    expect(JSON.stringify(r)).not.toMatch(/Zed Drive|serial number:/i);
  });
  it('summarises a diagnostic only after it was run', () => {
    expect(ids(base())).not.toContain('diagnostic-complete');
    expect(usbInsights(base({ ran: true }), [], T0).findings.find(f => f.id === 'diagnostic-complete')!.explanation).toMatch(/5 of 8 checks were tested/);
    expect(usbInsights(base(), [], T0).notes[0]).toMatch(/Run the diagnostic/);
  });
  it('notes a change in attached-device count since the last saved diagnostic', () => {
    const saved = [snap(T0 - 3600_000)];
    expect(ids(base({ status: usbStatus({ deviceCount: 1 }), devices: [usbDevice()] }), saved)).toContain('state-changed');
    expect(ids(base(), saved)).not.toContain('state-changed');
  });
  it('sorts warnings before information', () => {
    expect(usbInsights(base({ status: usbNoHost(), devices: null }), [], T0).findings[0].severity).toBe('warning');
  });
});
