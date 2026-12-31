import React from 'react';
import { AppState } from 'react-native';
import { act, create } from 'react-test-renderer';
import { DEFAULT_ALFRED_SETTINGS } from '../src/core/alfred/types';
import type { AlfredSettings } from '../src/core/alfred/types';
import { ERROR_TEXT, useAlfredVoice, VoiceDeps } from '../src/hooks/useAlfredVoice';
import type { VoiceEvent } from '../src/native/alfredVoice';

type Api = ReturnType<typeof useAlfredVoice>;

function setup(over: Partial<VoiceDeps> = {}, settings: Partial<AlfredSettings> = {}, active = true) {
  const calls = { start: [] as [number, string | null][], stop: 0, cancel: 0, speak: [] as [number, string, number, number][], stopSpeaking: 0, initSpeech: 0, requestMic: 0, settings: 0 };
  let listeners: ((e: VoiceEvent) => void)[] = [];
  const texts: string[] = [];
  const deps: VoiceDeps = {
    getStatus: async () => ({ recognitionAvailable: true, onDeviceAvailable: true, offlineReady: true, micGranted: true, listening: false, speaking: false }),
    getLanguages: async () => ({ languages: ['en-GB', 'hi-IN'], preferred: 'en-GB' }),
    startListening: async (id, lang) => { calls.start.push([id, lang]); return { status: 'started' }; },
    stopListening: () => { calls.stop++; },
    cancelListening: () => { calls.cancel++; },
    initSpeech: async () => { calls.initSpeech++; return { status: 'ready', languageSupported: true, languageTag: 'en-GB' }; },
    speak: async (id, text, rate, volume) => { calls.speak.push([id, text, rate, volume]); return { status: 'started' }; },
    stopSpeaking: () => { calls.stopSpeaking++; },
    onEvent: cb => { listeners.push(cb); return { remove: () => { listeners = listeners.filter(l => l !== cb); } }; },
    checkMic: async () => true,
    requestMic: async () => { calls.requestMic++; return 'granted'; },
    openSettings: () => { calls.settings++; },
    ...over,
  };
  const ref: { api: Api } = { api: null as never };
  const rt: { tree: ReturnType<typeof create> | null; props: { active: boolean } } = { tree: null, props: { active } };
  const Probe = ({ on }: { on: boolean }) => {
    ref.api = useAlfredVoice({ active: on, settings: { ...DEFAULT_ALFRED_SETTINGS, ...settings }, onText: t => texts.push(t) }, deps);
    return null;
  };
  const mount = async () => {
    await act(async () => { rt.tree = create(<Probe on={rt.props.active} />); });
    await act(async () => { await Promise.resolve(); });
  };
  const emit = async (e: VoiceEvent) => { await act(async () => { listeners.forEach(l => l(e)); }); };
  const rerender = async (on: boolean) => { rt.props.active = on; await act(async () => { rt.tree!.update(<Probe on={on} />); }); };
  return { calls, texts, ref, mount, emit, rerender, unmount: () => act(() => rt.tree!.unmount()), listenerCount: () => listeners.length };
}

let appStateHandlers: ((s: string) => void)[] = [];
beforeEach(() => {
  appStateHandlers = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => {
    appStateHandlers.push(h);
    return { remove: () => { appStateHandlers = appStateHandlers.filter(x => x !== h); } };
  }) as never);
});
afterEach(() => jest.restoreAllMocks());

