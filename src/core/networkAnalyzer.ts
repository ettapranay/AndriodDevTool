import type { NetworkInfo, Transport } from '../native/networkInfo';
import type { DnsRaw, DownloadRaw, GatewayRaw, LatencyRaw, TestError, UploadRaw } from '../native/networkTest';
import { signalPercent, wifiBand, wifiChannel, WifiBand } from './network';

/**
 * Network Analyzer: pure logic. Nothing here reads hardware, touches the network, or calls Date.now().
 * Every function takes the readings it needs and returns plain values, with "unavailable" kept distinct from "failed".
 */

// ---- the tests the user can start (one place, so the screen, the confirmation text and the docs cannot disagree) ----------

export const TEST_ENDPOINTS = {
  /** IANA reserves this name for documentation and testing, so nobody's browsing is involved. */
  dnsHost: 'example.com',
  /** Cloudflare's public DNS address. A TCP connection is opened and closed; no data is sent. Used by name-free latency probes. */
  latencyIp: '1.1.1.1',
  latencyPort: 443,
  latencyCount: 5,
  latencyTimeoutMs: 3000,
  dnsTimeoutMs: 4000,
  gatewayTimeoutMs: 1500,
  /** Cloudflare's public speed-test service. */
  downloadUrl: 'https://speed.cloudflare.com/__down?bytes=5000000',
  uploadUrl: 'https://speed.cloudflare.com/__up',
  downloadBytes: 5_000_000,
  uploadBytes: 2_000_000,
  maxTransferMs: 8000,
} as const;

/** Worst-case data used by the speed test, for the confirmation text. */
export const SPEED_TEST_MAX_BYTES = TEST_ENDPOINTS.downloadBytes + TEST_ENDPOINTS.uploadBytes;

// ---- connection --------------------------------------------------------------------------------------------------------

export type ConnectionType = 'wifi' | 'cellular' | 'ethernet' | 'vpn' | 'other' | 'none' | 'unknown';

export const CONNECTION_TYPE_LABEL: Record<ConnectionType, string> = {
  wifi: 'Wi-Fi',
  cellular: 'Mobile data',
  ethernet: 'Ethernet',
  vpn: 'VPN',
  other: 'Other',
  none: 'None',
  unknown: 'Unknown',
};

const TRANSPORT_NAME: Record<Transport, string> = { wifi: 'Wi-Fi', cellular: 'Mobile data', ethernet: 'Ethernet', bluetooth: 'Bluetooth', vpn: 'VPN' };

/**
 * Describes the active connection. A VPN is reported as the connection type (it is what apps use) while the
 * transports underneath it are still listed. null info means the reading failed: "unknown", never "none".
 */
export function describeConnection(info: NetworkInfo | null | undefined): { type: ConnectionType; label: string; transports: string[]; multiple: boolean } {
  if (!info || typeof info !== 'object') return { type: 'unknown', label: CONNECTION_TYPE_LABEL.unknown, transports: [], multiple: false };
  const transports = Array.isArray(info.transports) ? info.transports.filter((t): t is Transport => t in TRANSPORT_NAME) : [];
  if (!info.connected) return { type: 'none', label: CONNECTION_TYPE_LABEL.none, transports: [], multiple: false };
  const names = transports.map(t => TRANSPORT_NAME[t]);
  let type: ConnectionType;
  if (transports.includes('vpn')) type = 'vpn';
  else if (transports.includes('wifi')) type = 'wifi';
  else if (transports.includes('ethernet')) type = 'ethernet';
  else if (transports.includes('cellular')) type = 'cellular';
  else type = transports.length ? 'other' : 'unknown';
  const under = transports.filter(t => t !== 'vpn').map(t => TRANSPORT_NAME[t]);
  const label = type === 'vpn' && under.length ? `VPN over ${under.join(' + ')}` : type === 'other' ? names.join(' + ') || 'Other' : CONNECTION_TYPE_LABEL[type];
  return { type, label, transports: names, multiple: transports.length > 1 };
}

