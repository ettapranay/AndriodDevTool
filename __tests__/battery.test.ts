import {
  capacityHealthPercent,
  chargeCounterMah,
  chargingSourceLabel,
  estimateFullCapacityMah,
  normalizeCurrent,
  powerWatts,
  sanitizeCycleCount,
} from '../src/core/battery';

describe('normalizeCurrent', () => {
  it('converts microamps (the Android spec unit) to mA', () => {
    expect(normalizeCurrent(269_000, 'charging')).toBe(269);
    expect(normalizeCurrent(-350_000, 'discharging')).toBe(-350);
  });

  it('treats small magnitudes as devices that already report mA', () => {
    expect(normalizeCurrent(480, 'charging')).toBe(480);
    expect(normalizeCurrent(-420, 'discharging')).toBe(-420);
  });

  it('fixes inverted sign using the charge status', () => {
    expect(normalizeCurrent(-500_000, 'charging')).toBe(500);
    expect(normalizeCurrent(300_000, 'discharging')).toBe(-300);
  });

  it('keeps the sign when status gives no direction', () => {
    expect(normalizeCurrent(-120_000, 'notCharging')).toBe(-120);
  });

  it('returns null for missing values and unmeasured zero', () => {
    expect(normalizeCurrent(null, 'charging')).toBeNull();
    expect(normalizeCurrent(NaN, 'charging')).toBeNull();
    expect(normalizeCurrent(0, 'charging')).toBeNull();
    expect(normalizeCurrent(0, 'full')).toBe(0);
  });
});

describe('estimateFullCapacityMah', () => {
  it('estimates from charge counter and level (values from a real phone)', () => {
    // 4,775,576 uAh at 98% -> ~4873 mAh
    expect(estimateFullCapacityMah(4_775_576, 98)).toBe(4873);
  });

  it('accepts counters already in mAh', () => {
    expect(estimateFullCapacityMah(3915, 80)).toBe(4894);
  });

  it('refuses low charge levels, missing data and implausible results', () => {
    expect(estimateFullCapacityMah(500_000, 10)).toBeNull();
    expect(estimateFullCapacityMah(null, 80)).toBeNull();
    expect(estimateFullCapacityMah(4_000_000, null)).toBeNull();
    expect(estimateFullCapacityMah(0, 80)).toBeNull();
    expect(estimateFullCapacityMah(90_000_000, 20)).toBeNull();
  });
});

describe('capacity helpers', () => {
  it('converts the charge counter to mAh', () => {
    expect(chargeCounterMah(4_775_576)).toBe(4776);
    expect(chargeCounterMah(3915)).toBe(3915);
    expect(chargeCounterMah(null)).toBeNull();
  });

  it('needs a user-entered design capacity for a health percentage', () => {
    expect(capacityHealthPercent(4900, 5200)).toBe(94);
    expect(capacityHealthPercent(5400, 5200)).toBe(100);
    expect(capacityHealthPercent(4900, null)).toBeNull();
    expect(capacityHealthPercent(null, 5200)).toBeNull();
    expect(capacityHealthPercent(4900, 0)).toBeNull();
  });
});

describe('sanitizeCycleCount', () => {
  it('keeps believable counts', () => {
    expect(sanitizeCycleCount(0)).toBe(0);
    expect(sanitizeCycleCount(312)).toBe(312);
  });
  it('rejects garbage reported by some firmware', () => {
    expect(sanitizeCycleCount(109124)).toBeNull();
    expect(sanitizeCycleCount(-1)).toBeNull();
    expect(sanitizeCycleCount(null)).toBeNull();
  });
});

describe('powerWatts / labels', () => {
  it('computes watts', () => {
    expect(powerWatts(4174, 269)).toBeCloseTo(1.12, 2);
    expect(powerWatts(null, 269)).toBeNull();
  });

  it('labels charging sources', () => {
    expect(chargingSourceLabel([])).toBe('On battery');
    expect(chargingSourceLabel(['usb'])).toBe('USB');
    expect(chargingSourceLabel(['ac', 'wireless'])).toBe('AC adapter + Wireless');
  });
});
