import type { ChargingSource } from '../native/batteryInfo';
import { ChargingObservation, isPlugged, MAX_GAP_MS, SpeedInput, validTime } from './charging';

/**
 * Charging sessions: the model, the engine that follows readings, and the cleaning of saved data.
 * Pure functions only. A session never contains a value that was not read: when the app was not watching,
 * the session is closed at its LAST real reading and marked incomplete. Nothing is filled in.
 */

// ---- limits -----------------------------------------------------------------------------------------------

export const MAX_SESSIONS = 100;
export const MAX_SAMPLES = 48;
/** A new chart point is added when the percentage changes, the temperature moves this much, or this long has passed. */
const SAMPLE_TEMP_DELTA_C = 0.5;
const SAMPLE_EVERY_MS = 5 * 60_000;

// ---- model ------------------------------------------------------------------------------------------------

/** One chart point of a session: [time, percent or null, temperature or null]. Compact on purpose. */
export type Sample = [at: number, percent: number | null, tempC: number | null];

export type EndReason =
  /** The charger was removed (seen by the app). */
  | 'unplugged'
  /** Android reported the battery full. */
  | 'full'
  /** There were no readings for a long time (app closed, phone restarted or locked). Ended at the last reading. */
  | 'gap'
  /** The user switched automatic monitoring off. Ended at the last reading. */
  | 'monitoringOff';

export type ReadingStats = { count: number; min: number; max: number; sum: number };

export type ChargingSession = {
  id: string;
  startedAt: number;
  /** null while the session is still active. */
  endedAt: number | null;
  endReason: EndReason | null;
  /** Time of the latest reading in the session. */
  lastAt: number;
  startPercent: number | null;
  /** The latest percentage read inside the session. */
  endPercent: number | null;
  startTempC: number | null;
  maxTempC: number | null;
  endTempC: number | null;
  sources: ChargingSource[];
  /** Time covered by two neighbouring "charging" readings that were close together. */
  chargingMs: number;
  observations: number;
  /** Times the charger stayed connected but Android stopped charging. */
  interruptions: number;
  samples: Sample[];
  voltageMv: ReadingStats | null;
  /** Only believable current readings (see normalizeCurrent). null when the phone never gave one. */
  currentMa: ReadingStats | null;
  /** The previous reading's status, so the next reading can tell "charging then paused". */
  lastStatus: ChargingObservation['status'];
};

/** True when the session ended because it really finished (unplugged or full), not because the app lost sight of it. */
export const isComplete = (s: ChargingSession): boolean => s.endReason === 'unplugged' || s.endReason === 'full';

export const sessionDurationMs = (s: ChargingSession): number => (s.endedAt ?? s.lastAt) - s.startedAt;

export function speedInput(s: ChargingSession): SpeedInput {
  return { startedAt: s.startedAt, startPercent: s.startPercent, endPercent: s.endPercent, chargingMs: s.chargingMs };
}

export const averageCurrent = (s: ChargingSession): number | null => (s.currentMa && s.currentMa.count ? Math.round(s.currentMa.sum / s.currentMa.count) : null);

// ---- helpers ----------------------------------------------------------------------------------------------

const addStat = (stat: ReadingStats | null, v: number | null): ReadingStats | null => {
  if (v === null || !Number.isFinite(v)) return stat;
  if (!stat) return { count: 1, min: v, max: v, sum: v };
  return { count: stat.count + 1, min: Math.min(stat.min, v), max: Math.max(stat.max, v), sum: stat.sum + v };
};

const unionSources = (a: ChargingSource[], b: ChargingSource[]): ChargingSource[] => {
  const order: ChargingSource[] = ['ac', 'usb', 'wireless', 'dock'];
  return order.filter(s => a.includes(s) || b.includes(s));
};

/** Thins a long sample list to MAX_SAMPLES by dropping every second point (the first and last are always kept). */
export function thinSamples(samples: Sample[]): Sample[] {
  let out = samples;
  while (out.length > MAX_SAMPLES) {
    const last = out[out.length - 1];
    out = out.filter((_, i) => i % 2 === 0);
    if (out[out.length - 1] !== last) out.push(last);
  }
  return out;
}

function withSample(s: ChargingSession, o: ChargingObservation, force = false): Sample[] {
  const prev = s.samples[s.samples.length - 1];
  const same = prev && prev[0] === o.at;
  const changed =
    !prev ||
    (o.percent !== null && prev[1] !== o.percent) ||
    (o.tempC !== null && (prev[2] === null || Math.abs(o.tempC - prev[2]) >= SAMPLE_TEMP_DELTA_C)) ||
    o.at - prev[0] >= SAMPLE_EVERY_MS;
  if (same || !(changed || force)) return s.samples;
  return thinSamples([...s.samples, [o.at, o.percent, o.tempC]]);
}

let counter = 0;
/** A unique id: the start time plus a counter, so two sessions can never share one even in the same millisecond. */
export const newSessionId = (at: number): string => `s${at.toString(36)}-${(counter++ % 1296).toString(36)}`;

// ---- the engine -------------------------------------------------------------------------------------------

