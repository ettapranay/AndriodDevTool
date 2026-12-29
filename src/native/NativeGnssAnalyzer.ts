import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `GnssAnalyzer`
 * (android/app/src/main/java/com/pranay/androidcheck/gnss/GnssAnalyzerModule.kt).
 *
 * Location listeners exist ONLY between startSession() and stopSession(), and a session is started only by the user.
 * Live readings arrive as DeviceEventEmitter events named 'AndriodCheckGnss'; see ./gnss.ts.
 * Latitude and longitude are never sent to JavaScript: only satellite data, accuracy and timing.
 * The module is looked up with get() (not getEnforcing) so a build or test without it degrades to "unavailable".
 */
export interface Spec extends TurboModule {
  /** One-shot read of permission and provider state. Registers nothing and needs no permission. */
  getStatus(): Promise<Object>;
  /**
   * Starts one session: registers the GNSS status callback and GPS-provider location updates.
   * Resolves { status: 'started' | 'permissionRequired' | 'fineRequired' | 'noGpsProvider' | 'failed' }.
   */
  startSession(sessionId: number): Promise<Object>;
  /** Unregisters every listener. Safe to call at any time, any number of times. */
  stopSession(): void;
}

export default TurboModuleRegistry.get<Spec>('GnssAnalyzer');
