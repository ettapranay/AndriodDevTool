import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { InfoCard } from '../../components/InfoCard';
import { MetricRow } from '../../components/MetricRow';
import { SignalBars } from '../../components/SignalBars';
import {
  connectionLabel,
  formatKbps,
  formatLease,
  prefixToMask,
  signalBars,
  signalPercent,
  simStateLabel,
  wifiBand,
  wifiChannel,
  wifiStandardLabel,
} from '../../core/network';
import { fromNullable, Readable, unavailable } from '../../core/readable';
import { RevealState, useNetworkMonitor, useWifiIdentityReveal } from '../../hooks/useNetworkMonitor';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, spacing, typography } from '../../theme/tokens';
import { useSettingsStore } from '../../store/settingsStore';

const PENDING: Readable<string> = unavailable('notReported');

export function NetworkTab({ active }: { active: boolean }) {
  const refreshMs = useSettingsStore(s => s.refreshMs);
  const t = useTheme();
  const { info, error } = useNetworkMonitor(refreshMs, active);
  const identity = useWifiIdentityReveal(active);

  if (error && !info) {
    return (
      <InfoCard title="Could not read network information">
        <Text style={[typography.body, { color: t.danger }]}>{error}</Text>
      </InfoCard>
    );
  }
  if (!info) {
    return (
      <InfoCard title="Network">
        <Text style={[typography.body, { color: t.textMuted }]}>Reading network...</Text>
      </InfoCard>
    );
  }

  const wifi = info.wifi;
  const pct = signalPercent(wifi?.rssiDbm ?? null);
  const label = connectionLabel(info.connected, info.transports);
  const link = info.link;
  const standard = wifiStandardLabel(wifi?.standard ?? null);
  const cell = info.cellular;

  return (
    <>
      <InfoCard title="Connection">
        <View style={styles.summary}>
          {info.onWifi ? <SignalBars bars={signalBars(pct)} size={72} /> : null}
          <View style={styles.summaryText}>
            <Text style={[typography.title, { color: t.primary }]}>{label}</Text>
            {info.onWifi && wifi?.linkSpeedMbps != null ? (
              <Text style={[typography.heading, { color: t.text }]}>{wifi.linkSpeedMbps} Mbps</Text>
            ) : null}
            {info.onWifi && standard ? (
              <Text style={[typography.body, { color: t.textMuted }]}>{standard}</Text>
            ) : null}
            {info.onWifi && pct != null && wifi?.rssiDbm != null ? (
              <Text style={[typography.body, { color: t.textMuted }]}>
                {pct}%  ·  {wifi.rssiDbm} dBm
              </Text>
            ) : null}
            {!info.connected && info.airplaneMode ? (
              <Text style={[typography.body, { color: t.textMuted }]}>Airplane mode is on</Text>
            ) : null}
          </View>
        </View>
      </InfoCard>

      {info.onWifi && wifi ? (
        <InfoCard title="Wi-Fi">
          <MetricRow label="Status" value="Connected" />
          <RevealRow label="Network name (SSID)" value={identity.state.kind === 'shown' ? identity.state.ssid : null} state={identity.state} onShow={identity.reveal} onHide={identity.hide} />
          <RevealRow label="Access point (BSSID)" value={identity.state.kind === 'shown' ? identity.state.bssid : null} state={identity.state} onShow={identity.reveal} onHide={identity.hide} />
          <MetricRow label="Link speed" value={fromNullable(wifi.linkSpeedMbps != null ? `${wifi.linkSpeedMbps} Mbps` : null)} />
          <MetricRow label="Receive speed" value={fromNullable(wifi.rxSpeedMbps != null ? `${wifi.rxSpeedMbps} Mbps` : null, 'requiresNewerAndroid')} />
          <MetricRow label="Transmit speed" value={fromNullable(wifi.txSpeedMbps != null ? `${wifi.txSpeedMbps} Mbps` : null, 'requiresNewerAndroid')} />
          <MetricRow label="Signal strength" value={fromNullable(wifi.rssiDbm != null ? `${wifi.rssiDbm} dBm` : null)} />
          <MetricRow label="Frequency" value={fromNullable(wifi.frequencyMhz != null ? `${wifi.frequencyMhz} MHz` : null)} />
          <MetricRow label="Band" value={fromNullable(wifiBand(wifi.frequencyMhz))} />
          <MetricRow label="Channel" value={fromNullable(wifiChannel(wifi.frequencyMhz) != null ? String(wifiChannel(wifi.frequencyMhz)) : null)} />
          <MetricRow label="Standard" value={fromNullable(standard, 'requiresNewerAndroid')} />
          <MetricRow label="Channel width" value={unavailable('restrictedByAndroid')} />
          {identity.state.kind !== 'hidden' && identity.state.kind !== 'shown' && identity.state.kind !== 'loading' ? (
            <Text style={[typography.label, styles.note, { color: t.warning }]}>{revealMessage(identity.state)}</Text>
          ) : null}
          <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
            The network name and access-point address are hidden until you tap Show. Android only
            shares them with apps that have the location permission, so the app asks at that
            moment. They are never saved, and they hide again when you leave this tab.
          </Text>
        </InfoCard>
      ) : (
        <InfoCard title="Wi-Fi">
          <MetricRow label="Status" value={info.wifiEnabled ? 'On, not connected' : 'Off'} />
        </InfoCard>
      )}

      {link ? (
        <InfoCard title="IP configuration">
          <MetricRow label="Interface" value={fromNullable(link.interfaceName)} />
          <MetricRow label="IPv4 address" value={fromNullable(link.ipv4[0] ?? null, 'notReported')} />
          <MetricRow label="Subnet mask" value={fromNullable(prefixToMask(link.ipv4Prefix), 'notReported')} />
          <MetricRow label="Gateway" value={fromNullable(link.gatewayV4 ?? link.gatewayV6, 'notReported')} />
          {link.ipv6.map((a, i) => (
            <MetricRow key={a} label={i === 0 ? 'IPv6 address' : ''} value={a} />
          ))}
          {link.dns.map((d, i) => (
            <MetricRow key={d} label={`DNS ${i + 1}`} value={d} />
          ))}
          <MetricRow
            label="Private DNS"
            value={
              link.privateDnsActive == null
                ? unavailable('requiresNewerAndroid')
                : link.privateDnsActive
                  ? link.privateDnsName ?? 'On (automatic)'
                  : 'Off'
            }
          />
          <MetricRow label="MTU" value={fromNullable(link.mtu != null ? String(link.mtu) : null, 'notReported')} />
          {wifi ? (
            <>
              <MetricRow label="DHCP server" value={fromNullable(wifi.dhcpServer, 'notReported')} />
              <MetricRow label="DHCP lease" value={fromNullable(formatLease(wifi.dhcpLeaseSeconds), 'notReported')} />
            </>
          ) : null}
          <MetricRow label="HTTP proxy" value={link.hasProxy ? 'Configured' : 'None'} />
        </InfoCard>
      ) : null}

      <InfoCard title="Connection details">
        <MetricRow label="Internet access" value={info.connected ? (info.validated ? 'Verified' : info.hasInternet ? 'Not verified' : 'No') : PENDING} />
        <MetricRow label="Metered" value={info.connected ? (info.metered ? 'Yes' : 'No') : PENDING} />
        <MetricRow label="VPN" value={info.transports.includes('vpn') ? 'Active' : 'Not active'} />
        <MetricRow label="Estimated downstream" value={fromNullable(formatKbps(info.estDownKbps), 'notReported')} />
        <MetricRow label="Estimated upstream" value={fromNullable(formatKbps(info.estUpKbps), 'notReported')} />
        <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
          Estimated speeds are the system's capacity guess for this connection, not a speed test.
        </Text>
      </InfoCard>

      {cell ? (
        <InfoCard title="Mobile network">
          <MetricRow label="SIM" value={simStateLabel(cell.simState)} />
          <MetricRow label="Operator" value={fromNullable(cell.operatorName ?? cell.simOperatorName, 'notReported')} />
          <MetricRow label="MCC / MNC" value={fromNullable(cell.mcc && cell.mnc ? `${cell.mcc} / ${cell.mnc}` : null, 'notReported')} />
          <MetricRow label="Country" value={fromNullable(cell.countryIso ? cell.countryIso.toUpperCase() : null, 'notReported')} />
          <MetricRow label="Roaming" value={cell.roaming ? 'Yes' : 'No'} />
          <MetricRow
            label="Signal"
            value={fromNullable(cell.signalLevel != null ? `${cell.signalLevel} of 4 bars` : null, 'permissionRequired')}
          />
          <MetricRow label="Network type (4G/5G)" value={unavailable('permissionRequired')} />
          <Text style={[typography.label, styles.note, { color: t.textMuted }]}>
            The network generation needs the phone permission, which this app does not request. No
            phone number, IMEI or SIM serial is ever read.
          </Text>
        </InfoCard>
      ) : (
        <InfoCard title="Mobile network">
          <MetricRow label="Cellular radio" value={unavailable('notSupportedByHardware')} />
        </InfoCard>
      )}

      <Text style={[typography.label, styles.footer, { color: t.textMuted }]}>
        All values are read on this phone. This app does not send any network data anywhere and does
        not look up your public IP address.
      </Text>
    </>
  );
}

