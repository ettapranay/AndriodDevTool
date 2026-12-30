import type { NfcStatus } from '../src/native/nfcInfo';

/** A phone with NFC on, Android 15, in the foreground. */
export const nfcStatus = (o: Partial<NfcStatus> = {}): NfcStatus => ({
  sdk: 35,
  featureNfc: true,
  featureHce: true,
  adapterPresent: true,
  enabled: true,
  state: 'on',
  activityAvailable: true,
  scanning: false,
  secureNfcSupported: true,
  secureNfcEnabled: false,
  readerOptionSupported: true,
  readerOptionEnabled: true,
  ...o,
});

export const nfcOff = (o: Partial<NfcStatus> = {}): NfcStatus =>
  nfcStatus({ enabled: false, state: 'off', secureNfcEnabled: null, readerOptionEnabled: null, ...o });

/** A phone with no NFC at all (like the test phone). */
export const nfcNone = (o: Partial<NfcStatus> = {}): NfcStatus =>
  nfcStatus({ featureNfc: false, featureHce: false, adapterPresent: false, enabled: null, state: 'unavailable', secureNfcSupported: null, secureNfcEnabled: null, readerOptionSupported: null, readerOptionEnabled: null, ...o });
