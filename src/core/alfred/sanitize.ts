import { isValidDateKey, isValidTime } from './dateTime';
import { canTransition } from './reminderManager';
import {
  AlfredSettings,
  CHAT_KINDS,
  CHAT_LIMIT,
  ChatMessage,
  DEFAULT_ALFRED_SETTINGS,
  FALLBACK_CATEGORY,
  MAX_CUSTOM_CATEGORIES,
  MAX_RATE,
  MIN_RATE,
  Note,
  PRIORITIES,
  Reminder,
  REMINDER_STATUSES,
  Task,
} from './types';

/**
 * Loaded data is checked record by record: a damaged or outdated record is set aside (never silently lost: it goes to `report`, which
 * the stores keep in a quarantine list), the rest is kept.
 */
export type DropReport = (store: string, record: unknown, reason: string) => void;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.slice(0, max) : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const MIN_TS = Date.UTC(2020, 0, 1);
const MAX_TS = Date.UTC(2100, 0, 1);
const ts = (v: unknown): number | null => {
  const n = num(v);
  return n != null && n >= MIN_TS && n <= MAX_TS ? n : null;
};

function dedupe<T extends { id: string }>(list: T[], store?: string, report?: DropReport): T[] {
  const seen = new Set<string>();
  return list.filter(x => {
    if (seen.has(x.id)) {
      report?.(store ?? 'records', x, 'duplicate id');
      return false;
    }
    seen.add(x.id);
    return true;
  });
}

export function sanitizeTasks(raw: unknown, report?: DropReport): Task[] {
  if (!Array.isArray(raw)) return [];
  const out: Task[] = [];
  for (const r of raw) {
    if (!isObj(r)) {
      report?.('tasks', r, 'not an object');
      continue;
    }
    const id = str(r.id, 64);
    const title = str(r.title, 200);
    const created = ts(r.createdAt);
    if (!id || !title || created == null) {
      report?.('tasks', r, 'missing id, title or creation time');
      continue;
    }
    const dueDate = isValidDateKey(r.dueDate) ? r.dueDate : null;
    out.push({
      id,
      title,
      category: str(r.category, 40) ?? FALLBACK_CATEGORY,
      priority: PRIORITIES.includes(r.priority as never) ? (r.priority as Task['priority']) : 'medium',
      dueDate,
      dueTime: dueDate && isValidTime(r.dueTime) ? r.dueTime : null,
      done: r.done === true,
      doneAt: r.done === true ? (ts(r.doneAt) ?? ts(r.updatedAt) ?? created) : null,
      createdAt: created,
      updatedAt: ts(r.updatedAt) ?? created,
      reminderId: str(r.reminderId, 64),
    });
  }
  return dedupe(out, 'tasks', report);
}

export function sanitizeNotes(raw: unknown, report?: DropReport): Note[] {
  if (!Array.isArray(raw)) return [];
  const out: Note[] = [];
  for (const r of raw) {
    if (!isObj(r)) {
      report?.('notes', r, 'not an object');
      continue;
    }
    const id = str(r.id, 64);
    const title = str(r.title, 120);
    const created = ts(r.createdAt);
    if (!id || !title || created == null) {
      report?.('notes', r, 'missing id, title or creation time');
      continue;
    }
    out.push({
      id,
      title,
      content: typeof r.content === 'string' ? r.content.slice(0, 8000) : '',
      category: str(r.category, 40),
      favourite: r.favourite === true,
      createdAt: created,
      updatedAt: ts(r.updatedAt) ?? created,
    });
  }
  return dedupe(out, 'notes', report);
}

export function sanitizeReminders(raw: unknown, report?: DropReport): Reminder[] {
  if (!Array.isArray(raw)) return [];
  const out: Reminder[] = [];
  for (const r of raw) {
    if (!isObj(r)) {
      report?.('reminders', r, 'not an object');
      continue;
    }
    const id = str(r.id, 64);
    const title = str(r.title, 200);
    const at = ts(r.atMs);
    const created = ts(r.createdAt);
    if (!id || !title || at == null || created == null) {
      report?.('reminders', r, 'missing id, title or time');
      continue;
    }
    // Version 1 saved only "scheduled" or "completed"; both are valid statuses today, so old data loads unchanged.
    const status = REMINDER_STATUSES.includes(r.status as never) ? (r.status as Reminder['status']) : 'scheduled';
    out.push({
      id,
      title,
      atMs: at,
      taskId: str(r.taskId, 64),
      status,
      createdAt: created,
      error: str(r.error, 200),
      firedAt: ts(r.firedAt),
      shown: typeof r.shown === 'boolean' ? r.shown : null,
    });
  }
  return dedupe(out, 'reminders', report);
}

/** Newest CHAT_LIMIT messages, oldest first. */
export function sanitizeChat(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatMessage[] = [];
  for (const r of raw) {
    if (!isObj(r)) continue;
    const id = str(r.id, 64);
    const text = str(r.text, 2000);
    const at = ts(r.at);
    if (!id || !text || at == null || (r.role !== 'user' && r.role !== 'alfred')) continue;
    const kind = CHAT_KINDS.includes(r.kind as never) && r.kind !== 'text' ? (r.kind as ChatMessage['kind']) : undefined;
    out.push(kind ? { id, role: r.role, text, at, kind } : { id, role: r.role, text, at });
  }
  return dedupe(out).slice(-CHAT_LIMIT);
}

