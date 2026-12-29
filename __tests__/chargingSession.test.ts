jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}));

import { buildChartShapes } from '../src/components/TrendChart';
import { buildObservation, ChargingObservation } from '../src/core/charging';
import {
  addSession,
  advance,
  ChargingSession,
  closeForMonitoringOff,
  closeIfStale,
  isComplete,
  MAX_SAMPLES,
  MAX_SESSIONS,
  needsSave,
  sanitizeSession,
  sanitizeSessions,
  sessionDurationMs,
  speedInput,
} from '../src/core/chargingSession';
import { chargingInsights, ChargingFinding } from '../src/core/chargingInsights';
import type { BatteryInfo } from '../src/native/batteryInfo';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
const MIN = 60_000;

type R = Partial<BatteryInfo>;
const reading = (at: number, r: R = {}): ChargingObservation =>
  buildObservation(
    { percent: 50, status: 'charging', chargingSources: ['ac'], voltageMv: 4000, temperatureC: 30, currentNowRaw: 1_000_000, health: 'good', technology: 'Li-ion', ...r } as unknown as BatteryInfo,
    at,
  )!;

let n = 0;
const ids = () => `id${n++}`;

/** Feeds a list of [minute, percent, tempC, extra] readings through the engine like the tracker does. */
function run(rows: [number, number, number?, R?][], start: ChargingSession | null = null, base = T0) {
  let active = start;
  const finished: ChargingSession[] = [];
  for (const [m, percent, tempC = 30, extra = {}] of rows) {
    const r = advance(active, reading(base + m * MIN, { percent, temperatureC: tempC, ...extra }), ids);
    active = r.active;
    finished.push(...r.finished);
  }
  return { active, finished };
}
const unplugged = (m: number, percent: number) => [m, percent, 30, { status: 'discharging', chargingSources: [] }] as [number, number, number, R];

beforeEach(() => {
  n = 0;
});

describe('session start and stop', () => {
  it('starts only when charging with a known percentage', () => {
    expect(run([[0, 50, 30, { status: 'discharging', chargingSources: [] }]]).active).toBeNull();
    expect(run([[0, 50, 30, { status: 'notCharging' }]]).active).toBeNull();
    expect(run([[0, 100, 30, { status: 'charging' }]]).active).toBeNull();
    expect(run([[0, 50, 30, { percent: null as never }]]).active).toBeNull();
    expect(run([[0, 50]]).active).toMatchObject({ startPercent: 50, endedAt: null });
  });
  it('ends complete when the charger is removed, with end values from the last charging reading', () => {
    const { active, finished } = run([[0, 50], [5, 52], [10, 54], unplugged(11, 54)]);
    expect(active).toBeNull();
    expect(finished).toHaveLength(1);
    expect(finished[0]).toMatchObject({ endReason: 'unplugged', startPercent: 50, endPercent: 54, endedAt: T0 + 11 * MIN });
    expect(isComplete(finished[0])).toBe(true);
    expect(sessionDurationMs(finished[0])).toBe(11 * MIN);
  });
  it('ends complete when full', () => {
    const { finished } = run([[0, 97], [5, 99], [9, 100, 30, { status: 'full' }]]);
    expect(finished[0]).toMatchObject({ endReason: 'full', endPercent: 100 });
    expect(isComplete(finished[0])).toBe(true);
  });
  it('ignores a duplicate reading with the same timestamp', () => {
    const first = advance(null, reading(T0), ids).active!;
    const again = advance(first, reading(T0, { percent: 60 }), ids);
    expect(again.changed).toBe(false);
    expect(again.active).toBe(first);
  });
  it('counts only gaps between two charging readings as charging time, and counts pauses', () => {
    const { active } = run([[0, 50], [5, 52], [8, 52, 30, { status: 'notCharging' }], [11, 52, 30, { status: 'notCharging' }], [14, 53]]);
    expect(active!.interruptions).toBe(1);
    expect(active!.chargingMs).toBe(5 * MIN);
    expect(speedInput(active!).chargingMs).toBe(5 * MIN);
  });
});

