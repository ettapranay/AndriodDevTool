import React, { useMemo, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { FindingCard } from '../../components/FindingCard';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import { SkyPlot } from '../../components/SkyPlot';
import { chartDomain, TrendChart } from '../../components/TrendChart';
import { formatDateTime } from '../../core/format';
import {
  ACCURACY_LEVEL_LABEL,
  ACCURACY_THRESHOLDS_M,
  accuracyLevel,
  CN0_THRESHOLDS,
  CONSTELLATION_LABEL,
  formatAccuracy,
  formatCn0,
  formatDuration,
  gpsChecks,
  locationAgeMs,
  SESSION_MAX_MS,
  SIGNAL_BAND_LABEL,
  signalBand,
  TTFF_UNAVAILABLE,
} from '../../core/gps';
import { GPS_LINE_JOIN_MAX_GAP_MS, gpsPoints, GpsMetric, GpsSnapshot } from '../../core/gpsHistory';
import { gpsInsights } from '../../core/gpsInsights';
import { GpsDeps, realGpsDeps, useGpsDiagnostics } from '../../hooks/useGpsDiagnostics';
import { useGpsStore } from '../../store/gpsStore';
import { useTheme } from '../../theme/ThemeProvider';
import { borderWidth, radius, spacing, typography } from '../../theme/tokens';
import { ToolFrame } from './ToolFrame';

type Props = { onClose: () => void; focused?: boolean; deps?: GpsDeps };

const onOff = (v: boolean | null | undefined) => (v === null || v === undefined ? 'Unavailable' : v ? 'On' : 'Off');
const CHECK_MARK = { passed: '✓ Passed', warning: '! Warning', failed: '✕ Failed', unavailable: 'i Unavailable' } as const;
const PERMISSION_TEXT = {
  unknown: 'Not asked yet',
  granted: 'Allowed while the app is in use',
  denied: 'Not allowed',
  blocked: 'Blocked in Android settings',
  approximate: 'Approximate only (GPS needs precise)',
} as const;

/** GPS and GNSS analyzer: satellites, signal, fix and accuracy, only while you run a session. Coordinates are never read. */
export function GpsAnalyzerTool({ onClose, focused = true, deps }: Props) {
  const t = useTheme();
  const d = deps ?? realGpsDeps;
  const snapshots = useGpsStore(s => s.snapshots);
  const clearHistory = useGpsStore(s => s.clearHistory);
  const g = useGpsDiagnostics(focused, d);
  // The hook's clock ticks only while a session runs, so charts and ages read the clock themselves.
  const clockNow = d.now();
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);

  const { session, summary, running, service, permission } = g;
  const sats = session?.satellites ?? [];
  const loc = session?.location ?? null;
  const freshFix = session?.ttffMs !== null && session?.ttffMs !== undefined;
  const accuracyM = loc?.fresh ? loc.accuracyM : null;
  const locEnabled = service?.locationEnabled ?? null;
  const gpsEnabled = session?.gpsProviderEnabled ?? service?.gpsProviderEnabled ?? null;
  const checks = gpsChecks({
    permission,
    locationEnabled: locEnabled,
    gpsProviderEnabled: gpsEnabled,
    sessionRunning: running,
    hasSession: session !== null,
    sessionMs: g.sessionMs,
    gnssStatusReceived: (session?.statusEvents ?? 0) > 0,
    summary,
    freshFix,
    accuracyM,
  });
  const insights = useMemo(
    () =>
      gpsInsights(
        {
          permission,
          locationEnabled: locEnabled,
          gpsProviderEnabled: gpsEnabled,
          gpsProviderPresent: service ? service.gpsProviderPresent : null,
          hasSession: session !== null,
          sessionMs: g.sessionMs,
          statusEvents: session?.statusEvents ?? 0,
          summary,
          freshFix,
          accuracyM,
          ttffMs: session?.ttffMs ?? null,
        },
        snapshots,
        clockNow,
      ),
    [permission, locEnabled, gpsEnabled, service, session, g.sessionMs, summary, freshFix, accuracyM, snapshots, clockNow],
  );
  const level = accuracyLevel(accuracyM);
  const picked = snapshots.find(s => s.id === pickedId) ?? null;

  const askThenStart = () => {
    if (permission === 'granted') {
      g.start().catch(() => {});
      return;
    }
    Alert.alert(
      'Allow location while you use this tool?',
      'To read GPS satellites, Android requires location permission. The app uses it only while a session is running and this screen is open: it stops when you tap Stop, leave the screen or close the app. It never tracks you in the background, never stores or sends your coordinates, and never asks for background location.',
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Continue', onPress: () => { g.start().catch(() => {}); } },
      ],
    );
  };
  const confirmClear = () =>
    Alert.alert('Clear GPS history?', 'This erases every saved GPS result on this phone. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => { clearHistory(); setPickedId(null); } },
    ]);

  return (
    <ToolFrame
      title="GPS and GNSS analyzer"
      subtitle="Satellites, signal and fix"
      howTo="Tap Start while you are outdoors with a clear view of the sky. The app listens for satellites only while the session runs, and stops when you tap Stop, leave this screen or close the app. Your coordinates are never read, saved or sent."
      onClose={onClose}>
      {/* 1. status */}
      <InfoCard title="GPS status">
        <MetricRow label="Location permission" value={PERMISSION_TEXT[permission]} />
        <MetricRow label="Location services" value={g.serviceRead ? onOff(locEnabled) : 'Reading...'} />
        <MetricRow label="GPS provider" value={g.serviceRead ? (service && !service.gpsProviderPresent ? 'Not offered by this phone' : onOff(gpsEnabled)) : 'Reading...'} />
        <MetricRow label="GPS hardware declared" value={service ? (service.gpsHardware ? 'Yes' : 'No') : 'Unavailable'} />
        <MetricRow label="Satellite status" value={session ? ((session.statusEvents > 0) ? 'Receiving' : running ? 'Waiting' : 'None received') : 'No session'} />
        <MetricRow label="New location fix" value={session ? (freshFix ? 'Obtained' : running ? 'Waiting' : 'Not obtained') : 'No session'} />
        <MetricRow label="Provider of last fix" value={loc?.fresh ? loc.provider || 'Unavailable' : 'Unavailable'} />
        <MetricRow label="Age of last fix" value={loc?.fresh ? formatDuration(locationAgeMs(loc, clockNow)) : 'Unavailable'} />
        <MetricRow label="Estimated accuracy" value={formatAccuracy(accuracyM)} />
        <MetricRow label="Time to first fix" value={session ? (session.ttffMs !== null ? formatDuration(session.ttffMs) : running ? 'Waiting for a fresh fix...' : 'Unavailable') : 'No session'} />
        <MetricRow label="Session length" value={session ? formatDuration(g.sessionMs) : 'No session'} />
        <MetricRow label="Last satellite update" value={session?.satellitesAt ? formatDateTime(session.satellitesAt) : 'Unavailable'} />
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          "Location services on" does not mean there is a fix, and an old cached location is never counted. A fix counts only when the GPS provider delivers a new location after you tap Start.
        </Text>
        {session && session.ttffMs === null && !running ? <Text style={[typography.label, { color: t.textMuted }]}>{TTFF_UNAVAILABLE}</Text> : null}
        {session?.mockSeen ? <Text style={[typography.label, { color: t.warning }]}>! A mock (fake) location provider is active, so its locations are ignored.</Text> : null}
        <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
          {running ? (
            <Button label="Stop" variant="danger" onPress={() => g.stop()} />
          ) : permission === 'blocked' ? (
            <>
              <Text style={[typography.body, { color: t.text }]}>Location permission is blocked. Android will not show the question again; you can allow it in the app's settings.</Text>
              <Button label="Open app settings" onPress={g.openSettings} />
            </>
          ) : (
            <Button label={g.starting ? 'Starting...' : session ? 'Start a new session' : 'Start'} onPress={askThenStart} disabled={g.starting || (service !== null && !service.gpsProviderPresent)} />
          )}
          {session && !running ? (
            <Button
              label="Save result to history"
              variant="secondary"
              onPress={() => setSaveMsg(({ added: 'Result saved.', rejected: 'A result was saved a moment ago, so nothing new was saved.', noData: 'There is nothing to save yet.' } as const)[g.saveResult()])}
            />
          ) : null}
        </View>
        {permission === 'denied' ? <Text style={[typography.label, { color: t.warning, marginTop: spacing.sm }]}>! Location was not allowed, so nothing was measured. Tap Start to be asked again, whenever you like.</Text> : null}
        {permission === 'approximate' ? <Text style={[typography.label, { color: t.warning, marginTop: spacing.sm }]}>! Only approximate location is allowed. GPS satellites need precise location.</Text> : null}
        {g.notice ? <Text style={[typography.label, { color: t.warning, marginTop: spacing.sm }]}>{g.notice}</Text> : null}
        {saveMsg ? <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>{saveMsg}</Text> : null}
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          {`A session stops by itself after ${SESSION_MAX_MS / 60000} minutes. Time to first fix is measured from your tap to the first new GPS-provider location; if another app was already using GPS the phone may start warm, so it is not a cold-start figure.`}
        </Text>
      </InfoCard>

      {/* 2. overview */}
      <InfoCard title="Satellite overview">
        {!summary ? (
          <Text style={[typography.body, { color: t.textMuted }]}>{running ? 'Waiting for the first satellite update...' : 'Unavailable. Start a session to read satellites.'}</Text>
        ) : (
          <>
            <MetricRow label="In view" value={String(summary.inView)} />
            <MetricRow label="Used in fix" value={String(summary.used)} />
            {summary.byConstellation.map(c => (
              <MetricRow key={c.constellation} label={CONSTELLATION_LABEL[c.constellation]} value={`${c.inView} in view, ${c.used} used`} />
            ))}
            {summary.inView === 0 ? <Text style={[typography.label, { color: t.textMuted }]}>No satellites reported. Indoors or under cover this is normal.</Text> : null}
            {summary.inView > 0 && summary.used === 0 ? <Text style={[typography.label, { color: t.textMuted }]}>Satellites are visible, but none is used in a fix yet.</Text> : null}
            <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>Only constellations this phone reports are listed. A constellation that is missing may be unsupported by the phone or simply out of sight.</Text>
          </>
        )}
      </InfoCard>

      {/* 3. sky plot */}
      <InfoCard title="Satellite sky plot">
        {sats.length || running ? <SkyPlot satellites={sats} /> : <Text style={[typography.body, { color: t.textMuted }]}>Unavailable. Start a session to draw the sky.</Text>}
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>The centre is straight overhead, the outer ring is the horizon, and north is at the top. Satellites are placed by the elevation and azimuth Android reports. None is drawn without a real position.</Text>
      </InfoCard>

      {/* 4. list */}
      <InfoCard title="Satellite list">
        {sats.length === 0 ? (
          <Text style={[typography.body, { color: t.textMuted }]}>{session ? 'No satellites reported.' : 'Unavailable. Start a session.'}</Text>
        ) : (
          sats.map(s => (
            <View key={s.key} style={[styles.sat, { borderColor: t.border }]} accessible accessibilityLabel={`${CONSTELLATION_LABEL[s.constellation]} satellite ${s.svid ?? 'unknown'}, ${s.used ? 'used in fix' : 'in view only'}`}>
              <Text style={[typography.heading, { color: t.text }]}>{`${CONSTELLATION_LABEL[s.constellation]} ${s.svid ?? '?'} ${s.used ? '● used' : '○ in view'}`}</Text>
              <Text style={[typography.label, { color: t.textMuted }]}>
                {`C/N0 ${formatCn0(s.cn0)}${s.cn0 !== null ? ` (${SIGNAL_BAND_LABEL[signalBand(s.cn0) as 'strong']})` : ''} | Elevation ${s.elevation !== null ? `${Math.round(s.elevation)}°` : 'Unavailable'} | Azimuth ${s.azimuth !== null ? `${Math.round(s.azimuth)}°` : 'Unavailable'}`}
              </Text>
              <Text style={[typography.label, { color: t.textMuted }]}>{`Frequency ${s.carriersMhz.length ? s.carriersMhz.map(f => `${f} MHz`).join(', ') : 'Unavailable'}`}</Text>
            </View>
          ))
        )}
      </InfoCard>

      {/* 5. signal */}
      <InfoCard title="Signal strength (C/N0)">
        {!summary || !summary.cn0 ? (
          <Text style={[typography.body, { color: t.textMuted }]}>{summary ? 'Unavailable. Android gave no signal values.' : 'Unavailable. Start a session.'}</Text>
        ) : (
          <>
            <MetricRow label="Average" value={formatCn0(summary.cn0.average)} />
            <MetricRow label="Average of satellites used" value={formatCn0(summary.cn0.usedAverage)} />
            <MetricRow label="Strongest" value={formatCn0(summary.cn0.strongest)} />
            <MetricRow label="Weakest measured" value={formatCn0(summary.cn0.weakest)} />
            <MetricRow label="Satellites measured" value={`${summary.measurable} of ${summary.inView}`} />
            <MetricRow label="Strong / Good / Fair / Weak" value={`${summary.distribution.strong} / ${summary.distribution.good} / ${summary.distribution.fair} / ${summary.distribution.weak}`} />
            <MetricRow label="Not measured" value={String(summary.distribution.unmeasured)} />
          </>
        )}
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          {`C/N0 is carrier-to-noise density in dB-Hz, not Wi-Fi signal strength. This app's bands: Strong ${CN0_THRESHOLDS.strong}+, Good ${CN0_THRESHOLDS.good}-${CN0_THRESHOLDS.strong - 1}, Fair ${CN0_THRESHOLDS.fair}-${CN0_THRESHOLDS.good - 1}, Weak below ${CN0_THRESHOLDS.fair}. A satellite that was not measured is shown as unavailable, never as 0. Weak signals do not show a faulty antenna.`}
        </Text>
      </InfoCard>

      {/* 6. diagnostics */}
      <InfoCard title="GPS diagnostics">
        {checks.map(c => (
          <View key={c.id} style={[styles.sat, { borderColor: t.border }]}>
            <Text style={[typography.heading, { color: c.result === 'passed' ? t.success : c.result === 'unavailable' ? t.textMuted : c.result === 'failed' ? t.danger : t.warning }]}>{`${CHECK_MARK[c.result]}: ${c.label}`}</Text>
            <Text style={[typography.label, { color: t.textMuted }]}>{c.detail}</Text>
          </View>
        ))}
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          Indoors, tall buildings, trees, weather and the phone's position all affect reception. A warning here is not a diagnosis of a hardware fault, and no satellite is ever marked as failed.
        </Text>
      </InfoCard>

      {/* 7. accuracy */}
      <InfoCard title="Location accuracy">
        <MetricRow label="Estimated horizontal accuracy" value={formatAccuracy(accuracyM)} />
        <MetricRow label="Reading" value={level ? ACCURACY_LEVEL_LABEL[level] : 'Unavailable'} />
        <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>
          {`Accuracy is Android's estimate of the position error as a radius in metres (a 68% confidence circle), not a guarantee and not the true error. This app calls up to ${ACCURACY_THRESHOLDS_M.high} m small, up to ${ACCURACY_THRESHOLDS_M.moderate} m moderate, and more than that large. It is shown only for a new GPS fix. Your latitude and longitude are never read by this app.`}
        </Text>
      </InfoCard>

      {/* 8. history */}
      <InfoCard title="GPS history">
        <Text style={[typography.label, { color: t.textMuted }]}>
          A saved result holds the satellite counts, signal strengths, accuracy, time to first fix and session length. It holds no latitude, longitude, address, route or location trail. Results are saved only when you tap Save result to history.
        </Text>
        <Text style={[typography.heading, { color: t.text, marginTop: spacing.md }]}>{`Saved results (${snapshots.length} of 100)`}</Text>
        {snapshots.length === 0 ? <Text style={[typography.body, { color: t.textMuted }]}>No saved results yet.</Text> : snapshots.slice(0, 20).map(s => <SnapRow key={s.id} s={s} selected={picked?.id === s.id} onPress={() => setPickedId(s.id === pickedId ? null : s.id)} />)}
        {picked ? <SnapDetail s={picked} /> : null}
        <View style={{ marginTop: spacing.md }}>
          <Button label="Clear GPS history" variant="danger" onPress={confirmClear} disabled={snapshots.length === 0} />
        </View>
      </InfoCard>
      <ChartCard title="Satellites in view" metric="inView" unit="" snapshots={snapshots} now={clockNow} />
      <ChartCard title="Satellites used in fix" metric="used" unit="" snapshots={snapshots} now={clockNow} />
      <ChartCard title="Average C/N0 (dB-Hz)" metric="avgCn0" unit="dB-Hz" snapshots={snapshots} now={clockNow} />
      <ChartCard title="Estimated accuracy (m)" metric="accuracyM" unit="m" snapshots={snapshots} now={clockNow} />

      {/* 9. insights */}
      <InfoCard title="Smart GPS insights">
        <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.sm }]}>Careful observations from real readings. They never say the GPS chip or antenna is faulty.</Text>
        {insights.findings.length ? (
          <View style={styles.list}>
            {insights.findings.map(f => (
              <FindingCard key={f.id} f={f} />
            ))}
          </View>
        ) : (
          <Text style={[typography.body, { color: t.textMuted }]}>Nothing worth flagging.</Text>
        )}
        {insights.notes.map(n => (
          <Text key={n} style={[typography.body, { color: t.textMuted, marginTop: spacing.xs }]}>{n}</Text>
        ))}
      </InfoCard>
    </ToolFrame>
  );
}

