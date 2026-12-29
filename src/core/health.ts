import type { AndroidHealth, BatteryInfo, ChargeStatus } from '../native/batteryInfo';
import type { ThermalStatus } from '../native/cpuInfo';
import type { MemoryInfo } from '../native/memoryInfo';
import { estimateFullCapacityMah, healthLabel, sanitizeCycleCount } from './battery';
import {
  BATTERY_HOT_C,
  BATTERY_WARM_C,
  CHECKS,
  CheckId,
  CheckStatus,
  DEFAULT_FORMATTERS,
  DiagnosisReport,
  Formatters,
  RAM_LOW_AVAILABLE_PERCENT,
  SOH_LOW_PERCENT,
  STORAGE_FAIL_PERCENT,
  STORAGE_WARN_PERCENT,
} from './diagnosis';
import { formatDateTime } from './format';
import { buildRamBreakdown, buildStorage } from './memory';
import { available, Readable, unavailable, UnavailableReason, unavailableMessage } from './readable';

/**
 * Device Health History: pure logic. Nothing here reads hardware, touches React, or calls Date.now()
 * (the time is always passed in). A reading the phone did not give is stored as null together with the
 * REASON it is missing, and it is never filled in, averaged or guessed.
 */

// ---- limits -----------------------------------------------------------------------------------------------

export const HEALTH_LIMIT = 200;
/** Two manual/automatic snapshots closer than this are treated as an accidental double tap. */
export const MIN_GAP_MS = 30_000;
/** A chart never draws a line across a gap longer than this. */
export const LINE_JOIN_MAX_GAP_MS = 24 * 3_600_000;
/** Absolute bounds for a believable timestamp. They do not depend on "now", so fixing a wrong clock loses nothing. */
export const MIN_TS = Date.UTC(2020, 0, 1);
export const MAX_TS = Date.UTC(2100, 0, 1);
/** Hydration never inspects more records than this, however large a damaged store is. */
const MAX_SCAN = 2000;
const MAX_DIAGNOSIS_MS = 10 * 60_000;
const DAY = 86_400_000;

// ---- model ------------------------------------------------------------------------------------------------

export type SnapshotSource = 'manual' | 'diagnosis' | 'auto';
const SOURCES: SnapshotSource[] = ['manual', 'diagnosis', 'auto'];

export const METRIC_KEYS = [
  'batteryPercent',
  'chargeStatus',
  'batteryHealth',
  'batteryTempC',
  'batteryVoltageMv',
  'sohPercent',
  'cycleCount',
  'estCapacityMah',
  'ramAvailablePercent',
  'lowMemory',
  'storageUsedPercent',
  'thermal',
] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

export const NUMERIC_METRICS = [
  'batteryPercent',
  'batteryTempC',
  'batteryVoltageMv',
  'sohPercent',
  'cycleCount',
  'estCapacityMah',
  'ramAvailablePercent',
  'storageUsedPercent',
] as const;
export type NumericMetric = (typeof NUMERIC_METRICS)[number];

/** Plausible range of each stored number. A value outside it is treated as "not reported", never clamped. */
const RANGES: Record<Exclude<NumericMetric, 'cycleCount'>, [number, number]> = {
  batteryPercent: [0, 100],
  batteryTempC: [-40, 100],
  batteryVoltageMv: [2000, 6000],
  sohPercent: [0, 100],
  estCapacityMah: [500, 30_000],
  ramAvailablePercent: [0, 100],
  storageUsedPercent: [0, 100],
};

const CHARGE_STATUSES: ChargeStatus[] = ['charging', 'discharging', 'full', 'notCharging', 'unknown'];
const HEALTHS: AndroidHealth[] = ['good', 'overheat', 'dead', 'overVoltage', 'failure', 'cold', 'unknown'];
const THERMALS: ThermalStatus[] = ['none', 'light', 'moderate', 'severe', 'critical', 'emergency', 'shutdown'];
const THERMAL_RANK: Record<ThermalStatus, number> = { none: 0, light: 1, moderate: 2, severe: 3, critical: 4, emergency: 5, shutdown: 6 };
const CHECK_STATUSES: CheckStatus[] = ['passed', 'warning', 'failed', 'unavailable'];
const REASONS = Object.keys(unavailableMessage) as UnavailableReason[];

export type DiagnosisSummary = {
  /** Worst result, using the same rule as overallResult() in diagnosis.ts. */
  overall: CheckStatus;
  counts: Record<CheckStatus, number>;
  /** Only checks that ran. A saved summary always comes from a COMPLETED run, so all nine are normally present. */
  checks: Partial<Record<CheckId, CheckStatus>>;
  durationMs: number;
};

