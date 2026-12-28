import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `SensorInfo`
 * (android/app/src/main/java/com/pranay/androidcheck/sensorinfo/SensorInfoModule.kt).
 * Live readings arrive as DeviceEventEmitter events named 'AndriodCheckSensor'; see ./sensorInfo.ts.
 */
export interface Spec extends TurboModule {
  /** Every sensor on the device (SensorManager.getSensorList(TYPE_ALL)). */
  getSensors(): Promise<Object>;
  /**
   * Start streaming one sensor. Resolves { status: 'started' | 'permissionRequired' | 'notStreamable' | 'failed' }.
   * `intervalMs` is the maximum emit rate for continuous sensors.
   */
  startSensor(sensorId: number, intervalMs: number): Promise<Object>;
  stopSensor(sensorId: number): void;
  stopAll(): void;
}

export default TurboModuleRegistry.getEnforcing<Spec>('SensorInfo');