describe('Alfred voice: recognition', () => {
  it('reads availability and microphone permission when Alfred opens, and asks for nothing', async () => {
    const s = setup({ checkMic: async () => false });
    await s.mount();
    expect(s.ref.api.statusRead).toBe(true);
    expect(s.ref.api.status?.recognitionAvailable).toBe(true);
    expect(s.ref.api.mic).toBe('unknown');
    expect(s.calls.requestMic).toBe(0);
    expect(s.calls.start).toHaveLength(0);
  });

  it('never listens until the microphone button is pressed', async () => {
    const s = setup();
    await s.mount();
    expect(s.ref.api.listenState).toBe('idle');
    expect(s.calls.start).toHaveLength(0);
  });

  it('goes listening -> processing -> result and hands over the words', async () => {
    const s = setup({}, { voiceLanguage: 'en-GB' });
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    expect(s.calls.start).toHaveLength(1);
    const id = s.calls.start[0][0];
    expect(s.calls.start[0][1]).toBe('en-GB');
    expect(s.ref.api.listenState).toBe('starting');
    await s.emit({ type: 'ready', sessionId: id });
    expect(s.ref.api.listenState).toBe('listening');
    await s.emit({ type: 'partial', sessionId: id, text: 'turn on the' });
    expect(s.ref.api.partial).toBe('turn on the');
    await s.emit({ type: 'processing', sessionId: id });
    expect(s.ref.api.listenState).toBe('processing');
    await s.emit({ type: 'result', sessionId: id, text: 'turn on the flashlight' });
    expect(s.texts).toEqual(['turn on the flashlight']);
    expect(s.ref.api.listenState).toBe('idle');
    expect(s.ref.api.partial).toBe('');
  });

  it('supports repeated voice interactions', async () => {
    const s = setup();
    await s.mount();
    for (const phrase of ['one', 'two', 'three']) {
      await act(async () => { await s.ref.api.startListening(); });
      const id = s.calls.start[s.calls.start.length - 1][0];
      await s.emit({ type: 'ready', sessionId: id });
      await s.emit({ type: 'result', sessionId: id, text: phrase });
    }
    expect(s.texts).toEqual(['one', 'two', 'three']);
    expect(new Set(s.calls.start.map(c => c[0])).size).toBe(3);
  });

  it('asks for the microphone only after the press, and explains a refusal', async () => {
    const s = setup({ checkMic: async () => false, requestMic: async () => 'denied' });
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    expect(s.calls.start).toHaveLength(0);
    expect(s.ref.api.mic).toBe('denied');
    expect(s.ref.api.notice).toMatch(/needs the Microphone permission/);
    expect(s.ref.api.listenState).toBe('idle');
  });

  it('handles a permanently refused microphone and offers the app settings', async () => {
    const s = setup({ checkMic: async () => false, requestMic: async () => 'blocked' });
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    expect(s.ref.api.mic).toBe('blocked');
    expect(s.ref.api.notice).toMatch(/blocked.*Open app settings/);
    act(() => s.ref.api.openSettings());
    expect(s.calls.settings).toBe(1);
  });

  it('after the permission is granted in the dialog, listening starts', async () => {
    const s = setup({ checkMic: async () => false, requestMic: async () => 'granted' });
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    expect(s.calls.start).toHaveLength(1);
    expect(s.ref.api.mic).toBe('granted');
  });

  it.each(['noMatch', 'speechTimeout', 'network', 'networkTimeout', 'audio', 'busy', 'server', 'languageNotSupported', 'other'] as const)('says what went wrong for %s', async code => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    const id = s.calls.start[0][0];
    await s.emit({ type: 'error', sessionId: id, code });
    expect(s.ref.api.notice).toBe(ERROR_TEXT[code]);
    expect(s.ref.api.listenState).toBe('idle');
    expect(s.texts).toEqual([]);
  });

  it('says the network is needed when the provider is offline', () => {
    expect(ERROR_TEXT.network).toMatch(/offline language pack/);
    expect(ERROR_TEXT.noMatch).toMatch(/didn't catch/);
    expect(ERROR_TEXT.speechTimeout).toMatch(/didn't hear anything/);
  });

  it('reports recognition being unavailable', async () => {
    const s = setup({ startListening: async () => ({ status: 'unavailable' }), getStatus: async () => ({ recognitionAvailable: false, onDeviceAvailable: true, offlineReady: true, micGranted: true, listening: false, speaking: false }) });
    await s.mount();
    expect(s.ref.api.status?.recognitionAvailable).toBe(false);
    await act(async () => { await s.ref.api.startListening(); });
    expect(s.ref.api.notice).toMatch(/no speech recognition service installed/);
    expect(s.ref.api.listenState).toBe('idle');
  });

  it('reports a busy or failed start', async () => {
    const busy = setup({ startListening: async () => ({ status: 'busy' }) });
    await busy.mount();
    await act(async () => { await busy.ref.api.startListening(); });
    expect(busy.ref.api.notice).toMatch(/busy/);
    const failed = setup({ startListening: async () => ({ status: 'failed' }) });
    await failed.mount();
    await act(async () => { await failed.ref.api.startListening(); });
    expect(failed.ref.api.notice).toMatch(/could not start listening/);
  });

  it('Stop asks the recogniser to finish; Cancel discards', async () => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    const id = s.calls.start[0][0];
    await s.emit({ type: 'ready', sessionId: id });
    act(() => s.ref.api.stopListening());
    expect(s.calls.stop).toBe(1);
    expect(s.ref.api.listenState).toBe('processing');
    act(() => s.ref.api.cancelListening());
    expect(s.calls.cancel).toBe(1);
    expect(s.ref.api.listenState).toBe('idle');
    await s.emit({ type: 'result', sessionId: id, text: 'late' });
    expect(s.texts).toEqual([]); // the cancelled session's late result is ignored
  });

  it('ignores events from an older session', async () => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    const first = s.calls.start[0][0];
    act(() => s.ref.api.cancelListening());
    await act(async () => { await s.ref.api.startListening(); });
    await s.emit({ type: 'result', sessionId: first, text: 'stale' });
    expect(s.texts).toEqual([]);
    expect(s.ref.api.listenState).toBe('starting');
  });

  it('ignores a second press while already listening', async () => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    await act(async () => { await s.ref.api.startListening(); });
    expect(s.calls.start).toHaveLength(1);
  });
});

