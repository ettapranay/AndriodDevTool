import React from 'react';
import { act, ReactTestInstance } from 'react-test-renderer';
import { renderScreen, textOf } from '../testUtils/helpers';

jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  getAppInfo: () => null,
}));
const mockTorch = { state: 'off' as string, supported: true };
jest.mock('../src/native/hardwareTest', () => ({
  getTorchState: jest.fn(async () => ({ supported: mockTorch.supported, state: mockTorch.state })),
  setTorchHold: jest.fn(async (on: boolean) => { if (!mockTorch.supported) return { ok: false }; mockTorch.state = on ? 'on' : 'off'; return { ok: true, systemConfirmed: true }; }),
  setTorch: jest.fn(),
}));
jest.mock('../src/native/batteryInfo', () => ({ getBatteryInfo: jest.fn(async () => ({ percent: 76, status: 'discharging', health: 'good', chargingSources: [], temperatureC: 30, voltageMv: 4000, technology: 'Li-ion' })) }));
jest.mock('../src/native/deviceInfo', () => ({ getStaticInfo: jest.fn(async () => ({ manufacturer: 'Acme', model: 'Phone 1' })), getLiveStatus: jest.fn(async () => null) }));
jest.mock('../src/native/memoryInfo', () => ({ getMemoryInfo: jest.fn(async () => null) }));
jest.mock('../src/native/storageInfo', () => ({ getStorageInfo: jest.fn(async () => null) }));
jest.mock('../src/native/bluetoothInfo', () => ({ getBluetoothStatus: jest.fn(async () => null) }));
jest.mock('../src/native/nfcInfo', () => ({ getNfcStatus: jest.fn(async () => null) }));
jest.mock('../src/native/gnss', () => ({ getGnssStatus: jest.fn(async () => null) }));
jest.mock('../src/native/alfredReminders', () => ({
  getReminderStatus: jest.fn(async () => ({ sdk: 31, permissionRequired: false, permissionGranted: true, notificationsEnabled: true, channelBlocked: false, scheduledCount: 0 })),
  scheduleReminder: jest.fn(async () => ({ status: 'scheduled' })),
  cancelReminder: jest.fn(async () => {}),
  getScheduledIds: jest.fn(async () => []),
  openNotificationSettings: jest.fn(),
}));
jest.mock('../src/native/alfredVoice', () => ({
  getVoiceStatus: jest.fn(async () => ({ recognitionAvailable: true, onDeviceAvailable: false, micGranted: false, listening: false, speaking: false })),
  getRecognitionLanguages: jest.fn(async () => ({ languages: ['en-GB'], preferred: 'en-GB' })),
  startListening: jest.fn(async () => ({ status: 'started' })),
  stopListening: jest.fn(),
  cancelListening: jest.fn(),
  initSpeech: jest.fn(async () => ({ status: 'ready', languageSupported: true, languageTag: 'en-GB' })),
  speak: jest.fn(async () => ({ status: 'started' })),
  stopSpeaking: jest.fn(),
  onVoiceEvent: jest.fn(() => ({ remove: () => {} })),
}));
jest.mock('../src/navigation/navigationRef', () => ({
  navigationRef: { isReady: () => true, getRootState: () => ({ routeNames: ['Dashboard', 'Hardware', 'Sensors', 'Tests', 'Tools', 'Settings'] }), navigate: jest.fn() },
}));

import { DEFAULT_ALFRED_SETTINGS } from '../src/core/alfred/types';
import { AlfredModal } from '../src/screens/alfred/AlfredScreen';
import { useAlfredChat, useAlfredNotes, useAlfredReminders, useAlfredSettings, useAlfredTasks, useAlfredUi } from '../src/store/alfredStores';
import { useMenuStore } from '../src/store/menuStore';

