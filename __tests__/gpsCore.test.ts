import type { GnssEvent, RawSatellite } from '../src/native/gnss';
import {
  accuracyLevel, collapseSatellites, constellationOf, gpsChecks, layoutSky, locationAgeMs, newSession, reduceGnssEvent, signalBand, skyPoint,
  summarizeSatellites, validAccuracy, validCn0, validPosition, CheckInput, formatDuration, formatCn0, formatAccuracy,
} from '../src/core/gps';

const raw = (o: Partial<RawSatellite> = {}): RawSatellite => ({ constellation: 1, svid: 5, cn0: 35, elevation: 45, azimuth: 90, used: true, carrierHz: 1575.42e6, ...o });
const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);

describe('constellations', () => {
  it('maps Android codes and never guesses', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 0].map(constellationOf)).toEqual(['gps', 'sbas', 'glonass', 'qzss', 'beidou', 'galileo', 'irnss', 'unknown']);
    for (const v of [8, 99, -1, 1.5, '1', null, undefined]) expect(constellationOf(v)).toBe('other');
  });
});

describe('satellite values', () => {
  it('C/N0 of 0 or less is not measured, never a value', () => {
    for (const v of [0, -3, NaN, null, undefined, 150, Infinity]) expect(validCn0(v)).toBe(false);
    expect(validCn0(0.5)).toBe(true);
    expect(collapseSatellites([raw({ cn0: 0 })])[0].cn0).toBeNull();
  });
  it('position needs both angles in range and not the 0/0 "unknown" pair', () => {
    expect(validPosition(45, 90)).toBe(true);
    expect(validPosition(0, 90)).toBe(true);
    expect(validPosition(0, 0)).toBe(false);
    expect(validPosition(null, 90)).toBe(false);
    expect(validPosition(91, 10)).toBe(false);
    expect(validPosition(10, 361)).toBe(false);
    expect(validPosition(10, -1)).toBe(false);
    const s = collapseSatellites([raw({ elevation: 0, azimuth: 0 })])[0];
    expect(s.elevation).toBeNull();
    expect(s.azimuth).toBeNull();
  });
  it('merges frequencies of one satellite and counts it once', () => {
    const sats = collapseSatellites([raw({ cn0: 30, used: false, carrierHz: 1575.42e6 }), raw({ cn0: 41, used: true, carrierHz: 1176.45e6 }), raw({ svid: 6 })]);
    expect(sats).toHaveLength(2);
    const a = sats.find(s => s.svid === 5)!;
    expect(a.cn0).toBe(41);
    expect(a.used).toBe(true);
    expect(a.carriersMhz.sort()).toEqual([1176.45, 1575.42]);
  });
  it('the same id in different constellations is two satellites', () => {
    expect(collapseSatellites([raw({ constellation: 1 }), raw({ constellation: 6 })])).toHaveLength(2);
  });
  it('handles junk, missing carrier, unknown constellation, and zero satellites', () => {
    expect(collapseSatellites(null)).toEqual([]);
    expect(collapseSatellites('x')).toEqual([]);
    expect(collapseSatellites([])).toEqual([]);
    const s = collapseSatellites([null, 7, raw({ carrierHz: null, constellation: 0 }), raw({ svid: -4, constellation: 42 })]);
    expect(s).toHaveLength(2);
    expect(s.find(x => x.constellation === 'unknown')!.carriersMhz).toEqual([]);
    expect(s.find(x => x.constellation === 'other')!.svid).toBeNull();
  });
  it('caps absurd input', () => {
    expect(collapseSatellites(Array.from({ length: 5000 }, (_, i) => raw({ svid: i % 1000, constellation: (i % 7) + 1 }))).length).toBeLessThanOrEqual(200);
  });
});

describe('signal bands and summary', () => {
  it('uses the documented thresholds', () => {
    expect([45, 40].map(signalBand)).toEqual(['strong', 'strong']);
    expect([39.9, 30].map(signalBand)).toEqual(['good', 'good']);
    expect([29.9, 20].map(signalBand)).toEqual(['fair', 'fair']);
    expect([19.9, 5].map(signalBand)).toEqual(['weak', 'weak']);
    for (const v of [0, null, undefined, NaN]) expect(signalBand(v as number)).toBeNull();
  });
  it('counts in view, used, per constellation, stats and distribution', () => {
    const sats = collapseSatellites([
      raw({ svid: 1, cn0: 45, used: true }), raw({ svid: 2, cn0: 32, used: true }), raw({ svid: 3, cn0: 22, used: false }),
      raw({ svid: 4, cn0: 12, used: false }), raw({ svid: 5, cn0: 0, used: false }), raw({ constellation: 6, svid: 9, cn0: 38, used: true }),
    ]);
    const s = summarizeSatellites(sats);
    expect(s.inView).toBe(6);
    expect(s.used).toBe(3);
    expect(s.measurable).toBe(5);
    expect(s.cn0).toEqual({ average: 29.8, usedAverage: 38.3, strongest: 45, weakest: 12 });
    expect(s.distribution).toEqual({ strong: 1, good: 2, fair: 1, weak: 1, unmeasured: 1 });
    expect(s.byConstellation[0]).toEqual({ constellation: 'gps', inView: 5, used: 2 });
    expect(s.byConstellation[1]).toEqual({ constellation: 'galileo', inView: 1, used: 1 });
  });
  it('zero satellites and none measurable give null stats, not zeros', () => {
    expect(summarizeSatellites([])).toMatchObject({ inView: 0, used: 0, cn0: null, measurable: 0 });
    const s = summarizeSatellites(collapseSatellites([raw({ cn0: null })]));
    expect(s.cn0).toBeNull();
    expect(s.distribution.unmeasured).toBe(1);
  });
});

