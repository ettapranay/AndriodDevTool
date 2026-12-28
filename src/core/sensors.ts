import type { SensorDescriptor } from '../native/sensorInfo';

export type SensorCategory = 'motion' | 'position' | 'environment' | 'activity' | 'other';

type Meta = {
  title: string;
  category: SensorCategory;
  /** Names of the axes/values, in order. Extra values beyond these are labelled v4, v5... */
  axes: string[];
  unit: string;
  /** Shown to the user when the sensor is an on-screen "event" rather than a continuous stream. */
  hint?: string;
};

// Android sensor type constants -> display info. Only real Android types; vendor types fall back
// to the sensor's own string type.
const META: Record<number, Meta> = {
  1: { title: 'Accelerometer', category: 'motion', axes: ['X', 'Y', 'Z'], unit: 'm/s²' },
  2: { title: 'Magnetic field', category: 'position', axes: ['X', 'Y', 'Z'], unit: 'µT' },
  3: { title: 'Orientation', category: 'position', axes: ['Azimuth', 'Pitch', 'Roll'], unit: '°' },
  4: { title: 'Gyroscope', category: 'motion', axes: ['X', 'Y', 'Z'], unit: 'rad/s' },
  5: { title: 'Light', category: 'environment', axes: ['Illuminance'], unit: 'lx' },
  6: { title: 'Pressure', category: 'environment', axes: ['Pressure'], unit: 'hPa' },
  7: { title: 'Temperature (old)', category: 'environment', axes: ['Temperature'], unit: '°C' },
  8: { title: 'Proximity', category: 'environment', axes: ['Distance'], unit: 'cm' },
  9: { title: 'Gravity', category: 'motion', axes: ['X', 'Y', 'Z'], unit: 'm/s²' },
  10: { title: 'Linear acceleration', category: 'motion', axes: ['X', 'Y', 'Z'], unit: 'm/s²' },
  11: { title: 'Rotation vector', category: 'position', axes: ['X', 'Y', 'Z', 'Scalar', 'Accuracy'], unit: '' },
  12: { title: 'Relative humidity', category: 'environment', axes: ['Humidity'], unit: '%' },
  13: { title: 'Ambient temperature', category: 'environment', axes: ['Temperature'], unit: '°C' },
  14: { title: 'Magnetic field (uncalibrated)', category: 'position', axes: ['X', 'Y', 'Z', 'Bias X', 'Bias Y', 'Bias Z'], unit: 'µT' },
  15: { title: 'Game rotation vector', category: 'position', axes: ['X', 'Y', 'Z', 'Scalar'], unit: '' },
  16: { title: 'Gyroscope (uncalibrated)', category: 'motion', axes: ['X', 'Y', 'Z', 'Drift X', 'Drift Y', 'Drift Z'], unit: 'rad/s' },
  17: { title: 'Significant motion', category: 'activity', axes: ['Triggered'], unit: '', hint: 'Fires once when you start moving.' },
  18: { title: 'Step detector', category: 'activity', axes: ['Step'], unit: '', hint: 'Fires once per step. Walk with the phone to see events.' },
  19: { title: 'Step counter', category: 'activity', axes: ['Steps since boot'], unit: 'steps' },
  20: { title: 'Geomagnetic rotation vector', category: 'position', axes: ['X', 'Y', 'Z', 'Scalar'], unit: '' },
  21: { title: 'Heart rate', category: 'activity', axes: ['Rate'], unit: 'bpm' },
  22: { title: 'Tilt detector', category: 'activity', axes: ['Tilt'], unit: '' },
  23: { title: 'Wake gesture', category: 'activity', axes: ['Gesture'], unit: '' },
  24: { title: 'Glance gesture', category: 'activity', axes: ['Gesture'], unit: '' },
  25: { title: 'Pick-up gesture', category: 'activity', axes: ['Gesture'], unit: '' },
  26: { title: 'Wrist tilt gesture', category: 'activity', axes: ['Gesture'], unit: '' },
  27: { title: 'Device orientation', category: 'position', axes: ['Orientation'], unit: '', hint: '0 = portrait, 1 = landscape, 2 = upside down, 3 = reverse landscape.' },
  28: { title: '6-DoF pose', category: 'position', axes: [], unit: '' },
  29: { title: 'Stationary detect', category: 'activity', axes: ['Stationary'], unit: '', hint: 'Fires once when the device stops moving.' },
  30: { title: 'Motion detect', category: 'activity', axes: ['Motion'], unit: '', hint: 'Fires once when the device starts moving.' },
  31: { title: 'Heart beat', category: 'activity', axes: ['Confidence'], unit: '' },
  34: { title: 'Low-latency off-body detect', category: 'activity', axes: ['State'], unit: '' },
  35: { title: 'Accelerometer (uncalibrated)', category: 'motion', axes: ['X', 'Y', 'Z', 'Bias X', 'Bias Y', 'Bias Z'], unit: 'm/s²' },
  36: { title: 'Hinge angle', category: 'position', axes: ['Angle'], unit: '°' },
};

