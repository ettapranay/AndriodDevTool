import type { GnssEvent, RawSatellite } from '../native/gnss';

/**
 * GPS and GNSS analyzer: pure logic. Nothing here reads hardware or the clock; every function takes the readings it needs.
 * Missing readings stay null (never 0), and nothing is ever estimated: a satellite with no real position is not drawn.
 */

// ---- constellations ------------------------------------------------------------------------------------------------------

export type Constellation = 'gps' | 'sbas' | 'glonass' | 'qzss' | 'beidou' | 'galileo' | 'irnss' | 'unknown' | 'other';

/** Android's GnssStatus.CONSTELLATION_* codes. */
const CONSTELLATION_BY_CODE: Record<number, Constellation> = { 0: 'unknown', 1: 'gps', 2: 'sbas', 3: 'glonass', 4: 'qzss', 5: 'beidou', 6: 'galileo', 7: 'irnss' };

export const CONSTELLATION_LABEL: Record<Constellation, string> = {
  gps: 'GPS',
  sbas: 'SBAS',
  glonass: 'GLONASS',
  qzss: 'QZSS',
  beidou: 'BeiDou',
  galileo: 'Galileo',
  irnss: 'NavIC (IRNSS)',
  unknown: 'Unknown',
  other: 'Other',
};

/** A code Android reports that this app does not know is "other", never guessed. */
export const constellationOf = (code: unknown): Constellation =>
  typeof code === 'number' && Number.isInteger(code) && code in CONSTELLATION_BY_CODE ? CONSTELLATION_BY_CODE[code] : 'other';

// ---- satellites ------------------------------------------------------------------------------------------------------

export type Satellite = {
  /** Unique per satellite (constellation + id). */
  key: string;
  constellation: Constellation;
  /** The satellite's number inside its constellation. It is not a device identifier. */
  svid: number | null;
  /** Carrier-to-noise density in dB-Hz, the strongest of its frequencies. null = not measured. */
  cn0: number | null;
  elevation: number | null;
  azimuth: number | null;
  used: boolean;
  carriersMhz: number[];
};

const MAX_ROWS = 200;
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** C/N0 of 0 (or less) is how Android says "not tracked/measured". It is never shown as a value. */
export const validCn0 = (v: unknown): v is number => finite(v) && v > 0 && v <= 100;

/**
 * Position is real only when both angles are in range. Android reports 0/0 for a satellite whose position it does not
 * know, so exactly 0 elevation AND 0 azimuth is treated as "no position" (a satellite exactly on the north horizon is
 * indistinguishable from that and is not drawn).
 */
export function validPosition(elevation: unknown, azimuth: unknown): boolean {
  if (!finite(elevation) || !finite(azimuth)) return false;
  if (elevation < -90 || elevation > 90 || azimuth < 0 || azimuth > 360) return false;
  return !(elevation === 0 && azimuth === 0);
}

/**
 * Turns the raw rows of one GnssStatus callback into one entry per satellite. Rows for the same satellite on several
 * frequencies are merged (strongest C/N0, used if any frequency is used); invalid numbers become null.
 */
