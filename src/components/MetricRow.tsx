import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Readable, unavailableMessage } from '../core/readable';
import { useTheme } from '../theme/ThemeProvider';
import { spacing, typography } from '../theme/tokens';

type Props = { label: string; value: Readable<string> | string };

/**
 * One "label ... value" line. If the value is an unavailable Readable, shows "Unavailable"
 * plus the reason, so the user always knows why a value is missing.
 */
export function MetricRow({ label, value }: Props) {
  const t = useTheme();
  const isText = typeof value === 'string';
  const missing = !isText && !value.available;
  return (
    <View style={styles.row}>
      <Text style={[typography.body, styles.label, { color: t.textMuted }]}>{label}</Text>
      <View style={styles.valueBox}>
        <Text
          style={[
            typography.body,
            styles.value,
            { color: missing ? t.textMuted : t.text, fontStyle: missing ? 'italic' : 'normal' },
          ]}>
          {isText ? value : value.available ? value.value : 'Unavailable'}
        </Text>
        {!isText && !value.available ? (
          <Text style={[typography.label, styles.reason, { color: t.textMuted }]}>
            {unavailableMessage[value.reason]}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.xs + 2 },
  label: { flex: 1 },
  valueBox: { flex: 1.3, alignItems: 'flex-end' },
  value: { fontWeight: '600', textAlign: 'right' },
  reason: { textAlign: 'right', marginTop: 2 },
});
