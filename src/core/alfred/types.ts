/** Shared shapes for Alfred, the built-in assistant. Everything here is saved on this phone only. */

export type Priority = 'high' | 'medium' | 'low';
export const PRIORITIES: Priority[] = ['high', 'medium', 'low'];

export const DEFAULT_CATEGORIES = ['Personal', 'Work', 'Health and fitness', 'Shopping', 'Study', 'Finance', 'Home', 'Other'];
export const FALLBACK_CATEGORY = 'Other';
export const MAX_CUSTOM_CATEGORIES = 20;

/** dueDate is a local calendar day "YYYY-MM-DD"; dueTime is local 24-hour "HH:mm". Either can be null. Nothing is ever invented. */
export type Task = {
  id: string;
  title: string;
  category: string;
  priority: Priority;
  dueDate: string | null;
  dueTime: string | null;
  done: boolean;
  doneAt: number | null;
  createdAt: number;
  updatedAt: number;
  /** The reminder created together with this task, if any. */
  reminderId: string | null;
};

export type Note = {
  id: string;
  title: string;
  content: string;
  category: string | null;
  favourite: boolean;
  createdAt: number;
  updatedAt: number;
};

/**
 * The life of a reminder (the data model is the truth, the labels in the UI come from it):
 *  pending    saved, but Android has not yet confirmed the alarm (a retry or the next sync will set it)
 *  scheduled  Android confirmed the alarm and it is still ahead
 *  fired      the alarm really went off (see `shown` for whether Android was allowed to show a notification)
 *  completed  the user checked it off
 *  cancelled  the user cancelled it (kept in the history, no alarm)
 *  failed     Android refused or could not set the alarm; it is retried while the time is still ahead
 */
export type ReminderStatus = 'pending' | 'scheduled' | 'fired' | 'completed' | 'cancelled' | 'failed';
export const REMINDER_STATUSES: ReminderStatus[] = ['pending', 'scheduled', 'fired', 'completed', 'cancelled', 'failed'];

/** Allowed status changes. Anything else is rejected, so a fired reminder can never silently become "scheduled" again, and so on. */
export const REMINDER_TRANSITIONS: Record<ReminderStatus, ReminderStatus[]> = {
  pending: ['scheduled', 'failed', 'cancelled', 'completed', 'fired'],
  scheduled: ['fired', 'completed', 'cancelled', 'failed', 'pending'],
  failed: ['pending', 'scheduled', 'cancelled', 'completed'],
  fired: ['completed', 'cancelled', 'pending'],
  completed: ['pending'],
  cancelled: ['pending'],
};

export type Reminder = {
  id: string;
  title: string;
  atMs: number;
  taskId: string | null;
  status: ReminderStatus;
  createdAt: number;
  /** Last problem setting the alarm, in plain words, or null. */
  error?: string | null;
  /** When the alarm really went off, if known. */
  firedAt?: number | null;
  /** Whether Android was allowed to show the notification when it fired (null = unknown). */
  shown?: boolean | null;
};

export type ChatRole = 'user' | 'alfred';
/** How a message is drawn: normal text, a system notice, the result of a command, a question awaiting confirmation, or an error. */
export type ChatKind = 'text' | 'system' | 'command' | 'confirm' | 'error';
export const CHAT_KINDS: ChatKind[] = ['text', 'system', 'command', 'confirm', 'error'];
export type ChatMessage = { id: string; role: ChatRole; text: string; at: number; kind?: ChatKind };
export const CHAT_LIMIT = 200;

export type AlfredSettings = {
  /** Alfred may speak its answers. Off = text only. */
  voiceResponses: boolean;
  /** Speak every answer without being asked (only when voiceResponses is on). */
  autoSpeak: boolean;
  /** 0.5 .. 2 */
  speechRate: number;
  /** 0 .. 1 */
  speechVolume: number;
  /** Send recognised speech straight away. Off (default): the words appear in the message box first so they can be checked or edited. */
  autoSendVoice: boolean;
  /** Also ask before phone controls such as the flashlight. Deleting and clearing data always asks. */
  confirmPhoneControls: boolean;
  /** Create an Android reminder for a task that has a date and a time. */
  taskNotifications: boolean;
  /** BCP-47 tag for speech recognition, or null for the phone's default. */
  voiceLanguage: string | null;
  /** Name of the installed offline Text-to-Speech voice to use, or null for the phone's default. */
  voiceName: string | null;
};

export const DEFAULT_ALFRED_SETTINGS: AlfredSettings = {
  voiceResponses: true,
  autoSpeak: true,
  autoSendVoice: false,
  speechRate: 1,
  speechVolume: 1,
  confirmPhoneControls: false,
  taskNotifications: true,
  voiceLanguage: null,
  voiceName: null,
};

export const MIN_RATE = 0.5;
export const MAX_RATE = 2;

let counter = 0;
/** Stable unique id. The counter keeps ids unique when several are made in the same millisecond. */
export function makeId(prefix: string, now: number = Date.now()): string {
  counter = (counter + 1) % 1679616;
  return `${prefix}${now.toString(36)}${counter.toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`;
}