describe('interrupted and incomplete sessions', () => {
  it('a long silence closes the session as incomplete at its last reading, never at the later time', () => {
    const { active, finished } = run([[0, 50], [5, 52], [120, 80]]);
    expect(finished).toHaveLength(1);
    expect(finished[0]).toMatchObject({ endReason: 'gap', endedAt: T0 + 5 * MIN, endPercent: 52 });
    expect(isComplete(finished[0])).toBe(false);
    expect(active).toMatchObject({ startPercent: 80 }); // a new, separate session
    expect(finished[0].chargingMs).toBe(5 * MIN); // the missing time is not counted
  });
  it('a silence followed by unplugged yields one incomplete session and no new one', () => {
    const { active, finished } = run([[0, 50], [5, 52], unplugged(200, 90)]);
    expect(active).toBeNull();
    expect(finished).toHaveLength(1);
    expect(finished[0].endReason).toBe('gap');
  });
  it('a clock that goes backwards closes the session instead of corrupting it', () => {
    const { finished } = run([[10, 50], [5, 51]]);
    expect(finished[0].endReason).toBe('gap');
  });
  it('closes a restored session after an app restart, but keeps a recent one', () => {
    const s = run([[0, 50], [5, 52]]).active!;
    expect(closeIfStale(s, T0 + 7 * MIN)).toBeNull();
    const closed = closeIfStale(s, T0 + 3 * 60 * MIN)!;
    expect(closed).toMatchObject({ endReason: 'gap', endedAt: T0 + 5 * MIN });
    expect(closeIfStale(s, T0)).not.toBeNull(); // now before the last reading: clock changed
  });
  it('switching monitoring off ends it as incomplete at the last reading', () => {
    const s = run([[0, 50], [5, 52]]).active!;
    expect(closeForMonitoringOff(s)).toMatchObject({ endReason: 'monitoringOff', endedAt: T0 + 5 * MIN });
    expect(isComplete(closeForMonitoringOff(s))).toBe(false);
  });
  it('keeps samples bounded on a very long session', () => {
    const rows: [number, number][] = [];
    for (let i = 0; i < 400; i++) rows.push([i * 5, 10 + Math.floor(i / 6)]);
    const { active } = run(rows);
    expect(active!.samples.length).toBeLessThanOrEqual(MAX_SAMPLES);
  });
});

describe('needsSave throttling', () => {
  it('saves on real changes or every 30 s, not on every poll', () => {
    const s = run([[0, 50]]).active!;
    expect(needsSave(null, null)).toBe(false);
    expect(needsSave(null, s)).toBe(true);
    expect(needsSave(s, s)).toBe(false);
    const later = advance(s, reading(T0 + 5_000, { percent: 50 }), ids).active!;
    expect(needsSave(s, later)).toBe(false);
    const changed = advance(s, reading(T0 + 5_000, { percent: 51 }), ids).active!;
    expect(needsSave(s, changed)).toBe(true);
    const old = advance(s, reading(T0 + 31_000, { percent: 50 }), ids).active!;
    expect(needsSave(s, old)).toBe(true);
  });
});

describe('history list', () => {
  const make = (i: number) => run([[0, 50], [5, 52], unplugged(6, 52)], null, T0 + i * 60 * MIN).finished[0];
  it('keeps newest first and ignores duplicate ids', () => {
    const a = make(0);
    const b = make(1);
    let list = addSession([], a);
    list = addSession(list, b);
    expect(list[0]).toBe(b);
    expect(addSession(list, a)).toBe(list);
  });
  it('does not store a session that is still running', () => {
    const live = run([[0, 50]]).active!;
    expect(addSession([], live)).toEqual([]);
  });
  it('drops the oldest beyond the maximum', () => {
    let list: ChargingSession[] = [];
    for (let i = 0; i < MAX_SESSIONS + 5; i++) list = addSession(list, make(i));
    expect(list).toHaveLength(MAX_SESSIONS);
    expect(list[0].startedAt).toBe(T0 + (MAX_SESSIONS + 4) * 60 * MIN);
  });
});

