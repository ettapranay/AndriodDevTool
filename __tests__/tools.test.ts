import {
  angleDiff, applyZero, cardinal, fieldOfViewDeg, fieldQuality, floorDistance, focalLengthPx, formatInches,
  formatLength, headingFromSensors, isLevel, pitchBelowHorizon, realLength, smoothAngle, tiltFromAccel,
} from '../src/core/tools';

const near = (a: number | null, b: number, tol = 0.5) => { expect(a).not.toBeNull(); expect(Math.abs((a as number) - b)).toBeLessThan(tol); };

describe('compass heading', () => {
  // Flat phone: gravity reads +z. Earth's field in the northern hemisphere: north component + downward component.
  const flat = [0, 0, 9.8];
  it('points north when the top edge faces magnetic north', () => {
    near(headingFromSensors(flat, [0, 30, -40]), 0);
  });
  it('points east when the top edge faces east (field appears on the -x side)', () => {
    near(headingFromSensors(flat, [-30, 0, -40]), 90);
  });
  it('points south and west', () => {
    near(headingFromSensors(flat, [0, -30, -40]), 180);
    near(headingFromSensors(flat, [30, 0, -40]), 270);
  });
  it('stays correct when the phone is tilted (top edge raised) while facing north', () => {
    for (const pDeg of [10, 30, 60]) {
      const p = pDeg * Math.PI / 180;
      const g = [0, 9.8 * Math.sin(p), 9.8 * Math.cos(p)];
      const m = [0, 30 * Math.cos(p) - 40 * Math.sin(p), -30 * Math.sin(p) - 40 * Math.cos(p)];
      const h = headingFromSensors(g, m)!;
      near(Math.min(h, 360 - h), 0, 0.5);
    }
  });
  it('stays correct when rolled sideways while facing east', () => {
    const r = 25 * Math.PI / 180; // right edge raised by r; device x=(cos r,0,sin r) y=(0,1,0) in (E,N,U) after facing east swap
    // facing east: device y points east. world field (E,N,U) = (30*0... ) use (E=30,N=0,U=-40)... top edge = East
    const x = [0, -Math.cos(r), Math.sin(r)]; // right edge points south, raised
    const y = [1, 0, 0];
    const z = [0, Math.sin(r), Math.cos(r)];
    const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const up = [0, 0, 1]; const field = [0, 30, -40]; // (E,N,U)
    const g = [x, y, z].map(ax => 9.8 * dot(up, ax));
    const m = [x, y, z].map(ax => dot(field, ax));
    near(headingFromSensors(g, m), 90, 0.5);
  });
  it('returns null for impossible input', () => {
    expect(headingFromSensors([0, 0, 0], [1, 2, 3])).toBeNull();
    expect(headingFromSensors([0, 0, 9.8], [0, 0, 50])).toBeNull(); // field parallel to gravity
    expect(headingFromSensors([NaN, 0, 9.8], [0, 30, -40])).toBeNull();
    expect(headingFromSensors([1], [1])).toBeNull();
  });
});

describe('compass helpers', () => {
  it('names directions', () => {
    expect(cardinal(0)).toBe('N'); expect(cardinal(90)).toBe('E'); expect(cardinal(180)).toBe('S');
    expect(cardinal(270)).toBe('W'); expect(cardinal(359)).toBe('N'); expect(cardinal(45)).toBe('NE');
    expect(cardinal(-90)).toBe('W');
  });
  it('angleDiff takes the short way', () => {
    expect(angleDiff(350, 10)).toBe(20);
    expect(angleDiff(10, 350)).toBe(-20);
    expect(angleDiff(0, 180)).toBe(180);
  });
  it('smoothing crosses north without spinning the long way', () => {
    const s = smoothAngle(350, 10, 0.5);
    near(s, 0, 0.01);
    expect(smoothAngle(null, 123, 0.2)).toBe(123);
  });
  it('rates the magnetic field', () => {
    expect(fieldQuality(48)).toBe('good'); expect(fieldQuality(5)).toBe('weak'); expect(fieldQuality(200)).toBe('strong');
  });
});

