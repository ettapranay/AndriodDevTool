import type { BatteryInfo } from '../../native/batteryInfo';
import type { StaticDeviceInfo } from '../../native/deviceInfo';
import type { GnssServiceStatus } from '../../native/gnss';
import type { TorchResult, TorchState } from '../../native/hardwareTest';
import type { MemoryInfo } from '../../native/memoryInfo';
import type { BluetoothStatus } from '../../native/bluetoothInfo';
import type { NfcStatus } from '../../native/nfcInfo';
import type { StorageInfo } from '../../native/storageInfo';
import type { CpuSample, CpuStatic } from '../../native/cpuInfo';
import type { NetworkInfo } from '../../native/networkInfo';
import type { UsbStatus } from '../../native/usbInfo';
import { addDays, dateKey, describeDate, describeWhen, extractWhen, formatTime, isValidTime, toMs } from './dateTime';
import type { AlfredService } from './service';
import { Intent, matchIntent, NavTarget, parseTaskDraft, TaskDraft } from './intents';
import { findNotes, searchNotes, sortNotes } from './notesManager';
import { isActive, reminderState, sortReminders } from './reminderManager';
import * as R from './responses';
import { isNo, isYes, keywords, matchScore, normalize, parseText, Parsed } from './text';
import { findTasks, isOverdue, nextTask, queryTasks, sortTasks, TaskQuery, tidyTitle } from './taskManager';
import { AlfredSettings, DEFAULT_CATEGORIES, makeId, Note, Priority, Reminder, Task } from './types';

/**
 * Alfred's command executor. It takes already-parsed sentences (see intents.ts), reads real data through `AlfredDeps` and answers.
 * It holds only the short-lived follow-up state of the current conversation ("When would you like to be reminded?").
 * Everything it can do is listed here; anything else is answered with an honest "I don't understand that".
 */

export type ReminderOutcome = 'scheduled' | 'past' | 'noPermission' | 'failed' | 'unavailable';

export type AlfredDeps = {
  now: () => number;
  settings: () => AlfredSettings;
  categories: () => string[];
  formatBytes: (bytes: number) => string;
  torch: { state: () => Promise<TorchState | null>; set: (on: boolean) => Promise<TorchResult | null> };
  battery: () => Promise<BatteryInfo | null>;
  device: () => Promise<StaticDeviceInfo | null>;
  memory: () => Promise<MemoryInfo | null>;
  storage: () => Promise<StorageInfo | null>;
  bluetooth: () => Promise<BluetoothStatus | null>;
  nfc: () => Promise<NfcStatus | null>;
  gps: () => Promise<GnssServiceStatus | null>;
  navigate: (t: NavTarget) => 'ok' | 'unavailable';
  /** Optional readings for voice questions. A missing reader means "I could not read that". */
  cpu?: () => Promise<{ info: CpuStatic; sample: CpuSample | null } | null>;
  sensors?: () => Promise<number | null>;
  network?: () => Promise<NetworkInfo | null>;
  usb?: () => Promise<UsbStatus | null>;
  /** Opens a system settings screen (Android does not let apps switch radios). Resolves false if it could not open. */
  openSystemSettings?: (what: string) => Promise<boolean>;
  /** Spoken-answer controls. */
  voice?: { muted: () => boolean; setMuted: (m: boolean) => void; rate: () => number; setRate: (r: number) => void };
  /** Local aliases, favourite commands and command history. */
  commands?: {
    aliases: () => { phrase: string; target: string }[];
    addAlias: (phrase: string, target: string) => boolean;
    removeAlias: (phrase: string) => boolean;
    favourites: () => string[];
    addFavourite: (text: string) => boolean;
    removeFavourite: (index: number) => boolean;
    history: () => { text: string; at: number }[];
    record: (text: string) => void;
  };
  /** Read access to the saved data. Every change goes through `repo`, which validates it and commits it atomically. */
  data: {
    tasks: () => Task[];
    notes: () => Note[];
    reminders: () => Reminder[];
    clearChat: () => void;
  };
  repo: AlfredService;
  stopSpeaking: () => void;
};

export type AlfredReply = {
  text: string;
  /** Internal: the user's answer was not usable, so the same question stays open. */
  retry?: boolean;
  /** Tappable follow-ups (short phrases the engine understands). */
  suggestions?: string[];
  /** How the answer should be drawn: a question that needs yes/no confirmation, a failed action, or a normal answer. */
  kind?: 'confirm' | 'error';
  /** Set when the answer is about notifications being blocked, so the UI can offer the Android settings shortcut. */
  needsNotificationSettings?: boolean;
};

