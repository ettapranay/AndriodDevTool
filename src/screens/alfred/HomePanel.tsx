import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AdaptiveCard, EmptyState, ResponsiveContainer, ResponsiveGrid } from '../../components/layout';
import { dateKey, formatTime, timeOf } from '../../core/alfred/dateTime';
import { sortNotes } from '../../core/alfred/notesManager';
import { summarizeDay } from '../../core/alfred/taskManager';
import { daySummaryLine, greetingLine, relativeTime, reminderWhen, taskWhen, groupReminders } from '../../core/alfred/uiModel';
import { useAlfred } from '../../hooks/useAlfred';
import { useAlfredChat, useAlfredNotes, useAlfredReminders, useAlfredTasks, useAlfredUi } from '../../store/alfredStores';
import { useScreenMargin, useWindowClass } from '../../theme/responsive';
import { useTheme } from '../../theme/ThemeProvider';
import { borderWidth, elevationStyle, radius, spacing, TOUCH, typography } from '../../theme/tokens';
import { MessageInput } from './ChatPanel';
import { useNow } from './motion';
import { ChoiceChip } from './ui';

type Alfred = ReturnType<typeof useAlfred>;

/** The shortcut cards. Each sends the same sentence the user could type, so they run through Alfred's one command engine. */
export const HOME_SHORTCUTS: { key: string; label: string; hint: string; text: string; goChat: boolean }[] = [
  { key: 'torch', label: 'Turn on flashlight', hint: 'Phone torch', text: 'Turn on the flashlight', goChat: true },
  { key: 'battery', label: 'Battery status', hint: 'Level and charging', text: "What's my battery level?", goChat: true },
  { key: 'storage', label: 'Storage analyzer', hint: 'How full is it', text: 'Open storage analyzer', goChat: false },
  { key: 'network', label: 'Network analyzer', hint: 'Wi-Fi and speed', text: 'Open network analyzer', goChat: false },
  { key: 'diagnosis', label: 'Full device diagnosis', hint: 'One-tap check', text: 'Open full diagnosis', goChat: false },
  { key: 'task', label: 'Add a task', hint: 'By chat or voice', text: 'Add a task', goChat: true },
  { key: 'note', label: 'Create a note', hint: 'Saved on this phone', text: 'Create a note', goChat: true },
  { key: 'routine', label: "Today's routine", hint: 'Tasks and reminders', text: 'Open daily routine', goChat: false },
];

function ShortcutCard({ label, hint, onPress }: { label: string; hint: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [styles.shortcut, elevationStyle(1, t.shadow), { backgroundColor: t.surface, borderColor: t.border, opacity: pressed ? 0.8 : 1 }]}>
      <View style={[styles.dot, { backgroundColor: t.primaryContainer }]}>
        <View style={[styles.dotInner, { backgroundColor: t.primary }]} />
      </View>
      <Text style={[typography.heading, { color: t.text }]}>{label}</Text>
      <Text style={[typography.label, { color: t.textMuted }]}>{hint}</Text>
    </Pressable>
  );
}

/** Quick-action grid used on the home screen and in the tablet side panel. */
export function ShortcutGrid({ alfred, columns }: { alfred: Alfred; columns?: number }) {
  const setSection = useAlfredUi(s => s.setSection);
  const w = useWindowClass();
  return (
    <ResponsiveGrid columns={columns ?? (w.largeText ? 1 : w.cls === 'compact' ? 2 : w.cls === 'medium' ? 3 : 4)} gap={spacing.sm}>
      {HOME_SHORTCUTS.map(s => (
        <ShortcutCard
          key={s.key}
          label={s.label}
          hint={s.hint}
          onPress={() => {
            if (s.goChat) setSection('chat');
            alfred.send(s.text);
          }}
        />
      ))}
    </ResponsiveGrid>
  );
}

