import { sanitizeResults } from '../src/core/hwtests';
import { formatDateTime } from '../src/core/format';
import {
  celsiusToFahrenheit,
  DEFAULT_SETTINGS,
  formatTemperature,
  isPlausibleDesignCapacity,
  sanitizeSettings,
} from '../src/core/settings';

describe('sanitizeSettings', () => {
  it('returns defaults for missing or non-object data', () => {
    expect(sanitizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings('junk')).toEqual(DEFAULT_SETTINGS);
  });
  it('keeps valid values', () => {
    const v = { themeMode: 'dark', designCapacityMah: 5200, unitSystem: 'binary', refreshMs: 5000, temperatureUnit: 'fahrenheit' };
    expect(sanitizeSettings(v)).toEqual(v);
  });
  it('repairs bad fields one by one without losing good ones', () => {
    const out = sanitizeSettings({ themeMode: 'purple', designCapacityMah: 99, unitSystem: 'binary', refreshMs: 123, temperatureUnit: 'kelvin' });
    expect(out).toEqual({ ...DEFAULT_SETTINGS, unitSystem: 'binary' });
  });
  it('rounds design capacity and rejects implausible values', () => {
    expect(sanitizeSettings({ designCapacityMah: 4999.6 }).designCapacityMah).toBe(5000);
    expect(isPlausibleDesignCapacity(499)).toBe(false);
    expect(isPlausibleDesignCapacity(30001)).toBe(false);
    expect(isPlausibleDesignCapacity(NaN)).toBe(false);
    expect(isPlausibleDesignCapacity('5200')).toBe(false);
  });
});

describe('temperature', () => {
  it('converts and formats', () => {
    expect(celsiusToFahrenheit(0)).toBe(32);
    expect(celsiusToFahrenheit(100)).toBe(212);
    expect(formatTemperature(30.1, 'celsius')).toBe('30.1 °C');
    expect(formatTemperature(30, 'fahrenheit')).toBe('86.0 °F');
  });
});

describe('sanitizeResults', () => {
  it('keeps well-formed results for known tests only', () => {
    const out = sanitizeResults({
      touch: { outcome: 'passed', at: 5, detail: 'ok' },
      speaker: { outcome: 'maybe', at: 5 },
      nonsense: { outcome: 'passed', at: 5 },
      colour: { outcome: 'confirmed', at: 'x' },
      gyroscope: { outcome: 'unsupported', at: 7 },
    });
    expect(Object.keys(out).sort()).toEqual(['gyroscope', 'touch']);
    expect(out.touch).toEqual({ outcome: 'passed', at: 5, detail: 'ok' });
    expect(sanitizeResults(null)).toEqual({});
    expect(sanitizeResults([1, 2])).toEqual({});
  });
});

describe('formatDateTime', () => {
  it('formats local date and time', () => {
    expect(formatDateTime(new Date(2026, 11, 23, 9, 5).getTime())).toBe('23 Dec, 09:05');
  });
});
