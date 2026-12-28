import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `CpuInfo`
 * (android/app/src/main/java/com/pranay/androidcheck/cpuinfo/CpuInfoModule.kt).
 * Typed shapes live in ./cpuInfo.ts.
 */
export interface Spec extends TurboModule {
  /** Per-core facts that rarely change: cluster, min/max frequency, governor, core part id, CPU features. */
  getStaticInfo(): Promise<Object>;
  /** One reading of every core's current frequency and cumulative idle time. */
  getSample(): Promise<Object>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('CpuInfo');
