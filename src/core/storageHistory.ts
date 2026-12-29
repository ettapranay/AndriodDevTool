import { MAX_TS, MIN_TS } from './health';
import type { Overview, Breakdown } from './storage';
import { buildUsage } from './storage';

/**
 * Storage history: pure logic. A snapshot is saved only when the internal-storage size could really be read; categories are
 * kept only when genuinely measured and otherwise stored as null with the reason, never guessed.
 */

export const STORAGE_HISTORY_LIMIT = 100;
/** Two snapshots closer than this are treated as an accidental double tap. */
export const MIN_GAP_MS = 30_000;
/** A change in available space smaller than this is not "meaningful" (used only to skip repeated automatic records). */
export const MEANINGFUL_CHANGE_BYTES = 1_048_576;
/** An automatic record is skipped when nothing changed, unless the newest saved one is at least this old. */
export const AUTO_KEEP_ALIVE_MS = 6 * 3_600_000;
/** A chart never draws a line across a gap longer than this. */
export const STORAGE_LINE_JOIN_MAX_GAP_MS = 7 * 24 * 3_600_000;
const MAX_SCAN = 1000;

export type StorageSource = 'manual' | 'auto';

export type StorageSnapshot = {
  id: string;
  at: number;
  source: StorageSource;
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  usedPercent: number;
  availablePercent: number;
  /** This app's own measurements. Each is null when it was not measured. */
  appCodeBytes: number | null;
  appDataBytes: number | null;
  appCacheBytes: number | null;
  /** Whether the category measurements were available, and if not, why. */
  categories: { available: boolean; reason: string | null };
};

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const validTime = (at: unknown): at is number => isNum(at) && at >= MIN_TS && at <= MAX_TS;
const byNewest = (a: StorageSnapshot, b: StorageSnapshot) => b.at - a.at;
const nonNegOrNull = (n: unknown): number | null => (isNum(n) && n >= 0 && n <= 1e15 ? n : null);

let counter = 0;
export const newStorageId = (at: number): string => `st${at.toString(36)}-${(counter++ % 1296).toString(36)}`;

/** Builds a snapshot from a reading. Null when the time is invalid. The categories come from `breakdown`. */
export function buildStorageSnapshot(overview: Overview, breakdown: Breakdown, source: StorageSource, at: number = overview.at): StorageSnapshot | null {
  if (!validTime(at)) return null;
  const i = overview.internal;
  const pick = (key: 'appCode' | 'appData' | 'appCache') => breakdown.rows.find(r => r.key === key)?.bytes ?? null;
  return sanitizeStorageSnapshot({
    id: newStorageId(at),
    at,
    source,
    totalBytes: i.totalBytes,
    usedBytes: i.usedBytes,
    availableBytes: i.availableBytes,
    usedPercent: i.usedPercent,
    availablePercent: i.availablePercent,
    appCodeBytes: pick('appCode'),
    appDataBytes: pick('appData'),
    appCacheBytes: pick('appCache'),
    categories: { available: breakdown.rows.length > 0, reason: breakdown.rows.length > 0 ? null : breakdown.appReason },
  });
}

/** Checks one saved record. Never throws. Out-of-range values are rejected, not clamped. */
export function sanitizeStorageSnapshot(raw: unknown): StorageSnapshot | null {
  try {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== 'string' || r.id.length === 0 || r.id.length > 64) return null;
    if (!validTime(r.at)) return null;
    const usage = buildUsage({ totalBytes: r.totalBytes, availableBytes: r.availableBytes });
    if (!usage || (isNum(r.availableBytes) && r.availableBytes > usage.totalBytes)) return null;
    const cat = r.categories && typeof r.categories === 'object' ? (r.categories as Record<string, unknown>) : {};
    const reason = typeof cat.reason === 'string' ? cat.reason.slice(0, 200) : null;
    const appCodeBytes = nonNegOrNull(r.appCodeBytes);
    const appDataBytes = nonNegOrNull(r.appDataBytes);
    const appCacheBytes = nonNegOrNull(r.appCacheBytes);
    const any = appCodeBytes !== null || appDataBytes !== null || appCacheBytes !== null;
    return {
      id: r.id,
      at: r.at,
      source: r.source === 'auto' ? 'auto' : 'manual',
      // used and percentages are always recomputed from the two real numbers, so a damaged record cannot disagree with itself
      totalBytes: usage.totalBytes,
      availableBytes: usage.availableBytes,
      usedBytes: usage.usedBytes,
      usedPercent: usage.usedPercent,
      availablePercent: usage.availablePercent,
      appCodeBytes,
      appDataBytes,
      appCacheBytes,
      categories: { available: any, reason: any ? null : reason },
    };
  } catch {
    return null;
  }
}

