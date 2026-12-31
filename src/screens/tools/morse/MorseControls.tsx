import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { clampWpm, MAX_WPM, MIN_WPM } from '../../../core/morse';
import { MAX_TONE_HZ, MIN_TONE_HZ } from '../../../core/morseLearn';
import { PlayerStatus } from '../../../hooks/useMorsePlayer';
import { useMorseStore } from '../../../store/morseStore';
import { useTheme } from '../../../theme/ThemeProvider';
import { radius, spacing, TOUCH, typography } from '../../../theme/tokens';

/** Small rounded button used all over the Morse screens. */
export function Pill({
  label,
  onPress,
  selected,
  disabled,
  tone = 'neutral',
  accessibilityLabel,
  flex,
}: {
  label: string;
  onPress: () => void;
  selected?: boolean;
  disabled?: boolean;
  tone?: 'neutral' | 'primary' | 'danger';
  accessibilityLabel?: string;
  flex?: boolean;
}) {
  const t = useTheme();
  const bg = selected || tone === 'primary' ? t.primary : tone === 'danger' ? t.danger : t.surfaceAlt;
  const fg = selected || tone === 'primary' || tone === 'danger' ? t.onPrimary : t.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.pill, flex && styles.flex, { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }]}>
      <Text style={[typography.body, { color: fg }, styles.semibold]}>{label}</Text>
    </Pressable>
  );
}

/** "- 15 wpm +" control bound to the saved speed. */
export function Stepper({ label, value, unit, onChange, min, max, step = 1 }: { label: string; value: number; unit: string; onChange: (v: number) => void; min: number; max: number; step?: number }) {
  const t = useTheme();
  return (
    <View style={styles.stepper}>
      <Text style={[typography.label, { color: t.textMuted }]}>{label}</Text>
      <View style={styles.stepRow}>
        <Pill label="−" accessibilityLabel={`Decrease ${label}`} disabled={value <= min} onPress={() => onChange(Math.max(min, value - step))} />
        <Text style={[typography.heading, { color: t.text }, styles.valueBox]} accessibilityLiveRegion="polite">
          {value} {unit}
        </Text>
        <Pill label="+" accessibilityLabel={`Increase ${label}`} disabled={value >= max} onPress={() => onChange(Math.min(max, value + step))} />
      </View>
    </View>
  );
}

export function SpeedControls() {
  const wpm = useMorseStore(s => s.wpm);
  const toneHz = useMorseStore(s => s.toneHz);
  const setWpm = useMorseStore(s => s.setWpm);
  const setToneHz = useMorseStore(s => s.setToneHz);
  return (
    <View style={styles.speed}>
      <Stepper label="Speed" value={wpm} unit="wpm" min={MIN_WPM} max={MAX_WPM} onChange={v => setWpm(clampWpm(v))} />
      <Stepper label="Tone pitch" value={toneHz} unit="Hz" min={MIN_TONE_HZ} max={MAX_TONE_HZ} step={50} onChange={setToneHz} />
    </View>
  );
}

export function OutputChips() {
  const sound = useMorseStore(s => s.sound);
  const vibrate = useMorseStore(s => s.vibrate);
  const flash = useMorseStore(s => s.flash);
  const setOutputs = useMorseStore(s => s.setOutputs);
  const t = useTheme();
  // At least one output must stay on, otherwise Play would do nothing.
  const toggle = (key: 'sound' | 'vibrate' | 'flash') => {
    const next = { sound, vibrate, flash, [key]: !{ sound, vibrate, flash }[key] };
    if (next.sound || next.vibrate || next.flash) setOutputs(next);
  };
  return (
    <View>
      <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.xs }]}>Play with</Text>
      <View style={styles.row}>
        <Pill label="Sound" selected={sound} onPress={() => toggle('sound')} />
        <Pill label="Vibration" selected={vibrate} onPress={() => toggle('vibrate')} />
        <Pill label="Flashlight" selected={flash} onPress={() => toggle('flash')} />
      </View>
    </View>
  );
}

/** Play / Pause / Resume / Stop plus a progress bar. */
export function Transport({
  status,
  index,
  total,
  onPlay,
  onPause,
  onResume,
  onStop,
  disabled,
}: {
  status: PlayerStatus;
  index: number;
  total: number;
  onPlay: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  disabled?: boolean;
}) {
  const t = useTheme();
  const pct = total > 0 ? Math.min(100, Math.round((Math.min(index + 1, total) / total) * 100)) : 0;
  return (
    <View>
      <View style={styles.row}>
        {status === 'idle' ? <Pill label="Play" tone="primary" flex disabled={disabled} onPress={onPlay} /> : null}
        {status === 'playing' ? <Pill label="Pause" tone="primary" flex onPress={onPause} /> : null}
        {status === 'paused' ? <Pill label="Resume" tone="primary" flex onPress={onResume} /> : null}
        <Pill label="Stop" flex disabled={status === 'idle'} onPress={onStop} />
      </View>
      {status !== 'idle' ? (
        <View
          style={[styles.track, { backgroundColor: t.surfaceAlt }]}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: pct }}>
          <View style={[styles.fill, { backgroundColor: t.primary, width: `${pct}%` }]} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  semibold: { fontWeight: '600' },
  valueBox: { minWidth: 84, textAlign: 'center' },
  pill: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', minHeight: TOUCH },
  flex: { flex: 1 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stepper: { flex: 1, minWidth: 150 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
  speed: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  track: { height: 8, borderRadius: radius.pill, overflow: 'hidden', marginTop: spacing.sm },
  fill: { height: 8, borderRadius: radius.pill },
});