export type Advance = {
  /** The session now in progress (null when none). */
  active: ChargingSession | null;
  /** Sessions that ended because of this reading (at most two: a lost one, and then none new ends at once). */
  finished: ChargingSession[];
  /** True when `active` or `finished` differs from before. */
  changed: boolean;
};

function start(o: ChargingObservation, id: string): ChargingSession {
  return {
    id,
    startedAt: o.at,
    endedAt: null,
    endReason: null,
    lastAt: o.at,
    startPercent: o.percent,
    endPercent: o.percent,
    startTempC: o.tempC,
    maxTempC: o.tempC,
    endTempC: o.tempC,
    sources: unionSources([], o.sources),
    chargingMs: 0,
    observations: 1,
    interruptions: 0,
    samples: [[o.at, o.percent, o.tempC]],
    voltageMv: addStat(null, o.voltageMv),
    currentMa: addStat(null, o.currentMa),
    lastStatus: o.status,
  };
}

/** Records one more reading inside a running session. */
function extend(s: ChargingSession, o: ChargingObservation): ChargingSession {
  const gap = o.at - s.lastAt;
  const continuous = s.lastStatus === 'charging' && o.status === 'charging';
  return {
    ...s,
    lastAt: o.at,
    endPercent: o.percent ?? s.endPercent,
    maxTempC: o.tempC === null ? s.maxTempC : s.maxTempC === null ? o.tempC : Math.max(s.maxTempC, o.tempC),
    endTempC: o.tempC ?? s.endTempC,
    sources: unionSources(s.sources, o.sources),
    chargingMs: s.chargingMs + (continuous && gap > 0 ? gap : 0),
    observations: s.observations + 1,
    interruptions: s.interruptions + (s.lastStatus === 'charging' && o.status === 'notCharging' ? 1 : 0),
    samples: withSample(s, o),
    voltageMv: addStat(s.voltageMv, o.voltageMv),
    currentMa: o.status === 'charging' ? addStat(s.currentMa, o.currentMa) : s.currentMa,
    lastStatus: o.status,
  };
}

/** Closes a session. `at` is when it ended; the last reading is added as a final chart point if it is not there yet. */
function close(s: ChargingSession, endedAt: number, reason: EndReason): ChargingSession {
  const last = s.samples[s.samples.length - 1];
  const samples = last && last[0] === s.lastAt ? s.samples : thinSamples([...s.samples, [s.lastAt, s.endPercent, s.endTempC]]);
  return { ...s, endedAt, endReason: reason, samples };
}

/**
 * Follows one new reading.
 *  - A session starts when Android reports "charging" with a known percentage (never when the battery is already full).
 *  - It continues while a charger stays connected, and counts a connected-but-paused charger as an interruption.
 *  - It ends as COMPLETE when the charger is removed or Android reports full.
 *  - If there was no reading for longer than MAX_GAP_MS (or the clock went backwards) it ends as INCOMPLETE at the last real
 *    reading, and a new session starts if the phone is charging now. Nothing is guessed about the missing time.
 */
export function advance(active: ChargingSession | null, o: ChargingObservation, makeId: (at: number) => string = newSessionId): Advance {
  if (!validTime(o.at)) return { active, finished: [], changed: false };
  const finished: ChargingSession[] = [];
  let current = active;

  if (current) {
    if (o.at === current.lastAt) return { active: current, finished, changed: false }; // the same reading again
    if (o.at < current.lastAt || o.at - current.lastAt > MAX_GAP_MS) {
      finished.push(close(current, current.lastAt, 'gap'));
      current = null;
    }
  }

  if (current) {
    if (!isPlugged(o) || o.status === 'discharging') {
      // Unplugged: the session ends. The end values stay those of the last reading that was still on the charger.
      return { active: null, finished: [close(current, o.at, 'unplugged')], changed: true };
    }
    if (o.status === 'full') {
      return { active: null, finished: [close(extend(current, o), o.at, 'full')], changed: true };
    }
    const next = extend(current, o);
    return { active: next, finished, changed: true };
  }

  const canStart = o.status === 'charging' && isPlugged(o) && o.percent !== null && o.percent < 100;
  if (canStart) return { active: start(o, makeId(o.at)), finished, changed: true };
  return { active: null, finished, changed: finished.length > 0 };
}

/**
 * Closes a session that was saved as "active" but is now too old to continue (the app was closed or the phone restarted).
 * It ends at its last real reading, as incomplete. Returns null when it is still recent enough to carry on.
 */
export function closeIfStale(active: ChargingSession, now: number): ChargingSession | null {
  return now - active.lastAt > MAX_GAP_MS || now < active.lastAt ? close(active, active.lastAt, 'gap') : null;
}

/** Ends an active session because the user turned monitoring off. */
export const closeForMonitoringOff = (active: ChargingSession): ChargingSession => close(active, active.lastAt, 'monitoringOff');

