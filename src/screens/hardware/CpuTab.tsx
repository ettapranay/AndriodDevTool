import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Chip, ChipRow } from '../../components/Chip';
import { InfoCard } from '../../components/InfoCard';
import { LiveChart } from '../../components/LiveChart';
import { MetricRow } from '../../components/MetricRow';
import { buildClusters, coreName, khzToMhz } from '../../core/cpu';
import { fromNullable, Readable, unavailable } from '../../core/readable';
import { useCpuMonitor, useCpuStatic } from '../../hooks/useCpuMonitor';
import { useStaticInfo } from '../../hooks/useDeviceInfo';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, spacing, typography } from '../../theme/tokens';
import { useSettingsStore } from '../../store/settingsStore';

const PENDING: Readable<string> = unavailable('notReported');

export function CpuTab({ active }: { active: boolean }) {
  const refreshMs = useSettingsStore(s => s.refreshMs);
  const t = useTheme();
  const { info: device } = useStaticInfo();
  const { info: cpu, error: staticError } = useCpuStatic();
  const monitor = useCpuMonitor(refreshMs, active);

  const clusters = useMemo(() => (cpu ? buildClusters(cpu.cores) : []), [cpu]);

  if (staticError) {
    return (
      <InfoCard title="Could not read CPU information">
        <Text style={[typography.body, { color: t.danger }]}>{staticError}</Text>
      </InfoCard>
    );
  }

  const soc = device ? [device.socManufacturer, device.socModel].filter(Boolean).join(' ') : '';
  const governors = cpu ? [...new Set(cpu.cores.map(c => c.governor).filter(Boolean))] : [];
  const load = monitor.totalLoad;

  return (
    <>
      <InfoCard title="Processor">
        <MetricRow label="Chipset" value={device ? fromNullable(soc || device.hardware) : PENDING} />
        <MetricRow label="Cores" value={cpu ? String(cpu.cores.length) : PENDING} />
        <MetricRow
          label="Architecture"
          value={cpu ? (cpu.is64Bit ? '64-bit' : '32-bit') : PENDING}
        />
        <MetricRow
          label="Governor"
          value={cpu ? fromNullable(governors.join(', ') || null, 'blockedByManufacturer') : PENDING}
        />
        {clusters.length > 0 && (
          <View style={styles.clusters}>
            {clusters.map(c => (
              <View key={c.key} style={[styles.cluster, { backgroundColor: t.surfaceAlt }]}>
                <Text style={[typography.body, { color: t.text, fontWeight: '600' }]}>
                  {c.coreIndexes.length} x {c.name ?? 'Unknown core type'}
                </Text>
                <Text style={[typography.body, { color: t.textMuted }]}>
                  {c.minKhz != null && c.maxKhz != null
                    ? `${khzToMhz(c.minKhz)} - ${khzToMhz(c.maxKhz)} MHz`
                    : 'Frequency range unavailable'}
                </Text>
              </View>
            ))}
          </View>
        )}
      </InfoCard>

      <InfoCard title="CPU load">
        <Text style={[typography.display, { color: t.text }]}>
          {load != null ? `${Math.round(load)}%` : '--'}
        </Text>
        <LiveChart data={monitor.history} />
        {monitor.loadUnavailable ? (
          <MetricRow label="Load" value={unavailable('restrictedByAndroid')} />
        ) : (
          <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
            Estimated from each core's idle time. Android does not let apps read the system CPU
            counters (/proc/stat), so this is an approximation, not an exact figure.
          </Text>
        )}
        {monitor.error ? (
          <Text style={[typography.label, { color: t.danger }]}>{monitor.error}</Text>
        ) : null}
      </InfoCard>

      <InfoCard title="Cores">
        {cpu?.cores.map(core => {
          const sampleCore = monitor.sample?.cores.find(c => c.index === core.index);
          const coreLoad = monitor.coreLoads[core.index];
          const mhz = sampleCore?.curKhz != null ? khzToMhz(sampleCore.curKhz) : null;
          const pct = coreLoad != null ? Math.round(coreLoad) : null;
          return (
            <View key={core.index} style={styles.coreRow}>
              <View style={styles.coreTitle}>
                <Text style={[typography.body, { color: t.text, fontWeight: '600' }]}>
                  CPU {core.index}
                </Text>
                <Text style={[typography.label, { color: t.textMuted }]}>
                  {coreName(core.implementer, core.part) ?? 'Unknown type'}
                </Text>
              </View>
              <View style={[styles.barTrack, { backgroundColor: t.surfaceAlt }]}>
                <View
                  style={[
                    styles.barFill,
                    { backgroundColor: t.primary, width: `${pct ?? 0}%` },
                  ]}
                />
              </View>
              <View style={styles.coreValues}>
                <Text style={[typography.body, { color: t.text, fontWeight: '600' }]}>
                  {mhz != null ? `${mhz} MHz` : 'n/a'}
                </Text>
                <Text style={[typography.label, { color: t.textMuted }]}>
                  {pct != null ? `${pct}%` : '--'}
                </Text>
              </View>
            </View>
          );
        })}
        {!cpu && <Text style={[typography.body, { color: t.textMuted }]}>Reading cores...</Text>}
      </InfoCard>

      <InfoCard title="Instruction sets">
        <Text style={[typography.label, styles.sub, { color: t.textMuted }]}>Supported ABIs</Text>
        {cpu ? <ChipRow labels={cpu.supportedAbis} /> : <Chip label="..." />}
        <Text style={[typography.label, styles.sub, { color: t.textMuted }]}>CPU features</Text>
        {cpu && cpu.features.length > 0 ? (
          <ChipRow labels={cpu.features} />
        ) : cpu ? (
          <MetricRow label="Features" value={unavailable('blockedByManufacturer')} />
        ) : null}
      </InfoCard>

      <InfoCard title="Temperature">
        {/* /sys/class/thermal is blocked for apps; we never show a made-up CPU temperature. */}
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          Thermal headroom is Android's forecast of how close the device is to throttling: 0 is
          cool, 1.0 means throttling is about to begin.
        </Text>
        <MetricRow label="CPU temperature" value={unavailable('restrictedByAndroid')} />
        <MetricRow
          label="Thermal status"
          value={
            monitor.sample
              ? fromNullable(monitor.sample.thermalStatus, 'requiresNewerAndroid')
              : PENDING
          }
        />
        <MetricRow
          label="Thermal headroom"
          value={
            monitor.sample
              ? fromNullable(
                  monitor.sample.thermalHeadroom != null
                    ? monitor.sample.thermalHeadroom.toFixed(2)
                    : null,
                  'notSupportedByHardware',
                )
              : PENDING
          }
        />
      </InfoCard>
    </>
  );
}

const styles = StyleSheet.create({
  clusters: { gap: spacing.sm, marginTop: spacing.sm },
  cluster: { borderRadius: radius.md, padding: spacing.md },
  note: { marginTop: spacing.sm },
  sub: { marginTop: spacing.sm, marginBottom: spacing.xs },
  coreRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xs + 2 },
  coreTitle: { width: 86 },
  barTrack: { flex: 1, height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: radius.pill },
  coreValues: { width: 72, alignItems: 'flex-end' },
});
