import React, { useEffect, useMemo, useState } from 'react';
import { LayoutChangeEvent, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useAlfred } from '../../hooks/useAlfred';
import { OFFLINE_UNAVAILABLE_BODY, OFFLINE_UNAVAILABLE_TITLE } from '../../hooks/useAlfredVoice';
import { useAlfredSettings, useAlfredUi } from '../../store/alfredStores';
import { useWindowClass } from '../../theme/responsive';
import { useTheme } from '../../theme/ThemeProvider';
import { borderWidth, radius, spacing, TOUCH, typography } from '../../theme/tokens';
import { deriveWaveState, SkyWave } from './SkyWave';

type Alfred = ReturnType<typeof useAlfred>;

const MIC = 'M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11z';
const STOP = 'M6 6h12v12H6z';
const KEYS = 'M3 6h18v12H3zM6 9h2v2H6zm4 0h2v2h-2zm4 0h2v2h-2zm4 0h0v2h0zM7 13h10v2H7z';
const SPEAKER = 'M3 9v6h4l5 4V5L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z';
const MUTED = 'M3 9v6h4l5 4V5L7 9H3zm13 .6L17.4 8 19.5 10 21.6 8 23 9.4 20.9 11.5 23 13.6 21.6 15 19.5 12.9 17.4 15 16 13.6l2.1-2.1z';
const REPEAT = 'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z';

function Icon({ d, color, size = 24 }: { d: string; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      <Path d={d} fill={color} />
    </Svg>
  );
}

/** The status words under Alfred's name. */
export function voiceStatusText(f: { listenState: string; speaking: boolean; busy: boolean; hasError: boolean; offlineChecked: boolean; offlineReady: boolean }): string {
  if (f.listenState === 'starting') return 'Starting…';
  if (f.listenState === 'listening') return 'Listening…';
  if (f.listenState === 'processing' || f.busy) return 'Thinking…';
  if (f.speaking) return 'Speaking…';
  if (f.hasError) return 'Something went wrong';
  if (f.offlineChecked && !f.offlineReady) return 'Typing only · offline voice unavailable';
  return 'Ready';
}

/**
 * Alfred's voice screen ("Sky Blue Wave"). Everything is offline: recognition uses the phone's on-device recognizer only, and the
 * microphone starts only when the user taps the mic button.
 */
