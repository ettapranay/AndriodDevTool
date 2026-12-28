import React from 'react';
import Svg, { Rect } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';

/** Four-bar signal icon; `bars` is 0-4. */
export function SignalBars({ bars, size = 56 }: { bars: number; size?: number }) {
  const t = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40" accessibilityLabel={`Signal ${bars} of 4 bars`}>
      {[0, 1, 2, 3].map(i => (
        <Rect
          key={i}
          x={4 + i * 9}
          y={32 - (i + 1) * 7}
          width={6}
          height={(i + 1) * 7}
          rx={2}
          fill={i < bars ? t.primary : t.surfaceAlt}
        />
      ))}
    </Svg>
  );
}
