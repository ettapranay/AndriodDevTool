import React, { useMemo, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { FindingCard } from '../../components/FindingCard';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import {
  bleReading,
  bondLabel,
  CAPABILITY_IDS,
  CAPABILITY_LABEL,
  capabilityReading,
  CHECK_MARK,
  classicReading,
  connectionLabel,
  deviceTypeLabel,
  formatSeconds,
  majorClassLabel,
  permissionText,
  Reading,
  RSSI_BANDS,
  rssiBand,
  SCAN_MAX_MS,
  scanErrorText,
  sortedDevices,
  STATE_LABEL,
  stateReading,
} from '../../core/bluetooth';
import { BluetoothSnapshot, checkTally } from '../../core/bluetoothHistory';
import { bluetoothInsights } from '../../core/bluetoothInsights';
import { formatDateTime } from '../../core/format';
import { BluetoothDeps, realBluetoothDeps, useBluetoothDiagnostics } from '../../hooks/useBluetoothDiagnostics';
import { useBluetoothStore } from '../../store/bluetoothStore';
import { useTheme } from '../../theme/ThemeProvider';
import { borderWidth, radius, spacing, typography } from '../../theme/tokens';
import { ToolFrame } from './ToolFrame';

type Props = { onClose: () => void; focused?: boolean; deps?: BluetoothDeps };

/** Every reading carries a word as well as a colour: Available, Unavailable, Unsupported, Permission required, Off, Not measured, Error. */
const KIND_WORD: Record<Reading['kind'], string> = {
  available: 'Available',
  unavailable: 'Unavailable',
  unsupported: 'Unsupported',
  permissionRequired: 'Permission required',
  disabled: 'Bluetooth off',
  notMeasured: 'Not measured',
  error: 'Error',
};

/** Bluetooth analyzer: hardware, adapter, capabilities, paired devices, checks and an optional BLE scan. */
export function BluetoothAnalyzerTool({ onClose, focused = true, deps }: Props) {
  const t = useTheme();
  const d = deps ?? realBluetoothDeps;
  const snapshots = useBluetoothStore(s => s.snapshots);
  const clearHistory = useBluetoothStore(s => s.clearHistory);
  const b = useBluetoothDiagnostics(focused, d);
  const clockNow = d.now();
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);

  const { status, scan, scanning, bonded } = b;
  const runtime = status?.runtimePermissions ?? true;
  const insights = useMemo(
    () => bluetoothInsights({ status, ran: b.ran, connect: b.connect, scanPerm: b.scanPerm, bonded, scan: b.scanFacts, checks: b.checks }, snapshots, clockNow),
    [status, b.ran, b.connect, b.scanPerm, bonded, b.scanFacts, b.checks, snapshots, clockNow],
  );
  const picked = snapshots.find(s => s.id === pickedId) ?? null;
  const devices = scan ? sortedDevices(scan) : [];
  const stateRead = stateReading(status);

  const row = (label: string, r: Reading) => <MetricRow key={label} label={label} value={`${KIND_WORD[r.kind]}: ${r.text}`} />;

  const askBonded = () => {
    if (status?.connectGranted) {
      b.showBonded().catch(() => {});
      return;
    }
    Alert.alert(
      'Show your paired devices?',
      `This lists the devices already paired with this phone: name, whether paired, type and whether it is connected for audio. ${runtime ? 'Android calls this permission "Nearby devices", and asks for it now.' : 'This Android version needs no extra permission.'} The names appear on this screen only. They are never saved or sent, and no address is read. Nothing is paired or connected.`,
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Continue', onPress: () => { b.showBonded().catch(() => {}); } },
      ],
    );
  };
  const askScan = () => {
    if (status?.scanGranted) {
      b.startScan().catch(() => {});
      return;
    }
    Alert.alert(
      'Scan for nearby Bluetooth devices?',
      `A scan listens for nearby devices that are advertising and lists their name (if they send one) and signal strength. ${runtime ? 'Android calls the permission "Nearby devices", and asks for it now. It is not used to find your location.' : 'On Android 11 and older, Android requires the location permission for any Bluetooth scan. It is used only for the scan, and your location is never read.'} The scan runs only while you watch, stops after ${SCAN_MAX_MS / 1000} seconds, when you tap Stop, leave this screen or close the app. Results are never saved or sent, and the app never connects or pairs.`,
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Continue', onPress: () => { b.startScan().catch(() => {}); } },
      ],
    );
  };
  const confirmClear = () =>
    Alert.alert('Clear Bluetooth history?', 'This erases every saved Bluetooth diagnostic on this phone. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => { clearHistory(); setPickedId(null); } },
    ]);

  const scanBlocked = b.scanPerm === 'blocked';
  const connectBlocked = b.connect === 'blocked';

  return (
    <ToolFrame
      title="Bluetooth analyzer"
      subtitle="Hardware, capabilities and checks"
      howTo="This screen shows what Android reports about Bluetooth. Paired devices and the nearby-device scan are optional and start only when you tap their buttons. Nothing is switched on, paired or connected by this app, and nothing is saved unless you tap Save."
      onClose={onClose}>
      {/* A. overview */}
      <InfoCard title="Bluetooth overview">
        {row('Bluetooth hardware', status ? (status.featureBluetooth ? { kind: 'available', text: 'The phone declares Bluetooth hardware' } : { kind: 'unsupported', text: 'The phone does not report Bluetooth hardware' }) : { kind: b.statusRead ? 'unavailable' : 'notMeasured', text: b.statusRead ? 'Android did not answer' : 'Reading...' })}
        {row('Adapter', status ? (status.adapterPresent ? { kind: 'available', text: 'Android provides an adapter' } : { kind: 'unavailable', text: 'No adapter is available to apps' }) : { kind: 'unavailable', text: b.statusRead ? 'Android did not answer' : 'Reading...' })}
        {row('Adapter state', stateRead)}
        <MetricRow label="Bluetooth on" value={status ? (status.adapterPresent ? (status.state === 'on' ? 'Yes' : status.state === 'off' ? 'No' : STATE_LABEL[status.state]) : 'Unavailable') : 'Unavailable'} />
        <MetricRow label="Bluetooth name" value="Not shown, by design (a device name can identify you)" />
        <MetricRow label="Bluetooth version and chipset" value="Unavailable. Android does not tell apps these." />
        <MetricRow label="Android version (API)" value={status ? String(status.sdk) : 'Unavailable'} />
        <MetricRow label="Last diagnostic" value={snapshots[0] ? formatDateTime(snapshots[0].at) : 'None saved'} />
        {status && status.state === 'off' ? (
          <Text style={[typography.label, { color: t.warning, marginTop: spacing.sm }]}>! Bluetooth is switched off. Switch it on in Android settings if you want it; this app never changes it. Several readings below stay "not measured" until then.</Text>
        ) : null}
        <View style={{ marginTop: spacing.md }}>
          <Button label="Refresh" variant="secondary" onPress={() => { b.refresh().catch(() => {}); }} />
        </View>
      </InfoCard>

      {/* B. capabilities */}
      <InfoCard title="Bluetooth capabilities">
        {row('Classic Bluetooth', classicReading(status))}
        {row('Bluetooth Low Energy (BLE)', bleReading(status))}
        {CAPABILITY_IDS.map(id => row(CAPABILITY_LABEL[id], capabilityReading(status, id)))}
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          Android answers most Low Energy questions only while Bluetooth is on, and answers "no" when it is off. So with Bluetooth off these are shown as "not measured", never as unsupported. Support is read from the phone, never assumed from the presence of Bluetooth.
        </Text>
      </InfoCard>

      {/* C. paired devices */}
      <InfoCard title="Paired devices">
        <Text style={[typography.label, { color: t.textMuted }]}>
          Optional. Lists devices paired with this phone. A paired device is not necessarily connected: "connected" is shown only when Android's audio connection (A2DP or headset) says so. Names are shown here only. They are not saved, and no address is read.
        </Text>
        <MetricRow label="Permission" value={permissionText(b.connect, runtime)} />
        <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
          {connectBlocked ? (
            <>
              <Text style={[typography.body, { color: t.text }]}>Nearby devices permission is blocked. Android will not ask again; you can allow it in the app's settings.</Text>
              <Button label="Open app settings" onPress={b.openSettings} />
            </>
          ) : (
            <Button label={bonded.kind === 'loading' ? 'Reading...' : bonded.kind === 'ok' ? 'Refresh paired devices' : 'Show paired devices'} onPress={askBonded} disabled={bonded.kind === 'loading'} />
          )}
          {bonded.kind === 'ok' ? <Button label="Hide paired devices" variant="secondary" onPress={b.hideBonded} /> : null}
        </View>
        {bonded.kind === 'permissionRequired' ? <Text style={[typography.label, { color: t.warning, marginTop: spacing.sm }]}>! Permission required. Without it the paired-device list is unavailable. That is your choice, not a Bluetooth fault.</Text> : null}
        {bonded.kind === 'bluetoothOff' ? <Text style={[typography.label, { color: t.warning, marginTop: spacing.sm }]}>! Bluetooth is off, so the paired-device list was not read.</Text> : null}
        {bonded.kind === 'unavailable' ? <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>Unavailable. There is no Bluetooth adapter.</Text> : null}
        {bonded.kind === 'failed' ? <Text style={[typography.label, { color: t.danger, marginTop: spacing.sm }]}>Error: Android returned an error while reading the list.</Text> : null}
        {bonded.kind === 'ok' ? (
          bonded.devices.length === 0 ? (
            <Text style={[typography.body, { color: t.textMuted, marginTop: spacing.sm }]}>No paired devices. Android returned an empty list.</Text>
          ) : (
            bonded.devices.map((dev, i) => (
              <View key={i} style={[styles.card, { borderColor: t.border }]} accessible accessibilityLabel={`Paired device ${dev.name ?? 'name unavailable'}`}>
                <Text style={[typography.heading, { color: t.text }]}>{dev.name ?? 'Name unavailable'}</Text>
                <Text style={[typography.label, { color: t.textMuted }]}>{`${bondLabel(dev.bond)} | ${majorClassLabel(dev.majorClass)} | ${deviceTypeLabel(dev.type)}`}</Text>
                <Text style={[typography.label, { color: dev.audioConnection === 'connected' ? t.success : t.textMuted }]}>{`Connection: ${connectionLabel(dev, bonded.connectionChecked)}`}</Text>
              </View>
            ))
          )
        ) : null}
      </InfoCard>

      {/* D. diagnostics */}
      <InfoCard title="Bluetooth diagnostics">
        <Text style={[typography.label, { color: t.textMuted }]}>
          Run diagnostic reads Bluetooth state once and judges the eight checks. It asks for no permission and scans nothing. The last two checks use the paired-device list and the scan below, if you have used them.
        </Text>
        {b.checks.map(c => (
          <View key={c.id} style={[styles.card, { borderColor: t.border }]}>
            <Text style={[typography.heading, { color: c.result === 'passed' ? t.success : c.result === 'failed' ? t.danger : c.result === 'warning' ? t.warning : t.textMuted }]}>{`${CHECK_MARK[c.result]}: ${c.label}`}</Text>
            <Text style={[typography.label, { color: t.textMuted }]}>{c.detail}</Text>
          </View>
        ))}
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          Failed here only ever means "the phone reports it does not have this". Bluetooth switched off, a permission refused or no device nearby is never called a hardware failure.
        </Text>
        <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
          <Button label={b.ran ? 'Run diagnostic again' : 'Run diagnostic'} onPress={() => { b.runDiagnostic().catch(() => {}); }} />
          {b.ran ? <Button label="Save result to history" variant="secondary" onPress={() => setSaveMsg(({ added: 'Result saved.', unchanged: 'Nothing has changed since the last saved result, so nothing new was saved.', rejected: 'The result could not be saved.', noData: 'There is nothing to save yet.' } as const)[b.saveResult()])} /> : null}
        </View>
        {saveMsg ? <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>{saveMsg}</Text> : null}
      </InfoCard>

      {/* BLE scan */}
      <InfoCard title="Nearby BLE scan">
        <Text style={[typography.label, { color: t.textMuted }]}>
          Optional. Lists nearby devices that are advertising over Bluetooth Low Energy, with their name (if sent) and signal strength. Nothing is saved or sent, and the app never connects or pairs. It does not start by itself.
        </Text>
        <MetricRow label="Scan permission" value={permissionText(b.scanPerm, runtime)} />
        {!runtime ? <MetricRow label="Location services" value={status ? (status.locationServicesOn === null ? 'Unavailable' : status.locationServicesOn ? 'On' : 'Off (needed for scans on Android 11 and older)') : 'Unavailable'} /> : null}
        <MetricRow label="Scan" value={scanning ? 'Running' : scan ? 'Stopped' : 'Not started'} />
        <MetricRow label="Scan length" value={scan ? formatSeconds(b.scanMs) : 'No scan'} />
        <MetricRow label="Devices seen" value={scan ? String(devices.length) : 'No scan'} />
        <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
          {scanning ? (
            <Button label="Stop scan" variant="danger" onPress={() => b.stopScan()} />
          ) : scanBlocked ? (
            <>
              <Text style={[typography.body, { color: t.text }]}>The scan permission is blocked. Android will not ask again; you can allow it in the app's settings.</Text>
              <Button label="Open app settings" onPress={b.openSettings} />
            </>
          ) : (
            <Button label={b.starting ? 'Starting...' : scan ? 'Start a new scan' : 'Start scan'} onPress={askScan} disabled={b.starting} />
          )}
        </View>
        {b.notice ? <Text style={[typography.label, { color: t.warning, marginTop: spacing.sm }]}>{b.notice}</Text> : null}
        {scan?.errorCode !== null && scan?.errorCode !== undefined ? <Text style={[typography.label, { color: t.danger, marginTop: spacing.sm }]}>{`Error: ${scanErrorText(scan.errorCode)}`}</Text> : null}
        {scanning && devices.length === 0 ? <Text style={[typography.body, { color: t.textMuted, marginTop: spacing.sm }]}>Scanning... no device has been seen yet.</Text> : null}
        {scan && !scanning && devices.length === 0 && scan.errorCode === null ? (
          <Text style={[typography.body, { color: t.textMuted, marginTop: spacing.sm }]}>No devices were discovered. That is common when nothing nearby is advertising, and it does not show a Bluetooth problem.</Text>
        ) : null}
        {devices.map(dev => (
          <View key={dev.key} style={[styles.card, { borderColor: t.border }]} accessible accessibilityLabel={`Nearby device ${dev.name ?? 'without a name'}, signal ${dev.rssi} dBm`}>
            <Text style={[typography.heading, { color: t.text }]}>{dev.name ?? 'No name advertised'}</Text>
            <Text style={[typography.label, { color: t.textMuted }]}>{`Signal ${dev.rssi} dBm (${rssiBand(dev.rssi)}) | Low Energy advertiser | ${dev.connectable === null ? 'Connectable: unavailable' : dev.connectable ? 'Connectable' : 'Not connectable'}`}</Text>
            <Text style={[typography.label, { color: t.textMuted }]}>{`${dev.txPower === null ? 'Transmit power not advertised' : `Transmit power ${dev.txPower} dBm`} | ${dev.serviceCount} advertised ${dev.serviceCount === 1 ? 'service' : 'services'}`}</Text>
          </View>
        ))}
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          {`dBm is signal strength: closer to 0 is stronger. This app's words: Strong ${RSSI_BANDS.strong} or above, Fair ${RSSI_BANDS.fair} to ${RSSI_BANDS.strong - 1}, Weak below that. Walls, bodies and the way the other device is held change it a lot. A device that does not advertise, or advertises rarely, may not appear. Devices are told apart only inside this scan, and no address is read or kept.`}
        </Text>
      </InfoCard>

      {/* history */}
      <InfoCard title="Bluetooth history">
        <Text style={[typography.label, { color: t.textMuted }]}>
          A saved result holds the adapter state, the capability results and the result of each check. It holds no device names, no addresses and no scan results. It is saved only when you tap Save result to history, and a result identical to the newest one is not saved again.
        </Text>
        <Text style={[typography.heading, { color: t.text, marginTop: spacing.md }]}>{`Saved results (${snapshots.length} of 100)`}</Text>
        {snapshots.length === 0 ? <Text style={[typography.body, { color: t.textMuted }]}>No saved results yet.</Text> : snapshots.slice(0, 20).map(s => <SnapRow key={s.id} s={s} selected={picked?.id === s.id} onPress={() => setPickedId(s.id === pickedId ? null : s.id)} />)}
        {picked ? <SnapDetail s={picked} /> : null}
        <View style={{ marginTop: spacing.md }}>
          <Button label="Clear Bluetooth history" variant="danger" onPress={confirmClear} disabled={snapshots.length === 0} />
        </View>
      </InfoCard>

      {/* insights */}
      <InfoCard title="Smart Bluetooth insights">
        <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.sm }]}>Careful observations from real readings. Each one gives its basis, and none says Bluetooth is faulty.</Text>
        <View style={styles.list}>
          {insights.findings.map(f => (
            <FindingCard key={f.id} f={f} />
          ))}
        </View>
        {insights.notes.map(n => (
          <Text key={n} style={[typography.body, { color: t.textMuted, marginTop: spacing.xs }]}>{n}</Text>
        ))}
      </InfoCard>
    </ToolFrame>
  );
}

