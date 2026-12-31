import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';

/** True when the phone's "remove animations" setting is on. Animations then stay still. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then(v => alive && setReduced(!!v))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', v => setReduced(!!v));
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);
  return reduced;
}

/** Re-reads the clock every minute (so "overdue" and the greeting stay right while a screen is open). */
export function useNow(everyMs = 60000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

const BARS = [0.5, 0.9, 0.65, 1, 0.7, 0.85, 0.5];

/** A small listening animation. One looping value drives every bar, and it stops when `active` is false or motion is reduced. */
export function Waveform({ active, color }: { active: boolean; color?: string }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active || reduced) {
      v.setValue(0);
      return;
    }
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [active, reduced, v]);
  const c = color ?? t.danger;
  return (
    <View style={styles.wave} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {BARS.map((h, i) => (
        <Animated.View
          key={i}
          style={[
            styles.bar,
            barStyle(c, h, active),
            active && !reduced ? { transform: [{ scaleY: v.interpolate({ inputRange: [0, 0.5, 1], outputRange: i % 2 ? [0.4, 1, 0.4] : [1, 0.4, 1] }) }] } : null,
          ]}
        />
      ))}
    </View>
  );
}

/** Three dots that pulse while Alfred is working. Static when motion is reduced. */
export function TypingDots() {
  const t = useTheme();
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1100, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [reduced, v]);
  return (
    <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[0, 1, 2].map(i => (
        <Animated.View
          key={i}
          style={[styles.dot, dotStyle(t.textMuted, reduced ? 0.7 : v.interpolate({ inputRange: [0, i / 3 + 0.01, i / 3 + 0.33, 1], outputRange: [0.3, 0.3, 1, 0.3], extrapolate: 'clamp' }))]}
        />
      ))}
    </View>
  );
}

const barStyle = (backgroundColor: string, h: number, active: boolean) => ({ backgroundColor, height: 28 * h, opacity: active ? 1 : 0.35 });
const dotStyle = (backgroundColor: string, opacity: number | Animated.AnimatedInterpolation<number>) => ({ backgroundColor, opacity });

const styles = StyleSheet.create({
  wave: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 32 },
  bar: { width: 4, borderRadius: 2 },
  dots: { flexDirection: 'row', gap: 6, paddingVertical: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
