import React, { memo, useCallback, useEffect, useRef } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { formatTime, timeOf } from '../../core/alfred/dateTime';
import { EXAMPLES } from '../../core/alfred/intents';
import type { ChatMessage } from '../../core/alfred/types';
import { greetingLine, voiceUiState } from '../../core/alfred/uiModel';
import { QUICK_ACTIONS, useAlfred } from '../../hooks/useAlfred';
import { openNotificationSettings } from '../../native/alfredReminders';
import { useScreenMargin } from '../../theme/responsive';
import { useTheme } from '../../theme/ThemeProvider';
import { borderWidth, radius, spacing, TOUCH, typography } from '../../theme/tokens';
import { TypingDots, useNow, Waveform } from './motion';
import { Banner, ChoiceChip } from './ui';

type Alfred = ReturnType<typeof useAlfred>;

const MIC = 'M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11z';

const MIC_TEXT: Record<string, string> = {
  granted: 'Microphone: allowed',
  unknown: 'Microphone: asked only when you tap the button',
  denied: 'Microphone: not allowed',
  blocked: 'Microphone: blocked in Android settings',
};

const KIND_LABEL: Record<string, string> = { command: 'Done', confirm: 'Please confirm', error: 'Problem', system: 'Notice' };

/** One message. User, Alfred, a phone-command result, a confirmation question, an error and a system notice each look different. */
const Bubble = memo(function BubbleView({ m }: { m: ChatMessage }) {
  const t = useTheme();
  const mine = m.role === 'user';
  const kind = mine ? 'user' : (m.kind ?? 'text');
  if (kind === 'system') {
    return (
      <View style={styles.systemRow} accessibilityLabel={`Notice: ${m.text}`}>
        <Text style={[typography.label, styles.systemText, { color: t.textMuted, backgroundColor: t.surfaceAlt }]}>{m.text}</Text>
      </View>
    );
  }
  const bg = mine ? t.primary : kind === 'command' ? t.infoContainer : kind === 'confirm' ? t.warningContainer : kind === 'error' ? t.dangerContainer : t.surfaceAlt;
  const accent = kind === 'command' ? t.info : kind === 'confirm' ? t.warning : kind === 'error' ? t.danger : t.primary;
  const fg = mine ? t.onPrimary : t.text;
  const time = formatTime(timeOf(m.at));
  return (
    <View style={mine ? styles.rowMine : styles.row}>
      <View
        accessible
        accessibilityLabel={`${mine ? 'You' : 'Alfred'}${KIND_LABEL[kind] ? `, ${KIND_LABEL[kind]}` : ''}: ${m.text}. ${time}`}
        style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleAlfred, kind !== 'text' && !mine ? [styles.accentEdge, { borderColor: accent }] : null, { backgroundColor: bg }]}>
        {!mine ? (
          <Text style={[typography.label, styles.who, { color: accent }]}>
            Alfred{KIND_LABEL[kind] ? ` · ${KIND_LABEL[kind]}` : ''}
          </Text>
        ) : null}
        <Text selectable style={[typography.body, styles.msg, { color: fg }]}>{m.text}</Text>
        <Text style={[typography.label, styles.time, { color: mine ? t.onPrimary : t.textMuted }]}>{time}</Text>
      </View>
    </View>
  );
});

