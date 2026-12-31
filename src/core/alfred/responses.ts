import { describeWhen, formatTime, describeDate } from './dateTime';
import { EXAMPLES } from './intents';
import { isOverdue } from './taskManager';
import { Note, Priority, Reminder, Task } from './types';

/** Alfred's wording. Professional, polite and short. Nothing here invents a reading: callers pass real values in. */

export const GREETING = "Hello! I'm Alfred, your personal assistant. How can I help you?";
export const THANKS = "You're welcome. Is there anything else I can do for you?";
export const GOODBYE = 'Goodbye. I am here whenever you need me.';
export const HOW_ARE_YOU = "I'm running well, thank you for asking. How can I help?";
export const ACK = 'Very good. What would you like to do next?';
export const ABOUT =
  "I'm Alfred, the assistant built into AndriodCheck. I run on your phone: I can control the flashlight, read device information, open screens, and manage your tasks, notes and reminders. I'm not a general chatbot, and I can't look things up online.";
export const UNKNOWN =
  "Sorry, I didn't understand that command. You can ask me to control your flashlight, check device information, open an analyzer, manage tasks or create notes.";
export const NOTHING_TO_CANCEL = "There's nothing to cancel right now.";
export const CANCELLED = 'Okay, cancelled.';

export const helpText = (): string =>
  ['Here is what I can do:']
    .concat(EXAMPLES.map(g => `${g.group}: ${g.items.map(i => `"${i}"`).join(', ')}`))
    .concat(['I work offline on your phone and only do what is listed here. Anything else, I will tell you plainly that I cannot do it.'])
    .join('\n');

export const priorityLabel = (p: Priority): string => (p === 'high' ? 'High' : p === 'low' ? 'Low' : 'Medium');

export function taskLine(t: Task, now: number, index?: number): string {
  const when = t.dueDate ? describeWhen(t.dueDate, t.dueTime, now) : 'no date';
  const flags = [t.done ? 'done' : isOverdue(t, now) ? 'overdue' : null, `${priorityLabel(t.priority)} priority`, t.category].filter(Boolean).join(', ');
  return `${index != null ? `${index}. ` : ''}${t.title} (${when}; ${flags})`;
}

export const reminderLine = (r: Reminder, now: number, index?: number): string =>
  `${index != null ? `${index}. ` : ''}${r.title} — ${describeDate(localKey(r.atMs), now)} at ${formatTime(timeKey(r.atMs))}${
    r.status === 'completed' ? ' (completed)' : r.status === 'cancelled' ? ' (cancelled)' : r.status === 'fired' ? ' (sent)' : r.atMs <= now ? ' (due)' : ''
  }`;

const two = (n: number) => (n < 10 ? `0${n}` : String(n));
const localKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
const timeKey = (ms: number) => {
  const d = new Date(ms);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};

export function noteLine(n: Note, index?: number): string {
  const preview = n.content.replace(/\s+/g, ' ').slice(0, 50);
  return `${index != null ? `${index}. ` : ''}${n.favourite ? '★ ' : ''}${n.title}${preview && preview !== n.title ? ` — ${preview}${n.content.length > 50 ? '...' : ''}` : ''}`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const NOTIFICATION_DENIED =
  'Notifications are not allowed for this app, so the reminder is saved but Android may not show its notification. You can allow notifications in Android settings.';
