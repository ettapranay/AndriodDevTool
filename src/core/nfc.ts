import type { NdefInfo, NfcEvent, NfcState, NfcStatus, RecordKind } from '../native/nfcInfo';

/**
 * NFC analyzer: pure logic. Nothing here touches Android. Every function takes what Android reported and says what it
 * does and does not prove. A value Android did not give is "not measured" or "unavailable", never a guess.
 * Nothing here can hold a tag identifier or payload: those are never read by the native module.
 */

/** The eight ways a reading can be shown. Every row on the screen is exactly one of these. */
export type NfcReadingKind = 'available' | 'unavailable' | 'unsupported' | 'disabled' | 'notDetected' | 'restricted' | 'notMeasured' | 'error';
export type NfcReading = { kind: NfcReadingKind; text: string };

export const NFC_SCAN_MAX_MS = 60_000;
/** A scan that ran this long with no tag is reported as "no tag detected" (a warning, never a fault). */
export const NO_TAG_AFTER_MS = 10_000;
export const DETECTION_CAP = 20;

export const NFC_STATES: NfcState[] = ['on', 'off', 'turningOn', 'turningOff', 'unavailable', 'unknown'];
export const NFC_STATE_LABEL: Record<NfcState, string> = {
  on: 'On',
  off: 'Off',
  turningOn: 'Turning on',
  turningOff: 'Turning off',
  unavailable: 'Unavailable',
  unknown: 'Unknown',
};

const NO_ANSWER: NfcReading = { kind: 'unavailable', text: 'Unavailable. Android did not answer.' };

export function hardwareReading(s: NfcStatus | null): NfcReading {
  if (!s) return NO_ANSWER;
  return s.featureNfc
    ? { kind: 'available', text: 'The phone declares NFC hardware' }
    : { kind: 'unsupported', text: 'This phone does not declare NFC hardware (unsupported, not switched off)' };
}

export function adapterReading(s: NfcStatus | null): NfcReading {
  if (!s) return NO_ANSWER;
  if (s.adapterPresent) return { kind: 'available', text: 'Android provides an NFC adapter' };
  return s.featureNfc ? { kind: 'unavailable', text: 'The phone declares NFC, but Android gave this app no adapter' } : { kind: 'unsupported', text: 'No NFC adapter, because there is no NFC hardware' };
}

export function enabledReading(s: NfcStatus | null): NfcReading {
  if (!s) return NO_ANSWER;
  if (!s.adapterPresent) return { kind: s.featureNfc ? 'unavailable' : 'unsupported', text: s.featureNfc ? 'No adapter, so the state cannot be read' : 'Not applicable: no NFC hardware' };
  if (s.state === 'on') return { kind: 'available', text: 'NFC is switched on' };
  if (s.state === 'off') return { kind: 'disabled', text: 'NFC disabled (switched off in Android settings)' };
  if (s.state === 'turningOn' || s.state === 'turningOff') return { kind: 'notMeasured', text: `${NFC_STATE_LABEL[s.state]}: wait a moment and refresh` };
  return { kind: 'error', text: 'Android gave a state this app does not recognise' };
}

/** Reader mode is an Android API (since Android 4.4). It can only be used while NFC is on, and is proven only by a scan. */
export function readerModeReading(s: NfcStatus | null): NfcReading {
  if (!s) return NO_ANSWER;
  if (!s.featureNfc || !s.adapterPresent) return { kind: 'unsupported', text: 'No NFC hardware' };
  if (s.state === 'off') return { kind: 'disabled', text: 'Not measured: NFC is disabled' };
  if (s.state !== 'on') return { kind: 'notMeasured', text: 'Not measured: NFC is not fully on' };
  return { kind: 'available', text: 'Offered by Android while NFC is on. Confirmed only when a scan starts' };
}

