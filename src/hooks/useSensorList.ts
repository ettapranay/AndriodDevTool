import { useEffect, useState } from 'react';
import { getSensors, SensorDescriptor } from '../native/sensorInfo';

/** Reads the device's sensor list once (it does not change while the app runs). */
export function useSensorList() {
  const [sensors, setSensors] = useState<SensorDescriptor[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getSensors()
      .then(setSensors)
      .catch(e => setError(String(e?.message ?? e)));
  }, []);
  return { sensors, error };
}
