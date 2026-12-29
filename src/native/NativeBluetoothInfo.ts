import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `BluetoothInfo`
 * (android/app/src/main/java/com/pranay/androidcheck/bluetooth/BluetoothInfoModule.kt).
 *
 * Nothing here switches Bluetooth on or off, pairs, connects or scans by itself. A BLE scan exists only between
 * startScan() and stopScan(), and JavaScript calls startScan() only after the user taps Start scan.
 * Scan results arrive as DeviceEventEmitter events named 'AndriodCheckBluetooth'; see ./bluetoothInfo.ts.
 * Hardware (MAC) addresses and other persistent identifiers are never sent to JavaScript.
 * The module is looked up with get() (not getEnforcing) so a build or test without it degrades to "unavailable".
 */
export interface Spec extends TurboModule {
  /** One-shot read of hardware, adapter state, permission state and capabilities. Registers nothing and needs no permission. */
  getStatus(): Promise<Object>;
  /** Lists bonded (paired) devices. Resolves { status, devices }. Needs the Nearby devices permission on Android 12+. */
  getBondedDevices(): Promise<Object>;
  /** Starts one BLE scan that ends by itself after maxMs. Resolves { status: 'started' | ...reason }. */
  startScan(scanId: number, maxMs: number): Promise<Object>;
  /** Stops the scan and releases its callback. Safe to call at any time, any number of times. */
  stopScan(): void;
}

export default TurboModuleRegistry.get<Spec>('BluetoothInfo');
