import React from 'react';
import { Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import {
  accelInitial,
  accelMoved,
  accelPassed,
  gyroInitial,
  gyroPassed,
  isNear,
  micPassed,
  micSilent,
  proximityInitial,
  proximityPassed,
  updateAccel,
  updateGyro,
  updateProximity,
} from '../../core/hwtests';
import { useMicLevel } from '../../hooks/useMicLevel';
import { useReadingTracker, useTestSensor } from '../../hooks/useTestSensor';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, spacing, typography } from '../../theme/tokens';
import { Unsupported } from './OutputTests';
import { MeasuredResult, TestFrame, TestProps, usePassOnce } from './TestFrame';

const TYPE_ACCEL = 1;
const TYPE_GYRO = 4;
const TYPE_PROXIMITY = 8;

function SensorProblem({ status, message }: { status: string; message: string | null }) {
  const t = useTheme();
  if (status === 'running' || status === 'starting' || status === 'idle') return null;
  return (
    <Text style={[typography.body, { color: t.danger }]}>
      The sensor could not be started ({status}{message ? `: ${message}` : ''}).
    </Text>
  );
}

export function ProximityTest({ onClose }: TestProps) {
  const t = useTheme();
  const { descriptor, stream } = useTestSensor(TYPE_PROXIMITY, true, 100);
  const maxRange = descriptor?.maxRange ?? 5;
  const state = useReadingTracker(stream.latest, proximityInitial, (s, v) => updateProximity(s, v[0], maxRange));
  const passed = proximityPassed(state);
  usePassOnce('proximity', passed, 'Sensor reported both near and far');

  if (descriptor === null) return <Unsupported id="proximity" what="This phone has no proximity sensor." onClose={onClose} />;
  const v = stream.latest?.values[0];
  const near = v != null ? isNear(v, maxRange) : null;
  return (
    <TestFrame
      id="proximity"
      instructions="Cover the top of the screen (near the earpiece) with your hand, then uncover it. The sensor must report both Near and Far."
      onClose={onClose}>
      <InfoCard title="Live reading">
        <Text style={[typography.display, { color: near ? t.accent : t.primary }]}>
          {near == null ? '...' : near ? 'NEAR' : 'FAR'}
        </Text>
        <MetricRow label="Distance reported" value={v != null ? `${Math.round(v * 10) / 10} cm` : '...'} />
        <MetricRow label="Sensor range" value={descriptor ? `0 to ${descriptor.maxRange} cm` : '...'} />
        <MetricRow label="Seen Near" value={state.sawNear ? 'Yes' : 'Not yet'} />
        <MetricRow label="Seen Far" value={state.sawFar ? 'Yes' : 'Not yet'} />
        <SensorProblem status={stream.status} message={stream.message} />
      </InfoCard>
      <MeasuredResult
        id="proximity"
        passed={passed}
        onClose={onClose}
        detail={passed ? 'The sensor reported both near and far.' : 'Cover and uncover the sensor.'}
      />
    </TestFrame>
  );
}

export function AccelerometerTest({ onClose }: TestProps) {
  const t = useTheme();
  const { descriptor, stream } = useTestSensor(TYPE_ACCEL, true, 50);
  const state = useReadingTracker(stream.latest, accelInitial, updateAccel);
  const passed = accelPassed(state);
  usePassOnce('accelerometer', passed, 'Gravity read about 9.8 m/s² and the readings changed with movement');

  if (descriptor === null) return <Unsupported id="accelerometer" what="This phone has no accelerometer." onClose={onClose} />;
  const v = stream.latest?.values ?? [];
  const fmt = (n: number | undefined) => (n == null ? '...' : `${n.toFixed(2)} m/s²`);
  return (
    <TestFrame
      id="accelerometer"
      instructions="Tilt the phone on its sides, then shake it gently. The test passes when gravity reads about 9.8 m/s² and the readings clearly change as you move it."
      onClose={onClose}>
      <InfoCard title="Live reading">
        <MetricRow label="X" value={fmt(v[0])} />
        <MetricRow label="Y" value={fmt(v[1])} />
        <MetricRow label="Z" value={fmt(v[2])} />
        <MetricRow label="Total" value={v.length >= 3 ? fmt(Math.hypot(v[0], v[1], v[2])) : '...'} />
        <MetricRow label="Gravity seen (≈9.8)" value={state.sawGravity ? 'Yes' : 'Not yet'} />
        <MetricRow label="Movement seen" value={accelMoved(state) ? 'Yes' : 'Not yet'} />
        <SensorProblem status={stream.status} message={stream.message} />
      </InfoCard>
      <MeasuredResult
        id="accelerometer"
        passed={passed}
        onClose={onClose}
        detail={passed ? 'Gravity and movement were both measured.' : 'Tilt and shake the phone.'}
      />
      <Text style={[typography.label, { color: t.textMuted }]}>
        Android may label this sensor's accuracy "Unreliable" until it calibrates; the test checks the readings themselves.
      </Text>
    </TestFrame>
  );
}