export type HealthSnapshot = {
  /** Epoch milliseconds. */
  at: number;
  source: SnapshotSource;
  batteryPercent: number | null;
  chargeStatus: ChargeStatus;
  /** Android's own report. It is NOT a measurement of capacity. */
  batteryHealth: AndroidHealth;
  batteryTempC: number | null;
  batteryVoltageMv: number | null;
  /** Reported by the phone (Android 14+). Not independently verified. */
  sohPercent: number | null;
  cycleCount: number | null;
  /** An ESTIMATE from the charge counter, only stored when the level was high enough for it to mean something. */
  estCapacityMah: number | null;
  ramAvailablePercent: number | null;
  lowMemory: boolean | null;
  /** Internal storage only. The read-only system partition is always full and is never recorded. */
  storageUsedPercent: number | null;
  /** Android's coarse thermal status. It is not a temperature. */
  thermal: ThermalStatus | null;
  diagnosis?: DiagnosisSummary;
  /** Why a field is missing. Every null field (and every 'unknown' enum) has an entry. */
  na?: Partial<Record<MetricKey, UnavailableReason>>;
};

/** What each metric's value type is once "missing" is taken out. */
export type MetricValues = {
  batteryPercent: number;
  chargeStatus: Exclude<ChargeStatus, 'unknown'>;
  batteryHealth: Exclude<AndroidHealth, 'unknown'>;
  batteryTempC: number;
  batteryVoltageMv: number;
  sohPercent: number;
  cycleCount: number;
  estCapacityMah: number;
  ramAvailablePercent: number;
  lowMemory: boolean;
  storageUsedPercent: number;
  thermal: ThermalStatus;
};

// ---- small helpers ----------------------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const inRange = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null;
const round1 = (n: number) => Math.round(n * 10) / 10;
const validAt = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= MIN_TS && v <= MAX_TS;
const isReason = (v: unknown): v is UnavailableReason => typeof v === 'string' && (REASONS as string[]).includes(v);
const oneOf = <T extends string>(v: unknown, list: T[]): T | null => (typeof v === 'string' && (list as string[]).includes(v) ? (v as T) : null);

function cleanNumber(metric: NumericMetric, v: unknown): number | null {
  if (metric === 'cycleCount') return sanitizeCycleCount(typeof v === 'number' && Number.isFinite(v) ? v : null);
  const [lo, hi] = RANGES[metric];
  return inRange(v, lo, hi);
}

const isMissing = (s: Omit<HealthSnapshot, 'na'>, k: MetricKey): boolean => {
  const v = s[k];
  return v === null || v === 'unknown';
};

/** Adds the "why is it missing" map: one entry for every missing field, a valid reason or 'notReported'. */
function withReasons(s: Omit<HealthSnapshot, 'na'>, given: Partial<Record<MetricKey, unknown>> | undefined): HealthSnapshot {
  const na: Partial<Record<MetricKey, UnavailableReason>> = {};
  for (const k of METRIC_KEYS) {
    if (isMissing(s, k)) {
      const g = given?.[k];
      na[k] = isReason(g) ? g : 'notReported';
    }
  }
  return Object.keys(na).length ? { ...s, na } : { ...s };
}

// ---- diagnosis summary ------------------------------------------------------------------------------------

function tally(checks: Partial<Record<CheckId, CheckStatus>>): Record<CheckStatus, number> {
  const counts: Record<CheckStatus, number> = { passed: 0, warning: 0, failed: 0, unavailable: 0 };
  for (const c of CHECKS) {
    const st = checks[c.id];
    if (st) counts[st] += 1;
  }
  return counts;
}

function makeDiagnosisSummary(checks: Partial<Record<CheckId, CheckStatus>>, durationMs: number): DiagnosisSummary | null {
  const clean: Partial<Record<CheckId, CheckStatus>> = {};
  for (const c of CHECKS) {
    const st = oneOf(checks[c.id], CHECK_STATUSES);
    if (st) clean[c.id] = st;
  }
  if (!Object.keys(clean).length) return null;
  const d = inRange(durationMs, 0, MAX_DIAGNOSIS_MS);
  if (d == null) return null;
  const counts = tally(clean);
  // Same rule as overallResult() in diagnosis.ts.
  const overall: CheckStatus = counts.failed ? 'failed' : counts.warning ? 'warning' : counts.passed ? 'passed' : 'unavailable';
  return { overall, counts, checks: clean, durationMs: Math.round(d) };
}

/**
 * The summary to store for a finished diagnosis. Returns null unless ALL checks produced a result,
 * so a cancelled or partial run can never be saved as a completed one.
 */
export function summarizeDiagnosis(report: DiagnosisReport): DiagnosisSummary | null {
  const checks: Partial<Record<CheckId, CheckStatus>> = {};
  for (const r of report.results) checks[r.id] = r.status;
  if (!CHECKS.every(c => checks[c.id] !== undefined)) return null;
  return makeDiagnosisSummary(checks, report.durationMs);
}

