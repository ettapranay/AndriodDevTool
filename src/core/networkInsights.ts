import type { NetworkInfo } from '../native/networkInfo';
import { formatDateTime } from './format';
import type { FindingSeverity } from './health';
import {
  CONNECTION_TYPE_LABEL,
  describeConnection,
  Diagnostics,
  errorText,
  formatMs,
  reachability,
  SIGNAL_QUALITY_LABEL,
  SIGNAL_THRESHOLDS,
  wifiView,
} from './networkAnalyzer';
import type { NetworkSnapshot } from './networkHistory';

/**
 * Network insights: conservative, explainable observations from real readings and the tests the user ran.
 * They never claim that the router, the phone or the internet provider is faulty. One failed test is one failed test.
 */

export type NetworkFindingId =
  | 'network-unavailable'
  | 'local-only'
  | 'not-validated'
  | 'validation-unavailable'
  | 'signal-poor'
  | 'signal-weak'
  | 'signal-strong'
  | 'dns-failed'
  | 'latency-no-reply'
  | 'latency-very-high'
  | 'latency-high'
  | 'changed-during-test'
  | 'info-restricted'
  | 'history-insufficient';

export type NetworkFinding = {
  id: NetworkFindingId;
  severity: FindingSeverity;
  title: string;
  explanation: string;
  evidence: { label: string; value: string }[];
  records: number;
  window: { from: number; to: number } | null;
  limitations: string[];
};

export type NetworkInsights = { findings: NetworkFinding[]; notes: string[] };

/** Median round-trip times (ms) of the TCP latency probe. This app's own informational thresholds. */
export const HIGH_LATENCY_MS = 150;
export const VERY_HIGH_LATENCY_MS = 400;
/** Wi-Fi values that Android hid, when the phone is on Wi-Fi, count as "restricted". */
const rank: Record<FindingSeverity, number> = { serious: 0, warning: 1, info: 2 };
const ONE = 'This is one observation. Wi-Fi, routers, the internet provider and the test server can each cause it, and it may not repeat.';

