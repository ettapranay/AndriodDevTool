import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { borderWidth, radius, spacing, TOUCH, typography } from '../theme/tokens';

export type ButtonVariant = 'primary' | 'secondary' | 'outlined' | 'danger';

type Props = {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  /** Shows a spinner in place of nothing: the button keeps its size, so the layout does not move. */
  loading?: boolean;
};

/** The standard button: 48 dp tall, label centred, four looks (filled, tonal, outlined, destructive). */
export function Button({ label, onPress, variant = 'primary', disabled, loading }: Props) {
  const t = useTheme();
  const off = !!disabled || !!loading;
  const bg = variant === 'primary' ? t.primary : variant === 'danger' ? t.danger : variant === 'secondary' ? t.surfaceAlt : 'transparent';
  const fg = variant === 'primary' || variant === 'danger' ? t.onPrimary : t.primary;
  const edge = variant === 'outlined' ? t.primary : 'transparent';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: !!loading }}
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [styles.btn, { backgroundColor: bg, borderColor: edge, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }]}>
      <View style={styles.inner}>
        <Text style={[typography.heading, styles.label, { color: fg, opacity: loading ? 0 : 1 }]}>{label}</Text>
        {loading ? <ActivityIndicator color={fg} style={styles.spinner} /> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: spacing.lg, borderRadius: radius.md, borderWidth: borderWidth.thin, alignItems: 'center' },
  inner: { alignItems: 'center', justifyContent: 'center' },
  label: { textAlign: 'center' },
  spinner: { position: 'absolute' },
});
