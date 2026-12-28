export type TestId =
  | 'touch'
  | 'colour'
  | 'deadPixel'
  | 'speaker'
  | 'earpiece'
  | 'vibration'
  | 'flashlight'
  | 'proximity'
  | 'accelerometer'
  | 'gyroscope'
  | 'microphone'
  | 'multiTouch'
  | 'lightSensor'
  | 'compass'
  | 'barometer'
  | 'stepCounter'
  | 'charging';

/**
 * passed      - the app verified it from real readings (touch coverage, sensor values, mic level).
 * confirmed   - the user saw/heard/felt it work. The app cannot measure this itself.
 * failed      - measurement or the user's report says it does not work.
 * unsupported - the hardware is not present on this device.
 */
export type Outcome = 'passed' | 'confirmed' | 'failed' | 'unsupported';

export type TestResult = { outcome: Outcome; detail?: string; at: number };

export type TestDef = {
  id: TestId;
  title: string;
  summary: string;
  /** 'measured' tests can earn "Passed"; 'confirm' tests can only be "Confirmed by you". */
  method: 'measured' | 'confirm';
};

export const TESTS: TestDef[] = [
  { id: 'touch', title: 'Touchscreen', summary: 'Touch every area of the screen', method: 'measured' },
  { id: 'colour', title: 'Display colours', summary: 'Colour bars and gradients', method: 'confirm' },
  { id: 'deadPixel', title: 'Dead pixels', summary: 'Solid colours to reveal stuck pixels', method: 'confirm' },
  { id: 'speaker', title: 'Speaker', summary: 'Play a tone and listen', method: 'confirm' },
  { id: 'earpiece', title: 'Call earpiece', summary: 'Hear a tone from the top speaker', method: 'confirm' },
  { id: 'vibration', title: 'Vibration', summary: 'Feel the vibration motor', method: 'confirm' },
  { id: 'flashlight', title: 'Flashlight', summary: 'Switch the camera flash on', method: 'confirm' },
  { id: 'proximity', title: 'Proximity sensor', summary: 'Cover and uncover the sensor', method: 'measured' },
  { id: 'accelerometer', title: 'Accelerometer', summary: 'Tilt and shake the phone', method: 'measured' },
  { id: 'gyroscope', title: 'Gyroscope', summary: 'Rotate the phone', method: 'measured' },
  { id: 'microphone', title: 'Microphone', summary: 'Speak and watch the level', method: 'measured' },
  { id: 'multiTouch', title: 'Multi-touch', summary: 'Touch with several fingers at once', method: 'measured' },
  { id: 'lightSensor', title: 'Light sensor', summary: 'Cover it, then shine light on it', method: 'measured' },
  { id: 'compass', title: 'Compass (magnetometer)', summary: 'Turn the phone around', method: 'measured' },
  { id: 'barometer', title: 'Barometer', summary: 'Read the air pressure', method: 'measured' },
  { id: 'stepCounter', title: 'Step counter', summary: 'Walk a few steps', method: 'measured' },
  { id: 'charging', title: 'Charging', summary: 'Plug in or unplug the charger', method: 'measured' },
];

export const outcomeLabel: Record<Outcome, string> = {
  passed: 'Passed',
  confirmed: 'Confirmed by you',
  failed: 'Failed',
  unsupported: 'Not on this device',
};

export const outcomeExplain: Record<Outcome, string> = {
  passed: 'Verified by the app from real readings.',
  confirmed: 'You told the app it worked. The app cannot measure this itself, so it is not a verified pass.',
  failed: 'The test did not succeed.',
  unsupported: 'This phone does not have this hardware.',
};

export type Summary = {
  passed: number;
  confirmed: number;
  failed: number;
  unsupported: number;
  notRun: number;
  total: number;
};

const OUTCOMES: Outcome[] = ['passed', 'confirmed', 'failed', 'unsupported'];
const TEST_IDS = new Set<string>(TESTS.map(t => t.id));

/** Keeps only well-formed saved results for known tests; anything else read from storage is dropped. */
export function sanitizeResults(raw: unknown): Partial<Record<TestId, TestResult>> {
  const out: Partial<Record<TestId, TestResult>> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!TEST_IDS.has(id) || !v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    if (!OUTCOMES.includes(r.outcome as Outcome) || typeof r.at !== 'number' || !Number.isFinite(r.at)) continue;
    out[id as TestId] = {
      outcome: r.outcome as Outcome,
      at: r.at,
      detail: typeof r.detail === 'string' ? r.detail : undefined,
    };
  }
  return out;
}

export function summarize(results: Partial<Record<TestId, TestResult>>): Summary {
  const s: Summary = { passed: 0, confirmed: 0, failed: 0, unsupported: 0, notRun: 0, total: TESTS.length };
  for (const t of TESTS) {
    const r = results[t.id];
    if (!r) s.notRun += 1;
    else s[r.outcome] += 1;
  }
  return s;
}

