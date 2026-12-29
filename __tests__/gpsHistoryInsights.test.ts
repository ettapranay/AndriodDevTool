import { collapseSatellites, GpsSession, newSession, reduceGnssEvent, summarizeSatellites } from '../src/core/gps';
import type { RawSatellite } from '../src/native/gnss';
import { appendGpsSnapshot, buildGpsSnapshot, GPS_HISTORY_LIMIT, gpsPoints, GpsSnapshot, MIN_GAP_MS, recentSnapshot, sanitizeGpsHistory, sanitizeGpsSnapshot } from '../src/core/gpsHistory';
import { gpsInsights, GpsInsightInput, LOW_AVG_CN0, POOR_ACCURACY_M } from '../src/core/gpsInsights';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
const raw = (o: Partial<RawSatellite> = {}): RawSatellite => ({ constellation: 1, svid: 5, cn0: 35, elevation: 45, azimuth: 90, used: true, carrierHz: null, ...o });
const snap = (i: number, o: Partial<GpsSnapshot> = {}): GpsSnapshot => ({
  id: `g${i}`, at: T0 + i * 60_000, durationMs: 60_000, inView: 8, used: 5, avgCn0: 30, strongestCn0: 42, weakestCn0: 15, accuracyM: 9, fixObtained: true, ttffMs: 9000, reasons: [], ...o,
});
const sessionWith = (sats: RawSatellite[], fixAfterMs: number | null, accuracy: number | null = 8): GpsSession => {
  let s = newSession(1, T0);
  s = reduceGnssEvent(s, { type: 'status', sessionId: 1, atMs: T0 + 5000, satellites: sats });
  if (fixAfterMs !== null) s = reduceGnssEvent(s, { type: 'location', sessionId: 1, atMs: T0 + fixAfterMs, provider: 'gps', accuracyM: accuracy, ageMs: 10, sinceStartMs: fixAfterMs, mock: false });
  return s;
};

describe('GPS snapshot', () => {
  it('is built from real session readings only', () => {
    const s = buildGpsSnapshot(sessionWith([raw({ svid: 1, cn0: 40 }), raw({ svid: 2, cn0: 20, used: false })], 12_000), T0 + 60_000, T0 + 60_000)!;
    expect(s).toMatchObject({ durationMs: 60_000, inView: 2, used: 1, avgCn0: 30, strongestCn0: 40, weakestCn0: 20, accuracyM: 8, fixObtained: true, ttffMs: 12_000 });
  });
  it('keeps nulls and reasons when there is nothing', () => {
    const noSats = buildGpsSnapshot(newSession(1, T0), T0 + 5000, T0 + 5000)!;
    expect(noSats).toMatchObject({ inView: null, used: null, avgCn0: null, accuracyM: null, fixObtained: false, ttffMs: null });
    expect(noSats.reasons.join(' ')).toMatch(/no satellite information/);
    const none = buildGpsSnapshot(sessionWith([], null), T0 + 30_000, T0 + 30_000)!;
    expect(none).toMatchObject({ inView: 0, used: 0, avgCn0: null });
    expect(none.reasons.join(' ')).toMatch(/No satellites were in view/);
    expect(buildGpsSnapshot(null, T0, T0)).toBeNull();
    expect(buildGpsSnapshot(newSession(1, T0), NaN, T0)).toBeNull();
  });
  it('a fix without accuracy stores no accuracy and says why', () => {
    const s = buildGpsSnapshot(sessionWith([raw()], 8000, null), T0 + 20_000, T0 + 20_000)!;
    expect(s.accuracyM).toBeNull();
    expect(s.reasons.join(' ')).toMatch(/without an accuracy/);
  });
  it('PRIVACY: has no field that could hold a position', () => {
    const s = buildGpsSnapshot(sessionWith([raw()], 8000), T0 + 20_000, T0 + 20_000)!;
    expect(Object.keys(s).sort()).toEqual(['accuracyM', 'at', 'avgCn0', 'durationMs', 'fixObtained', 'id', 'inView', 'reasons', 'strongestCn0', 'ttffMs', 'used', 'weakestCn0']);
    expect(JSON.stringify(s)).not.toMatch(/lat|lon|lng|address|altitude|route/i);
  });
});

