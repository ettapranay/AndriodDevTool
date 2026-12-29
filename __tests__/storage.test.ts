jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}));

import {
  buildBreakdown,
  buildOverview,
  buildUsage,
  bytesToChartUnit,
  CRITICAL_AVAILABLE_PERCENT,
  LOW_AVAILABLE_PERCENT,
  storageCardSummary,
} from '../src/core/storage';
import {
  appendStorageSnapshot,
  AUTO_KEEP_ALIVE_MS,
  buildStorageSnapshot,
  sanitizeStorageHistory,
  sanitizeStorageSnapshot,
  STORAGE_HISTORY_LIMIT,
  StorageSnapshot,
  storagePoints,
  waitMs,
} from '../src/core/storageHistory';
import { BIG_INCREASE_POINTS, storageInsights } from '../src/core/storageInsights';
import type { StorageInfo } from '../src/native/storageInfo';
import type { MemoryInfo } from '../src/native/memoryInfo';

const GB = 1e9;
const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
const MIN = 60_000;
const HOUR = 3_600_000;

const info = (o: Partial<StorageInfo> = {}): StorageInfo => ({
  data: { totalBytes: 100 * GB, availableBytes: 40 * GB },
  statsManager: { totalBytes: 128 * GB, availableBytes: 40 * GB },
  filesystem: 'f2fs',
  removable: [],
  app: { source: 'storageStats', codeBytes: 20e6, dataBytes: 5e6, cacheBytes: 1e6 },
  appReason: null,
  ...o,
});

describe('usage calculation', () => {
  it('used = total - available, with matching percentages', () => {
    expect(buildUsage({ totalBytes: 100 * GB, availableBytes: 40 * GB })).toEqual({
      totalBytes: 100 * GB,
      availableBytes: 40 * GB,
      usedBytes: 60 * GB,
      usedPercent: 60,
      availablePercent: 40,
    });
  });
  it('available can never exceed the total, so used is never negative', () => {
    const u = buildUsage({ totalBytes: 10 * GB, availableBytes: 12 * GB })!;
    expect(u.availableBytes).toBe(10 * GB);
    expect(u.usedBytes).toBe(0);
    expect(u.usedPercent).toBe(0);
  });
  it('rejects unusable readings', () => {
    for (const bad of [null, undefined, { totalBytes: 0, availableBytes: 0 }, { totalBytes: -5, availableBytes: 1 }, { totalBytes: 10, availableBytes: -1 }, { totalBytes: NaN, availableBytes: 1 }, { totalBytes: '10', availableBytes: 1 }, { totalBytes: 10, availableBytes: Infinity }]) {
      expect(buildUsage(bad as never)).toBeNull();
    }
  });
  it('percentages add up to 100 and use one decimal', () => {
    const u = buildUsage({ totalBytes: 3, availableBytes: 1 })!;
    expect(u.usedPercent).toBe(66.7);
    expect(u.usedPercent + u.availablePercent).toBeCloseTo(100, 5);
  });
});

describe('overview and its sources', () => {
  it('uses StatFs for the main numbers and keeps the Settings view separate', () => {
    const o = buildOverview(info(), null, T0)!;
    expect(o.internalSource).toBe('statfs');
    expect(o.internal.totalBytes).toBe(100 * GB);
    expect(o.settingsView!.totalBytes).toBe(128 * GB);
    expect(o.filesystem).toBe('f2fs');
  });
  it('falls back to the existing Memory reading when StorageInfo gives nothing', () => {
    const mem = { volumes: [{ kind: 'system', totalBytes: 1, availableBytes: 0 }, { kind: 'internal', totalBytes: 50 * GB, availableBytes: 10 * GB }] } as unknown as MemoryInfo;
    const o = buildOverview(null, mem, T0)!;
    expect(o.internalSource).toBe('memoryInfo');
    expect(o.internal.usedPercent).toBe(80);
    expect(o.settingsView).toBeNull();
  });
  it('is null when nothing usable was read', () => {
    expect(buildOverview(null, null, T0)).toBeNull();
    expect(buildOverview(info({ data: null }), { volumes: [] } as unknown as MemoryInfo, T0)).toBeNull();
  });
  it('ignores a strange file system name and keeps removable volumes that are valid', () => {
    const o = buildOverview(info({ filesystem: '<script>', removable: [{ totalBytes: 32 * GB, availableBytes: 8 * GB }, { totalBytes: 0, availableBytes: 0 }] }), null, T0)!;
    expect(o.filesystem).toBeNull();
    expect(o.removable).toHaveLength(1);
  });
  it('chart units follow the unit setting', () => {
    expect(bytesToChartUnit(2e9, 'decimal')).toBe(2);
    expect(bytesToChartUnit(1024 ** 3, 'binary')).toBe(1);
  });
});

