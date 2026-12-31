import React, { useMemo, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { FindingCard } from '../../components/FindingCard';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import { RingGauge } from '../../components/RingGauge';
import { Segmented } from '../../components/Segmented';
import { chartDomain, TrendChart } from '../../components/TrendChart';
import { breakdownSourceLabel, bytesToChartUnit, CRITICAL_AVAILABLE_PERCENT, LOW_AVAILABLE_PERCENT } from '../../core/storage';
import { STORAGE_LINE_JOIN_MAX_GAP_MS, StorageSnapshot, storagePoints } from '../../core/storageHistory';
import { storageInsights } from '../../core/storageInsights';
import { formatDateTime } from '../../core/format';
import { useBytesFormatter } from '../../hooks/useBytesFormatter';
import { describeStorageCapture, realStorageDeps, STORAGE_AUTO_INTERVALS, StorageDeps, useStorageInfo } from '../../hooks/useStorageInfo';
import { useSettingsStore } from '../../store/settingsStore';
import { useStorageStore } from '../../store/storageStore';
import { useTheme } from '../../theme/ThemeProvider';
import { borderWidth, radius, spacing, typography } from '../../theme/tokens';
import { ToolFrame } from './ToolFrame';

type Props = { onClose: () => void; focused?: boolean; deps?: StorageDeps };

const INTERVAL_OPTIONS = [
  { key: STORAGE_AUTO_INTERVALS[0], label: 'Every 15 min' },
  { key: STORAGE_AUTO_INTERVALS[1], label: 'Every hour' },
];
const SHOWN = 20;

/** Storage Analyzer: how full the internal storage is, what can honestly be broken down, history and careful insights. */
export function StorageAnalyzerTool({ onClose, focused = true, deps }: Props) {
  const t = useTheme();
  const fmt = useBytesFormatter();
  const unitSystem = useSettingsStore(s => s.unitSystem);
  const snapshots = useStorageStore(s => s.snapshots);
  const clearHistory = useStorageStore(s => s.clearHistory);
  const { reading, refresh, capture, busy, lastResult, auto } = useStorageInfo(focused, deps ?? realStorageDeps);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const { overview, breakdown } = reading;
  const insights = useMemo(
    () => (reading.status === 'loading' ? { findings: [], notes: [] } : storageInsights(overview, snapshots, { fmt: { bytes: fmt } })),
    [reading.status, overview, snapshots, fmt],
  );
  const picked = snapshots.find(s => s.id === pickedId) ?? null;
  const now = overview?.at ?? snapshots[0]?.at ?? 0;
  const conv = (b: number) => bytesToChartUnit(b, unitSystem);
  const unitName = unitSystem === 'binary' ? 'GiB' : 'GB';

  const confirmClear = () =>
    Alert.alert('Clear storage history?', 'This erases every saved storage snapshot on this phone. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: () => {
          clearHistory();
          setPickedId(null);
        },
      },
    ]);

  const stateWord = auto.running ? 'Recording now' : auto.enabled ? 'Paused (the screen or app is not in front)' : 'Off';

  return (
    <ToolFrame
      title="Storage analyzer"
      subtitle="How full is your phone?"
      howTo="Shows how much internal storage is used and free, using the numbers Android gives apps. It never looks at, opens, moves or deletes your files, and it needs no file permission."
      onClose={onClose}>
      {/* overview */}
      <InfoCard title="Storage overview">
        {reading.status === 'loading' ? (
          <Text style={[typography.body, { color: t.textMuted }]}>Reading the storage...</Text>
        ) : !overview ? (
          <>
            <Text style={[typography.body, { color: t.text }]}>
              {reading.status === 'error' ? `Storage could not be read: ${reading.error}` : 'The phone did not report a usable internal-storage size.'}
            </Text>
            <Text style={[typography.label, { color: t.textMuted, marginVertical: spacing.sm }]}>Nothing is estimated. You can try again.</Text>
          </>
        ) : (
          <>
            <View style={styles.ringRow}>
              <RingGauge percent={overview.internal.usedPercent} size={96} color={overview.internal.availablePercent < LOW_AVAILABLE_PERCENT ? t.warning : undefined} />
              <View style={styles.flex}>
                <Text style={[typography.title, { color: t.text }]} accessibilityLabel={`${overview.internal.usedPercent.toFixed(1)} percent used`}>
                  {`${overview.internal.usedPercent.toFixed(1)}% used`}
                </Text>
                <Text style={[typography.body, { color: t.textMuted }]}>{`${overview.internal.availablePercent.toFixed(1)}% available`}</Text>
              </View>
            </View>
            <MetricRow label="Total internal storage" value={fmt(overview.internal.totalBytes)} />
            <MetricRow label="Used" value={fmt(overview.internal.usedBytes)} />
            <MetricRow label="Available" value={fmt(overview.internal.availableBytes)} />
            <MetricRow label="File system" value={overview.filesystem ?? 'Unavailable'} />
            <MetricRow label="Measured" value={formatDateTime(overview.at)} />
            {overview.filesystem === null ? (
              <Text style={[typography.label, { color: t.textMuted }]}>Android does not let this app read the file system type on this phone.</Text>
            ) : null}
            <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
              {`Source: ${overview.internalSource === 'statfs' ? "StatFs on the phone's data partition" : "the data partition size from the Memory reading (StatFs)"}. Used = total - available. This is storage, not RAM, and it does not include the read-only system partition.`}
            </Text>
            {overview.settingsView ? (
              <View style={styles.block}>
                <Text style={[typography.heading, { color: t.text }]}>As Android Settings counts it</Text>
                <MetricRow label="Total" value={fmt(overview.settingsView.totalBytes)} />
                <MetricRow label="Used" value={fmt(overview.settingsView.usedBytes)} />
                <MetricRow label="Available" value={fmt(overview.settingsView.availableBytes)} />
                <Text style={[typography.label, { color: t.textMuted }]}>
                  Android's storage service reports a larger, rounded total that includes space the system keeps for itself, so these numbers differ from the ones above. Both are real readings from different Android sources.
                </Text>
              </View>
            ) : (
              <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>Android's storage service gave no second reading on this phone, so only the data partition is shown.</Text>
            )}
            {overview.removable.map((r, i) => (
              <View key={i} style={styles.block}>
                <Text style={[typography.heading, { color: t.text }]}>{`Removable storage ${overview.removable.length > 1 ? i + 1 : ''}`.trim()}</Text>
                <MetricRow label="Total" value={fmt(r.totalBytes)} />
                <MetricRow label="Used" value={`${fmt(r.usedBytes)} (${r.usedPercent.toFixed(1)}%)`} />
                <MetricRow label="Available" value={fmt(r.availableBytes)} />
              </View>
            ))}
          </>
        )}
        <View style={{ marginTop: spacing.md }}>
          <Button label="Refresh" variant="secondary" onPress={() => refresh().catch(() => {})} />
        </View>
      </InfoCard>

      {/* breakdown */}
      <InfoCard title="Storage breakdown">
        {breakdown.rows.length ? (
          <>
            {breakdown.rows.map(r => (
              <MetricRow key={r.key} label={r.label} value={fmt(r.bytes)} />
            ))}
            <MetricRow label="This app, total" value={fmt(breakdown.appTotalBytes ?? 0)} />
            {breakdown.source ? <Text style={[typography.label, { color: t.textMuted }]}>{`Source: ${breakdownSourceLabel[breakdown.source]}.`}</Text> : null}
          </>
        ) : (
          <Text style={[typography.body, { color: t.textMuted }]}>{`This app's own storage is unavailable. ${breakdown.appReason ?? ''}`}</Text>
        )}
        <Text style={[typography.label, { color: t.text, marginTop: spacing.md }]}>This is not a full breakdown of your storage. Not shown:</Text>
        {breakdown.unavailable.map(g => (
          <View key={g.label} style={styles.gap}>
            <MetricRow label={g.label} value="Unavailable" />
            <Text style={[typography.label, { color: t.textMuted }]}>{g.reason}</Text>
          </View>
        ))}
      </InfoCard>

      {/* insights */}
      <InfoCard title="Storage insights">
        <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.sm }]}>
          {`Informational only. "Low" means under ${LOW_AVAILABLE_PERCENT}% free and "critical" under ${CRITICAL_AVAILABLE_PERCENT}% free; these are this app's own limits, not signs of a fault.`}
        </Text>
        {insights.findings.length ? (
          <View style={styles.list}>
            {insights.findings.map(f => (
              <FindingCard key={f.id} f={f} />
            ))}
          </View>
        ) : null}
        {insights.notes.map(n => (
          <Text key={n} style={[typography.body, { color: t.textMuted, marginTop: spacing.xs }]}>
            {n}
          </Text>
        ))}
      </InfoCard>

      {/* history */}
      <InfoCard title="Storage history">
        <Button label={busy ? 'Saving...' : 'Take snapshot'} onPress={() => capture('manual').catch(() => {})} disabled={busy || !overview} />
        {lastResult ? <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>{describeStorageCapture(lastResult)}</Text> : null}
        <View style={[styles.switchRow, { marginTop: spacing.md }]}>
          <View style={styles.flex}>
            <Text style={[typography.heading, { color: t.text }]}>Automatic recording</Text>
            <Text style={[typography.label, { color: t.textMuted }]}>{`Status: ${stateWord}`}</Text>
          </View>
          <Switch value={auto.enabled} onValueChange={auto.setEnabled} accessibilityLabel="Automatic storage recording" trackColor={{ false: t.surfaceAlt, true: t.primary }} />
        </View>
        {auto.enabled ? (
          <View style={{ marginTop: spacing.sm }}>
            <Segmented options={INTERVAL_OPTIONS} selected={auto.intervalMs} onSelect={auto.setIntervalMs} />
          </View>
        ) : null}
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          Off every time this screen opens. When on, it records only while this screen is open and the app is in front, and stops at once when you leave. It never runs in the background. Repeated records with no change are skipped.
        </Text>

        <Text style={[typography.heading, { color: t.text, marginTop: spacing.md }]}>{`Saved snapshots (${snapshots.length} of 100)`}</Text>
        {snapshots.length === 0 ? (
          <Text style={[typography.body, { color: t.textMuted }]}>No snapshots yet. Tap Take snapshot to save the current reading.</Text>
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
          <Button label="Clear storage history" variant="danger" onPress={confirmClear} disabled={snapshots.length === 0} />
        </View>
      </InfoCard>

      {/* charts */}
      <ChartCard title={`Used storage (${unitName})`} metric="usedBytes" now={now} snapshots={snapshots} conv={conv} unit={unitName} />
      <ChartCard title={`Available storage (${unitName})`} metric="availableBytes" now={now} snapshots={snapshots} conv={conv} unit={unitName} />
      <ChartCard title="Storage used (%)" metric="usedPercent" now={now} snapshots={snapshots} conv={conv} unit="%" fixed />
    </ToolFrame>
  );
}

