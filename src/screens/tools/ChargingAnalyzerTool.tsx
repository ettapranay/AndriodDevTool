import React, { useMemo, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { FindingCard } from '../../components/FindingCard';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import { chartDomain, TrendChart } from '../../components/TrendChart';
import { healthLabel } from '../../core/battery';
import {
  Availability,
  chargingSpeed,
  currentDirection,
  describeElectrical,
  describeSources,
  describeStatus,
  MAX_GAP_MS,
  reportedHealth,
  shortDuration,
  technologyLabel,
  temperatureView,
  trendLabel,
} from '../../core/charging';
import { chargingInsights } from '../../core/chargingInsights';
import { averageCurrent, ChargingSession, isComplete, sessionDurationMs, speedInput } from '../../core/chargingSession';
import { formatDateTime } from '../../core/format';
import { formatTemperature } from '../../core/settings';
import { ChargingDeps, realChargingDeps, setChargingMonitoring, useChargingTracker } from '../../hooks/useChargingTracker';
import { useChargingStore } from '../../store/chargingStore';
import { useSettingsStore } from '../../store/settingsStore';
import { Palette } from '../../theme/colors';
import { useTheme } from '../../theme/ThemeProvider';
import { borderWidth, radius, spacing, typography } from '../../theme/tokens';
import { ToolFrame } from './ToolFrame';

type Props = { onClose: () => void; focused?: boolean; deps?: ChargingDeps };

const STATUS_MARK: Record<string, string> = { charging: '▲', discharging: '▼', full: '✓', notCharging: '‖', unknown: '?' };
const statusColor = (t: Palette, status: string) => (status === 'charging' || status === 'full' ? t.success : status === 'notCharging' ? t.warning : t.textMuted);

const END_TEXT: Record<string, string> = {
  unplugged: 'Charger removed',
  full: 'Battery full',
  gap: 'No readings for a while (the app was closed, the screen was off, or the phone restarted)',
  monitoringOff: 'Monitoring was switched off',
};

/** A value row that says why it is missing instead of showing a blank or a guess. */
function AvailRow({ label, a, format, note }: { label: string; a: Availability<number>; format: (v: number) => string; note?: string }) {
  const t = useTheme();
  return (
    <>
      <MetricRow label={label} value={a.ok ? `${format(a.value)}${a.approximate ? ' (approximate)' : ''}${note ? `, ${note}` : ''}` : 'Unavailable'} />
      {!a.ok ? <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.xs }]}>{a.reason}</Text> : null}
    </>
  );
}

const pct = (v: number | null) => (v === null ? 'unknown' : `${v}%`);