type Pending = { expiresAt: number; answer: (p: Parsed, raw: string) => Promise<AlfredReply | null> };
const PENDING_MS = 3 * 60 * 1000;
const YES_NO = ['Yes', 'No'];

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export function createAlfred(deps: AlfredDeps) {
  let pending: Pending | null = null;
  let lastNoteId: string | null = null;
  // ---- short-lived conversation context (no generative AI: a few remembered facts, forgotten after a few minutes) ----------
  type Topic = { kind: 'torch' } | { kind: 'info' } | { kind: 'task'; id: string; title: string };
  let topic: (Topic & { at: number }) | null = null;
  let lastReply = '';
  let lastCommand: string | null = null;
  /** Operation ids: the same task spoken twice within a few seconds (a repeated voice event) is saved once. */
  const opIds = new Map<string, { id: string; at: number }>();
  const OP_WINDOW_MS = 15000;
  const setTopic = (t: Topic) => {
    topic = { ...t, at: deps.now() };
  };

  const say = (text: string, extra: Omit<AlfredReply, 'text'> = {}): AlfredReply => ({ text, ...extra });
  /** A reply that keeps the current question open (used when an answer could not be understood). */
  const again = (text: string, suggestions?: string[]): AlfredReply => say(text, { suggestions, retry: true });
  const ask = (text: string, answer: Pending['answer'], suggestions?: string[]): AlfredReply => {
    pending = { expiresAt: deps.now() + PENDING_MS, answer };
    return say(text, { suggestions });
  };
  const confirm = (text: string, action: () => Promise<AlfredReply>): AlfredReply => ({
    ...confirmReply(text, action),
    kind: 'confirm',
  });
  const confirmReply = (text: string, action: () => Promise<AlfredReply>): AlfredReply =>
    ask(
      text,
      async p => {
        const t = p.tokens.join(' ');
        if (isYes(t)) return action();
        if (isNo(t)) return say('Okay, I have left everything as it was.');
        return null;
      },
      YES_NO,
    );

  /** Offers a numbered list; the user answers with a number, a word from the title, "first"/"last", or "all". */
  function choose<T extends { id: string }>(prompt: string, items: T[], label: (x: T) => string, onPick: (picked: T[]) => Promise<AlfredReply>, allowAll = false): AlfredReply {
    const lines = items.slice(0, 8).map((x, i) => `${i + 1}. ${label(x)}`);
    return ask(
      `${prompt}\n${lines.join('\n')}\nSay the number${allowAll ? ', or "all"' : ''}.`,
      async p => {
        const t = p.tokens.join(' ');
        if (isNo(t)) return say(R.CANCELLED);
        if (allowAll && /^(?:all|all of them|both|everything|every one)$/.test(t)) return onPick(items);
        const n = /^(?:number\s+)?(\d{1,2})$/.exec(t);
        if (n) {
          const it = items[Number(n[1]) - 1];
          return it ? onPick([it]) : again(`Please choose a number from 1 to ${Math.min(items.length, 8)}.`);
        }
        if (/^last$/.test(t)) return onPick([items[items.length - 1]]);
        const ord = ['first', 'second', 'third', 'fourth', 'fifth'].indexOf(t.split(' ')[0]);
        if (ord >= 0 && items[ord]) return onPick([items[ord]]);
        const q = keywords(t);
        if (q.length) {
          const hits = items.filter(x => matchScore(q, label(x)) >= 0.6);
          if (hits.length === 1) return onPick(hits);
        }
        return null;
      },
    );
  }

  // ---- reminders -----------------------------------------------------------------------------------------
  const outcomeText = (o: ReminderOutcome): string => {
    switch (o) {
      case 'scheduled': return ' I will remind you then.';
      case 'noPermission': return ` ${R.NOTIFICATION_DENIED}`;
      case 'past': return ' That time has already passed, so no notification was scheduled.';
      case 'unavailable': return ' This build cannot schedule notifications, so it is saved without one.';
      default: return ' It is saved, but setting the reminder failed. I will try again the next time you open Alfred.';
    }
  };

  // ---- tasks ---------------------------------------------------------------------------------------------
  const categoryFor = (name: string | null): string | null => {
    if (!name) return null;
    const n = normalize(name);
    return deps.categories().find(c => normalize(c) === n) ?? null;
  };

  async function finishTask(d: TaskDraft & { title: string }): Promise<AlfredReply> {
    const now = deps.now();
    const key = `${normalize(d.title)}|${d.date ?? ''}|${d.time ?? ''}`;
    for (const [k, v] of opIds) if (now - v.at > OP_WINDOW_MS) opIds.delete(k);
    const prior = opIds.get(key);
    const opId = prior?.id ?? makeId('task', now);
    if (!prior) opIds.set(key, { id: opId, at: now });
    const res = await deps.repo.createTask({ title: d.title, category: d.category ?? 'Other', priority: d.priority ?? 'medium', dueDate: d.date, timeText: d.time ?? '' }, { id: opId });
    if (!res.ok) return say(`I could not save that task. ${res.error}`);
    const task = res.task;
    setTopic({ kind: 'task', id: task.id, title: task.title });
    if (res.duplicate) return say(`I already added "${task.title}" a moment ago, so I did not add it again.`);
    let tail = '';
    let notify = false;
    if (res.outcome) {
      tail = outcomeText(res.outcome);
      notify = res.outcome === 'noPermission';
    } else if (task.dueDate && task.dueTime && !deps.settings().taskNotifications) tail = ' Task notifications are switched off in my settings, so there is no reminder.';
    else if (task.dueDate && !task.dueTime) tail = ' It has no time, so there is no reminder.';
    const when = task.dueDate ? ` for ${describeWhen(task.dueDate, task.dueTime, now)}` : '';
    const extra = d.assumptions.length ? ` ${d.assumptions.join(' ')}` : '';
    return say(`Done. I've added "${task.title}"${when}. ${R.priorityLabel(task.priority)} priority, ${task.category}.${extra}${tail}`, {
      suggestions: ['Show my tasks'],
      needsNotificationSettings: notify,
    });
  }

  async function advanceTaskDraft(d: TaskDraft, opts: { askedWhen?: boolean } = {}): Promise<AlfredReply> {
    const now = deps.now();
    if (!d.title) {
      return ask('Sure. What task would you like me to add?', async p => {
        if (isNo(p.tokens.join(' '))) return say(R.CANCELLED);
        const redo = parseTaskDraft({ tokens: p.display, snapped: p.snapped }, now, deps.categories());
        return advanceTaskDraft({ ...d, title: redo.title || tidyTitle(p.display.join(' ')), date: d.date ?? redo.date, time: d.time ?? redo.time, priority: d.priority ?? redo.priority, category: d.category ?? redo.category, needsMeridiem: redo.needsMeridiem, assumptions: [...d.assumptions, ...redo.assumptions], hadWhen: d.hadWhen || redo.hadWhen });
      });
    }
    if (d.needsMeridiem) {
      const { hour, minute } = d.needsMeridiem;
      const mm = minute ? `:${String(minute).padStart(2, '0')}` : '';
      return ask(`Do you mean ${hour}${mm} AM or ${hour}${mm} PM?`, async p => {
        const t = p.tokens.join(' ');
        const pm = /\b(?:pm|evening|night|afternoon)\b/.test(t) ? true : /\b(?:am|morning)\b/.test(t) ? false : null;
        if (isNo(t)) return say(R.CANCELLED);
        if (pm == null) return again('Please say AM or PM.', ['AM', 'PM']);
        const h24 = pm ? (hour % 12) + 12 : hour % 12;
        const time = `${String(h24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
        const date = d.date ?? (toMs(dateKey(now), time) > now ? dateKey(now) : addDays(dateKey(now), 1));
        return advanceTaskDraft({ ...d, needsMeridiem: null, time, date, assumptions: d.date ? d.assumptions : [...d.assumptions, date === dateKey(now) ? 'No day was given, so I used today.' : `${formatTime(time)} has already passed today, so I used tomorrow.`] }, opts);
      }, ['AM', 'PM']);
    }
    if (d.date && d.time && toMs(d.date, d.time) <= now) {
      return ask(`${cap(describeWhen(d.date, d.time, now))} has already passed. Please give me a later time, or say "no reminder".`, async p => reWhen(d, p, now));
    }
    if (!d.date && !d.time && !opts.askedWhen) {
      return ask('When would you like to be reminded? For example "tomorrow at 9 AM", or say "no reminder".', async p => reWhen(d, p, now), ['No reminder', 'Tomorrow at 9 AM']);
    }
    return finishTask({ ...d, title: d.title });
  }

  async function reWhen(d: TaskDraft, p: Parsed, now: number): Promise<AlfredReply | null> {
    const t = p.tokens.join(' ');
    if (/^(?:no|nope|none|no reminder|no time|skip|anytime|any time|no date|dont remind me|not now|later)$/.test(t)) return advanceTaskDraft(d, { askedWhen: true });
    if (isNo(t) && /^cancel|stop|abort|never/.test(t)) return say(R.CANCELLED);
    const w = extractWhen(p.snapped, now);
    if (!w.found) {
      if (matchIntent(p, now).id !== 'unknown') return null; // a different, real command: leave the question
      return again('I could not read that as a date or time. Try "tomorrow at 9 AM" or "today at 6 PM", or say "no reminder".', ['No reminder']);
    }
    return advanceTaskDraft({ ...d, date: w.date ?? d.date, time: w.time ?? d.time, needsMeridiem: w.needsMeridiem, assumptions: [...d.assumptions, ...w.assumptions], hadWhen: true }, { askedWhen: true });
  }

  const draftOf = (slot: { tokens: string[]; snapped: string[] }) => parseTaskDraft(slot, deps.now(), deps.categories());

  async function taskList(args: Record<string, unknown>): Promise<AlfredReply> {
    const now = deps.now();
    const tasks = deps.data.tasks();
    const status = args.status as TaskQuery['status'];
    const scope = args.scope as TaskQuery['when'];
    const date = (args.date as string | null) ?? undefined;
    const mode = args.mode as 'list' | 'count' | 'next';
    if (mode === 'next') {
      const t = nextTask(tasks, now);
      if (t) return say(`Your next task is "${t.title}", ${describeWhen(t.dueDate, t.dueTime, now)}.`);
      const undated = tasks.filter(x => !x.done && !x.dueDate);
      const od = tasks.filter(x => isOverdue(x, now));
      if (od.length) return say(`Nothing is scheduled ahead, but ${R.plural(od.length, 'task is', 'tasks are')} overdue. Most overdue: "${sortTasks(od)[0].title}".`);
      if (undated.length) return say(`Nothing is scheduled ahead. You have ${R.plural(undated.length, 'task')} without a date, starting with "${sortTasks(undated)[0].title}".`);
      return say('You have no upcoming tasks. Would you like to add one?', { suggestions: ['Add a task'] });
    }
    const list = queryTasks(tasks, { when: scope, date, status }, now);
    const label = scope === 'today' ? 'today' : scope === 'tomorrow' ? 'tomorrow' : scope === 'date' && date ? describeDate(date, now) : null;
    if (mode === 'count') {
      const pend = list.filter(t => !t.done).length;
      const done = list.length - pend;
      return say(status === 'completed' ? `You have ${R.plural(done, 'completed task')}${label ? ` ${label}` : ''}.` : `You have ${R.plural(pend, 'pending task')}${label ? ` ${label}` : ''}${status === 'all' ? ` and ${done} completed` : ''}.`);
    }
    if (!list.length) {
      if (scope === 'today' && status !== 'completed') return say('Your schedule is clear today. Would you like to add a task?', { suggestions: ['Add a task'] });
      const what = status === 'all' ? 'tasks' : `${status} tasks`;
      return say(`You have no ${what}${label ? ` for ${label}` : ''}.`, { suggestions: ['Add a task'] });
    }
    const shown = list.slice(0, 8);
    const head = `${cap(label ?? 'your')} ${label ? 'tasks' : 'tasks'}: ${R.plural(list.length, 'task')}.`;
    const more = list.length > shown.length ? `\n...and ${list.length - shown.length} more. Say "open my tasks" to see them all.` : '';
    return say(`${head}\n${shown.map((t, i) => R.taskLine(t, now, i + 1)).join('\n')}${more}`, { suggestions: ['Open my tasks'] });
  }

  async function completeTasks(ids: string[]): Promise<AlfredReply> {
    const hit = deps.data.tasks().filter(t => ids.includes(t.id) && !t.done);
    const n = await deps.repo.completeTasks(ids);
    if (!n) return say('I could not mark that as completed. Nothing was changed.');
    if (n === 1 && hit[0]) setTopic({ kind: 'task', id: hit[0].id, title: hit[0].title });
    return say(n === 1 ? `Marked "${hit[0].title}" as completed. Well done.` : `Marked ${n} tasks as completed. Well done.`);
  }

  /** Writes changes to a task and keeps its reminder in step with the new date and time (all or nothing). */
  async function updateTask(id: string, patch: Partial<Pick<Task, 'title' | 'category' | 'priority' | 'dueDate' | 'dueTime'>>): Promise<{ task: Task; tail: string; notify: boolean }> {
    const res = await deps.repo.patchTask(id, patch);
    if (!res.ok) throw new Error(res.error);
    return { task: res.task, tail: res.outcome ? outcomeText(res.outcome) : '', notify: res.outcome === 'noPermission' };
  }

  async function editTask(task: Task, a: Record<string, unknown>): Promise<AlfredReply> {
    setTopic({ kind: 'task', id: task.id, title: task.title });
    const now = deps.now();
    const newSnapped = a.newSnapped as string[];
    const newTokens = a.newTokens as string[];
    const what = (a.what as string | null) ?? null;
    const verb = (a.verb as string | null) ?? null;
    const phrase = newSnapped.join(' ');

    const prio = /^(high|medium|low)(?: priority)?$/.exec(phrase) ?? (what === 'priority' ? /^(high|medium|low|normal)$/.exec(phrase) : null);
    if (prio && (what === null || what === 'priority')) {
      const p: Priority = prio[1] === 'normal' ? 'medium' : (prio[1] as Priority);
      const r = await updateTask(task.id, { priority: p });
      return say(`Done. "${r.task.title}" is now ${R.priorityLabel(p)} priority.`);
    }
    if (what === 'priority') return say('A priority can be high, medium or low. Which would you like?', { suggestions: ['High', 'Medium', 'Low'] });

    if (what === 'category') {
      const c = categoryFor(newTokens.join(' ').replace(/ category$/, ''));
      if (!c) return say(`I don't have that category. Your categories are: ${deps.categories().join(', ')}.`);
      const r = await updateTask(task.id, { category: c });
      return say(`Done. "${r.task.title}" is now in ${c}.`);
    }
    if (what === 'title' || what === 'name' || verb === 'rename' || verb === 'retitle') {
      const title = tidyTitle(newTokens.join(' '));
      if (!title) return say('What should the new title be?');
      const r = await updateTask(task.id, { title });
      return say(`Done. I renamed that task to "${r.task.title}".${r.tail}`, { needsNotificationSettings: r.notify });
    }

    const w = extractWhen(newSnapped, now);
    if (w.needsMeridiem) {
      const { hour, minute } = w.needsMeridiem;
      return ask(`Do you mean ${hour}${minute ? `:${String(minute).padStart(2, '0')}` : ''} AM or PM?`, async p => {
        const t = p.tokens.join(' ');
        const pm = /\b(?:pm|evening|night|afternoon)\b/.test(t) ? true : /\b(?:am|morning)\b/.test(t) ? false : null;
        if (pm == null) return again('Please say AM or PM.', ['AM', 'PM']);
        const time = `${String(pm ? (hour % 12) + 12 : hour % 12).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
        return applyReschedule(task, w.dateExplicit ? w.date! : task.dueDate ?? (toMs(dateKey(now), time) > now ? dateKey(now) : addDays(dateKey(now), 1)), time);
      }, ['AM', 'PM']);
    }
    if (!w.found || (!w.date && !w.time)) {
      return say('What would you like to change: the time, the date, the priority, the category or the title?');
    }
    // Only a time ("to 6 PM") keeps the task's own day; a named day replaces it and keeps the time.
    const date = w.dateExplicit ? w.date! : task.dueDate ?? w.date ?? dateKey(now);
    const time = w.time ?? task.dueTime;
    return applyReschedule(task, date, time);
  }

  async function applyReschedule(task: Task, date: string, time: string | null): Promise<AlfredReply> {
    const now = deps.now();
    if (time && toMs(date, time) <= now) return say(`${cap(describeWhen(date, time, now))} has already passed. Please choose a later time.`);
    const r = await updateTask(task.id, { dueDate: date, dueTime: time });
    return say(`Done. "${r.task.title}" is now set for ${describeWhen(r.task.dueDate, r.task.dueTime, now)}.${r.tail}`, { needsNotificationSettings: r.notify });
  }

  // ---- deleting (always confirmed) -----------------------------------------------------------------------
  async function removeTasks(ids: string[]): Promise<AlfredReply> {
    const n = await deps.repo.deleteTasks(ids);
    if (!n) return say('I could not delete that. Nothing was changed.');
    return say(ids.length === 1 ? 'Done. I deleted that task.' : `Done. I deleted ${n} tasks.`);
  }
  async function removeNotes(ids: string[]): Promise<AlfredReply> {
    const ok = await deps.repo.deleteNotes(ids);
    if (!ok) return say('I could not delete that. Nothing was changed.');
    return say(ids.length === 1 ? 'Done. I deleted that note.' : `Done. I deleted ${ids.length} notes.`);
  }
  /** "Cancel the reminder": the alarm is removed and the reminder stays in the history as cancelled. */
  async function removeReminders(ids: string[]): Promise<AlfredReply> {
    const n = await deps.repo.cancelReminders(ids);
    if (!n) return say('I could not cancel that. Nothing was changed.');
    return say(ids.length === 1 ? 'Done. I cancelled that reminder.' : `Done. I cancelled ${n} reminders.`);
  }

  type Thing = { id: string; kind: 'task' | 'note' | 'reminder'; label: string };
  async function deleteThing(items: Thing[]): Promise<AlfredReply> {
    const one = (t: Thing) => `${t.kind} "${t.label}"`;
    const go = async (picked: Thing[]): Promise<AlfredReply> => {
      const text = picked.length === 1 ? `Delete ${one(picked[0])}? This cannot be undone.` : `Delete ${picked.length} items? This cannot be undone.`;
      return confirm(text, async () => {
        const t = await removeTasks(picked.filter(x => x.kind === 'task').map(x => x.id));
        const n = await removeNotes(picked.filter(x => x.kind === 'note').map(x => x.id));
        const r = await deps.repo.deleteReminders(picked.filter(x => x.kind === 'reminder').map(x => x.id));
        return say(picked.length === 1 ? `Done. I deleted that ${picked[0].kind}.` : `Done. I deleted ${picked.length} items.${t.text && n.text && r ? '' : ''}`);
      });
    };
    if (items.length === 1) return go(items);
    return choose('I found more than one match. Which would you like to delete?', items, x => `${cap(x.kind)}: ${x.label}`, picked => go(picked));
  }

  // ---- notes ---------------------------------------------------------------------------------------------
  async function saveNote(content: string, title: string | null): Promise<AlfredReply> {
    const res = await deps.repo.createNote({ title: title ?? '', content, category: null });
    if (!res.ok) return say(`I could not save that note. ${res.error}`);
    const n = res.note;
    lastNoteId = n.id;
    return say(`Saved. I created the note "${n.title}".`, { suggestions: ['Show my notes'] });
  }

  function noteChoice(prompt: string, found: Note[], onPick: (n: Note) => Promise<AlfredReply>): Promise<AlfredReply> | AlfredReply {
    if (found.length === 1) return onPick(found[0]);
    return choose(prompt, found, n => n.title, picked => onPick(picked[0]));
  }

  // ---- phone and device ----------------------------------------------------------------------------------
  async function torch(mode: string): Promise<AlfredReply> {
    setTopic({ kind: 'torch' });
    const st = await deps.torch.state();
    if (st && !st.supported) return say('Your phone does not support flashlight control.');
    if (mode === 'ask') {
      return ask('Would you like the flashlight on or off?', async p => {
        const t = p.tokens.join(' ');
        if (/^(?:on|turn on|switch on)$/.test(t)) return torch('on');
        if (/^(?:off|turn off|switch off)$/.test(t)) return torch('off');
        if (isNo(t)) return say(R.CANCELLED);
        return null;
      }, ['On', 'Off']);
    }
    if (!st) return say('I could not read the flashlight right now. Android did not answer.');
    if (mode === 'status') {
      if (st.state === 'on') return say('Yes, the flashlight is on.');
      if (st.state === 'off') return say('No, the flashlight is off.');
      if (st.state === 'unavailable') return say('The flashlight is in use by another app right now, so I cannot read or change it.');
      return say('Android did not report the flashlight state.');
    }
    const want = mode === 'toggle' ? st.state !== 'on' : mode === 'on';
    if (st.state === 'unavailable') return say('The flashlight is in use by another app (for example the camera), so I cannot change it right now.');
    if (st.state === (want ? 'on' : 'off')) return say(`The flashlight is already ${want ? 'on' : 'off'}.`);
    const doSwitch = async (): Promise<AlfredReply> => {
      const r = await deps.torch.set(want);
      if (!r) return say('I could not reach the flashlight. This build has no flashlight control.');
      if (!r.ok) return say(r.message ? `I could not switch the flashlight ${want ? 'on' : 'off'}: ${r.message}` : `I could not switch the flashlight ${want ? 'on' : 'off'}.`);
      const after = r.systemConfirmed ? { state: want ? 'on' : 'off' } : await deps.torch.state();
      if (after && after.state === (want ? 'on' : 'off')) return say(`Certainly. The flashlight is now ${want ? 'on' : 'off'}.`);
      return say(`I asked Android to turn the flashlight ${want ? 'on' : 'off'}, but it did not confirm the change.`);
    };
    if (deps.settings().confirmPhoneControls) return confirm(`Turn the flashlight ${want ? 'on' : 'off'}?`, doSwitch);
    return doSwitch();
  }

  async function battery(kind: string): Promise<AlfredReply> {
    const b = await deps.battery();
    if (!b) return say('I could not read the battery right now. Android did not answer.');
    if (kind === 'level') return say(b.percent == null ? 'Android does not report the battery level on this phone.' : `Your battery is currently at ${Math.round(b.percent)}%.`);
    if (kind === 'temperature') return say(b.temperatureC == null ? 'Android does not report the battery temperature on this phone.' : `Your battery temperature is ${b.temperatureC.toFixed(1)} °C.`);
    const src = b.chargingSources.length ? ` (${b.chargingSources.map(s => ({ ac: 'wall charger', usb: 'USB', wireless: 'wireless', dock: 'dock' }[s])).join(', ')})` : '';
    switch (b.status) {
      case 'charging': return say(`Yes, your phone is charging${src}${b.percent != null ? ` and is at ${Math.round(b.percent)}%` : ''}.`);
      case 'full': return say('Your battery is full.');
      case 'discharging': return say(`No, your phone is not charging${b.percent != null ? `; the battery is at ${Math.round(b.percent)}%` : ''}.`);
      case 'notCharging': return say(`Your phone is plugged in but not charging right now${src}.`);
      default: return say('Android did not report the charging state.');
    }
  }

  async function device(kind: string): Promise<AlfredReply> {
    switch (kind) {
      case 'model': {
        const d = await deps.device();
        return say(d ? `You are using a ${d.manufacturer} ${d.model}, running Android ${d.androidVersion} (API ${d.apiLevel}).` : 'I could not read the phone details right now.');
      }
      case 'ram': {
        const m = await deps.memory();
        return say(m ? `Your phone has ${deps.formatBytes(m.totalRamBytes)} of RAM, with ${deps.formatBytes(m.availableRamBytes)} available right now.` : 'I could not read the memory right now.');
      }
      case 'storage': {
        const s = await deps.storage();
        const pair = s?.statsManager ?? s?.data ?? null;
        return say(pair ? `You have ${deps.formatBytes(pair.availableBytes)} free out of ${deps.formatBytes(pair.totalBytes)} of internal storage.` : 'I could not read the storage right now.');
      }
      case 'bluetooth': {
        const b = await deps.bluetooth();
        if (!b) return say('I could not read the Bluetooth state right now.');
        if (!b.adapterPresent) return say('This phone has no Bluetooth adapter.');
        const text: Record<string, string> = { on: 'Yes, Bluetooth is on.', off: 'No, Bluetooth is off.', turningOn: 'Bluetooth is turning on.', turningOff: 'Bluetooth is turning off.' };
        return say(text[b.state] ?? 'Android did not report the Bluetooth state.');
      }
      case 'nfc': {
        const n = await deps.nfc();
        if (!n) return say('I could not read the NFC state right now.');
        if (!n.featureNfc || !n.adapterPresent) return say('No, this phone does not support NFC.');
        if (n.enabled == null) return say('Yes, this phone supports NFC, but Android did not report whether it is on.');
        return say(`Yes, this phone supports NFC, and it is currently ${n.enabled ? 'on' : 'off'}.`);
      }
      default: {
        const g = await deps.gps();
        if (!g) return say('I could not read the location state right now.');
        if (!g.gpsHardware && !g.gpsProviderPresent) return say('This phone does not report GPS hardware.');
        const loc = g.locationEnabled == null ? 'Android did not report the location switch' : g.locationEnabled ? 'Location services are on' : 'Location services are off';
        const gps = g.gpsProviderEnabled == null ? '' : g.gpsProviderEnabled ? ', and the GPS provider is enabled' : ', and the GPS provider is disabled';
        return say(`${loc}${gps}.`);
      }
    }
  }

  function navigate(a: Record<string, unknown>): AlfredReply {
    const t = a.target as NavTarget | null;
    if (!t) return say(`I could not find a screen called "${a.phrase ?? ''}". Try the Dashboard, Hardware, Sensors, Tools, Settings, or an analyzer such as GPS or Bluetooth.`);
    return deps.navigate(t) === 'ok' ? say(`Certainly. Opening ${t.label}.`) : say(`I could not open ${t.label} because that screen is not available right now.`);
  }

  // ---- reminders (stand-alone) ---------------------------------------------------------------------------
  async function reminderOnly(d: TaskDraft): Promise<AlfredReply> {
    const now = deps.now();
    if (!d.title) {
      return ask('What should I remind you about?', async p => {
        if (isNo(p.tokens.join(' '))) return say(R.CANCELLED);
        const redo = draftOf({ tokens: p.display, snapped: p.snapped });
        return reminderOnly({ ...d, title: redo.title || tidyTitle(p.display.join(' ')), date: d.date ?? redo.date, time: d.time ?? redo.time, needsMeridiem: redo.needsMeridiem, assumptions: [...d.assumptions, ...redo.assumptions] });
      });
    }
    if (d.needsMeridiem) {
      const { hour, minute } = d.needsMeridiem;
      return ask(`Do you mean ${hour}${minute ? `:${String(minute).padStart(2, '0')}` : ''} AM or PM?`, async p => {
        const t = p.tokens.join(' ');
        const pm = /\b(?:pm|evening|night|afternoon)\b/.test(t) ? true : /\b(?:am|morning)\b/.test(t) ? false : null;
        if (pm == null) return again('Please say AM or PM.', ['AM', 'PM']);
        const time = `${String(pm ? (hour % 12) + 12 : hour % 12).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
        return reminderOnly({ ...d, needsMeridiem: null, time, date: d.date ?? (toMs(dateKey(now), time) > now ? dateKey(now) : addDays(dateKey(now), 1)) });
      }, ['AM', 'PM']);
    }
    if (!d.date || !d.time) {
      return ask('When should I remind you? I need a time, for example "tomorrow at 9 AM".', async p => {
        const w = extractWhen(p.snapped, now);
        if (isNo(p.tokens.join(' '))) return say(R.CANCELLED);
        if (!w.found) return matchIntent(p, now).id !== 'unknown' ? null : again('I could not read that as a date or time. Try "today at 6 PM".');
        return reminderOnly({ ...d, date: w.date ?? d.date, time: w.time ?? d.time, needsMeridiem: w.needsMeridiem, assumptions: [...d.assumptions, ...w.assumptions] });
      });
    }
    const at = toMs(d.date, d.time);
    if (at <= now) {
      return ask(`${cap(describeWhen(d.date, d.time, now))} has already passed. Please give me a later time.`, async p => {
        const w = extractWhen(p.snapped, now);
        if (!w.found) return matchIntent(p, now).id !== 'unknown' ? null : again('I could not read that as a date or time.');
        return reminderOnly({ ...d, date: w.date ?? d.date, time: w.time ?? d.time, needsMeridiem: w.needsMeridiem, assumptions: [] });
      });
    }
    const title = tidyTitle(d.title);
    const made = await deps.repo.createReminder({ title, atMs: at });
    if (!made.ok) return say(`I could not set that reminder. ${made.error}`);
    const outcome = made.outcome;
    return say(`Done. I'll remind you to ${title.charAt(0).toLowerCase()}${title.slice(1)} ${describeWhen(d.date, d.time, now)}.${d.assumptions.length ? ` ${d.assumptions.join(' ')}` : ''}${outcomeText(outcome)}`, {
      needsNotificationSettings: outcome === 'noPermission',
    });
  }

  // ---- spoken-answer controls, system questions, aliases ------------------------------------------------------
  const clampRate = (r: number) => Math.min(2, Math.max(0.5, Math.round(r * 4) / 4));

  async function system(kind: string): Promise<AlfredReply> {
    switch (kind) {
      case 'cpu': {
        const c = deps.cpu ? await deps.cpu() : null;
        if (!c) return say('I could not read the processor right now.');
        const n = c.info.cores.length;
        const max = Math.max(0, ...c.info.cores.map(x => x.maxKhz ?? 0));
        const th = c.sample?.thermalStatus;
        return say(`Your phone has ${n} CPU cores${max ? `, and the fastest can reach ${(max / 1e6).toFixed(2)} gigahertz` : ''}.${th ? ` Android reports the thermal status as ${th === 'none' ? 'normal' : th}.` : ''}`);
      }
      case 'sensors': {
        const n = deps.sensors ? await deps.sensors() : null;
        return say(n == null ? 'I could not read the sensor list right now.' : `Your phone reports ${n} sensors.`);
      }
      case 'network': {
        const n = deps.network ? await deps.network() : null;
        if (!n) return say('I could not read the network state right now.');
        if (n.airplaneMode) return say('Airplane mode is on, so there is no network connection.');
        if (!n.connected) return say(`You are not connected to a network${n.wifiEnabled ? '' : ', and Wi-Fi is off'}.`);
        const names: Record<string, string> = { wifi: 'Wi-Fi', cellular: 'mobile data', ethernet: 'Ethernet', bluetooth: 'Bluetooth', vpn: 'a VPN' };
        const via = n.transports.map(x => names[x] ?? x).join(' and ') || 'a network';
        const net = n.hasInternet === false ? ', but Android says it has no internet access' : n.captivePortal ? ', but it needs a sign-in page first' : '';
        const sig = n.onWifi && n.wifi?.rssiDbm != null ? ` The Wi-Fi signal is ${n.wifi.rssiDbm} dBm.` : '';
        return say(`You are connected over ${via}${net}.${sig}`);
      }
      default: {
        const u = deps.usb ? await deps.usb() : null;
        if (!u) return say('I could not read the USB state right now.');
        const src: Record<string, string> = { usb: 'a USB source', ac: 'a wall charger', wireless: 'a wireless charger', dock: 'a dock' };
        const plug = u.plugged === 'none' ? 'Your phone is not plugged into anything.' : src[u.plugged] ? `Your phone is plugged into ${src[u.plugged]}.` : 'Android did not report what the phone is plugged into.';
        const otg = !u.featureHost ? ' This phone does not report USB host (OTG) support.' : u.deviceCount == null ? ' I could not read attached USB devices.' : ` ${u.deviceCount} USB ${u.deviceCount === 1 ? 'device is' : 'devices are'} attached through OTG.`;
        return say(plug + otg);
      }
    }
  }

  const aliasKey = (s: string) => parseText(s).tokens.join(' ');

  function addAlias(phraseRaw: string, targetRaw: string): AlfredReply {
    const cmds = deps.commands;
    if (!cmds) return say('Custom commands are not available in this build.');
    const phrase = aliasKey(phraseRaw);
    const target = targetRaw.trim();
    const words = phrase.split(' ').filter(Boolean).length;
    if (!phrase || words > 6) return say('Please use a short phrase of one to six words for the shortcut.');
    if (matchIntent(parseText(phrase), deps.now()).id !== 'unknown') return say(`"${phrase}" already means something to me, so I cannot use it as a shortcut. Please choose another phrase.`);
    if (cmds.aliases().some(a => aliasKey(a.phrase) === aliasKey(target))) return say('That target is another shortcut. A shortcut must point to a normal command.');
    if (matchIntent(parseText(target), deps.now()).id === 'unknown') return say(`I do not understand "${target}" as a command, so I did not save the shortcut.`);
    return cmds.addAlias(phrase, target) ? say(`Done. When you say "${phrase}", I will do "${target}".`) : say('I could not save that shortcut. You may have reached the limit.');
  }

  // ---- dispatcher ----------------------------------------------------------------------------------------
  async function run(intentIn: Intent): Promise<AlfredReply> {
    const i = intentIn;
    const a = i.args;
    const now = deps.now();
    switch (i.id) {
      case 'empty': return say('I did not catch anything. What would you like me to do?');
      case 'greeting': return say(R.GREETING, { suggestions: ['What can you do?', 'Show my tasks'] });
      case 'thanks': return say(R.THANKS);
      case 'goodbye': return say(R.GOODBYE);
      case 'howAreYou': return say(R.HOW_ARE_YOU);
      case 'ack': return say(R.ACK);
      case 'about': return say(R.ABOUT);
      case 'help': return say(R.helpText(), { suggestions: ['Turn on the flashlight', "What's my battery level?", 'Add a task'] });
      case 'cancel': return say(R.NOTHING_TO_CANCEL);
      case 'stopSpeaking': deps.stopSpeaking(); return say('Okay, I have stopped talking.');
      case 'dateTime': {
        const d = new Date(now);
        const t = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        return say(`It is ${formatTime(t)} on ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()]}, ${describeDate(dateKey(now), now) === 'today' ? dateKey(now) : ''}.`);
      }
      case 'clearChat':
        return confirm('Clear the whole conversation history? Your tasks, notes and reminders are not affected.', async () => {
          deps.data.clearChat();
          return say('Done. The conversation history is cleared.');
        });

      case 'voice.mute':
        if (!deps.voice) return say('Voice controls are not available in this build.');
        deps.voice.setMuted(true);
        return say('Okay, I will stay quiet and reply in text only. Say "unmute" when you want me to speak again.');
      case 'voice.unmute':
        if (!deps.voice) return say('Voice controls are not available in this build.');
        deps.voice.setMuted(false);
        return say('I can speak again.');
      case 'voice.repeat': return say(lastReply || 'I have not said anything yet.');
      case 'voice.rate': {
        if (!deps.voice) return say('Voice controls are not available in this build.');
        const cur = deps.voice.rate();
        const next = clampRate(cur + (a.dir as number) * 0.25);
        if (next === cur) return say(`I am already speaking as ${(a.dir as number) > 0 ? 'fast' : 'slowly'} as I can.`);
        deps.voice.setRate(next);
        return say(`Okay, I will speak ${(a.dir as number) > 0 ? 'faster' : 'slower'}.`);
      }
      case 'system': setTopic({ kind: 'info' }); return system(a.kind as string);
      case 'diag.full': {
        const ok = deps.navigate({ type: 'tab', tab: 'Dashboard', kind: 'dashboard', id: 'diagnosis', label: 'Full diagnosis' });
        return ok === 'ok' ? say('Opening Full diagnosis. Tap Start there to run all the checks. I cannot run it silently.') : say('I could not open Full diagnosis right now.');
      }
      case 'settings.open': {
        const what = a.what as string;
        const name: Record<string, string> = { bluetooth: 'Bluetooth', wifi: 'Wi-Fi', location: 'Location', nfc: 'NFC' };
        const opened = deps.openSystemSettings ? await deps.openSystemSettings(what) : false;
        return say(opened ? `Android does not let apps switch ${name[what] ?? what} on or off, so I opened its settings. You can change it there.` : `Android does not let apps switch ${name[what] ?? what} on or off. Please open Android Settings and change it there.`);
      }
      case 'alias.add': return addAlias(a.phrase as string, a.target as string);
      case 'alias.list': {
        const l = deps.commands?.aliases() ?? [];
        return say(l.length ? `Your shortcuts:\n${l.map(x => `• "${x.phrase}" → ${x.target}`).join('\n')}` : 'You have no shortcuts yet. Say "When I say start my day do show my tasks for today".');
      }
      case 'alias.remove': return say(deps.commands?.removeAlias(aliasKey(a.phrase as string)) ? 'Done. I removed that shortcut.' : 'I could not find a shortcut with that phrase.');
      case 'fav.add': {
        if (!lastCommand) return say('There is no earlier command to save yet.');
        return say(deps.commands?.addFavourite(lastCommand) ? `Saved "${lastCommand}" as a favourite.` : 'It is already a favourite, or the favourites list is full.');
      }
      case 'fav.list': {
        const l = deps.commands?.favourites() ?? [];
        return say(l.length ? `Your favourite commands:\n${l.map((x, n) => `${n + 1}. ${x}`).join('\n')}\nSay "run favourite 1".` : 'You have no favourite commands yet. After a command, say "save that as a favourite".');
      }
      case 'fav.run': {
        const l = deps.commands?.favourites() ?? [];
        const f = l[(a.n as number) - 1];
        return f ? handle(f) : say(`I do not have a favourite number ${a.n}.`);
      }
      case 'fav.remove': return say(deps.commands?.removeFavourite((a.n as number) - 1) ? 'Done. I removed that favourite.' : `I do not have a favourite number ${a.n}.`);
      case 'history.list': {
        const l = (deps.commands?.history() ?? []).slice(-8).reverse();
        return say(l.length ? `Your recent commands:\n${l.map((x, n) => `${n + 1}. ${x.text}`).join('\n')}` : 'You have not given me any commands yet.');
      }
      case 'torch': return torch(a.mode as string);
      case 'battery': setTopic({ kind: 'info' }); return battery(a.kind as string);
      case 'device': setTopic({ kind: 'info' }); return device(a.kind as string);
      case 'nav': return navigate(a);

      case 'task.addPrompt': return advanceTaskDraft({ title: '', date: null, time: null, priority: null, category: null, needsMeridiem: null, assumptions: [], hadWhen: false });
      case 'task.add': return advanceTaskDraft(draftOf(a.slot as { tokens: string[]; snapped: string[] }));
      case 'task.list': return taskList(a);
      case 'task.complete': {
        const tasks = deps.data.tasks();
        const pend = tasks.filter(t => !t.done);
        if (a.all) {
          if (!pend.length) return say('You have no pending tasks to complete.');
          return confirm(`Mark all ${R.plural(pend.length, 'pending task')} as completed?`, () => completeTasks(pend.map(t => t.id)));
        }
        const f = findTasks(tasks, a.phrase as string, 'pending');
        if (!f.matches.length) {
          const done = findTasks(tasks, a.phrase as string, 'completed');
          return done.matches.length ? say(`"${done.matches[0].title}" is already completed.`) : say(`I could not find a pending task matching "${a.phrase}".`, { suggestions: ['Show pending tasks'] });
        }
        if (f.matches.length === 1) return completeTasks([f.matches[0].id]);
        return choose('I found more than one matching task. Which one did you finish?', f.matches, t => R.taskLine(t, now), picked => completeTasks(picked.map(x => x.id)), true);
      }
      case 'task.edit': {
        const f = findTasks(deps.data.tasks(), a.phrase as string, 'all');
        if (!f.matches.length) return say(`I could not find a task matching "${a.phrase}".`, { suggestions: ['Show my tasks'] });
        if (f.matches.length === 1) return editTask(f.matches[0], a);
        return choose('I found more than one matching task. Which one should I change?', f.matches, t => R.taskLine(t, now), picked => editTask(picked[0], a));
      }
      case 'task.deleteCompleted': {
        const done = deps.data.tasks().filter(t => t.done);
        if (!done.length) return say('You have no completed tasks to delete.');
        return confirm(`Delete ${R.plural(done.length, 'completed task')}? This cannot be undone.`, () => removeTasks(done.map(t => t.id)));
      }
      case 'task.deleteAll': {
        const all = deps.data.tasks();
        if (!all.length) return say('You have no tasks to delete.');
        return confirm(`Delete all ${R.plural(all.length, 'task')}? This cannot be undone.`, () => removeTasks(all.map(t => t.id)));
      }
      case 'delete': {
        const phrase = a.phrase as string;
        const items: Thing[] = findTasks(deps.data.tasks(), phrase, 'all').matches.map(t => ({ id: t.id, kind: 'task' as const, label: t.title }));
        if (!a.taskWord && !items.length) {
          items.push(...findNotes(deps.data.notes(), phrase).matches.map(n => ({ id: n.id, kind: 'note' as const, label: n.title })));
          items.push(...deps.data.reminders().filter(r => matchScore(keywords(phrase), r.title) >= 0.6).map(r => ({ id: r.id, kind: 'reminder' as const, label: r.title })));
        }
        if (!items.length) return say(`I could not find anything matching "${phrase}" to delete.`);
        return deleteThing(items);
      }

      case 'note.addPrompt':
        return ask('Sure. What would you like the note to say?', async p => (isNo(p.tokens.join(' ')) ? say(R.CANCELLED) : saveNote(p.display.join(' '), null)));
      case 'note.add': {
        const slot = a.slot as { tokens: string[] };
        return saveNote(slot.tokens.join(' '), null);
      }
      case 'note.saveAs': {
        const title = (a.slot as { tokens: string[] }).tokens.join(' ');
        const last = lastNoteId ? deps.data.notes().find(n => n.id === lastNoteId) : undefined;
        if (last) {
          const t = tidyTitle(title);
          if (!(await deps.repo.changeNotes(ns => ns.map(n => (n.id === last.id ? { ...n, title: t, updatedAt: now } : n))))) return say('I could not rename that note. Nothing was changed.');
          return say(`Done. I titled your last note "${t}".`);
        }
        return ask(`What should the note "${tidyTitle(title)}" say?`, async p => (isNo(p.tokens.join(' ')) ? say(R.CANCELLED) : saveNote(p.display.join(' '), title)));
      }
      case 'note.append': {
        const f = findNotes(deps.data.notes(), a.target as string);
        if (!f.matches.length) return say(`I could not find a note called "${a.target}". Would you like to create it?`, { suggestions: ['Create a note'] });
        const text = (a.slot as { tokens: string[] }).tokens.join(' ');
        return noteChoice('Which note should I add that to?', f.matches, async n => {
          if (!(await deps.repo.changeNotes(ns => ns.map(x => (x.id === n.id ? { ...x, content: `${x.content}${x.content ? '\n' : ''}${text}`, updatedAt: now } : x))))) return say('I could not change that note. Nothing was changed.');
          return say(`Done. I added that to "${n.title}".`);
        });
      }
      case 'note.list': {
        const all = sortNotes(deps.data.notes()).filter(n => !a.favourites || n.favourite);
        if (!all.length) return say(a.favourites ? 'You have no favourite notes.' : 'You have no notes yet. Would you like to create one?', { suggestions: ['Create a note'] });
        const shown = all.slice(0, 6);
        return say(`You have ${R.plural(all.length, 'note')}, newest first:\n${shown.map((n, k) => R.noteLine(n, k + 1)).join('\n')}${all.length > shown.length ? `\n...and ${all.length - shown.length} more. Say "open notes" to see them all.` : ''}`, { suggestions: ['Open notes'] });
      }
      case 'note.search': {
        const found = searchNotes(deps.data.notes(), a.query as string);
        if (!found.length) return say(`I found no notes about "${a.query}".`);
        return say(`I found ${R.plural(found.length, 'note')} about "${a.query}":\n${found.slice(0, 6).map((n, k) => R.noteLine(n, k + 1)).join('\n')}`);
      }
      case 'note.read': {
        const notes = deps.data.notes();
        if (!notes.length) return say('You have no notes yet.', { suggestions: ['Create a note'] });
        const f = findNotes(notes, a.phrase as string);
        if (!f.matches.length) return say(`I could not find a note matching "${a.phrase}".`);
        return noteChoice('Which note would you like me to read?', f.matches, async n => say(`${n.title}. ${n.content || 'This note is empty.'}`));
      }
      case 'note.favourite': {
        const f = findNotes(deps.data.notes(), a.phrase as string);
        if (!f.matches.length) return say(`I could not find a note matching "${a.phrase}".`);
        const on = a.on as boolean;
        return noteChoice('Which note?', f.matches, async n => {
          if (!(await deps.repo.changeNotes(ns => ns.map(x => (x.id === n.id ? { ...x, favourite: on, updatedAt: now } : x))))) return say('I could not change that note. Nothing was changed.');
          return say(on ? `Done. "${n.title}" is now a favourite.` : `Done. "${n.title}" is no longer a favourite.`);
        });
      }
      case 'note.rename': {
        const f = findNotes(deps.data.notes(), a.phrase as string);
        if (!f.matches.length) return say(`I could not find a note matching "${a.phrase}".`);
        const title = tidyTitle(a.title as string);
        return noteChoice('Which note should I rename?', f.matches, async n => {
          if (!(await deps.repo.changeNotes(ns => ns.map(x => (x.id === n.id ? { ...x, title, updatedAt: now } : x))))) return say('I could not change that note. Nothing was changed.');
          return say(`Done. I renamed that note to "${title}".`);
        });
      }
      case 'note.delete': {
        const notes = deps.data.notes();
        if (a.all) {
          if (!notes.length) return say('You have no notes to delete.');
          return confirm(`Delete all ${R.plural(notes.length, 'note')}? This cannot be undone.`, () => removeNotes(notes.map(n => n.id)));
        }
        const f = findNotes(notes, a.phrase as string);
        if (!f.matches.length) return say(`I could not find a note matching "${a.phrase}".`);
        return deleteThing(f.matches.map(n => ({ id: n.id, kind: 'note' as const, label: n.title })));
      }

      case 'reminder.add': return reminderOnly(draftOf(a.slot as { tokens: string[]; snapped: string[] }));
      case 'reminder.list': {
        const list = sortReminders(deps.data.reminders()).filter(isActive);
        if (!list.length) return say('You have no active reminders. Would you like to set one?', { suggestions: ['Set a reminder'] });
        const due = list.filter(r => reminderState(r, now) === 'due').length;
        return say(`You have ${R.plural(list.length, 'reminder')}${due ? ` (${due} already due)` : ''}:\n${list.slice(0, 8).map((r, k) => R.reminderLine(r, now, k + 1)).join('\n')}`);
      }
      case 'reminder.cancel': {
        const list = deps.data.reminders().filter(isActive);
        if (a.all || !a.phrase) {
          if (!list.length) return say('You have no active reminders to cancel.');
          if (!a.all && list.length === 1) return confirm(`Cancel the reminder "${list[0].title}"?`, () => removeReminders([list[0].id]));
          return confirm(`Cancel all ${R.plural(list.length, 'reminder')}?`, () => removeReminders(list.map(r => r.id)));
        }
        const q = keywords(a.phrase as string);
        const hits = list.filter(r => matchScore(q, r.title) >= 0.6);
        if (!hits.length) return say(`I could not find a reminder matching "${a.phrase}".`);
        if (hits.length === 1) return confirm(`Cancel the reminder "${hits[0].title}"?`, () => removeReminders([hits[0].id]));
        return choose('Which reminder should I cancel?', hits, r => r.title, async picked => confirm(`Cancel the reminder "${picked[0].title}"?`, () => removeReminders([picked[0].id])));
      }

      case 'ask.open': return ask('What would you like me to open?', async p => {
        const reply = await run(matchIntent(parseText(`open ${p.tokens.join(' ')}`), now));
        return reply;
      });
      case 'ask.delete': return ask('What would you like me to delete: a task, a note, a reminder, or your completed tasks?', async p => {
        const t = p.tokens.join(' ');
        if (isNo(t)) return say(R.CANCELLED);
        if (/completed|finished|done/.test(t)) return run({ id: 'task.deleteCompleted', args: {} });
        return run(matchIntent(parseText(`delete ${t}`), now));
      }, ['Completed tasks']);
      case 'ask.add': return ask('Would you like to add a task, a note or a reminder?', async p => {
        const t = p.snapped.join(' ');
        if (/\btask|todo\b/.test(t)) return run({ id: 'task.addPrompt', args: {} });
        if (/\bnote\b/.test(t)) return run({ id: 'note.addPrompt', args: {} });
        if (/\breminder\b/.test(t)) return run({ id: 'reminder.add', args: { slot: { tokens: [], snapped: [] } } });
        if (isNo(p.tokens.join(' '))) return say(R.CANCELLED);
        return null;
      }, ['A task', 'A note', 'A reminder']);

      default:
        return say(R.UNKNOWN, { suggestions: ['What can you do?', 'Turn on the flashlight', 'Show my tasks'] });
    }
  }

  const INFO_FOLLOW: Record<string, string> = {
    ram: 'how much ram do i have', memory: 'how much ram do i have', storage: 'how much storage is free', space: 'how much storage is free',
    battery: "what's my battery level", bluetooth: 'is bluetooth on', nfc: 'does my phone have nfc', gps: 'is gps on', location: 'is gps on',
    cpu: 'what is my cpu', processor: 'what is my cpu', network: 'what is my network status', wifi: 'what is my network status', 'wi fi': 'what is my network status',
    internet: 'what is my network status', sensors: 'how many sensors do i have', sensor: 'how many sensors do i have', usb: 'what is my usb status',
  };

  /** Rewrites a follow-up ("turn it off", "what about storage", "mark it done") into a full command using the remembered topic. */
  function followUp(p: Parsed, input: string): string | null {
    if (!topic || deps.now() - topic.at > PENDING_MS) return null;
    const t = p.tokens.join(' ');
    if (topic.kind === 'torch') {
      const m = /^(?:and |now |then )?(?:turn|switch) (?:it )?(?:back )?(on|off)(?: again)?$/.exec(t) ?? /^(?:and |now |then )?(?:turn|switch) (on|off) again$/.exec(t);
      if (m) return `turn ${m[1]} the flashlight`;
      if (/^(?:toggle|flip) (?:it|that)$/.test(t)) return 'toggle the flashlight';
    }
    if (topic.kind !== 'task') {
      const m = /^(?:and |what about |how about )(?:my |the )?(ram|memory|storage|space|battery|bluetooth|nfc|gps|location|cpu|processor|network|wifi|wi fi|internet|sensors?|usb)(?: then)?$/.exec(t);
      if (m) return INFO_FOLLOW[m[1]] ?? null;
    }
    if (topic.kind === 'task' && /^(?:mark|complete|finish|delete|remove|move|reschedule|postpone|push|rename|make|change|set|update|tick|check)\b/.test(t) && /\b(?:it|its|that task|this task|that one|this one)\b/.test(t)) {
      return input.replace(/\b(?:that task|this task|that one|this one|its|it)\b/i, topic.title);
    }
    return null;
  }

  async function handle(input: string): Promise<AlfredReply> {
    const r = await handleInner(input);
    if (r.text && !/^(?:repeat|say)\b/i.test(input.trim()) ) lastReply = r.text;
    return r;
  }

  async function handleInner(input: string): Promise<AlfredReply> {
    const now = deps.now();
    let p = parseText(input);
    if (pending && pending.expiresAt < now) pending = null;
    if (pending) {
      const cur = pending;
      const t = p.tokens.join(' ');
      pending = null;
      if (/^(?:cancel|never mind|nevermind|forget it|stop|abort)$/.test(t)) return say(R.CANCELLED);
      const r = await cur.answer(p, input);
      if (r?.retry) {
        pending = { ...cur, expiresAt: deps.now() + PENDING_MS };
        return { ...r, retry: undefined };
      }
      if (r) return r;
      // Not an answer to the question: treat it as a new command (the old question is dropped).
    }
    // custom shortcut: the phrase is replaced by the command it stands for (one step only, never chained)
    const alias = deps.commands?.aliases().find(x => aliasKey(x.phrase) === p.tokens.join(' '));
    if (alias) {
      input = alias.target;
      p = parseText(input);
    } else {
      const rewritten = followUp(p, input);
      if (rewritten) {
        input = rewritten;
        p = parseText(input);
      }
    }
    const intentNow = matchIntent(p, now);
    const skip = /^(?:unknown|empty|ack|cancel|history\.|alias\.|fav\.|voice\.repeat|thanks|goodbye|greeting)/;
    if (!skip.test(intentNow.id)) {
      lastCommand = input;
      deps.commands?.record(input);
    }
    return run(intentNow);
  }

  return {
    handle,
    hasPending: () => pending != null,
    reset: () => {
      pending = null;
      lastNoteId = null;
      topic = null;
    },
  };
}

export type Alfred = ReturnType<typeof createAlfred>;
export { DEFAULT_CATEGORIES, isValidTime };