/**
 * What the phone can honestly say about reaching the internet. "Connected" is never turned into "internet works":
 *  - internet: Android itself checked and the internet was reachable (its own validation, not this app's test)
 *  - notValidated: connected and the network offers internet, but Android has NOT confirmed it (it may be a sign-in page, or still checking)
 *  - localOnly: connected, but the network does not offer internet at all
 *  - unknown: connected, but this phone did not say whether it was validated
 */
export type Reachability = 'disconnected' | 'localOnly' | 'internet' | 'notValidated' | 'unknown' | 'unreadable';

export function reachability(info: NetworkInfo | null | undefined): Reachability {
  if (!info || typeof info !== 'object') return 'unreadable';
  if (!info.connected) return 'disconnected';
  if (info.hasInternet === false) return 'localOnly';
  if (info.hasInternet === undefined && info.validated === undefined) return 'unknown';
  if (info.validated === true) return 'internet';
  if (info.validated === false) return 'notValidated';
  return 'unknown';
}

export const REACHABILITY_LABEL: Record<Reachability, string> = {
  disconnected: 'Not connected',
  localOnly: 'Connected to a network without internet access (local network only)',
  internet: 'Internet access confirmed by Android',
  notValidated: 'Connected, but Android has not confirmed internet access',
  unknown: 'Connected, internet status not reported by this phone',
  unreadable: 'Network state could not be read',
};

/** A key that changes when the active network changes (another network, interface or address). Never stored. */
export function networkKey(info: NetworkInfo | null | undefined): string | null {
  if (!info || !info.connected) return null;
  const t = [...(info.transports ?? [])].sort().join('+');
  return [info.networkId ?? '', t, info.link?.interfaceName ?? '', info.link?.ipv4?.[0] ?? '', info.link?.gatewayV4 ?? ''].join('|');
}

// ---- Wi-Fi ---------------------------------------------------------------------------------------------------------

/** Signal quality bands, from RSSI in dBm. These are this app's documented thresholds, not an Android standard. */
export type SignalQuality = 'excellent' | 'good' | 'fair' | 'weak' | 'poor';
export const SIGNAL_THRESHOLDS = { excellent: -50, good: -60, fair: -70, weak: -80 } as const;
export const SIGNAL_QUALITY_LABEL: Record<SignalQuality, string> = { excellent: 'Excellent', good: 'Good', fair: 'Fair', weak: 'Weak', poor: 'Poor' };

/** A believable Wi-Fi RSSI is between -127 and 0. Anything else (0, positive, -127, NaN) is "not reported", never a quality. */
export function validRssi(rssi: unknown): rssi is number {
  return typeof rssi === 'number' && Number.isFinite(rssi) && rssi < 0 && rssi > -127;
}

export function signalQuality(rssi: number | null | undefined): SignalQuality | null {
  if (!validRssi(rssi)) return null;
  if (rssi >= SIGNAL_THRESHOLDS.excellent) return 'excellent';
  if (rssi >= SIGNAL_THRESHOLDS.good) return 'good';
  if (rssi >= SIGNAL_THRESHOLDS.fair) return 'fair';
  if (rssi >= SIGNAL_THRESHOLDS.weak) return 'weak';
  return 'poor';
}

const SECURITY_LABEL: Record<string, string> = {
  open: 'Open (no password)',
  wep: 'WEP (obsolete)',
  'wpa-psk': 'WPA/WPA2 Personal',
  'wpa3-sae': 'WPA3 Personal',
  enterprise: 'WPA/WPA2 Enterprise',
  'wpa3-enterprise': 'WPA3 Enterprise',
  owe: 'Enhanced Open (OWE)',
  wapi: 'WAPI',
};
export const securityLabel = (id: string | null | undefined): string | null => (id && SECURITY_LABEL[id]) || null;

export type WifiView = {
  enabled: boolean;
  connected: boolean;
  rssiDbm: number | null;
  quality: SignalQuality | null;
  percent: number | null;
  linkSpeedMbps: number | null;
  rxSpeedMbps: number | null;
  txSpeedMbps: number | null;
  frequencyMhz: number | null;
  band: WifiBand | null;
  channel: number | null;
  security: string | null;
  standard: number | null;
  /** Why a group of values is missing, in plain words. Empty when nothing is missing. */
  reasons: string[];
};

