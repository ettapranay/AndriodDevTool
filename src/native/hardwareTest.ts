import { DeviceEventEmitter, EmitterSubscription } from 'react-native';
import NativeHardwareTest from './NativeHardwareTest';

export type TestCapabilities = {
  vibrator: boolean;
  flash: boolean;
  speaker: boolean;
  microphone: boolean;
  earpiece: boolean;
  mediaVolume: number;
  mediaVolumeMax: number;
  headphonesConnected: boolean;
};

export type TorchResult = { ok: boolean; systemConfirmed: boolean; message?: string };
export type EarpieceResult = { ok: boolean; routedToEarpiece: boolean; message?: string };
export type SimpleResult = { ok: boolean; message?: string };
export type MicStart =
  | { status: 'started' }
  | { status: 'permissionRequired'; permission: string }
  | { status: 'failed'; message?: string };

export type MicLevel = { peak: number; rms: number };
export const MIC_EVENT = 'AndriodCheckMic';

export const getCapabilities = () => NativeHardwareTest.getCapabilities() as Promise<TestCapabilities>;
export const setTorch = (on: boolean) => NativeHardwareTest.setTorch(on) as Promise<TorchResult>;
export type TorchState = { supported: boolean; state: 'on' | 'off' | 'unavailable' | 'unknown' };
export const setTorchHold = (on: boolean) => NativeHardwareTest.setTorchHold(on) as Promise<TorchResult>;
export const getTorchState = () => NativeHardwareTest.getTorchState() as Promise<TorchState>;
export const vibrate = (ms: number) => NativeHardwareTest.vibrate(ms) as Promise<SimpleResult>;
export const cancelVibration = () => NativeHardwareTest.cancelVibration();
export const playTone = (channel: 'left' | 'right' | 'both', hz: number, ms: number) =>
  NativeHardwareTest.playTone(channel, hz, ms) as Promise<SimpleResult>;
export const playEarpieceTone = (hz: number, ms: number) =>
  NativeHardwareTest.playEarpieceTone(hz, ms) as Promise<EarpieceResult>;
export const stopTone = () => NativeHardwareTest.stopTone();
export const startMic = () => NativeHardwareTest.startMic() as Promise<MicStart>;
export const stopMic = () => NativeHardwareTest.stopMic();
export const onMicLevel = (cb: (l: MicLevel) => void): EmitterSubscription =>
  DeviceEventEmitter.addListener(MIC_EVENT, cb);