export function networkInsights(
  info: NetworkInfo | null,
  diagnostics: Diagnostics | null,
  history: NetworkSnapshot[],
  now: number,
): NetworkInsights {
  const findings: NetworkFinding[] = [];
  const notes: string[] = [];
  const conn = describeConnection(info);
  const reach = reachability(info);
  const wifi = wifiView(info);
  const win = { from: now, to: now };

  const add = (f: Omit<NetworkFinding, 'records' | 'window'> & { records?: number; window?: NetworkFinding['window'] }) => {
    if (findings.some(x => x.id === f.id)) return;
    findings.push({ records: 1, window: win, ...f });
  };

  if (reach === 'unreadable') {
    notes.push('The network state could not be read just now, so nothing can be said about it.');
  } else if (reach === 'disconnected') {
    add({
      id: 'network-unavailable',
      severity: 'warning',
      title: 'The phone is not connected to a network',
      explanation: 'Android reports no active network, so apps cannot reach the internet or other devices.',
      evidence: [{ label: 'Connection', value: CONNECTION_TYPE_LABEL.none }, { label: 'Wi-Fi', value: info?.wifiEnabled ? 'On, not connected' : 'Off' }, { label: 'Airplane mode', value: info?.airplaneMode ? 'On' : 'Off' }],
      limitations: ['This only describes this phone\'s connection right now. It does not say whether the router or provider is working.'],
    });
  } else if (reach === 'localOnly') {
    add({
      id: 'local-only',
      severity: 'info',
      title: 'Connected to a network that does not offer internet',
      explanation: 'Android marks this network as having no internet capability, so it can reach local devices only.',
      evidence: [{ label: 'Connection', value: conn.label }, { label: 'Internet capability', value: 'No' }],
      limitations: ['Some networks (printers, hotspots without data) are meant to work this way.'],
    });
  } else if (reach === 'notValidated') {
    add({
      id: 'not-validated',
      severity: 'warning',
      title: 'Connected, but Android has not confirmed internet access',
      explanation: info?.captivePortal
        ? 'Android found a sign-in page on this network. Open the sign-in page (often shown in a notification) to get online.'
        : 'The network offers internet, but Android\'s own check has not succeeded (yet). It may be still checking, need a sign-in, or have no working internet behind it.',
      evidence: [{ label: 'Connection', value: conn.label }, { label: 'Android validation', value: 'Not confirmed' }, { label: 'Sign-in page detected', value: info?.captivePortal ? 'Yes' : 'No' }],
      limitations: ['This is Android\'s status, not this app\'s own test. It does not say whose side the problem is on.'],
    });
  } else if (reach === 'unknown') {
    add({
      id: 'validation-unavailable',
      severity: 'info',
      title: 'Android did not report whether the internet works',
      explanation: 'This phone did not provide the network validation status, so the app cannot say whether the internet is confirmed. Connected does not mean online.',
      evidence: [{ label: 'Connection', value: conn.label }],
      limitations: ['Run the connectivity tests to measure it yourself.'],
    });
  }

  // ---- Wi-Fi signal ----
  if (wifi && wifi.connected) {
    if (wifi.quality) {
      const ev = [
        { label: 'Signal strength', value: `${wifi.rssiDbm} dBm` },
        { label: 'Quality (this app)', value: SIGNAL_QUALITY_LABEL[wifi.quality] },
        ...(wifi.band ? [{ label: 'Band', value: wifi.band }] : []),
      ];
      const lim = ['Signal strength moves with distance, walls and your hand position. A single reading is a snapshot.', `The bands are this app's own: Excellent ${SIGNAL_THRESHOLDS.excellent} dBm or stronger, Good ${SIGNAL_THRESHOLDS.good}, Fair ${SIGNAL_THRESHOLDS.fair}, Weak ${SIGNAL_THRESHOLDS.weak}.`];
      if (wifi.quality === 'poor') {
        add({ id: 'signal-poor', severity: 'warning', title: 'The Wi-Fi signal appears poor', explanation: 'The signal is weaker than -80 dBm, where connections are often slow or drop out. Moving closer to the router can show whether distance is the cause.', evidence: ev, limitations: lim });
      } else if (wifi.quality === 'weak') {
        add({ id: 'signal-weak', severity: 'info', title: 'The Wi-Fi signal appears weak', explanation: 'The signal is between -70 and -80 dBm. Basic use usually works, but speed may suffer.', evidence: ev, limitations: lim });
      } else if (wifi.quality === 'excellent' || wifi.quality === 'good') {
        add({ id: 'signal-strong', severity: 'info', title: 'The Wi-Fi signal appears strong', explanation: `The signal is ${wifi.quality === 'excellent' ? 'at or stronger than -50' : 'between -50 and -60'} dBm.`, evidence: ev, limitations: lim });
      }
    } else {
      add({
        id: 'info-restricted',
        severity: 'info',
        title: 'Some Wi-Fi information is restricted',
        explanation: 'The phone is on Wi-Fi, but Android did not report a usable signal strength to apps, so no signal quality is given.',
        evidence: [{ label: 'Signal strength', value: 'Unavailable' }],
        limitations: ['Missing information is not a failure. Some phones and Android versions withhold it.'],
      });
    }
  }

  // ---- results of the tests the user ran ----
  if (diagnostics && !diagnostics.cancelled) {
    const when = { from: diagnostics.at, to: diagnostics.at };
    const d = diagnostics.dns;
    if (d && !d.ok) {
      add({
        id: 'dns-failed',
        severity: 'warning',
        title: 'The DNS test failed',
        explanation: `Looking up "${d.host}" did not succeed (${errorText(d.error) || 'no reason given'}). DNS turns names into addresses, so websites by name may not open while this persists.`,
        evidence: [{ label: 'Name tested', value: d.host }, { label: 'Result', value: 'Failed' }, { label: 'Reason', value: errorText(d.error) }, { label: 'Time of test', value: formatDateTime(diagnostics.at) }],
        window: when,
        limitations: [ONE, 'It does not show that the internet provider or the router is at fault.'],
      });
    }
    const l = diagnostics.latency;
    if (l) {
      if (l.sent > 0 && l.received === 0) {
        add({
          id: 'latency-no-reply',
          severity: 'warning',
          title: 'The latency test got no replies',
          explanation: `None of the ${l.sent} connection attempts to ${l.endpoint} succeeded.`,
          evidence: [{ label: 'Endpoint', value: l.endpoint }, { label: 'Attempts', value: String(l.sent) }, { label: 'Replies', value: '0' }],
          window: when,
          limitations: [ONE, 'A firewall or a blocked address on this network can also stop it, with the internet itself working.'],
        });
      } else if (l.medianMs !== null) {
        const ev = [{ label: 'Endpoint', value: l.endpoint }, { label: 'Median', value: formatMs(l.medianMs) }, { label: 'Fastest / slowest', value: `${formatMs(l.minMs)} / ${formatMs(l.maxMs)}` }, { label: 'Replies', value: `${l.received} of ${l.sent}` }];
        const lim = [ONE, 'Time to open a connection is not the same as the speed of downloads.'];
        if (l.medianMs >= VERY_HIGH_LATENCY_MS) add({ id: 'latency-very-high', severity: 'warning', title: 'The measured latency was very high', explanation: `The median connection time was ${formatMs(l.medianMs)}, above this app's ${VERY_HIGH_LATENCY_MS} ms limit.`, evidence: ev, window: when, limitations: lim });
        else if (l.medianMs >= HIGH_LATENCY_MS) add({ id: 'latency-high', severity: 'info', title: 'The measured latency was high', explanation: `The median connection time was ${formatMs(l.medianMs)}, above this app's ${HIGH_LATENCY_MS} ms limit.`, evidence: ev, window: when, limitations: lim });
      }
    }
  }
  if (diagnostics?.changedDuringRun) {
    add({
      id: 'changed-during-test',
      severity: 'info',
      title: 'The connection changed while the tests ran',
      explanation: 'The active network changed during the run (for example Wi-Fi to mobile data), so the results may mix two networks. Run them again on a steady connection.',
      evidence: [{ label: 'Tests run at', value: formatDateTime(diagnostics.at) }],
      window: { from: diagnostics.at, to: diagnostics.at },
      limitations: ['Results from this run are not compared with history.'],
    });
  }

  // ---- history ----
  const usable = history.filter(s => s.at <= now && !s.changedDuringRun && (s.rssiDbm !== null || s.latency?.medianMs != null));
  if (usable.length < 2) {
    add({
      id: 'history-insufficient',
      severity: 'info',
      title: 'Not enough history to compare yet',
      explanation: 'Fewer than two saved snapshots have signal or latency readings, so the app cannot say whether the connection changes over time.',
      evidence: [{ label: 'Usable snapshots', value: String(usable.length) }],
      records: Math.max(1, usable.length),
      window: null,
      limitations: ['Snapshots are saved when you tap Save snapshot or run a test while the Network analyzer is open.'],
    });
  }

  findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
  return { findings, notes };
}