const posOrNull = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null);

export function wifiView(info: NetworkInfo | null | undefined): WifiView | null {
  if (!info || typeof info !== 'object') return null;
  const reasons: string[] = [];
  const w = info.wifi ?? null;
  const connected = info.onWifi === true;
  if (!info.wifiEnabled) reasons.push('Wi-Fi is switched off, so there is nothing to measure.');
  else if (!connected) reasons.push('The phone is not using Wi-Fi right now, so there are no Wi-Fi link values.');
  else if (!w) reasons.push('Android did not share the Wi-Fi link details with apps.');
  const rssi = connected && validRssi(w?.rssiDbm) ? w!.rssiDbm : null;
  if (connected && w && rssi === null) reasons.push('Android did not report a usable signal strength (RSSI).');
  const freq = connected ? posOrNull(w?.frequencyMhz) : null;
  const security = connected ? w?.security ?? null : null;
  if (connected && w && security === null) reasons.push('The security type is only reported on Android 12 and later, and is not named for some network kinds.');
  return {
    enabled: info.wifiEnabled === true,
    connected,
    rssiDbm: rssi,
    quality: signalQuality(rssi),
    percent: signalPercent(rssi),
    linkSpeedMbps: connected ? posOrNull(w?.linkSpeedMbps) : null,
    rxSpeedMbps: connected ? posOrNull(w?.rxSpeedMbps) : null,
    txSpeedMbps: connected ? posOrNull(w?.txSpeedMbps) : null,
    frequencyMhz: freq,
    band: wifiBand(freq),
    channel: wifiChannel(freq),
    security,
    standard: connected ? posOrNull(w?.standard) : null,
    reasons,
  };
}

// ---- addresses -------------------------------------------------------------------------------------------------------

export type AddressKind = 'private' | 'shared' | 'linkLocal' | 'loopback' | 'uniqueLocal' | 'other' | 'invalid';

const V4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/**
 * Classifies an address only by its range. "other" means "not in a private or reserved range", NOT "publicly reachable":
 * a local address says nothing about whether anyone can connect to it.
 */
export function classifyAddress(ip: string | null | undefined): AddressKind {
  if (typeof ip !== 'string') return 'invalid';
  const m = V4.exec(ip.trim());
  if (m) {
    const o = m.slice(1).map(Number);
    if (o.some(n => n > 255)) return 'invalid';
    const [a, b] = o;
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'private';
    if (a === 100 && b >= 64 && b <= 127) return 'shared';
    if (a === 169 && b === 254) return 'linkLocal';
    if (a === 127) return 'loopback';
    return 'other';
  }
  const v6 = ip.trim().toLowerCase();
  if (!/^[0-9a-f:]+$/.test(v6) || !v6.includes(':')) return 'invalid';
  if (v6 === '::1') return 'loopback';
  const first = parseInt(v6.split(':')[0] || '0', 16);
  if (Number.isNaN(first)) return 'invalid';
  if (first >= 0xfe80 && first <= 0xfebf) return 'linkLocal'; // fe80::/10
  if (first >= 0xfc00 && first <= 0xfdff) return 'uniqueLocal'; // fc00::/7
  return 'other';
}

export const ADDRESS_KIND_LABEL: Record<AddressKind, string> = {
  private: 'private (local network)',
  shared: 'shared carrier-grade address',
  linkLocal: 'link-local (this network only)',
  loopback: 'loopback',
  uniqueLocal: 'unique local (private)',
  other: 'not a private or reserved range',
  invalid: 'not a valid address',
};

export type AddressView = {
  interfaceName: string | null;
  ipv4: { address: string; kind: AddressKind }[];
  ipv6: { address: string; kind: AddressKind }[];
  ipv4Prefix: number | null;
  gatewayV4: string | null;
  gatewayV6: string | null;
  dns: { address: string; kind: AddressKind }[];
  privateDns: string | null;
  hasProxy: boolean;
  mtu: number | null;
  /** Why something is missing. */
  reasons: string[];
};

