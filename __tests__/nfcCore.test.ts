import {
  adapterReading,
  capacityBytes,
  DETECTION_CAP,
  enabledReading,
  hardwareReading,
  hceReading,
  ndefTypeLabel,
  newNfcSession,
  NfcCheck,
  nfcChecks,
  NfcCheckInput,
  NO_NFC_SCAN,
  readerModeReading,
  readerOptionReading,
  reduceNfcEvent,
  secureNfcReading,
  TagDetection,
  techLabel,
  techNote,
} from '../src/core/nfc';
import type { NfcEvent } from '../src/native/nfcInfo';
import { nfcNone, nfcOff, nfcStatus } from '../testUtils/nfcFixtures';

const det = (o: Partial<TagDetection> = {}): TagDetection => ({ seq: 1, at: 1, techs: ['NfcA', 'Ndef'], ndef: { ndefType: 'org.nfcforum.ndef.type2', maxSize: 137, writable: true, records: ['wellKnownUri'], usedBytes: 20 }, formatable: false, mifareClassicSize: null, isoDep: false, ...o });
const input = (o: Partial<NfcCheckInput> = {}): NfcCheckInput => ({ status: nfcStatus(), ran: true, scan: NO_NFC_SCAN, ...o });
const by = (cs: NfcCheck[], id: string) => cs.find(c => c.id === id)!;
const tagEvent = (o: Record<string, unknown> = {}): NfcEvent => ({ type: 'tag', scanId: 1, atMs: 5, techs: ['NfcA', 'Ndef'], ndef: { ndefType: 'org.nfcforum.ndef.type2', maxSize: 137, writable: true, records: ['wellKnownUri', 'wellKnownText'], usedBytes: 30 }, formatable: false, mifareClassicSize: null, isoDep: false, ...o } as NfcEvent);

describe('readings: hardware, adapter and state', () => {
  it('tells unsupported hardware apart from a switched-off adapter', () => {
    expect(hardwareReading(nfcStatus()).kind).toBe('available');
    expect(hardwareReading(nfcNone()).kind).toBe('unsupported');
    expect(enabledReading(nfcOff()).kind).toBe('disabled');
    expect(enabledReading(nfcNone()).kind).toBe('unsupported');
    expect(enabledReading(nfcNone()).text).not.toMatch(/disabled/i);
    expect(enabledReading(nfcOff()).text).toMatch(/NFC disabled/);
  });
  it('reports the adapter honestly in each situation', () => {
    expect(adapterReading(nfcStatus()).kind).toBe('available');
    expect(adapterReading(nfcNone()).kind).toBe('unsupported');
    expect(adapterReading(nfcNone({ featureNfc: true })).kind).toBe('unavailable');
    expect(adapterReading(null).kind).toBe('unavailable');
    expect(hardwareReading(null).kind).toBe('unavailable');
    expect(enabledReading(null).kind).toBe('unavailable');
  });
  it('covers on, in-between and unknown states', () => {
    expect(enabledReading(nfcStatus()).kind).toBe('available');
    expect(enabledReading(nfcStatus({ state: 'turningOn' })).kind).toBe('notMeasured');
    expect(enabledReading(nfcStatus({ state: 'unknown' })).kind).toBe('error');
  });
});

describe('readings: capabilities', () => {
  it('reader mode is offered only while NFC is on, and never claimed otherwise', () => {
    expect(readerModeReading(nfcStatus()).kind).toBe('available');
    expect(readerModeReading(nfcStatus()).text).toMatch(/Confirmed only when a scan starts/);
    expect(readerModeReading(nfcOff()).kind).toBe('disabled');
    expect(readerModeReading(nfcNone()).kind).toBe('unsupported');
    expect(readerModeReading(nfcStatus({ state: 'turningOn' })).kind).toBe('notMeasured');
  });
  it('secure NFC and the reader option depend on the Android version and say so', () => {
    expect(secureNfcReading(nfcStatus({ sdk: 28 })).kind).toBe('unavailable');
    expect(secureNfcReading(nfcStatus({ secureNfcSupported: false })).kind).toBe('unsupported');
    expect(secureNfcReading(nfcStatus()).text).toMatch(/switched off/);
    expect(secureNfcReading(nfcOff()).kind).toBe('notMeasured');
    expect(secureNfcReading(nfcStatus({ secureNfcSupported: null })).kind).toBe('unavailable');
    expect(readerOptionReading(nfcStatus({ sdk: 33 })).text).toMatch(/Android 14/);
    expect(readerOptionReading(nfcStatus()).text).toMatch(/switched on/);
    expect(readerOptionReading(nfcStatus({ readerOptionSupported: false })).kind).toBe('unsupported');
    expect(readerOptionReading(nfcNone()).kind).toBe('unsupported');
  });
  it('host card emulation is only "declared", and never claimed as used', () => {
    expect(hceReading(nfcStatus()).text).toMatch(/never emulates/);
    expect(hceReading(nfcStatus({ featureHce: false })).kind).toBe('unsupported');
  });
  it('describes technologies and passes unknown ones through', () => {
    expect(techLabel('NfcA')).toMatch(/ISO 14443-3A/);
    expect(techLabel('IsoDep')).toMatch(/ISO-DEP/);
    expect(techNote('IsoDep')).toMatch(/never opens/);
    expect(techNote('MifareClassic')).toMatch(/never authenticates/);
    expect(techLabel('SomethingNew')).toBe('SomethingNew');
    expect(techNote('SomethingNew')).toMatch(/no description/);
    expect(ndefTypeLabel('org.nfcforum.ndef.type2')).toBe('NFC Forum Type 2');
    expect(ndefTypeLabel('weird')).toBe('weird');
    expect(ndefTypeLabel('')).toBe('Unavailable');
  });
});

