import { buildRamBreakdown, buildStorage, buildSwap } from '../src/core/memory';
import type { MemoryInfo } from '../src/native/memoryInfo';

// Numbers copied from /proc/meminfo on a real 4 GB phone.
const base: MemoryInfo = {
  totalRamBytes: 3_885_424 * 1024,
  availableRamBytes: 2_220_100 * 1024,
  lowMemoryThresholdBytes: 0,
  lowMemory: false,
  isLowRamDevice: false,
  appHeapLimitMb: 192,
  appLargeHeapLimitMb: 512,
  thisApp: { pssKb: 0, javaHeapUsedBytes: 0, javaHeapMaxBytes: 0 },
  volumes: [],
  procMeminfoKb: {
    MemTotal: 3_885_424,
    MemFree: 275_716,
    MemAvailable: 2_220_100,
    SwapTotal: 3_145_724,
    SwapFree: 2_063_408,
  },
};

describe('buildRamBreakdown', () => {
  it('splits RAM into used / cached / free that add up to the total', () => {
    const r = buildRamBreakdown(base);
    expect(r.detailed).toBe(true);
    expect(r.usedBytes + r.cachedBytes + r.freeBytes).toBe(r.totalBytes);
    expect(r.freeBytes).toBe(275_716 * 1024);
    expect(r.availableBytes).toBe(2_220_100 * 1024);
    expect(r.usedPercent).toBe(43);
  });

  it('falls back to ActivityManager totals when /proc/meminfo is blocked', () => {
    const r = buildRamBreakdown({ ...base, procMeminfoKb: null });
    expect(r.detailed).toBe(false);
    expect(r.cachedBytes).toBe(0);
    expect(r.usedBytes + r.freeBytes).toBe(r.totalBytes);
  });

  it('never lets available exceed total', () => {
    const r = buildRamBreakdown({
      ...base,
      procMeminfoKb: { MemTotal: 1000, MemFree: 5000, MemAvailable: 9000 },
    });
    expect(r.usedBytes).toBe(0);
    expect(r.usedBytes + r.cachedBytes + r.freeBytes).toBe(r.totalBytes);
  });
});

describe('buildSwap', () => {
  it('computes swap usage', () => {
    const s = buildSwap(base)!;
    expect(s.totalBytes).toBe(3_145_724 * 1024);
    expect(s.usedBytes).toBe((3_145_724 - 2_063_408) * 1024);
    expect(s.usedPercent).toBe(34);
  });

  it('reports a device with no swap as zero (a real answer)', () => {
    const s = buildSwap({ ...base, procMeminfoKb: { ...base.procMeminfoKb!, SwapTotal: 0, SwapFree: 0 } })!;
    expect(s.totalBytes).toBe(0);
    expect(s.usedPercent).toBe(0);
  });

  it('returns null (unknown) when /proc/meminfo is blocked', () => {
    expect(buildSwap({ ...base, procMeminfoKb: null })).toBeNull();
  });
});

describe('buildStorage', () => {
  it('computes used space and percentage (values from df on a real phone)', () => {
    const s = buildStorage({ kind: 'internal', totalBytes: 50.15e9, availableBytes: 12.2e9 });
    expect(s.usedBytes).toBeCloseTo(37.95e9, -7);
    expect(s.usedPercent).toBe(76);
  });

  it('never reports negative used space', () => {
    expect(buildStorage({ kind: 'sdcard', totalBytes: 100, availableBytes: 200 }).usedBytes).toBe(0);
  });
});
