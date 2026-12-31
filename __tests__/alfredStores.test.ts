import { sanitizeCategories, sanitizeChat, sanitizeNotes, sanitizeReminders, sanitizeSettings, sanitizeTasks } from '../src/core/alfred/sanitize';
import { CHAT_LIMIT, DEFAULT_ALFRED_SETTINGS } from '../src/core/alfred/types';

const T = Date.UTC(2026, 11, 30, 10);

function load(saved: Record<string, string | null>) {
  const written: Record<string, string> = {};
  let s!: { settings: any; chat: any; tasks: any; notes: any; reminders: any };
  jest.isolateModules(() => {
    jest.doMock('../src/native/appStorage', () => ({
      appStorage: {
        getItem: (k: string) => (k in saved ? saved[k] : null),
        setItem: (k: string, v: string) => { written[k] = v; },
        removeItem: () => {},
      },
    }));
    const m = require('../src/store/alfredStores');
    s = { settings: m.useAlfredSettings, chat: m.useAlfredChat, tasks: m.useAlfredTasks, notes: m.useAlfredNotes, reminders: m.useAlfredReminders };
  });
  return { ...s, written };
}

const task = (o: Record<string, unknown> = {}) => ({ id: 't1', title: 'Drink water', category: 'Home', priority: 'high', dueDate: '2026-12-31', dueTime: '09:00', done: false, doneAt: null, createdAt: T, updatedAt: T, reminderId: null, ...o });

describe('Alfred storage keys', () => {
  it('uses five separate keys that do not collide with existing ones', () => {
    const a = load({});
    a.settings.getState().update({ speechRate: 1.5 });
    a.chat.getState().add('user', 'hi');
    a.tasks.getState().set([task()]);
    a.notes.getState().set([{ id: 'n1', title: 'A', content: 'b', category: null, favourite: false, createdAt: T, updatedAt: T }]);
    a.reminders.getState().set([{ id: 'r1', title: 'x', atMs: T + 1000, taskId: null, status: 'scheduled', createdAt: T }]);
    expect(Object.keys(a.written).sort()).toEqual([
      'andriodcheck-alfred-chat',
      'andriodcheck-alfred-notes',
      'andriodcheck-alfred-reminders',
      'andriodcheck-alfred-settings',
      'andriodcheck-alfred-tasks',
    ]);
  });
  it('persists and restores everything', () => {
    const first = load({});
    first.settings.getState().update({ voiceResponses: false, speechRate: 1.5, voiceLanguage: 'en-GB' });
    first.settings.getState().addCategory('Garden');
    first.chat.getState().add('user', 'hello');
    first.chat.getState().add('alfred', 'Hello!');
    first.tasks.getState().set([task()]);
    const saved = { ...first.written };
    const second = load(saved);
    expect(second.settings.getState().settings).toMatchObject({ voiceResponses: false, speechRate: 1.5, voiceLanguage: 'en-GB' });
    expect(second.settings.getState().customCategories).toEqual(['Garden']);
    expect(second.chat.getState().messages.map((m: { text: string }) => m.text)).toEqual(['hello', 'Hello!']);
    expect(second.tasks.getState().items).toHaveLength(1);
  });
});

describe('Alfred chat history limit', () => {
  it('keeps only the newest 200 messages', () => {
    const a = load({});
    for (let i = 0; i < CHAT_LIMIT + 25; i++) a.chat.getState().add(i % 2 ? 'alfred' : 'user', `m${i}`, T + i);
    const m = a.chat.getState().messages;
    expect(m).toHaveLength(CHAT_LIMIT);
    expect(m[0].text).toBe('m25');
    expect(m[m.length - 1].text).toBe(`m${CHAT_LIMIT + 24}`);
  });
  it('never drops tasks, notes or reminders to make room', () => {
    const a = load({});
    const tasks = Array.from({ length: 300 }, (_, i) => task({ id: `t${i}`, title: `Task ${i}` }));
    a.tasks.getState().set(tasks);
    for (let i = 0; i < 500; i++) a.chat.getState().add('user', `m${i}`);
    expect(a.tasks.getState().items).toHaveLength(300);
    expect(load({ ...a.written }).tasks.getState().items).toHaveLength(300);
  });
  it('clearing the chat leaves the other data alone', () => {
    const a = load({});
    a.tasks.getState().set([task()]);
    a.chat.getState().add('user', 'hi');
    a.chat.getState().clear();
    expect(a.chat.getState().messages).toEqual([]);
    expect(a.tasks.getState().items).toHaveLength(1);
  });
  it('adding messages keeps stable unique ids', () => {
    const a = load({});
    for (let i = 0; i < 50; i++) a.chat.getState().add('user', 'same', T);
    expect(new Set(a.chat.getState().messages.map((m: { id: string }) => m.id)).size).toBe(50);
  });
});