export function sanitizeSettings(raw: unknown): AlfredSettings {
  const d = DEFAULT_ALFRED_SETTINGS;
  if (!isObj(raw)) return { ...d };
  const bool = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);
  const clamp = (v: unknown, lo: number, hi: number, def: number) => {
    const n = num(v);
    return n == null ? def : Math.min(hi, Math.max(lo, n));
  };
  const lang = typeof raw.voiceLanguage === 'string' && /^[A-Za-z]{2,3}([-_][A-Za-z0-9]{2,8}){0,2}$/.test(raw.voiceLanguage) ? raw.voiceLanguage : null;
  return {
    voiceResponses: bool(raw.voiceResponses, d.voiceResponses),
    autoSpeak: bool(raw.autoSpeak, d.autoSpeak),
    autoSendVoice: bool(raw.autoSendVoice, d.autoSendVoice),
    speechRate: clamp(raw.speechRate, MIN_RATE, MAX_RATE, d.speechRate),
    speechVolume: clamp(raw.speechVolume, 0, 1, d.speechVolume),
    confirmPhoneControls: bool(raw.confirmPhoneControls, d.confirmPhoneControls),
    taskNotifications: bool(raw.taskNotifications, d.taskNotifications),
    voiceLanguage: lang,
    voiceName: typeof raw.voiceName === 'string' && raw.voiceName.length > 0 && raw.voiceName.length <= 120 ? raw.voiceName : null,
  };
}

export function sanitizeCategories(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const c of raw) {
    const s = str(c, 40)?.trim();
    if (s && !out.some(x => x.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  return out.slice(0, MAX_CUSTOM_CATEGORIES);
}

// ---- relationships and whole-state consistency -----------------------------------------------------------

export type DataState = { tasks: Task[]; notes: Note[]; reminders: Reminder[] };

/**
 * Repairs the links between tasks and reminders after loading: a task pointing at a reminder that does not exist (or belongs to
 * another task) loses the pointer; a reminder for a task that no longer exists is cancelled (kept in the history, never deleted).
 * Returns the repaired lists and a plain-words list of what was changed.
 */
export function repairRelations(tasks: Task[], reminders: Reminder[]): { tasks: Task[]; reminders: Reminder[]; fixes: string[] } {
  const fixes: string[] = [];
  const byId = new Map(reminders.map(r => [r.id, r]));
  const taskIds = new Set(tasks.map(t => t.id));
  const link = new Set<string>();
  const fixedTasks = tasks.map(t => {
    if (!t.reminderId) return t;
    const r = byId.get(t.reminderId);
    if (r && r.taskId == null) {
      link.add(r.id);
      return t;
    }
    if (r && r.taskId === t.id) return t;
    fixes.push(`Task "${t.title}" pointed at a reminder that does not belong to it.`);
    return { ...t, reminderId: null };
  });
  const taskOf = new Map(tasks.filter(t => t.reminderId).map(t => [t.reminderId as string, t.id]));
  const fixedReminders = reminders.map(r => {
    if (link.has(r.id)) return { ...r, taskId: taskOf.get(r.id) ?? null };
    if (!r.taskId || taskIds.has(r.taskId)) return r;
    if (r.status === 'cancelled' || r.status === 'completed' || r.status === 'fired') return { ...r, taskId: null };
    fixes.push(`Reminder "${r.title}" belonged to a task that no longer exists, so it was cancelled.`);
    return { ...r, taskId: null, status: 'cancelled' as const };
  });
  return { tasks: fixedTasks, reminders: fixedReminders, fixes };
}

/** What is wrong with a whole state, in plain words. An empty list means it is consistent. A commit is refused when this is not empty. */
export function checkConsistency(s: DataState, now: number): string[] {
  const issues: string[] = [];
  const unique = (name: string, list: { id: string }[]) => {
    if (new Set(list.map(x => x.id)).size !== list.length) issues.push(`Two ${name} share the same id.`);
  };
  unique('tasks', s.tasks);
  unique('notes', s.notes);
  unique('reminders', s.reminders);
  const rem = new Map(s.reminders.map(r => [r.id, r]));
  const taskIds = new Set(s.tasks.map(t => t.id));
  for (const t of s.tasks) {
    if (!t.title.trim()) issues.push('A task has no title.');
    if (!PRIORITIES.includes(t.priority)) issues.push(`Task "${t.title}" has an invalid priority.`);
    if (t.dueDate != null && !isValidDateKey(t.dueDate)) issues.push(`Task "${t.title}" has an invalid date.`);
    if (t.dueTime != null && (!isValidTime(t.dueTime) || t.dueDate == null)) issues.push(`Task "${t.title}" has an invalid time.`);
    if (t.createdAt < MIN_TS || t.createdAt > MAX_TS || t.createdAt > now + 86400000) issues.push(`Task "${t.title}" has an impossible creation time.`);
    if (t.done !== (t.doneAt != null)) issues.push(`Task "${t.title}" has an inconsistent completion state.`);
    if (t.reminderId) {
      const r = rem.get(t.reminderId);
      if (!r) issues.push(`Task "${t.title}" points at a reminder that does not exist.`);
      else if (r.taskId !== t.id) issues.push(`Task "${t.title}" and its reminder do not point at each other.`);
    }
  }
  for (const n of s.notes) {
    if (!n.title.trim()) issues.push('A note has no title.');
    if (n.createdAt < MIN_TS || n.updatedAt < n.createdAt) issues.push(`Note "${n.title}" has impossible times.`);
  }
  for (const r of s.reminders) {
    if (!REMINDER_STATUSES.includes(r.status)) issues.push(`Reminder "${r.title}" has an invalid status.`);
    if (r.atMs < MIN_TS || r.atMs > MAX_TS) issues.push(`Reminder "${r.title}" has an impossible time.`);
    if (r.taskId && !taskIds.has(r.taskId)) issues.push(`Reminder "${r.title}" belongs to a task that does not exist.`);
  }
  return issues;
}

/** Whether a reminder may change status (used to reject impossible changes before they are saved). */
export const reminderChangeAllowed = canTransition;
