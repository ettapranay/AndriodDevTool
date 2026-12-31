import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { radius, spacing, TOUCH, typography } from '../theme/tokens';

type Props<K extends string> = {
  tabs: { key: K; label: string }[];
  selected: K;
  onSelect: (key: K) => void;
};

/** Horizontally scrolling pill tabs used inside a screen (e.g. Hardware > CPU | Battery ...). */
export function SubTabs<K extends string>({ tabs, selected, onSelect }: Props<K>) {
  const t = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {tabs.map(tab => {
        const active = tab.key === selected;
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(tab.key)}
            style={[
              styles.tab,
              { backgroundColor: active ? t.primary : t.surfaceAlt },
            ]}>
            <Text style={[typography.body, styles.label, { color: active ? t.onPrimary : t.text }]}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: spacing.sm, paddingBottom: spacing.xs },
  tab: { minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: spacing.lg, borderRadius: radius.pill },
  label: { fontWeight: '600' },
});
