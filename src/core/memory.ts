import type { MemoryInfo, StorageVolume } from '../native/memoryInfo';
import { percent } from './format';

const KB = 1024;

export type RamBreakdown = {
  totalBytes: number;
  /** Memory apps and the system are really using (total - available). */
  usedBytes: number;
  /** Cache the kernel can drop on demand (available - free). Counts as available. */
  cachedBytes: number;
  /** Completely unused memory. */
  freeBytes: number;
  availableBytes: number;
  usedPercent: number;
  /** True when the split comes from /proc/meminfo; false = only ActivityManager totals exist. */
  detailed: boolean;
};

/**
 * Builds the RAM split. Prefers /proc/meminfo (MemTotal / MemAvailable / MemFree) and falls back to
 * ActivityManager (which has no cache/free split, so cachedBytes is 0 and `detailed` is false).
 * used + cached + free always equals total.
 */
export function buildRamBreakdown(info: MemoryInfo): RamBreakdown {
  const p = info.procMeminfoKb;
  if (p && p.MemTotal > 0 && p.MemAvailable != null && p.MemFree != null) {
    const total = p.MemTotal * KB;
    const available = Math.min(total, p.MemAvailable * KB);
    const free = Math.min(available, p.MemFree * KB);
    const used = total - available;
    return {
      totalBytes: total,
      usedBytes: used,
      cachedBytes: available - free,
      freeBytes: free,
      availableBytes: available,
      usedPercent: percent(used, total),
      detailed: true,
    };
  }
  const total = info.totalRamBytes;
  const available = Math.min(total, info.availableRamBytes);
  return {
    totalBytes: total,
    usedBytes: total - available,
    cachedBytes: 0,
    freeBytes: available,
    availableBytes: available,
    usedPercent: percent(total - available, total),
    detailed: false,
  };
}

export type SwapUsage = { totalBytes: number; usedBytes: number; freeBytes: number; usedPercent: number };

/**
 * Swap (zram) usage from /proc/meminfo. Returns null when the file is unreadable (we cannot know),
 * and a zero-total object when the device really has no swap.
 */
export function buildSwap(info: MemoryInfo): SwapUsage | null {
  const p = info.procMeminfoKb;
  if (!p || p.SwapTotal == null || p.SwapFree == null) return null;
  const total = p.SwapTotal * KB;
  const free = Math.min(total, p.SwapFree * KB);
  return { totalBytes: total, freeBytes: free, usedBytes: total - free, usedPercent: percent(total - free, total) };
}

export type StorageUsage = {
  kind: StorageVolume['kind'];
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  usedPercent: number;
};

export function buildStorage(volume: StorageVolume): StorageUsage {
  const used = Math.max(0, volume.totalBytes - volume.availableBytes);
  return {
    kind: volume.kind,
    totalBytes: volume.totalBytes,
    availableBytes: volume.availableBytes,
    usedBytes: used,
    usedPercent: percent(used, volume.totalBytes),
  };
}

export const volumeLabel: Record<StorageVolume['kind'], string> = {
  internal: 'Internal storage',
  system: 'System partition (read-only, always full)',
  sdcard: 'SD card',
};
