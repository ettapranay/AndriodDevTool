import React from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, TextInputProps, View } from 'react-native';
import { inputStyle } from '../../components/FormField';
import { useTheme } from '../../theme/ThemeProvider';
import { borderWidth, radius, spacing, TOUCH, typography } from '../../theme/tokens';

/** Small building blocks shared by Alfred's screens. */

export function ChoiceChip({ label, selected, onPress, disabled }: { label: string; selected?: boolean; onPress: () => void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        { borderColor: selected ? t.primary : t.border, backgroundColor: selected ? t.primaryContainer : t.surfaceAlt, opacity: disabled ? 0.45 : pressed ? 0.75 : 1 },
      ]}>
      <Text style={[typography.body, selected ? styles.bold : styles.medium, { color: selected ? t.primary : t.text }]}>{label}</Text>
    </Pressable>
  );
}

export function Badge({ text, tone }: { text: string; tone: 'danger' | 'warning' | 'success' | 'muted' | 'primary' | 'info' }) {
  const t = useTheme();
  const color = tone === 'danger' ? t.danger : tone === 'warning' ? t.warning : tone === 'success' ? t.success : tone === 'primary' ? t.primary : tone === 'info' ? t.info : t.textMuted;
  return (
    <View style={[styles.badge, { borderColor: color }]}>
      <Text style={[typography.label, { color }]}>{text}</Text>
    </View>
  );
}

export function SwitchRow({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  const t = useTheme();
  return (
    <View style={styles.switchRow}>
      <View style={styles.grow}>
        <Text style={[typography.heading, { color: t.text }]}>{label}</Text>
        {hint ? <Text style={[typography.label, { color: t.textMuted }]}>{hint}</Text> : null}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ false: t.border, true: t.primaryContainer }}
        thumbColor={value ? t.primary : t.textMuted}
      />
    </View>
  );
}

export function Stepper({ label, text, onDec, onInc, canDec = true, canInc = true }: { label: string; text: string; onDec: () => void; onInc: () => void; canDec?: boolean; canInc?: boolean }) {
  const t = useTheme();
  return (
    <View style={styles.switchRow}>
      <Text style={[typography.heading, styles.grow, { color: t.text }]}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Decrease ${label}`} disabled={!canDec} onPress={onDec} style={[styles.step, canDec ? null : styles.dim, { backgroundColor: t.surfaceAlt }]}>
        <Text style={[typography.title, { color: t.primary }]}>−</Text>
      </Pressable>
      <Text style={[typography.heading, styles.stepText, { color: t.text }]}>{text}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Increase ${label}`} disabled={!canInc} onPress={onInc} style={[styles.step, canInc ? null : styles.dim, { backgroundColor: t.surfaceAlt }]}>
        <Text style={[typography.title, { color: t.primary }]}>+</Text>
      </Pressable>
    </View>
  );
}

export function Field({ label, ...props }: { label: string } & TextInputProps) {
  const t = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[typography.label, { color: t.textMuted }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.textMuted}
        {...props}
        style={[inputStyle(t), props.multiline && styles.multiline, props.style]}
      />
    </View>
  );
}

export type BannerTone = 'info' | 'warning' | 'danger' | 'success';

export function Banner({ text, tone = 'info', action }: { text: string; tone?: BannerTone; action?: { label: string; onPress: () => void } }) {
  const t = useTheme();
  const bg = tone === 'warning' ? t.warningContainer : tone === 'danger' ? t.dangerContainer : tone === 'success' ? t.successContainer : t.infoContainer;
  const edge = tone === 'warning' ? t.warning : tone === 'danger' ? t.danger : tone === 'success' ? t.success : t.info;
  return (
    <View accessibilityLiveRegion="polite" style={[styles.banner, { borderColor: edge, backgroundColor: bg }]}>
      <Text style={[typography.body, { color: t.text }]}>{text}</Text>
      {action ? (
        <Pressable accessibilityRole="button" accessibilityLabel={action.label} onPress={action.onPress} hitSlop={8} style={styles.bannerAction}>
          <Text style={[typography.heading, { color: edge }]}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export const priorityTone = (p: 'high' | 'medium' | 'low'): 'danger' | 'warning' | 'success' => (p === 'high' ? 'danger' : p === 'low' ? 'success' : 'warning');

const styles = StyleSheet.create({
  bold: { fontWeight: '700' },
  medium: { fontWeight: '500' },
  grow: { flex: 1 },
  dim: { opacity: 0.4 },
  stepText: { minWidth: 56, textAlign: 'center' },
  multiline: { minHeight: 110, textAlignVertical: 'top' },
  field: { gap: spacing.xs },
  chip: { borderWidth: borderWidth.thin, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, minHeight: TOUCH, justifyContent: 'center' },
  badge: { borderWidth: borderWidth.thin, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, minHeight: 48 },
  step: { width: TOUCH, height: TOUCH, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  banner: { borderWidth: borderWidth.thin, borderRadius: radius.md, padding: spacing.md, gap: spacing.xs },
  bannerAction: { minHeight: TOUCH, justifyContent: 'center', alignSelf: 'flex-start' },
});