export function collapseSatellites(raw: unknown): Satellite[] {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map<string, Satellite>();
  const n = Math.min(raw.length, MAX_ROWS);
  for (let i = 0; i < n; i++) {
    const r = raw[i] as Partial<RawSatellite> | null;
    if (!r || typeof r !== 'object') continue;
    const constellation = constellationOf(r.constellation);
    const svid = finite(r.svid) && Number.isInteger(r.svid) && r.svid >= 0 && r.svid <= 1000 ? r.svid : null;
    const key = svid === null ? `${constellation}-row${i}` : `${constellation}-${svid}`;
    const pos = validPosition(r.elevation, r.azimuth);
    const carrier = finite(r.carrierHz) && r.carrierHz >= 1e9 && r.carrierHz <= 3e9 ? Math.round(r.carrierHz / 1e4) / 1e2 : null;
    const cn0 = validCn0(r.cn0) ? r.cn0 : null;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, {
        key,
        constellation,
        svid,
        cn0,
        elevation: pos ? (r.elevation as number) : null,
        azimuth: pos ? (r.azimuth as number) : null,
        used: r.used === true,
        carriersMhz: carrier === null ? [] : [carrier],
      });
    } else {
      prev.used = prev.used || r.used === true;
      if (cn0 !== null && (prev.cn0 === null || cn0 > prev.cn0)) prev.cn0 = cn0;
      if (prev.elevation === null && pos) {
        prev.elevation = r.elevation as number;
        prev.azimuth = r.azimuth as number;
      }
      if (carrier !== null && !prev.carriersMhz.includes(carrier)) prev.carriersMhz.push(carrier);
    }
  }
  return [...byKey.values()].sort((a, b) => (b.cn0 ?? -1) - (a.cn0 ?? -1) || a.key.localeCompare(b.key));
}

// ---- signal strength ---------------------------------------------------------------------------------------------------

/** C/N0 quality bands in dB-Hz. This app's own conservative thresholds; C/N0 is not RSSI and is not comparable to it. */
export type SignalBand = 'strong' | 'good' | 'fair' | 'weak';
export const CN0_THRESHOLDS = { strong: 40, good: 30, fair: 20 } as const;
export const SIGNAL_BAND_LABEL: Record<SignalBand, string> = { strong: 'Strong', good: 'Good', fair: 'Fair', weak: 'Weak' };

export function signalBand(cn0: number | null | undefined): SignalBand | null {
  if (!validCn0(cn0)) return null;
  if (cn0 >= CN0_THRESHOLDS.strong) return 'strong';
  if (cn0 >= CN0_THRESHOLDS.good) return 'good';
  if (cn0 >= CN0_THRESHOLDS.fair) return 'fair';
  return 'weak';
}

export type SatelliteSummary = {
  inView: number;
  used: number;
  byConstellation: { constellation: Constellation; inView: number; used: number }[];
  /** How many satellites have a real C/N0, and a real position. */
  measurable: number;
  withPosition: number;
  cn0: { average: number; usedAverage: number | null; strongest: number; weakest: number } | null;
  distribution: Record<SignalBand | 'unmeasured', number>;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

export function summarizeSatellites(sats: Satellite[]): SatelliteSummary {
  const by = new Map<Constellation, { inView: number; used: number }>();
  const distribution: SatelliteSummary['distribution'] = { strong: 0, good: 0, fair: 0, weak: 0, unmeasured: 0 };
  const vals: number[] = [];
  const usedVals: number[] = [];
  let used = 0;
  let withPosition = 0;
  for (const s of sats) {
    const g = by.get(s.constellation) ?? { inView: 0, used: 0 };
    g.inView += 1;
    if (s.used) {
      g.used += 1;
      used += 1;
    }
    by.set(s.constellation, g);
    if (s.elevation !== null) withPosition += 1;
    const band = signalBand(s.cn0);
    distribution[band ?? 'unmeasured'] += 1;
    if (s.cn0 !== null) {
      vals.push(s.cn0);
      if (s.used) usedVals.push(s.cn0);
    }
  }
  const avg = (a: number[]) => round1(a.reduce((x, y) => x + y, 0) / a.length);
  return {
    inView: sats.length,
    used,
    byConstellation: [...by.entries()].map(([constellation, g]) => ({ constellation, ...g })).sort((a, b) => b.inView - a.inView),
    measurable: vals.length,
    withPosition,
    cn0: vals.length ? { average: avg(vals), usedAverage: usedVals.length ? avg(usedVals) : null, strongest: round1(Math.max(...vals)), weakest: round1(Math.min(...vals)) } : null,
    distribution,
  };
}

// ---- sky plot geometry -------------------------------------------------------------------------------------------------

/** Position on a circular sky plot: the centre is straight up (90 degrees), the rim is the horizon, north is at the top. */
export function skyPoint(elevation: number, azimuth: number, radius: number, cx: number, cy: number): { x: number; y: number } {
  const r = (radius * (90 - Math.max(0, Math.min(90, elevation)))) / 90;
  const a = (azimuth * Math.PI) / 180;
  return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) };
}

