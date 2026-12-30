import { MAX_TS, MIN_TS } from './health';
import { NFC_CHECK_IDS, NFC_CHECK_RESULTS, NFC_STATES, NfcCheck, NfcCheckId, NfcCheckResult } from './nfc';
import type { NfcState, NfcStatus } from '../native/nfcInfo';

/**
 * NFC diagnostic history: pure logic. A snapshot holds capability and check results only. It never holds a tag
 * identifier, a serial number, a technology list, a tag name, a payload or any personal data: no field below could carry one.
 */

export const NFC_HISTORY_LIMIT = 100;

export type NfcSnapshot = {
  id: string;
  at: number;
  sdk: number | null;
  featureNfc: boolean | null;
  featureHce: boolean | null;
  adapterPresent: boolean | null;
  state: NfcState;
  secureNfcSupported: boolean | null;
  readerOptionSupported: boolean | null;
  checks: Record<NfcCheckId, NfcCheckResult>;
};

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const validTime = (at: unknown): at is number => isNum(at) && at >= MIN_TS && at <= MAX_TS;
const boolOrNull = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
const byNewest = (a: NfcSnapshot, b: NfcSnapshot) => b.at - a.at;

let counter = 0;
export const newNfcId = (at: number): string => `nf${at.toString(36)}-${(counter++ % 1296).toString(36)}`;

/** Builds a snapshot from a finished diagnostic. Returns null when Android gave no status at all. */
export function buildNfcSnapshot(status: NfcStatus | null, checks: NfcCheck[], at: number): NfcSnapshot | null {
  if (!status || !validTime(at)) return null;
  const results = {} as Record<NfcCheckId, NfcCheckResult>;
  for (const id of NFC_CHECK_IDS) results[id] = checks.find(c => c.id === id)?.result ?? 'notTested';
  return sanitizeNfcSnapshot({
    id: newNfcId(at),
    at,
    sdk: status.sdk,
    featureNfc: status.featureNfc,
    featureHce: status.featureHce,
    adapterPresent: status.adapterPresent,
    state: status.state,
    secureNfcSupported: status.secureNfcSupported,
    readerOptionSupported: status.readerOptionSupported,
    checks: results,
  });
}

/** Checks one saved record. Never throws. Anything invalid rejects the record; unknown fields are dropped. */
export function sanitizeNfcSnapshot(raw: unknown): NfcSnapshot | null {
  try {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== 'string' || r.id.length === 0 || r.id.length > 64) return null;
    if (!validTime(r.at)) return null;
    if (typeof r.state !== 'string' || !NFC_STATES.includes(r.state as NfcState)) return null;
    if (!r.checks || typeof r.checks !== 'object') return null;
    const rc = r.checks as Record<string, unknown>;
    const checks = {} as Record<NfcCheckId, NfcCheckResult>;
    for (const id of NFC_CHECK_IDS) {
      if (typeof rc[id] !== 'string' || !NFC_CHECK_RESULTS.includes(rc[id] as NfcCheckResult)) return null;
      checks[id] = rc[id] as NfcCheckResult;
    }
    return {
      id: r.id,
      at: r.at,
      sdk: isNum(r.sdk) && r.sdk >= 1 && r.sdk <= 99 ? Math.floor(r.sdk) : null,
      featureNfc: boolOrNull(r.featureNfc),
      featureHce: boolOrNull(r.featureHce),
      adapterPresent: boolOrNull(r.adapterPresent),
      state: r.state as NfcState,
      secureNfcSupported: boolOrNull(r.secureNfcSupported),
      readerOptionSupported: boolOrNull(r.readerOptionSupported),
      checks,
    };
  } catch {
    return null;
  }
}

export function sanitizeNfcHistory(raw: unknown): NfcSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const out: NfcSnapshot[] = [];
  const ids = new Set<string>();
  const times = new Set<number>();
  const n = Math.min(raw.length, 1000);
  for (let i = 0; i < n; i++) {
    const s = sanitizeNfcSnapshot(raw[i]);
    if (!s || ids.has(s.id) || times.has(s.at)) continue;
    ids.add(s.id);
    times.add(s.at);
    out.push(s);
  }
  return out.sort(byNewest).slice(0, NFC_HISTORY_LIMIT);
}

/** True when nothing the history shows has changed between two snapshots (id and time do not count). */
export function sameNfcState(a: NfcSnapshot, b: NfcSnapshot): boolean {
  return (
    a.state === b.state &&
    a.sdk === b.sdk &&
    a.featureNfc === b.featureNfc &&
    a.featureHce === b.featureHce &&
    a.adapterPresent === b.adapterPresent &&
    a.secureNfcSupported === b.secureNfcSupported &&
    a.readerOptionSupported === b.readerOptionSupported &&
    NFC_CHECK_IDS.every(c => a.checks[c] === b.checks[c])
  );
}

export type NfcAppendResult =
  | { added: true; list: NfcSnapshot[] }
  | { added: false; list: NfcSnapshot[]; reason: 'invalid' | 'duplicate' | 'unchanged' | 'tooOld' };

export function appendNfcSnapshot(list: NfcSnapshot[], snap: NfcSnapshot): NfcAppendResult {
  const clean = sanitizeNfcSnapshot(snap);
  if (!clean) return { added: false, list, reason: 'invalid' };
  if (list.some(s => s.at === clean.at || s.id === clean.id)) return { added: false, list, reason: 'duplicate' };
  const newest = [...list].sort(byNewest)[0];
  if (newest && newest.at <= clean.at && sameNfcState(newest, clean)) return { added: false, list, reason: 'unchanged' };
  const next = [...list, clean].sort(byNewest).slice(0, NFC_HISTORY_LIMIT);
  return next.includes(clean) ? { added: true, list: next } : { added: false, list, reason: 'tooOld' };
}

export function nfcCheckTally(s: NfcSnapshot): { passed: number; tested: number } {
  const vals = NFC_CHECK_IDS.map(id => s.checks[id]);
  return { passed: vals.filter(v => v === 'passed').length, tested: vals.filter(v => v !== 'notTested').length };
}