export function secureNfcReading(s: NfcStatus | null): NfcReading {
  if (!s) return NO_ANSWER;
  if (!s.adapterPresent) return { kind: 'unsupported', text: 'No NFC adapter' };
  if (s.sdk < 29) return { kind: 'unavailable', text: 'Android 10 or newer reports this' };
  if (s.secureNfcSupported === null) return { kind: 'unavailable', text: 'Android did not say' };
  if (!s.secureNfcSupported) return { kind: 'unsupported', text: 'Not supported by this phone' };
  if (s.secureNfcEnabled === null) return { kind: 'notMeasured', text: 'Supported. Whether it is on is only readable while NFC is on' };
  return { kind: 'available', text: s.secureNfcEnabled ? 'Supported, and switched on' : 'Supported, currently switched off' };
}

export function readerOptionReading(s: NfcStatus | null): NfcReading {
  if (!s) return NO_ANSWER;
  if (!s.adapterPresent) return { kind: 'unsupported', text: 'No NFC adapter' };
  if (s.sdk < 34) return { kind: 'unavailable', text: 'Android 14 or newer reports this' };
  if (s.readerOptionSupported === null) return { kind: 'unavailable', text: 'Android did not say' };
  if (!s.readerOptionSupported) return { kind: 'unsupported', text: 'Not supported by this phone' };
  if (s.readerOptionEnabled === null) return { kind: 'notMeasured', text: 'Supported. Whether it is on is only readable while NFC is on' };
  return { kind: 'available', text: s.readerOptionEnabled ? 'Supported, and switched on' : 'Supported, currently switched off' };
}

export function hceReading(s: NfcStatus | null): NfcReading {
  if (!s) return NO_ANSWER;
  return s.featureHce
    ? { kind: 'available', text: 'Declared by the phone. This app never emulates a card' }
    : { kind: 'unsupported', text: 'Not declared by this phone' };
}

// ------------------------------------------------------------------ tag technologies

const TECH: Record<string, { label: string; note: string }> = {
  NfcA: { label: 'NFC-A (ISO 14443-3A)', note: 'Common for ISO cards and tags' },
  NfcB: { label: 'NFC-B (ISO 14443-3B)', note: 'Used by some ID and transit cards' },
  NfcF: { label: 'NFC-F (FeliCa, JIS 6319-4)', note: 'Used by FeliCa cards' },
  NfcV: { label: 'NFC-V (ISO 15693)', note: 'Longer-range vicinity tags' },
  IsoDep: { label: 'ISO-DEP (ISO 14443-4)', note: 'Used by payment and credential cards. This app never opens or talks to it' },
  Ndef: { label: 'NDEF', note: 'The tag holds data in the standard NFC Forum format' },
  NdefFormatable: { label: 'NDEF-formattable', note: 'Blank, and could be formatted by another app. This app never formats' },
  MifareClassic: { label: 'MIFARE Classic', note: 'Sector-based cards, often protected by keys. This app never authenticates' },
  MifareUltralight: { label: 'MIFARE Ultralight', note: 'Simple page-based tags' },
  NfcBarcode: { label: 'NFC Barcode', note: 'Read-only barcode-style tags' },
};

/** Plain-language name for a technology. An unknown name is passed through, never invented. */
export const techLabel = (name: string): string => TECH[name]?.label ?? name;
export const techNote = (name: string): string => TECH[name]?.note ?? 'Android reports this technology; this app has no description for it';

export const RECORD_KIND_LABEL: Record<RecordKind, string> = {
  empty: 'Empty record',
  wellKnownUri: 'Well-known: URI (address not shown)',
  wellKnownText: 'Well-known: text (content not shown)',
  wellKnownSmartPoster: 'Well-known: smart poster (content not shown)',
  wellKnownOther: 'Well-known: other type',
  mime: 'MIME media record',
  absoluteUri: 'Absolute URI record (address not shown)',
  external: 'External-type record',
  unchanged: 'Chunked record (unchanged)',
  unknown: 'Unknown record type',
};

