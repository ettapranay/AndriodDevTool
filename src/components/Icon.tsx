import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconName = 'dashboard' | 'hardware' | 'sensors' | 'tests' | 'tools' | 'settings' | 'alfred';

type Props = { name: IconName; size?: number; color: string };

/** Original line icons drawn with react-native-svg (no icon font to link or ship). */
export function Icon({ name, size = 24, color }: Props) {
  const p = {
    stroke: color,
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'dashboard' && (
        <>
          <Rect x="3.5" y="3.5" width="7" height="7" rx="1.5" {...p} />
          <Rect x="13.5" y="3.5" width="7" height="4.5" rx="1.5" {...p} />
          <Rect x="13.5" y="11" width="7" height="9.5" rx="1.5" {...p} />
          <Rect x="3.5" y="13.5" width="7" height="7" rx="1.5" {...p} />
        </>
      )}
      {name === 'hardware' && (
        <>
          <Rect x="6.5" y="6.5" width="11" height="11" rx="2" {...p} />
          <Rect x="9.5" y="9.5" width="5" height="5" rx="0.8" {...p} />
          <Path d="M10 3.5v3M14 3.5v3M10 17.5v3M14 17.5v3M3.5 10h3M3.5 14h3M17.5 10h3M17.5 14h3" {...p} />
        </>
      )}
      {name === 'sensors' && <Path d="M2.5 12h4l2.5-7 4 14 3-9 1.5 2h4" {...p} />}
      {name === 'tests' && (
        <>
          <Circle cx="12" cy="12" r="8.5" {...p} />
          <Path d="M8 12.5l3 3 5-6" {...p} />
        </>
      )}
      {name === 'tools' && (
        <>
          <Rect x="3" y="8" width="18" height="8" rx="1.5" {...p} />
          <Path d="M7 8v3M11 8v4M15 8v3M19 8v4" {...p} />
        </>
      )}
      {name === 'alfred' && (
        <>
          <Path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 16h-7.5L7 19.5V16H5a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 5 5z" {...p} />
          <Path d="M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01" {...p} strokeWidth={2.6} />
        </>
      )}
      {name === 'settings' && (
        <>
          <Path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" {...p} />
          <Circle cx="15" cy="7" r="2" {...p} />
          <Circle cx="9" cy="12" r="2" {...p} />
          <Circle cx="17" cy="17" r="2" {...p} />
        </>
      )}
    </Svg>
  );
}
