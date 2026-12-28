import React, { useEffect, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Button } from '../../components/Button';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import { Segmented } from '../../components/Segmented';
import {
  stepInitial,
  stepsTaken,
  updateSteps,
} from '../../core/hwtests';
import {
  cadence,
  dbfs,
  dbfsToBar,
  describeLux,
  gForce,
  gradePercent,
  inPlaneAngle,
  METAL_DETECT_UT,
  metalBar,
  metalCalibrationProgress,
  metalDetected,
  metalInitial,
  rangeAverage,
  rangeInitial,
  DEFAULT_FLOOR_HEIGHT_M,
  floorsFromHeight,
  relativeAltitude,
  slopeRatio,
  STANDARD_GRAVITY,
  tiltFromAccel,
  updateMetal,
  updateRange,
  walkedDistanceCm,
  formatLength,
} from '../../core/tools';
import { useMicLevel } from '../../hooks/useMicLevel';
import { useResettable } from '../../hooks/useResettable';
import { useWaitingHint } from '../../hooks/useWaitingHint';
import { useTestSensor } from '../../hooks/useTestSensor';
import { onMicLevel } from '../../native/hardwareTest';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, spacing, typography } from '../../theme/tokens';
import { StreamProblem } from '../tests/MoreTests';
import { ToolFrame, ToolProps } from './ToolFrame';

const TYPE_ACCEL = 1;
const TYPE_MAGNETIC = 2;
const TYPE_LIGHT = 5;
const TYPE_PRESSURE = 6;
const TYPE_STEP_COUNTER = 19;

function Missing({ text }: { text: string }) {
  const t = useTheme();
  return (
    <InfoCard>
      <Text style={[typography.body, { color: t.text }]}>{text}</Text>
    </InfoCard>
  );
}

