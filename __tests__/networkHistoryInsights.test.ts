import type { NetworkInfo } from '../src/native/networkInfo';
import type { Diagnostics } from '../src/core/networkAnalyzer';
import { appendNetworkSnapshot, buildNetworkSnapshot, MIN_GAP_MS, NETWORK_HISTORY_LIMIT, networkPoints, NetworkSnapshot, sanitizeNetworkHistory, sanitizeNetworkSnapshot } from '../src/core/networkHistory';
import { HIGH_LATENCY_MS, networkInsights, VERY_HIGH_LATENCY_MS } from '../src/core/networkInsights';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
const info = (o: Partial<NetworkInfo> = {}): NetworkInfo =>
  ({
    airplaneMode: false, wifiEnabled: true, connected: true, transports: ['wifi'], hasInternet: true, validated: true, metered: false,
    link: { interfaceName: 'wlan0', ipv4: ['192.168.1.20'], ipv6: [], ipv4Prefix: 24, dns: ['192.168.1.1'], gatewayV4: '192.168.1.1', gatewayV6: null, mtu: 1500, privateDnsActive: false, privateDnsName: null, hasProxy: false },
    onWifi: true,
    wifi: { rssiDbm: -55, linkSpeedMbps: 144, frequencyMhz: 5180, txSpeedMbps: 144, rxSpeedMbps: 130, standard: 6, dhcpServer: null, dhcpLeaseSeconds: null, security: null },
    cellular: null,
    ...o,
  }) as NetworkInfo;
const snap = (i: number, o: Partial<NetworkSnapshot> = {}): NetworkSnapshot => ({
  id: `n${i}`, at: T0 + i * 60_000, source: 'manual', connection: 'wifi', reachability: 'internet', rssiDbm: -60 - i, linkSpeedMbps: 100, frequencyMhz: 5180,
  latency: null, dns: null, gateway: null, speed: null, changedDuringRun: false, reasons: [], ...o,
});
const diag = (o: Partial<Diagnostics> = {}): Diagnostics => ({ at: T0, connection: 'wifi', reachability: 'internet', dns: null, gateway: null, latency: null, changedDuringRun: false, cancelled: false, ...o });
const lat = (median: number | null, received = 5): NonNullable<Diagnostics['latency']> => ({ endpoint: '1.1.1.1:443', sent: 5, received, lost: 5 - received, minMs: median, medianMs: median, maxMs: median, error: null });

