import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { appendNfcSnapshot, NfcAppendResult, NfcSnapshot, sanitizeNfcHistory } from '../core/nfcHistory';
import { appStorage } from '../native/appStorage';

type NfcState = {
  /** Newest first, at most NFC_HISTORY_LIMIT (100). */
  snapshots: NfcSnapshot[];
  addSnapshot: (snapshot: NfcSnapshot) => NfcAppendResult;
  clearHistory: () => void;
};

/**
 * NFC diagnostic history, saved on this phone only, under its own key. It holds capability and check results only:
 * never a tag identifier, technology list, name or payload. Records are added only when the user saves a diagnostic.
 * Loaded data is validated record by record.
 */
export const useNfcStore = create<NfcState>()(
  persist(
    (set, get) => ({
      snapshots: [],
      addSnapshot: snapshot => {
        const result = appendNfcSnapshot(get().snapshots, snapshot);
        if (result.added) set({ snapshots: result.list });
        return result;
      },
      clearHistory: () => {
        if (get().snapshots.length > 0) set({ snapshots: [] });
      },
    }),
    {
      name: 'andriodcheck-nfc',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: s => ({ snapshots: s.snapshots }),
      merge: (persisted, current) => ({ ...current, snapshots: sanitizeNfcHistory((persisted as { snapshots?: unknown } | undefined)?.snapshots) }),
    },
  ),
);
