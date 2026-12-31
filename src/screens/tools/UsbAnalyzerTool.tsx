import React, { useMemo, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { FindingCard } from '../../components/FindingCard';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import {
  accessoryFeatureReading,
  attachmentReading,
  CATEGORY_LABEL,
  chargingSourceReading,
  className,
  classifyDevice,
  deviceTitle,
  endpointTotal,
  hex2,
  hex4,
  hostApiReading,
  hostFeatureReading,
  notReported,
  otgAssessment,
  PLUGGED_LABEL,
  UsbReading,
  UsbReadingKind,
  USB_CHECK_MARK,
} from '../../core/usb';
import { usbCheckTally, UsbSnapshot } from '../../core/usbHistory';
import { usbInsights } from '../../core/usbInsights';
import { formatDateTime } from '../../core/format';
import { realUsbDeps, UsbDeps, useUsbDiagnostics } from '../../hooks/useUsbDiagnostics';
import type { UsbDeviceInfo } from '../../native/usbInfo';
import { useUsbStore } from '../../store/usbStore';
import { useTheme } from '../../theme/ThemeProvider';
import { borderWidth, radius, spacing, typography } from '../../theme/tokens';
import { ToolFrame } from './ToolFrame';

type Props = { onClose: () => void; focused?: boolean; deps?: UsbDeps };

/** Every reading carries a word as well as a colour. */
const KIND_WORD: Record<UsbReadingKind, string> = {
  available: 'Available',
  supported: 'Supported',
  unsupported: 'Unsupported',
  connected: 'Connected',
  disconnected: 'Disconnected',
  noDevice: 'No device detected',
  permissionRequired: 'Permission required',
  notReported: 'Not reported by Android',
  notMeasured: 'Not measured',
  unavailable: 'Unavailable',
  error: 'Error',
};

/** USB and OTG analyzer: host/accessory support, attached peripherals and a diagnostic. No device is ever opened. */
export function UsbAnalyzerTool({ onClose, focused = true, deps }: Props) {
  const t = useTheme();
  const d = deps ?? realUsbDeps;
  const snapshots = useUsbStore(s => s.snapshots);
  const clearHistory = useUsbStore(s => s.clearHistory);
  const u = useUsbDiagnostics(focused, d);
  const clockNow = d.now();
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);

  const { status, devices } = u;
  const selected = devices?.find(x => x.key === u.selectedKey) ?? null;
  const insights = useMemo(
    () => usbInsights({ status, devices, ran: u.ran, checks: u.checks, goneWhileSelected: u.goneWhileSelected }, snapshots, clockNow),
    [status, devices, u.ran, u.checks, u.goneWhileSelected, snapshots, clockNow],
  );
  const picked = snapshots.find(s => s.id === pickedId) ?? null;
  const row = (label: string, r: UsbReading) => <MetricRow key={label} label={label} value={r.text === KIND_WORD[r.kind] ? r.text : `${KIND_WORD[r.kind]}: ${r.text}`} />;
  const otg = otgAssessment(status, devices);
  const noHost = !!status && !status.featureHost;

  const askAccess = (dev: UsbDeviceInfo) =>
    Alert.alert(
      'Ask Android for access to this device?',
      'Android will show its own permission dialog for this one device. Access lets an app open the device. This app will not open it, send anything to it, read anything from it or read its serial number. You can refuse and nothing else changes.',
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Continue', onPress: () => { u.checkAccess(dev.key).catch(() => {}); } },
      ],
    );
  const confirmClear = () =>
    Alert.alert('Clear USB history?', 'This erases every saved USB diagnostic on this phone. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => { clearHistory(); setPickedId(null); } },
    ]);

  return (
    <ToolFrame
      title="USB & OTG analyzer"
      subtitle="Host support, attached devices and diagnostics"
      howTo="This screen shows what Android reports about USB. While it is open it listens for devices being plugged in or removed. Devices are only listed: the app never opens a device, sends data, reads files or reads serial numbers. Nothing is saved unless you tap Save."
      onClose={onClose}>
      {/* A. overview */}
      <InfoCard title="USB overview">
        {row('USB host hardware', hostFeatureReading(status))}
        {row('USB accessory hardware', accessoryFeatureReading(status))}
        {row('USB host API', hostApiReading(status))}
        {row('Attached peripherals', attachmentReading(status, devices))}
        <MetricRow label="Attached devices" value={devices ? String(devices.length) : status?.deviceCount != null ? String(status.deviceCount) : u.statusRead ? 'Unavailable' : 'Reading...'} />
        <MetricRow label="Monitoring" value={u.monitoring ? 'On while this screen is open' : noHost ? 'Not available' : 'Off'} />
        <MetricRow label="Android version (API)" value={status ? String(status.sdk) : 'Unavailable'} />
        <MetricRow label="Last diagnostic" value={snapshots[0] ? formatDateTime(snapshots[0].at) : 'None saved'} />
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          Support (what the phone can do) is separate from connection (what is plugged in right now). Supporting USB host does not mean anything is connected.
        </Text>
        {noHost ? <Text style={[typography.label, { color: t.warning, marginTop: spacing.sm }]}>! This phone does not declare USB host support, so attached peripherals are not listed to apps. That is unsupported hardware, not a failed connection.</Text> : null}
        <View style={{ marginTop: spacing.md }}>
          <Button label="Refresh" variant="secondary" onPress={() => { u.refresh().catch(() => {}); }} />
        </View>
      </InfoCard>

      {/* B. OTG */}
      <InfoCard title="USB OTG capability">
        <MetricRow label="OTG assessment" value={`${KIND_WORD[otg.kind]}: ${otg.text}`} />
        {otg.detail ? <Text style={[typography.label, { color: t.textMuted }]}>{otg.detail}</Text> : null}
        <Text style={[typography.heading, { color: t.text, marginTop: spacing.md }]}>What the words mean</Text>
        <Text style={[typography.label, { color: t.textMuted }]}>
          USB host support: the phone can power and talk to a peripheral. USB accessory support: the phone can act as the peripheral of an accessory. USB OTG: the port can switch roles, usually through an OTG adapter or cable. Physical OTG adapter: a piece of hardware this app cannot see. Peripheral detection: Android listing a device that is actually plugged in. Android has no universal OTG flag, and USB host APIs existing does not prove OTG, so OTG is confirmed only by a peripheral actually appearing.
        </Text>
      </InfoCard>

      {/* C/D. devices */}
      <InfoCard title="Attached USB devices">
        {!devices ? (
          <Text style={[typography.body, { color: t.textMuted }]}>{noHost ? 'Not available: no USB host support is declared.' : u.statusRead ? 'Unavailable. Android did not give the device list.' : 'Reading...'}</Text>
        ) : devices.length === 0 ? (
          <Text style={[typography.body, { color: t.textMuted }]}>No device detected. Nothing is attached right now. Plug in an OTG adapter and a peripheral; this list updates by itself while the screen is open.</Text>
        ) : (
          devices.map((dev, i) => <DeviceRow key={dev.key} d={dev} index={i + 1} selected={dev.key === u.selectedKey} onPress={() => u.select(dev.key === u.selectedKey ? null : dev.key)} />)
        )}
        {u.notice ? <Text style={[typography.label, { color: t.warning, marginTop: spacing.sm }]}>{u.notice}</Text> : null}
      </InfoCard>

      <InfoCard title="Device details">
        {!selected ? (
          <Text style={[typography.body, { color: t.textMuted }]}>{u.goneWhileSelected ? 'The selected device was disconnected.' : devices && devices.length > 0 ? 'Tap a device above to see its details.' : 'Not measured. Attach a device to see its details.'}</Text>
        ) : (
          <>
            <DeviceDetail d={selected} />
            <View style={{ marginTop: spacing.md }}>
              <Button
                label={u.pendingKey === selected.key ? 'Waiting for Android...' : 'Check access to this device'}
                variant="secondary"
                disabled={u.pendingKey !== null || selected.hasPermission === true}
                onPress={() => askAccess(selected)}
              />
            </View>
            <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
              A detected device is not proven to work. The app does not open devices, so permission is only asked if you choose it here, for this one device.
            </Text>
          </>
        )}
      </InfoCard>

      {/* power */}
      <InfoCard title="USB power and data">
        {row('Charging source (battery state)', chargingSourceReading(status))}
        {row('Negotiated USB speed', notReported())}
        {row('Voltage, current and power', notReported())}
        {row('Data transfer capability', notReported())}
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          Android does not give apps the speed or power a USB link negotiated, and an attached peripheral may be charge-only. The charging source describes what powers the phone, not an attached peripheral. No speed test is run and nothing is written to any device.
        </Text>
      </InfoCard>

      {/* diagnostics */}
      <InfoCard title="USB diagnostics">
        <Text style={[typography.label, { color: t.textMuted }]}>
          Run diagnostic reads USB state and the device list once and judges eight checks. It opens and sends nothing.
        </Text>
        {u.checks.map(c => (
          <View key={c.id} style={[styles.card, { borderColor: t.border }]}>
            <Text style={[typography.heading, { color: c.result === 'passed' ? t.success : c.result === 'failed' ? t.danger : c.result === 'warning' ? t.warning : t.textMuted }]}>{`${USB_CHECK_MARK[c.result]}: ${c.label}`}</Text>
            <Text style={[typography.label, { color: t.textMuted }]}>{c.detail}</Text>
          </View>
        ))}
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          Failed here only ever means "the phone reports it does not have this". No attached device, a refused permission or an unconfirmed OTG capability is never called a hardware failure, and a phone without USB host support is unsupported, not a failed connection.
        </Text>
        <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
          <Button label={u.ran ? 'Run diagnostic again' : 'Run diagnostic'} onPress={() => { u.runDiagnostic().catch(() => {}); }} />
          {u.ran ? <Button label="Save result to history" variant="secondary" onPress={() => setSaveMsg(({ added: 'Result saved.', unchanged: 'Nothing has changed since the last saved result, so nothing new was saved.', rejected: 'The result could not be saved.', noData: 'There is nothing to save yet.' } as const)[u.saveResult()])} /> : null}
        </View>
        {saveMsg ? <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>{saveMsg}</Text> : null}
      </InfoCard>

      {/* history */}
      <InfoCard title="USB history">
        <Text style={[typography.label, { color: t.textMuted }]}>
          A saved result holds capability flags, how many devices were attached, the kinds of device (such as storage) and the result of each check. It holds no vendor or product ids, serial numbers, names or file information. It is saved only when you tap Save result to history, and a result identical to the newest one is not saved again.
        </Text>
        <Text style={[typography.heading, { color: t.text, marginTop: spacing.md }]}>{`Saved results (${snapshots.length} of 100)`}</Text>
        {snapshots.length === 0 ? <Text style={[typography.body, { color: t.textMuted }]}>No saved results yet.</Text> : snapshots.slice(0, 20).map(s => <SnapRow key={s.id} s={s} selected={picked?.id === s.id} onPress={() => setPickedId(s.id === pickedId ? null : s.id)} />)}
        {picked ? <SnapDetail s={picked} /> : null}
        <View style={{ marginTop: spacing.md }}>
          <Button label="Clear USB history" variant="danger" onPress={confirmClear} disabled={snapshots.length === 0} />
        </View>
      </InfoCard>

      {/* insights */}
      <InfoCard title="Smart USB insights">
        <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.sm }]}>Careful observations from real readings. Each one gives its basis, and none says a port or cable is faulty.</Text>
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

