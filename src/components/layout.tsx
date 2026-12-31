import React from 'react';
import { ActivityIndicator, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { CONTENT_MAX_WIDTH, useWindowClass } from '../theme/responsive';
import { useTheme } from '../theme/ThemeProvider';
import { borderWidth, cardBox, elevationStyle, spacing, TOUCH, typography } from '../theme/tokens';
import { Button } from './Button';

/** Centres content and stops it from stretching across a wide screen. Full width on phones. */
export function ResponsiveContainer({ children, maxWidth = CONTENT_MAX_WIDTH, style }: { children: React.ReactNode; maxWidth?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.container, { maxWidth }, style]}>{children}</View>;
}

/** Marks one grid child as spanning the whole row. */
export function GridItem({ children }: { children: React.ReactNode; full?: boolean }) {
  return <>{children}</>;
}

type GridProps = { children: React.ReactNode; columns?: number; gap?: number; style?: StyleProp<ViewStyle> };

/**
 * Lays children out in 1, 2 or 3 columns depending on the window (see useWindowClass). Wrap a child in `<GridItem full>` to make it
 * span the row. On phones it is a plain single column.
 */
export function ResponsiveGrid({ children, columns, gap = spacing.md, style }: GridProps) {
  const w = useWindowClass();
  const cols = Math.max(1, columns ?? w.columns);
  const items = React.Children.toArray(children);
  if (cols === 1) return <View style={[{ gap }, style]}>{items}</View>;
  return (
    <View style={[styles.grid, { marginHorizontal: -gap / 2 }, style]}>
      {items.map((child, i) => {
        const full = React.isValidElement<{ full?: boolean }>(child) && child.type === GridItem && child.props.full;
        const cell = { width: full ? '100%' : `${100 / cols}%`, padding: gap / 2 } as const;
        return (
          <View key={(React.isValidElement(child) && child.key != null ? String(child.key) : String(i))} style={cell}>
            {child}
          </View>
        );
      })}
    </View>
  );
}

type CardProps = { children: React.ReactNode; title?: string; tone?: 'default' | 'info' | 'success' | 'warning' | 'danger'; elevated?: boolean; style?: StyleProp<ViewStyle>; accessibilityLabel?: string };

/** The standard card: rounded, subtle border and elevation, optional heading and status tint. */
export function AdaptiveCard({ children, title, tone = 'default', elevated = true, style, accessibilityLabel }: CardProps) {
  const t = useTheme();
  const bg = tone === 'info' ? t.infoContainer : tone === 'success' ? t.successContainer : tone === 'warning' ? t.warningContainer : tone === 'danger' ? t.dangerContainer : t.surface;
  return (
    <View accessibilityLabel={accessibilityLabel} style={[styles.card, elevated ? elevationStyle(1, t.shadow) : null, { backgroundColor: bg, borderColor: t.border }, style]}>
      {title ? <Text accessibilityRole="header" style={[typography.heading, styles.cardTitle, { color: t.primary }]}>{title}</Text> : null}
      {children}
    </View>
  );
}

type HeaderProps = { title: string; subtitle?: string; left?: React.ReactNode; right?: React.ReactNode };

/** Header row: a left control, centred title and subtitle, a right control. Titles wrap instead of being clipped at large font sizes. */
export function ResponsiveHeader({ title, subtitle, left, right }: HeaderProps) {
  const t = useTheme();
  return (
    <View style={[styles.header, { borderBottomColor: t.border, backgroundColor: t.background }]}>
      <View style={styles.headerSide}>{left}</View>
      <View style={styles.headerMid}>
        <Text accessibilityRole="header" numberOfLines={2} style={[typography.title, styles.center, { color: t.text }]}>{title}</Text>
        {subtitle ? <Text numberOfLines={3} style={[typography.label, styles.center, { color: t.textMuted }]}>{subtitle}</Text> : null}
      </View>
      <View style={[styles.headerSide, styles.headerRight]}>{right}</View>
    </View>
  );
}

