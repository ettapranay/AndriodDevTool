import type { CameraDevice, Size } from '../native/cameraInfo';

export function megapixels(s: Size | null): number | null {
  if (!s) return null;
  return Math.round((s.width * s.height) / 1e5) / 10;
}

export function formatSize(s: Size | null): string | null {
  return s ? `${s.width} × ${s.height}` : null;
}

export function facingLabel(f: number): string {
  return f === 0 ? 'Front' : f === 1 ? 'Back' : f === 2 ? 'External' : 'Unknown';
}

export function hardwareLevelLabel(l: number): string | null {
  switch (l) {
    case 2:
      return 'Legacy';
    case 0:
      return 'Limited';
    case 1:
      return 'Full';
    case 3:
      return 'Level 3';
    case 4:
      return 'External';
    default:
      return null;
  }
}

const CAPABILITIES: Record<number, string> = {
  1: 'Manual sensor control',
  2: 'Manual post-processing',
  3: 'RAW capture',
  5: 'Read sensor settings',
  6: 'Burst capture',
  8: 'Depth output',
  9: 'High-speed video',
  11: 'Logical multi-camera',
  12: 'Monochrome',
  16: 'Ultra-high-resolution sensor',
  18: '10-bit dynamic range',
};

/** Human labels for the capabilities worth showing; plumbing-only flags are skipped. */
export function capabilityLabels(caps: number[]): string[] {
  return caps.map(c => CAPABILITIES[c]).filter((x): x is string => !!x);
}

/** Autofocus when the camera lists any mode besides OFF (0). */
export function hasAutofocus(c: Pick<CameraDevice, 'afModes'>): boolean {
  return c.afModes.some(m => m !== 0);
}

export function hasOis(c: Pick<CameraDevice, 'oisModes'>): boolean {
  return c.oisModes.includes(1);
}

/** 35 mm-equivalent focal length from the real focal length and sensor size (36×24 mm diagonal = 43.27 mm). */
export function equivalentFocalLength(focalMm: number, sensor: { width: number; height: number } | null): number | null {
  if (!sensor || !(sensor.width > 0) || !(sensor.height > 0) || !(focalMm > 0)) return null;
  return Math.round((focalMm * 43.27) / Math.hypot(sensor.width, sensor.height));
}

/** Ordered by facing (back first), then id. */
export function sortCameras(cams: CameraDevice[]): CameraDevice[] {
  const rank = (f: number) => (f === 1 ? 0 : f === 0 ? 1 : 2);
  return [...cams].sort((a, b) => rank(a.facing) - rank(b.facing) || Number(a.id) - Number(b.id));
}

export function formatList(values: number[], unit: string, digits = 2): string | null {
  if (!values.length) return null;
  return values.map(v => `${Number(v.toFixed(digits))}${unit}`).join(', ');
}
