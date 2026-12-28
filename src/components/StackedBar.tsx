import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { radius, spacing, typography } from '../theme/tokens';

export type Segment = { label: string; value: number; color: string; display: string };

/** Horizontal bar split into labelled segments, with a legend. Segment widths are proportional. */
export function StackedBar({ segments }: { segments: Segment[] }) {
  const t = useTheme();
  const total = segments.reduce((a, s) => a + Math.max(0, s.value), 0) || 1;
  return (
    <View>
      <View style={[styles.bar, { backgroundColor: t.surfaceAlt }]}>
        {segments.map(s => (
          <View key={s.label} style={{ width: `${(Math.max(0, s.value) / total) * 100}%`, backgroundColor: s.color }} />
        ))}
      </View>
      <View style={styles.legend}>
        {segments.map(s => (
          <View key={s.label} style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: s.color }]} />
            <Text style={[typography.label, { color: t.textMuted }]}>
              {s.label} {s.display}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', height: 14, borderRadius: radius.pill, overflow: 'hidden' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.sm },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
