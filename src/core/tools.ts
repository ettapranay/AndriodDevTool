/** Pure maths for the Compass, Leveler and Camera measure tools. No Android calls here. */

const DEG = 180 / Math.PI;

// ---- compass -------------------------------------------------------------------------------------

/**
 * Magnetic-north heading (0 to 360 degrees, 0 = north, 90 = east) of the top edge of the phone,
 * tilt-compensated from gravity (accelerometer, m/s²) and the magnetic field (µT).
 * Same method as Android's SensorManager.getRotationMatrix. Returns null when the readings cannot
 * give a direction (free fall, or the field is parallel to gravity).
 */
export function headingFromSensors(accel: number[], mag: number[]): number | null {
  if (accel.length < 3 || mag.length < 3) return null;
  const [ax, ay, az] = accel;
  const [hx, hy, hz] = mag;
  if (![ax, ay, az, hx, hy, hz].every(Number.isFinite)) return null;
  // East = H x A
  let ex = hy * az - hz * ay;
  let ey = hz * ax - hx * az;
  let ez = hx * ay - hy * ax;
  const normH = Math.hypot(hx, hy, hz);
  const normE = Math.hypot(ex, ey, ez);
  const normA = Math.hypot(ax, ay, az);
  if (normA < 0.5 || normH < 1e-6 || normE < 0.1 * normH * normA) return null;
  ex /= normE; ey /= normE; ez /= normE;
  const nax = ax / normA, naz = az / normA;
  // North = A x E
  const ny = naz * ex - nax * ez;
  const deg = Math.atan2(ey, ny) * DEG;
  return (deg + 360) % 360;
}

const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export function cardinal(deg: number): string {
  const d = ((deg % 360) + 360) % 360;
  return POINTS[Math.round(d / 22.5) % 16];
}

