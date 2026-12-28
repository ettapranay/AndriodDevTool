import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { InfoCard } from '../../../components/InfoCard';
import { Segmented } from '../../../components/Segmented';
import { classifyGap, clampWpm, keyedEndLetter, keyedInitial, keyedPress, KeyedState, MAX_WPM, MIN_WPM, unitMsFromWpm } from '../../../core/morse';
import { keyDown, keyUp, Outputs } from '../../../native/morsePlayer';
import { useMorseStore } from '../../../store/morseStore';
import { useTheme } from '../../../theme/ThemeProvider';
import { radius, spacing, typography } from '../../../theme/tokens';
import { Pill, Stepper } from './MorseControls';

type Output = 'sound' | 'flash' | 'vibrate';
const only = (o: Output): Outputs => ({ sound: o === 'sound', flash: o === 'flash', vibrate: o === 'vibrate' });
const HINT: Record<Output, string> = {
  sound: 'Press the key to hear a tone. Release it to stop.',
  flash: 'Press the key to turn on the flashlight. Release it to turn it off.',
  vibrate: 'Press the key to vibrate. Release it to stop.',
};

/** Hold the key to send. Short presses are dots, long presses are dashes, and your timing is decoded live. */
export function SendPanel() {
  const t = useTheme();
  const wpm = useMorseStore(s => s.wpm);
  const setWpm = useMorseStore(s => s.setWpm);
  const toneHz = useMorseStore(s => s.toneHz);
  const [output, setOutput] = useState<Output>('sound');
  const [state, setState] = useState<KeyedState>(keyedInitial);
  const [down, setDown] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const unit = unitMsFromWpm(wpm);
  const pressedAt = useRef(0);
  const releasedAt = useRef(0);
  const isDown = useRef(false);
  const letterTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const clearTimer = () => {
    if (letterTimer.current) clearTimeout(letterTimer.current);
    letterTimer.current = null;
  };

  // Never leave the light, tone or motor on if the screen closes while the key is held.
  useEffect(
    () => () => {
      clearTimer();
      if (isDown.current) keyUp();
    },
    [],
  );

  const press = async () => {
    if (isDown.current) return;
    isDown.current = true;
    clearTimer();
    pressedAt.current = Date.now();
    setDown(true);
    const res = await keyDown(toneHz, only(output));
    if (res.status === 'failed') setProblem(res.message ?? 'The key could not start.');
    else if (res.unsupported?.length) setProblem(`This phone has no ${res.unsupported.join(' or ')}.`);
    else setProblem(null);
  };

  const release = () => {
    if (!isDown.current) return;
    isDown.current = false;
    keyUp();
    setDown(false);
    const now = Date.now();
    const gap = releasedAt.current ? pressedAt.current - releasedAt.current : 0;
    const wordBreak = releasedAt.current > 0 && classifyGap(gap, unit) === 'word';
    setState(s => keyedPress(s, now - pressedAt.current, unit, wordBreak));
    releasedAt.current = now;
    // After a pause of 3 units the letter is finished and decoded.
    clearTimer();
    letterTimer.current = setTimeout(() => setState(s => keyedEndLetter(s)), unit * 3);
  };

  const clear = () => {
    clearTimer();
    releasedAt.current = 0;
    setState(keyedInitial);
  };

  return (
    <>
      <InfoCard>
        <Segmented
          options={[
            { key: 'sound' as Output, label: 'Sound' },
            { key: 'flash' as Output, label: 'Flashlight' },
            { key: 'vibrate' as Output, label: 'Vibration' },
          ]}
          selected={output}
          onSelect={o => {
            if (isDown.current) return;
            setOutput(o);
          }}
        />
        <Text style={[typography.body, { color: t.text, marginTop: spacing.md }]}>{HINT[output]}</Text>
        <View style={{ height: spacing.md }} />
        <Stepper label="Your speed (sets what counts as a dot or a dash)" value={wpm} unit="wpm" min={MIN_WPM} max={MAX_WPM} onChange={v => setWpm(clampWpm(v))} />
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.xs }]}>
          At {wpm} wpm a dot is {Math.round(unit)} ms. A press under {Math.round(unit * 2)} ms is a dot; longer is a dash.
        </Text>
      </InfoCard>

      <InfoCard title="You sent">
        <Text selectable accessibilityLiveRegion="polite" style={[styles.keyed, { color: t.text }]}>
          {state.sent.trim() || 'Nothing yet. Press the key below.'}
        </Text>
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>Decoded</Text>
        <Text accessibilityLiveRegion="polite" style={[typography.title, { color: t.primary }]}>
          {state.text}
          {state.current ? <Text style={{ color: t.textMuted }}>{state.current}</Text> : null}
          {!state.text && !state.current ? <Text style={{ color: t.textMuted }}>…</Text> : null}
        </Text>
        {problem ? <Text style={[typography.body, { color: t.warning, marginTop: spacing.sm }]}>{problem}</Text> : null}
        <View style={styles.rowTopSm}>
          <Pill label="Clear" onPress={clear} disabled={!state.sent && !state.current} />
        </View>
      </InfoCard>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Morse key. Press and hold to send."
        onPressIn={press}
        onPressOut={release}
        style={[styles.key, { backgroundColor: down ? t.accent : t.primary, borderColor: t.text }]}>
        <Text style={[typography.title, { color: t.onPrimary }]}>{down ? 'Sending…' : 'Press and hold'}</Text>
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  rowTopSm: { marginTop: spacing.sm, flexDirection: 'row' },
  keyed: { fontSize: 22, fontWeight: '600', letterSpacing: 1, minHeight: 32 },
  key: { height: 200, borderRadius: radius.lg, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
