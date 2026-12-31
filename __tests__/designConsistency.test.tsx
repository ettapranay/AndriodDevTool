import React from 'react';

jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  getAppInfo: () => null,
}));

import { StyleSheet } from 'react-native';
import { Button } from '../src/components/Button';
import { inputStyle } from '../src/components/FormField';
import { Segmented } from '../src/components/Segmented';
import { darkPalette, lightPalette } from '../src/theme/colors';
import { screenMargin, describeWindow } from '../src/theme/responsive';
import { borderWidth, cardBox, inputBox, radius, spacing, TOUCH, typography } from '../src/theme/tokens';
import { renderScreen, textOf } from '../testUtils/helpers';

type StyleFn = (s: { pressed: boolean }) => object;
const flat = (n: { props: { style?: unknown } }): Record<string, unknown> => {
  const st = typeof n.props.style === 'function' ? (n.props.style as StyleFn)({ pressed: false }) : n.props.style;
  return StyleSheet.flatten(st as object) as Record<string, unknown>;
};

describe('design tokens', () => {
  test('one spacing scale: 4 8 12 16 20 24 32', () => {
    expect(Object.values(spacing)).toEqual([4, 8, 12, 16, 20, 24, 32]);
  });
  test('cards 16, controls 12, small 8', () => {
    expect(radius).toMatchObject({ lg: 16, md: 12, sm: 8 });
    expect(cardBox).toMatchObject({ borderRadius: 16, borderWidth: 1, padding: 16 });
    expect(inputBox).toMatchObject({ minHeight: TOUCH, borderRadius: 12, borderWidth: 1 });
    expect(borderWidth).toMatchObject({ thin: 1, selected: 2 });
  });
  test('every text role has a line height, numbers use tabular digits', () => {
    for (const k of Object.keys(typography) as (keyof typeof typography)[]) expect(typography[k].lineHeight).toBeGreaterThan(typography[k].fontSize);
    expect(typography.value.fontVariant).toContain('tabular-nums');
  });
  test('light and dark palettes define the same names, and borders differ from surfaces', () => {
    expect(Object.keys(darkPalette).sort()).toEqual(Object.keys(lightPalette).sort());
    for (const p of [lightPalette, darkPalette]) expect(p.border).not.toBe(p.surface);
  });
  test('input style follows the theme and flags errors', () => {
    expect(inputStyle(lightPalette).borderColor).toBe(lightPalette.border);
    expect(inputStyle(darkPalette).backgroundColor).toBe(darkPalette.surfaceAlt);
    expect(inputStyle(lightPalette, true).borderColor).toBe(lightPalette.danger);
  });
});

describe('screen margins', () => {
  test.each([[320, 16], [360, 16], [399, 16], [411, 20], [599, 20], [600, 24], [839, 24], [840, 32], [1280, 32]])('%i dp -> %i dp', (w, m) => {
    expect(screenMargin(w)).toBe(m);
    expect(describeWindow(w, 800, 1).margin).toBe(m);
  });
});

describe('shared controls', () => {
  test('Button is 48 dp in every variant and keeps its size while loading', async () => {
    for (const v of ['primary', 'secondary', 'outlined', 'danger'] as const) {
      const tree = await renderScreen(<Button label="Go" variant={v} onPress={() => {}} />);
      const b = tree.root.findAll(n => n.props.accessibilityRole === 'button' && n.props.style)[0];
      expect(flat(b).minHeight).toBe(TOUCH);
    }
    const loading = await renderScreen(<Button label="Save" loading onPress={() => {}} />);
    const b = loading.root.findAll(n => n.props.accessibilityRole === 'button' && n.props.style)[0];
    expect(b.props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    expect(textOf(loading)).toContain('Save'); // label stays in the tree, so the width does not change
  });
  test('Segmented options are 48 dp touch targets', async () => {
    const tree = await renderScreen(<Segmented options={[{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }]} selected="a" onSelect={() => {}} />);
    const items = tree.root.findAll(n => typeof n.type === 'string' && n.props.accessibilityRole === 'button' && n.props.style);
    expect(items.length).toBe(2);
    for (const i of items) expect(flat(i).minHeight).toBe(TOUCH);
  });
});