describe('tag events', () => {
  it('records a detection with whitelisted metadata only', () => {
    const s = reduceNfcEvent(newNfcSession(1, 0), tagEvent({ uid: '04A1B2C3', id: [4, 161], payload: 'https://secret.example', serial: 'S1' }), 10);
    expect(s.detectionCount).toBe(1);
    expect(s.detections[0]).toMatchObject({ seq: 1, at: 10, techs: ['NfcA', 'Ndef'], formatable: false, isoDep: false });
    expect(s.detections[0].ndef?.records).toEqual(['wellKnownUri', 'wellKnownText']);
    expect(JSON.stringify(s)).not.toMatch(/04A1|secret|serial|uid|"id":\[/i);
  });
  it('ignores events from another session (stale callbacks)', () => {
    const s = reduceNfcEvent(newNfcSession(2, 0), tagEvent({ scanId: 1 }), 1);
    expect(s.detectionCount).toBe(0);
    const e = reduceNfcEvent(newNfcSession(2, 0), { type: 'ended', scanId: 1, reason: 'background' }, 1);
    expect(e.endReason).toBeNull();
  });
  it('keeps the newest detections first and caps the list, while the total keeps counting', () => {
    let s = newNfcSession(1, 0);
    for (let i = 0; i < DETECTION_CAP + 5; i++) s = reduceNfcEvent(s, tagEvent(), i);
    expect(s.detections).toHaveLength(DETECTION_CAP);
    expect(s.detectionCount).toBe(DETECTION_CAP + 5);
    expect(s.detections[0].seq).toBe(DETECTION_CAP + 5);
  });
  it('cleans junk: bad record kinds, giant lists, wrong types', () => {
    const s = reduceNfcEvent(newNfcSession(1, 0), tagEvent({ techs: ['NfcA', 5, '', 'x'.repeat(50), ...Array(20).fill('NfcB')], ndef: { ndefType: 5, maxSize: -1, writable: 'yes', records: ['mime', 'evil', 7], usedBytes: NaN }, mifareClassicSize: -4, isoDep: 'yes' }), 1);
    const d = s.detections[0];
    expect(d.techs.length).toBeLessThanOrEqual(12);
    expect(d.techs).not.toContain('');
    expect(d.ndef).toEqual({ ndefType: '', maxSize: 0, writable: null, records: ['mime'], usedBytes: null });
    expect(d.mifareClassicSize).toBeNull();
    expect(d.isoDep).toBe(false);
  });
  it('treats a missing NDEF block as no NDEF, and flags IsoDep from the technology list too', () => {
    const s = reduceNfcEvent(newNfcSession(1, 0), tagEvent({ ndef: null, techs: ['IsoDep', 'NfcA'] }), 1);
    expect(s.detections[0].ndef).toBeNull();
    expect(s.detections[0].isoDep).toBe(true);
  });
  it('records a read error and an end reason without losing detections', () => {
    let s = reduceNfcEvent(newNfcSession(1, 0), tagEvent(), 1);
    s = reduceNfcEvent(s, { type: 'error', scanId: 1, reason: 'tagRead' }, 2);
    s = reduceNfcEvent(s, { type: 'ended', scanId: 1, reason: 'nfcDisabled' }, 3);
    expect(s).toMatchObject({ readError: true, endReason: 'nfcDisabled', detectionCount: 1 });
  });
  it('shows capacity only when Android exposes it', () => {
    expect(capacityBytes(det())).toBe(137);
    expect(capacityBytes(det({ ndef: null, mifareClassicSize: 1024 }))).toBe(1024);
    expect(capacityBytes(det({ ndef: null }))).toBeNull();
    expect(capacityBytes(det({ ndef: { ndefType: 'x', maxSize: 0, writable: null, records: null, usedBytes: null } }))).toBeNull();
  });
});

describe('diagnostic checks', () => {
  it('are all "not tested" until run, and unavailable without a status', () => {
    expect(nfcChecks(input({ ran: false })).every(c => c.result === 'notTested')).toBe(true);
    expect(nfcChecks(input({ ran: false })).length).toBe(8);
    expect(nfcChecks(input({ status: null })).every(c => c.result === 'unavailable')).toBe(true);
  });
  it('pass the readiness checks on a healthy phone and leave the tag checks untested', () => {
    const cs = nfcChecks(input());
    expect(['hardware', 'adapter', 'enabled', 'readerMode', 'scanReady'].map(id => by(cs, id).result)).toEqual(['passed', 'passed', 'passed', 'passed', 'passed']);
    expect(['tagDetection', 'tagTech', 'ndef'].map(id => by(cs, id).result)).toEqual(['notTested', 'notTested', 'notTested']);
  });
  it('NFC switched off is a warning with the reason, never a failure', () => {
    const cs = nfcChecks(input({ status: nfcOff() }));
    expect(by(cs, 'enabled').result).toBe('warning');
    expect(by(cs, 'enabled').detail).toMatch(/setting, not a fault/);
    expect(by(cs, 'readerMode').result).toBe('unavailable');
    expect(by(cs, 'scanReady').result).toBe('warning');
    expect(cs.some(c => c.result === 'failed')).toBe(false);
  });
  it('unsupported hardware fails only the hardware check, and a scan is unavailable, not failed', () => {
    const cs = nfcChecks(input({ status: nfcNone(), scan: { ...NO_NFC_SCAN, requested: true, blockedBy: 'unsupported' } }));
    expect(by(cs, 'hardware').result).toBe('failed');
    expect(by(cs, 'hardware').detail).toMatch(/not a scan failure and not a measured fault/);
    expect(by(cs, 'adapter').result).toBe('unavailable');
    expect(by(cs, 'enabled').result).toBe('unavailable');
    expect(by(cs, 'readerMode').result).toBe('unavailable');
    expect(by(cs, 'scanReady').result).toBe('unavailable');
    expect(by(cs, 'scanReady').detail).toMatch(/unsupported hardware, not a failed scan/);
    expect(by(cs, 'tagDetection').result).toBe('unavailable');
    expect(cs.filter(c => c.result === 'failed').map(c => c.id)).toEqual(['hardware']);
  });
  it('fails the adapter check only when hardware is declared but no adapter is given', () => {
    expect(by(nfcChecks(input({ status: nfcNone({ featureNfc: true }) })), 'adapter').result).toBe('failed');
  });
  it('warns when there is no foreground screen, or NFC is changing state', () => {
    expect(by(nfcChecks(input({ status: nfcStatus({ activityAvailable: false }) })), 'scanReady').result).toBe('warning');
    const cs = nfcChecks(input({ status: nfcStatus({ state: 'turningOn' }) }));
    expect(by(cs, 'enabled').detail).toMatch(/again in a moment/);
    expect(by(cs, 'scanReady').result).toBe('warning');
  });
  it('tag detection: passes with a tag, warns (never fails) when nothing was found, and is not tested when too short', () => {
    const base = { ...NO_NFC_SCAN, requested: true, started: true };
    expect(by(nfcChecks(input({ scan: { ...base, runMs: 3000, detections: 1, latest: det() } })), 'tagDetection').result).toBe('passed');
    const none = by(nfcChecks(input({ scan: { ...base, runMs: 12000 } })), 'tagDetection');
    expect(none.result).toBe('warning');
    expect(none.detail).toMatch(/does not show a fault/);
    expect(by(nfcChecks(input({ scan: { ...base, runMs: 2000 } })), 'tagDetection').result).toBe('notTested');
  });
  it('tag detection when the scan was blocked', () => {
    const blocked = (b: NonNullable<typeof NO_NFC_SCAN.blockedBy>) => by(nfcChecks(input({ scan: { ...NO_NFC_SCAN, requested: true, blockedBy: b } })), 'tagDetection').result;
    expect(blocked('nfcDisabled')).toBe('notTested');
    expect(blocked('noActivity')).toBe('notTested');
    expect(blocked('failed')).toBe('failed');
  });
  it('technology and NDEF checks follow the detected tag, and a tag without NDEF is unavailable, not failed', () => {
    const withTag = (latest: TagDetection) => nfcChecks(input({ scan: { ...NO_NFC_SCAN, requested: true, started: true, runMs: 5000, detections: 1, latest } }));
    expect(by(withTag(det()), 'tagTech').result).toBe('passed');
    expect(by(withTag(det()), 'ndef').result).toBe('passed');
    expect(by(withTag(det({ techs: [] })), 'tagTech').result).toBe('unavailable');
    const noNdef = by(withTag(det({ ndef: null })), 'ndef');
    expect(noNdef.result).toBe('unavailable');
    expect(noNdef.detail).toMatch(/not a fault of the phone/);
    expect(by(withTag(det({ ndef: null, formatable: true })), 'ndef').detail).toMatch(/formattable/);
    expect(withTag(det({ ndef: null })).some(c => c.result === 'failed')).toBe(false);
  });
  it('never puts tag content in a check detail', () => {
    const cs = nfcChecks(input({ scan: { ...NO_NFC_SCAN, requested: true, started: true, runMs: 5000, detections: 1, latest: det() } }));
    expect(JSON.stringify(cs)).not.toMatch(/https?:|NfcA|org\.nfcforum/);
  });
});