// ---- building a snapshot ----------------------------------------------------------------------------------

export type CaptureInput = {
  at: number;
  source: SnapshotSource;
  /** null = the read failed. */
  battery: BatteryInfo | null;
  /** null = the read failed. */
  memory: MemoryInfo | null;
  /** null = the phone gave none. undefined = the read failed. */
  thermal: ThermalStatus | null | undefined;
  /** Android API level (passed in so this file stays free of React Native). Used only to explain missing values. */
  apiLevel: number;
  diagnosis?: DiagnosisSummary;
};

/**
 * Turns real readings into one snapshot. Returns null when the timestamp is invalid, or when nothing at all
 * was read and there is no diagnosis to record (an all-empty record would only pollute the history).
 */
export function buildSnapshot(input: CaptureInput): HealthSnapshot | null {
  if (!validAt(input.at)) return null;
  const b = input.battery;
  const m = input.memory;
  const api = Number.isFinite(input.apiLevel) ? input.apiLevel : 0;
  const given: Partial<Record<MetricKey, UnavailableReason>> = {};

  const pct = b ? inRange(b.percent, 0, 100) : null;
  const batteryPercent = pct == null ? null : round1(pct);
  const temp = b ? inRange(b.temperatureC, ...RANGES.batteryTempC) : null;
  const sohPercent = b ? inRange(b.stateOfHealthPercent, ...RANGES.sohPercent) : null;
  if (sohPercent == null) given.sohPercent = api > 0 && api < 34 ? 'requiresNewerAndroid' : 'notReported';

  const estCapacityMah = b ? estimateFullCapacityMah(b.chargeCounterUah, b.percent) : null;
  if (estCapacityMah == null && b && b.percent != null && b.percent < 15) given.estCapacityMah = 'needsMoreData';

  const thermal = oneOf(input.thermal, THERMALS);
  if (thermal == null) given.thermal = api > 0 && api < 29 ? 'requiresNewerAndroid' : 'notReported';

  let ramAvailablePercent: number | null = null;
  let lowMemory: boolean | null = null;
  let storageUsedPercent: number | null = null;
  if (m) {
    if (m.totalRamBytes > 0) {
      const ram = buildRamBreakdown(m);
      if (ram.totalBytes > 0) ramAvailablePercent = inRange(round1((ram.availableBytes / ram.totalBytes) * 100), 0, 100);
    }
    lowMemory = typeof m.lowMemory === 'boolean' ? m.lowMemory : null;
    const internal = (m.volumes ?? []).find(v => v.kind === 'internal' && v.totalBytes > 0);
    if (internal) {
      const u = buildStorage(internal);
      storageUsedPercent = inRange(round1((u.usedBytes / u.totalBytes) * 100), 0, 100);
    }
  }

  const base: Omit<HealthSnapshot, 'na'> = {
    at: input.at,
    source: input.source,
    batteryPercent,
    chargeStatus: b ? (oneOf(b.status, CHARGE_STATUSES) ?? 'unknown') : 'unknown',
    batteryHealth: b ? (oneOf(b.health, HEALTHS) ?? 'unknown') : 'unknown',
    batteryTempC: temp == null ? null : round1(temp),
    batteryVoltageMv: b ? inRange(b.voltageMv, ...RANGES.batteryVoltageMv) : null,
    sohPercent,
    cycleCount: b ? sanitizeCycleCount(b.cycleCount) : null,
    estCapacityMah,
    ramAvailablePercent,
    lowMemory,
    storageUsedPercent,
    thermal,
  };
  const diagnosis = input.diagnosis ? sanitizeDiagnosis(input.diagnosis) : undefined;
  const gotAnything = METRIC_KEYS.some(k => !isMissing(base, k));
  if (!gotAnything && !diagnosis) return null;

  const snap = withReasons(base, given);
  return diagnosis ? { ...snap, diagnosis } : snap;
}

// ---- cleaning saved data ----------------------------------------------------------------------------------

function sanitizeDiagnosis(raw: unknown): DiagnosisSummary | undefined {
  if (!isObj(raw) || !isObj(raw.checks)) return undefined;
  const checks: Partial<Record<CheckId, CheckStatus>> = {};
  for (const c of CHECKS) {
    const st = oneOf((raw.checks as Record<string, unknown>)[c.id], CHECK_STATUSES);
    if (st) checks[c.id] = st;
  }
  return makeDiagnosisSummary(checks, raw.durationMs as number) ?? undefined;
}

/**
 * One saved record, or null when it cannot be trusted. Counts and the overall result are recomputed, not believed.
 * Never throws: saved data comes from JSON, which cannot hold a throwing property, but an object built in code could.
 */
export function sanitizeSnapshot(raw: unknown): HealthSnapshot | null {
  try {
    return readSnapshot(raw);
  } catch {
    return null;
  }
}

