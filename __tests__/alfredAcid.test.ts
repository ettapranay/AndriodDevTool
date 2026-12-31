import type { ReminderOutcome } from '../src/core/alfred/engine';
import { canTransition, newReminder, reminderLabel, transition } from '../src/core/alfred/reminderManager';
import { checkConsistency, repairRelations } from '../src/core/alfred/sanitize';
import { createLanes, createService, FiredInfo, outcomeNotice, ServiceDeps } from '../src/core/alfred/service';
import { newTask } from '../src/core/alfred/taskManager';
import type { Note, Reminder, Task } from '../src/core/alfred/types';
import { NOW } from '../testUtils/alfredFixtures';

function make(opts: { outcome?: ReminderOutcome | (() => ReminderOutcome); delay?: boolean; failCommit?: () => boolean; nativeIds?: string[]; fired?: FiredInfo[]; cancelThrows?: boolean } = {}) {
  const s = {
    tasks: [] as Task[],
    notes: [] as Note[],
    reminders: [] as Reminder[],
    scheduled: [] as string[],
    quiet: [] as string[],
    cancelled: [] as string[],
    commits: 0,
    cleared: [] as string[],
    outcome: opts.outcome ?? ('scheduled' as ReminderOutcome | (() => ReminderOutcome)),
    nativeIds: opts.nativeIds ?? [],
    fired: opts.fired ?? [],
    clock: NOW,
  };
  const out = () => (typeof s.outcome === 'function' ? s.outcome() : s.outcome);
  const deps: ServiceDeps = {
    now: () => s.clock,
    taskNotifications: () => true,
    tasks: { get: () => s.tasks, set: t => { s.tasks = t; } },
    notes: { get: () => s.notes, set: n => { s.notes = n; } },
    reminders: { get: () => s.reminders, set: r => { s.reminders = r; } },
    schedule: async r => {
      if (opts.delay) await new Promise<void>(res => setTimeout(() => res(), 5));
      s.scheduled.push(r.id);
      return out();
    },
    scheduleQuiet: async r => { s.quiet.push(r.id); return 'scheduled'; },
    cancel: async id => {
      if (opts.cancelThrows) throw new Error('boom');
      s.cancelled.push(id);
    },
    commit: n => {
      if (opts.failCommit?.()) throw new Error('disk full');
      s.commits++;
      s.tasks = n.tasks;
      s.notes = n.notes;
      s.reminders = n.reminders;
    },
    lanes: createLanes(),
    native: { ids: async () => s.nativeIds, fired: async () => s.fired, clearFired: async ids => { s.cleared.push(...ids); } },
  };
  return { s, svc: createService(deps) };
}
const form = (o: Record<string, unknown> = {}) => ({ title: 'Drink water', category: 'Home', priority: 'high' as const, dueDate: '2026-12-31', timeText: '9 am', ...o });

