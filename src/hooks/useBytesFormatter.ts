import { useCallback } from 'react';
import { formatBytes } from '../core/format';
import { useSettingsStore } from '../store/settingsStore';

/** Returns a byte formatter that follows the user's GB / GiB setting. */
export function useBytesFormatter() {
  const system = useSettingsStore(s => s.unitSystem);
  return useCallback((bytes: number, decimals = 2) => formatBytes(bytes, decimals, system), [system]);
}
