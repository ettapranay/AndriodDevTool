import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { appendStorageSnapshot, sanitizeStorageHistory, StorageAppendResult, StorageSnapshot } from '../core/storageHistory';
import { appStorage } from '../native/appStorage';

type StorageState = {
  /** Newest first, at most STORAGE_HISTORY_LIMIT (100). */
  snapshots: StorageSnapshot[];
  /** Saves one snapshot if it passes the history rules. A rejected one changes nothing, so it causes no storage write. */
  addSnapshot: (snapshot: StorageSnapshot) => StorageAppendResult;
  clearHistory: () => void;
};

/**
 * Storage history, saved on this phone only, under its own key. It does not touch the settings, test, Morse, health or
 * charging entries. Loaded data is validated record by record and damaged records are dropped.
 */
export const useStorageStore = create<StorageState>()(
  persist(
    (set, get) => ({
      snapshots: [],
      addSnapshot: snapshot => {
        const result = appendStorageSnapshot(get().snapshots, snapshot);
        if (result.added) set({ snapshots: result.list });
        return result;
      },
      clearHistory: () => {
        if (get().snapshots.length > 0) set({ snapshots: [] });
      },
    }),
    {
      name: 'andriodcheck-storage',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: s => ({ snapshots: s.snapshots }),
      merge: (persisted, current) => ({
        ...current,
        snapshots: sanitizeStorageHistory((persisted as { snapshots?: unknown } | undefined)?.snapshots),
      }),
    },
  ),
);