/** The saved copy of a running session is refreshed only when something worth saving changed, or every 30 s. */
export const SAVE_EVERY_MS = 30_000;
export function needsSave(saved: ChargingSession | null, next: ChargingSession | null): boolean {
  if (saved === next) return false;
  if (!saved || !next) return true;
  return (
    saved.id !== next.id ||
    saved.endPercent !== next.endPercent ||
    saved.lastStatus !== next.lastStatus ||
    saved.sources.length !== next.sources.length ||
    saved.interruptions !== next.interruptions ||
    next.lastAt - saved.lastAt >= SAVE_EVERY_MS
  );
}

// ---- keeping the list -------------------------------------------------------------------------------------

/** Adds a finished session, newest first, no duplicate ids, at most MAX_SESSIONS (the oldest are removed). */
export function addSession(list: ChargingSession[], s: ChargingSession): ChargingSession[] {
  if (s.endedAt === null || list.some(x => x.id === s.id)) return list;
  return [s, ...list].sort((a, b) => b.startedAt - a.startedAt).slice(0, MAX_SESSIONS);
}

// ---- cleaning saved data ----------------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const END_REASONS: EndReason[] = ['unplugged', 'full', 'gap', 'monitoringOff'];
const STATUSES = ['charging', 'discharging', 'full', 'notCharging', 'unknown'] as const;
const SOURCES: ChargingSource[] = ['ac', 'usb', 'wireless', 'dock'];

function cleanStats(raw: unknown, lo: number, hi: number): ReadingStats | null {
  if (!isObj(raw)) return null;
  const count = num(raw.count, 1, 1_000_000);
  const min = num(raw.min, lo, hi);
  const max = num(raw.max, lo, hi);
  const sum = num(raw.sum, -1e12, 1e12);
  if (count === null || min === null || max === null || sum === null || min > max) return null;
  return { count: Math.round(count), min, max, sum };
}

function cleanSamples(raw: unknown): Sample[] {
  if (!Array.isArray(raw)) return [];
  const out: Sample[] = [];
  for (const r of raw.slice(0, 500)) {
    if (!Array.isArray(r) || !validTime(r[0])) continue;
    const pct = num(r[1], 0, 100);
    const t = num(r[2], -40, 100);
    if (pct === null && t === null) continue;
    out.push([r[0], pct, t]);
  }
  out.sort((a, b) => a[0] - b[0]);
  return thinSamples(out);
}

/**
 * One saved session, or null when it cannot be trusted. Numbers outside their plausible range become null (not clamped).
 * An ACTIVE session (endedAt null) is allowed only when `allowActive` is true. Never throws.
 */
export function sanitizeSession(raw: unknown, allowActive = false): ChargingSession | null {
  try {
    if (!isObj(raw) || typeof raw.id !== 'string' || !raw.id || raw.id.length > 40) return null;
    if (!validTime(raw.startedAt) || !validTime(raw.lastAt) || raw.lastAt < raw.startedAt) return null;
    const ended = raw.endedAt === null || raw.endedAt === undefined ? null : raw.endedAt;
    const endReason = END_REASONS.includes(raw.endReason as EndReason) ? (raw.endReason as EndReason) : null;
    if (ended === null) {
      if (!allowActive) return null;
    } else if (!validTime(ended) || ended < raw.startedAt || endReason === null) {
      return null;
    }
    const sources = Array.isArray(raw.sources) ? SOURCES.filter(s => (raw.sources as unknown[]).includes(s)) : [];
    const samples = cleanSamples(raw.samples);
    return {
      id: raw.id,
      startedAt: raw.startedAt,
      endedAt: ended,
      endReason: ended === null ? null : endReason,
      lastAt: raw.lastAt,
      startPercent: num(raw.startPercent, 0, 100),
      endPercent: num(raw.endPercent, 0, 100),
      startTempC: num(raw.startTempC, -40, 100),
      maxTempC: num(raw.maxTempC, -40, 100),
      endTempC: num(raw.endTempC, -40, 100),
      sources,
      chargingMs: num(raw.chargingMs, 0, 30 * 86_400_000) ?? 0,
      observations: Math.round(num(raw.observations, 0, 10_000_000) ?? 0),
      interruptions: Math.round(num(raw.interruptions, 0, 100_000) ?? 0),
      samples,
      voltageMv: cleanStats(raw.voltageMv, 2000, 6000),
      currentMa: cleanStats(raw.currentMa, -20_000, 20_000),
      lastStatus: (STATUSES as readonly string[]).includes(raw.lastStatus as string) ? (raw.lastStatus as ChargingSession['lastStatus']) : 'unknown',
    };
  } catch {
    return null;
  }
}

/** Cleans the saved list: bad records dropped, newest first, one record per id, at most MAX_SESSIONS. Never throws. */
export function sanitizeSessions(raw: unknown): ChargingSession[] {
  try {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: ChargingSession[] = [];
    for (const item of raw.slice(0, 1000)) {
      const s = sanitizeSession(item);
      if (!s || seen.has(s.id)) continue;
      seen.add(s.id);
      out.push(s);
    }
    return out.sort((a, b) => b.startedAt - a.startedAt).slice(0, MAX_SESSIONS);
  } catch {
    return [];
  }
}
