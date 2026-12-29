import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { appendBluetoothSnapshot, BluetoothAppendResult, BluetoothSnapshot, sanitizeBluetoothHistory } from '../core/bluetoothHistory';
import { appStorage } from '../native/appStorage';

type BluetoothState = {
  /** Newest first, at most BLUETOOTH_HISTORY_LIMIT (100). */
  snapshots: BluetoothSnapshot[];
  addSnapshot: (snapshot: BluetoothSnapshot) => BluetoothAppendResult;
  clearHistory: () => void;
};

/**
 * Bluetooth diagnostic history, saved on this phone only, under its own key. It holds capability and check results only:
 * never an address, a device name or a scan result. Records are added only when the user saves a diagnostic.
 * Loaded data is validated record by record.
 */
export const useBluetoothStore = create<BluetoothState>()(
  persist(
    (set, get) => ({
      snapshots: [],
      addSnapshot: snapshot => {
        const result = appendBluetoothSnapshot(get().snapshots, snapshot);
        if (result.added) set({ snapshots: result.list });
        return result;
      },
      clearHistory: () => {
        if (get().snapshots.length > 0) set({ snapshots: [] });
      },
    }),
    {
      name: 'andriodcheck-bluetooth',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: s => ({ snapshots: s.snapshots }),
      merge: (persisted, current) => ({ ...current, snapshots: sanitizeBluetoothHistory((persisted as { snapshots?: unknown } | undefined)?.snapshots) }),
    },
  ),
);
