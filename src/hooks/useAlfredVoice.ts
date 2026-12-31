import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, PermissionsAndroid } from 'react-native';
import type { AlfredSettings } from '../core/alfred/types';
import * as V from '../native/alfredVoice';
import type { RecognitionErrorCode, SpeakResult, SpeechInit, StartListeningResult, VoiceEvent, VoiceStatus } from '../native/alfredVoice';

export type MicState = 'unknown' | 'granted' | 'denied' | 'blocked';
export type ListenState = 'idle' | 'starting' | 'listening' | 'processing';
export const OFFLINE_UNAVAILABLE_TITLE = 'Offline speech recognition is unavailable';
export const OFFLINE_UNAVAILABLE_BODY =
  "This phone does not report an on-device speech recognizer, or its offline language pack is not installed. Alfred never sends your voice to the internet, so the microphone stays off. Typing and all local commands still work. You can install an offline language in Android Settings > System > Languages > Speech (the exact place depends on the phone).";

export type SpeechState = 'unknown' | 'ready' | 'unavailable' | 'failed';

export type VoiceDeps = {
  getStatus: () => Promise<VoiceStatus | null>;
  getLanguages: () => Promise<{ languages: string[]; preferred: string | null }>;
  startListening: (sessionId: number, language: string | null) => Promise<StartListeningResult>;
  stopListening: () => void;
  cancelListening: () => void;
  initSpeech: () => Promise<SpeechInit>;
  speak: (id: number, text: string, rate: number, volume: number) => Promise<SpeakResult>;
  stopSpeaking: () => void;
  onEvent: (cb: (e: VoiceEvent) => void) => { remove: () => void };
  checkMic: () => Promise<boolean>;
  /** Shows Android's permission dialog. Only called after the user tapped the microphone. */
  requestMic: () => Promise<'granted' | 'denied' | 'blocked'>;
  openSettings: () => void;
  getVoices?: () => Promise<{ voices: V.OfflineVoice[]; current: string | null }>;
  setVoice?: (name: string) => Promise<boolean>;
};

export const realVoiceDeps: VoiceDeps = {
  getStatus: V.getVoiceStatus,
  getLanguages: V.getRecognitionLanguages,
  startListening: V.startListening,
  stopListening: V.stopListening,
  cancelListening: V.cancelListening,
  initSpeech: V.initSpeech,
  speak: V.speak,
  stopSpeaking: V.stopSpeaking,
  onEvent: V.onVoiceEvent,
  checkMic: async () => {
    try {
      return await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
    } catch {
      return false;
    }
  },
  requestMic: async () => {
    try {
      const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
      return r === PermissionsAndroid.RESULTS.GRANTED ? 'granted' : r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'blocked' : 'denied';
    } catch {
      return 'denied';
    }
  },
  getVoices: V.getVoices,
  setVoice: V.setVoice,
  openSettings: () => {
    Linking.openSettings().catch(() => {});
  },
};

export const ERROR_TEXT: Record<RecognitionErrorCode, string> = {
  noMatch: "I didn't catch that. Please tap the microphone and try again, or type your message.",
  speechTimeout: "I didn't hear anything. Tap the microphone and speak once it says Listening.",
  networkTimeout: "The offline recognizer reported a network timeout. Alfred only listens offline, so the offline language pack may be missing. You can type instead.",
  network: "The offline recognizer asked for a network, which Alfred never uses. The offline language pack may be missing. You can type instead.",
  server: "Your phone's speech recognition service reported a problem. Please try again, or type your message.",
  serverDisconnected: 'The speech recognition service disconnected. Please try again, or type your message.',
  audio: 'Android could not use the microphone just now. Another app may be using it.',
  busy: 'The speech recognition service is busy. Please try again in a moment.',
  tooManyRequests: 'The speech recognition service is busy. Please try again in a moment.',
  client: 'Speech recognition stopped unexpectedly. Please try again.',
  permission: 'Alfred needs the Microphone permission to listen. You can allow it in Android settings.',
  languageNotSupported: 'The offline speech recognizer does not support this language. The offline language pack may be missing. You can type instead.',
  languageUnavailable: 'The offline language pack for this language is not installed or not ready. You can type instead.',
  other: 'Speech recognition failed. Please try again, or type your message.',
};

type Opts = {
  /** Alfred is open and the app is in the foreground. Listening and speech stop the moment this becomes false. */
  active: boolean;
  settings: AlfredSettings;
  /** Called with the final recognised words. */
  onText: (text: string) => void;
};

/**
 * Voice for Alfred: speech recognition (only after the user taps the microphone) and spoken answers.
 *
 * Listening ends on a result, an error, Stop, Cancel, leaving Alfred, the app going to the background and unmounting. Nothing is
 * recorded or kept: the recognised words are handed to onText and the audio never reaches this code.
 */
