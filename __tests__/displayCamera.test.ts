import { aspectRatio, brightnessPercent, diagonalInches, dpSize, formatHz, formatTimeout, hdrTypeLabel, refreshRates } from '../src/core/display';
import { capabilityLabels, equivalentFocalLength, facingLabel, formatList, hardwareLevelLabel, hasAutofocus, hasOis, megapixels, sortCameras } from '../src/core/camera';

describe('display helpers', () => {
  it('computes aspect ratio and dp size', () => {
    expect(aspectRatio(720, 1640)).toBe('41:18 (2.28:1)');
    expect(aspectRatio(1080, 1920)).toBe('16:9 (1.78:1)');
    expect(dpSize(720, 2)).toBe(360);
  });
  it('estimates diagonal only from sane DPI', () => {
    expect(diagonalInches(1080, 1920, 440, 440)).toBe(5);
    expect(diagonalInches(720, 1640, 0, 0)).toBeNull();
    expect(diagonalInches(720, 1640, 1, 1)).toBeNull();
  });
  it('lists unique refresh rates per resolution', () => {
    const modes = [
      { id: 1, width: 720, height: 1640, refreshRate: 60.000004 },
      { id: 2, width: 720, height: 1640, refreshRate: 90 },
      { id: 3, width: 1080, height: 2400, refreshRate: 120 },
    ];
    expect(refreshRates(modes)).toEqual([60, 90, 120]);
    expect(refreshRates(modes, 720, 1640)).toEqual([60, 90]);
    expect(formatHz(60)).toBe('60 Hz');
    expect(formatHz(59.9)).toBe('59.9 Hz');
  });
  it('formats HDR, brightness and timeout', () => {
    expect(hdrTypeLabel(2)).toBe('HDR10');
    expect(hdrTypeLabel(9)).toBe('Type 9');
    expect(brightnessPercent(255)).toBe(100);
    expect(brightnessPercent(128)).toBe(50);
    expect(brightnessPercent(null)).toBeNull();
    expect(brightnessPercent(497)).toBeNull();
    expect(formatTimeout(30000)).toBe('30 seconds');
    expect(formatTimeout(60000)).toBe('1 minute');
    expect(formatTimeout(150000)).toBe('2.5 minutes');
    expect(formatTimeout(0)).toBeNull();
  });
});

describe('camera helpers', () => {
  it('computes megapixels from the sensor array', () => {
    expect(megapixels({ width: 4000, height: 3000 })).toBe(12);
    expect(megapixels({ width: 3264, height: 2448 })).toBe(8);
    expect(megapixels(null)).toBeNull();
  });
  it('labels facing and level', () => {
    expect(facingLabel(1)).toBe('Back');
    expect(facingLabel(0)).toBe('Front');
    expect(hardwareLevelLabel(0)).toBe('Limited');
    expect(hardwareLevelLabel(-1)).toBeNull();
  });
  it('derives autofocus, OIS and capabilities', () => {
    expect(hasAutofocus({ afModes: [0] })).toBe(false);
    expect(hasAutofocus({ afModes: [0, 1, 4] })).toBe(true);
    expect(hasOis({ oisModes: [0, 1] })).toBe(true);
    expect(hasOis({ oisModes: [] })).toBe(false);
    expect(capabilityLabels([0, 1, 3, 4, 6])).toEqual(['Manual sensor control', 'RAW capture', 'Burst capture']);
  });
  it('computes 35mm equivalent focal length (full frame = same value)', () => {
    expect(equivalentFocalLength(50, { width: 36, height: 24 })).toBe(50);
    expect(equivalentFocalLength(4.2, { width: 6.4, height: 4.8 })).toBe(23);
    expect(equivalentFocalLength(4.2, null)).toBeNull();
  });
  it('sorts back cameras first and formats lists', () => {
    const mk = (id: string, facing: number) => ({ id, facing }) as any;
    expect(sortCameras([mk('1', 0), mk('0', 1)]).map(c => c.id)).toEqual(['0', '1']);
    expect(formatList([1.8, 2.4], '', 1)).toBe('1.8, 2.4');
    expect(formatList([], 'mm')).toBeNull();
  });
});
