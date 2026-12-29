import type { BatteryInfo } from '../src/native/batteryInfo';
import type { MemoryInfo } from '../src/native/memoryInfo';
import {
  appendSnapshot,
  buildSnapshot,
  buildTrendSegments,
  CaptureInput,
  filterRange,
  HEALTH_LIMIT,
  HealthSnapshot,
  LINE_JOIN_MAX_GAP_MS,
  METRIC_KEYS,
  MAX_TS,
  MIN_GAP_MS,
  MIN_PATTERN_READINGS,
  MIN_TREND_READINGS,
  MIN_TS,
  NUMERIC_METRICS,
  sanitizeHealth,
  sanitizeSnapshot,
  smartFindings,
  summarizeDiagnosis,
  summarizeTrends,
  toReadable,
  waitMs,
} from '../src/core/health';
import type { CheckId, CheckStatus, DiagnosisReport } from '../src/core/diagnosis';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);

// ---- fixtures: real-shaped native readings -----------------------------------------------------------------

const battery = (o: Partial<BatteryInfo> = {}): BatteryInfo => ({
  percent: 80,
  status: 'discharging',
  health: 'good',
  chargingSources: [],
  technology: null,
  voltageMv: 4000,
  temperatureC: 31.26,
  maxChargingCurrentUa: null,
  maxChargingVoltageUv: null,
  cycleCount: null,
  chargeCounterUah: 3_200_000,
  currentNowRaw: null,
  currentAverageRaw: null,
  energyCounterNwh: null,
  stateOfHealthPercent: null,
  chargeTimeRemainingMs: null,
  ...o,
});

const memory = (o: Partial<MemoryInfo> = {}): MemoryInfo => ({
  totalRamBytes: 4_000_000_000,
  availableRamBytes: 1_600_000_000,
  lowMemoryThresholdBytes: 1,
  lowMemory: false,
  isLowRamDevice: false,
  appHeapLimitMb: 1,
  appLargeHeapLimitMb: 1,
  procMeminfoKb: null,
  thisApp: { pssKb: 0, javaHeapUsedBytes: 0, javaHeapMaxBytes: 0 },
  volumes: [
    { kind: 'system', totalBytes: 100, availableBytes: 0 },
    { kind: 'internal', totalBytes: 54_000_000_000, availableBytes: 12_000_000_000 },
  ],
  ...o,
});

const input = (at: number, o: Partial<CaptureInput> = {}): CaptureInput => ({
  at,
  source: 'manual',
  battery: battery(),
  memory: memory(),
  thermal: 'none',
  apiLevel: 35,
  ...o,
});

/** A snapshot that must build (the tests below that expect null use buildSnapshot directly). */
const snap = (at: number, o: Partial<CaptureInput> = {}): HealthSnapshot => {
  const s = buildSnapshot(input(at, o));
  if (!s) throw new Error('fixture did not build');
  return s;
};
const withTemp = (day: number, tempC: number | null, b: Partial<BatteryInfo> = {}) =>
  snap(T0 + day * DAY, { battery: battery({ temperatureC: tempC, ...b }) });
const withStorage = (day: number, usedPercent: number) =>
  snap(T0 + day * DAY, { memory: memory({ volumes: [{ kind: 'internal', totalBytes: 100, availableBytes: 100 - usedPercent }] }) });
const withThermal = (day: number, thermal: CaptureInput['thermal']) => snap(T0 + day * DAY, { thermal });
const withCapacity = (day: number, mah: number) =>
  snap(T0 + day * DAY, { battery: battery({ percent: 100, chargeCounterUah: mah * 1000 }) });

const CHECK_IDS: CheckId[] = ['software', 'cpu', 'battery', 'memory', 'storage', 'network', 'display', 'camera', 'sensors'];
const report = (status: (id: CheckId) => CheckStatus, ids: CheckId[] = CHECK_IDS, durationMs = 2700): DiagnosisReport => ({
  startedAt: T0,
  durationMs,
  results: ids.map(id => ({ id, title: id, status: status(id), summary: '', details: [] })),
  overall: { status: 'passed', counts: { passed: 0, warning: 0, failed: 0, unavailable: 0 }, headline: '', note: null },
});
const diagnosisAt = (day: number, failing: boolean) =>
  snap(T0 + day * DAY, { source: 'diagnosis', diagnosis: summarizeDiagnosis(report(id => (failing && id === 'battery' ? 'failed' : 'passed')))! });

const ids = (list: HealthSnapshot[], now = T0 + 60 * DAY) => smartFindings(list, now).findings.map(f => f.id);

// ---- building a snapshot ------------------------------------------------------------------------------------

