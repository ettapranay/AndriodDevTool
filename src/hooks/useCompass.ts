import { useEffect, useRef, useState } from 'react';
import { headingFromSensors, smoothAngle } from '../core/tools';
import { useTestSensor } from './useTestSensor';

const TYPE_ACCEL = 1;
const TYPE_MAGNETIC = 2;

export type CompassReading = {
  /** Smoothed magnetic-north heading in degrees, or null until both sensors have reported. */
  heading: number | null;
  /** Magnetic field strength in µT. */
  strength: number | null;
  /** Android's own accuracy report for the magnetometer (0 unreliable .. 3 high), or null. */
  accuracy: number | null;
  /** undefined while loading, null when the phone lacks a magnetometer or accelerometer. */
  supported: boolean | undefined;
  status: string;
};

/** Combines the accelerometer and magnetometer into a steady compass heading while `enabled`. */
export function useCompass(enabled: boolean): CompassReading {
  const acc = useTestSensor(TYPE_ACCEL, enabled, 40);
  const mag = useTestSensor(TYPE_MAGNETIC, enabled, 40);
  const accelRef = useRef<number[] | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [strength, setStrength] = useState<number | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);

  useEffect(() => {
    if (acc.stream.latest) accelRef.current = acc.stream.latest.values;
  }, [acc.stream.latest]);

  useEffect(() => {
    const m = mag.stream.latest;
    if (!m) return;
    setStrength(Math.hypot(m.values[0], m.values[1], m.values[2]));
    setAccuracy(typeof m.accuracy === 'number' ? m.accuracy : null);
    const a = accelRef.current;
    if (!a) return;
    const h = headingFromSensors(a, m.values);
    if (h != null) setHeading(prev => smoothAngle(prev, h, 0.2));
  }, [mag.stream.latest]);

  const supported =
    acc.descriptor === undefined || mag.descriptor === undefined ? undefined : acc.descriptor != null && mag.descriptor != null;
  return { heading, strength, accuracy, supported, status: mag.stream.status };
}
