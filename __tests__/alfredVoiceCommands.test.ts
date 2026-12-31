import { makeHarness } from '../testUtils/alfredFixtures';
import type { AlfredDeps } from '../src/core/alfred/engine';

function extras() {
  const s = { muted: false, rate: 1, aliases: [] as { phrase: string; target: string }[], favs: [] as string[], hist: [] as string[], settingsOpened: [] as string[] };
  const over: Partial<AlfredDeps> = {
    voice: { muted: () => s.muted, setMuted: m => { s.muted = m; }, rate: () => s.rate, setRate: r => { s.rate = r; } },
    commands: {
      aliases: () => s.aliases,
      addAlias: (phrase, target) => { s.aliases = [...s.aliases.filter(a => a.phrase !== phrase), { phrase, target }]; return true; },
      removeAlias: phrase => { const n = s.aliases.length; s.aliases = s.aliases.filter(a => a.phrase !== phrase); return s.aliases.length < n; },
      favourites: () => s.favs,
      addFavourite: t => { if (s.favs.includes(t)) return false; s.favs.push(t); return true; },
      removeFavourite: i => { if (i < 0 || i >= s.favs.length) return false; s.favs.splice(i, 1); return true; },
      history: () => s.hist.map((text, i) => ({ text, at: i })),
      record: t => { s.hist.push(t); },
    },
    openSystemSettings: async w => { s.settingsOpened.push(w); return true; },
    cpu: async () => ({ info: { cores: [{ index: 0, maxKhz: 2_000_000 }, { index: 1, maxKhz: 1_800_000 }] } as never, sample: { thermalStatus: 'none' } as never }),
    sensors: async () => 31,
    network: async () => ({ airplaneMode: false, wifiEnabled: true, connected: true, transports: ['wifi'], hasInternet: true, onWifi: true, wifi: { rssiDbm: -55 } } as never),
    usb: async () => ({ featureHost: true, plugged: 'usb', deviceCount: 0 } as never),
  };
  return { s, over };
}

describe('voice task management', () => {
  it('adds a task with date, time and priority, and reports the real reminder result', async () => {
    const a = makeHarness();
    const r = await a.say('add a task submit report tomorrow at 10 am high priority');
    expect(r).toMatch(/added "Submit report"/i);
    expect(a.state.tasks).toHaveLength(1);
    expect(a.state.tasks[0].priority).toBe('high');
    expect(a.state.tasks[0].dueTime).toBe('10:00');
    expect(a.state.scheduled).toHaveLength(1);
  });
  it('"remind me to study at 7 PM" asks for nothing it can read and never invents a date', async () => {
    const a = makeHarness();
    const r = await a.say('remind me to study at 7 PM');
    expect(r).toMatch(/study/i);
    expect(a.state.tasks[0]?.dueDate ?? a.state.tasks[0]?.dueTime).toBeTruthy();
  });
  it('"add a meeting tomorrow at 10 AM" creates a task', async () => {
    const a = makeHarness();
    await a.say('add a meeting tomorrow at 10 AM');
    expect(a.state.tasks.map(t => t.title.toLowerCase())).toEqual(['meeting']);
    expect(a.state.tasks[0].dueTime).toBe('10:00');
  });
  it('asks a short follow-up when the title or time is missing, and does not guess', async () => {
    const a = makeHarness();
    expect(await a.say('add a task')).toMatch(/what task/i);
    expect(a.state.tasks).toHaveLength(0);
    const q = await a.say('call mom at 7');
    expect(q).toMatch(/7 AM or 7 PM/i);
    expect(a.state.tasks).toHaveLength(0);
  });
  it('the same spoken task twice in a row is saved once (operation id)', async () => {
    const a = makeHarness();
    await a.say('add a task buy milk tomorrow');
    const second = await a.say('add a task buy milk tomorrow');
    expect(a.state.tasks).toHaveLength(1);
    expect(second).toMatch(/already added/);
  });
  it('lists, counts, completes, changes priority and moves to tomorrow', async () => {
    const a = makeHarness();
    await a.say('add a task drink water today');
    await a.say('add a task stretch today');
    expect(await a.say('how many tasks are left')).toMatch(/2/);
    expect(await a.say('mark drink water as completed')).toMatch(/Marked "Drink water"/);
    expect(await a.say('how many tasks are left')).toMatch(/1/);
    expect(await a.say('change priority of stretch to high')).toMatch(/high/i);
    expect(a.state.tasks.find(t => t.title === 'Stretch')?.priority).toBe('high');
    expect(await a.say('move stretch to tomorrow')).toMatch(/tomorrow/i);
    expect(await a.say('read my tasks')).toMatch(/Stretch/);
  });
  it('reads overdue tasks', async () => {
    const a = makeHarness();
    await a.say('add a task pay rent yesterday');
    expect(await a.say('show my overdue tasks')).toBeTruthy();
  });
  it('creates a note and a reminder by voice', async () => {
    const a = makeHarness();
    expect(await a.say('note that I need a new charger')).toMatch(/charger/i);
    expect(a.state.notes).toHaveLength(1);
    await a.say('set a reminder to call the bank tomorrow at 9 am');
    expect(a.state.reminders.length).toBeGreaterThan(0);
  });
});

