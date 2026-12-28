import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `AppStorage`: private key-value storage (Android
 * SharedPreferences, excluded from backup) and read-only facts about this app's own build.
 * Reads are synchronous so persisted settings are available before the first render.
 */
export interface Spec extends TurboModule {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /** versionName, versionCode, packageName, targetSdk, minSdk, debuggable. */
  getAppInfo(): Object;
}

export default TurboModuleRegistry.getEnforcing<Spec>('AppStorage');