describe('loading saved sessions safely', () => {
  const good = () => run([[0, 50], [5, 52], unplugged(6, 52)]).finished[0];
  it('round-trips a valid session', () => {
    const s = good();
    expect(sanitizeSession(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
  it('rejects garbage without throwing', () => {
    for (const bad of [null, undefined, 5, 'x', [], {}, { id: 'a' }, { id: 'a', startedAt: 'now' }]) expect(sanitizeSession(bad)).toBeNull();
    expect(sanitizeSessions('nope')).toEqual([]);
    expect(sanitizeSessions({ length: 3 })).toEqual([]);
  });
  it('nulls out-of-range numbers instead of keeping or clamping them', () => {
    const raw = { ...JSON.parse(JSON.stringify(good())), startPercent: 400, maxTempC: -900 };
    const s = sanitizeSession(raw)!;
    expect(s.startPercent).toBeNull();
    expect(s.maxTempC).toBeNull();
  });
  it('rejects invalid timestamps and a finished session without an end', () => {
    const raw = JSON.parse(JSON.stringify(good()));
    expect(sanitizeSession({ ...raw, startedAt: 12 })).toBeNull();
    expect(sanitizeSession({ ...raw, startedAt: 'x' })).toBeNull();
  });
  it('drops bad entries, duplicates and keeps at most the maximum', () => {
    const g = JSON.parse(JSON.stringify(good()));
    const list = sanitizeSessions([g, g, 7, null, { ...g, id: 'other' }]);
    expect(list.map(s => s.id)).toEqual([g.id, 'other']);
    const many = Array.from({ length: MAX_SESSIONS + 20 }, (_, i) => ({ ...g, id: `m${i}`, startedAt: g.startedAt + i * 1000, lastAt: g.lastAt + i * 1000, endedAt: g.endedAt + i * 1000 }));
    expect(sanitizeSessions(many).length).toBeLessThanOrEqual(MAX_SESSIONS);
  });
  it('does not throw on a getter that throws', () => {
    const evil = {};
    Object.defineProperty(evil, 'id', {
      get() {
        throw new Error('boom');
      },
      enumerable: true,
    });
    expect(() => sanitizeSession(evil)).not.toThrow();
    expect(sanitizeSession(evil)).toBeNull();
  });
  it('a running session is only accepted when allowed', () => {
    const live = JSON.parse(JSON.stringify(run([[0, 50], [5, 52]]).active!));
    expect(sanitizeSession(live)).toBeNull();
    expect(sanitizeSession(live, true)).toMatchObject({ endedAt: null });
  });
});

describe('smart charging insights', () => {
  const ids_ = (f: ChargingFinding[]) => f.map(x => x.id);
  /** A steady climb with a reading every 5 minutes, like the tracker would produce. */
  const climb = (fromPct: number, toPct: number, minutes: number, extra: R = {}): [number, number, number, R][] => {
    const out: [number, number, number, R][] = [];
    for (let m = 0; m <= minutes; m += 5) out.push([m, Math.round(fromPct + ((toPct - fromPct) * m) / minutes), 30, extra]);
    return out;
  };
  const fin = (rows: [number, number, number?, R?][], base = T0) => run([...rows, unplugged(rows[rows.length - 1][0] + 1, rows[rows.length - 1][1])], null, base).finished[0];

  it('says so when nothing is recorded, and when data is unavailable', () => {
    expect(chargingInsights([], null, T0).notes[0]).toMatch(/No charging sessions recorded yet/);
    const u = chargingInsights([], null, T0, { readingsUnavailable: true });
    expect(ids_(u.findings)).toEqual(['data-unavailable']);
  });
  it('flags warm and hot sessions without claiming damage', () => {
    const warm = chargingInsights([fin([[0, 50, 30], [5, 52, 46]])], null, T0 + 999 * MIN);
    expect(ids_(warm.findings)).toContain('temp-warm');
    const hot = chargingInsights([fin([[0, 50, 30], [5, 52, 62]])], null, T0 + 999 * MIN);
    expect(hot.findings[0]).toMatchObject({ id: 'temp-hot', severity: 'serious' });
    const text = JSON.stringify(hot.findings).toLowerCase();
    expect(text).not.toMatch(/replace|is faulty|will damage|has damaged/);
    expect(text.replace(/does not show that the battery or charger is damaged/, '')).not.toMatch(/damaged/);
    expect(hot.findings[0].limitations.join(' ')).toMatch(/does not show that the battery or charger is damaged/);
  });
  it('notes a temperature rise below the warm limit once it has enough readings', () => {
    const s = fin([[0, 40, 30], [8, 43, 33], [16, 46, 36]]);
    expect(ids_(chargingInsights([s], null, T0 + 999 * MIN).findings)).toContain('temp-rise');
    const few = fin([[0, 40, 30], [3, 41, 36]]);
    expect(ids_(chargingInsights([few], null, T0 + 999 * MIN).findings)).not.toContain('temp-rise');
  });
  it('says stable temperature only with enough readings over enough time', () => {
    const steady = fin([[0, 40, 30], [6, 42, 30.5], [12, 44, 31], [18, 46, 30.5], [24, 48, 31]]);
    expect(ids_(chargingInsights([steady], null, T0 + 999 * MIN).findings)).toContain('temp-steady');
    const short = fin([[0, 40, 30], [2, 41, 30], [4, 42, 30], [6, 43, 30]]);
    expect(ids_(chargingInsights([short], null, T0 + 999 * MIN).findings)).not.toContain('temp-steady');
  });
  it('reports an interrupted session', () => {
    const lost = run([[0, 50], [5, 52], [200, 60]]).finished[0];
    const r = chargingInsights([lost], null, T0 + 999 * MIN);
    expect(ids_(r.findings)).toContain('interrupted');
    expect(r.findings.find(f => f.id === 'interrupted')!.explanation).toMatch(/unknown/);
  });
  it('flags no percentage increase only after enough charging time', () => {
    const flat = fin([[0, 50, 30], [10, 50, 30], [20, 50, 30], [30, 50, 30]]);
    expect(ids_(chargingInsights([flat], null, T0 + 999 * MIN).findings)).toContain('no-gain');
    const brief = fin([[0, 50], [5, 50]]);
    expect(ids_(chargingInsights([brief], null, T0 + 999 * MIN).findings)).not.toContain('no-gain');
  });
  it('compares speed with earlier sessions only when there are enough comparable ones', () => {
    const fast = (i: number) => fin(climb(20, 40, 30), T0 + i * 24 * 60 * MIN); // 40 %/h
    const slow = fin(climb(20, 32, 60), T0 + 10 * 24 * 60 * MIN); // 12 %/h
    const enough = chargingInsights([slow, fast(0), fast(1), fast(2)], null, T0 + 11 * 24 * 60 * MIN);
    expect(ids_(enough.findings)).toContain('slower-than-before');
    const tooFew = chargingInsights([slow, fast(0), fast(1)], null, T0 + 11 * 24 * 60 * MIN);
    expect(ids_(tooFew.findings)).not.toContain('slower-than-before');
    const other = (i: number) => fin(climb(20, 40, 30, { chargingSources: ['usb'] }), T0 + i * 24 * 60 * MIN);
    const mixed = chargingInsights([slow, other(0), other(1), other(2)], null, T0 + 11 * 24 * 60 * MIN);
    expect(ids_(mixed.findings)).not.toContain('slower-than-before'); // different charger type: not comparable
  });
  it('has no duplicate findings and orders by severity', () => {
    const s = fin([[0, 50, 30], [5, 52, 62], [200, 60, 62]]);
    const r = chargingInsights([s], null, T0 + 999 * MIN);
    expect(new Set(ids_(r.findings)).size).toBe(r.findings.length);
    const rank = { serious: 0, warning: 1, info: 2 } as const;
    const order = r.findings.map(f => rank[f.severity]);
    expect([...order].sort()).toEqual(order);
  });
  it('every finding states its limits and the reading count', () => {
    const r = chargingInsights([fin([[0, 50, 30], [5, 52, 46]])], null, T0 + 999 * MIN);
    for (const f of r.findings) {
      expect(f.limitations.length).toBeGreaterThan(0);
      expect(f.records).toBeGreaterThan(0);
    }
  });
});

describe('chart gaps for charging sessions', () => {
  it('a charging-sized gap limit leaves a gap where the default would draw a line', () => {
    const pts = [
      { at: T0, value: 40 },
      { at: T0 + 5 * MIN, value: 42 },
      { at: T0 + 125 * MIN, value: 70 },
      { at: T0 + 130 * MIN, value: 72 },
    ];
    const lines = (m?: number) => buildChartShapes(pts, 300, 100, [0, 100], m).filter(s => s.kind === 'line').length;
    expect(lines()).toBe(lines(24 * 3_600_000)); // default unchanged
    expect(lines(10 * MIN)).toBeGreaterThan(lines());
  });
});
