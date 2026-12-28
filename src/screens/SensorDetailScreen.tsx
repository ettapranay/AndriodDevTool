import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { InfoCard } from '../components/InfoCard';
import { LiveChart } from '../components/LiveChart';
import { MetricRow } from '../components/MetricRow';
import { Screen } from '../components/Screen';
import {
  accuracyLabel,
  axisLabel,
  chartAxisCount,
  formatSensorValue,
  maxRateHz,
  reportingModeLabel,
  sensorHint,
  sensorTitle,
  sensorUnit,
} from '../core/sensors';
import { formatSpec } from '../core/format';
import { fromNullable } from '../core/readable';
import { useSensorList } from '../hooks/useSensorList';
import { useSensorStream } from '../hooks/useSensorStream';
import type { SensorsStackParamList } from '../navigation/SensorsStack';
import { useTheme } from '../theme/ThemeProvider';
import { radius, spacing, typography } from '../theme/tokens';

type Props = NativeStackScreenProps<SensorsStackParamList, 'SensorDetail'>;

export function SensorDetailScreen({ route, navigation }: Props) {
  const t = useTheme();
  const { sensorId } = route.params;
  const focused = useIsFocused(); // the listener is registered only while this screen is visible
  const { sensors } = useSensorList();
  const sensor = sensors?.find(s => s.id === sensorId) ?? null;
  const stream = useSensorStream(sensorId, focused && sensor != null);

  const goBack = () => navigation.goBack();

  if (!sensor) {
    return (
      <Screen title="Sensor" onBack={goBack}>
        <Text style={[typography.body, { color: t.textMuted }]}>Loading...</Text>
      </Screen>
    );
  }

  const unit = sensorUnit(sensor.type);
  const hint = sensorHint(sensor.type);
  const values = stream.latest?.values ?? [];
  const axes = stream.latest ? chartAxisCount(sensor.type, values.length) : 1;
  const colors = [t.primary, t.accent, t.warning];

  // One y-axis shared by the plotted lines, padded so flat lines are visible.
  const plotted = stream.history.slice(0, axes).flat();
  const domain: [number, number] = plotted.length
    ? (() => {
        const lo = Math.min(...plotted);
        const hi = Math.max(...plotted);
        const pad = Math.max(hi - lo, Math.abs(hi) * 0.1, 0.5) * 0.15;
        return [lo - pad, hi + pad];
      })()
    : [-1, 1];

  return (
    <Screen
      title={sensorTitle(sensor)}
      subtitle={`${sensor.vendor} · ${sensor.name}`}
      onBack={goBack}>
      <InfoCard title="Live values">
        {stream.status === 'running' || stream.latest ? (
          <>
            {values.length === 0 ? (
              <Text style={[typography.body, { color: t.textMuted }]}>
                Waiting for the first reading...{hint ? ` ${hint}` : ''}
              </Text>
            ) : (
              values.map((v, i) => (
                <View key={i} style={styles.valueRow}>
                  <Text style={[typography.body, { color: t.textMuted }]}>{axisLabel(sensor.type, i)}</Text>
                  <Text style={[typography.title, { color: i < axes ? colors[i] : t.text }]}>
                    {formatSensorValue(v, sensor.resolution)}
                    {unit ? <Text style={[typography.body, { color: t.textMuted }]}> {unit}</Text> : null}
                  </Text>
                </View>
              ))
            )}
            {stream.latest ? (
              <>
                {axes > 0 && stream.history[0]?.length > 1 ? (
                  <View style={styles.chart}>
                    <LiveChart
                      data={stream.history[0]}
                      extraSeries={stream.history
                        .slice(1, axes)
                        .map((d, i) => ({ data: d, color: colors[i + 1] }))}
                      color={colors[0]}
                      domain={domain}
                      maxPoints={80}
                      height={110}
                    />
                  </View>
                ) : null}
                <MetricRow label="Accuracy" value={accuracyLabel(stream.latest.accuracy)} />
                <MetricRow label="Update rate" value={`${stream.rateHz} events/s`} />
              </>
            ) : null}
            {hint && values.length > 0 ? (
              <Text style={[typography.label, styles.note, { color: t.textMuted }]}>{hint}</Text>
            ) : null}
          </>
        ) : stream.status === 'permissionRequired' || stream.status === 'permissionDenied' ? (
          <>
            <Text style={[typography.body, { color: t.text }]}>
              Android requires the "Physical activity" permission to read this sensor.
              {stream.status === 'permissionDenied'
                ? ' It was denied, so no values are shown. You can allow it in the phone\'s app settings.'
                : ' It is only used to show these step readings on this screen.'}
            </Text>
            {stream.status === 'permissionRequired' ? (
              <Pressable
                accessibilityRole="button"
                onPress={stream.requestPermissionAndStart}
                style={[styles.button, { backgroundColor: t.primary }]}>
                <Text style={[typography.heading, { color: t.onPrimary }]}>Allow and start</Text>
              </Pressable>
            ) : null}
          </>
        ) : stream.status === 'notStreamable' ? (
          <Text style={[typography.body, { color: t.textMuted }]}>No continuous live values.</Text>
        ) : stream.status === 'failed' ? (
          <Text style={[typography.body, { color: t.danger }]}>
            Could not start this sensor{stream.message ? `: ${stream.message}` : '.'}
          </Text>
        ) : (
          <Text style={[typography.body, { color: t.textMuted }]}>Starting...</Text>
        )}
        {stream.status === 'notStreamable' ? (
          <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
            This is a one-shot sensor: Android reports a single event and then stops, so there is no
            continuous stream to display.
            {hint ? ` ${hint}` : ''}
          </Text>
        ) : null}
      </InfoCard>

      <InfoCard title="Specification">
        <MetricRow label="Name" value={sensor.name} />
        <MetricRow label="Vendor" value={fromNullable(sensor.vendor || null)} />
        <MetricRow label="Version" value={String(sensor.version)} />
        <MetricRow label="Type" value={sensor.stringType || `#${sensor.type}`} />
        <MetricRow label="Reporting mode" value={reportingModeLabel(sensor.reportingMode)} />
        <MetricRow
          label="Resolution"
          value={fromNullable(
            sensor.resolution > 0 ? `${formatSpec(sensor.resolution)}${unit ? ' ' + unit : ''}` : null,
            'notReported',
          )}
        />
        <MetricRow
          label="Maximum range"
          value={fromNullable(
            sensor.maxRange > 0 ? `${formatSpec(sensor.maxRange)}${unit ? ' ' + unit : ''}` : null,
            'notReported',
          )}
        />
        <MetricRow
          label="Power draw"
          value={fromNullable(sensor.powerMa > 0 ? `${formatSpec(sensor.powerMa)} mA` : null, 'notReported')}
        />
        <MetricRow
          label="Fastest rate"
          value={
            maxRateHz(sensor.minDelayUs) != null
              ? `${maxRateHz(sensor.minDelayUs)} Hz`
              : sensor.reportingMode === 2
                ? 'One event'
                : 'On change'
          }
        />
        <MetricRow label="FIFO events" value={`${sensor.fifoMaxEventCount} (reserved ${sensor.fifoReservedEventCount})`} />
        <MetricRow label="Wake-up sensor" value={sensor.isWakeUp ? 'Yes' : 'No'} />
        {sensor.isDynamic ? <MetricRow label="Dynamic (plug-in) sensor" value="Yes" /> : null}
      </InfoCard>
    </Screen>
  );
}

const styles = StyleSheet.create({
  valueRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingVertical: 3 },
  chart: { marginVertical: spacing.md },
  note: { marginTop: spacing.sm },
  button: {
    marginTop: spacing.md,
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderRadius: radius.pill,
  },
});
