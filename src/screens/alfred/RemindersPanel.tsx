import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfirmationDialog } from '../../components/ConfirmationDialog';
import { StandardizedFormField } from '../../components/FormField';
import { ActionButton, AdaptiveCard, EmptyState, ResponsiveContainer, ResponsiveGrid } from '../../components/layout';
import { addDays, dateKey, describeDate, timeOf } from '../../core/alfred/dateTime';
import { reminderLabel } from '../../core/alfred/reminderManager';
import { outcomeNotice } from '../../core/alfred/service';
import type { Reminder } from '../../core/alfred/types';
import { makeId } from '../../core/alfred/types';
import { groupReminders, reminderWhen } from '../../core/alfred/uiModel';
import { alfredService, ensureNotifications } from '../../hooks/alfredRuntime';
import { getReminderStatus, openNotificationSettings, ReminderStatus } from '../../native/alfredReminders';
import { useAlfredReminders, useAlfredTasks } from '../../store/alfredStores';
import { useScreenMargin } from '../../theme/responsive';
import { useTheme } from '../../theme/ThemeProvider';
import { spacing, typography } from '../../theme/tokens';
import { useNow } from './motion';
import { Badge, Banner, ChoiceChip } from './ui';

const TONE = { info: 'info', success: 'success', warning: 'warning', danger: 'danger', muted: 'muted' } as const;

/** Form state lives in the panel, so rotating or resizing never loses what was typed. */
type Draft = { open: boolean; editing: Reminder | null; reqId: string; title: string; date: string | null; timeText: string; error: string | null; saving: boolean };
const CLOSED: Draft = { open: false, editing: null, reqId: '', title: '', date: null, timeText: '', error: null, saving: false };

function ReminderForm({ d, set, onSave, onCancel }: { d: Draft; set: (p: Partial<Draft>) => void; onSave: () => void; onCancel: () => void }) {
  const margin = useScreenMargin();
  const t = useTheme();
  const now = Date.now();
  const today = dateKey(now);
  return (
    <ScrollView contentContainerStyle={[styles.formBody, margin]} keyboardShouldPersistTaps="handled">
      <ResponsiveContainer style={styles.stack}>
        <Text accessibilityRole="header" style={[typography.title, { color: t.text }]}>{d.editing ? 'Reschedule reminder' : 'New reminder'}</Text>
        <StandardizedFormField label="Remind me to" value={d.title} onChangeText={v => set({ title: v, error: null })} placeholder="For example: drink water" maxLength={160} />
        <Text style={[typography.label, { color: t.textMuted }]}>Day</Text>
        <View style={styles.wrap}>
          <ChoiceChip label="Today" selected={d.date === today} onPress={() => set({ date: today })} />
          <ChoiceChip label="Tomorrow" selected={d.date === addDays(today, 1)} onPress={() => set({ date: addDays(today, 1) })} />
          <ChoiceChip label="In 2 days" selected={d.date === addDays(today, 2)} onPress={() => set({ date: addDays(today, 2) })} />
        </View>
        <View style={styles.dateStep}>
          <ChoiceChip label="‹ Day before" onPress={() => set({ date: addDays(d.date ?? today, -1) })} />
          <Text style={[typography.heading, styles.dateText, { color: t.text }]}>{d.date ? describeDate(d.date, now) : 'Choose a day'}</Text>
          <ChoiceChip label="Day after ›" onPress={() => set({ date: addDays(d.date ?? today, 1) })} />
        </View>
        <StandardizedFormField label="Time" value={d.timeText} onChangeText={v => set({ timeText: v, error: null })} placeholder="For example 8 pm or 20:00" />
        {d.error ? <Banner tone="danger" text={d.error} /> : null}
        <ActionButton label={d.saving ? 'Saving…' : 'Save reminder'} onPress={onSave} disabled={d.saving} />
        <ActionButton label="Cancel" tone="quiet" onPress={onCancel} />
      </ResponsiveContainer>
    </ScrollView>
  );
}