function revealMessage(s: RevealState): string {
  switch (s.kind) {
    case 'permissionDenied':
      return 'Precise location was not allowed, so the name cannot be shown (Android shares it only with apps that have precise location). You can allow it in the phone\'s app settings.';
    case 'locationOff':
      return 'Turn on Location in the phone\'s quick settings: Android hides the Wi-Fi name while Location is off.';
    default:
      return 'Android did not provide the Wi-Fi name for this network.';
  }
}

function RevealRow({
  label,
  value,
  state,
  onShow,
  onHide,
}: {
  label: string;
  value: string | null;
  state: RevealState;
  onShow: () => void;
  onHide: () => void;
}) {
  const t = useTheme();
  const shown = state.kind === 'shown';
  return (
    <View style={styles.revealRow}>
      <Text style={[typography.body, styles.revealLabel, { color: t.textMuted }]}>{label}</Text>
      <View style={styles.revealValue}>
        {shown ? (
          <>
            <Text style={[typography.body, { color: t.text, fontWeight: '600' }]} selectable>
              {value ?? 'Not provided'}
            </Text>
            <Pressable accessibilityRole="button" onPress={onHide} hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }}>
              <Text style={[typography.label, { color: t.primary }]}>HIDE</Text>
            </Pressable>
          </>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Show ${label}`}
            onPress={onShow}
            disabled={state.kind === 'loading'}
            hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
            style={[styles.showButton, { backgroundColor: t.surfaceAlt }]}>
            <Text style={[typography.label, { color: t.primary }]}>
              {state.kind === 'loading' ? '...' : 'SHOW'}
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  summaryText: { flex: 1, gap: 2 },
  note: { marginTop: spacing.sm },
  footer: { textAlign: 'center', marginTop: spacing.sm },
  revealRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: spacing.xs + 2 },
  revealLabel: { flex: 1 },
  revealValue: { flex: 1.3, alignItems: 'flex-end', gap: 2 },
  showButton: { paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radius.pill },
});