const permWord = (p: boolean | null) => (p === null ? 'Not reported by Android' : p ? 'Granted' : 'Permission required (not granted)');

function DeviceRow({ d, index, selected, onPress }: { d: UsbDeviceInfo; index: number; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  const c = classifyDevice(d);
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`USB device ${index}, ${deviceTitle(d)}`} onPress={onPress} style={[styles.card, styles.touch, { borderColor: selected ? t.primary : t.border }]}>
      <Text style={[typography.heading, { color: t.text }]}>{`Device ${index}: ${deviceTitle(d)}`}</Text>
      <Text style={[typography.body, { color: t.text }]}>{`${hex4(d.vendorId)}:${hex4(d.productId)}${d.product ? `, ${d.product}` : ''}`}</Text>
      <Text style={[typography.label, { color: t.textMuted }]}>{c.composite ? `Interfaces: ${c.categories.map(x => CATEGORY_LABEL[x]).join(', ')}` : `${d.interfaceCount} ${d.interfaceCount === 1 ? 'interface' : 'interfaces'}`}</Text>
    </Pressable>
  );
}

/** Descriptor information Android already holds. Held in memory on this screen only. */
function DeviceDetail({ d }: { d: UsbDeviceInfo }) {
  const t = useTheme();
  const c = classifyDevice(d);
  const eps = endpointTotal(d);
  return (
    <View accessible accessibilityLabel="Selected USB device details">
      <MetricRow label="Status" value="Attached (listed by Android; not opened by this app)" />
      <MetricRow label="Category" value={c.categories.map(x => CATEGORY_LABEL[x]).join(', ')} />
      {c.composite ? <Text style={[typography.label, { color: t.textMuted }]}>This is a composite device: it exposes several interfaces, so it is not forced into one category.</Text> : null}
      <MetricRow label="Manufacturer" value={d.manufacturer ?? 'Not reported by Android'} />
      <MetricRow label="Product" value={d.product ?? 'Not reported by Android'} />
      <MetricRow label="Vendor ID" value={hex4(d.vendorId)} />
      <MetricRow label="Product ID" value={hex4(d.productId)} />
      <MetricRow label="Device class" value={`${hex2(d.deviceClass)} ${className(d.deviceClass)}`} />
      <MetricRow label="Subclass" value={hex2(d.deviceSubclass)} />
      <MetricRow label="Protocol" value={hex2(d.deviceProtocol)} />
      <MetricRow label="Interface count" value={String(d.interfaceCount)} />
      <MetricRow label="Endpoint count" value={eps === null ? 'Not reported by Android' : String(eps)} />
      <MetricRow label="Serial number" value="Never read by this app" />
      <MetricRow label="Permission" value={permWord(d.hasPermission)} />
      {d.interfaces.map((i, n) => (
        <View key={n} style={[styles.card, { borderColor: t.border }]}>
          <Text style={[typography.heading, { color: t.text }]}>{`Interface ${n}: ${className(i.cls)}`}</Text>
          <Text style={[typography.label, { color: t.textMuted }]}>{`Class ${hex2(i.cls)}, subclass ${hex2(i.subclass)}, protocol ${hex2(i.protocol)}, ${i.endpoints} ${i.endpoints === 1 ? 'endpoint' : 'endpoints'}`}</Text>
        </View>
      ))}
    </View>
  );
}

