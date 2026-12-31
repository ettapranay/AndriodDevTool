import { addDays, dateKey, describeDate, formatTime, timeOf } from './dateTime';
import { isActive, reminderLabel, Tone } from './reminderManager';
import { isOverdue, sortTasks } from './taskManager';
import { ChatKind, Reminder, Task } from './types';

/** Pure view-model helpers for Alfred's screens (no React, no storage), so the rules are tested without rendering. */

export const greetingFor = (nowMs: number): string => {
  const h = new Date(nowMs).getHours();
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

/** "Good afternoon! How can I help you today?" */
export const greetingLine = (nowMs: number): string => `${greetingFor(nowMs)}! How can I help you today?`;

export type TaskStatus = 'overdue' | 'today' | 'upcoming' | 'completed' | 'someday';

/** One word for how urgent a task is, used for its colour and badge. */
export function taskStatus(t: Task, now: number): TaskStatus {
  if (t.done) return 'completed';
  if (isOverdue(t, now)) return 'overdue';
  if (!t.dueDate) return 'someday';
  return t.dueDate === dateKey(now) ? 'today' : 'upcoming';
}

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  overdue: 'Overdue',
  today: 'Due today',
  upcoming: 'Upcoming',
  completed: 'Completed',
  someday: 'No date',
};

export type UiTaskFilter = 'all' | 'today' | 'upcoming' | 'overdue' | 'completed';
export const UI_TASK_FILTERS: { key: UiTaskFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'today', label: 'Today' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'completed', label: 'Completed' },
];

/**
 * The tasks a filter shows. `all` is the chosen day plus undated pending tasks; the others look across every day.
 * Completed tasks are listed newest first, the rest soonest first.
 */
export function tasksForFilter(tasks: Task[], filter: UiTaskFilter, date: string, now: number): Task[] {
  const today = dateKey(now);
  switch (filter) {
    case 'today':
      return sortTasks(tasks.filter(t => t.dueDate === today));
    case 'upcoming':
      return sortTasks(tasks.filter(t => !t.done && t.dueDate != null && t.dueDate > today));
    case 'overdue':
      return sortTasks(tasks.filter(t => isOverdue(t, now)));
    case 'completed':
      return tasks.filter(t => t.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
    default:
      return sortTasks(tasks.filter(t => t.dueDate === date || (!t.dueDate && !t.done)));
  }
}

/** The honest reminder label for a task, from the real reminder record (never "Reminder set" for one that already went off). */
export function taskReminder(task: Task, reminders: Reminder[], now: number): { text: string; tone: Tone } | null {
  if (!task.reminderId) return null;
  const r = reminders.find(x => x.id === task.reminderId);
  if (!r) return null;
  if (task.done && (r.status === 'completed' || r.status === 'cancelled')) return null;
  return reminderLabel(r, now);
}

/** "Wed 31 Dec, 9:00 AM" style line for a task. */
export function taskWhen(t: Task, now: number): string {
  if (!t.dueDate) return 'No date';
  return `${describeDate(t.dueDate, now)}${t.dueTime ? `, ${formatTime(t.dueTime)}` : ''}`;
}

export type ReminderGroups = { upcoming: Reminder[]; past: Reminder[]; done: Reminder[] };

/**
 * upcoming: waiting and still ahead. past: the time came (fired, time passed, or could not be set). done: completed or cancelled.
 * Each group is sorted sensibly (soonest first, history newest first).
 */
export function groupReminders(list: Reminder[], now: number): ReminderGroups {
  const upcoming: Reminder[] = [];
  const past: Reminder[] = [];
  const done: Reminder[] = [];
  for (const r of list) {
    if (r.status === 'completed' || r.status === 'cancelled') done.push(r);
    else if (r.status === 'fired' || (isActive(r) && r.atMs <= now)) past.push(r);
    else upcoming.push(r);
  }
  upcoming.sort((a, b) => a.atMs - b.atMs);
  past.sort((a, b) => b.atMs - a.atMs);
  done.sort((a, b) => b.atMs - a.atMs);
  return { upcoming, past, done };
}

export const reminderWhen = (r: Reminder, now: number): string => `${describeDate(dateKey(r.atMs), now)} at ${formatTime(timeOf(r.atMs))}`;

/** "Just now", "12 min ago", "3 h ago", "Yesterday", or the date. */
export function relativeTime(ts: number, now: number): string {
  const diff = now - ts;
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)} min ago`;
  const k = dateKey(ts);
  if (k === dateKey(now)) return `${Math.floor(diff / 3600000)} h ago`;
  if (k === addDays(dateKey(now), -1)) return 'Yesterday';
  return describeDate(k, now);
}

/** What Alfred is doing while a command runs, in plain words ("Executing flashlight command…"). Null when it is not a phone command. */
export function commandLabel(intentId: string): string | null {
  const head = intentId.split('.')[0];
  const map: Record<string, string> = {
    torch: 'flashlight',
    battery: 'battery',
    device: 'device information',
    nav: 'navigation',
    task: 'task',
    note: 'note',
    reminder: 'reminder',
    routine: 'daily routine',
  };
  return map[head] ? `Executing ${map[head]} command…` : null;
}

/** A short summary for Alfred's home screen. */
export function daySummaryLine(total: number, pending: number, overdue: number): string {
  if (total === 0 && overdue === 0) return 'Your schedule is clear today.';
  const parts = [`${pending} pending`];
  if (overdue) parts.push(`${overdue} overdue`);
  return `${total} ${total === 1 ? 'task' : 'tasks'} today · ${parts.join(' · ')}`;
}

const ERROR_START = /^(?:Sorry|I'm sorry|I am sorry|I could not|I couldn't|I could not|Your phone does not support|Android did not|Android does not report|The flashlight is in use|This build cannot|That time has already passed|Please give the task)/i;

/** How an answer is drawn in the chat: a confirmation question, an error, the result of a phone command, or plain text. */
export function replyKind(text: string, opts: { confirm?: boolean; error?: boolean; command?: boolean }): ChatKind {
  if (opts.confirm) return 'confirm';
  if (opts.error || ERROR_START.test(text)) return 'error';
  if (opts.command) return 'command';
  return 'text';
}

export type VoiceUi = 'idle' | 'requesting' | 'listening' | 'processing' | 'executing' | 'speaking' | 'error' | 'cancelled';

type VoiceLike = { requestingMic: boolean; listenState: 'idle' | 'starting' | 'listening' | 'processing'; speaking: boolean; notice: string | null; cancelled: boolean; partial: string };

/** The one state shown for the microphone area, with the words for it. Order matters: the most urgent state wins. */
export function voiceUiState(v: VoiceLike, busy: boolean, executing: string | null): { state: VoiceUi; label: string } {
  if (v.requestingMic) return { state: 'requesting', label: 'Waiting for microphone permission…' };
  if (v.listenState === 'starting') return { state: 'listening', label: 'Starting the microphone…' };
  if (v.listenState === 'listening') return { state: 'listening', label: v.partial ? `“${v.partial}”` : 'Listening…' };
  if (v.listenState === 'processing') return { state: 'processing', label: 'Processing your command…' };
  if (busy && executing) return { state: 'executing', label: executing };
  if (busy) return { state: 'processing', label: 'Processing your command…' };
  if (v.speaking) return { state: 'speaking', label: 'Speaking…' };
  if (v.notice) return { state: 'error', label: v.notice };
  if (v.cancelled) return { state: 'cancelled', label: 'Listening cancelled' };
  return { state: 'idle', label: 'Tap the microphone and speak, or type below' };
}
