import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfirmationDialog } from '../../components/ConfirmationDialog';
import { StandardizedFormField } from '../../components/FormField';
import { ActionButton, AdaptiveCard, EmptyState, ResponsiveContainer, TabletSplitView } from '../../components/layout';
import { Segmented } from '../../components/Segmented';
import { addDays, dateKey, describeDate } from '../../core/alfred/dateTime';
import { upcomingReminders } from '../../core/alfred/reminderManager';
import { outcomeNotice } from '../../core/alfred/service';
import { sortTasks, summarizeDay } from '../../core/alfred/taskManager';
import { DEFAULT_CATEGORIES, makeId, Priority, Reminder, Task } from '../../core/alfred/types';
import { TASK_STATUS_LABEL, taskReminder, tasksForFilter, taskStatus, taskWhen, UI_TASK_FILTERS, UiTaskFilter } from '../../core/alfred/uiModel';
import { alfredService } from '../../hooks/alfredRuntime';
import { useAlfredReminders, useAlfredSettings, useAlfredTasks, useAlfredUi } from '../../store/alfredStores';
import { useScreenMargin, useWindowClass } from '../../theme/responsive';
import { useTheme } from '../../theme/ThemeProvider';
import { borderWidth, elevationStyle, radius, spacing, TOUCH, typography } from '../../theme/tokens';
import { useNow } from './motion';
import { Badge, Banner, ChoiceChip, priorityTone } from './ui';

export const NOTIFICATION_NOTE = 'Notifications are not allowed for this app, so the reminder is saved but Android may not show its notification.';

const EMPTY_TEXT: Record<UiTaskFilter, string> = {
  all: '',
  today: 'Nothing is due today.',
  upcoming: 'No upcoming tasks. Dated tasks you add will show up here.',
  overdue: 'Nothing is overdue. Nicely done.',
  completed: 'No completed tasks yet.',
};

const TONE_MAP = { info: 'info', success: 'success', warning: 'warning', danger: 'danger', muted: 'muted' } as const;

function StatBox({ label, value, danger }: { label: string; value: number; danger?: boolean }) {
  const t = useTheme();
  return (
    <View style={[styles.stat, { backgroundColor: t.surfaceAlt }]} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[typography.title, { color: danger && value > 0 ? t.danger : t.text }]}>{value}</Text>
      <Text style={[typography.label, { color: t.textMuted }]}>{label}</Text>
    </View>
  );
}

const ACCENT: Record<string, 'danger' | 'primary' | 'info' | 'success' | 'textMuted'> = { overdue: 'danger', today: 'primary', upcoming: 'info', completed: 'success', someday: 'textMuted' };

type CardProps = { task: Task; reminders: Reminder[]; now: number; onToggle: () => void; onEdit: () => void; onDelete: () => void; selected?: boolean };

/** A task card: title, when, category, priority, reminder state, a checkbox, and edit / delete. Overdue, due today, upcoming and completed look different. */
const TaskCard = React.memo(function TaskCardView({ task, reminders, now, onToggle, onEdit, onDelete, selected }: CardProps) {
  const t = useTheme();
  const status = taskStatus(task, now);
  const accent = t[ACCENT[status]];
  const rem = taskReminder(task, reminders, now);
  return (
    <View
      style={[styles.card, elevationStyle(1, t.shadow), { backgroundColor: t.surface, borderColor: selected || status === 'overdue' ? (selected ? t.primary : accent) : t.border }]}
      accessible={false}>
      <View style={styles.cardTop}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: task.done }}
          accessibilityLabel={`${task.done ? 'Mark pending' : 'Mark completed'}: ${task.title}`}
          onPress={onToggle}
          style={styles.checkHit}>
          <View style={[styles.check, task.done ? { borderColor: t.success, backgroundColor: t.success } : { borderColor: accent }]}>{task.done ? <Text style={[styles.tick, { color: t.background }]}>✓</Text> : null}</View>
        </Pressable>
        <View style={styles.taskBody}>
          <Text style={[typography.heading, task.done && styles.struck, { color: task.done ? t.textMuted : t.text }]}>{task.title}</Text>
          <Text style={[typography.label, { color: status === 'overdue' ? t.danger : t.textMuted }]}>
            {taskWhen(task, now)} · {task.category}
          </Text>
          <View style={styles.badges}>
            <Badge text={TASK_STATUS_LABEL[status]} tone={status === 'overdue' ? 'danger' : status === 'completed' ? 'success' : status === 'today' ? 'primary' : status === 'upcoming' ? 'info' : 'muted'} />
            <Badge text={`${task.priority === 'high' ? 'High' : task.priority === 'low' ? 'Low' : 'Medium'} priority`} tone={priorityTone(task.priority)} />
            {rem ? <Badge text={rem.text} tone={TONE_MAP[rem.tone]} /> : null}
          </View>
        </View>
      </View>
      <View style={styles.cardActions}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Edit task ${task.title}`} onPress={onEdit} style={styles.action}>
          <Text style={[typography.heading, { color: t.primary }]}>Edit</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Delete task ${task.title}`} onPress={onDelete} style={styles.action}>
          <Text style={[typography.heading, { color: t.danger }]}>Delete</Text>
        </Pressable>
      </View>
    </View>
  );
});