describe('breakdown', () => {
  it('shows only this app, never claims to be complete, and lists what is unavailable with reasons', () => {
    const b = buildBreakdown(info());
    expect(b.rows.map(r => r.key)).toEqual(['appCode', 'appData', 'appCache']);
    expect(b.appTotalBytes).toBe(26e6);
    expect(b.complete).toBe(false);
    expect(b.unavailable.map(g => g.label)).toEqual(['Other apps and their caches', 'Photos, videos, audio and documents', 'System and reserved space']);
    for (const g of b.unavailable) expect(g.reason.length).toBeGreaterThan(20);
  });
  it('reports why the app numbers are missing instead of inventing them', () => {
    const b = buildBreakdown(info({ app: null, appReason: 'Android refused to share this app\'s statistics.' }));
    expect(b.rows).toEqual([]);
    expect(b.appTotalBytes).toBeNull();
    expect(b.appReason).toMatch(/refused/);
    expect(buildBreakdown(null).appReason).toMatch(/could not be read/);
  });
  it('keeps a partial result and drops invalid numbers', () => {
    const b = buildBreakdown(info({ app: { source: 'appDirectories', codeBytes: null, dataBytes: 3e6, cacheBytes: -1 } }));
    expect(b.rows.map(r => r.key)).toEqual(['appData']);
    expect(b.source).toBe('appDirectories');
  });
});

describe('dashboard card summary', () => {
  it('flags low and critical free space at the documented limits', () => {
    expect(LOW_AVAILABLE_PERCENT).toBe(15);
    expect(CRITICAL_AVAILABLE_PERCENT).toBe(5);
    expect(storageCardSummary(100, 50)!.level).toBe('ok');
    expect(storageCardSummary(100, 15)!.level).toBe('ok'); // exactly 15% is not below the limit
    expect(storageCardSummary(100, 14)!.level).toBe('low');
    expect(storageCardSummary(100, 5)!.level).toBe('low');
    expect(storageCardSummary(100, 4)!.level).toBe('critical');
    expect(storageCardSummary(null, 4)).toBeNull();
  });
});

// ---- history -----------------------------------------------------------------------------------------------

const snap = (at: number, availGb = 40, source: 'manual' | 'auto' = 'manual', total = 100): StorageSnapshot => {
  const o = buildOverview(info({ data: { totalBytes: total * GB, availableBytes: availGb * GB } }), null, at)!;
  return buildStorageSnapshot(o, buildBreakdown(info()), source, at)!;
};

describe('storage snapshots', () => {
  it('records real values with a unique id, and the categories when measured', () => {
    const s = snap(T0);
    expect(s).toMatchObject({ at: T0, totalBytes: 100 * GB, usedBytes: 60 * GB, availableBytes: 40 * GB, usedPercent: 60, appCodeBytes: 20e6, categories: { available: true, reason: null } });
    expect(snap(T0 + 1).id).not.toBe(s.id);
  });
  it('records why categories are missing', () => {
    const o = buildOverview(info(), null, T0)!;
    const s = buildStorageSnapshot(o, buildBreakdown(info({ app: null, appReason: 'nope' })), 'manual')!;
    expect(s.appCodeBytes).toBeNull();
    expect(s.categories).toEqual({ available: false, reason: 'nope' });
  });
  it('rejects an invalid time', () => {
    expect(buildStorageSnapshot(buildOverview(info(), null, 5)!, buildBreakdown(info()), 'manual', 5)).toBeNull();
  });
  it('recomputes used and percentages from the two real numbers when loading', () => {
    const lie = { ...snap(T0), usedBytes: 1, usedPercent: 99, availablePercent: 99 };
    const fixed = sanitizeStorageSnapshot(lie)!;
    expect(fixed.usedBytes).toBe(60 * GB);
    expect(fixed.usedPercent).toBe(60);
  });
  it('rejects records that cannot be trusted, without throwing', () => {
    const good = snap(T0);
    for (const bad of [null, 3, 'x', [], {}, { ...good, id: '' }, { ...good, at: 5 }, { ...good, at: 'now' }, { ...good, totalBytes: -1 }, { ...good, availableBytes: 200 * GB }, { ...good, availableBytes: NaN }]) {
      expect(sanitizeStorageSnapshot(bad)).toBeNull();
    }
    const evil = {};
    Object.defineProperty(evil, 'id', { get() { throw new Error('x'); }, enumerable: true });
    expect(() => sanitizeStorageSnapshot(evil)).not.toThrow();
  });
  it('nulls bad category numbers and keeps the record', () => {
    const s = sanitizeStorageSnapshot({ ...snap(T0), appCodeBytes: -4, appDataBytes: 'a', appCacheBytes: 7 })!;
    expect([s.appCodeBytes, s.appDataBytes, s.appCacheBytes]).toEqual([null, null, 7]);
  });
});