describe('buildSnapshot', () => {
  it('turns real readings into rounded, ranged values', () => {
    const s = snap(T0);
    expect(s).toMatchObject({
      at: T0,
      source: 'manual',
      batteryPercent: 80,
      chargeStatus: 'discharging',
      batteryHealth: 'good',
      batteryTempC: 31.3,
      batteryVoltageMv: 4000,
      estCapacityMah: 4000,
      ramAvailablePercent: 40,
      lowMemory: false,
      storageUsedPercent: 77.8,
      thermal: 'none',
    });
  });

  it('records only the internal volume: the read-only system partition (always full) is ignored', () => {
    const s = snap(T0, { memory: memory({ volumes: [{ kind: 'system', totalBytes: 100, availableBytes: 0 }] }) });
    expect(s.storageUsedPercent).toBeNull();
    expect(s.na?.storageUsedPercent).toBe('notReported');
  });

  it('stores a reason for every missing value, and none for present ones', () => {
    const s = snap(T0);
    expect(s.na).toEqual({ sohPercent: 'notReported', cycleCount: 'notReported' });
    expect(Object.keys(s.na ?? {}).every(k => (METRIC_KEYS as readonly string[]).includes(k))).toBe(true);
  });

  it('explains missing values by Android version', () => {
    expect(snap(T0, { apiLevel: 33 }).na?.sohPercent).toBe('requiresNewerAndroid');
    expect(snap(T0, { apiLevel: 34 }).na?.sohPercent).toBe('notReported');
    expect(snap(T0, { apiLevel: 28, thermal: null }).na?.thermal).toBe('requiresNewerAndroid');
    expect(snap(T0, { apiLevel: 29, thermal: null }).na?.thermal).toBe('notReported');
    expect(snap(T0, { apiLevel: 35, thermal: undefined }).na?.thermal).toBe('notReported'); // the read failed
  });

  it('keeps a value the phone reports, whatever the Android version', () => {
    const s = snap(T0, { apiLevel: 28, thermal: 'light', battery: battery({ stateOfHealthPercent: 91 }) });
    expect(s.thermal).toBe('light');
    expect(s.sohPercent).toBe(91);
    expect(s.na?.thermal).toBeUndefined();
  });

  it('says "needs more data" instead of guessing a capacity at a low battery level', () => {
    const s = snap(T0, { battery: battery({ percent: 10 }) });
    expect(s.estCapacityMah).toBeNull();
    expect(s.na?.estCapacityMah).toBe('needsMoreData');
  });

  it('does not store an implausible capacity estimate or cycle count', () => {
    const s = snap(T0, { battery: battery({ cycleCount: 109124, chargeCounterUah: 5 }) });
    expect(s.cycleCount).toBeNull();
    expect(s.estCapacityMah).toBeNull();
  });

  it('keeps a believable cycle count', () => {
    expect(snap(T0, { battery: battery({ cycleCount: 312 }) }).cycleCount).toBe(312);
  });

  it('treats an out-of-range value as not reported instead of clamping it', () => {
    const s = snap(T0, { battery: battery({ temperatureC: 500, voltageMv: 12, percent: 130, stateOfHealthPercent: -4 }) });
    expect(s.batteryTempC).toBeNull();
    expect(s.batteryVoltageMv).toBeNull();
    expect(s.batteryPercent).toBeNull();
    expect(s.sohPercent).toBeNull();
    expect(s.na?.batteryTempC).toBe('notReported');
  });

  it('handles NaN and non-finite readings', () => {
    const s = snap(T0, { battery: battery({ temperatureC: NaN, voltageMv: Infinity }) });
    expect(s.batteryTempC).toBeNull();
    expect(s.batteryVoltageMv).toBeNull();
  });

  it('still builds a snapshot when only one source could be read', () => {
    const memOnly = snap(T0, { battery: null });
    expect(memOnly.batteryPercent).toBeNull();
    expect(memOnly.chargeStatus).toBe('unknown');
    expect(memOnly.na?.batteryPercent).toBe('notReported');
    expect(memOnly.na?.chargeStatus).toBe('notReported');
    expect(memOnly.ramAvailablePercent).toBe(40);
    const batteryOnly = snap(T0, { memory: null });
    expect(batteryOnly.ramAvailablePercent).toBeNull();
    expect(batteryOnly.na?.ramAvailablePercent).toBe('notReported');
    expect(batteryOnly.batteryPercent).toBe(80);
  });

  it('returns null when nothing at all was read', () => {
    expect(buildSnapshot(input(T0, { battery: null, memory: null, thermal: undefined }))).toBeNull();
  });

  it('keeps a snapshot that holds only a diagnosis summary', () => {
    const diagnosis = summarizeDiagnosis(report(() => 'passed'))!;
    const s = buildSnapshot(input(T0, { battery: null, memory: null, thermal: undefined, diagnosis }));
    expect(s?.diagnosis?.overall).toBe('passed');
  });

  it('rejects invalid timestamps', () => {
    for (const at of [NaN, Infinity, -1, 0, 5, MIN_BAD, MAX_BAD]) expect(buildSnapshot(input(at))).toBeNull();
  });

  it('never stores identifiers or free text (only the documented fields)', () => {
    const keys = Object.keys(snap(T0, { diagnosis: summarizeDiagnosis(report(() => 'passed'))! }));
    expect(keys.sort()).toEqual(
      ['at', 'source', 'batteryPercent', 'chargeStatus', 'batteryHealth', 'batteryTempC', 'batteryVoltageMv', 'sohPercent', 'cycleCount', 'estCapacityMah', 'ramAvailablePercent', 'lowMemory', 'storageUsedPercent', 'thermal', 'diagnosis', 'na'].sort(),
    );
  });
});
const MIN_BAD = Date.UTC(2019, 11, 31);
const MAX_BAD = Date.UTC(2100, 0, 2);

describe('toReadable', () => {
  it('returns a value when present and the saved reason when not', () => {
    const s = snap(T0, { apiLevel: 33 });
    expect(toReadable(s, 'batteryPercent')).toEqual({ available: true, value: 80 });
    expect(toReadable(s, 'chargeStatus')).toEqual({ available: true, value: 'discharging' });
    expect(toReadable(s, 'sohPercent')).toEqual({ available: false, reason: 'requiresNewerAndroid' });
  });

  it('treats an "unknown" enum as unavailable', () => {
    const s = snap(T0, { battery: battery({ health: 'unknown' }) });
    expect(toReadable(s, 'batteryHealth')).toEqual({ available: false, reason: 'notReported' });
  });

  it('falls back to "not reported" when an older record has no reason', () => {
    const s = { ...snap(T0), thermal: null, na: undefined };
    expect(toReadable(s, 'thermal')).toEqual({ available: false, reason: 'notReported' });
  });
});

// ---- cleaning saved data ------------------------------------------------------------------------------------

