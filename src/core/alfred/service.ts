import { addDays, dateKey, isValidTime, parseTimeText, toMs } from './dateTime';
import type { ReminderOutcome } from './engine';
import { newNote } from './notesManager';
import { isActive, newReminder, planSync, transition } from './reminderManager';
import { checkConsistency, DataState, repairRelations } from './sanitize';
import { newTask, tidyTitle } from './taskManager';
import { Note, Priority, Reminder, ReminderStatus, Task } from './types';

/**
 * Alfred's data operations: the one place that creates, changes and deletes tasks, notes and reminders. The chat engine and every
 * button on Alfred's screens use it, so they can never disagree.
 *
 * ACID, and what is honestly possible:
 *  Atomicity    Every change is built on a copy and checked (`checkConsistency`) before anything is written; a change that fails
 *               validation writes nothing. The three lists are committed together (`commit`, which the app journals so a crash between
 *               the three saves is rolled forward on the next start).
 *  Consistency  Ids are unique, dates/times/priorities/statuses are valid, a task and its reminder point at each other, and reminder
 *               status changes follow `REMINDER_TRANSITIONS`.
 *  Isolation    Operations run one at a time per lane ("routine" = tasks and reminders, "notes" = notes), so a double tap, an edit racing
 *               a delete, or two reschedules cannot interleave. Each step re-reads the latest saved state.
 *  Durability   The saved state is the truth and survives restart; Android's alarm service is not part of the same transaction, so a
 *               reminder is first saved as "pending" (the outbox), then the alarm is requested, then the result is recorded as
 *               "scheduled" or "failed". `reconcile` later sets lost alarms again, cancels alarms nobody wants and marks the ones that
 *               really went off. Nothing here claims Android delivers on time.
 */

export type Lanes = { run: <T>(lane: string, fn: () => Promise<T>) => Promise<T> };

/** Runs functions one after another per lane. A failure in one never blocks the ones behind it. */
export function createLanes(): Lanes {
  const tails = new Map<string, Promise<unknown>>();
  return {
    run<T>(lane: string, fn: () => Promise<T>): Promise<T> {
      const prev = tails.get(lane) ?? Promise.resolve();
      const p = prev.then(fn);
      tails.set(lane, p.catch(() => undefined));
      return p;
    },
  };
}
const sharedLanes = createLanes();

export type FiredInfo = { id: string; firedAt: number; shown: boolean };

export type ServiceDeps = {
  now: () => number;
  taskNotifications: () => boolean;
  tasks: { get: () => Task[]; set: (t: Task[]) => void };
  notes: { get: () => Note[]; set: (n: Note[]) => void };
  reminders: { get: () => Reminder[]; set: (r: Reminder[]) => void };
  /** Asks Android for an alarm (may ask for the Notifications permission: use for something the user just did). */
  schedule: (r: Reminder) => Promise<ReminderOutcome>;
  /** Same, but never shows a permission dialog (used when reconciling in the background). */
  scheduleQuiet?: (r: Reminder) => Promise<ReminderOutcome>;
  cancel: (id: string) => Promise<void>;
  /** Writes all three lists as one unit. Default: three plain sets. The app supplies a journaled version. */
  commit?: (next: DataState) => void;
  lanes?: Lanes;
  native?: { ids: () => Promise<string[] | null>; fired: () => Promise<FiredInfo[] | null>; clearFired: (ids: string[]) => Promise<void> };
};

export type TaskForm = {
  id?: string;
  title: string;
  category: string;
  priority: Priority;
  dueDate: string | null;
  /** What the user typed: "8 pm", "20:00", or empty for none. */
  timeText: string;
};

export type TaskPatch = Partial<Pick<Task, 'title' | 'category' | 'priority' | 'dueDate' | 'dueTime'>>;

export type SaveResult =
  | { ok: true; outcome: ReminderOutcome | null; task: Task; reminder: Reminder | null; duplicate?: boolean }
  | { ok: false; error: string };

export type ReminderResult = { ok: true; outcome: ReminderOutcome; reminder: Reminder; duplicate?: boolean } | { ok: false; error: string };

class IntegrityError extends Error {}

const noteMessage = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong, so nothing was changed.');

