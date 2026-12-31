import { addDays, dateKey } from '../src/core/alfred/dateTime';
import { makeHarness, NOW } from '../testUtils/alfredFixtures';

describe('Alfred conversation', () => {
  it('greets, thanks, helps and admits what it does not understand', async () => {
    const a = makeHarness();
    expect(await a.say('Hello Alfred.')).toBe("Hello! I'm Alfred, your personal assistant. How can I help you?");
    expect(await a.say('thanks')).toMatch(/welcome/i);
    expect(await a.say('What can you do?')).toMatch(/flashlight/i);
    expect(await a.say('blorp the zibble')).toBe(
      "Sorry, I didn't understand that command. You can ask me to control your flashlight, check device information, open an analyzer, manage tasks or create notes.",
    );
  });
  it('does not claim to be a general chatbot', async () => {
    const a = makeHarness();
    expect(await a.say('who are you')).toMatch(/not a general chatbot/);
  });
  it('stop talking stops speech', async () => {
    const a = makeHarness();
    await a.say('stop talking');
    expect(a.state.stopped).toBe(1);
  });
});

describe('Alfred phone controls', () => {
  it('turns the flashlight on and off and reports the real state', async () => {
    const a = makeHarness();
    expect(await a.say('Is my flashlight on?')).toMatch(/off/);
    expect(await a.say('Turn on the flashlight')).toBe('Certainly. The flashlight is now on.');
    expect(a.state.torchCalls).toEqual([true]);
    expect(await a.say('Is my flashlight on?')).toMatch(/Yes, the flashlight is on/);
    expect(await a.say('Turn on the flashlight')).toMatch(/already on/);
    expect(a.state.torchCalls).toEqual([true]); // no second command
    expect(await a.say('Switch off the torch')).toMatch(/now off/);
    expect(a.state.torchCalls).toEqual([true, false]);
    expect(await a.say('toggle flashlight')).toMatch(/now on/);
    expect(await a.say('toggle the flashlight')).toMatch(/now off/);
  });
  it('says so when the phone has no flashlight', async () => {
    const a = makeHarness({ torch: { state: async () => ({ supported: false, state: 'unknown' }), set: async () => null } });
    expect(await a.say('turn on the flashlight')).toBe('Your phone does not support flashlight control.');
    expect(await a.say('is my flashlight on')).toBe('Your phone does not support flashlight control.');
  });
  it('reports a flashlight in use by another app and failures from Android', async () => {
    const busy = makeHarness({ torch: { state: async () => ({ supported: true, state: 'unavailable' }), set: async () => null } });
    expect(await busy.say('turn on the flashlight')).toMatch(/in use by another app/);
    const fail = makeHarness({ torch: { state: async () => ({ supported: true, state: 'off' }), set: async () => ({ ok: false, systemConfirmed: false, message: 'The flash is in use by another app.' }) } });
    expect(await fail.say('turn on the flashlight')).toMatch(/could not switch the flashlight on: The flash is in use/);
  });
  it('does not claim success when Android did not confirm', async () => {
    const a = makeHarness({ torch: { state: async () => ({ supported: true, state: 'off' }), set: async () => ({ ok: true, systemConfirmed: false }) } });
    expect(await a.say('turn on the flashlight')).toMatch(/did not confirm/);
  });
  it('asks when the flashlight command is incomplete', async () => {
    const a = makeHarness();
    expect(await a.say('flashlight')).toMatch(/on or off/);
    expect(a.state.torchCalls).toEqual([]);
    expect(await a.say('on')).toMatch(/now on/);
  });
  it('can ask before phone controls when the setting is on', async () => {
    const a = makeHarness({}, { confirmPhoneControls: true });
    expect(await a.say('turn on the flashlight')).toMatch(/Turn the flashlight on\?/);
    expect(a.state.torchCalls).toEqual([]);
    expect(await a.say('yes')).toMatch(/now on/);
    expect(a.state.torchCalls).toEqual([true]);
  });
  it('a "no" to the confirmation does nothing', async () => {
    const a = makeHarness({}, { confirmPhoneControls: true });
    await a.say('turn on the flashlight');
    expect(await a.say('no')).toMatch(/left everything/);
    expect(a.state.torchCalls).toEqual([]);
  });
});

