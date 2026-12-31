import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { InfoCard } from '../components/InfoCard';
import { Screen } from '../components/Screen';
import { groupSensors, isStreamable, missingKeySensors, sensorTitle } from '../core/sensors';
import { useSensorList } from '../hooks/useSensorList';
import type { SensorsStackParamList } from '../navigation/SensorsStack';
import { useTheme } from '../theme/ThemeProvider';
import { borderWidth, radius, spacing, typography } from '../theme/tokens';

type Props = NativeStackScreenProps<SensorsStackParamList, 'SensorList'>;

export function SensorsScreen({ navigation }: Props) {
  const t = useTheme();
  const { sensors, error } = useSensorList();

  if (error) {
    return (
      <Screen title="Sensors">
        <InfoCard title="Could not read sensors">
          <Text style={[typography.body, { color: t.danger }]}>{error}</Text>
        </InfoCard>
      </Screen>
    );
  }

  const groups = sensors ? groupSensors(sensors) : [];
  const missing = sensors ? missingKeySensors(sensors) : [];

  return (
    <Screen
      title="Sensors"
      subtitle={sensors ? `${sensors.length} sensors found on this device` : 'Detecting sensors...'}>
      {groups.map(group => (
        <View key={group.category} style={styles.group}>
          <Text style={[typography.label, styles.groupTitle, { color: t.textMuted }]}>
            {group.title.toUpperCase()}
          </Text>
          {group.sensors.map(s => (
            <Pressable
              key={s.id}
              accessibilityRole="button"
              accessibilityLabel={`${sensorTitle(s)}, ${s.vendor} ${s.name}`}
              onPress={() => navigation.navigate('SensorDetail', { sensorId: s.id })}
              style={({ pressed }) => [
                styles.row,
                { backgroundColor: t.surface, borderColor: t.border, opacity: pressed ? 0.7 : 1 },
              ]}>
              <View style={styles.rowText}>
                <Text style={[typography.heading, { color: t.primary }]}>{sensorTitle(s)}</Text>
                <Text style={[typography.body, { color: t.textMuted }]} numberOfLines={1}>
                  {s.vendor} · {s.name}
                </Text>
                <View style={styles.tags}>
                  {s.isWakeUp ? <Tag label="Wake-up" /> : null}
                  {!isStreamable(s) ? <Tag label="One-shot" /> : null}
                </View>
              </View>
              <Text style={[typography.title, { color: t.textMuted }]}>›</Text>
            </Pressable>
          ))}
        </View>
      ))}

      {sensors && missing.length > 0 ? (
        <InfoCard title="Not present on this device">
          <Text style={[typography.body, { color: t.textMuted }]}>
            This phone's hardware does not have: {missing.join(', ')}.
          </Text>
        </InfoCard>
      ) : null}
    </Screen>
  );
}

function Tag({ label }: { label: string }) {
  const t = useTheme();
  return (
    <View style={[styles.tag, { backgroundColor: t.surfaceAlt }]}>
      <Text style={[typography.label, { color: t.text }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm },
  groupTitle: { marginTop: spacing.sm, marginLeft: spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.lg,
    borderWidth: borderWidth.thin,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  rowText: { flex: 1, gap: 2 },
  tags: { flexDirection: 'row', gap: spacing.xs, marginTop: 2 },
  tag: { borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 2 },
});
