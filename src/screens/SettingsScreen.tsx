import React, { useEffect, useState } from 'react';
import { useMenuStore } from '../store/menuStore';
import { Alert, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { InfoCard } from '../components/InfoCard';
import { MetricRow } from '../components/MetricRow';
import { Screen } from '../components/Screen';
import { Segmented } from '../components/Segmented';
import type { UnitSystem } from '../core/format';
import { RefreshMs, REFRESH_OPTIONS, TemperatureUnit, ThemeMode } from '../core/settings';
import { useSettingsStore } from '../store/settingsStore';
import { useTestStore } from '../store/testStore';
import { useTheme } from '../theme/ThemeProvider';
import { spacing, typography } from '../theme/tokens';
import { AboutScreen } from './settings/AboutScreen';
import { PrivacyScreen } from './settings/PrivacyScreen';

const THEMES: { key: ThemeMode; label: string }[] = [
  { key: 'system', label: 'System' },
  { key: 'light', label: 'Light' },
  { key: 'dark', label: 'Dark' },
];
const UNITS: { key: UnitSystem; label: string }[] = [
  { key: 'decimal', label: 'Decimal (GB)' },
  { key: 'binary', label: 'Binary (GiB)' },
];
const TEMPS: { key: TemperatureUnit; label: string }[] = [
  { key: 'celsius', label: 'Celsius (°C)' },
  { key: 'fahrenheit', label: 'Fahrenheit (°F)' },
];
const REFRESH = REFRESH_OPTIONS.map(o => ({ key: o.ms as RefreshMs, label: o.label }));

type View_ = 'main' | 'about' | 'privacy';

export function SettingsScreen() {
  const t = useTheme();
  const [view, setView] = useState<View_>('main');
  const intent = useMenuStore(m => m.intent);
  const clearIntent = useMenuStore(m => m.clearIntent);
  useEffect(() => {
    if (intent?.kind === 'settings') {
      if (intent.id === 'about' || intent.id === 'privacy') setView(intent.id);
      else setView('main');
      clearIntent();
    }
  }, [intent, clearIntent]);
  const s = useSettingsStore();
  const resetTests = useTestStore(x => x.reset);

  // Android Back returns from About / Privacy to the settings list.
  useEffect(() => {
    if (view === 'main') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setView('main');
      return true;
    });
    return () => sub.remove();
  }, [view]);

  if (view === 'about') return <AboutScreen onBack={() => setView('main')} />;
  if (view === 'privacy') return <PrivacyScreen onBack={() => setView('main')} />;

  const note = REFRESH_OPTIONS.find(o => o.ms === s.refreshMs)?.note;
  const confirmReset = () =>
    Alert.alert('Reset settings and results?', 'This restores every setting to its default and erases all saved hardware test results.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset',
        style: 'destructive',
        onPress: () => {
          s.resetSettings();
          resetTests();
        },
      },
    ]);

  return (
    <Screen title="Settings">
      <InfoCard title="Theme">
        <Segmented options={THEMES} selected={s.themeMode} onSelect={s.setThemeMode} />
      </InfoCard>

      <InfoCard title="Refresh interval">
        <Segmented options={REFRESH} selected={s.refreshMs} onSelect={s.setRefreshMs} />
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          {note}. Applies to the live screens (Dashboard, CPU, Battery, Memory, Network). Nothing
          refreshes while a screen is hidden or the app is in the background.
        </Text>
      </InfoCard>

      <InfoCard title="Temperature unit">
        <Segmented options={TEMPS} selected={s.temperatureUnit} onSelect={s.setTemperatureUnit} />
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          Applies to the battery temperature. Sensor readings keep the unit the sensor reports.
        </Text>
      </InfoCard>

      <InfoCard title="Size units">
        <Segmented options={UNITS} selected={s.unitSystem} onSelect={s.setUnitSystem} />
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          Decimal matches Android Settings and phone spec sheets. Binary (GiB) gives smaller numbers.
        </Text>
      </InfoCard>

      <InfoCard title="Battery design capacity">
        <MetricRow label="Saved value" value={s.designCapacityMah != null ? `${s.designCapacityMah} mAh` : 'Not set'} />
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          Android does not report a battery's original capacity, so you enter it on the Battery tab
          (it is on the phone's spec sheet). It is only used to turn the estimated capacity into a percentage.
        </Text>
        {s.designCapacityMah != null ? (
          <View style={{ marginTop: spacing.md }}>
            <Button label="Clear saved value" variant="secondary" onPress={() => s.setDesignCapacityMah(null)} />
          </View>
        ) : null}
      </InfoCard>

      <InfoCard title="About and privacy">
        <NavRow label="About this app (a simple guide)" onPress={() => setView('about')} />
        <NavRow label="Privacy policy" onPress={() => setView('privacy')} />
      </InfoCard>

      <InfoCard title="Saved data">
        <Text style={[typography.body, { color: t.text }]}>
          Settings and the latest hardware test results are saved on this phone only.
        </Text>
        <View style={{ marginTop: spacing.md }}>
          <Button label="Reset settings and results" variant="danger" onPress={confirmReset} />
        </View>
      </InfoCard>
    </Screen>
  );
}

function NavRow({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.nav, { borderColor: t.border, opacity: pressed ? 0.7 : 1 }]}>
      <Text style={[typography.heading, { color: t.text }]}>{label}</Text>
      <Text style={[typography.heading, { color: t.primary }]}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  note: { marginTop: spacing.sm },
  nav: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