/** Smallest signed difference b - a on a circle, in (-180, 180]. */
export function angleDiff(a: number, b: number): number {
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/** Moves `prev` toward `next` along the short way round; factor 0..1 (1 = no smoothing). */
export function smoothAngle(prev: number | null, next: number, factor: number): number {
  if (prev == null) return next;
  return (prev + angleDiff(prev, next) * factor + 360) % 360;
}

export type FieldQuality = 'good' | 'weak' | 'strong';
/** Earth's field is about 25 to 65 µT. Far outside that, something magnetic is nearby and the compass is unreliable. */
export function fieldQuality(strengthUt: number): FieldQuality {
  if (strengthUt < 20) return 'weak';
  if (strengthUt > 80) return 'strong';
  return 'good';
}

// ---- leveler -------------------------------------------------------------------------------------

export type LevelMode = 'flat' | 'upright';
export type Tilt = { x: number; y: number; total: number };

/**
 * Tilt in degrees from an accelerometer reading (m/s²).
 * flat: phone lying on a surface. x > 0 means the right edge is higher, y > 0 means the top edge is higher.
 * upright: phone held upright against a wall in portrait. x > 0 means the right edge is higher; y is unused (0).
 */
export function tiltFromAccel(accel: number[], mode: LevelMode): Tilt | null {
  if (accel.length < 3 || !accel.slice(0, 3).every(Number.isFinite)) return null;
  const [ax, ay, az] = accel;
  if (Math.hypot(ax, ay, az) < 0.5) return null;
  if (mode === 'flat') {
    const x = Math.atan2(ax, Math.hypot(ay, az)) * DEG;
    const y = Math.atan2(ay, Math.hypot(ax, az)) * DEG;
    return { x, y, total: Math.hypot(x, y) };
  }
  // upright: gravity mostly along +y. Right edge higher gives a positive x reading.
  if (Math.abs(ay) < Math.abs(az) || Math.abs(ay) < Math.abs(ax)) return null; // lying flat or on its side
  const x = Math.atan2(ax, Math.hypot(ay, az)) * DEG;
  return { x, y: 0, total: Math.abs(x) };
}

export const LEVEL_TOLERANCE_DEG = 0.5;
export const isLevel = (t: Tilt | null) => t != null && t.total <= LEVEL_TOLERANCE_DEG;

/** Subtracts a saved zero point (calibration), e.g. when the table itself is not flat. */
export function applyZero(t: Tilt, zero: { x: number; y: number } | null): Tilt {
  if (!zero) return t;
  const x = t.x - zero.x;
  const y = t.y - zero.y;
  return { x, y, total: Math.hypot(x, y) };
}

// ---- camera measure ------------------------------------------------------------------------------

/**
 * Focal length expressed in preview pixels. The preview is 4:3 and shows the whole sensor, so the
 * short side of the preview (its width, in portrait) spans the sensor's short side.
 */
export function focalLengthPx(focalLengthMm: number, sensorShortSideMm: number, previewWidthPx: number): number | null {
  if (!(focalLengthMm > 0) || !(sensorShortSideMm > 0) || !(previewWidthPx > 0)) return null;
  return (focalLengthMm * previewWidthPx) / sensorShortSideMm;
}

/** Real distance between two points of an object that faces the camera squarely, `distance` away. Same unit as `distance`. */
export function realLength(pixelLength: number, distance: number, focalPx: number): number | null {
  if (!(focalPx > 0) || !(distance > 0) || !Number.isFinite(pixelLength)) return null;
  return (pixelLength * distance) / focalPx;
}

/** Field of view in degrees across a side that spans `sideMm` of the sensor. */
export function fieldOfViewDeg(focalLengthMm: number, sideMm: number): number | null {
  if (!(focalLengthMm > 0) || !(sideMm > 0)) return null;
  return 2 * Math.atan(sideMm / (2 * focalLengthMm)) * DEG;
}

/**
 * Angle (degrees) the camera's viewing direction points below the horizon, from the accelerometer, for a
 * phone held upright with the back camera facing away. 0 = level, 90 = straight down, negative = pointing up.
 */
export function pitchBelowHorizon(accel: number[]): number | null {
  if (accel.length < 3 || !accel.slice(0, 3).every(Number.isFinite)) return null;
  const [ax, ay, az] = accel;
  if (Math.hypot(ax, ay, az) < 0.5) return null;
  return Math.atan2(az, Math.hypot(ax, ay)) * DEG;
}

export const FLOOR_MIN_DEG = 5;
export const FLOOR_MAX_DEG = 80;
/** Ground distance to the point on the floor the camera is aimed at, from the phone's height. */
export function floorDistance(heightAboveFloor: number, pitchDeg: number): number | null {
  if (!(heightAboveFloor > 0) || !(pitchDeg >= FLOOR_MIN_DEG && pitchDeg <= FLOOR_MAX_DEG)) return null;
  return heightAboveFloor / Math.tan(pitchDeg / DEG);
}

export function formatLength(cm: number): string {
  if (!Number.isFinite(cm)) return '...';
  if (cm >= 100) return `${(cm / 100).toFixed(2)} m`;
  return `${cm >= 10 ? cm.toFixed(1) : cm.toFixed(2)} cm`;
}
export function formatInches(cm: number): string {
  if (!Number.isFinite(cm)) return '...';
  const inches = cm / 2.54;
  return inches >= 36 ? `${(inches / 12).toFixed(2)} ft` : `${inches.toFixed(1)} in`;
}

// ---- light meter ---------------------------------------------------------------------------------

/** Everyday brightness bands for an illuminance reading in lux. Typical values, not a standard. */
export function describeLux(lux: number): string {
  if (!Number.isFinite(lux) || lux < 0) return '...';
  if (lux < 1) return 'Very dark';
  if (lux < 10) return 'Dark (night light)';
  if (lux < 50) return 'Dim room';
  if (lux < 200) return 'Ordinary home lighting';
  if (lux < 500) return 'Bright room';
  if (lux < 1000) return 'Office or shop lighting';
  if (lux < 10000) return 'Overcast day or bright window';
  if (lux < 30000) return 'Daylight in the shade';
  return 'Direct sunlight';
}

export type RangeStats = { count: number; min: number; max: number; sum: number };
export const rangeInitial: RangeStats = { count: 0, min: Infinity, max: -Infinity, sum: 0 };
export function updateRange(s: RangeStats, x: number): RangeStats {
  if (!Number.isFinite(x)) return s;
  return { count: s.count + 1, min: Math.min(s.min, x), max: Math.max(s.max, x), sum: s.sum + x };
}
export const rangeAverage = (s: RangeStats) => (s.count ? s.sum / s.count : null);

// ---- sound meter ---------------------------------------------------------------------------------

export const DBFS_FLOOR = -90;
/** Level in decibels relative to full scale (0 = the loudest signal the microphone can record). Always <= 0. */
export function dbfs(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0) return DBFS_FLOOR;
  return Math.max(DBFS_FLOOR, Math.min(0, 20 * Math.log10(rms)));
}
/** Maps -90..0 dBFS to a 0..1 bar. */
export const dbfsToBar = (d: number) => Math.max(0, Math.min(1, (d - DBFS_FLOOR) / -DBFS_FLOOR));
/** Averages levels in the power domain (the right way to average decibels). */
export function averageDbfs(values: number[]): number | null {
  const v = values.filter(Number.isFinite);
  if (!v.length) return null;
  const meanPower = v.reduce((a, d) => a + Math.pow(10, d / 10), 0) / v.length;
  return 10 * Math.log10(meanPower);
}

