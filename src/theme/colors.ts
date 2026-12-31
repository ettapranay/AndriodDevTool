export type Palette = {
  background: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  primary: string;
  onPrimary: string;
  primaryContainer: string;
  accent: string;
  warning: string;
  danger: string;
  success: string;
  /** Informational blue-teal, used for "command executed" and neutral notices. */
  info: string;
  /** Tinted backgrounds for status surfaces (notices, badges, message kinds). */
  infoContainer: string;
  successContainer: string;
  warningContainer: string;
  dangerContainer: string;
  /** Scrim behind dialogs and the side menu. */
  overlay: string;
  /** Colour of card shadows. */
  shadow: string;
  /** Alfred "Sky Blue Wave" voice screen: main wave, secondary wave, highlight, calm background and surface. */
  wave: string;
  waveAlt: string;
  waveHighlight: string;
  waveBg: string;
  waveSurface: string;
  waveMuted: string;
  waveText: string;
  isDark: boolean;
};

// Brand: deep teal + mint accent.
export const lightPalette: Palette = {
  background: '#F6F8FA',
  surface: '#FFFFFF',
  surfaceAlt: '#EAF1F4',
  border: '#D9E2E7',
  text: '#10222A',
  textMuted: '#5A6E78',
  primary: '#00677A',
  onPrimary: '#FFFFFF',
  primaryContainer: '#B4EBF8',
  accent: '#006B58',
  warning: '#7A5900',
  danger: '#B3261E',
  success: '#1B7F4B',
  info: '#0B5CAD',
  infoContainer: '#E3EEFB',
  successContainer: '#DDF3E6',
  warningContainer: '#FBF0D2',
  dangerContainer: '#FBE4E2',
  overlay: 'rgba(8,20,26,0.55)',
  shadow: '#0B2530',
  wave: '#0284C7',
  waveAlt: '#0EA5E9',
  waveHighlight: '#38BDF8',
  waveBg: '#EAF5FC',
  waveSurface: '#FFFFFF',
  waveMuted: '#46667D',
  waveText: '#0B2233',
  isDark: false,
};

export const darkPalette: Palette = {
  background: '#0E1316',
  surface: '#171E22',
  surfaceAlt: '#20292E',
  border: '#2C373D',
  text: '#E6EEF1',
  textMuted: '#9AAEB8',
  primary: '#57D6F0',
  onPrimary: '#002027',
  primaryContainer: '#004E5C',
  accent: '#4FE3C1',
  warning: '#F5BF48',
  danger: '#FFB4AB',
  success: '#6FE3A0',
  info: '#8EC5FF',
  infoContainer: '#16293D',
  successContainer: '#14301F',
  warningContainer: '#35290D',
  dangerContainer: '#3B1A18',
  overlay: 'rgba(0,0,0,0.65)',
  shadow: '#000000',
  wave: '#38BDF8',
  waveAlt: '#0EA5E9',
  waveHighlight: '#7DD3FC',
  waveBg: '#07111F',
  waveSurface: '#0B1B2B',
  waveMuted: '#9CB5C9',
  waveText: '#E8F3FB',
  isDark: true,
};
