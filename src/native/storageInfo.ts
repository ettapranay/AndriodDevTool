import NativeStorageInfo from './NativeStorageInfo';

export type SizePair = { totalBytes: number; availableBytes: number };

/** This app's own storage use. Other apps, media and system files cannot be measured by a normal app. */
export type OwnAppStorage = {
  /** 'storageStats' = Android's StorageStatsManager for this package; 'appDirectories' = this app's own folders added up. */
  source: 'storageStats' | 'appDirectories';
  /** Installed app code. null when only the app's folders could be measured. */
  codeBytes: number | null;
  dataBytes: number | null;
  cacheBytes: number | null;
};

/** Raw reading from the Kotlin StorageInfoModule. null = could not be read on this device. */
export type StorageInfo = {
  /** StatFs on the user-data partition. */
  data: SizePair | null;
  /** StorageStatsManager for the default internal storage (the numbers Android Settings is built on), API 26+. */
  statsManager: SizePair | null;
  /** Filesystem type of the data partition, for example "f2fs" or "ext4", if /proc/mounts can be read. */
  filesystem: string | null;
  /** Removable volumes (SD cards) that expose app folders. */
  removable: SizePair[];
  app: OwnAppStorage | null;
  /** Why `app` is null, when it is. */
  appReason: string | null;
};

export const getStorageInfo = () => NativeStorageInfo.getStorageInfo() as Promise<StorageInfo>;
