import React, { useState } from 'react';
import { LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';

type Props = {
  /** Only real readings: callers must not pad or invent points. */
  data: number[];
  /** Number of slots on the x axis; the line fills from the right as data arrives. */
  maxPoints?: number;
  height?: number;
  color?: string;
  /** [low, high] of the y axis. Defaults to 0-100 (percent). Use e.g. the data range for mA. */
  domain?: [number, number];
  /** Draw a emphasised baseline at this y value (e.g. 0 mA) if it is inside the domain. */
  baseline?: number;
  /** Additional lines drawn on the same axes (e.g. the Y and Z axes of a 3-axis sensor). */
  extraSeries?: { data: number[]; color: string }[];
};

/** Lightweight area/line chart drawn with react-native-svg (no heavy chart library). */
export function LiveChart({
  data,
  maxPoints = 60,
  height = 90,
  color,
  domain = [0, 100],
  baseline,
  extraSeries = [],
}: Props) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const stroke = color ?? t.primary;
  const [lo, hi] = domain;
  const span = hi - lo || 1;

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  const yOf = (v: number) => height - ((Math.min(hi, Math.max(lo, v)) - lo) / span) * (height - 4) - 2;
  const step = width / (maxPoints - 1);
  const offset = (maxPoints - data.length) * step; // right-align the newest point
  const pts = data.map((v, i) => ({ x: offset + i * step, y: yOf(v) }));
  const linePath = (series: number[]) =>
    series
      .map((v, i) => `${i === 0 ? 'M' : 'L'}${(width - (series.length - 1 - i) * step).toFixed(1)},${yOf(v).toFixed(1)}`)
      .join(' ');
  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area =
    pts.length > 1 ? `${line} L${pts[pts.length - 1].x.toFixed(1)},${height} L${pts[0].x.toFixed(1)},${height} Z` : '';
  const showBaseline = baseline != null && baseline > lo && baseline < hi;

  return (
    <View style={[styles.box, { height }]} onLayout={onLayout}>
      {width > 0 && (
        <Svg width={width} height={height}>
          {[0.25, 0.5, 0.75].map(f => (
            <Line key={f} x1={0} x2={width} y1={height * f} y2={height * f} stroke={t.border} strokeWidth={1} />
          ))}
          {showBaseline ? (
            <Line x1={0} x2={width} y1={yOf(baseline!)} y2={yOf(baseline!)} stroke={t.textMuted} strokeWidth={1.5} strokeDasharray="4 4" />
          ) : null}
          {area ? <Path d={area} fill={stroke} fillOpacity={0.18} /> : null}
          {pts.length > 1 ? (
            <Path d={line} stroke={stroke} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          ) : null}
          {extraSeries.map(
            (s, i) =>
              s.data.length > 1 && (
                <Path
                  key={i}
                  d={linePath(s.data)}
                  stroke={s.color}
                  strokeWidth={2}
                  fill="none"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ),
          )}
        </Svg>
      )}
    </View>
  );
}

const styles = StyleSheet.create({ box: { width: '100%', overflow: 'hidden' } });
