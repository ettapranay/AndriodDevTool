import { chargingSpeed, shortDuration, TREND_MIN_POINTS, TREND_MIN_SPAN_MS } from './charging';
import { ChargingSession, isComplete, sessionDurationMs, speedInput } from './chargingSession';
import { BATTERY_HOT_C, BATTERY_WARM_C, DEFAULT_FORMATTERS, Formatters } from './diagnosis';
import { FindingSeverity } from './health';
import { formatDateTime } from './format';

/**
 * Smart battery insights for charging. Conservative and explainable, in the same style as the Device Health findings:
 * each one says what it is based on, shows the measurements, and states what it cannot tell you.
 * None of them claims a damaged battery, a faulty charger, or predicts a battery's life.
 */

export type ChargingFindingId =
  | 'temp-hot'
  | 'temp-warm'
  | 'temp-rise'
  | 'temp-steady'
  | 'interrupted'
  | 'no-gain'
  | 'slower-than-before'
  | 'data-unavailable';

export type ChargingFinding = {
  id: ChargingFindingId;
  /** "serious" means "worth attention soon". It never means a fault was proven. */
  severity: FindingSeverity;
  title: string;
  explanation: string;
  evidence: { label: string; value: string }[];
  /** Readings (observations) the finding is based on. */
  records: number;
  window: { from: number; to: number } | null;
  limitations: string[];
};

export type ChargingInsights = { findings: ChargingFinding[]; notes: string[] };

// ---- thresholds (exported so tests and docs use the same numbers) -----------------------------------------

/** Temperature limits are the Full Diagnosis limits (one copy of each number). */
export const TEMP_WARM_C = BATTERY_WARM_C;
export const TEMP_HOT_C = BATTERY_HOT_C;
export const TEMP_RISE_C = 5;
export const STEADY_MIN_POINTS = 4;
export const STEADY_MIN_SPAN_MS = 15 * 60_000;
export const STEADY_MAX_RANGE_C = 3;
export const NO_GAIN_MIN_MS = 20 * 60_000;
/** Comparison with earlier sessions needs this many comparable ones, and a latest speed at most this fraction of their median. */
export const COMPARE_MIN_SESSIONS = 3;
export const SLOWER_FRACTION = 0.6;
export const COMPARE_MAX_START_PERCENT = 60;
export const COMPARE_MIN_GAIN = 10;

const SEVERITY_ORDER: Record<FindingSeverity, number> = { serious: 0, warning: 1, info: 2 };
const SAFE = 'This is based only on what the phone reported while this app was watching.';

