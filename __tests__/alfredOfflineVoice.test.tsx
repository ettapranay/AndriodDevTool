import React from 'react';
import { AppState } from 'react-native';
import { act, create } from 'react-test-renderer';
import { DEFAULT_ALFRED_SETTINGS } from '../src/core/alfred/types';
import { ERROR_TEXT, OFFLINE_UNAVAILABLE_BODY, OFFLINE_UNAVAILABLE_TITLE, useAlfredVoice, VoiceDeps } from '../src/hooks/useAlfredVoice';
import type { VoiceEvent } from '../src/native/alfredVoice';
import { makeHarness } from '../testUtils/alfredFixtures';

function setup(over: Partial<VoiceDeps> = {}) {
  const calls = { start: 0, cancel: 0, stopSpeaking: 0, requestMic: 0, speak: [] as string[] };
  let listeners: ((e: VoiceEvent) => void)[] = [];
  const deps: VoiceDeps = {
    getStatus: async () => ({ recognitionAvailable: true, onDeviceAvailable: true, offlineReady: true, micGranted: true, listening: false, speaking: false }),
    getLanguages: async () => ({ languages: [], preferred: null }),
    startListening: async () => { calls.start++; return { status: 'started' }; },
    stopListening: () => {},
    cancelListening: () => { calls.cancel++; },
    initSpeech: async () => ({ status: 'ready', languageSupported: true, languageTag: 'en-GB', offlineVoice: true }),
    speak: async (_i, t) => { calls.speak.push(t); return { status: 'started' }; },
    stopSpeaking: () => { calls.stopSpeaking++; },
    onEvent: cb => { listeners.push(cb); return { remove: () => { listeners = listeners.filter(l => l !== cb); } }; },
    checkMic: async () => true,
    requestMic: async () => { calls.requestMic++; return 'granted'; },
    openSettings: () => {},
    ...over,
  };
  const ref: { api: ReturnType<typeof useAlfredVoice> } = { api: null as never };
  const texts: string[] = [];
  const Probe = ({ on }: { on: boolean }) => {
    ref.api = useAlfredVoice({ active: on, settings: DEFAULT_ALFRED_SETTINGS, onText: t => texts.push(t) }, deps);
    return null;
  };
  let tree!: ReturnType<typeof create>;
  const mount = async () => { await act(async () => { tree = create(<Probe on />); }); await act(async () => { await Promise.resolve(); }); };
  const emit = async (e: VoiceEvent) => { await act(async () => { listeners.forEach(l => l(e)); }); };
  return { calls, ref, texts, mount, emit, unmount: () => act(() => tree.unmount()), rerender: (on: boolean) => act(() => { tree.update(<Probe on={on} />); }) };
}

let handlers: ((s: string) => void)[] = [];
beforeEach(() => {
  handlers = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => { handlers.push(h); return { remove() {} }; }) as never);
});
afterEach(() => jest.restoreAllMocks());

