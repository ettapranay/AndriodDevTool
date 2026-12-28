import { formatBytes, formatDuration, formatPatchDate, formatSpec, percent } from '../src/core/format';

describe('format', () => {
  it('formats bytes in decimal units by default (like Android Settings)', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1500)).toBe('1.50 KB');
    expect(formatBytes(3_885_424 * 1024)).toBe('3.98 GB'); // real MemTotal from a 4 GB phone
    expect(formatBytes(-1)).toBe('-');
  });

  it('formats bytes in binary units with GiB labels', () => {
    expect(formatBytes(1536, 2, 'binary')).toBe('1.50 KiB');
    expect(formatBytes(4 * 1024 ** 3, 2, 'binary')).toBe('4.00 GiB');
    expect(formatBytes(3_885_424 * 1024, 2, 'binary')).toBe('3.71 GiB');
  });

  it('removes float noise from spec values', () => {
    expect(formatSpec(0.17000000178813934)).toBe('0.17');
    expect(formatSpec(0.002394000068306923)).toBe('0.002394');
    expect(formatSpec(78.45377349853516)).toBe('78.45');
    expect(formatSpec(200)).toBe('200');
    expect(formatSpec(1.8446744073709552e19)).toBe('1.845 × 10^19');
    expect(formatSpec(NaN)).toBe('-');
  });

  it('formats durations', () => {
    expect(formatDuration(5000)).toBe('5s');
    expect(formatDuration(65 * 1000)).toBe('1m 5s');
    expect(formatDuration(((13 * 24 + 0) * 3600 + 4 * 60 + 36) * 1000)).toBe('13d 0h 4m 36s');
  });

  it('computes clamped percentages', () => {
    expect(percent(1, 4)).toBe(25);
    expect(percent(5, 4)).toBe(100);
    expect(percent(1, 0)).toBe(0);
  });

  it('formats the security patch date', () => {
    expect(formatPatchDate('2026-10-01')).toBe('1 Oct 2026');
    expect(formatPatchDate('garbage')).toBe('garbage');
  });
});