function readSnapshot(raw: unknown): HealthSnapshot | null {
  if (!isObj(raw) || !validAt(raw.at)) return null;
  const source = oneOf(raw.source, SOURCES);
  if (!source) return null;
  const storedNa = isObj(raw.na) ? (raw.na as Partial<Record<MetricKey, unknown>>) : undefined;
  const lowMemory = typeof raw.lowMemory === 'boolean' ? raw.lowMemory : null;
  const base: Omit<HealthSnapshot, 'na'> = {
    at: raw.at,
    source,
    batteryPercent: cleanNumber('batteryPercent', raw.batteryPercent),
    chargeStatus: oneOf(raw.chargeStatus, CHARGE_STATUSES) ?? 'unknown',
    batteryHealth: oneOf(raw.batteryHealth, HEALTHS) ?? 'unknown',
    batteryTempC: cleanNumber('batteryTempC', raw.batteryTempC),
    batteryVoltageMv: cleanNumber('batteryVoltageMv', raw.batteryVoltageMv),
    sohPercent: cleanNumber('sohPercent', raw.sohPercent),
    cycleCount: cleanNumber('cycleCount', raw.cycleCount),
    estCapacityMah: cleanNumber('estCapacityMah', raw.estCapacityMah),
    ramAvailablePercent: cleanNumber('ramAvailablePercent', raw.ramAvailablePercent),
    lowMemory,
    storageUsedPercent: cleanNumber('storageUsedPercent', raw.storageUsedPercent),
    thermal: oneOf(raw.thermal, THERMALS),
  };
  const snap = withReasons(base, storedNa);
  const diagnosis = raw.diagnosis === undefined ? undefined : sanitizeDiagnosis(raw.diagnosis);
  return diagnosis ? { ...snap, diagnosis } : snap;
}

const byNewest = (a: HealthSnapshot, b: HealthSnapshot) => b.at - a.at;

/**
 * Cleans a saved list: bad records are dropped, the rest are sorted newest first, an identical timestamp keeps
 * only one record, and at most HEALTH_LIMIT are kept. Never throws, whatever the input is.
 */
export function sanitizeHealth(raw: unknown): HealthSnapshot[] {
  try {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<number>();
    const out: HealthSnapshot[] = [];
    for (const item of raw.slice(0, MAX_SCAN)) {
      const s = sanitizeSnapshot(item);
      if (!s || seen.has(s.at)) continue;
      seen.add(s.at);
      out.push(s);
    }
    return out.sort(byNewest).slice(0, HEALTH_LIMIT);
  } catch {
    return []; // the list itself could not even be read (for example, a throwing array element)
  }
}

// ---- adding a snapshot ------------------------------------------------------------------------------------

export type AppendResult = { list: HealthSnapshot[]; added: boolean; reason?: 'duplicate' | 'tooSoon' | 'tooOld' | 'invalid' };

/**
 * Adds one snapshot to a history. Rejects (and returns the same list) when the record is invalid, has the same
 * timestamp as an existing one, or - for manual and automatic snapshots - lands within MIN_GAP_MS of any saved one.
 * A diagnosis snapshot skips the gap rule so it is never lost. The newest HEALTH_LIMIT records are kept.
 */
export function appendSnapshot(list: HealthSnapshot[], snap: HealthSnapshot): AppendResult {
  const clean = sanitizeSnapshot(snap);
  if (!clean) return { list, added: false, reason: 'invalid' };
  if (list.some(s => s.at === clean.at)) return { list, added: false, reason: 'duplicate' };
  if (clean.source !== 'diagnosis' && list.some(s => Math.abs(s.at - clean.at) < MIN_GAP_MS)) {
    return { list, added: false, reason: 'tooSoon' };
  }
  const next = [...list, clean].sort(byNewest).slice(0, HEALTH_LIMIT);
  // With a full list, a record older than all 200 saved ones is simply not kept.
  return next.includes(clean) ? { list: next, added: true } : { list, added: false, reason: 'tooOld' };
}

/** How long to wait before a manual snapshot is accepted again (0 when it is accepted now). */
export function waitMs(list: HealthSnapshot[], at: number): number {
  let wait = 0;
  for (const s of list) {
    const gap = Math.abs(s.at - at);
    if (gap < MIN_GAP_MS) wait = Math.max(wait, MIN_GAP_MS - gap);
  }
  return wait;
}

// ---- reading a value back, with its reason ----------------------------------------------------------------

/** One metric of a snapshot as the app's usual value-or-reason type. */
export function toReadable<K extends MetricKey>(s: HealthSnapshot, key: K): Readable<MetricValues[K]> {
  const v = s[key];
  if (v === null || v === 'unknown') return unavailable<MetricValues[K]>(s.na?.[key] ?? 'notReported');
  return available(v as MetricValues[K]);
}

