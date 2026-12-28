import { DeviceEventEmitter, EmitterSubscription } from 'react-native';
import NativeSensorInfo from './NativeSensorInfo';

/** One sensor as described by SensorManager. */
export type SensorDescriptor = {
  /** Position in SensorManager's sensor list (Sensor.getId() is 0 for most built-in sensors). */
  id: number;
  name: string;
  vendor: string;
  version: number;
  type: number;
  stringType: string;
  maxRange: number;
  resolution: number;
  powerMa: number;
  /** Microseconds between samples at the fastest rate. 0 = on-change events, negative = one-shot. */
  minDelayUs: number;
  maxDelayUs: number;
  /** 0 continuous, 1 on-change, 2 one-shot, 3 special trigger. */
  reportingMode: number;
  isWakeUp: boolean;
  isDynamic: boolean;
  fifoMaxEventCount: number;
  fifoReservedEventCount: number;
};

export type SensorEventData = {
  sensorId: number;
  values: number[];
  /** 3 high, 2 medium, 1 low, 0 unreliable, -1 no contact. */
  accuracy: number;
  timestampMs: number;
  /** Gyroscope only: rotation in radians added up per axis since the sensor was started (added natively at the sensor's own rate). */
  integral?: number[];
};

export type StartResult =
  | { status: 'started' }
  | { status: 'notStreamable' }
  | { status: 'permissionRequired'; permission: string }
  | { status: 'failed'; message?: string };

export const EVENT_NAME = 'AndriodCheckSensor';

export const getSensors = async (): Promise<SensorDescriptor[]> => {
  const res = (await NativeSensorInfo.getSensors()) as { sensors: SensorDescriptor[] };
  return res.sensors;
};

export const startSensor = (sensorId: number, intervalMs: number) =>
  NativeSensorInfo.startSensor(sensorId, intervalMs) as Promise<StartResult>;

export const stopSensor = (sensorId: number) => NativeSensorInfo.stopSensor(sensorId);
export const stopAllSensors = () => NativeSensorInfo.stopAll();

export const onSensorEvent = (cb: (e: SensorEventData) => void): EmitterSubscription =>
  DeviceEventEmitter.addListener(EVENT_NAME, cb);
