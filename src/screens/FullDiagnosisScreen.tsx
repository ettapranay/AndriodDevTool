import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { InfoCard } from '../components/InfoCard';
import { MetricRow } from '../components/MetricRow';
import { Screen } from '../components/Screen';
import { CheckDetail, CheckStatus, checkStatusLabel, DIAGNOSIS_DISCLAIMER } from '../core/diagnosis';
import { summarizeDiagnosis } from '../core/health';
import { summarize } from '../core/hwtests';
import { DiagnosisDeps, DiagnosisRow, useFullDiagnosis } from '../hooks/useFullDiagnosis';
import { HealthDeps, realDeps as realHealthDeps, useHealthSnapshot } from '../hooks/useHealthSnapshot';
import { useTestStore } from '../store/testStore';
import { Palette } from '../theme/colors';
import { useTheme } from '../theme/ThemeProvider';
import { borderWidth, radius, spacing, typography } from '../theme/tokens';

const MARK: Record<CheckStatus, string> = { passed: '✓', warning: '!', failed: '✕', unavailable: '–' };

const statusColor = (t: Palette, s: CheckStatus) =>
  s === 'passed' ? t.success : s === 'warning' ? t.warning : s === 'failed' ? t.danger : t.textMuted;

/** Colour is never the only signal: every status also has a symbol and a word. */
function Badge({ status }: { status: CheckStatus }) {
  const t = useTheme();
  const c = statusColor(t, status);
  return (
    <View style={[styles.badge, { borderColor: c }]} accessibilityLabel={checkStatusLabel[status]}>
      <Text style={[typography.label, { color: c }]}>
        {MARK[status]} {checkStatusLabel[status]}
      </Text>
    </View>
  );
}

function detailText(d: CheckDetail) {
  return d.status ? `${MARK[d.status]} ${d.value}` : d.value;
}