// ---- ranges and trends ------------------------------------------------------------------------------------

export type HistoryRange = '7d' | '30d' | 'all';

/** Snapshots inside the range, newest first. Records dated after "now" (a clock that was moved) are left out. */
export function filterRange(list: HealthSnapshot[], range: HistoryRange, now: number): HealthSnapshot[] {
  const from = range === 'all' ? -Infinity : now - (range === '7d' ? 7 : 30) * DAY;
  return list.filter(s => s.at <= now && s.at >= from).sort(byNewest);
}

export type TrendPoint = { at: number; value: number };

export type TrendSummary = {
  metric: NumericMetric;
  /** Only real readings of this metric, oldest first. Missing readings are not filled in. */
  points: TrendPoint[];
  recordsInRange: number;
  withValue: number;
  /** Records in the range that had no value for this metric. */
  missing: number;
  latest: TrendPoint | null;
  first: TrendPoint | null;
  min: number | null;
  max: number | null;
  spanMs: number;
  /** True when there are enough readings (2) to draw a chart. */
  enough: boolean;
  /** Latest minus first. Only given with at least 3 readings spread over at least a day. */
  change: number | null;
  /** Why there is not enough data (null when there is). */
  note: string | null;
};

export function summarizeTrends(list: HealthSnapshot[], metric: NumericMetric): TrendSummary {
  const points: TrendPoint[] = [];
  for (const s of list) {
    const v = s[metric];
    if (typeof v === 'number' && Number.isFinite(v)) points.push({ at: s.at, value: v });
  }
  points.sort((a, b) => a.at - b.at);
  const first = points[0] ?? null;
  const latest = points[points.length - 1] ?? null;
  const spanMs = first && latest ? latest.at - first.at : 0;
  const enough = points.length >= 2;
  const reliableChange = points.length >= 3 && spanMs >= DAY;
  const note =
    points.length === 0
      ? 'No readings with this value yet.'
      : enough
        ? null
        : 'Needs at least 2 readings with this value; there is 1.';
  return {
    metric,
    points,
    recordsInRange: list.length,
    withValue: points.length,
    missing: list.length - points.length,
    latest,
    first,
    min: points.length ? Math.min(...points.map(p => p.value)) : null,
    max: points.length ? Math.max(...points.map(p => p.value)) : null,
    spanMs,
    enough,
    change: reliableChange && first && latest ? round1(latest.value - first.value) : null,
    note,
  };
}

/**
 * Splits readings (oldest first) into runs that may be joined by a line. Two neighbours more than maxGapMs apart
 * start a new run, so a chart never draws a line across missing time. A run of one reading is drawn as a dot.
 */
export function buildTrendSegments(points: TrendPoint[], maxGapMs: number = LINE_JOIN_MAX_GAP_MS): TrendPoint[][] {
  const sorted = [...points].sort((a, b) => a.at - b.at);
  const out: TrendPoint[][] = [];
  for (const p of sorted) {
    const run = out[out.length - 1];
    if (run && p.at - run[run.length - 1].at <= maxGapMs) run.push(p);
    else out.push([p]);
  }
  return out;
}

// ---- smart findings ---------------------------------------------------------------------------------------

export type FindingSeverity = 'info' | 'warning' | 'serious';

export type FindingId =
  | 'battery-temp'
  | 'battery-temp-repeated'
  | 'storage-high'
  | 'storage-rising'
  | 'ram-low-often'
  | 'low-memory-flag'
  | 'thermal-repeated'
  | 'thermal-severe'
  | 'battery-health-report'
  | 'soh-low'
  | 'soh-dropped'
  | 'capacity-changed'
  | 'diagnosis-recurring';

export type Finding = {
  id: FindingId;
  /** "serious" means "needs attention soon". It never means a hardware failure was proven. */
  severity: FindingSeverity;
  title: string;
  explanation: string;
  evidence: { label: string; value: string }[];
  /** How many readings the finding is based on. */
  records: number;
  window: { from: number; to: number } | null;
  limitations: string[];
};

export type FindingsResult = { findings: Finding[]; notes: string[] };

/** Minimum readings for the "pattern" findings, and for the "change over time" findings. */
export const MIN_PATTERN_READINGS = 5;
export const MIN_TREND_READINGS = 3;

const SEVERITY_ORDER: Record<FindingSeverity, number> = { serious: 0, warning: 1, info: 2 };

