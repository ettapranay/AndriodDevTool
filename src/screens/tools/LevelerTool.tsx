import React, { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import { Segmented } from '../../components/Segmented';
import { applyZero, isLevel, LevelMode, LEVEL_TOLERANCE_DEG, Tilt, tiltFromAccel } from '../../core/tools';
import { useTestSensor } from '../../hooks/useTestSensor';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, spacing, typography } from '../../theme/tokens';
import { ToolFrame, ToolProps } from './ToolFrame';

const TYPE_ACCEL = 1;
const BOX = 280;
const BUBBLE = 56;
const MAX_DEG = 10; // bubble reaches the edge at this tilt

export function LevelerTool({ onClose }: ToolProps) {
  const t = useTheme();
  const [mode, setMode] = useState<LevelMode>('flat');
  const [zero, setZero] = useState<{ x: number; y: number } | null>(null);
  const { descriptor, stream } = useTestSensor(TYPE_ACCEL, true, 40);
  const [settingZero, setSettingZero] = useState(false);
  const rawRef = useRef<{ x: number; y: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const raw = stream.latest ? tiltFromAccel(stream.latest.values, mode) : null;
  const tilt: Tilt | null = raw ? applyZero(raw, zero) : null;
  const level = isLevel(tilt);
  rawRef.current = raw ? { x: raw.x, y: raw.y } : null;

  // Pressing the button nudges the phone, so wait 2 seconds for your finger to lift before reading.
  const startZero = () => {
    if (zero) {
      setZero(null);
      return;
    }
    setSettingZero(true);
    timer.current = setTimeout(() => {
      setZero(rawRef.current);
      setSettingZero(false);
    }, 2000);
  };

  const half = (BOX - BUBBLE) / 2;
  const clamp = (v: number) => Math.max(-1, Math.min(1, v / MAX_DEG));
  const bx = tilt ? clamp(tilt.x) * half : 0;
  const by = tilt && mode === 'flat' ? -clamp(tilt.y) * half : 0;
  const color = level ? t.success : t.primary;
  const side = tilt ? (tilt.x > 0 ? 'right edge higher' : tilt.x < 0 ? 'left edge higher' : '') : '';

  return (
    <ToolFrame
      title="Leveler"
      subtitle="Is it flat? Is it straight?"
      howTo={
        mode === 'flat'
          ? 'Lay the phone flat on the surface you want to check. The bubble slides toward the higher side, just like a real spirit level. When the circle turns green the surface is level.'
          : 'Stand the phone upright on its long edge against a wall or a picture frame, in portrait. The bubble slides toward the higher side. Green means it is straight.'
      }
      onClose={onClose}>
      <Segmented
        options={[
          { key: 'flat' as LevelMode, label: 'Flat surface' },
          { key: 'upright' as LevelMode, label: 'Upright (wall)' },
        ]}
        selected={mode}
        onSelect={m => {
          setMode(m);
          setZero(null);
        }}
      />
      {descriptor === null ? (
        <InfoCard>
          <Text style={[typography.body, { color: t.text }]}>This phone has no accelerometer, so it cannot work as a level.</Text>
        </InfoCard>
      ) : (
        <>
          <View style={{ alignItems: 'center' }}>
            <View
              style={{
                width: BOX,
                height: mode === 'flat' ? BOX : BUBBLE + 24,
                borderRadius: mode === 'flat' ? BOX / 2 : radius.pill,
                borderWidth: 3,
                borderColor: color,
                backgroundColor: t.surface,
                alignItems: 'center',
                justifyContent: 'center',
              }}>
              <View style={{ position: 'absolute', width: BOX - 20, height: 1, backgroundColor: t.border }} />
              {mode === 'flat' ? <View style={{ position: 'absolute', height: BOX - 20, width: 1, backgroundColor: t.border }} /> : null}
              <View
                style={{
                  position: 'absolute',
                  width: BUBBLE + 10,
                  height: mode === 'flat' ? BUBBLE + 10 : BUBBLE + 10,
                  borderRadius: (BUBBLE + 10) / 2,
                  borderWidth: 2,
                  borderColor: t.textMuted,
                }}
              />
              <View
                style={{
                  width: BUBBLE,
                  height: BUBBLE,
                  borderRadius: BUBBLE / 2,
                  backgroundColor: color,
                  opacity: 0.8,
                  transform: [{ translateX: bx }, { translateY: by }],
                }}
              />
            </View>
            <Text style={[typography.display, { color, marginTop: spacing.md }]}>
              {tilt ? (level ? 'Level' : `${tilt.total.toFixed(1)}°`) : mode === 'upright' && stream.latest ? 'Stand it upright' : '...'}
            </Text>
          </View>
          <InfoCard title="Details">
            <MetricRow label="Left / right" value={tilt ? `${tilt.x.toFixed(1)}°` : '...'} />
            {mode === 'flat' ? <MetricRow label="Front / back" value={tilt ? `${tilt.y.toFixed(1)}°` : '...'} /> : null}
            <MetricRow label="Higher side" value={tilt && !level ? side || '...' : level ? 'Neither' : '...'} />
            <MetricRow label="Counts as level within" value={`${LEVEL_TOLERANCE_DEG}°`} />
            <View style={{ gap: spacing.sm, marginTop: spacing.md }}>
              <Button
                label={settingZero ? 'Hold still... reading in 2 seconds' : zero ? 'Zero is set (tap to clear)' : 'Set this surface as zero'}
                variant="secondary"
                disabled={!raw || settingZero}
                onPress={startZero}
              />
            </View>
            <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
              "Set zero" waits 2 seconds (so your finger can lift off the phone) and then measures from that position instead, which helps when the phone's back is not perfectly flat or a case is on. Phone
              sensors are accurate to about half a degree, so use a real level for building work.
            </Text>
          </InfoCard>
        </>
      )}
    </ToolFrame>
  );
}
