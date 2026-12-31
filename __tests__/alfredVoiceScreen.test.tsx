import React from 'react';
import { AppState } from 'react-native';
import { act, ReactTestInstance } from 'react-test-renderer';
import { renderScreen, textOf } from '../testUtils/helpers';

jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  getAppInfo: () => null,
}));
const mockVoiceStatus = { recognitionAvailable: true, onDeviceAvailable: true, offlineReady: true, micGranted: true, listening: false, speaking: false };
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
  getVoiceStatus: jest.fn(async () => mockVoiceStatus),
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

import { realVoiceDeps } from '../src/hooks/useAlfredVoice';
import { DEFAULT_ALFRED_SETTINGS } from '../src/core/alfred/types';
import { AlfredModal } from '../src/screens/alfred/AlfredScreen';
import { useAlfredChat, useAlfredSettings, useAlfredUi } from '../src/store/alfredStores';
import { useSettingsStore } from '../src/store/settingsStore';
import { darkPalette, lightPalette } from '../src/theme/colors';
import * as V from '../src/native/alfredVoice';

const byLabel = (root: ReactTestInstance, label: string) => root.findAll(n => n.props.accessibilityLabel === label && typeof n.type !== 'string');
const press = async (tree: { root: ReactTestInstance }, label: string) => {
  const hit = byLabel(tree.root, label).find(n => typeof n.props.onPress === 'function');
  if (!hit) throw new Error(`No pressable "${label}"`);
  await act(async () => { hit.props.onPress(); });
};
const settle = () => act(async () => { await new Promise<void>(r => setTimeout(() => r(), 0)); });
const bgOf = (tree: { root: ReactTestInstance }) => {
  const flat = (s: unknown): Record<string, unknown> => (Array.isArray(s) ? Object.assign({}, ...s.map(flat)) : s && typeof s === 'object' ? (s as Record<string, unknown>) : {});
  return tree.root.findAll(n => typeof n.type === 'string' && flat(n.props.style).backgroundColor != null).map(n => flat(n.props.style).backgroundColor);
};

beforeEach(() => {
  (AppState as { currentState: string }).currentState = 'active';
  realVoiceDeps.checkMic = async () => true;
  realVoiceDeps.requestMic = async () => 'granted';
  mockVoiceStatus.offlineReady = true;
  mockVoiceStatus.onDeviceAvailable = true;
  (V.startListening as jest.Mock).mockClear();
  useAlfredChat.getState().clear();
  useAlfredSettings.setState({ settings: { ...DEFAULT_ALFRED_SETTINGS, voiceResponses: true, autoSpeak: false }, customCategories: [] });
  useAlfredUi.setState({ open: true, section: 'voice' });
  useSettingsStore.setState({ themeMode: 'light' } as never);
});

afterEach(() => jest.restoreAllMocks());

describe('Alfred Voice screen (Sky Blue Wave)', () => {
  it('shows name, status, offline indicator, close, mic, stop, mute, repeat and keyboard buttons', async () => {
    const tree = await renderScreen(<AlfredModal />);
    await settle();
    const text = textOf(tree);
    expect(text).toMatch(/Alfred/);
    expect(text).toMatch(/Ready/);
    expect(text).toMatch(/Offline/);
    for (const l of ['Close Alfred', 'Back to Alfred home', 'Start listening', 'Stop', 'Mute Alfred', 'Repeat last answer', 'Type instead']) expect(byLabel(tree.root, l).length).toBeGreaterThan(0);
  });

  it('does not start the microphone when the screen opens (as from the tile); only the mic tap does', async () => {
    const tree = await renderScreen(<AlfredModal />);
    await settle();
    expect(V.startListening).not.toHaveBeenCalled();
    await press(tree, 'Start listening');
    await settle();
    expect(V.startListening).toHaveBeenCalledTimes(1);
  });

  it('with no offline recognizer: says so, explains the language pack, keeps the mic off, and typing still reachable', async () => {
    mockVoiceStatus.offlineReady = false;
    mockVoiceStatus.onDeviceAvailable = false;
    const tree = await renderScreen(<AlfredModal />);
    await settle();
    const text = textOf(tree);
    expect(text).toMatch(/Offline speech recognition is unavailable/);
    expect(text).toMatch(/language pack/);
    const mic = byLabel(tree.root, 'Start listening')[0];
    expect(mic.props.disabled).toBe(true);
    await press(tree, 'Type instead');
    expect(useAlfredUi.getState().section).toBe('chat');
    expect(V.startListening).not.toHaveBeenCalled();
  });

  it('mute toggles the spoken-answers setting', async () => {
    const tree = await renderScreen(<AlfredModal />);
    await settle();
    await press(tree, 'Mute Alfred');
    expect(useAlfredSettings.getState().settings.voiceResponses).toBe(false);
    await press(tree, 'Unmute Alfred');
    expect(useAlfredSettings.getState().settings.voiceResponses).toBe(true);
  });

  it('back returns to Alfred home and close closes', async () => {
    const tree = await renderScreen(<AlfredModal />);
    await settle();
    await press(tree, 'Back to Alfred home');
    expect(useAlfredUi.getState().section).toBe('home');
    useAlfredUi.setState({ section: 'voice' });
    await press(tree, 'Close Alfred');
    expect(useAlfredUi.getState().open).toBe(false);
  });

  it('uses the sky-blue light palette in light mode and the deep navy palette in dark mode', async () => {
    const light = await renderScreen(<AlfredModal />);
    expect(bgOf(light)).toContain(lightPalette.waveBg);
    useSettingsStore.setState({ themeMode: 'dark' } as never);
    const dark = await renderScreen(<AlfredModal />);
    expect(bgOf(dark)).toContain(darkPalette.waveBg);
    expect(darkPalette.waveBg).toBe('#07111F');
    expect(darkPalette.wave).toBe('#38BDF8');
    expect(darkPalette.waveSurface).toBe('#0B1B2B');
    expect(darkPalette.waveMuted).toBe('#9CB5C9');
  });
});

describe('Voice section in the Alfred tabs', () => {
  it('is reachable from the Alfred tab strip', async () => {
    useAlfredUi.setState({ open: true, section: 'home' });
    const tree = await renderScreen(<AlfredModal />);
    await settle();
    await press(tree, 'Voice');
    expect(useAlfredUi.getState().section).toBe('voice');
  });
});
