import React, { useMemo, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { FindingCard } from '../../components/FindingCard';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import { chartDomain, TrendChart } from '../../components/TrendChart';
import { formatDateTime } from '../../core/format';
import { wifiStandardLabel } from '../../core/network';
import {
  ADDRESS_KIND_LABEL,
  addressView,
  describeConnection,
  errorText,
  formatMB,
  formatMbps,
  formatMs,
  reachability,
  REACHABILITY_LABEL,
  securityLabel,
  SIGNAL_QUALITY_LABEL,
  SPEED_TEST_MAX_BYTES,
  TEST_ENDPOINTS as E,
  SpeedDirection,
  wifiView,
} from '../../core/networkAnalyzer';
import { NETWORK_LINE_JOIN_MAX_GAP_MS, networkPoints, NetworkMetric, NetworkSnapshot } from '../../core/networkHistory';
import { networkInsights } from '../../core/networkInsights';
import { NetworkTestDeps, realNetworkDeps, useNetworkAnalyzer } from '../../hooks/useNetworkAnalyzer';
import { useNetworkStore } from '../../store/networkStore';
import { useTheme } from '../../theme/ThemeProvider';
import { borderWidth, radius, spacing, typography } from '../../theme/tokens';
import { ToolFrame } from './ToolFrame';

type Props = { onClose: () => void; focused?: boolean; deps?: NetworkTestDeps };

const SHOWN = 20;
const yesNo = (v: boolean | undefined) => (v === undefined ? 'Not reported' : v ? 'Yes' : 'No');

/** Network analyzer: what the phone is connected to, Wi-Fi link details, addresses, and tests that run only when you start them. */
export function NetworkAnalyzerTool({ onClose, focused = true, deps }: Props) {
  const t = useTheme();
  const d = deps ?? realNetworkDeps;
  const snapshots = useNetworkStore(s => s.snapshots);
  const clearHistory = useNetworkStore(s => s.clearHistory);
  const { info, readAt, error, running, diagnostics, speed, notice, runDiagnostics, runSpeedTest, cancel, saveSnapshot } = useNetworkAnalyzer(focused, d);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  const conn = describeConnection(info);
  const reach = reachability(info);
  const wifi = wifiView(info);
  const addr = addressView(info);
  const now = readAt ?? d.now();
  const insights = useMemo(() => networkInsights(info, diagnostics, snapshots, now), [info, diagnostics, snapshots, now]);
  const picked = snapshots.find(s => s.id === pickedId) ?? null;
  const reachColor = reach === 'internet' ? t.success : reach === 'notValidated' || reach === 'disconnected' ? t.warning : t.textMuted;
  const reachMark = reach === 'internet' ? '✓' : reach === 'notValidated' || reach === 'disconnected' ? '!' : 'i';
  const busy = running !== null;

  const confirmDiagnostics = () =>
    Alert.alert(
      'Run the connectivity tests?',
      `This contacts the network. It will:\n\n- look up the name ${E.dnsHost} through your network's DNS server (the DNS server sees that name);\n- ask your router (gateway) if it answers;\n- open ${E.latencyCount} short connections to ${E.latencyIp} (Cloudflare) and time them, sending no data.\n\nIt uses almost no data (well under 10 kB), and nothing about you or your browsing is sent.`,
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Run', onPress: () => { runDiagnostics().catch(() => {}); } }],
    );
  const confirmSpeed = () =>
    Alert.alert(
      'Run the speed test?',
      `This downloads up to ${formatMB(E.downloadBytes)} from and uploads up to ${formatMB(E.uploadBytes)} to Cloudflare's public speed-test service (speed.cloudflare.com), at most ${formatMB(SPEED_TEST_MAX_BYTES)} in total. Only meaningless data is moved; nothing about you is sent.${info?.metered ? '\n\nYou are on a metered connection, so this may use your data allowance.' : ''}\n\nYou can cancel at any time.`,
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Run', onPress: () => { runSpeedTest().catch(() => {}); } }],
    );
  const confirmClear = () =>
    Alert.alert('Clear network history?', 'This erases every saved network snapshot on this phone. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => { clearHistory(); setPickedId(null); } },
    ]);

  return (
    <ToolFrame
      title="Network analyzer"
      subtitle="What is your phone connected to?"
      howTo="Shows your connection, Wi-Fi link and network addresses from what Android reports. The tests below contact the internet only when you tap and confirm them, and they never run by themselves."
      onClose={onClose}>
      {/* 1. overview */}
      <InfoCard title="Network overview">
        {!info ? (
          <Text style={[typography.body, { color: t.textMuted }]}>{error ? `The network could not be read: ${error}` : 'Reading the network...'}</Text>
        ) : (
          <>
            <Text style={[typography.title, { color: t.text }]}>{conn.label}</Text>
            <View style={[styles.badge, { borderColor: reachColor }]} accessibilityLabel={REACHABILITY_LABEL[reach]}>
              <Text style={[typography.label, { color: reachColor }]}>{`${reachMark} ${REACHABILITY_LABEL[reach]}`}</Text>
            </View>
            <MetricRow label="Link status" value={info.connected ? 'Connected' : 'Not connected'} />
            <MetricRow label="Connection type" value={conn.label} />
            <MetricRow label="Transports" value={conn.transports.length ? conn.transports.join(' + ') : 'None'} />
            <MetricRow label="Offers internet" value={info.connected ? yesNo(info.hasInternet) : 'Unavailable'} />
            <MetricRow label="Android confirmed internet" value={info.connected ? yesNo(info.validated) : 'Unavailable'} />
            <MetricRow label="Metered" value={info.connected ? yesNo(info.metered) : 'Unavailable'} />
            {info.captivePortal ? <Text style={[typography.label, { color: t.warning }]}>! Android found a sign-in page on this network.</Text> : null}
            <MetricRow label="Read at" value={readAt ? formatDateTime(readAt) : 'Unavailable'} />
            <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
              "Connected" does not mean the internet works. The confirmation above is Android's own check, not a test by this app.
            </Text>
          </>
        )}
      </InfoCard>

      {/* 2. wi-fi */}
      <InfoCard title="Wi-Fi diagnostics">
        {!wifi ? (
          <Text style={[typography.body, { color: t.textMuted }]}>Unavailable until the network is read.</Text>
        ) : (
          <>
            <MetricRow label="Wi-Fi" value={wifi.enabled ? (wifi.connected ? 'On, connected' : 'On, not connected') : 'Off'} />
            <MetricRow label="Signal strength" value={wifi.rssiDbm !== null ? `${wifi.rssiDbm} dBm` : 'Unavailable'} />
            <MetricRow label="Signal quality" value={wifi.quality ? `${SIGNAL_QUALITY_LABEL[wifi.quality]} (${wifi.percent}%)` : 'Unavailable'} />
            <MetricRow label="Link speed" value={wifi.linkSpeedMbps !== null ? `${wifi.linkSpeedMbps} Mbps` : 'Unavailable'} />
            <MetricRow label="Receive link speed" value={wifi.rxSpeedMbps !== null ? `${wifi.rxSpeedMbps} Mbps` : 'Unavailable'} />
            <MetricRow label="Transmit link speed" value={wifi.txSpeedMbps !== null ? `${wifi.txSpeedMbps} Mbps` : 'Unavailable'} />
            <MetricRow label="Frequency" value={wifi.frequencyMhz !== null ? `${wifi.frequencyMhz} MHz` : 'Unavailable'} />
            <MetricRow label="Band" value={wifi.band ?? 'Unavailable'} />
            <MetricRow label="Channel" value={wifi.channel !== null ? String(wifi.channel) : 'Unavailable'} />
            <MetricRow label="Security" value={securityLabel(wifi.security) ?? 'Unavailable'} />
            <MetricRow label="Wi-Fi standard" value={wifiStandardLabel(wifi.standard) ?? 'Unavailable'} />
            <MetricRow label="Network name (SSID)" value="Hidden by Android" />
            {wifi.reasons.map(r => (
              <Text key={r} style={[typography.label, { color: t.textMuted }]}>{r}</Text>
            ))}
            <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
              Android hides the network name and router address from apps unless location permission is given and Location is on, so this screen does not ask for it. The Network tab can show them if you choose. No password or key is ever read. Link speed is the Wi-Fi radio rate, not your internet speed.
            </Text>
          </>
        )}
      </InfoCard>

      {/* 3. addresses */}
      <InfoCard title="IP and DNS information">
        {!addr ? (
          <Text style={[typography.body, { color: t.textMuted }]}>Unavailable. The phone is not connected to a network.</Text>
        ) : (
          <>
            <MetricRow label="Network interface" value={addr.interfaceName ?? 'Unavailable'} />
            <MetricRow label="IPv4 address" value={addr.ipv4.length ? addr.ipv4.map(a => a.address).join(', ') : 'Unavailable'} />
            {addr.ipv4.map(a => (
              <Text key={a.address} style={[typography.label, { color: t.textMuted }]}>{`${a.address} is ${ADDRESS_KIND_LABEL[a.kind]}.`}</Text>
            ))}
            <MetricRow label="Subnet prefix" value={addr.ipv4Prefix !== null ? `/${addr.ipv4Prefix}` : 'Unavailable'} />
            <MetricRow label="IPv6 addresses" value={addr.ipv6.length ? String(addr.ipv6.length) : 'Unavailable'} />
            {addr.ipv6.map(a => (
              <Text key={a.address} style={[typography.label, { color: t.textMuted }]}>{`${a.address} (${ADDRESS_KIND_LABEL[a.kind]})`}</Text>
            ))}
            <MetricRow label="Gateway (IPv4)" value={addr.gatewayV4 ?? 'Unavailable'} />
            <MetricRow label="Gateway (IPv6)" value={addr.gatewayV6 ?? 'Unavailable'} />
            <MetricRow label="DNS servers" value={addr.dns.length ? addr.dns.map(a => a.address).join(', ') : 'Unavailable'} />
            <MetricRow label="Private DNS" value={addr.privateDns ?? 'Off'} />
            <MetricRow label="Proxy" value={addr.hasProxy ? 'In use' : 'None'} />
            {addr.reasons.map(r => (
              <Text key={r} style={[typography.label, { color: t.textMuted }]}>{r}</Text>
            ))}
            <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
              Only the active network's own settings are listed. Addresses are classified by range only; this does not say whether they can be reached from the internet. No hardware (MAC) address is read or shown.
            </Text>
          </>
        )}
      </InfoCard>

      {/* 4. connectivity tests */}
      <InfoCard title="Connectivity tests">
        <Text style={[typography.body, { color: t.text }]}>
          {`Runs only when you tap. It looks up ${E.dnsHost}, asks your router if it answers, and times ${E.latencyCount} short connections to ${E.latencyIp} (Cloudflare). It uses almost no data.`}
        </Text>
        <View style={{ marginTop: spacing.md }}>
          <Button label={running?.kind === 'diagnostics' ? 'Running...' : 'Run connectivity tests'} onPress={confirmDiagnostics} disabled={busy || !info?.connected} />
        </View>
        {running?.kind === 'diagnostics' ? (
          <View style={{ marginTop: spacing.sm }}>
            <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.xs }]}>{running.step}</Text>
            <Button label="Cancel" variant="secondary" onPress={cancel} />
          </View>
        ) : null}
        {notice ? <Text style={[typography.label, { color: t.warning, marginTop: spacing.sm }]}>{notice}</Text> : null}
        {diagnostics ? (
          <View style={{ marginTop: spacing.md }}>
            <Text style={[typography.heading, { color: t.text }]}>{`Results, ${formatDateTime(diagnostics.at)}${diagnostics.cancelled ? ' (cancelled)' : ''}`}</Text>
            <MetricRow label="Android's own status" value={REACHABILITY_LABEL[diagnostics.reachability]} />
            <MetricRow label="DNS lookup" value={diagnostics.dns ? (diagnostics.dns.ok ? `Worked, ${formatMs(diagnostics.dns.durationMs)}` : `Failed: ${errorText(diagnostics.dns.error)}`) : 'Not run'} />
            <MetricRow
              label="Gateway"
              value={diagnostics.gateway ? (diagnostics.gateway.answered === null ? `Could not test: ${errorText(diagnostics.gateway.error)}` : diagnostics.gateway.answered ? `Answered, ${formatMs(diagnostics.gateway.durationMs)}` : 'No answer') : 'Not run (no gateway known)'}
            />
            {diagnostics.gateway?.answered === false ? (
              <Text style={[typography.label, { color: t.textMuted }]}>Many routers do not answer this kind of probe, so "no answer" does not mean a problem.</Text>
            ) : null}
            <MetricRow
              label={`Latency to ${E.latencyIp}`}
              value={diagnostics.latency ? (diagnostics.latency.error ? `Could not test: ${errorText(diagnostics.latency.error)}` : diagnostics.latency.received ? `${formatMs(diagnostics.latency.medianMs)} median` : 'No replies') : 'Not run'}
            />
            {diagnostics.latency && !diagnostics.latency.error ? (
              <MetricRow label="Replies / fastest / slowest" value={`${diagnostics.latency.received} of ${diagnostics.latency.sent} / ${formatMs(diagnostics.latency.minMs)} / ${formatMs(diagnostics.latency.maxMs)}`} />
            ) : null}
            {diagnostics.changedDuringRun ? <Text style={[typography.label, { color: t.warning }]}>! The connection changed while the tests ran, so treat these results with care.</Text> : null}
            <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.xs }]}>
              Latency here is the time to open a connection, measured by this app. It is separate from Android's own internet check shown above.
            </Text>
          </View>
        ) : null}
      </InfoCard>

      {/* 5. speed test */}
      <InfoCard title="Speed test">
        <Text style={[typography.body, { color: t.text }]}>
          {`Moves real data through Cloudflare's public speed-test service (speed.cloudflare.com): up to ${formatMB(E.downloadBytes)} down and ${formatMB(E.uploadBytes)} up, ${formatMB(SPEED_TEST_MAX_BYTES)} at most. It runs only when you tap, and you can cancel. Nothing about you is sent.`}
        </Text>
        <View style={{ marginTop: spacing.md }}>
          <Button label={running?.kind === 'speed' ? 'Running...' : 'Run speed test'} onPress={confirmSpeed} disabled={busy || !info?.connected} />
        </View>
        {running?.kind === 'speed' ? (
          <View style={{ marginTop: spacing.sm }}>
            <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.xs }]}>{running.step}</Text>
            <Button label="Cancel" variant="secondary" onPress={cancel} />
          </View>
        ) : null}
        {speed ? (
          <View style={{ marginTop: spacing.md }}>
            <Text style={[typography.heading, { color: t.text }]}>{`Results, ${formatDateTime(speed.at)}${speed.cancelled ? ' (cancelled)' : ''}`}</Text>
            <MetricRow label="Endpoint" value={speed.endpoint} />
            <SpeedRows label="Download" r={speed.download} />
            <SpeedRows label="Upload" r={speed.upload} />
            <MetricRow label="Data moved" value={formatMB((speed.download?.bytes ?? 0) + (speed.upload?.bytes ?? 0))} />
            {speed.changedDuringRun ? <Text style={[typography.label, { color: t.warning }]}>! The connection changed during the test.</Text> : null}
            <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.xs }]}>
              A short test to one server, so it shows what this connection could do right then, not a guaranteed speed. A result is shown only when enough data moved for it to mean something.
            </Text>
          </View>
        ) : null}
      </InfoCard>

      {/* 6. history */}
      <InfoCard title="Network history">
        <Button
          label="Save snapshot"
          variant="secondary"
          onPress={() => setSaveMsg(({ added: 'Snapshot saved.', rejected: 'A snapshot was saved a moment ago, so nothing new was saved.', noData: 'The network has not been read yet.' } as const)[saveSnapshot()])}
          disabled={!info}
        />
        {saveMsg ? <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>{saveMsg}</Text> : null}
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          A snapshot holds the connection type, internet status, Wi-Fi signal and speed, and any test results. It holds no network name, address or browsing. A finished test is saved automatically; nothing is recorded by itself.
        </Text>
        <Text style={[typography.heading, { color: t.text, marginTop: spacing.md }]}>{`Saved snapshots (${snapshots.length} of 100)`}</Text>
        {snapshots.length === 0 ? (
          <Text style={[typography.body, { color: t.textMuted }]}>No snapshots yet.</Text>
        ) : (
          (showAll ? snapshots : snapshots.slice(0, SHOWN)).map(s => <SnapshotRow key={s.id} s={s} selected={picked?.id === s.id} onPress={() => setPickedId(s.id === pickedId ? null : s.id)} />)
        )}
        {snapshots.length > SHOWN ? (
          <View style={{ marginTop: spacing.sm }}>
            <Button label={showAll ? 'Show fewer' : `Show all ${snapshots.length}`} variant="secondary" onPress={() => setShowAll(v => !v)} />
          </View>
        ) : null}
        {picked ? <SnapshotDetail s={picked} /> : null}
        <View style={{ marginTop: spacing.md }}>
          <Button label="Clear network history" variant="danger" onPress={confirmClear} disabled={snapshots.length === 0} />
        </View>
      </InfoCard>

      <ChartCard title="Wi-Fi signal strength (dBm)" metric="rssiDbm" snapshots={snapshots} now={now} unit="dBm" />
      <ChartCard title="Wi-Fi link speed (Mbps)" metric="linkSpeedMbps" snapshots={snapshots} now={now} unit="Mbps" />
      <ChartCard title="Latency, median (ms)" metric="latencyMs" snapshots={snapshots} now={now} unit="ms" />

      {/* 7. insights */}
      <InfoCard title="Smart network insights">
        <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.sm }]}>
          Careful observations from real readings and the tests you ran. They never say your router, phone or internet provider is faulty.
        </Text>
        {insights.findings.length ? (
          <View style={styles.list}>
            {insights.findings.map(f => (
              <FindingCard key={f.id} f={f} />
            ))}
          </View>
        ) : null}
        {insights.notes.map(n => (
          <Text key={n} style={[typography.body, { color: t.textMuted, marginTop: spacing.xs }]}>{n}</Text>
        ))}
        {!insights.findings.length && !insights.notes.length ? <Text style={[typography.body, { color: t.textMuted }]}>Nothing worth flagging.</Text> : null}
      </InfoCard>
    </ToolFrame>
  );
}

