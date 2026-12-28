import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import { Screen } from '../../components/Screen';
import { GUIDE, GuideSection } from '../../core/guide';
import { fromNullable } from '../../core/readable';
import { getAppInfo } from '../../native/appStorage';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, spacing, typography } from '../../theme/tokens';

const LIBRARIES = [
  'React Native (MIT)',
  'React Navigation (MIT)',
  'react-native-screens (MIT)',
  'react-native-safe-area-context (MIT)',
  'react-native-svg (MIT)',
  'Zustand (MIT)',
];

function GuideCard({ section, open, onToggle }: { section: GuideSection; open: boolean; onToggle: () => void }) {
  const t = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${section.title}. ${open ? 'Collapse' : 'Expand'}`}
        onPress={onToggle}
        style={styles.head}>
        <Text style={[typography.heading, styles.headText, { color: t.primary }]}>{section.title}</Text>
        <Text style={[typography.title, { color: t.primary }]}>{open ? '−' : '+'}</Text>
      </Pressable>
      {open ? (
        <View style={styles.body}>
          <Text style={[typography.body, styles.intro, { color: t.text }]}>{section.intro}</Text>
          {section.items.map(item => (
            <View key={item.term} style={[styles.item, { borderColor: t.border }]}>
              <Text style={[typography.body, styles.term, { color: t.text }]}>{item.term}</Text>
              <Text style={[typography.body, { color: t.textMuted }]}>{item.text}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function AboutScreen({ onBack }: { onBack: () => void }) {
  const t = useTheme();
  const app = getAppInfo();
  const rn = Platform.constants.reactNativeVersion;
  const [open, setOpen] = useState<Set<string>>(new Set(['what']));
  const toggle = (id: string) =>
    setOpen(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allOpen = open.size === GUIDE.length;

  return (
    <Screen title="About AndriodCheck" subtitle="A simple guide to everything in this app" onBack={onBack}>
      <Pressable
        accessibilityRole="button"
        onPress={() => setOpen(allOpen ? new Set() : new Set(GUIDE.map(g => g.id)))}
        style={[styles.toggleAll, { backgroundColor: t.surfaceAlt }]}>
        <Text style={[typography.heading, { color: t.primary }]}>{allOpen ? 'Collapse all' : 'Open all sections'}</Text>
      </Pressable>

      {GUIDE.map(s => (
        <GuideCard key={s.id} section={s} open={open.has(s.id)} onToggle={() => toggle(s.id)} />
      ))}

      <InfoCard title="Technical details">
        <MetricRow label="Version" value={fromNullable(app?.versionName)} />
        <MetricRow label="Build number" value={fromNullable(app ? String(app.versionCode) : null)} />
        <MetricRow label="Build type" value={fromNullable(app ? (app.debuggable ? 'Debug' : 'Release') : null)} />
        <MetricRow label="Package" value={fromNullable(app?.packageName)} />
        <MetricRow label="Target / minimum Android" value={fromNullable(app ? `API ${app.targetSdk} / API ${app.minSdk}` : null)} />
        <MetricRow label="React Native" value={`${rn.major}.${rn.minor}.${rn.patch}`} />
      </InfoCard>
      <InfoCard title="Independence">
        <Text style={[typography.body, { color: t.text }]}>
          This is an independent app. It is not affiliated with, endorsed by or based on the code or
          branding of any other device-information app.
        </Text>
      </InfoCard>
      <InfoCard title="Open-source libraries">
        {LIBRARIES.map(l => (
          <Text key={l} style={[typography.body, styles.lib, { color: t.text }]}>
            {l}
          </Text>
        ))}
      </InfoCard>
    </Screen>
  );
}

const styles = StyleSheet.create({
  toggleAll: { alignSelf: 'flex-start', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2, borderRadius: radius.pill },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg, gap: spacing.md },
  headText: { flex: 1 },
  body: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.sm },
  intro: { marginBottom: spacing.xs },
  item: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.sm, gap: 2 },
  term: { fontWeight: '700' },
  lib: { paddingVertical: 2 },
});
