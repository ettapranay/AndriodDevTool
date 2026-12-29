import type { AndroidHealth, BatteryInfo, ChargeStatus, ChargingSource } from '../native/batteryInfo';
import { normalizeCurrent, powerWatts } from './battery';
import { BATTERY_HOT_C, BATTERY_WARM_C } from './diagnosis';
import { MAX_TS, MIN_TS } from './health';

/**
 * Charging Analyzer: pure logic. Nothing here reads hardware or invents a value. Every function takes real
 * readings (from BatteryInfo) and returns a number, a label, or an explained "unavailable".
 */

// ---- limits -----------------------------------------------------------------------------------------------

/** Two readings further apart than this are not treated as one continuous observation (the app was not watching). */
export const MAX_GAP_MS = 10 * 60_000;
/** Charging speed needs at least this much observed charging time and percentage gain, or it is "not enough data". */
export const MIN_SPEED_MS = 5 * 60_000;
export const MIN_SPEED_GAIN = 2;
/** A time-to-full estimate needs more evidence than a speed. */
export const MIN_ETA_MS = 10 * 60_000;
export const MIN_ETA_GAIN = 3;
/** An estimate longer than this is not shown. */
export const MAX_ETA_MS = 24 * 3_600_000;
/** Plausible ranges. A reading outside one is "not reported", never clamped. */
export const PLAUSIBLE = {
  percent: [0, 100],
  tempC: [-40, 100],
  voltageMv: [2000, 6000],
  currentMa: [-20_000, 20_000],
} as const;

const inRange = (v: number | null, [lo, hi]: readonly [number, number]): number | null =>
  v !== null && Number.isFinite(v) && v >= lo && v <= hi ? v : null;
const round1 = (n: number) => Math.round(n * 10) / 10;

// ---- one observation --------------------------------------------------------------------------------------

/** One reading, reduced to what the analyzer uses. null = the phone did not give a usable value. */
export type ChargingObservation = {
  at: number;
  percent: number | null;
  status: ChargeStatus;
  sources: ChargingSource[];
  tempC: number | null;
  voltageMv: number | null;
  /** Signed milliamps, positive = flowing into the battery. null when not measured or not believable. */
  currentMa: number | null;
};

const STATUSES: ChargeStatus[] = ['charging', 'discharging', 'full', 'notCharging', 'unknown'];
const SOURCES: ChargingSource[] = ['ac', 'usb', 'wireless', 'dock'];

/** True for a timestamp inside the app's allowed range. */
export const validTime = (at: unknown): at is number => typeof at === 'number' && Number.isFinite(at) && at >= MIN_TS && at <= MAX_TS;

/** Reduces a BatteryInfo reading to an observation. Returns null when the timestamp is invalid. Never throws. */
export function buildObservation(info: BatteryInfo | null | undefined, at: number): ChargingObservation | null {
  if (!validTime(at) || !info || typeof info !== 'object') return null;
  const status = STATUSES.includes(info.status) ? info.status : 'unknown';
  const sources = Array.isArray(info.chargingSources) ? SOURCES.filter(s => info.chargingSources.includes(s)) : [];
  return {
    at,
    percent: inRange(typeof info.percent === 'number' ? info.percent : null, PLAUSIBLE.percent),
    status,
    sources,
    tempC: inRange(typeof info.temperatureC === 'number' ? info.temperatureC : null, PLAUSIBLE.tempC),
    voltageMv: inRange(typeof info.voltageMv === 'number' ? info.voltageMv : null, PLAUSIBLE.voltageMv),
    // A raw 0 is "not measured" on many phones, and a current read while the battery is Full / Not charging / Unknown contradicts the
    // state on real phones (for example 2000 mA while Full), so current is only trusted while Android says charging or discharging.
    currentMa: info.currentNowRaw === 0 || (status !== 'charging' && status !== 'discharging') ? null : inRange(normalizeCurrent(typeof info.currentNowRaw === 'number' ? info.currentNowRaw : null, status), PLAUSIBLE.currentMa),
  };
}

// ---- status and source wording ----------------------------------------------------------------------------

export const isPlugged = (o: Pick<ChargingObservation, 'sources'>) => o.sources.length > 0;

/** "Charging" only when Android says charging. Plugged-in with another status is described as it is. */
export function describeStatus(o: Pick<ChargingObservation, 'status' | 'sources'>): { label: string; detail: string } {
  switch (o.status) {
    case 'charging':
      return { label: 'Charging', detail: 'Android reports that the battery is charging.' };
    case 'full':
      return { label: 'Full', detail: 'Android reports that the battery is full.' };
    case 'discharging':
      return { label: 'Discharging', detail: 'The phone is running on the battery.' };
    case 'notCharging':
      return {
        label: 'Not charging',
        detail: isPlugged(o)
          ? 'A charger is connected, but Android says the battery is not taking charge right now (it can pause to protect the battery, for example when warm).'
          : 'Android reports that the battery is not charging.',
      };
    default:
      return { label: 'Unknown', detail: 'Android did not report the charging state.' };
  }
}

