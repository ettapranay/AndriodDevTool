import React, { useMemo, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { FindingCard } from '../../components/FindingCard';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import {
  adapterReading,
  capacityBytes,
  enabledReading,
  formatSecs,
  hardwareReading,
  hceReading,
  ndefTypeLabel,
  NFC_CHECK_MARK,
  NFC_SCAN_MAX_MS,
  NFC_STATE_LABEL,
  NfcReading,
  RECORD_KIND_LABEL,
  readerModeReading,
  readerOptionReading,
  secureNfcReading,
  TagDetection,
  techLabel,
  techNote,
} from '../../core/nfc';
import { nfcCheckTally, NfcSnapshot } from '../../core/nfcHistory';
import { nfcInsights } from '../../core/nfcInsights';
import { formatDateTime } from '../../core/format';
import { NfcDeps, realNfcDeps, useNfcDiagnostics } from '../../hooks/useNfcDiagnostics';
import { useNfcStore } from '../../store/nfcStore';
import { useTheme } from '../../theme/ThemeProvider';
import { borderWidth, radius, spacing, typography } from '../../theme/tokens';
import { ToolFrame } from './ToolFrame';

type Props = { onClose: () => void; focused?: boolean; deps?: NfcDeps };

/** Every reading carries a word as well as a colour. */
const KIND_WORD: Record<NfcReading['kind'], string> = {
  available: 'Available',
  unavailable: 'Unavailable',
  unsupported: 'Unsupported',
  disabled: 'NFC disabled',
  notDetected: 'Not detected',
  restricted: 'Restricted',
  notMeasured: 'Not measured',
  error: 'Error',
};

/** NFC analyzer: hardware, adapter, state, capabilities and an optional foreground tag scan. Tag identifiers and content are never read. */
export function NfcAnalyzerTool({ onClose, focused = true, deps }: Props) {
  const t = useTheme();
  const d = deps ?? realNfcDeps;
  const snapshots = useNfcStore(s => s.snapshots);
  const clearHistory = useNfcStore(s => s.clearHistory);
  const n = useNfcDiagnostics(focused, d);
  const clockNow = d.now();
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);

  const { status, scan, scanning } = n;
  const latest = scan?.detections[0] ?? null;
  const insights = useMemo(
    () => nfcInsights({ status, ran: n.ran, scan: n.scanFacts, checks: n.checks }, snapshots, clockNow),
    [status, n.ran, n.scanFacts, n.checks, snapshots, clockNow],
  );
  const picked = snapshots.find(s => s.id === pickedId) ?? null;
  const row = (label: string, r: NfcReading) => <MetricRow key={label} label={label} value={`${KIND_WORD[r.kind]}: ${r.text}`} />;
  const unsupported = !!status && (!status.featureNfc || !status.adapterPresent);
  const disabled = !!status && !unsupported && status.state === 'off';

  const askScan = () =>
    Alert.alert(
      'Scan for an NFC tag?',
      `Hold an NFC tag, card or sticker flat against the back of the phone, near the top, and keep it still for a moment. The scan runs only while this screen is open, and stops after ${NFC_SCAN_MAX_MS / 1000} seconds, when you tap Stop, leave this screen or close the app. The app shows only the tag's technology names and NDEF type and size. It never reads the tag's identifier or content, never opens a link, and never writes to, formats or emulates anything. NFC needs no permission.`,
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Continue', onPress: () => { n.startScan().catch(() => {}); } },
      ],
    );
  const confirmClear = () =>
    Alert.alert('Clear NFC history?', 'This erases every saved NFC diagnostic on this phone. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => { clearHistory(); setPickedId(null); } },
    ]);

  return (
    <ToolFrame
      title="NFC analyzer"
      subtitle="Hardware, state and tag scan"
      howTo="This screen shows what Android reports about NFC. The tag scan is optional and starts only when you tap Start NFC scan. Nothing is switched on, written or emulated by this app, tag identifiers and content are never read, and nothing is saved unless you tap Save."
      onClose={onClose}>
      {/* A. overview */}
      <InfoCard title="NFC overview">
        {row('NFC hardware', hardwareReading(status))}
        {row('NFC adapter', adapterReading(status))}
        {row('NFC enabled', enabledReading(status))}
        <MetricRow label="NFC state" value={status ? NFC_STATE_LABEL[status.state] : n.statusRead ? 'Unavailable' : 'Reading...'} />
        <MetricRow label="Android version (API)" value={status ? String(status.sdk) : 'Unavailable'} />
        <MetricRow label="Chipset and NFC version" value="Unavailable. Android does not tell apps these." />
        <MetricRow label="Scan session" value={scanning ? 'Running' : scan ? 'Stopped' : 'Not started'} />
        <MetricRow label="Last diagnostic" value={snapshots[0] ? formatDateTime(snapshots[0].at) : 'None saved'} />
        {unsupported ? (
          <Text style={[typography.label, { color: t.warning, marginTop: spacing.sm }]}>! This phone does not report NFC hardware. That means NFC is unsupported here. It is not a setting you can switch on, and nothing is broken.</Text>
        ) : null}
        {disabled ? (
          <Text style={[typography.label, { color: t.warning, marginTop: spacing.sm }]}>! NFC is switched off. Switch it on in Android settings if you want it; this app never changes it.</Text>
        ) : null}
        <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
          {disabled ? <Button label="Open NFC settings" onPress={() => { n.openSettings().catch(() => {}); }} /> : null}
          <Button label="Refresh" variant="secondary" onPress={() => { n.refresh().catch(() => {}); }} />
        </View>
      </InfoCard>

      {/* B. capabilities */}
      <InfoCard title="NFC capabilities">
        {row('Reader mode', readerModeReading(status))}
        {row('Secure NFC', secureNfcReading(status))}
        {row('Reader option (Android 14+)', readerOptionReading(status))}
        {row('Host card emulation (declared)', hceReading(status))}
        <MetricRow label="Tag technologies" value={latest ? `${latest.techs.length} listed for the last tag, see Tag details` : 'Not measured. Android lists them only for a tag you scan.'} />
        <MetricRow label="NDEF support" value={latest ? (latest.ndef ? 'Present on the last tag' : 'Not present on the last tag') : 'Not measured. It is visible only on a detected tag.'} />
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          Having NFC hardware does not mean every kind of tag can be read. Android does not list which technologies the controller supports, so technologies are shown only for tags you actually scan, and reader mode is confirmed only when a scan starts.
        </Text>
      </InfoCard>

      {/* C. scan */}
      <InfoCard title="NFC tag scan">
        <Text style={[typography.label, { color: t.textMuted }]}>
          Optional. Hold a tag flat against the back of the phone, near the top. It does not start by itself, runs only in the foreground, and never connects to, writes to or emulates a tag.
        </Text>
        <MetricRow label="Scan" value={scanning ? 'Running' : scan ? 'Stopped' : 'Not started'} />
        <MetricRow label="Scan length" value={scan ? formatSecs(n.scanMs) : 'No scan'} />
        <MetricRow label="Tags reported" value={scan ? String(scan.detectionCount) : 'No scan'} />
        <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
          {scanning ? (
            <Button label="Stop NFC scan" variant="danger" onPress={() => n.stopScan()} />
          ) : (
            <Button label={n.starting ? 'Starting...' : scan ? 'Start a new NFC scan' : 'Start NFC scan'} onPress={askScan} disabled={n.starting || unsupported} />
          )}
          {!scanning && unsupported ? <Text style={[typography.label, { color: t.textMuted }]}>Unavailable: this phone reports no NFC hardware.</Text> : null}
        </View>
        {n.notice ? <Text style={[typography.label, { color: t.warning, marginTop: spacing.sm }]}>{n.notice}</Text> : null}
        {n.scanFacts.blockedBy === 'nfcDisabled' ? (
          <View style={{ marginTop: spacing.sm }}>
            <Button label="Open NFC settings" variant="secondary" onPress={() => { n.openSettings().catch(() => {}); }} />
          </View>
        ) : null}
        {scanning && scan && scan.detectionCount === 0 ? <Text style={[typography.body, { color: t.textMuted, marginTop: spacing.sm }]}>Scanning... hold a tag against the back of the phone. No tag detected yet.</Text> : null}
        {scan && !scanning && scan.detectionCount === 0 && !n.scanFacts.blockedBy ? (
          <Text style={[typography.body, { color: t.textMuted, marginTop: spacing.sm }]}>No tag was detected. That does not show a problem with NFC: the tag may be unsupported, too far or shielded, or held on the wrong spot.</Text>
        ) : null}
        {scan?.readError ? <Text style={[typography.label, { color: t.danger, marginTop: spacing.sm }]}>Error: a tag was reported but its details could not be read.</Text> : null}
      </InfoCard>

      {/* D. tag details */}
      <InfoCard title="Tag details">
        {!latest ? (
          <Text style={[typography.body, { color: t.textMuted }]}>{scan ? 'Not detected. No tag has been reported.' : 'Not measured. Scan a tag to see its details.'}</Text>
        ) : (
          <TagCard d={latest} total={scan?.detectionCount ?? 1} />
        )}
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          Held in memory only. The tag's identifier, serial number and content are never read, shown or saved, and no link on a tag is ever opened.
        </Text>
      </InfoCard>

      {/* diagnostics */}
      <InfoCard title="NFC diagnostics">
        <Text style={[typography.label, { color: t.textMuted }]}>
          Run diagnostic reads NFC state once and judges the eight checks. It scans nothing. The last three checks use the tag scan above, if you have used it.
        </Text>
        {n.checks.map(c => (
          <View key={c.id} style={[styles.card, { borderColor: t.border }]}>
            <Text style={[typography.heading, { color: c.result === 'passed' ? t.success : c.result === 'failed' ? t.danger : c.result === 'warning' ? t.warning : t.textMuted }]}>{`${NFC_CHECK_MARK[c.result]}: ${c.label}`}</Text>
            <Text style={[typography.label, { color: t.textMuted }]}>{c.detail}</Text>
          </View>
        ))}
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          Failed here only ever means "the phone reports it does not have this". NFC switched off, no tag nearby or a tag without NDEF is never called a hardware failure, and a phone without NFC is unsupported, not a failed scan.
        </Text>
        <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
          <Button label={n.ran ? 'Run diagnostic again' : 'Run diagnostic'} onPress={() => { n.runDiagnostic().catch(() => {}); }} />
          {n.ran ? <Button label="Save result to history" variant="secondary" onPress={() => setSaveMsg(({ added: 'Result saved.', unchanged: 'Nothing has changed since the last saved result, so nothing new was saved.', rejected: 'The result could not be saved.', noData: 'There is nothing to save yet.' } as const)[n.saveResult()])} /> : null}
        </View>
        {saveMsg ? <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>{saveMsg}</Text> : null}
      </InfoCard>

      {/* history */}
      <InfoCard title="NFC history">
        <Text style={[typography.label, { color: t.textMuted }]}>
          A saved result holds the NFC state, capability results and the result of each check. It holds no tag identifiers, no technology lists, no tag names and no content. It is saved only when you tap Save result to history, and a result identical to the newest one is not saved again.
        </Text>
        <Text style={[typography.heading, { color: t.text, marginTop: spacing.md }]}>{`Saved results (${snapshots.length} of 100)`}</Text>
        {snapshots.length === 0 ? <Text style={[typography.body, { color: t.textMuted }]}>No saved results yet.</Text> : snapshots.slice(0, 20).map(s => <SnapRow key={s.id} s={s} selected={picked?.id === s.id} onPress={() => setPickedId(s.id === pickedId ? null : s.id)} />)}
        {picked ? <SnapDetail s={picked} /> : null}
        <View style={{ marginTop: spacing.md }}>
          <Button label="Clear NFC history" variant="danger" onPress={confirmClear} disabled={snapshots.length === 0} />
        </View>
      </InfoCard>

      {/* insights */}
      <InfoCard title="Smart NFC insights">
        <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.sm }]}>Careful observations from real readings. Each one gives its basis, and none says NFC is faulty.</Text>
        <View style={styles.list}>
          {insights.findings.map(f => (
            <FindingCard key={f.id} f={f} />
          ))}
        </View>
        {insights.notes.map(x => (
          <Text key={x} style={[typography.body, { color: t.textMuted, marginTop: spacing.xs }]}>{x}</Text>
        ))}
      </InfoCard>
    </ToolFrame>
  );
}

