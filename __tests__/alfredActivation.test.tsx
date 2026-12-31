import React from 'react';
import { Linking } from 'react-native';
import { act, create } from 'react-test-renderer';
import { ACTIVATION_OPTIONS, parseAlfredLink } from '../src/core/alfred/activation';

jest.mock('../src/native/appStorage', () => ({ appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } }));
import { useAlfredLink } from '../src/hooks/useAlfredLink';
import { useAlfredUi } from '../src/store/alfredStores';

declare const __dirname: string;
const nodeRequire = require as unknown as (m: string) => any;
const fs = nodeRequire('fs');
const path = nodeRequire('path');
const ROOT = path.join(__dirname, '..', 'android', 'app', 'src', 'main');
const read = (p: string): string => fs.readFileSync(path.join(ROOT, p), 'utf8');

describe('activation options', () => {
  it('lists the power button and lock-screen shortcut as NOT supported and the tile/shortcut/in-app as supported', () => {
    const by = Object.fromEntries(ACTIVATION_OPTIONS.map(o => [o.id, o.supported]));
    expect(by.power).toBe(false);
    expect(by.lock).toBe(false);
    expect(by.tile && by.shortcut && by.inapp).toBe(true);
    expect(ACTIVATION_OPTIONS.find(o => o.id === 'power')?.how).toMatch(/Not supported/);
  });
  it('accepts only the Alfred link', () => {
    expect(parseAlfredLink('androidcheck://alfred')).toEqual({ section: 'voice' });
    expect(parseAlfredLink('androidcheck://alfred/voice?x=1')).toEqual({ section: 'voice' });
    expect(parseAlfredLink('androidcheck://other')).toBeNull();
    expect(parseAlfredLink('https://example.com/alfred')).toBeNull();
    expect(parseAlfredLink(null)).toBeNull();
  });
});

describe('Quick Settings tile / shortcut launch', () => {
  beforeEach(() => useAlfredUi.setState({ open: false, section: 'home' }));
  it('opens the voice screen from the initial link and never touches the microphone', async () => {
    jest.spyOn(Linking, 'getInitialURL').mockResolvedValue('androidcheck://alfred');
    const remove = jest.fn();
    jest.spyOn(Linking, 'addEventListener').mockReturnValue({ remove } as never);
    const Probe = () => { useAlfredLink(); return null; };
    let tree!: ReturnType<typeof create>;
    await act(async () => { tree = create(<Probe />); });
    expect(useAlfredUi.getState().open).toBe(true);
    expect(useAlfredUi.getState().section).toBe('voice');
    act(() => tree.unmount());
    expect(remove).toHaveBeenCalled();
  });
  it('opens on a link that arrives while the app is running, and ignores other links', async () => {
    jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
    let handler: (e: { url: string }) => void = () => {};
    jest.spyOn(Linking, 'addEventListener').mockImplementation(((_: string, h: (e: { url: string }) => void) => { handler = h; return { remove() {} }; }) as never);
    const Probe = () => { useAlfredLink(); return null; };
    await act(async () => { create(<Probe />); });
    act(() => handler({ url: 'androidcheck://nothing' }));
    expect(useAlfredUi.getState().open).toBe(false);
    act(() => handler({ url: 'androidcheck://alfred' }));
    expect(useAlfredUi.getState().open).toBe(true);
  });
  it('the Android tile and shortcut are declared, need no extra permission and never start the mic', () => {
    const manifest = read('AndroidManifest.xml');
    expect(manifest).toMatch(/android:name="\.alfred\.AlfredTileService"/);
    expect(manifest).toMatch(/BIND_QUICK_SETTINGS_TILE/);
    expect(manifest).toMatch(/android\.app\.shortcuts/);
    expect(manifest).toMatch(/android:scheme="androidcheck" android:host="alfred"/);
    const tile = read('java/com/pranay/androidcheck/alfred/AlfredTileService.kt');
    expect(tile).toMatch(/androidcheck:\/\/alfred/);
    expect(tile).not.toMatch(/RECORD_AUDIO|SpeechRecognizer|AudioRecord/);
    expect(read('res/xml/shortcuts.xml')).toMatch(/androidcheck:\/\/alfred/);
  });
  it('no new permissions and no always-on service for voice', () => {
    const manifest = read('AndroidManifest.xml');
    expect(manifest).not.toMatch(/FOREGROUND_SERVICE|SYSTEM_ALERT_WINDOW|BIND_ACCESSIBILITY|BIND_VOICE_INTERACTION|BIND_DEVICE_ADMIN/);
  });
});

describe('offline-only recognition in the native module', () => {
  const kt = read('java/com/pranay/androidcheck/alfred/AlfredVoiceModule.kt');
  it('uses only the on-device recognizer and never the default (possibly cloud) one', () => {
    expect(kt).toMatch(/createOnDeviceSpeechRecognizer/);
    expect(kt).not.toMatch(/createSpeechRecognizer\(/);
    expect(kt).toMatch(/EXTRA_PREFER_OFFLINE/);
    expect(kt).toMatch(/offlineUnavailable/);
  });
});