const median = (nums: number[]): number => {
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

const windowOf = (pts: { at: number }[]): { from: number; to: number } | null =>
  pts.length ? { from: pts[0].at, to: pts[pts.length - 1].at } : null;

/**
 * Conservative, explainable findings from saved readings. Each states what it is based on and what it cannot tell.
 * One reading is only ever used for facts about that moment (for example "the last temperature was 47 °C"),
 * never for trends, and nothing here claims a hardware fault. Thresholds come from diagnosis.ts so they stay in one place.
 */
export function smartFindings(list: HealthSnapshot[], now: number, fmt: Pick<Formatters, 'temp'> = DEFAULT_FORMATTERS): FindingsResult {
  const asc = list.filter(s => s.at <= now).sort((a, b) => a.at - b.at);
  const findings: Finding[] = [];
  const notes: string[] = [];
  if (!asc.length) return { findings, notes: ['No snapshots yet. Take a snapshot to start your history.'] };

  const series = (m: NumericMetric): TrendPoint[] => {
    const pts: TrendPoint[] = [];
    for (const s of asc) {
      const v = s[m];
      if (typeof v === 'number') pts.push({ at: s.at, value: v });
    }
    return pts;
  };
  const when = (at: number) => formatDateTime(at);

  // Battery temperature, right now and repeatedly.
  const temps = series('batteryTempC');
  const lastTemp = temps[temps.length - 1];
  if (lastTemp && lastTemp.value >= BATTERY_WARM_C) {
    const hot = lastTemp.value >= BATTERY_HOT_C;
    findings.push({
      id: 'battery-temp',
      severity: hot ? 'serious' : 'warning',
      title: hot ? 'The battery was very hot' : 'The battery was warm',
      explanation: `The latest battery temperature reading, ${fmt.temp(lastTemp.value)} at ${when(lastTemp.at)}, is at or above this app's ${hot ? `${fmt.temp(BATTERY_HOT_C)} high` : `${fmt.temp(BATTERY_WARM_C)} warm`} limit.`,
      evidence: [{ label: 'Latest temperature', value: `${fmt.temp(lastTemp.value)} (${when(lastTemp.at)})` }],
      records: 1,
      window: { from: lastTemp.at, to: lastTemp.at },
      limitations: ['This is one reading. Charging, gaming, a hot room or sunlight all warm a battery normally.'],
    });
  }
  const warmCount = temps.filter(p => p.value >= BATTERY_WARM_C).length;
  if (temps.length >= MIN_PATTERN_READINGS && warmCount >= 3) {
    findings.push({
      id: 'battery-temp-repeated',
      severity: 'warning',
      title: 'The battery was often warm',
      explanation: `${warmCount} of ${temps.length} saved temperature readings were at or above ${fmt.temp(BATTERY_WARM_C)}.`,
      evidence: [
        { label: 'Warm readings', value: `${warmCount} of ${temps.length}` },
        { label: 'Highest', value: fmt.temp(Math.max(...temps.map(p => p.value))) },
      ],
      records: temps.length,
      window: windowOf(temps),
      limitations: ['Snapshots are often taken while you use the phone, which warms it. A full diagnosis is itself a short load.'],
    });
  }

  // Storage.
  const storage = series('storageUsedPercent');
  const lastStorage = storage[storage.length - 1];
  if (lastStorage && lastStorage.value >= STORAGE_WARN_PERCENT) {
    const full = lastStorage.value >= STORAGE_FAIL_PERCENT;
    findings.push({
      id: 'storage-high',
      severity: full ? 'serious' : 'warning',
      title: full ? 'Internal storage is almost full' : 'Internal storage is getting full',
      explanation: `Internal storage was ${lastStorage.value}% full at ${when(lastStorage.at)}. This app warns above ${STORAGE_WARN_PERCENT}% and again above ${STORAGE_FAIL_PERCENT}%.`,
      evidence: [{ label: 'Internal storage used', value: `${lastStorage.value}% (${when(lastStorage.at)})` }],
      records: 1,
      window: { from: lastStorage.at, to: lastStorage.at },
      limitations: ['A fact about the latest reading, not a prediction. Very full storage can make a phone slow.'],
    });
  }
  const sTrend = summarizeTrends(asc, 'storageUsedPercent');
  if (sTrend.change != null && sTrend.spanMs >= 7 * DAY && sTrend.change >= 5 && sTrend.latest && sTrend.first) {
    findings.push({
      id: 'storage-rising',
      severity: 'info',
      title: 'Storage use has risen',
      explanation: `Internal storage use rose by ${sTrend.change} percentage points between ${when(sTrend.first.at)} and ${when(sTrend.latest.at)}.`,
      evidence: [
        { label: 'First reading', value: `${sTrend.first.value}%` },
        { label: 'Latest reading', value: `${sTrend.latest.value}%` },
      ],
      records: sTrend.withValue,
      window: windowOf(sTrend.points),
      limitations: ['This describes what happened. It does not predict when storage will run out.'],
    });
  }

  // Memory.
  const rams = series('ramAvailablePercent');
  const lowRam = rams.filter(p => p.value < RAM_LOW_AVAILABLE_PERCENT).length;
  if (rams.length >= MIN_PATTERN_READINGS && lowRam / rams.length >= 0.6) {
    findings.push({
      id: 'ram-low-often',
      severity: 'info',
      title: 'Free memory was often low',
      explanation: `Available memory was under ${RAM_LOW_AVAILABLE_PERCENT}% in ${lowRam} of ${rams.length} readings.`,
      evidence: [{ label: 'Readings under the limit', value: `${lowRam} of ${rams.length}` }],
      records: rams.length,
      window: windowOf(rams),
      limitations: ['Android keeps memory busy on purpose, so low free memory alone is not a fault. Closing apps may help.'],
    });
  }
  const lowFlags = asc.filter(s => s.lowMemory === true).length;
  const flagReadings = asc.filter(s => s.lowMemory !== null).length;
  if (lowFlags >= 3) {
    findings.push({
      id: 'low-memory-flag',
      severity: 'warning',
      title: 'Android reported low memory several times',
      explanation: `Android's own low-memory signal was on in ${lowFlags} of ${flagReadings} readings.`,
      evidence: [{ label: 'Low-memory readings', value: `${lowFlags} of ${flagReadings}` }],
      records: flagReadings,
      window: windowOf(asc.filter(s => s.lowMemory !== null)),
      limitations: ["This is Android's software signal about memory pressure. It says nothing about the memory hardware."],
    });
  }

  // Thermal status.
  const therm = asc.filter(s => s.thermal !== null);
  const rank = (s: HealthSnapshot) => THERMAL_RANK[s.thermal as ThermalStatus];
  const hotStatus = therm.filter(s => rank(s) >= THERMAL_RANK.moderate).length;
  if (therm.length >= MIN_PATTERN_READINGS && hotStatus >= 3) {
    findings.push({
      id: 'thermal-repeated',
      severity: 'warning',
      title: 'Android often reported a warm phone',
      explanation: `Android's thermal status was "moderate" or worse in ${hotStatus} of ${therm.length} readings.`,
      evidence: [{ label: 'Readings "moderate" or worse', value: `${hotStatus} of ${therm.length}` }],
      records: therm.length,
      window: windowOf(therm),
      limitations: ['The thermal status is coarse and is not a temperature. It depends on what the phone was doing and on the room.'],
    });
  }
  const severe = therm.filter(s => rank(s) >= THERMAL_RANK.severe);
  if (severe.length >= 1) {
    const last = severe[severe.length - 1];
    findings.push({
      id: 'thermal-severe',
      severity: severe.length >= 2 ? 'serious' : 'warning',
      title: severe.length >= 2 ? 'Android reported a severe heat state more than once' : 'Android reported a severe heat state',
      explanation: `Android's thermal status was "${last.thermal}" at ${when(last.at)}${severe.length >= 2 ? `, and "severe" or worse in ${severe.length} readings in total` : ''}.`,
      evidence: [{ label: 'Latest severe reading', value: `${last.thermal} (${when(last.at)})` }],
      records: therm.length,
      window: windowOf(therm),
      limitations: ['This reports what Android said at that moment. It does not show the cause, and it does not prove a fault.'],
    });
  }

  // Battery health as Android reports it.
  const healths = asc.filter(s => s.batteryHealth !== 'unknown');
  const lastHealth = healths[healths.length - 1];
  if (lastHealth) {
    const bad = (s: HealthSnapshot) => ['overheat', 'dead', 'overVoltage', 'failure'].includes(s.batteryHealth);
    const badCount = healths.filter(bad).length;
    if (bad(lastHealth) || lastHealth.batteryHealth === 'cold') {
      const isBad = bad(lastHealth);
      findings.push({
        id: 'battery-health-report',
        severity: !isBad ? 'info' : badCount >= 2 ? 'serious' : 'warning',
        title: isBad ? `Android reported a battery problem: ${healthLabel[lastHealth.batteryHealth]}` : 'Android reported a cold battery',
        explanation: `Android's own battery health report was "${healthLabel[lastHealth.batteryHealth]}" at ${when(lastHealth.at)}${isBad && badCount >= 2 ? `, and a problem was reported in ${badCount} readings` : ''}.`,
        evidence: [{ label: "Android's report", value: healthLabel[lastHealth.batteryHealth] }],
        records: healths.length,
        window: windowOf(healths),
        limitations: ["This is Android's report, not a measurement of the battery's capacity. A cold battery usually recovers when it warms up."],
      });
    }
  }

  // Reported state of health (Android 14 and newer).
  const sohs = series('sohPercent');
  const lowSoh = sohs.filter(p => p.value < SOH_LOW_PERCENT).length;
  const lastSoh = sohs[sohs.length - 1];
  if (lastSoh && lastSoh.value < SOH_LOW_PERCENT && lowSoh >= MIN_TREND_READINGS) {
    findings.push({
      id: 'soh-low',
      severity: 'warning',
      title: 'The phone reports a lower battery state of health',
      explanation: `The state of health the phone reports was under ${SOH_LOW_PERCENT}% in ${lowSoh} of ${sohs.length} readings (latest ${lastSoh.value}%).`,
      evidence: [{ label: 'Latest reported state of health', value: `${lastSoh.value}%` }],
      records: sohs.length,
      window: windowOf(sohs),
      limitations: ['The figure comes from the phone itself and is not verified by this app.'],
    });
  }
  const sohTrend = summarizeTrends(asc, 'sohPercent');
  if (sohTrend.change != null && sohTrend.spanMs >= 14 * DAY && sohTrend.change <= -3 && sohTrend.first && sohTrend.latest) {
    findings.push({
      id: 'soh-dropped',
      severity: 'info',
      title: 'The reported battery state of health went down',
      explanation: `The phone's reported state of health went from ${sohTrend.first.value}% to ${sohTrend.latest.value}% between ${when(sohTrend.first.at)} and ${when(sohTrend.latest.at)}.`,
      evidence: [
        { label: 'First reading', value: `${sohTrend.first.value}%` },
        { label: 'Latest reading', value: `${sohTrend.latest.value}%` },
      ],
      records: sohTrend.withValue,
      window: windowOf(sohTrend.points),
      limitations: ['Reported by the phone, not measured by this app. Batteries age gradually and this alone does not mean a fault.'],
    });
  }

  // Estimated capacity: compare the oldest three with the newest three, so one noisy reading cannot decide.
  const caps = series('estCapacityMah');
  if (caps.length >= 6 && caps[caps.length - 1].at - caps[0].at >= 14 * DAY) {
    const early = median(caps.slice(0, 3).map(p => p.value));
    const late = median(caps.slice(-3).map(p => p.value));
    const rel = (late - early) / early;
    if (Math.abs(rel) >= 0.15) {
      findings.push({
        id: 'capacity-changed',
        severity: 'info',
        title: 'The estimated battery capacity differs from earlier',
        explanation: `The middle of the three oldest estimates was about ${Math.round(early)} mAh and of the three newest about ${Math.round(late)} mAh (${rel > 0 ? '+' : ''}${Math.round(rel * 100)}%).`,
        evidence: [
          { label: 'Earlier (median of 3)', value: `about ${Math.round(early)} mAh` },
          { label: 'Recent (median of 3)', value: `about ${Math.round(late)} mAh` },
        ],
        records: caps.length,
        window: windowOf(caps),
        limitations: [
          'This is an estimate from the charge counter. It changes with battery level and temperature, so it is NOT a measurement of battery health.',
        ],
      });
    }
  }

  // Diagnoses with problems.
  const diags = asc.filter(s => s.diagnosis);
  const recent = diags.slice(-3);
  const withFailures = recent.filter(s => (s.diagnosis?.counts.failed ?? 0) > 0);
  if (recent.length >= 2 && withFailures.length >= 2) {
    const last = recent[recent.length - 1].diagnosis!;
    const failedNames = CHECKS.filter(c => last.checks[c.id] === 'failed').map(c => c.title);
    findings.push({
      id: 'diagnosis-recurring',
      severity: 'warning',
      title: 'Recent diagnoses found problems',
      explanation: `${withFailures.length} of your last ${recent.length} full diagnoses reported at least one failed check.`,
      evidence: [
        { label: 'Diagnoses with a failed check', value: `${withFailures.length} of ${recent.length}` },
        ...(failedNames.length ? [{ label: 'Failed in the latest run', value: failedNames.join(', ') }] : []),
      ],
      records: recent.length,
      window: windowOf(recent),
      limitations: ['A diagnosis reads what Android reports. A failed check points at what to look at, and does not prove a fault.'],
    });
  }

  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.id.localeCompare(b.id));

  // Tell the user what is missing, so an empty list is never mistaken for "all good".
  if (temps.length < MIN_PATTERN_READINGS || rams.length < MIN_PATTERN_READINGS || therm.length < MIN_PATTERN_READINGS) {
    notes.push(
      `Pattern findings need at least ${MIN_PATTERN_READINGS} readings of the same value. You have ${temps.length} temperature, ${rams.length} memory and ${therm.length} heat-status readings.`,
    );
  }
  if (asc[asc.length - 1].at - asc[0].at < 7 * DAY || asc.length < MIN_TREND_READINGS) {
    notes.push(
      `Findings about change over time need at least ${MIN_TREND_READINGS} readings spread over 7 days or more (14 days for battery estimates). You have ${asc.length} snapshot${asc.length === 1 ? '' : 's'} over ${Math.max(0, Math.floor((asc[asc.length - 1].at - asc[0].at) / DAY))} day${Math.floor((asc[asc.length - 1].at - asc[0].at) / DAY) === 1 ? '' : 's'}.`,
    );
  }
  return { findings, notes };
}
