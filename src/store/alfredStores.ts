import { create } from 'zustand';
import { createJSONStorage, persist, StateStorage } from 'zustand/middleware';
import { checkConsistency, DataState, DropReport, repairRelations, sanitizeCategories, sanitizeChat, sanitizeNotes, sanitizeReminders, sanitizeSettings, sanitizeTasks } from '../core/alfred/sanitize';
import { AlfredSettings, CHAT_LIMIT, ChatKind, ChatMessage, DEFAULT_ALFRED_SETTINGS, MAX_CUSTOM_CATEGORIES, makeId, Note, Reminder, Task } from '../core/alfred/types';
import { appStorage } from '../native/appStorage';

/**
 * Alfred's data, saved on this phone only, one key each:
 *   andriodcheck-alfred-settings, andriodcheck-alfred-chat, andriodcheck-alfred-tasks,
 *   andriodcheck-alfred-notes, andriodcheck-alfred-reminders.
 * Only the chat is trimmed (to the newest CHAT_LIMIT messages); tasks, notes and reminders are never dropped to make room.
 * No audio, no recognised-but-unsent speech and no device identifiers are stored. Loaded data is validated record by record.
 */

// ---- safety net: nothing is silently thrown away ----------------------------------------------------------
export const QUARANTINE_KEY = 'andriodcheck-alfred-quarantine';
export const JOURNAL_KEY = 'andriodcheck-alfred-journal';
const QUARANTINE_MAX = 100;

export type QuarantineEntry = { at: number; store: string; reason: string; record: string };

export function getQuarantine(): QuarantineEntry[] {
  try {
    const v = JSON.parse(appStorage.getItem(QUARANTINE_KEY) ?? '[]');
    return Array.isArray(v) ? (v as QuarantineEntry[]) : [];
  } catch {
    return [];
  }
}
export const clearQuarantine = () => appStorage.removeItem(QUARANTINE_KEY);

/** A record that could not be loaded is kept here (as text) instead of vanishing, so it can be inspected or recovered. */
export const reportDrop: DropReport = (store, record, reason) => {
  let text = '';
  try {
    text = JSON.stringify(record) ?? String(record);
  } catch {
    text = String(record);
  }
  const list = [...getQuarantine(), { at: Date.now(), store, reason, record: text.slice(0, 600) }].slice(-QUARANTINE_MAX);
  appStorage.setItem(QUARANTINE_KEY, JSON.stringify(list));
};

/**
 * Storage that never loses an unreadable file: if the saved text is not valid JSON it is copied to "<key>.corrupt" first (and noted in
 * the quarantine list), so starting from empty does not destroy the only copy.
 */
const safeStorage: StateStorage = {
  getItem: key => {
    const raw = appStorage.getItem(key);
    if (raw == null) return null;
    try {
      JSON.parse(raw);
      return raw;
    } catch {
      appStorage.setItem(`${key}.corrupt`, raw);
      reportDrop(key, raw.slice(0, 200), 'the saved file could not be read; a copy was kept');
      return null;
    }
  },
  setItem: (key, value) => appStorage.setItem(key, value),
  removeItem: key => appStorage.removeItem(key),
};

const storage = createJSONStorage(() => safeStorage);

// ---- settings --------------------------------------------------------------------------------------------
type SettingsState = {
  settings: AlfredSettings;
  customCategories: string[];
  update: (patch: Partial<AlfredSettings>) => void;
  addCategory: (name: string) => boolean;
  removeCategory: (name: string) => void;
  reset: () => void;
};

export const useAlfredSettings = create<SettingsState>()(
  persist(
    (set, get) => ({
      settings: { ...DEFAULT_ALFRED_SETTINGS },
      customCategories: [],
      update: patch => set({ settings: sanitizeSettings({ ...get().settings, ...patch }) }),
      addCategory: name => {
        const n = name.replace(/\s+/g, ' ').trim().slice(0, 40);
        const all = get().customCategories;
        if (!n || all.length >= MAX_CUSTOM_CATEGORIES || all.some(c => c.toLowerCase() === n.toLowerCase())) return false;
        set({ customCategories: [...all, n] });
        return true;
      },
      removeCategory: name => set({ customCategories: get().customCategories.filter(c => c !== name) }),
      reset: () => set({ settings: { ...DEFAULT_ALFRED_SETTINGS } }),
    }),
    {
      name: 'andriodcheck-alfred-settings',
      version: 1,
      storage,
      partialize: s => ({ settings: s.settings, customCategories: s.customCategories }),
      merge: (p, cur) => {
        const o = p as { settings?: unknown; customCategories?: unknown } | undefined;
        return { ...cur, settings: sanitizeSettings(o?.settings), customCategories: sanitizeCategories(o?.customCategories) };
      },
    },
  ),
);

