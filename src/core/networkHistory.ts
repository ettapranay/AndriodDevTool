import type { NetworkInfo } from '../native/networkInfo';
import { MAX_TS, MIN_TS } from './health';
import { describeConnection, ConnectionType, Diagnostics, reachability, Reachability, SpeedTest, wifiView } from './networkAnalyzer';

/**
 * Network history: pure logic. A snapshot is the connection state at one moment plus the results of any tests the user ran.
 * It holds no SSID, BSSID, MAC address, IP address, DNS address, or anything about what the phone browsed. Missing values
 * are stored as null together with the reasons.
 */

export const NETWORK_HISTORY_LIMIT = 100;
/** Two snapshots closer than this are treated as an accidental double tap. */
export const MIN_GAP_MS = 10_000;
/** A chart never draws a line across a gap longer than this. */
export const NETWORK_LINE_JOIN_MAX_GAP_MS = 7 * 24 * 3_600_000;
const MAX_SCAN = 1000;

export type NetworkSource = 'manual' | 'diagnostics' | 'speed';

export type NetworkSnapshot = {
  id: string;
  at: number;
  source: NetworkSource;
  connection: ConnectionType;
  reachability: Reachability;
  rssiDbm: number | null;
  linkSpeedMbps: number | null;
  frequencyMhz: number | null;
  latency: { medianMs: number | null; minMs: number | null; maxMs: number | null; sent: number; lost: number } | null;
  dns: { ok: boolean; durationMs: number | null; error: string | null } | null;
  gateway: { answered: boolean | null } | null;
  speed: { downloadMbps: number | null; uploadMbps: number | null; downloadBytes: number; uploadBytes: number } | null;
  changedDuringRun: boolean;
  /** Why values are missing, in plain words. */
  reasons: string[];
};

const CONNECTIONS: ConnectionType[] = ['wifi', 'cellular', 'ethernet', 'vpn', 'other', 'none', 'unknown'];
const REACHABILITIES: Reachability[] = ['disconnected', 'localOnly', 'internet', 'notValidated', 'unknown', 'unreadable'];
const SOURCES: NetworkSource[] = ['manual', 'diagnostics', 'speed'];

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const validTime = (at: unknown): at is number => isNum(at) && at >= MIN_TS && at <= MAX_TS;
const numIn = (n: unknown, lo: number, hi: number): number | null => (isNum(n) && n >= lo && n <= hi ? n : null);
const byNewest = (a: NetworkSnapshot, b: NetworkSnapshot) => b.at - a.at;

let counter = 0;
export const newNetworkId = (at: number): string => `nw${at.toString(36)}-${(counter++ % 1296).toString(36)}`;

export function buildNetworkSnapshot(input: {
  at: number;
  source: NetworkSource;
  info: NetworkInfo | null;
  diagnostics?: Diagnostics | null;
  speed?: SpeedTest | null;
}): NetworkSnapshot | null {
  const { at, source, info, diagnostics, speed } = input;
  if (!validTime(at)) return null;
  const conn = describeConnection(info);
  const wifi = wifiView(info);
  const reasons: string[] = [];
  if (!info) reasons.push('The network state could not be read.');
  else if (conn.type === 'wifi' || conn.type === 'vpn') for (const r of wifi?.reasons ?? []) reasons.push(r);
  else if (conn.type !== 'none') reasons.push('Wi-Fi values are not available because the phone is not on Wi-Fi.');
  const lat = diagnostics?.latency;
  return sanitizeNetworkSnapshot({
    id: newNetworkId(at),
    at,
    source,
    connection: conn.type,
    reachability: reachability(info),
    rssiDbm: wifi?.rssiDbm ?? null,
    linkSpeedMbps: wifi?.linkSpeedMbps ?? null,
    frequencyMhz: wifi?.frequencyMhz ?? null,
    latency: lat && lat.received > 0 ? { medianMs: lat.medianMs, minMs: lat.minMs, maxMs: lat.maxMs, sent: lat.sent, lost: lat.lost } : lat ? { medianMs: null, minMs: null, maxMs: null, sent: lat.sent, lost: lat.lost } : null,
    dns: diagnostics?.dns ? { ok: diagnostics.dns.ok, durationMs: diagnostics.dns.durationMs, error: diagnostics.dns.error } : null,
    gateway: diagnostics?.gateway ? { answered: diagnostics.gateway.answered } : null,
    speed: speed ? { downloadMbps: speed.download?.mbps ?? null, uploadMbps: speed.upload?.mbps ?? null, downloadBytes: speed.download?.bytes ?? 0, uploadBytes: speed.upload?.bytes ?? 0 } : null,
    changedDuringRun: Boolean(diagnostics?.changedDuringRun || speed?.changedDuringRun),
    reasons,
  });
}