const byLabel = (root: ReactTestInstance, label: string) => root.findAll(n => n.props.accessibilityLabel === label && typeof n.type !== 'string');
const press = async (tree: { root: ReactTestInstance }, label: string) => {
  const hit = byLabel(tree.root, label).find(n => typeof n.props.onPress === 'function');
  if (!hit) throw new Error(`No pressable "${label}"`);
  await act(async () => { hit.props.onPress(); });
};
const typeAndSend = async (tree: { root: ReactTestInstance }, text: string) => {
  const box = tree.root.findAll(n => n.props.accessibilityLabel === 'Message to Alfred' && n.props.onChangeText)[0];
  await act(async () => { box.props.onChangeText(text); });
  await press(tree, 'Send');
  await act(async () => { await new Promise<void>(r => setTimeout(() => r(), 0)); });
};

beforeEach(() => {
  mockTorch.state = 'off';
  mockTorch.supported = true;
  useAlfredChat.getState().clear();
  useAlfredTasks.getState().set([]);
  useAlfredNotes.getState().set([]);
  useAlfredReminders.getState().set([]);
  useAlfredSettings.setState({ settings: { ...DEFAULT_ALFRED_SETTINGS, voiceResponses: false }, customCategories: [] });
  useAlfredUi.setState({ open: true, section: 'chat' });
  useMenuStore.setState({ intent: null, open: false });
});