// ---- metal detector ------------------------------------------------------------------------------

export type MetalState = { count: number; baselineSum: number; baseline: number | null; deviation: number; peak: number };
export const METAL_CALIBRATION_SAMPLES = 25;
export const METAL_DETECT_UT = 5;
export const metalInitial: MetalState = { count: 0, baselineSum: 0, baseline: null, deviation: 0, peak: 0 };

/**
 * First METAL_CALIBRATION_SAMPLES readings set the baseline field strength (hold the phone still, away from metal).
 * After that the deviation from the baseline is how much extra magnetic field there is.
 */
export function updateMetal(s: MetalState, v: number[]): MetalState {
  if (v.length < 3 || !v.slice(0, 3).every(Number.isFinite)) return s;
  const mag = Math.hypot(v[0], v[1], v[2]);
  if (s.baseline == null) {
    const count = s.count + 1;
    const baselineSum = s.baselineSum + mag;
    return count >= METAL_CALIBRATION_SAMPLES
      ? { count, baselineSum, baseline: baselineSum / count, deviation: 0, peak: 0 }
      : { ...s, count, baselineSum };
  }
  const deviation = Math.abs(mag - s.baseline);
  return { ...s, count: s.count + 1, deviation, peak: Math.max(s.peak, deviation) };
}
export const metalDetected = (s: MetalState) => s.baseline != null && s.deviation >= METAL_DETECT_UT;
export const metalCalibrationProgress = (s: MetalState) =>
  s.baseline != null ? 1 : Math.min(1, s.count / METAL_CALIBRATION_SAMPLES);
/** 0..1 strength bar: saturates at 60 µT of extra field. */
export const metalBar = (s: MetalState) => Math.max(0, Math.min(1, s.deviation / 60));

// ---- slope / angle meter -------------------------------------------------------------------------

/** Slope percentage (rise over run x 100) for an angle in degrees. Infinity at 90. */
export function gradePercent(angleDeg: number): number {
  if (!Number.isFinite(angleDeg)) return NaN;
  const a = Math.abs(angleDeg);
  return a >= 89.99 ? Infinity : Math.tan((a * Math.PI) / 180) * 100;
}

/** "1 in 12" style ratio for a slope, or null when it is practically flat or vertical. */
export function slopeRatio(angleDeg: number): string | null {
  const a = Math.abs(angleDeg);
  if (!(a > 0.3) || a >= 89) return null;
  const run = 1 / Math.tan((a * Math.PI) / 180);
  return run >= 10 ? `1 in ${Math.round(run)}` : `1 in ${run.toFixed(1)}`;
}

/**
 * In-plane angle of the phone, for holding it upright with an edge against something: 0 means the top edge
 * points straight up; positive tilts the top toward the right. Range -180..180. null when the phone is
 * flat (the angle is undefined because gravity points through the screen).
 */
