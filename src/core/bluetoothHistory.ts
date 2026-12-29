import { ADAPTER_STATES, BtCheck, BtCheckId, CAPABILITY_IDS, CHECK_IDS, CHECK_RESULTS, CheckResult } from './bluetooth';
import { MAX_TS, MIN_TS } from './health';
import type { AdapterState, BluetoothStatus, CapabilityId } from '../native/bluetoothInfo';

/**
 * Bluetooth diagnostic history: pure logic. A snapshot holds the capability results and the check results only.
 * It never holds a hardware address, a device name, a scan result or any identifier: no field below could carry one.
 */

export const BLUETOOTH_HISTORY_LIMIT = 100;

export type BluetoothSnapshot = {
  id: string;
  at: number;
  sdk: number | null;
  featureBluetooth: boolean | null;
  featureBle: boolean | null;
  adapterPresent: boolean | null;
  state: AdapterState;
  /** true / false = Android said so while Bluetooth was on. null = not measured. */
  capabilities: Record<CapabilityId, boolean | null>;
  checks: Record<BtCheckId, CheckResult>;
};

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const validTime = (at: unknown): at is number => isNum(at) && at >= MIN_TS && at <= MAX_TS;
const boolOrNull = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
const byNewest = (a: BluetoothSnapshot, b: BluetoothSnapshot) => b.at - a.at;

let counter = 0;
export const newBluetoothId = (at: number): string => `bt${at.toString(36)}-${(counter++ % 1296).toString(36)}`;

/** Builds a snapshot from a finished diagnostic. Returns null when Android gave no status at all. */
export function buildBluetoothSnapshot(status: BluetoothStatus | null, checks: BtCheck[], at: number): BluetoothSnapshot | null {
  if (!status || !validTime(at)) return null;
  const results = {} as Record<BtCheckId, CheckResult>;
  for (const id of CHECK_IDS) results[id] = checks.find(c => c.id === id)?.result ?? 'notTested';
  const caps = {} as Record<CapabilityId, boolean | null>;
  for (const id of CAPABILITY_IDS) caps[id] = status.state === 'on' ? boolOrNull(status.capabilities?.[id]) : null;
  return sanitizeBluetoothSnapshot({
    id: newBluetoothId(at),
    at,
    sdk: status.sdk,
    featureBluetooth: status.featureBluetooth,
    featureBle: status.featureBle,
    adapterPresent: status.adapterPresent,
    state: status.state,
    capabilities: caps,
    checks: results,
  });
}

/** Checks one saved record. Never throws. Anything invalid rejects the record; unknown fields are dropped. */
export function sanitizeBluetoothSnapshot(raw: unknown): BluetoothSnapshot | null {
  try {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== 'string' || r.id.length === 0 || r.id.length > 64) return null;
    if (!validTime(r.at)) return null;
    if (typeof r.state !== 'string' || !ADAPTER_STATES.includes(r.state as AdapterState)) return null;
    if (!r.checks || typeof r.checks !== 'object') return null;
    const rc = r.checks as Record<string, unknown>;
    const checks = {} as Record<BtCheckId, CheckResult>;
    for (const id of CHECK_IDS) {
      if (typeof rc[id] !== 'string' || !CHECK_RESULTS.includes(rc[id] as CheckResult)) return null;
      checks[id] = rc[id] as CheckResult;
    }
    const rcap = r.capabilities && typeof r.capabilities === 'object' ? (r.capabilities as Record<string, unknown>) : {};
    const capabilities = {} as Record<CapabilityId, boolean | null>;
    for (const id of CAPABILITY_IDS) capabilities[id] = boolOrNull(rcap[id]);
    return {
      id: r.id,
      at: r.at,
      sdk: isNum(r.sdk) && r.sdk >= 1 && r.sdk <= 99 ? Math.floor(r.sdk) : null,
      featureBluetooth: boolOrNull(r.featureBluetooth),
      featureBle: boolOrNull(r.featureBle),
      adapterPresent: boolOrNull(r.adapterPresent),
      state: r.state as AdapterState,
      capabilities,
      checks,
    };
  } catch {
    return null;
  }
}

export function sanitizeBluetoothHistory(raw: unknown): BluetoothSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const out: BluetoothSnapshot[] = [];
  const ids = new Set<string>();
  const times = new Set<number>();
  const n = Math.min(raw.length, 1000);
  for (let i = 0; i < n; i++) {
    const s = sanitizeBluetoothSnapshot(raw[i]);
    if (!s || ids.has(s.id) || times.has(s.at)) continue;
    ids.add(s.id);
    times.add(s.at);
    out.push(s);
  }
  return out.sort(byNewest).slice(0, BLUETOOTH_HISTORY_LIMIT);
}

/** True when nothing the history shows has changed between two snapshots (id and time do not count). */
export function sameBluetoothState(a: BluetoothSnapshot, b: BluetoothSnapshot): boolean {
  if (a.state !== b.state || a.sdk !== b.sdk || a.featureBluetooth !== b.featureBluetooth || a.featureBle !== b.featureBle || a.adapterPresent !== b.adapterPresent) return false;
  return CAPABILITY_IDS.every(c => a.capabilities[c] === b.capabilities[c]) && CHECK_IDS.every(c => a.checks[c] === b.checks[c]);
}

export type BluetoothAppendResult =
  | { added: true; list: BluetoothSnapshot[] }
  | { added: false; list: BluetoothSnapshot[]; reason: 'invalid' | 'duplicate' | 'unchanged' | 'tooOld' };

export function appendBluetoothSnapshot(list: BluetoothSnapshot[], snap: BluetoothSnapshot): BluetoothAppendResult {
  const clean = sanitizeBluetoothSnapshot(snap);
  if (!clean) return { added: false, list, reason: 'invalid' };
  if (list.some(s => s.at === clean.at || s.id === clean.id)) return { added: false, list, reason: 'duplicate' };
  // No meaningful change since the newest record: nothing is added.
  const newest = [...list].sort(byNewest)[0];
  if (newest && newest.at <= clean.at && sameBluetoothState(newest, clean)) return { added: false, list, reason: 'unchanged' };
  const next = [...list, clean].sort(byNewest).slice(0, BLUETOOTH_HISTORY_LIMIT);
  return next.includes(clean) ? { added: true, list: next } : { added: false, list, reason: 'tooOld' };
}

/** How many of the eight checks passed in a snapshot, and how many were tested at all. */
export function checkTally(s: BluetoothSnapshot): { passed: number; tested: number } {
  const vals = CHECK_IDS.map(id => s.checks[id]);
  return { passed: vals.filter(v => v === 'passed').length, tested: vals.filter(v => v !== 'notTested').length };
}
