import { onSensorEvent, SensorDescriptor, startSensor, stopSensor } from './sensorInfo';

export type SensorProbe = {
  id: number;
  status: 'started' | 'notStreamable' | 'permissionRequired' | 'failed';
  /** Real events received during the probe. */
  events: number;
  /** False if any received value was NaN or infinite. */
  allFinite: boolean;
  message?: string;
};

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * Starts the given sensors together, counts the real events each one delivers for `ms`, then ALWAYS
 * stops them (even if something throws). Uses the same native calls as the Sensors tab. Nothing is
 * stored; only counts are kept.
 */
export async function probeSensors(sensors: SensorDescriptor[], ms: number, intervalMs = 50): Promise<SensorProbe[]> {
  const probes = new Map<number, SensorProbe>(sensors.map(s => [s.id, { id: s.id, status: 'started', events: 0, allFinite: true }]));
  const sub = onSensorEvent(e => {
    const p = probes.get(e.sensorId);
    if (!p) return;
    p.events += 1;
    if (!e.values.every(Number.isFinite)) p.allFinite = false;
  });
  const started: number[] = [];
  try {
    await Promise.all(
      sensors.map(async s => {
        const p = probes.get(s.id)!;
        try {
          const res = await startSensor(s.id, intervalMs);
          p.status = res.status;
          if (res.status === 'failed') p.message = res.message;
          if (res.status === 'started') started.push(s.id);
        } catch (e) {
          p.status = 'failed';
          p.message = String((e as Error)?.message ?? e);
        }
      }),
    );
    if (started.length) await wait(ms);
  } finally {
    sub.remove();
    for (const id of started) {
      try {
        stopSensor(id);
      } catch {}
    }
  }
  return [...probes.values()];
}
