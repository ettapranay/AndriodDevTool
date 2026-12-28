import React, { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import { Segmented } from '../../components/Segmented';
import {
  AXIS_INDEX,
  formatPressure,
  PressureSample,
  PressureUnit,
  pressureTrend,
  radToDeg,
  RotationAxis,
  rotationSince,
  rpmFromRadPerSec,
  splitTurns,
  steadinessLabel,
  steadinessScore,
  steadyInitial,
  steadyMean,
  TREND_MIN_SPAN_MIN,
  updateSteady,
} from '../../core/tools';
import { useResettable } from '../../hooks/useResettable';
import { useTestSensor } from '../../hooks/useTestSensor';
import { useTheme } from '../../theme/ThemeProvider';
import { spacing, typography } from '../../theme/tokens';
import { StreamProblem } from '../tests/MoreTests';
import { ToolFrame, ToolProps } from './ToolFrame';

const TYPE_GYRO = 4;
const TYPE_PRESSURE = 6;

const fix = (n: number | null | undefined, d = 1) => (n == null || !Number.isFinite(n) ? '...' : n.toFixed(d));

function Missing({ text }: { text: string }) {
  const t = useTheme();
  return (
    <InfoCard>
      <Text style={[typography.body, { color: t.text }]}>{text}</Text>
    </InfoCard>
  );
}

// ---- rotation meter ---------------------------------------------------------------------------------

type PeakState = { peakRpm: number };
const peakInitial: PeakState = { peakRpm: 0 };

export function RotationMeterTool({ onClose }: ToolProps) {
  const t = useTheme();
  const [axis, setAxis] = useState<RotationAxis>('z');
  const { descriptor, stream } = useTestSensor(TYPE_GYRO, true, 50);
  const [baseline, setBaseline] = useState<number[] | null>(null);
  const axisRef = useRef(axis);
  axisRef.current = axis;
  const [peak, resetPeak] = useResettable(stream.latest, peakInitial, (s, v) => {
    const w = v[AXIS_INDEX[axisRef.current]];
    return Number.isFinite(w) ? { peakRpm: Math.max(s.peakRpm, rpmFromRadPerSec(w)) } : s;
  });

  const latest = stream.latest;
  const deg = rotationSince(latest?.integral, baseline, axis);
  const { turns, remainder } = deg != null ? splitTurns(deg) : { turns: 0, remainder: 0 };
  const w = latest?.values[AXIS_INDEX[axis]];
  const zero = () => {
    setBaseline(latest?.integral ? [...latest.integral] : null);
    resetPeak();
  };

  return (
    <ToolFrame
      title="Rotation meter"
      subtitle="How far and how fast is it turning?"
      howTo="Pick the way you will turn the phone, then tap 'Zero' and turn it. The tool adds up every bit of rotation the gyroscope feels, so it counts full turns and shows the speed in degrees per second and revolutions per minute."
      onClose={onClose}>
      <Segmented
        options={[
          { key: 'z' as RotationAxis, label: 'Spin flat' },
          { key: 'x' as RotationAxis, label: 'Tilt fwd/back' },
          { key: 'y' as RotationAxis, label: 'Roll sideways' },
        ]}
        selected={axis}
        onSelect={a => {
          setAxis(a);
          setBaseline(latest?.integral ? [...latest.integral] : null);
          resetPeak();
        }}
      />
      {descriptor === null ? (
        <Missing text="This phone has no gyroscope, which this tool needs. Many budget phones leave it out. The tool shows nothing rather than guessing the rotation from other sensors." />
      ) : (
        <InfoCard title="Live reading">
          <Text style={[typography.display, { color: t.primary }]}>{deg != null ? `${fix(deg, 0)}°` : '...'}</Text>
          <Text style={[typography.heading, { color: t.text }]}>
            {deg != null ? `${turns} full turn${Math.abs(turns) === 1 ? '' : 's'} and ${fix(Math.abs(remainder), 0)}°` : ''}
          </Text>
          <MetricRow label="Speed now" value={w != null ? `${fix(radToDeg(w), 0)}°/s` : '...'} />
          <MetricRow label="Revolutions per minute" value={w != null ? `${fix(rpmFromRadPerSec(w), 1)} rpm` : '...'} />
          <MetricRow label="Fastest this round" value={`${fix(peak.peakRpm, 1)} rpm`} />
          <MetricRow label="Gyroscope" value={descriptor ? descriptor.name : '...'} />
          <StreamProblem stream={stream} />
          <View style={{ marginTop: spacing.md }}>
            <Button label="Zero" variant="secondary" onPress={zero} />
          </View>
          <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
            Positive means counter-clockwise when you look at the screen (for 'Spin flat'). A gyroscope adds up tiny errors, so the total slowly drifts,
            typically by a degree or two per minute, and it can saturate at its maximum speed
            {descriptor ? ` (${fix(radToDeg(descriptor.maxRange), 0)}°/s on this phone)` : ''}. Spins faster than that are under-counted.
          </Text>
        </InfoCard>
      )}
    </ToolFrame>
  );
}

// ---- steadiness meter -------------------------------------------------------------------------------

const STEADY_SECONDS = 10;

export function SteadinessMeterTool({ onClose }: ToolProps) {
  const t = useTheme();
  const { descriptor, stream } = useTestSensor(TYPE_GYRO, true, 50);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [left, setLeft] = useState(STEADY_SECONDS);
  const [state, setState] = useState(steadyInitial);
  const runningRef = useRef(false);

  useEffect(() => {
    if (running && stream.latest) setState(s => updateSteady(s, stream.latest!.values));
  }, [stream.latest, running]);

  useEffect(() => {
    if (!running) return;
    runningRef.current = true;
    const started = Date.now();
    const id = setInterval(() => {
      const remaining = Math.max(0, STEADY_SECONDS - (Date.now() - started) / 1000);
      setLeft(Math.ceil(remaining));
      if (remaining <= 0) {
        clearInterval(id);
        setRunning(false);
        setDone(true);
      }
    }, 200);
    return () => clearInterval(id);
  }, [running]);

  const start = () => {
    setState(steadyInitial);
    setDone(false);
    setLeft(STEADY_SECONDS);
    setRunning(true);
  };
  const mean = steadyMean(state);

  return (
    <ToolFrame
      title="Steadiness meter"
      subtitle="How steady are your hands?"
      howTo={`Hold the phone out in front of you as steadily as you can, like taking a photo. Tap Start and keep still for ${STEADY_SECONDS} seconds. The gyroscope measures every tiny twist of the phone.`}
      onClose={onClose}>
      {descriptor === null ? (
        <Missing text="This phone has no gyroscope, which this tool needs. Many budget phones leave it out." />
      ) : (
        <InfoCard title={running ? `Hold still... ${left}` : done ? 'Result' : 'Ready'}>
          {done && mean != null ? (
            <>
              <Text style={[typography.display, { color: t.primary }]}>{steadinessScore(mean)} / 100</Text>
              <Text style={[typography.heading, { color: t.text }]}>{steadinessLabel(mean)}</Text>
            </>
          ) : (
            <Text style={[typography.display, { color: t.primary }]}>{running ? `${left}s` : '...'}</Text>
          )}
          <MetricRow label="Average twist speed" value={mean != null ? `${fix(mean, 2)}°/s` : '...'} />
          <MetricRow label="Biggest twist" value={state.count ? `${fix(state.max, 1)}°/s` : '...'} />
          <MetricRow label="Readings" value={String(state.count)} />
          <StreamProblem stream={stream} />
          <View style={{ marginTop: spacing.md }}>
            <Button label={running ? 'Measuring...' : done ? 'Try again' : 'Start'} disabled={running} onPress={start} />
          </View>
          <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
            The score is 100 minus the average twist speed, scaled so that 30°/s or more scores 0. The word bands (rock steady, steady, shaky) are this
            app's own rule of thumb, not a medical or photographic standard. Breathing and your pulse show up as small twists.
          </Text>
        </InfoCard>
      )}
    </ToolFrame>
  );
}

// ---- barometer --------------------------------------------------------------------------------------

const SAMPLE_EVERY_MS = 5000;
const MAX_SAMPLES = 2160; // 3 hours

export function BarometerTool({ onClose }: ToolProps) {
  const t = useTheme();
  const [unit, setUnit] = useState<PressureUnit>('hPa');
  const { descriptor, stream } = useTestSensor(TYPE_PRESSURE, true, 500);
  const p = stream.latest?.values[0];
  const latestP = useRef<number | undefined>(undefined);
  latestP.current = p;
  const samples = useRef<PressureSample[]>([]);
  const [, tick] = useState(0);
  const [range, setRange] = useState<{ min: number; max: number } | null>(null);

  useEffect(() => {
    if (p != null && Number.isFinite(p)) setRange(r => (r ? { min: Math.min(r.min, p), max: Math.max(r.max, p) } : { min: p, max: p }));
  }, [p]);

  useEffect(() => {
    const id = setInterval(() => {
      const v = latestP.current;
      if (v != null && Number.isFinite(v)) {
        samples.current.push({ tMs: Date.now(), hPa: v });
        if (samples.current.length > MAX_SAMPLES) samples.current.shift();
        tick(n => n + 1);
      }
    }, SAMPLE_EVERY_MS);
    return () => clearInterval(id);
  }, []);

  const trend = pressureTrend(samples.current);
  return (
    <ToolFrame
      title="Barometer"
      subtitle="Air pressure and which way it is heading"
      howTo="Leave this screen open for a while, with the phone somewhere steady. The tool takes a pressure reading every 5 seconds and works out whether the pressure is rising, falling or steady."
      onClose={onClose}>
      {descriptor === null ? (
        <Missing text="This phone has no barometer (air pressure sensor). Many budget phones leave it out. The tool shows nothing rather than guessing the pressure." />
      ) : (
        <>
          <Segmented
            options={(['hPa', 'inHg', 'mmHg', 'kPa'] as PressureUnit[]).map(u => ({ key: u, label: u }))}
            selected={unit}
            onSelect={setUnit}
          />
          <InfoCard title="Air pressure">
            <Text style={[typography.display, { color: t.primary }]}>{p != null ? formatPressure(p, unit) : '...'}</Text>
            <MetricRow label="Lowest since opened" value={range ? formatPressure(range.min, unit) : '...'} />
            <MetricRow label="Highest since opened" value={range ? formatPressure(range.max, unit) : '...'} />
            <MetricRow label="Barometer" value={descriptor ? descriptor.name : '...'} />
            <StreamProblem stream={stream} />
          </InfoCard>
          <InfoCard title="Trend">
            <Text style={[typography.heading, { color: t.text }]}>
              {trend?.label ?? `Watching... (needs ${TREND_MIN_SPAN_MIN} minutes of readings)`}
            </Text>
            <MetricRow label="Watched for" value={trend ? `${fix(trend.spanMin, 0)} min` : '...'} />
            <MetricRow label="Change per hour" value={trend ? `${trend.ratePerHour >= 0 ? '+' : ''}${fix(trend.ratePerHour, 2)} hPa/h` : '...'} />
            <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
              Falling pressure often goes with worsening weather and rising pressure with improving weather, but this is a hint, not a forecast. Walking up
              stairs changes the pressure too (about 1 hPa for every 8 m), so keep the phone at one height. The trend only looks at the last 3 hours
              and the words are a rough guide.
            </Text>
          </InfoCard>
        </>
      )}
    </ToolFrame>
  );
}

