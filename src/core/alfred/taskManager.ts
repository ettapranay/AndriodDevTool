import { addDays, dateKey, toMs } from './dateTime';
import { FALLBACK_CATEGORY, makeId, Priority, Task } from './types';
import { keywords, matchScore, ordinalOf } from './text';

export type TaskFilter = 'all' | 'pending' | 'completed' | 'overdue';
export const TITLE_MAX = 160;

const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 };

export const tidyTitle = (s: string): string => {
  const t = s.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX);
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
};

export type TaskInput = {
  title: string;
  category?: string | null;
  priority?: Priority | null;
  dueDate?: string | null;
  dueTime?: string | null;
};

/** Medium priority and the "Other" category are used only when the user said nothing about them. */
export function newTask(input: TaskInput, now: number): Task {
  return {
    id: makeId('t', now),
    title: tidyTitle(input.title),
    category: input.category || FALLBACK_CATEGORY,
    priority: input.priority ?? 'medium',
    dueDate: input.dueDate ?? null,
    dueTime: input.dueDate ? input.dueTime ?? null : null,
    done: false,
    doneAt: null,
    createdAt: now,
    updatedAt: now,
    reminderId: null,
  };
}

/** A pending task whose date (and time, if it has one) has passed. A task with a date but no time is overdue after that day ends. */
export const isOverdue = (t: Task, now: number): boolean => !t.done && t.dueDate != null && toMs(t.dueDate, t.dueTime) < now;

const dueKey = (t: Task): number => (t.dueDate ? toMs(t.dueDate, t.dueTime ?? '00:00') : Number.MAX_SAFE_INTEGER);

/** Pending first (soonest first, then priority, then oldest), completed after. */
export function sortTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    const d = dueKey(a) - dueKey(b);
    if (d !== 0) return d;
    const p = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (p !== 0) return p;
    return a.createdAt - b.createdAt;
  });
}

export const tasksOnDate = (tasks: Task[], date: string): Task[] => sortTasks(tasks.filter(t => t.dueDate === date));
export const undatedPending = (tasks: Task[]): Task[] => sortTasks(tasks.filter(t => !t.dueDate && !t.done));

export function filterTasks(tasks: Task[], filter: TaskFilter, now: number): Task[] {
  switch (filter) {
    case 'pending': return tasks.filter(t => !t.done);
    case 'completed': return tasks.filter(t => t.done);
    case 'overdue': return tasks.filter(t => isOverdue(t, now));
    default: return tasks;
  }
}

export type DaySummary = { date: string; total: number; completed: number; pending: number; overdue: number };

/** Counts for one day. `overdue` counts every overdue task (not only that day's), because overdue work still needs doing. */
export function summarizeDay(tasks: Task[], date: string, now: number): DaySummary {
  const day = tasks.filter(t => t.dueDate === date);
  return {
    date,
    total: day.length,
    completed: day.filter(t => t.done).length,
    pending: day.filter(t => !t.done).length,
    overdue: tasks.filter(t => isOverdue(t, now)).length,
  };
}

/** The next pending task that is not yet due, soonest first. */
export function nextTask(tasks: Task[], now: number): Task | null {
  const up = tasks.filter(t => !t.done && t.dueDate && toMs(t.dueDate, t.dueTime ?? '00:00') >= now);
  return sortTasks(up)[0] ?? null;
}

export type TaskQuery = { when: 'today' | 'tomorrow' | 'date' | 'any'; date?: string; status: TaskFilter };

export function queryTasks(tasks: Task[], q: TaskQuery, now: number): Task[] {
  let list = tasks;
  if (q.when === 'today') list = list.filter(t => t.dueDate === dateKey(now));
  else if (q.when === 'tomorrow') list = list.filter(t => t.dueDate === addDays(dateKey(now), 1));
  else if (q.when === 'date' && q.date) list = list.filter(t => t.dueDate === q.date);
  return sortTasks(filterTasks(list, q.status, now));
}

export type TaskFind = { matches: Task[]; byOrdinal: boolean };

/**
 * Finds the task a person means: by position ("the first task", "the last one") in the ordered list, or by words in its title.
 * Several equally good matches come back together so Alfred can ask which one.
 */
export function findTasks(tasks: Task[], phrase: string, scope: 'all' | 'pending' | 'completed' = 'all'): TaskFind {
  const pool = sortTasks(scope === 'pending' ? tasks.filter(t => !t.done) : scope === 'completed' ? tasks.filter(t => t.done) : tasks);
  const ord = ordinalOf(phrase);
  if (ord != null) {
    const pick = ord === -1 ? pool[pool.length - 1] : pool[ord - 1];
    return { matches: pick ? [pick] : [], byOrdinal: true };
  }
  const q = keywords(phrase);
  if (!q.length) return { matches: [], byOrdinal: false };
  const scored = pool.map(t => ({ t, s: matchScore(q, t.title) })).filter(x => x.s >= (q.length === 1 ? 1 : 0.6));
  if (!scored.length) return { matches: [], byOrdinal: false };
  const top = Math.max(...scored.map(x => x.s));
  return { matches: scored.filter(x => x.s === top).map(x => x.t), byOrdinal: false };
}