export function inPlaneAngle(accel: number[]): number | null {
  if (accel.length < 3 || !accel.slice(0, 3).every(Number.isFinite)) return null;
  const [ax, ay, az] = accel;
  if (Math.hypot(ax, ay, az) < 0.5) return null;
  if (Math.hypot(ax, ay) < 0.35 * Math.hypot(ax, ay, az)) return null; // lying nearly flat
  return Math.atan2(ax, ay) * DEG;
}

// ---- g-force meter -------------------------------------------------------------------------------

export const STANDARD_GRAVITY = 9.80665;
/** Total acceleration in g (1.00 g when the phone is at rest, because gravity is included). */
export function gForce(accel: number[]): number | null {
  if (accel.length < 3 || !accel.slice(0, 3).every(Number.isFinite)) return null;
  return Math.hypot(accel[0], accel[1], accel[2]) / STANDARD_GRAVITY;
}

// ---- pedometer -----------------------------------------------------------------------------------

/** Steps per minute over an elapsed time. null until at least 5 seconds have passed. */
export function cadence(steps: number, elapsedMs: number): number | null {
  if (!(elapsedMs >= 5000) || !(steps >= 0)) return null;
  return (steps / elapsedMs) * 60000;
}
/** Walked distance in cm from steps and the user's own stride length (cm). null without a usable stride. */
export function walkedDistanceCm(steps: number, strideCm: number): number | null {
  if (!(strideCm >= 20 && strideCm <= 250) || !(steps >= 0)) return null;
  return steps * strideCm;
}

// ---- altimeter -----------------------------------------------------------------------------------

/** Height change in metres between a reference pressure and the current pressure (hPa), by the standard-atmosphere formula. Positive = higher. */
export function relativeAltitude(pressureHpa: number, referenceHpa: number): number | null {
  if (!isPlausiblePressureHpa(pressureHpa) || !isPlausiblePressureHpa(referenceHpa)) return null;
  return 44330 * (Math.pow(pressureHpa / referenceHpa, 0.190263) * -1 + 1);
}
export const isPlausiblePressureHpa = (p: number) => Number.isFinite(p) && p >= 300 && p <= 1100;

// ---- rotation meter (gyroscope) --------------------------------------------------------------------

export type RotationAxis = 'z' | 'x' | 'y';
export const AXIS_INDEX: Record<RotationAxis, number> = { x: 0, y: 1, z: 2 };

export const radToDeg = (r: number) => r * DEG;
/** Revolutions per minute for an angular speed in rad/s (sign ignored). */
export const rpmFromRadPerSec = (w: number) => (Math.abs(w) * 60) / (2 * Math.PI);

/**
 * Rotation about one axis since `baseline` (both are running totals in radians from the sensor).
 * Returns degrees, signed: positive is counter-clockwise looking at the screen for the z axis (Android's convention).
 */
export function rotationSince(integral: number[] | undefined, baseline: number[] | null, axis: RotationAxis): number | null {
  if (!integral || integral.length < 3) return null;
  const i = AXIS_INDEX[axis];
  const b = baseline && baseline.length >= 3 ? baseline[i] : 0;
  const v = integral[i] - b;
  return Number.isFinite(v) ? radToDeg(v) : null;
}

/** Full and partial turns for an angle in degrees: 725 -> { turns: 2, remainder: 5 }. Sign is kept on both. */
export function splitTurns(deg: number): { turns: number; remainder: number } {
  const sign = deg < 0 ? -1 : 1;
  const a = Math.abs(deg);
  const turns = Math.floor(a / 360);
  return { turns: sign * turns, remainder: sign * (a - turns * 360) };
}

/** Magnitude of an angular velocity vector in degrees per second (input rad/s). */
export function angularSpeedDeg(v: number[]): number | null {
  if (v.length < 3 || !v.slice(0, 3).every(Number.isFinite)) return null;
  return radToDeg(Math.hypot(v[0], v[1], v[2]));
}

// ---- steadiness meter (gyroscope) ------------------------------------------------------------------

