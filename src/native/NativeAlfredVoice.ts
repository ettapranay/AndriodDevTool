import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `AlfredVoice` (android/.../alfred/AlfredVoiceModule.kt): Android speech recognition
 * and Android Text-to-Speech for the Alfred assistant. Typed shapes live in ./alfredVoice.ts.
 *
 * Listening starts only from startListening(), which JavaScript calls only after the user taps the microphone button. It
 * ends on a result, an error, stopListening(), cancelListening(), leaving the app or destroying the activity. There is no
 * always-on microphone, no hotword and no recording: audio is handled by the phone's own recognition service and is never
 * saved or sent by this app. Events arrive as DeviceEventEmitter events named 'AndriodCheckAlfredVoice'.
 * The module is looked up with get() so a build or test without it degrades to "unavailable".
 */
export interface Spec extends TurboModule {
  /** One-shot read: { recognitionAvailable, onDeviceAvailable, offlineReady, micGranted, listening, speaking }. */
  getStatus(): Promise<Object>;
  /** Languages the recognition provider reports, if it reports any: { languages: string[], preferred: string | null }. */
  getRecognitionLanguages(): Promise<Object>;
  /** languageTag '' = the phone's default. Resolves { status: 'started' | 'unavailable' | 'offlineUnavailable' | 'permissionRequired' | 'busy' | 'failed', message? }. */
  startListening(sessionId: number, languageTag: string): Promise<Object>;
  /** The user finished talking: recognise what was heard so far. */
  stopListening(): void;
  /** Discards the listening session without a result. */
  cancelListening(): void;
  /** Starts the Text-to-Speech engine. Resolves { status: 'ready' | 'unavailable' | 'failed', offlineVoice?, languageSupported?, languageTag?, message? }. */
  initSpeech(): Promise<Object>;
  /** Speaks text (queue flushed). rate 0.5..2, volume 0..1. Resolves { status: 'started' | 'unavailable' | 'failed', message? }. */
  speak(utteranceId: number, text: string, rate: number, volume: number): Promise<Object>;
  stopSpeaking(): void;
  /** Installed Text-to-Speech voices that need no network: { voices: [{ name, language }], current: string | null }. Call after initSpeech(). */
  getVoices(): Promise<Object>;
  /** Selects an installed offline voice by name. Resolves { status: 'ok' | 'failed' }. */
  setVoice(name: string): Promise<Object>;
}

export default TurboModuleRegistry.get<Spec>('AlfredVoice');