/** Safe metadata for one detected tag: technology names, NDEF type and size, record kinds. Never an id or content. */
function TagCard({ d, total }: { d: TagDetection; total: number }) {
  const t = useTheme();
  const cap = capacityBytes(d);
  return (
    <View accessible accessibilityLabel="Detected NFC tag details">
      <MetricRow label="Tag status" value={`Detected (${total} ${total === 1 ? 'report' : 'reports'} this scan)`} />
      <MetricRow label="Technologies listed" value={String(d.techs.length)} />
      {d.techs.length === 0 ? <Text style={[typography.label, { color: t.textMuted }]}>Android listed no technologies for this tag.</Text> : null}
      {d.techs.map(x => (
        <View key={x} style={[styles.card, { borderColor: t.border }]}>
          <Text style={[typography.heading, { color: t.text }]}>{techLabel(x)}</Text>
          <Text style={[typography.label, { color: t.textMuted }]}>{techNote(x)}</Text>
        </View>
      ))}
      <MetricRow label="NDEF" value={d.ndef ? 'Available' : d.formatable ? 'Not present (NDEF-formattable, blank)' : 'Not present on this tag'} />
      {d.ndef ? (
        <>
          <MetricRow label="NDEF type" value={ndefTypeLabel(d.ndef.ndefType)} />
          <MetricRow label="Records" value={d.ndef.records ? String(d.ndef.records.length) : 'Unavailable'} />
          {d.ndef.records?.map((k, i) => (
            <Text key={i} style={[typography.label, { color: t.textMuted }]}>{`Record ${i + 1}: ${RECORD_KIND_LABEL[k]}`}</Text>
          ))}
          <MetricRow label="Space used" value={d.ndef.usedBytes === null ? 'Unavailable' : `${d.ndef.usedBytes} bytes`} />
          <MetricRow label="Write state reported by Android" value={d.ndef.writable === null ? 'Unavailable' : d.ndef.writable ? 'Writable (this app never writes)' : 'Read-only'} />
        </>
      ) : null}
      <MetricRow label="Capacity" value={cap === null ? 'Unavailable. Android does not expose it for this tag.' : `${cap} bytes`} />
      {d.isoDep ? <Text style={[typography.label, { color: t.warning, marginTop: spacing.xs }]}>! This tag uses ISO-DEP, which payment and credential cards use. The app does not open or talk to it.</Text> : null}
    </View>
  );
}