function Bar({ value, color }: { value: number; color: string }) {
  const t = useTheme();
  return (
    <View style={{ height: 22, borderRadius: radius.pill, backgroundColor: t.surfaceAlt, overflow: 'hidden' }}>
      <View style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`, height: '100%', backgroundColor: color }} />
    </View>
  );
}

const fix = (n: number | null | undefined, d = 1) => (n == null || !Number.isFinite(n) ? '...' : n.toFixed(d));

// ---- light meter ------------------------------------------------------------------------------------

export function LightMeterTool({ onClose }: ToolProps) {
  const t = useTheme();
  const { descriptor, stream } = useTestSensor(TYPE_LIGHT, true, 150);
  const [stats, reset] = useResettable(stream.latest, rangeInitial, (s, v) => updateRange(s, v[0]));
  const lux = stream.latest?.values[0];
  const waiting = useWaitingHint(lux != null);
  const smallRange = descriptor != null && descriptor.maxRange < 100;
  return (
    <ToolFrame
      title="Light meter"
      subtitle="How bright is it here?"
      howTo="The light sensor sits near the front camera at the top of the screen. Point the top of the phone at the light you want to measure, or lay the phone face-up on the surface you want to check."
      onClose={onClose}>
      {descriptor === null ? (
        <Missing text="This phone has no ambient light sensor, so there is nothing to measure." />
      ) : (
        <>
          <InfoCard title="Brightness now">
            <Text style={[typography.display, { color: t.primary }]}>{lux != null ? `${fix(lux, lux < 10 ? 1 : 0)} lx` : '...'}</Text>
            <Text style={[typography.heading, { color: t.text }]}>{lux != null ? describeLux(lux) : ''}</Text>
            <MetricRow label="Lowest" value={stats.count ? `${fix(stats.min, 1)} lx` : '...'} />
            <MetricRow label="Average" value={stats.count ? `${fix(rangeAverage(stats), 1)} lx` : '...'} />
            <MetricRow label="Highest" value={stats.count ? `${fix(stats.max, 1)} lx` : '...'} />
            <MetricRow label="Sensor range" value={descriptor ? `0 to ${descriptor.maxRange} lx` : '...'} />
            <MetricRow label="Sensor" value={descriptor ? descriptor.name : '...'} />
            {waiting ? (
              <Text style={[typography.body, { color: t.warning }]}>
                This light sensor has not reported any value yet. It only sends a reading when the light changes, so try covering it with a finger
                and uncovering it. If nothing ever appears, this phone keeps that sensor for the camera or the system and does not share its readings with apps.
              </Text>
            ) : null}
            {smallRange ? (
              <Text style={[typography.body, { color: t.warning }]}>
                This sensor only reports up to {descriptor?.maxRange} lx, which is far below normal room light (a bright room is several hundred lx). Its readings
                will stop at that limit, so this phone cannot work as a real light meter.
              </Text>
            ) : null}
            <StreamProblem stream={stream} />
            <View style={{ marginTop: spacing.md }}>
              <Button label="Reset lowest / highest" variant="secondary" onPress={reset} />
            </View>
            <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
              Lux measures light falling on a surface. Phone light sensors are not laboratory instruments: expect the number to differ from a real
              light meter by 10 to 30 percent or more, and some phones cap the value. The descriptions are typical values.
            </Text>
          </InfoCard>
        </>
      )}
    </ToolFrame>
  );
}

// ---- sound meter ------------------------------------------------------------------------------------

type SoundStats = { count: number; powerSum: number; min: number; max: number };
const soundInitial: SoundStats = { count: 0, powerSum: 0, min: Infinity, max: -Infinity };

export function SoundMeterTool({ onClose }: ToolProps) {
  const t = useTheme();
  const mic = useMicLevel();
  const [now, setNow] = useState<number | null>(null);
  const [stats, setStats] = useState<SoundStats>(soundInitial);

  useEffect(() => {
    const sub = onMicLevel(l => {
      const d = dbfs(l.rms);
      setNow(prev => (prev == null ? d : prev * 0.6 + d * 0.4));
      setStats(s => ({
        count: s.count + 1,
        powerSum: s.powerSum + Math.pow(10, d / 10),
        min: Math.min(s.min, d),
        max: Math.max(s.max, d),
      }));
    });
    return () => sub.remove();
  }, []);

  const avg = stats.count ? 10 * Math.log10(stats.powerSum / stats.count) : null; // power-domain mean
  return (
    <ToolFrame
      title="Sound meter"
      subtitle="How loud is it?"
      howTo="Press the button to switch the microphone on. The app turns the sound into a loudness number right away and throws the audio away: nothing is recorded, saved or sent. Hold the bottom of the phone toward the sound."
      onClose={onClose}>
      <InfoCard title="Loudness">
        {mic.status === 'idle' || mic.status === 'permissionDenied' ? (
          <View style={{ gap: spacing.sm }}>
            {mic.status === 'permissionDenied' ? (
              <Text style={[typography.body, { color: t.warning }]}>
                Microphone permission was denied, so the meter cannot run. You can allow it in the phone's app settings.
              </Text>
            ) : null}
            <Button label="Allow microphone and start" onPress={mic.start} />
          </View>
        ) : null}
        {mic.status === 'starting' ? <Text style={[typography.body, { color: t.textMuted }]}>Starting...</Text> : null}
        {mic.status === 'failed' ? <Text style={[typography.body, { color: t.danger }]}>{mic.message ?? 'The microphone could not be started.'}</Text> : null}
        {mic.status === 'running' ? (
          <>
            <Text style={[typography.display, { color: t.primary }]}>{now != null ? `${fix(now, 0)} dBFS` : '...'}</Text>
            <Bar value={now != null ? dbfsToBar(now) : 0} color={t.primary} />
            <MetricRow label="Quietest" value={stats.count ? `${fix(stats.min, 0)} dBFS` : '...'} />
            <MetricRow label="Average" value={avg != null ? `${fix(avg, 0)} dBFS` : '...'} />
            <MetricRow label="Loudest" value={stats.count ? `${fix(stats.max, 0)} dBFS` : '...'} />
            <View style={{ marginTop: spacing.md }}>
              <Button label="Reset" variant="secondary" onPress={() => setStats(soundInitial)} />
            </View>
          </>
        ) : null}
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          dBFS means decibels relative to the loudest sound the microphone can record: 0 is the maximum and quiet rooms are far below it (for example
          -60). It is a true measurement of the microphone signal, but it is not "dB SPL" (the number sound-level meters show), because phone
          microphones are not calibrated for that and many phones also filter the sound. Use it to compare sounds on this phone, not as a safety
          or legal noise measurement.
        </Text>
      </InfoCard>
    </ToolFrame>
  );
}

// ---- metal detector ---------------------------------------------------------------------------------

export function MetalDetectorTool({ onClose }: ToolProps) {
  const t = useTheme();
  const { descriptor, stream } = useTestSensor(TYPE_MAGNETIC, true, 40);
  const [state, reset] = useResettable(stream.latest, metalInitial, updateMetal);
  const found = metalDetected(state);
  const calibrating = state.baseline == null;
  return (
    <ToolFrame
      title="Metal detector"
      subtitle="Finds iron and steel very close to the phone"
      howTo="Hold the phone still in the air, away from any metal, until calibration finishes (about a second). Then slowly move the top of the phone over the object. The bar grows when there is more magnetic field than before."
      onClose={onClose}>
      {descriptor === null ? (
        <Missing text="This phone has no magnetometer, which this tool needs." />
      ) : (
        <InfoCard title={calibrating ? 'Calibrating...' : found ? 'Metal detected' : 'Nothing detected'}>
          <Text style={[typography.display, { color: found ? t.danger : calibrating ? t.textMuted : t.success }]}>
            {calibrating ? `${Math.round(metalCalibrationProgress(state) * 100)}%` : found ? 'METAL!' : 'Clear'}
          </Text>
          <Bar value={calibrating ? metalCalibrationProgress(state) : metalBar(state)} color={found ? t.danger : t.primary} />
          <MetricRow label="Extra field now" value={calibrating ? '...' : `${fix(state.deviation, 1)} µT`} />
          <MetricRow label="Strongest this round" value={calibrating ? '...' : `${fix(state.peak, 1)} µT`} />
          <MetricRow label="Baseline (no metal)" value={state.baseline != null ? `${fix(state.baseline, 1)} µT` : '...'} />
          <MetricRow label="Detects above" value={`${METAL_DETECT_UT} µT extra`} />
          <StreamProblem stream={stream} />
          <View style={{ marginTop: spacing.md }}>
            <Button label="Recalibrate (hold still, no metal)" variant="secondary" onPress={reset} />
          </View>
          <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
            A phone only senses magnetic metals, mainly iron and steel, and only within a few centimetres. It cannot find coins, gold, silver,
            copper or aluminium, and it cannot see through walls. Magnets, speakers, car bodies and phone cases with magnets also trigger it.
          </Text>
        </InfoCard>
      )}
    </ToolFrame>
  );
}

// ---- slope and angle meter --------------------------------------------------------------------------

type SlopeMode = 'slope' | 'angle';

export function SlopeMeterTool({ onClose }: ToolProps) {
  const t = useTheme();
  const [mode, setMode] = useState<SlopeMode>('slope');
  const [frozen, setFrozen] = useState<{ angle: number; label: string } | null>(null);
  const { descriptor, stream } = useTestSensor(TYPE_ACCEL, true, 60);
  const v = stream.latest?.values;

  let live: { angle: number; label: string } | null = null;
  if (v) {
    if (mode === 'slope') {
      const tl = tiltFromAccel(v, 'flat');
      if (tl) live = { angle: tl.total, label: tl.total < 0.3 ? 'flat' : `${Math.abs(tl.x) >= Math.abs(tl.y) ? (tl.x > 0 ? 'right' : 'left') : tl.y > 0 ? 'top' : 'bottom'} edge higher` };
    } else {
      const a = inPlaneAngle(v);
      if (a != null) live = { angle: a, label: a > 0.3 ? 'leaning right' : a < -0.3 ? 'leaning left' : 'straight up' };
    }
  }
  const shown = frozen ?? live;
  const grade = shown && mode === 'slope' ? gradePercent(shown.angle) : null;
  const ratio = shown && mode === 'slope' ? slopeRatio(shown.angle) : null;

  return (
    <ToolFrame
      title="Slope and angle meter"
      subtitle="How steep is it?"
      howTo={
        mode === 'slope'
          ? 'Lay the phone flat on the slope: a ramp, roof, driveway or shelf. It shows how steep the surface is, in degrees, percent and as a ratio.'
          : 'Hold the phone upright and press one of its long edges against the object (a wall, a tree, a ladder). It shows the angle of that edge compared with straight up.'
      }
      onClose={onClose}>
      <Segmented
        options={[
          { key: 'slope' as SlopeMode, label: 'Slope (flat on it)' },
          { key: 'angle' as SlopeMode, label: 'Angle (edge against it)' },
        ]}
        selected={mode}
        onSelect={m => {
          setMode(m);
          setFrozen(null);
        }}
      />
      {descriptor === null ? (
        <Missing text="This phone has no accelerometer, which this tool needs." />
      ) : (
        <InfoCard title={frozen ? 'Held reading' : 'Live reading'}>
          <Text style={[typography.display, { color: t.primary }]}>{shown ? `${fix(Math.abs(shown.angle), 1)}°` : mode === 'angle' && v ? 'Stand it upright' : '...'}</Text>
          {shown ? <Text style={[typography.heading, { color: t.text }]}>{shown.label}</Text> : null}
          {mode === 'slope' ? (
            <>
              <MetricRow label="Grade" value={grade == null ? '...' : Number.isFinite(grade) ? `${fix(grade, 1)} %` : 'vertical'} />
              <MetricRow label="Ratio (rise in run)" value={ratio ?? (shown ? 'flat or nearly vertical' : '...')} />
            </>
          ) : (
            <MetricRow label="Signed angle" value={shown ? `${fix(shown.angle, 1)}° (+ = leaning right)` : '...'} />
          )}
          <StreamProblem stream={stream} />
          <View style={{ marginTop: spacing.md }}>
            <Button label={frozen ? 'Release the held reading' : 'Hold this reading'} variant="secondary" disabled={!live && !frozen} onPress={() => setFrozen(frozen ? null : live)} />
          </View>
          <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
            Uses the accelerometer, which is accurate to roughly half a degree to one degree. Pressing the phone can nudge it, so use "Hold this
            reading" and read the number after you lift it away. Accuracy is lower when the phone is moving or vibrating.
          </Text>
        </InfoCard>
      )}
    </ToolFrame>
  );
}

// ---- g-force meter ----------------------------------------------------------------------------------

type GStats = { count: number; max: number; min: number };
const gInitial: GStats = { count: 0, max: -Infinity, min: Infinity };

export function GForceTool({ onClose }: ToolProps) {
  const t = useTheme();
  const { descriptor, stream } = useTestSensor(TYPE_ACCEL, true, 20);
  const [stats, reset] = useResettable(stream.latest, gInitial, (s, v) => {
    const g = gForce(v);
    return g == null ? s : { count: s.count + 1, max: Math.max(s.max, g), min: Math.min(s.min, g) };
  });
  const g = stream.latest ? gForce(stream.latest.values) : null;
  return (
    <ToolFrame
      title="G-force meter"
      subtitle="How hard is the phone being pushed?"
      howTo="Shows the total push on the phone, in g (1 g is the pull of gravity). Resting on a table it should read close to 1 g (phone sensors are often a few percent off). Start from rest, then shake, swing or drop-test it gently on a soft surface to see the peak. Keep the phone safe."
      onClose={onClose}>
      {descriptor === null ? (
        <Missing text="This phone has no accelerometer, so there is nothing to measure." />
      ) : (
        <InfoCard title="Live reading">
          <Text style={[typography.display, { color: t.primary }]}>{g != null ? `${fix(g, 2)} g` : '...'}</Text>
          <Bar value={g != null ? g / 4 : 0} color={t.primary} />
          <MetricRow label="In m/s²" value={g != null ? `${fix(g * STANDARD_GRAVITY, 1)} m/s²` : '...'} />
          <MetricRow label="Peak" value={stats.count ? `${fix(stats.max, 2)} g` : '...'} />
          <MetricRow label="Lowest" value={stats.count ? `${fix(stats.min, 2)} g` : '...'} />
          <MetricRow label="Sensor limit" value={descriptor ? `${fix(descriptor.maxRange / STANDARD_GRAVITY, 1)} g` : '...'} />
          <StreamProblem stream={stream} />
          <View style={{ marginTop: spacing.md }}>
            <Button label="Reset peak" variant="secondary" onPress={reset} />
          </View>
          <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
            The reading includes gravity, which is why it is about 1 g at rest. Phone accelerometers sample a few hundred times a second and cap out at their
            sensor limit, so very short, very hard impacts can be under-reported.
          </Text>
        </InfoCard>
      )}
    </ToolFrame>
  );
}

// ---- pedometer --------------------------------------------------------------------------------------

export function PedometerTool({ onClose }: ToolProps) {
  const t = useTheme();
  const { descriptor, stream } = useTestSensor(TYPE_STEP_COUNTER, true, 200);
  const [state, reset] = useResettable(stream.latest, stepInitial, updateSteps);
  const [strideText, setStrideText] = useState('');
  const [, tick] = useState(0);
  const resetAt = useRef(Date.now());
  useEffect(() => {
    const id = setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const steps = stepsTaken(state);
  const elapsed = Date.now() - resetAt.current;
  const stride = Number.parseFloat(strideText.replace(',', '.'));
  const dist = walkedDistanceCm(steps, stride);
  const cad = cadence(steps, elapsed);
  const mins = Math.floor(elapsed / 60000);
  const secs = Math.floor((elapsed % 60000) / 1000);
  return (
    <ToolFrame
      title="Pedometer"
      subtitle="Count your steps"
      howTo="Keep the phone on you (pocket, hand or bag) and walk. The count starts at zero when you open this screen. Android delivers steps in small batches, so the number can jump a few at a time."
      onClose={onClose}>
      {descriptor === null ? (
        <Missing text="This phone has no hardware step counter, so it cannot count steps." />
      ) : (
        <InfoCard title="Steps">
          <Text style={[typography.display, { color: t.primary }]}>{state.first == null ? '...' : String(steps)}</Text>
          <MetricRow label="Time" value={`${mins}:${String(secs).padStart(2, '0')}`} />
          <MetricRow label="Pace" value={cad != null ? `${fix(cad, 0)} steps/min` : 'after 5 seconds'} />
          <MetricRow label="Distance" value={dist != null ? formatLength(dist) : 'enter your stride below'} />
          <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>Your stride length in cm (one step), optional</Text>
          <TextInput
            value={strideText}
            onChangeText={setStrideText}
            keyboardType="decimal-pad"
            placeholder="for example 70"
            placeholderTextColor={t.textMuted}
            accessibilityLabel="Stride length in centimetres"
            style={{ borderWidth: 1, borderColor: t.border, borderRadius: radius.md, padding: spacing.md, color: t.text, fontSize: 18 }}
          />
          <StreamProblem stream={stream} permissionText='Android requires the "Physical activity" permission to read the step counter.' />
          <View style={{ marginTop: spacing.md }}>
            <Button
              label="Start again from zero"
              variant="secondary"
              onPress={() => {
                reset();
                resetAt.current = Date.now();
                tick(n => n + 1);
              }}
            />
          </View>
          <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
            Steps come from the phone's own step counter chip. The distance is steps times the stride you enter, so it is only as good as that
            stride length. The count only covers the time this screen has been open.
          </Text>
        </InfoCard>
      )}
    </ToolFrame>
  );
}

// ---- altimeter --------------------------------------------------------------------------------------

export function AltimeterTool({ onClose }: ToolProps) {
  const t = useTheme();
  const { descriptor, stream } = useTestSensor(TYPE_PRESSURE, true, 300);
  const [ref, setRef] = useState<number | null>(null);
  const [seaText, setSeaText] = useState('');
  const p = stream.latest?.values[0];
  const rel = p != null && ref != null ? relativeAltitude(p, ref) : null;
  const floors = rel != null ? floorsFromHeight(rel, DEFAULT_FLOOR_HEIGHT_M) : null;
  const sea = Number.parseFloat(seaText.replace(',', '.'));
  const absolute = p != null && sea > 0 ? relativeAltitude(p, sea) : null;
  return (
    <ToolFrame
      title="Altimeter"
      subtitle="How much higher or lower am I?"
      howTo="Tap 'Set zero here' at your starting point (for example the ground floor). Then walk up or down: the tool shows how many metres you have gone up or down, using the air pressure."
      onClose={onClose}>
      {descriptor === null ? (
        <Missing text="This phone has no barometer (air pressure sensor), which this tool needs. Many budget phones leave it out. The tool shows nothing rather than guessing a height." />
      ) : (
        <InfoCard title="Live reading">
          <Text style={[typography.display, { color: t.primary }]}>
            {rel != null ? `${rel >= 0 ? '+' : ''}${fix(rel, 1)} m` : ref == null ? 'Set zero first' : '...'}
          </Text>
          <MetricRow label="Air pressure now" value={p != null ? `${fix(p, 2)} hPa` : '...'} />
          <MetricRow label="Pressure at zero" value={ref != null ? `${fix(ref, 2)} hPa` : 'not set'} />
          <MetricRow label={`Floors (at ${DEFAULT_FLOOR_HEIGHT_M} m each)`} value={floors != null ? `${floors >= 0 ? '+' : ''}${fix(floors, 1)}` : '...'} />
          <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
            Optional: height above sea level. Enter today's sea-level pressure (hPa) from a weather report or weather app.
          </Text>
          <TextInput
            value={seaText}
            onChangeText={setSeaText}
            keyboardType="decimal-pad"
            placeholder="for example 1013"
            placeholderTextColor={t.textMuted}
            accessibilityLabel="Sea-level pressure in hectopascals"
            style={{ borderWidth: 1, borderColor: t.border, borderRadius: radius.md, padding: spacing.md, color: t.text, fontSize: 18 }}
          />
          <MetricRow label="Height above sea level" value={absolute != null ? `${fix(absolute, 0)} m` : sea > 0 ? 'pressure out of range' : 'enter pressure above'} />
          <StreamProblem stream={stream} />
          <View style={{ marginTop: spacing.md }}>
            <Button label={ref != null ? 'Set zero here again' : 'Set zero here'} disabled={p == null} onPress={() => p != null && setRef(p)} />
          </View>
          <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
            Height is worked out from the pressure change with the standard-atmosphere formula (about 8 m per hPa near sea level). Weather changes the
            pressure by itself, so only trust changes over a few minutes, and use it for relative height, not height above sea level.
          </Text>
        </InfoCard>
      )}
    </ToolFrame>
  );
}