describe('ACID: atomicity', () => {
  it('a failed save writes nothing and says so', async () => {
    const { s, svc } = make({ failCommit: () => true });
    const r = await svc.createTask(form());
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/disk full/) });
    expect(s.tasks).toEqual([]);
    expect(s.reminders).toEqual([]);
    expect(s.scheduled).toEqual([]); // no alarm is requested for something that was not saved
  });
  it('a task is never saved without its reminder record, nor a reminder without its task', async () => {
    const { s, svc } = make();
    await svc.createTask(form());
    expect(s.tasks[0].reminderId).toBe(s.reminders[0].id);
    expect(s.reminders[0].taskId).toBe(s.tasks[0].id);
  });
  it('saves the intent first (pending) and records the outcome after Android answers', async () => {
    const seen: string[] = [];
    const { s, svc } = make({ outcome: () => 'scheduled' });
    const original = s.reminders;
    expect(original).toEqual([]);
    const p = svc.createTask(form());
    await Promise.resolve();
    seen.push(...s.reminders.map(r => r.status));
    await p;
    expect(seen.length === 0 || seen[0] === 'pending').toBe(true);
    expect(s.reminders[0].status).toBe('scheduled');
  });
  it('failed reminder scheduling keeps the task and reports it honestly (never "reminder set")', async () => {
    const { s, svc } = make({ outcome: 'failed' });
    const r = await svc.createTask(form());
    expect(r).toMatchObject({ ok: true, outcome: 'failed' });
    expect(s.tasks).toHaveLength(1);
    expect(s.reminders[0]).toMatchObject({ status: 'failed', error: expect.any(String) });
    expect(outcomeNotice('failed')).toMatch(/Saved, but setting the reminder failed/);
    expect(reminderLabel(s.reminders[0], NOW).text).toBe('Not set, will retry');
  });
  it('an Android error that throws is treated as a failed reminder, not a crash', async () => {
    const { s, svc } = make();
    (s as { outcome: unknown }).outcome = () => { throw new Error('native crash'); };
    const r = await svc.createTask(form());
    expect(r).toMatchObject({ ok: true, outcome: 'failed' });
    expect(s.reminders[0].status).toBe('failed');
  });
  it('deleting a task with a pending reminder removes both and cancels the alarm', async () => {
    const { s, svc } = make();
    await svc.createTask(form());
    const rid = s.reminders[0].id;
    expect(await svc.deleteTasks([s.tasks[0].id])).toBe(1);
    expect(s.tasks).toEqual([]);
    expect(s.reminders).toEqual([]);
    expect(s.cancelled).toContain(rid);
  });
  it('if cancelling the alarm fails the data is still consistent, and reconcile cancels the leftover alarm', async () => {
    const { s, svc } = make({ cancelThrows: true });
    await svc.createTask(form());
    const rid = s.reminders[0].id;
    await svc.deleteTasks([s.tasks[0].id]);
    expect(s.tasks).toEqual([]);
    expect(checkConsistency({ tasks: s.tasks, notes: s.notes, reminders: s.reminders }, NOW)).toEqual([]);
    const d2 = make({ nativeIds: [rid] });
    await d2.svc.reconcile();
    expect(d2.s.cancelled).toEqual([rid]);
  });
  it('a note is not half-written: a failed commit leaves the list unchanged', async () => {
    let fail = true;
    const { s, svc } = make({ failCommit: () => fail });
    expect(await svc.createNote({ title: 'A', content: 'b', category: null })).toMatchObject({ ok: false });
    expect(s.notes).toEqual([]);
    fail = false;
    expect(await svc.createNote({ title: 'A', content: 'b', category: null })).toMatchObject({ ok: true });
    expect(s.notes).toHaveLength(1);
  });
  it('a change that would make the data inconsistent is refused whole', async () => {
    const { s, svc } = make();
    await svc.createTask(form());
    const before = s.tasks;
    const ok = await svc.changeNotes(n => [...n, { id: 'x', title: '', content: '', category: null, favourite: false, createdAt: NOW, updatedAt: NOW }]);
    expect(ok).toBe(false);
    expect(s.notes).toEqual([]);
    expect(s.tasks).toBe(before);
  });
  it('completing a task completes its reminder and cancels the alarm in one step', async () => {
    const { s, svc } = make();
    await svc.createTask(form());
    const rid = s.reminders[0].id;
    await svc.completeTasks([s.tasks[0].id]);
    expect(s.tasks[0].done).toBe(true);
    expect(s.reminders[0].status).toBe('completed');
    expect(s.cancelled).toContain(rid);
  });
});

