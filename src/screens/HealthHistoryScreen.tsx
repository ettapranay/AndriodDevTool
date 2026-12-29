import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Modal, StyleSheet, Switch, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { InfoCard } from '../components/InfoCard';
import { MetricRow } from '../components/MetricRow';
import { Screen } from '../components/Screen';
import { Segmented } from '../components/Segmented';
import { chartDomain, TrendChart } from '../components/TrendChart';
import { healthLabel, statusLabel as chargeLabel } from '../core/battery';
import { CheckStatus, CHECKS, checkStatusLabel } from '../core/diagnosis';
import { formatDateTime, formatDuration } from '../core/format';
import {
  filterRange,
  Finding,
  FindingSeverity,
  HEALTH_LIMIT,
  HealthSnapshot,
  HistoryRange,
  NumericMetric,
  smartFindings,
  summarizeTrends,
  toReadable,
} from '../core/health';
import { fromNullable, Readable } from '../core/readable';
import { formatTemperature } from '../core/settings';
import { AUTO_INTERVALS, describeCapture, HealthDeps, realDeps, useHealthSnapshot } from '../hooks/useHealthSnapshot';
import { useHealthStore } from '../store/healthStore';
import { useSettingsStore } from '../store/settingsStore';
import { Palette } from '../theme/colors';
import { useTheme } from '../theme/ThemeProvider';
import { radius, spacing, typography } from '../theme/tokens';

const RANGES: { key: HistoryRange; label: string }[] = [
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: 'all', label: 'All' },
];
const RANGE_WORDS: Record<HistoryRange, string> = { '7d': 'the last 7 days', '30d': 'the last 30 days', all: 'all saved time' };

const INTERVAL_OPTIONS = [
  { key: AUTO_INTERVALS[0], label: '15 min' },
  { key: AUTO_INTERVALS[1], label: '1 hour' },
];

/** Severity always has a symbol and a word, never colour alone. */
const SEVERITY: Record<FindingSeverity, { mark: string; word: string }> = {
  info: { mark: 'i', word: 'Note' },
  warning: { mark: '!', word: 'Warning' },
  serious: { mark: '✕', word: 'Needs attention' },
};
const severityColor = (t: Palette, s: FindingSeverity) => (s === 'serious' ? t.danger : s === 'warning' ? t.warning : t.primary);

const CHECK_MARK: Record<CheckStatus, string> = { passed: '✓', warning: '!', failed: '✕', unavailable: '–' };
const checkColor = (t: Palette, s: CheckStatus) => (s === 'passed' ? t.success : s === 'warning' ? t.warning : s === 'failed' ? t.danger : t.textMuted);

type TrendSpec = { metric: NumericMetric; title: string; unit: 'percent' | 'temp'; fixed?: [number, number]; about: string };
const TRENDS: TrendSpec[] = [
  { metric: 'batteryPercent', title: 'Battery level', unit: 'percent', fixed: [0, 100], about: 'How full the battery was at each reading. It goes up and down with charging, so it is not a health measure.' },
  { metric: 'batteryTempC', title: 'Battery temperature', unit: 'temp', about: 'The battery temperature Android reported at each reading.' },
  { metric: 'ramAvailablePercent', title: 'RAM available', unit: 'percent', fixed: [0, 100], about: 'How much of the memory was free at each reading. It changes all the time as apps come and go.' },
  { metric: 'storageUsedPercent', title: 'Internal storage used', unit: 'percent', fixed: [0, 100], about: 'How full the internal storage was at each reading.' },
];

const THERMAL_LABEL: Record<string, string> = {
  none: 'Normal (no heat limiting)',
  light: 'Light',
  moderate: 'Moderate',
  severe: 'Severe',
  critical: 'Critical',
  emergency: 'Emergency',
  shutdown: 'Shutdown',
};
const num = (v: number | null, f: (n: number) => string): Readable<string> => fromNullable(v === null ? null : f(v));