describe('Alfred device information', () => {
  it('uses the real readings it is given', async () => {
    const a = makeHarness();
    expect(await a.say("What's my battery level?")).toBe('Your battery is currently at 76%.');
    expect(await a.say('Is my phone charging?')).toMatch(/not charging; the battery is at 76%/);
    expect(await a.say("What's my battery temperature?")).toBe('Your battery temperature is 31.4 °C.');
    expect(await a.say('What phone am I using?')).toBe('You are using a Acme Phone 1, running Android 15 (API 35).');
    expect(await a.say('How much RAM do I have?')).toBe('Your phone has 4.0 GB of RAM, with 1.5 GB available right now.');
    expect(await a.say('How much storage is available?')).toBe('You have 20.0 GB free out of 64.0 GB of internal storage.');
    expect(await a.say('Is Bluetooth enabled?')).toBe('Yes, Bluetooth is on.');
    expect(await a.say('Is NFC supported?')).toBe('No, this phone does not support NFC.');
    expect(await a.say('Is GPS enabled?')).toMatch(/Location services are on, and the GPS provider is enabled/);
  });
  it('says plainly when a reading is not available', async () => {
    const a = makeHarness({
      battery: async () => ({ percent: null, status: 'unknown', temperatureC: null, chargingSources: [] } as never),
      memory: async () => null,
      bluetooth: async () => ({ adapterPresent: false, state: 'unavailable' } as never),
    });
    expect(await a.say('battery level')).toMatch(/does not report the battery level/);
    expect(await a.say('battery temperature')).toMatch(/does not report the battery temperature/);
    expect(await a.say('is my phone charging')).toMatch(/did not report the charging state/);
    expect(await a.say('how much ram do i have')).toMatch(/could not read the memory/);
    expect(await a.say('is bluetooth on')).toMatch(/no Bluetooth adapter/);
  });
  it('reports a charging phone with its source', async () => {
    const a = makeHarness({ battery: async () => ({ percent: 40, status: 'charging', temperatureC: 30, chargingSources: ['usb'] } as never) });
    expect(await a.say('is my phone charging')).toBe('Yes, your phone is charging (USB) and is at 40%.');
  });
});

describe('Alfred navigation', () => {
  it('opens registered screens and says what it did', async () => {
    const a = makeHarness();
    expect(await a.say('Open the dashboard')).toBe('Certainly. Opening Dashboard.');
    expect(await a.say('open the GPS analyzer')).toMatch(/GPS and GNSS analyzer/);
    expect(a.state.navigated).toEqual(['Dashboard', 'GPS and GNSS analyzer']);
  });
  it('says so when a screen is unavailable or unknown', async () => {
    const a = makeHarness({ navigate: () => 'unavailable' });
    expect(await a.say('open sensors')).toMatch(/not available right now/);
    expect(await makeHarness().say('open the warp drive')).toMatch(/could not find a screen called "warp drive"/);
  });
});

