import { DeviceEventEmitter, EmitterSubscription } from 'react-native';
import NativeBluetoothInfo from './NativeBluetoothInfo';

export const BLUETOOTH_EVENT_NAME = 'AndriodCheckBluetooth';

export type AdapterState = 'on' | 'off' | 'turningOn' | 'turningOff' | 'unavailable' | 'unknown';

export type CapabilityId =
  | 'central'
  | 'peripheral'
  | 'multipleAdvertisement'
  | 'extendedAdvertising'
  | 'periodicAdvertising'
  | 'le2mPhy'
  | 'leCodedPhy'
  | 'offloadedFiltering';

/** What Android says about Bluetooth right now. A capability is null when it could not be measured (for example Bluetooth is off). */
export type BluetoothStatus = {
  sdk: number;
  /** PackageManager: android.hardware.bluetooth (Classic Bluetooth). */
  featureBluetooth: boolean;
  /** PackageManager: android.hardware.bluetooth_le. */
  featureBle: boolean;
  adapterPresent: boolean;
  state: AdapterState;
  /** Android 12+ asks for Nearby devices at runtime. On older versions the Bluetooth permissions are granted at install. */
  runtimePermissions: boolean;
  /** Paired-device access: Nearby devices (Android 12+), otherwise granted at install. */
  connectGranted: boolean;
  /** Scan access: Nearby devices (Android 12+); on Android 11 and older, location. */
  scanGranted: boolean;
  /** Only read on Android 11 and older, where a scan finds nothing while location services are off. */
  locationServicesOn: boolean | null;
  scanning: boolean;
  capabilities: Record<CapabilityId, boolean | null>;
};

export type BondedDevice = {
  name: string | null;
  bond: 'bonded' | 'bonding' | 'none';
  /** BluetoothDevice.DEVICE_TYPE_*: 0 unknown, 1 classic, 2 LE, 3 dual. */
  type: number;
  /** BluetoothClass major device class, or null when Android gives none. */
  majorClass: number | null;
  /** Audio profiles only (A2DP, Headset). null = could not be determined. */
  audioConnection: 'connected' | 'notConnected' | null;
};

export type BondedResult =
  | { status: 'ok'; devices: BondedDevice[]; connectionChecked: boolean }
  | { status: 'permissionRequired' | 'bluetoothOff' | 'unavailable' | 'failed' };

export type ScanStartResult =
  | { status: 'started'; startedAtMs: number }
  | { status: 'permissionRequired' | 'bluetoothOff' | 'locationOff' | 'unsupported' | 'failed' };

/** One advertiser as Android reports it during a scan. `key` only tells devices apart inside the running scan. */
export type RawScanDevice = {
  key: number;
  name: string | null;
  rssi: number;
  connectable: boolean | null;
  txPower: number | null;
  serviceCount: number;
};

export type BluetoothEvent =
  | { type: 'results'; scanId: number; devices: RawScanDevice[] }
  | { type: 'error'; scanId: number; code: number }
  | { type: 'ended'; scanId: number; reason: 'timeLimit' | 'bluetoothOff' | 'permissionLost' };

export const getBluetoothStatus = async (): Promise<BluetoothStatus | null> => {
  try {
    if (!NativeBluetoothInfo) return null;
    return (await NativeBluetoothInfo.getStatus()) as BluetoothStatus;
  } catch {
    return null;
  }
};

export const getBondedDevices = async (): Promise<BondedResult> => {
  try {
    if (!NativeBluetoothInfo) return { status: 'unavailable' };
    return (await NativeBluetoothInfo.getBondedDevices()) as BondedResult;
  } catch {
    return { status: 'failed' };
  }
};

export const startBluetoothScan = async (scanId: number, maxMs: number): Promise<ScanStartResult> => {
  try {
    if (!NativeBluetoothInfo) return { status: 'failed' };
    return (await NativeBluetoothInfo.startScan(scanId, maxMs)) as ScanStartResult;
  } catch {
    return { status: 'failed' };
  }
};

export const stopBluetoothScan = (): void => {
  try {
    NativeBluetoothInfo?.stopScan();
  } catch {
    // nothing is registered if this fails
  }
};

export const onBluetoothEvent = (cb: (e: BluetoothEvent) => void): EmitterSubscription => DeviceEventEmitter.addListener(BLUETOOTH_EVENT_NAME, cb);