function CurrentHealth({ latest, tempUnit }: { latest: HealthSnapshot; tempUnit: 'celsius' | 'fahrenheit' }) {
  const t = useTheme();
  const rd = <K extends Parameters<typeof toReadable>[1]>(key: K) => toReadable(latest, key);
  const mapped = <V,>(r: Readable<V>, f: (v: V) => string): Readable<string> => (r.available ? { available: true, value: f(r.value) } : r);
  return (
    <InfoCard title="Current health">
      <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.sm }]}>
        {`From the latest saved snapshot, taken ${formatDateTime(latest.at)}.`}
      </Text>
      <MetricRow label="Battery level" value={mapped(rd('batteryPercent'), v => `${v}%`)} />
      <MetricRow label="Charging state" value={mapped(rd('chargeStatus'), v => chargeLabel[v])} />
      <MetricRow label="Battery health (reported by Android)" value={mapped(rd('batteryHealth'), v => healthLabel[v])} />
      <MetricRow label="Battery temperature" value={mapped(rd('batteryTempC'), v => formatTemperature(v, tempUnit))} />
      <MetricRow label="Battery voltage" value={mapped(rd('batteryVoltageMv'), v => `${(v / 1000).toFixed(2)} V`)} />
      <MetricRow label="State of health (reported by the phone)" value={mapped(rd('sohPercent'), v => `${v}%`)} />
      <MetricRow label="Charge cycles (reported by the phone)" value={mapped(rd('cycleCount'), v => String(v))} />
      <MetricRow label="Estimated full capacity (an estimate)" value={mapped(rd('estCapacityMah'), v => `${v} mAh`)} />
      <MetricRow label="RAM available" value={num(latest.ramAvailablePercent, v => `${v}%`)} />
      <MetricRow label="Android low-memory signal" value={mapped(rd('lowMemory'), v => (v ? 'Low memory' : 'Normal'))} />
      <MetricRow label="Internal storage used" value={num(latest.storageUsedPercent, v => `${v}%`)} />
      <MetricRow label="Thermal status (Android's own label)" value={mapped(rd('thermal'), v => THERMAL_LABEL[v] ?? v)} />
    </InfoCard>
  );
}

function TrendCard({
  spec,
  list,
  tempUnit,
}: {
  spec: TrendSpec;
  list: HealthSnapshot[];
  tempUnit: 'celsius' | 'fahrenheit';
}) {
  const t = useTheme();
  const tr = useMemo(() => summarizeTrends(list, spec.metric), [list, spec.metric]);
  const fmt = (v: number) => (spec.unit === 'temp' ? formatTemperature(v, tempUnit) : `${Math.round(v * 10) / 10}%`);
  // A temperature chart is drawn in the user's unit so the axis matches the numbers beside it.
  const points = useMemo(
    () => (spec.unit === 'temp' && tempUnit === 'fahrenheit' ? tr.points.map(p => ({ at: p.at, value: p.value * 1.8 + 32 })) : tr.points),
    [tr.points, spec.unit, tempUnit],
  );
  const domain = chartDomain(
    points.map(p => p.value),
    spec.fixed,
  );
  const summary = tr.latest
    ? `Latest ${fmt(tr.latest.value)} (${formatDateTime(tr.latest.at)}). Lowest ${fmt(tr.min!)}, highest ${fmt(tr.max!)}, from ${tr.withValue} reading${tr.withValue === 1 ? '' : 's'}.`
    : 'No readings yet.';
  return (
    <InfoCard title={spec.title}>
      {tr.latest ? (
        <>
          <Text style={[typography.title, { color: t.text }]}>{fmt(tr.latest.value)}</Text>
          <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.sm }]}>{`latest, ${formatDateTime(tr.latest.at)}`}</Text>
        </>
      ) : null}
      {tr.enough || tr.withValue === 1 ? (
        <>
          <TrendChart
            points={points}
            domain={domain}
            accessibilityLabel={`${spec.title} chart. ${summary}`}
            color={spec.metric === 'batteryTempC' ? t.warning : undefined}
          />
          {tr.first && tr.latest && tr.enough ? (
            <View style={styles.axis}>
              <Text style={[typography.label, { color: t.textMuted }]}>{formatDateTime(tr.first.at)}</Text>
              <Text style={[typography.label, { color: t.textMuted }]}>{formatDateTime(tr.latest.at)}</Text>
            </View>
          ) : null}
        </>
      ) : null}
      {tr.note ? <Text style={[typography.body, { color: t.textMuted }]}>{tr.note}</Text> : null}
      {tr.withValue ? (
        <>
          <MetricRow label="Lowest" value={fmt(tr.min!)} />
          <MetricRow label="Highest" value={fmt(tr.max!)} />
          <MetricRow label="Readings" value={String(tr.withValue)} />
        </>
      ) : null}
      {tr.missing > 0 ? (
        <Text style={[typography.label, { color: t.textMuted }]}>
          {`${tr.missing} saved snapshot${tr.missing === 1 ? ' has' : 's have'} no value for this, so ${tr.missing === 1 ? 'it is' : 'they are'} left out (not filled in).`}
        </Text>
      ) : null}
      {tr.change !== null ? (
        <Text style={[typography.label, { color: t.textMuted }]}>
          {`Change from first to latest reading: ${tr.change > 0 ? '+' : ''}${spec.unit === 'temp' ? `${tr.change} °C` : `${tr.change} points`}.`}
        </Text>
      ) : null}
      <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>{spec.about}</Text>
    </InfoCard>
  );
}

