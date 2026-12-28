import type { CoreSample, CoreStatic, CpuSample } from '../native/cpuInfo';

/**
 * Per-core load (0-100) between two samples, estimated from cpuidle residency:
 *   load = 1 - (idle time delta / wall-clock delta)
 * Returns null for a core when either sample lacks idle data or time did not advance.
 * This is an estimate; Android blocks /proc/stat for apps so true system load is unavailable.
 */
export function computeCoreLoads(prev: CpuSample, next: CpuSample): (number | null)[] {
  const wallUs = next.timestampUs - prev.timestampUs;
  const prevByIndex = new Map<number, CoreSample>(prev.cores.map(c => [c.index, c]));
  return next.cores.map(core => {
    const before = prevByIndex.get(core.index);
    if (!before || before.idleUs == null || core.idleUs == null || !(wallUs > 0)) return null;
    const idleDelta = core.idleUs - before.idleUs;
    if (idleDelta < 0) return null; // counter reset (core went offline/online)
    const load = (1 - idleDelta / wallUs) * 100;
    return Math.min(100, Math.max(0, load));
  });
}

/** Mean of the cores that reported a load; null when none did. */
export function averageLoad(loads: (number | null)[]): number | null {
  const valid = loads.filter((l): l is number => l != null);
  if (valid.length === 0) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

// ARM Ltd. implementer (0x41) part numbers -> core names. Other vendors are not guessed.
const ARM_PARTS: Record<string, string> = {
  '0xd03': 'Cortex-A53',
  '0xd04': 'Cortex-A35',
  '0xd05': 'Cortex-A55',
  '0xd07': 'Cortex-A57',
  '0xd08': 'Cortex-A72',
  '0xd09': 'Cortex-A73',
  '0xd0a': 'Cortex-A75',
  '0xd0b': 'Cortex-A76',
  '0xd0c': 'Neoverse-N1',
  '0xd0d': 'Cortex-A77',
  '0xd40': 'Neoverse-V1',
  '0xd41': 'Cortex-A78',
  '0xd44': 'Cortex-X1',
  '0xd46': 'Cortex-A510',
  '0xd47': 'Cortex-A710',
  '0xd48': 'Cortex-X2',
  '0xd4d': 'Cortex-A715',
  '0xd4e': 'Cortex-X3',
  '0xd80': 'Cortex-A520',
  '0xd81': 'Cortex-A720',
  '0xd82': 'Cortex-X4',
  '0xd85': 'Cortex-X925',
  '0xd87': 'Cortex-A725',
};

/** Core name, or null when the vendor/part is not a known ARM design (we do not guess). */
export function coreName(implementer: string | null, part: string | null): string | null {
  if (!part) return null;
  if (implementer?.toLowerCase() !== '0x41') return null;
  return ARM_PARTS[part.toLowerCase()] ?? null;
}

export type Cluster = {
  key: string;
  coreIndexes: number[];
  name: string | null;
  minKhz: number | null;
  maxKhz: number | null;
};

/** Groups cores into clusters by the kernel's related_cpus list (cores that share a clock). */
export function buildClusters(cores: CoreStatic[]): Cluster[] {
  const groups = new Map<string, CoreStatic[]>();
  for (const c of cores) {
    const key = c.relatedCpus ?? `cpu${c.index}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  const clusters: Cluster[] = [...groups.entries()].map(([key, list]) => {
    const mins = list.map(c => c.minKhz).filter((v): v is number => v != null);
    const maxs = list.map(c => c.maxKhz).filter((v): v is number => v != null);
    return {
      key,
      coreIndexes: list.map(c => c.index),
      name: coreName(list[0].implementer, list[0].part),
      minKhz: mins.length ? Math.min(...mins) : null,
      maxKhz: maxs.length ? Math.max(...maxs) : null,
    };
  });
  return clusters.sort((a, b) => a.coreIndexes[0] - b.coreIndexes[0]);
}

export const khzToMhz = (khz: number): number => Math.round(khz / 1000);
