import React, { useEffect, useRef, useState } from 'react';
import { GestureResponderEvent, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../../components/Button';
import { cellIndex } from '../../core/hwtests';
import { useTestStore } from '../../store/testStore';
import { borderWidth, radius, spacing, typography } from '../../theme/tokens';
import type { TestProps } from './TestFrame';

const COLS = 6;
const ROWS = 12;
const TOTAL = COLS * ROWS;

/** Full-screen grid: every cell must be touched. Passing is measured from real touch events. */
export function TouchTest({ onClose }: TestProps) {
  const insets = useSafeAreaInsets();
  const setResult = useTestStore(s => s.setResult);
  const [touched, setTouched] = useState<Set<number>>(new Set());
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [maxTouches, setMaxTouches] = useState(0);
  const saved = useRef(false);

  const handle = (e: GestureResponderEvent) => {
    const touches = e.nativeEvent.touches;
    setMaxTouches(m => Math.max(m, touches.length));
    setTouched(prev => {
      let next: Set<number> | null = null;
      for (const p of touches) {
        const i = cellIndex(p.locationX, p.locationY, size.w, size.h, COLS, ROWS);
        if (i >= 0 && !prev.has(i) && !(next && next.has(i))) {
          next = next ?? new Set(prev);
          next.add(i);
        }
      }
      return next ?? prev;
    });
  };

  const complete = touched.size === TOTAL;
  useEffect(() => {
    if (complete && !saved.current) {
      saved.current = true;
      setResult('touch', 'passed', `All ${TOTAL} areas responded; ${maxTouches} simultaneous ${maxTouches === 1 ? 'touch' : 'touches'} seen`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [complete]);

  return (
    <View style={[styles.full, { paddingTop: insets.top }]}>
      <StatusBar barStyle="light-content" />
      <View
        style={styles.grid}
        onLayout={e => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={handle}
        onResponderMove={handle}>
        {Array.from({ length: TOTAL }, (_, i) => (
          <View
            key={i}
            pointerEvents="none"
            style={[styles.cell, { width: `${100 / COLS}%`, height: `${100 / ROWS}%`, backgroundColor: touched.has(i) ? '#1B9E5A' : '#2A3238' }]}
          />
        ))}
      </View>
      <View style={[styles.bar, { paddingBottom: insets.bottom + spacing.md }]}>
        <Text style={[typography.heading, styles.barText]}>
          {complete ? `Passed: all ${TOTAL} areas respond` : `${touched.size} / ${TOTAL} areas touched`}
        </Text>
        <Text style={[typography.label, styles.barText]}>
          Drag one finger slowly over the grey squares. Try two or three fingers at once to test multi-touch
          (seen so far: {maxTouches}). Tap the edge squares rather than swiping from the edge.
        </Text>
        <View style={styles.row}>
          <View style={styles.flex}>
            <Button label={complete ? 'Done' : 'Close'} variant="secondary" onPress={onClose} />
          </View>
          {!complete ? (
            <View style={styles.flex}>
              <Button
                label="Some areas fail"
                variant="danger"
                onPress={() => {
                  setResult('touch', 'failed', `${touched.size} of ${TOTAL} areas responded`);
                  onClose();
                }}
              />
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

type Step = { name: string; render: () => React.ReactNode };

const BARS = ['#FFFFFF', '#FFFF00', '#00FFFF', '#00FF00', '#FF00FF', '#FF0000', '#0000FF', '#000000'];
const ramp = (channel: 'g' | 'r' | 'gr' | 'b', n = 32) =>
  Array.from({ length: n }, (_, i) => {
    const v = Math.round((i / (n - 1)) * 255);
    return channel === 'g' ? `rgb(${v},${v},${v})` : channel === 'r' ? `rgb(${v},0,0)` : channel === 'gr' ? `rgb(0,${v},0)` : `rgb(0,0,${v})`;
  });

const COLOUR_STEPS: Step[] = [
  {
    name: 'Colour bars',
    render: () => (
      <View style={styles.flexRow}>
        {BARS.map(c => (
          <View key={c} style={{ flex: 1, backgroundColor: c }} />
        ))}
      </View>
    ),
  },
  {
    name: 'Gradients',
    render: () => (
      <View style={styles.flex}>
        {(['g', 'r', 'gr', 'b'] as const).map(ch => (
          <View key={ch} style={styles.flexRow}>
            {ramp(ch).map((c, i) => (
              <View key={i} style={{ flex: 1, backgroundColor: c }} />
            ))}
          </View>
        ))}
      </View>
    ),
  },
];

const PIXEL_COLOURS = ['#FFFFFF', '#000000', '#FF0000', '#00FF00', '#0000FF'];
const PIXEL_STEPS: Step[] = PIXEL_COLOURS.map(c => ({
  name: c === '#FFFFFF' ? 'White' : c === '#000000' ? 'Black' : c === '#FF0000' ? 'Red' : c === '#00FF00' ? 'Green' : 'Blue',
  render: () => <View style={[styles.flex, { backgroundColor: c }]} />,
}));

/** Tap-through full-screen patterns; the user judges them, so the result is "confirmed", never "passed". */
function PatternTest({
  id,
  steps,
  hint,
  question,
  yes,
  no,
  yesDetail,
  noDetail,
  onClose,
}: TestProps & {
  id: 'colour' | 'deadPixel';
  steps: Step[];
  hint: string;
  question: string;
  yes: string;
  no: string;
  yesDetail: string;
  noDetail: string;
}) {
  const insets = useSafeAreaInsets();
  const setResult = useTestStore(s => s.setResult);
  const [i, setI] = useState(0);
  const asking = i >= steps.length;
  return (
    <View style={styles.full}>
      {!asking ? (
        <Pressable style={styles.flex} onPress={() => setI(n => n + 1)} accessibilityLabel="Next pattern">
          {steps[i].render()}
        </Pressable>
      ) : (
        <View style={[styles.flex, styles.ask, { paddingTop: insets.top + spacing.xl }]}>
          <Text style={[typography.title, styles.barText]}>{question}</Text>
          <Text style={[typography.body, styles.barText]}>{hint}</Text>
          <View style={{ gap: spacing.sm, alignSelf: 'stretch' }}>
            <Button
              label={yes}
              onPress={() => {
                setResult(id, 'confirmed', yesDetail);
                onClose();
              }}
            />
            <Button
              label={no}
              variant="danger"
              onPress={() => {
                setResult(id, 'failed', noDetail);
                onClose();
              }}
            />
            <Button label="Look again" variant="secondary" onPress={() => setI(0)} />
          </View>
          <Text style={[typography.label, styles.barText]}>
            The app cannot see the panel, so your answer is recorded as "Confirmed by you".
          </Text>
        </View>
      )}
      {!asking ? (
        <View pointerEvents="box-none" style={[styles.pill, { bottom: insets.bottom + spacing.md }]}>
          <Text style={[typography.label, styles.pillText]}>
            {steps[i].name} ({i + 1}/{steps.length}). Tap anywhere for the next pattern.
          </Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button">
            <Text style={[typography.label, styles.pillText, { fontWeight: '700' }]}>CLOSE</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

export const ColourTest = ({ onClose }: TestProps) => (
  <PatternTest
    id="colour"
    steps={COLOUR_STEPS}
    onClose={onClose}
    question="Did the colours look right?"
    hint="Look for a colour tint, missing colours, flicker, or visible stripes in the gradients."
    yes="Yes, colours look right"
    no="No, something looked wrong"
    yesDetail="Colour bars and gradients looked correct"
    noDetail="Colour or banding problem reported"
  />
);

export const DeadPixelTest = ({ onClose }: TestProps) => (
  <PatternTest
    id="deadPixel"
    steps={PIXEL_STEPS}
    onClose={onClose}
    question="Did you see any stuck pixels?"
    hint="A stuck pixel is a tiny dot that stays black, white or another colour on every pattern."
    yes="No, the screen was clean"
    no="Yes, I saw a bad pixel"
    yesDetail="No stuck pixels seen"
    noDetail="Stuck or dead pixel reported"
  />
);

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: '#000' },
  flex: { flex: 1 },
  flexRow: { flex: 1, flexDirection: 'row' },
  grid: { flex: 1, flexDirection: 'row', flexWrap: 'wrap' },
  cell: { borderWidth: borderWidth.thin, borderColor: '#111' },
  bar: { backgroundColor: '#10171B', padding: spacing.lg, gap: spacing.sm },
  barText: { color: '#E8EEF1', textAlign: 'center' },
  row: { flexDirection: 'row', gap: spacing.sm },
  ask: { backgroundColor: '#10171B', padding: spacing.xl, justifyContent: 'center', gap: spacing.lg },
  pill: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    gap: spacing.lg,
    backgroundColor: 'rgba(0,0,0,0.7)',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  pillText: { color: '#FFFFFF' },
});
