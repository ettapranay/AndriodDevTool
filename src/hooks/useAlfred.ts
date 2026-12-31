import { useCallback, useEffect, useRef, useState } from 'react';
import { createAlfred } from '../core/alfred/engine';
import { matchIntent } from '../core/alfred/intents';
import { parseText } from '../core/alfred/text';
import { commandLabel, replyKind } from '../core/alfred/uiModel';
import { useAlfredChat, useAlfredSettings } from '../store/alfredStores';
import { buildEngineDeps, syncReminders } from './alfredRuntime';
import { useAlfredVoice, VoiceDeps, realVoiceDeps } from './useAlfredVoice';

/** The buttons under the conversation. Each one sends the sentence shown, so it goes through the same engine as typing. */
export const QUICK_ACTIONS: { label: string; text: string }[] = [
  { label: 'Flashlight on', text: 'Turn on the flashlight' },
  { label: 'Flashlight off', text: 'Turn off the flashlight' },
  { label: 'Check battery', text: "What's my battery level?" },
  { label: 'Dashboard', text: 'Open the dashboard' },
  { label: 'Sensors', text: 'Open sensors' },
  { label: 'Hardware', text: 'Open hardware' },
  { label: 'Tools', text: 'Open tools' },
  { label: 'Add a task', text: 'Add a task' },
  { label: 'Add a note', text: 'Create a note' },
  { label: "Today's tasks", text: 'Show my tasks for today' },
];

/**
 * One Alfred conversation: typed and spoken messages go through the same local engine, answers are saved to the chat history and
 * (if the settings allow) spoken. `active` is true only while Alfred is on screen.
 */
export function useAlfred(active: boolean, voiceDeps: VoiceDeps = realVoiceDeps) {
  const settings = useAlfredSettings(s => s.settings);
  const messages = useAlfredChat(s => s.messages);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [settingsHint, setSettingsHint] = useState(false);
  /** "Executing flashlight command…" while a phone command runs, otherwise null. */
  const [executing, setExecuting] = useState<string | null>(null);
  const [lastSent, setLastSent] = useState<string | null>(null);
  const engine = useRef<ReturnType<typeof createAlfred> | null>(null);
  if (!engine.current) engine.current = createAlfred(buildEngineDeps());
  const sendingRef = useRef(false);
  const voiceRef = useRef<ReturnType<typeof useAlfredVoice> | null>(null);
  /** True while the Voice screen is open: recognised speech is sent straight away and every answer is spoken (unless muted). */
  const voiceModeRef = useRef(false);
  const setVoiceMode = useCallback((on: boolean) => {
    voiceModeRef.current = on;
  }, []);

  const send = useCallback(async (raw: string) => {
    const text = raw.trim();
    if (!text || sendingRef.current) return;
    sendingRef.current = true;
    setBusy(true);
    setInput('');
    setSuggestions([]);
    setSettingsHint(false);
    setLastSent(text);
    // which kind of command this is, so the screen can say what is happening (only when no question is open)
    const cmd = engine.current!.hasPending() ? null : commandLabel(matchIntent(parseText(text), Date.now()).id);
    setExecuting(cmd);
    useAlfredChat.getState().add('user', text);
    try {
      const reply = await engine.current!.handle(text);
      useAlfredChat.getState().add('alfred', reply.text, undefined, replyKind(reply.text, { confirm: reply.kind === 'confirm', error: reply.kind === 'error', command: cmd != null }));
      setSuggestions(reply.suggestions ?? []);
      setSettingsHint(!!reply.needsNotificationSettings);
      const s = useAlfredSettings.getState().settings;
      if (s.voiceResponses && (s.autoSpeak || voiceModeRef.current)) voiceRef.current?.speak(reply.text);
    } catch {
      useAlfredChat.getState().add('alfred', 'Sorry, something went wrong while I was doing that. Please try again.', undefined, 'error');
    } finally {
      sendingRef.current = false;
      setExecuting(null);
      setBusy(false);
    }
  }, []);

  const voice = useAlfredVoice(
    {
      active,
      settings,
      onText: text => {
        if (voiceModeRef.current || useAlfredSettings.getState().settings.autoSendVoice) send(text);
        else setInput(text); // shown in the message box first: the user can check or edit it, then send
      },
    },
    voiceDeps,
  );
  voiceRef.current = voice;

  // a new Alfred session starts a fresh follow-up state; saved data is untouched
  useEffect(() => {
    if (!active) engine.current?.reset();
  }, [active]);

  // keep Android's alarms in step with the saved reminders whenever Alfred opens
  useEffect(() => {
    if (active) syncReminders().catch(() => {});
  }, [active]);

  return { setVoiceMode, messages, input, setInput, send, busy, executing, lastSent, suggestions, settingsHint, voice, settings };
}
