import {
  buildObservation,
  chargingCardLine,
  chargingSpeed,
  ChargingObservation,
  currentDirection,
  describeElectrical,
  describeSources,
  describeStatus,
  shortDuration,
  temperatureView,
} from '../src/core/charging';
import type { BatteryInfo } from '../src/native/batteryInfo';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
const MIN = 60_000;

const info = (o: Partial<BatteryInfo> = {}): BatteryInfo =>
  ({
    percent: 50,
    status: 'charging',
    health: 'good',
    chargingSources: ['ac'],
    technology: 'Li-ion',
    voltageMv: 4000,
    temperatureC: 30,
    currentNowRaw: 1_500_000,
    ...o,
  }) as unknown as BatteryInfo;

const obsOf = (o: Partial<BatteryInfo> = {}, at = T0): ChargingObservation => buildObservation(info(o), at)!;

describe('observation from a real reading', () => {
  it('keeps plausible values and converts current from microamps', () => {
    const o = obsOf();
    expect(o).toMatchObject({ at: T0, percent: 50, status: 'charging', sources: ['ac'], tempC: 30, voltageMv: 4000, currentMa: 1500 });
  });
  it('rejects an invalid timestamp and a missing reading', () => {
    expect(buildObservation(info(), NaN)).toBeNull();
    expect(buildObservation(info(), 5)).toBeNull();
    expect(buildObservation(null, T0)).toBeNull();
  });
  it('drops out-of-range values instead of clamping them', () => {
    const o = obsOf({ percent: 180, temperatureC: 400, voltageMv: 12 });
    expect(o.percent).toBeNull();
    expect(o.tempC).toBeNull();
    expect(o.voltageMv).toBeNull();
  });
  it('treats an unknown state word as unknown', () => {
    expect(obsOf({ status: 'banana' as never }).status).toBe('unknown');
  });
});

describe('status and source wording', () => {
  it('names every state', () => {
    expect(describeStatus(obsOf()).label).toBe('Charging');
    expect(describeStatus(obsOf({ status: 'discharging', chargingSources: [] })).label).toBe('Discharging');
    expect(describeStatus(obsOf({ status: 'full' })).label).toBe('Full');
    expect(describeStatus(obsOf({ status: 'notCharging' })).label).toBe('Not charging');
    expect(describeStatus(obsOf({ status: 'unknown', chargingSources: [] })).label).toBe('Unknown');
  });
  it('explains "not charging" while a charger is connected', () => {
    expect(describeStatus(obsOf({ status: 'notCharging' })).detail).toMatch(/charger/i);
  });
  it('lists connection types', () => {
    expect(describeSources(['ac', 'usb'], 'charging')).toBe('AC adapter + USB');
    expect(describeSources([], 'discharging')).toBe('None (on battery)');
    expect(describeSources(['wireless'], 'charging')).toMatch(/wireless/i);
    expect(describeSources([], 'unknown')).toBe('Unknown');
  });
});

describe('electrical values and their availability', () => {
  it('shows voltage, current and power only when real', () => {
    const e = describeElectrical(info(), obsOf());
    expect(e.voltageV).toEqual({ ok: true, value: 4 });
    expect(e.currentMa).toMatchObject({ ok: true, value: 1500, approximate: true });
    expect(e.powerW).toMatchObject({ ok: true, value: 6, approximate: true });
  });
  it('zero current is not "not charging"', () => {
    const i = info({ currentNowRaw: 0 });
    const e = describeElectrical(i, buildObservation(i, T0));
    expect(e.currentMa.ok).toBe(false);
    expect(!e.currentMa.ok && e.currentMa.reason).toMatch(/does not mean the phone is not charging/);
    expect(e.powerW.ok).toBe(false);
  });
  it('a raw 0 is never shown as a measured 0 mA or 0 W, even when the battery is full', () => {
    const i = info({ status: 'full', currentNowRaw: 0 });
    const o = buildObservation(i, T0)!;
    expect(o.currentMa).toBeNull();
    const e = describeElectrical(i, o);
    expect(e.currentMa.ok).toBe(false);
    expect(e.powerW.ok).toBe(false);
  });
  it('current is not shown while the battery is Full or Not charging, even if the phone reports one', () => {
    for (const status of ['full', 'notCharging', 'unknown'] as const) {
      const i = info({ status, currentNowRaw: 2_000_000 });
      const o = buildObservation(i, T0)!;
      expect(o.currentMa).toBeNull();
      const e = describeElectrical(i, o);
      expect(e.currentMa.ok).toBe(false);
      expect(!e.currentMa.ok && e.currentMa.reason).toMatch(/does not match the state/);
      expect(e.powerW.ok).toBe(false);
    }
  });
  it('missing current says the phone does not expose it, and power is never estimated from percentage', () => {
    const i = info({ currentNowRaw: null as never });
    const e = describeElectrical(i, buildObservation(i, T0));
    expect(!e.currentMa.ok && e.currentMa.reason).toMatch(/does not expose/);
    expect(!e.powerW.ok && e.powerW.reason).toMatch(/never estimated from the battery percentage/);
  });
  it('rejects an unbelievable current', () => {
    const i = info({ currentNowRaw: 90_000_000_000 });
    expect(describeElectrical(i, buildObservation(i, T0)).currentMa.ok).toBe(false);
  });
  it('reports unavailable voltage with a reason', () => {
    const i = info({ voltageMv: null as never });
    const v = describeElectrical(i, buildObservation(i, T0)).voltageV;
    expect(v.ok).toBe(false);
  });
  it('gives a direction only when it is reliable', () => {
    expect(currentDirection(1500, 'charging')).toBe('into battery');
    expect(currentDirection(-400, 'discharging')).toBe('out of battery');
    expect(currentDirection(1500, 'unknown')).toBeNull();
    expect(currentDirection(0, 'charging')).toBeNull();
    expect(currentDirection(null, 'charging')).toBeNull();
  });
});

