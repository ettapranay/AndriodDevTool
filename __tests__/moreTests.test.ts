import {
  baroInitial, baroPassed, chargeWatchInitial, compassInitial, compassPassed, lightInitial, lightPassed,
  multiTouchPassed, stepInitial, stepsPassed, stepsTaken, updateBaro, updateChargeWatch, updateCompass,
  updateLight, updateSteps,
} from '../src/core/hwtests';

const run = <S,>(init: S, f: (s: S, v: number[]) => S, readings: number[][]) => readings.reduce(f, init);

describe('multi-touch', () => {
  it('needs three fingers at once', () => {
    expect(multiTouchPassed(0)).toBe(false);
    expect(multiTouchPassed(2)).toBe(false);
    expect(multiTouchPassed(3)).toBe(true);
    expect(multiTouchPassed(10)).toBe(true);
  });
});

describe('light sensor', () => {
  it('passes only when the reading clearly changes', () => {
    expect(lightPassed(run(lightInitial, updateLight, [[100], [100], [100], [100], [100], [100]]))).toBe(false);
    expect(lightPassed(run(lightInitial, updateLight, [[100], [2], [1], [80], [150], [90]]))).toBe(true);
  });
  it('a tiny change in the dark is not a pass', () => {
    expect(lightPassed(run(lightInitial, updateLight, [[0], [1], [2], [3], [4], [5]]))).toBe(false);
  });
  it('ignores negative and non-finite values', () => {
    const s = run(lightInitial, updateLight, [[-1], [NaN], [Infinity], []]);
    expect(s.count).toBe(0);
  });
  it('needs at least five readings', () => {
    expect(lightPassed(run(lightInitial, updateLight, [[0], [500]]))).toBe(false);
  });
});

describe('compass', () => {
  const turn = Array.from({ length: 12 }, (_, i) => [40 * Math.cos(i / 2), 40 * Math.sin(i / 2), -10]);
  it('passes when the field is realistic and swings as the phone turns', () => {
    expect(compassPassed(run(compassInitial, updateCompass, turn))).toBe(true);
  });
  it('does not pass when the phone is still', () => {
    expect(compassPassed(run(compassInitial, updateCompass, Array.from({ length: 12 }, () => [20, 30, -10])))).toBe(false);
  });
  it('does not pass when the field strength is unrealistic', () => {
    const huge = Array.from({ length: 12 }, (_, i) => [900 * Math.cos(i / 2), 900 * Math.sin(i / 2), 0]);
    expect(compassPassed(run(compassInitial, updateCompass, huge.map(v => v.map(x => x / 100))))).toBe(false);
  });
  it('ignores incomplete readings', () => {
    expect(run(compassInitial, updateCompass, [[1, 2]]).count).toBe(0);
  });
});

describe('barometer', () => {
  it('passes with realistic pressure', () => {
    expect(baroPassed(run(baroInitial, updateBaro, Array.from({ length: 6 }, () => [1008.2])))).toBe(true);
  });
  it('fails on impossible pressure, even once', () => {
    expect(baroPassed(run(baroInitial, updateBaro, [[1008], [1008], [1008], [0], [1008], [1008]]))).toBe(false);
  });
  it('needs five readings', () => {
    expect(baroPassed(run(baroInitial, updateBaro, [[1008], [1008]]))).toBe(false);
  });
});

describe('step counter', () => {
  it('counts the change, not the running total', () => {
    const s = run(stepInitial, updateSteps, [[5000], [5001], [5004]]);
    expect(stepsTaken(s)).toBe(4);
    expect(stepsPassed(s)).toBe(true);
  });
  it('does not pass with fewer than three steps', () => {
    expect(stepsPassed(run(stepInitial, updateSteps, [[5000], [5002]]))).toBe(false);
  });
  it('a counter reset (lower value) never gives negative steps', () => {
    expect(stepsTaken(run(stepInitial, updateSteps, [[5000], [10]]))).toBe(0);
  });
});

describe('charging', () => {
  it('passes when the connection changes either way', () => {
    let s = updateChargeWatch(chargeWatchInitial, true);
    expect(s.changed).toBe(false);
    s = updateChargeWatch(s, true);
    expect(s.changed).toBe(false);
    s = updateChargeWatch(s, false);
    expect(s.changed).toBe(true);
    let u = updateChargeWatch(chargeWatchInitial, false);
    u = updateChargeWatch(u, true);
    expect(u.changed).toBe(true);
  });
  it('stays passed once changed', () => {
    let s = updateChargeWatch(chargeWatchInitial, false);
    s = updateChargeWatch(s, true);
    s = updateChargeWatch(s, false);
    expect(s.changed).toBe(true);
  });
});