// ---- touchscreen ----------------------------------------------------------------------------------

/** Grid cell under a touch point, or -1 when the point is outside the grid. */
export function cellIndex(x: number, y: number, width: number, height: number, cols: number, rows: number): number {
  if (!(width > 0) || !(height > 0) || x < 0 || y < 0 || x >= width || y >= height) return -1;
  const c = Math.min(cols - 1, Math.floor((x / width) * cols));
  const r = Math.min(rows - 1, Math.floor((y / height) * rows));
  return r * cols + c;
}

// ---- proximity ------------------------------------------------------------------------------------

export type ProximityState = { sawNear: boolean; sawFar: boolean };
export const proximityInitial: ProximityState = { sawNear: false, sawFar: false };

/** Distances in cm. Many sensors are binary (0 = near, max range = far), so "near" is below min(maxRange, 5). */
export function isNear(distanceCm: number, maxRangeCm: number): boolean {
  const threshold = maxRangeCm > 0 ? Math.min(maxRangeCm, 5) : 5;
  return distanceCm < threshold;
}

export function updateProximity(s: ProximityState, distanceCm: number, maxRangeCm: number): ProximityState {
  const near = isNear(distanceCm, maxRangeCm);
  if ((near && s.sawNear) || (!near && s.sawFar)) return s;
  return { sawNear: s.sawNear || near, sawFar: s.sawFar || !near };
}

export const proximityPassed = (s: ProximityState) => s.sawNear && s.sawFar;

// ---- accelerometer --------------------------------------------------------------------------------

export const GRAVITY = 9.80665;

export type AccelState = {
  count: number;
  sawGravity: boolean;
  minMag: number;
  maxMag: number;
  min: [number, number, number];
  max: [number, number, number];
};

export const accelInitial: AccelState = {
  count: 0,
  sawGravity: false,
  minMag: Infinity,
  maxMag: -Infinity,
  min: [Infinity, Infinity, Infinity],
  max: [-Infinity, -Infinity, -Infinity],
};

export function updateAccel(s: AccelState, v: number[]): AccelState {
  if (v.length < 3) return s;
  const mag = Math.hypot(v[0], v[1], v[2]);
  return {
    count: s.count + 1,
    sawGravity: s.sawGravity || Math.abs(mag - GRAVITY) < 1.5,
    minMag: Math.min(s.minMag, mag),
    maxMag: Math.max(s.maxMag, mag),
    min: [Math.min(s.min[0], v[0]), Math.min(s.min[1], v[1]), Math.min(s.min[2], v[2])],
    max: [Math.max(s.max[0], v[0]), Math.max(s.max[1], v[1]), Math.max(s.max[2], v[2])],
  };
}

/** The phone was clearly tilted or shaken: total acceleration varied, or one axis swung widely. */
export function accelMoved(s: AccelState): boolean {
  if (s.count < 10) return false;
  const axisRange = Math.max(s.max[0] - s.min[0], s.max[1] - s.min[1], s.max[2] - s.min[2]);
  return s.maxMag - s.minMag > 2.5 || axisRange > 6;
}

/** Passed when gravity reads about 9.8 m/s² at some point AND the phone was clearly tilted or shaken. */
export function accelPassed(s: AccelState): boolean {
  return s.sawGravity && accelMoved(s);
}

// ---- gyroscope ------------------------------------------------------------------------------------

export type GyroState = { count: number; sawRest: boolean; sawRotation: boolean };
export const gyroInitial: GyroState = { count: 0, sawRest: false, sawRotation: false };

/** Angular speed in rad/s. */
export function updateGyro(s: GyroState, v: number[]): GyroState {
  if (v.length < 3) return s;
  const mag = Math.hypot(v[0], v[1], v[2]);
  return {
    count: s.count + 1,
    sawRest: s.sawRest || mag < 0.3,
    sawRotation: s.sawRotation || mag > 1.0,
  };
}

export const gyroPassed = (s: GyroState) => s.count >= 10 && s.sawRest && s.sawRotation;

// ---- microphone -----------------------------------------------------------------------------------

export type MicState = {
  count: number;
  /** Quietest RMS seen during the first windows (room noise floor). */
  baseline: number;
  maxPeak: number;
  maxRms: number;
};

export const micInitial: MicState = { count: 0, baseline: Infinity, maxPeak: 0, maxRms: 0 };

/** peak and rms are 0..1 of full scale. */
export function updateMic(s: MicState, peak: number, rms: number): MicState {
  const count = s.count + 1;
  return {
    count,
    baseline: count <= 5 ? Math.min(s.baseline, rms) : s.baseline,
    maxPeak: Math.max(s.maxPeak, peak),
    maxRms: Math.max(s.maxRms, rms),
  };
}

/** Passed when the level clearly rises above the room's noise floor (speech or a clap). */
export function micPassed(s: MicState): boolean {
  if (s.count < 6) return false;
  const floor = Number.isFinite(s.baseline) ? s.baseline : 0;
  return s.maxPeak >= 0.1 && s.maxRms >= Math.max(0.02, floor * 3);
}

