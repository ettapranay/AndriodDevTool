import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `MemoryInfo`
 * (android/app/src/main/java/com/pranay/androidcheck/memoryinfo/MemoryInfoModule.kt).
 * Typed shapes live in ./memoryInfo.ts.
 */
export interface Spec extends TurboModule {
  /** RAM (ActivityManager + /proc/meminfo), swap, storage volumes and this app's own memory. */
  getMemoryInfo(): Promise<Object>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('MemoryInfo');
