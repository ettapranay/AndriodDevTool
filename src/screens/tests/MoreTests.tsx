import React, { useEffect, useState } from 'react';
import { GestureResponderEvent, Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import {
  baroInitial,
  baroPassed,
  chargeWatchInitial,
  compassInitial,
  compassPassed,
  compassRange,
  isPlausibleField,
  isPlausiblePressure,
  lightInitial,
  lightPassed,
  MULTITOUCH_REQUIRED,
  multiTouchPassed,
  stepInitial,
  stepsPassed,
  stepsTaken,
  updateBaro,
  updateChargeWatch,
  updateCompass,
  updateLight,
  updateSteps,
} from '../../core/hwtests';
import { useBatteryMonitor } from '../../hooks/useBatteryMonitor';
import { useReadingTracker, useTestSensor } from '../../hooks/useTestSensor';
import { useWaitingHint } from '../../hooks/useWaitingHint';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, spacing, typography } from '../../theme/tokens';
import { Unsupported } from './OutputTests';
import { MeasuredResult, TestFrame, TestProps, usePassOnce } from './TestFrame';

const TYPE_MAGNETIC = 2;
const TYPE_LIGHT = 5;
const TYPE_PRESSURE = 6;
const TYPE_STEP_COUNTER = 19;

export function StreamProblem({
  stream,
  permissionText,
}: {
  stream: { status: string; message: string | null; requestPermissionAndStart: () => void };
  permissionText?: string;
}) {
  const t = useTheme();
  const { status, message } = stream;
  if (status === 'running' || status === 'starting' || status === 'idle') return null;
  if (status === 'permissionRequired' || status === 'permissionDenied') {
    return (
      <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
        <Text style={[typography.body, { color: t.textMuted }]}>
          {permissionText ?? 'Android requires a permission to read this sensor.'}
          {status === 'permissionDenied' ? ' It was denied, so this test cannot measure anything.' : ''}
        </Text>
        {status === 'permissionRequired' ? <Button label="Allow and start" onPress={stream.requestPermissionAndStart} /> : null}
      </View>
    );
  }
  return (
    <Text style={[typography.body, { color: t.danger }]}>
      The sensor could not be started ({status}{message ? `: ${message}` : ''}).
    </Text>
  );
}

// ---- multi-touch ------------------------------------------------------------------------------------

type Point = { id: string; x: number; y: number };

export function MultiTouchTest({ onClose }: TestProps) {
  const t = useTheme();
  const [points, setPoints] = useState<Point[]>([]);
  const [max, setMax] = useState(0);
  const passed = multiTouchPassed(max);
  usePassOnce('multiTouch', passed, `${max} fingers detected at once`);

  const update = (e: GestureResponderEvent) => {
    const touches = e.nativeEvent.touches;
    setPoints(touches.map(p => ({ id: String(p.identifier), x: p.locationX, y: p.locationY })));
    setMax(m => Math.max(m, touches.length));
  };

  return (
    <TestFrame
      id="multiTouch"
      instructions={`Put ${MULTITOUCH_REQUIRED} or more fingers on the pad below at the same time. Each finger shows as a circle. The test passes when ${MULTITOUCH_REQUIRED} are seen together.`}
      onClose={onClose}>
      <View
        onStartShouldSetResponder={() => true}
        onTouchStart={update}
        onTouchMove={update}
        onTouchEnd={update}
        onTouchCancel={update}
        style={{
          height: 300,
          borderRadius: radius.lg,
          borderWidth: 2,
          borderColor: passed ? t.success : t.primary,
          backgroundColor: t.surface,
          overflow: 'hidden',
        }}>
        <Text style={[typography.label, { color: t.textMuted, padding: spacing.md }]}>Touch here with several fingers</Text>
        {points.map(p => (
          <View
            key={p.id}
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: p.x - 28,
              top: p.y - 28,
              width: 56,
              height: 56,
              borderRadius: 28,
              backgroundColor: t.primary,
              opacity: 0.55,
            }}
          />
        ))}
      </View>
      <InfoCard title="Live reading">
        <MetricRow label="Fingers now" value={String(points.length)} />
        <MetricRow label="Most at once" value={String(max)} />
        <MetricRow label="Needed" value={String(MULTITOUCH_REQUIRED)} />
      </InfoCard>
      <MeasuredResult
        id="multiTouch"
        passed={passed}
        onClose={onClose}
        detail={passed ? `${max} fingers were detected at the same time.` : 'Touch the pad with more fingers.'}
      />
    </TestFrame>
  );
}

