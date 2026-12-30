import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `NfcInfo`
 * (android/app/src/main/java/com/pranay/androidcheck/nfc/NfcInfoModule.kt).
 *
 * Nothing here switches NFC on or off, writes, formats, emulates or authenticates. Reader mode exists only between
 * startScan() and stopScan(), and JavaScript calls startScan() only after the user taps Start NFC scan.
 * Detected tags arrive as DeviceEventEmitter events named 'AndriodCheckNfc'; see ./nfcInfo.ts.
 * A tag's identifier (UID), serial number and payload are never read, so they cannot reach JavaScript.
 * The module is looked up with get() (not getEnforcing) so a build or test without it degrades to "unavailable".
 */
export interface Spec extends TurboModule {
  /** One-shot read of hardware, adapter, enabled state and the capabilities Android exposes. Registers nothing. */
  getStatus(): Promise<Object>;
  /** Starts one reader-mode session that ends by itself after maxMs. Resolves { status: 'started' | ...reason }. */
  startScan(scanId: number, maxMs: number): Promise<Object>;
  /** Disables reader mode and releases the callback. Safe to call at any time, any number of times. */
  stopScan(): void;
  /** Opens Android's NFC settings screen (the user changes the setting, not the app). Resolves { status: 'opened' | 'unavailable' }. */
  openNfcSettings(): Promise<Object>;
}

export default TurboModuleRegistry.get<Spec>('NfcInfo');