describe('sanitizeHealth', () => {
  it('returns an empty list for anything that is not a list', () => {
    for (const bad of [null, undefined, 'text', 42, true, {}, { snapshots: [] }]) expect(sanitizeHealth(bad)).toEqual([]);
  });

  it('drops records with invalid timestamps, sources or shapes, and never throws', () => {
    const junk = [null, 1, 'a', [], {}, { at: 'x', source: 'manual' }, { at: 1, source: 'manual' }, { at: T0 }, { at: T0, source: 'bogus' }, { at: NaN, source: 'manual' }, { at: Infinity, source: 'manual' }];
    expect(sanitizeHealth(junk)).toEqual([]);
  });

  it('repairs a record field by field and keeps what is valid', () => {
    const out = sanitizeHealth([{ at: T0, source: 'auto', batteryPercent: 150, batteryTempC: 'hot', thermal: 'lava', lowMemory: 'yes', ramAvailablePercent: 33.3, chargeStatus: 'charging', batteryHealth: 7 }]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ batteryPercent: null, batteryTempC: null, thermal: null, lowMemory: null, ramAvailablePercent: 33.3, chargeStatus: 'charging', batteryHealth: 'unknown' });
  });

  it('gives every missing field a reason, even when none was saved or the saved one is invalid', () => {
    const [s] = sanitizeHealth([{ at: T0, source: 'manual', na: { batteryPercent: 'because', thermal: 'requiresNewerAndroid' } }]);
    expect(s.na?.batteryPercent).toBe('notReported');
    expect(s.na?.thermal).toBe('requiresNewerAndroid');
    expect(Object.keys(s.na ?? {})).toHaveLength(METRIC_KEYS.length);
  });

  it('drops a stored reason for a value that is present', () => {
    const [s] = sanitizeHealth([{ at: T0, source: 'manual', batteryPercent: 50, na: { batteryPercent: 'notReported' } }]);
    expect(s.na?.batteryPercent).toBeUndefined();
  });

  it('sorts newest first, keeps one record per timestamp, and caps at 200', () => {
    const raw = [];
    for (let i = 0; i < 260; i++) raw.push({ at: T0 + (i % 250) * 60_000, source: 'manual', batteryPercent: 50 });
    const out = sanitizeHealth(raw);
    expect(out).toHaveLength(HEALTH_LIMIT);
    expect(out[0].at).toBe(T0 + 249 * 60_000);
    expect(out.every((s, i) => i === 0 || out[i - 1].at > s.at)).toBe(true);
  });

  it('is not slowed down by an enormous damaged list', () => {
    const raw = Array.from({ length: 100_000 }, (_, i) => ({ at: T0 + i, source: 'manual' }));
    expect(sanitizeHealth(raw).length).toBeLessThanOrEqual(HEALTH_LIMIT);
  });

  it('does not compare records with "now": an old or future date inside the absolute bounds is kept', () => {
    const out = sanitizeHealth([{ at: Date.UTC(2021, 0, 1), source: 'manual' }, { at: Date.UTC(2099, 0, 1), source: 'manual' }]);
    expect(out).toHaveLength(2);
  });

  it('rebuilds a diagnosis summary from its checks instead of trusting stored counts', () => {
    const [s] = sanitizeHealth([{ at: T0, source: 'diagnosis', diagnosis: { overall: 'passed', counts: { passed: 99, warning: 0, failed: 0, unavailable: 0 }, durationMs: 2000, checks: { cpu: 'passed', battery: 'failed', bogus: 'passed', network: 'weird' } } }]);
    expect(s.diagnosis).toEqual({ overall: 'failed', counts: { passed: 1, warning: 0, failed: 1, unavailable: 0 }, checks: { cpu: 'passed', battery: 'failed' }, durationMs: 2000 });
  });

  it('drops an unusable diagnosis summary but keeps the readings', () => {
    for (const diagnosis of [null, 'x', { checks: {} }, { checks: { cpu: 'passed' }, durationMs: -5 }, { checks: { cpu: 'passed' }, durationMs: 'long' }]) {
      const [s] = sanitizeHealth([{ at: T0, source: 'manual', batteryPercent: 50, diagnosis }]);
      expect(s.batteryPercent).toBe(50);
      expect(s.diagnosis).toBeUndefined();
    }
  });

  it('survives a save-and-load round trip unchanged', () => {
    const list = [snap(T0 + 2 * DAY, { diagnosis: summarizeDiagnosis(report(() => 'passed'))! }), snap(T0 + DAY, { apiLevel: 30, thermal: null }), snap(T0)];
    expect(sanitizeHealth(JSON.parse(JSON.stringify(list)))).toEqual(list);
  });

  it('sanitizeSnapshot rejects what cannot be trusted', () => {
    expect(sanitizeSnapshot(null)).toBeNull();
    expect(sanitizeSnapshot({ at: T0, source: 'robot' })).toBeNull();
    expect(sanitizeSnapshot({ at: MAX_BAD, source: 'manual' })).toBeNull();
  });
});

// ---- adding a snapshot --------------------------------------------------------------------------------------

describe('appendSnapshot', () => {
  it('adds a valid snapshot', () => {
    const r = appendSnapshot([], snap(T0));
    expect(r.added).toBe(true);
    expect(r.list).toHaveLength(1);
  });

  it('rejects an invalid snapshot and leaves the list as it was', () => {
    const list = [snap(T0)];
    const r = appendSnapshot(list, { ...snap(T0 + DAY), at: NaN });
    expect(r).toEqual({ list, added: false, reason: 'invalid' });
    expect(r.list).toBe(list);
  });

  it('rejects the same timestamp, for every source', () => {
    const list = [snap(T0)];
    expect(appendSnapshot(list, snap(T0)).reason).toBe('duplicate');
    expect(appendSnapshot(list, snap(T0, { source: 'diagnosis' })).reason).toBe('duplicate');
  });

  it('rejects a manual or automatic snapshot within 30 seconds of a saved one, on either side', () => {
    const list = [snap(T0)];
    expect(appendSnapshot(list, snap(T0 + 10_000)).reason).toBe('tooSoon');
    expect(appendSnapshot(list, snap(T0 - 10_000, { source: 'auto' })).reason).toBe('tooSoon');
    expect(appendSnapshot(list, snap(T0 + MIN_GAP_MS - 1)).reason).toBe('tooSoon');
    expect(appendSnapshot(list, snap(T0 + MIN_GAP_MS)).added).toBe(true);
  });

  it('always keeps a diagnosis snapshot, even right after another one', () => {
    const list = [snap(T0)];
    expect(appendSnapshot(list, snap(T0 + 10_000, { source: 'diagnosis' })).added).toBe(true);
  });

  it('keeps the list sorted newest first when an older snapshot is added', () => {
    const list = [snap(T0 + DAY)];
    const r = appendSnapshot(list, snap(T0));
    expect(r.list.map(s => s.at)).toEqual([T0 + DAY, T0]);
  });

  it('keeps exactly the newest 200 and removes the oldest', () => {
    let list: HealthSnapshot[] = [];
    for (let i = 0; i < 250; i++) list = appendSnapshot(list, snap(T0 + i * 60_000)).list;
    expect(list).toHaveLength(HEALTH_LIMIT);
    expect(list[0].at).toBe(T0 + 249 * 60_000);
    expect(list[list.length - 1].at).toBe(T0 + 50 * 60_000);
  });

  it('does not add a record older than all 200 saved ones', () => {
    let list: HealthSnapshot[] = [];
    for (let i = 0; i < 200; i++) list = appendSnapshot(list, snap(T0 + i * 60_000)).list;
    const r = appendSnapshot(list, snap(T0 - DAY));
    expect(r).toMatchObject({ added: false, reason: 'tooOld' });
    expect(r.list).toBe(list);
  });

  it('does not change the list it was given', () => {
    const list = [snap(T0)];
    const copy = JSON.stringify(list);
    appendSnapshot(list, snap(T0 + DAY));
    expect(JSON.stringify(list)).toBe(copy);
  });

  it('keeps 200 realistic records small enough for the private store (under 100 KB)', () => {
    let list: HealthSnapshot[] = [];
    for (let i = 0; i < 200; i++) list = appendSnapshot(list, snap(T0 + i * 60_000, { apiLevel: 33, battery: battery({ temperatureC: 30 + (i % 7) }) })).list;
    expect(JSON.stringify(list).length).toBeLessThan(100_000);
  });
});