// ---- light sensor -----------------------------------------------------------------------------------

export function LightSensorTest({ onClose }: TestProps) {
  const t = useTheme();
  const { descriptor, stream } = useTestSensor(TYPE_LIGHT, true, 100);
  const state = useReadingTracker(stream.latest, lightInitial, updateLight);
  const passed = lightPassed(state);
  usePassOnce('lightSensor', passed, 'The brightness reading clearly changed');
  const waiting = useWaitingHint(stream.latest != null);

  if (descriptor === null) return <Unsupported id="lightSensor" what="This phone has no ambient light sensor." onClose={onClose} />;
  const v = stream.latest?.values[0];
  return (
    <TestFrame
      id="lightSensor"
      instructions="The light sensor is near the front camera, at the top of the screen. Cover it with a finger, then uncover it or point it at a lamp. The test passes when the reading clearly changes."
      onClose={onClose}>
      <InfoCard title="Live reading">
        <Text style={[typography.display]}>{v != null ? `${Math.round(v * 10) / 10} lx` : '...'}</Text>
        <MetricRow label="Darkest seen" value={state.count ? `${Math.round(state.min * 10) / 10} lx` : '...'} />
        <MetricRow label="Brightest seen" value={state.count ? `${Math.round(state.max * 10) / 10} lx` : '...'} />
        <MetricRow label="Sensor range" value={descriptor ? `0 to ${descriptor.maxRange} lx` : '...'} />
        {waiting ? (
          <Text style={[typography.body, { color: t.warning }]}>
            No reading has arrived yet. This sensor only reports when the light changes, so cover it and uncover it. If nothing ever appears,
            this phone does not share that sensor's readings with apps and the test cannot pass here.
          </Text>
        ) : null}
        <StreamProblem stream={stream} />
      </InfoCard>
      <MeasuredResult
        id="lightSensor"
        passed={passed}
        onClose={onClose}
        detail={passed ? 'The reading changed clearly between dark and bright.' : 'Cover the sensor, then uncover it.'}
      />
    </TestFrame>
  );
}

// ---- compass ----------------------------------------------------------------------------------------

export function CompassTest({ onClose }: TestProps) {
  const { descriptor, stream } = useTestSensor(TYPE_MAGNETIC, true, 50);
  const state = useReadingTracker(stream.latest, compassInitial, updateCompass);
  const passed = compassPassed(state);
  usePassOnce('compass', passed, 'Field strength was plausible and changed as the phone turned');

  if (descriptor === null) return <Unsupported id="compass" what="This phone has no magnetometer (compass sensor)." onClose={onClose} />;
  const v = stream.latest?.values ?? [];
  const mag = v.length >= 3 ? Math.hypot(v[0], v[1], v[2]) : null;
  const fmt = (n: number | undefined) => (n == null ? '...' : `${n.toFixed(1)} µT`);
  return (
    <TestFrame
      id="compass"
      instructions="Hold the phone flat, then slowly turn it around in a full circle and tilt it a little. Keep it away from magnets and metal. The test passes when the magnetic field is a realistic strength and the readings change as you turn."
      onClose={onClose}>
      <InfoCard title="Live reading">
        <MetricRow label="X" value={fmt(v[0])} />
        <MetricRow label="Y" value={fmt(v[1])} />
        <MetricRow label="Z" value={fmt(v[2])} />
        <MetricRow label="Strength" value={mag != null ? `${mag.toFixed(1)} µT` : '...'} />
        <MetricRow label="Realistic strength (10 to 150 µT)" value={mag == null ? '...' : isPlausibleField(mag) ? 'Yes' : 'No'} />
        <MetricRow label="Change while turning" value={state.count ? `${compassRange(state).toFixed(1)} µT (need 20)` : '...'} />
        <StreamProblem stream={stream} />
      </InfoCard>
      <MeasuredResult
        id="compass"
        passed={passed}
        onClose={onClose}
        detail={passed ? 'A realistic field was measured and it changed as the phone turned.' : 'Turn the phone slowly in a circle.'}
      />
    </TestFrame>
  );
}

// ---- barometer --------------------------------------------------------------------------------------

