import { DeviceEventEmitter, EmitterSubscription } from 'react-native';
import NativeMorsePlayer from './NativeMorsePlayer';

export type Outputs = { sound: boolean; vibrate: boolean; flash: boolean };
export type PlayResult = { status: 'started' | 'failed'; message?: string; unsupported?: ('vibration' | 'flashlight')[] };
export type MorseEvent = { event: 'segment' | 'done'; index: number };
export const MORSE_EVENT = 'AndriodCheckMorse';

const failed = (e: unknown): PlayResult => ({ status: 'failed', message: String((e as Error)?.message ?? e) });

/** Plays alternating tone/silence durations (ms, tone first). Never throws. */
export const playSegments = async (segmentsMs: number[], hz: number, o: Outputs): Promise<PlayResult> => {
  try {
    return (await NativeMorsePlayer.play(segmentsMs, hz, o.sound, o.vibrate, o.flash)) as PlayResult;
  } catch (e) {
    return failed(e);
  }
};

export const stopPlayback = () => {
  try {
    NativeMorsePlayer.stop();
  } catch {}
};

export const keyDown = async (hz: number, o: Outputs): Promise<PlayResult> => {
  try {
    return (await NativeMorsePlayer.keyDown(hz, o.sound, o.vibrate, o.flash)) as PlayResult;
  } catch (e) {
    return failed(e);
  }
};

export const keyUp = () => {
  try {
    NativeMorsePlayer.keyUp();
  } catch {}
};

export const copyText = (text: string): boolean => {
  try {
    return NativeMorsePlayer.copyText(text);
  } catch {
    return false;
  }
};

export const pasteText = (): string | null => {
  try {
    return NativeMorsePlayer.pasteText();
  } catch {
    return null;
  }
};

export const onMorseEvent = (cb: (e: MorseEvent) => void): EmitterSubscription => DeviceEventEmitter.addListener(MORSE_EVENT, cb);
