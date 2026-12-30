import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `UsbInfo`
 * (android/app/src/main/java/com/pranay/androidcheck/usb/UsbInfoModule.kt).
 *
 * The module only lists devices Android already enumerated and listens for attach/detach broadcasts. It never opens a
 * device, never claims an interface, never sends or reads data, never reads a serial number and never touches storage contents.
 * Attach/detach arrive as DeviceEventEmitter events named 'AndriodCheckUsb'; see ./usbInfo.ts.
 * Looked up with get() (not getEnforcing) so a build or test without it degrades to "unavailable".
 */
export interface Spec extends TurboModule {
  /** One-shot read of the USB host / accessory features, attached-device count and charging source. Registers nothing. */
  getStatus(): Promise<Object>;
  /** Lists the devices Android currently reports, with descriptor information only. Resolves { status, devices }. */
  getDevices(): Promise<Object>;
  /** Registers the attach/detach receiver for one foreground session. Resolves { status: 'started' | 'unsupported' | 'failed' }. */
  startMonitoring(sessionId: number): Promise<Object>;
  /** Unregisters the attach/detach receiver. Safe to call at any time, any number of times. */
  stopMonitoring(): void;
  /** Asks Android to show its USB permission dialog for one device. Only one request at a time. */
  requestPermission(deviceKey: number): Promise<Object>;
}

export default TurboModuleRegistry.get<Spec>('UsbInfo');
