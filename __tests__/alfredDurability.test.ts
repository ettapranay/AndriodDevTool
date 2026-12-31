import { createService } from '../src/core/alfred/service';

const T = Date.UTC(2026, 11, 30, 8, 30); // when the installed test data was created
const FUTURE = Date.UTC(2026, 11, 31, 3, 30); // 09:00 IST tomorrow

/** A phone's storage that outlives "restarts": each boot() loads the app modules fresh over the same map. */
function phone(initial: Record<string, string> = {}) {
  const disk = new Map(Object.entries(initial));
  const boot = () => {
    let m!: typeof import('../src/store/alfredStores');
    jest.isolateModules(() => {
      jest.doMock('../src/native/appStorage', () => ({
        appStorage: {
          getItem: (k: string) => (disk.has(k) ? (disk.get(k) as string) : null),
          setItem: (k: string, v: string) => { disk.set(k, v); },
          removeItem: (k: string) => { disk.delete(k); },
        },
      }));
      m = require('../src/store/alfredStores');
    });
    return m;
  };
  return { disk, boot };
}
const persisted = (state: unknown, version = 1) => JSON.stringify({ state, version });

// The exact shapes the currently installed app (version 1 of every Alfred key) saved on the test phone.
const v1 = {
  tasks: persisted({ items: [
    { id: 'tdw', title: 'Drink water', category: 'Health and fitness', priority: 'high', dueDate: '2026-12-31', dueTime: '09:00', done: true, doneAt: T + 60000, createdAt: T, updatedAt: T + 60000, reminderId: 'rdw' },
    { id: 'tst', title: 'Stretch', category: 'Other', priority: 'medium', dueDate: '2026-12-30', dueTime: '14:10', done: false, doneAt: null, createdAt: T, updatedAt: T, reminderId: 'rst' },
  ] }),
  notes: persisted({ items: [{ id: 'n1', title: 'Buy a new charger', content: 'buy a new charger', category: null, favourite: false, createdAt: T, updatedAt: T }] }),
  reminders: persisted({ items: [
    { id: 'rdw', title: 'Drink water', atMs: FUTURE, taskId: 'tdw', status: 'completed', createdAt: T },
    { id: 'rst', title: 'Stretch', atMs: T + 20 * 60000, taskId: 'tst', status: 'scheduled', createdAt: T },
    { id: 'rpend', title: 'Pending 9 am', atMs: FUTURE, taskId: null, status: 'scheduled', createdAt: T },
  ] }),
  chat: persisted({ messages: [{ id: 'm1', role: 'user', text: 'hello', at: T }, { id: 'm2', role: 'alfred', text: "Hello! I'm Alfred", at: T + 1 }] }),
  settings: persisted({ settings: { voiceResponses: true, autoSpeak: true, autoSendVoice: false, speechRate: 1, speechVolume: 1, confirmPhoneControls: false, taskNotifications: true, voiceLanguage: null }, customCategories: ['Garden'] }),
};
const installed = () => ({
  'andriodcheck-alfred-tasks': v1.tasks,
  'andriodcheck-alfred-notes': v1.notes,
  'andriodcheck-alfred-reminders': v1.reminders,
  'andriodcheck-alfred-chat': v1.chat,
  'andriodcheck-alfred-settings': v1.settings,
});

