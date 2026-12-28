import NativeMemoryInfo from './NativeMemoryInfo';

export type StorageVolume = {
  kind: 'internal' | 'system' | 'sdcard';
  totalBytes: number;
  availableBytes: number;
};

/** Raw reading from the Kotlin MemoryInfoModule. null = not readable on this device. */
export type MemoryInfo = {
  totalRamBytes: number;
  availableRamBytes: number;
  lowMemoryThresholdBytes: number;
  lowMemory: boolean;
  isLowRamDevice: boolean;
  appHeapLimitMb: number;
  appLargeHeapLimitMb: number;
  /** All /proc/meminfo fields in kB (MemTotal, MemFree, Cached, SwapTotal ...), or null if blocked. */
  procMeminfoKb: Record<string, number> | null;
  thisApp: { pssKb: number; javaHeapUsedBytes: number; javaHeapMaxBytes: number };
  volumes: StorageVolume[];
};

export const getMemoryInfo = () => NativeMemoryInfo.getMemoryInfo() as Promise<MemoryInfo>;