const median = (nums: number[]): number => {
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

const tempSamples = (s: ChargingSession) => s.samples.filter((x): x is [number, number | null, number] => x[2] !== null);

const primarySources = (s: ChargingSession) => s.sources.join('+');

/** Average speed in percent per hour, or null when the session has too little to say. */
export function sessionSpeed(s: ChargingSession): number | null {
  const sp = chargingSpeed(speedInput(s));
  return sp.state === 'ready' ? sp.percentPerHour : null;
}

const when = (at: number) => formatDateTime(at);

/**
 * @param sessions finished sessions (any order)
 * @param active the session in progress, if any
 * @param readingsUnavailable true when the phone currently gives no usable percentage or state
 */
export function chargingInsights(
  sessions: ChargingSession[],
  active: ChargingSession | null,
  now: number,
  options: { readingsUnavailable?: boolean; fmt?: Pick<Formatters, 'temp'> } = {},
): ChargingInsights {
  const fmt = options.fmt ?? DEFAULT_FORMATTERS;
  const findings: ChargingFinding[] = [];
  const notes: string[] = [];
  const finished = sessions.filter(s => s.endedAt !== null && s.startedAt <= now).sort((a, b) => b.startedAt - a.startedAt);
  const latest = active && active.startedAt <= now ? active : finished[0] ?? null;

  if (options.readingsUnavailable) {
    findings.push({
      id: 'data-unavailable',
      severity: 'info',
      title: 'Charging data is not available on this phone right now',
      explanation: 'The phone did not report a usable battery percentage or charging state, so nothing can be measured or recorded.',
      evidence: [],
      records: 0,
      window: null,
      limitations: ['Some phones and Android versions do not share every battery value with apps.'],
    });
  }

  if (!latest) {
    if (!options.readingsUnavailable) notes.push('No charging sessions recorded yet. Plug in a charger with automatic monitoring on to record one.');
    return { findings, notes };
  }

  const win = { from: latest.startedAt, to: latest.endedAt ?? latest.lastAt };
  const temps = tempSamples(latest);
  const tempSpan = temps.length ? temps[temps.length - 1][0] - temps[0][0] : 0;
  const heldTemps = latest.maxTempC;

  // ---- temperature ----
  let hotOrWarm = false;
  if (heldTemps !== null && heldTemps >= TEMP_WARM_C) {
    hotOrWarm = true;
    const hot = heldTemps >= TEMP_HOT_C;
    findings.push({
      id: hot ? 'temp-hot' : 'temp-warm',
      severity: hot ? 'serious' : 'warning',
      title: hot ? 'The battery got very hot while charging' : 'The battery got warm while charging',
      explanation: `The highest battery temperature seen in this session was ${fmt.temp(heldTemps)}, at or above this app's ${hot ? 'very-hot' : 'warm'} limit of ${fmt.temp(hot ? TEMP_HOT_C : TEMP_WARM_C)}. Charging in a hot place, with a case, or while using the phone raises it.`,
      evidence: [
        { label: 'Highest temperature', value: fmt.temp(heldTemps) },
        ...(latest.startTempC !== null ? [{ label: 'At the start', value: fmt.temp(latest.startTempC) }] : []),
        { label: 'Session started', value: when(latest.startedAt) },
      ],
      records: latest.observations,
      window: win,
      limitations: [SAFE, 'A temperature reading does not show that the battery or charger is damaged.'],
    });
  }

  if (!hotOrWarm && latest.startTempC !== null && heldTemps !== null && temps.length >= TREND_MIN_POINTS && tempSpan >= TREND_MIN_SPAN_MS && heldTemps - latest.startTempC >= TEMP_RISE_C) {
    findings.push({
      id: 'temp-rise',
      severity: 'info',
      title: 'The battery temperature rose during charging',
      explanation: `The temperature went from ${fmt.temp(latest.startTempC)} to ${fmt.temp(heldTemps)} during this session. A rise while charging is normal; this is shown so you can compare sessions.`,
      evidence: [
        { label: 'At the start', value: fmt.temp(latest.startTempC) },
        { label: 'Highest', value: fmt.temp(heldTemps) },
        { label: 'Temperature readings', value: String(temps.length) },
      ],
      records: latest.observations,
      window: win,
      limitations: [SAFE, 'It is below this app\'s warm limit, so it is not a warning.'],
    });
  }

  if (!hotOrWarm && temps.length >= STEADY_MIN_POINTS && tempSpan >= STEADY_MIN_SPAN_MS) {
    const values = temps.map(t => t[2]);
    const range = Math.max(...values) - Math.min(...values);
    if (range <= STEADY_MAX_RANGE_C) {
      findings.push({
        id: 'temp-steady',
        severity: 'info',
        title: 'The battery temperature stayed fairly steady',
        explanation: `The temperature stayed within ${range.toFixed(1)} °C during this session.`,
        evidence: [
          { label: 'Lowest', value: fmt.temp(Math.min(...values)) },
          { label: 'Highest', value: fmt.temp(Math.max(...values)) },
          { label: 'Temperature readings', value: String(values.length) },
        ],
        records: latest.observations,
        window: win,
        limitations: [SAFE],
      });
    }
  }

  // ---- interruption ----
  const lost = latest.endedAt !== null && !isComplete(latest);
  if (lost || latest.interruptions > 0) {
    const reason = latest.endReason === 'monitoringOff' ? 'automatic monitoring was switched off' : 'the app had no readings for a while (it was closed, the screen was off, or the phone restarted)';
    findings.push({
      id: 'interrupted',
      severity: 'info',
      title: lost ? 'This charging session was not seen to the end' : 'Charging paused while the charger stayed connected',
      explanation: lost
        ? `The session ended at its last reading because ${reason}. The real end time and final percentage are unknown, so the end values are only the last ones seen.`
        : `Android stopped charging ${latest.interruptions === 1 ? 'once' : `${latest.interruptions} times`} while a charger was connected. Phones do this to protect the battery, for example when warm or nearly full.`,
      evidence: [
        { label: 'Session', value: `${when(latest.startedAt)}, ${shortDuration(sessionDurationMs(latest))}` },
        ...(lost ? [{ label: 'Ended', value: latest.endReason === 'monitoringOff' ? 'Monitoring switched off' : 'No more readings' }] : []),
        { label: 'Pauses', value: String(latest.interruptions) },
      ],
      records: latest.observations,
      window: win,
      limitations: [SAFE, 'It does not mean the charger or cable is faulty.'],
    });
  }

  // ---- no percentage gain ----
  const gain = latest.startPercent !== null && latest.endPercent !== null ? latest.endPercent - latest.startPercent : null;
  if (gain !== null && gain <= 0 && latest.chargingMs >= NO_GAIN_MIN_MS && (latest.endPercent ?? 0) < 100) {
    findings.push({
      id: 'no-gain',
      severity: 'warning',
      title: 'The percentage did not go up while charging',
      explanation: `Android said "charging" for about ${shortDuration(latest.chargingMs)}, but the battery percentage did not rise (${latest.startPercent}% to ${latest.endPercent}%). This can happen when the phone is used heavily while plugged in, or the charger is slow.`,
      evidence: [
        { label: 'Charging time observed', value: shortDuration(latest.chargingMs) },
        { label: 'Start / latest', value: `${latest.startPercent}% / ${latest.endPercent}%` },
        { label: 'Readings', value: String(latest.observations) },
      ],
      records: latest.observations,
      window: win,
      limitations: [SAFE, 'It does not prove that the charger, cable or battery is faulty.', 'Whole-percent readings are coarse.'],
    });
  }

  // ---- slower than earlier sessions ----
  const mine = sessionSpeed(latest);
  const lGain = gain ?? 0;
  if (mine !== null && latest.startPercent !== null && latest.startPercent < COMPARE_MAX_START_PERCENT && lGain >= 5 && latest.sources.length > 0) {
    const peers = finished.filter(
      s =>
        s.id !== latest.id &&
        s.startedAt < latest.startedAt &&
        primarySources(s) === primarySources(latest) &&
        s.startPercent !== null &&
        s.startPercent < COMPARE_MAX_START_PERCENT &&
        s.endPercent !== null &&
        s.endPercent - s.startPercent >= COMPARE_MIN_GAIN &&
        sessionSpeed(s) !== null,
    );
    if (peers.length >= COMPARE_MIN_SESSIONS) {
      const typical = median(peers.map(s => sessionSpeed(s) as number));
      if (mine < typical * SLOWER_FRACTION) {
        findings.push({
          id: 'slower-than-before',
          severity: 'info',
          title: 'Charging was slower than in your earlier sessions',
          explanation: `This session gained about ${mine} % per hour, compared with a typical ${Math.round(typical * 10) / 10} % per hour in ${peers.length} earlier sessions with the same kind of charger that also started below ${COMPARE_MAX_START_PERCENT}%.`,
          evidence: [
            { label: 'This session', value: `${mine} % per hour` },
            { label: 'Typical earlier', value: `${Math.round(typical * 10) / 10} % per hour` },
            { label: 'Earlier sessions compared', value: String(peers.length) },
          ],
          records: latest.observations,
          window: win,
          limitations: [
            SAFE,
            'Using the phone, a warm battery, a different cable or a different charger can all slow charging.',
            'It does not show that the charger or battery is faulty or worn.',
          ],
        });
      }
    }
  }

  // ---- notes ----
  if (active) {
    const sp = chargingSpeed(speedInput(active));
    if (sp.state === 'collecting') notes.push('Collecting charging data...');
  }
  if (!findings.length && !notes.length) notes.push('Nothing worth flagging in the latest charging session.');

  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  return { findings, notes };
}