export function useAlfredVoice({ active, settings, onText }: Opts, deps: VoiceDeps = realVoiceDeps) {
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [statusRead, setStatusRead] = useState(false);
  const [mic, setMic] = useState<MicState>('unknown');
  const [listenState, setListenState] = useState<ListenState>('idle');
  const [partial, setPartial] = useState('');
  /** Real microphone level 0..1 from the recognizer while listening; null when none has arrived. */
  const [level, setLevel] = useState<number | null>(null);
  const [offlineVoice, setOfflineVoice] = useState<boolean | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [speechState, setSpeechState] = useState<SpeechState>('unknown');
  const [speaking, setSpeaking] = useState(false);
  const [languages, setLanguages] = useState<string[] | null>(null);
  /** True while Android's microphone permission dialog is open. */
  const [requestingMic, setRequestingMic] = useState(false);
  /** True after the user cancelled listening (cleared by the next attempt). */
  const [cancelled, setCancelled] = useState(false);

  const depsRef = useRef(deps);
  depsRef.current = deps;
  const onTextRef = useRef(onText);
  onTextRef.current = onText;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const session = useRef(0);
  const utterance = useRef(0);
  const listenRef = useRef<ListenState>('idle');
  const speechRef = useRef<SpeechState>('unknown');
  const alive = useRef(true);

  const setListen = (s: ListenState) => {
    listenRef.current = s;
    if (alive.current) setListenState(s);
  };

  const refresh = useCallback(async () => {
    const [st, granted] = await Promise.all([depsRef.current.getStatus(), depsRef.current.checkMic()]);
    if (!alive.current) return;
    setStatus(st);
    setStatusRead(true);
    setMic(m => (granted ? 'granted' : m === 'blocked' ? 'blocked' : m === 'denied' ? 'denied' : 'unknown'));
  }, []);

  const loadLanguages = useCallback(async () => {
    const r = await depsRef.current.getLanguages();
    if (alive.current) setLanguages(r.languages);
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      depsRef.current.cancelListening();
      depsRef.current.stopSpeaking();
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    refresh();
  }, [active, refresh]);

  // events from the phone
  useEffect(() => {
    const sub = depsRef.current.onEvent(e => {
      if (!alive.current) return;
      if ('sessionId' in e && e.sessionId !== session.current) return; // an older session
      switch (e.type) {
        case 'ready': setListen('listening'); break;
        case 'speechStart': setListen('listening'); break;
        case 'processing': setListen('processing'); break;
        case 'partial': setPartial(e.text); break;
        case 'rms': setLevel(e.level); break;
        case 'result':
          setPartial('');
          setLevel(null);
          setListen('idle');
          onTextRef.current(e.text);
          break;
        case 'error':
          setPartial('');
          setLevel(null);
          setListen('idle');
          setNotice(ERROR_TEXT[e.code] ?? ERROR_TEXT.other);
          if (e.code === 'permission') setMic('denied');
          break;
        case 'end':
          setPartial('');
          setLevel(null);
          if (listenRef.current !== 'idle') setListen('idle');
          if (e.reason === 'background') setNotice(null);
          break;
        case 'ttsStart': if (e.utteranceId === utterance.current) setSpeaking(true); break;
        case 'ttsDone':
        case 'ttsError': if (e.utteranceId === utterance.current) setSpeaking(false); break;
        case 'ttsStopped': setSpeaking(false); break;
      }
    });
    return () => sub.remove();
  }, []);

  const stopEverything = useCallback(() => {
    if (listenRef.current !== 'idle') {
      session.current++; // late events from this session are ignored
      depsRef.current.cancelListening();
      setListen('idle');
      if (alive.current) { setPartial(''); setLevel(null); }
    }
    depsRef.current.stopSpeaking();
    if (alive.current) setSpeaking(false);
  }, []);

  // leaving Alfred or the app: no microphone, no speech
  useEffect(() => {
    if (!active) stopEverything();
  }, [active, stopEverything]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => {
      if (s !== 'active') stopEverything();
    });
    return () => sub.remove();
  }, [stopEverything]);

  const startListening = useCallback(async () => {
    if (listenRef.current !== 'idle') return;
    setNotice(null);
    setCancelled(false);
    depsRef.current.stopSpeaking();
    setSpeaking(false);
    const mySession = ++session.current;
    setListen('starting');
    const st = await depsRef.current.getStatus();
    if (session.current !== mySession) return;
    if (st && alive.current) setStatus(st);
    if (!st || !st.offlineReady) {
      // never listen through a recognizer that might use the cloud
      setListen('idle');
      setNotice(`${OFFLINE_UNAVAILABLE_TITLE}. ${OFFLINE_UNAVAILABLE_BODY}`);
      return;
    }
    let granted = await depsRef.current.checkMic();
    if (session.current !== mySession) return;
    if (!granted) {
      if (alive.current) setRequestingMic(true);
      const r = await depsRef.current.requestMic(); // user-initiated: they just tapped the microphone
      if (alive.current) setRequestingMic(false);
      if (session.current !== mySession) return;
      if (r !== 'granted') {
        setMic(r);
        setListen('idle');
        setNotice(r === 'blocked' ? 'Microphone access is blocked for this app. Open app settings, choose Permissions, then Microphone.' : 'Alfred needs the Microphone permission to listen. You can still type your message.');
        return;
      }
      granted = true;
    }
    setMic('granted');
    const res = await depsRef.current.startListening(mySession, settingsRef.current.voiceLanguage);
    if (session.current !== mySession || !alive.current) {
      if (res.status === 'started') depsRef.current.cancelListening();
      return;
    }
    if (res.status !== 'started') {
      setListen('idle');
      const msg: Record<string, string> = {
        unavailable: 'This phone has no speech recognition service installed, so voice input is not available. You can type your message.',
        offlineUnavailable: `${OFFLINE_UNAVAILABLE_TITLE}. ${OFFLINE_UNAVAILABLE_BODY}`,
        permissionRequired: 'Alfred needs the Microphone permission to listen. You can allow it in Android settings.',
        busy: 'The speech recognition service is busy. Please try again in a moment.',
        failed: 'Alfred could not start listening. Please try again, or type your message.',
      };
      setNotice(msg[res.status] ?? msg.failed);
      if (res.status === 'permissionRequired') setMic('denied');
    }
  }, []);

  /** The user has finished talking: recognise what was heard. */
  const stopListening = useCallback(() => {
    if (listenRef.current === 'listening' || listenRef.current === 'starting') {
      depsRef.current.stopListening();
      setListen('processing');
    }
  }, []);

  /** Discards the listening session. */
  const cancelListening = useCallback(() => {
    if (listenRef.current === 'idle') return;
    session.current++;
    depsRef.current.cancelListening();
    setListen('idle');
    setPartial('');
    setLevel(null);
    setCancelled(true);
  }, []);

  const speak = useCallback(async (text: string) => {
    const s = settingsRef.current;
    if (!s.voiceResponses || !text.trim()) return;
    if (speechRef.current === 'unknown' || speechRef.current === 'failed') {
      const init = await depsRef.current.initSpeech();
      speechRef.current = init.status === 'ready' ? 'ready' : init.status;
      if (init.status === 'ready') {
        const name = settingsRef.current.voiceName;
        if (name && depsRef.current.setVoice) await depsRef.current.setVoice(name);
        if (alive.current) setOfflineVoice(init.offlineVoice ?? null);
      }
      if (alive.current) setSpeechState(speechRef.current);
      if (init.status === 'ready' && !init.languageSupported && alive.current) {
        setNotice("This phone's Text-to-Speech voice does not support its current language, so spoken answers may not sound right.");
      }
    }
    if (speechRef.current !== 'ready') return;
    const id = ++utterance.current;
    const spoken = text.length > 500 ? `${text.slice(0, 500)}...` : text;
    const r = await depsRef.current.speak(id, spoken, s.speechRate, s.speechVolume);
    if (alive.current) setSpeaking(r.status === 'started' && utterance.current === id);
  }, []);

  const stopSpeaking = useCallback(() => {
    depsRef.current.stopSpeaking();
    setSpeaking(false);
  }, []);

  /** Starts the engine and speaks a short sentence so the user can hear the current rate and volume. */
  const testVoice = useCallback(async () => {
    await speak('Hello, I am Alfred. This is how I sound.');
    const st = speechRef.current as SpeechState;
    if (!alive.current) return;
    if (st === 'unavailable') setNotice('No Text-to-Speech engine is installed on this phone, so Alfred can only reply in text.');
    if (st === 'failed') setNotice('The Text-to-Speech engine did not start. Alfred will reply in text.');
  }, [speak]);

  return {
    status,
    statusRead,
    mic,
    listenState,
    listening: listenState !== 'idle',
    partial,
    level,
    offlineVoice,
    offlineReady: !!status?.offlineReady,
    requestingMic,
    cancelled,
    notice,
    clearNotice: () => setNotice(null),
    speechState,
    speaking,
    languages,
    loadLanguages,
    startListening,
    stopListening,
    cancelListening,
    speak,
    stopSpeaking,
    testVoice,
    getVoices: () => depsRef.current.getVoices?.() ?? Promise.resolve({ voices: [], current: null }),
    setVoice: (n: string) => depsRef.current.setVoice?.(n) ?? Promise.resolve(false),
    openSettings: () => depsRef.current.openSettings(),
    refresh,
  };
}
