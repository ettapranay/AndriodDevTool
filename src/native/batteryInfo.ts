import NativeBatteryInfo from './NativeBatteryInfo';

export type ChargeStatus = 'charging' | 'discharging' | 'full' | 'notCharging' | 'unknown';
export type AndroidHealth =
  | 'good'
  | 'overheat'
  | 'dead'
  | 'overVoltage'
  | 'failure'
  | 'cold'
  | 'unknown';
export type ChargingSource = 'ac' | 'usb' | 'wireless' | 'dock';

/** Raw reading from the Kotlin BatteryInfoModule. null = not supported / not reported. */
export type BatteryInfo = {
  percent: number | null;
  status: ChargeStatus;
  /** Android's own health report. NOT a measurement of capacity. */
  health: AndroidHealth;
  chargingSources: ChargingSource[];
  technology: string | null;
  voltageMv: number | null;
  temperatureC: number | null;
  maxChargingCurrentUa: number | null;
  maxChargingVoltageUv: number | null;
  cycleCount: number | null;
  chargeCounterUah: number | null;
  /** Unit and sign differ between manufacturers; normalise with normalizeCurrent(). */
  currentNowRaw: number | null;
  currentAverageRaw: number | null;
  energyCounterNwh: number | null;
  stateOfHealthPercent: number | null;
  chargeTimeRemainingMs: number | null;
};

export const getBatteryInfo = () => NativeBatteryInfo.getBatteryInfo() as Promise<BatteryInfo>;
