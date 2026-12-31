import { PermissionsAndroid } from 'react-native';
import { newReminder } from '../src/core/alfred/reminderManager';
import { NOW } from '../testUtils/alfredFixtures';

jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  getAppInfo: () => null,
}));

const mockNative = {
  status: null as null | Record<string, unknown>,
  schedule: { status: 'scheduled' } as Record<string, unknown>,
  scheduled: [] as unknown[][],
  cancelled: [] as string[],
  ids: [] as string[] | null,
  fired: [] as { id: string; firedAt: number; shown: boolean }[],
};
jest.mock('../src/native/alfredReminders', () => ({
  getReminderStatus: jest.fn(async () => (mockNative.status ? { ...mockNative.status } : null)),
  scheduleReminder: jest.fn(async (...a: unknown[]) => { mockNative.scheduled.push(a); return mockNative.schedule; }),
  cancelReminder: jest.fn(async (id: string) => { mockNative.cancelled.push(id); }),
  getScheduledIds: jest.fn(async () => mockNative.ids),
  getFiredReminders: jest.fn(async () => mockNative.fired),
  clearFiredReminders: jest.fn(async () => {}),
  openNotificationSettings: jest.fn(),
}));
jest.mock('../src/native/alfredVoice', () => ({ stopSpeaking: jest.fn() }));
for (const m of ['batteryInfo', 'bluetoothInfo', 'deviceInfo', 'gnss', 'hardwareTest', 'memoryInfo', 'nfcInfo', 'storageInfo']) jest.mock(`../src/native/${m}`, () => ({}));

const nav = { ready: true, routes: ['Dashboard', 'Hardware', 'Sensors', 'Tests', 'Tools', 'Settings'], navigated: [] as string[] };
jest.mock('../src/navigation/navigationRef', () => ({
  navigationRef: {
    isReady: () => nav.ready,
    getRootState: () => ({ routeNames: nav.routes }),
    navigate: (n: string) => { nav.navigated.push(n); },
  },
}));

import { ensureNotifications, navigateTo, resetNotificationMemory, scheduleWithPermission, syncReminders } from '../src/hooks/alfredRuntime';
import { findNavTarget } from '../src/core/alfred/intents';
import { useAlfredReminders, useAlfredUi } from '../src/store/alfredStores';
import { useMenuStore } from '../src/store/menuStore';

const reminder = () => newReminder({ title: 'Drink water', atMs: NOW + 3600000 }, NOW);
let request: jest.SpyInstance;

beforeEach(() => {
  resetNotificationMemory();
  mockNative.status = { sdk: 35, permissionRequired: true, permissionGranted: false, notificationsEnabled: false, channelBlocked: false, scheduledCount: 0 };
  mockNative.schedule = { status: 'scheduled' };
  mockNative.scheduled = [];
  mockNative.cancelled = [];
  mockNative.ids = [];
  mockNative.fired = [];
  nav.ready = true;
  nav.navigated = [];
  nav.routes = ['Dashboard', 'Hardware', 'Sensors', 'Tests', 'Tools', 'Settings'];
  useAlfredReminders.getState().set([]);
  useAlfredUi.setState({ open: true, section: 'chat' });
  useMenuStore.setState({ intent: null, open: false });
  request = jest.spyOn(PermissionsAndroid, 'request');
});
afterEach(() => jest.restoreAllMocks());

const grantOnAsk = () => request.mockImplementation(async () => {
  mockNative.status = { ...mockNative.status!, permissionGranted: true, notificationsEnabled: true };
  return 'granted' as never;
});