describe('waitMs', () => {
  it('is zero when a snapshot is allowed and counts down otherwise', () => {
    const list = [snap(T0)];
    expect(waitMs(list, T0 + DAY)).toBe(0);
    expect(waitMs(list, T0 + 10_000)).toBe(20_000);
    expect(waitMs([], T0)).toBe(0);
  });
});

// ---- diagnosis summary --------------------------------------------------------------------------------------

describe('summarizeDiagnosis', () => {
  it('summarises a completed run with the same rule as the diagnosis screen', () => {
    const s = summarizeDiagnosis(report(id => (id === 'battery' ? 'warning' : id === 'sensors' ? 'unavailable' : 'passed')))!;
    expect(s.overall).toBe('warning');
    expect(s.counts).toEqual({ passed: 7, warning: 1, failed: 0, unavailable: 1 });
    expect(s.checks.battery).toBe('warning');
    expect(s.durationMs).toBe(2700);
  });

  it('failed beats warning, and unavailable alone is not "passed"', () => {
    expect(summarizeDiagnosis(report(id => (id === 'cpu' ? 'failed' : id === 'battery' ? 'warning' : 'passed')))!.overall).toBe('failed');
    expect(summarizeDiagnosis(report(() => 'unavailable'))!.overall).toBe('unavailable');
  });

  it('returns null for a partial run, so it can never be saved as completed', () => {
    expect(summarizeDiagnosis(report(() => 'passed', CHECK_IDS.slice(0, 5)))).toBeNull();
    expect(summarizeDiagnosis(report(() => 'passed', []))).toBeNull();
  });

  it('returns null for an impossible duration', () => {
    expect(summarizeDiagnosis(report(() => 'passed', CHECK_IDS, NaN))).toBeNull();
    expect(summarizeDiagnosis(report(() => 'passed', CHECK_IDS, -1))).toBeNull();
  });
});

// ---- ranges and trends --------------------------------------------------------------------------------------

describe('filterRange', () => {
  const list = [withTemp(0, 30), withTemp(1, 30), withTemp(10, 30), withTemp(40, 30)].sort((a, b) => b.at - a.at);
  const now = T0 + 41 * DAY;

  it('selects the last 7 days, last 30 days or everything, newest first', () => {
    expect(filterRange(list, '7d', now)).toHaveLength(1);
    expect(filterRange(list, '30d', now)).toHaveLength(1);
    expect(filterRange(list, '30d', T0 + 31 * DAY).map(s => s.at)).toEqual([T0 + 10 * DAY, T0 + DAY]); // day 0 is 31 days old, day 40 is in the future
    expect(filterRange(list, 'all', now)).toHaveLength(4);
    expect(filterRange(list, 'all', now)[0].at).toBe(T0 + 40 * DAY);
  });

  it('includes a record exactly on the boundary', () => {
    expect(filterRange(list, '7d', T0 + 17 * DAY)).toHaveLength(1);
    expect(filterRange(list, '7d', T0 + 17 * DAY + 1)).toHaveLength(0);
  });

  it('leaves out records dated after "now" (a clock that was moved)', () => {
    expect(filterRange(list, 'all', T0 + 5 * DAY)).toHaveLength(2);
  });
});

describe('summarizeTrends', () => {
  it('uses only real readings, counts the missing ones, and never fills a gap', () => {
    const list = [withTemp(4, null), withTemp(3, 40), withTemp(0.5, 31), withTemp(0, 30)];
    const t = summarizeTrends(list, 'batteryTempC');
    expect(t.points.map(p => p.value)).toEqual([30, 31, 40]);
    expect(t.recordsInRange).toBe(4);
    expect(t.withValue).toBe(3);
    expect(t.missing).toBe(1);
    expect(t.min).toBe(30);
    expect(t.max).toBe(40);
    expect(t.first?.value).toBe(30);
    expect(t.latest?.value).toBe(40);
  });

  it('reports a change only with at least 3 readings spread over a day', () => {
    expect(summarizeTrends([withTemp(0, 30), withTemp(3, 40)], 'batteryTempC').change).toBeNull();
    expect(summarizeTrends([withTemp(0, 30), withTemp(0.1, 31), withTemp(0.2, 32)], 'batteryTempC').change).toBeNull(); // under a day
    expect(summarizeTrends([withTemp(0, 30), withTemp(1, 35), withTemp(3, 40)], 'batteryTempC').change).toBe(10);
  });

  it('explains when there is not enough history', () => {
    const none = summarizeTrends([], 'batteryTempC');
    expect(none).toMatchObject({ enough: false, withValue: 0, min: null, max: null, latest: null, first: null, change: null, spanMs: 0 });
    expect(none.note).toBe('No readings with this value yet.');
    const one = summarizeTrends([withTemp(0, 30)], 'batteryTempC');
    expect(one.enough).toBe(false);
    expect(one.note).toBe('Needs at least 2 readings with this value; there is 1.');
    const two = summarizeTrends([withTemp(0, 30), withTemp(1, 31)], 'batteryTempC');
    expect(two.enough).toBe(true);
    expect(two.note).toBeNull();
  });

  it('does not count a record whose value is missing (unsupported hardware)', () => {
    const t = summarizeTrends([withTemp(0, 30, { stateOfHealthPercent: null }), withTemp(1, 31)], 'sohPercent');
    expect(t.withValue).toBe(0);
    expect(t.missing).toBe(2);
  });
});