/** Explains whether Android will show reminders, and offers the permission or the settings page. Nothing is asked until a button is tapped. */
function NotificationCard() {
  const t = useTheme();
  const [st, setSt] = useState<ReminderStatus | null>(null);
  const [read, setRead] = useState(false);

  const refresh = useCallback(() => {
    getReminderStatus().then(s => {
      setSt(s);
      setRead(true);
    });
  }, []);
  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', s => s === 'active' && refresh());
    return () => sub.remove();
  }, [refresh]);

  if (!read) return null;
  if (!st) return <Banner text="Reminders are not available in this build." tone="warning" />;
  const ok = st.notificationsEnabled && !st.channelBlocked;
  return (
    <AdaptiveCard title="Notification status" tone={ok ? 'success' : 'warning'}>
      <Text style={[typography.body, { color: t.text }]}>
        {ok
          ? 'Android can show Alfred reminders. Android may delay a reminder a little to save battery, and it cannot be guaranteed after a force-stop.'
          : st.channelBlocked
            ? 'The Alfred reminders channel is switched off in Android settings. Reminders are saved, but Android will not show them.'
            : st.permissionRequired && !st.permissionGranted
              ? 'Android has not allowed notifications for this app yet. Reminders are saved, but Android may not show them until you allow notifications.'
              : 'Notifications are switched off for this app in Android settings. Reminders are saved, but Android will not show them.'}
      </Text>
      {!ok ? (
        <View style={styles.stack}>
          {st.permissionRequired && !st.permissionGranted ? (
            <ActionButton
              label="Allow notifications"
              onPress={async () => {
                await ensureNotifications();
                refresh();
              }}
            />
          ) : null}
          <ActionButton label="Open notification settings" tone="quiet" onPress={() => openNotificationSettings()} />
        </View>
      ) : null}
    </AdaptiveCard>
  );
}

type RowProps = { r: Reminder; now: number; taskTitle: string | null; onSnooze: (min: number) => void; onReschedule: () => void; onCancel: () => void; onComplete: () => void; onDelete: () => void };

const ReminderCard = React.memo(function ReminderCardView({ r, now, taskTitle, onSnooze, onReschedule, onCancel, onComplete, onDelete }: RowProps) {
  const t = useTheme();
  const label = reminderLabel(r, now);
  const waiting = r.status === 'pending' || r.status === 'scheduled' || r.status === 'failed';
  const finished = r.status === 'completed' || r.status === 'cancelled';
  return (
    <AdaptiveCard accessibilityLabel={`${r.title}, ${reminderWhen(r, now)}, ${label.text}`}>
      <Text style={[typography.heading, { color: t.text }]}>{r.title}</Text>
      <Text style={[typography.body, { color: t.textMuted }]}>{reminderWhen(r, now)}</Text>
      <View style={styles.wrap}>
        <Badge text={label.text} tone={TONE[label.tone]} />
        {taskTitle ? <Badge text={`Task: ${taskTitle}`} tone="muted" /> : null}
      </View>
      {r.error && r.status === 'failed' ? <Text style={[typography.label, { color: t.danger }]}>{r.error}</Text> : null}
      <View style={styles.wrap}>
        {!finished ? <ChoiceChip label="Snooze 10 min" onPress={() => onSnooze(10)} /> : null}
        {!finished ? <ChoiceChip label="Snooze 1 hour" onPress={() => onSnooze(60)} /> : null}
        {!finished ? <ChoiceChip label="Reschedule" onPress={onReschedule} /> : null}
        {r.status === 'cancelled' ? <ChoiceChip label="Reschedule" onPress={onReschedule} /> : null}
        {!finished && r.status !== 'pending' ? <ChoiceChip label="Mark completed" onPress={onComplete} /> : null}
        {waiting ? <ChoiceChip label="Cancel reminder" onPress={onCancel} /> : null}
        <ChoiceChip label="Delete" onPress={onDelete} />
      </View>
    </AdaptiveCard>
  );
});

function Group({ title, list, render }: { title: string; list: Reminder[]; render: (r: Reminder) => React.ReactNode }) {
  const t = useTheme();
  if (!list.length) return null;
  return (
    <View style={styles.stack}>
      <Text accessibilityRole="header" style={[typography.heading, { color: t.text }]}>
        {title} ({list.length})
      </Text>
      <ResponsiveGrid>{list.map(render)}</ResponsiveGrid>
    </View>
  );
}