/** What the form is holding. It lives in the screen (not in the form), so turning the phone or resizing the window never loses typed text. */
type Draft = { open: boolean; editing: Task | null; reqId: string; title: string; category: string; priority: Priority; date: string | null; timeText: string; error: string | null; saving: boolean };
const CLOSED: Draft = { open: false, editing: null, reqId: '', title: '', category: 'Other', priority: 'medium', date: null, timeText: '', error: null, saving: false };

type FormProps = { d: Draft; set: (p: Partial<Draft>) => void; onSave: () => void; onCancel: () => void; onDelete: () => void };

function TaskForm({ d, set, onSave, onCancel, onDelete }: FormProps) {
  const margin = useScreenMargin();
  const t = useTheme();
  const custom = useAlfredSettings(s => s.customCategories);
  const categories = useMemo(() => [...DEFAULT_CATEGORIES, ...custom], [custom]);
  const now = Date.now();
  const today = dateKey(now);
  return (
    <ScrollView contentContainerStyle={[styles.formBody, margin]} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={[typography.title, { color: t.text }]}>{d.editing ? 'Edit task' : 'New task'}</Text>
      <StandardizedFormField label="Task" value={d.title} onChangeText={v => set({ title: v, error: null })} placeholder="What needs doing?" maxLength={160} />
      <Text style={[typography.label, { color: t.textMuted }]}>Day (optional)</Text>
      <View style={styles.wrap}>
        <ChoiceChip label="No date" selected={d.date == null} onPress={() => set({ date: null })} />
        <ChoiceChip label="Today" selected={d.date === today} onPress={() => set({ date: today })} />
        <ChoiceChip label="Tomorrow" selected={d.date === addDays(today, 1)} onPress={() => set({ date: addDays(today, 1) })} />
      </View>
      <View style={styles.dateStep}>
        <ChoiceChip label="‹ Day before" onPress={() => set({ date: addDays(d.date ?? today, -1) })} />
        <Text style={[typography.heading, styles.dateText, { color: t.text }]}>{d.date ? describeDate(d.date, now) : 'No date'}</Text>
        <ChoiceChip label="Day after ›" onPress={() => set({ date: addDays(d.date ?? today, 1) })} />
      </View>
      <StandardizedFormField label="Time (optional, needs a day)" value={d.timeText} onChangeText={v => set({ timeText: v, error: null })} placeholder="For example 8 pm or 20:00" helper="A reminder is set only when a day and a time are given." />
      <Text style={[typography.label, { color: t.textMuted }]}>Priority</Text>
      <Segmented<Priority>
        options={[
          { key: 'high', label: 'High' },
          { key: 'medium', label: 'Medium' },
          { key: 'low', label: 'Low' },
        ]}
        selected={d.priority}
        onSelect={p => set({ priority: p })}
      />
      <Text style={[typography.label, { color: t.textMuted }]}>Category</Text>
      <View style={styles.wrap}>
        {categories.map(c => (
          <ChoiceChip key={c} label={c} selected={d.category === c} onPress={() => set({ category: c })} />
        ))}
      </View>
      {d.error ? <Banner tone="danger" text={d.error} /> : null}
      <ActionButton label={d.saving ? 'Saving…' : 'Save task'} onPress={onSave} disabled={d.saving} />
      <ActionButton label="Cancel" tone="quiet" onPress={onCancel} />
      {d.editing ? <ActionButton label="Delete task" tone="danger" onPress={onDelete} /> : null}
    </ScrollView>
  );
}