describe('buildTrendSegments', () => {
  const pts = (days: number[]) => days.map(d => ({ at: T0 + d * DAY, value: d }));

  it('joins neighbours that are close together', () => {
    expect(buildTrendSegments(pts([0, 0.5, 1])).map(s => s.length)).toEqual([3]);
  });

  it('breaks the line across a gap longer than 24 hours, and a lone point stays a point', () => {
    expect(buildTrendSegments(pts([0, 0.5, 3, 3.2, 7])).map(s => s.length)).toEqual([2, 2, 1]);
  });

  it('joins at exactly 24 hours but not a millisecond more', () => {
    expect(buildTrendSegments([{ at: T0, value: 1 }, { at: T0 + LINE_JOIN_MAX_GAP_MS, value: 2 }])).toHaveLength(1);
    expect(buildTrendSegments([{ at: T0, value: 1 }, { at: T0 + LINE_JOIN_MAX_GAP_MS + 1, value: 2 }])).toHaveLength(2);
  });

  it('handles empty input and unsorted input', () => {
    expect(buildTrendSegments([])).toEqual([]);
    expect(buildTrendSegments(pts([1, 0]))[0].map(p => p.value)).toEqual([0, 1]);
  });

  it('does not invent points', () => {
    const readings = pts([0, 5, 10]);
    expect(buildTrendSegments(readings).flat()).toHaveLength(3);
  });
});

// ---- smart findings -----------------------------------------------------------------------------------------

describe('smartFindings: general rules', () => {
  it('says there is nothing yet when there are no snapshots', () => {
    expect(smartFindings([], T0)).toEqual({ findings: [], notes: ['No snapshots yet. Take a snapshot to start your history.'] });
  });

  it('claims nothing from one ordinary reading, and explains what is missing', () => {
    const r = smartFindings([snap(T0)], T0 + 1000);
    expect(r.findings).toEqual([]);
    expect(r.notes.length).toBeGreaterThanOrEqual(1);
  });

  it('ignores records dated after "now"', () => {
    expect(ids([withTemp(5, 70)], T0)).toEqual([]);
  });

  it('every finding states its evidence, record count and limitations', () => {
    const f = smartFindings([withTemp(0, 47)], T0 + DAY).findings;
    expect(f).toHaveLength(1);
    expect(f[0].evidence.length).toBeGreaterThan(0);
    expect(f[0].records).toBe(1);
    expect(f[0].limitations.length).toBeGreaterThan(0);
    expect(f[0].explanation.length).toBeGreaterThan(10);
  });

  it('sorts serious before warning before info', () => {
    const list = [withTemp(0, 47, { health: 'cold' }), withThermal(1, 'critical'), withStorage(2, 98)];
    const sev = smartFindings(list, T0 + 3 * DAY).findings.map(f => f.severity);
    expect(sev).toEqual([...sev].sort((a, b) => ['serious', 'warning', 'info'].indexOf(a) - ['serious', 'warning', 'info'].indexOf(b)));
    expect(sev[0]).toBe('serious');
  });

  it('shows temperatures in the unit the user chose', () => {
    const f = smartFindings([withTemp(0, 47)], T0 + DAY, { temp: c => `${(c * 9) / 5 + 32} °F` }).findings[0];
    expect(f.explanation).toContain('116.6 °F');
    expect(f.evidence[0].value).toContain('°F');
    expect(f.explanation).not.toContain('°C');
  });
});

describe('smartFindings: battery temperature', () => {
  it('44.9 °C is normal, 45 °C is a warning, 60 °C is serious', () => {
    expect(ids([withTemp(0, 44.9)])).toEqual([]);
    expect(smartFindings([withTemp(0, 45)], T0 + DAY).findings[0]).toMatchObject({ id: 'battery-temp', severity: 'warning' });
    expect(smartFindings([withTemp(0, 60)], T0 + DAY).findings[0]).toMatchObject({ id: 'battery-temp', severity: 'serious' });
  });

  it('judges the latest reading, not an old one', () => {
    expect(ids([withTemp(0, 55), withTemp(1, 30)])).toEqual([]);
  });

  it('finds a repeated pattern only with at least 5 readings and 3 warm ones', () => {
    expect(ids([46, 46, 46, 46].map((t, i) => withTemp(i * 0.1, t)))).not.toContain('battery-temp-repeated'); // 4 readings
    expect(ids([46, 46, 30, 30, 30].map((t, i) => withTemp(i * 0.1, t)))).not.toContain('battery-temp-repeated'); // 2 warm
    expect(ids([46, 46, 46, 30, 30].map((t, i) => withTemp(i * 0.1, t)))).toContain('battery-temp-repeated');
  });

  it('counts only readings that have a temperature', () => {
    const list = [46, 46, 46, null, null].map((t, i) => withTemp(i * 0.1, t));
    expect(ids(list)).not.toContain('battery-temp-repeated'); // only 3 readings with a value
  });
});

describe('smartFindings: storage', () => {
  it('89.9% is fine, 90% a warning, 97% serious', () => {
    expect(ids([withStorage(0, 89)])).toEqual([]);
    expect(smartFindings([withStorage(0, 90)], T0 + DAY).findings[0]).toMatchObject({ id: 'storage-high', severity: 'warning' });
    expect(smartFindings([withStorage(0, 97)], T0 + DAY).findings[0]).toMatchObject({ id: 'storage-high', severity: 'serious' });
  });

  it('reports rising use only over at least 7 days, with 3 readings and a rise of 5 points', () => {
    expect(ids([withStorage(0, 60), withStorage(4, 63), withStorage(8, 66)])).toContain('storage-rising');
    expect(ids([withStorage(0, 60), withStorage(4, 62), withStorage(8, 64)])).not.toContain('storage-rising'); // only +4
    expect(ids([withStorage(0, 60), withStorage(1, 70), withStorage(2, 80)])).not.toContain('storage-rising'); // 2 days
    expect(ids([withStorage(0, 60), withStorage(8, 70)])).not.toContain('storage-rising'); // 2 readings
  });

  it('never predicts when storage will run out', () => {
    const f = smartFindings([withStorage(0, 60), withStorage(4, 63), withStorage(8, 66)], T0 + 9 * DAY).findings.find(x => x.id === 'storage-rising')!;
    expect(f.limitations.join(' ')).toMatch(/does not predict/);
  });
});

