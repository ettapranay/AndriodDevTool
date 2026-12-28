import NativeCameraInfo from './NativeCameraInfo';

export type Size = { width: number; height: number };

export type CameraDevice = {
  id: string;
  /** 0 front, 1 back, 2 external, -1 unknown. */
  facing: number;
  sensorOrientation: number;
  /** INFO_SUPPORTED_HARDWARE_LEVEL_*: 0 limited, 1 full, 2 legacy, 3 level 3, 4 external, -1 unknown. */
  hardwareLevel: number;
  pixelArray: Size | null;
  sensorSizeMm: { width: number; height: number } | null;
  focalLengths: number[];
  apertures: number[];
  oisModes: number[];
  afModes: number[];
  capabilities: number[];
  flash: boolean;
  maxDigitalZoom: number | null;
  minFocusDiopters: number | null;
  maxJpeg: Size | null;
  maxVideo: Size | null;
  physicalIds: string[];
};

export const getCameras = () =>
  NativeCameraInfo.getCameras().then(r => (r as { cameras: CameraDevice[] }).cameras);