describe('network history snapshot', () => {
  it('builds from real readings and stores no identifiers', () => {
    const s = buildNetworkSnapshot({ at: T0, source: 'manual', info: info() })!;
    expect(s).toMatchObject({ connection: 'wifi', reachability: 'internet', rssiDbm: -55, linkSpeedMbps: 144, frequencyMhz: 5180, latency: null });
    const json = JSON.stringify(s);
    expect(json).not.toMatch(/192\.168|wlan0|"ssid"|"bssid"|"mac"|"ip/i);
  });
  it('keeps null and a reason when Wi-Fi values are missing', () => {
    const s = buildNetworkSnapshot({ at: T0, source: 'manual', info: info({ onWifi: false, wifi: null, transports: ['cellular'] }) })!;
    expect(s.rssiDbm).toBeNull();
    expect(s.reasons[0]).toMatch(/not on Wi-Fi/);
    expect(buildNetworkSnapshot({ at: T0, source: 'manual', info: null })!.reasons[0]).toMatch(/could not be read/);
  });
  it('records test results and the changed flag', () => {
    const s = buildNetworkSnapshot({ at: T0, source: 'diagnostics', info: info(), diagnostics: diag({ latency: lat(40), dns: { host: 'example.com', ok: false, durationMs: null, addressCount: null, error: 'timeout' }, gateway: { address: '1.1.1.1', answered: false, durationMs: null, error: null }, changedDuringRun: true }) })!;
    expect(s.latency?.medianMs).toBe(40);
    expect(s.dns).toEqual({ ok: false, durationMs: null, error: 'timeout' });
    expect(s.gateway?.answered).toBe(false);
    expect(s.changedDuringRun).toBe(true);
  });
  it('refuses an impossible time', () => {
    expect(buildNetworkSnapshot({ at: NaN, source: 'manual', info: info() })).toBeNull();
    expect(buildNetworkSnapshot({ at: 5, source: 'manual', info: info() })).toBeNull();
  });
});

describe('sanitizing saved data', () => {
  it('rejects, not clamps, out-of-range values', () => {
    const s = sanitizeNetworkSnapshot({ ...snap(1), rssiDbm: -500, linkSpeedMbps: -4, frequencyMhz: 5 })!;
    expect(s.rssiDbm).toBeNull();
    expect(s.linkSpeedMbps).toBeNull();
    expect(s.frequencyMhz).toBeNull();
  });
  it('drops junk records, duplicates and unknown enums, never throws', () => {
    const list = sanitizeNetworkHistory([snap(2), snap(2), 'x', null, 7, { id: 'bad' }, { ...snap(3), at: 'never' }, { ...snap(4), connection: 'carrier-pigeon', reachability: 'maybe' }, { ...snap(5), at: snap(2).at }]);
    expect(list.map(s => s.id)).toEqual(['n4', 'n2']);
    expect(list[0].connection).toBe('unknown');
    expect(sanitizeNetworkHistory('nope')).toEqual([]);
    const evil = {} as Record<string, unknown>;
    Object.defineProperty(evil, 'id', { get() { throw new Error('boom'); } });
    expect(sanitizeNetworkSnapshot(evil)).toBeNull();
  });
  it('caps at 100, newest first', () => {
    const many = Array.from({ length: 150 }, (_, i) => snap(i));
    const out = sanitizeNetworkHistory(many);
    expect(out).toHaveLength(NETWORK_HISTORY_LIMIT);
    expect(out[0].id).toBe('n149');
  });
});

describe('appending', () => {
  it('adds newest first, refuses duplicates and too-close snapshots', () => {
    let list: NetworkSnapshot[] = [];
    const r1 = appendNetworkSnapshot(list, snap(1));
    expect(r1.added).toBe(true);
    list = r1.list;
    expect(appendNetworkSnapshot(list, snap(1))).toMatchObject({ added: false, reason: 'duplicate' });
    expect(appendNetworkSnapshot(list, snap(1, { id: 'x', at: snap(1).at + MIN_GAP_MS - 1 }))).toMatchObject({ added: false, reason: 'tooSoon' });
    expect(appendNetworkSnapshot(list, { ...snap(2), id: '' })).toMatchObject({ added: false, reason: 'invalid' });
    const r2 = appendNetworkSnapshot(list, snap(2));
    expect(r2.list.map(s => s.id)).toEqual(['n2', 'n1']);
  });
  it('drops the oldest at the limit, and refuses one older than all of a full list', () => {
    let list: NetworkSnapshot[] = [];
    for (let i = 10; i < 10 + NETWORK_HISTORY_LIMIT; i++) list = appendNetworkSnapshot(list, snap(i)).list;
    expect(list).toHaveLength(100);
    expect(appendNetworkSnapshot(list, snap(0))).toMatchObject({ added: false, reason: 'tooOld' });
    const r = appendNetworkSnapshot(list, snap(500));
    expect(r.list).toHaveLength(100);
    expect(r.list.some(s => s.id === 'n10')).toBe(false);
  });
});

describe('chart points', () => {
  it('uses real values only, oldest first, skipping missing ones and the future', () => {
    const list = [snap(3, { rssiDbm: null }), snap(1), snap(2), snap(9)];
    const pts = networkPoints(list, 'rssiDbm', snap(5).at);
    expect(pts.map(p => p.value)).toEqual([-61, -62]);
    expect(networkPoints([snap(1, { latency: { medianMs: 33, minMs: 30, maxMs: 40, sent: 5, lost: 0 } })], 'latencyMs', T0 + 1e9)).toEqual([{ at: snap(1).at, value: 33 }]);
    expect(networkPoints([], 'linkSpeedMbps', T0)).toEqual([]);
  });
});

describe('insights', () => {
  const ids = (r: ReturnType<typeof networkInsights>) => r.findings.map(f => f.id);
  const run = (i: NetworkInfo | null, d: Diagnostics | null = null, h: NetworkSnapshot[] = [snap(1), snap(2)]) => networkInsights(i, d, h, T0 + 1e7);

  it('network unavailable', () => {
    const r = run(info({ connected: false, transports: [] }));
    expect(ids(r)).toContain('network-unavailable');
    expect(r.findings[0].severity).toBe('warning');
  });
  it('unreadable state is a note, not a finding', () => {
    const r = run(null);
    expect(r.notes.length).toBe(1);
    expect(ids(r)).not.toContain('network-unavailable');
  });
  it('connected but not validated, with and without a sign-in page', () => {
    expect(ids(run(info({ validated: false })))).toContain('not-validated');
    expect(run(info({ validated: false, captivePortal: true })).findings.find(f => f.id === 'not-validated')!.explanation).toMatch(/sign-in/);
    expect(ids(run(info({ validated: true })))).not.toContain('not-validated');
  });
  it('validation unavailable and local-only', () => {
    expect(ids(run(info({ hasInternet: undefined, validated: undefined })))).toContain('validation-unavailable');
    expect(ids(run(info({ hasInternet: false, validated: false })))).toContain('local-only');
  });
  it('signal rules come from real RSSI only', () => {
    const w = (rssi: number) => info({ wifi: { ...info().wifi!, rssiDbm: rssi } });
    expect(ids(run(w(-85)))).toContain('signal-poor');
    expect(ids(run(w(-75)))).toContain('signal-weak');
    expect(ids(run(w(-40)))).toContain('signal-strong');
    expect(ids(run(w(-65)))).not.toEqual(expect.arrayContaining(['signal-poor', 'signal-weak', 'signal-strong']));
    const hidden = run(w(0));
    expect(ids(hidden)).toContain('info-restricted');
    expect(ids(hidden)).not.toContain('signal-strong');
    expect(ids(run(info({ onWifi: false, wifi: null, transports: ['cellular'] })))).not.toContain('info-restricted');
  });
  it('DNS failure and latency rules, only from completed runs', () => {
    const dnsBad = { host: 'example.com', ok: false, durationMs: null, addressCount: null, error: 'timeout' };
    expect(ids(run(info(), diag({ dns: dnsBad })))).toContain('dns-failed');
    expect(ids(run(info(), diag({ dns: dnsBad, cancelled: true })))).not.toContain('dns-failed');
    expect(ids(run(info(), diag({ latency: lat(null, 0) })))).toContain('latency-no-reply');
    expect(ids(run(info(), diag({ latency: lat(HIGH_LATENCY_MS) })))).toContain('latency-high');
    expect(ids(run(info(), diag({ latency: lat(VERY_HIGH_LATENCY_MS) })))).toContain('latency-very-high');
    expect(ids(run(info(), diag({ latency: lat(HIGH_LATENCY_MS - 1) })))).not.toContain('latency-high');
  });
  it('connection changed during test', () => {
    expect(ids(run(info(), diag({ changedDuringRun: true })))).toContain('changed-during-test');
  });
  it('insufficient history', () => {
    expect(ids(run(info(), null, []))).toContain('history-insufficient');
    expect(ids(run(info(), null, [snap(1), snap(2)]))).not.toContain('history-insufficient');
  });
  it('sorted by severity, no duplicate ids, every finding explains itself and never blames hardware', () => {
    const r = run(info({ validated: false }), diag({ dns: { host: 'example.com', ok: false, durationMs: null, addressCount: null, error: 'timeout' }, latency: lat(500) }), []);
    const sev = r.findings.map(f => f.severity);
    expect(sev).toEqual([...sev].sort((a, b) => ['serious', 'warning', 'info'].indexOf(a) - ['serious', 'warning', 'info'].indexOf(b)));
    expect(new Set(ids(r)).size).toBe(ids(r).length);
    for (const f of r.findings) {
      expect(f.limitations.length).toBeGreaterThan(0);
      expect(f.evidence.length).toBeGreaterThan(0);
      expect(`${f.title} ${f.explanation}`).not.toMatch(/(router|provider|ISP|phone) is (broken|faulty|defective)/i);
    }
  });
});