// ---- chat ------------------------------------------------------------------------------------------------
type ChatState = {
  messages: ChatMessage[];
  add: (role: ChatMessage['role'], text: string, at?: number, kind?: ChatKind) => ChatMessage;
  clear: () => void;
};

export const useAlfredChat = create<ChatState>()(
  persist(
    (set, get) => ({
      messages: [],
      add: (role, text, at = Date.now(), kind) => {
        const m: ChatMessage = { id: makeId('m', at), role, text: text.slice(0, 2000), at, ...(kind && kind !== 'text' ? { kind } : {}) };
        set({ messages: [...get().messages, m].slice(-CHAT_LIMIT) });
        return m;
      },
      clear: () => set({ messages: [] }),
    }),
    {
      name: 'andriodcheck-alfred-chat',
      version: 1,
      storage,
      partialize: s => ({ messages: s.messages }),
      merge: (p, cur) => ({ ...cur, messages: sanitizeChat((p as { messages?: unknown } | undefined)?.messages) }),
    },
  ),
);

// ---- tasks, notes, reminders -----------------------------------------------------------------------------
type ListState<T> = { items: T[]; set: (items: T[]) => void; clear: () => void };

function listStore<T>(name: string, sanitize: (raw: unknown, report?: DropReport) => T[], version = 1) {
  return create<ListState<T>>()(
    persist(
      set => ({ items: [], set: items => set({ items }), clear: () => set({ items: [] }) }),
      {
        name,
        version,
        storage,
        partialize: s => ({ items: s.items }),
        // Older saved data is never converted in place without a copy: the untouched text is kept as "<key>.v<old>-backup".
        migrate: (persisted, from) => {
          try {
            appStorage.setItem(`${name}.v${from}-backup`, JSON.stringify(persisted));
          } catch {}
          return persisted as ListState<T>;
        },
        merge: (p, cur) => ({ ...cur, items: sanitize((p as { items?: unknown } | undefined)?.items, reportDrop) }),
      },
    ),
  );
}

export const useAlfredTasks = listStore<Task>('andriodcheck-alfred-tasks', sanitizeTasks);
export const useAlfredNotes = listStore<Note>('andriodcheck-alfred-notes', sanitizeNotes);
// Version 2: reminders gained more statuses (pending, fired, cancelled, failed). Version 1 data (scheduled/completed) loads unchanged.
export const useAlfredReminders = listStore<Reminder>('andriodcheck-alfred-reminders', sanitizeReminders, 2);

// ---- one atomic commit across the three lists ---------------------------------------------------------------
/**
 * Writes tasks, notes and reminders as one unit. The complete new state is first written to a journal entry; the three stores are
 * then updated and the journal is removed. If the app dies in between, `recoverAlfredJournal` finishes the job on the next start,
 * so the three keys never disagree about a half-done operation.
 */
export function commitAlfredState(next: DataState): void {
  const cur = { tasks: useAlfredTasks.getState().items, notes: useAlfredNotes.getState().items, reminders: useAlfredReminders.getState().items };
  if (next.tasks === cur.tasks && next.notes === cur.notes && next.reminders === cur.reminders) return;
  appStorage.setItem(JOURNAL_KEY, JSON.stringify({ v: 1, at: Date.now(), tasks: next.tasks, notes: next.notes, reminders: next.reminders }));
  if (next.tasks !== cur.tasks) useAlfredTasks.getState().set(next.tasks);
  if (next.reminders !== cur.reminders) useAlfredReminders.getState().set(next.reminders);
  if (next.notes !== cur.notes) useAlfredNotes.getState().set(next.notes);
  appStorage.removeItem(JOURNAL_KEY);
}

/**
 * Start-up recovery: finishes an interrupted commit (rolls forward, because the journal holds a complete, validated state), then
 * repairs broken task/reminder links. Returns what it did so it can be shown or tested.
 */
export function recoverAlfredState(now: number = Date.now()): { journal: 'none' | 'applied' | 'rejected'; repaired: number } {
  let journal: 'none' | 'applied' | 'rejected' = 'none';
  const raw = appStorage.getItem(JOURNAL_KEY);
  if (raw) {
    try {
      const j = JSON.parse(raw) as { tasks?: unknown; notes?: unknown; reminders?: unknown };
      const state: DataState = { tasks: sanitizeTasks(j.tasks, reportDrop), notes: sanitizeNotes(j.notes, reportDrop), reminders: sanitizeReminders(j.reminders, reportDrop) };
      if (checkConsistency(state, now).length === 0) {
        useAlfredTasks.getState().set(state.tasks);
        useAlfredNotes.getState().set(state.notes);
        useAlfredReminders.getState().set(state.reminders);
        journal = 'applied';
      } else {
        appStorage.setItem(`${JOURNAL_KEY}.rejected`, raw);
        journal = 'rejected';
      }
    } catch {
      appStorage.setItem(`${JOURNAL_KEY}.rejected`, raw);
      journal = 'rejected';
    }
    appStorage.removeItem(JOURNAL_KEY);
  }
  const fix = repairRelations(useAlfredTasks.getState().items, useAlfredReminders.getState().items);
  if (fix.fixes.length) {
    fix.fixes.forEach(f => reportDrop('relations', f, 'link repaired'));
    useAlfredTasks.getState().set(fix.tasks);
    useAlfredReminders.getState().set(fix.reminders);
  }
  return { journal, repaired: fix.fixes.length };
}