describe('Alfred corrupted saved data', () => {
  it('survives invalid JSON in every key', () => {
    const bad = '{not json';
    const a = load({ 'andriodcheck-alfred-settings': bad, 'andriodcheck-alfred-chat': bad, 'andriodcheck-alfred-tasks': bad, 'andriodcheck-alfred-notes': bad, 'andriodcheck-alfred-reminders': bad });
    expect(a.settings.getState().settings).toEqual(DEFAULT_ALFRED_SETTINGS);
    expect(a.chat.getState().messages).toEqual([]);
    expect(a.tasks.getState().items).toEqual([]);
    expect(a.notes.getState().items).toEqual([]);
    expect(a.reminders.getState().items).toEqual([]);
  });
  it('survives the wrong shapes', () => {
    const a = load({
      'andriodcheck-alfred-tasks': JSON.stringify({ state: { items: 'nope' }, version: 1 }),
      'andriodcheck-alfred-notes': JSON.stringify({ state: 5, version: 1 }),
      'andriodcheck-alfred-settings': JSON.stringify({ state: { settings: 'x', customCategories: 7 }, version: 1 }),
    });
    expect(a.tasks.getState().items).toEqual([]);
    expect(a.notes.getState().items).toEqual([]);
    expect(a.settings.getState().settings).toEqual(DEFAULT_ALFRED_SETTINGS);
    expect(a.settings.getState().customCategories).toEqual([]);
  });
  it('keeps the good records and drops the bad ones', () => {
    const a = load({
      'andriodcheck-alfred-tasks': JSON.stringify({ state: { items: [task(), { id: 'x' }, null, 5, task({ id: 't2', title: '' }), task({ id: 't3', createdAt: 'yesterday' })] }, version: 1 }),
    });
    expect(a.tasks.getState().items.map((t: { id: string }) => t.id)).toEqual(['t1']);
  });
});

describe('Alfred sanitizers', () => {
  it('repairs task fields and never invents values', () => {
    const [t] = sanitizeTasks([task({ priority: 'urgent', dueDate: '2026-02-31', dueTime: '25:99', category: '', done: 'yes', reminderId: 5 })]);
    expect(t).toMatchObject({ priority: 'medium', dueDate: null, dueTime: null, category: 'Other', done: false, reminderId: null });
  });
  it('drops a time that has no date, and removes duplicate ids', () => {
    const [a] = sanitizeTasks([task({ dueDate: null, dueTime: '09:00' })]);
    expect(a.dueTime).toBeNull();
    expect(sanitizeTasks([task(), task()])).toHaveLength(1);
    expect(sanitizeNotes([{ id: 'n', title: 'a', content: 'b', createdAt: T }, { id: 'n', title: 'c', content: 'd', createdAt: T }])).toHaveLength(1);
  });
  it('clips oversized text and rejects impossible timestamps', () => {
    expect(sanitizeTasks([task({ title: 'x'.repeat(500) })])[0].title).toHaveLength(200);
    expect(sanitizeTasks([task({ createdAt: 1 })])).toEqual([]);
    expect(sanitizeReminders([{ id: 'r', title: 'a', atMs: 5, createdAt: T }])).toEqual([]);
    expect(sanitizeReminders([{ id: 'r', title: 'a', atMs: T, createdAt: T, status: 'weird' }])[0].status).toBe('scheduled');
  });
  it('keeps the newest chat messages in order', () => {
    const raw = Array.from({ length: 230 }, (_, i) => ({ id: `m${i}`, role: i % 2 ? 'alfred' : 'user', text: `t${i}`, at: T + i }));
    const out = sanitizeChat([...raw, { id: 'bad', role: 'robot', text: 'x', at: T }]);
    expect(out).toHaveLength(200);
    expect(out[0].text).toBe('t30');
  });
  it('clamps settings to safe ranges', () => {
    expect(sanitizeSettings({ speechRate: 99, speechVolume: -3, voiceLanguage: 'en-GB' })).toMatchObject({ speechRate: 2, speechVolume: 0, voiceLanguage: 'en-GB' });
    expect(sanitizeSettings({ speechRate: 'fast', voiceLanguage: '<script>' })).toMatchObject({ speechRate: 1, voiceLanguage: null });
    expect(sanitizeSettings(null)).toEqual(DEFAULT_ALFRED_SETTINGS);
    expect(sanitizeSettings({ voiceResponses: 'no' }).voiceResponses).toBe(true);
  });
  it('limits and de-duplicates custom categories', () => {
    expect(sanitizeCategories(['Garden', 'garden', '', 5, ...Array.from({ length: 40 }, (_, i) => `C${i}`)])).toHaveLength(20);
  });
});

describe('Alfred settings store', () => {
  it('stays inside the safe ranges when updated', () => {
    const a = load({});
    a.settings.getState().update({ speechRate: 10, speechVolume: 5 });
    expect(a.settings.getState().settings).toMatchObject({ speechRate: 2, speechVolume: 1 });
  });
  it('adds a category once, case-insensitively, and can remove it', () => {
    const a = load({});
    expect(a.settings.getState().addCategory('Garden')).toBe(true);
    expect(a.settings.getState().addCategory('garden')).toBe(false);
    expect(a.settings.getState().addCategory('  ')).toBe(false);
    a.settings.getState().removeCategory('Garden');
    expect(a.settings.getState().customCategories).toEqual([]);
  });
  it('does not save anything that looks like audio or an identifier', () => {
    const a = load({});
    a.settings.getState().update({});
    a.chat.getState().add('user', 'hello');
    const all = JSON.stringify(a.written);
    expect(all).not.toMatch(/audio|imei|serial|android_id/i);
  });
});
