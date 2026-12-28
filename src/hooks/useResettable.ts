import { useCallback, useEffect, useState } from 'react';
import { SensorEventData } from '../native/sensorInfo';

/** Like useReadingTracker, but the running state can be cleared with `reset()`. */
export function useResettable<S>(latest: SensorEventData | null, initial: S, update: (s: S, v: number[]) => S) {
  const [state, setState] = useState<S>(initial);
  useEffect(() => {
    if (latest) setState(prev => update(prev, latest.values));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latest]);
  const reset = useCallback(() => setState(initial), [initial]);
  return [state, reset] as const;
}
