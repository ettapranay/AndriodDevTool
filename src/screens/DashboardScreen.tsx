import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { Button } from '../components/Button';
import { InfoCard } from '../components/InfoCard';
import { LiveChart } from '../components/LiveChart';
import { MetricRow } from '../components/MetricRow';
import { RingGauge } from '../components/RingGauge';
import { GridItem } from '../components/layout';
import { Screen } from '../components/Screen';
import { formatDateTime, formatDuration, formatPatchDate, percent } from '../core/format';
import { useBytesFormatter } from '../hooks/useBytesFormatter';
import { fromNullable, Readable } from '../core/readable';
import { khzToMhz } from '../core/cpu';
import { useCpuMonitor } from '../hooks/useCpuMonitor';
import { useLiveStatus, useStaticInfo } from '../hooks/useDeviceInfo';
import { useTheme } from '../theme/ThemeProvider';
import { borderWidth, radius, spacing, typography } from '../theme/tokens';
import { formatTemperature } from '../core/settings';
import { useAlfredUi } from '../store/alfredStores';
import { useMenuStore } from '../store/menuStore';
import { useSettingsStore } from '../store/settingsStore';
import { FullDiagnosisModal } from './FullDiagnosisScreen';
import { HealthHistoryModal } from './HealthHistoryScreen';
import { ChargingAnalyzerModal } from './tools/ChargingAnalyzerTool';
import { StorageAnalyzerModal } from './tools/StorageAnalyzerTool';
import { NetworkAnalyzerModal } from './tools/NetworkAnalyzerTool';
import { GpsAnalyzerModal } from './tools/GpsAnalyzerTool';
import { BluetoothAnalyzerModal } from './tools/BluetoothAnalyzerTool';
import { NfcAnalyzerModal } from './tools/NfcAnalyzerTool';
import { UsbAnalyzerModal } from './tools/UsbAnalyzerTool';
import { useUsbStatus } from '../hooks/useUsbDiagnostics';
import { useUsbStore } from '../store/usbStore';
import { useNfcStatus } from '../hooks/useNfcDiagnostics';
import { useNfcStore } from '../store/nfcStore';
import { NFC_STATE_LABEL } from '../core/nfc';
import { useBluetoothStatus } from '../hooks/useBluetoothDiagnostics';
import { useBluetoothStore } from '../store/bluetoothStore';
import { STATE_LABEL } from '../core/bluetooth';
import { useLocationServices } from '../hooks/useGpsDiagnostics';
import { recentSnapshot } from '../core/gpsHistory';
import { useGpsStore } from '../store/gpsStore';
import { useNetworkMonitor } from '../hooks/useNetworkMonitor';
import { describeConnection, reachability, REACHABILITY_LABEL, SIGNAL_QUALITY_LABEL, wifiView } from '../core/networkAnalyzer';
import { storageCardSummary } from '../core/storage';
import { chargingCardLine } from '../core/charging';
import { useChargingStore } from '../store/chargingStore';

const PENDING: Readable<string> = { available: false, reason: 'notReported' };

