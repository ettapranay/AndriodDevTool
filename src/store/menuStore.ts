import { create } from 'zustand';

/** Where the side menu wants a screen to go after the tab switches. Consumed (cleared) by the target screen. */
export type MenuIntent = { kind: 'hardware' | 'test' | 'tool' | 'settings' | 'dashboard'; id: string; nonce: number };

type MenuState = {
  open: boolean;
  intent: MenuIntent | null;
  setOpen: (open: boolean) => void;
  go: (kind: MenuIntent['kind'], id: string) => void;
  clearIntent: () => void;
};

let nonce = 0;

/** UI-only state for the left-side menu. Nothing here is saved. */
export const useMenuStore = create<MenuState>(set => ({
  open: false,
  intent: null,
  setOpen: open => set({ open }),
  go: (kind, id) => set({ intent: { kind, id, nonce: ++nonce } }),
  clearIntent: () => set({ intent: null }),
}));