describe('charging speed', () => {
  const base = { startedAt: T0, startPercent: 40 };
  it('collects data first', () => {
    const s = chargingSpeed({ ...base, endPercent: 44, chargingMs: 2 * MIN });
    expect(s.state).toBe('collecting');
    expect(s.note).toBe('Collecting charging data...');
  });
  it('does not turn a flat session into a speed', () => {
    const s = chargingSpeed({ ...base, endPercent: 41, chargingMs: 30 * MIN });
    expect(s.state).toBe('notEnough');
    expect(s.note).toBe('Not enough data to calculate charging speed.');
  });
  it('needs a percentage', () => {
    expect(chargingSpeed({ ...base, startPercent: null, endPercent: null, chargingMs: 30 * MIN }).state).toBe('notEnough');
  });
  it('computes percent per hour from real gain and time', () => {
    const s = chargingSpeed({ ...base, endPercent: 50, chargingMs: 30 * MIN });
    expect(s).toMatchObject({ state: 'ready', percentPerHour: 20 });
  });
  it('estimates time to full only with enough data, from the latest percentage', () => {
    const s = chargingSpeed({ ...base, endPercent: 50, chargingMs: 30 * MIN });
    expect(s.state === 'ready' && s.etaMs).toBe(150 * MIN);
    const short = chargingSpeed({ ...base, endPercent: 43, chargingMs: 6 * MIN });
    expect(short.state === 'ready' && short.etaMs).toBeNull();
    const small = chargingSpeed({ ...base, endPercent: 42, chargingMs: 20 * MIN });
    expect(small.state === 'ready' && small.etaMs).toBeNull();
  });
  it('gives no ETA when full, when paused, or beyond 24 h', () => {
    const full = chargingSpeed({ ...base, endPercent: 100, chargingMs: 60 * MIN });
    expect(full.state === 'ready' && full.etaMs).toBeNull();
    const paused = chargingSpeed({ ...base, endPercent: 50, chargingMs: 30 * MIN }, { percent: 50, charging: false });
    expect(paused.state === 'ready' && paused.etaMs).toBeNull();
    const slow = chargingSpeed({ startedAt: T0, startPercent: 10, endPercent: 12, chargingMs: 6 * 60 * MIN });
    expect(slow.state === 'ready' && slow.etaMs).toBeNull();
  });
});

describe('temperature view', () => {
  const pts = (...c: number[]) => c.map((tempC, i) => ({ at: T0 + i * 6 * MIN, tempC }));
  it('has no trend from too little data', () => {
    expect(temperatureView(pts(30, 31), 31).trend).toBe('unknown');
  });
  it('detects rising, falling and steady', () => {
    expect(temperatureView(pts(30, 32, 34), 34).trend).toBe('rising');
    expect(temperatureView(pts(34, 32, 30), 30).trend).toBe('falling');
    expect(temperatureView(pts(30, 31, 30.5), 30.5).trend).toBe('steady');
  });
  it('shows current, previous and the difference', () => {
    const v = temperatureView(pts(30, 32), 33);
    expect(v).toMatchObject({ current: 33, previous: 32, difference: 1 });
  });
  it('warns conservatively and never claims damage', () => {
    expect(temperatureView([], 30).warning).toBeNull();
    const warm = temperatureView([], 46).warning!;
    expect(warm.level).toBe('warm');
    expect(temperatureView([], 61).warning!.level).toBe('hot');
    for (const w of [warm, temperatureView([], 61).warning!]) expect(w.text).toMatch(/does not show that anything is/);
  });
  it('copes with no readings at all', () => {
    expect(temperatureView([], null)).toMatchObject({ current: null, previous: null, difference: null, warning: null });
  });
});

describe('small helpers', () => {
  it('formats durations', () => {
    expect(shortDuration(45_000)).toBe('45 s');
    expect(shortDuration(12 * MIN)).toBe('12 min');
    expect(shortDuration(65 * MIN)).toBe('1 h 05 min');
  });
  it('writes the Dashboard line from existing readings only', () => {
    expect(chargingCardLine({ percent: 61, status: 'charging' })).toBe('61%, Charging');
    expect(chargingCardLine({ percent: 61, status: 'unknown' })).toBe('61%');
    expect(chargingCardLine(null)).toBe('Battery state unavailable.');
    expect(chargingCardLine({ percent: null, status: 'charging' })).toBe('Battery state unavailable.');
  });
});