function ChartCard({
  title,
  metric,
  now,
  snapshots,
  conv,
  unit,
  fixed,
}: {
  title: string;
  metric: 'usedBytes' | 'availableBytes' | 'usedPercent';
  now: number;
  snapshots: StorageSnapshot[];
  conv: (b: number) => number;
  unit: string;
  fixed?: boolean;
}) {
  const t = useTheme();
  const points = useMemo(() => storagePoints(snapshots, metric, now || Date.now(), conv), [snapshots, metric, now, conv]);
  const round = (v: number) => (Math.round(v * 100) / 100).toString();
  const last = points[points.length - 1];
  const domain = chartDomain(points.map(p => p.value), fixed ? [0, 100] : undefined, fixed ? 10 : 1);
  return (
    <InfoCard title={title}>
      {points.length === 0 ? (
        <Text style={[typography.body, { color: t.textMuted }]}>No snapshots yet, so there is nothing to draw.</Text>
      ) : (
        <>
          <Text style={[typography.title, { color: t.text }]}>{`${round(last.value)}${unit === '%' ? '%' : ` ${unit}`}`}</Text>
          <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.sm }]}>{`latest, ${formatDateTime(last.at)}`}</Text>
          <TrendChart
            points={points}
            domain={domain}
            maxGapMs={STORAGE_LINE_JOIN_MAX_GAP_MS}
            accessibilityLabel={`${title} chart. ${points.length} snapshot${points.length === 1 ? '' : 's'}, latest ${round(last.value)} ${unit}.`}
          />
          {points.length >= 2 ? (
            <View style={styles.axis}>
              <Text style={[typography.label, { color: t.textMuted }]}>{formatDateTime(points[0].at)}</Text>
              <Text style={[typography.label, { color: t.textMuted }]}>{formatDateTime(last.at)}</Text>
            </View>
          ) : (
            <Text style={[typography.body, { color: t.textMuted }]}>One snapshot is a single dot. Save another later to see a line.</Text>
          )}
          <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
            Each dot is a real saved snapshot at its real time. A line is not drawn across a gap of more than 7 days, and nothing is filled in between snapshots.
          </Text>
        </>
      )}
    </InfoCard>
  );
}