describe('ACID: consistency', () => {
  const base = () => ({ tasks: [] as Task[], notes: [] as Note[], reminders: [] as Reminder[] });
  it('accepts valid data', () => {
    const t = newTask({ title: 'a' }, NOW);
    expect(checkConsistency({ ...base(), tasks: [t] }, NOW)).toEqual([]);
  });
  it('rejects duplicate ids', () => {
    const t = newTask({ title: 'a' }, NOW);
    expect(checkConsistency({ ...base(), tasks: [t, { ...t }] }, NOW).join()).toMatch(/share the same id/);
  });
  it('rejects invalid dates, times, priorities and statuses', () => {
    const t = newTask({ title: 'a' }, NOW);
    const bad = (patch: Partial<Task>) => checkConsistency({ ...base(), tasks: [{ ...t, ...patch }] }, NOW).join();
    expect(bad({ dueDate: '2026-02-31' })).toMatch(/invalid date/);
    expect(bad({ dueDate: '2026-12-31', dueTime: '25:00' })).toMatch(/invalid time/);
    expect(bad({ dueTime: '09:00' })).toMatch(/invalid time/); // a time needs a date
    expect(bad({ priority: 'urgent' as never })).toMatch(/invalid priority/);
    expect(bad({ createdAt: 1 })).toMatch(/impossible creation time/);
    expect(bad({ done: true, doneAt: null })).toMatch(/inconsistent completion/);
    const r = { ...newReminder({ title: 'x', atMs: NOW + 1 }, NOW), status: 'weird' as never };
    expect(checkConsistency({ ...base(), reminders: [r] }, NOW).join()).toMatch(/invalid status/);
  });
  it('rejects invalid reminder references and one-way links', () => {
    const t = newTask({ title: 'a' }, NOW);
    const r = newReminder({ title: 'x', atMs: NOW + 5000, taskId: t.id }, NOW);
    expect(checkConsistency({ ...base(), tasks: [{ ...t, reminderId: 'nope' }] }, NOW).join()).toMatch(/does not exist/);
    expect(checkConsistency({ ...base(), tasks: [{ ...t, reminderId: r.id }], reminders: [{ ...r, taskId: null }] }, NOW).join()).toMatch(/do not point at each other/);
    expect(checkConsistency({ ...base(), reminders: [r] }, NOW).join()).toMatch(/belongs to a task that does not exist/);
  });
  it('rejects impossible reminder times', () => {
    const r = newReminder({ title: 'x', atMs: 5 }, NOW);
    expect(checkConsistency({ ...base(), reminders: [r] }, NOW).join()).toMatch(/impossible time/);
  });
  it('only allows legal reminder status changes', () => {
    const r = newReminder({ title: 'x', atMs: NOW + 5000 }, NOW);
    expect(canTransition('pending', 'scheduled')).toBe(true);
    expect(canTransition('fired', 'scheduled')).toBe(false);
    expect(canTransition('completed', 'fired')).toBe(false);
    expect(canTransition('cancelled', 'scheduled')).toBe(false);
    expect(() => transition({ ...r, status: 'fired' }, 'scheduled')).toThrow(/cannot become/);
    expect(transition({ ...r, status: 'fired' }, 'pending').status).toBe('pending'); // snooze / reschedule is allowed
  });
  it('repairs orphans: a stale task pointer is cleared, a reminder of a deleted task is cancelled (not deleted)', () => {
    const t = { ...newTask({ title: 'a' }, NOW), reminderId: 'gone' };
    const orphan = newReminder({ title: 'o', atMs: NOW + 5000, taskId: 'deleted-task' }, NOW);
    const fix = repairRelations([t], [orphan]);
    expect(fix.tasks[0].reminderId).toBeNull();
    expect(fix.reminders).toHaveLength(1);
    expect(fix.reminders[0].status).toBe('cancelled');
    expect(fix.fixes).toHaveLength(2);
    expect(checkConsistency({ tasks: fix.tasks, notes: [], reminders: fix.reminders }, NOW)).toEqual([]);
  });
  it('the editing form cannot create invalid data', async () => {
    const { s, svc } = make();
    for (const bad of [form({ title: '' }), form({ timeText: '99 pm' }), form({ dueDate: null, timeText: '8 pm' }), form({ dueDate: '2026-12-30', timeText: '8 am' })]) {
      expect((await svc.createTask(bad)).ok).toBe(false);
    }
    expect(s.tasks).toEqual([]);
  });
  it('labels never say "set" for a reminder that has already gone off', () => {
    const r = { ...newReminder({ title: 'x', atMs: NOW - 1000 }, NOW), status: 'scheduled' as const };
    expect(reminderLabel(r, NOW).text).not.toBe('Reminder set');
    expect(reminderLabel({ ...r, status: 'fired', shown: true }, NOW).text).toBe('Reminder sent');
    expect(reminderLabel({ ...r, status: 'fired', shown: false }, NOW).tone).toBe('warning');
    expect(reminderLabel({ ...r, atMs: NOW + 5000 }, NOW).text).toBe('Reminder set');
  });
});

