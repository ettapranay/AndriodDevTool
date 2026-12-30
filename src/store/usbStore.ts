import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { appendUsbSnapshot, UsbAppendResult, UsbSnapshot, sanitizeUsbHistory } from '../core/usbHistory';
import { appStorage } from '../native/appStorage';

type UsbState = {
  /** Newest first, at most USB_HISTORY_LIMIT (100). */
  snapshots: UsbSnapshot[];
  addSnapshot: (snapshot: UsbSnapshot) => UsbAppendResult;
  clearHistory: () => void;
};

/**
 * USB diagnostic history, saved on this phone only, under its own key. It holds capability flags, an attached-device
 * count, device categories and check results only: never vendor or product ids, serial numbers, names or contents.
 * Records are added only when the user saves a diagnostic. Loaded data is validated record by record.
 */
export const useUsbStore = create<UsbState>()(
  persist(
    (set, get) => ({
      snapshots: [],
      addSnapshot: snapshot => {
        const result = appendUsbSnapshot(get().snapshots, snapshot);
        if (result.added) set({ snapshots: result.list });
        return result;
      },
      clearHistory: () => {
        if (get().snapshots.length > 0) set({ snapshots: [] });
      },
    }),
    {
      name: 'andriodcheck-usb',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: s => ({ snapshots: s.snapshots }),
      merge: (persisted, current) => ({ ...current, snapshots: sanitizeUsbHistory((persisted as { snapshots?: unknown } | undefined)?.snapshots) }),
    },
  ),
);