describe('leveler', () => {
  it('is level on a flat table', () => {
    const t = tiltFromAccel([0, 0, 9.81], 'flat')!;
    expect(t.total).toBeCloseTo(0, 5);
    expect(isLevel(t)).toBe(true);
  });
  it('reports a raised right edge as positive x', () => {
    const a = 3 * Math.PI / 180;
    const t = tiltFromAccel([9.81 * Math.sin(a), 0, 9.81 * Math.cos(a)], 'flat')!;
    near(t.x, 3, 0.01); near(t.y, 0, 0.01);
    expect(isLevel(t)).toBe(false);
  });
  it('reports a raised top edge as positive y', () => {
    const a = 5 * Math.PI / 180;
    near(tiltFromAccel([0, 9.81 * Math.sin(a), 9.81 * Math.cos(a)], 'flat')!.y, 5, 0.01);
  });
  it('upright mode measures left-right lean', () => {
    const a = 2 * Math.PI / 180;
    const t = tiltFromAccel([9.81 * Math.sin(a), 9.81 * Math.cos(a), 0], 'upright')!;
    near(t.x, 2, 0.01);
    expect(tiltFromAccel([0, 9.81, 0], 'upright')!.total).toBeCloseTo(0, 5);
  });
  it('upright mode rejects a phone lying flat', () => {
    expect(tiltFromAccel([0.1, 0.2, 9.8], 'upright')).toBeNull();
  });
  it('rejects bad readings', () => {
    expect(tiltFromAccel([0, 0, 0], 'flat')).toBeNull();
    expect(tiltFromAccel([NaN, 0, 9.8], 'flat')).toBeNull();
  });
  it('calibration subtracts the zero point', () => {
    const t = applyZero({ x: 1.2, y: -0.4, total: 1.26 }, { x: 1.2, y: -0.4 });
    expect(t.total).toBeCloseTo(0, 5);
    expect(applyZero({ x: 1, y: 1, total: 1.4 }, null).x).toBe(1);
  });
});

describe('camera measure', () => {
  const f = focalLengthPx(3.08, 3.0, 720)!; // this phone: f 3.08 mm, sensor short side 3.00 mm, 720 px preview
  it('computes focal length in pixels', () => {
    near(f, 739.2, 0.1);
    expect(focalLengthPx(0, 3, 720)).toBeNull();
    expect(focalLengthPx(3, 3, 0)).toBeNull();
  });
  it('an object filling the frame width at 1 m is about 97 cm wide', () => {
    near(realLength(720, 100, f), 97.4, 0.2);
  });
  it('length scales with distance', () => {
    const a = realLength(200, 100, f)!; const b = realLength(200, 200, f)!;
    expect(b / a).toBeCloseTo(2, 6);
  });
  it('rejects bad input', () => {
    expect(realLength(100, 0, f)).toBeNull();
    expect(realLength(NaN, 100, f)).toBeNull();
  });
  it('field of view', () => {
    near(fieldOfViewDeg(3.08, 3.0), 51.8, 0.2);
    expect(fieldOfViewDeg(0, 3)).toBeNull();
  });
  it('pitch below the horizon', () => {
    near(pitchBelowHorizon([0, 9.81, 0]), 0, 0.01);
    const a = 40 * Math.PI / 180;
    near(pitchBelowHorizon([0, 9.81 * Math.cos(a), 9.81 * Math.sin(a)]), 40, 0.01);
    near(pitchBelowHorizon([0, 9.81 * Math.cos(a), -9.81 * Math.sin(a)]), -40, 0.01);
    expect(pitchBelowHorizon([0, 0, 0])).toBeNull();
  });
  it('floor distance from height and pitch', () => {
    near(floorDistance(150, 45), 150, 0.01);
    near(floorDistance(150, 30), 259.8, 0.1);
    expect(floorDistance(150, 2)).toBeNull();
    expect(floorDistance(150, 85)).toBeNull();
    expect(floorDistance(0, 45)).toBeNull();
  });
  it('formats lengths', () => {
    expect(formatLength(5.234)).toBe('5.23 cm');
    expect(formatLength(42.26)).toBe('42.3 cm');
    expect(formatLength(150)).toBe('1.50 m');
    expect(formatLength(NaN)).toBe('...');
    expect(formatInches(2.54)).toBe('1.0 in');
    expect(formatInches(200)).toBe('6.56 ft');
  });
});