function SpeedRows({ label, r }: { label: string; r: SpeedDirection | null }) {
  if (!r) return <MetricRow label={label} value="Not run" />;
  if (r.error && r.error !== 'cancelled' && r.error !== 'incomplete') return <MetricRow label={label} value={`Failed: ${errorText(r.error)}`} />;
  const tail = r.error === 'cancelled' ? ' (cancelled)' : r.error === 'incomplete' ? ' (stopped early)' : '';
  return <MetricRow label={label} value={`${r.mbps !== null ? formatMbps(r.mbps) : 'Not enough data for a speed'}, ${formatMB(r.bytes)} in ${(r.ms / 1000).toFixed(1)} s${tail}`} />;
}

function ChartCard({ title, metric, snapshots, now, unit }: { title: string; metric: NetworkMetric; snapshots: NetworkSnapshot[]; now: number; unit: string }) {
  const t = useTheme();
  const points = useMemo(() => networkPoints(snapshots, metric, now), [snapshots, metric, now]);
  const last = points[points.length - 1];
  return (
    <InfoCard title={title}>
      {points.length === 0 ? (
        <Text style={[typography.body, { color: t.textMuted }]}>
          {metric === 'latencyMs' ? 'No saved latency measurement yet. Run the connectivity tests to add one.' : 'No saved reading yet. Save a snapshot while on Wi-Fi.'}
        </Text>
      ) : (
        <>
          <Text style={[typography.title, { color: t.text }]}>{`${Math.round(last.value * 10) / 10} ${unit}`}</Text>
          <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.sm }]}>{`latest, ${formatDateTime(last.at)}`}</Text>
          <TrendChart
            points={points}
            domain={chartDomain(points.map(p => p.value), undefined, metric === 'rssiDbm' ? 10 : 1)}
            maxGapMs={NETWORK_LINE_JOIN_MAX_GAP_MS}
            accessibilityLabel={`${title} chart. ${points.length} reading${points.length === 1 ? '' : 's'}, latest ${Math.round(last.value * 10) / 10} ${unit}.`}
          />
          {points.length >= 2 ? (
            <View style={styles.axis}>
              <Text style={[typography.label, { color: t.textMuted }]}>{formatDateTime(points[0].at)}</Text>
              <Text style={[typography.label, { color: t.textMuted }]}>{formatDateTime(last.at)}</Text>
            </View>
          ) : (
            <Text style={[typography.body, { color: t.textMuted }]}>One reading is a single dot. Save another later to see a line.</Text>
          )}
          <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
            Each dot is a real saved reading at its real time. Snapshots without this value are left out, and no line crosses a gap of more than 7 days.
          </Text>
        </>
      )}
    </InfoCard>
  );
}

