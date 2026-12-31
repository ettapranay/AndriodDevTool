import { newReminder } from '../src/core/alfred/reminderManager';
import { newTask } from '../src/core/alfred/taskManager';
import { commandLabel, daySummaryLine, greetingFor, greetingLine, groupReminders, relativeTime, replyKind, taskStatus, tasksForFilter, voiceUiState } from '../src/core/alfred/uiModel';
import { tabBarLayout } from '../src/navigation/responsiveNavigation';
import { BREAKPOINTS, describeWindow, windowClassOf } from '../src/theme/responsive';
import { dateKey } from '../src/core/alfred/dateTime';

const NOW = new Date(2026, 5, 10, 14, 0).getTime();
const day = (n: number) => dateKey(NOW + n * 86400000);
const mk = (title: string, dueDate: string | null, dueTime: string | null = null) => newTask({ title, dueDate, dueTime } as never, NOW);

describe('window classes', () => {
  test.each([[360, 'compact'], [411, 'compact'], [599, 'compact'], [600, 'medium'], [839, 'medium'], [840, 'expanded'], [1280, 'expanded']])('%i dp is %s', (w, c) => {
    expect(windowClassOf(w)).toBe(c);
  });
  test('breakpoints', () => expect(BREAKPOINTS).toEqual({ medium: 600, expanded: 840 }));
  test('portrait vs landscape and columns', () => {
    expect(describeWindow(411, 900, 1)).toMatchObject({ cls: 'compact', isLandscape: false, isWide: false, columns: 1 });
    expect(describeWindow(900, 411, 1)).toMatchObject({ cls: 'expanded', isLandscape: true, isWide: true, columns: 3 });
    expect(describeWindow(700, 1000, 1).columns).toBe(2);
  });
  test('large font uses fewer columns and flags largeText', () => {
    expect(describeWindow(1000, 700, 2)).toMatchObject({ columns: 2, largeText: true });
    expect(describeWindow(360, 800, 2).columns).toBe(1);
  });
  test('navigation follows the window after a resize', () => {
    expect(tabBarLayout(windowClassOf(411)).tabBarPosition).toBe('bottom');
    expect(tabBarLayout(windowClassOf(900)).tabBarPosition).toBe('left');
    expect(tabBarLayout(windowClassOf(700)).tabBarLabelPosition).toBe('below-icon');
    expect(tabBarLayout(windowClassOf(411)).tabBarLabelPosition).toBeUndefined();
    // a landscape phone (820 x 360) is wide but too short for six rail items
    expect(tabBarLayout(windowClassOf(820), 360).tabBarPosition).toBe('bottom');
    expect(tabBarLayout(windowClassOf(820), 800).tabBarPosition).toBe('left');
  });
});

describe('uiModel', () => {
  test('greeting', () => {
    expect(greetingFor(NOW)).toBe('Good afternoon');
    expect(greetingFor(new Date(2026, 5, 10, 8).getTime())).toBe('Good morning');
    expect(greetingLine(NOW)).toBe('Good afternoon! How can I help you today?');
  });
  test('task status and filters', () => {
    const overdue = mk('a', day(-1), '08:00');
    const today = mk('b', day(0), '20:00');
    const later = mk('c', day(3));
    const none = mk('d', null);
    const done = { ...mk('e', day(0)), done: true, doneAt: NOW };
    const all = [overdue, today, later, none, done];
    expect(taskStatus(overdue, NOW)).toBe('overdue');
    expect(taskStatus(today, NOW)).toBe('today');
    expect(taskStatus(later, NOW)).toBe('upcoming');
    expect(taskStatus(none, NOW)).toBe('someday');
    expect(taskStatus(done, NOW)).toBe('completed');
    const titles = (f: Parameters<typeof tasksForFilter>[1]) => tasksForFilter(all, f, day(0), NOW).map(x => x.title).sort();
    expect(titles('overdue')).toEqual(['A']);
    expect(titles('upcoming')).toEqual(['C']);
    expect(titles('completed')).toEqual(['E']);
    expect(titles('today')).toEqual(['B', 'E']);
  });
  test('reminder groups', () => {
    const up = newReminder({ title: 'u', atMs: NOW + 3600000 }, NOW);
    const past = { ...newReminder({ title: 'p', atMs: NOW - 3600000 }, NOW), status: 'fired' as const };
    const done = { ...newReminder({ title: 'd', atMs: NOW - 7200000 }, NOW), status: 'completed' as const };
    const g = groupReminders([up, past, done], NOW);
    expect(g.upcoming.map(r => r.title)).toEqual(['u']);
    expect(g.past.map(r => r.title)).toEqual(['p']);
    expect(g.done.map(r => r.title)).toEqual(['d']);
  });
  test('relative time', () => {
    expect(relativeTime(NOW - 1000, NOW)).toBe('Just now');
    expect(relativeTime(NOW - 12 * 60000, NOW)).toBe('12 min ago');
    expect(relativeTime(NOW - 3 * 3600000, NOW)).toBe('3 h ago');
    expect(relativeTime(NOW - 86400000, NOW)).toBe('Yesterday');
  });
  test('command label, summary, reply kind', () => {
    expect(commandLabel('torch.on')).toBe('Executing flashlight command…');
    expect(commandLabel('chat.hello')).toBeNull();
    expect(daySummaryLine(0, 0, 0)).toBe('Your schedule is clear today.');
    expect(daySummaryLine(3, 2, 1)).toBe('3 tasks today · 2 pending · 1 overdue');
    expect(replyKind('Sure', { confirm: true })).toBe('confirm');
    expect(replyKind('Sorry, I did not get that', {})).toBe('error');
    expect(replyKind('Flashlight is on', { command: true })).toBe('command');
    expect(replyKind('Hello', {})).toBe('text');
  });
  test('voice states', () => {
    const v = { requestingMic: false, listenState: 'idle' as const, speaking: false, notice: null, cancelled: false, partial: '' };
    expect(voiceUiState(v, false, null).state).toBe('idle');
    expect(voiceUiState({ ...v, requestingMic: true }, false, null).state).toBe('requesting');
    expect(voiceUiState({ ...v, listenState: 'listening' }, false, null).state).toBe('listening');
    expect(voiceUiState({ ...v, listenState: 'processing' }, false, null).state).toBe('processing');
    expect(voiceUiState(v, true, 'Executing flashlight command…')).toEqual({ state: 'executing', label: 'Executing flashlight command…' });
    expect(voiceUiState({ ...v, speaking: true }, false, null).state).toBe('speaking');
    expect(voiceUiState({ ...v, notice: 'Mic denied' }, false, null).state).toBe('error');
    expect(voiceUiState({ ...v, cancelled: true }, false, null).state).toBe('cancelled');
  });
});