/** Charging Analyzer: live charging status, speed, temperature, session history and careful insights. All numbers are real readings. */
export function ChargingAnalyzerTool({ onClose, focused = true, deps }: Props) {
  const t = useTheme();
  const tempUnit = useSettingsStore(s => s.temperatureUnit);
  const monitoring = useChargingStore(s => s.monitoring);
  const sessions = useChargingStore(s => s.sessions);
  const clearHistory = useChargingStore(s => s.clearHistory);
  const storedActive = useChargingStore(s => s.active);
  const d = deps ?? realChargingDeps;
  const { info, obs, active, unavailable, error } = useChargingTracker(focused, d);
  const [pickedId, setPickedId] = useState<string | null>(null);

  const fmtTemp = (c: number) => formatTemperature(c, tempUnit);
  const now = obs?.at ?? d.now();
  const stale = active && now - active.lastAt > MAX_GAP_MS ? true : false;
  const live = active && !stale ? active : null;

  const picked = sessions.find(s => s.id === pickedId) ?? null;
  const shown: ChargingSession | null = picked ?? live ?? sessions[0] ?? null;
  const shownIsLive = shown !== null && shown === live;

  const insights = useMemo(
    () => chargingInsights(sessions, live, now, { readingsUnavailable: unavailable, fmt: { temp: fmtTemp } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessions, live, now, unavailable, tempUnit],
  );

  const confirmClear = () =>
    Alert.alert('Clear charging history?', 'This erases every saved charging session on this phone. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => clearHistory() },
    ]);

  const status = obs ? describeStatus(obs) : null;
  const electrical = describeElectrical(info, obs);
  const speed = shown ? chargingSpeed(speedInput(shown), shownIsLive && obs ? { percent: obs.percent, charging: obs.status === 'charging' } : undefined) : null;
  const temps = shown ? shown.samples.filter(s => s[2] !== null).map(s => ({ at: s[0], tempC: s[2] as number })) : [];
  const tempInfo = temperatureView(temps, shownIsLive ? obs?.tempC ?? null : null);
  const direction = obs ? currentDirection(obs.currentMa, obs.status) : null;

  const percentPoints = shown ? shown.samples.filter(s => s[1] !== null).map(s => ({ at: s[0], value: s[1] as number })) : [];
  const tempPoints = temps.map(p => ({ at: p.at, value: tempUnit === 'fahrenheit' ? p.tempC * 1.8 + 32 : p.tempC }));

  return (
    <ToolFrame
      title="Charging analyzer"
      subtitle="Watch how your phone charges"
      howTo="Plug in a charger and keep this screen open. The numbers below are what Android reports about the battery. The app does not measure the charger itself, and some phones do not share every value."
      onClose={onClose}>
      {/* A. live status */}
      <InfoCard title="Live charging status">
        {!obs ? (
          <Text style={[typography.body, { color: t.textMuted }]}>{error ? `Could not read the battery: ${error}` : 'Reading the battery...'}</Text>
        ) : (
          <>
            <Text style={[typography.display, { color: t.text }]} accessibilityLabel={`Battery ${pct(obs.percent)}`}>
              {obs.percent === null ? '--' : `${obs.percent}%`}
            </Text>
            <View style={[styles.badge, { borderColor: statusColor(t, obs.status) }]} accessibilityLabel={`State: ${status!.label}`}>
              <Text style={[typography.label, { color: statusColor(t, obs.status) }]}>{`${STATUS_MARK[obs.status]} ${status!.label}`}</Text>
            </View>
            <Text style={[typography.label, { color: t.textMuted, marginVertical: spacing.sm }]}>{status!.detail}</Text>
            <MetricRow label="Connection" value={describeSources(obs.sources, obs.status)} />
            <MetricRow label="Battery temperature" value={obs.tempC !== null ? fmtTemp(obs.tempC) : 'Unavailable'} />
            <MetricRow label="Battery voltage" value={electrical.voltageV.ok ? `${electrical.voltageV.value.toFixed(2)} V` : 'Unavailable'} />
            <MetricRow label="Battery type reported" value={technologyLabel(info?.technology) ?? 'Unavailable'} />
            <MetricRow
              label="Battery health (reported by Android)"
              value={reportedHealth(info?.health) ? healthLabel[info!.health] : 'Unavailable'}
            />
            <MetricRow label="Charging session" value={live ? `Running for ${shortDuration(live.lastAt - live.startedAt)}` : 'No session in progress'} />
            {unavailable ? <Text style={[typography.label, { color: t.textMuted }]}>This phone gave no usable battery percentage or state just now.</Text> : null}
          </>
        )}
      </InfoCard>

      {/* B. electrical */}
      <InfoCard title="Electrical information">
        <AvailRow label="Voltage" a={electrical.voltageV} format={v => `${v.toFixed(2)} V`} />
        <AvailRow
          label="Current"
          a={electrical.currentMa}
          format={v => `${Math.abs(v)} mA`}
          note={direction ?? undefined}
        />
        <AvailRow label="Charging power" a={electrical.powerW} format={v => `${v} W`} />
        <MetricRow label="Charging source" value={obs ? describeSources(obs.sources, obs.status) : 'Unavailable'} />
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          Battery current is optional on Android. Makers use different units and signs, and 0 often means "not measured". Power is only shown when
          both voltage and current are available, and is approximate.
        </Text>
      </InfoCard>

      {/* C. speed */}
      <InfoCard title={shownIsLive ? 'Charging speed (this session)' : 'Charging speed (selected session)'}>
        {!shown || !speed ? (
          <Text style={[typography.body, { color: t.textMuted }]}>No charging session yet. Plug in a charger to start collecting data.</Text>
        ) : (
          <>
            <MetricRow label="Percentage gained" value={shown.startPercent !== null && shown.endPercent !== null ? `${speed.gain > 0 ? '+' : ''}${speed.gain} points (${shown.startPercent}% to ${shown.endPercent}%)` : 'Unavailable'} />
            <MetricRow label="Charging time observed" value={shortDuration(speed.chargingMs)} />
            {speed.state === 'ready' ? (
              <>
                <MetricRow label="Average speed (estimate)" value={`${speed.percentPerHour} % per hour`} />
                <MetricRow label="Time to 100% (estimate)" value={speed.etaMs !== null ? shortDuration(speed.etaMs) : shownIsLive ? 'Not enough data yet' : 'Not applicable'} />
              </>
            ) : null}
            <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>{speed.note}</Text>
          </>
        )}
      </InfoCard>

      {/* D. temperature */}
      <InfoCard title="Battery temperature">
        <MetricRow label="Current" value={tempInfo.current !== null ? fmtTemp(tempInfo.current) : 'Unavailable'} />
        <MetricRow label="Previous reading" value={tempInfo.previous !== null ? fmtTemp(tempInfo.previous) : 'Unavailable'} />
        <MetricRow
          label="Difference"
          value={tempInfo.difference !== null ? `${tempInfo.difference > 0 ? '+' : ''}${tempUnit === 'fahrenheit' ? (tempInfo.difference * 1.8).toFixed(1) : tempInfo.difference.toFixed(1)} °${tempUnit === 'fahrenheit' ? 'F' : 'C'}` : 'Unavailable'}
        />
        <MetricRow label="Trend in this session" value={trendLabel[tempInfo.trend]} />
        <Text style={[typography.label, { color: t.textMuted }]}>{tempInfo.note}</Text>
        {tempInfo.warning ? (
          <View style={[styles.warn, { borderColor: tempInfo.warning.level === 'hot' ? t.danger : t.warning }]} accessibilityLabel={`${tempInfo.warning.level === 'hot' ? 'Very hot' : 'Warm'}: ${tempInfo.warning.text}`}>
            <Text style={[typography.label, { color: tempInfo.warning.level === 'hot' ? t.danger : t.warning }]}>{`${tempInfo.warning.level === 'hot' ? '✕ Very hot' : '! Warm'}`}</Text>
            <Text style={[typography.body, { color: t.text }]}>{tempInfo.warning.text}</Text>
          </View>
        ) : null}
      </InfoCard>

      {/* charts */}
      <InfoCard title="Charts">
        {!shown ? (
          <Text style={[typography.body, { color: t.textMuted }]}>No session to draw yet.</Text>
        ) : (
          <>
            <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.sm }]}>
              {`${shownIsLive ? 'This session' : 'Session'} from ${formatDateTime(shown.startedAt)}. Each dot is a real reading at its real time; gaps are left empty.`}
            </Text>
            <Text style={[typography.heading, { color: t.text }]}>Battery percentage</Text>
            {percentPoints.length >= 2 ? (
              <>
                <TrendChart points={percentPoints} domain={[0, 100]} maxGapMs={MAX_GAP_MS} accessibilityLabel={`Battery percentage chart. From ${percentPoints[0].value}% to ${percentPoints[percentPoints.length - 1].value}%, ${percentPoints.length} readings.`} />
                <View style={styles.axis}>
                  <Text style={[typography.label, { color: t.textMuted }]}>{formatDateTime(percentPoints[0].at)}</Text>
                  <Text style={[typography.label, { color: t.textMuted }]}>{formatDateTime(percentPoints[percentPoints.length - 1].at)}</Text>
                </View>
              </>
            ) : (
              <Text style={[typography.body, { color: t.textMuted, marginBottom: spacing.sm }]}>Not enough readings to draw a chart yet (needs at least 2).</Text>
            )}
            <Text style={[typography.heading, { color: t.text, marginTop: spacing.md }]}>Battery temperature</Text>
            {tempPoints.length >= 2 ? (
              <TrendChart
                points={tempPoints}
                domain={chartDomain(tempPoints.map(p => p.value))}
                maxGapMs={MAX_GAP_MS}
                color={t.warning}
                accessibilityLabel={`Battery temperature chart. ${tempPoints.length} readings, highest ${fmtTemp(shown.maxTempC ?? tempInfo.current ?? 0)}.`}
              />
            ) : (
              <Text style={[typography.body, { color: t.textMuted }]}>Not enough temperature readings to draw a chart yet (needs at least 2).</Text>
            )}
          </>
        )}
      </InfoCard>

      {/* insights */}
      <InfoCard title="Smart battery insights">
        <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.sm }]}>
          Careful observations from the recorded charging data. They never prove that a battery, charger or cable is faulty.
        </Text>
        {insights.findings.length ? (
          <View style={styles.list}>
            {insights.findings.map(f => (
              <FindingCard key={f.id} f={f} />
            ))}
          </View>
        ) : null}
        {insights.notes.map(n => (
          <Text key={n} style={[typography.body, { color: t.textMuted, marginTop: spacing.xs }]}>
            {n}
          </Text>
        ))}
      </InfoCard>

      {/* history */}
      <InfoCard title="Charging session history">
        {sessions.length === 0 ? (
          <Text style={[typography.body, { color: t.textMuted }]}>
            {monitoring ? 'No finished sessions yet. A session is saved when you unplug the charger or the battery is full.' : 'Nothing saved yet. Turn on automatic monitoring below to save charging sessions.'}
          </Text>
        ) : (
          sessions.map(s => <SessionRow key={s.id} s={s} selected={shown?.id === s.id} onPress={() => setPickedId(s.id)} fmtTemp={fmtTemp} />)
        )}
        {picked ? (
          <View style={{ marginTop: spacing.sm }}>
            <Button label="Show the current session" variant="secondary" onPress={() => setPickedId(null)} />
          </View>
        ) : null}
        {shown && !shownIsLive ? <SessionDetail s={shown} fmtTemp={fmtTemp} /> : null}
      </InfoCard>

      {/* monitoring */}
      <InfoCard title="Automatic charging monitoring">
        <View style={styles.switchRow}>
          <View style={styles.flex}>
            <Text style={[typography.heading, { color: t.text }]}>Save charging sessions</Text>
            <Text style={[typography.label, { color: t.textMuted }]}>{`Status: ${monitoring ? (focused ? 'On (recording while this screen is open)' : 'On (paused)') : 'Off'}`}</Text>
          </View>
          <Switch value={monitoring} onValueChange={setChargingMonitoring} accessibilityLabel="Automatic charging monitoring" trackColor={{ false: t.surfaceAlt, true: t.primary }} />
        </View>
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          Off by default. When on, sessions are saved on this phone, but only while this screen is open and the app is in front. It stops at once when you
          leave or the app goes to the background, and nothing runs in the background. If the app is closed during a charge, that session is saved as
          incomplete and its real end is never guessed.
        </Text>
        <View style={{ marginTop: spacing.md }}>
          <Button label="Clear charging history" variant="danger" onPress={confirmClear} disabled={sessions.length === 0 && !storedActive} />
        </View>
      </InfoCard>
    </ToolFrame>
  );
}

