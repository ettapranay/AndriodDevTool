import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { cardBox, elevationStyle, spacing, typography } from '../theme/tokens';

type Props = { title?: string; children: React.ReactNode; /** For a card made of list rows: no vertical padding, the rows supply their own, so top and bottom match. */ flush?: boolean };

/** Rounded surface card used for every group of information. */
export function InfoCard({ title, children, flush }: Props) {
  const t = useTheme();
  return (
    <View style={[styles.card, flush ? styles.flush : null, elevationStyle(1, t.shadow), { backgroundColor: t.surface, borderColor: t.border }]}>
      {title ? (
        <Text accessibilityRole="header" style={[typography.heading, { color: t.primary, marginBottom: spacing.sm }]}>
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: cardBox,
  flush: { paddingVertical: 0 },
});