type SplitProps = {
  primary: React.ReactNode;
  secondary: React.ReactNode;
  /** Which pane a phone shows (a phone has room for only one). */
  compactShows?: 'primary' | 'secondary';
  /** Share of the width taken by the primary pane when both are shown. */
  ratio?: number;
};

/**
 * Two panes side by side on wide windows (list + details, chat + side panel). On a phone only one pane is shown, so nothing is just
 * stretched. Both panes keep their own scrolling and state when the window is resized or rotated.
 */
export function TabletSplitView({ primary, secondary, compactShows = 'primary', ratio = 0.58 }: SplitProps) {
  const w = useWindowClass();
  const t = useTheme();
  if (!w.isWide) return <View style={styles.fill}>{compactShows === 'primary' ? primary : secondary}</View>;
  return (
    <View style={styles.split}>
      <View style={{ flex: ratio }}>{primary}</View>
      <View style={[styles.divider, { backgroundColor: t.border }]} />
      <View style={{ flex: 1 - ratio }}>{secondary}</View>
    </View>
  );
}

type EmptyProps = { title: string; message?: string; action?: { label: string; onPress: () => void } };

export function EmptyState({ title, message, action }: EmptyProps) {
  const t = useTheme();
  return (
    <View style={styles.state} accessible accessibilityLabel={message ? `${title}. ${message}` : title}>
      <View style={[styles.mark, { backgroundColor: t.surfaceAlt }]}>
        <View style={[styles.markDot, { backgroundColor: t.primary }]} />
      </View>
      <Text style={[typography.heading, styles.center, { color: t.text }]}>{title}</Text>
      {message ? <Text style={[typography.body, styles.center, { color: t.textMuted }]}>{message}</Text> : null}
      {action ? <ActionButton label={action.label} onPress={action.onPress} /> : null}
    </View>
  );
}

export function LoadingState({ message = 'Loading…' }: { message?: string }) {
  const t = useTheme();
  return (
    <View style={styles.state} accessibilityRole="progressbar" accessibilityLabel={message} accessibilityLiveRegion="polite">
      <ActivityIndicator color={t.primary} />
      <Text style={[typography.body, styles.center, { color: t.textMuted }]}>{message}</Text>
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const t = useTheme();
  return (
    <View style={styles.state} accessibilityLiveRegion="polite">
      <Text style={[typography.heading, styles.center, { color: t.danger }]}>Something went wrong</Text>
      <Text style={[typography.body, styles.center, { color: t.textMuted }]}>{message}</Text>
      {onRetry ? <ActionButton label="Try again" onPress={onRetry} /> : null}
    </View>
  );
}

/** A comfortable (48 dp) text button; the same component as Button, with Alfred's tone names. */
export function ActionButton({ label, onPress, tone = 'primary', disabled, loading }: { label: string; onPress: () => void; tone?: 'primary' | 'quiet' | 'danger'; disabled?: boolean; loading?: boolean }) {
  return <Button label={label} onPress={onPress} variant={tone === 'quiet' ? 'secondary' : tone} disabled={disabled} loading={loading} />;
}

const styles = StyleSheet.create({
  container: { width: '100%', alignSelf: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  card: { ...cardBox, gap: spacing.sm },
  cardTitle: { marginBottom: spacing.xs },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: borderWidth.divider },
  headerSide: { minWidth: TOUCH, minHeight: TOUCH, justifyContent: 'center' },
  headerRight: { alignItems: 'flex-end' },
  headerMid: { flex: 1, alignItems: 'center' },
  center: { textAlign: 'center' },
  fill: { flex: 1 },
  split: { flex: 1, flexDirection: 'row' },
  divider: { width: borderWidth.divider },
  state: { alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  mark: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  markDot: { width: 20, height: 20, borderRadius: 10 },
});
