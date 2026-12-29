import React, { useState } from 'react';
import { LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { buildTrendSegments, LINE_JOIN_MAX_GAP_MS, TrendPoint } from '../core/health';
import { useTheme } from '../theme/ThemeProvider';

/** One drawable piece: a line through 2 or more neighbouring readings, or a single dot. */
export type ChartShape = { kind: 'line'; d: string; points: { x: number; y: number }[] } | { kind: 'dot'; x: number; y: number };

const PAD_X = 6;
const PAD_Y = 6;

/** Picks the y axis. Percent metrics use 0-100; others use the real range with some room (never below a span of minSpan). */
export function chartDomain(values: number[], fixed?: [number, number], minSpan = 10): [number, number] {
  if (fixed) return fixed;
  if (!values.length) return [0, minSpan];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = Math.max(minSpan, hi - lo);
  const mid = (hi + lo) / 2;
  const pad = span * 0.1;
  return [Math.floor(mid - span / 2 - pad), Math.ceil(mid + span / 2 + pad)];
}

/**
 * Turns real readings into shapes. The x position is the reading's real timestamp (not its index), readings more than
 * maxGapMs apart are never joined, one reading on its own is a dot, and nothing is interpolated or invented.
 */
export function buildChartShapes(
  points: TrendPoint[],
  width: number,
  height: number,
  domain: [number, number],
  maxGapMs: number = LINE_JOIN_MAX_GAP_MS,
): ChartShape[] {
  if (!points.length || width <= 0 || height <= 0) return [];
  const sorted = [...points].sort((a, b) => a.at - b.at);
  const t0 = sorted[0].at;
  const t1 = sorted[sorted.length - 1].at;
  const innerW = Math.max(1, width - PAD_X * 2);
  const innerH = Math.max(1, height - PAD_Y * 2);
  const [lo, hi] = domain;
  const span = hi - lo || 1;
  const xOf = (at: number) => (t1 === t0 ? width / 2 : PAD_X + ((at - t0) / (t1 - t0)) * innerW);
  const yOf = (v: number) => PAD_Y + innerH - ((Math.min(hi, Math.max(lo, v)) - lo) / span) * innerH;

  return buildTrendSegments(sorted, maxGapMs).map<ChartShape>(run => {
    const pts = run.map(p => ({ x: xOf(p.at), y: yOf(p.value) }));
    if (pts.length === 1) return { kind: 'dot', x: pts[0].x, y: pts[0].y };
    return { kind: 'line', points: pts, d: pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') };
  });
}

type Props = {
  /** Real saved readings only. */
  points: TrendPoint[];
  domain: [number, number];
  height?: number;
  color?: string;
  /** Readings further apart than this are not joined. Defaults to 24 hours (health history); a charging session passes minutes. */
  maxGapMs?: number;
  accessibilityLabel: string;
};

/**
 * A time-based trend chart drawn with react-native-svg. Unlike LiveChart (which spaces its points evenly),
 * this places each reading at its real time and leaves gaps empty. Readings are also dots, so a single
 * reading or an isolated one is always visible. The numbers are repeated as text by the screen.
 */
export function TrendChart({ points, domain, height = 110, color, maxGapMs, accessibilityLabel }: Props) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const stroke = color ?? t.primary;
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const shapes = buildChartShapes(points, width, height, domain, maxGapMs);

  return (
    <View
      style={[styles.box, { height }]}
      onLayout={onLayout}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}>
      {width > 0 && (
        <Svg width={width} height={height}>
          {[0.25, 0.5, 0.75].map(f => (
            <Line key={f} x1={0} x2={width} y1={height * f} y2={height * f} stroke={t.border} strokeWidth={1} />
          ))}
          {shapes.map((s, i) =>
            s.kind === 'dot' ? (
              <Circle key={i} cx={s.x} cy={s.y} r={3.5} fill={stroke} />
            ) : (
              <React.Fragment key={i}>
                <Path d={s.d} stroke={stroke} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
                {s.points.map((p, j) => (
                  <Circle key={j} cx={p.x} cy={p.y} r={2.5} fill={stroke} />
                ))}
              </React.Fragment>
            ),
          )}
        </Svg>
      )}
    </View>
  );
}

const styles = StyleSheet.create({ box: { width: '100%', overflow: 'hidden' } });