const SOURCE_LABEL: Record<ChargingSource, string> = { ac: 'AC adapter', usb: 'USB', wireless: 'Wireless', dock: 'Dock' };

export const sourceLabel = (s: ChargingSource) => SOURCE_LABEL[s];

/** "AC adapter + USB", "On battery" (nothing connected), or "Unknown". */
export function describeSources(sources: ChargingSource[], status: ChargeStatus): string {
  if (sources.length) return sources.map(sourceLabel).join(' + ');
  return status === 'unknown' ? 'Unknown' : 'None (on battery)';
}

export const technologyLabel = (tech: string | null | undefined): string | null => {
  const t = typeof tech === 'string' ? tech.trim() : '';
  return t ? t.slice(0, 24) : null;
};

/** Android's own report, shown only when it really reported something. */
export function reportedHealth(health: AndroidHealth | undefined): AndroidHealth | null {
  return health && health !== 'unknown' ? health : null;
}

// ---- electrical information -------------------------------------------------------------------------------

export type Availability<T> = { ok: true; value: T; approximate?: boolean } | { ok: false; reason: string };

export type Electrical = {
  voltageV: Availability<number>;
  currentMa: Availability<number>;
  powerW: Availability<number>;
};

/**
 * Voltage, current and power, each with a reason when missing. Android's battery current is optional, unit and
 * sign differ between makers, and 0 usually means "not measured". So:
 *  - a missing or zero current is "unavailable" (it is NOT a sign that the phone is not charging),
 *  - power is only worked out when BOTH voltage and a believable current exist, and is called approximate,
 *  - nothing is estimated from the battery percentage.
 */
export function describeElectrical(info: BatteryInfo | null | undefined, o: ChargingObservation | null): Electrical {
  const voltageV: Availability<number> =
    o && o.voltageMv !== null ? { ok: true, value: Math.round(o.voltageMv / 10) / 100 } : { ok: false, reason: 'The phone did not report a usable battery voltage.' };

  let currentMa: Availability<number>;
  const raw = info?.currentNowRaw;
  if (o && o.currentMa !== null) currentMa = { ok: true, value: o.currentMa, approximate: true };
  else if (raw === 0) currentMa = { ok: false, reason: 'The phone reported 0. Many phones report 0 when they do not measure current, so this does not mean the phone is not charging.' };
  else if (o && typeof raw === 'number' && o.status !== 'charging' && o.status !== 'discharging')
    currentMa = { ok: false, reason: `The phone reported a current while the battery is ${describeStatus(o).label}. That does not match the state, so it is not shown.` };
  else if (raw === null || raw === undefined) currentMa = { ok: false, reason: 'This phone does not expose the battery current to apps.' };
  else currentMa = { ok: false, reason: 'The phone gave a current value that is not believable, so it is not shown.' };

  const w = o ? powerWatts(o.voltageMv, o.currentMa) : null;
  const powerW: Availability<number> =
    w !== null && Number.isFinite(w)
      ? { ok: true, value: Math.round(w * 10) / 10, approximate: true }
      : { ok: false, reason: 'Power needs both a voltage and a believable current. It is never estimated from the battery percentage.' };

  return { voltageV, currentMa, powerW };
}

/** "Charging" / "Discharging" for a signed current, or null when the direction is not reliable. */
export function currentDirection(currentMa: number | null, status: ChargeStatus): 'into battery' | 'out of battery' | null {
  if (currentMa === null || currentMa === 0) return null;
  // normalizeCurrent() already used Android's status to settle the sign, so the sign is only trusted while the state is known.
  if (status !== 'charging' && status !== 'discharging') return null;
  return currentMa > 0 ? 'into battery' : 'out of battery';
}

// ---- charging speed ---------------------------------------------------------------------------------------

/** The numbers a session keeps that speed is worked out from. */
export type SpeedInput = {
  startedAt: number;
  startPercent: number | null;
  endPercent: number | null;
  /** Time during which two neighbouring readings were BOTH "charging" and close together. */
  chargingMs: number;
};

export type Speed =
  | { state: 'collecting'; gain: number; chargingMs: number; note: string }
  | { state: 'notEnough'; gain: number; chargingMs: number; note: string }
  | { state: 'ready'; gain: number; chargingMs: number; percentPerHour: number; etaMs: number | null; note: string };

/**
 * Average charging speed of one session, from real percentage readings and their timestamps.
 * Short or flat observations are never turned into a speed, and one reading is never enough.
 */