describe('storage history list', () => {
  it('keeps newest first and refuses duplicates', () => {
    const a = snap(T0);
    const b = snap(T0 + 5 * MIN, 39);
    let r = appendStorageSnapshot([], a);
    r = appendStorageSnapshot(r.list, b) as typeof r;
    expect(r.list.map(s => s.at)).toEqual([b.at, a.at]);
    expect(appendStorageSnapshot(r.list, a)).toMatchObject({ added: false, reason: 'duplicate' });
    expect(appendStorageSnapshot(r.list, { ...snap(T0 + 99 * MIN), id: a.id })).toMatchObject({ added: false, reason: 'duplicate' });
  });
  it('refuses a second snapshot within 30 seconds', () => {
    const a = snap(T0);
    expect(appendStorageSnapshot([a], snap(T0 + 10_000, 39))).toMatchObject({ added: false, reason: 'tooSoon' });
    expect(waitMs([a], T0 + 10_000)).toBe(20_000);
    expect(waitMs([a], T0 + MIN)).toBe(0);
  });
  it('skips an automatic record when nothing changed, but not a manual one, and not when the last one is old', () => {
    const a = snap(T0);
    expect(appendStorageSnapshot([a], snap(T0 + 15 * MIN, 40, 'auto'))).toMatchObject({ added: false, reason: 'unchanged' });
    expect(appendStorageSnapshot([a], snap(T0 + 15 * MIN, 40, 'manual')).added).toBe(true);
    expect(appendStorageSnapshot([a], snap(T0 + 15 * MIN, 39.9, 'auto')).added).toBe(true); // 100 MB is a meaningful change
    expect(appendStorageSnapshot([a], snap(T0 + AUTO_KEEP_ALIVE_MS + MIN, 40, 'auto')).added).toBe(true);
    expect(appendStorageSnapshot([a], snap(T0 + 15 * MIN, 40, 'auto', 110)).added).toBe(true); // total changed
  });
  it('keeps at most 100 and drops the oldest', () => {
    let list: StorageSnapshot[] = [];
    for (let i = 0; i < STORAGE_HISTORY_LIMIT + 7; i++) list = appendStorageSnapshot(list, snap(T0 + i * 5 * MIN, 40 - (i % 10))).list;
    expect(list).toHaveLength(STORAGE_HISTORY_LIMIT);
    expect(list[0].at).toBe(T0 + (STORAGE_HISTORY_LIMIT + 6) * 5 * MIN);
    expect(list[list.length - 1].at).toBe(T0 + 7 * 5 * MIN);
    // a record older than all 100 is not kept
    expect(appendStorageSnapshot(list, snap(T0 - 5 * MIN)).added).toBe(false);
  });
  it('cleans a loaded list: bad records out, newest first, no duplicates, capped', () => {
    const a = snap(T0);
    const b = snap(T0 + HOUR, 39);
    const many = Array.from({ length: 150 }, (_, i) => snap(T0 + i * HOUR, 30 + (i % 5)));
    expect(sanitizeStorageHistory([a, 5, null, b, a, { ...b, id: 'other' }]).map(s => s.at)).toEqual([b.at, a.at]);
    expect(sanitizeStorageHistory(many)).toHaveLength(100);
    expect(sanitizeStorageHistory('nope')).toEqual([]);
    expect(sanitizeStorageHistory({ length: 5 })).toEqual([]);
  });
  it('chart points come only from real snapshots, oldest first, and ignore future dates', () => {
    const list = [snap(T0 + 2 * HOUR, 38), snap(T0 + HOUR, 39), snap(T0, 40), snap(T0 + 99 * HOUR, 10)];
    const used = storagePoints(list, 'usedBytes', T0 + 3 * HOUR, b => b / GB);
    expect(used).toEqual([{ at: T0, value: 60 }, { at: T0 + HOUR, value: 61 }, { at: T0 + 2 * HOUR, value: 62 }]);
    expect(storagePoints(list, 'usedPercent', T0 + 3 * HOUR).map(p => p.value)).toEqual([60, 61, 62]);
    expect(storagePoints([], 'usedBytes', T0)).toEqual([]);
  });
});

// ---- insights ----------------------------------------------------------------------------------------------

const ov = (availGb: number, at = T0 + 10 * HOUR, total = 100) => buildOverview(info({ data: { totalBytes: total * GB, availableBytes: availGb * GB } }), null, at)!;
const ids = (r: ReturnType<typeof storageInsights>) => r.findings.map(f => f.id);