describe('sanitizing saved data', () => {
  it('rejects, not clamps, out-of-range values and drops unknown fields (including coordinates)', () => {
    const s = sanitizeGpsSnapshot({ ...snap(1), avgCn0: 500, accuracyM: -2, inView: 9999, ttffMs: -1, latitude: 1, longitude: 2, address: 'x' })!;
    expect(s).toMatchObject({ avgCn0: null, accuracyM: null, inView: null, ttffMs: null, fixObtained: false });
    expect(Object.keys(s)).not.toContain('latitude');
    expect(JSON.stringify(s)).not.toMatch(/latitude|longitude|address/);
  });
  it('drops junk and duplicates, never throws, caps at 100', () => {
    const list = sanitizeGpsHistory([snap(2), snap(2), 'x', null, 4, { id: 'bad' }, { ...snap(3), at: 'never' }, { ...snap(5), durationMs: 'long' }, { ...snap(6), at: snap(2).at }]);
    expect(list.map(s => s.id)).toEqual(['g2']);
    expect(sanitizeGpsHistory('no')).toEqual([]);
    const evil = {} as Record<string, unknown>;
    Object.defineProperty(evil, 'id', { get() { throw new Error('boom'); } });
    expect(sanitizeGpsSnapshot(evil)).toBeNull();
    const out = sanitizeGpsHistory(Array.from({ length: 150 }, (_, i) => snap(i)));
    expect(out).toHaveLength(GPS_HISTORY_LIMIT);
    expect(out[0].id).toBe('g149');
  });
});

describe('appending and charts', () => {
  it('newest first, refuses duplicates and double taps, caps at the limit', () => {
    let list: GpsSnapshot[] = appendGpsSnapshot([], snap(1)).list;
    expect(appendGpsSnapshot(list, snap(1))).toMatchObject({ added: false, reason: 'duplicate' });
    expect(appendGpsSnapshot(list, snap(9, { at: snap(1).at + MIN_GAP_MS - 1 }))).toMatchObject({ added: false, reason: 'tooSoon' });
    expect(appendGpsSnapshot(list, { ...snap(2), id: '' })).toMatchObject({ added: false, reason: 'invalid' });
    list = appendGpsSnapshot(list, snap(2)).list;
    expect(list.map(s => s.id)).toEqual(['g2', 'g1']);
    let full: GpsSnapshot[] = [];
    for (let i = 10; i < 10 + GPS_HISTORY_LIMIT; i++) full = appendGpsSnapshot(full, snap(i)).list;
    expect(appendGpsSnapshot(full, snap(0))).toMatchObject({ added: false, reason: 'tooOld' });
    expect(appendGpsSnapshot(full, snap(500)).list).toHaveLength(GPS_HISTORY_LIMIT);
  });
  it('chart points: real values only, oldest first, skipping missing ones and the future', () => {
    const list = [snap(3, { avgCn0: null }), snap(1), snap(2), snap(9)];
    expect(gpsPoints(list, 'avgCn0', snap(5).at).map(p => p.at)).toEqual([snap(1).at, snap(2).at]);
    expect(gpsPoints([snap(1, { accuracyM: null })], 'accuracyM', T0 + 1e9)).toEqual([]);
    expect(gpsPoints([], 'inView', T0)).toEqual([]);
  });
  it('recent snapshot only within the hour', () => {
    expect(recentSnapshot([snap(1)], snap(1).at + 59 * 60_000)).not.toBeNull();
    expect(recentSnapshot([snap(1)], snap(1).at + 61 * 60_000)).toBeNull();
    expect(recentSnapshot([], T0)).toBeNull();
    expect(recentSnapshot([snap(5)], T0)).toBeNull();
  });
});