function SnapRow({ s, selected, onPress }: { s: UsbSnapshot; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  const tally = usbCheckTally(s);
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`Saved USB result ${formatDateTime(s.at)}`} onPress={onPress} style={[styles.card, styles.touch, { borderColor: selected ? t.primary : t.border }]}>
      <Text style={[typography.heading, { color: t.text }]}>{formatDateTime(s.at)}</Text>
      <Text style={[typography.body, { color: t.text }]}>{`${s.featureHost === false ? 'USB host unsupported' : `${s.deviceCount ?? 'Unknown number of'} attached`}, ${tally.passed} of ${tally.tested} tested checks passed`}</Text>
    </Pressable>
  );
}

function SnapDetail({ s }: { s: UsbSnapshot }) {
  const t = useTheme();
  const yn = (v: boolean | null, a: string, b: string) => (v === null ? 'Unavailable' : v ? a : b);
  return (
    <View style={{ marginTop: spacing.md }}>
      <Text style={[typography.heading, { color: t.primary, marginBottom: spacing.xs }]}>Selected result</Text>
      <MetricRow label="Saved" value={formatDateTime(s.at)} />
      <MetricRow label="Android version (API)" value={s.sdk === null ? 'Unavailable' : String(s.sdk)} />
      <MetricRow label="USB host" value={yn(s.featureHost, 'Declared', 'Not declared')} />
      <MetricRow label="USB accessory" value={yn(s.featureAccessory, 'Declared', 'Not declared')} />
      <MetricRow label="Attached devices" value={s.deviceCount === null ? 'Unavailable' : String(s.deviceCount)} />
      <MetricRow label="Kinds seen" value={s.categories.length ? s.categories.map(c => CATEGORY_LABEL[c]).join(', ') : 'None'} />
      <MetricRow label="Charging source" value={PLUGGED_LABEL[s.plugged]} />
      {Object.entries(s.checks).map(([id, r]) => (
        <MetricRow key={id} label={`Check: ${id}`} value={USB_CHECK_MARK[r]} />
      ))}
    </View>
  );
}

/** Opens the analyzer full-screen over the tab bar (used by the Dashboard card). */
export function UsbAnalyzerModal({ visible, onClose, focused = true }: { visible: boolean; onClose: () => void; focused?: boolean }) {
  const t = useTheme();
  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={[styles.flex, { backgroundColor: t.background }]}>{visible ? <UsbAnalyzerTool onClose={onClose} focused={focused} /> : null}</View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { gap: spacing.md },
  touch: { minHeight: 48 },
  card: { borderWidth: borderWidth.thin, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.sm },
});