import {
  averageDbfs, cadence, dbfs, dbfsToBar, describeLux, gForce, gradePercent, inPlaneAngle, METAL_CALIBRATION_SAMPLES,
  metalBar, metalCalibrationProgress, metalDetected, metalInitial, rangeAverage, rangeInitial, relativeAltitude,
  slopeRatio, updateMetal, updateRange, walkedDistanceCm,
} from '../src/core/tools';

describe('light meter', () => {
  it('describes brightness bands', () => {
    expect(describeLux(0.2)).toBe('Very dark');
    expect(describeLux(120)).toBe('Ordinary home lighting');
    expect(describeLux(800)).toBe('Office or shop lighting');
    expect(describeLux(50000)).toBe('Direct sunlight');
    expect(describeLux(-1)).toBe('...');
    expect(describeLux(NaN)).toBe('...');
  });
  it('tracks min, max and average, ignoring bad values', () => {
    const s = [10, 30, NaN, 20].reduce(updateRange, rangeInitial);
    expect(s.min).toBe(10); expect(s.max).toBe(30); expect(rangeAverage(s)).toBe(20);
    expect(rangeAverage(rangeInitial)).toBeNull();
  });
});

describe('sound meter', () => {
  it('converts level to dBFS', () => {
    expect(dbfs(1)).toBe(0);
    expect(dbfs(0.1)).toBeCloseTo(-20, 5);
    expect(dbfs(0.01)).toBeCloseTo(-40, 5);
    expect(dbfs(0)).toBe(-90);
    expect(dbfs(NaN)).toBe(-90);
    expect(dbfs(5)).toBe(0);
  });
  it('maps to a bar', () => {
    expect(dbfsToBar(-90)).toBe(0); expect(dbfsToBar(0)).toBe(1); expect(dbfsToBar(-45)).toBeCloseTo(0.5, 5);
  });
  it('averages decibels by power, not by simple mean', () => {
    expect(averageDbfs([-20, -20])).toBeCloseTo(-20, 5);
    // a loud and a quiet sound: power mean is dominated by the loud one
    expect(averageDbfs([0, -90])).toBeCloseTo(-3.01, 1);
    expect(averageDbfs([])).toBeNull();
  });
});

describe('metal detector', () => {
  const calib = Array.from({ length: METAL_CALIBRATION_SAMPLES }, () => [20, 30, -35]); // ~ 50 uT
  it('calibrates first, then reports deviation', () => {
    let s = metalInitial;
    for (const v of calib.slice(0, 10)) s = updateMetal(s, v);
    expect(s.baseline).toBeNull();
    expect(metalCalibrationProgress(s)).toBeCloseTo(10 / METAL_CALIBRATION_SAMPLES, 5);
    expect(metalDetected(s)).toBe(false);
    for (const v of calib.slice(10)) s = updateMetal(s, v);
    expect(s.baseline).toBeCloseTo(Math.hypot(20, 30, 35), 5);
    expect(metalCalibrationProgress(s)).toBe(1);
  });
  it('detects extra field near steel and not for tiny noise', () => {
    let s = calib.reduce(updateMetal, metalInitial);
    s = updateMetal(s, [20.5, 30, -35]);
    expect(metalDetected(s)).toBe(false);
    s = updateMetal(s, [50, 30, -35]);
    expect(metalDetected(s)).toBe(true);
    expect(s.peak).toBeGreaterThan(5);
    expect(metalBar(s)).toBeGreaterThan(0);
    expect(metalBar(s)).toBeLessThanOrEqual(1);
  });
  it('ignores bad readings', () => {
    expect(updateMetal(metalInitial, [NaN, 1, 2])).toBe(metalInitial);
    expect(updateMetal(metalInitial, [1])).toBe(metalInitial);
  });
});

