import NativeDisplayInfo from './NativeDisplayInfo';

export type DisplayMode = { id: number; width: number; height: number; refreshRate: number };

/** Raw reading from the Kotlin DisplayInfoModule. */
export type DisplayInfo = {
  name: string | null;
  widthPx: number;
  heightPx: number;
  densityDpi: number;
  density: number;
  xdpi: number;
  ydpi: number;
  fontScale: number;
  rotation: number;
  refreshRate: number;
  modes: DisplayMode[];
  activeModeId: number;
  wideColorGamut: boolean;
  /** android.view.Display.HdrCapabilities.HDR_TYPE_* values. */
  hdrTypes: number[];
  hdrMaxLuminance: number | null;
  /** 0-255 system brightness slider, null if unreadable. */
  brightness: number | null;
  autoBrightness: boolean | null;
  screenTimeoutMs: number | null;
};

export const getDisplayInfo = () => NativeDisplayInfo.getDisplayInfo() as Promise<DisplayInfo>;
