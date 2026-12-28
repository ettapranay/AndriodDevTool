import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `MorsePlayer`
 * (android/app/src/main/java/com/pranay/androidcheck/morseplayer/MorsePlayerModule.kt).
 * Typed shapes live in ./morsePlayer.ts. Progress arrives as DeviceEventEmitter events named
 * 'AndriodCheckMorse'. Nothing is recorded or sent anywhere.
 */
export interface Spec extends TurboModule {
  /**
   * Plays tone/silence durations in ms (index 0 is a tone, then they alternate) on the chosen outputs.
   * Resolves { status: 'started' | 'failed', message?, unsupported?: string[] } straight away; the playback
   * itself reports 'segment' and 'done' events.
   */
  play(segmentsMs: Array<number>, frequencyHz: number, sound: boolean, vibrate: boolean, flash: boolean): Promise<Object>;
  /** Stops playback and switches every output off. Safe to call at any time. */
  stop(): void;
  /** Starts a continuous tone / vibration / light while a hand key is held down. */
  keyDown(frequencyHz: number, sound: boolean, vibrate: boolean, flash: boolean): Promise<Object>;
  keyUp(): void;
  copyText(text: string): boolean;
  pasteText(): string | null;
}

export default TurboModuleRegistry.getEnforcing<Spec>('MorsePlayer');
