import { DeviceEventEmitter, EmitterSubscription } from 'react-native';
import NativeGnssAnalyzer from './NativeGnssAnalyzer';

export const GNSS_EVENT_NAME = 'AndriodCheckGnss';

/** What Android says about permission and providers right now. Any of the booleans can be null when Android does not say. */
export type GnssServiceStatus = {
  fineGranted: boolean;
  coarseGranted: boolean;
  /** Location services (the master switch). null = could not be read. */
  locationEnabled: boolean | null;
  gpsProviderPresent: boolean;
  gpsProviderEnabled: boolean | null;
  /** The phone declares GPS/GNSS hardware (PackageManager feature). */
  gpsHardware: boolean;
  sessionActive: boolean;
};

export type GnssStartResult =
  | { status: 'started'; startedAtMs: number }
  | { status: 'permissionRequired' | 'fineRequired' | 'noGpsProvider' | 'failed' };

/** One satellite row exactly as Android's GnssStatus reports it. Interpreted in core/gps.ts. */
export type RawSatellite = {
  constellation: number;
  svid: number;
  cn0: number | null;
  elevation: number | null;
  azimuth: number | null;
  used: boolean;
  carrierHz: number | null;
};

export type GnssEvent =
  | { type: 'status'; sessionId: number; atMs: number; satellites: RawSatellite[] }
  | {
      type: 'location';
      sessionId: number;
      atMs: number;
      provider: string;
      accuracyM: number | null;
      /** How old the fix was when Android handed it over, from its own monotonic clock. */
      ageMs: number | null;
      /** Fix time minus session start, both on the monotonic clock. Negative = older than the session (a cached fix). */
      sinceStartMs: number | null;
      mock: boolean;
    }
  | { type: 'provider'; sessionId: number; provider: string; enabled: boolean };

export const getGnssStatus = async (): Promise<GnssServiceStatus | null> => {
  try {
    if (!NativeGnssAnalyzer) return null;
    return (await NativeGnssAnalyzer.getStatus()) as GnssServiceStatus;
  } catch {
    return null;
  }
};

export const startGnssSession = async (sessionId: number): Promise<GnssStartResult> => {
  try {
    if (!NativeGnssAnalyzer) return { status: 'failed' };
    return (await NativeGnssAnalyzer.startSession(sessionId)) as GnssStartResult;
  } catch {
    return { status: 'failed' };
  }
};

export const stopGnssSession = (): void => {
  try {
    NativeGnssAnalyzer?.stopSession();
  } catch {
    // nothing is registered if this fails
  }
};

export const onGnssEvent = (cb: (e: GnssEvent) => void): EmitterSubscription => DeviceEventEmitter.addListener(GNSS_EVENT_NAME, cb);