function FindingCard({ f }: { f: Finding }) {
  const t = useTheme();
  const s = SEVERITY[f.severity];
  const c = severityColor(t, f.severity);
  return (
    <View style={[styles.finding, { borderColor: c, backgroundColor: t.surface }]} accessibilityLabel={`${s.word}: ${f.title}`}>
      <View style={[styles.badge, { borderColor: c }]}>
        <Text style={[typography.label, { color: c }]}>{`${s.mark} ${s.word}`}</Text>
      </View>
      <Text style={[typography.heading, { color: t.text, marginTop: spacing.xs }]}>{f.title}</Text>
      <Text style={[typography.body, { color: t.text, marginTop: spacing.xs }]}>{f.explanation}</Text>
      {f.evidence.map(e => (
        <MetricRow key={e.label} label={e.label} value={e.value} />
      ))}
      <Text style={[typography.label, { color: t.textMuted }]}>{`Based on ${f.records} reading${f.records === 1 ? '' : 's'}${f.window && f.window.from !== f.window.to ? `, ${formatDateTime(f.window.from)} to ${formatDateTime(f.window.to)}` : ''}.`}</Text>
      {f.limitations.map(l => (
        <Text key={l} style={[typography.label, { color: t.textMuted, marginTop: spacing.xs }]}>{`Limit: ${l}`}</Text>
      ))}
    </View>
  );
}

const DIAGNOSIS_SHOWN = 10;

function DiagnosisHistory({ list }: { list: HealthSnapshot[] }) {
  const t = useTheme();
  const runs = list.filter(s => s.diagnosis);
  return (
    <InfoCard title="Diagnosis history">
      {runs.length === 0 ? (
        <Text style={[typography.body, { color: t.textMuted }]}>
          No full diagnosis has been saved in this period. Run one from the Dashboard (Full diagnosis); a finished run is added here automatically.
        </Text>
      ) : (
        <>
          {runs.slice(0, DIAGNOSIS_SHOWN).map(s => {
            const d = s.diagnosis!;
            const c = checkColor(t, d.overall);
            const flagged = CHECKS.filter(ch => {
              const st = d.checks[ch.id];
              return st !== undefined && st !== 'passed';
            }).map(ch => `${ch.title} (${checkStatusLabel[d.checks[ch.id]!].toLowerCase()})`);
            return (
              <View key={s.at} style={[styles.runRow, { borderColor: t.border }]}>
                <Text style={[typography.heading, { color: t.text }]}>{formatDateTime(s.at)}</Text>
                <Text style={[typography.body, { color: c }]}>{`${CHECK_MARK[d.overall]} ${checkStatusLabel[d.overall]}`}</Text>
                <Text style={[typography.body, { color: t.text }]}>
                  {`${d.counts.passed} passed · ${d.counts.warning} warning · ${d.counts.failed} failed · ${d.counts.unavailable} unavailable`}
                </Text>
                <Text style={[typography.label, { color: t.textMuted }]}>
                  {flagged.length ? `Not passed: ${flagged.join(', ')}.` : 'Every check passed or had nothing to flag.'}
                </Text>
                <Text style={[typography.label, { color: t.textMuted }]}>{`Took ${formatDuration(d.durationMs)}.`}</Text>
              </View>
            );
          })}
          {runs.length > DIAGNOSIS_SHOWN ? (
            <Text style={[typography.label, { color: t.textMuted }]}>{`Showing the newest ${DIAGNOSIS_SHOWN} of ${runs.length}.`}</Text>
          ) : null}
        </>
      )}
      <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
        Only the summary is kept, so an old run cannot be reopened in detail. Run a new full diagnosis from the Dashboard to see every reading.
      </Text>
    </InfoCard>
  );
}