export function VoicePanel({ alfred }: { alfred: Alfred }) {
  const t = useTheme();
  const w = useWindowClass();
  const { voice, busy, messages } = alfred;
  const setSection = useAlfredUi(s => s.setSection);
  const hide = useAlfredUi(s => s.hide);
  const settings = useAlfredSettings(s => s.settings);
  const updateSettings = useAlfredSettings(s => s.update);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [lastSpoken, setLastSpoken] = useState('');

  // while this screen is open, recognised speech is sent straight away and answers are spoken
  const { setVoiceMode } = alfred;
  useEffect(() => {
    setVoiceMode(true);
    return () => setVoiceMode(false);
  }, [setVoiceMode]);

  const lastAlfred = useMemo(() => [...messages].reverse().find(m => m.role === 'alfred') ?? null, [messages]);
  const lastUser = useMemo(() => [...messages].reverse().find(m => m.role === 'user') ?? null, [messages]);
  useEffect(() => {
    if (lastAlfred) setLastSpoken(lastAlfred.text);
  }, [lastAlfred]);

  const waveState = deriveWaveState({ listenState: voice.listenState, speaking: voice.speaking, busy, error: !!voice.notice, cancelled: voice.cancelled });
  const offlineChecked = voice.statusRead;
  const offlineReady = voice.offlineReady;
  const listening = voice.listenState === 'listening' || voice.listenState === 'starting';
  const active = voice.listening || voice.speaking;
  const muted = !settings.voiceResponses;
  const status = voiceStatusText({ listenState: voice.listenState, speaking: voice.speaking, busy, hasError: !!voice.notice, offlineChecked, offlineReady });

  const onLayout = (e: LayoutChangeEvent) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height });
  const wide = w.isWide && w.isLandscape;
  const micSize = w.isWide ? 88 : 76;

  const onMic = () => {
    if (listening) voice.stopListening();
    else if (voice.listenState === 'idle') voice.startListening();
  };
  const onStop = () => {
    if (voice.listening) voice.cancelListening();
    voice.stopSpeaking();
  };

  const recognized = voice.partial || (lastUser ? lastUser.text : '');
  const response = lastAlfred?.text ?? 'Tap the microphone and speak, or tap the keyboard to type.';

  const textBlock = (
    <ScrollView style={styles.textScroll} contentContainerStyle={styles.textContent}>
      {offlineChecked && !offlineReady ? (
        <View style={[styles.card, { backgroundColor: t.waveSurface, borderColor: t.warning }]} accessibilityRole="alert">
          <Text style={[typography.heading, { color: t.warning }]}>{OFFLINE_UNAVAILABLE_TITLE}</Text>
          <Text style={[typography.body, { color: t.waveMuted }]}>{OFFLINE_UNAVAILABLE_BODY}</Text>
        </View>
      ) : null}
      {voice.notice && offlineReady ? (
        <View style={[styles.card, { backgroundColor: t.waveSurface, borderColor: t.warning }]} accessibilityRole="alert">
          <Text style={[typography.body, { color: t.waveText }]}>{voice.notice}</Text>
          <Pressable onPress={voice.clearNotice} accessibilityRole="button" accessibilityLabel="Dismiss message" style={styles.link}>
            <Text style={[typography.label, { color: t.wave }]}>Dismiss</Text>
          </Pressable>
        </View>
      ) : null}
      <Text style={[typography.label, { color: t.waveMuted }]}>YOU SAID</Text>
      <Text style={[typography.body, { color: t.waveText }]} accessibilityLiveRegion="polite">
        {recognized || 'Nothing yet'}
      </Text>
      <Text style={[typography.label, { color: t.waveMuted, marginTop: spacing.md }]}>ALFRED</Text>
      <Text selectable style={[typography.heading, { color: t.waveText }]} accessibilityLiveRegion="polite">
        {response}
      </Text>
    </ScrollView>
  );

  const controls = (
    <View style={styles.controls}>
      <View style={styles.row}>
        <RoundButton label={muted ? 'Unmute Alfred' : 'Mute Alfred'} d={muted ? MUTED : SPEAKER} color={t.waveMuted} border={t.waveAlt} onPress={() => updateSettings({ voiceResponses: muted })} />
        <RoundButton label="Repeat last answer" d={REPEAT} color={t.waveMuted} border={t.waveAlt} disabled={!lastSpoken || muted} onPress={() => voice.speak(lastSpoken)} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={listening ? 'Finish speaking' : 'Start listening'}
          accessibilityState={{ disabled: !offlineReady || voice.requestingMic, busy: voice.listenState === 'starting' }}
          disabled={!offlineReady && offlineChecked ? true : false}
          onPress={onMic}
          style={[styles.mic, { width: micSize, height: micSize, borderRadius: micSize / 2, backgroundColor: !offlineReady && offlineChecked ? t.waveSurface : t.wave, borderColor: t.waveHighlight }]}>
          <Icon d={MIC} color={!offlineReady && offlineChecked ? t.waveMuted : t.waveBg} size={micSize / 2} />
        </Pressable>
        <RoundButton label="Stop" d={STOP} color={active ? t.danger : t.waveMuted} border={active ? t.danger : t.waveAlt} disabled={!active} onPress={onStop} />
        <RoundButton label="Type instead" d={KEYS} color={t.waveMuted} border={t.waveAlt} onPress={() => setSection('chat')} />
      </View>
    </View>
  );

  return (
    <View style={[styles.fill, { backgroundColor: t.waveBg }]}>
      <View style={[styles.top, { paddingHorizontal: w.margin }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to Alfred home" onPress={() => setSection('home')} style={styles.topBtn}>
          <Text style={[typography.heading, { color: t.wave }]}>‹ Back</Text>
        </Pressable>
        <View style={styles.topMid}>
          <Text style={[typography.title, { color: t.waveText }]}>Alfred</Text>
          <Text style={[typography.label, { color: t.waveMuted }]} accessibilityLiveRegion="polite">{status}</Text>
        </View>
        <View style={[styles.badge, { borderColor: offlineChecked && !offlineReady ? t.warning : t.waveAlt }]} accessibilityLabel={offlineReady ? 'Offline mode: on-device speech' : 'Offline speech recognition unavailable'}>
          <Text style={[typography.label, { color: offlineChecked && !offlineReady ? t.warning : t.wave }]}>{offlineChecked && !offlineReady ? 'Offline voice off' : 'Offline'}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Close Alfred" onPress={hide} style={styles.topBtn}>
          <Text style={[typography.heading, { color: t.waveMuted }]}>✕</Text>
        </Pressable>
      </View>

      <View style={[styles.body, wide ? styles.bodyWide : null, { paddingHorizontal: w.margin }]}>
        <View style={wide ? styles.waveWide : styles.waveCol} onLayout={onLayout}>
          {box.width > 0 ? <SkyWave state={waveState} level={listening ? voice.level : null} width={box.width} height={box.height} /> : null}
        </View>
        <View style={wide ? styles.sideWide : styles.sideCol}>
          {textBlock}
          {controls}
        </View>
      </View>
    </View>
  );
}

function RoundButton({ label, d, color, border, onPress, disabled }: { label: string; d: string; color: string; border: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.round, disabled ? styles.dim : null, { borderColor: border }]}>
      <Icon d={d} color={color} size={22} />
    </Pressable>
  );
}


const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  topBtn: { minWidth: TOUCH, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center' },
  topMid: { flex: 1 },
  badge: { borderWidth: borderWidth.thin, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  body: { flex: 1, paddingBottom: spacing.md },
  bodyWide: { flexDirection: 'row', gap: spacing.xl },
  waveCol: { flex: 1, minHeight: 120, alignItems: 'center', justifyContent: 'center' },
  waveWide: { flex: 1.1, alignItems: 'center', justifyContent: 'center' },
  sideCol: { flex: 1.1 },
  sideWide: { flex: 1 },
  textScroll: { flex: 1 },
  textContent: { gap: spacing.xs, paddingVertical: spacing.sm },
  card: { borderWidth: borderWidth.thin, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.xs, marginBottom: spacing.md },
  link: { minHeight: TOUCH, justifyContent: 'center' },
  controls: { paddingTop: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  mic: { alignItems: 'center', justifyContent: 'center', borderWidth: borderWidth.selected },
  dim: { opacity: 0.4 },
  round: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, borderWidth: borderWidth.thin, alignItems: 'center', justifyContent: 'center' },
});