describe('Alfred notification permission', () => {
  it('asks Android 13+ for the Notifications permission when a reminder is saved, then schedules', async () => {
    grantOnAsk();
    expect(await scheduleWithPermission(reminder())).toBe('scheduled');
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('android.permission.POST_NOTIFICATIONS');
    expect(mockNative.scheduled).toHaveLength(1);
  });
  it('still sets the alarm when the permission is refused, and says notifications are not allowed', async () => {
    request.mockResolvedValue('denied' as never);
    expect(await scheduleWithPermission(reminder())).toBe('noPermission');
    expect(mockNative.scheduled).toHaveLength(1); // the reminder starts working if the user allows notifications later
  });
  it('does not keep re-asking after a refusal in the same session', async () => {
    request.mockResolvedValue('denied' as never);
    await scheduleWithPermission(reminder());
    await scheduleWithPermission(reminder());
    await scheduleWithPermission(reminder());
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('treats "never ask again" as blocked and does not ask again', async () => {
    request.mockResolvedValue('never_ask_again' as never);
    expect(await ensureNotifications()).toBe('denied');
    expect(await ensureNotifications()).toBe('denied');
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('does not ask on Android 12 and older, where notifications need no permission', async () => {
    mockNative.status = { sdk: 31, permissionRequired: false, permissionGranted: true, notificationsEnabled: true, channelBlocked: false, scheduledCount: 0 };
    expect(await scheduleWithPermission(reminder())).toBe('scheduled');
    expect(request).not.toHaveBeenCalled();
  });
  it('does not ask when permission is already granted', async () => {
    mockNative.status = { sdk: 35, permissionRequired: true, permissionGranted: true, notificationsEnabled: true, channelBlocked: false, scheduledCount: 0 };
    expect(await scheduleWithPermission(reminder())).toBe('scheduled');
    expect(request).not.toHaveBeenCalled();
  });
  it('reports notifications switched off in Android settings, or the channel blocked, without asking', async () => {
    mockNative.status = { sdk: 35, permissionRequired: true, permissionGranted: true, notificationsEnabled: false, channelBlocked: false, scheduledCount: 0 };
    expect(await scheduleWithPermission(reminder())).toBe('noPermission');
    mockNative.status = { sdk: 35, permissionRequired: true, permissionGranted: true, notificationsEnabled: true, channelBlocked: true, scheduledCount: 0 };
    expect(await scheduleWithPermission(reminder())).toBe('noPermission');
    expect(request).not.toHaveBeenCalled();
  });
  it('passes the failures of the native scheduler through honestly', async () => {
    mockNative.status = { sdk: 31, permissionRequired: false, permissionGranted: true, notificationsEnabled: true, channelBlocked: false, scheduledCount: 0 };
    mockNative.schedule = { status: 'past' };
    expect(await scheduleWithPermission(reminder())).toBe('past');
    mockNative.schedule = { status: 'failed' };
    expect(await scheduleWithPermission(reminder())).toBe('failed');
    mockNative.schedule = { status: 'unavailable' };
    expect(await scheduleWithPermission(reminder())).toBe('unavailable');
  });
  it('copes with a build that has no reminder module', async () => {
    mockNative.status = null;
    mockNative.schedule = { status: 'unavailable' };
    expect(await ensureNotifications()).toBe('unknown');
    expect(await scheduleWithPermission(reminder())).toBe('unavailable');
  });
  it('survives the permission call throwing', async () => {
    request.mockRejectedValue(new Error('boom'));
    expect(await scheduleWithPermission(reminder())).toBe('noPermission');
  });
});

describe('Alfred navigation uses the real routes', () => {
  it('switches to a registered tab and closes Alfred', () => {
    expect(navigateTo(findNavTarget('dashboard')!)).toBe('ok');
    expect(nav.navigated).toEqual(['Dashboard']);
    expect(useAlfredUi.getState().open).toBe(false);
  });
  it('sends a screen inside a tab through the existing menu intent', () => {
    expect(navigateTo(findNavTarget('gps analyzer')!)).toBe('ok');
    expect(nav.navigated).toEqual(['Tools']);
    expect(useMenuStore.getState().intent).toMatchObject({ kind: 'tool', id: 'gps' });
    expect(navigateTo(findNavTarget('battery screen')!)).toBe('ok');
    expect(useMenuStore.getState().intent).toMatchObject({ kind: 'hardware', id: 'battery' });
    expect(navigateTo(findNavTarget('privacy')!)).toBe('ok');
    expect(useMenuStore.getState().intent).toMatchObject({ kind: 'settings', id: 'privacy' });
    expect(navigateTo(findNavTarget('full diagnosis')!)).toBe('ok');
    expect(useMenuStore.getState().intent).toMatchObject({ kind: 'dashboard', id: 'diagnosis' });
  });
  it('opens Alfred\'s own sections without leaving Alfred', () => {
    expect(navigateTo(findNavTarget('daily routine')!)).toBe('ok');
    expect(useAlfredUi.getState()).toMatchObject({ open: true, section: 'routine' });
    expect(nav.navigated).toEqual([]);
  });
  it('says unavailable when the navigator is not ready or the route is not registered', () => {
    nav.ready = false;
    expect(navigateTo(findNavTarget('dashboard')!)).toBe('unavailable');
    nav.ready = true;
    nav.routes = ['Dashboard'];
    expect(navigateTo(findNavTarget('sensors')!)).toBe('unavailable');
    expect(nav.navigated).toEqual([]);
    expect(useAlfredUi.getState().open).toBe(true); // Alfred stays open when it could not go
  });
  it('refuses an unknown screen id even on a real tab', () => {
    expect(navigateTo({ type: 'tab', tab: 'Tools', kind: 'tool', id: 'warp', label: 'Warp' })).toBe('unavailable');
    expect(navigateTo({ type: 'tab', tab: 'Hardware', kind: 'hardware', id: 'gpu', label: 'GPU' })).toBe('unavailable');
    expect(nav.navigated).toEqual([]);
  });
  it('every tool and hardware screen Alfred can name is a real one', () => {
    for (const w of ['compass', 'leveler', 'morse', 'storage analyzer', 'network analyzer', 'charging analyzer', 'nfc analyzer', 'usb analyzer', 'bluetooth analyzer', 'cpu', 'memory', 'display', 'camera info', 'battery screen']) {
      const t = findNavTarget(w);
      expect(t).not.toBeNull();
      expect(navigateTo(t!)).toBe('ok');
    }
  });
});

describe('Alfred reminder sync', () => {
  it('sets a lost future reminder again and cancels alarms nobody wants', async () => {
    const lost = reminder();
    const kept = reminder();
    useAlfredReminders.getState().set([lost, kept]);
    mockNative.ids = [kept.id, 'orphan'];
    const r = await syncReminders(NOW);
    expect(r).toMatchObject({ rescheduled: 1, cancelled: 1 });
    expect(mockNative.scheduled.map(a => a[0])).toEqual([lost.id]);
    expect(mockNative.cancelled).toEqual(['orphan']);
  });
  it('does nothing when the reminder module is missing', async () => {
    mockNative.ids = null;
    expect(await syncReminders(NOW)).toBeNull();
    expect(mockNative.scheduled).toHaveLength(0);
  });
  it('is quiet when everything already agrees', async () => {
    const r = reminder();
    useAlfredReminders.getState().set([r]);
    mockNative.ids = [r.id];
    expect(await syncReminders(NOW)).toMatchObject({ rescheduled: 0, cancelled: 0, fired: 0 });
  });
});