export function GyroscopeTest({ onClose }: TestProps) {
  const { descriptor, stream } = useTestSensor(TYPE_GYRO, true, 50);
  const state = useReadingTracker(stream.latest, gyroInitial, updateGyro);
  const passed = gyroPassed(state);
  usePassOnce('gyroscope', passed, 'Sensor reported rest and rotation');

  if (descriptor === null) {
    return <Unsupported id="gyroscope" what="This phone has no gyroscope. Many budget phones leave it out." onClose={onClose} />;
  }
  const v = stream.latest?.values ?? [];
  const fmt = (n: number | undefined) => (n == null ? '...' : `${n.toFixed(2)} rad/s`);
  return (
    <TestFrame
      id="gyroscope"
      instructions="Hold the phone still for a moment, then turn it around quickly. The test passes when the sensor reads about zero at rest and clearly higher while rotating."
      onClose={onClose}>
      <InfoCard title="Live reading">
        <MetricRow label="X" value={fmt(v[0])} />
        <MetricRow label="Y" value={fmt(v[1])} />
        <MetricRow label="Z" value={fmt(v[2])} />
        <MetricRow label="Rest seen" value={state.sawRest ? 'Yes' : 'Not yet'} />
        <MetricRow label="Rotation seen" value={state.sawRotation ? 'Yes' : 'Not yet'} />
        <SensorProblem status={stream.status} message={stream.message} />
      </InfoCard>
      <MeasuredResult id="gyroscope" passed={passed} onClose={onClose} detail={passed ? 'Rest and rotation were both measured.' : 'Hold still, then rotate the phone.'} />
    </TestFrame>
  );
}

export function MicrophoneTest({ onClose }: TestProps) {
  const t = useTheme();
  const mic = useMicLevel();
  const passed = micPassed(mic.state);
  const silent = micSilent(mic.state);
  usePassOnce('microphone', passed, 'The microphone level clearly rose above the room noise');

  return (
    <TestFrame
      id="microphone"
      instructions="The app listens only to measure loudness while this test is open. Nothing is recorded, saved or sent. Start the test, then speak or clap near the bottom of the phone."
      onClose={onClose}>
      <InfoCard title="Microphone level">
        {mic.status === 'idle' || mic.status === 'permissionDenied' ? (
          <View style={{ gap: spacing.sm }}>
            {mic.status === 'permissionDenied' ? (
              <Text style={[typography.body, { color: t.warning }]}>
                Microphone permission was denied, so the test cannot run. You can allow it in the phone's app settings.
              </Text>
            ) : null}
            <Button label="Allow microphone and start" onPress={mic.start} />
          </View>
        ) : null}
        {mic.status === 'starting' ? <Text style={[typography.body, { color: t.textMuted }]}>Starting...</Text> : null}
        {mic.status === 'failed' ? (
          <Text style={[typography.body, { color: t.danger }]}>{mic.message ?? 'The microphone could not be started.'}</Text>
        ) : null}
        {mic.status === 'running' ? (
          <>
            <View style={{ height: 22, borderRadius: radius.pill, backgroundColor: t.surfaceAlt, overflow: 'hidden' }}>
              <View style={{ width: `${Math.round(mic.level * 100)}%`, height: '100%', backgroundColor: t.primary }} />
            </View>
            <MetricRow label="Level now" value={`${Math.round(mic.level * 100)}%`} />
            <MetricRow label="Loudest so far" value={`${Math.round(Math.sqrt(mic.state.maxPeak) * 100)}%`} />
            {silent ? (
              <Text style={[typography.body, { color: t.warning }]}>
                The microphone is delivering a completely silent signal. It may be blocked or faulty.
              </Text>
            ) : null}
          </>
        ) : null}
      </InfoCard>
      <MeasuredResult
        id="microphone"
        passed={passed}
        onClose={onClose}
        detail={passed ? 'The level rose clearly above the room noise.' : 'Speak or clap near the microphone.'}
      />
    </TestFrame>
  );
}
