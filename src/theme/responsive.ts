import { useMemo } from 'react';
import { PixelRatio, useWindowDimensions } from 'react-native';

/**
 * Window size classes (Material 3 style). They come from the current WINDOW width, never from a device model, so a phone in split
 * screen, a foldable, a rotated tablet and a resized window all just work. They update whenever the window changes.
 *   compact   below 600 dp   phones in portrait
 *   medium    600 - 839 dp   large phones in landscape, foldables, 7-8 inch tablets in portrait
 *   expanded  840 dp and up  tablets, landscape tablets
 */
export type WindowClass = 'compact' | 'medium' | 'expanded';
export const BREAKPOINTS = { medium: 600, expanded: 840 } as const;

export const windowClassOf = (widthDp: number): WindowClass => (widthDp >= BREAKPOINTS.expanded ? 'expanded' : widthDp >= BREAKPOINTS.medium ? 'medium' : 'compact');

/** Widest a column of reading content is allowed to get, so lines stay readable on big screens. */
export const CONTENT_MAX_WIDTH = 880;

export type WindowInfo = {
  width: number;
  height: number;
  cls: WindowClass;
  isLandscape: boolean;
  /** True from the medium class up: use the extra room instead of stretching a phone layout. */
  isWide: boolean;
  /** Number of grid columns for card grids. */
  columns: number;
  /** The user's font scale (1 = default). Layouts must still work at 2. */
  fontScale: number;
  /** Large text: single-column layouts are preferred. */
  largeText: boolean;
  /** Side margin for screens at this width (see screenMargin). */
  margin: number;
};

export function describeWindow(width: number, height: number, fontScale: number): WindowInfo {
  const cls = windowClassOf(width);
  const largeText = fontScale >= 1.5;
  // Big text takes room: use one column fewer than the width would allow.
  const base = cls === 'expanded' ? 3 : cls === 'medium' ? 2 : 1;
  const columns = largeText && base > 1 ? base - 1 : base;
  return { width, height, cls, isLandscape: width > height, isWide: cls !== 'compact', columns, fontScale, largeText, margin: screenMargin(width) };
}

/** The current window class and size. One shared subscription: React Native updates this when the window changes. */
export function useWindowClass(): WindowInfo {
  const { width, height, fontScale } = useWindowDimensions();
  const scale = fontScale || PixelRatio.getFontScale();
  return useMemo(() => describeWindow(width, height, scale), [width, height, scale]);
}

/** Side margin of a screen: 16 on a compact phone, 20 on a larger phone, 24 on a medium window, 32 on an expanded one. Applied once, by Screen. */
export const screenMargin = (widthDp: number): number => (widthDp >= BREAKPOINTS.expanded ? 32 : widthDp >= BREAKPOINTS.medium ? 24 : widthDp >= 400 ? 20 : 16);

/** The screen's side margin as a style, for scrolling panels that are not wrapped in Screen (Alfred's panels). */
export function useScreenMargin(): { paddingHorizontal: number } {
  const { width } = useWindowDimensions();
  return useMemo(() => ({ paddingHorizontal: screenMargin(width) }), [width]);
}
