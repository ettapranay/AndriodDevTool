import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { borderWidth, radius, spacing, typography } from '../theme/tokens';

/** Small outlined pill for tags such as ABIs or CPU features. */
export function Chip({ label }: { label: string }) {
  const t = useTheme();
  return (
    <View style={[styles.chip, { borderColor: t.border, backgroundColor: t.surfaceAlt }]}>
      <Text style={[typography.label, { color: t.text }]}>{label}</Text>
    </View>
  );
}

export function ChipRow({ labels }: { labels: string[] }) {
  return (
    <View style={styles.row}>
      {labels.map(l => (
        <Chip key={l} label={l} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    borderWidth: borderWidth.thin,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