export const NDEF_TYPE_LABEL: Record<string, string> = {
  'org.nfcforum.ndef.type1': 'NFC Forum Type 1',
  'org.nfcforum.ndef.type2': 'NFC Forum Type 2',
  'org.nfcforum.ndef.type3': 'NFC Forum Type 3',
  'org.nfcforum.ndef.type4': 'NFC Forum Type 4',
  'com.nxp.ndef.mifareclassic': 'MIFARE Classic (NDEF)',
};
export const ndefTypeLabel = (t: string): string => NDEF_TYPE_LABEL[t] ?? (t ? t : 'Unavailable');

// ------------------------------------------------------------------ scan session

export type TagDetection = {
  seq: number;
  at: number;
  techs: string[];
  ndef: NdefInfo | null;
  formatable: boolean;
  mifareClassicSize: number | null;
  isoDep: boolean;
};

export type NfcSession = {
  id: number;
  startedAt: number;
  /** Newest first, at most DETECTION_CAP. Held in memory only. */
  detections: TagDetection[];
  /** How many tags were reported in total (the same tag shown twice counts twice: no identifier is read to tell tags apart). */
  detectionCount: number;
  readError: boolean;
  endReason: 'timeLimit' | 'nfcDisabled' | 'activityLost' | 'background' | null;
};

export const newNfcSession = (id: number, startedAt: number): NfcSession => ({ id, startedAt, detections: [], detectionCount: 0, readError: false, endReason: null });

const strArr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 40).slice(0, 12) : []);
const KINDS = Object.keys(RECORD_KIND_LABEL) as RecordKind[];

function cleanNdef(raw: unknown): NdefInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const recs = Array.isArray(r.records) ? r.records.filter((k): k is RecordKind => KINDS.includes(k as RecordKind)).slice(0, 64) : null;
  return {
    ndefType: typeof r.ndefType === 'string' ? r.ndefType.slice(0, 64) : '',
    maxSize: typeof r.maxSize === 'number' && Number.isFinite(r.maxSize) && r.maxSize >= 0 ? r.maxSize : 0,
    writable: typeof r.writable === 'boolean' ? r.writable : null,
    records: recs,
    usedBytes: typeof r.usedBytes === 'number' && Number.isFinite(r.usedBytes) && r.usedBytes >= 0 ? r.usedBytes : null,
  };
}

/** Applies one native event. Events from another session are ignored. Only whitelisted metadata is copied, so a stray field (such as an id) is dropped. */
export function reduceNfcEvent(s: NfcSession, e: NfcEvent, now: number): NfcSession {
  if (!e || e.scanId !== s.id) return s;
  if (e.type === 'ended') return { ...s, endReason: e.reason };
  if (e.type === 'error') return { ...s, readError: true };
  if (e.type !== 'tag') return s;
  const techs = strArr(e.techs);
  const det: TagDetection = {
    seq: s.detectionCount + 1,
    at: now,
    techs,
    ndef: cleanNdef(e.ndef),
    formatable: e.formatable === true,
    mifareClassicSize: typeof e.mifareClassicSize === 'number' && e.mifareClassicSize > 0 ? e.mifareClassicSize : null,
    isoDep: e.isoDep === true || techs.includes('IsoDep'),
  };
  return { ...s, detectionCount: s.detectionCount + 1, detections: [det, ...s.detections].slice(0, DETECTION_CAP) };
}

/** Capacity only when Android really exposes it: the NDEF maximum size, or the MIFARE Classic size. */
export function capacityBytes(d: TagDetection): number | null {
  if (d.ndef && d.ndef.maxSize > 0) return d.ndef.maxSize;
  return d.mifareClassicSize;
}

export const NFC_END_TEXT: Record<NonNullable<NfcSession['endReason']>, string> = {
  timeLimit: `The scan stopped by itself after ${NFC_SCAN_MAX_MS / 1000} seconds.`,
  nfcDisabled: 'The scan stopped because NFC was switched off.',
  activityLost: 'The scan stopped because the screen was closed.',
  background: 'The scan was stopped because the app left the foreground.',
};