describe('slope and angle', () => {
  it('computes grade and ratio', () => {
    expect(gradePercent(45)).toBeCloseTo(100, 5);
    expect(gradePercent(5.71)).toBeCloseTo(10, 1);
    expect(gradePercent(-45)).toBeCloseTo(100, 5);
    expect(gradePercent(90)).toBe(Infinity);
    expect(slopeRatio(4.76)).toBe('1 in 12');
    expect(slopeRatio(45)).toBe('1 in 1.0');
    expect(slopeRatio(0)).toBeNull();
    expect(slopeRatio(89.5)).toBeNull();
  });
  it('in-plane angle for an upright phone', () => {
    expect(inPlaneAngle([0, 9.81, 0])).toBeCloseTo(0, 5);
    const a = 20 * Math.PI / 180;
    expect(inPlaneAngle([9.81 * Math.sin(a), 9.81 * Math.cos(a), 0])).toBeCloseTo(20, 4);
    expect(inPlaneAngle([-9.81, 0, 0])).toBeCloseTo(-90, 4);
    expect(inPlaneAngle([0, -9.81, 0])).toBeCloseTo(180, 4);
  });
  it('in-plane angle is undefined when lying flat', () => {
    expect(inPlaneAngle([0.1, 0.2, 9.8])).toBeNull();
    expect(inPlaneAngle([0, 0, 0])).toBeNull();
    expect(inPlaneAngle([NaN, 1, 1])).toBeNull();
  });
});

describe('g-force', () => {
  it('is 1 g at rest and scales with acceleration', () => {
    expect(gForce([0, 0, 9.80665])).toBeCloseTo(1, 6);
    expect(gForce([0, 9.80665 * 3, 0])).toBeCloseTo(3, 6);
    expect(gForce([1])).toBeNull();
    expect(gForce([NaN, 0, 0])).toBeNull();
  });
});

describe('pedometer', () => {
  it('cadence needs five seconds', () => {
    expect(cadence(5, 4000)).toBeNull();
    expect(cadence(10, 10000)).toBeCloseTo(60, 6);
    expect(cadence(-1, 10000)).toBeNull();
  });
  it('distance only with a plausible stride', () => {
    expect(walkedDistanceCm(100, 70)).toBe(7000);
    expect(walkedDistanceCm(100, 0)).toBeNull();
    expect(walkedDistanceCm(100, 400)).toBeNull();
    expect(walkedDistanceCm(-5, 70)).toBeNull();
  });
});

describe('altimeter', () => {
  it('no change at the same pressure', () => {
    expect(relativeAltitude(1013.25, 1013.25)).toBeCloseTo(0, 6);
  });
  it('about 8.3 m per hPa near sea level; lower pressure means higher', () => {
    const up = relativeAltitude(1012.25, 1013.25)!;
    expect(up).toBeGreaterThan(7.8); expect(up).toBeLessThan(8.8);
    expect(relativeAltitude(1014.25, 1013.25)!).toBeLessThan(0);
  });
  it('matches the standard atmosphere at 1500 m (about 845.6 hPa)', () => {
    expect(relativeAltitude(845.6, 1013.25)!).toBeGreaterThan(1480);
    expect(relativeAltitude(845.6, 1013.25)!).toBeLessThan(1520);
  });
  it('rejects impossible pressures', () => {
    expect(relativeAltitude(0, 1013)).toBeNull();
    expect(relativeAltitude(1013, 5000)).toBeNull();
    expect(relativeAltitude(NaN, 1013)).toBeNull();
  });
});

import {
  angularSpeedDeg, floorsFromHeight, formatPressure, pressureTrend, radToDeg, rotationSince, rpmFromRadPerSec,
  splitTurns, steadinessLabel, steadinessScore, steadyInitial, steadyMean, updateSteady,
} from '../src/core/tools';

