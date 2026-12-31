import { findNotes, newNote, searchNotes, sortNotes } from '../src/core/alfred/notesManager';
import { newReminder, planSync, reminderState, sortReminders, upcomingReminders } from '../src/core/alfred/reminderManager';
import { filterTasks, findTasks, isOverdue, newTask, nextTask, queryTasks, sortTasks, summarizeDay } from '../src/core/alfred/taskManager';
import { NOW } from '../testUtils/alfredFixtures';

const mk = (title: string, o: Record<string, unknown> = {}) => ({ ...newTask({ title, ...(o as object) }, NOW), ...o }) as ReturnType<typeof newTask>;

describe('task manager', () => {
  it('uses medium priority and Other only when nothing was said', () => {
    expect(newTask({ title: 'drink water' }, NOW)).toMatchObject({ title: 'Drink water', priority: 'medium', category: 'Other', dueDate: null, dueTime: null, done: false });
    expect(newTask({ title: 'x', priority: 'high', category: 'Work', dueDate: '2026-12-31', dueTime: '09:00' }, NOW)).toMatchObject({ priority: 'high', category: 'Work', dueTime: '09:00' });
    expect(newTask({ title: 'x', dueTime: '09:00' }, NOW).dueTime).toBeNull(); // a time needs a day
  });
  it('gives every task a unique id', () => {
    const ids = new Set(Array.from({ length: 200 }, () => newTask({ title: 'a' }, NOW).id));
    expect(ids.size).toBe(200);
  });
  it('sorts pending first, soonest first, then priority', () => {
    const a = mk('a', { dueDate: '2026-12-31', dueTime: '10:00', priority: 'low' });
    const b = mk('b', { dueDate: '2026-12-31', dueTime: '10:00', priority: 'high' });
    const c = mk('c', { dueDate: '2026-12-30', dueTime: '18:00' });
    const d = mk('d', { done: true, dueDate: '2026-12-29' });
    const e = mk('e');
    expect(sortTasks([a, b, c, d, e]).map(t => t.title)).toEqual(['C', 'B', 'A', 'E', 'D']);
  });
  it('knows overdue: a dated task with no time is overdue only after its day ends', () => {
    expect(isOverdue(mk('a', { dueDate: '2026-12-30', dueTime: '09:00' }), NOW)).toBe(true);
    expect(isOverdue(mk('a', { dueDate: '2026-12-30', dueTime: null }), NOW)).toBe(false);
    expect(isOverdue(mk('a', { dueDate: '2026-12-29', dueTime: null }), NOW)).toBe(true);
    expect(isOverdue(mk('a', { dueDate: '2026-12-29', done: true }), NOW)).toBe(false);
    expect(isOverdue(mk('a'), NOW)).toBe(false);
  });
  it('filters and summarises', () => {
    const list = [mk('a', { dueDate: '2026-12-30', dueTime: '09:00' }), mk('b', { dueDate: '2026-12-30', dueTime: '18:00' }), mk('c', { dueDate: '2026-12-30', done: true }), mk('d', { dueDate: '2026-12-31' })];
    expect(filterTasks(list, 'pending', NOW)).toHaveLength(3);
    expect(filterTasks(list, 'completed', NOW)).toHaveLength(1);
    expect(filterTasks(list, 'overdue', NOW).map(t => t.title)).toEqual(['A']);
    expect(summarizeDay(list, '2026-12-30', NOW)).toEqual({ date: '2026-12-30', total: 3, completed: 1, pending: 2, overdue: 1 });
    expect(queryTasks(list, { when: 'tomorrow', status: 'all' }, NOW).map(t => t.title)).toEqual(['D']);
  });
  it('finds the next upcoming task', () => {
    const list = [mk('a', { dueDate: '2026-12-30', dueTime: '09:00' }), mk('b', { dueDate: '2026-12-30', dueTime: '18:00' }), mk('c', { dueDate: '2026-12-31', dueTime: '08:00' })];
    expect(nextTask(list, NOW)?.title).toBe('B');
    expect(nextTask([], NOW)).toBeNull();
  });
  it('finds tasks by words, position and small slips', () => {
    const list = [mk('Drink water', { dueDate: '2026-12-30', dueTime: '09:00' }), mk('Buy groceries'), mk('Call mom', { dueDate: '2026-12-31', dueTime: '10:00' })];
    expect(findTasks(list, 'drink water').matches.map(t => t.title)).toEqual(['Drink water']);
    expect(findTasks(list, 'my grocery task').matches.map(t => t.title)).toEqual(['Buy groceries']); // "grocery" is close to "groceries"? prefix match
    expect(findTasks(list, 'first task')).toMatchObject({ byOrdinal: true });
    expect(findTasks(list, 'first task').matches[0].title).toBe('Drink water');
    expect(findTasks(list, 'the last one').matches[0].title).toBe('Buy groceries'); // undated sorts after dated
    expect(findTasks(list, 'tenth task').matches).toEqual([]);
    expect(findTasks(list, 'yoga').matches).toEqual([]);
  });
});