/** Today's tasks, the next reminders and a notes shortcut. Used on the home screen and as the tablet side panel. */
export function SummaryCards({ compactTitles, columns }: { compactTitles?: boolean; columns?: number }) {
  const t = useTheme();
  const now = useNow();
  const tasks = useAlfredTasks(s => s.items);
  const reminders = useAlfredReminders(s => s.items);
  const notes = useAlfredNotes(s => s.items);
  const setSection = useAlfredUi(s => s.setSection);
  const today = dateKey(now);
  const sum = useMemo(() => summarizeDay(tasks, today, now), [tasks, today, now]);
  const next = useMemo(() => groupReminders(reminders, now).upcoming.slice(0, 3), [reminders, now]);
  const latest = useMemo(() => sortNotes(notes)[0], [notes]);
  const todayPending = useMemo(() => tasks.filter(x => !x.done && x.dueDate === today).slice(0, 3), [tasks, today]);
  return (
    <ResponsiveGrid columns={columns}>
      <AdaptiveCard key="today" title={compactTitles ? 'Today' : "Today's routine"} accessibilityLabel={`Today's routine. ${daySummaryLine(sum.total, sum.pending, sum.overdue)}`}>
        <Text style={[typography.body, { color: t.text }]}>{daySummaryLine(sum.total, sum.pending, sum.overdue)}</Text>
        {todayPending.map(x => (
          <Text key={x.id} numberOfLines={2} style={[typography.label, { color: t.textMuted }]}>
            • {x.title} ({taskWhen(x, now)})
          </Text>
        ))}
        <View style={styles.wrap}>
          <ChoiceChip label="Open Daily Routine" onPress={() => setSection('routine')} />
        </View>
      </AdaptiveCard>
      <AdaptiveCard key="reminders" title="Upcoming reminders">
        {next.length === 0 ? <Text style={[typography.body, { color: t.textMuted }]}>No reminders coming up.</Text> : null}
        {next.map(r => (
          <View key={r.id} style={styles.reminderRow} accessible accessibilityLabel={`${r.title}, ${reminderWhen(r, now)}`}>
            <Text numberOfLines={2} style={[typography.body, styles.grow, { color: t.text }]}>{r.title}</Text>
            <Text style={[typography.label, { color: t.textMuted }]}>{reminderWhen(r, now)}</Text>
          </View>
        ))}
        <View style={styles.wrap}>
          <ChoiceChip label="All reminders" onPress={() => setSection('reminders')} />
        </View>
      </AdaptiveCard>
      <AdaptiveCard key="notes" title="Notes">
        {latest ? (
          <Text numberOfLines={2} style={[typography.body, { color: t.text }]}>
            {notes.length} {notes.length === 1 ? 'note' : 'notes'}. Latest: {latest.title} ({relativeTime(latest.updatedAt, now)})
          </Text>
        ) : (
          <Text style={[typography.body, { color: t.textMuted }]}>No notes yet.</Text>
        )}
        <View style={styles.wrap}>
          <ChoiceChip label="Open notes" onPress={() => setSection('notes')} />
        </View>
      </AdaptiveCard>
    </ResponsiveGrid>
  );
}

