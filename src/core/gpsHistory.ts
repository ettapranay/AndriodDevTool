import { MAX_TS, MIN_TS } from './health';
import { GpsSession, locationAgeMs, SatelliteSummary, summarizeSatellites, validAccuracy } from './gps';

/**
 * GPS diagnostic history: pure logic. A snapshot holds measurements only. It never holds latitude, longitude, an
 * address, a route or a location trail: those values never reach JavaScript in the first place, and no field here could carry them.
 */

export const GPS_HISTORY_LIMIT = 100;
export const MIN_GAP_MS = 10_000;
export const GPS_LINE_JOIN_MAX_GAP_MS = 7 * 24 * 3_600_000;
const MAX_SCAN = 1000;

export type GpsSnapshot = {
  id: string;
  at: number;
  durationMs: number;
  inView: number | null;
  used: number | null;
  avgCn0: number | null;
  strongestCn0: number | null;
  weakestCn0: number | null;
  accuracyM: number | null;
  fixObtained: boolean;
  ttffMs: number | null;
  /** Why values are missing, in plain words. */
  reasons: string[];
};

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const validTime = (at: unknown): at is number => isNum(at) && at >= MIN_TS && at <= MAX_TS;
const numIn = (n: unknown, lo: number, hi: number): number | null => (isNum(n) && n >= lo && n <= hi ? n : null);
const byNewest = (a: GpsSnapshot, b: GpsSnapshot) => b.at - a.at;

let counter = 0;
export const newGpsId = (at: number): string => `gp${at.toString(36)}-${(counter++ % 1296).toString(36)}`;

/** Builds a snapshot from a finished (or running) session. `at` is when the user saved it. */
export function buildGpsSnapshot(session: GpsSession | null, at: number, endedAt: number): GpsSnapshot | null {
  if (!session || !validTime(at)) return null;
  const reasons: string[] = [];
  const summary: SatelliteSummary | null = session.satellites ? summarizeSatellites(session.satellites) : null;
  if (!summary) reasons.push('Android sent no satellite information during this session.');
  else if (!summary.cn0) reasons.push(summary.inView === 0 ? 'No satellites were in view, so there are no signal values.' : 'Android gave no C/N0 signal values.');
  if (!session.location?.fresh) reasons.push('No new GNSS location arrived, so there is no accuracy or time to first fix.');
  else if (session.location.accuracyM === null) reasons.push('The fix came without an accuracy value.');
  return sanitizeGpsSnapshot({
    id: newGpsId(at),
    at,
    durationMs: Math.max(0, endedAt - session.startedAt),
    inView: summary ? summary.inView : null,
    used: summary ? summary.used : null,
    avgCn0: summary?.cn0?.average ?? null,
    strongestCn0: summary?.cn0?.strongest ?? null,
    weakestCn0: summary?.cn0?.weakest ?? null,
    accuracyM: session.location?.fresh ? session.location.accuracyM : null,
    fixObtained: session.ttffMs !== null,
    ttffMs: session.ttffMs,
    reasons,
  });
}

/** Checks one saved record. Never throws. Out-of-range numbers are rejected (null), never clamped. Unknown fields are dropped. */
export function sanitizeGpsSnapshot(raw: unknown): GpsSnapshot | null {
  try {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== 'string' || r.id.length === 0 || r.id.length > 64) return null;
    if (!validTime(r.at)) return null;
    const dur = numIn(r.durationMs, 0, 24 * 3_600_000);
    if (dur === null) return null;
    const accuracy = isNum(r.accuracyM) && validAccuracy(r.accuracyM) ? r.accuracyM : null;
    const ttff = numIn(r.ttffMs, 0, 3_600_000);
    return {
      id: r.id,
      at: r.at,
      durationMs: dur,
      inView: numIn(r.inView, 0, 200),
      used: numIn(r.used, 0, 200),
      avgCn0: numIn(r.avgCn0, 0.1, 100),
      strongestCn0: numIn(r.strongestCn0, 0.1, 100),
      weakestCn0: numIn(r.weakestCn0, 0.1, 100),
      accuracyM: accuracy,
      fixObtained: r.fixObtained === true && ttff !== null,
      ttffMs: ttff,
      reasons: Array.isArray(r.reasons) ? r.reasons.filter((x): x is string => typeof x === 'string').slice(0, 6).map(x => x.slice(0, 200)) : [],
    };
  } catch {
    return null;
  }
}

export function sanitizeGpsHistory(raw: unknown): GpsSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const out: GpsSnapshot[] = [];
  const ids = new Set<string>();
  const times = new Set<number>();
  const n = Math.min(raw.length, MAX_SCAN);
  for (let i = 0; i < n; i++) {
    const s = sanitizeGpsSnapshot(raw[i]);
    if (!s || ids.has(s.id) || times.has(s.at)) continue;
    ids.add(s.id);
    times.add(s.at);
    out.push(s);
  }
  return out.sort(byNewest).slice(0, GPS_HISTORY_LIMIT);
}

export type GpsAppendResult =
  | { added: true; list: GpsSnapshot[] }
  | { added: false; list: GpsSnapshot[]; reason: 'invalid' | 'duplicate' | 'tooSoon' | 'tooOld' };

export function appendGpsSnapshot(list: GpsSnapshot[], snap: GpsSnapshot): GpsAppendResult {
  const clean = sanitizeGpsSnapshot(snap);
  if (!clean) return { added: false, list, reason: 'invalid' };
  if (list.some(s => s.at === clean.at || s.id === clean.id)) return { added: false, list, reason: 'duplicate' };
  if (list.some(s => Math.abs(s.at - clean.at) < MIN_GAP_MS)) return { added: false, list, reason: 'tooSoon' };
  const next = [...list, clean].sort(byNewest).slice(0, GPS_HISTORY_LIMIT);
  return next.includes(clean) ? { added: true, list: next } : { added: false, list, reason: 'tooOld' };
}

export type GpsMetric = 'inView' | 'used' | 'avgCn0' | 'accuracyM';

/** Chart points, oldest first, from real recorded values only. A snapshot without the value is left out, not filled in. */
export function gpsPoints(list: GpsSnapshot[], metric: GpsMetric, now: number): { at: number; value: number }[] {
  const out: { at: number; value: number }[] = [];
  for (const s of [...list].sort((a, b) => a.at - b.at)) {
    if (s.at > now) continue;
    const v = s[metric];
    if (v !== null) out.push({ at: s.at, value: v });
  }
  return out;
}

/** The latest snapshot, only if it is recent enough to show on the Dashboard as "recently measured". */
export const RECENT_MS = 60 * 60 * 1000;
export function recentSnapshot(list: GpsSnapshot[], now: number): GpsSnapshot | null {
  const s = list[0];
  return s && s.at <= now && now - s.at <= RECENT_MS ? s : null;
}

export { locationAgeMs };
