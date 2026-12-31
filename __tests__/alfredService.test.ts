import { newReminder } from '../src/core/alfred/reminderManager';
import type { ReminderOutcome } from '../src/core/alfred/engine';
import { createService } from '../src/core/alfred/service';
import type { Note, Reminder, Task } from '../src/core/alfred/types';
import { NOW } from '../testUtils/alfredFixtures';

function make(opts: { notifications?: boolean; outcome?: ReminderOutcome } = {}) {
  const s = { tasks: [] as Task[], notes: [] as Note[], reminders: [] as Reminder[], scheduled: [] as string[], cancelled: [] as string[], outcome: opts.outcome ?? 'scheduled', notifications: opts.notifications ?? true };
  const svc = createService({
    now: () => NOW,
    taskNotifications: () => s.notifications,
    tasks: { get: () => s.tasks, set: t => { s.tasks = t; } },
    notes: { get: () => s.notes, set: n => { s.notes = n; } },
    reminders: { get: () => s.reminders, set: r => { s.reminders = r; } },
    schedule: async r => { s.scheduled.push(r.id); return s.outcome; },
    cancel: async id => { s.cancelled.push(id); },
  });
  return { s, svc };
}
const form = (o: Record<string, unknown> = {}) => ({ title: 'Drink water', category: 'Home', priority: 'high' as const, dueDate: '2026-12-31', timeText: '9 am', ...o });

describe('service: tasks', () => {
  it('saves a task with its reminder', async () => {
    const { s, svc } = make();
    const r = await svc.saveTask(form());
    expect(r).toMatchObject({ ok: true, outcome: 'scheduled' });
    expect(s.tasks[0]).toMatchObject({ title: 'Drink water', dueDate: '2026-12-31', dueTime: '09:00', priority: 'high', category: 'Home' });
    expect(s.reminders).toHaveLength(1);
    expect(s.tasks[0].reminderId).toBe(s.reminders[0].id);
  });
  it('rejects a missing title, an unreadable time, a time with no day, and a past time', async () => {
    const { s, svc } = make();
    expect(await svc.saveTask(form({ title: '  ' }))).toMatchObject({ ok: false, error: expect.stringMatching(/title/) });
    expect(await svc.saveTask(form({ timeText: 'whenever' }))).toMatchObject({ ok: false, error: expect.stringMatching(/could not read that time/) });
    expect(await svc.saveTask(form({ dueDate: null, timeText: '8 pm' }))).toMatchObject({ ok: false, error: expect.stringMatching(/needs a date/) });
    expect(await svc.saveTask(form({ dueDate: '2026-12-30', timeText: '8 am' }))).toMatchObject({ ok: false, error: expect.stringMatching(/already passed/) });
    expect(s.tasks).toHaveLength(0);
    expect(s.reminders).toHaveLength(0);
  });
  it('saves a task with no date or time and no reminder', async () => {
    const { s, svc } = make();
    expect(await svc.saveTask(form({ dueDate: null, timeText: '' }))).toMatchObject({ ok: true, outcome: null });
    expect(s.tasks[0]).toMatchObject({ dueDate: null, dueTime: null, reminderId: null });
  });
  it('a date with no time has no reminder', async () => {
    const { s, svc } = make();
    await svc.saveTask(form({ timeText: '' }));
    expect(s.reminders).toHaveLength(0);
  });
  it('no reminder when task notifications are off', async () => {
    const { s, svc } = make({ notifications: false });
    await svc.saveTask(form());
    expect(s.reminders).toHaveLength(0);
    expect(s.tasks).toHaveLength(1);
  });
  it('keeps the task but reports when notifications are blocked', async () => {
    const { s, svc } = make({ outcome: 'noPermission' });
    expect(await svc.saveTask(form())).toMatchObject({ ok: true, outcome: 'noPermission' });
    expect(s.tasks).toHaveLength(1);
  });
  it('editing a task replaces its reminder', async () => {
    const { s, svc } = make();
    await svc.saveTask(form());
    const t = s.tasks[0];
    const old = t.reminderId!;
    await svc.saveTask(form({ id: t.id, timeText: '6 pm', title: 'Drink more water' }));
    expect(s.tasks).toHaveLength(1);
    expect(s.tasks[0]).toMatchObject({ title: 'Drink more water', dueTime: '18:00' });
    // moved in place: the same alarm id is requested again, so Android replaces the alarm and never keeps two
    expect(s.reminders).toHaveLength(1);
    expect(s.reminders[0].id).toBe(old);
    expect(s.reminders[0].atMs).toBe(new Date(2026, 11, 31, 18).getTime());
    expect(s.scheduled.filter(id => id === old)).toHaveLength(2);
  });
  it('completing cancels the reminder and keeps it as completed; reopening brings it back', async () => {
    const { s, svc } = make();
    await svc.saveTask(form());
    const t = s.tasks[0];
    const rid = t.reminderId!;
    await svc.toggleTask(t.id);
    expect(s.tasks[0]).toMatchObject({ done: true, doneAt: NOW });
    expect(s.cancelled).toContain(rid);
    expect(s.reminders[0].status).toBe('completed');
    await svc.toggleTask(t.id);
    expect(s.tasks[0]).toMatchObject({ done: false, doneAt: null });
    expect(s.tasks[0].reminderId).not.toBeNull();
    expect(s.reminders.filter(r => r.status === 'scheduled')).toHaveLength(1);
  });
  it('deleting cancels the reminder and prevents a stale one', async () => {
    const { s, svc } = make();
    await svc.saveTask(form());
    const t = s.tasks[0];
    await svc.deleteTask(t.id);
    expect(s.tasks).toHaveLength(0);
    expect(s.reminders).toHaveLength(0);
    expect(s.cancelled).toContain(t.reminderId);
  });
  it('deletes only the completed tasks', async () => {
    const { s, svc } = make();
    await svc.saveTask(form({ title: 'a' }));
    await svc.saveTask(form({ title: 'b' }));
    await svc.toggleTask(s.tasks[0].id);
    expect(await svc.deleteCompletedTasks()).toBe(1);
    expect(s.tasks.map(t => t.title)).toEqual(['B']);
  });
});

