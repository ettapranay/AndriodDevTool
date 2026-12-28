import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { sanitizeResults, TestId, TestResult } from '../core/hwtests';
import { appStorage } from '../native/appStorage';

type TestState = {
  results: Partial<Record<TestId, TestResult>>;
  setResult: (id: TestId, outcome: TestResult['outcome'], detail?: string) => void;
  reset: () => void;
};

/** The latest result of each hardware test, saved on this phone so it survives restarts. */
export const useTestStore = create<TestState>()(
  persist(
    set => ({
      results: {},
      setResult: (id, outcome, detail) =>
        set(s => ({ results: { ...s.results, [id]: { outcome, detail, at: Date.now() } } })),
      reset: () => set({ results: {} }),
    }),
    {
      name: 'andriodcheck-tests',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: s => ({ results: s.results }),
      merge: (persisted, current) => ({
        ...current,
        results: sanitizeResults((persisted as { results?: unknown } | undefined)?.results),
      }),
    },
  ),
);