function SnapRow({ s, selected, onPress }: { s: BluetoothSnapshot; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  const tally = checkTally(s);
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`Saved Bluetooth result ${formatDateTime(s.at)}`} onPress={onPress} style={[styles.card, { borderColor: selected ? t.primary : t.border }]}>
      <Text style={[typography.heading, { color: t.text }]}>{formatDateTime(s.at)}</Text>
      <Text style={[typography.body, { color: t.text }]}>{`Bluetooth ${STATE_LABEL[s.state].toLowerCase()}, ${tally.passed} of ${tally.tested} tested checks passed`}</Text>
    </Pressable>
  );
}

function SnapDetail({ s }: { s: BluetoothSnapshot }) {
  const t = useTheme();
  const yn = (v: boolean | null) => (v === null ? 'Not measured' : v ? 'Supported' : 'Not supported');
  return (
    <View style={{ marginTop: spacing.md }}>
      <Text style={[typography.heading, { color: t.primary, marginBottom: spacing.xs }]}>Selected result</Text>
      <MetricRow label="Saved" value={formatDateTime(s.at)} />
      <MetricRow label="Android version (API)" value={s.sdk === null ? 'Unavailable' : String(s.sdk)} />
      <MetricRow label="Adapter state" value={STATE_LABEL[s.state]} />
      <MetricRow label="Classic Bluetooth" value={s.featureBluetooth === null ? 'Unavailable' : s.featureBluetooth ? 'Declared' : 'Not declared'} />
      <MetricRow label="Low Energy" value={s.featureBle === null ? 'Unavailable' : s.featureBle ? 'Declared' : 'Not declared'} />
      {CAPABILITY_IDS.map(id => (
        <MetricRow key={id} label={CAPABILITY_LABEL[id]} value={yn(s.capabilities[id])} />
      ))}
      {Object.entries(s.checks).map(([id, r]) => (
        <MetricRow key={id} label={`Check: ${id}`} value={CHECK_MARK[r]} />
      ))}
    </View>
  );
}

/** Opens the analyzer full-screen over the tab bar (used by the Dashboard card). */
export function BluetoothAnalyzerModal({ visible, onClose, focused = true }: { visible: boolean; onClose: () => void; focused?: boolean }) {
  const t = useTheme();
  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={[styles.flex, { backgroundColor: t.background }]}>{visible ? <BluetoothAnalyzerTool onClose={onClose} focused={focused} /> : null}</View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { gap: spacing.md },
  card: { borderWidth: borderWidth.thin, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.sm },
});