function SessionRow({ s, selected, onPress, fmtTemp }: { s: ChargingSession; selected: boolean; onPress: () => void; fmtTemp: (c: number) => string }) {
  const t = useTheme();
  const complete = isComplete(s);
  const gain = s.startPercent !== null && s.endPercent !== null ? s.endPercent - s.startPercent : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`Session ${formatDateTime(s.startedAt)}, ${complete ? 'complete' : 'incomplete'}`}
      onPress={onPress}
      style={[styles.session, { borderColor: selected ? t.primary : t.border }]}>
      <Text style={[typography.heading, { color: t.text }]}>{formatDateTime(s.startedAt)}</Text>
      <Text style={[typography.body, { color: t.text }]}>
        {`${gain === null ? 'Percentage unknown' : `${gain >= 0 ? '+' : ''}${gain} points (${s.startPercent}% to ${s.endPercent}%)`} in ${shortDuration(sessionDurationMs(s))}`}
      </Text>
      <Text style={[typography.label, { color: complete ? t.success : t.warning }]}>{complete ? '✓ Complete' : '! Incomplete'}</Text>
      {s.maxTempC !== null ? <Text style={[typography.label, { color: t.textMuted }]}>{`Highest temperature ${fmtTemp(s.maxTempC)}`}</Text> : null}
    </Pressable>
  );
}