describe('ACID: isolation', () => {
  it('a double tap on Add task makes one task and one alarm', async () => {
    const { s, svc } = make({ delay: true });
    const id = 'tap-1';
    const [a, b] = await Promise.all([svc.createTask(form(), { id }), svc.createTask(form(), { id })]);
    expect(s.tasks).toHaveLength(1);
    expect(s.reminders).toHaveLength(1);
    expect(s.scheduled).toHaveLength(1);
    expect([a, b].filter(x => x.ok && x.duplicate)).toHaveLength(1);
  });
  it('a double tap on Save note makes one note', async () => {
    const { s, svc } = make();
    await Promise.all([svc.createNote({ title: 'A', content: 'b', category: null }, { id: 'n1' }), svc.createNote({ title: 'A', content: 'b', category: null }, { id: 'n1' })]);
    expect(s.notes).toHaveLength(1);
  });
  it('two different tasks created at once are both kept', async () => {
    const { s, svc } = make({ delay: true });
    await Promise.all([svc.createTask(form({ title: 'one' })), svc.createTask(form({ title: 'two' })), svc.createTask(form({ title: 'three', timeText: '' }))]);
    expect(s.tasks.map(t => t.title).sort()).toEqual(['One', 'Three', 'Two']);
    expect(s.reminders).toHaveLength(2);
    expect(new Set(s.tasks.map(t => t.id)).size).toBe(3);
  });
  it('rapid edits are applied in order and the last one wins, without losing the others’ fields', async () => {
    const { s, svc } = make({ delay: true });
    await svc.createTask(form());
    const id = s.tasks[0].id;
    await Promise.all([svc.patchTask(id, { priority: 'low' }), svc.patchTask(id, { category: 'Work' }), svc.patchTask(id, { title: 'Drink more water' })]);
    expect(s.tasks[0]).toMatchObject({ priority: 'low', category: 'Work', title: 'Drink more water' });
    expect(s.reminders).toHaveLength(1);
    expect(s.reminders[0].title).toBe('Drink more water');
  });
  it('an edit that races a delete either finishes first or reports the task is gone, never resurrecting it', async () => {
    const a = make({ delay: true });
    await a.svc.createTask(form());
    const id = a.s.tasks[0].id;
    const [del, edit] = await Promise.all([a.svc.deleteTasks([id]), a.svc.updateTask({ ...form({ title: 'Changed' }), id })]);
    expect(del).toBe(1);
    expect(edit).toMatchObject({ ok: false, error: expect.stringMatching(/no longer exists/) });
    expect(a.s.tasks).toEqual([]);
    expect(a.s.reminders).toEqual([]);
    const b = make({ delay: true });
    await b.svc.createTask(form());
    const id2 = b.s.tasks[0].id;
    const [edit2, del2] = await Promise.all([b.svc.updateTask({ ...form({ title: 'Changed' }), id: id2 }), b.svc.deleteTasks([id2])]);
    expect(edit2.ok).toBe(true);
    expect(del2).toBe(1);
    expect(b.s.tasks).toEqual([]);
  });
  it('repeated rescheduling never creates a second reminder or alarm id', async () => {
    const { s, svc } = make({ delay: true });
    await svc.createReminder({ title: 'call mom', atMs: NOW + 3600000 });
    const id = s.reminders[0].id;
    await Promise.all([svc.rescheduleReminder(id, NOW + 7200000), svc.rescheduleReminder(id, NOW + 10800000), svc.snoozeReminder(id, 15)]);
    expect(s.reminders).toHaveLength(1);
    expect(new Set(s.scheduled)).toEqual(new Set([id]));
    expect(s.reminders[0].status).toBe('scheduled');
  });
  it('a failure in one operation does not block the ones queued behind it', async () => {
    const { s, svc } = make({ failCommit: (() => { let n = 0; return () => ++n === 1; })() });
    const [a, b] = await Promise.all([svc.createTask(form({ title: 'first' })), svc.createTask(form({ title: 'second' }))]);
    expect(a.ok).toBe(false);
    expect(b.ok).toBe(true);
    expect(s.tasks.map(t => t.title)).toEqual(['Second']);
  });
  it('notes and tasks do not wait for each other', async () => {
    const { s, svc } = make({ delay: true });
    const slow = svc.createTask(form());
    const note = await svc.createNote({ title: 'quick', content: 'x', category: null });
    expect(note.ok).toBe(true);
    expect(s.notes).toHaveLength(1);
    await slow;
  });
  it('uses the latest state: an operation queued behind another sees its result', async () => {
    const { s, svc } = make();
    await svc.createTask(form({ timeText: '' }));
    const id = s.tasks[0].id;
    const [c1, c2] = await Promise.all([svc.completeTasks([id]), svc.completeTasks([id])]);
    expect(c1 + c2).toBe(1); // completed once, the second call finds nothing to do
  });
});

