import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TESTS } from '../core/hwtests';
import { currentTab, navigationRef } from '../navigation/navigationRef';
import type { RootTabParamList } from '../navigation/RootNavigator';
import { HARDWARE_TABS } from '../screens/hardware/hardwareTabs';
import { TOOLS } from '../screens/tools/toolList';
import { useAlfredUi } from '../store/alfredStores';
import { MenuIntent, useMenuStore } from '../store/menuStore';
import { useTheme } from '../theme/ThemeProvider';
import { radius, spacing, typography } from '../theme/tokens';
import { Icon, IconName } from './Icon';

type Tab = keyof RootTabParamList;
type Item = { id: string; label: string; intent?: { kind: MenuIntent['kind']; id: string } };
type Group = { tab: Tab; label: string; icon: IconName; items?: Item[] };

const GROUPS: Group[] = [
  {
    tab: 'Dashboard',
    label: 'Dashboard',
    icon: 'dashboard',
    items: [{ id: 'health', label: 'Health history', intent: { kind: 'dashboard', id: 'health' } }],
  },
  {
    tab: 'Hardware',
    label: 'Hardware',
    icon: 'hardware',
    items: HARDWARE_TABS.map(h => ({ id: h.key, label: h.label, intent: { kind: 'hardware' as const, id: h.key } })),
  },
  { tab: 'Sensors', label: 'Sensors', icon: 'sensors' },
  {
    tab: 'Tests',
    label: 'Tests',
    icon: 'tests',
    items: TESTS.map(x => ({ id: x.id, label: x.title, intent: { kind: 'test' as const, id: x.id } })),
  },
  {
    tab: 'Tools',
    label: 'Tools',
    icon: 'tools',
    items: TOOLS.map(x => ({ id: x.id, label: x.title, intent: { kind: 'tool' as const, id: x.id } })),
  },
  {
    tab: 'Settings',
    label: 'Settings',
    icon: 'settings',
    items: [
      { id: 'about', label: 'About this app (simple guide)', intent: { kind: 'settings', id: 'about' } },
      { id: 'privacy', label: 'Privacy policy', intent: { kind: 'settings', id: 'privacy' } },
    ],
  },
];

const DURATION = 220;

const itemsWord = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`;

/**
 * Left-side menu that lists every bottom tab. Groups start closed so the list stays short; opening one closes
 * the others. Tapping an entry jumps straight to that tab, and for groups to the exact item inside it.
 */
export function SideMenu() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const open = useMenuStore(s => s.open);
  const setOpen = useMenuStore(s => s.setOpen);
  const go = useMenuStore(s => s.go);
  const panelW = Math.min(320, Math.round(width * 0.82));
  const slide = useRef(new Animated.Value(0)).current; // 0 closed .. 1 open
  const [mounted, setMounted] = useState(false);
  const [expanded, setExpanded] = useState<Tab | null>(null);

  useEffect(() => {
    if (open) {
      setMounted(true);
      Animated.timing(slide, { toValue: 1, duration: DURATION, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    } else if (mounted) {
      Animated.timing(slide, { toValue: 0, duration: DURATION - 40, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(
        ({ finished }) => finished && setMounted(false),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!mounted) return null;
  const here = currentTab();

  const choose = (tab: Tab, intent?: { kind: MenuIntent['kind']; id: string }) => {
    setOpen(false);
    if (intent) go(intent.kind, intent.id);
    if (navigationRef.isReady()) navigationRef.navigate(tab);
  };

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setOpen(false)}>
      <View style={StyleSheet.absoluteFill}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: slide.interpolate({ inputRange: [0, 1], outputRange: [0, 0.45] }) }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="Close menu" accessibilityRole="button" />
        </Animated.View>
        <Animated.View
          style={[
            styles.panel,
            {
              width: panelW,
              backgroundColor: t.surface,
              paddingTop: insets.top + spacing.lg,
              paddingBottom: insets.bottom + spacing.md,
              transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [-panelW, 0] }) }],
            },
          ]}>
          <View style={styles.head}>
            <Text style={[typography.title, { color: t.primary }]}>AndriodCheck</Text>
            <Text style={[typography.label, { color: t.textMuted }]}>Go anywhere in the app</Text>
          </View>
          <ScrollView contentContainerStyle={{ paddingBottom: spacing.lg }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Alfred, your assistant"
              onPress={() => {
                setOpen(false);
                useAlfredUi.getState().show('chat');
              }}
              style={({ pressed }) => [styles.row, { backgroundColor: t.surfaceAlt, opacity: pressed ? 0.7 : 1 }]}>
              <Icon name="alfred" color={t.primary} size={22} />
              <View style={styles.alfredText}>
                <Text style={[typography.heading, { color: t.primary }]}>Alfred</Text>
                <Text style={[typography.label, { color: t.textMuted }]}>Voice and chat assistant, tasks and notes</Text>
              </View>
            </Pressable>
            {GROUPS.map(g => {
              const isOpen = expanded === g.tab;
              const active = here === g.tab;
              return (
                <View key={g.tab}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={g.items ? { expanded: isOpen } : { selected: active }}
                    accessibilityLabel={g.items ? `${g.label}, ${itemsWord(g.items.length)}, ${isOpen ? 'tap to show less' : 'tap to show more'}` : g.label}
                    onPress={() => (g.items ? setExpanded(isOpen ? null : g.tab) : choose(g.tab))}
                    style={({ pressed }) => [styles.row, { backgroundColor: active ? t.primaryContainer : 'transparent', opacity: pressed ? 0.7 : 1 }]}>
                    <Icon name={g.icon} color={active ? t.primary : t.text} size={22} />
                    <Text style={[typography.heading, { color: active ? t.primary : t.text, flex: 1 }]}>{g.label}</Text>
                    {g.items ? (
                      <Text style={[typography.label, { color: t.textMuted }]}>{g.items.length}  {isOpen ? '▾' : '▸'}</Text>
                    ) : null}
                  </Pressable>
                  {g.items && isOpen ? (
                    <View style={{ paddingLeft: spacing.xl + spacing.md }}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => choose(g.tab)}
                        style={({ pressed }) => [styles.sub, { opacity: pressed ? 0.7 : 1 }]}>
                        <Text style={[typography.body, { color: t.primary, fontWeight: '700' }]}>{`Open ${g.label}`}</Text>
                      </Pressable>
                      {g.items.map(it => (
                        <Pressable
                          key={it.id}
                          accessibilityRole="button"
                          onPress={() => choose(g.tab, it.intent)}
                          style={({ pressed }) => [styles.sub, { opacity: pressed ? 0.7 : 1 }]}>
                          <Text style={[typography.body, { color: t.text }]}>{it.label}</Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', left: 0, top: 0, bottom: 0, borderTopRightRadius: radius.lg, borderBottomRightRadius: radius.lg, elevation: 16 },
  head: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, marginHorizontal: spacing.sm, borderRadius: radius.md },
  alfredText: { flex: 1 },
  sub: { paddingVertical: spacing.sm + 2, paddingRight: spacing.lg },
});
