import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatDateTime } from '../core/format';
import type { FindingSeverity } from '../core/health';
import { Palette } from '../theme/colors';
import { useTheme } from '../theme/ThemeProvider';
import { borderWidth, radius, spacing, typography } from '../theme/tokens';
import { MetricRow } from './MetricRow';

/** Severity always has a symbol and a word, never colour alone. */
const SEVERITY: Record<FindingSeverity, { mark: string; word: string }> = {
  info: { mark: 'i', word: 'Note' },
  warning: { mark: '!', word: 'Warning' },
  serious: { mark: '✕', word: 'Needs attention' },
};
const severityColor = (t: Palette, s: FindingSeverity) => (s === 'serious' ? t.danger : s === 'warning' ? t.warning : t.primary);

/** The shape shared by the Device Health findings and the Charging Analyzer insights. */
export type FindingView = {
  severity: FindingSeverity;
  title: string;
  explanation: string;
  evidence: { label: string; value: string }[];
  records: number;
  window: { from: number; to: number } | null;
  limitations: string[];
};

/** One careful finding: what was seen, the numbers behind it, how many readings, and what it cannot tell you. */
export function FindingCard({ f }: { f: FindingView }) {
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

const styles = StyleSheet.create({
  finding: { borderWidth: borderWidth.thin, borderRadius: radius.lg, padding: spacing.md },
  badge: { borderWidth: borderWidth.thin, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, alignSelf: 'flex-start' },
});