describe('durability: upgrading over the installed data (schema migration)', () => {
  it('loads every record of the installed version-1 data unchanged', () => {
    const { boot } = phone(installed());
    const m = boot();
    expect(m.useAlfredTasks.getState().items.map(t => t.title)).toEqual(['Drink water', 'Stretch']);
    expect(m.useAlfredNotes.getState().items.map(n => n.title)).toEqual(['Buy a new charger']);
    expect(m.useAlfredReminders.getState().items.map(r => [r.id, r.status])).toEqual([['rdw', 'completed'], ['rst', 'scheduled'], ['rpend', 'scheduled']]);
    expect(m.useAlfredChat.getState().messages).toHaveLength(2);
    expect(m.useAlfredSettings.getState().customCategories).toEqual(['Garden']);
    expect(m.getQuarantine()).toEqual([]); // nothing was set aside
  });
  it('keeps a copy of the old reminders before migrating, and the old storage keys are unchanged', () => {
    const { boot, disk } = phone(installed());
    const m = boot();
    expect(disk.get('andriodcheck-alfred-reminders.v1-backup')).toBeDefined();
    const backup = JSON.parse(disk.get('andriodcheck-alfred-reminders.v1-backup') as string);
    expect(backup.items).toHaveLength(3);
    m.useAlfredReminders.getState().set(m.useAlfredReminders.getState().items); // a write makes it version 2
    expect(JSON.parse(disk.get('andriodcheck-alfred-reminders') as string).version).toBe(2);
    expect(Object.keys(Object.fromEntries(disk)).filter(k => /^andriodcheck-alfred-(tasks|notes|chat|settings|reminders)$/.test(k))).toHaveLength(5);
  });
  it('the pending 9 am reminder is still waiting after the upgrade', () => {
    const { boot } = phone(installed());
    const r = boot().useAlfredReminders.getState().items.find(x => x.id === 'rpend')!;
    expect(r).toMatchObject({ atMs: FUTURE, status: 'scheduled' });
  });
  it('is stable when loaded again (migration twice changes nothing)', () => {
    const p = phone(installed());
    const a = p.boot();
    a.useAlfredReminders.getState().set(a.useAlfredReminders.getState().items);
    const b = p.boot();
    expect(b.useAlfredReminders.getState().items).toEqual(a.useAlfredReminders.getState().items);
  });
});

describe('durability: restart (force-stop and reopen)', () => {
  it('everything saved before the app was killed is there after reopening', async () => {
    const p = phone();
    const a = p.boot();
    const svc = createService({
      now: () => T,
      taskNotifications: () => true,
      tasks: { get: () => a.useAlfredTasks.getState().items, set: t => a.useAlfredTasks.getState().set(t) },
      notes: { get: () => a.useAlfredNotes.getState().items, set: n => a.useAlfredNotes.getState().set(n) },
      reminders: { get: () => a.useAlfredReminders.getState().items, set: r => a.useAlfredReminders.getState().set(r) },
      schedule: async () => 'scheduled',
      cancel: async () => {},
      commit: a.commitAlfredState,
    });
    await svc.createTask({ title: 'Call mom', category: 'Personal', priority: 'medium', dueDate: '2026-12-31', timeText: '9 am' });
    await svc.createNote({ title: 'Idea', content: 'persist me', category: null });
    a.useAlfredChat.getState().add('user', 'hello', T);
    const b = p.boot(); // the process was killed; a new one starts
    expect(b.useAlfredTasks.getState().items.map(t => t.title)).toEqual(['Call mom']);
    expect(b.useAlfredReminders.getState().items).toHaveLength(1);
    expect(b.useAlfredReminders.getState().items[0].status).toBe('scheduled');
    expect(b.useAlfredNotes.getState().items[0].content).toBe('persist me');
    expect(b.useAlfredChat.getState().messages[0].text).toBe('hello');
    expect(p.disk.has('andriodcheck-alfred-journal')).toBe(false); // a finished commit leaves no journal behind
  });
});

describe('durability: a crash in the middle of saving', () => {
  const task = { id: 't1', title: 'New', category: 'Other', priority: 'medium', dueDate: '2026-12-31', dueTime: '09:00', done: false, doneAt: null, createdAt: T, updatedAt: T, reminderId: 'r1' };
  const reminder = { id: 'r1', title: 'New', atMs: FUTURE, taskId: 't1', status: 'pending', createdAt: T };

  it('finishes the interrupted save on the next start (the journal is rolled forward)', () => {
    // the app wrote the journal and only the tasks key before it was killed
    const p = phone({
      'andriodcheck-alfred-tasks': persisted({ items: [task] }),
      'andriodcheck-alfred-journal': JSON.stringify({ v: 1, at: T, tasks: [task], notes: [], reminders: [reminder] }),
    });
    const m = p.boot();
    expect(m.useAlfredReminders.getState().items).toEqual([]); // before recovery the keys disagree
    expect(m.recoverAlfredState(T)).toMatchObject({ journal: 'applied' });
    expect(m.useAlfredReminders.getState().items.map(r => r.id)).toEqual(['r1']);
    expect(p.disk.has('andriodcheck-alfred-journal')).toBe(false);
    expect(JSON.parse(p.disk.get('andriodcheck-alfred-reminders') as string).state.items).toHaveLength(1);
  });
  it('rejects a journal that is damaged or inconsistent and keeps a copy of it', () => {
    const p = phone({ 'andriodcheck-alfred-journal': '{broken' });
    const m = p.boot();
    expect(m.recoverAlfredState(T).journal).toBe('rejected');
    expect(p.disk.get('andriodcheck-alfred-journal.rejected')).toBe('{broken');
    const p2 = phone({ 'andriodcheck-alfred-journal': JSON.stringify({ v: 1, tasks: [task], notes: [], reminders: [] }) });
    expect(p2.boot().recoverAlfredState(T).journal).toBe('rejected'); // the task points at a reminder that does not exist
  });
  it('commitAlfredState writes the journal first and removes it only at the end', () => {
    const p = phone();
    const m = p.boot();
    const seen: (string | undefined)[] = [];
    const original = m.useAlfredReminders.getState().set;
    m.useAlfredReminders.setState({ set: items => { seen.push(p.disk.get('andriodcheck-alfred-journal')); original(items); } });
    m.commitAlfredState({ tasks: [task as never], notes: [], reminders: [reminder as never] });
    expect(seen[0]).toBeDefined(); // the journal existed while the stores were being written
    expect(p.disk.has('andriodcheck-alfred-journal')).toBe(false);
  });
  it('does nothing (and writes nothing) when nothing changed', () => {
    const p = phone();
    const m = p.boot();
    const before = new Map(p.disk);
    m.commitAlfredState({ tasks: m.useAlfredTasks.getState().items, notes: m.useAlfredNotes.getState().items, reminders: m.useAlfredReminders.getState().items });
    expect(p.disk).toEqual(before);
  });
});

