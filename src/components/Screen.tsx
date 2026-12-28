import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMenuStore } from '../store/menuStore';
import { useTheme } from '../theme/ThemeProvider';
import { spacing, typography } from '../theme/tokens';

function MenuButton() {
  const t = useTheme();
  const open = useMenuStore(s => s.setOpen);
  return (
    <Pressable
      onPress={() => open(true)}
      accessibilityRole="button"
      accessibilityLabel="Open menu"
      hitSlop={8}
      style={({ pressed }) => [styles.menu, { backgroundColor: t.surfaceAlt, opacity: pressed ? 0.7 : 1 }]}>
      <View style={[styles.bar, { backgroundColor: t.primary }]} />
      <View style={[styles.bar, { backgroundColor: t.primary }]} />
      <View style={[styles.bar, { backgroundColor: t.primary }]} />
    </Pressable>
  );
}

type Props = { title: string; subtitle?: string; onBack?: () => void; children: React.ReactNode };

/** Standard scrolling screen with a title header; handles the status-bar inset (edge-to-edge). */
export function Screen({ title, subtitle, onBack, children }: Props) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { backgroundColor: t.background }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.lg }]}>
        <View style={styles.header}>
          {onBack ? (
            <Pressable
              onPress={onBack}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              hitSlop={12}
              style={styles.back}>
              <Text style={[typography.heading, { color: t.primary }]}>‹ Back</Text>
            </Pressable>
          ) : null}
          {onBack ? (
            <>
              <Text style={[typography.title, { color: t.text }]}>{title}</Text>
              {subtitle ? (
                <Text style={[typography.body, { color: t.textMuted, marginTop: spacing.xs }]}>
                  {subtitle}
                </Text>
              ) : null}
            </>
          ) : (
            <View style={styles.titleRow}>
              <MenuButton />
              <View style={styles.titleText}>
                <Text style={[typography.title, { color: t.text }]}>{title}</Text>
                {subtitle ? (
                  <Text style={[typography.body, { color: t.textMuted, marginTop: spacing.xs }]}>
                    {subtitle}
                  </Text>
                ) : null}
              </View>
            </View>
          )}
        </View>
        {children}
      </ScrollView>
      {/* Solid strip so scrolled content does not show through the status-bar icons. */}
      <View
        pointerEvents="none"
        style={[styles.statusStrip, { height: insets.top, backgroundColor: t.background }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  header: { marginBottom: spacing.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  titleText: { flex: 1 },
  back: { alignSelf: 'flex-start', paddingVertical: spacing.xs, marginBottom: spacing.sm },
  menu: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', gap: 4 },
  bar: { width: 20, height: 2.5, borderRadius: 2 },
  statusStrip: { position: 'absolute', top: 0, left: 0, right: 0 },
});