export function BarometerTest({ onClose }: TestProps) {
  const t = useTheme();
  const { descriptor, stream } = useTestSensor(TYPE_PRESSURE, true, 200);
  const state = useReadingTracker(stream.latest, baroInitial, updateBaro);
  const passed = baroPassed(state);
  usePassOnce('barometer', passed, 'Air pressure readings were realistic');

  if (descriptor === null) {
    return <Unsupported id="barometer" what="This phone has no barometer (air pressure sensor). Many budget phones leave it out." onClose={onClose} />;
  }
  const v = stream.latest?.values[0];
  return (
    <TestFrame
      id="barometer"
      instructions="Nothing to do: the app just reads the air pressure for a moment. The test passes when several readings arrive and every one is a realistic pressure."
      onClose={onClose}>
      <InfoCard title="Live reading">
        <Text style={[typography.display, { color: t.text }]}>{v != null ? `${v.toFixed(1)} hPa` : '...'}</Text>
        <MetricRow label="Readings received" value={String(state.count)} />
        <MetricRow label="Realistic (300 to 1100 hPa)" value={v == null ? '...' : isPlausiblePressure(v) ? 'Yes' : 'No'} />
        <StreamProblem stream={stream} />
      </InfoCard>
      <MeasuredResult
        id="barometer"
        passed={passed}
        onClose={onClose}
        detail={passed ? 'Realistic air pressure readings were received.' : 'Waiting for readings...'}
      />
    </TestFrame>
  );
}

// ---- step counter -----------------------------------------------------------------------------------

export function StepCounterTest({ onClose }: TestProps) {
  const { descriptor, stream } = useTestSensor(TYPE_STEP_COUNTER, true, 100);
  const state = useReadingTracker(stream.latest, stepInitial, updateSteps);
  const passed = stepsPassed(state);
  usePassOnce('stepCounter', passed, `${stepsTaken(state)} steps counted`);

  if (descriptor === null) return <Unsupported id="stepCounter" what="This phone has no hardware step counter." onClose={onClose} />;
  return (
    <TestFrame
      id="stepCounter"
      instructions="Hold the phone and walk at least 3 steps. Android may deliver step counts in small batches, so wait a few seconds after walking."
      onClose={onClose}>
      <InfoCard title="Live reading">
        <MetricRow label="Steps counted in this test" value={String(stepsTaken(state))} />
        <MetricRow label="Needed" value="3" />
        <StreamProblem stream={stream} permissionText='Android requires the "Physical activity" permission to read the step counter.' />
      </InfoCard>
      <MeasuredResult
        id="stepCounter"
        passed={passed}
        onClose={onClose}
        detail={passed ? `${stepsTaken(state)} steps were counted.` : 'Walk a few steps.'}
      />
    </TestFrame>
  );
}

// ---- charging ---------------------------------------------------------------------------------------

export function ChargingTest({ onClose }: TestProps) {
  const t = useTheme();
  const { info, error } = useBatteryMonitor(1000, true);
  const [watch, setWatch] = useState(chargeWatchInitial);
  const plugged = info ? info.chargingSources.length > 0 || info.status === 'charging' : null;
  useEffect(() => {
    if (plugged == null) return;
    setWatch(w => updateChargeWatch(w, plugged));
  }, [plugged]);
  usePassOnce('charging', watch.changed, 'The charger connection change was detected');

  const label = (p: boolean | null) => (p == null ? '...' : p ? 'Charger connected' : 'On battery');
  return (
    <TestFrame
      id="charging"
      instructions="If a charger is connected, unplug it. If not, plug one in. The test passes when the app sees the connection change. Use a wall charger or any cable you have."
      onClose={onClose}>
      <InfoCard title="Live reading">
        <Text style={[typography.display, { color: plugged ? t.success : t.text }]}>{label(plugged)}</Text>
        <MetricRow label="Started as" value={watch.initial == null ? '...' : label(watch.initial)} />
        <MetricRow label="Charging status" value={info ? info.status : '...'} />
        <MetricRow label="Source" value={info ? (info.chargingSources.length ? info.chargingSources.join(', ') : 'None') : '...'} />
        <MetricRow label="Change seen" value={watch.changed ? 'Yes' : 'Not yet'} />
        {error ? <Text style={[typography.body, { color: t.danger }]}>Battery could not be read: {error}</Text> : null}
      </InfoCard>
      <MeasuredResult
        id="charging"
        passed={watch.changed}
        onClose={onClose}
        detail={watch.changed ? 'The charger connection change was detected.' : 'Plug in or unplug the charger.'}
      />
    </TestFrame>
  );
}