describe('smartFindings: memory', () => {
  const ram = (day: number, availablePercent: number, lowMemory = false) =>
    snap(T0 + day * DAY * 0.01, { memory: memory({ totalRamBytes: 1000, availableRamBytes: availablePercent * 10, lowMemory }) });

  it('flags often-low free memory only with 5 readings and at least 60% of them low', () => {
    expect(ids([5, 5, 5, 50, 50].map((p, i) => ram(i, p)))).toContain('ram-low-often'); // 3 of 5
    expect(ids([5, 5, 50, 50, 50].map((p, i) => ram(i, p)))).not.toContain('ram-low-often'); // 2 of 5
    expect(ids([5, 5, 5, 5].map((p, i) => ram(i, p)))).not.toContain('ram-low-often'); // 4 readings
  });

  it('treats exactly 10% as not low', () => {
    expect(ids([10, 10, 10, 10, 10].map((p, i) => ram(i, p)))).not.toContain('ram-low-often');
  });

  it("flags Android's low-memory signal only when it was on at least 3 times", () => {
    expect(ids([true, true, false].map((l, i) => ram(i, 50, l)))).not.toContain('low-memory-flag');
    const f = smartFindings([true, true, true, false].map((l, i) => ram(i, 50, l)), T0 + DAY).findings.find(x => x.id === 'low-memory-flag')!;
    expect(f).toBeDefined();
    expect(f.limitations.join(' ')).toMatch(/nothing about the memory hardware/);
  });
});

describe('smartFindings: heat status', () => {
  it('"light" is normal, "moderate" alone is not a finding', () => {
    expect(ids([withThermal(0, 'light'), withThermal(1, 'moderate')])).toEqual([]);
  });

  it('repeated "moderate or worse" needs 5 readings and 3 hits', () => {
    const statuses = (list: CaptureInput['thermal'][]) => list.map((t, i) => withThermal(i * 0.1, t));
    expect(ids(statuses(['moderate', 'moderate', 'moderate', 'none']))).not.toContain('thermal-repeated');
    expect(ids(statuses(['moderate', 'moderate', 'moderate', 'none', 'none']))).toContain('thermal-repeated');
  });

  it('one "severe" reading is a warning, two make it serious, and it never claims a fault', () => {
    const one = smartFindings([withThermal(0, 'severe')], T0 + DAY).findings.find(f => f.id === 'thermal-severe')!;
    expect(one.severity).toBe('warning');
    expect(one.limitations.join(' ')).toMatch(/does not prove a fault/);
    expect(smartFindings([withThermal(0, 'severe'), withThermal(1, 'critical')], T0 + 2 * DAY).findings.find(f => f.id === 'thermal-severe')!.severity).toBe('serious');
  });

  it('ignores records where the phone gave no heat status', () => {
    expect(ids([withThermal(0, null), withThermal(1, undefined)])).toEqual([]);
  });
});

