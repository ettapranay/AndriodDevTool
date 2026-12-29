import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { appendGpsSnapshot, GpsAppendResult, GpsSnapshot, sanitizeGpsHistory } from '../core/gpsHistory';
import { appStorage } from '../native/appStorage';

type GpsState = {
  /** Newest first, at most GPS_HISTORY_LIMIT (100). */
  snapshots: GpsSnapshot[];
  addSnapshot: (snapshot: GpsSnapshot) => GpsAppendResult;
  clearHistory: () => void;
};

/**
 * GPS diagnostic history, saved on this phone only, under its own key. It holds measurements only, never coordinates.
 * Records are added only when the user taps Save. Loaded data is validated record by record.
 */
export const useGpsStore = create<GpsState>()(
  persist(
    (set, get) => ({
      snapshots: [],
      addSnapshot: snapshot => {
        const result = appendGpsSnapshot(get().snapshots, snapshot);
        if (result.added) set({ snapshots: result.list });
        return result;
      },
      clearHistory: () => {
        if (get().snapshots.length > 0) set({ snapshots: [] });
      },
    }),
    {
      name: 'andriodcheck-gps',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: s => ({ snapshots: s.snapshots }),
      merge: (persisted, current) => ({ ...current, snapshots: sanitizeGpsHistory((persisted as { snapshots?: unknown } | undefined)?.snapshots) }),
    },
  ),
);