function ChartCard({ title, metric, unit, snapshots, now }: { title: string; metric: GpsMetric; unit: string; snapshots: GpsSnapshot[]; now: number }) {
  const t = useTheme();
  const points = useMemo(() => gpsPoints(snapshots, metric, now), [snapshots, metric, now]);
  const last = points[points.length - 1];
  return (
    <InfoCard title={title}>
      {points.length === 0 ? (
        <Text style={[typography.body, { color: t.textMuted }]}>{metric === 'accuracyM' ? 'No saved accuracy yet. It is saved only when a session obtained a fix.' : 'No saved result yet. Run a session and save it.'}</Text>
      ) : (
        <>
          <Text style={[typography.title, { color: t.text }]}>{`${Math.round(last.value * 10) / 10}${unit ? ` ${unit}` : ''}`}</Text>
          <Text style={[typography.label, { color: t.textMuted, marginBottom: spacing.sm }]}>{`latest, ${formatDateTime(last.at)}`}</Text>
          {points.length >= 2 ? (
            <>
              <TrendChart points={points} domain={chartDomain(points.map(p => p.value), undefined, 1)} maxGapMs={GPS_LINE_JOIN_MAX_GAP_MS} accessibilityLabel={`${title} chart. ${points.length} saved results, latest ${Math.round(last.value * 10) / 10} ${unit}.`} />
              <View style={styles.axis}>
                <Text style={[typography.label, { color: t.textMuted }]}>{formatDateTime(points[0].at)}</Text>
                <Text style={[typography.label, { color: t.textMuted }]}>{formatDateTime(last.at)}</Text>
              </View>
            </>
          ) : (
            <Text style={[typography.body, { color: t.textMuted }]}>One saved result is a single point. Save another to see a trend.</Text>
          )}
          <Text style={[typography.label, { color: t.textMuted, marginTop: spacing.sm }]}>Each point is a real saved result at its real time. Results without this value are left out, and no line crosses a gap of more than 7 days.</Text>
        </>
      )}
    </InfoCard>
  );
}

