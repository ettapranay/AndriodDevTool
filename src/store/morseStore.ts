import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { clampWpm } from '../core/morse';
import {
  DEFAULT_PREFS,
  HISTORY_LIMIT,
  LearnRecord,
  LearnSettings,
  MAX_TONE_HZ,
  MIN_TONE_HZ,
  MorsePrefs,
  sanitizePrefs,
} from '../core/morseLearn';
import { appStorage } from '../native/appStorage';

type MorseState = MorsePrefs & {
  setWpm: (wpm: number) => void;
  setToneHz: (hz: number) => void;
  setOutputs: (o: Partial<Pick<MorsePrefs, 'sound' | 'vibrate' | 'flash'>>) => void;
  setLearn: (l: Partial<LearnSettings>) => void;
  addRecord: (r: LearnRecord) => void;
  clearHistory: () => void;
};

/** Morse settings, last learn settings and learn history, saved on this phone only. Loaded data is validated field by field. */
export const useMorseStore = create<MorseState>()(
  persist(
    set => ({
      ...DEFAULT_PREFS,
      setWpm: wpm => set({ wpm: clampWpm(wpm) }),
      setToneHz: hz => set({ toneHz: Math.min(MAX_TONE_HZ, Math.max(MIN_TONE_HZ, Math.round(hz))) }),
      setOutputs: o => set(o),
      setLearn: l => set(s => ({ learn: { ...s.learn, ...l } })),
      addRecord: r => set(s => ({ history: [r, ...s.history].slice(0, HISTORY_LIMIT) })),
      clearHistory: () => set({ history: [] }),
    }),
    {
      name: 'andriodcheck-morse',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: s => ({ wpm: s.wpm, toneHz: s.toneHz, sound: s.sound, vibrate: s.vibrate, flash: s.flash, learn: s.learn, history: s.history }),
      merge: (persisted, current) => ({ ...current, ...sanitizePrefs(persisted) }),
    },
  ),
);
