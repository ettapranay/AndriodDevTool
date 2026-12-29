import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { Button } from '../components/Button';
import { InfoCard } from '../components/InfoCard';
import { LiveChart } from '../components/LiveChart';
import { MetricRow } from '../components/MetricRow';
import { RingGauge } from '../components/RingGauge';
import { Screen } from '../components/Screen';
import { formatDuration, formatPatchDate, percent } from '../core/format';
import { useBytesFormatter } from '../hooks/useBytesFormatter';
import { fromNullable, Readable } from '../core/readable';
import { khzToMhz } from '../core/cpu';
import { useCpuMonitor } from '../hooks/useCpuMonitor';
import { useLiveStatus, useStaticInfo } from '../hooks/useDeviceInfo';
import { useTheme } from '../theme/ThemeProvider';
import { radius, spacing, typography } from '../theme/tokens';
import { formatTemperature } from '../core/settings';
import { useMenuStore } from '../store/menuStore';
import { useSettingsStore } from '../store/settingsStore';
import { FullDiagnosisModal } from './FullDiagnosisScreen';
import { HealthHistoryModal } from './HealthHistoryScreen';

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

  // The side menu's "Health history" item. Handled only while the Dashboard is in front, so it is never opened behind another tab.
  const intent = useMenuStore(s => s.intent);
  const clearIntent = useMenuStore(s => s.clearIntent);
  useEffect(() => {
    if (intent?.kind === 'dashboard' && focused) {
      if (intent.id === 'health') setHealthOpen(true);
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
    <Screen title="Dashboard" subtitle="Live overview of this device">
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
    <FullDiagnosisModal visible={diagnosisOpen} onClose={() => setDiagnosisOpen(false)} />
    <HealthHistoryModal visible={healthOpen} onClose={() => setHealthOpen(false)} focused={focused} />
    </Screen>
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
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.lg,
  },
  caption: { marginTop: spacing.sm, textAlign: 'center' },
  freqGrid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.sm },
  freq: { width: '25%', paddingVertical: 2 },
});
