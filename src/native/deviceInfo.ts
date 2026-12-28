import NativeHardwareInfo from './NativeHardwareInfo';

/** Shapes returned by the Kotlin DeviceInfoModule. null = Android did not report the value. */
export type StaticDeviceInfo = {
  manufacturer: string;
  brand: string;
  model: string;
  codename: string;
  product: string;
  board: string;
  hardware: string;
  androidVersion: string;
  apiLevel: number;
  securityPatch: string | null;
  buildId: string;
  socManufacturer: string | null;
  socModel: string | null;
  supportedAbis: string[];
  is64Bit: boolean;
  cpuCores: number;
  totalRamBytes: number;
  screenWidthPx: number;
  screenHeightPx: number;
  densityDpi: number;
  refreshRateHz: number;
};

export type BatteryStatus = 'charging' | 'discharging' | 'full' | 'notCharging' | 'unknown';

export type LiveStatus = {
  totalRamBytes: number;
  availableRamBytes: number;
  storageTotalBytes: number;
  storageAvailableBytes: number;
  uptimeMs: number;
  awakeMs: number;
  batteryPercent: number | null;
  batteryTempC: number | null;
  batteryStatus: BatteryStatus;
};

export const getStaticInfo = () => NativeHardwareInfo.getStaticInfo() as Promise<StaticDeviceInfo>;
export const getLiveStatus = () => NativeHardwareInfo.getLiveStatus() as Promise<LiveStatus>;
