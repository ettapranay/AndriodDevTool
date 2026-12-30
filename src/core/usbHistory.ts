import { MAX_TS, MIN_TS } from './health';
import { UsbCategory, UsbCheck, UsbCheckId, UsbCheckResult, USB_CATEGORIES, USB_CHECK_IDS, USB_CHECK_RESULTS, classifyDevice } from './usb';
import type { UsbDeviceInfo, UsbPlugged, UsbStatus } from '../native/usbInfo';

/**
 * USB diagnostic history: pure logic. A snapshot holds capability flags, an attached-device COUNT, the kinds of device
 * seen (categories only) and check results. It never holds a vendor or product id, a serial number, a device name,
 * a manufacturer string, a file name or any contents: no field below could carry one.
 */

export const USB_HISTORY_LIMIT = 100;
const PLUGGED: UsbPlugged[] = ['usb', 'ac', 'wireless', 'dock', 'none', 'unknown'];

export type UsbSnapshot = {
  id: string;
  at: number;
  sdk: number | null;
  featureHost: boolean | null;
  featureAccessory: boolean | null;
  managerAvailable: boolean | null;
  /** Number of peripherals attached when saved. null = Android did not give a list. */
  deviceCount: number | null;
  /** Unique categories seen (for example "storage"), never identifiers. */
  categories: UsbCategory[];
  plugged: UsbPlugged;
  checks: Record<UsbCheckId, UsbCheckResult>;
};

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const validTime = (at: unknown): at is number => isNum(at) && at >= MIN_TS && at <= MAX_TS;
const boolOrNull = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
const byNewest = (a: UsbSnapshot, b: UsbSnapshot) => b.at - a.at;

let counter = 0;
export const newUsbId = (at: number): string => `us${at.toString(36)}-${(counter++ % 1296).toString(36)}`;

/** Builds a snapshot from a finished diagnostic. Returns null when Android gave no status at all. */
export function buildUsbSnapshot(status: UsbStatus | null, devices: UsbDeviceInfo[] | null, checks: UsbCheck[], at: number): UsbSnapshot | null {
  if (!status || !validTime(at)) return null;
  const results = {} as Record<UsbCheckId, UsbCheckResult>;
  for (const id of USB_CHECK_IDS) results[id] = checks.find(c => c.id === id)?.result ?? 'notTested';
  const cats = new Set<UsbCategory>();
  for (const d of devices ?? []) classifyDevice(d).categories.forEach(c => cats.add(c));
  return sanitizeUsbSnapshot({
    id: newUsbId(at),
    at,
    sdk: status.sdk,
    featureHost: status.featureHost,
    featureAccessory: status.featureAccessory,
    managerAvailable: status.managerAvailable,
    deviceCount: devices ? devices.length : null,
    categories: [...cats],
    plugged: status.plugged,
    checks: results,
  });
}

/** Checks one saved record. Never throws. Anything invalid rejects the record; unknown fields are dropped. */
export function sanitizeUsbSnapshot(raw: unknown): UsbSnapshot | null {
  try {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== 'string' || r.id.length === 0 || r.id.length > 64) return null;
    if (!validTime(r.at)) return null;
    if (typeof r.plugged !== 'string' || !PLUGGED.includes(r.plugged as UsbPlugged)) return null;
    if (!r.checks || typeof r.checks !== 'object') return null;
    const rc = r.checks as Record<string, unknown>;
    const checks = {} as Record<UsbCheckId, UsbCheckResult>;
    for (const id of USB_CHECK_IDS) {
      if (typeof rc[id] !== 'string' || !USB_CHECK_RESULTS.includes(rc[id] as UsbCheckResult)) return null;
      checks[id] = rc[id] as UsbCheckResult;
    }
    const cats = Array.isArray(r.categories) ? USB_CATEGORIES.filter(c => (r.categories as unknown[]).includes(c)) : [];
    return {
      id: r.id,
      at: r.at,
      sdk: isNum(r.sdk) && r.sdk >= 1 && r.sdk <= 99 ? Math.floor(r.sdk) : null,
      featureHost: boolOrNull(r.featureHost),
      featureAccessory: boolOrNull(r.featureAccessory),
      managerAvailable: boolOrNull(r.managerAvailable),
      deviceCount: isNum(r.deviceCount) && Number.isInteger(r.deviceCount) && r.deviceCount >= 0 && r.deviceCount <= 127 ? r.deviceCount : null,
      categories: cats,
      plugged: r.plugged as UsbPlugged,
      checks,
    };
  } catch {
    return null;
  }
}

export function sanitizeUsbHistory(raw: unknown): UsbSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const out: UsbSnapshot[] = [];
  const ids = new Set<string>();
  const times = new Set<number>();
  const n = Math.min(raw.length, 1000);
  for (let i = 0; i < n; i++) {
    const s = sanitizeUsbSnapshot(raw[i]);
    if (!s || ids.has(s.id) || times.has(s.at)) continue;
    ids.add(s.id);
    times.add(s.at);
    out.push(s);
  }
  return out.sort(byNewest).slice(0, USB_HISTORY_LIMIT);
}

/** True when nothing the history shows has changed between two snapshots (id and time do not count). */
export function sameUsbState(a: UsbSnapshot, b: UsbSnapshot): boolean {
  return (
    a.sdk === b.sdk &&
    a.featureHost === b.featureHost &&
    a.featureAccessory === b.featureAccessory &&
    a.managerAvailable === b.managerAvailable &&
    a.deviceCount === b.deviceCount &&
    a.plugged === b.plugged &&
    a.categories.join() === b.categories.join() &&
    USB_CHECK_IDS.every(c => a.checks[c] === b.checks[c])
  );
}

export type UsbAppendResult =
  | { added: true; list: UsbSnapshot[] }
  | { added: false; list: UsbSnapshot[]; reason: 'invalid' | 'duplicate' | 'unchanged' | 'tooOld' };

export function appendUsbSnapshot(list: UsbSnapshot[], snap: UsbSnapshot): UsbAppendResult {
  const clean = sanitizeUsbSnapshot(snap);
  if (!clean) return { added: false, list, reason: 'invalid' };
  if (list.some(s => s.at === clean.at || s.id === clean.id)) return { added: false, list, reason: 'duplicate' };
  const newest = [...list].sort(byNewest)[0];
  if (newest && newest.at <= clean.at && sameUsbState(newest, clean)) return { added: false, list, reason: 'unchanged' };
  const next = [...list, clean].sort(byNewest).slice(0, USB_HISTORY_LIMIT);
  return next.includes(clean) ? { added: true, list: next } : { added: false, list, reason: 'tooOld' };
}

export function usbCheckTally(s: UsbSnapshot): { passed: number; tested: number } {
  const vals = USB_CHECK_IDS.map(id => s.checks[id]);
  return { passed: vals.filter(v => v === 'passed').length, tested: vals.filter(v => v !== 'notTested').length };
}
