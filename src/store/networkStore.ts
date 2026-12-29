import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { appendNetworkSnapshot, NetworkAppendResult, NetworkSnapshot, sanitizeNetworkHistory } from '../core/networkHistory';
import { appStorage } from '../native/appStorage';

type NetworkState = {
  /** Newest first, at most NETWORK_HISTORY_LIMIT (100). */
  snapshots: NetworkSnapshot[];
  /** Saves one snapshot if it passes the history rules. A rejected one changes nothing, so it causes no storage write. */
  addSnapshot: (snapshot: NetworkSnapshot) => NetworkAppendResult;
  clearHistory: () => void;
};

/**
 * Network history, saved on this phone only, under its own key. It does not touch the settings, test, Morse, health,
 * charging or storage entries. Loaded data is validated record by record and damaged records are dropped.
 */
export const useNetworkStore = create<NetworkState>()(
  persist(
    (set, get) => ({
      snapshots: [],
      addSnapshot: snapshot => {
        const result = appendNetworkSnapshot(get().snapshots, snapshot);
        if (result.added) set({ snapshots: result.list });
        return result;
      },
      clearHistory: () => {
        if (get().snapshots.length > 0) set({ snapshots: [] });
      },
    }),
    {
      name: 'andriodcheck-network',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: s => ({ snapshots: s.snapshots }),
      merge: (persisted, current) => ({
        ...current,
        snapshots: sanitizeNetworkHistory((persisted as { snapshots?: unknown } | undefined)?.snapshots),
      }),
    },
  ),
);