describe('notes manager', () => {
  it('derives a title from the first words when none is given', () => {
    expect(newNote({ content: 'I need to buy a new charger for the car tomorrow' }, NOW).title).toBe('I need to buy a new...');
    expect(newNote({ title: 'shopping list', content: 'milk' }, NOW)).toMatchObject({ title: 'Shopping list', content: 'milk', favourite: false, createdAt: NOW, updatedAt: NOW });
  });
  it('sorts by latest update and searches title and content', () => {
    const a = { ...newNote({ title: 'A', content: 'buy a charger' }, NOW), updatedAt: NOW + 1 };
    const b = { ...newNote({ title: 'Charger list', content: 'usb c' }, NOW), updatedAt: NOW + 5 };
    const c = { ...newNote({ title: 'C', content: 'milk' }, NOW), updatedAt: NOW + 9 };
    expect(sortNotes([a, b, c]).map(n => n.title)).toEqual(['C', 'Charger list', 'A']);
    expect(searchNotes([a, b, c], 'charger').map(n => n.title)).toEqual(['Charger list', 'A']); // title match first
    expect(searchNotes([a, b, c], 'rocket')).toEqual([]);
    expect(searchNotes([a, b, c], '')).toEqual([]);
  });
  it('finds notes by position, latest and words', () => {
    const a = { ...newNote({ title: 'Old', content: 'x' }, NOW), updatedAt: NOW + 1 };
    const b = { ...newNote({ title: 'Shopping', content: 'y' }, NOW), updatedAt: NOW + 9 };
    expect(findNotes([a, b], 'last').matches[0].title).toBe('Shopping');
    expect(findNotes([a, b], 'the latest').matches[0].title).toBe('Shopping');
    expect(findNotes([a, b], 'shopping').matches[0].title).toBe('Shopping');
    expect(findNotes([a, b], 'zzz').matches).toEqual([]);
  });
});

describe('reminder manager', () => {
  it('reports upcoming, due and completed', () => {
    const up = newReminder({ title: 'a', atMs: NOW + 60000 }, NOW);
    const due = newReminder({ title: 'b', atMs: NOW - 60000 }, NOW);
    const done = { ...newReminder({ title: 'c', atMs: NOW + 5 }, NOW), status: 'completed' as const };
    expect([up, due, done].map(r => reminderState(r, NOW))).toEqual(['upcoming', 'due', 'completed']);
    expect(upcomingReminders([up, due, done], NOW)).toEqual([up]);
    expect(sortReminders([done, up, due]).map(r => r.title)).toEqual(['b', 'a', 'c']);
  });
  it('plans a sync: reschedules lost future reminders and cancels unwanted alarms', () => {
    const keep = newReminder({ title: 'keep', atMs: NOW + 1000 }, NOW);
    const lost = newReminder({ title: 'lost', atMs: NOW + 2000 }, NOW);
    const past = newReminder({ title: 'past', atMs: NOW - 1000 }, NOW);
    const done = { ...newReminder({ title: 'done', atMs: NOW + 3000 }, NOW), status: 'completed' as const };
    const plan = planSync([keep, lost, past, done], [keep.id, done.id, 'orphan', past.id], NOW);
    expect(plan.schedule.map(r => r.title)).toEqual(['lost']);
    expect(plan.expire.map(r => r.title)).toEqual(['past']);
    expect(plan.cancelIds.sort()).toEqual([done.id, 'orphan', past.id].sort());
  });
  it('never schedules a duplicate', () => {
    const r = newReminder({ title: 'a', atMs: NOW + 1000 }, NOW);
    expect(planSync([r], [r.id], NOW)).toEqual({ schedule: [], cancelIds: [], expire: [] });
  });
});
