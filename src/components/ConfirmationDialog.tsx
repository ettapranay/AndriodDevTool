import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { borderWidth, elevationStyle, radius, spacing, TOUCH, typography } from '../theme/tokens';

type Props = {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button, for deleting things. */
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** One clear question with two 48 dp buttons. Used for every delete, so nothing is removed by a single tap. */
export function ConfirmationDialog({ visible, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', destructive, onConfirm, onCancel }: Props) {
  const t = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onCancel}>
      <View style={[styles.scrim, { backgroundColor: t.overlay }]}>
        <View accessibilityViewIsModal accessibilityRole="alert" style={[styles.box, elevationStyle(3, t.shadow), { backgroundColor: t.surface, borderColor: t.border }]}>
          <Text accessibilityRole="header" style={[typography.title, { color: t.text }]}>{title}</Text>
          {message ? <Text style={[typography.body, { color: t.textMuted }]}>{message}</Text> : null}
          <View style={styles.buttons}>
            <Pressable accessibilityRole="button" accessibilityLabel={cancelLabel} onPress={onCancel} style={[styles.btn, { backgroundColor: t.surfaceAlt }]}>
              <Text style={[typography.heading, { color: t.primary }]}>{cancelLabel}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={confirmLabel} onPress={onConfirm} style={[styles.btn, { backgroundColor: destructive ? t.danger : t.primary }]}>
              <Text style={[typography.heading, { color: destructive ? t.background : t.onPrimary }]}>{confirmLabel}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  box: { width: '100%', maxWidth: 420, borderRadius: radius.lg, borderWidth: borderWidth.thin, padding: spacing.xl, gap: spacing.md },
  buttons: { flexDirection: 'row', gap: spacing.md, justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: spacing.sm },
  btn: { minHeight: TOUCH, minWidth: 96, paddingHorizontal: spacing.lg, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
