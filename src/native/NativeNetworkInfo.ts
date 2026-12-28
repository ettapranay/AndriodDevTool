import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `NetworkInfo`
 * (android/app/src/main/java/com/pranay/androidcheck/networkinfo/NetworkInfoModule.kt).
 * Typed shapes live in ./networkInfo.ts.
 */
export interface Spec extends TurboModule {
  /** Connection, Wi-Fi link, IP configuration and mobile-operator facts. No SSID/BSSID, no hardware ids. */
  getNetworkInfo(): Promise<Object>;
  /**
   * Wi-Fi name and access-point address. Android only gives these to apps with the location
   * permission and Location turned on, so this is a separate call the user triggers.
   */
  getWifiIdentity(): Promise<Object>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('NetworkInfo');
