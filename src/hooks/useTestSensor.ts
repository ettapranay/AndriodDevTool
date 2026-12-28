import { useEffect, useState } from 'react';
import { getSensors, SensorDescriptor } from '../native/sensorInfo';
import { SensorEventData } from '../native/sensorInfo';
import { useSensorStream } from './useSensorStream';

/**
 * Finds the first sensor of an Android sensor type and streams it while `enabled`.
 * `descriptor` is undefined while the sensor list loads and null when the phone has no such sensor.
 */
export function useTestSensor(type: number, enabled: boolean, intervalMs = 50) {
  const [descriptor, setDescriptor] = useState<SensorDescriptor | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    getSensors()
      .then(list => !cancelled && setDescriptor(list.find(s => s.type === type && !s.isDynamic) ?? null))
      .catch(() => !cancelled && setDescriptor(null));
    return () => {
      cancelled = true;
    };
  }, [type]);
  const stream = useSensorStream(descriptor?.id ?? -1, enabled && descriptor != null, intervalMs);
  return { descriptor, stream };
}

/** Folds every new sensor reading into a state with `update`. */
export function useReadingTracker<S>(latest: SensorEventData | null, initial: S, update: (s: S, v: number[]) => S) {
  const [state, setState] = useState<S>(initial);
  useEffect(() => {
    if (latest) setState(prev => update(prev, latest.values));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latest]);
  return state;
}
