import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { InfoCard } from '../components/InfoCard';
import { Screen } from '../components/Screen';
import { formatDateTime } from '../core/format';
import { Outcome, outcomeLabel, summarize, TestDef, TESTS, TestId } from '../core/hwtests';
import { useMenuStore } from '../store/menuStore';
import { useTestStore } from '../store/testStore';
import { useTheme } from '../theme/ThemeProvider';
import { borderWidth, radius, spacing, typography } from '../theme/tokens';
import { TestRunner } from './tests/TestRunner';

function Badge({ outcome }: { outcome: Outcome | null }) {
  const t = useTheme();
  const color =
    outcome === 'passed' ? t.success : outcome === 'confirmed' ? t.primary : outcome === 'failed' ? t.danger : t.textMuted;
  return (
    <View style={[styles.badge, { borderColor: color }]}>
      <Text style={[typography.label, { color }]}>{outcome ? outcomeLabel[outcome] : 'Not tested'}</Text>
    </View>
  );
}

function Row({ def, outcome, detail, at, onPress, last }: { last?: boolean; def: TestDef; outcome: Outcome | null; detail?: string; at?: number; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${def.title}: ${outcome ? outcomeLabel[outcome] : 'not tested'}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, last ? styles.lastRow : null, { borderColor: t.border, opacity: pressed ? 0.7 : 1 }]}>
      <View style={styles.rowText}>
        <Text style={[typography.heading, { color: t.text }]}>{def.title}</Text>
        <Text style={[typography.label, { color: t.textMuted }]}>
          {detail && outcome ? detail : def.summary}{at && outcome ? `  ·  ${formatDateTime(at)}` : ''}
        </Text>
        <Text style={[typography.label, { color: t.textMuted }]}>
          {def.method === 'measured' ? 'Measured by the app' : 'You confirm the result'}
        </Text>
      </View>
      <Badge outcome={outcome} />
    </Pressable>
  );
}

export function TestsScreen() {
  const t = useTheme();
  const results = useTestStore(s => s.results);
  const reset = useTestStore(s => s.reset);
  const [open, setOpen] = useState<TestId | null>(null);
  const intent = useMenuStore(m => m.intent);
  const clearIntent = useMenuStore(m => m.clearIntent);
  useEffect(() => {
    if (intent?.kind === 'test') {
      if (TESTS.some(x => x.id === intent.id)) setOpen(intent.id as TestId);
      clearIntent();
    }
  }, [intent, clearIntent]);
  const s = summarize(results);
  const tested = s.total - s.notRun;

  return (
    <Screen title="Tests" subtitle="Interactive hardware checks">
      <InfoCard title={`${tested} of ${s.total} tested`}>
        <Text style={[typography.body, { color: t.text }]}>
          {s.passed} passed · {s.confirmed} confirmed by you · {s.failed} failed · {s.unsupported} not on this device
        </Text>
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          "Passed" means the app verified it from real readings. "Confirmed by you" means you saw, heard
          or felt it work: the app cannot measure screens, speakers, vibration or the flash itself.
        </Text>
      </InfoCard>
      <InfoCard flush>
        {TESTS.map((def, i) => (
          <Row
            key={def.id}
            last={i === TESTS.length - 1}
            def={def}
            outcome={results[def.id]?.outcome ?? null}
            detail={results[def.id]?.detail}
            at={results[def.id]?.at}
            onPress={() => setOpen(def.id)}
          />
        ))}
      </InfoCard>
      {tested > 0 ? <Button label="Clear all results" variant="secondary" onPress={reset} /> : null}
      <Text style={[typography.label, { color: t.textMuted, textAlign: 'center' }]}>
        Results are saved on this phone only and kept until you clear them.
      </Text>
      <TestRunner testId={open} onClose={() => setOpen(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
    borderBottomWidth: borderWidth.divider,
    gap: spacing.md,
  },
  lastRow: { borderBottomWidth: 0 },
  rowText: { flex: 1, gap: 2 },
  badge: { borderWidth: borderWidth.thin, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: 4 },
});
