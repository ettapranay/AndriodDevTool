/**
 * How Alfred can be opened, and what Android does NOT allow. Pure data and parsing; nothing here touches the phone.
 *
 * The physical power button cannot be used by an ordinary app: Android reserves a long-press for the system (power menu or the
 * default assistant chosen by the user in Settings). An app can receive that gesture only by BECOMING the phone's default digital
 * assistant (a VoiceInteractionService role), which this app deliberately does not do. Alfred also uses no root, no Accessibility
 * Service, no Device Owner and no hidden background service, and it does not change the power-button setting.
 */
export const ALFRED_LINK = 'androidcheck://alfred';

export type Activation = { id: string; name: string; supported: boolean; how: string };

export const ACTIVATION_OPTIONS: Activation[] = [
  { id: 'tile', name: 'Quick Settings tile', supported: true, how: 'Swipe down twice, tap the pencil (Edit) and drag the "Alfred" tile in. Tapping it opens Alfred. The microphone does not start by itself.' },
  { id: 'shortcut', name: 'App icon shortcut', supported: true, how: 'Touch and hold the AndriodCheck icon on the home screen, then tap "Talk to Alfred". You can drag that shortcut onto the home screen.' },
  { id: 'inapp', name: 'In-app button', supported: true, how: 'Dashboard > "Open Alfred", or the side menu > Alfred, then the Voice tab.' },
  { id: 'lock', name: 'Lock-screen shortcut', supported: false, how: 'Android gives ordinary apps no lock-screen shortcut. If your phone allows Quick Settings on the lock screen, the tile can be used there; Android asks you to unlock first.' },
  { id: 'power', name: 'Physical power button', supported: false, how: 'Not supported. Android reserves the power button for the system. Alfred does not intercept it, and does not change your phone\'s power-button setting.' },
];

/** Reads a link. Only `androidcheck://alfred` (optionally with a `/voice` path) is accepted; anything else is ignored. */
export function parseAlfredLink(url: string | null | undefined): { section: 'voice' } | null {
  if (!url || typeof url !== 'string') return null;
  const m = /^androidcheck:\/\/alfred(?:\/(voice))?\/?(?:[?#].*)?$/i.exec(url.trim());
  return m ? { section: 'voice' } : null;
}
