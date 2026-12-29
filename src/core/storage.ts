import type { MemoryInfo } from '../native/memoryInfo';
import type { OwnAppStorage, SizePair, StorageInfo } from '../native/storageInfo';

/**
 * Storage Analyzer: pure logic. Nothing here reads hardware, touches React, or calls Date.now().
 *
 * Sources (see ExplanationCodeAndFlow.md, Part 12.4):
 *  - The numbers shown as "Internal storage" come from StatFs on the user-data partition (Environment.getDataDirectory()).
 *    That is the same source the Memory tab and Health history use, so the app never disagrees with itself.
 *  - StorageStatsManager reports the storage the way Android Settings counts it. Its total is usually a rounded "marketing"
 *    size (for example 128 GB) larger than the partition, so it is shown separately as extra information, never mixed in.
 *  - Only this app's own storage can be measured. Everything else is reported as unavailable, with the reason.
 */

/** Informational limits, not proof of any fault. They are documented in the app and used by storageInsights.ts. */
export const LOW_AVAILABLE_PERCENT = 15;
export const CRITICAL_AVAILABLE_PERCENT = 5;
/** Used percentage below this is "low usage"; from here up to the low-space limit it is "moderate". */
export const MODERATE_USED_PERCENT = 50;

const round1 = (n: number) => Math.round(n * 10) / 10;
const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** One measured size pair, cleaned: used = total - available, and available can never be negative or above the total. */
export type Usage = {
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  /** One decimal. usedPercent + availablePercent is always 100 (within rounding). */
  usedPercent: number;
  availablePercent: number;
};

export function buildUsage(pair: { totalBytes: unknown; availableBytes: unknown } | null | undefined): Usage | null {
  if (!pair || !isNum(pair.totalBytes) || !isNum(pair.availableBytes)) return null;
  const total = pair.totalBytes;
  if (total <= 0) return null;
  if (pair.availableBytes < 0) return null;
  const available = Math.min(pair.availableBytes, total); // an inconsistent reading cannot exceed the total
  const used = total - available;
  const usedPercent = round1((used / total) * 100);
  return { totalBytes: total, availableBytes: available, usedBytes: used, usedPercent, availablePercent: round1(100 - usedPercent) };
}

export type Overview = {
  /** The main numbers: StatFs on the data partition (or the existing MemoryInfo internal volume if StorageInfo failed). */
  internal: Usage;
  /** Where `internal` came from. */
  internalSource: 'statfs' | 'memoryInfo';
  /** Filesystem type of the data partition, or null if Android would not show it. */
  filesystem: string | null;
  /** Android Settings' view (StorageStatsManager), if it was readable. Shown as extra information only. */
  settingsView: Usage | null;
  removable: Usage[];
  /** When the reading was taken. */
  at: number;
};

/**
 * Builds the overview from the new StorageInfo reading, falling back to the internal volume of the existing MemoryInfo
 * reading. Returns null when neither gives a usable internal-storage size.
 */
export function buildOverview(info: StorageInfo | null | undefined, memory: MemoryInfo | null | undefined, at: number): Overview | null {
  let internal = buildUsage(info?.data);
  let internalSource: Overview['internalSource'] = 'statfs';
  if (!internal) {
    const vol = (memory?.volumes ?? []).find(v => v?.kind === 'internal');
    internal = buildUsage(vol);
    internalSource = 'memoryInfo';
  }
  if (!internal) return null;
  const fs = typeof info?.filesystem === 'string' && /^[a-z0-9_.-]{1,24}$/i.test(info.filesystem) ? info.filesystem : null;
  return {
    internal,
    internalSource,
    filesystem: fs,
    settingsView: buildUsage(info?.statsManager),
    removable: (info?.removable ?? []).map(buildUsage).filter((u): u is Usage => u !== null),
    at,
  };
}

// ---- breakdown ----------------------------------------------------------------------------------------------

export type BreakdownRow = { key: 'appCode' | 'appData' | 'appCache'; label: string; bytes: number };
export type BreakdownGap = { label: string; reason: string };

export type Breakdown = {
  /** Only this app's own storage can be measured. */
  rows: BreakdownRow[];
  source: OwnAppStorage['source'] | null;
  /** Why the app's own numbers are missing, if they are. */
  appReason: string | null;
  /** Things Android does not let a normal app measure, each with its reason. Never filled with estimates. */
  unavailable: BreakdownGap[];
  /** Always false: these rows are never a full breakdown of the device storage and are not presented as one. */
  complete: false;
  /** Sum of the rows (this app only). */
  appTotalBytes: number | null;
};

const RESTRICTED = 'Android does not let apps measure this without special usage access, and this app does not ask for it.';

export function buildBreakdown(info: StorageInfo | null | undefined): Breakdown {
  const rows: BreakdownRow[] = [];
  const app = info?.app ?? null;
  if (app) {
    if (isNum(app.codeBytes) && app.codeBytes >= 0) rows.push({ key: 'appCode', label: 'This app (installed code)', bytes: app.codeBytes });
    if (isNum(app.dataBytes) && app.dataBytes >= 0) rows.push({ key: 'appData', label: 'This app (saved data)', bytes: app.dataBytes });
    if (isNum(app.cacheBytes) && app.cacheBytes >= 0) rows.push({ key: 'appCache', label: 'This app (cache)', bytes: app.cacheBytes });
  }
  return {
    rows,
    source: rows.length ? app!.source : null,
    appReason: rows.length ? null : (info?.appReason ?? (info ? 'Android did not report this app\'s storage use.' : 'Storage details could not be read.')),
    unavailable: [
      { label: 'Other apps and their caches', reason: RESTRICTED },
      { label: 'Photos, videos, audio and documents', reason: 'Measuring them would mean reading your files or media. This app does not scan personal files and does not ask for media or file access.' },
      { label: 'System and reserved space', reason: 'Android does not report a reliable value to apps.' },
    ],
    complete: false,
    appTotalBytes: rows.length ? rows.reduce((a, r) => a + r.bytes, 0) : null,
  };
}

/** Plain words for where a breakdown came from. */
export const breakdownSourceLabel: Record<OwnAppStorage['source'], string> = {
  storageStats: 'Android storage statistics for this app',
  appDirectories: "this app's own folders, added up (Android did not give its statistics)",
};

/** Converts bytes into the units a chart uses (GB or GiB, matching the Settings choice). */
export function bytesToChartUnit(bytes: number, system: 'decimal' | 'binary'): number {
  return bytes / (system === 'binary' ? 1024 ** 3 : 1e9);
}

export type { SizePair };

/** For the Dashboard card: the numbers the Dashboard already reads, plus whether the free space is low. No extra reading is made. */
export function storageCardSummary(totalBytes: number | null | undefined, availableBytes: number | null | undefined): (Usage & { level: 'ok' | 'low' | 'critical' }) | null {
  const u = buildUsage({ totalBytes, availableBytes });
  if (!u) return null;
  return { ...u, level: u.availablePercent < CRITICAL_AVAILABLE_PERCENT ? 'critical' : u.availablePercent < LOW_AVAILABLE_PERCENT ? 'low' : 'ok' };
}
