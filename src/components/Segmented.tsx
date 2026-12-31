import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { radius, spacing, TOUCH, typography } from '../theme/tokens';

type Props<K extends string | number> = {
  options: { key: K; label: string }[];
  selected: K;
  onSelect: (key: K) => void;
};

/** Pill-shaped single-choice selector. */
export function Segmented<K extends string | number>({ options, selected, onSelect }: Props<K>) {
  const t = useTheme();
  return (
    <View style={[styles.segment, { backgroundColor: t.surfaceAlt }]}>
      {options.map(o => {
        const on = o.key === selected;
        return (
          <Pressable
            key={String(o.key)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onSelect(o.key)}
            style={[styles.item, on && { backgroundColor: t.primary }]}>
            <Text style={[typography.body, { fontWeight: '600', color: on ? t.onPrimary : t.text }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', borderRadius: radius.pill, padding: spacing.xs },
  item: { flex: 1, alignItems: 'center', minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: spacing.sm, borderRadius: radius.pill },
});