function SnapRow({ s, selected, onPress }: { s: NfcSnapshot; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  const tally = nfcCheckTally(s);
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`Saved NFC result ${formatDateTime(s.at)}`} onPress={onPress} style={[styles.card, { borderColor: selected ? t.primary : t.border }]}>
      <Text style={[typography.heading, { color: t.text }]}>{formatDateTime(s.at)}</Text>
      <Text style={[typography.body, { color: t.text }]}>{`NFC ${s.featureNfc === false ? 'unsupported' : NFC_STATE_LABEL[s.state].toLowerCase()}, ${tally.passed} of ${tally.tested} tested checks passed`}</Text>
    </Pressable>
  );
}

function SnapDetail({ s }: { s: NfcSnapshot }) {
  const t = useTheme();
  const yn = (v: boolean | null, a: string, b: string) => (v === null ? 'Unavailable' : v ? a : b);
  return (
    <View style={{ marginTop: spacing.md }}>
      <Text style={[typography.heading, { color: t.primary, marginBottom: spacing.xs }]}>Selected result</Text>
      <MetricRow label="Saved" value={formatDateTime(s.at)} />
      <MetricRow label="Android version (API)" value={s.sdk === null ? 'Unavailable' : String(s.sdk)} />
      <MetricRow label="NFC hardware" value={yn(s.featureNfc, 'Declared', 'Not declared')} />
      <MetricRow label="Adapter" value={yn(s.adapterPresent, 'Present', 'None')} />
      <MetricRow label="NFC state" value={NFC_STATE_LABEL[s.state]} />
      <MetricRow label="Secure NFC" value={yn(s.secureNfcSupported, 'Supported', 'Not supported')} />
      <MetricRow label="Reader option" value={yn(s.readerOptionSupported, 'Supported', 'Not supported')} />
      <MetricRow label="Host card emulation" value={yn(s.featureHce, 'Declared', 'Not declared')} />
      {Object.entries(s.checks).map(([id, r]) => (
        <MetricRow key={id} label={`Check: ${id}`} value={NFC_CHECK_MARK[r]} />
      ))}
    </View>
  );
}

/** Opens the analyzer full-screen over the tab bar (used by the Dashboard card). */
export function NfcAnalyzerModal({ visible, onClose, focused = true }: { visible: boolean; onClose: () => void; focused?: boolean }) {
  const t = useTheme();
  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={[styles.flex, { backgroundColor: t.background }]}>{visible ? <NfcAnalyzerTool onClose={onClose} focused={focused} /> : null}</View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { gap: spacing.md },
  card: { borderWidth: borderWidth.thin, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.sm },
});
