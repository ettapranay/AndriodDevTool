import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { AppendResult, appendSnapshot, HealthSnapshot, sanitizeHealth } from '../core/health';
import { appStorage } from '../native/appStorage';

type HealthState = {
  /** Newest first, at most HEALTH_LIMIT (200). */
  snapshots: HealthSnapshot[];
  /**
   * Adds one snapshot. It is saved only when it is valid, is not a duplicate and (for manual and automatic
   * snapshots) is not within 30 seconds of another. The result says what happened. A rejected snapshot changes
   * nothing, so it causes no storage write.
   */
  addSnapshot: (snapshot: HealthSnapshot) => AppendResult;
  clearHistory: () => void;
  getLatestSnapshot: () => HealthSnapshot | null;
};

/**
 * Device health history, saved on this phone only. It has its own storage key and does not touch the settings,
 * test-result or Morse entries. Loaded data is validated record by record, and damaged records are dropped.
 */
export const useHealthStore = create<HealthState>()(
  persist(
    (set, get) => ({
      snapshots: [],
      addSnapshot: snapshot => {
        const result = appendSnapshot(get().snapshots, snapshot);
        if (result.added) set({ snapshots: result.list });
        return result;
      },
      clearHistory: () => set({ snapshots: [] }),
      getLatestSnapshot: () => get().snapshots[0] ?? null,
    }),
    {
      name: 'andriodcheck-health',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: s => ({ snapshots: s.snapshots }),
      merge: (persisted, current) => ({
        ...current,
        snapshots: sanitizeHealth((persisted as { snapshots?: unknown } | undefined)?.snapshots),
      }),
    },
  ),
);