/** The sensor types the app is expected to cover; a missing one is reported honestly. */
export const KEY_SENSOR_TYPES: number[] = [1, 4, 8, 5, 2, 9, 11, 6];

/** Vendor sensor types sit far above the Android-defined range. */
const isVendorType = (type: number) => type >= 0x10000;

export function sensorTitle(s: Pick<SensorDescriptor, 'type' | 'stringType' | 'name'>): string {
  const meta = META[s.type];
  if (meta) return meta.title;
  // Vendor sensor: use its string type's last part ("com.spreadtrum.tap" -> "Tap"), else its name.
  const last = s.stringType?.trim().split('.').pop();
  if (last) return last.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
  return s.name;
}

export const sensorCategory = (type: number): SensorCategory => META[type]?.category ?? 'other';
export const sensorUnit = (type: number): string => META[type]?.unit ?? '';
export const sensorHint = (type: number): string | undefined => META[type]?.hint;

/** Label for value number `index` of this sensor type. */
export function axisLabel(type: number, index: number): string {
  return META[type]?.axes[index] ?? `Value ${index + 1}`;
}

export const categoryLabel: Record<SensorCategory, string> = {
  motion: 'Motion',
  position: 'Position',
  environment: 'Environment',
  activity: 'Activity and events',
  other: 'Other and vendor-specific',
};

const CATEGORY_ORDER: SensorCategory[] = ['motion', 'position', 'environment', 'activity', 'other'];

export type SensorGroup = { category: SensorCategory; title: string; sensors: SensorDescriptor[] };

/** Groups sensors into display sections, each sorted by title then name. Empty sections are dropped. */
export function groupSensors(sensors: SensorDescriptor[]): SensorGroup[] {
  return CATEGORY_ORDER.map(category => ({
    category,
    title: categoryLabel[category],
    sensors: sensors
      .filter(s => sensorCategory(s.type) === category)
      .sort((a, b) => sensorTitle(a).localeCompare(sensorTitle(b)) || a.name.localeCompare(b.name)),
  })).filter(g => g.sensors.length > 0);
}

/** Titles of key sensor types that this device does NOT have (a real finding, not a guess). */
export function missingKeySensors(sensors: SensorDescriptor[]): string[] {
  const present = new Set(sensors.map(s => s.type));
  return KEY_SENSOR_TYPES.filter(t => !present.has(t)).map(t => META[t].title);
}

/** One-shot sensors fire once and cannot stream. */
export const isStreamable = (s: Pick<SensorDescriptor, 'reportingMode'>): boolean => s.reportingMode !== 2;

export function reportingModeLabel(mode: number): string {
  switch (mode) {
    case 0:
      return 'Continuous';
    case 1:
      return 'On change';
    case 2:
      return 'One-shot';
    case 3:
      return 'Special trigger';
    default:
      return 'Unknown';
  }
}

/** Fastest rate in Hz, or null for on-change / one-shot sensors that have no fixed rate. */
export function maxRateHz(minDelayUs: number): number | null {
  return minDelayUs > 0 ? Math.round((1_000_000 / minDelayUs) * 10) / 10 : null;
}

export function accuracyLabel(accuracy: number): string {
  switch (accuracy) {
    case 3:
      return 'High';
    case 2:
      return 'Medium';
    case 1:
      return 'Low';
    case 0:
      return 'Unreliable';
    case -1:
      return 'No contact';
    default:
      return 'Unknown';
  }
}

/** Vector length of the first `count` values (3 for XYZ sensors). */
export function magnitude(values: number[], count = 3): number {
  return Math.sqrt(values.slice(0, count).reduce((a, v) => a + v * v, 0));
}

/** Number of values to treat as the "main" vector when drawing a chart line per axis. */
export function chartAxisCount(type: number, valueCount: number): number {
  const axes = META[type]?.axes.length ?? valueCount;
  return Math.min(3, Math.max(1, Math.min(axes || valueCount, valueCount)));
}

export function formatSensorValue(v: number, resolution: number): string {
  if (!Number.isFinite(v)) return '-';
  if (Math.abs(v) >= 1000) return v.toFixed(0);
  // Show as many decimals as the sensor can actually resolve, capped for readability.
  const decimals = resolution > 0 && resolution < 1 ? Math.min(4, Math.ceil(-Math.log10(resolution))) : 2;
  return v.toFixed(Math.max(0, Math.min(4, decimals)));
}

export const isVendorSensor = (s: Pick<SensorDescriptor, 'type'>) => isVendorType(s.type);
