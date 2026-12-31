import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Keyboard, LayoutChangeEvent, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ResponsiveHeader, TabletSplitView } from '../../components/layout';
import { useAlfred } from '../../hooks/useAlfred';
import { AlfredSection, useAlfredUi } from '../../store/alfredStores';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, spacing, TOUCH, typography } from '../../theme/tokens';
import { AlfredSettingsScreen } from './AlfredSettingsScreen';
import { ScrollView } from 'react-native';
import { ChatPanel } from './ChatPanel';
import { DailyRoutineScreen } from './DailyRoutineScreen';
import { HomePanel, SummaryCards } from './HomePanel';
import { NotesPanel } from './NotesPanel';
import { RemindersPanel } from './RemindersPanel';
import { VoicePanel } from './VoicePanel';

const SECTIONS: { key: Exclude<AlfredSection, 'settings'>; label: string }[] = [
  { key: 'home', label: 'Home' },
  { key: 'voice', label: 'Voice' },
  { key: 'chat', label: 'Chat' },
  { key: 'routine', label: 'Routine' },
  { key: 'notes', label: 'Notes' },
  { key: 'reminders', label: 'Reminders' },
];

/** True while the app is in the foreground. Alfred listens and speaks only then. */
function useAppForeground(): boolean {
  const [fg, setFg] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => setFg(s === 'active'));
    return () => sub.remove();
  }, []);
  return fg;
}

/**
 * Extra bottom space needed while the keyboard is open. Whether Android also shrinks this window (adjustResize) differs between phones and
 * inside a Modal, so nothing is assumed: the keyboard's top edge (from the keyboard event) is compared with where the root view actually
 * ends on screen, and only the part still covered is padded. The input row therefore always sits just above the keyboard.
 */
function useKeyboardPad() {
  const root = useRef<React.ComponentRef<typeof View>>(null);
  const [kbTop, setKbTop] = useState<number | null>(null);
  const [pad, setPad] = useState(0);
  useEffect(() => {
    const a = Keyboard.addListener('keyboardDidShow', e => setKbTop(e.endCoordinates.screenY));
    const b = Keyboard.addListener('keyboardDidHide', () => {
      setKbTop(null);
      setPad(0);
    });
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  const measure = useCallback(() => {
    if (kbTop == null) return;
    root.current?.measureInWindow((_x, y, _w, h) => setPad(Math.max(0, Math.round(y + h - kbTop))));
  }, [kbTop]);
  useEffect(() => {
    measure();
  }, [measure]);
  return { root, pad, open: kbTop != null, onLayout: (_e: LayoutChangeEvent) => measure() };
}

function Content() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const section = useAlfredUi(s => s.section);
  const setSection = useAlfredUi(s => s.setSection);
  const hide = useAlfredUi(s => s.hide);
  const kbd = useKeyboardPad();
  const foreground = useAppForeground();
  const alfred = useAlfred(foreground);
  const { voice, busy } = alfred;

  const state = voice.listenState === 'listening' || voice.listenState === 'starting' ? 'Listening…' : voice.listenState === 'processing' ? 'Processing…' : voice.speaking ? 'Speaking…' : busy ? 'Working…' : 'Ready';
  const voiceLine = !voice.statusRead
    ? 'Checking voice…'
    : voice.status && !voice.status.offlineReady
      ? 'Offline voice input unavailable · typing works'
      : alfred.settings.voiceResponses
        ? 'Voice input ready · spoken answers on'
        : 'Voice input ready · text-only answers';

  const chat = <ChatPanel alfred={alfred} />;
  if (section === 'voice') {
    return (
      <View ref={kbd.root} style={[styles.fill, { backgroundColor: t.waveBg, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <VoicePanel alfred={alfred} />
      </View>
    );
  }
  return (
    <View ref={kbd.root} style={[styles.fill, { backgroundColor: t.background, paddingTop: insets.top, paddingBottom: kbd.open ? kbd.pad : insets.bottom }]} onLayout={kbd.onLayout}>
      <ResponsiveHeader
        title="Alfred"
        subtitle={`${state} · ${voiceLine}`}
        left={
          <Pressable accessibilityRole="button" accessibilityLabel="Close Alfred" onPress={hide} style={styles.back}>
            <Text style={[typography.heading, { color: t.primary }]}>‹ Back</Text>
          </Pressable>
        }
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Alfred settings"
            accessibilityState={{ selected: section === 'settings' }}
            onPress={() => setSection(section === 'settings' ? 'home' : 'settings')}
            style={[styles.gear, { backgroundColor: section === 'settings' ? t.primaryContainer : t.surfaceAlt }]}>
            <Text style={[typography.heading, { color: t.primary }]}>⚙</Text>
          </Pressable>
        }
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabScroll} contentContainerStyle={styles.tabs} accessibilityRole="tablist">
        {SECTIONS.map(x => {
          const on = section === x.key;
          return (
            <Pressable
              key={x.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={x.label}
              onPress={() => setSection(x.key)}
              style={[styles.tab, { backgroundColor: on ? t.primary : t.surfaceAlt }]}>
              <Text style={[typography.heading, { color: on ? t.background : t.text }]}>{x.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={styles.fill}>
        {section === 'home' ? <HomePanel alfred={alfred} /> : null}
        {section === 'chat' ? (
          <TabletSplitView
            ratio={0.62}
            primary={chat}
            secondary={
              <ScrollView contentContainerStyle={styles.side}>
                <SummaryCards compactTitles columns={1} />
              </ScrollView>
            }
          />
        ) : null}
        {section === 'routine' ? <DailyRoutineScreen /> : null}
        {section === 'notes' ? <NotesPanel /> : null}
        {section === 'reminders' ? <RemindersPanel /> : null}
        {section === 'settings' ? <AlfredSettingsScreen alfred={alfred} /> : null}
      </View>
    </View>
  );
}

/**
 * Alfred, the built-in assistant, as a full-screen layer over the tabs (like the tools). It is opened from the side menu and the
 * Dashboard, so the six bottom tabs stay as they are. Closing it ends any listening or speech.
 */
export function AlfredModal() {
  const open = useAlfredUi(s => s.open);
  const section = useAlfredUi(s => s.section);
  const setSection = useAlfredUi(s => s.setSection);
  const hide = useAlfredUi(s => s.hide);
  return (
    <Modal
      visible={open}
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => (section === 'home' ? hide() : setSection('home'))}>
      {open ? <Content /> : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  tabScroll: { flexGrow: 0 },
  tabs: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.sm },
  tab: { minHeight: TOUCH, paddingHorizontal: spacing.lg, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  side: { padding: spacing.lg },
  back: { minWidth: TOUCH, minHeight: TOUCH, justifyContent: 'center' },
  gear: { width: TOUCH, height: TOUCH, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