const SOURCE_TEXT = { manual: 'Saved by you', diagnostics: 'Connectivity tests', speed: 'Speed test' } as const;

function SnapshotRow({ s, selected, onPress }: { s: NetworkSnapshot; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`Snapshot ${formatDateTime(s.at)}`} onPress={onPress} style={[styles.snap, { borderColor: selected ? t.primary : t.border }]}>
      <Text style={[typography.heading, { color: t.text }]}>{formatDateTime(s.at)}</Text>
      <Text style={[typography.body, { color: t.text }]}>{`${s.connection === 'none' ? 'Not connected' : s.connection === 'wifi' ? 'Wi-Fi' : s.connection === 'cellular' ? 'Mobile data' : s.connection}${s.rssiDbm !== null ? `, ${s.rssiDbm} dBm` : ''}${s.latency?.medianMs != null ? `, ${formatMs(s.latency.medianMs)}` : ''}`}</Text>
      <Text style={[typography.label, { color: t.textMuted }]}>{SOURCE_TEXT[s.source]}</Text>
    </Pressable>
  );
}

function SnapshotDetail({ s }: { s: NetworkSnapshot }) {
  const t = useTheme();
  return (
    <View style={{ marginTop: spacing.md }}>
      <Text style={[typography.heading, { color: t.primary, marginBottom: spacing.xs }]}>Selected snapshot</Text>
      <MetricRow label="Saved" value={formatDateTime(s.at)} />
      <MetricRow label="Connection" value={s.connection} />
      <MetricRow label="Internet" value={REACHABILITY_LABEL[s.reachability]} />
      <MetricRow label="Signal" value={s.rssiDbm !== null ? `${s.rssiDbm} dBm` : 'Unavailable'} />
      <MetricRow label="Link speed" value={s.linkSpeedMbps !== null ? `${s.linkSpeedMbps} Mbps` : 'Unavailable'} />
      <MetricRow label="Frequency" value={s.frequencyMhz !== null ? `${s.frequencyMhz} MHz` : 'Unavailable'} />
      <MetricRow label="Latency" value={s.latency ? (s.latency.medianMs !== null ? `${formatMs(s.latency.medianMs)} median, ${s.latency.lost} of ${s.latency.sent} lost` : `No replies (${s.latency.sent} tried)`) : 'Not measured'} />
      <MetricRow label="DNS test" value={s.dns ? (s.dns.ok ? `Worked, ${formatMs(s.dns.durationMs)}` : 'Failed') : 'Not run'} />
      <MetricRow label="Gateway" value={s.gateway ? (s.gateway.answered === null ? 'Could not test' : s.gateway.answered ? 'Answered' : 'No answer') : 'Not run'} />
      <MetricRow label="Speed test" value={s.speed ? `${formatMbps(s.speed.downloadMbps)} down, ${formatMbps(s.speed.uploadMbps)} up` : 'Not run'} />
      {s.changedDuringRun ? <Text style={[typography.label, { color: t.warning }]}>The connection changed during this run.</Text> : null}
      {s.reasons.map(r => (
        <Text key={r} style={[typography.label, { color: t.textMuted }]}>{r}</Text>
      ))}
    </View>
  );
}

/** Opens the analyzer full-screen over the tab bar (used by the Dashboard card). */
export function NetworkAnalyzerModal({ visible, onClose, focused = true }: { visible: boolean; onClose: () => void; focused?: boolean }) {
  const t = useTheme();
  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={[styles.flex, { backgroundColor: t.background }]}>{visible ? <NetworkAnalyzerTool onClose={onClose} focused={focused} /> : null}</View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  badge: { borderWidth: borderWidth.thin, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, alignSelf: 'flex-start', marginVertical: spacing.sm },
  list: { gap: spacing.md },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
  snap: { borderWidth: borderWidth.thin, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.sm },
});
