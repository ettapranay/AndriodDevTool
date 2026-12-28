import React from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, G, Line, Polygon, Text as SvgText } from 'react-native-svg';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import { cardinal, fieldQuality } from '../../core/tools';
import { useCompass } from '../../hooks/useCompass';
import { useTheme } from '../../theme/ThemeProvider';
import { spacing, typography } from '../../theme/tokens';
import { ToolFrame, ToolProps } from './ToolFrame';

const SIZE = 280;
const C = SIZE / 2;

function Dial({ heading }: { heading: number }) {
  const t = useTheme();
  const ticks = Array.from({ length: 72 }, (_, i) => i * 5);
  return (
    <Svg width={SIZE} height={SIZE}>
      <Circle cx={C} cy={C} r={C - 4} fill={t.surface} stroke={t.border} strokeWidth={2} />
      {/* The card turns opposite to the phone so that north stays pointing at real north. */}
      <G rotation={-heading} origin={`${C}, ${C}`}>
        {ticks.map(a => {
          const major = a % 90 === 0;
          const mid = a % 30 === 0;
          const r1 = C - 10;
          const r2 = C - (major ? 30 : mid ? 24 : 18);
          const rad = (a * Math.PI) / 180;
          return (
            <Line
              key={a}
              x1={C + r1 * Math.sin(rad)}
              y1={C - r1 * Math.cos(rad)}
              x2={C + r2 * Math.sin(rad)}
              y2={C - r2 * Math.cos(rad)}
              stroke={a === 0 ? t.danger : t.textMuted}
              strokeWidth={major ? 3 : 1.5}
            />
          );
        })}
        {[
          ['N', 0],
          ['E', 90],
          ['S', 180],
          ['W', 270],
        ].map(([l, a]) => {
          const rad = ((a as number) * Math.PI) / 180;
          const r = C - 52;
          return (
            <SvgText
              key={l}
              x={C + r * Math.sin(rad)}
              y={C - r * Math.cos(rad) + 8}
              fontSize={24}
              fontWeight="bold"
              textAnchor="middle"
              fill={l === 'N' ? t.danger : t.text}
              rotation={0}>
              {l}
            </SvgText>
          );
        })}
      </G>
      {/* Fixed marker showing where the top of the phone points. */}
      <Polygon points={`${C},${14} ${C - 9},${34} ${C + 9},${34}`} fill={t.primary} />
    </Svg>
  );
}

export function CompassTool({ onClose }: ToolProps) {
  const t = useTheme();
  const c = useCompass(true);
  const quality = c.strength != null ? fieldQuality(c.strength) : null;
  const warn =
    quality === 'strong'
      ? 'The magnetic field is very strong here. A magnet, speaker, case clasp or metal object is probably nearby, so the direction may be wrong.'
      : quality === 'weak'
      ? 'The magnetic field is unusually weak. Move away from metal and try again.'
      : c.accuracy === 0
      ? 'Android says the compass needs calibrating. Wave the phone slowly in a figure-eight a few times.'
      : null;

  return (
    <ToolFrame
      title="Compass"
      subtitle="Which way is the top of the phone pointing?"
      howTo="Hold the phone flat. The red N on the dial always points to magnetic north, and the teal arrow at the top shows where the top edge of your phone is pointing. Keep it away from magnets and metal."
      onClose={onClose}>
      {c.supported === false ? (
        <InfoCard>
          <Text style={[typography.body, { color: t.text }]}>
            This phone does not have both a magnetometer and an accelerometer, so it cannot make a compass.
            Nothing is shown rather than a made-up direction.
          </Text>
        </InfoCard>
      ) : (
        <>
          <View style={{ alignItems: 'center', gap: spacing.md }}>
            <Dial heading={c.heading ?? 0} />
            <Text style={[typography.display, { color: t.text }]}>
              {c.heading != null ? `${Math.round(c.heading) % 360}° ${cardinal(c.heading)}` : '...'}
            </Text>
          </View>
          {warn ? (
            <InfoCard>
              <Text style={[typography.body, { color: t.warning }]}>{warn}</Text>
            </InfoCard>
          ) : null}
          <InfoCard title="Details">
            <MetricRow label="Heading" value={c.heading != null ? `${c.heading.toFixed(0)}°` : '...'} />
            <MetricRow label="Field strength" value={c.strength != null ? `${c.strength.toFixed(1)} µT` : '...'} />
            <MetricRow
              label="Field check"
              value={quality == null ? '...' : quality === 'good' ? 'Normal (Earth-like)' : quality === 'strong' ? 'Too strong' : 'Too weak'}
            />
            <MetricRow
              label="Android's accuracy report"
              value={c.accuracy == null ? '...' : ['Unreliable', 'Low', 'Medium', 'High'][c.accuracy] ?? '...'}
            />
            <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
              This is magnetic north, which is the way a compass needle points. True north differs by a few degrees depending on where you are, and the app
              does not use your location to correct it. Earth's field is about 25 to 65 µT.
            </Text>
          </InfoCard>
        </>
      )}
    </ToolFrame>
  );
}