/** Reminders in three groups (upcoming, past, completed/cancelled) with snooze, reschedule, cancel and the real notification status. */
export function RemindersPanel() {
  const margin = useScreenMargin();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const now = useNow(30000);
  const reminders = useAlfredReminders(s => s.items);
  const tasks = useAlfredTasks(s => s.items);
  const [draft, setDraft] = useState<Draft>(CLOSED);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'warning' | 'success' } | null>(null);
  const [confirm, setConfirm] = useState<{ r: Reminder; kind: 'cancel' | 'delete' } | null>(null);

  const groups = useMemo(() => groupReminders(reminders, now), [reminders, now]);
  const titleOf = useMemo(() => new Map(tasks.map(x => [x.id, x.title])), [tasks]);
  const patch = useCallback((p: Partial<Draft>) => setDraft(d => ({ ...d, ...p })), []);
  const close = useCallback(() => setDraft(CLOSED), []);
  const openNew = () => setDraft({ ...CLOSED, open: true, reqId: makeId('r'), date: dateKey(Date.now()) });
  const openEdit = useCallback((r: Reminder) => setDraft({ ...CLOSED, open: true, editing: r, reqId: r.id, title: r.title, date: dateKey(r.atMs > Date.now() ? r.atMs : Date.now()), timeText: r.atMs > Date.now() ? timeOf(r.atMs) : '' }), []);

  const report = useCallback((outcome: Parameters<typeof outcomeNotice>[0]) => {
    const msg = outcomeNotice(outcome);
    if (!msg || outcome === 'scheduled') setNotice(null);
    else setNotice({ text: msg, tone: 'warning' });
  }, []);

  const save = async () => {
    const d = draftRef.current;
    if (d.saving) return;
    patch({ saving: true, error: null });
    const r = await alfredService().saveReminder({ id: d.editing?.id, title: d.title, date: d.date, timeText: d.timeText }, { newId: d.reqId });
    if (!r.ok) {
      patch({ saving: false, error: r.error });
      return;
    }
    report(r.outcome);
    close();
  };
  const snooze = useCallback(
    async (r: Reminder, min: number) => {
      const res = await alfredService().snoozeReminder(r.id, min);
      if (res.ok) report(res.outcome);
      else setNotice({ text: res.error, tone: 'warning' });
    },
    [report],
  );
  const complete = useCallback((r: Reminder) => {
    alfredService().completeReminder(r.id);
  }, []);
  const doConfirm = async () => {
    const c = confirm;
    setConfirm(null);
    if (!c) return;
    if (c.kind === 'cancel') await alfredService().cancelReminder(c.r.id);
    else await alfredService().deleteReminder(c.r.id);
  };

  const card = (r: Reminder) => (
    <ReminderCard
      key={r.id}
      r={r}
      now={now}
      taskTitle={r.taskId ? (titleOf.get(r.taskId) ?? null) : null}
      onSnooze={m => snooze(r, m)}
      onReschedule={() => openEdit(r)}
      onCancel={() => setConfirm({ r, kind: 'cancel' })}
      onComplete={() => complete(r)}
      onDelete={() => setConfirm({ r, kind: 'delete' })}
    />
  );

  return (
    <>
      <ScrollView contentContainerStyle={[styles.listBody, margin]} keyboardShouldPersistTaps="handled">
        <ResponsiveContainer style={styles.stack}>
          <ActionButton label="New reminder" onPress={openNew} />
          <NotificationCard />
          {notice ? <Banner tone={notice.tone} text={notice.text} action={{ label: 'Dismiss', onPress: () => setNotice(null) }} /> : null}
          {reminders.length === 0 ? (
            <AdaptiveCard>
              <EmptyState title="No reminders yet" message={'Tap New reminder, or ask Alfred: "Remind me to drink water at 8 pm".'} action={{ label: 'New reminder', onPress: openNew }} />
            </AdaptiveCard>
          ) : null}
          <Group title="Upcoming" list={groups.upcoming} render={card} />
          <Group title="Past" list={groups.past} render={card} />
          <Group title="Completed and cancelled" list={groups.done} render={card} />
        </ResponsiveContainer>
      </ScrollView>
      <Modal visible={draft.open} animationType="slide" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
        <View style={[styles.fill, { backgroundColor: t.background, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <ReminderForm d={draft} set={patch} onSave={save} onCancel={close} />
        </View>
      </Modal>
      <ConfirmationDialog
        visible={confirm != null}
        title={confirm?.kind === 'delete' ? 'Delete this reminder?' : 'Cancel this reminder?'}
        message={confirm ? (confirm.kind === 'delete' ? `"${confirm.r.title}" will be deleted for good.` : `"${confirm.r.title}" will not notify you. It stays in your history as cancelled.`) : undefined}
        confirmLabel={confirm?.kind === 'delete' ? 'Delete' : 'Cancel reminder'}
        cancelLabel="Keep it"
        destructive
        onConfirm={doConfirm}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stack: { gap: spacing.md },
  listBody: { paddingVertical: spacing.lg, paddingBottom: spacing.xxl },
  formBody: { paddingVertical: spacing.lg, paddingBottom: spacing.xxl },
  dateText: { flex: 1, textAlign: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  dateStep: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
});