function Row({ row, open, onToggle }: { row: DiagnosisRow; open: boolean; onToggle: () => void }) {
  const t = useTheme();
  const r = row.result;
  return (
    <View style={[styles.row, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Pressable
        disabled={!r}
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled: !r }}
        accessibilityLabel={`${row.title}, ${r ? checkStatusLabel[r.status] : row.state === 'running' ? 'checking' : 'waiting'}`}
        style={styles.rowHead}>
        <View style={styles.rowTitle}>
          <Text style={[typography.heading, { color: t.text }]}>{row.title}</Text>
          {row.state === 'running' ? (
            <View style={styles.inline}>
              <ActivityIndicator size="small" color={t.primary} />
              <Text style={[typography.body, { color: t.textMuted, marginLeft: spacing.sm }]}>Checking...</Text>
            </View>
          ) : row.state === 'pending' ? (
            <Text style={[typography.body, { color: t.textMuted }]}>Waiting</Text>
          ) : (
            <Text style={[typography.body, { color: t.textMuted }]}>{r!.summary}</Text>
          )}
        </View>
        {r ? <Badge status={r.status} /> : null}
      </Pressable>
      {r && open ? (
        <View style={styles.details}>
          {r.details.length ? (
            r.details.map((d, i) => <MetricRow key={`${d.label}-${i}`} label={d.label} value={detailText(d)} />)
          ) : (
            <Text style={[typography.body, { color: t.textMuted }]}>No readings were available.</Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

function ProgressBar({ done, total }: { done: number; total: number }) {
  const t = useTheme();
  return (
    <View
      style={[styles.track, { backgroundColor: t.surfaceAlt }]}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: total, now: done }}>
      <View style={[styles.fill, { backgroundColor: t.primary, width: `${total ? (done / total) * 100 : 0}%` }]} />
    </View>
  );
}

function ManualTests() {
  const t = useTheme();
  const results = useTestStore(s => s.results);
  const s = summarize(results);
  return (
    <InfoCard title="Your manual hardware tests">
      <Text style={[typography.body, { color: t.text }]}>
        {s.notRun === s.total
          ? 'You have not run any hardware tests yet.'
          : `${s.passed} passed, ${s.confirmed} confirmed by you, ${s.failed} failed, ${s.unsupported} not supported, ${s.notRun} not run yet.`}
      </Text>
      <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
        These are your saved results from the Tests tab. They are not re-run here, because they need you to touch, listen or look.
      </Text>
    </InfoCard>
  );
}

/** Full diagnosis. It starts as soon as it opens (one tap from the Dashboard) and shows live progress. */
export function FullDiagnosisScreen({ onClose, deps }: { onClose: () => void; deps?: DiagnosisDeps }) {
  const t = useTheme();
  const { phase, rows, report, start, cancel, progress } = useFullDiagnosis(deps);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  // A finished diagnosis is also saved to the health history. The snapshot is read with the same readers the
  // diagnosis uses (tests inject fakes through `deps`; the app uses the real native wrappers).
  const healthDeps = useMemo<HealthDeps>(
    () =>
      deps
        ? { getBatteryInfo: deps.getBatteryInfo, getMemoryInfo: deps.getMemoryInfo, getCpuSample: deps.getCpuSample, apiLevel: realHealthDeps.apiLevel, now: deps.now }
        : realHealthDeps,
    [deps],
  );
  const { capture } = useHealthSnapshot(true, healthDeps);
  const savedReport = useRef<unknown>(null);
  useEffect(() => {
    // Only a COMPLETED run reaches phase 'done' with a report: a cancelled run is 'cancelled' and has none.
    // summarizeDiagnosis() also returns null unless all nine checks produced a result.
    // Each run makes a new report object, so a re-render of the same finished report saves nothing twice.
    if (phase !== 'done' || !report || savedReport.current === report) return;
    const summary = summarizeDiagnosis(report);
    if (!summary) return;
    savedReport.current = report;
    capture('diagnosis', summary).catch(() => {}); // capture never rejects; a failure to save must not disturb the diagnosis screen
  }, [phase, report, capture]);

  useEffect(() => {
    start();
    // Run once when the screen opens. Unmounting stops an unfinished run inside the hook.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const running = phase === 'running';
  const current = rows.find(r => r.state === 'running');

  return (
    <Screen title="Full diagnosis" subtitle="One tap checks everything this phone lets apps check" onBack={onClose}>
      {running || phase === 'idle' ? (
        <InfoCard title="Checking your phone...">
          <ProgressBar done={progress.done} total={progress.total} />
          <Text style={[typography.body, { color: t.textMuted, marginTop: spacing.sm }]}>
            {`${progress.done} of ${progress.total} checks finished${current ? `. Now: ${current.title}` : ''}`}
          </Text>
          <View style={{ marginTop: spacing.md }}>
            <Button label="Cancel" variant="secondary" onPress={cancel} />
          </View>
        </InfoCard>
      ) : null}

      {phase === 'cancelled' ? (
        <InfoCard title="Stopped">
          <Text style={[typography.body, { color: t.text }]}>
            You stopped the diagnosis after {progress.done} of {progress.total} checks. Unfinished checks are not counted as passed.
          </Text>
          <View style={{ marginTop: spacing.md }}>
            <Button label="Run again" onPress={start} />
          </View>
        </InfoCard>
      ) : null}

      {phase === 'done' && report ? (
        <InfoCard>
          <View style={styles.inline}>
            <Badge status={report.overall.status} />
          </View>
          <Text style={[typography.title, { color: statusColor(t, report.overall.status), marginTop: spacing.sm }]}>
            {report.overall.headline}
          </Text>
          <Text style={[typography.body, { color: t.text, marginTop: spacing.xs }]}>
            {`${report.overall.counts.passed} passed · ${report.overall.counts.warning} warning · ${report.overall.counts.failed} failed · ${report.overall.counts.unavailable} unavailable`}
          </Text>
          {report.overall.note ? (
            <Text style={[typography.body, { color: t.textMuted, marginTop: spacing.xs }]}>{report.overall.note}</Text>
          ) : null}
          <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
            {`Finished in ${(report.durationMs / 1000).toFixed(1)} s at ${new Date(report.startedAt + report.durationMs).toLocaleTimeString()}`}
          </Text>
          <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>{DIAGNOSIS_DISCLAIMER}</Text>
          <View style={[styles.buttons, { marginTop: spacing.md }]}>
            <View style={styles.flex}>
              <Button label="Run again" onPress={start} />
            </View>
            <View style={styles.flex}>
              <Button label="Close" variant="secondary" onPress={onClose} />
            </View>
          </View>
        </InfoCard>
      ) : null}

      {rows.map(r => (
        <Row key={r.id} row={r} open={!!open[r.id]} onToggle={() => setOpen(o => ({ ...o, [r.id]: !o[r.id] }))} />
      ))}

      <ManualTests />
    </Screen>
  );
}

/** Opens the diagnosis full-screen over the tab bar. Back button / gesture closes it. */
export function FullDiagnosisModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme();
  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={[styles.flex, { backgroundColor: t.background }]}>{visible ? <FullDiagnosisScreen onClose={onClose} /> : null}</View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { borderRadius: radius.lg, borderWidth: borderWidth.thin, padding: spacing.lg },
  rowHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  rowTitle: { flex: 1 },
  inline: { flexDirection: 'row', alignItems: 'center' },
  details: { marginTop: spacing.md },
  badge: { borderWidth: borderWidth.thin, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, alignSelf: 'flex-start' },
  track: { height: 10, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: 10, borderRadius: radius.pill },
  buttons: { flexDirection: 'row', gap: spacing.md },
});
