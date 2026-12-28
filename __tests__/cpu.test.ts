import { averageLoad, buildClusters, computeCoreLoads, coreName, khzToMhz } from '../src/core/cpu';
import type { CoreStatic, CpuSample } from '../src/native/cpuInfo';

const sample = (t: number, idle: (number | null)[]): CpuSample => ({
  timestampUs: t,
  thermalStatus: null,
  thermalHeadroom: null,
  cores: idle.map((idleUs, index) => ({ index, curKhz: 1000000, idleUs })),
});

describe('computeCoreLoads', () => {
  it('is 0% when the core was idle the whole interval', () => {
    const loads = computeCoreLoads(sample(0, [0]), sample(1_000_000, [1_000_000]));
    expect(loads[0]).toBeCloseTo(0);
  });

  it('is 100% when the core never idled', () => {
    const loads = computeCoreLoads(sample(0, [500]), sample(1_000_000, [500]));
    expect(loads[0]).toBeCloseTo(100);
  });

  it('computes a partial load', () => {
    const loads = computeCoreLoads(sample(0, [0, 0]), sample(1_000_000, [750_000, 250_000]));
    expect(loads[0]).toBeCloseTo(25);
    expect(loads[1]).toBeCloseTo(75);
  });

  it('clamps rounding noise into 0-100', () => {
    const loads = computeCoreLoads(sample(0, [0]), sample(1_000_000, [1_010_000]));
    expect(loads[0]).toBe(0);
  });

  it('returns null when idle data is missing, time did not advance, or the counter reset', () => {
    expect(computeCoreLoads(sample(0, [null]), sample(1000, [10]))[0]).toBeNull();
    expect(computeCoreLoads(sample(0, [0]), sample(0, [0]))[0]).toBeNull();
    expect(computeCoreLoads(sample(0, [900]), sample(1000, [100]))[0]).toBeNull();
  });
});

describe('averageLoad', () => {
  it('averages only valid cores', () => {
    expect(averageLoad([10, null, 30])).toBe(20);
  });
  it('is null when no core reported', () => {
    expect(averageLoad([null, null])).toBeNull();
  });
});

describe('coreName', () => {
  it('names known ARM parts', () => {
    expect(coreName('0x41', '0xd05')).toBe('Cortex-A55');
    expect(coreName('0x41', '0xD0A')).toBe('Cortex-A75');
  });
  it('does not guess for other vendors or unknown parts', () => {
    expect(coreName('0x51', '0xd05')).toBeNull();
    expect(coreName('0x41', '0xfff')).toBeNull();
    expect(coreName(null, null)).toBeNull();
  });
});

describe('buildClusters', () => {
  const core = (index: number, related: string, max: number, part: string): CoreStatic => ({
    index,
    minKhz: 600000,
    maxKhz: max,
    governor: 'schedutil',
    relatedCpus: related,
    availableKhz: [],
    implementer: '0x41',
    part,
  });

  it('groups cores that share related_cpus', () => {
    const cores = [
      ...[0, 1, 2, 3, 4, 5].map(i => core(i, '0 1 2 3 4 5', 1612000, '0xd05')),
      ...[6, 7].map(i => core(i, '6 7', 1820000, '0xd0a')),
    ];
    const clusters = buildClusters(cores);
    expect(clusters).toHaveLength(2);
    expect(clusters[0].coreIndexes).toHaveLength(6);
    expect(clusters[0].name).toBe('Cortex-A55');
    expect(clusters[1].name).toBe('Cortex-A75');
    expect(clusters[1].maxKhz).toBe(1820000);
  });

  it('puts a core without related_cpus in its own cluster', () => {
    const c: CoreStatic = { ...core(0, '', 1000, '0xd05'), relatedCpus: null, minKhz: null, maxKhz: null };
    const clusters = buildClusters([c]);
    expect(clusters[0].minKhz).toBeNull();
    expect(clusters[0].maxKhz).toBeNull();
  });
});

it('converts kHz to MHz', () => {
  expect(khzToMhz(1612000)).toBe(1612);
});