export type SkyMark = { key: string; label: string; x: number; y: number; used: boolean; showLabel: boolean };

/**
 * One mark per satellite that has a real position (elevation at or above the horizon). A label is shown only when it
 * would not sit on top of an already labelled one, so the plot stays readable with many satellites.
 */
export function layoutSky(sats: Satellite[], radius: number, cx: number, cy: number, minLabelGap = 16): SkyMark[] {
  const marks: SkyMark[] = [];
  const labelled: { x: number; y: number }[] = [];
  // used satellites claim label space first
  const order = [...sats].filter(s => s.elevation !== null && s.azimuth !== null && s.elevation >= 0).sort((a, b) => Number(b.used) - Number(a.used));
  for (const s of order) {
    const p = skyPoint(s.elevation as number, s.azimuth as number, radius, cx, cy);
    const clear = labelled.every(q => Math.hypot(q.x - p.x, q.y - p.y) >= minLabelGap);
    if (clear) labelled.push(p);
    marks.push({ key: s.key, label: s.svid === null ? '?' : String(s.svid), x: p.x, y: p.y, used: s.used, showLabel: clear });
  }
  return marks;
}

// ---- accuracy ------------------------------------------------------------------------------------------------------------

export type AccuracyLevel = 'high' | 'moderate' | 'low';
export const ACCURACY_THRESHOLDS_M = { high: 10, moderate: 30 } as const;
export const ACCURACY_LEVEL_LABEL: Record<AccuracyLevel, string> = { high: 'Small estimated error', moderate: 'Moderate estimated error', low: 'Large estimated error' };

/** Android's horizontal accuracy is an estimated radius in metres (68% confidence), never a guarantee. 0, negative or NaN is "not provided". */
export const validAccuracy = (m: unknown): m is number => finite(m) && m > 0 && m <= 100_000;

export function accuracyLevel(m: number | null | undefined): AccuracyLevel | null {
  if (!validAccuracy(m)) return null;
  return m <= ACCURACY_THRESHOLDS_M.high ? 'high' : m <= ACCURACY_THRESHOLDS_M.moderate ? 'moderate' : 'low';
}

// ---- session state -------------------------------------------------------------------------------------------------------

export type LocationReading = {
  /** When the app received it (phone clock). */
  at: number;
  accuracyM: number | null;
  /** Age at the moment of receipt, from the monotonic clock. */
  ageMs: number | null;
  provider: string;
  /** Produced after this session started, by the GPS provider, and not a mock location. */
  fresh: boolean;
};

export type GpsSession = {
  sessionId: number;
  /** Phone clock, ms. */
  startedAt: number;
  satellitesAt: number | null;
  satellites: Satellite[] | null;
  statusEvents: number;
  location: LocationReading | null;
  /** Time from the Start tap to the first fresh GNSS location. null until one arrives. */
  ttffMs: number | null;
  mockSeen: boolean;
  gpsProviderEnabled: boolean | null;
};

export const newSession = (sessionId: number, startedAt: number): GpsSession => ({
  sessionId,
  startedAt,
  satellitesAt: null,
  satellites: null,
  statusEvents: 0,
  location: null,
  ttffMs: null,
  mockSeen: false,
  gpsProviderEnabled: null,
});

const MAX_TTFF_MS = 60 * 60 * 1000;

/**
 * Applies one native event. Events from another session are ignored. TTFF is set once, only from a fresh, non-mock GPS
 * location whose own timestamp is not older than the session start. A cached or older location can never set it.
 */
