import {
  TESTS,
  accelInitial,
  accelMoved,
  accelPassed,
  cellIndex,
  gyroInitial,
  gyroPassed,
  isNear,
  micInitial,
  micPassed,
  micSilent,
  proximityInitial,
  proximityPassed,
  summarize,
  updateAccel,
  updateGyro,
  updateMic,
  updateProximity,
} from '../src/core/hwtests';

describe('definitions and summary', () => {
  it('has the 17 tests with unique ids', () => {
    expect(TESTS).toHaveLength(17);
    expect(new Set(TESTS.map(t => t.id)).size).toBe(17);
  });
  it('counts outcomes and untested', () => {
    const s = summarize({
      touch: { outcome: 'passed', at: 1 },
      speaker: { outcome: 'confirmed', at: 1 },
      gyroscope: { outcome: 'unsupported', at: 1 },
      colour: { outcome: 'failed', at: 1 },
    });
    expect(s).toEqual({ passed: 1, confirmed: 1, failed: 1, unsupported: 1, notRun: 13, total: 17 });
  });
});

describe('touch grid', () => {
  it('maps points to cells and rejects outside points', () => {
    expect(cellIndex(0, 0, 600, 1200, 6, 12)).toBe(0);
    expect(cellIndex(599, 1199, 600, 1200, 6, 12)).toBe(71);
    expect(cellIndex(150, 150, 600, 1200, 6, 12)).toBe(7);
    expect(cellIndex(-1, 10, 600, 1200, 6, 12)).toBe(-1);
    expect(cellIndex(600, 10, 600, 1200, 6, 12)).toBe(-1);
    expect(cellIndex(10, 10, 0, 0, 6, 12)).toBe(-1);
  });
});

describe('proximity', () => {
  it('treats a binary 0/5 cm sensor correctly', () => {
    expect(isNear(0, 5)).toBe(true);
    expect(isNear(5, 5)).toBe(false);
    expect(isNear(3, 8)).toBe(true);
    expect(isNear(7, 8)).toBe(false);
  });
  it('passes only after both near and far were seen', () => {
    let s = proximityInitial;
    s = updateProximity(s, 5, 5);
    expect(proximityPassed(s)).toBe(false);
    s = updateProximity(s, 0, 5);
    expect(proximityPassed(s)).toBe(true);
  });
});

describe('accelerometer', () => {
  const feed = (vals: number[][]) => vals.reduce(updateAccel, accelInitial);
  it('does not pass for a phone lying still', () => {
    const s = feed(Array.from({ length: 30 }, () => [0.1, 0.2, 9.8]));
    expect(accelPassed(s)).toBe(false);
  });
  it('passes after a tilt that moves gravity between axes', () => {
    const still = Array.from({ length: 10 }, () => [0, 0, 9.8]);
    const tilted = Array.from({ length: 10 }, () => [9.8, 0, 0]);
    expect(accelPassed(feed([...still, ...tilted]))).toBe(true);
    expect(accelMoved(feed(still))).toBe(false);
    expect(accelMoved(feed([...still, ...tilted]))).toBe(true);
  });
  it('does not pass without a gravity-like reading', () => {
    const s = feed(Array.from({ length: 30 }, (_, i) => [20 + i, 0, 0]));
    expect(accelPassed(s)).toBe(false);
  });
});

describe('gyroscope', () => {
  it('needs rest and rotation', () => {
    const rest = Array.from({ length: 10 }, () => [0, 0, 0.01]);
    expect(gyroPassed(rest.reduce(updateGyro, gyroInitial))).toBe(false);
    const turn = [[0, 0, 2.5]];
    expect(gyroPassed([...rest, ...turn].reduce(updateGyro, gyroInitial))).toBe(true);
  });
});

describe('microphone', () => {
  const run = (levels: [number, number][]) => levels.reduce((s, [p, r]) => updateMic(s, p, r), micInitial);
  it('passes when level rises well above the room noise', () => {
    const quiet: [number, number][] = Array.from({ length: 8 }, () => [0.004, 0.002]);
    expect(micPassed(run(quiet))).toBe(false);
    expect(micPassed(run([...quiet, [0.4, 0.1]]))).toBe(true);
  });
  it('detects a dead (all-zero) microphone path', () => {
    const zeros: [number, number][] = Array.from({ length: 25 }, () => [0, 0]);
    expect(micSilent(run(zeros))).toBe(true);
    expect(micPassed(run(zeros))).toBe(false);
  });
});
