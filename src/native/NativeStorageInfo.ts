import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `StorageInfo`
 * (android/app/src/main/java/com/pranay/androidcheck/storageinfo/StorageInfoModule.kt).
 * Typed shapes live in ./storageInfo.ts.
 */
export interface Spec extends TurboModule {
  /** Internal storage sizes from StatFs and StorageStatsManager, the filesystem type, and this app's own storage use. */
  getStorageInfo(): Promise<Object>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('StorageInfo');