export function reduceGnssEvent(state: GpsSession, e: GnssEvent): GpsSession {
  if (!e || e.sessionId !== state.sessionId) return state;
  if (e.type === 'status') {
    return { ...state, satellites: collapseSatellites(e.satellites), satellitesAt: finite(e.atMs) ? e.atMs : state.satellitesAt, statusEvents: state.statusEvents + 1 };
  }
  if (e.type === 'provider') {
    return e.provider === 'gps' ? { ...state, gpsProviderEnabled: e.enabled === true } : state;
  }
  if (e.type === 'location') {
    const mock = e.mock === true;
    const fresh = !mock && e.provider === 'gps' && finite(e.sinceStartMs) && e.sinceStartMs >= 0 && e.sinceStartMs <= MAX_TTFF_MS;
    const reading: LocationReading = {
      at: finite(e.atMs) ? e.atMs : state.startedAt,
      accuracyM: validAccuracy(e.accuracyM) ? e.accuracyM : null,
      ageMs: finite(e.ageMs) && e.ageMs >= 0 ? e.ageMs : null,
      provider: typeof e.provider === 'string' ? e.provider.slice(0, 24) : '',
      fresh,
    };
    return {
      ...state,
      mockSeen: state.mockSeen || mock,
      // a stale or mock location never replaces a fresh one
      location: fresh || !state.location?.fresh ? reading : state.location,
      ttffMs: state.ttffMs === null && fresh ? Math.round(e.sinceStartMs as number) : state.ttffMs,
    };
  }
  return state;
}

/** Age of the latest location right now: its age on arrival plus the time since it arrived. */
export const locationAgeMs = (loc: LocationReading | null, now: number): number | null =>
  loc && loc.ageMs !== null && now >= loc.at ? loc.ageMs + (now - loc.at) : null;

export const TTFF_UNAVAILABLE = 'Unavailable – a fresh GNSS fix could not be verified.';

// ---- diagnostic checks -------------------------------------------------------------------------------------------------

export type PermissionState = 'unknown' | 'granted' | 'denied' | 'blocked' | 'approximate';
export type CheckResult = 'passed' | 'warning' | 'failed' | 'unavailable';
export type GpsCheck = { id: string; label: string; result: CheckResult; detail: string };

/** How long to wait before a missing reading is called a warning. Indoors a first fix often takes a minute or more. */
export const WAIT_MS = { gnssStatus: 10_000, satellites: 20_000, used: 45_000, fix: 90_000 } as const;
/** A session ends by itself after this long, to save battery. */
export const SESSION_MAX_MS = 10 * 60 * 1000;

export type CheckInput = {
  permission: PermissionState;
  locationEnabled: boolean | null;
  gpsProviderEnabled: boolean | null;
  sessionRunning: boolean;
  hasSession: boolean;
  sessionMs: number;
  gnssStatusReceived: boolean;
  summary: SatelliteSummary | null;
  freshFix: boolean;
  accuracyM: number | null;
};

const NOT_HARDWARE = 'This is a setting or a wait, not a hardware fault.';

