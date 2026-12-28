import type { DisplayMode } from '../native/displayInfo';

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** "18:41 (2.28:1)" style aspect ratio from pixel dimensions. */
export function aspectRatio(w: number, h: number): string {
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  const g = gcd(long, short);
  return `${long / g}:${short / g} (${(Math.round((long / short) * 100) / 100).toFixed(2)}:1)`;
}

/**
 * Diagonal in inches from the pixel size and the DPI the system reports. The DPI is a manufacturer
 * value and is often only approximate, so callers must label this as an estimate.
 */
export function diagonalInches(w: number, h: number, xdpi: number, ydpi: number): number | null {
  if (!(xdpi > 0) || !(ydpi > 0)) return null;
  const d = Math.hypot(w / xdpi, h / ydpi);
  return d >= 1 && d <= 30 ? Math.round(d * 10) / 10 : null;
}

export function dpSize(px: number, density: number): number {
  return Math.round(px / density);
}

export function hdrTypeLabel(type: number): string {
  switch (type) {
    case 1:
      return 'Dolby Vision';
    case 2:
      return 'HDR10';
    case 3:
      return 'HLG';
    case 4:
      return 'HDR10+';
    default:
      return `Type ${type}`;
  }
}

/** Sorted unique refresh rates (rounded to 1 decimal) across all modes with the given resolution. */
export function refreshRates(modes: DisplayMode[], width?: number, height?: number): number[] {
  const set = new Set<number>();
  for (const m of modes) {
    if (width != null && (m.width !== width || m.height !== height)) continue;
    set.add(Math.round(m.refreshRate * 10) / 10);
  }
  return [...set].sort((a, b) => a - b);
}

export function formatHz(hz: number): string {
  return `${Number.isInteger(hz) ? hz : hz.toFixed(1)} Hz`;
}

/**
 * Percent of the standard 0-255 brightness scale. Some manufacturers use a larger scale whose
 * maximum apps cannot read, so anything above 255 returns null rather than a guessed percentage.
 */
export function brightnessPercent(value: number | null): number | null {
  if (value == null || value < 0 || value > 255) return null;
  return Math.round((value / 255) * 100);
}

export function formatTimeout(ms: number | null): string | null {
  if (ms == null || ms <= 0) return null;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} seconds`;
  const m = s / 60;
  return `${Number.isInteger(m) ? m : m.toFixed(1)} ${m === 1 ? 'minute' : 'minutes'}`;
}

export function rotationLabel(r: number): string {
  return ['Portrait', 'Landscape', 'Portrait (upside down)', 'Landscape (reverse)'][r] ?? 'Unknown';
}