describe('sky plot geometry', () => {
  it('puts overhead at the centre, horizon on the rim, north up, east right', () => {
    expect(skyPoint(90, 123, 100, 150, 150)).toEqual({ x: 150, y: 150 });
    const n = skyPoint(0, 0, 100, 150, 150);
    expect(n.x).toBeCloseTo(150);
    expect(n.y).toBeCloseTo(50);
    const e = skyPoint(0, 90, 100, 150, 150);
    expect(e.x).toBeCloseTo(250);
    expect(e.y).toBeCloseTo(150);
    const s = skyPoint(45, 180, 100, 150, 150);
    expect(s.y).toBeCloseTo(200);
    const w = skyPoint(0, 270, 100, 150, 150);
    expect(w.x).toBeCloseTo(50);
  });
  it('draws only satellites with a real position, and hides overlapping labels', () => {
    const sats = collapseSatellites([raw({ svid: 1 }), raw({ svid: 2, elevation: null, azimuth: null }), raw({ svid: 3, elevation: 45.1, azimuth: 90.1, used: false }), raw({ svid: 4, elevation: -10, azimuth: 20 })]);
    const marks = layoutSky(sats, 100, 150, 150);
    expect(marks.map(m => m.label).sort()).toEqual(['1', '3']);
    expect(marks.find(m => m.label === '1')!.showLabel).toBe(true);
    expect(marks.find(m => m.label === '3')!.showLabel).toBe(false);
    expect(layoutSky([], 100, 150, 150)).toEqual([]);
  });
});

describe('accuracy', () => {
  it('only valid values, and bands', () => {
    for (const v of [0, -5, NaN, null, undefined, 1e9]) {
      expect(validAccuracy(v)).toBe(false);
      expect(accuracyLevel(v as number)).toBeNull();
    }
    expect([3, 10].map(accuracyLevel)).toEqual(['high', 'high']);
    expect([10.1, 30].map(accuracyLevel)).toEqual(['moderate', 'moderate']);
    expect(accuracyLevel(31)).toBe('low');
  });
});

describe('session: fresh fix and TTFF', () => {
  const sid = 7;
  const loc = (o: Partial<Extract<GnssEvent, { type: 'location' }>> = {}): GnssEvent => ({ type: 'location', sessionId: sid, atMs: T0 + 20_000, provider: 'gps', accuracyM: 6.5, ageMs: 50, sinceStartMs: 12_345.6, mock: false, ...o });
  const fresh = () => newSession(sid, T0);

  it('the first fresh GPS location sets TTFF from the Start tap, once', () => {
    const a = reduceGnssEvent(fresh(), loc());
    expect(a.ttffMs).toBe(12346);
    expect(a.location).toMatchObject({ fresh: true, accuracyM: 6.5 });
    const b = reduceGnssEvent(a, loc({ sinceStartMs: 30_000, accuracyM: 4 }));
    expect(b.ttffMs).toBe(12346);
    expect(b.location!.accuracyM).toBe(4);
  });
  it('a cached or older location never counts as a fix or sets TTFF', () => {
    const a = reduceGnssEvent(fresh(), loc({ sinceStartMs: -5000 }));
    expect(a.ttffMs).toBeNull();
    expect(a.location!.fresh).toBe(false);
    expect(reduceGnssEvent(fresh(), loc({ sinceStartMs: null })).ttffMs).toBeNull();
    expect(reduceGnssEvent(fresh(), loc({ sinceStartMs: 9e9 })).ttffMs).toBeNull();
  });
  it('another provider and mock locations never count', () => {
    expect(reduceGnssEvent(fresh(), loc({ provider: 'network' })).ttffMs).toBeNull();
    const m = reduceGnssEvent(fresh(), loc({ mock: true }));
    expect(m.ttffMs).toBeNull();
    expect(m.mockSeen).toBe(true);
  });
  it('a stale location does not replace a fresh one', () => {
    const a = reduceGnssEvent(fresh(), loc());
    const b = reduceGnssEvent(a, loc({ sinceStartMs: -1, accuracyM: 999 }));
    expect(b.location!.accuracyM).toBe(6.5);
  });
  it('invalid accuracy becomes null, not 0', () => {
    expect(reduceGnssEvent(fresh(), loc({ accuracyM: 0 })).location!.accuracyM).toBeNull();
    expect(reduceGnssEvent(fresh(), loc({ accuracyM: -3 })).location!.accuracyM).toBeNull();
  });
  it('ignores events from another session and tracks status and provider events', () => {
    const s = fresh();
    expect(reduceGnssEvent(s, loc({ sessionId: 99 }))).toBe(s);
    const st = reduceGnssEvent(s, { type: 'status', sessionId: sid, atMs: T0 + 1000, satellites: [raw()] });
    expect(st.statusEvents).toBe(1);
    expect(st.satellites).toHaveLength(1);
    expect(reduceGnssEvent(st, { type: 'provider', sessionId: sid, provider: 'gps', enabled: false }).gpsProviderEnabled).toBe(false);
    expect(reduceGnssEvent(st, { type: 'provider', sessionId: sid, provider: 'network', enabled: false }).gpsProviderEnabled).toBeNull();
  });
  it('age of a fix grows with time since it arrived', () => {
    const a = reduceGnssEvent(fresh(), loc());
    expect(locationAgeMs(a.location, T0 + 20_000 + 3000)).toBe(3050);
    expect(locationAgeMs(null, T0)).toBeNull();
  });
});