export const formatSecs = (ms: number): string => `${Math.max(0, Math.floor(ms / 1000))} s`;

// ------------------------------------------------------------------ diagnostic checks

export type NfcCheckResult = 'passed' | 'warning' | 'failed' | 'unavailable' | 'notTested';
export type NfcCheckId = 'hardware' | 'adapter' | 'enabled' | 'readerMode' | 'scanReady' | 'tagDetection' | 'tagTech' | 'ndef';
export const NFC_CHECK_IDS: NfcCheckId[] = ['hardware', 'adapter', 'enabled', 'readerMode', 'scanReady', 'tagDetection', 'tagTech', 'ndef'];
export const NFC_CHECK_RESULTS: NfcCheckResult[] = ['passed', 'warning', 'failed', 'unavailable', 'notTested'];

export type NfcScanFacts = {
  requested: boolean;
  blockedBy: null | 'unsupported' | 'nfcDisabled' | 'noActivity' | 'failed';
  started: boolean;
  runMs: number;
  detections: number;
  /** The most recent tag, or null. */
  latest: TagDetection | null;
  readError: boolean;
};

export const NO_NFC_SCAN: NfcScanFacts = { requested: false, blockedBy: null, started: false, runMs: 0, detections: 0, latest: null, readError: false };

export type NfcCheckInput = { status: NfcStatus | null; ran: boolean; scan: NfcScanFacts };
export type NfcCheck = { id: NfcCheckId; label: string; result: NfcCheckResult; detail: string };

const LABEL: Record<NfcCheckId, string> = {
  hardware: 'NFC hardware',
  adapter: 'NFC adapter',
  enabled: 'NFC enabled',
  readerMode: 'Reader mode',
  scanReady: 'Scan readiness',
  tagDetection: 'Tag detection',
  tagTech: 'Tag technologies',
  ndef: 'NDEF data',
};

/**
 * The eight checks. Failed means "the phone reports it does not have this", never "it is broken". NFC switched off, no tag
 * nearby and a tag without NDEF are conditions, so they are warnings, unavailable or not tested, and the text says why.
 */
