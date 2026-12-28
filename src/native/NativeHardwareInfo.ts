import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `HardwareInfo`
 * (android/app/src/main/java/com/pranay/androidcheck/hardwareinfo/HardwareInfoModule.kt).
 * File name must start with "Native" for React Native codegen to pick it up.
 * Return types are loose `Object`s; the typed shapes live in ./deviceInfo.ts.
 */
export interface Spec extends TurboModule {
  /** Values that do not change while the app runs (Build.*, ABIs, display, totals). */
  getStaticInfo(): Promise<Object>;
  /** Values that change over time (RAM, storage, battery, uptime). */
  getLiveStatus(): Promise<Object>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('HardwareInfo');
