import type { WindowClass } from '../theme/responsive';

/**
 * Navigation follows the window: a bottom bar on phones, a navigation rail on the left on wide windows (tablets, landscape,
 * foldables). Same six destinations, same screens and state either way; only the bar's position and label layout change.
 */
/** Six rail items need about 480 dp of height; a landscape phone is wide but only ~360 dp tall, so it keeps the bottom bar. */
export const RAIL_MIN_HEIGHT = 480;

export function tabBarLayout(cls: WindowClass, heightDp: number = Infinity) {
  const rail = (cls === 'expanded' || cls === 'medium') && heightDp >= RAIL_MIN_HEIGHT;
  return {
    tabBarPosition: (rail ? 'left' : 'bottom') as 'left' | 'bottom',
    // A rail shows the icon above its label; a bottom bar keeps the compact style.
    tabBarVariant: (rail ? 'material' : 'uikit') as 'material' | 'uikit',
    tabBarLabelPosition: (rail ? 'below-icon' : undefined) as 'below-icon' | undefined,
  };
}
