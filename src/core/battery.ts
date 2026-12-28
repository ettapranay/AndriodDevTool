import type { AndroidHealth, ChargeStatus, ChargingSource } from '../native/batteryInfo';

/**
 * Normalises BatteryManager's CURRENT_NOW into signed milliamps (positive = charging).
 *
 * Android's spec says microamps, but some devices report milliamps, and some invert the sign.
 *  - Unit: this app only samples while it is in the foreground with the screen on, when a real
 *    device draws well over 10 mA (10,000 uA). So |raw| < 10,000 means the device reports mA.
 *  - Sign: if Android says "charging" the current must flow in, so a negative reading means this
 *    device inverts the sign (and the reverse while discharging).
 *  - 0 while charging/discharging means the fuel gauge did not measure it -> null (never faked).
 * The result is still an approximation and is labelled that way in the UI.
 */
export function normalizeCurrent(raw: number | null, status: ChargeStatus): number | null {
  if (raw == null || !Number.isFinite(raw)) return null;
  if (raw === 0) return status === 'charging' || status === 'discharging' ? null : 0;
  let mA = Math.abs(raw) < 10_000 ? raw : raw / 1000;
  if (status === 'charging' && mA < 0) mA = -mA;
  if (status === 'discharging' && mA > 0) mA = -mA;
  return Math.round(mA);
}

/**
 * Estimated FULL capacity in mAh = charge counter / (level / 100).
 * This is an ESTIMATE from the fuel gauge, not Android's health report. It is unreliable at low
 * levels, so it needs at least 15%. Returns null when the inputs are missing or implausible.
 */
export function estimateFullCapacityMah(
  chargeCounterUah: number | null,
  percent: number | null,
): number | null {
  if (chargeCounterUah == null || percent == null || percent < 15 || chargeCounterUah <= 0) return null;
  // The counter is specified in uAh; a few devices report mAh. A real uAh counter at >=15% of a
  // phone battery is never below 20,000 (20 mAh), so smaller values must already be mAh.
  const counterMah = chargeCounterUah < 20_000 ? chargeCounterUah : chargeCounterUah / 1000;
  const full = counterMah / (percent / 100);
  return full >= 500 && full <= 30_000 ? Math.round(full) : null;
}

/** Charge counter in mAh using the same unit rule as above. */
export function chargeCounterMah(chargeCounterUah: number | null): number | null {
  if (chargeCounterUah == null || chargeCounterUah <= 0) return null;
  return Math.round(chargeCounterUah < 20_000 ? chargeCounterUah : chargeCounterUah / 1000);
}

/** Estimated capacity as a % of the design capacity the USER entered. Needs both values. */
export function capacityHealthPercent(estimatedMah: number | null, designMah: number | null): number | null {
  if (estimatedMah == null || designMah == null || designMah <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((estimatedMah / designMah) * 100)));
}

/**
 * Charge-cycle count, or null when the value is not believable. Some firmware returns garbage
 * (a test phone reported 109124); a phone battery is rated for well under 5,000 cycles.
 */
export function sanitizeCycleCount(cycles: number | null): number | null {
  if (cycles == null || !Number.isInteger(cycles) || cycles < 0 || cycles > 5000) return null;
  return cycles;
}

/** Approximate instantaneous power in watts from volts (mV) and current (mA). */
export function powerWatts(voltageMv: number | null, currentMa: number | null): number | null {
  if (voltageMv == null || currentMa == null) return null;
  return (voltageMv / 1000) * (Math.abs(currentMa) / 1000);
}

export const healthLabel: Record<AndroidHealth, string> = {
  good: 'Good',
  overheat: 'Overheating',
  dead: 'Dead',
  overVoltage: 'Over voltage',
  failure: 'Failure',
  cold: 'Cold',
  unknown: 'Unknown',
};

export const statusLabel: Record<ChargeStatus, string> = {
  charging: 'Charging',
  discharging: 'Discharging',
  full: 'Full',
  notCharging: 'Not charging',
  unknown: 'Unknown',
};

const SOURCE_LABEL: Record<ChargingSource, string> = {
  ac: 'AC adapter',
  usb: 'USB',
  wireless: 'Wireless',
  dock: 'Dock',
};

export function chargingSourceLabel(sources: ChargingSource[]): string {
  return sources.length ? sources.map(s => SOURCE_LABEL[s]).join(' + ') : 'On battery';
}