describe('rotation meter', () => {
  it('converts angular speed to RPM', () => {
    expect(rpmFromRadPerSec(2 * Math.PI)).toBeCloseTo(60, 6);
    expect(rpmFromRadPerSec(-Math.PI)).toBeCloseTo(30, 6);
  });
  it('reads rotation since a baseline on the chosen axis, in degrees', () => {
    expect(rotationSince([0, 0, Math.PI], null, 'z')).toBeCloseTo(180, 6);
    expect(rotationSince([0, 0, 3 * Math.PI], [0, 0, Math.PI], 'z')).toBeCloseTo(360, 6);
    expect(rotationSince([Math.PI / 2, 0, 0], [0, 0, 0], 'x')).toBeCloseTo(90, 6);
    expect(rotationSince([0, -Math.PI / 2, 0], null, 'y')).toBeCloseTo(-90, 6);
  });
  it('is null without usable data', () => {
    expect(rotationSince(undefined, null, 'z')).toBeNull();
    expect(rotationSince([1, 2], null, 'z')).toBeNull();
    expect(rotationSince([NaN, 0, NaN], null, 'z')).toBeNull();
    expect(radToDeg(Math.PI)).toBeCloseTo(180, 9);
  });
  it('splits full turns from the remainder, keeping the sign', () => {
    expect(splitTurns(725)).toEqual({ turns: 2, remainder: 5 });
    expect(splitTurns(-725)).toEqual({ turns: -2, remainder: -5 });
    expect(splitTurns(90)).toEqual({ turns: 0, remainder: 90 });
    expect(splitTurns(360)).toEqual({ turns: 1, remainder: 0 });
  });
  it('angular speed magnitude', () => {
    expect(angularSpeedDeg([Math.PI, 0, 0])).toBeCloseTo(180, 6);
    expect(angularSpeedDeg([1, 2])).toBeNull();
    expect(angularSpeedDeg([NaN, 0, 0])).toBeNull();
  });
});

describe('steadiness meter', () => {
  it('accumulates mean and max angular speed', () => {
    const d = (deg: number) => [(deg * Math.PI) / 180, 0, 0];
    const s = [d(1), d(3), d(2)].reduce(updateSteady, steadyInitial);
    expect(steadyMean(s)).toBeCloseTo(2, 6);
    expect(s.max).toBeCloseTo(3, 6);
    expect(steadyMean(steadyInitial)).toBeNull();
  });
  it('labels and scores', () => {
    expect(steadinessLabel(0.4)).toBe('Rock steady');
    expect(steadinessLabel(2)).toBe('Very steady');
    expect(steadinessLabel(5)).toBe('Steady');
    expect(steadinessLabel(12)).toBe('Shaky');
    expect(steadinessLabel(40)).toBe('Very shaky');
    expect(steadinessScore(0)).toBe(100);
    expect(steadinessScore(15)).toBe(50);
    expect(steadinessScore(60)).toBe(0);
    expect(steadinessScore(NaN)).toBe(0);
  });
});

describe('barometer', () => {
  it('converts pressure units', () => {
    expect(formatPressure(1013.25, 'hPa')).toBe('1013.3 hPa');
    expect(formatPressure(1013.25, 'inHg')).toBe('29.92 inHg');
    expect(formatPressure(1013.25, 'mmHg')).toBe('760.0 mmHg');
    expect(formatPressure(1013.25, 'kPa')).toBe('101.33 kPa');
    expect(formatPressure(NaN, 'hPa')).toBe('...');
  });
  const series = (rateHPerHour: number, minutes: number, base = 1010) =>
    Array.from({ length: minutes + 1 }, (_, i) => ({ tMs: i * 60000, hPa: base + (rateHPerHour * i) / 60 }));
  it('needs about ten minutes before it names a trend', () => {
    expect(pressureTrend(series(2, 5))!.label).toBeNull();
    expect(pressureTrend([{ tMs: 0, hPa: 1000 }])).toBeNull();
  });
  it('finds the slope and the words for it', () => {
    const steady = pressureTrend(series(0.1, 30))!;
    expect(steady.label).toBe('Steady');
    const rising = pressureTrend(series(1, 30))!;
    expect(rising.ratePerHour).toBeCloseTo(1, 6);
    expect(rising.label).toBe('Rising slowly');
    expect(pressureTrend(series(-1.5, 30))!.label).toBe('Falling quickly');
    expect(pressureTrend(series(-3, 30))!.label).toBe('Falling very rapidly');
  });
  it('ignores bad samples', () => {
    expect(pressureTrend([{ tMs: 0, hPa: NaN }, { tMs: 1, hPa: NaN }])).toBeNull();
  });
  it('floors from height', () => {
    expect(floorsFromHeight(9, 3)).toBe(3);
    expect(floorsFromHeight(-6, 3)).toBe(-2);
    expect(floorsFromHeight(9, 0)).toBeNull();
    expect(floorsFromHeight(NaN, 3)).toBeNull();
  });
});
