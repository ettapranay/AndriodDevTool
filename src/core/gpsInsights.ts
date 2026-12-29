import { formatDateTime } from './format';
import type { FindingSeverity } from './health';
import { CN0_THRESHOLDS, formatAccuracy, formatCn0, formatDuration, PermissionState, SatelliteSummary, validAccuracy, WAIT_MS } from './gps';
import type { GpsSnapshot } from './gpsHistory';

/**
 * GPS insights: conservative, explainable observations from real readings. They never say the GPS chip or antenna is
 * faulty: buildings, roofs, weather, the phone's position and the time of day all change reception.
 */

export type GpsFindingId =
  | 'permission-needed'
  | 'services-off'
  | 'provider-unavailable'
  | 'gnss-unavailable'
  | 'no-satellites'
  | 'no-fix'
  | 'signal-low'
  | 'visibility-limited'
  | 'visibility-good'
  | 'accuracy-unavailable'
  | 'accuracy-poor'
  | 'history-insufficient';

export type GpsFinding = {
  id: GpsFindingId;
  severity: FindingSeverity;
  title: string;
  explanation: string;
  evidence: { label: string; value: string }[];
  records: number;
  window: { from: number; to: number } | null;
  limitations: string[];
};

export type GpsInsights = { findings: GpsFinding[]; notes: string[] };

export type GpsInsightInput = {
  permission: PermissionState;
  locationEnabled: boolean | null;
  gpsProviderEnabled: boolean | null;
  gpsProviderPresent: boolean | null;
  hasSession: boolean;
  sessionMs: number;
  statusEvents: number;
  summary: SatelliteSummary | null;
  freshFix: boolean;
  accuracyM: number | null;
  ttffMs: number | null;
};

export const POOR_ACCURACY_M = 50;
export const LOW_AVG_CN0 = 25;
const rank: Record<FindingSeverity, number> = { serious: 0, warning: 1, info: 2 };
const ENV = 'Buildings, roofs, trees, weather, how you hold the phone and the time of day all change GPS reception. This does not show a fault in the phone.';