function SessionDetail({ s, fmtTemp }: { s: ChargingSession; fmtTemp: (c: number) => string }) {
  const t = useTheme();
  const sp = chargingSpeed(speedInput(s));
  const complete = isComplete(s);
  const avgMa = averageCurrent(s);
  return (
    <View style={{ marginTop: spacing.md }}>
      <Text style={[typography.heading, { color: t.primary, marginBottom: spacing.xs }]}>Selected session</Text>
      <MetricRow label="Started" value={formatDateTime(s.startedAt)} />
      <MetricRow label="Ended" value={s.endedAt !== null ? `${formatDateTime(s.endedAt)}${complete ? '' : ' (last reading seen)'}` : 'Still running'} />
      <MetricRow label="Why it ended" value={s.endReason ? END_TEXT[s.endReason] : 'Still running'} />
      <MetricRow label="Duration" value={shortDuration(sessionDurationMs(s))} />
      <MetricRow label="Battery" value={`${pct(s.startPercent)} to ${pct(s.endPercent)}`} />
      <MetricRow label="Average speed (estimate)" value={sp.state === 'ready' ? `${sp.percentPerHour} % per hour` : 'Not enough data'} />
      <MetricRow label="Temperature (start / highest / end)" value={[s.startTempC, s.maxTempC, s.endTempC].map(v => (v === null ? '-' : fmtTemp(v))).join(' / ')} />
      <MetricRow label="Charging source" value={s.sources.length ? describeSources(s.sources, 'charging') : 'Unknown'} />
      <MetricRow label="Voltage seen" value={s.voltageMv ? `${(s.voltageMv.min / 1000).toFixed(2)} to ${(s.voltageMv.max / 1000).toFixed(2)} V` : 'Unavailable'} />
      <MetricRow label="Current seen (approximate)" value={s.currentMa && avgMa !== null ? `average ${Math.abs(avgMa)} mA` : 'Unavailable'} />
      <MetricRow label="Readings / pauses" value={`${s.observations} / ${s.interruptions}`} />
      <Text style={[typography.label, { color: t.textMuted }]}>
        {complete ? 'This session was seen from start to end.' : 'This session was not seen to the end, so its end time and final percentage are only the last readings the app saw.'}
      </Text>
    </View>
  );
}

/** Opens the analyzer full-screen over the tab bar (used by the Dashboard card). */
export function ChargingAnalyzerModal({ visible, onClose, focused = true }: { visible: boolean; onClose: () => void; focused?: boolean }) {
  const t = useTheme();
  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={[styles.flex, { backgroundColor: t.background }]}>{visible ? <ChargingAnalyzerTool onClose={onClose} focused={focused} /> : null}</View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  badge: { borderWidth: borderWidth.thin, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, alignSelf: 'flex-start' },
  warn: { borderWidth: borderWidth.thin, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.sm, gap: spacing.xs },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
  list: { gap: spacing.md },
  session: { borderWidth: borderWidth.thin, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
});
