import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { useTheme } from '../../theme/ThemeProvider';
import { useReducedMotion } from './motion';
import { deriveWaveState, waveLook, waveNeedsLoop, wavePath, waveSize, WaveState } from './waveModel';

export { deriveWaveState };
export type { WaveState };

type Props = {
  state: WaveState;
  /** Real microphone level 0..1 while listening, or null. */
  level: number | null;
  width: number;
  height: number;
};

/**
 * Alfred's Sky Blue Wave: three layered sine waves. They are drawn once (static SVG paths) and animated with the native driver:
 * horizontal drift, vertical scale (amplitude) and a pulse. When the state does not need motion the animation loop is stopped, so the
 * wave costs nothing while idle, and the phone's "remove animations" setting makes it fully still.
 */
export function SkyWave({ state, level, width, height }: Props) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const size = waveSize(width, height);
  const look = waveLook(state, level, reduced);
  const drift = useRef(new Animated.Value(0)).current;
  const amp = useRef(new Animated.Value(look.amplitude)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  // amplitude follows the model smoothly
  useEffect(() => {
    Animated.timing(amp, { toValue: look.amplitude, duration: look.reactive ? 90 : 320, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [amp, look.amplitude, look.reactive]);

  const needsLoop = waveNeedsLoop(look);
  useEffect(() => {
    if (!needsLoop) {
      drift.stopAnimation();
      pulse.stopAnimation();
      pulse.setValue(0);
      return;
    }
    const loops: Animated.CompositeAnimation[] = [];
    if (look.speed > 0) {
      drift.setValue(0);
      const l = Animated.loop(Animated.timing(drift, { toValue: 1, duration: Math.round(6000 / look.speed), easing: Easing.linear, useNativeDriver: true }));
      loops.push(l);
    }
    if (look.pulse) {
      loops.push(Animated.loop(Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])));
    }
    loops.forEach(l => l.start());
    return () => loops.forEach(l => l.stop());
  }, [needsLoop, look.speed, look.pulse, drift, pulse]);

  const mid = size.height / 2;
  const maxAmp = size.height * 0.42;
  const paths = useMemo(
    () =>
      [
        { d: wavePath(size.width, mid, maxAmp, 1.5, 0), k: 0 },
        { d: wavePath(size.width, mid, maxAmp * 0.75, 2, 1.2), k: 1 },
        { d: wavePath(size.width, mid, maxAmp * 0.5, 2.5, 2.4), k: 2 },
      ] satisfies { d: string; k: number }[],
    [size.width, mid, maxAmp],
  );
  const colors = look.tone === 'warning' ? [t.warning, t.warning, t.warning] : [t.wave, t.waveAlt, t.waveHighlight];
  const opacity = [0.95, 0.6, 0.4];
  const dir = [1, -1, 1];
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] });

  return (
    <View style={[styles.clip, { width: size.width, height: size.height }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {paths.map(p => {
        const tx = drift.interpolate({ inputRange: [0, 1], outputRange: dir[p.k] > 0 ? [0, -size.width] : [-size.width, 0] });
        return (
          <Animated.View
            key={p.k}
            style={[StyleSheet.absoluteFill, { opacity: opacity[p.k], transform: [{ translateX: tx }, { scaleY: Animated.multiply(amp, p.k === 0 ? scale : 1) }] }]}>
            <Svg width={size.width * 2} height={size.height}>
              <Defs>
                <LinearGradient id={`g${p.k}`} x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0" stopColor={colors[p.k]} stopOpacity="0.15" />
                  <Stop offset="0.5" stopColor={colors[p.k]} stopOpacity="1" />
                  <Stop offset="1" stopColor={colors[p.k]} stopOpacity="0.15" />
                </LinearGradient>
              </Defs>
              <Path d={p.d} stroke={`url(#g${p.k})`} strokeWidth={p.k === 0 ? 4 : 3} fill="none" strokeLinecap="round" />
            </Svg>
          </Animated.View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({ clip: { overflow: 'hidden' } });