/** Every sample was exactly zero: the microphone path delivers no signal at all. */
export const micSilent = (s: MicState) => s.count >= 20 && s.maxPeak === 0;

// ---- multi-touch ----------------------------------------------------------------------------------

export const MULTITOUCH_REQUIRED = 3;
/** Passed when at least three fingers were on the screen at the same moment. */
export const multiTouchPassed = (maxSimultaneous: number) => maxSimultaneous >= MULTITOUCH_REQUIRED;

// ---- light sensor ---------------------------------------------------------------------------------

export type LightState = { count: number; min: number; max: number };
export const lightInitial: LightState = { count: 0, min: Infinity, max: -Infinity };

/** Illuminance in lux. */
export function updateLight(s: LightState, v: number[]): LightState {
  const x = v[0];
  if (typeof x !== 'number' || !Number.isFinite(x) || x < 0) return s;
  return { count: s.count + 1, min: Math.min(s.min, x), max: Math.max(s.max, x) };
}

/** Passed when the reading clearly changed: at least 10 lux apart and at least 3 times brighter. */
export function lightPassed(s: LightState): boolean {
  return s.count >= 5 && s.max - s.min >= 10 && s.max >= 3 * (s.min + 1);
}

// ---- compass (magnetometer) -----------------------------------------------------------------------

export type CompassState = {
  count: number;
  sawPlausible: boolean;
  min: [number, number, number];
  max: [number, number, number];
};
export const compassInitial: CompassState = {
  count: 0,
  sawPlausible: false,
  min: [Infinity, Infinity, Infinity],
  max: [-Infinity, -Infinity, -Infinity],
};

/** Field strength in microtesla. Earth's field is about 25 to 65; allow 10 to 150 for nearby metal. */
export const isPlausibleField = (uT: number) => uT >= 10 && uT <= 150;

export function updateCompass(s: CompassState, v: number[]): CompassState {
  if (v.length < 3 || !v.slice(0, 3).every(Number.isFinite)) return s;
  return {
    count: s.count + 1,
    sawPlausible: s.sawPlausible || isPlausibleField(Math.hypot(v[0], v[1], v[2])),
    min: [Math.min(s.min[0], v[0]), Math.min(s.min[1], v[1]), Math.min(s.min[2], v[2])],
    max: [Math.max(s.max[0], v[0]), Math.max(s.max[1], v[1]), Math.max(s.max[2], v[2])],
  };
}

export const compassRange = (s: CompassState) =>
  s.count === 0 ? 0 : Math.max(s.max[0] - s.min[0], s.max[1] - s.min[1], s.max[2] - s.min[2]);

/** Passed when the field strength is plausible and the readings swing by 20 uT or more as the phone turns. */
export const compassPassed = (s: CompassState) => s.count >= 10 && s.sawPlausible && compassRange(s) >= 20;

// ---- barometer ------------------------------------------------------------------------------------

export type BaroState = { count: number; allPlausible: boolean; last: number | null };
export const baroInitial: BaroState = { count: 0, allPlausible: true, last: null };

/** Pressure in hPa. Sea level is about 1013; anything outside 300 to 1100 is not a real pressure on Earth's surface. */
export const isPlausiblePressure = (hPa: number) => hPa >= 300 && hPa <= 1100;

export function updateBaro(s: BaroState, v: number[]): BaroState {
  const x = v[0];
  if (typeof x !== 'number' || !Number.isFinite(x)) return s;
  return { count: s.count + 1, allPlausible: s.allPlausible && isPlausiblePressure(x), last: x };
}

export const baroPassed = (s: BaroState) => s.count >= 5 && s.allPlausible;

// ---- step counter ---------------------------------------------------------------------------------

export type StepState = { first: number | null; last: number | null };
export const stepInitial: StepState = { first: null, last: null };

/** The step counter reports a running total since boot; the test only looks at the change. */
export function updateSteps(s: StepState, v: number[]): StepState {
  const x = v[0];
  if (typeof x !== 'number' || !Number.isFinite(x) || x < 0) return s;
  return { first: s.first ?? x, last: x };
}

export const stepsTaken = (s: StepState) => (s.first == null || s.last == null ? 0 : Math.max(0, s.last - s.first));
export const stepsPassed = (s: StepState) => stepsTaken(s) >= 3;

// ---- charging -------------------------------------------------------------------------------------

export type ChargeWatch = { initial: boolean | null; changed: boolean };
export const chargeWatchInitial: ChargeWatch = { initial: null, changed: false };

/** `plugged` = a charging source is connected. Passed once the connection state changes (plug in or unplug). */
export function updateChargeWatch(s: ChargeWatch, plugged: boolean): ChargeWatch {
  if (s.initial == null) return { initial: plugged, changed: false };
  return { initial: s.initial, changed: s.changed || plugged !== s.initial };
}
