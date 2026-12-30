import { DeviceEventEmitter, EmitterSubscription } from 'react-native';
import NativeNfcInfo from './NativeNfcInfo';

export const NFC_EVENT_NAME = 'AndriodCheckNfc';

export type NfcState = 'on' | 'off' | 'turningOn' | 'turningOff' | 'unavailable' | 'unknown';

/** What Android says about NFC right now. A capability is null when Android does not report it on this version. */
export type NfcStatus = {
  sdk: number;
  /** PackageManager: android.hardware.nfc. */
  featureNfc: boolean;
  /** PackageManager: android.hardware.nfc.hce (host card emulation), declared only. This app never emulates. */
  featureHce: boolean;
  adapterPresent: boolean;
  /** NfcAdapter.isEnabled(). null = no adapter or Android did not answer. */
  enabled: boolean | null;
  state: NfcState;
  /** The app has a foreground activity, which reader mode needs. */
  activityAvailable: boolean;
  scanning: boolean;
  secureNfcSupported: boolean | null;
  secureNfcEnabled: boolean | null;
  readerOptionSupported: boolean | null;
  readerOptionEnabled: boolean | null;
};

export type NfcScanStartResult =
  | { status: 'started'; startedAtMs: number }
  | { status: 'unsupported' | 'nfcDisabled' | 'noActivity' | 'failed' };

export type RecordKind =
  | 'empty'
  | 'wellKnownUri'
  | 'wellKnownText'
  | 'wellKnownSmartPoster'
  | 'wellKnownOther'
  | 'mime'
  | 'absoluteUri'
  | 'external'
  | 'unchanged'
  | 'unknown';

/** Metadata Android cached about a tag's NDEF data. No payload byte and no URI is ever included. */
export type NdefInfo = {
  ndefType: string;
  maxSize: number;
  writable: boolean | null;
  /** One content-free kind per record. null = the message was not cached. */
  records: RecordKind[] | null;
  usedBytes: number | null;
};

export type NfcEvent =
  | {
      type: 'tag';
      scanId: number;
      atMs: number;
      /** Short technology class names such as NfcA, Ndef, MifareClassic. */
      techs: string[];
      ndef: NdefInfo | null;
      formatable: boolean;
      mifareClassicSize: number | null;
      /** The tag lists IsoDep (payment and credential cards use it). The app never opens it. */
      isoDep: boolean;
    }
  | { type: 'error'; scanId: number; reason: 'tagRead' }
  | { type: 'ended'; scanId: number; reason: 'timeLimit' | 'nfcDisabled' | 'activityLost' | 'background' };

export const getNfcStatus = async (): Promise<NfcStatus | null> => {
  try {
    if (!NativeNfcInfo) return null;
    return (await NativeNfcInfo.getStatus()) as NfcStatus;
  } catch {
    return null;
  }
};

export const startNfcScan = async (scanId: number, maxMs: number): Promise<NfcScanStartResult> => {
  try {
    if (!NativeNfcInfo) return { status: 'failed' };
    return (await NativeNfcInfo.startScan(scanId, maxMs)) as NfcScanStartResult;
  } catch {
    return { status: 'failed' };
  }
};

export const stopNfcScan = (): void => {
  try {
    NativeNfcInfo?.stopScan();
  } catch {
    // nothing is registered if this fails
  }
};

export const openNfcSettings = async (): Promise<'opened' | 'unavailable'> => {
  try {
    if (!NativeNfcInfo) return 'unavailable';
    const r = (await NativeNfcInfo.openNfcSettings()) as { status?: string };
    return r.status === 'opened' ? 'opened' : 'unavailable';
  } catch {
    return 'unavailable';
  }
};

export const onNfcEvent = (cb: (e: NfcEvent) => void): EmitterSubscription => DeviceEventEmitter.addListener(NFC_EVENT_NAME, cb);