/** Lists the pending tasks so one can be ticked off (the "Mark completed" quick action). */
function CompletePicker({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const tasks = useAlfredTasks(s => s.items);
  const pending = sortTasks(tasks.filter(x => !x.done));
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={[styles.fill, { backgroundColor: t.background, paddingTop: insets.top }]}>
        <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + spacing.xl }}>
          <ResponsiveContainer style={styles.pickerStack}>
            <Text accessibilityRole="header" style={[typography.title, { color: t.text }]}>Mark a task completed</Text>
            {pending.length === 0 ? <EmptyState title="Nothing to complete" message="You have no pending tasks." /> : null}
            {pending.map(task => (
              <Pressable key={task.id} accessibilityRole="button" accessibilityLabel={`Complete ${task.title}`} onPress={() => alfredService().toggleTask(task.id)} style={[styles.pickRow, { borderColor: t.border, backgroundColor: t.surface }]}>
                <Text style={[typography.heading, { color: t.text }]}>{task.title}</Text>
                <Text style={[typography.label, { color: t.primary }]}>Mark completed</Text>
              </Pressable>
            ))}
            <ActionButton label="Done" tone="quiet" onPress={onClose} />
          </ResponsiveContainer>
        </ScrollView>
      </View>
    </Modal>
  );
}

