import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  addSession,
  ChargingSession,
  closeForMonitoringOff,
  sanitizeSession,
  sanitizeSessions,
} from '../core/chargingSession';
import { appStorage } from '../native/appStorage';

type ChargingState = {
  /** Automatic charging monitoring. OFF by default and only ever switched on by the user. */
  monitoring: boolean;
  /** Finished sessions, newest first, at most 100. */
  sessions: ChargingSession[];
  /** The session in progress. Kept only while monitoring is on, so a restart can close it honestly. */
  active: ChargingSession | null;
  /** Turns monitoring on or off. Switching it off ends a running session at its last reading, as incomplete. */
  setMonitoring: (on: boolean) => void;
  /** Saves the session in progress (monitoring only). Never writes when nothing changed. */
  setActive: (active: ChargingSession | null) => void;
  /** Adds a finished session to the history. */
  addFinished: (finished: ChargingSession[]) => void;
  /** Erases every saved session (and the saved session in progress). */
  clearHistory: () => void;
};

/**
 * Charging sessions, saved on this phone only, under their own storage key (`andriodcheck-charging`).
 * It does not touch the settings, test, Morse or health entries. Loaded data is validated record by record.
 */
export const useChargingStore = create<ChargingState>()(
  persist(
    (set, get) => ({
      monitoring: false,
      sessions: [],
      active: null,
      setMonitoring: on => {
        if (get().monitoring === on) return;
        if (on) return set({ monitoring: true });
        const { active, sessions } = get();
        set({ monitoring: false, active: null, sessions: active ? addSession(sessions, closeForMonitoringOff(active)) : sessions });
      },
      setActive: active => {
        if (!get().monitoring) return;
        if (get().active === active) return;
        set({ active });
      },
      addFinished: finished => {
        if (!finished.length) return;
        const before = get().sessions;
        const next = finished.reduce(addSession, before);
        if (next !== before) set({ sessions: next });
      },
      clearHistory: () => set({ sessions: [], active: null }),
    }),
    {
      name: 'andriodcheck-charging',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: s => ({ monitoring: s.monitoring, sessions: s.sessions, active: s.monitoring ? s.active : null }),
      merge: (persisted, current) => {
        const p = (persisted && typeof persisted === 'object' ? persisted : {}) as Record<string, unknown>;
        const monitoring = p.monitoring === true;
        const saved = monitoring ? sanitizeSession(p.active, true) : null;
        return {
          ...current,
          monitoring,
          sessions: sanitizeSessions(p.sessions),
          // only a session that was really still running can be restored as the active one
          active: saved && saved.endedAt === null ? saved : null,
        };
      },
    },
  ),
);