describe('missing offline engine or language pack', () => {
  it('without an on-device recognizer the microphone never starts and no cloud fallback is attempted', async () => {
    const s = setup({ getStatus: async () => ({ recognitionAvailable: true, onDeviceAvailable: false, offlineReady: false, micGranted: true, listening: false, speaking: false }) });
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    expect(s.calls.start).toBe(0);
    expect(s.calls.requestMic).toBe(0);
    expect(s.ref.api.listenState).toBe('idle');
    expect(s.ref.api.notice).toContain(OFFLINE_UNAVAILABLE_TITLE);
    expect(s.ref.api.notice).toMatch(/language pack/);
    expect(OFFLINE_UNAVAILABLE_BODY).toMatch(/never sends your voice to the internet/);
    expect(s.ref.api.offlineReady).toBe(false);
  });
  it('a status that cannot be read is treated as unavailable (never assume offline works)', async () => {
    const s = setup({ getStatus: async () => null });
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    expect(s.calls.start).toBe(0);
  });
  it('the native "offlineUnavailable" answer explains the missing pack and leaves typing usable', async () => {
    const s = setup({ startListening: async () => ({ status: 'offlineUnavailable' }) });
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    expect(s.ref.api.notice).toContain('Offline speech recognition is unavailable');
    expect(s.ref.api.listenState).toBe('idle');
  });
  it('language-pack and network errors from the recognizer point to the missing offline pack', async () => {
    expect(ERROR_TEXT.languageUnavailable).toMatch(/offline language pack/);
    expect(ERROR_TEXT.languageNotSupported).toMatch(/offline language pack/);
    expect(ERROR_TEXT.network).toMatch(/never uses/);
    expect(ERROR_TEXT.networkTimeout).toMatch(/offline language pack/);
  });
  it('typed commands and local intents work with no recognizer and no internet', async () => {
    const fetchSpy = jest.fn();
    (globalThis as { fetch?: unknown }).fetch = fetchSpy;
    const a = makeHarness();
    expect(await a.say('turn on the flashlight')).toMatch(/now on/);
    await a.say('add a task read a book today');
    expect(a.state.tasks).toHaveLength(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('microphone amplitude and lifecycle', () => {
  it('exposes the real level while listening and clears it when listening ends', async () => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    expect(s.calls.start).toBe(1);
    expect(s.ref.api.level).toBeNull();
    await s.emit({ type: 'rms', sessionId: 1, level: 0.6 });
    expect(s.ref.api.level).toBe(0.6);
    await s.emit({ type: 'result', sessionId: 1, text: 'hello' });
    expect(s.ref.api.level).toBeNull();
    expect(s.texts).toEqual(['hello']);
  });
  it('cancelling clears the level and returns to idle', async () => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    await s.emit({ type: 'rms', sessionId: 1, level: 0.4 });
    act(() => s.ref.api.cancelListening());
    expect(s.ref.api.level).toBeNull();
    expect(s.ref.api.listenState).toBe('idle');
    expect(s.ref.api.cancelled).toBe(true);
    expect(s.calls.cancel).toBeGreaterThan(0);
  });
  it('an error clears the level; events from an old session are ignored', async () => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    await s.emit({ type: 'rms', sessionId: 99, level: 0.9 });
    expect(s.ref.api.level).toBeNull();
    await s.emit({ type: 'rms', sessionId: 1, level: 0.5 });
    await s.emit({ type: 'error', sessionId: 1, code: 'noMatch' });
    expect(s.ref.api.level).toBeNull();
    expect(s.ref.api.listenState).toBe('idle');
  });
  it('the microphone stops when the app goes to the background and when Alfred is closed', async () => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    act(() => handlers.forEach(h => h('background')));
    expect(s.ref.api.listenState).toBe('idle');
    expect(s.calls.cancel).toBeGreaterThan(0);
    const before = s.calls.cancel;
    await act(async () => { await s.ref.api.startListening(); });
    await s.rerender(false);
    expect(s.ref.api.listenState).toBe('idle');
    expect(s.calls.cancel).toBeGreaterThan(before);
  });
  it('unmounting stops the microphone and speech', async () => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    const c = s.calls.cancel;
    await s.unmount();
    expect(s.calls.cancel).toBeGreaterThan(c);
    expect(s.calls.stopSpeaking).toBeGreaterThan(0);
  });
  it('nothing listens until startListening is called (no secret listening)', async () => {
    const s = setup();
    await s.mount();
    expect(s.calls.start).toBe(0);
    expect(s.calls.requestMic).toBe(0);
  });
});

describe('text to speech and stop speaking', () => {
  it('speaks an answer, reports speaking from native events, and stops on request', async () => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.speak('Your battery is at 76%.'); });
    expect(s.calls.speak).toEqual(['Your battery is at 76%.']);
    expect(s.ref.api.offlineVoice).toBe(true);
    await s.emit({ type: 'ttsStart', utteranceId: 1 });
    expect(s.ref.api.speaking).toBe(true);
    act(() => s.ref.api.stopSpeaking());
    expect(s.ref.api.speaking).toBe(false);
    expect(s.calls.stopSpeaking).toBeGreaterThan(0);
  });
  it('reports honestly when the voice needs the network', async () => {
    const s = setup({ initSpeech: async () => ({ status: 'ready', languageSupported: true, languageTag: 'en', offlineVoice: false }) });
    await s.mount();
    await act(async () => { await s.ref.api.speak('hi'); });
    expect(s.ref.api.offlineVoice).toBe(false);
  });
  it('lists and selects installed offline voices through the dependencies', async () => {
    const set = jest.fn(async () => true);
    const s = setup({ getVoices: async () => ({ voices: [{ name: 'en-gb-x-1', language: 'en-GB' }], current: null }), setVoice: set });
    await s.mount();
    const v = await s.ref.api.getVoices();
    expect(v.voices).toHaveLength(1);
    expect(await s.ref.api.setVoice('en-gb-x-1')).toBe(true);
    expect(set).toHaveBeenCalledWith('en-gb-x-1');
  });
});