/** What a reminder outcome means for the saved status. Notifications blocked still leaves the alarm set (it works if allowed later). */
export function outcomePatch(o: ReminderOutcome): { status: ReminderStatus; error: string | null } {
  switch (o) {
    case 'scheduled': return { status: 'scheduled', error: null };
    case 'noPermission': return { status: 'scheduled', error: 'Notifications are not allowed for this app, so Android may not show it.' };
    case 'past': return { status: 'failed', error: 'That time had already passed.' };
    case 'unavailable': return { status: 'failed', error: 'This build cannot schedule notifications.' };
    default: return { status: 'failed', error: 'Android could not set the alarm.' };
  }
}

/** One plain sentence for the person: only says the reminder is set when Android confirmed it. */
export function outcomeNotice(o: ReminderOutcome | null): string | null {
  switch (o) {
    case null: return null;
    case 'scheduled': return 'Reminder set.';
    case 'noPermission': return 'Saved, but Android is blocking notifications for this app, so the reminder may not appear.';
    case 'past': return 'Saved, but that time had already passed, so no reminder was set.';
    case 'unavailable': return 'Saved, but this build cannot schedule notifications.';
    default: return 'Saved, but setting the reminder failed. I will try again the next time you open Alfred.';
  }
}

export function createService(d: ServiceDeps) {
  const lanes = d.lanes ?? sharedLanes;
  const quiet = d.scheduleQuiet ?? d.schedule;
  const read = (): DataState => ({ tasks: d.tasks.get(), notes: d.notes.get(), reminders: d.reminders.get() });
  const commit =
    d.commit ??
    ((n: DataState) => {
      const cur = read();
      if (n.tasks !== cur.tasks) d.tasks.set(n.tasks);
      if (n.reminders !== cur.reminders) d.reminders.set(n.reminders);
      if (n.notes !== cur.notes) d.notes.set(n.notes);
    });

  /** Reads the latest state, builds the next one on a copy, refuses it if it is inconsistent, otherwise commits it as one unit. */
  function apply(mutate: (s: DataState) => DataState): DataState {
    const next = mutate(read());
    const issues = checkConsistency(next, d.now());
    if (issues.length) throw new IntegrityError(`That change was not saved because it would make the data inconsistent (${issues[0]}).`);
    commit(next);
    return next;
  }

  const safeSchedule = async (fn: (r: Reminder) => Promise<ReminderOutcome>, r: Reminder): Promise<ReminderOutcome> => {
    try {
      return await fn(r);
    } catch {
      return 'failed';
    }
  };
  const safeCancel = async (id: string) => {
    try {
      await d.cancel(id);
    } catch {
      // The saved state no longer wants this alarm, so reconcile() cancels it later.
    }
  };

  /** Records what Android said about an alarm. Ignored if the reminder is gone or the change is not allowed. */
  function markOutcome(id: string, o: ReminderOutcome): void {
    const cur = d.reminders.get().find(r => r.id === id);
    if (!cur) return;
    const p = outcomePatch(o);
    try {
      const next = transition(cur, p.status, { error: p.error });
      apply(s => ({ ...s, reminders: s.reminders.map(r => (r.id === id ? next : r)) }));
    } catch {
      // not an allowed change (for example it was cancelled meanwhile): leave it
    }
  }

  async function requestAlarm(r: Reminder, scheduler = d.schedule): Promise<ReminderOutcome> {
    const o = await safeSchedule(scheduler, r);
    markOutcome(r.id, o);
    return o;
  }

  // ---- tasks ----------------------------------------------------------------------------------------------
  const wantsReminder = (t: Task, now: number): number | null => {
    if (t.done || !t.dueDate || !t.dueTime || !d.taskNotifications()) return null;
    const at = toMs(t.dueDate, t.dueTime);
    return at > now ? at : null;
  };

  function validateForm(f: TaskForm, isEdit: boolean, now: number): { title: string; dueTime: string | null } | string {
    const title = tidyTitle(f.title);
    if (!title) return 'Please give the task a title.';
    const timeText = f.timeText.trim();
    let dueTime: string | null = null;
    if (timeText) {
      dueTime = isValidTime(timeText) ? timeText : parseTimeText(timeText);
      if (!dueTime) return 'I could not read that time. Try "8 pm" or "20:00".';
      if (!f.dueDate) return 'A time needs a date. Choose a day first, or clear the time.';
    }
    if (f.dueDate && dueTime && toMs(f.dueDate, dueTime) <= now && !isEdit) return 'That time has already passed. Choose a later time.';
    return { title, dueTime };
  }

  /**
   * Saves a task and brings its reminder in line, in three steps: (1) task and reminder are saved together, the reminder as "pending";
   * (2) Android is asked for the alarm; (3) the answer is recorded. If step 2 fails the task is still saved and says so.
   */
  async function writeTask(existing: Task | undefined, fields: { title: string; category: string; priority: Priority; dueDate: string | null; dueTime: string | null }, id?: string): Promise<SaveResult> {
    const now = d.now();
    const base: Task = existing
      ? { ...existing, ...fields, dueTime: fields.dueDate ? fields.dueTime : null, updatedAt: now }
      : { ...newTask({ ...fields }, now), ...(id ? { id } : {}) };
    const at = wantsReminder(base, now);
    const oldRem = existing?.reminderId ? d.reminders.get().find(r => r.id === existing.reminderId) : undefined;
    let reminder: Reminder | null = null;
    let task: Task = { ...base, reminderId: null };
    if (at != null) {
      const rid = oldRem?.id;
      reminder = oldRem
        ? { ...oldRem, title: base.title, atMs: at, taskId: base.id, status: 'pending', error: null, firedAt: null, shown: null }
        : newReminder({ title: base.title, atMs: at, taskId: base.id }, now);
      task = { ...base, reminderId: rid ?? reminder.id };
      task.reminderId = reminder.id;
    }
    const keep = reminder;
    apply(s => {
      const tasks = existing ? s.tasks.map(t => (t.id === task.id ? task : t)) : [...s.tasks, task];
      let reminders = s.reminders;
      if (keep) {
        reminders = reminders.some(r => r.id === keep.id) ? reminders.map(r => (r.id === keep.id ? transition(r, 'pending', keep) : r)) : [...reminders, keep];
      } else if (oldRem) {
        reminders = reminders.map(r => (r.id === oldRem.id && isActive(r) ? transition(r, 'cancelled') : r));
      }
      return { ...s, tasks, reminders };
    });
    let outcome: ReminderOutcome | null = null;
    if (keep) outcome = await requestAlarm(keep);
    else if (oldRem) await safeCancel(oldRem.id);
    const saved = d.tasks.get().find(t => t.id === task.id) ?? task;
    return { ok: true, outcome, task: saved, reminder: keep ? (d.reminders.get().find(r => r.id === keep.id) ?? keep) : null };
  }

  /** Creates a task. Giving the same `id` twice (a double tap) returns the first task instead of making a second one. */
  function createTask(f: TaskForm, opts: { id?: string } = {}): Promise<SaveResult> {
    return lanes.run('routine', async () => {
      try {
        const dup = opts.id ? d.tasks.get().find(t => t.id === opts.id) : undefined;
        if (dup) return { ok: true, outcome: null, task: dup, reminder: null, duplicate: true } as SaveResult;
        const v = validateForm(f, false, d.now());
        if (typeof v === 'string') return { ok: false, error: v } as SaveResult;
        return await writeTask(undefined, { title: v.title, category: f.category, priority: f.priority, dueDate: f.dueDate, dueTime: v.dueTime }, opts.id);
      } catch (e) {
        return { ok: false, error: noteMessage(e) } as SaveResult;
      }
    });
  }

  function updateTask(f: TaskForm & { id: string }): Promise<SaveResult> {
    return lanes.run('routine', async () => {
      try {
        const existing = d.tasks.get().find(t => t.id === f.id);
        if (!existing) return { ok: false, error: 'This task no longer exists, so nothing was changed.' } as SaveResult;
        const v = validateForm(f, true, d.now());
        if (typeof v === 'string') return { ok: false, error: v } as SaveResult;
        return await writeTask(existing, { title: v.title, category: f.category, priority: f.priority, dueDate: f.dueDate, dueTime: v.dueTime });
      } catch (e) {
        return { ok: false, error: noteMessage(e) } as SaveResult;
      }
    });
  }

  /** Changes some fields of a task (used by chat edits). The reminder follows the new date and time. */
  function patchTask(id: string, patch: TaskPatch): Promise<SaveResult> {
    return lanes.run('routine', async () => {
      try {
        const existing = d.tasks.get().find(t => t.id === id);
        if (!existing) return { ok: false, error: 'This task no longer exists, so nothing was changed.' } as SaveResult;
        const next = { ...existing, ...patch };
        const title = tidyTitle(next.title);
        if (!title) return { ok: false, error: 'Please give the task a title.' } as SaveResult;
        const whenSame = patch.dueDate === undefined && patch.dueTime === undefined && patch.title === undefined;
        if (whenSame) {
          // no reminder impact: a plain atomic edit
          const task: Task = { ...existing, ...patch, title, dueTime: next.dueDate ? next.dueTime : null, updatedAt: d.now() };
          apply(s => ({ ...s, tasks: s.tasks.map(t => (t.id === id ? task : t)) }));
          return { ok: true, outcome: null, task, reminder: null } as SaveResult;
        }
        return await writeTask(existing, { title, category: next.category, priority: next.priority, dueDate: next.dueDate, dueTime: next.dueTime });
      } catch (e) {
        return { ok: false, error: noteMessage(e) } as SaveResult;
      }
    });
  }

  /** Marks tasks completed; their reminders are completed and the alarms cancelled. */
  function completeTasks(ids: string[]): Promise<number> {
    return lanes.run('routine', async () => {
      const now = d.now();
      const hit = d.tasks.get().filter(t => ids.includes(t.id) && !t.done);
      if (!hit.length) return 0;
      const hitIds = new Set(hit.map(t => t.id));
      const remIds = hit.map(t => t.reminderId).filter((x): x is string => !!x);
      try {
        apply(s => ({
          ...s,
          tasks: s.tasks.map(t => (hitIds.has(t.id) ? { ...t, done: true, doneAt: now, updatedAt: now } : t)),
          reminders: s.reminders.map(r => (remIds.includes(r.id) && r.status !== 'completed' && r.status !== 'cancelled' ? transition(r, 'completed') : r)),
        }));
      } catch {
        return 0;
      }
      for (const id of remIds) await safeCancel(id);
      return hit.length;
    });
  }

  /** Flips a task between done and not done. */
  function toggleTask(id: string): Promise<void> {
    return lanes.run('routine', async () => {
      const t = d.tasks.get().find(x => x.id === id);
      if (!t) return;
      const now = d.now();
      try {
        if (!t.done) {
          const remId = t.reminderId;
          apply(s => ({
            ...s,
            tasks: s.tasks.map(x => (x.id === id ? { ...x, done: true, doneAt: now, updatedAt: now } : x)),
            reminders: s.reminders.map(r => (r.id === remId && r.status !== 'completed' && r.status !== 'cancelled' ? transition(r, 'completed') : r)),
          }));
          if (remId) await safeCancel(remId);
          return;
        }
        // Reopening: its reminder comes back only if the time is still ahead.
        const reopened: Task = { ...t, done: false, doneAt: null, updatedAt: now };
        const at = wantsReminder(reopened, now);
        const old = t.reminderId ? d.reminders.get().find(r => r.id === t.reminderId) : undefined;
        const rem = at != null ? (old ? { ...old, title: t.title, atMs: at, status: 'pending' as const, error: null, firedAt: null, shown: null } : newReminder({ title: t.title, atMs: at, taskId: t.id }, now)) : null;
        apply(s => ({
          ...s,
          tasks: s.tasks.map(x => (x.id === id ? { ...reopened, reminderId: rem ? rem.id : null } : x)),
          reminders: rem ? (s.reminders.some(r => r.id === rem.id) ? s.reminders.map(r => (r.id === rem.id ? transition(r, 'pending', rem) : r)) : [...s.reminders, rem]) : s.reminders,
        }));
        if (rem) await requestAlarm(rem);
      } catch {
        // nothing was written
      }
    });
  }

  /** Deletes tasks and their reminders together, then cancels the alarms. */
  function deleteTasks(ids: string[]): Promise<number> {
    return lanes.run('routine', async () => {
      const hit = d.tasks.get().filter(t => ids.includes(t.id));
      if (!hit.length) return 0;
      const hitIds = new Set(hit.map(t => t.id));
      const remIds = new Set(hit.map(t => t.reminderId).filter((x): x is string => !!x));
      try {
        apply(s => ({ ...s, tasks: s.tasks.filter(t => !hitIds.has(t.id)), reminders: s.reminders.filter(r => !remIds.has(r.id) && !(r.taskId && hitIds.has(r.taskId))) }));
      } catch {
        return 0;
      }
      for (const id of remIds) await safeCancel(id);
      return hit.length;
    });
  }
  const deleteTask = async (id: string): Promise<void> => {
    await deleteTasks([id]);
  };
  const deleteCompletedTasks = (): Promise<number> => deleteTasks(d.tasks.get().filter(t => t.done).map(t => t.id));

  // ---- notes ----------------------------------------------------------------------------------------------
  type NoteForm = { id?: string; title: string; content: string; category: string | null };
  type NoteResult = { ok: true; note: Note; duplicate?: boolean } | { ok: false; error: string };

  /** Notes only change on a successful, validated commit, so the screen is never ahead of what is saved. */
  function saveNoteNow(f: NoteForm, requestId?: string): NoteResult {
    try {
      const now = d.now();
      if (!f.content.trim() && !f.title.trim()) return { ok: false, error: 'A note needs a title or some text.' };
      const dup = requestId ? d.notes.get().find(n => n.id === requestId) : undefined;
      if (dup) return { ok: true, note: dup, duplicate: true };
      const existing = f.id ? d.notes.get().find(n => n.id === f.id) : undefined;
      if (f.id && !existing) return { ok: false, error: 'This note no longer exists, so nothing was changed.' };
      if (existing) {
        const title = f.title.trim() ? tidyTitle(f.title).slice(0, 80) : existing.title;
        const note = { ...existing, title, content: f.content.trim(), category: f.category, updatedAt: Math.max(now, existing.createdAt) };
        apply(s => ({ ...s, notes: s.notes.map(n => (n.id === note.id ? note : n)) }));
        return { ok: true, note };
      }
      const created = newNote({ title: f.title, content: f.content || f.title, category: f.category }, now);
      const note = requestId ? { ...created, id: requestId } : created;
      apply(s => ({ ...s, notes: [...s.notes, note] }));
      return { ok: true, note };
    } catch (e) {
      return { ok: false, error: noteMessage(e) };
    }
  }
  const createNote = (f: Omit<NoteForm, 'id'>, opts: { id?: string } = {}): Promise<NoteResult> => lanes.run('notes', async () => saveNoteNow(f, opts.id));
  const updateNote = (f: NoteForm & { id: string }): Promise<NoteResult> => lanes.run('notes', async () => saveNoteNow(f));
  const saveNote = (f: NoteForm): Promise<NoteResult> => lanes.run('notes', async () => saveNoteNow(f));
  /** Atomic edit of several notes at once (chat commands such as "rename the note"). */
  const changeNotes = (fn: (notes: Note[]) => Note[]): Promise<boolean> =>
    lanes.run('notes', async () => {
      try {
        apply(s => ({ ...s, notes: fn(s.notes) }));
        return true;
      } catch {
        return false;
      }
    });
  const toggleFavourite = (id: string): Promise<boolean> => changeNotes(ns => ns.map(n => (n.id === id ? { ...n, favourite: !n.favourite } : n)));
  const deleteNotes = (ids: string[]): Promise<boolean> => changeNotes(ns => ns.filter(n => !ids.includes(n.id)));
  const deleteNote = (id: string): Promise<boolean> => deleteNotes([id]);

  // ---- reminders ------------------------------------------------------------------------------------------
  /** Creates a reminder (alone, or for a task). Same `id` twice (a double tap) returns the first one. */
  function createReminder(input: { title: string; atMs: number; taskId?: string | null }, opts: { id?: string } = {}): Promise<ReminderResult> {
    return lanes.run('routine', async () => {
      try {
        const now = d.now();
        const dup = opts.id ? d.reminders.get().find(r => r.id === opts.id) : undefined;
        if (dup) return { ok: true, outcome: 'scheduled', reminder: dup, duplicate: true } as ReminderResult;
        const title = tidyTitle(input.title);
        if (!title) return { ok: false, error: 'Please say what the reminder is for.' } as ReminderResult;
        if (input.atMs <= now) return { ok: false, error: 'That time has already passed. Choose a later time.' } as ReminderResult;
        const r = newReminder({ title, atMs: input.atMs, taskId: input.taskId ?? null, id: opts.id }, now);
        apply(s => ({ ...s, reminders: [...s.reminders, r] }));
        const outcome = await requestAlarm(r);
        return { ok: true, outcome, reminder: d.reminders.get().find(x => x.id === r.id) ?? r } as ReminderResult;
      } catch (e) {
        return { ok: false, error: noteMessage(e) } as ReminderResult;
      }
    });
  }

  /** Moves a reminder to a new time in place. The same alarm id is reused, so Android replaces the alarm and never keeps two. */
  function rescheduleReminder(id: string, atMs: number, title?: string): Promise<ReminderResult> {
    return lanes.run('routine', async () => {
      try {
        const cur = d.reminders.get().find(r => r.id === id);
        if (!cur) return { ok: false, error: 'This reminder no longer exists, so nothing was changed.' } as ReminderResult;
        if (atMs <= d.now()) return { ok: false, error: 'That time has already passed. Choose a later time.' } as ReminderResult;
        const next = transition(cur, 'pending', { atMs, title: title ? tidyTitle(title) || cur.title : cur.title, error: null, firedAt: null, shown: null });
        apply(s => ({ ...s, reminders: s.reminders.map(r => (r.id === id ? next : r)) }));
        const outcome = await requestAlarm(next);
        return { ok: true, outcome, reminder: d.reminders.get().find(r => r.id === id) ?? next } as ReminderResult;
      } catch (e) {
        return { ok: false, error: noteMessage(e) } as ReminderResult;
      }
    });
  }

  const snoozeReminder = (id: string, minutes: number): Promise<ReminderResult> => rescheduleReminder(id, d.now() + Math.max(1, Math.round(minutes)) * 60000);

  /** Form from the reminder editor: a day and a time the person typed. Creates, or reschedules when `id` is given. */
  async function saveReminder(f: { id?: string; title: string; date: string | null; timeText: string }, opts: { newId?: string } = {}): Promise<ReminderResult> {
    const title = tidyTitle(f.title);
    if (!title) return { ok: false, error: 'Please say what the reminder is for.' };
    if (!f.date) return { ok: false, error: 'Choose a day for the reminder.' };
    const time = isValidTime(f.timeText.trim()) ? f.timeText.trim() : parseTimeText(f.timeText);
    if (!time) return { ok: false, error: 'A reminder needs a time. Try "8 pm" or "20:00".' };
    const at = toMs(f.date, time);
    if (at <= d.now()) return { ok: false, error: 'That time has already passed. Choose a later time.' };
    return f.id ? rescheduleReminder(f.id, at, title) : createReminder({ title, atMs: at }, { id: opts.newId });
  }

  /** Cancels reminders: kept in the history as "cancelled", the alarm removed, and a task that used one no longer points at it. */
  function cancelReminders(ids: string[]): Promise<number> {
    return lanes.run('routine', async () => {
      const hit = d.reminders.get().filter(r => ids.includes(r.id) && r.status !== 'cancelled');
      if (!hit.length) return 0;
      const hitIds = new Set(hit.map(r => r.id));
      try {
        apply(s => ({
          ...s,
          reminders: s.reminders.map(r => (hitIds.has(r.id) ? transition(r, 'cancelled') : r)),
          tasks: s.tasks.map(t => (t.reminderId && hitIds.has(t.reminderId) ? { ...t, reminderId: null } : t)),
        }));
      } catch {
        return 0;
      }
      for (const id of hitIds) await safeCancel(id);
      return hit.length;
    });
  }
  const cancelReminder = (id: string): Promise<number> => cancelReminders([id]);

  function completeReminder(id: string): Promise<boolean> {
    return lanes.run('routine', async () => {
      const cur = d.reminders.get().find(r => r.id === id);
      if (!cur) return false;
      try {
        const next = transition(cur, 'completed');
        apply(s => ({ ...s, reminders: s.reminders.map(r => (r.id === id ? next : r)) }));
      } catch {
        return false;
      }
      await safeCancel(id);
      return true;
    });
  }

  /** Deletes reminders for good (their alarms are cancelled). A task that used one keeps existing without a reminder. */
  function deleteReminders(ids: string[]): Promise<number> {
    return lanes.run('routine', async () => {
      const hit = d.reminders.get().filter(r => ids.includes(r.id));
      if (!hit.length) return 0;
      const hitIds = new Set(hit.map(r => r.id));
      try {
        apply(s => ({
          ...s,
          reminders: s.reminders.filter(r => !hitIds.has(r.id)),
          tasks: s.tasks.map(t => (t.reminderId && hitIds.has(t.reminderId) ? { ...t, reminderId: null } : t)),
        }));
      } catch {
        return 0;
      }
      for (const id of hitIds) await safeCancel(id);
      return hit.length;
    });
  }
  const deleteReminder = async (id: string): Promise<void> => {
    await deleteReminders([id]);
  };

  /**
   * Brings Android's alarms and the saved state into agreement (the saved state wins). Runs when the app starts and when Alfred opens:
   * marks reminders that really went off, sets lost future alarms again (without asking for permission), cancels unwanted alarms,
   * and repairs broken task/reminder links (anything cancelled stays in the history; nothing is deleted).
   */
  function reconcile(): Promise<{ rescheduled: number; cancelled: number; fired: number; repaired: number } | null> {
    return lanes.run('routine', async () => {
      const nativeIds = d.native ? await d.native.ids() : null;
      if (!nativeIds) return null;
      const now = d.now();
      let fired = 0;
      const firedInfo = (d.native && (await d.native.fired())) || [];
      const clearable: string[] = [];
      if (firedInfo.length) {
        try {
          apply(s => ({
            ...s,
            reminders: s.reminders.map(r => {
              const f = firedInfo.find(x => x.id === r.id);
              if (!f) return r;
              clearable.push(r.id);
              if (r.status === 'completed' || r.status === 'cancelled' || r.status === 'fired') return r;
              fired++;
              return transition(r, 'fired', { firedAt: f.firedAt, shown: f.shown, error: null });
            }),
          }));
          await d.native!.clearFired(firedInfo.map(f => f.id));
        } catch {
          // keep the native log; it is read again next time
        }
      }
      const plan = planSync(d.reminders.get(), nativeIds, now);
      if (plan.expire.length) {
        const ids = new Set(plan.expire.map(r => r.id));
        try {
          apply(s => ({ ...s, reminders: s.reminders.map(r => (ids.has(r.id) ? transition(r, 'fired', { firedAt: r.firedAt ?? null, shown: r.shown ?? null }) : r)) }));
          fired += ids.size;
        } catch {
          // left as it is
        }
      }
      for (const r of plan.schedule) {
        try {
          apply(s => ({ ...s, reminders: s.reminders.map(x => (x.id === r.id && x.status !== 'pending' ? transition(x, 'pending') : x)) }));
        } catch {
          continue;
        }
        const latest = d.reminders.get().find(x => x.id === r.id);
        if (latest) await requestAlarm(latest, quiet);
      }
      for (const id of plan.cancelIds) await safeCancel(id);
      let repaired = 0;
      try {
        const cur = read();
        const fix = repairRelations(cur.tasks, cur.reminders);
        if (fix.fixes.length) {
          apply(s => ({ ...s, tasks: fix.tasks, reminders: fix.reminders }));
          repaired = fix.fixes.length;
        }
      } catch {
        // leave the data as it is rather than guess
      }
      return { rescheduled: plan.schedule.length, cancelled: plan.cancelIds.length, fired, repaired };
    });
  }

  return {
    // tasks
    createTask,
    updateTask,
    patchTask,
    completeTasks,
    completeTask: (id: string) => completeTasks([id]),
    toggleTask,
    deleteTasks,
    deleteTask,
    deleteCompletedTasks,
    // aliases kept for the screens
    saveTask: (f: TaskForm, opts: { id?: string } = {}): Promise<SaveResult> => (f.id ? updateTask(f as TaskForm & { id: string }) : createTask(f, opts)),
    // notes
    createNote,
    updateNote,
    saveNote,
    changeNotes,
    toggleFavourite,
    deleteNote,
    deleteNotes,
    // reminders
    createReminder,
    rescheduleReminder,
    snoozeReminder,
    saveReminder,
    cancelReminder,
    cancelReminders,
    completeReminder,
    deleteReminder,
    deleteReminders,
    markOutcome,
    reconcile,
  };
}

export type AlfredService = ReturnType<typeof createService>;
export const createRepository = createService;

/** Day offsets for the date chips on the editors. */
export const dayChips = (now: number) => [
  { label: 'Today', date: dateKey(now) },
  { label: 'Tomorrow', date: addDays(dateKey(now), 1) },
  { label: 'In 2 days', date: addDays(dateKey(now), 2) },
];
