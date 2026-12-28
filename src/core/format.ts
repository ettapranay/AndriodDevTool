/** Human-readable formatting helpers (pure, unit-tested). */

/**
 * 'decimal' = 1 GB = 1,000,000,000 bytes (what Android Settings and phone spec sheets use).
 * 'binary'  = 1 GiB = 1,073,741,824 bytes (labelled GiB so it is never mistaken for GB).
 */
export type UnitSystem = 'decimal' | 'binary';

const DECIMAL_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];
const BINARY_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];

export function formatBytes(bytes: number, decimals = 2, system: UnitSystem = 'decimal'): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '-';
  const base = system === 'decimal' ? 1000 : 1024;
  const units = system === 'decimal' ? DECIMAL_UNITS : BINARY_UNITS;
  let value = bytes;
  let i = 0;
  while (value >= base && i < units.length - 1) {
    value /= base;
    i++;
  }
  return `${value.toFixed(i === 0 ? 0 : decimals)} ${units[i]}`;
}

/** Rounds to 4 significant digits and drops float noise: 0.17000000178813934 -> "0.17". */
export function formatSpec(v: number): string {
  if (!Number.isFinite(v)) return '-';
  if (Math.abs(v) >= 1e9) return v.toExponential(3).replace('e+', ' × 10^'); // e.g. step counter range
  return String(Number(v.toPrecision(4)));
}

/** 1_234_567 ms -> "20m 34s"; includes days/hours when large. */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '-';
  let s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  const parts: string[] = [];
  if (d) parts.push(`${d}d`);
  if (d || h) parts.push(`${h}h`);
  if (d || h || m) parts.push(`${m}m`);
  parts.push(`${s}s`);
  return parts.join(' ');
}

export function percent(part: number, total: number): number {
  if (!(total > 0)) return 0;
  return Math.min(100, Math.max(0, Math.round((part / total) * 100)));
}

/** Android's SECURITY_PATCH is "YYYY-MM-DD"; show "1 Oct 2026". */
export function formatPatchDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[Number(m[2]) - 1];
  return month ? `${Number(m[3])} ${month} ${m[1]}` : iso;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "23 Dec, 13:55" in the phone's local time. */
export function formatDateTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