describe("smartFindings: Android's battery health report", () => {
  it('a problem report is a warning, repeated is serious, "cold" is info, good and unknown are silent', () => {
    expect(smartFindings([withTemp(0, 30, { health: 'overheat' })], T0 + DAY).findings[0]).toMatchObject({ id: 'battery-health-report', severity: 'warning' });
    expect(smartFindings([withTemp(0, 30, { health: 'failure' }), withTemp(1, 30, { health: 'failure' })], T0 + 2 * DAY).findings[0].severity).toBe('serious');
    expect(smartFindings([withTemp(0, 30, { health: 'cold' })], T0 + DAY).findings[0].severity).toBe('info');
    expect(ids([withTemp(0, 30, { health: 'good' })])).toEqual([]);
    expect(ids([withTemp(0, 30, { health: 'unknown' })])).toEqual([]);
  });

  it('says it is the report of Android, not a measured capacity', () => {
    const f = smartFindings([withTemp(0, 30, { health: 'dead' })], T0 + DAY).findings[0];
    expect(f.limitations.join(' ')).toMatch(/not a measurement of the battery's capacity/);
  });
});

describe('smartFindings: reported state of health and estimated capacity', () => {
  const soh = (day: number, pct: number | null) => withTemp(day, 30, { stateOfHealthPercent: pct });

  it('a low reported state of health needs the latest reading and 3 readings under 80%', () => {
    expect(ids([soh(0, 79), soh(1, 79)])).not.toContain('soh-low');
    expect(ids([soh(0, 79), soh(1, 78), soh(2, 77)])).toContain('soh-low');
    expect(ids([soh(0, 79), soh(1, 78), soh(2, 95)])).not.toContain('soh-low'); // latest is fine
  });

  it('"dropped" needs 3 readings over 14 days and a fall of at least 3 points', () => {
    expect(ids([soh(0, 95), soh(10, 94), soh(20, 91)])).toContain('soh-dropped');
    expect(ids([soh(0, 95), soh(10, 94), soh(20, 93)])).not.toContain('soh-dropped'); // only 2 points
    expect(ids([soh(0, 95), soh(5, 94), soh(9, 90)])).not.toContain('soh-dropped'); // 9 days
  });

  it('a capacity change compares medians of the oldest and newest 3, over 14 days, at 15% or more', () => {
    expect(ids([5000, 5000, 5000, 4000, 4000, 4000].map((c, i) => withCapacity(i * 4, c)))).toContain('capacity-changed');
    expect(ids([5000, 5000, 5000, 4400, 4400, 4400].map((c, i) => withCapacity(i * 4, c)))).not.toContain('capacity-changed'); // 12%
    expect(ids([5000, 4000].map((c, i) => withCapacity(i * 20, c)))).not.toContain('capacity-changed'); // 2 readings
    expect(ids([5000, 5000, 5000, 4000, 4000, 4000].map((c, i) => withCapacity(i * 1, c)))).not.toContain('capacity-changed'); // 5 days
  });

  it('one noisy capacity reading cannot trigger a finding', () => {
    expect(ids([5000, 5000, 5000, 5000, 5000, 3000].map((c, i) => withCapacity(i * 4, c)))).not.toContain('capacity-changed');
  });

  it('always says the capacity is an estimate and not a health measurement', () => {
    const f = smartFindings([5000, 5000, 5000, 4000, 4000, 4000].map((c, i) => withCapacity(i * 4, c)), T0 + 30 * DAY).findings.find(x => x.id === 'capacity-changed')!;
    expect(f.limitations.join(' ')).toMatch(/NOT a measurement of battery health/);
    expect(f.severity).toBe('info');
  });

  it('does not diagnose battery degradation from a single reading', () => {
    expect(ids([soh(0, 50)])).toEqual([]);
    expect(ids([withCapacity(0, 1000)])).toEqual([]);
  });
});

describe('smartFindings: diagnoses', () => {
  it('needs failed checks in at least 2 of the last 3 diagnoses, and names the failed check', () => {
    const f = smartFindings([diagnosisAt(0, true), diagnosisAt(1, true)], T0 + 2 * DAY).findings[0];
    expect(f.id).toBe('diagnosis-recurring');
    expect(f.evidence.some(e => /Battery/.test(e.value))).toBe(true);
    expect(f.limitations.join(' ')).toMatch(/does not prove a fault/);
    expect(ids([diagnosisAt(0, true)])).not.toContain('diagnosis-recurring');
    expect(ids([diagnosisAt(0, true), diagnosisAt(1, false), diagnosisAt(2, false)])).not.toContain('diagnosis-recurring');
    expect(ids([diagnosisAt(0, false), diagnosisAt(1, true), diagnosisAt(2, true)])).toContain('diagnosis-recurring');
  });
});

// ---- supplementary coverage: constants, hostile input, claims, storage size -------------------------------

describe('exported constants', () => {
  it('have the approved values', () => {
    expect(HEALTH_LIMIT).toBe(200);
    expect(MIN_GAP_MS).toBe(30_000);
    expect(LINE_JOIN_MAX_GAP_MS).toBe(24 * 3_600_000);
    expect(MIN_TS).toBe(Date.UTC(2020, 0, 1));
    expect(MAX_TS).toBe(Date.UTC(2100, 0, 1));
    expect(MIN_PATTERN_READINGS).toBe(5);
    expect(MIN_TREND_READINGS).toBe(3);
  });

  it('list every metric once, and every numeric metric is a metric', () => {
    expect(new Set(METRIC_KEYS).size).toBe(METRIC_KEYS.length);
    expect(new Set(NUMERIC_METRICS).size).toBe(NUMERIC_METRICS.length);
    for (const m of NUMERIC_METRICS) expect(METRIC_KEYS).toContain(m);
  });
});

describe('timestamps are accepted only as real numbers inside the allowed range', () => {
  it('rejects strings, null, objects and booleans', () => {
    for (const at of ['1766000000000', String(T0), null, undefined, {}, [], true, new Date(T0)]) {
      expect(buildSnapshot(input(at as unknown as number))).toBeNull();
    }
  });

  it('accepts the first and last allowed instant and nothing beyond', () => {
    expect(buildSnapshot(input(MIN_TS))).not.toBeNull();
    expect(buildSnapshot(input(MIN_TS - 1))).toBeNull();
    expect(buildSnapshot(input(MAX_TS))).not.toBeNull();
    expect(buildSnapshot(input(MAX_TS + 1))).toBeNull();
  });
});

describe('capacity estimate threshold', () => {
  it('is not estimated at 14% but is at 15%, and the missing one says why', () => {
    const low = snap(T0, { battery: battery({ percent: 14, chargeCounterUah: 700_000 }) });
    expect(low.estCapacityMah).toBeNull();
    expect(low.na?.estCapacityMah).toBe('needsMoreData');
    const ok = snap(T0, { battery: battery({ percent: 15, chargeCounterUah: 700_000 }) });
    expect(ok.estCapacityMah).not.toBeNull();
    expect(ok.na?.estCapacityMah).toBeUndefined();
  });

  it('is never made up when the phone gave no charge counter', () => {
    const s = snap(T0, { battery: battery({ percent: 90, chargeCounterUah: null }) });
    expect(s.estCapacityMah).toBeNull();
    expect(s.na?.estCapacityMah).toBeDefined();
  });
});

describe('sanitizing damaged data', () => {
  const good = () => ({ ...snap(T0) });

  it('does not clamp or invent: an out-of-range number becomes null with a reason, an unknown word becomes "unknown"', () => {
    const [r] = sanitizeHealth([{ ...good(), batteryPercent: 150, batteryTempC: 500, ramAvailablePercent: -5, thermal: 'on fire', chargeStatus: 'exploding', batteryHealth: 'great' }]);
    expect(r.batteryPercent).toBeNull();
    expect(r.batteryTempC).toBeNull();
    expect(r.ramAvailablePercent).toBeNull();
    expect(r.thermal).toBeNull();
    expect(r.chargeStatus).toBe('unknown');
    expect(r.batteryHealth).toBe('unknown');
    for (const k of ['batteryPercent', 'batteryTempC', 'ramAvailablePercent', 'thermal', 'chargeStatus', 'batteryHealth'] as const) expect(r.na?.[k]).toBeDefined();
  });

  it('rejects numbers sent as text and keeps no non-finite number', () => {
    const [r] = sanitizeHealth([{ ...good(), batteryPercent: '80', batteryVoltageMv: NaN, batteryTempC: Infinity }]);
    expect(r.batteryPercent).toBeNull();
    expect(r.batteryVoltageMv).toBeNull();
    expect(r.batteryTempC).toBeNull();
  });

  it('never throws, whatever it is given', () => {
    const circular: Record<string, unknown> = { at: T0, source: 'manual' };
    circular.self = circular;
    const inputs: unknown[] = [circular, Symbol('x'), 10n, () => 1, new Map(), new Set(), [[[]]], Object.create(null), { at: T0, source: 'manual', diagnosis: 7 }, { at: T0, source: 'manual', na: 'x' }, { at: T0, source: 'manual', diagnosis: { checks: null, counts: 3 } }];
    for (const bad of inputs) {
      expect(() => sanitizeSnapshot(bad)).not.toThrow();
      expect(() => sanitizeHealth(bad)).not.toThrow();
      expect(() => sanitizeHealth([bad, good()])).not.toThrow();
    }
  });

  // Saved data comes from JSON and cannot hold a throwing property, but the function promises never to throw.
  it('never throws even for an object whose property getter throws', () => {
    const hostile = {
      get at(): number {
        throw new Error('getter');
      },
      source: 'manual',
    };
    expect(sanitizeSnapshot(hostile)).toBeNull();
    const nested = { ...good(), get batteryPercent(): number { throw new Error('getter'); } };
    expect(sanitizeSnapshot(nested)).toBeNull();
    const diagnosisGetter = { ...good(), get diagnosis(): unknown { throw new Error('getter'); } };
    expect(sanitizeSnapshot(diagnosisGetter)).toBeNull();
  });

  it('a throwing record is dropped and the good records around it are kept', () => {
    const hostile = { get at(): number { throw new Error('getter'); }, source: 'manual' };
    const list = sanitizeHealth([hostile, good(), hostile]);
    expect(list).toHaveLength(1);
    expect(list[0].at).toBe(T0);
  });

  it('an array whose element cannot even be read yields an empty list, not a crash', () => {
    const arr: unknown[] = [good()];
    Object.defineProperty(arr, 1, { get() { throw new Error('element'); }, enumerable: true });
    expect(() => sanitizeHealth(arr)).not.toThrow();
    expect(sanitizeHealth(arr)).toEqual([]);
  });


  it('a damaged record does not take a good one down with it', () => {
    const list = sanitizeHealth([null, { at: 'x' }, good(), 5]);
    expect(list).toHaveLength(1);
    expect(list[0].at).toBe(T0);
  });
});

describe('insertion order and removal (full list)', () => {
  it('keeps newest first after many insertions and removes only the oldest', () => {
    let list: HealthSnapshot[] = [];
    for (let i = 0; i < HEALTH_LIMIT + 5; i++) list = appendSnapshot(list, snap(T0 + i * 60_000)).list;
    expect(list).toHaveLength(HEALTH_LIMIT);
    expect(list[0].at).toBe(T0 + (HEALTH_LIMIT + 4) * 60_000);
    expect(list[HEALTH_LIMIT - 1].at).toBe(T0 + 5 * 60_000);
    for (let i = 1; i < list.length; i++) expect(list[i - 1].at).toBeGreaterThan(list[i].at);
  });

  it('an automatic snapshot inside the interval is refused just like a manual one', () => {
    const list = [snap(T0, { source: 'auto' })];
    expect(appendSnapshot(list, snap(T0 + 5_000, { source: 'auto' })).reason).toBe('tooSoon');
    expect(appendSnapshot(list, snap(T0 + 5_000, { source: 'manual' })).reason).toBe('tooSoon');
    expect(appendSnapshot(list, snap(T0 + 5_000, { source: 'diagnosis' })).added).toBe(true);
  });
});

describe('every finding is worded as a pattern worth a look, never as a proven fault', () => {
  // Builds a history that triggers as many different rules as possible.
  const noisy = (): HealthSnapshot[] => {
    const list: HealthSnapshot[] = [];
    for (let d = 0; d < 20; d++) {
      list.push(
        snap(T0 + d * DAY, {
          battery: battery({ temperatureC: 62, health: 'overheat', stateOfHealthPercent: 90 - d, percent: 100, chargeCounterUah: (4000 - d * 100) * 1000 }),
          memory: memory({
            availableRamBytes: 2e8,
            lowMemory: true,
            volumes: [{ kind: 'internal', totalBytes: 100, availableBytes: 100 - Math.min(99, 80 + d) }],
          }),
          thermal: 'severe',
        }),
      );
    }
    list.push(diagnosisAt(21, true), diagnosisAt(22, true));
    return list;
  };

  it('the worst-case history triggers many findings, all with limitations and a reading count', () => {
    const f = smartFindings(noisy(), T0 + 30 * DAY).findings;
    expect(f.length).toBeGreaterThanOrEqual(8);
    for (const x of f) {
      expect(x.limitations.length).toBeGreaterThan(0);
      expect(x.records).toBeGreaterThan(0);
      expect(x.evidence.length).toBeGreaterThan(0);
    }
  });

  it('no title, explanation or evidence claims a part is broken, failing, dying or must be replaced', () => {
    const banned = /\b(is|are|was|were|has|have) (broken|faulty|defective|damaged|dying|dead|failing|failed|worn out)\b|will (fail|die|break)|needs? (a )?(replac|repair)|replace (it|the battery)|degrad|about to/i;
    for (const x of smartFindings(noisy(), T0 + 30 * DAY).findings) {
      const text = [x.title, x.explanation, ...x.evidence.map(e => `${e.label} ${e.value}`)].join(' | ');
      expect(text).not.toMatch(banned);
    }
  });
});

describe('size of a full history', () => {
  const full = (diagnosisEvery: number): HealthSnapshot[] => {
    let list: HealthSnapshot[] = [];
    for (let i = 0; i < HEALTH_LIMIT + 20; i++) {
      const diagnosis = i % diagnosisEvery === 0 ? summarizeDiagnosis(report(id => (id === 'battery' ? 'warning' : id === 'sensors' ? 'unavailable' : 'passed')))! : undefined;
      list = appendSnapshot(
        list,
        snap(T0 + i * 3_600_000, {
          source: diagnosis ? 'diagnosis' : 'auto',
          diagnosis,
          battery: battery({ percent: 40 + (i % 50), temperatureC: 30.1 + (i % 9), stateOfHealthPercent: 91, cycleCount: 120 + i, chargeCounterUah: 3_100_000 }),
        }),
      ).list;
    }
    return list;
  };

  it('200 realistic snapshots (a diagnosis every 5th) serialise to under 100 KB', () => {
    const list = full(5);
    expect(list).toHaveLength(HEALTH_LIMIT);
    expect(JSON.stringify({ state: { snapshots: list }, version: 1 }).length).toBeLessThan(100 * 1024);
  });

  it('the unrealistic worst case (EVERY snapshot also holds a diagnosis summary) is bounded: about 116 KB, below 128 KB', () => {
    // Above the 100 KB target, but only if the user had run 200 full diagnoses. Documented as a limit, not a defect.
    const list = full(1);
    expect(list).toHaveLength(HEALTH_LIMIT);
    const size = JSON.stringify({ state: { snapshots: list }, version: 1 }).length;
    expect(size).toBeGreaterThan(100 * 1024);
    expect(size).toBeLessThan(128 * 1024);
  });

  it('survives being saved and loaded again unchanged', () => {
    const list = full(5);
    expect(sanitizeHealth(JSON.parse(JSON.stringify(list)))).toEqual(list);
  });
});