/** Alfred's Daily Routine: a day's tasks with counts, five filters, date selection and quick actions. On a tablet the editor sits beside the list. */
export function DailyRoutineScreen() {
  const margin = useScreenMargin();
  const t = useTheme();
  const w = useWindowClass();
  const insets = useSafeAreaInsets();
  const now = useNow();
  const tasks = useAlfredTasks(s => s.items);
  const reminders = useAlfredReminders(s => s.items);
  const setSection = useAlfredUi(s => s.setSection);
  const [date, setDate] = useState(() => dateKey(Date.now()));
  const [filter, setFilter] = useState<UiTaskFilter>('all');
  const [draft, setDraft] = useState<Draft>(CLOSED);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [pickOpen, setPickOpen] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'warning' | 'success' } | null>(null);
  const [confirm, setConfirm] = useState<Task | null>(null);

  const today = dateKey(now);
  const sum = summarizeDay(tasks, date, now);
  const upcoming = useMemo(() => upcomingReminders(reminders, now).length, [reminders, now]);
  const shown = useMemo(() => tasksForFilter(tasks, filter, date, now), [tasks, filter, date, now]);

  const patch = useCallback((p: Partial<Draft>) => setDraft(d => ({ ...d, ...p })), []);
  const openNew = () => setDraft({ ...CLOSED, open: true, reqId: makeId('t'), date });
  const openEdit = useCallback((task: Task) => setDraft({ ...CLOSED, open: true, editing: task, reqId: task.id, title: task.title, category: task.category, priority: task.priority, date: task.dueDate, timeText: task.dueTime ?? '' }), []);
  const close = useCallback(() => setDraft(CLOSED), []);

  const save = async () => {
    const d = draftRef.current;
    if (d.saving) return;
    patch({ saving: true, error: null });
    // reqId is created when the form opens, so a double tap can only ever make one task
    const r = await alfredService().saveTask({ id: d.editing?.id, title: d.title, category: d.category, priority: d.priority, dueDate: d.date, timeText: d.timeText }, { id: d.reqId });
    if (!r.ok) {
      patch({ saving: false, error: r.error });
      return;
    }
    const msg = outcomeNotice(r.outcome);
    if (msg && r.outcome !== 'scheduled') setNotice({ text: r.outcome === 'failed' || r.outcome === 'unavailable' ? `Task saved – reminder scheduling failed. ${msg}` : msg, tone: 'warning' });
    else setNotice(null);
    close();
  };
  const toggle = useCallback((id: string) => {
    alfredService().toggleTask(id);
  }, []);

  const askDelete = useCallback((task: Task) => setConfirm(task), []);
  const doDelete = async () => {
    const task = confirm;
    setConfirm(null);
    if (!task) return;
    await alfredService().deleteTask(task.id);
    if (draftRef.current.editing?.id === task.id) close();
  };

  const header = (
    <AdaptiveCard>
      {filter === 'all' ? (
        <View style={styles.dateRow}>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous day" onPress={() => setDate(addDays(date, -1))} style={[styles.arrow, { backgroundColor: t.surfaceAlt }]}>
            <Text style={[typography.title, { color: t.primary }]}>‹</Text>
          </Pressable>
          <View style={styles.dateCenter}>
            <Text accessibilityRole="header" style={[typography.title, { color: t.text }]}>{date === today ? 'Today' : describeDate(date, now)}</Text>
            <Text style={[typography.label, { color: t.textMuted }]}>{new Date(`${date}T12:00:00`).toDateString()}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Next day" onPress={() => setDate(addDays(date, 1))} style={[styles.arrow, { backgroundColor: t.surfaceAlt }]}>
            <Text style={[typography.title, { color: t.primary }]}>›</Text>
          </Pressable>
        </View>
      ) : null}
      {filter === 'all' && date !== today ? (
        <Pressable accessibilityRole="button" onPress={() => setDate(today)} style={styles.backToday}>
          <Text style={[typography.heading, { color: t.primary }]}>Back to today</Text>
        </Pressable>
      ) : null}
      <View style={styles.wrap}>
        <StatBox label="Tasks" value={sum.total} />
        <StatBox label="Completed" value={sum.completed} />
        <StatBox label="Pending" value={sum.pending} />
        <StatBox label="Overdue" value={sum.overdue} danger />
        <StatBox label="Reminders ahead" value={upcoming} />
      </View>
    </AdaptiveCard>
  );

  const list = (
    <ScrollView contentContainerStyle={[styles.listBody, margin]} keyboardShouldPersistTaps="handled">
      <ResponsiveContainer style={styles.stack}>
        {header}
        <View style={styles.wrap}>
          <ChoiceChip label="Add task" selected onPress={openNew} />
          <ChoiceChip label="Add note" onPress={() => setSection('notes')} />
          <ChoiceChip label="Add reminder" onPress={() => setSection('reminders')} />
          <ChoiceChip label="Mark completed" onPress={() => setPickOpen(true)} />
        </View>
        {notice ? <Banner tone={notice.tone} text={notice.text} action={{ label: 'Dismiss', onPress: () => setNotice(null) }} /> : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow} accessibilityLabel="Task filters">
          {UI_TASK_FILTERS.map(f => (
            <ChoiceChip key={f.key} label={f.label} selected={filter === f.key} onPress={() => setFilter(f.key)} />
          ))}
        </ScrollView>
        {shown.length === 0 ? (
          <AdaptiveCard>
            {filter === 'all' ? (
              <EmptyState
                title={date === today ? 'Your schedule is clear today. Would you like to add a task?' : `Nothing is scheduled for ${describeDate(date, now)}. Would you like to add a task?`}
                action={{ label: 'Add a task', onPress: openNew }}
              />
            ) : (
              <EmptyState title={EMPTY_TEXT[filter]} />
            )}
          </AdaptiveCard>
        ) : (
          shown.map(task => (
            <TaskCard key={task.id} task={task} reminders={reminders} now={now} selected={draft.open && draft.editing?.id === task.id} onToggle={() => toggle(task.id)} onEdit={() => openEdit(task)} onDelete={() => askDelete(task)} />
          ))
        )}
      </ResponsiveContainer>
    </ScrollView>
  );

  const form = <TaskForm d={draft} set={patch} onSave={save} onCancel={close} onDelete={() => draft.editing && askDelete(draft.editing)} />;

  return (
    <>
      {w.isWide ? (
        <TabletSplitView
          ratio={0.5}
          primary={list}
          secondary={draft.open ? form : <EmptyState title="Select a task to edit" message="Pick a task from the list, or add a new one." action={{ label: 'Add a task', onPress: openNew }} />}
        />
      ) : (
        list
      )}
      {!w.isWide ? (
        <Modal visible={draft.open} animationType="slide" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
          <View style={[styles.fill, { backgroundColor: t.background, paddingTop: insets.top, paddingBottom: insets.bottom }]}>{form}</View>
        </Modal>
      ) : null}
      <CompletePicker visible={pickOpen} onClose={() => setPickOpen(false)} />
      <ConfirmationDialog
        visible={confirm != null}
        title="Delete this task?"
        message={confirm ? `"${confirm.title}" and its reminder will be deleted. This cannot be undone.` : undefined}
        confirmLabel="Delete"
        destructive
        onConfirm={doDelete}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stack: { gap: spacing.md },
  pickerStack: { gap: spacing.md },
  listBody: { paddingVertical: spacing.lg, paddingBottom: spacing.xxl },
  formBody: { paddingVertical: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  tick: { fontWeight: '800' },
  taskBody: { flex: 1, gap: 4 },
  struck: { textDecorationLine: 'line-through' },
  dateText: { flex: 1, textAlign: 'center' },
  dateCenter: { flex: 1, alignItems: 'center' },
  backToday: { alignSelf: 'center', minHeight: TOUCH, justifyContent: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  filterRow: { gap: spacing.sm, paddingVertical: spacing.xs, alignItems: 'center' },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  dateStep: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  arrow: { width: TOUCH, height: TOUCH, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  stat: { minWidth: 96, flexGrow: 1, borderRadius: radius.md, padding: spacing.md, alignItems: 'center' },
  card: { borderWidth: borderWidth.thin, borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingTop: spacing.sm, gap: spacing.xs },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs },
  cardActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  action: { minHeight: TOUCH, minWidth: TOUCH + 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm },
  checkHit: { width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' },
  check: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: 2 },
  pickRow: { borderWidth: borderWidth.thin, borderRadius: radius.md, padding: spacing.md, gap: 4, minHeight: TOUCH },
});
