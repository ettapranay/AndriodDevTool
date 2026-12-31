import { findNavTarget, matchIntent, parseTaskDraft } from '../src/core/alfred/intents';
import { levenshtein, normalize, parseText, snapToken } from '../src/core/alfred/text';
import { NOW } from '../testUtils/alfredFixtures';

const id = (s: string) => matchIntent(parseText(s), NOW);

describe('Alfred text handling', () => {
  it('normalises case, punctuation and spoken variations', () => {
    expect(normalize("Turn ON the Flash Light!!")).toBe('turn on the flashlight');
    expect(normalize('Remind me at 8PM.')).toBe('remind me at 8 pm');
    expect(normalize('8 p.m.')).toBe('8 pm');
    expect(normalize("What's my battery?")).toBe('whats my battery');
    expect(normalize('at 8:30pm')).toBe('at 8:30 pm');
    expect(normalize('Remind me at eight pm')).toBe('remind me at 8 pm');
    expect(normalize('show tomorrow\'s tasks')).toBe('show tomorrow tasks');
  });
  it('strips the name and polite lead-ins', () => {
    expect(parseText('Alfred, please turn on the flashlight').text).toBe('turn on the flashlight');
    expect(parseText('Hey Alfred can you open the dashboard').text).toBe('open the dashboard');
    expect(parseText('Hello Alfred').tokens).toEqual(['hello']);
  });
  it('forgives small recognition slips in command words only', () => {
    expect(levenshtein('flashlite', 'flashlight')).toBe(3);
    expect(levenshtein('batery', 'battery')).toBe(1);
    expect(snapToken('flashlite')).toBe('flashlight');
    expect(snapToken('batery')).toBe('battery');
    expect(snapToken('bluetooh')).toBe('bluetooth');
    expect(snapToken('groceries')).toBe('groceries');
    expect(snapToken('change')).toBe('change'); // short, never corrected
    expect(parseText('Turn on the flashlite').tokens).toContain('flashlite'); // the user's own word is kept
  });
});