describe('insights', () => {
  const base = (o: Partial<GpsInsightInput> = {}): GpsInsightInput => ({
    permission: 'granted', locationEnabled: true, gpsProviderEnabled: true, gpsProviderPresent: true, hasSession: true, sessionMs: 100_000,
    statusEvents: 10, summary: null, freshFix: false, accuracyM: null, ttffMs: null, ...o,
  });
  const sum = (sats: RawSatellite[]) => summarizeSatellites(collapseSatellites(sats));
  const many = (n: number, cn0: number, used = true) => Array.from({ length: n }, (_, i) => raw({ svid: i + 1, cn0, used }));
  const ids = (i: GpsInsightInput, h: GpsSnapshot[] = [snap(1), snap(2)]) => gpsInsights(i, h, T0 + 1e7).findings.map(f => f.id);

  it('permission and settings problems', () => {
    expect(ids(base({ permission: 'denied', hasSession: false }))).toContain('permission-needed');
    expect(ids(base({ permission: 'blocked', hasSession: false }))).toContain('permission-needed');
    expect(ids(base({ permission: 'granted', hasSession: false }))).not.toContain('permission-needed');
    expect(ids(base({ locationEnabled: false, hasSession: false }))).toContain('services-off');
    expect(ids(base({ gpsProviderEnabled: false, hasSession: false }))).toContain('provider-unavailable');
    expect(ids(base({ gpsProviderPresent: false, hasSession: false }))).toContain('provider-unavailable');
    expect(ids(base({ locationEnabled: null, gpsProviderEnabled: null, hasSession: false }))).not.toEqual(expect.arrayContaining(['services-off', 'provider-unavailable']));
  });
  it('no GNSS information, no satellites, visible-but-no-fix', () => {
    expect(ids(base({ statusEvents: 0 }))).toContain('gnss-unavailable');
    expect(ids(base({ statusEvents: 0, sessionMs: 3000 }))).not.toContain('gnss-unavailable');
    expect(ids(base({ summary: sum([]) }))).toContain('no-satellites');
    expect(ids(base({ summary: sum([]), sessionMs: 5000 }))).not.toContain('no-satellites');
    expect(ids(base({ summary: sum(many(6, 30, false)), sessionMs: 120_000 }))).toContain('no-fix');
    expect(ids(base({ summary: sum(many(6, 30, false)), sessionMs: 120_000, freshFix: true, accuracyM: 5 }))).not.toContain('no-fix');
  });
  it('signal and visibility', () => {
    expect(ids(base({ summary: sum(many(5, LOW_AVG_CN0 - 6)) }))).toContain('signal-low');
    expect(ids(base({ summary: sum(many(3, 10)) }))).not.toContain('signal-low');
    expect(ids(base({ summary: sum(many(5, 35)) }))).not.toContain('signal-low');
    expect(ids(base({ summary: sum(many(2, 30)) }))).toContain('visibility-limited');
    expect(ids(base({ summary: sum(many(6, 35)), freshFix: true, accuracyM: 6, ttffMs: 12_000 }))).toContain('visibility-good');
    expect(ids(base({ summary: sum(many(6, 35)), freshFix: false }))).not.toContain('visibility-good');
  });
  it('accuracy', () => {
    expect(ids(base({ freshFix: true, accuracyM: null }))).toContain('accuracy-unavailable');
    expect(ids(base({ freshFix: true, accuracyM: POOR_ACCURACY_M + 1 }))).toContain('accuracy-poor');
    expect(ids(base({ freshFix: true, accuracyM: POOR_ACCURACY_M }))).not.toContain('accuracy-poor');
    expect(ids(base({ freshFix: false, accuracyM: null }))).not.toContain('accuracy-unavailable');
    const f = gpsInsights(base({ freshFix: true, accuracyM: 300 }), [], T0).findings.find(x => x.id === 'accuracy-poor')!;
    expect(f.severity).toBe('warning');
  });
  it('history', () => {
    expect(ids(base(), [])).toContain('history-insufficient');
    expect(ids(base(), [snap(1)])).toContain('history-insufficient');
    expect(ids(base(), [snap(1), snap(2)])).not.toContain('history-insufficient');
  });
  it('sorted, no duplicates, always with evidence and limitations, never blaming hardware', () => {
    const r = gpsInsights(base({ summary: sum(many(5, 12)), sessionMs: 120_000, locationEnabled: false, freshFix: false }), [], T0);
    const order = ['serious', 'warning', 'info'];
    expect(r.findings.map(f => order.indexOf(f.severity))).toEqual([...r.findings.map(f => order.indexOf(f.severity))].sort());
    expect(new Set(r.findings.map(f => f.id)).size).toBe(r.findings.length);
    for (const f of r.findings) {
      expect(f.limitations.length).toBeGreaterThan(0);
      expect(f.evidence.length).toBeGreaterThan(0);
      expect(`${f.title} ${f.explanation}`).not.toMatch(/(antenna|gps|chip|hardware|receiver) (is|are) (broken|faulty|defective|failed|dead)/i);
    }
  });
});