/** Addresses of the ACTIVE network only (Android's own link properties). Other interfaces are never listed. */
export function addressView(info: NetworkInfo | null | undefined): AddressView | null {
  if (!info || !info.connected) return null;
  const l = info.link;
  const reasons: string[] = [];
  if (!l) {
    return { interfaceName: null, ipv4: [], ipv6: [], ipv4Prefix: null, gatewayV4: null, gatewayV6: null, dns: [], privateDns: null, hasProxy: false, mtu: null, reasons: ['Android did not share the network configuration with apps.'] };
  }
  const tag = (list: unknown) => (Array.isArray(list) ? list.filter((a): a is string => typeof a === 'string' && a.length > 0) : []).map(address => ({ address, kind: classifyAddress(address) }));
  const ipv4 = tag(l.ipv4);
  const ipv6 = tag(l.ipv6);
  const dns = tag(l.dns);
  if (!ipv4.length) reasons.push('No IPv4 address on this network.');
  if (!ipv6.length) reasons.push('No IPv6 address on this network.');
  if (!dns.length) reasons.push('Android reported no DNS servers for this network.');
  if (!l.gatewayV4 && !l.gatewayV6) reasons.push('Android reported no default gateway for this network.');
  return {
    interfaceName: l.interfaceName ?? null,
    ipv4,
    ipv6,
    ipv4Prefix: typeof l.ipv4Prefix === 'number' ? l.ipv4Prefix : null,
    gatewayV4: l.gatewayV4 ?? null,
    gatewayV6: l.gatewayV6 ?? null,
    dns,
    privateDns: l.privateDnsActive ? (l.privateDnsName ?? 'on (automatic)') : null,
    hasProxy: l.hasProxy === true,
    mtu: typeof l.mtu === 'number' ? l.mtu : null,
    reasons,
  };
}

// ---- test results ------------------------------------------------------------------------------------------------------