export function chargingSpeed(s: SpeedInput, current?: { percent: number | null; charging: boolean }): Speed {
  const gain = s.startPercent !== null && s.endPercent !== null ? s.endPercent - s.startPercent : 0;
  const base = { gain, chargingMs: s.chargingMs };
  if (s.startPercent === null || s.endPercent === null) return { state: 'notEnough', ...base, note: 'Not enough data to calculate charging speed (no battery percentage was reported).' };
  if (s.chargingMs < MIN_SPEED_MS) return { state: 'collecting', ...base, note: 'Collecting charging data...' };
  if (gain < MIN_SPEED_GAIN) return { state: 'notEnough', ...base, note: 'Not enough data to calculate charging speed.' };
  const hours = s.chargingMs / 3_600_000;
  const percentPerHour = round1(gain / hours);
  const latest = current?.percent ?? s.endPercent;
  const canEta = (current?.charging ?? true) && s.chargingMs >= MIN_ETA_MS && gain >= MIN_ETA_GAIN && latest < 100 && percentPerHour > 0;
  const eta = canEta ? Math.round(((100 - latest) / percentPerHour) * 3_600_000) : null;
  return {
    state: 'ready',
    ...base,
    percentPerHour,
    etaMs: eta !== null && eta <= MAX_ETA_MS ? eta : null,
    note: 'An estimate from the readings so far. Charging usually slows down near 100%, so the real time to full is longer.',
  };
}

// ---- temperature ------------------------------------------------------------------------------------------

export type TempPoint = { at: number; tempC: number };

export type TemperatureView = {
  current: number | null;
  previous: number | null;
  /** current - previous, one decimal. null unless both exist. */
  difference: number | null;
  trend: 'rising' | 'falling' | 'steady' | 'unknown';
  warning: { level: 'warm' | 'hot'; text: string } | null;
  note: string;
};

export const TREND_MIN_POINTS = 3;
export const TREND_MIN_SPAN_MS = 10 * 60_000;
/** A change of this many degrees (first to latest reading) is called rising or falling. */
export const TREND_DELTA_C = 2;

/**
 * Temperature facts for a session. The warnings reuse the Full Diagnosis limits (45 °C / 60 °C) and are worded as
 * observations, never as a damage or fault claim.
 */
export function temperatureView(points: TempPoint[], currentC: number | null): TemperatureView {
  const pts = points.filter(p => validTime(p.at) && Number.isFinite(p.tempC)).sort((a, b) => a.at - b.at);
  const last = pts[pts.length - 1] ?? null;
  const prior = last ? pts[pts.length - 2] ?? null : null;
  const current = currentC ?? last?.tempC ?? null;
  // "previous" is the reading before the latest saved one, or the latest saved one when the live value is newer
  const previous = currentC !== null && last ? (currentC === last.tempC ? prior?.tempC ?? null : last.tempC) : prior?.tempC ?? null;
  const difference = current !== null && previous !== null ? round1(current - previous) : null;

  let trend: TemperatureView['trend'] = 'unknown';
  let note = 'Not enough temperature readings yet to describe a trend.';
  if (pts.length >= TREND_MIN_POINTS && last && last.at - pts[0].at >= TREND_MIN_SPAN_MS) {
    const delta = last.tempC - pts[0].tempC;
    const span = Math.max(...pts.map(p => p.tempC)) - Math.min(...pts.map(p => p.tempC));
    trend = delta >= TREND_DELTA_C ? 'rising' : delta <= -TREND_DELTA_C ? 'falling' : span <= 3 ? 'steady' : 'unknown';
    note = `Based on ${pts.length} readings over this session.`;
    if (trend === 'unknown') note += ' The temperature moved up and down, so no single trend is claimed.';
  }

  let warning: TemperatureView['warning'] = null;
  if (current !== null && current >= BATTERY_HOT_C) {
    warning = { level: 'hot', text: 'The battery temperature is very high. Unplug the charger and let the phone cool in a ventilated place. This is only a reading; it does not show that anything is damaged.' };
  } else if (current !== null && current >= BATTERY_WARM_C) {
    warning = { level: 'warm', text: 'The battery is warm. Charging while using the phone or in a hot place raises the temperature. This is only a reading; it does not show that anything is wrong.' };
  }
  return { current, previous, difference, trend, warning, note };
}

export const trendLabel: Record<TemperatureView['trend'], string> = {
  rising: 'Rising',
  falling: 'Falling',
  steady: 'Steady',
  unknown: 'No clear trend yet',
};

// ---- time wording -----------------------------------------------------------------------------------------

/** "1 h 05 min", "12 min", "45 s". */
export function shortDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '-';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${String(m % 60).padStart(2, '0')} min`;
}

/** One line for the Dashboard card, from the percentage and state the Dashboard already reads. */
export function chargingCardLine(s: { percent: number | null; status: string | null } | null): string {
  if (!s || s.percent === null || !Number.isFinite(s.percent)) return 'Battery state unavailable.';
  const word: Record<string, string> = { charging: 'Charging', discharging: 'On battery', full: 'Full', notCharging: 'Not charging' };
  return `${Math.round(s.percent)}%${s.status && word[s.status] ? `, ${word[s.status]}` : ''}`;
}
