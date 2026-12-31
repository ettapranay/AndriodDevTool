import { DeviceEventEmitter, EmitterSubscription } from 'react-native';
import NativeAlfredVoice from './NativeAlfredVoice';

export const ALFRED_VOICE_EVENT = 'AndriodCheckAlfredVoice';

export type VoiceStatus = {
  recognitionAvailable: boolean;
  /** Android 12+: a recognizer that works on the phone itself is installed. */
  onDeviceAvailable: boolean;
  /** Android 13+ reports an on-device recognizer. The only condition under which Alfred listens. */
  offlineReady?: boolean;
  micGranted: boolean;
  listening: boolean;
  speaking: boolean;
};

export type RecognitionErrorCode =
  | 'networkTimeout'
  | 'network'
  | 'audio'
  | 'server'
  | 'client'
  | 'speechTimeout'
  | 'noMatch'
  | 'busy'
  | 'permission'
  | 'tooManyRequests'
  | 'serverDisconnected'
  | 'languageNotSupported'
  | 'languageUnavailable'
  | 'other';

export type StartListeningResult =
  | { status: 'started' }
  | { status: 'unavailable' | 'offlineUnavailable' | 'permissionRequired' | 'busy' | 'failed'; message?: string };

export type SpeechInit =
  | { status: 'ready'; offlineVoice?: boolean; languageSupported: boolean; languageTag: string | null }
  | { status: 'unavailable' | 'failed'; message?: string };

export type SpeakResult = { status: 'started' } | { status: 'unavailable' | 'failed'; message?: string };

export type VoiceEvent =
  | { type: 'ready' | 'speechStart' | 'processing'; sessionId: number }
  | { type: 'partial' | 'result'; sessionId: number; text: string }
  | { type: 'rms'; sessionId: number; level: number }
  | { type: 'error'; sessionId: number; code: RecognitionErrorCode }
  | { type: 'end'; sessionId: number; reason: 'stopped' | 'cancelled' | 'background' | 'done' }
  | { type: 'ttsStart' | 'ttsDone'; utteranceId: number }
  | { type: 'ttsError'; utteranceId: number }
  | { type: 'ttsStopped' };

const UNAVAILABLE = { status: 'unavailable' as const, message: 'This build has no voice module.' };

export const getVoiceStatus = async (): Promise<VoiceStatus | null> => {
  try {
    return NativeAlfredVoice ? ((await NativeAlfredVoice.getStatus()) as VoiceStatus) : null;
  } catch {
    return null;
  }
};

export const getRecognitionLanguages = async (): Promise<{ languages: string[]; preferred: string | null }> => {
  try {
    if (!NativeAlfredVoice) return { languages: [], preferred: null };
    const r = (await NativeAlfredVoice.getRecognitionLanguages()) as { languages?: string[]; preferred?: string | null };
    return { languages: Array.isArray(r.languages) ? r.languages.filter(x => typeof x === 'string') : [], preferred: r.preferred ?? null };
  } catch {
    return { languages: [], preferred: null };
  }
};

export const startListening = async (sessionId: number, languageTag: string | null): Promise<StartListeningResult> => {
  try {
    if (!NativeAlfredVoice) return UNAVAILABLE;
    return (await NativeAlfredVoice.startListening(sessionId, languageTag ?? '')) as StartListeningResult;
  } catch (e) {
    return { status: 'failed', message: e instanceof Error ? e.message : undefined };
  }
};

export const stopListening = (): void => {
  try {
    NativeAlfredVoice?.stopListening();
  } catch {}
};

export const cancelListening = (): void => {
  try {
    NativeAlfredVoice?.cancelListening();
  } catch {}
};

export const initSpeech = async (): Promise<SpeechInit> => {
  try {
    if (!NativeAlfredVoice) return UNAVAILABLE;
    return (await NativeAlfredVoice.initSpeech()) as SpeechInit;
  } catch (e) {
    return { status: 'failed', message: e instanceof Error ? e.message : undefined };
  }
};

export const speak = async (utteranceId: number, text: string, rate: number, volume: number): Promise<SpeakResult> => {
  try {
    if (!NativeAlfredVoice) return UNAVAILABLE;
    return (await NativeAlfredVoice.speak(utteranceId, text, rate, volume)) as SpeakResult;
  } catch (e) {
    return { status: 'failed', message: e instanceof Error ? e.message : undefined };
  }
};

export const stopSpeaking = (): void => {
  try {
    NativeAlfredVoice?.stopSpeaking();
  } catch {}
};

export const onVoiceEvent = (cb: (e: VoiceEvent) => void): EmitterSubscription => DeviceEventEmitter.addListener(ALFRED_VOICE_EVENT, cb);

export type OfflineVoice = { name: string; language: string };

export const getVoices = async (): Promise<{ voices: OfflineVoice[]; current: string | null }> => {
  try {
    if (!NativeAlfredVoice) return { voices: [], current: null };
    const r = (await NativeAlfredVoice.getVoices()) as { voices?: OfflineVoice[]; current?: string | null };
    return { voices: Array.isArray(r.voices) ? r.voices : [], current: r.current ?? null };
  } catch {
    return { voices: [], current: null };
  }
};

export const setVoice = async (name: string): Promise<boolean> => {
  try {
    if (!NativeAlfredVoice) return false;
    return ((await NativeAlfredVoice.setVoice(name)) as { status?: string }).status === 'ok';
  } catch {
    return false;
  }
};
