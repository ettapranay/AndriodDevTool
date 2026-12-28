import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { InfoCard } from '../../components/InfoCard';
import { LiveChart } from '../../components/LiveChart';
import { MetricRow } from '../../components/MetricRow';
import { RingGauge } from '../../components/RingGauge';
import { StackedBar } from '../../components/StackedBar';
import { buildRamBreakdown, buildStorage, buildSwap, volumeLabel } from '../../core/memory';
import { fromNullable, unavailable } from '../../core/readable';
import { useBytesFormatter } from '../../hooks/useBytesFormatter';
import { useMemoryMonitor } from '../../hooks/useMemoryMonitor';
import { useTheme } from '../../theme/ThemeProvider';
import { spacing, typography } from '../../theme/tokens';
import { useSettingsStore } from '../../store/settingsStore';

export function MemoryTab({ active }: { active: boolean }) {
  const refreshMs = useSettingsStore(s => s.refreshMs);
  const t = useTheme();
  const fmt = useBytesFormatter();
  const { info, usedHistory, error } = useMemoryMonitor(refreshMs, active);

  if (error) {
    return (
      <InfoCard title="Could not read memory information">
        <Text style={[typography.body, { color: t.danger }]}>{error}</Text>
      </InfoCard>
    );
  }
  if (!info) {
    return (
      <InfoCard title="Memory">
        <Text style={[typography.body, { color: t.textMuted }]}>Reading memory...</Text>
      </InfoCard>
    );
  }

  const ram = buildRamBreakdown(info);
  const swap = buildSwap(info);
  const p = info.procMeminfoKb;
  const kb = (key: string) => (p && p[key] != null ? fmt(p[key] * 1024) : null);

  return (
    <>
      <InfoCard title="RAM">
        <View style={styles.ringRow}>
          <RingGauge percent={ram.usedPercent} size={96} />
          <View style={styles.ringText}>
            <Text style={[typography.title, { color: t.text }]}>{fmt(ram.usedBytes)} used</Text>
            <Text style={[typography.body, { color: t.textMuted }]}>of {fmt(ram.totalBytes)} total</Text>
            <Text style={[typography.body, { color: info.lowMemory ? t.danger : t.success, marginTop: 4 }]}>
              {info.lowMemory ? 'System is low on memory' : 'Memory level is healthy'}
            </Text>
          </View>
        </View>
        <View style={styles.gap}>
          <StackedBar
            segments={[
              { label: 'In use', value: ram.usedBytes, color: t.primary, display: fmt(ram.usedBytes) },
              ...(ram.detailed
                ? [{ label: 'Cached', value: ram.cachedBytes, color: t.accent, display: fmt(ram.cachedBytes) }]
                : []),
              { label: 'Free', value: ram.freeBytes, color: t.border, display: fmt(ram.freeBytes) },
            ]}
          />
        </View>
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          Cached memory counts as available: Android frees it instantly when an app needs it, so a
          "full" RAM bar is normal.
        </Text>
      </InfoCard>

      <InfoCard title="RAM usage over time">
        <Text style={[typography.display, { color: t.text }]}>{ram.usedPercent}%</Text>
        <LiveChart data={usedHistory} />
      </InfoCard>

      <InfoCard title="Details">
        <MetricRow label="Total" value={fmt(ram.totalBytes)} />
        <MetricRow label="Available" value={fmt(ram.availableBytes)} />
        <MetricRow label="Used" value={`${fmt(ram.usedBytes)} (${ram.usedPercent}%)`} />
        <MetricRow label="Free (unused)" value={fromNullable(ram.detailed ? fmt(ram.freeBytes) : null, 'restrictedByAndroid')} />
        <MetricRow label="Cached" value={fromNullable(kb('Cached'), 'restrictedByAndroid')} />
        <MetricRow label="Buffers" value={fromNullable(kb('Buffers'), 'restrictedByAndroid')} />
        <MetricRow label="Shared memory" value={fromNullable(kb('Shmem'), 'restrictedByAndroid')} />
        <MetricRow label="Low-memory threshold" value={fmt(info.lowMemoryThresholdBytes)} />
        <MetricRow label="Low-RAM device" value={info.isLowRamDevice ? 'Yes' : 'No'} />
      </InfoCard>

      <InfoCard title="Swap (compressed RAM)">
        {swap == null ? (
          <MetricRow label="Swap" value={unavailable('restrictedByAndroid')} />
        ) : swap.totalBytes === 0 ? (
          <MetricRow label="Swap" value="Not enabled on this device" />
        ) : (
          <>
            <View style={styles.ringRow}>
              <RingGauge percent={swap.usedPercent} size={76} color={t.warning} />
              <View style={styles.ringText}>
                <Text style={[typography.heading, { color: t.text }]}>{fmt(swap.usedBytes)} used</Text>
                <Text style={[typography.body, { color: t.textMuted }]}>of {fmt(swap.totalBytes)}</Text>
              </View>
            </View>
            <MetricRow label="Free" value={fmt(swap.freeBytes)} />
          </>
        )}
      </InfoCard>

      <InfoCard title="Storage">
        {info.volumes.length === 0 ? (
          <MetricRow label="Storage" value={unavailable('restrictedByAndroid')} />
        ) : (
          info.volumes.map((vol, i) => {
            const s = buildStorage(vol);
            return (
              <View key={`${vol.kind}-${i}`} style={i > 0 ? styles.volume : undefined}>
                <View style={styles.ringRow}>
                  <RingGauge percent={s.usedPercent} size={76} color={t.accent} />
                  <View style={styles.ringText}>
                    <Text style={[typography.heading, { color: t.text }]}>{volumeLabel[s.kind]}</Text>
                    <Text style={[typography.body, { color: t.textMuted }]}>
                      {fmt(s.usedBytes)} used of {fmt(s.totalBytes)}
                    </Text>
                    <Text style={[typography.body, { color: t.textMuted }]}>{fmt(s.availableBytes)} free</Text>
                  </View>
                </View>
              </View>
            );
          })
        )}
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          Totals are the space apps can actually use. A phone sold as 64 GB shows less here because
          part of the flash is reserved for the system and Android itself. A per-category breakdown
          (photos, apps...) needs special access that normal apps cannot get, so it is not shown.
        </Text>
      </InfoCard>

      <InfoCard title="This app">
        <MetricRow label="Memory in use (PSS)" value={fmt(info.thisApp.pssKb * 1024)} />
        <MetricRow
          label="Java heap"
          value={`${fmt(info.thisApp.javaHeapUsedBytes)} of ${fmt(info.thisApp.javaHeapMaxBytes)}`}
        />
        <MetricRow label="Per-app heap limit" value={`${info.appHeapLimitMb} MB`} />
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          Android does not let apps see how much memory other apps use.
        </Text>
      </InfoCard>
    </>
  );
}

const styles = StyleSheet.create({
  ringRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  ringText: { flex: 1 },
  gap: { marginTop: spacing.md },
  note: { marginTop: spacing.sm },
  volume: { marginTop: spacing.lg },
});