describe('Alfred voice: lifecycle cleanup', () => {
  it('stops listening and speaking when Alfred is left', async () => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    const before = s.calls.cancel;
    await s.rerender(false);
    expect(s.calls.cancel).toBeGreaterThan(before);
    expect(s.ref.api.listenState).toBe('idle');
    expect(s.calls.stopSpeaking).toBeGreaterThan(0);
  });
  it('stops when the app goes to the background', async () => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    const before = s.calls.cancel;
    act(() => appStateHandlers.forEach(h => h('background')));
    expect(s.calls.cancel).toBeGreaterThan(before);
    expect(s.ref.api.listenState).toBe('idle');
  });
  it('the phone ending the session in the background resets the state', async () => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    const id = s.calls.start[0][0];
    await s.emit({ type: 'ready', sessionId: id });
    await s.emit({ type: 'end', sessionId: id, reason: 'background' });
    expect(s.ref.api.listenState).toBe('idle');
  });
  it('releases the microphone and the listener when unmounted', async () => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.startListening(); });
    const before = s.calls.cancel;
    s.unmount();
    expect(s.calls.cancel).toBeGreaterThan(before);
    expect(s.listenerCount()).toBe(0);
    expect(appStateHandlers).toHaveLength(0);
  });
});

describe('Alfred voice: speaking', () => {
  it('starts the engine once and speaks with the chosen speed and volume', async () => {
    const s = setup({}, { speechRate: 1.5, speechVolume: 0.6 });
    await s.mount();
    await act(async () => { await s.ref.api.speak('Your battery is currently at 76%.'); });
    await act(async () => { await s.ref.api.speak('Second.'); });
    expect(s.calls.initSpeech).toBe(1);
    expect(s.calls.speak.map(c => c.slice(1))).toEqual([['Your battery is currently at 76%.', 1.5, 0.6], ['Second.', 1.5, 0.6]]);
    expect(s.ref.api.speechState).toBe('ready');
    expect(s.ref.api.speaking).toBe(true);
  });
  it('tracks speaking from the engine events and can stop', async () => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.speak('hello'); });
    const id = s.calls.speak[0][0];
    await s.emit({ type: 'ttsDone', utteranceId: id });
    expect(s.ref.api.speaking).toBe(false);
    await act(async () => { await s.ref.api.speak('again'); });
    act(() => s.ref.api.stopSpeaking());
    expect(s.calls.stopSpeaking).toBeGreaterThan(0);
    expect(s.ref.api.speaking).toBe(false);
  });
  it('stays silent in text-only mode', async () => {
    const s = setup({}, { voiceResponses: false });
    await s.mount();
    await act(async () => { await s.ref.api.speak('hello'); });
    expect(s.calls.initSpeech).toBe(0);
    expect(s.calls.speak).toHaveLength(0);
  });
  it('handles a missing Text-to-Speech engine', async () => {
    const s = setup({ initSpeech: async () => ({ status: 'unavailable' }) });
    await s.mount();
    await act(async () => { await s.ref.api.testVoice(); });
    expect(s.ref.api.speechState).toBe('unavailable');
    expect(s.ref.api.notice).toMatch(/No Text-to-Speech engine is installed/);
    expect(s.calls.speak).toHaveLength(0);
  });
  it('handles an engine that fails to start, and retries later', async () => {
    let n = 0;
    const s = setup({ initSpeech: async () => (++n === 1 ? { status: 'failed' } : { status: 'ready', languageSupported: true, languageTag: 'en' }) });
    await s.mount();
    await act(async () => { await s.ref.api.testVoice(); });
    expect(s.ref.api.speechState).toBe('failed');
    expect(s.ref.api.notice).toMatch(/did not start/);
    await act(async () => { await s.ref.api.speak('retry'); });
    expect(s.ref.api.speechState).toBe('ready');
    expect(s.calls.speak).toHaveLength(1);
  });
  it('warns when the engine does not support its language', async () => {
    const s = setup({ initSpeech: async () => ({ status: 'ready', languageSupported: false, languageTag: 'xx' }) });
    await s.mount();
    await act(async () => { await s.ref.api.speak('hi'); });
    expect(s.ref.api.notice).toMatch(/does not support its current language/);
  });
  it('stops speech before listening so Alfred never hears itself', async () => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.speak('hello'); });
    const before = s.calls.stopSpeaking;
    await act(async () => { await s.ref.api.startListening(); });
    expect(s.calls.stopSpeaking).toBeGreaterThan(before);
  });
  it('loads the languages the recognition service reports', async () => {
    const s = setup();
    await s.mount();
    await act(async () => { await s.ref.api.loadLanguages(); });
    expect(s.ref.api.languages).toEqual(['en-GB', 'hi-IN']);
  });
});