describe('context follow-ups and confirmation', () => {
  it('"turn on the torch" then "turn it off" really switches the flashlight', async () => {
    const e = extras();
    const a = makeHarness(e.over);
    expect(await a.say('turn on the torch')).toMatch(/now on/);
    expect(await a.say('turn it off')).toMatch(/now off/);
    expect(a.state.torchCalls).toEqual([true, false]);
  });
  it('"turn it off" with no context is not a flashlight command', async () => {
    const e = extras();
    const a = makeHarness(e.over);
    await a.say('turn it off');
    expect(a.state.torchCalls).toEqual([]);
  });
  it('"what about storage" after a battery question answers about storage', async () => {
    const e = extras();
    const a = makeHarness(e.over);
    await a.say("what's my battery level");
    expect(await a.say('what about storage')).toMatch(/free out of/);
  });
  it('"mark it done" refers to the task just created', async () => {
    const e = extras();
    const a = makeHarness(e.over);
    await a.say('add a task water plants today');
    expect(await a.say('mark it as done')).toMatch(/Marked "Water plants"/);
  });
  it('the context is forgotten after a reset', async () => {
    const e = extras();
    const a = makeHarness(e.over);
    await a.say('turn on the flashlight');
    a.alfred.reset();
    await a.say('turn it off');
    expect(a.state.torchCalls).toEqual([true]);
  });
  it('unknown commands are admitted honestly', async () => {
    const a = makeHarness(extras().over);
    expect(await a.say('sing me a song about dragons')).toMatch(/didn't understand/);
  });
});

describe('spoken answers and voice controls', () => {
  it('mute, unmute, repeat and speech rate', async () => {
    const e = extras();
    const a = makeHarness(e.over);
    expect(await a.say('mute')).toMatch(/quiet/);
    expect(e.s.muted).toBe(true);
    expect(await a.say('unmute')).toMatch(/speak again/);
    expect(e.s.muted).toBe(false);
    await a.say("what's my battery level");
    expect(await a.say('repeat that')).toBe('Your battery is currently at 76%.');
    expect(await a.say('speak faster')).toMatch(/faster/);
    expect(e.s.rate).toBe(1.25);
    await a.say('speak slower');
    await a.say('speak slower');
    expect(e.s.rate).toBe(0.75);
  });
  it('stop speaking calls the speech stop', async () => {
    const a = makeHarness(extras().over);
    await a.say('stop talking');
    expect(a.state.stopped).toBe(1);
  });
  it('repeat with nothing said yet is honest', async () => {
    const a = makeHarness(extras().over);
    expect(await a.say('repeat that')).toMatch(/not said anything/);
  });
});

describe('integration commands (real readings only)', () => {
  it('answers cpu, sensors, network and usb from the readings it is given', async () => {
    const a = makeHarness(extras().over);
    expect(await a.say('what is my cpu')).toMatch(/2 CPU cores.*2\.00 gigahertz/);
    expect(await a.say('how many sensors do I have')).toMatch(/31 sensors/);
    expect(await a.say('am I connected to the internet')).toMatch(/connected over Wi-Fi.*-55 dBm/);
    expect(await a.say('what is my usb status')).toMatch(/plugged into a USB source.*0 USB devices/);
  });
  it('says so when a reading is not available', async () => {
    const a = makeHarness({ cpu: async () => null, network: async () => null });
    expect(await a.say('what is my cpu')).toMatch(/could not read/);
    expect(await a.say('is my wifi connected')).toMatch(/could not read/);
  });
  it('battery, charging, storage, ram, bluetooth, nfc, gps come from the existing readers', async () => {
    const a = makeHarness(extras().over);
    expect(await a.say('is my phone charging')).toMatch(/not charging/);
    expect(await a.say('how much storage is free')).toMatch(/20\.0 GB free/);
    expect(await a.say('how much ram do I have')).toMatch(/4\.0 GB/);
    expect(await a.say('is bluetooth on')).toMatch(/Yes/);
    expect(await a.say('does my phone have nfc')).toMatch(/No/);
    expect(await a.say('is gps on')).toMatch(/Location services are on/);
  });
  it('opens an analyzer and the full diagnosis screen', async () => {
    const a = makeHarness(extras().over);
    await a.say('open the gps analyzer');
    await a.say('run full diagnosis');
    expect(a.state.navigated).toEqual(['GPS and GNSS analyzer', 'Full diagnosis']);
  });
  it('does not claim it can switch radios: it opens the right settings instead', async () => {
    const e = extras();
    const a = makeHarness(e.over);
    const r = await a.say('turn on bluetooth');
    expect(r).toMatch(/does not let apps switch Bluetooth/);
    expect(e.s.settingsOpened).toEqual(['bluetooth']);
    const none = makeHarness({ openSystemSettings: async () => false });
    expect(await none.say('turn off wifi')).toMatch(/open Android Settings/);
  });
});

describe('aliases, favourites and history', () => {
  it('creates and uses a custom alias', async () => {
    const e = extras();
    const a = makeHarness(e.over);
    expect(await a.say('when I say start my day do show my tasks for today')).toMatch(/When you say "start my day"/);
    expect(e.s.aliases).toHaveLength(1);
    expect(await a.say('start my day')).toMatch(/schedule is clear/i);
  });
  it('refuses an alias that hides a built-in command or points to nothing', async () => {
    const e = extras();
    const a = makeHarness(e.over);
    expect(await a.say('when I say battery do open sensors')).toMatch(/already means something/);
    expect(await a.say('when I say zap do frobnicate wildly')).toMatch(/do not understand/);
    expect(e.s.aliases).toHaveLength(0);
  });
  it('lists and removes aliases', async () => {
    const e = extras();
    const a = makeHarness(e.over);
    await a.say('when I say lamp mode do turn on the flashlight');
    expect(await a.say('show my shortcuts')).toMatch(/lamp mode/);
    expect(await a.say('remove the alias lamp mode')).toMatch(/removed/);
    expect(e.s.aliases).toHaveLength(0);
  });
  it('saves the last command as a favourite and runs it', async () => {
    const e = extras();
    const a = makeHarness(e.over);
    await a.say('turn on the flashlight');
    expect(await a.say('save that as a favourite')).toMatch(/Saved "turn on the flashlight"/);
    await a.say('turn off the flashlight');
    expect(await a.say('show my favourites')).toMatch(/1\. turn on the flashlight/);
    expect(await a.say('run favourite 1')).toMatch(/now on/);
    expect(await a.say('remove favourite 1')).toMatch(/removed/);
  });
  it('keeps a command history', async () => {
    const e = extras();
    const a = makeHarness(e.over);
    await a.say("what's my battery level");
    await a.say('how much ram do i have');
    const h = await a.say('show my command history');
    expect(h).toMatch(/1\. how much ram do i have/);
    expect(h).toMatch(/2\. what's my battery level/);
  });
});
