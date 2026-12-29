import { DEFAULT_FORMATTERS } from './diagnosis';
import { formatDateTime } from './format';
import type { FindingSeverity } from './health';
import { CRITICAL_AVAILABLE_PERCENT, LOW_AVAILABLE_PERCENT, MODERATE_USED_PERCENT, Overview } from './storage';
import type { StorageSnapshot } from './storageHistory';

/**
 * Storage insights: conservative, explainable observations from real measurements.
 * They are informational. Available space says nothing about whether the storage hardware is healthy,
 * so no finding ever claims damage, failure or that something must be deleted.
 */

export type StorageFindingId =
  | 'critical-space'
  | 'low-space'
  | 'usage-moderate'
  | 'usage-low'
  | 'usage-increased'
  | 'usage-decreased'
  | 'usage-stable'
  | 'history-insufficient'
  | 'data-unavailable';

export type StorageFinding = {
  id: StorageFindingId;
  severity: FindingSeverity;
  title: string;
  explanation: string;
  evidence: { label: string; value: string }[];
  records: number;
  window: { from: number; to: number } | null;
  limitations: string[];
};

export type StorageInsights = { findings: StorageFinding[]; notes: string[] };

/** Used percentage points of change that count as "increased" or "decreased". Smaller is "stable". */
export const CHANGE_POINTS = 1;
/** An increase at least this large (in points) is flagged as a warning instead of a note. */
export const BIG_INCREASE_POINTS = 10;
/** Snapshots newer than this before the current reading are treated as the current reading itself, not as "previous". */
export const SAME_READING_MS = 60_000;
/** A previous snapshot older than this is too far back to say what "changed". */
export const MAX_COMPARE_AGE_MS = 90 * 24 * 3_600_000;

const SAFE = 'Free space is not a measure of the health of the storage chip, and a full phone is not a fault.';
const rank: Record<FindingSeverity, number> = { serious: 0, warning: 1, info: 2 };

type Fmt = { bytes: (n: number) => string };