describe('storage insights', () => {
  it('says so when storage is unavailable', () => {
    expect(ids(storageInsights(null, []))).toEqual(['data-unavailable']);
  });
  it('picks exactly one level finding at the documented limits', () => {
    expect(ids(storageInsights(ov(70), []))).toContain('usage-low');
    expect(ids(storageInsights(ov(50), []))).toContain('usage-moderate'); // 50% used
    expect(ids(storageInsights(ov(49), []))).toContain('usage-moderate');
    expect(ids(storageInsights(ov(15), []))).toContain('usage-moderate'); // exactly 15% free is not low
    expect(ids(storageInsights(ov(14.9), []))).toContain('low-space');
    expect(ids(storageInsights(ov(5), []))).toContain('low-space'); // exactly 5% free is not critical
    expect(ids(storageInsights(ov(4.9), []))).toContain('critical-space');
    for (const g of [70, 30, 10, 3]) {
      const r = storageInsights(ov(g), []);
      expect(r.findings.filter(f => ['usage-low', 'usage-moderate', 'low-space', 'critical-space'].includes(f.id))).toHaveLength(1);
    }
  });
  it('uses the right severity and never claims hardware damage', () => {
    const crit = storageInsights(ov(3), []).findings[0];
    expect(crit).toMatchObject({ id: 'critical-space', severity: 'serious' });
    expect(storageInsights(ov(10), []).findings[0].severity).toBe('warning');
    const text = JSON.stringify(storageInsights(ov(3), [snap(T0, 50)])).toLowerCase();
    expect(text).not.toMatch(/failing|faulty|broken|replace|delete your|will fail/);
    expect(crit.limitations.join(' ')).toMatch(/not a measure of the health of the storage chip/);
  });
  it('has supporting values and the reading count in every finding', () => {
    const r = storageInsights(ov(10), [snap(T0 + 8 * HOUR, 20)]);
    for (const f of r.findings) {
      expect(f.limitations.length).toBeGreaterThan(0);
      expect(f.explanation.length).toBeGreaterThan(10);
    }
    expect(r.findings.find(f => f.id === 'low-space')!.evidence.map(e => e.label)).toEqual(['Used', 'Available', 'Total']);
  });
  it('says history is insufficient with no earlier snapshot, and ignores a snapshot that is the current reading', () => {
    expect(ids(storageInsights(ov(40), []))).toContain('history-insufficient');
    const justNow = snap(T0 + 10 * HOUR - 10_000, 40);
    expect(ids(storageInsights(ov(40), [justNow]))).toContain('history-insufficient');
  });
  it('reports an increase (and the fall in available space) once, with both values', () => {
    const r = storageInsights(ov(35), [snap(T0 + 5 * HOUR, 40)]);
    expect(ids(r)).toContain('usage-increased');
    expect(ids(r)).not.toContain('usage-decreased');
    const f = r.findings.find(x => x.id === 'usage-increased')!;
    expect(f.severity).toBe('info');
    expect(f.evidence.map(e => e.label)).toEqual(expect.arrayContaining(['Used then', 'Used now', 'Change in used space', 'Available now']));
    expect(f.explanation).toMatch(/available space fell/);
  });
  it('a very large increase is a warning, a decrease is a note, a tiny change is stable', () => {
    expect(BIG_INCREASE_POINTS).toBe(10);
    expect(storageInsights(ov(30), [snap(T0 + 5 * HOUR, 42)]).findings.find(f => f.id === 'usage-increased')!.severity).toBe('warning');
    expect(ids(storageInsights(ov(50), [snap(T0 + 5 * HOUR, 40)]))).toContain('usage-decreased');
    expect(ids(storageInsights(ov(39.5), [snap(T0 + 5 * HOUR, 40)]))).toContain('usage-stable');
  });
  it('does not compare across a different total size or a very old snapshot', () => {
    const diff = storageInsights(ov(40), [snap(T0 + 5 * HOUR, 40, 'manual', 120)]);
    expect(diff.notes.join(' ')).toMatch(/not compared/);
    expect(ids(diff)).not.toContain('usage-increased');
    const old = storageInsights(ov(40, T0 + 200 * 24 * HOUR), [snap(T0, 60)]);
    expect(ids(old)).toContain('history-insufficient');
    expect(ids(old)).not.toContain('usage-increased');
  });
  it('has no duplicate findings and is ordered by severity', () => {
    const r = storageInsights(ov(3), [snap(T0 + 5 * HOUR, 20)]);
    expect(new Set(ids(r)).size).toBe(ids(r).length);
    const rank = { serious: 0, warning: 1, info: 2 } as const;
    const order = r.findings.map(f => rank[f.severity]);
    expect([...order].sort()).toEqual(order);
  });
});
