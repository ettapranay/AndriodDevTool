import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `BatteryInfo`
 * (android/app/src/main/java/com/pranay/androidcheck/batteryinfo/BatteryInfoModule.kt).
 * Typed shapes live in ./batteryInfo.ts.
 */
export interface Spec extends TurboModule {
  /** One reading from the battery broadcast plus BatteryManager properties. Unsupported values are null. */
  getBatteryInfo(): Promise<Object>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('BatteryInfo');