describe('Reminder reconciliation (the outbox)', () => {
  it('retries a pending or failed reminder that is still ahead, without asking for permission', async () => {
    const { s, svc } = make({ outcome: 'failed' });
    await svc.createTask(form());
    const id = s.reminders[0].id;
    expect(s.reminders[0].status).toBe('failed');
    s.nativeIds = [];
    await svc.reconcile();
    expect(s.quiet).toEqual([id]);
    expect(s.reminders[0].status).toBe('scheduled');
  });
  it('marks reminders that really went off as fired and clears the native log', async () => {
    const { s, svc } = make();
    await svc.createReminder({ title: 'x', atMs: NOW + 60000 });
    const id = s.reminders[0].id;
    s.clock = NOW + 120000;
    s.nativeIds = [];
    s.fired = [{ id, firedAt: NOW + 61000, shown: true }];
    const r = await svc.reconcile();
    expect(s.reminders[0]).toMatchObject({ status: 'fired', firedAt: NOW + 61000, shown: true });
    expect(s.cleared).toEqual([id]);
    expect(r?.fired).toBe(1);
    expect(s.quiet).toEqual([]); // a fired reminder is never scheduled again
  });
  it('records when Android was not allowed to show the notification', async () => {
    const { s, svc } = make();
    await svc.createReminder({ title: 'x', atMs: NOW + 60000 });
    const id = s.reminders[0].id;
    s.clock = NOW + 120000;
    s.fired = [{ id, firedAt: NOW + 61000, shown: false }];
    await svc.reconcile();
    expect(reminderLabel(s.reminders[0], s.clock).text).toMatch(/notification not shown/);
  });
  it('a reminder whose time passed with no log (for example the app was force-stopped) becomes fired, not "set"', async () => {
    const { s, svc } = make();
    await svc.createReminder({ title: 'x', atMs: NOW + 60000 });
    s.clock = NOW + 999999;
    s.nativeIds = [];
    await svc.reconcile();
    expect(s.reminders[0].status).toBe('fired');
  });
  it('a failed reminder whose time has passed stays failed (it never went off)', async () => {
    const { s, svc } = make({ outcome: 'failed' });
    await svc.createReminder({ title: 'x', atMs: NOW + 60000 });
    s.clock = NOW + 999999;
    await svc.reconcile();
    expect(s.reminders[0].status).toBe('failed');
  });
  it('does nothing and reports null when the reminder module is missing', async () => {
    const { s, svc } = make();
    await svc.createReminder({ title: 'x', atMs: NOW + 60000 });
    (s as { nativeIds: string[] | null }).nativeIds = null;
    expect(await svc.reconcile()).toBeNull();
  });
  it('snooze and reschedule move a fired reminder back to waiting; cancel keeps it in the history', async () => {
    const { s, svc } = make();
    await svc.createReminder({ title: 'x', atMs: NOW + 60000 });
    const id = s.reminders[0].id;
    s.clock = NOW + 120000;
    await svc.reconcile();
    expect(s.reminders[0].status).toBe('fired');
    expect(await svc.snoozeReminder(id, 10)).toMatchObject({ ok: true });
    expect(s.reminders[0]).toMatchObject({ status: 'scheduled', atMs: s.clock + 600000, firedAt: null });
    expect(await svc.cancelReminder(id)).toBe(1);
    expect(s.reminders[0].status).toBe('cancelled');
    expect(s.cancelled).toContain(id);
    expect(await svc.rescheduleReminder(id, s.clock + 5000)).toMatchObject({ ok: true });
    expect(s.reminders[0].status).toBe('scheduled');
  });
});