function SnapRow({ s, selected, onPress }: { s: GpsSnapshot; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`Saved GPS result ${formatDateTime(s.at)}`} onPress={onPress} style={[styles.sat, { borderColor: selected ? t.primary : t.border }]}>
      <Text style={[typography.heading, { color: t.text }]}>{formatDateTime(s.at)}</Text>
      <Text style={[typography.body, { color: t.text }]}>{`${s.inView ?? '?'} in view, ${s.used ?? '?'} used, ${s.fixObtained ? 'fix obtained' : 'no fix'}`}</Text>
    </Pressable>
  );
}

function SnapDetail({ s }: { s: GpsSnapshot }) {
  const t = useTheme();
  return (
    <View style={{ marginTop: spacing.md }}>
      <Text style={[typography.heading, { color: t.primary, marginBottom: spacing.xs }]}>Selected result</Text>
      <MetricRow label="Saved" value={formatDateTime(s.at)} />
      <MetricRow label="Session length" value={formatDuration(s.durationMs)} />
      <MetricRow label="In view / used" value={`${s.inView ?? 'Unavailable'} / ${s.used ?? 'Unavailable'}`} />
      <MetricRow label="Average C/N0" value={formatCn0(s.avgCn0)} />
      <MetricRow label="Strongest / weakest" value={`${formatCn0(s.strongestCn0)} / ${formatCn0(s.weakestCn0)}`} />
      <MetricRow label="Accuracy" value={formatAccuracy(s.accuracyM)} />
      <MetricRow label="Fix" value={s.fixObtained ? 'Obtained' : 'Not obtained'} />
      <MetricRow label="Time to first fix" value={s.ttffMs !== null ? formatDuration(s.ttffMs) : 'Unavailable'} />
      {s.reasons.map(r => (
        <Text key={r} style={[typography.label, { color: t.textMuted }]}>{r}</Text>
      ))}
    </View>
  );
}

/** Opens the analyzer full-screen over the tab bar (used by the Dashboard card). */
export function GpsAnalyzerModal({ visible, onClose, focused = true }: { visible: boolean; onClose: () => void; focused?: boolean }) {
  const t = useTheme();
  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={[styles.flex, { backgroundColor: t.background }]}>{visible ? <GpsAnalyzerTool onClose={onClose} focused={focused} /> : null}</View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { gap: spacing.md },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
  sat: { borderWidth: borderWidth.thin, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.sm },
});