export function storageInsights(
  overview: Overview | null,
  history: StorageSnapshot[],
  options: { fmt?: Partial<Fmt> } = {},
): StorageInsights {
  const bytes = options.fmt?.bytes ?? ((n: number) => DEFAULT_FORMATTERS.bytes(n));
  const findings: StorageFinding[] = [];
  const notes: string[] = [];

  if (!overview) {
    findings.push({
      id: 'data-unavailable',
      severity: 'info',
      title: 'Storage information is not available right now',
      explanation: 'The phone did not report a usable internal-storage size, so nothing can be measured or compared.',
      evidence: [],
      records: 0,
      window: null,
      limitations: ['Some phones restrict storage information, and a reading can fail. Try Refresh.'],
    });
    return { findings, notes };
  }

  const u = overview.internal;
  const now = overview.at;
  const evidence = [
    { label: 'Used', value: `${bytes(u.usedBytes)} (${u.usedPercent.toFixed(1)}%)` },
    { label: 'Available', value: `${bytes(u.availableBytes)} (${u.availablePercent.toFixed(1)}%)` },
    { label: 'Total', value: bytes(u.totalBytes) },
  ];
  const win = { from: now, to: now };

  if (u.availablePercent < CRITICAL_AVAILABLE_PERCENT) {
    findings.push({
      id: 'critical-space',
      severity: 'serious',
      title: 'Available storage is critically low',
      explanation: `Only ${u.availablePercent.toFixed(1)}% of the internal storage is free, below this app's ${CRITICAL_AVAILABLE_PERCENT}% limit. Phones can slow down or be unable to save new files, install updates or take photos when almost no space is left.`,
      evidence,
      records: 1,
      window: win,
      limitations: [SAFE, `The ${CRITICAL_AVAILABLE_PERCENT}% limit is this app's own informational threshold, not an Android rule.`],
    });
  } else if (u.availablePercent < LOW_AVAILABLE_PERCENT) {
    findings.push({
      id: 'low-space',
      severity: 'warning',
      title: 'Available storage is getting low',
      explanation: `${u.availablePercent.toFixed(1)}% of the internal storage is free, below this app's ${LOW_AVAILABLE_PERCENT}% limit.`,
      evidence,
      records: 1,
      window: win,
      limitations: [SAFE, `The ${LOW_AVAILABLE_PERCENT}% limit is this app's own informational threshold, not an Android rule.`],
    });
  } else if (u.usedPercent >= MODERATE_USED_PERCENT) {
    findings.push({
      id: 'usage-moderate',
      severity: 'info',
      title: 'Storage usage is moderate',
      explanation: `${u.usedPercent.toFixed(1)}% of the internal storage is in use and ${u.availablePercent.toFixed(1)}% is free.`,
      evidence,
      records: 1,
      window: win,
      limitations: [SAFE],
    });
  } else {
    findings.push({
      id: 'usage-low',
      severity: 'info',
      title: 'Storage usage is low',
      explanation: `Only ${u.usedPercent.toFixed(1)}% of the internal storage is in use.`,
      evidence,
      records: 1,
      window: win,
      limitations: [SAFE],
    });
  }

  // ---- comparison with the previous recorded snapshot ----
  const past = history.filter(s => s.at <= now - SAME_READING_MS).sort((a, b) => b.at - a.at);
  const prev = past[0];
  if (!prev) {
    findings.push({
      id: 'history-insufficient',
      severity: 'info',
      title: 'Not enough history to compare yet',
      explanation: 'Only one reading exists, so the app cannot say whether storage use is growing. Take a snapshot now and another later to see changes.',
      evidence: [],
      records: Math.max(1, history.length), // the live reading itself counts
      window: null,
      limitations: ['History is saved only when you take a snapshot or switch on recording while the Storage analyzer is open.'],
    });
  } else if (now - prev.at > MAX_COMPARE_AGE_MS) {
    findings.push({
      id: 'history-insufficient',
      severity: 'info',
      title: 'The last snapshot is too old to compare',
      explanation: `The most recent saved snapshot is from ${formatDateTime(prev.at)}, more than 90 days ago, so a comparison would say little.`,
      evidence: [],
      records: past.length,
      window: { from: prev.at, to: now },
      limitations: [SAFE],
    });
  } else if (prev.totalBytes !== u.totalBytes) {
    notes.push('The total internal storage size differs from the previous snapshot, so the two are not compared.');
  } else {
    const delta = Math.round((u.usedPercent - prev.usedPercent) * 10) / 10;
    const availDelta = u.availableBytes - prev.availableBytes;
    const ev = [
      { label: 'Previous snapshot', value: formatDateTime(prev.at) },
      { label: 'Used then', value: `${prev.usedPercent.toFixed(1)}%` },
      { label: 'Used now', value: `${u.usedPercent.toFixed(1)}%` },
      { label: 'Change in used space', value: `${delta > 0 ? '+' : ''}${delta.toFixed(1)} points` },
      { label: 'Available now', value: `${bytes(u.availableBytes)} (${availDelta >= 0 ? '+' : '-'}${bytes(Math.abs(availDelta))})` },
    ];
    const common = { evidence: ev, records: past.length + 1, window: { from: prev.at, to: now } };
    if (delta >= CHANGE_POINTS) {
      findings.push({
        id: 'usage-increased',
        severity: delta >= BIG_INCREASE_POINTS ? 'warning' : 'info',
        title: 'Storage usage increased since the previous snapshot',
        explanation: `Used space rose by ${delta.toFixed(1)} percentage points, so available space fell by ${bytes(Math.abs(availDelta))}. Installing apps, taking photos, downloads and app data all do this.`,
        ...common,
        limitations: [SAFE, 'The app cannot tell which apps or files caused the change.'],
      });
    } else if (delta <= -CHANGE_POINTS) {
      findings.push({
        id: 'usage-decreased',
        severity: 'info',
        title: 'Storage usage decreased since the previous snapshot',
        explanation: `Used space fell by ${Math.abs(delta).toFixed(1)} percentage points, so available space rose by ${bytes(Math.abs(availDelta))}.`,
        ...common,
        limitations: [SAFE, 'The app cannot tell which apps or files caused the change.'],
      });
    } else {
      findings.push({
        id: 'usage-stable',
        severity: 'info',
        title: 'Storage usage stayed relatively stable',
        explanation: `Used space changed by less than ${CHANGE_POINTS} percentage point since the previous snapshot.`,
        ...common,
        limitations: [SAFE],
      });
    }
  }

  findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
  return { findings, notes };
}