describe('service: notes', () => {
  it('creates, edits, favourites and deletes', async () => {
    const { s, svc } = make();
    const r = await svc.saveNote({ title: '', content: 'buy a charger', category: null });
    expect(r.ok).toBe(true);
    const id = s.notes[0].id;
    expect(s.notes[0].title).toBe('Buy a charger');
    expect(await svc.saveNote({ id, title: 'Shopping', content: 'buy a charger and milk', category: 'Shopping' })).toMatchObject({ ok: true });
    expect(s.notes[0]).toMatchObject({ title: 'Shopping', content: 'buy a charger and milk', category: 'Shopping', updatedAt: NOW });
    await svc.toggleFavourite(id);
    expect(s.notes[0].favourite).toBe(true);
    await svc.toggleFavourite(id);
    expect(s.notes[0].favourite).toBe(false);
    await svc.deleteNote(id);
    expect(s.notes).toHaveLength(0);
  });
  it('rejects an empty note', async () => {
    const { s, svc } = make();
    expect(await svc.saveNote({ title: ' ', content: ' ', category: null })).toMatchObject({ ok: false });
    expect(s.notes).toHaveLength(0);
  });
});

describe('service: reminders', () => {
  it('validates and schedules a reminder', async () => {
    const { s, svc } = make();
    expect(await svc.saveReminder({ title: '', date: '2026-12-31', timeText: '9 am' })).toMatchObject({ ok: false });
    expect(await svc.saveReminder({ title: 'x', date: null, timeText: '9 am' })).toMatchObject({ ok: false });
    expect(await svc.saveReminder({ title: 'x', date: '2026-12-31', timeText: 'soon' })).toMatchObject({ ok: false });
    expect(await svc.saveReminder({ title: 'x', date: '2026-12-30', timeText: '8 am' })).toMatchObject({ ok: false, error: expect.stringMatching(/already passed/) });
    expect(s.reminders).toHaveLength(0);
    expect(await svc.saveReminder({ title: 'call mom', date: '2026-12-31', timeText: '9 am' })).toMatchObject({ ok: true, outcome: 'scheduled' });
    expect(s.reminders[0]).toMatchObject({ title: 'Call mom', atMs: new Date(2026, 11, 31, 9).getTime(), status: 'scheduled' });
  });
  it('rescheduling replaces the old alarm and never leaves two', async () => {
    const { s, svc } = make();
    await svc.saveReminder({ title: 'call mom', date: '2026-12-31', timeText: '9 am' });
    const old = s.reminders[0].id;
    await svc.saveReminder({ id: old, title: 'call mom', date: '2026-12-31', timeText: '10 am' });
    expect(s.reminders).toHaveLength(1);
    expect(s.reminders[0].id).toBe(old);
    expect(s.scheduled).toEqual([old, old]);
    expect(s.reminders[0].atMs).toBe(new Date(2026, 11, 31, 10).getTime());
  });
  it('completing cancels the notification but keeps the record', async () => {
    const { s, svc } = make();
    await svc.saveReminder({ title: 'x', date: '2026-12-31', timeText: '9 am' });
    await svc.completeReminder(s.reminders[0].id);
    expect(s.reminders[0].status).toBe('completed');
    expect(s.cancelled).toHaveLength(1);
  });
  it('deleting a task-linked reminder keeps the task, without a reminder', async () => {
    const { s, svc } = make();
    await svc.saveTask(form());
    const rid = s.reminders[0].id;
    await svc.deleteReminder(rid);
    expect(s.reminders).toHaveLength(0);
    expect(s.tasks[0].reminderId).toBeNull();
    expect(s.cancelled).toContain(rid);
  });
  it('the fixtures build a reminder at the right time', () => {
    expect(newReminder({ title: 'a', atMs: NOW }, NOW).atMs).toBe(NOW);
  });
});