export function DashboardScreen() {
  const refreshMs = useSettingsStore(s => s.refreshMs);
  const tempUnit = useSettingsStore(s => s.temperatureUnit);
  const t = useTheme();
  const formatBytes = useBytesFormatter();
  const { info, error: infoError } = useStaticInfo();
  const focused = useIsFocused(); // only poll while the Dashboard tab is visible
  const { status, error: liveError } = useLiveStatus(refreshMs, focused);
  const cpu = useCpuMonitor(refreshMs, focused);
  const [diagnosisOpen, setDiagnosisOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const [chargingOpen, setChargingOpen] = useState(false);
  const [storageOpen, setStorageOpen] = useState(false);
  const [networkOpen, setNetworkOpen] = useState(false);
  const [gpsOpen, setGpsOpen] = useState(false);
  // One read of location-services state (no listener, no timer, no permission request).
  const loc = useLocationServices(focused && !gpsOpen);
  const gpsSnaps = useGpsStore(s => s.snapshots);
  const [btOpen, setBtOpen] = useState(false);
  // One read of Bluetooth state (no listener, no timer, no permission request, no scan).
  const bt = useBluetoothStatus(focused && !btOpen);
  const btLast = useBluetoothStore(s => s.snapshots[0] ?? null);
  const [nfcOpen, setNfcOpen] = useState(false);
  // One read of NFC state (no listener, no timer, no scan).
  const nfc = useNfcStatus(focused && !nfcOpen);
  const nfcLast = useNfcStore(s => s.snapshots[0] ?? null);
  const [usbOpen, setUsbOpen] = useState(false);
  // One read of USB state (no listener, no timer, no permission request, no device access).
  const usb = useUsbStatus(focused && !usbOpen);
  const usbLast = useUsbStore(s => s.snapshots[0] ?? null);
  // One local poller only: it pauses while the analyzer is open (the analyzer reads the connection itself).
  const net = useNetworkMonitor(Math.max(3000, refreshMs), focused && !networkOpen);
  const chargingMonitoring = useChargingStore(s => s.monitoring);
  const lastSession = useChargingStore(s => s.sessions[0] ?? null);

  // The side menu's "Health history" item. Handled only while the Dashboard is in front, so it is never opened behind another tab.
  const intent = useMenuStore(s => s.intent);
  const clearIntent = useMenuStore(s => s.clearIntent);
  useEffect(() => {
    if (intent?.kind === 'dashboard' && focused) {
      if (intent.id === 'health') setHealthOpen(true);
      if (intent.id === 'diagnosis') setDiagnosisOpen(true);
      clearIntent();
    }
  }, [intent, focused, clearIntent]);

  const error = infoError ?? liveError;
  if (error) {
    return (
      <Screen title="Dashboard">
        <InfoCard title="Could not read device information">
          <Text style={[typography.body, { color: t.danger }]}>{error}</Text>
        </InfoCard>
      </Screen>
    );
  }

  const ramUsed = status ? status.totalRamBytes - status.availableRamBytes : 0;
  const storageUsed = status ? status.storageTotalBytes - status.storageAvailableBytes : 0;
  const deepSleepMs = status ? Math.max(0, status.uptimeMs - status.awakeMs) : 0;

  const soc = info
    ? [info.socManufacturer, info.socModel].filter(Boolean).join(' ') || null
    : null;

  return (
    <>
    <Screen title="Dashboard" subtitle="Live overview of this device" grid>
      <GridItem full>
      <InfoCard>
        <Text style={[typography.title, { color: t.primary }]}>
          {info ? `${info.manufacturer} ${info.model}` : 'Reading device...'}
        </Text>
        <Text style={[typography.body, { color: t.textMuted, marginBottom: spacing.sm }]}>
          {info ? `Android ${info.androidVersion} (API ${info.apiLevel})` : ' '}
        </Text>
        <MetricRow label="Codename" value={info?.codename ?? PENDING} />
        <MetricRow
          label="Security patch"
          value={
            info
              ? fromNullable(info.securityPatch && formatPatchDate(info.securityPatch), 'notReported')
              : PENDING
          }
        />
        <MetricRow label="Uptime" value={status ? formatDuration(status.uptimeMs) : PENDING} />
        <MetricRow label="Deep sleep" value={status ? formatDuration(deepSleepMs) : PENDING} />
      </InfoCard>
      </GridItem>

      <InfoCard title="Alfred, your assistant">
        <Text style={[typography.body, { color: t.textMuted, marginBottom: spacing.md }]}>
          Talk or type to Alfred: switch the flashlight, ask about your battery and storage, open any screen, and keep your tasks, notes and reminders. It works on
          your phone, with no account and no internet.
        </Text>
        <Button label="Open Alfred" onPress={() => useAlfredUi.getState().show('chat')} />
      </InfoCard>

      <InfoCard title="Full diagnosis">
        <Text style={[typography.body, { color: t.textMuted, marginBottom: spacing.md }]}>
          One tap checks the software patch, CPU, battery, memory, storage, network, display, cameras and sensors in a few
          seconds. It uses only real readings, and nothing leaves your phone.
        </Text>
        <Button label="Run full diagnosis" onPress={() => setDiagnosisOpen(true)} />
      </InfoCard>

      <InfoCard title="Health history">
        <Text style={[typography.body, { color: t.textMuted, marginBottom: spacing.md }]}>
          Save snapshots of your battery, memory and storage readings and watch how they change over days and weeks. Saved only on this
          phone, and only while the app is open.
        </Text>
        <Button label="Open health history" variant="secondary" onPress={() => setHealthOpen(true)} />
      </InfoCard>

      <InfoCard title="Charging">
        <Text style={[typography.body, { color: t.text }]}>
          {chargingCardLine(status ? { percent: status.batteryPercent, status: status.batteryStatus } : null)}
        </Text>
        <Text style={[typography.label, { color: t.textMuted, marginVertical: spacing.sm }]}>
          {lastSession && lastSession.startPercent !== null && lastSession.endPercent !== null
            ? `Last saved session: ${lastSession.startPercent}% to ${lastSession.endPercent}%.`
            : 'No saved charging session.'}{' '}
          {`Automatic monitoring is ${chargingMonitoring ? 'on' : 'off'}.`}
        </Text>
        <Button label="Open charging analyzer" variant="secondary" onPress={() => setChargingOpen(true)} />
      </InfoCard>

      <InfoCard title="Storage overview">
        {(() => {
          const sc = status ? storageCardSummary(status.storageTotalBytes, status.storageAvailableBytes) : null;
          if (!sc) return <Text style={[typography.body, { color: t.textMuted }]}>{status ? 'Storage information is unavailable.' : '...'}</Text>;
          return (
            <>
              <Text style={[typography.body, { color: t.text }]}>{`${sc.usedPercent.toFixed(1)}% used: ${formatBytes(sc.usedBytes)} used, ${formatBytes(sc.availableBytes)} available`}</Text>
              {sc.level !== 'ok' ? (
                <Text style={[typography.label, { color: sc.level === 'critical' ? t.danger : t.warning, marginTop: spacing.xs }]}>
                  {sc.level === 'critical' ? '✕ Available storage is critically low (under 5%).' : '! Available storage is getting low (under 15%).'}
                </Text>
              ) : null}
            </>
          );
        })()}
        <View style={{ marginTop: spacing.md }}>
          <Button label="Open storage analyzer" variant="secondary" onPress={() => setStorageOpen(true)} />
        </View>
      </InfoCard>

      <InfoCard title="Network status">
        {(() => {
          if (!net.info) return <Text style={[typography.body, { color: t.textMuted }]}>{net.error ? 'Network information is unavailable.' : '...'}</Text>;
          const conn = describeConnection(net.info);
          const reach = reachability(net.info);
          const w = wifiView(net.info);
          return (
            <>
              <Text style={[typography.body, { color: t.text }]}>{conn.label}</Text>
              <Text style={[typography.label, { color: reach === 'notValidated' || reach === 'disconnected' ? t.warning : t.textMuted }]}>
                {`${reach === 'notValidated' || reach === 'disconnected' ? '! ' : ''}${REACHABILITY_LABEL[reach]}`}
              </Text>
              {w && w.quality ? <Text style={[typography.label, { color: t.textMuted }]}>{`Wi-Fi signal: ${SIGNAL_QUALITY_LABEL[w.quality]} (${w.rssiDbm} dBm)`}</Text> : null}
            </>
          );
        })()}
        <View style={{ marginTop: spacing.md }}>
          <Button label="Open network analyzer" variant="secondary" onPress={() => setNetworkOpen(true)} />
        </View>
      </InfoCard>

      <InfoCard title="GPS status">
        {(() => {
          const recent = recentSnapshot(gpsSnaps, Date.now());
          return (
            <>
              <Text style={[typography.body, { color: t.text }]}>{`Location services: ${!loc.read ? '...' : loc.status?.locationEnabled == null ? 'Unavailable' : loc.status.locationEnabled ? 'On' : 'Off'}`}</Text>
              <Text style={[typography.label, { color: t.textMuted }]}>
                {recent
                  ? `Last diagnostic (${Math.max(1, Math.round((Date.now() - recent.at) / 60000))} min ago): ${recent.fixObtained ? 'fix obtained' : 'no fix'}, ${recent.inView ?? 'unknown'} ${recent.inView === 1 ? 'satellite' : 'satellites'} in view.`
                  : 'No recent GPS diagnostic. Nothing is measured until you start one.'}
              </Text>
            </>
          );
        })()}
        <View style={{ marginTop: spacing.md }}>
          <Button label="Open GPS analyzer" variant="secondary" onPress={() => setGpsOpen(true)} />
        </View>
      </InfoCard>

      <InfoCard title="Bluetooth status">
        <Text style={[typography.body, { color: t.text }]}>
          {`Bluetooth: ${!bt.read ? '...' : !bt.status ? 'Unavailable' : !bt.status.adapterPresent ? 'No adapter' : STATE_LABEL[bt.status.state]}`}
        </Text>
        <Text style={[typography.label, { color: t.textMuted }]}>
          {bt.status ? `Low Energy: ${bt.status.featureBle ? 'supported' : 'not reported'}. ` : ''}
          {btLast ? `Last saved diagnostic: ${formatDateTime(btLast.at)}.` : 'No saved diagnostic. Nothing is scanned until you start a scan.'}
        </Text>
        <View style={{ marginTop: spacing.md }}>
          <Button label="Open Bluetooth analyzer" variant="secondary" onPress={() => setBtOpen(true)} />
        </View>
      </InfoCard>

      <InfoCard title="NFC status">
        <Text style={[typography.body, { color: t.text }]}>
          {`NFC: ${!nfc.read ? '...' : !nfc.status ? 'Unavailable' : !nfc.status.featureNfc || !nfc.status.adapterPresent ? 'Not supported by this phone' : NFC_STATE_LABEL[nfc.status.state]}`}
        </Text>
        <Text style={[typography.label, { color: t.textMuted }]}>
          {nfcLast ? `Last saved diagnostic: ${formatDateTime(nfcLast.at)}.` : 'No saved diagnostic. Nothing is scanned until you start a scan.'}
        </Text>
        <View style={{ marginTop: spacing.md }}>
          <Button label="Open NFC analyzer" variant="secondary" onPress={() => setNfcOpen(true)} />
        </View>
      </InfoCard>

      <InfoCard title="USB status">
        <Text style={[typography.body, { color: t.text }]}>
          {`USB host: ${!usb.read ? '...' : !usb.status ? 'Unavailable' : usb.status.featureHost ? 'Declared' : 'Not declared by this phone'}`}
        </Text>
        <Text style={[typography.label, { color: t.textMuted }]}>
          {!usb.status ? 'Nothing is read until Android answers.' : !usb.status.featureHost ? 'Attached peripherals are not listed to apps.' : usb.status.deviceCount === null ? 'Attached devices: Unavailable.' : `Attached devices: ${usb.status.deviceCount}.`}
          {usbLast ? ` Last saved diagnostic: ${formatDateTime(usbLast.at)}.` : ' No saved diagnostic. Nothing is monitored until you open the analyzer.'}
        </Text>
        <View style={{ marginTop: spacing.md }}>
          <Button label="Open USB analyzer" variant="secondary" onPress={() => setUsbOpen(true)} />
        </View>
      </InfoCard>

      <GridItem full>
      <View style={styles.row}>
        <Tile title="RAM">
          <RingGauge percent={status ? percent(ramUsed, status.totalRamBytes) : 0} />
          <Text style={[typography.label, styles.caption, { color: t.textMuted }]}>
            {status
              ? `${formatBytes(ramUsed)} of ${formatBytes(status.totalRamBytes)}`
              : '...'}
          </Text>
        </Tile>
        <Tile title="Storage">
          <RingGauge
            color={t.accent}
            percent={status ? percent(storageUsed, status.storageTotalBytes) : 0}
          />
          <Text style={[typography.label, styles.caption, { color: t.textMuted }]}>
            {status
              ? `${formatBytes(storageUsed)} of ${formatBytes(status.storageTotalBytes)}`
              : '...'}
          </Text>
        </Tile>
      </View>
      </GridItem>

      <InfoCard title="Battery">
        <MetricRow
          label="Level"
          value={status ? fromNullable(status.batteryPercent != null ? `${status.batteryPercent}%` : null) : PENDING}
        />
        <MetricRow
          label="Temperature"
          value={status ? fromNullable(status.batteryTempC != null ? formatTemperature(status.batteryTempC, tempUnit) : null) : PENDING}
        />
        <MetricRow label="State" value={status ? status.batteryStatus : PENDING} />
      </InfoCard>

      <InfoCard title="Processor and display">
        <MetricRow label="Chipset" value={info ? fromNullable(soc ?? info.hardware) : PENDING} />
        <MetricRow
          label="CPU cores"
          value={info ? `${info.cpuCores} (${info.is64Bit ? '64-bit' : '32-bit'})` : PENDING}
        />
        <MetricRow label="Primary ABI" value={info ? info.supportedAbis[0] ?? '-' : PENDING} />
        <MetricRow
          label="Resolution"
          value={info ? `${info.screenWidthPx} x ${info.screenHeightPx}` : PENDING}
        />
        <MetricRow
          label="Density"
          value={info ? `${info.densityDpi} dpi` : PENDING}
        />
        <MetricRow
          label="Refresh rate"
          value={info ? `${Math.round(info.refreshRateHz)} Hz` : PENDING}
        />
      </InfoCard>

      <InfoCard title="CPU load (estimated)">
        <Text style={[typography.display, { color: t.text }]}>
          {cpu.totalLoad != null ? `${Math.round(cpu.totalLoad)}%` : '--'}
        </Text>
        <LiveChart data={cpu.history} height={70} />
        {cpu.loadUnavailable ? (
          <MetricRow label="Load" value={{ available: false, reason: 'restrictedByAndroid' }} />
        ) : null}
        <View style={styles.freqGrid}>
          {cpu.sample?.cores.map(c => (
            <Text key={c.index} style={[typography.label, styles.freq, { color: t.textMuted }]}>
              {c.curKhz != null ? `${khzToMhz(c.curKhz)} MHz` : 'n/a'}
            </Text>
          ))}
        </View>
      </InfoCard>
    </Screen>
    <FullDiagnosisModal visible={diagnosisOpen} onClose={() => setDiagnosisOpen(false)} />
    <HealthHistoryModal visible={healthOpen} onClose={() => setHealthOpen(false)} focused={focused} />
    <ChargingAnalyzerModal visible={chargingOpen} onClose={() => setChargingOpen(false)} focused={focused} />
    <StorageAnalyzerModal visible={storageOpen} onClose={() => setStorageOpen(false)} focused={focused} />
    <NetworkAnalyzerModal visible={networkOpen} onClose={() => setNetworkOpen(false)} focused={focused} />
    <GpsAnalyzerModal visible={gpsOpen} onClose={() => setGpsOpen(false)} focused={focused} />
    <BluetoothAnalyzerModal visible={btOpen} onClose={() => setBtOpen(false)} focused={focused} />
    <NfcAnalyzerModal visible={nfcOpen} onClose={() => setNfcOpen(false)} focused={focused} />
    <UsbAnalyzerModal visible={usbOpen} onClose={() => setUsbOpen(false)} focused={focused} />
    </>
  );
}

function Tile({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={[styles.tile, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Text style={[typography.heading, { color: t.primary, marginBottom: spacing.sm }]}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.md },
  tile: {
    flex: 1,
    alignItems: 'center',
    borderRadius: radius.lg,
    borderWidth: borderWidth.thin,
    padding: spacing.lg,
  },
  caption: { marginTop: spacing.sm, textAlign: 'center' },
  freqGrid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.sm },
  freq: { width: '25%', paddingVertical: 2 },
});