function SnapshotRow({ s, selected, onPress }: { s: StorageSnapshot; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  const fmt = useBytesFormatter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`Snapshot ${formatDateTime(s.at)}`}
      onPress={onPress}
      style={[styles.snap, { borderColor: selected ? t.primary : t.border }]}>
      <Text style={[typography.heading, { color: t.text }]}>{formatDateTime(s.at)}</Text>
      <Text style={[typography.body, { color: t.text }]}>{`${s.usedPercent.toFixed(1)}% used, ${fmt(s.availableBytes)} available`}</Text>
      <Text style={[typography.label, { color: t.textMuted }]}>{s.source === 'auto' ? 'Automatic' : 'Manual'}</Text>
    </Pressable>
  );
}

function SnapshotDetail({ s }: { s: StorageSnapshot }) {
  const t = useTheme();
  const fmt = useBytesFormatter();
  const opt = (v: number | null) => (v === null ? 'Unavailable' : fmt(v));
  return (
    <View style={{ marginTop: spacing.md }}>
      <Text style={[typography.heading, { color: t.primary, marginBottom: spacing.xs }]}>Selected snapshot</Text>
      <MetricRow label="Saved" value={formatDateTime(s.at)} />
      <MetricRow label="How" value={s.source === 'auto' ? 'Automatic recording' : 'Take snapshot'} />
      <MetricRow label="Total" value={fmt(s.totalBytes)} />
      <MetricRow label="Used" value={`${fmt(s.usedBytes)} (${s.usedPercent.toFixed(1)}%)`} />
      <MetricRow label="Available" value={`${fmt(s.availableBytes)} (${s.availablePercent.toFixed(1)}%)`} />
      <MetricRow label="This app (code)" value={opt(s.appCodeBytes)} />
      <MetricRow label="This app (data)" value={opt(s.appDataBytes)} />
      <MetricRow label="This app (cache)" value={opt(s.appCacheBytes)} />
      {!s.categories.available ? (
        <Text style={[typography.label, { color: t.textMuted }]}>{`This app's own storage was not measured. ${s.categories.reason ?? ''}`}</Text>
      ) : null}
    </View>
  );
}

/** Opens the analyzer full-screen over the tab bar (used by the Dashboard card). */
export function StorageAnalyzerModal({ visible, onClose, focused = true }: { visible: boolean; onClose: () => void; focused?: boolean }) {
  const t = useTheme();
  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={[styles.flex, { backgroundColor: t.background }]}>{visible ? <StorageAnalyzerTool onClose={onClose} focused={focused} /> : null}</View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  ringRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, marginBottom: spacing.md },
  block: { marginTop: spacing.md, gap: spacing.xs },
  gap: { marginTop: spacing.xs },
  list: { gap: spacing.md },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
  snap: { borderWidth: borderWidth.thin, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
});
