import React from 'react';
import { KeyboardTypeOptions, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import type { TextStyle } from 'react-native';
import type { Palette } from '../theme/colors';
import { inputBox, spacing, typography } from '../theme/tokens';

/** The one text-input look: 48 dp, 12 dp corners, 1 dp border (red when there is an error), theme colours. */
export function inputStyle(t: Palette, error?: boolean): TextStyle {
  return { ...inputBox, ...typography.body, color: t.text, backgroundColor: t.surfaceAlt, borderColor: error ? t.danger : t.border };
}

type Props = {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  helper?: string;
  error?: string | null;
  multiline?: boolean;
  keyboardType?: KeyboardTypeOptions;
  maxLength?: number;
  autoFocus?: boolean;
  editable?: boolean;
};

/** Label, input, helper text and error in one standard, accessible block. The error is announced by screen readers. */
export function StandardizedFormField({ label, value, onChangeText, placeholder, helper, error, multiline, keyboardType, maxLength, autoFocus, editable = true }: Props) {
  const t = useTheme();
  return (
    <View style={styles.wrap}>
      <Text style={[typography.label, { color: t.textMuted }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={helper}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={t.textMuted}
        multiline={multiline}
        keyboardType={keyboardType}
        maxLength={maxLength}
        autoFocus={autoFocus}
        editable={editable}
        style={[inputStyle(t, !!error), multiline ? styles.multi : null]}
      />
      {error ? <Text accessibilityLiveRegion="polite" style={[typography.label, { color: t.danger }]}>{error}</Text> : helper ? <Text style={[typography.label, { color: t.textMuted }]}>{helper}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  multi: { minHeight: 110, textAlignVertical: 'top' },
});