describe('Alfred intent recognition', () => {
  it.each([
    ['Hello Alfred', 'greeting'],
    ['hi', 'greeting'],
    ['Good morning', 'greeting'],
    ['thank you', 'thanks'],
    ['what can you do?', 'help'],
    ['help', 'help'],
    ['who are you', 'about'],
    ['bye', 'goodbye'],
    ['okay', 'ack'],
    ['stop talking', 'stopSpeaking'],
    ['', 'empty'],
    ['purple monkey dishwasher', 'unknown'],
  ])('"%s" -> %s', (text, want) => {
    expect(id(text).id).toBe(want);
  });

  it.each([
    ['Turn on the flashlight', 'on'],
    ['Switch on the torch', 'on'],
    ['please turn the flash light on', 'on'],
    ['Turn off the flashlight', 'off'],
    ['Switch off the torch', 'off'],
    ['Is my flashlight on?', 'status'],
    ['Toggle flashlight', 'toggle'],
    ['flashlite on', 'on'],
    ['flashlight', 'ask'],
  ])('flashlight "%s" -> %s', (text, mode) => {
    expect(id(text)).toMatchObject({ id: 'torch', args: { mode } });
  });

  it.each([
    ["What's my battery level?", 'level'],
    ['How much battery is left?', 'level'],
    ['Is my phone charging?', 'charging'],
    ["What's my battery temperature?", 'temperature'],
    ['how hot is my battery', 'temperature'],
    ['batery level', 'level'],
  ])('battery "%s" -> %s', (text, kind) => {
    expect(id(text)).toMatchObject({ id: 'battery', args: { kind } });
  });

  it.each([
    ['What phone am I using?', 'model'],
    ['How much RAM do I have?', 'ram'],
    ['How much storage is available?', 'storage'],
    ['Is Bluetooth enabled?', 'bluetooth'],
    ['Is NFC supported?', 'nfc'],
    ['Is GPS enabled?', 'gps'],
  ])('device "%s" -> %s', (text, kind) => {
    expect(id(text)).toMatchObject({ id: 'device', args: { kind } });
  });

  it.each([
    ['Open the dashboard', 'Dashboard'],
    ['go to hardware', 'Hardware'],
    ['open battery', 'Battery'],
    ['Open memory', 'Memory'],
    ['open the storage analyzer', 'Storage analyzer'],
    ['open network analyzer', 'Network analyzer'],
    ['open the GPS analyzer', 'GPS and GNSS analyzer'],
    ['Open bluetooth analyzer', 'Bluetooth analyzer'],
    ['open nfc analyzer', 'NFC analyzer'],
    ['open usb analyzer', 'USB & OTG analyzer'],
    ['open sensors', 'Sensors'],
    ['open tools', 'Tools'],
    ['open settings', 'Settings'],
    ['open privacy', 'Privacy'],
    ['open diagnosis', 'Full diagnosis'],
    ['open health history', 'Health history'],
    ['open the charging analyzer', 'Charging analyzer'],
    ['open my notes', 'Notes'],
    ['open daily routine', 'Daily Routine'],
    ['open alfred settings', 'Alfred settings'],
  ])('navigation "%s" -> %s', (text, label) => {
    const r = id(text);
    expect(r.id).toBe('nav');
    expect((r.args.target as { label: string }).label).toBe(label);
  });

  it('finds the longest screen name', () => {
    expect(findNavTarget('storage analyzer')).toMatchObject({ label: 'Storage analyzer' });
    expect(findNavTarget('storage')).toMatchObject({ label: 'Storage analyzer' });
    expect(findNavTarget('network')).toMatchObject({ label: 'Network' });
    expect(findNavTarget('nothing like that')).toBeNull();
  });

  it('answers an unknown screen name instead of guessing', () => {
    expect(id('open the warp drive')).toMatchObject({ id: 'nav', args: { target: null } });
  });

  it.each([
    ['Add a task', 'task.addPrompt'],
    ['create a new task', 'task.addPrompt'],
    ['Remind me to drink water', 'task.add'],
    ['Add buy groceries to my tasks', 'task.add'],
    ['I need to charge my phone at 8 PM', 'task.add'],
    ['Add a task to exercise tomorrow morning', 'task.add'],
    ['Remind me to call my friend tomorrow', 'task.add'],
    ['Show my tasks', 'task.list'],
    ['What do I need to do today?', 'task.list'],
    ['Show pending tasks', 'task.list'],
    ['Show completed tasks', 'task.list'],
    ['What is my next task?', 'task.list'],
    ["Show tomorrow's tasks", 'task.list'],
    ['How many tasks are pending?', 'task.list'],
    ['Mark drink water as completed', 'task.complete'],
    ['I finished my exercise', 'task.complete'],
    ['Complete my first task', 'task.complete'],
    ['Mark all tasks as completed', 'task.complete'],
    ['Move my exercise task to 6 PM', 'task.edit'],
    ['Change the priority of exercise to high', 'task.edit'],
    ['Delete my grocery task', 'delete'],
    ['Remove the first task', 'delete'],
    ['Delete completed tasks', 'task.deleteCompleted'],
  ])('task "%s" -> %s', (text, want) => {
    expect(id(text).id).toBe(want);
  });

  it.each([
    ['Create a note', 'note.addPrompt'],
    ['Note that I need to buy a new charger', 'note.add'],
    ['Save this as my shopping list', 'note.saveAs'],
    ['Show my notes', 'note.list'],
    ['Search my notes for charger', 'note.search'],
    ['Delete my shopping note', 'note.delete'],
    ['Read my last note', 'note.read'],
    ['favourite my shopping note', 'note.favourite'],
    ['add milk to my shopping note', 'note.append'],
  ])('note "%s" -> %s', (text, want) => {
    expect(id(text).id).toBe(want);
  });

  it.each([
    ['Set a reminder to call mom at 5 pm', 'reminder.add'],
    ['show my reminders', 'reminder.list'],
    ['cancel my water reminder', 'reminder.cancel'],
  ])('reminder "%s" -> %s', (text, want) => {
    expect(id(text).id).toBe(want);
  });

  it('asks about bare verbs instead of acting', () => {
    expect(id('delete').id).toBe('ask.delete');
    expect(id('add').id).toBe('ask.add');
    expect(id('open').id).toBe('ask.open');
  });

  it('does not take questions for tasks', () => {
    expect(id('I need to know my battery level').id).not.toBe('task.add');
  });
});

describe('Alfred task drafts', () => {
  const draft = (s: string) => {
    const p = parseText(s);
    const m = id(s);
    const slot = (m.args.slot as { tokens: string[]; snapped: string[] }) ?? { tokens: p.tokens, snapped: p.snapped };
    return parseTaskDraft(slot, NOW);
  };
  it('splits the title from the day and time and keeps the user\'s own words', () => {
    expect(draft('remind me to drink water tomorrow at 9 am')).toMatchObject({ title: 'drink water', date: '2026-12-31', time: '09:00' });
    expect(draft('I need to charge my phone at 8 PM')).toMatchObject({ title: 'charge my phone', date: '2026-12-30', time: '20:00' });
    expect(draft('add buy groceries to my tasks')).toMatchObject({ title: 'buy groceries', date: null, time: null, hadWhen: false });
  });
  it('reads priority and category when they are said', () => {
    expect(draft('add a task to submit report high priority in the work category')).toMatchObject({ title: 'submit report', priority: 'high', category: 'Work' });
    expect(draft('remind me to pay rent urgent')).toMatchObject({ title: 'pay rent', priority: 'high' });
    expect(draft('add a task call dentist low priority')).toMatchObject({ title: 'call dentist', priority: 'low' });
  });
  it('leaves priority empty when it is not said', () => {
    expect(draft('remind me to stretch')).toMatchObject({ priority: null, category: null });
  });
  it('flags a bare hour so Alfred asks AM or PM', () => {
    expect(draft('remind me to call mom at 8').needsMeridiem).toEqual({ hour: 8, minute: 0 });
  });
  it('does not turn a number in a title into a time', () => {
    expect(draft('remind me to buy 2 apples')).toMatchObject({ title: 'buy 2 apples', time: null });
  });
});
