import React, { useEffect, useState } from 'react';
import { useMenuStore } from '../store/menuStore';
import { Alert, BackHandler, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { InfoCard } from '../components/InfoCard';
import { MetricRow } from '../components/MetricRow';
import { Screen } from '../components/Screen';
import { Segmented } from '../components/Segmented';
import type { UnitSystem } from '../core/format';
import { RefreshMs, REFRESH_OPTIONS, TemperatureUnit, ThemeMode } from '../core/settings';
import { setChargingMonitoring } from '../hooks/useChargingTracker';
import { useChargingStore } from '../store/chargingStore';
import { useStorageStore } from '../store/storageStore';
import { useNetworkStore } from '../store/networkStore';
import { useGpsStore } from '../store/gpsStore';
import { useBluetoothStore } from '../store/bluetoothStore';
import { useNfcStore } from '../store/nfcStore';
import { useUsbStore } from '../store/usbStore';
import { useSettingsStore } from '../store/settingsStore';
import { useTestStore } from '../store/testStore';
import { useTheme } from '../theme/ThemeProvider';
import { borderWidth, spacing, typography } from '../theme/tokens';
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
  const chargingMonitoring = useChargingStore(x => x.monitoring);
  const chargingCount = useChargingStore(x => x.sessions.length);
  const clearCharging = useChargingStore(x => x.clearHistory);
  const storageCount = useStorageStore(x => x.snapshots.length);
  const clearStorage = useStorageStore(x => x.clearHistory);
  const networkCount = useNetworkStore(x => x.snapshots.length);
  const clearNetwork = useNetworkStore(x => x.clearHistory);
  const gpsCount = useGpsStore(x => x.snapshots.length);
  const clearGps = useGpsStore(x => x.clearHistory);
  const btCount = useBluetoothStore(x => x.snapshots.length);
  const clearBt = useBluetoothStore(x => x.clearHistory);
  const nfcCount = useNfcStore(x => x.snapshots.length);
  const clearNfc = useNfcStore(x => x.clearHistory);
  const usbCount = useUsbStore(x => x.snapshots.length);
  const clearUsb = useUsbStore(x => x.clearHistory);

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
  const confirmClearCharging = () =>
    Alert.alert('Clear charging history?', 'This erases every saved charging session on this phone. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => clearCharging() },
    ]);
  const confirmClearUsb = () =>
    Alert.alert('Clear USB history?', 'This erases every saved USB diagnostic on this phone. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => clearUsb() },
    ]);
  const confirmClearNfc = () =>
    Alert.alert('Clear NFC history?', 'This erases every saved NFC diagnostic on this phone. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => clearNfc() },
    ]);
  const confirmClearBt = () =>
    Alert.alert('Clear Bluetooth history?', 'This erases every saved Bluetooth diagnostic on this phone. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => clearBt() },
    ]);
  const confirmClearGps = () =>
    Alert.alert('Clear GPS history?', 'This erases every saved GPS result on this phone. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => clearGps() },
    ]);
  const confirmClearNetwork = () =>
    Alert.alert('Clear network history?', 'This erases every saved network snapshot on this phone. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => clearNetwork() },
    ]);
  const confirmClearStorage = () =>
    Alert.alert('Clear storage history?', 'This erases every saved storage snapshot on this phone. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => clearStorage() },
    ]);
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

      <InfoCard title="Charging">
        <View style={styles.switchRow}>
          <View style={styles.switchText}>
            <Text style={[typography.heading, { color: t.text }]}>Automatic charging monitoring</Text>
            <Text style={[typography.label, { color: t.textMuted }]}>{chargingMonitoring ? 'On' : 'Off'}</Text>
          </View>
          <Switch
            value={chargingMonitoring}
            onValueChange={setChargingMonitoring}
            accessibilityLabel="Automatic charging monitoring"
            trackColor={{ false: t.surfaceAlt, true: t.primary }}
          />
        </View>
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          Off by default. When on, charging sessions are saved on this phone, but only while the Charging analyzer screen is open and the app is in
          front. It stops as soon as you leave or the app goes to the background, and nothing runs in the background.
        </Text>
        <MetricRow label="Saved sessions" value={`${chargingCount} (newest 100 are kept)`} />
        <View style={{ marginTop: spacing.md }}>
          <Button label="Clear charging history" variant="danger" onPress={confirmClearCharging} disabled={chargingCount === 0} />
        </View>
      </InfoCard>

      <InfoCard title="Storage history">
        <MetricRow label="Saved snapshots" value={`${storageCount} (newest 100 are kept)`} />
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          Snapshots are saved only when you tap Take snapshot in the Storage analyzer, or while its optional automatic recording is on (off every
          time the screen opens, and only while that screen is open and the app is in front). Nothing runs in the background.
        </Text>
        <View style={{ marginTop: spacing.md }}>
          <Button label="Clear storage history" variant="danger" onPress={confirmClearStorage} disabled={storageCount === 0} />
        </View>
      </InfoCard>

      <InfoCard title="Network history">
        <MetricRow label="Saved snapshots" value={`${networkCount} (newest 100 are kept)`} />
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          Snapshots are saved only when you tap Save snapshot in the Network analyzer, or when a test you started finishes. They hold no network name,
          address or browsing. Nothing runs in the background.
        </Text>
        <View style={{ marginTop: spacing.md }}>
          <Button label="Clear network history" variant="danger" onPress={confirmClearNetwork} disabled={networkCount === 0} />
        </View>
      </InfoCard>

      <InfoCard title="GPS history">
        <MetricRow label="Saved results" value={`${gpsCount} (newest 100 are kept)`} />
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          Results are saved only when you tap Save result to history after a GPS session you started. They hold satellite counts, signal strengths,
          accuracy and timing, never your coordinates. Nothing is tracked, and nothing runs in the background.
        </Text>
        <View style={{ marginTop: spacing.md }}>
          <Button label="Clear GPS history" variant="danger" onPress={confirmClearGps} disabled={gpsCount === 0} />
        </View>
      </InfoCard>

      <InfoCard title="Bluetooth history">
        <MetricRow label="Saved results" value={`${btCount} (newest 100 are kept)`} />
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          Results are saved only when you tap Save result to history after running a Bluetooth diagnostic. They hold the adapter state and the capability and check results,
          never device names, addresses or scan results. Nothing is scanned or monitored in the background.
        </Text>
        <View style={{ marginTop: spacing.md }}>
          <Button label="Clear Bluetooth history" variant="danger" onPress={confirmClearBt} disabled={btCount === 0} />
        </View>
      </InfoCard>

      <InfoCard title="NFC history">
        <MetricRow label="Saved results" value={`${nfcCount} (newest 100 are kept)`} />
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          Results are saved only when you tap Save result to history after running an NFC diagnostic. They hold the NFC state and the capability and check results,
          never tag identifiers, technology lists or content. Nothing is scanned or monitored in the background.
        </Text>
        <View style={{ marginTop: spacing.md }}>
          <Button label="Clear NFC history" variant="danger" onPress={confirmClearNfc} disabled={nfcCount === 0} />
        </View>
      </InfoCard>

      <InfoCard title="USB history">
        <MetricRow label="Saved results" value={`${usbCount} (newest 100 are kept)`} />
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          Results are saved only when you tap Save result to history after running a USB diagnostic. They hold capability flags, how many devices were attached,
          the kinds of device and the check results, never vendor or product ids, serial numbers, names or file information. Nothing is monitored in the background.
        </Text>
        <View style={{ marginTop: spacing.md }}>
          <Button label="Clear USB history" variant="danger" onPress={confirmClearUsb} disabled={usbCount === 0} />
        </View>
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
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  switchText: { flex: 1 },
  nav: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderBottomWidth: borderWidth.divider,
  },
});