export function gpsInsights(input: GpsInsightInput, history: GpsSnapshot[], now: number): GpsInsights {
  const findings: GpsFinding[] = [];
  const notes: string[] = [];
  const win = { from: now, to: now };
  const add = (f: Omit<GpsFinding, 'records' | 'window'> & { records?: number; window?: GpsFinding['window'] }) => {
    if (!findings.some(x => x.id === f.id)) findings.push({ records: 1, window: win, ...f });
  };
  const i = input;
  const s = i.summary;
  const ms = i.sessionMs;

  if (i.permission === 'denied' || i.permission === 'blocked' || i.permission === 'approximate') {
    add({
      id: 'permission-needed',
      severity: 'info',
      title: i.permission === 'approximate' ? 'Only approximate location is allowed' : 'Location permission is not allowed',
      explanation: 'GPS satellite readings need precise location while the app is in use. Without it the analyzer cannot start. Nothing is read in the background and the permission is not needed for any other feature.',
      evidence: [{ label: 'Permission', value: i.permission === 'blocked' ? 'Blocked' : i.permission === 'approximate' ? 'Approximate only' : 'Not allowed' }],
      limitations: ['This is a permission choice, not a hardware result.'],
    });
  }
  if (i.locationEnabled === false) {
    add({
      id: 'services-off',
      severity: 'warning',
      title: 'Location services are off',
      explanation: 'Android\'s location switch is off, so no app can get a GPS fix. Turn it on in Android settings (the app never changes it for you).',
      evidence: [{ label: 'Location services', value: 'Off' }, { label: 'GPS provider', value: i.gpsProviderEnabled === null ? 'Unavailable' : i.gpsProviderEnabled ? 'On' : 'Off' }],
      limitations: ['A switch that is off says nothing about the GPS hardware.'],
    });
  } else if (i.gpsProviderPresent === false || (i.locationEnabled === true && i.gpsProviderEnabled === false)) {
    add({
      id: 'provider-unavailable',
      severity: 'warning',
      title: i.gpsProviderPresent === false ? 'This phone reports no GPS provider' : 'The GPS provider is not enabled',
      explanation: i.gpsProviderPresent === false ? 'Android lists no GPS provider to apps on this phone, so satellite readings are not possible here.' : 'Location services are on, but Android is not offering the GPS provider (for example a battery-saving or network-only location mode).',
      evidence: [{ label: 'GPS provider', value: i.gpsProviderPresent === false ? 'Not present' : 'Disabled' }, { label: 'Location services', value: 'On' }],
      limitations: ['Some phones and modes hide the GPS provider from apps. It does not prove the hardware is missing or broken.'],
    });
  }

  if (i.hasSession) {
    if (i.statusEvents === 0 && ms >= WAIT_MS.gnssStatus) {
      add({
        id: 'gnss-unavailable',
        severity: 'info',
        title: 'No satellite information arrived',
        explanation: `No GNSS status was received in ${formatDuration(ms)}. Some phones do not share it with apps, and it can also be slow to start.`,
        evidence: [{ label: 'Session length', value: formatDuration(ms) }, { label: 'Status updates', value: '0' }],
        limitations: ['Missing information is not a failure.'],
      });
    }
    if (s && s.inView === 0 && ms >= WAIT_MS.satellites) {
      add({
        id: 'no-satellites',
        severity: 'warning',
        title: 'No satellites are in view',
        explanation: 'Android reported no satellites during this session. This is typical indoors or under cover.',
        evidence: [{ label: 'Satellites in view', value: '0' }, { label: 'Session length', value: formatDuration(ms) }],
        limitations: [ENV, 'Try again outdoors with a clear view of the sky.'],
      });
    }
    if (s && s.inView > 0 && !i.freshFix && ms >= WAIT_MS.fix) {
      add({
        id: 'no-fix',
        severity: 'warning',
        title: 'Satellites are visible but no location fix was obtained',
        explanation: `${s.inView} satellite${s.inView === 1 ? ' is' : 's are'} in view and ${s.used} used, but no new location arrived in ${formatDuration(ms)}.`,
        evidence: [{ label: 'In view', value: String(s.inView) }, { label: 'Used in fix', value: String(s.used) }, { label: 'Session length', value: formatDuration(ms) }],
        limitations: [ENV, 'A first fix can take several minutes, so a longer session may still succeed.'],
      });
    }
    if (s && s.cn0 && s.measurable >= 4 && ms >= WAIT_MS.used && s.cn0.average < LOW_AVG_CN0) {
      add({
        id: 'signal-low',
        severity: s.cn0.average < CN0_THRESHOLDS.fair ? 'warning' : 'info',
        title: 'Satellite signals look low',
        explanation: `The average signal (C/N0) of ${s.measurable} satellites is ${formatCn0(s.cn0.average)}, below this app's ${LOW_AVG_CN0} dB-Hz marker.`,
        evidence: [{ label: 'Average C/N0', value: formatCn0(s.cn0.average) }, { label: 'Strongest', value: formatCn0(s.cn0.strongest) }, { label: 'Weakest', value: formatCn0(s.cn0.weakest) }, { label: 'Satellites measured', value: String(s.measurable) }],
        limitations: [ENV, 'C/N0 is a different quantity from Wi-Fi signal strength (RSSI) and the two cannot be compared.', 'Low signal alone does not show a faulty antenna.'],
      });
    }
    if (s && s.inView >= 1 && s.inView <= 3 && ms >= WAIT_MS.used) {
      add({
        id: 'visibility-limited',
        severity: 'info',
        title: 'Only a few satellites are visible',
        explanation: 'A position fix generally needs signals from at least four satellites. Fewer than that are in view right now.',
        evidence: [{ label: 'In view', value: String(s.inView) }, { label: 'Used in fix', value: String(s.used) }],
        limitations: [ENV],
      });
    }
    if (s && s.used >= 4 && i.freshFix) {
      add({
        id: 'visibility-good',
        severity: 'info',
        title: 'Satellite visibility looks good',
        explanation: `${s.used} satellites are used and a new location was obtained${i.ttffMs !== null ? ` after ${formatDuration(i.ttffMs)}` : ''}.`,
        evidence: [{ label: 'In view', value: String(s.inView) }, { label: 'Used in fix', value: String(s.used) }, ...(s.cn0 ? [{ label: 'Average C/N0', value: formatCn0(s.cn0.average) }] : [])],
        limitations: ['This describes this moment and place only. It is not a navigation guarantee.'],
      });
    }
    if (i.freshFix && !validAccuracy(i.accuracyM)) {
      add({
        id: 'accuracy-unavailable',
        severity: 'info',
        title: 'The fix came without an accuracy value',
        explanation: 'Android obtained a location but did not say how accurate it is, so no accuracy is shown.',
        evidence: [{ label: 'Accuracy', value: 'Unavailable' }],
        limitations: ['Missing information is not a failure.'],
      });
    }
    if (i.freshFix && validAccuracy(i.accuracyM) && i.accuracyM > POOR_ACCURACY_M) {
      add({
        id: 'accuracy-poor',
        severity: i.accuracyM > 200 ? 'warning' : 'info',
        title: 'The estimated accuracy is poor',
        explanation: `Android estimates the position could be off by about ${formatAccuracy(i.accuracyM)}, above this app's ${POOR_ACCURACY_M} m marker.`,
        evidence: [{ label: 'Estimated accuracy', value: formatAccuracy(i.accuracyM) }, ...(s ? [{ label: 'Used in fix', value: String(s.used) }] : [])],
        limitations: [ENV, 'Accuracy is Android\'s estimate (a 68% confidence radius), not a guarantee and not the true error.'],
      });
    }
  }

  const usable = history.filter(h => h.at <= now && (h.inView !== null || h.accuracyM !== null));
  if (usable.length < 2) {
    add({
      id: 'history-insufficient',
      severity: 'info',
      title: 'Not enough history to compare yet',
      explanation: 'Fewer than two saved GPS results have readings, so the app cannot show how reception changes between places or times.',
      evidence: [{ label: 'Usable saved results', value: String(usable.length) }],
      records: Math.max(1, usable.length),
      window: usable.length ? { from: usable[usable.length - 1].at, to: usable[0].at } : null,
      limitations: ['Results are saved only when you tap Save result to history after a session.'],
    });
  } else {
    notes.push(`Compared against ${usable.length} saved results, the latest from ${formatDateTime(usable[0].at)}.`);
  }
  findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
  return { findings, notes };
}
