import type { UnitSystem } from './format';

export type ThemeMode = 'system' | 'light' | 'dark';
export type TemperatureUnit = 'celsius' | 'fahrenheit';

export const REFRESH_OPTIONS = [
  { ms: 1000, label: '1 s', note: 'Fastest, uses a little more battery' },
  { ms: 2000, label: '2 s', note: 'Balanced (default)' },
  { ms: 5000, label: '5 s', note: 'Gentlest on the battery' },
] as const;

export type RefreshMs = (typeof REFRESH_OPTIONS)[number]['ms'];

export type PersistedSettings = {
  themeMode: ThemeMode;
  designCapacityMah: number | null;
  unitSystem: UnitSystem;
  refreshMs: RefreshMs;
  temperatureUnit: TemperatureUnit;
};

export const DEFAULT_SETTINGS: PersistedSettings = {
  themeMode: 'system',
  designCapacityMah: null,
  unitSystem: 'decimal',
  refreshMs: 2000,
  temperatureUnit: 'celsius',
};

/** Phone batteries are 500-30000 mAh; anything else typed or stored is rejected, not guessed. */
export const isPlausibleDesignCapacity = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= 500 && n <= 30000;

/**
 * Turns whatever was read from storage into valid settings. Unknown or corrupt fields fall back to
 * their defaults one by one, so a single bad value never discards the rest.
 */
export function sanitizeSettings(raw: unknown): PersistedSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  return {
    themeMode: r.themeMode === 'light' || r.themeMode === 'dark' || r.themeMode === 'system' ? r.themeMode : d.themeMode,
    designCapacityMah: isPlausibleDesignCapacity(r.designCapacityMah) ? Math.round(r.designCapacityMah) : null,
    unitSystem: r.unitSystem === 'binary' || r.unitSystem === 'decimal' ? r.unitSystem : d.unitSystem,
    refreshMs: REFRESH_OPTIONS.some(o => o.ms === r.refreshMs) ? (r.refreshMs as RefreshMs) : d.refreshMs,
    temperatureUnit: r.temperatureUnit === 'fahrenheit' || r.temperatureUnit === 'celsius' ? r.temperatureUnit : d.temperatureUnit,
  };
}

export const celsiusToFahrenheit = (c: number) => (c * 9) / 5 + 32;

/** "30.1 °C" / "86.2 °F". The reading itself is always Celsius from Android; only the display changes. */
export function formatTemperature(celsius: number, unit: TemperatureUnit, decimals = 1): string {
  return unit === 'fahrenheit'
    ? `${celsiusToFahrenheit(celsius).toFixed(decimals)} °F`
    : `${celsius.toFixed(decimals)} °C`;
}