describe('durability: corrupted data is quarantined, never silently replaced', () => {
  it('keeps a copy of a file that cannot be read', () => {
    const p = phone({ 'andriodcheck-alfred-tasks': '{this is not json' });
    const m = p.boot();
    expect(m.useAlfredTasks.getState().items).toEqual([]);
    expect(p.disk.get('andriodcheck-alfred-tasks.corrupt')).toBe('{this is not json');
    expect(m.getQuarantine()[0]).toMatchObject({ store: 'andriodcheck-alfred-tasks', reason: expect.stringMatching(/could not be read/) });
  });
  it('sets aside only the bad records and keeps the good ones', () => {
    const good = { id: 'ok', title: 'Fine', category: 'Other', priority: 'low', dueDate: null, dueTime: null, done: false, doneAt: null, createdAt: T, updatedAt: T, reminderId: null };
    const p = phone({ 'andriodcheck-alfred-tasks': persisted({ items: [good, { id: 'bad' }, 'junk', { ...good, id: 'ok' }] }) });
    const m = p.boot();
    expect(m.useAlfredTasks.getState().items.map(t => t.id)).toEqual(['ok']);
    const q = m.getQuarantine();
    expect(q.map(x => x.reason).sort()).toEqual(['duplicate id', 'missing id, title or creation time', 'not an object']);
    expect(q.every(x => x.store === 'tasks')).toBe(true);
    m.clearQuarantine();
    expect(m.getQuarantine()).toEqual([]);
  });
  it('repairs a task and reminder that no longer point at each other and reports it', () => {
    const p = phone({
      'andriodcheck-alfred-tasks': persisted({ items: [{ id: 't', title: 'A', category: 'Other', priority: 'low', dueDate: null, dueTime: null, done: false, doneAt: null, createdAt: T, updatedAt: T, reminderId: 'missing' }] }),
      'andriodcheck-alfred-reminders': persisted({ items: [{ id: 'orph', title: 'Orphan', atMs: FUTURE, taskId: 'gone', status: 'scheduled', createdAt: T }] }, 2),
    });
    const m = p.boot();
    expect(m.recoverAlfredState(T).repaired).toBe(2);
    expect(m.useAlfredTasks.getState().items[0].reminderId).toBeNull();
    const r = m.useAlfredReminders.getState().items;
    expect(r).toHaveLength(1); // not deleted
    expect(r[0].status).toBe('cancelled');
  });
  it('data from a newer or unknown shape does not crash the load', () => {
    const p = phone({
      'andriodcheck-alfred-reminders': persisted({ items: [{ id: 'x', title: 'X', atMs: FUTURE, taskId: null, status: 'martian', createdAt: T, extra: { deep: true } }] }, 9),
      'andriodcheck-alfred-chat': persisted({ messages: [{ id: 'c', role: 'alfred', text: 'hi', at: T, kind: 'hologram' }] }),
    });
    const m = p.boot();
    expect(m.useAlfredReminders.getState().items[0].status).toBe('scheduled');
    expect(m.useAlfredChat.getState().messages[0].kind).toBeUndefined();
  });
});