// ---- custom commands: aliases, favourites, history (local only) -------------------------------------------
export type CommandAlias = { phrase: string; target: string };
export type CommandHistoryItem = { text: string; at: number };
export const MAX_ALIASES = 30;
export const MAX_FAVOURITES = 20;
export const MAX_HISTORY = 50;

type CommandsState = {
  aliases: CommandAlias[];
  favourites: string[];
  history: CommandHistoryItem[];
  addAlias: (a: CommandAlias) => boolean;
  removeAlias: (phrase: string) => boolean;
  addFavourite: (text: string) => boolean;
  removeFavourite: (index: number) => boolean;
  record: (text: string, at?: number) => void;
};

export function sanitizeCommands(raw: unknown): { aliases: CommandAlias[]; favourites: string[]; history: CommandHistoryItem[] } {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const s = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : null);
  const aliases: CommandAlias[] = [];
  for (const a of Array.isArray(o.aliases) ? o.aliases : []) {
    const r = (a ?? {}) as Record<string, unknown>;
    const phrase = s(r.phrase, 60);
    const target = s(r.target, 200);
    if (phrase && target && !aliases.some(x => x.phrase === phrase)) aliases.push({ phrase, target });
  }
  const favourites = (Array.isArray(o.favourites) ? o.favourites : []).map(f => s(f, 200)).filter((x): x is string => !!x);
  const history: CommandHistoryItem[] = [];
  for (const h of Array.isArray(o.history) ? o.history : []) {
    const r = (h ?? {}) as Record<string, unknown>;
    const text = s(r.text, 200);
    if (text && typeof r.at === 'number' && Number.isFinite(r.at)) history.push({ text, at: r.at });
  }
  return { aliases: aliases.slice(0, MAX_ALIASES), favourites: [...new Set(favourites)].slice(0, MAX_FAVOURITES), history: history.slice(-MAX_HISTORY) };
}

export const useAlfredCommands = create<CommandsState>()(
  persist(
    (set, get) => ({
      aliases: [],
      favourites: [],
      history: [],
      addAlias: a => {
        const phrase = a.phrase.trim().toLowerCase();
        const cur = get().aliases.filter(x => x.phrase !== phrase);
        if (!phrase || !a.target.trim() || cur.length >= MAX_ALIASES) return false;
        set({ aliases: [...cur, { phrase, target: a.target.trim() }] });
        return true;
      },
      removeAlias: phrase => {
        const p = phrase.trim().toLowerCase();
        const next = get().aliases.filter(x => x.phrase !== p);
        if (next.length === get().aliases.length) return false;
        set({ aliases: next });
        return true;
      },
      addFavourite: text => {
        const t = text.trim();
        const cur = get().favourites;
        if (!t || cur.includes(t) || cur.length >= MAX_FAVOURITES) return false;
        set({ favourites: [...cur, t] });
        return true;
      },
      removeFavourite: index => {
        const cur = get().favourites;
        if (index < 0 || index >= cur.length) return false;
        set({ favourites: cur.filter((_, i) => i !== index) });
        return true;
      },
      record: (text, at = Date.now()) => {
        const t = text.trim().slice(0, 200);
        if (!t) return;
        const cur = get().history;
        if (cur.length && cur[cur.length - 1].text === t) return;
        set({ history: [...cur, { text: t, at }].slice(-MAX_HISTORY) });
      },
    }),
    {
      name: 'andriodcheck-alfred-commands',
      version: 1,
      storage,
      partialize: s => ({ aliases: s.aliases, favourites: s.favourites, history: s.history }),
      merge: (p, cur) => ({ ...cur, ...sanitizeCommands(p) }),
    },
  ),
);

// ---- UI only (never saved) -------------------------------------------------------------------------------
export type AlfredSection = 'home' | 'chat' | 'routine' | 'notes' | 'reminders' | 'voice' | 'settings';

type UiState = {
  open: boolean;
  section: AlfredSection;
  show: (section?: AlfredSection) => void;
  hide: () => void;
  setSection: (s: AlfredSection) => void;
};

export const useAlfredUi = create<UiState>(set => ({
  open: false,
  section: 'home',
  show: section => set(s => ({ open: true, section: section ?? s.section })),
  hide: () => set({ open: false }),
  setSection: section => set({ section }),
}));
