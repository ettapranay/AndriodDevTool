import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { useSettingsStore } from '../store/settingsStore';
import { darkPalette, lightPalette, Palette } from './colors';

const ThemeContext = createContext<Palette>(lightPalette);

/** Resolves the user's Light / Dark / System choice into a palette for the whole tree. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const mode = useSettingsStore(s => s.themeMode);
  const system = useColorScheme();
  const palette = useMemo(() => {
    const dark = mode === 'system' ? system === 'dark' : mode === 'dark';
    return dark ? darkPalette : lightPalette;
  }, [mode, system]);
  return <ThemeContext.Provider value={palette}>{children}</ThemeContext.Provider>;
}

export const useTheme = (): Palette => useContext(ThemeContext);