export type SteadyState = { count: number; sum: number; max: number };
export const steadyInitial: SteadyState = { count: 0, sum: 0, max: 0 };
export function updateSteady(s: SteadyState, v: number[]): SteadyState {
  const d = angularSpeedDeg(v);
  return d == null ? s : { count: s.count + 1, sum: s.sum + d, max: Math.max(s.max, d) };
}
export const steadyMean = (s: SteadyState) => (s.count ? s.sum / s.count : null);

/** Words for the average rotation speed while holding the phone. The bands are this app's own rule of thumb. */
export function steadinessLabel(meanDegPerSec: number): string {
  if (!Number.isFinite(meanDegPerSec)) return '...';
  if (meanDegPerSec < 1) return 'Rock steady';
  if (meanDegPerSec < 3) return 'Very steady';
  if (meanDegPerSec < 8) return 'Steady';
  if (meanDegPerSec < 20) return 'Shaky';
  return 'Very shaky';
}
/** 0 to 100 score: 100 is perfectly still, 0 is 30 degrees per second or more. */
export const steadinessScore = (meanDegPerSec: number) =>
  Number.isFinite(meanDegPerSec) ? Math.round(Math.max(0, Math.min(1, 1 - meanDegPerSec / 30)) * 100) : 0;

// ---- barometer (weather) ---------------------------------------------------------------------------

export type PressureUnit = 'hPa' | 'inHg' | 'mmHg' | 'kPa';
const UNIT_FACTOR: Record<PressureUnit, number> = { hPa: 1, inHg: 0.02953, mmHg: 0.750062, kPa: 0.1 };
const UNIT_DECIMALS: Record<PressureUnit, number> = { hPa: 1, inHg: 2, mmHg: 1, kPa: 2 };
export function formatPressure(hPa: number, unit: PressureUnit): string {
  if (!Number.isFinite(hPa)) return '...';
  return `${(hPa * UNIT_FACTOR[unit]).toFixed(UNIT_DECIMALS[unit])} ${unit}`;
}

export type PressureSample = { tMs: number; hPa: number };
export type PressureTrend = { spanMin: number; ratePerHour: number; label: string | null };
export const TREND_MIN_SPAN_MIN = 10;

/**
 * Least-squares pressure change per hour over the samples. A label is given only after TREND_MIN_SPAN_MIN minutes of
 * data; bands follow the usual weather-service wording applied to the 3-hour equivalent, with anything under 1 hPa per
 * 3 hours called steady because phone barometers wobble by about that much.
 */
export function pressureTrend(samples: PressureSample[]): PressureTrend | null {
  const s = samples.filter(x => Number.isFinite(x.tMs) && Number.isFinite(x.hPa));
  if (s.length < 2) return null;
  const t0 = s[0].tMs;
  const spanMin = (s[s.length - 1].tMs - t0) / 60000;
  if (!(spanMin > 0)) return null;
  const n = s.length;
  const xs = s.map(x => (x.tMs - t0) / 3600000); // hours
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = s.reduce((a, b) => a + b.hPa, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) { num += (xs[i] - mx) * (s[i].hPa - my); den += (xs[i] - mx) ** 2; }
  if (den === 0) return null;
  const ratePerHour = num / den;
  if (spanMin < TREND_MIN_SPAN_MIN) return { spanMin, ratePerHour, label: null };
  const d3 = ratePerHour * 3;
  const mag = Math.abs(d3);
  const dir = d3 > 0 ? 'Rising' : 'Falling';
  const label = mag < 1 ? 'Steady' : mag < 3.5 ? `${dir} slowly` : mag < 6 ? `${dir} quickly` : `${dir} very rapidly`;
  return { spanMin, ratePerHour, label };
}

export const DEFAULT_FLOOR_HEIGHT_M = 3;
/** Floors climbed for a height change, at an assumed height per floor (metres). */
export function floorsFromHeight(heightM: number, floorHeightM: number): number | null {
  if (!Number.isFinite(heightM) || !(floorHeightM >= 2 && floorHeightM <= 6)) return null;
  return heightM / floorHeightM;
}
