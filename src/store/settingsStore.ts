import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { UnitSystem } from '../core/format';
import {
  DEFAULT_SETTINGS,
  PersistedSettings,
  RefreshMs,
  sanitizeSettings,
  TemperatureUnit,
  ThemeMode,
} from '../core/settings';
import { appStorage } from '../native/appStorage';

export type { ThemeMode } from '../core/settings';

type SettingsState = PersistedSettings & {
  setThemeMode: (mode: ThemeMode) => void;
  /**
   * Battery design capacity in mAh, entered by the user. Android does not expose it, and we never
   * guess it. Used only to turn the estimated capacity into a percentage.
   */
  setDesignCapacityMah: (mah: number | null) => void;
  /** How RAM and storage sizes are written: GB (decimal) or GiB (binary). */
  setUnitSystem: (system: UnitSystem) => void;
  /** How often live screens re-read the hardware while they are on screen. */
  setRefreshMs: (ms: RefreshMs) => void;
  setTemperatureUnit: (unit: TemperatureUnit) => void;
  resetSettings: () => void;
};

/**
 * User settings, saved to this app's private storage. Storage reads are synchronous, so the saved
 * theme is applied from the first frame. Loaded data is validated field by field.
 */
export const useSettingsStore = create<SettingsState>()(
  persist(
    set => ({
      ...DEFAULT_SETTINGS,
      setThemeMode: themeMode => set({ themeMode }),
      setDesignCapacityMah: designCapacityMah => set({ designCapacityMah }),
      setUnitSystem: unitSystem => set({ unitSystem }),
      setRefreshMs: refreshMs => set({ refreshMs }),
      setTemperatureUnit: temperatureUnit => set({ temperatureUnit }),
      resetSettings: () => set({ ...DEFAULT_SETTINGS }),
    }),
    {
      name: 'andriodcheck-settings',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: s => ({
        themeMode: s.themeMode,
        designCapacityMah: s.designCapacityMah,
        unitSystem: s.unitSystem,
        refreshMs: s.refreshMs,
        temperatureUnit: s.temperatureUnit,
      }),
      merge: (persisted, current) => ({ ...current, ...sanitizeSettings(persisted) }),
    },
  ),
);
