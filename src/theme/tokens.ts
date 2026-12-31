import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

/** Design tokens shared by every screen. Colours live in colors.ts (light and dark use the same names). */
/** The one spacing scale: 4 / 8 / 12 / 16 / 20 / 24 / 32 dp. Use these names, never a bare number. */
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, mid: 20, xl: 24, xxl: 32 } as const;

/** Corner radii. `lg` is the standard card, `md` is a control (input, button, inner card), `sm` a small chip or tag. */
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const;

/** Border widths. Containers (cards, inputs, chips) use `thin`; a selected control uses `selected`; list dividers use `divider`. */
export const borderWidth = { thin: 1, selected: 2, divider: StyleSheet.hairlineWidth } as const;

export const typography = {
  display: { fontSize: 32, lineHeight: 40, fontWeight: '700' as const, letterSpacing: -0.5 },
  /** Screen title. */
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700' as const },
  /** Section and card titles, buttons, list-row titles. */
  heading: { fontSize: 16, lineHeight: 22, fontWeight: '600' as const },
  body: { fontSize: 14, lineHeight: 20, fontWeight: '400' as const },
  /** Secondary text, captions, badges. */
  label: { fontSize: 12, lineHeight: 16, fontWeight: '500' as const, letterSpacing: 0.3 },
  /** Numbers in diagnostics: equal-width digits so columns of values line up and are easy to scan. */
  value: { fontSize: 14, lineHeight: 20, fontWeight: '600' as const, fontVariant: ['tabular-nums'] as TextStyle['fontVariant'] },
};

/** Icon sizes, so icons look the same everywhere. */
export const iconSize = { sm: 16, md: 20, lg: 24, xl: 32 } as const;

/** The smallest comfortable touch target (dp). */
export const TOUCH = 48;

/**
 * Card elevation. Colour comes from the palette's `shadow`; pass it in with `elevationStyle(level, t.shadow)` so light and dark
 * themes share one definition. Level 0 is flat (borders only).
 */
export const elevation = {
  0: { elevation: 0, shadowOpacity: 0, shadowRadius: 0, shadowOffset: { width: 0, height: 0 } },
  1: { elevation: 1, shadowOpacity: 0.06, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } },
  2: { elevation: 3, shadowOpacity: 0.1, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  3: { elevation: 6, shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
} as const;

export const elevationStyle = (level: keyof typeof elevation, shadowColor: string): ViewStyle => ({ shadowColor, ...elevation[level] });

/** Standard card box (surface and border colours come from the theme). Every card uses this, so radius, border and padding match everywhere. */
export const cardBox: ViewStyle = { borderRadius: radius.lg, borderWidth: borderWidth.thin, padding: spacing.lg };

/** Standard single-line text input box (48 dp). Add the theme's text, border and surface colours. */
export const inputBox: ViewStyle = { minHeight: TOUCH, borderRadius: radius.md, borderWidth: borderWidth.thin, paddingHorizontal: spacing.md, paddingVertical: spacing.sm };
