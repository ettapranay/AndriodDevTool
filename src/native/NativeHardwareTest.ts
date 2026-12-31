import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `HardwareTest` (output and input hardware used by the
 * interactive tests). Typed shapes live in ./hardwareTest.ts. Microphone levels arrive as
 * DeviceEventEmitter events named 'AndriodCheckMic'; audio is analysed in memory and never stored.
 */
export interface Spec extends TurboModule {
  getCapabilities(): Promise<Object>;
  /** Resolves { ok, systemConfirmed, message? }. systemConfirmed = Android reported the torch state changed. */
  setTorch(on: boolean): Promise<Object>;
  /** Like setTorch, but the light stays on while the app is in the background (Alfred's flashlight command). */
  setTorchHold(on: boolean): Promise<Object>;
  /** Reads the real torch state from Android. Resolves { supported, state: 'on' | 'off' | 'unavailable' | 'unknown' }. */
  getTorchState(): Promise<Object>;
  /** Resolves { ok, message? }. */
  vibrate(durationMs: number): Promise<Object>;
  cancelVibration(): void;
  /** Plays a sine tone. channel: 'left' | 'right' | 'both'. Resolves when finished. */
  playTone(channel: string, frequencyHz: number, durationMs: number): Promise<Object>;
  /** Plays a quiet tone meant for the call earpiece. Resolves { ok, routedToEarpiece, message? }. */
  playEarpieceTone(frequencyHz: number, durationMs: number): Promise<Object>;
  stopTone(): void;
  /** Resolves { status: 'started' | 'permissionRequired' | 'failed', permission?, message? }. */
  startMic(): Promise<Object>;
  stopMic(): void;
}

export default TurboModuleRegistry.getEnforcing<Spec>('HardwareTest');