type Props = { onClose: () => void; /** False while another tab is in front (stops automatic recording). */ focused?: boolean; deps?: HealthDeps };

/** Saved snapshots, trends, simple findings and the optional automatic recording. All numbers come from this phone's own readings. */
export function HealthHistoryScreen({ onClose, focused = true, deps }: Props) {
  const t = useTheme();
  const tempUnit = useSettingsStore(s => s.temperatureUnit);
  const snapshots = useHealthStore(s => s.snapshots);
  const clearHistory = useHealthStore(s => s.clearHistory);
  const healthDeps = deps ?? realDeps;
  const { capture, busy, lastResult, auto } = useHealthSnapshot(focused, healthDeps);
  const [range, setRange] = useState<HistoryRange>('30d');
  // "Now" is the phone's clock when the screen opens, when you press Refresh, and whenever the saved history changes
  // (a snapshot you took, a diagnosis, or automatic recording). Otherwise the lists would hide a snapshot that is newer
  // than the old "now". Records dated after the real clock (a clock that was moved back) are still left out.
  const [now, setNow] = useState(() => healthDeps.now());
  useEffect(() => {
    setNow(healthDeps.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshots]);

  const inRange = useMemo(() => filterRange(snapshots, range, now), [snapshots, range, now]);
  const latest = useMemo(() => [...snapshots].filter(s => s.at <= now).sort((a, b) => b.at - a.at)[0] ?? null, [snapshots, now]);
  const found = useMemo(
    () => smartFindings(inRange, now, { temp: c => formatTemperature(c, tempUnit) }),
    [inRange, now, tempUnit],
  );

  const take = () => {
    setNow(healthDeps.now());
    capture('manual').catch(() => {});
  };
  const confirmClear = () =>
    Alert.alert('Clear health history?', 'This erases every saved snapshot and diagnosis summary on this phone. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => clearHistory() },
    ]);

  const stateWord = auto.running ? 'Recording now' : auto.enabled ? 'Paused (the screen or app is not in front)' : 'Off';

  return (
    <Screen title="Health history" subtitle="Readings saved on this phone so you can watch how it changes" onBack={onClose}>
      <InfoCard>
        <Text style={[typography.body, { color: t.text }]}>
          {snapshots.length === 0
            ? 'Nothing is saved yet. Take a snapshot to start your history.'
            : `${snapshots.length} of ${HEALTH_LIMIT} snapshots saved. Latest: ${latest ? formatDateTime(latest.at) : 'none yet'}.`}
        </Text>
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          {`Snapshots are only taken while this app is open: when you tap Take snapshot, after a full diagnosis finishes, or if you switch on recording below. Only the newest ${HEALTH_LIMIT} are kept, so when the history is full the oldest one is replaced by each new one, and long-term automatic recording will eventually replace your older records.`}
        </Text>
        <View style={[styles.buttons, { marginTop: spacing.md }]}>
          <View style={styles.flex}>
            <Button label={busy ? 'Taking snapshot...' : 'Take snapshot'} onPress={take} disabled={busy} />
          </View>
          <View style={styles.flex}>
            <Button label="Refresh" variant="secondary" onPress={() => setNow(healthDeps.now())} />
          </View>
        </View>
        {lastResult ? (
          <Text accessibilityLiveRegion="polite" style={[typography.body, { color: t.text, marginTop: spacing.sm }]}>
            {describeCapture(lastResult)}
          </Text>
        ) : null}
      </InfoCard>

      {latest ? <CurrentHealth latest={latest} tempUnit={tempUnit} /> : null}

      <InfoCard title="Period">
        <Segmented options={RANGES} selected={range} onSelect={setRange} />
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          {`Showing ${inRange.length} snapshot${inRange.length === 1 ? '' : 's'} from ${RANGE_WORDS[range]}.`}
        </Text>
      </InfoCard>

      {TRENDS.map(spec => (
        <TrendCard key={spec.metric} spec={spec} list={inRange} tempUnit={tempUnit} />
      ))}

      <InfoCard title="Smart findings">
        <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.sm }]}>
          {`Simple, explainable checks of your saved readings for ${RANGE_WORDS[range]}. They point out patterns worth a look; they never prove that anything is broken.`}
        </Text>
        {found.findings.length === 0 ? (
          <Text style={[typography.body, { color: t.text }]}>
            {inRange.length === 0 ? 'No snapshots in this period yet.' : 'Nothing worth flagging in these readings.'}
          </Text>
        ) : (
          <View style={styles.list}>
            {found.findings.map(f => (
              <FindingCard key={f.id} f={f} />
            ))}
          </View>
        )}
        {found.notes.map(n => (
          <Text key={n} style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
            {n}
          </Text>
        ))}
      </InfoCard>

      <DiagnosisHistory list={inRange} />

      <InfoCard title="Automatic recording">
        <View style={styles.switchRow}>
          <View style={styles.flex}>
            <Text style={[typography.heading, { color: t.text }]}>Record while this screen is open</Text>
            <Text style={[typography.label, { color: t.textMuted }]}>{`Status: ${stateWord}`}</Text>
          </View>
          <Switch
            value={auto.enabled}
            onValueChange={auto.setEnabled}
            accessibilityLabel="Automatic recording"
            trackColor={{ false: t.surfaceAlt, true: t.primary }}
          />
        </View>
        <View style={{ marginTop: spacing.md }}>
          <Segmented options={INTERVAL_OPTIONS} selected={auto.intervalMs} onSelect={auto.setIntervalMs} />
        </View>
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          Off every time you open this screen. When on, a snapshot is taken at the chosen interval, but only while this screen is open and the app is in front. It stops at once when you leave, and nothing runs in the background. Recording for a long time can fill the history and replace older records.
        </Text>
      </InfoCard>

      <InfoCard title="Your data">
        <Text style={[typography.body, { color: t.text }]}>
          Only numbers and status words are saved, on this phone. Nothing is sent anywhere.
        </Text>
        <View style={{ marginTop: spacing.md }}>
          <Button label="Clear history" variant="danger" onPress={confirmClear} disabled={snapshots.length === 0} />
        </View>
      </InfoCard>
      <View style={styles.bottom}>
        <Button label="Back" variant="secondary" onPress={onClose} />
      </View>
    </Screen>
  );
}

/** Opens the health history full-screen over the tab bar. `focused` is the tab's own focus, so recording stops when you leave. */
export function HealthHistoryModal({ visible, onClose, focused = true }: { visible: boolean; onClose: () => void; focused?: boolean }) {
  const t = useTheme();
  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={[styles.flex, { backgroundColor: t.background }]}>{visible ? <HealthHistoryScreen onClose={onClose} focused={focused} /> : null}</View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  buttons: { flexDirection: 'row', gap: spacing.md },
  list: { gap: spacing.md },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.sm },
  finding: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md },
  badge: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, alignSelf: 'flex-start' },
  runRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: spacing.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  bottom: { marginTop: spacing.sm },
});