/** Checks one saved record. Never throws. Out-of-range numbers are rejected (set to null), never clamped. */
export function sanitizeNetworkSnapshot(raw: unknown): NetworkSnapshot | null {
  try {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== 'string' || r.id.length === 0 || r.id.length > 64) return null;
    if (!validTime(r.at)) return null;
    const conn = CONNECTIONS.includes(r.connection as ConnectionType) ? (r.connection as ConnectionType) : 'unknown';
    const reach = REACHABILITIES.includes(r.reachability as Reachability) ? (r.reachability as Reachability) : 'unknown';
    const lat = r.latency && typeof r.latency === 'object' ? (r.latency as Record<string, unknown>) : null;
    const dns = r.dns && typeof r.dns === 'object' ? (r.dns as Record<string, unknown>) : null;
    const gw = r.gateway && typeof r.gateway === 'object' ? (r.gateway as Record<string, unknown>) : null;
    const sp = r.speed && typeof r.speed === 'object' ? (r.speed as Record<string, unknown>) : null;
    const reasons = Array.isArray(r.reasons) ? r.reasons.filter((x): x is string => typeof x === 'string').slice(0, 6).map(x => x.slice(0, 200)) : [];
    const sent = lat ? numIn(lat.sent, 0, 100) : null;
    const lost = lat ? numIn(lat.lost, 0, 100) : null;
    return {
      id: r.id,
      at: r.at,
      source: SOURCES.includes(r.source as NetworkSource) ? (r.source as NetworkSource) : 'manual',
      connection: conn,
      reachability: reach,
      rssiDbm: numIn(r.rssiDbm, -126, -1),
      linkSpeedMbps: numIn(r.linkSpeedMbps, 1, 100_000),
      frequencyMhz: numIn(r.frequencyMhz, 1000, 8000),
      latency: lat && sent !== null && lost !== null ? { medianMs: numIn(lat.medianMs, 0, 120_000), minMs: numIn(lat.minMs, 0, 120_000), maxMs: numIn(lat.maxMs, 0, 120_000), sent, lost } : null,
      dns: dns && typeof dns.ok === 'boolean' ? { ok: dns.ok, durationMs: numIn(dns.durationMs, 0, 120_000), error: typeof dns.error === 'string' ? dns.error.slice(0, 40) : null } : null,
      gateway: gw ? { answered: typeof gw.answered === 'boolean' ? gw.answered : null } : null,
      speed: sp ? { downloadMbps: numIn(sp.downloadMbps, 0, 100_000), uploadMbps: numIn(sp.uploadMbps, 0, 100_000), downloadBytes: numIn(sp.downloadBytes, 0, 1e10) ?? 0, uploadBytes: numIn(sp.uploadBytes, 0, 1e10) ?? 0 } : null,
      changedDuringRun: r.changedDuringRun === true,
      reasons,
    };
  } catch {
    return null;
  }
}

export function sanitizeNetworkHistory(raw: unknown): NetworkSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const out: NetworkSnapshot[] = [];
  const ids = new Set<string>();
  const times = new Set<number>();
  const n = Math.min(raw.length, MAX_SCAN);
  for (let i = 0; i < n; i++) {
    const s = sanitizeNetworkSnapshot(raw[i]);
    if (!s || ids.has(s.id) || times.has(s.at)) continue;
    ids.add(s.id);
    times.add(s.at);
    out.push(s);
  }
  return out.sort(byNewest).slice(0, NETWORK_HISTORY_LIMIT);
}

export type NetworkAppendResult =
  | { added: true; list: NetworkSnapshot[] }
  | { added: false; list: NetworkSnapshot[]; reason: 'invalid' | 'duplicate' | 'tooSoon' | 'tooOld' };

/** Newest first, at most 100. Refused (list unchanged): invalid, same time or id, or within 10 s of a saved one. */
export function appendNetworkSnapshot(list: NetworkSnapshot[], snap: NetworkSnapshot): NetworkAppendResult {
  const clean = sanitizeNetworkSnapshot(snap);
  if (!clean) return { added: false, list, reason: 'invalid' };
  if (list.some(s => s.at === clean.at || s.id === clean.id)) return { added: false, list, reason: 'duplicate' };
  if (list.some(s => Math.abs(s.at - clean.at) < MIN_GAP_MS)) return { added: false, list, reason: 'tooSoon' };
  const next = [...list, clean].sort(byNewest).slice(0, NETWORK_HISTORY_LIMIT);
  return next.includes(clean) ? { added: true, list: next } : { added: false, list, reason: 'tooOld' };
}

export type NetworkMetric = 'rssiDbm' | 'linkSpeedMbps' | 'latencyMs';

/** Chart points, oldest first, from real observations only. A snapshot without that value is left out, not filled in. */
export function networkPoints(list: NetworkSnapshot[], metric: NetworkMetric, now: number): { at: number; value: number }[] {
  const out: { at: number; value: number }[] = [];
  for (const s of [...list].sort((a, b) => a.at - b.at)) {
    if (s.at > now) continue;
    const v = metric === 'latencyMs' ? s.latency?.medianMs ?? null : s[metric];
    if (v !== null && v !== undefined) out.push({ at: s.at, value: v });
  }
  return out;
}