export function nfcChecks(i: NfcCheckInput): NfcCheck[] {
  const s = i.status;
  const mk = (id: NfcCheckId, result: NfcCheckResult, detail: string): NfcCheck => ({ id, label: LABEL[id], result, detail });
  if (!i.ran) return NFC_CHECK_IDS.map(id => mk(id, 'notTested', 'Not tested yet. Tap Run diagnostic.'));
  if (!s) return NFC_CHECK_IDS.map(id => mk(id, 'unavailable', 'Android did not answer, so this could not be checked.'));

  const out: NfcCheck[] = [];
  const noHw = !s.featureNfc || !s.adapterPresent;
  out.push(
    s.featureNfc
      ? mk('hardware', 'passed', 'The phone declares NFC hardware (android.hardware.nfc).')
      : mk('hardware', 'failed', 'The phone does not declare NFC hardware. This phone is unsupported for NFC; it is not a scan failure and not a measured fault.'),
  );
  out.push(
    s.adapterPresent
      ? mk('adapter', 'passed', 'Android provides an NFC adapter to apps.')
      : s.featureNfc
        ? mk('adapter', 'failed', 'The phone declares NFC hardware, but Android gave this app no adapter.')
        : mk('adapter', 'unavailable', 'There is no NFC hardware, so there is no adapter to check.'),
  );
  if (!s.adapterPresent) out.push(mk('enabled', 'unavailable', 'There is no adapter, so its state cannot be read.'));
  else if (s.state === 'on') out.push(mk('enabled', 'passed', 'NFC is switched on.'));
  else if (s.state === 'off') out.push(mk('enabled', 'warning', 'NFC is switched off. That is a setting, not a fault. Switch it on in Android settings; this app never does it for you.'));
  else if (s.state === 'turningOn' || s.state === 'turningOff') out.push(mk('enabled', 'warning', 'NFC is changing state. Run the diagnostic again in a moment.'));
  else out.push(mk('enabled', 'unavailable', 'Android did not give a state this app could read.'));

  if (noHw) out.push(mk('readerMode', 'unavailable', 'Reader mode needs NFC hardware, which this phone does not report.'));
  else if (s.state === 'off') out.push(mk('readerMode', 'unavailable', 'Reader mode can only be used while NFC is on. Not measured.'));
  else if (s.state !== 'on') out.push(mk('readerMode', 'unavailable', 'NFC is not fully on, so reader mode was not measured.'));
  else out.push(mk('readerMode', 'passed', 'NFC is on, so Android offers reader mode to this app. A scan confirms it.'));

  if (noHw) out.push(mk('scanReady', 'unavailable', 'A scan needs NFC hardware, which this phone does not report. This is unsupported hardware, not a failed scan.'));
  else if (s.state === 'off') out.push(mk('scanReady', 'warning', 'Not ready: NFC is switched off. Switch it on in Android settings, then scan.'));
  else if (s.state !== 'on') out.push(mk('scanReady', 'warning', 'Not ready yet: NFC is changing state.'));
  else if (!s.activityAvailable) out.push(mk('scanReady', 'warning', 'Not ready: the app has no foreground screen for reader mode.'));
  else out.push(mk('scanReady', 'passed', 'NFC is on and the app is in the foreground, so a scan can start.'));

  const sc = i.scan;
  const latest = sc.latest;
  if (!sc.requested) out.push(mk('tagDetection', 'notTested', 'Not tested. Tap Start NFC scan and hold a tag to the back of the phone.'));
  else if (sc.blockedBy === 'unsupported') out.push(mk('tagDetection', 'unavailable', 'No scan was possible because the phone reports no NFC hardware.'));
  else if (sc.blockedBy === 'nfcDisabled') out.push(mk('tagDetection', 'notTested', 'The scan did not start because NFC is switched off.'));
  else if (sc.blockedBy === 'noActivity') out.push(mk('tagDetection', 'notTested', 'The scan did not start because the app had no foreground screen.'));
  else if (sc.blockedBy === 'failed') out.push(mk('tagDetection', 'failed', 'Android could not start reader mode.'));
  else if (sc.detections > 0) out.push(mk('tagDetection', 'passed', 'Android reported a tag during the scan.'));
  else if (sc.started && sc.runMs >= NO_TAG_AFTER_MS) out.push(mk('tagDetection', 'warning', 'No tag was detected. That does not show a fault: the tag may be unsupported, too far, shielded by a case or metal, or the antenna may be in a different spot on the phone.'));
  else out.push(mk('tagDetection', 'notTested', 'The scan ran too short a time to judge. Hold a tag against the back of the phone for a few seconds.'));

  if (!latest) out.push(mk('tagTech', 'notTested', 'Not tested. It needs a detected tag.'));
  else if (latest.techs.length > 0) out.push(mk('tagTech', 'passed', `Android listed ${latest.techs.length} ${latest.techs.length === 1 ? 'technology' : 'technologies'} for the tag.`));
  else out.push(mk('tagTech', 'unavailable', 'A tag was reported, but Android listed no technologies.'));

  if (!latest) out.push(mk('ndef', 'notTested', 'Not tested. It needs a detected tag.'));
  else if (latest.ndef) out.push(mk('ndef', 'passed', 'The tag holds NDEF data. Only its type and size are shown, never its content.'));
  else out.push(mk('ndef', 'unavailable', latest.formatable ? 'The tag has no NDEF data but is NDEF-formattable (blank). That is normal and not a fault. This app never formats.' : 'The tag has no NDEF data. That is normal for many tags and cards, and not a fault of the phone.'));
  return out;
}

export const NFC_CHECK_MARK: Record<NfcCheckResult, string> = { passed: '✓ Passed', warning: '! Warning', failed: '✕ Failed', unavailable: 'i Unavailable', notTested: '– Not tested' };