describe('diagnostic checks', () => {
  const base = (o: Partial<CheckInput> = {}): CheckInput => ({
    permission: 'granted', locationEnabled: true, gpsProviderEnabled: true, sessionRunning: true, hasSession: true, sessionMs: 5000,
    gnssStatusReceived: false, summary: null, freshFix: false, accuracyM: null, ...o,
  });
  const res = (c: ReturnType<typeof gpsChecks>) => Object.fromEntries(c.map(x => [x.id, x.result]));
  const sum = (sats: RawSatellite[]) => summarizeSatellites(collapseSatellites(sats));

  it('permission and settings problems are failures but say they are not hardware', () => {
    const c = gpsChecks(base({ permission: 'denied', locationEnabled: false, gpsProviderEnabled: false, hasSession: false }));
    expect(res(c)).toMatchObject({ permission: 'failed', services: 'failed', provider: 'failed', gnss: 'unavailable', fix: 'unavailable' });
    expect(c.find(x => x.id === 'services')!.detail).toMatch(/not a hardware fault/);
    expect(res(gpsChecks(base({ permission: 'unknown', hasSession: false })))).toMatchObject({ permission: 'unavailable' });
    expect(res(gpsChecks(base({ permission: 'approximate', hasSession: false })))).toMatchObject({ permission: 'failed' });
  });
  it('null readings are unavailable, not failed', () => {
    expect(res(gpsChecks(base({ locationEnabled: null, gpsProviderEnabled: null, hasSession: false })))).toMatchObject({ services: 'unavailable', provider: 'unavailable' });
  });
  it('early in a session everything is "unavailable" (still waiting), never a failure', () => {
    const r = res(gpsChecks(base()));
    expect(r).toMatchObject({ gnss: 'unavailable', visible: 'unavailable', used: 'unavailable', fix: 'unavailable', accuracy: 'unavailable', signal: 'unavailable' });
    expect(Object.values(r)).not.toContain('failed');
  });
  it('waiting too long becomes a warning, never a failure', () => {
    const r = res(gpsChecks(base({ sessionMs: 100_000, summary: sum([]), gnssStatusReceived: true })));
    expect(r).toMatchObject({ gnss: 'passed', visible: 'warning', fix: 'warning' });
    expect(res(gpsChecks(base({ sessionMs: 15_000 }))).gnss).toBe('warning');
    const some = res(gpsChecks(base({ sessionMs: 60_000, gnssStatusReceived: true, summary: sum([raw({ used: false, cn0: 0 })]) })));
    expect(some).toMatchObject({ visible: 'passed', used: 'warning', signal: 'warning' });
  });
  it('a full good session passes every check', () => {
    const r = res(gpsChecks(base({ sessionMs: 30_000, gnssStatusReceived: true, summary: sum([raw()]), freshFix: true, accuracyM: 5 })));
    expect(Object.values(r).every(v => v === 'passed')).toBe(true);
  });
  it('a fix without accuracy is a warning on accuracy', () => {
    expect(res(gpsChecks(base({ gnssStatusReceived: true, summary: sum([raw()]), freshFix: true, accuracyM: null }))).accuracy).toBe('warning');
  });
});

describe('formatting', () => {
  it('shows unavailable for null and formats durations', () => {
    expect(formatCn0(null)).toBe('Unavailable');
    expect(formatCn0(31.24)).toBe('31.2 dB-Hz');
    expect(formatAccuracy(null)).toBe('Unavailable');
    expect(formatAccuracy(5.55)).toBe('5.5 m');
    expect(formatAccuracy(250.4)).toBe('250 m');
    expect(formatDuration(null)).toBe('Unavailable');
    expect(formatDuration(-1)).toBe('Unavailable');
    expect(formatDuration(450)).toBe('450 ms');
    expect(formatDuration(12_340)).toBe('12.3 s');
    expect(formatDuration(125_000)).toBe('2 min 5 s');
  });
});
