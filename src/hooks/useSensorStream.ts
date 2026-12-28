import { useCallback, useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Permission } from 'react-native';
import {
  onSensorEvent,
  SensorEventData,
  startSensor,
  stopSensor,
} from '../native/sensorInfo';

const HISTORY = 80;

export type StreamStatus =
  | 'idle'
  | 'starting'
  | 'running'
  | 'permissionRequired'
  | 'permissionDenied'
  | 'notStreamable'
  | 'failed';

export type SensorStream = {
  status: StreamStatus;
  /** Latest reading, or null until the first event arrives. */
  latest: SensorEventData | null;
  /** Per-value history (outer index = value index) of real readings only. */
  history: number[][];
  /** Measured events per second over the last second. */
  rateHz: number;
  /** Ask for the sensor's permission (only the step sensors need one), then start. */
  requestPermissionAndStart: () => void;
  message: string | null;
};

/**
 * Streams one sensor while `enabled` (screen focused). Always stops the native listener on cleanup,
 * so leaving the screen or unmounting never leaves a sensor running. The native side also
 * pauses everything when the app goes to the background.
 */
export function useSensorStream(sensorId: number, enabled: boolean, intervalMs = 100): SensorStream {
  const [status, setStatus] = useState<StreamStatus>('idle');
  const [latest, setLatest] = useState<SensorEventData | null>(null);
  const [history, setHistory] = useState<number[][]>([]);
  const [rateHz, setRateHz] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [permissionName, setPermissionName] = useState<string | null>(null);
  const [startNonce, setStartNonce] = useState(0);
  const counter = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setStatus('starting');
    setLatest(null);
    setHistory([]);

    const sub = onSensorEvent(e => {
      if (e.sensorId !== sensorId || cancelled) return;
      counter.current += 1;
      setLatest(e);
      setHistory(prev => {
        const next = e.values.map((v, i) => [...(prev[i] ?? []), v].slice(-HISTORY));
        return next;
      });
    });
    const rateTimer = setInterval(() => {
      setRateHz(counter.current);
      counter.current = 0;
    }, 1000);

    startSensor(sensorId, intervalMs)
      .then(res => {
        if (cancelled) {
          stopSensor(sensorId);
          return;
        }
        if (res.status === 'started') setStatus('running');
        else if (res.status === 'permissionRequired') {
          setPermissionName(res.permission);
          setStatus('permissionRequired');
        } else if (res.status === 'notStreamable') setStatus('notStreamable');
        else {
          setMessage(res.message ?? null);
          setStatus('failed');
        }
      })
      .catch(e => {
        if (!cancelled) {
          setMessage(String(e?.message ?? e));
          setStatus('failed');
        }
      });

    return () => {
      cancelled = true;
      sub.remove();
      clearInterval(rateTimer);
      stopSensor(sensorId);
    };
  }, [sensorId, enabled, intervalMs, startNonce]);

  const requestPermissionAndStart = useCallback(() => {
    if (!permissionName) return;
    PermissionsAndroid.request(permissionName as Permission).then(result => {
      if (result === PermissionsAndroid.RESULTS.GRANTED) setStartNonce(n => n + 1);
      else setStatus('permissionDenied');
    });
  }, [permissionName]);

  return { status, latest, history, rateHz, requestPermissionAndStart, message };
}
