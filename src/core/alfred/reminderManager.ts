import { makeId, Reminder, REMINDER_TRANSITIONS, ReminderStatus } from './types';

export const REMINDER_TITLE_MAX = 160;

/** A new reminder starts as "pending": it is saved, but Android has not yet confirmed the alarm. */
export function newReminder(input: { title: string; atMs: number; taskId?: string | null; id?: string }, now: number): Reminder {
  return {
    id: input.id ?? makeId('r', now),
    title: input.title.replace(/\s+/g, ' ').trim().slice(0, REMINDER_TITLE_MAX),
    atMs: input.atMs,
    taskId: input.taskId ?? null,
    status: 'pending',
    createdAt: now,
    error: null,
    firedAt: null,
    shown: null,
  };
}

/** Still waiting for its time (an alarm is, or should be, set). */
export const isActive = (r: Reminder): boolean => r.status === 'pending' || r.status === 'scheduled' || r.status === 'failed';

export type ReminderState = 'upcoming' | 'due' | 'fired' | 'completed' | 'cancelled';

/** `due` = the time has passed but the app has not yet confirmed the alarm went off (it is reconciled the next time the app looks). */
export const reminderState = (r: Reminder, now: number): ReminderState => {
  if (r.status === 'completed') return 'completed';
  if (r.status === 'cancelled') return 'cancelled';
  if (r.status === 'fired') return 'fired';
  return r.atMs <= now ? 'due' : 'upcoming';
};

export type Tone = 'info' | 'success' | 'warning' | 'danger' | 'muted';

/** The honest label for a reminder, taken from its real state. Never says "set" for one that has already gone off. */
export function reminderLabel(r: Reminder, now: number): { text: string; tone: Tone } {
  switch (r.status) {
    case 'completed':
      return { text: 'Completed', tone: 'success' };
    case 'cancelled':
      return { text: 'Cancelled', tone: 'muted' };
    case 'fired':
      return r.shown === false ? { text: 'Time passed, notification not shown', tone: 'warning' } : { text: 'Reminder sent', tone: 'muted' };
    case 'failed':
      return { text: r.atMs <= now ? 'Could not be set' : 'Not set, will retry', tone: 'danger' };
    case 'pending':
      return r.atMs <= now ? { text: 'Time passed', tone: 'muted' } : { text: 'Setting reminder', tone: 'warning' };
    default:
      return r.atMs <= now ? { text: 'Time passed', tone: 'muted' } : { text: 'Reminder set', tone: 'info' };
  }
}

export const canTransition = (from: ReminderStatus, to: ReminderStatus): boolean => from === to || REMINDER_TRANSITIONS[from].includes(to);

/** Returns the reminder in its new status, or throws if the change is not allowed. */
export function transition(r: Reminder, to: ReminderStatus, patch: Partial<Reminder> = {}): Reminder {
  if (!canTransition(r.status, to)) throw new Error(`A ${r.status} reminder cannot become ${to}.`);
  return { ...r, ...patch, status: to };
}

export const upcomingReminders = (list: Reminder[], now: number): Reminder[] =>
  list.filter(r => isActive(r) && r.atMs > now).sort((a, b) => a.atMs - b.atMs);

/** Waiting reminders first (soonest first), then the history (newest first). */
export const sortReminders = (list: Reminder[]): Reminder[] =>
  [...list].sort((a, b) => {
    const ca = isActive(a) ? 0 : 1;
    const cb = isActive(b) ? 0 : 1;
    if (ca !== cb) return ca - cb;
    return ca === 0 ? a.atMs - b.atMs : b.atMs - a.atMs;
  });

export type SyncPlan = {
  /** Future reminders Android no longer has: set them again. */
  schedule: Reminder[];
  /** Alarms Android has but nothing wants: cancel them. */
  cancelIds: string[];
  /** Waiting reminders whose time has passed: they went off (or were missed), so they become "fired". */
  expire: Reminder[];
};

/**
 * Compares the saved reminders with what Android still has scheduled. The saved data is the truth; Android's alarms are made to
 * follow it. This is what makes scheduling reliable even though a database write and an alarm cannot share one transaction.
 */
export function planSync(saved: Reminder[], nativeIds: string[], now: number): SyncPlan {
  const waiting = saved.filter(isActive);
  const wanted = waiting.filter(r => r.atMs > now);
  const wantedIds = new Set(wanted.map(r => r.id));
  const have = new Set(nativeIds);
  return {
    schedule: wanted.filter(r => !have.has(r.id)),
    cancelIds: nativeIds.filter(id => !wantedIds.has(id)),
    // A reminder that failed to be set never went off, so it is not "fired"; it stays failed.
    expire: waiting.filter(r => r.atMs <= now && r.status !== 'failed'),
  };
}