/** Cleans a whole saved list: bad records dropped, duplicates removed, newest first, at most the limit. Never throws. */
export function sanitizeStorageHistory(raw: unknown): StorageSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const out: StorageSnapshot[] = [];
  const ids = new Set<string>();
  const times = new Set<number>();
  const n = Math.min(raw.length, MAX_SCAN);
  for (let i = 0; i < n; i++) {
    const s = sanitizeStorageSnapshot(raw[i]);
    if (!s || ids.has(s.id) || times.has(s.at)) continue;
    ids.add(s.id);
    times.add(s.at);
    out.push(s);
  }
  return out.sort(byNewest).slice(0, STORAGE_HISTORY_LIMIT);
}

export type StorageAppendResult =
  | { added: true; list: StorageSnapshot[] }
  | { added: false; list: StorageSnapshot[]; reason: 'invalid' | 'duplicate' | 'tooSoon' | 'unchanged' | 'tooOld' };

/** True when the two readings differ in a way that matters: another total, or available space moved by 1 MB or more. */
export function changedMeaningfully(a: StorageSnapshot, b: StorageSnapshot): boolean {
  return a.totalBytes !== b.totalBytes || Math.abs(a.availableBytes - b.availableBytes) >= MEANINGFUL_CHANGE_BYTES;
}

/**
 * Adds one snapshot, newest first, keeping at most STORAGE_HISTORY_LIMIT. Rejected (list unchanged) when:
 * invalid; same timestamp as a saved one; within 30 s of one; or an AUTOMATIC record whose values did not change
 * meaningfully since the newest saved record (unless that record is 6 hours old or more).
 */
export function appendStorageSnapshot(list: StorageSnapshot[], snap: StorageSnapshot): StorageAppendResult {
  const clean = sanitizeStorageSnapshot(snap);
  if (!clean) return { added: false, list, reason: 'invalid' };
  if (list.some(s => s.at === clean.at || s.id === clean.id)) return { added: false, list, reason: 'duplicate' };
  if (list.some(s => Math.abs(s.at - clean.at) < MIN_GAP_MS)) return { added: false, list, reason: 'tooSoon' };
  const newest = list[0];
  if (clean.source === 'auto' && newest && newest.at < clean.at && clean.at - newest.at < AUTO_KEEP_ALIVE_MS && !changedMeaningfully(newest, clean)) {
    return { added: false, list, reason: 'unchanged' };
  }
  const next = [...list, clean].sort(byNewest).slice(0, STORAGE_HISTORY_LIMIT);
  return next.includes(clean) ? { added: true, list: next } : { added: false, list, reason: 'tooOld' };
}

/** How long to wait before another snapshot is accepted (0 = now). */
export function waitMs(list: StorageSnapshot[], at: number): number {
  let wait = 0;
  for (const s of list) {
    const gap = Math.abs(s.at - at);
    if (gap < MIN_GAP_MS) wait = Math.max(wait, MIN_GAP_MS - gap);
  }
  return wait;
}

export type StorageMetric = 'usedBytes' | 'availableBytes' | 'usedPercent';

/** Chart points, oldest first, from real snapshots only. Nothing is filled in. */
export function storagePoints(list: StorageSnapshot[], metric: StorageMetric, now: number, convert: (bytes: number) => number = b => b): { at: number; value: number }[] {
  return [...list]
    .filter(s => s.at <= now)
    .sort((a, b) => a.at - b.at)
    .map(s => ({ at: s.at, value: metric === 'usedPercent' ? s.usedPercent : convert(s[metric]) }));
}