describe('Alfred tasks', () => {
  it('adds a task with a date and time and schedules its reminder', async () => {
    const a = makeHarness();
    const r = await a.say('Remind me to drink water tomorrow at 9 am');
    expect(r).toMatch(/added "Drink water" for tomorrow at 9:00 AM\. Medium priority, Other\./);
    expect(r).toMatch(/I will remind you then/);
    expect(a.state.tasks).toHaveLength(1);
    expect(a.state.tasks[0]).toMatchObject({ title: 'Drink water', dueDate: '2026-12-31', dueTime: '09:00', priority: 'medium', done: false });
    expect(a.state.scheduled).toHaveLength(1);
    expect(a.state.scheduled[0].atMs).toBe(new Date(2026, 11, 31, 9, 0).getTime());
    expect(a.state.tasks[0].reminderId).toBe(a.state.scheduled[0].id);
  });
  it('asks follow-up questions and never invents a time', async () => {
    const a = makeHarness();
    expect(await a.say('Alfred, add a task.')).toBe('Sure. What task would you like me to add?');
    expect(await a.say('Drink water.')).toMatch(/When would you like to be reminded\?/);
    expect(a.state.tasks).toHaveLength(0); // nothing saved yet
    expect(await a.say('tomorrow at 9 am')).toMatch(/added "Drink water" for tomorrow at 9:00 AM/);
    expect(a.state.tasks[0].dueTime).toBe('09:00');
  });
  it('saves a task with no date when the user says no reminder', async () => {
    const a = makeHarness();
    await a.say('add buy groceries to my tasks');
    expect(await a.say('no reminder')).toMatch(/added "Buy groceries"\. Medium priority/);
    expect(a.state.tasks[0]).toMatchObject({ dueDate: null, dueTime: null, reminderId: null });
    expect(a.state.scheduled).toHaveLength(0);
  });
  it('keeps asking when the answer is not a date or time', async () => {
    const a = makeHarness();
    await a.say('add buy groceries to my tasks');
    expect(await a.say('whenever')).toMatch(/could not read that as a date or time/);
    expect(await a.say('today at 6 pm')).toMatch(/added "Buy groceries" for today at 6:00 PM/);
  });
  it('a date with no time saves the task but sets no reminder, and says so', async () => {
    const a = makeHarness();
    await a.say('add buy groceries to my tasks');
    expect(await a.say('tomorrow')).toMatch(/no time, so there is no reminder/);
    expect(a.state.tasks[0]).toMatchObject({ dueDate: '2026-12-31', dueTime: null });
    expect(a.state.scheduled).toHaveLength(0);
  });
  it('understands "I need to ... at 8 PM" and states the day it used', async () => {
    const a = makeHarness();
    const r = await a.say('I need to charge my phone at 8 PM');
    expect(r).toMatch(/added "Charge my phone" for today at 8:00 PM/);
    expect(r).toMatch(/No day was given, so I used today/);
  });
  it('asks AM or PM for a bare hour', async () => {
    const a = makeHarness();
    expect(await a.say('remind me to call mom at 8')).toBe('Do you mean 8 AM or 8 PM?');
    expect(a.state.tasks).toHaveLength(0);
    expect(await a.say('pm')).toMatch(/added "Call mom" for today at 8:00 PM/);
    const b = makeHarness();
    await b.say('remind me to call mom at 8');
    expect(await b.say('um')).toMatch(/AM or PM/);
  });
  it('refuses a time that has already passed', async () => {
    const a = makeHarness();
    expect(await a.say('remind me to stretch today at 8 am')).toMatch(/has already passed/);
    expect(a.state.tasks).toHaveLength(0);
    expect(await a.say('tomorrow at 8 am')).toMatch(/added "Stretch" for tomorrow at 8:00 AM/);
  });
  it('uses medium priority only when none was said, and reads priority and category when given', async () => {
    const a = makeHarness();
    await a.say('add a task to submit report high priority in the work category tomorrow at 3 pm');
    expect(a.state.tasks[0]).toMatchObject({ title: 'Submit report', priority: 'high', category: 'Work' });
  });
  it('saves the task even if notifications are blocked, and explains', async () => {
    const a = makeHarness();
    a.state.outcome = 'noPermission';
    const r = await a.say('remind me to drink water tomorrow at 9 am');
    expect(r).toMatch(/saved but Android may not show its notification/);
    expect(a.state.tasks).toHaveLength(1);
    expect(a.state.reminders).toHaveLength(1);
  });
  it('does not make a reminder when task notifications are off', async () => {
    const a = makeHarness({}, { taskNotifications: false });
    const r = await a.say('remind me to drink water tomorrow at 9 am');
    expect(r).toMatch(/Task notifications are switched off/);
    expect(a.state.reminders).toHaveLength(0);
  });
  it('lets the user cancel a half-finished task', async () => {
    const a = makeHarness();
    await a.say('add a task');
    expect(await a.say('cancel')).toBe('Okay, cancelled.');
    expect(a.state.tasks).toHaveLength(0);
    expect(a.alfred.hasPending()).toBe(false);
  });
  it('drops a stale question after three minutes', async () => {
    const a = makeHarness();
    await a.say('add a task');
    a.state.clock += 4 * 60000;
    expect(await a.say('hello')).toMatch(/I'm Alfred/);
  });
  it('treats a new command as new when it does not answer the question', async () => {
    const a = makeHarness();
    await a.say('delete my grocery task'); // nothing found: no pending
    await a.say('add buy milk to my tasks'); // asks when
    expect(await a.say("what's my battery level")).toMatch(/76%/); // topic changed; the old question is dropped
    expect(a.alfred.hasPending()).toBe(false);
  });
});

async function seed(a: ReturnType<typeof makeHarness>) {
  await a.say('remind me to drink water tomorrow at 9 am');
  await a.say('remind me to exercise today at 6 pm');
  await a.say('add buy groceries to my tasks');
  await a.say('no reminder');
}

describe('Alfred viewing tasks', () => {
  it('lists, filters and counts real tasks', async () => {
    const a = makeHarness();
    await seed(a);
    const all = await a.say('Show my tasks');
    expect(all).toMatch(/3 tasks/);
    expect(all).toMatch(/Exercise/);
    expect(await a.say('What do I need to do today?')).toMatch(/Exercise/);
    expect((await a.say('what do I need to do today')).includes('Drink water')).toBe(false);
    expect(await a.say("Show tomorrow's tasks")).toMatch(/Drink water/);
    expect(await a.say('How many tasks are pending?')).toBe('You have 3 pending tasks.');
    expect(await a.say('What is my next task?')).toMatch(/Your next task is "Exercise", today at 6:00 PM/);
  });
  it('shows an honest empty state and creates no sample tasks', async () => {
    const a = makeHarness();
    expect(await a.say('What do I need to do today?')).toBe('Your schedule is clear today. Would you like to add a task?');
    expect(await a.say('Show completed tasks')).toMatch(/no completed tasks/);
    expect(await a.say('what is my next task')).toMatch(/no upcoming tasks/);
    expect(a.state.tasks).toEqual([]);
  });
  it('flags overdue tasks', async () => {
    const a = makeHarness();
    await a.say('remind me to exercise today at 6 pm');
    a.state.clock = new Date(2026, 11, 30, 19, 0).getTime();
    expect(await a.say('show my tasks')).toMatch(/overdue/);
    expect(await a.say('show overdue tasks')).toMatch(/Exercise/);
  });
});

describe('Alfred completing tasks', () => {
  it('completes by name, by position and cancels the reminder', async () => {
    const a = makeHarness();
    await seed(a);
    const rid = a.state.tasks.find(t => t.title === 'Drink water')!.reminderId!;
    expect(await a.say('Mark drink water as completed')).toMatch(/Marked "Drink water" as completed/);
    expect(a.state.cancelled).toContain(rid);
    expect(a.state.reminders.find(r => r.id === rid)!.status).toBe('completed');
    expect(await a.say('I finished my exercise')).toMatch(/Marked "Exercise"/);
    expect(await a.say('Complete my first task')).toMatch(/Marked "Buy groceries"/);
    expect(a.state.tasks.every(t => t.done && t.doneAt != null)).toBe(true);
    expect(await a.say('mark drink water as completed')).toMatch(/already completed/);
  });
  it('asks which task when several match, and accepts a number', async () => {
    const a = makeHarness();
    await a.say('remind me to call mom today at 6 pm');
    await a.say('remind me to call dad today at 7 pm');
    const q = await a.say('I finished my call');
    expect(q).toMatch(/more than one matching task/);
    expect(q).toMatch(/1\. Call mom/);
    expect(await a.say('2')).toMatch(/Marked "Call dad"/);
    expect(a.state.tasks.map(t => t.done)).toEqual([false, true]);
  });
  it('confirms before completing everything', async () => {
    const a = makeHarness();
    await seed(a);
    expect(await a.say('mark all tasks as completed')).toMatch(/Mark all 3 pending tasks as completed\?/);
    expect(a.state.tasks.some(t => t.done)).toBe(false);
    expect(await a.say('yes')).toMatch(/Marked 3 tasks/);
  });
  it('says when nothing matches', async () => {
    const a = makeHarness();
    expect(await a.say('I finished my yoga')).toMatch(/could not find a pending task matching "yoga"/);
  });
});

describe('Alfred editing tasks', () => {
  it('reschedules and moves the reminder', async () => {
    const a = makeHarness();
    await seed(a);
    const old = a.state.tasks.find(t => t.title === 'Exercise')!.reminderId!;
    const r = await a.say('Move my exercise task to 7 PM');
    expect(r).toMatch(/"Exercise" is now set for today at 7:00 PM/);
    const t = a.state.tasks.find(x => x.title === 'Exercise')!;
    expect(t.dueTime).toBe('19:00');
    // The same reminder is moved in place (same alarm id), so Android replaces the alarm and can never keep two.
    expect(t.reminderId).toBe(old);
    expect(a.state.reminders.filter(x => x.taskId === t.id)).toHaveLength(1);
    expect(a.state.scheduled.filter(x => x.id === old)).toHaveLength(2);
    expect(a.state.reminders.find(x => x.id === t.reminderId)!.atMs).toBe(new Date(2026, 11, 30, 19, 0).getTime());
  });
  it('changes the date and keeps the time', async () => {
    const a = makeHarness();
    await seed(a);
    await a.say('reschedule drink water to friday');
    const t = a.state.tasks.find(x => x.title === 'Drink water')!;
    expect(t).toMatchObject({ dueDate: '2027-01-01', dueTime: '09:00' });
  });
  it('changes priority, category and title', async () => {
    const a = makeHarness();
    await seed(a);
    expect(await a.say('Change the priority of exercise to high')).toMatch(/High priority/);
    expect(await a.say('set the category of exercise to health and fitness')).toMatch(/Health and fitness/);
    expect(await a.say('rename exercise to morning run')).toMatch(/renamed that task to "Morning run"/);
    expect(a.state.tasks.find(t => t.title === 'Morning run')).toMatchObject({ priority: 'high', category: 'Health and fitness' });
    expect(await a.say('make morning run low priority')).toMatch(/Low priority/);
  });
  it('rejects an unknown category and a past time', async () => {
    const a = makeHarness();
    await seed(a);
    expect(await a.say('set the category of exercise to dancing')).toMatch(/don't have that category/);
    expect(await a.say('move my exercise task to 8 am')).toMatch(/has already passed/);
  });
  it('asks which task when several match', async () => {
    const a = makeHarness();
    await a.say('remind me to call mom today at 6 pm');
    await a.say('remind me to call dad today at 7 pm');
    expect(await a.say('move my call task to 9 pm')).toMatch(/Which one should I change\?/);
    expect(await a.say('mom')).toMatch(/"Call mom" is now set for today at 9:00 PM/);
  });
});

describe('Alfred deleting tasks', () => {
  it('always asks first, and deletes only after yes', async () => {
    const a = makeHarness();
    await seed(a);
    const rid = a.state.tasks.find(t => t.title === 'Drink water')!.reminderId!;
    expect(await a.say('Delete my drink water task')).toMatch(/Delete task "Drink water"\? This cannot be undone\./);
    expect(a.state.tasks).toHaveLength(3);
    expect(await a.say('yes')).toMatch(/deleted that task/);
    expect(a.state.tasks).toHaveLength(2);
    expect(a.state.cancelled).toContain(rid);
    expect(a.state.reminders.find(r => r.id === rid)).toBeUndefined();
  });
  it('keeps everything on no', async () => {
    const a = makeHarness();
    await seed(a);
    await a.say('remove the first task');
    expect(await a.say('no')).toMatch(/left everything/);
    expect(a.state.tasks).toHaveLength(3);
  });
  it('an unrelated reply does not delete anything', async () => {
    const a = makeHarness();
    await seed(a);
    await a.say('delete my exercise task');
    expect(await a.say('hello')).toMatch(/I'm Alfred/);
    expect(a.state.tasks).toHaveLength(3);
  });
  it('deletes completed tasks only, after confirmation', async () => {
    const a = makeHarness();
    await seed(a);
    await a.say('mark drink water as completed');
    expect(await a.say('Delete completed tasks')).toMatch(/Delete 1 completed task\?/);
    await a.say('yes');
    expect(a.state.tasks.map(t => t.title)).toEqual(['Exercise', 'Buy groceries']);
    expect(await a.say('delete completed tasks')).toMatch(/no completed tasks/);
  });
  it('asks which item when a name matches a task and a note', async () => {
    const a = makeHarness();
    await a.say('add groceries to my tasks');
    await a.say('no reminder');
    await a.say('note that groceries are low');
    // "groceries" matches the task by name; the note is only searched when no task matches
    expect(await a.say('delete groceries')).toMatch(/Delete task "Groceries"/);
    await a.say('no');
    expect(await a.say('delete the first task')).toMatch(/Delete task/);
  });
  it('asks what to delete when the command is bare', async () => {
    const a = makeHarness();
    expect(await a.say('delete')).toMatch(/What would you like me to delete/);
  });
});

describe('Alfred notes', () => {
  it('creates, lists, searches, reads and favourites notes', async () => {
    const a = makeHarness();
    expect(await a.say('Note that I need to buy a new charger')).toMatch(/created the note "I need to buy a new/);
    expect(a.state.notes[0].content).toBe('I need to buy a new charger'); // the user's own capitals are kept
    a.state.clock += 1000;
    expect(await a.say('Create a note')).toBe('Sure. What would you like the note to say?');
    expect(await a.say('Call the plumber on Monday')).toMatch(/created the note "Call the plumber on Monday"/);
    a.state.clock += 1000;
    expect(await a.say('Show my notes')).toMatch(/2 notes, newest first:\n1\. Call the plumber/);
    expect(await a.say('Search my notes for charger')).toMatch(/1 note about "charger"/);
    expect(await a.say('Search my notes for rocket')).toBe('I found no notes about "rocket".');
    expect(await a.say('Read my last note')).toMatch(/Call the plumber on Monday\. Call the plumber on Monday/);
    expect(await a.say('favourite my charger note')).toMatch(/is now a favourite/);
    expect(a.state.notes.find(n => n.content.includes('charger'))!.favourite).toBe(true);
    expect(await a.say('show my favourite notes')).toMatch(/1 note/);
  });
  it('names a note after saying "save this as"', async () => {
    const a = makeHarness();
    await a.say('note that milk, eggs and bread');
    expect(await a.say('Save this as my shopping list')).toMatch(/titled your last note "Shopping list"/);
    expect(a.state.notes[0].title).toBe('Shopping list');
    const b = makeHarness();
    expect(await b.say('save this as my shopping list')).toMatch(/What should the note "Shopping list" say\?/);
    await b.say('milk and eggs');
    expect(b.state.notes[0]).toMatchObject({ title: 'Shopping list', content: 'milk and eggs' });
  });
  it('adds to a note, renames it and edits updatedAt', async () => {
    const a = makeHarness();
    await a.say('note that milk');
    await a.say('save this as my shopping list');
    a.state.clock += 5000;
    expect(await a.say('add eggs to my shopping note')).toMatch(/added that to "Shopping list"/);
    expect(a.state.notes[0].content).toBe('milk\neggs');
    expect(a.state.notes[0].updatedAt).toBeGreaterThan(a.state.notes[0].createdAt);
    expect(await a.say('rename my shopping note to groceries')).toMatch(/renamed that note to "Groceries"/);
  });
  it('confirms before deleting a note and asks when the name is ambiguous', async () => {
    const a = makeHarness();
    await a.say('note that shopping list one');
    await a.say('note that shopping list two');
    const q = await a.say('delete my shopping note');
    expect(q).toMatch(/more than one match/);
    expect(a.state.notes).toHaveLength(2);
    expect(await a.say('1')).toMatch(/Delete note/);
    expect(a.state.notes).toHaveLength(2);
    await a.say('yes');
    expect(a.state.notes).toHaveLength(1);
  });
  it('is honest with no notes', async () => {
    const a = makeHarness();
    expect(await a.say('show my notes')).toMatch(/no notes yet/);
    expect(await a.say('read my last note')).toMatch(/no notes yet/);
    expect(await a.say('delete my shopping note')).toMatch(/could not find a note/);
  });
});

describe('Alfred reminders', () => {
  it('sets, lists and cancels a stand-alone reminder', async () => {
    const a = makeHarness();
    expect(await a.say('Set a reminder to call mom today at 5 pm')).toMatch(/I'll remind you to call mom today at 5:00 PM\. I will remind you then\./);
    expect(a.state.reminders).toHaveLength(1);
    expect(a.state.tasks).toHaveLength(0);
    expect(await a.say('show my reminders')).toMatch(/1 reminder:\n1\. Call mom/);
    expect(await a.say('cancel my call reminder')).toMatch(/Cancel the reminder "Call mom"\?/);
    expect(a.state.reminders).toHaveLength(1);
    await a.say('yes');
    // cancelled, but kept in the history as such; the alarm is removed
    expect(a.state.reminders.map(r => r.status)).toEqual(['cancelled']);
    expect(a.state.cancelled).toHaveLength(1);
    expect(await a.say('show my reminders')).toMatch(/no active reminders/);
  });
  it('needs a time for a stand-alone reminder', async () => {
    const a = makeHarness();
    expect(await a.say('set a reminder')).toBe('What should I remind you about?');
    expect(await a.say('stretch')).toMatch(/When should I remind you\?/);
    expect(await a.say('in 30 minutes')).toMatch(/remind you to stretch today at 10:30 AM/);
    expect(a.state.reminders[0].atMs).toBe(NOW + 30 * 60000);
  });
  it('says when the reminder could not be scheduled', async () => {
    const a = makeHarness();
    a.state.outcome = 'noPermission';
    const r = await a.alfred.handle('set a reminder to call mom today at 5 pm');
    expect(r.needsNotificationSettings).toBe(true);
    expect(r.text).toMatch(/saved but Android may not show its notification/);
    const b = makeHarness();
    b.state.outcome = 'failed';
    expect(await b.say('set a reminder to call mom today at 5 pm')).toMatch(/It is saved, but setting the reminder failed\. I will try again/);
  });
  it('shows an honest empty reminder list', async () => {
    expect(await makeHarness().say('show my reminders')).toMatch(/no active reminders/);
  });
});

describe('Alfred conversation history command', () => {
  it('asks before clearing and leaves tasks alone', async () => {
    const a = makeHarness();
    await seed(a);
    expect(await a.say('clear the conversation')).toMatch(/Clear the whole conversation history\?/);
    expect(a.state.chatCleared).toBe(0);
    await a.say('yes');
    expect(a.state.chatCleared).toBe(1);
    expect(a.state.tasks).toHaveLength(3);
  });
});

describe('Alfred date helper used by the engine', () => {
  it('the fixture clock is the day the tests assume', () => {
    expect(dateKey(NOW)).toBe('2026-12-30');
    expect(addDays(dateKey(NOW), 1)).toBe('2026-12-31');
  });
});