/** Alfred's home: greeting, date and time, voice and text input, shortcuts, today's summary, reminders, notes and recent conversations. */
export function HomePanel({ alfred }: { alfred: Alfred }) {
  const margin = useScreenMargin();
  const t = useTheme();
  const now = useNow(30000);
  const w = useWindowClass();
  const setSection = useAlfredUi(s => s.setSection);
  const messages = useAlfredChat(s => s.messages);
  const { voice, busy } = alfred;
  const recent = useMemo(() => messages.filter(m => m.role === 'user').slice(-3).reverse(), [messages]);
  const dateText = new Date(now).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const state = voice.listenState !== 'idle' ? 'Listening…' : voice.speaking ? 'Speaking…' : busy ? 'Working…' : 'Ready';
  const micDown = voice.statusRead && voice.status != null && !voice.status.recognitionAvailable;
  const listening = voice.listenState === 'listening' || voice.listenState === 'starting';

  const hero = (
    <AdaptiveCard tone="info" accessibilityLabel={`${greetingLine(now)} ${dateText}, ${formatTime(timeOf(now))}. Alfred is ${state}`}>
      <View style={styles.heroTop}>
        <View style={[styles.avatar, { backgroundColor: t.primary }]}>
          <Text style={[typography.title, { color: t.onPrimary }]}>A</Text>
        </View>
        <View style={styles.grow}>
          <Text style={[typography.title, { color: t.text }]}>Alfred</Text>
          <Text style={[typography.label, { color: t.textMuted }]}>
            {dateText} · {formatTime(timeOf(now))}
          </Text>
        </View>
        <Text style={[typography.label, styles.statusPill, { color: state === 'Ready' ? t.success : t.primary, borderColor: state === 'Ready' ? t.success : t.primary }]}>{state}</Text>
      </View>
      <Text style={[typography.heading, { color: t.text }]}>{greetingLine(now)}</Text>
      <View style={styles.micRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={listening ? 'Finish listening' : 'Speak to Alfred'}
          accessibilityState={{ disabled: micDown }}
          disabled={micDown}
          onPress={() => {
            setSection('chat');
            if (listening) voice.stopListening();
            else voice.startListening();
          }}
          style={({ pressed }) => [styles.micButton, { backgroundColor: listening ? t.danger : t.primary, opacity: micDown ? 0.4 : pressed ? 0.85 : 1 }]}>
          <Text style={[typography.heading, { color: t.onPrimary }]}>{listening ? 'Stop' : 'Speak'}</Text>
        </Pressable>
        <Text style={[typography.label, styles.grow, { color: t.textMuted }]}>
          {micDown ? 'No speech recognition on this phone: type instead.' : 'Tap Speak, or type below. Alfred listens only while you tap.'}
        </Text>
      </View>
    </AdaptiveCard>
  );

  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={[styles.content, margin]} keyboardShouldPersistTaps="handled">
        <ResponsiveContainer style={styles.stack}>
          {hero}
          <Text accessibilityRole="header" style={[typography.heading, { color: t.text }]}>Quick commands</Text>
          <ShortcutGrid alfred={alfred} />
          <SummaryCards columns={w.isWide && !w.largeText ? (w.cls === 'expanded' ? 3 : 2) : 1} />
          <AdaptiveCard title="Recent conversations">
            {recent.length === 0 ? (
              <EmptyState title="No conversations yet" message="Say or type a command above and it will show up here." />
            ) : (
              recent.map(m => (
                <Pressable key={m.id} accessibilityRole="button" accessibilityLabel={`Open conversation: ${m.text}`} onPress={() => setSection('chat')} style={styles.recent}>
                  <Text numberOfLines={2} style={[typography.body, { color: t.text }]}>{m.text}</Text>
                  <Text style={[typography.label, { color: t.textMuted }]}>{relativeTime(m.at, now)}</Text>
                </Pressable>
              ))
            )}
            <View style={styles.wrap}>
              <ChoiceChip label="Open full conversation" onPress={() => setSection('chat')} />
            </View>
          </AdaptiveCard>
        </ResponsiveContainer>
      </ScrollView>
      <MessageInput alfred={alfred} onSent={() => setSection('chat')} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  content: { paddingVertical: spacing.lg, paddingBottom: spacing.xl },
  stack: { gap: spacing.md },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  statusPill: { borderWidth: borderWidth.thin, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  micRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.xs },
  micButton: { minHeight: TOUCH, minWidth: 96, paddingHorizontal: spacing.lg, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  shortcut: { borderWidth: borderWidth.thin, borderRadius: radius.lg, padding: spacing.md, gap: 4, minHeight: 104 },
  dot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  dotInner: { width: 12, height: 12, borderRadius: 6 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  reminderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 2 },
  recent: { minHeight: TOUCH, justifyContent: 'center', gap: 2, paddingVertical: spacing.xs },
});
