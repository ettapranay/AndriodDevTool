import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Text as SvgText } from 'react-native-svg';
import { layoutSky, Satellite } from '../core/gps';
import { useTheme } from '../theme/ThemeProvider';
import { spacing, typography } from '../theme/tokens';

const SIZE = 280;
const PAD = 22;

/**
 * A circular sky plot of the satellites that have a REAL elevation and azimuth. The centre is straight overhead, the
 * outer ring is the horizon, and north is at the top. Satellites without a known position are not drawn (they are in the list).
 * Filled dots are used in the fix; hollow rings are only in view. Used and unused also differ in shape, not just colour.
 */
export function SkyPlot({ satellites }: { satellites: Satellite[] }) {
  const t = useTheme();
  const c = SIZE / 2;
  const radius = c - PAD;
  const marks = layoutSky(satellites, radius, c, c);
  const hidden = satellites.length - marks.length;
  const used = marks.filter(m => m.used).length;
  return (
    <View accessible accessibilityLabel={`Satellite sky plot. ${marks.length} satellites drawn, ${used} used in the fix. North is at the top.`} style={styles.wrap}>
      <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
        {[1, 2 / 3, 1 / 3].map(f => (
          <Circle key={f} cx={c} cy={c} r={radius * f} stroke={t.border} strokeWidth={1} fill="none" />
        ))}
        <Line x1={c - radius} y1={c} x2={c + radius} y2={c} stroke={t.border} strokeWidth={1} />
        <Line x1={c} y1={c - radius} x2={c} y2={c + radius} stroke={t.border} strokeWidth={1} />
        {(
          [
            ['N', c, 13],
            ['S', c, SIZE - 4],
            ['E', SIZE - 8, c + 4],
            ['W', 8, c + 4],
          ] as const
        ).map(([l, x, y]) => (
          <SvgText key={l} x={x} y={y} fontSize={12} fontWeight="bold" fill={t.textMuted} textAnchor="middle">
            {l}
          </SvgText>
        ))}
        {marks.map(m => (
          <React.Fragment key={m.key}>
            {m.used ? <Circle cx={m.x} cy={m.y} r={6} fill={t.primary} stroke={t.background} strokeWidth={1} /> : <Circle cx={m.x} cy={m.y} r={5} fill="none" stroke={t.textMuted} strokeWidth={2} />}
            {m.showLabel ? (
              <SvgText x={m.x} y={m.y - 9} fontSize={10} fill={t.text} textAnchor="middle">
                {m.label}
              </SvgText>
            ) : null}
          </React.Fragment>
        ))}
      </Svg>
      <View style={styles.legend}>
        <Text style={[typography.label, { color: t.text }]}>● Used in fix</Text>
        <Text style={[typography.label, { color: t.text }]}>○ In view only</Text>
      </View>
      {marks.length === 0 ? <Text style={[typography.label, { color: t.textMuted }]}>{satellites.length ? 'No satellite has a known position yet.' : 'No satellites to draw.'}</Text> : null}
      {hidden > 0 && marks.length > 0 ? <Text style={[typography.label, { color: t.textMuted }]}>{`${hidden} satellite${hidden === 1 ? '' : 's'} without a known position ${hidden === 1 ? 'is' : 'are'} listed but not drawn.`}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: spacing.xs },
  legend: { flexDirection: 'row', gap: spacing.lg },
});
