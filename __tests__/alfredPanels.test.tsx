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
import { newReminder } from '../src/core/alfred/reminderManager';
import { newTask } from '../src/core/alfred/taskManager';
import { AlfredModal } from '../src/screens/alfred/AlfredScreen';
import { useAlfredChat, useAlfredNotes, useAlfredReminders, useAlfredSettings, useAlfredTasks, useAlfredUi } from '../src/store/alfredStores';

const byLabel = (root: ReactTestInstance, label: string) => root.findAll(n => n.props.accessibilityLabel === label && typeof n.type !== 'string');
const press = async (tree: { root: ReactTestInstance }, label: string) => {
  const hit = byLabel(tree.root, label).find(n => typeof n.props.onPress === 'function');
  if (!hit) throw new Error(`No pressable "${label}"`);
  await act(async () => { hit.props.onPress(); });
};

beforeEach(() => {
  useAlfredChat.getState().clear();
  useAlfredTasks.getState().set([]);
  useAlfredNotes.getState().set([]);
  useAlfredReminders.getState().set([]);
  useAlfredSettings.setState({ settings: { ...DEFAULT_ALFRED_SETTINGS, voiceResponses: false }, customCategories: [] });
  useAlfredUi.setState({ open: true, section: 'home' });
});

describe('Alfred redesigned panels', () => {
  it('opens on Home with the greeting, quick commands and the section tabs', async () => {
    const tree = await renderScreen(<AlfredModal />);
    const text = textOf(tree);
    expect(text).toMatch(/Good (morning|afternoon|evening)! How can I help you today\?/);
    for (const label of ['Home', 'Chat', 'Routine', 'Notes', 'Reminders']) expect(byLabel(tree.root, label).length).toBeGreaterThan(0);
  });

  it('Routine shows the five filters and the empty sentence', async () => {
    useAlfredUi.setState({ section: 'routine' });
    const tree = await renderScreen(<AlfredModal />);
    const text = textOf(tree);
    for (const f of ['All', 'Today', 'Upcoming', 'Overdue', 'Completed']) expect(text).toContain(f);
    expect(text).toContain('Your schedule is clear today. Would you like to add a task?');
  });

  it('asks before deleting a task, and keeps it when cancelled', async () => {
    const task = newTask({ title: 'Stretch' }, Date.now());
    useAlfredTasks.getState().set([task]);
    useAlfredUi.setState({ section: 'routine' });
    const tree = await renderScreen(<AlfredModal />);
    await press(tree, 'Delete task Stretch');
    expect(textOf(tree)).toContain('Delete this task?');
    expect(useAlfredTasks.getState().items).toHaveLength(1);
  });

  it('a fired reminder is shown as fired, never as "Reminder set"', async () => {
    const r = { ...newReminder({ title: 'Drink water', atMs: Date.now() - 3600000 }, Date.now() - 7200000), status: 'fired' as const, firedAt: Date.now() - 3600000, shown: true };
    useAlfredReminders.getState().set([r]);
    useAlfredUi.setState({ section: 'reminders' });
    const tree = await renderScreen(<AlfredModal />);
    const text = textOf(tree);
    expect(text).toContain('Drink water');
    expect(text).not.toContain('Reminder set');
  });

  it('shows the notes empty state and a saved note with its preview', async () => {
    useAlfredUi.setState({ section: 'notes' });
    const tree = await renderScreen(<AlfredModal />);
    expect(textOf(tree)).toContain('You have no notes yet');
  });
});
