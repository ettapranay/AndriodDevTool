import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { InfoCard } from '../../components/InfoCard';
import { LiveChart } from '../../components/LiveChart';
import { MetricRow } from '../../components/MetricRow';
import {
  capacityHealthPercent,
  chargeCounterMah,
  chargingSourceLabel,
  estimateFullCapacityMah,
  healthLabel,
  powerWatts,
  sanitizeCycleCount,
  statusLabel,
} from '../../core/battery';
import { formatDuration } from '../../core/format';
import { fromNullable, unavailable } from '../../core/readable';
import { useBatteryMonitor } from '../../hooks/useBatteryMonitor';
import { useSettingsStore } from '../../store/settingsStore';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, spacing, typography } from '../../theme/tokens';
import { formatTemperature } from '../../core/settings';


export function BatteryTab({ active }: { active: boolean }) {
  const refreshMs = useSettingsStore(s => s.refreshMs);
  const tempUnit = useSettingsStore(s => s.temperatureUnit);
  const t = useTheme();
  const { info, currentMa, currentHistory, error } = useBatteryMonitor(refreshMs, active);
  const designMah = useSettingsStore(s => s.designCapacityMah);
  const setDesignMah = useSettingsStore(s => s.setDesignCapacityMah);
  const [designText, setDesignText] = useState(designMah != null ? String(designMah) : '');

  if (error) {
    return (
      <InfoCard title="Could not read battery information">
        <Text style={[typography.body, { color: t.danger }]}>{error}</Text>
      </InfoCard>
    );
  }
  if (!info) {
    return (
      <InfoCard title="Battery">
        <Text style={[typography.body, { color: t.textMuted }]}>Reading battery...</Text>
      </InfoCard>
    );
  }

  const estimatedMah = estimateFullCapacityMah(info.chargeCounterUah, info.percent);
  const nowMah = chargeCounterMah(info.chargeCounterUah);
  const healthPct = capacityHealthPercent(estimatedMah, designMah);
  const watts = powerWatts(info.voltageMv, currentMa);
  const charging = info.status === 'charging';

  const onDesignChange = (text: string) => {
    const digits = text.replace(/[^0-9]/g, '').slice(0, 5);
    setDesignText(digits);
    const n = Number(digits);
    // Only accept a plausible phone battery; anything else clears the value.
    setDesignMah(digits && n >= 500 && n <= 30000 ? n : null);
  };

  const domain: [number, number] = (() => {
    if (currentHistory.length === 0) return [-500, 500];
    const lo = Math.min(0, ...currentHistory);
    const hi = Math.max(0, ...currentHistory);
    const pad = Math.max(50, (hi - lo) * 0.15);
    return [lo - pad, hi + pad];
  })();

  return (
    <>
      <InfoCard title="Status">
        <Text style={[typography.display, { color: t.text }]}>
          {info.percent != null ? `${info.percent}%` : '--'}
        </Text>
        <Text style={[typography.heading, { color: charging ? t.success : t.textMuted }]}>
          {statusLabel[info.status]}
          {info.chargingSources.length ? ` · ${chargingSourceLabel(info.chargingSources)}` : ''}
        </Text>
        <View style={styles.rows}>
          <MetricRow
            label="Temperature"
            value={fromNullable(info.temperatureC != null ? formatTemperature(info.temperatureC, tempUnit) : null)}
          />
          <MetricRow
            label="Voltage"
            value={fromNullable(info.voltageMv != null ? `${(info.voltageMv / 1000).toFixed(3)} V` : null)}
          />
          <MetricRow
            label="Power (approx.)"
            value={fromNullable(watts != null ? `${watts.toFixed(2)} W` : null, 'notReported')}
          />
          {charging && (
            <MetricRow
              label="Time to full"
              value={fromNullable(
                info.chargeTimeRemainingMs != null ? formatDuration(info.chargeTimeRemainingMs) : null,
                'restrictedByAndroid',
              )}
            />
          )}
        </View>
      </InfoCard>

      <InfoCard title="Current (approx.)">
        <Text style={[typography.display, { color: t.text }]}>
          {currentMa != null ? `${currentMa > 0 ? '+' : ''}${currentMa} mA` : '--'}
        </Text>
        <LiveChart data={currentHistory} domain={domain} baseline={0} />
        {currentMa == null ? (
          <MetricRow label="Current" value={unavailable('blockedByManufacturer')} />
        ) : (
          <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
            Positive = charging, negative = discharging. Manufacturers report this value in
            different units, so it is normalised and only approximate.
          </Text>
        )}
      </InfoCard>

      <InfoCard title="Info">
        <MetricRow label="Technology" value={fromNullable(info.technology)} />
        <MetricRow
          label="Charger limit"
          value={fromNullable(
            info.maxChargingCurrentUa != null && info.maxChargingVoltageUv != null
              ? `${Math.round(info.maxChargingCurrentUa / 1000)} mA / ${(info.maxChargingVoltageUv / 1_000_000).toFixed(1)} V`
              : null,
            'blockedByManufacturer',
          )}
        />
        <MetricRow
          label="Charge cycles"
          value={fromNullable(
            sanitizeCycleCount(info.cycleCount) != null ? String(info.cycleCount) : null,
            'notReported',
          )}
        />
      </InfoCard>

      <InfoCard title="Health reported by Android">
        <MetricRow label="Health" value={healthLabel[info.health]} />
        <MetricRow
          label="State of health"
          value={fromNullable(
            info.stateOfHealthPercent != null ? `${info.stateOfHealthPercent}%` : null,
            'notReported',
          )}
        />
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          This is Android's own status (Good, Overheating, Dead...). It says whether the battery is
          working safely, not how much capacity has been lost. State of health is only provided by
          some Android 14+ devices.
        </Text>
      </InfoCard>

      <InfoCard title="Estimated capacity">
        <MetricRow
          label="Charge now"
          value={fromNullable(nowMah != null ? `${nowMah} mAh` : null, 'blockedByManufacturer')}
        />
        <MetricRow
          label="Estimated full capacity"
          value={fromNullable(
            estimatedMah != null ? `${estimatedMah} mAh` : null,
            info.chargeCounterUah == null ? 'blockedByManufacturer' : 'needsMoreData',
          )}
        />
        <Text style={[typography.body, styles.inputLabel, { color: t.textMuted }]}>
          Design capacity (enter it from your phone's spec sheet)
        </Text>
        <TextInput
          value={designText}
          onChangeText={onDesignChange}
          keyboardType="number-pad"
          placeholder="e.g. 5000"
          placeholderTextColor={t.textMuted}
          style={[
            typography.body,
            styles.input,
            { color: t.text, borderColor: t.border, backgroundColor: t.surfaceAlt },
          ]}
          accessibilityLabel="Battery design capacity in milliamp hours"
        />
        {designMah != null && estimatedMah != null && (
          <>
            <View style={[styles.track, { backgroundColor: t.surfaceAlt }]}>
              <View
                style={[
                  styles.fill,
                  { backgroundColor: t.primary, width: `${Math.min(100, (estimatedMah / designMah) * 100)}%` },
                ]}
              />
            </View>
            <MetricRow label="Estimated vs design" value={`${healthPct}%`} />
          </>
        )}
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          Estimated from the fuel gauge's charge counter divided by the charge level. It is a rough
          guide: accuracy depends on the device and improves between 30% and 100%. Android does not
          provide the design capacity, so a percentage appears only after you enter it. This
          setting is not saved when the app closes yet (saved settings arrive in Phase 12).
        </Text>
      </InfoCard>
    </>
  );
}

const styles = StyleSheet.create({
  rows: { marginTop: spacing.sm },
  note: { marginTop: spacing.sm },
  inputLabel: { marginTop: spacing.md, marginBottom: spacing.xs },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  track: { height: 10, borderRadius: radius.pill, overflow: 'hidden', marginTop: spacing.md },
  fill: { height: '100%', borderRadius: radius.pill },
});