export function gpsChecks(i: CheckInput): GpsCheck[] {
  const out: GpsCheck[] = [];
  const add = (id: string, label: string, result: CheckResult, detail: string) => out.push({ id, label, result, detail });
  const waiting = (what: string) => (i.sessionRunning ? `Still waiting for ${what}.` : 'Start a session to measure this.');

  const permOk = i.permission === 'granted';
  add(
    'permission',
    'Location permission',
    permOk ? 'passed' : i.permission === 'unknown' ? 'unavailable' : 'failed',
    permOk
      ? 'Granted while the app is in use.'
      : i.permission === 'unknown'
        ? 'Not asked yet. The app asks only when you tap Start.'
        : i.permission === 'approximate'
          ? 'Only approximate location was allowed. GPS satellites need precise location. ' + NOT_HARDWARE
          : i.permission === 'blocked'
            ? 'Blocked in Android settings. ' + NOT_HARDWARE
            : 'Not allowed. ' + NOT_HARDWARE,
  );
  add('services', 'Location services', i.locationEnabled === null ? 'unavailable' : i.locationEnabled ? 'passed' : 'failed', i.locationEnabled === null ? 'Android did not report it.' : i.locationEnabled ? 'On.' : 'Off in Android settings. ' + NOT_HARDWARE);
  add('provider', 'GPS provider', i.gpsProviderEnabled === null ? 'unavailable' : i.gpsProviderEnabled ? 'passed' : 'failed', i.gpsProviderEnabled === null ? 'Android did not report it.' : i.gpsProviderEnabled ? 'Enabled.' : 'Disabled (location services off, or a mode that excludes GPS). ' + NOT_HARDWARE);

  const ready = permOk && i.locationEnabled !== false && i.gpsProviderEnabled !== false;
  const blocked = 'Not measured: a check above has to pass first.';
  if (!ready || !i.hasSession) {
    const why = !ready ? blocked : 'Start a session to measure this.';
    add('gnss', 'GNSS status available', 'unavailable', why);
    add('visible', 'Satellites visible', 'unavailable', why);
    add('used', 'Satellites used in fix', 'unavailable', why);
    add('fix', 'Location fix obtained', 'unavailable', why);
    add('accuracy', 'Accuracy measurement', 'unavailable', why);
    add('signal', 'Signal quality measurable', 'unavailable', why);
    return out;
  }
  const ms = i.sessionMs;
  add('gnss', 'GNSS status available', i.gnssStatusReceived ? 'passed' : ms >= WAIT_MS.gnssStatus ? 'warning' : 'unavailable', i.gnssStatusReceived ? 'Android is sending satellite status.' : ms >= WAIT_MS.gnssStatus ? 'No satellite status has arrived. Some phones do not share it with apps.' : waiting('satellite status'));
  const s = i.summary;
  add('visible', 'Satellites visible', s && s.inView > 0 ? 'passed' : s && ms >= WAIT_MS.satellites ? 'warning' : 'unavailable', s && s.inView > 0 ? `${s.inView} in view.` : s && ms >= WAIT_MS.satellites ? 'None in view yet. Indoors, between buildings or under cover this is common.' : waiting('satellites'));
  add('used', 'Satellites used in fix', s && s.used > 0 ? 'passed' : s && s.inView > 0 && ms >= WAIT_MS.used ? 'warning' : 'unavailable', s && s.used > 0 ? `${s.used} used.` : s && s.inView > 0 && ms >= WAIT_MS.used ? 'Satellites are visible but none is used yet. Weak signals are a common reason.' : waiting('satellites to be used'));
  add('fix', 'Location fix obtained', i.freshFix ? 'passed' : ms >= WAIT_MS.fix ? 'warning' : 'unavailable', i.freshFix ? 'A new GNSS location arrived after you started.' : ms >= WAIT_MS.fix ? 'No new location yet. Open sky helps; a first fix can take a few minutes.' : waiting('a new location'));
  add('accuracy', 'Accuracy measurement', validAccuracy(i.accuracyM) ? 'passed' : i.freshFix ? 'warning' : 'unavailable', validAccuracy(i.accuracyM) ? `About ${Math.round(i.accuracyM)} m (an estimate).` : i.freshFix ? 'The fix came without an accuracy value.' : 'Needs a fix first.');
  add('signal', 'Signal quality measurable', s && s.measurable > 0 ? 'passed' : s && s.inView > 0 ? 'warning' : 'unavailable', s && s.measurable > 0 ? `${s.measurable} satellite${s.measurable === 1 ? '' : 's'} with a measured C/N0.` : s && s.inView > 0 ? 'Satellites are in view but Android gave no C/N0 values.' : 'Needs satellites in view.');
  return out;
}

export const formatCn0 = (v: number | null): string => (v === null ? 'Unavailable' : `${v.toFixed(1)} dB-Hz`);
export const formatAccuracy = (m: number | null): string => (m === null ? 'Unavailable' : `${m >= 100 ? Math.round(m) : m.toFixed(1)} m`);
export function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return 'Unavailable';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}