export const ERROR_TEXT: Record<string, string> = {
  cancelled: 'Cancelled by you.',
  noNetwork: 'There is no active network.',
  permission: 'Android did not allow this app to use the network.',
  timeout: 'No answer within the time limit.',
  unknownHost: 'The name could not be resolved.',
  failed: 'The test could not complete.',
};
export function errorText(e: TestError | string | null | undefined): string {
  if (!e) return '';
  if (/^http\d+$/.test(e)) return `The server answered with an error (${e.slice(4)}).`;
  return ERROR_TEXT[e] ?? ERROR_TEXT.failed;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const finiteNonNeg = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

export type DnsResult = { host: string; ok: boolean; durationMs: number | null; addressCount: number | null; error: string | null };

export function dnsResult(host: string, raw: DnsRaw | null | undefined): DnsResult | null {
  if (!raw || raw.cancelled) return null;
  const ok = raw.ok === true && finiteNonNeg(raw.durationMs);
  return {
    host,
    ok,
    durationMs: ok ? round1(raw.durationMs as number) : null,
    addressCount: ok && finiteNonNeg(raw.addressCount) ? raw.addressCount : null,
    error: ok ? null : (raw.error ?? 'failed'),
  };
}

export type GatewayResult = { address: string; answered: boolean | null; durationMs: number | null; error: string | null };

/** A gateway that does not answer is NOT a failure (many routers ignore these probes), so `answered: false` is only "no answer". */
export function gatewayResult(address: string, raw: GatewayRaw | null | undefined): GatewayResult | null {
  if (!raw || raw.cancelled) return null;
  if (!raw.ok || typeof raw.reachable !== 'boolean') return { address, answered: null, durationMs: null, error: raw.error ?? 'failed' };
  return { address, answered: raw.reachable, durationMs: raw.reachable && finiteNonNeg(raw.durationMs) ? round1(raw.durationMs) : null, error: null };
}

export type LatencySummary = {
  endpoint: string;
  sent: number;
  received: number;
  lost: number;
  minMs: number | null;
  medianMs: number | null;
  maxMs: number | null;
  error: string | null;
};

export function latencySummary(endpoint: string, raw: LatencyRaw | null | undefined): LatencySummary | null {
  if (!raw || (raw.cancelled && !(raw.samples && raw.samples.length))) return null;
  if (!raw.ok || !Array.isArray(raw.samples)) return { endpoint, sent: 0, received: 0, lost: 0, minMs: null, medianMs: null, maxMs: null, error: raw.error ?? 'failed' };
  const good = raw.samples.filter(finiteNonNeg).sort((a, b) => a - b);
  const mid = Math.floor(good.length / 2);
  const median = good.length === 0 ? null : good.length % 2 ? good[mid] : (good[mid - 1] + good[mid]) / 2;
  return {
    endpoint,
    sent: raw.samples.length,
    received: good.length,
    lost: raw.samples.length - good.length,
    minMs: good.length ? round1(good[0]) : null,
    medianMs: median === null ? null : round1(median),
    maxMs: good.length ? round1(good[good.length - 1]) : null,
    error: null,
  };
}

/** A speed needs enough data and time to mean anything. Below these, the bytes are shown but no speed is claimed. */
export const MIN_SPEED_BYTES = 100_000;
export const MIN_SPEED_MS = 200;

export type SpeedDirection = {
  /** Bytes the test actually moved. */
  bytes: number;
  ms: number;
  /** Megabits per second, only when the sample was big and long enough. */
  mbps: number | null;
  complete: boolean;
  error: string | null;
};

export function mbpsOf(bytes: number, ms: number): number | null {
  if (!finiteNonNeg(bytes) || !finiteNonNeg(ms) || bytes < MIN_SPEED_BYTES || ms < MIN_SPEED_MS) return null;
  return round1((bytes * 8) / (ms * 1000));
}

export function downloadResult(raw: DownloadRaw | null | undefined): SpeedDirection | null {
  if (!raw || (raw.cancelled && !finiteNonNeg(raw.totalBytes))) return null;
  if (!raw.ok) return { bytes: finiteNonNeg(raw.totalBytes) ? raw.totalBytes : 0, ms: 0, mbps: null, complete: false, error: raw.error ?? 'failed' };
  const bytes = finiteNonNeg(raw.measuredBytes) ? raw.measuredBytes : 0;
  const ms = finiteNonNeg(raw.measuredMs) ? raw.measuredMs : 0;
  return { bytes: finiteNonNeg(raw.totalBytes) ? raw.totalBytes : bytes, ms: Math.round(ms), mbps: mbpsOf(bytes, ms), complete: raw.cancelled !== true, error: raw.cancelled ? 'cancelled' : null };
}

export function uploadResult(raw: UploadRaw | null | undefined): SpeedDirection | null {
  if (!raw || (raw.cancelled && !finiteNonNeg(raw.measuredBytes))) return null;
  if (!raw.ok) return { bytes: 0, ms: 0, mbps: null, complete: false, error: raw.error ?? 'failed' };
  const bytes = finiteNonNeg(raw.measuredBytes) ? raw.measuredBytes : 0;
  const ms = finiteNonNeg(raw.measuredMs) ? raw.measuredMs : 0;
  // an upload that stopped early has no server confirmation, so no speed is claimed from it
  const complete = raw.complete === true && raw.cancelled !== true;
  return { bytes, ms: Math.round(ms), mbps: complete ? mbpsOf(bytes, ms) : null, complete, error: raw.cancelled ? 'cancelled' : complete ? null : 'incomplete' };
}

export type Diagnostics = {
  at: number;
  connection: ConnectionType;
  reachability: Reachability;
  dns: DnsResult | null;
  gateway: GatewayResult | null;
  latency: LatencySummary | null;
  /** The active network changed while the tests were running, so the results may mix two networks. */
  changedDuringRun: boolean;
  cancelled: boolean;
};

export type SpeedTest = {
  at: number;
  endpoint: string;
  download: SpeedDirection | null;
  upload: SpeedDirection | null;
  changedDuringRun: boolean;
  cancelled: boolean;
};

export const formatMbps = (v: number | null): string => (v === null ? 'Unavailable' : `${v.toFixed(1)} Mbps`);
export const formatMs = (v: number | null): string => (v === null ? 'Unavailable' : `${v >= 100 ? Math.round(v) : v.toFixed(1)} ms`);
export function formatMB(bytes: number): string {
  return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.round(bytes / 1000)} kB`;
}