/** The microphone button, its state, and the controls that go with it (cancel, stop speaking, try again). */
function VoiceBar({ alfred }: { alfred: Alfred }) {
  const margin = useScreenMargin();
  const t = useTheme();
  const { voice, busy, executing } = alfred;
  const listening = voice.listenState === 'listening' || voice.listenState === 'starting';
  const processing = voice.listenState === 'processing';
  const ui = voiceUiState(voice, busy, executing);
  const micDisabled = (voice.statusRead && voice.status != null && !voice.status.recognitionAvailable) || voice.requestingMic;
  const tone = ui.state === 'error' ? t.danger : ui.state === 'listening' ? t.danger : ui.state === 'idle' || ui.state === 'cancelled' ? t.text : t.primary;
  return (
    <View style={[styles.voiceBar, margin, { borderColor: t.border, backgroundColor: t.surface }]}>
      <View style={styles.micWrap}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={listening ? 'Finish listening' : 'Start listening'}
          accessibilityState={{ disabled: micDisabled || processing }}
          disabled={micDisabled || processing}
          onPress={() => (listening ? voice.stopListening() : voice.startListening())}
          style={({ pressed }) => [styles.mic, { backgroundColor: listening ? t.danger : t.primary, opacity: micDisabled || processing ? 0.4 : pressed ? 0.8 : 1 }]}>
          <Svg width={30} height={30} viewBox="0 0 24 24">
            <Path d={MIC} fill={listening ? t.background : t.onPrimary} />
          </Svg>
        </Pressable>
      </View>
      <View style={styles.voiceText}>
        <View style={styles.statusLine}>
          {listening ? <Waveform active color={t.danger} /> : null}
          <Text accessibilityLiveRegion="polite" style={[typography.body, styles.statusText, ui.state === 'idle' ? styles.medium : styles.bold, { color: tone }]}>
            {ui.label}
          </Text>
        </View>
        <Text style={[typography.label, { color: t.textMuted }]}>
          {voice.status && !voice.status.recognitionAvailable ? 'No speech recognition service on this phone: type instead' : MIC_TEXT[voice.mic]}
        </Text>
        <View style={styles.wrap}>
          {listening || processing ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Cancel listening" onPress={voice.cancelListening} style={styles.textButton}>
              <Text style={[typography.heading, { color: t.primary }]}>Cancel</Text>
            </Pressable>
          ) : null}
          {voice.speaking ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Stop speaking" onPress={voice.stopSpeaking} style={styles.textButton}>
              <Text style={[typography.heading, { color: t.primary }]}>Stop speaking</Text>
            </Pressable>
          ) : null}
          {voice.mic === 'blocked' ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Open app settings" onPress={voice.openSettings} style={styles.textButton}>
              <Text style={[typography.heading, { color: t.primary }]}>Open app settings</Text>
            </Pressable>
          ) : null}
          {ui.state === 'error' && voice.mic !== 'blocked' && voice.mic !== 'denied' && !micDisabled ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Retry recognition" onPress={() => voice.startListening()} style={styles.textButton}>
              <Text style={[typography.heading, { color: t.primary }]}>Try again</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

export function ChatPanel({ alfred }: { alfred: Alfred }) {
  const margin = useScreenMargin();
  const t = useTheme();
  const now = useNow();
  const { messages, send, busy, executing, suggestions, settingsHint, voice } = alfred;
  const list = useRef<FlatList<ChatMessage>>(null);

  useEffect(() => {
    const id = setTimeout(() => list.current?.scrollToEnd({ animated: true }), 50);
    return () => clearTimeout(id);
  }, [messages.length, busy]);

  const renderItem = useCallback(({ item }: { item: ChatMessage }) => <Bubble m={item} />, []);
  const keyExtractor = useCallback((m: ChatMessage) => m.id, []);

  return (
    <View style={styles.fill}>
      <FlatList
        ref={list}
        data={messages}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        initialNumToRender={14}
        windowSize={9}
        maxToRenderPerBatch={10}
        removeClippedSubviews
        contentContainerStyle={[styles.messages, margin]}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <View style={[styles.welcome, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Text style={[typography.title, { color: t.primary }]}>Hello, I'm Alfred</Text>
            <Text style={[typography.body, { color: t.text }]}>{greetingLine(now)}</Text>
            <Text style={[typography.body, { color: t.text }]}>
              Your personal assistant, built into AndriodCheck. I work on your phone, with no account and no internet needed. Ask me to control the flashlight, read device
              information, open a screen, or look after your tasks, notes and reminders.
            </Text>
            <Text style={[typography.label, { color: t.textMuted }]}>Try one of these:</Text>
            <View style={styles.wrap}>
              {EXAMPLES.map(g => (
                <ChoiceChip key={g.group} label={g.items[0]} onPress={() => send(g.items[0])} />
              ))}
            </View>
            <Text style={[typography.label, { color: t.textMuted }]}>I am not a general chatbot: I only do what "What can you do?" lists.</Text>
          </View>
        }
        ListFooterComponent={
          busy ? (
            <View style={styles.row}>
              <View accessibilityLiveRegion="polite" accessibilityLabel={executing ?? 'Alfred is working on it'} style={[styles.bubble, styles.bubbleAlfred, { backgroundColor: t.surfaceAlt }]}>
                {executing ? <Text style={[typography.label, { color: t.info }]}>{executing}</Text> : null}
                <TypingDots />
              </View>
            </View>
          ) : undefined
        }
      />

      {voice.notice ? (
        <View style={[styles.bannerWrap, margin]}>
          <Banner
            tone="warning"
            text={voice.notice}
            action={voice.mic === 'blocked' || /Android settings|app settings/i.test(voice.notice) ? { label: 'Open app settings', onPress: voice.openSettings } : { label: 'Dismiss', onPress: voice.clearNotice }}
          />
        </View>
      ) : null}

      {settingsHint ? (
        <View style={[styles.bannerWrap, margin]}>
          <Banner text="Reminders are saved, but Android is blocking notifications for this app." action={{ label: 'Open notification settings', onPress: () => openNotificationSettings() }} />
        </View>
      ) : null}

      {suggestions.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.chipScroll} contentContainerStyle={[styles.chips, margin]}>
          {suggestions.map(s => (
            <ChoiceChip key={s} label={s} selected onPress={() => send(s)} disabled={busy} />
          ))}
        </ScrollView>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.chipScroll} contentContainerStyle={[styles.chips, margin]} accessibilityLabel="Quick actions">
        {QUICK_ACTIONS.map(a => (
          <ChoiceChip key={a.label} label={a.label} onPress={() => send(a.text)} disabled={busy} />
        ))}
      </ScrollView>

      <VoiceBar alfred={alfred} />
      <MessageInput alfred={alfred} />
    </View>
  );
}

/** The text box and Send button. Shared with the home screen. */
export function MessageInput({ alfred, onSent }: { alfred: Alfred; onSent?: () => void }) {
  const margin = useScreenMargin();
  const t = useTheme();
  const { input, setInput, send, busy } = alfred;
  const submit = () => {
    if (!input.trim() || busy) return;
    send(input);
    onSent?.();
  };
  return (
    <View style={[styles.inputRow, margin, { borderColor: t.border, backgroundColor: t.surface }]}>
      <TextInput
        accessibilityLabel="Message to Alfred"
        value={input}
        onChangeText={setInput}
        placeholder="Type a message for Alfred"
        placeholderTextColor={t.textMuted}
        returnKeyType="send"
        submitBehavior="submit"
        onSubmitEditing={submit}
        editable={!busy}
        style={[styles.input, { color: t.text, backgroundColor: t.surfaceAlt, borderColor: t.border }]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Send"
        accessibilityState={{ disabled: busy || !input.trim() }}
        disabled={busy || !input.trim()}
        onPress={submit}
        style={({ pressed }) => [styles.send, { backgroundColor: t.primary, opacity: busy || !input.trim() ? 0.4 : pressed ? 0.8 : 1 }]}>
        <Text style={[typography.heading, { color: t.onPrimary }]}>Send</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  messages: { paddingVertical: spacing.lg, gap: spacing.sm, flexGrow: 1 },
  voiceText: { flex: 1, gap: 2 },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  statusText: { flex: 1 },
  bold: { fontWeight: '700' },
  medium: { fontWeight: '500' },
  who: { marginBottom: 2 },
  msg: { fontSize: 15, flexShrink: 1 },
  time: { opacity: 0.8, marginTop: 4, alignSelf: 'flex-end' },
  bubbleMine: { borderTopRightRadius: 4, borderTopLeftRadius: radius.lg },
  bubbleAlfred: { borderTopRightRadius: radius.lg, borderTopLeftRadius: 4 },
  accentEdge: { borderWidth: borderWidth.thin },
  rowMine: { flexDirection: 'row', justifyContent: 'flex-end' },
  row: { flexDirection: 'row', justifyContent: 'flex-start' },
  systemRow: { alignItems: 'center', paddingVertical: spacing.xs },
  systemText: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.pill, overflow: 'hidden', textAlign: 'center' },
  bubble: { maxWidth: '86%', borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2 },
  welcome: { borderWidth: borderWidth.thin, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  bannerWrap: { paddingBottom: spacing.sm },
  textButton: { minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: spacing.xs },
  chipScroll: { flexGrow: 0, flexShrink: 0 },
  chips: { gap: spacing.sm, paddingBottom: spacing.sm, alignItems: 'center' },
  voiceBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, borderTopWidth: borderWidth.divider },
  micWrap: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center' },
  mic: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', elevation: 3 },
  inputRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center', paddingVertical: spacing.sm, borderTopWidth: borderWidth.divider },
  input: { flex: 1, borderWidth: borderWidth.thin, borderRadius: radius.pill, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2, fontSize: 15, minHeight: TOUCH },
  send: { paddingHorizontal: spacing.lg, minHeight: TOUCH, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