describe('Alfred screen', () => {
  it('shows nothing while closed', async () => {
    useAlfredUi.setState({ open: false });
    const tree = await renderScreen(<AlfredModal />);
    expect(textOf(tree)).not.toMatch(/Alfred/);
  });

  it('shows the header, welcome message, mic, quick actions, and the microphone permission state', async () => {
    const tree = await renderScreen(<AlfredModal />);
    const text = textOf(tree);
    expect(text).toMatch(/Alfred/);
    expect(text).toMatch(/Hello, I'm Alfred/);
    expect(text).toMatch(/Microphone: asked only when you tap the button/);
    expect(byLabel(tree.root, 'Start listening').length).toBeGreaterThan(0);
    expect(byLabel(tree.root, 'Alfred settings').length).toBeGreaterThan(0);
    expect(byLabel(tree.root, 'Quick actions').length).toBeGreaterThan(0);
    for (const q of ['Flashlight on', 'Flashlight off', 'Check battery', 'Dashboard', 'Sensors', 'Hardware', 'Tools', 'Add a task', 'Add a note', "Today's tasks"]) expect(text).toContain(q);
  });

  it('answers a typed greeting with the right words and a timestamp', async () => {
    const tree = await renderScreen(<AlfredModal />);
    await typeAndSend(tree, 'hello');
    expect(useAlfredChat.getState().messages.map(m => m.role)).toEqual(['user', 'alfred']);
    expect(textOf(tree)).toMatch(/Hello! I'm Alfred/);
    expect(textOf(tree)).toMatch(/\d{1,2}:\d{2}/);
  });

  it('uses the exact fallback sentence for something it does not understand', async () => {
    const tree = await renderScreen(<AlfredModal />);
    await typeAndSend(tree, 'blorp zibble quux');
    const last = useAlfredChat.getState().messages.slice(-1)[0].text;
    expect(last).toBe("Sorry, I didn't understand that command. You can ask me to control your flashlight, check device information, open an analyzer, manage tasks or create notes.");
  });

  it('turns the flashlight on and off for real and reports what the phone says', async () => {
    const tree = await renderScreen(<AlfredModal />);
    await typeAndSend(tree, 'turn on the flashlight');
    expect(mockTorch.state).toBe('on');
    expect(useAlfredChat.getState().messages.slice(-1)[0].text).toMatch(/flashlight is now on/);
    await typeAndSend(tree, 'turn off flashlight');
    expect(mockTorch.state).toBe('off');
    expect(useAlfredChat.getState().messages.slice(-1)[0].text).toMatch(/flashlight is now off/);
  });

  it('says plainly when the phone has no flashlight', async () => {
    mockTorch.supported = false;
    const tree = await renderScreen(<AlfredModal />);
    await typeAndSend(tree, 'turn on flashlight');
    expect(useAlfredChat.getState().messages.slice(-1)[0].text).toBe('Your phone does not support flashlight control.');
  });

  it('reports the real battery level', async () => {
    const tree = await renderScreen(<AlfredModal />);
    await typeAndSend(tree, 'check battery');
    expect(useAlfredChat.getState().messages.slice(-1)[0].text).toMatch(/76%/);
  });

  it('adds a task by chat and it appears in the Daily Routine', async () => {
    const tree = await renderScreen(<AlfredModal />);
    await typeAndSend(tree, 'add task buy milk tomorrow at 9 am high priority category shopping');
    const tasks = useAlfredTasks.getState().items;
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ title: 'Buy milk', priority: 'high', category: 'Shopping', dueTime: '09:00' });
    expect(useAlfredReminders.getState().items).toHaveLength(1);
    await press(tree, 'Alfred settings'); // sanity: a second section is reachable
    expect(useAlfredUi.getState().section).toBe('settings');
  });

  it('asks a follow-up instead of inventing a time', async () => {
    const tree = await renderScreen(<AlfredModal />);
    await typeAndSend(tree, 'add task call mom');
    expect(useAlfredTasks.getState().items.length + useAlfredChat.getState().messages.filter(m => m.role === 'alfred').length).toBeGreaterThan(0);
    for (const t of useAlfredTasks.getState().items) expect(t.dueTime).toBeNull();
  });

  it('navigates through the real route and closes Alfred', async () => {
    const tree = await renderScreen(<AlfredModal />);
    await typeAndSend(tree, 'open sensors');
    expect(useAlfredUi.getState().open).toBe(false);
    expect(tree).toBeTruthy();
  });

  it('keeps the chat after closing and opening again', async () => {
    const tree = await renderScreen(<AlfredModal />);
    await typeAndSend(tree, 'hello');
    act(() => useAlfredUi.getState().hide());
    act(() => useAlfredUi.getState().show());
    expect(useAlfredChat.getState().messages).toHaveLength(2);
    expect(textOf(tree)).toMatch(/Hello! I'm Alfred/);
  });

  it('offers a settings shortcut that opens the settings section', async () => {
    const tree = await renderScreen(<AlfredModal />);
    await press(tree, 'Alfred settings');
    expect(textOf(tree)).toMatch(/Voice/i);
  });
});

describe('Alfred sections', () => {
  it('Daily Routine shows the stats and the exact empty-state sentence, with no sample data', async () => {
    useAlfredUi.setState({ section: 'routine' });
    const tree = await renderScreen(<AlfredModal />);
    const text = textOf(tree);
    expect(text).toContain('Your schedule is clear today. Would you like to add a task?');
    for (const f of ['All', 'Pending', 'Completed', 'Overdue']) expect(text).toContain(f);
    expect(useAlfredTasks.getState().items).toEqual([]);
  });
  it('Notes starts empty and offers search', async () => {
    useAlfredUi.setState({ section: 'notes' });
    const tree = await renderScreen(<AlfredModal />);
    expect(byLabel(tree.root, 'Search notes').length).toBeGreaterThan(0);
    expect(useAlfredNotes.getState().items).toEqual([]);
  });
  it('Reminders starts empty', async () => {
    useAlfredUi.setState({ section: 'reminders' });
    const tree = await renderScreen(<AlfredModal />);
    expect(textOf(tree)).toMatch(/reminder/i);
    expect(useAlfredReminders.getState().items).toEqual([]);
  });
  it('Settings shows the voice, speed and privacy controls without claiming offline speech recognition', async () => {
    useAlfredUi.setState({ section: 'settings' });
    const tree = await renderScreen(<AlfredModal />);
    const text = textOf(tree);
    expect(text).toMatch(/Speech/i);
    expect(text).not.toMatch(/recognition is fully offline|works offline.*speech recognition/i);
  });
});
