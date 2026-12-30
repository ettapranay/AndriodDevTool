import { NfcCheck, nfcChecks, NO_NFC_SCAN, TagDetection } from '../src/core/nfc';
import { appendNfcSnapshot, buildNfcSnapshot, NFC_HISTORY_LIMIT, nfcCheckTally, sameNfcState, sanitizeNfcHistory, sanitizeNfcSnapshot } from '../src/core/nfcHistory';
import { nfcInsights, NfcInsightInput } from '../src/core/nfcInsights';
import { nfcNone, nfcOff, nfcStatus } from '../testUtils/nfcFixtures';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
const checksFor = (status = nfcStatus()): NfcCheck[] => nfcChecks({ status, ran: true, scan: NO_NFC_SCAN });
const snap = (at = T0, status = nfcStatus()) => buildNfcSnapshot(status, checksFor(status), at)!;
const tag = (o: Partial<TagDetection> = {}): TagDetection => ({ seq: 1, at: 1, techs: ['NfcA', 'Ndef'], ndef: { ndefType: 'x', maxSize: 100, writable: false, records: ['mime'], usedBytes: 10 }, formatable: false, mifareClassicSize: null, isoDep: false, ...o });

describe('building a snapshot', () => {
  it('holds state, capabilities and check results only', () => {
    const s = snap();
    expect(Object.keys(s).sort()).toEqual(['adapterPresent', 'at', 'checks', 'featureHce', 'featureNfc', 'id', 'readerOptionSupported', 'sdk', 'secureNfcSupported', 'state']);
    expect(s.state).toBe('on');
    expect(s.checks.hardware).toBe('passed');
  });
  it('returns nothing when Android gave no status or the time is invalid', () => {
    expect(buildNfcSnapshot(null, [], T0)).toBeNull();
    expect(buildNfcSnapshot(nfcStatus(), [], 5)).toBeNull();
  });
  it('has no place for a tag id, technologies, a name or a payload', () => {
    expect(JSON.stringify(snap())).not.toMatch(/uid|techs|payload|serial|name/i);
  });
  it('records an unsupported phone as such', () => {
    const s = snap(T0, nfcNone());
    expect(s).toMatchObject({ featureNfc: false, adapterPresent: false, state: 'unavailable' });
  });
});

describe('validating saved records', () => {
  it('accepts a valid record and rejects (never clamps) bad ones', () => {
    const ok = snap();
    expect(sanitizeNfcSnapshot(ok)).toEqual(ok);
    for (const bad of [null, 5, 'x', {}, { ...ok, id: '' }, { ...ok, id: 'x'.repeat(65) }, { ...ok, at: 1 }, { ...ok, at: NaN }, { ...ok, state: 'weird' }, { ...ok, checks: null }, { ...ok, checks: { ...ok.checks, ndef: 'great' } }]) {
      expect(sanitizeNfcSnapshot(bad)).toBeNull();
    }
  });
  it('drops unknown fields (so an id or payload cannot survive) and nulls wrong-typed flags', () => {
    const s = sanitizeNfcSnapshot({ ...snap(), uid: '04:AA', payload: 'secret', techs: ['NfcA'], featureHce: 'x', sdk: 500 })!;
    expect(s).not.toHaveProperty('uid');
    expect(s).not.toHaveProperty('payload');
    expect(s).not.toHaveProperty('techs');
    expect(s.featureHce).toBeNull();
    expect(s.sdk).toBeNull();
  });
  it('sanitises a list: drops bad and duplicate records, sorts newest first, caps the size', () => {
    const a = snap(T0);
    const list = sanitizeNfcHistory([a, 'x', snap(T0 + 5000), { ...snap(T0 + 9000), id: a.id }, { ...snap(T0), id: 'other-id' }]);
    expect(list.map(s => s.at)).toEqual([T0 + 5000, T0]);
    expect(sanitizeNfcHistory('nope')).toEqual([]);
    const many = Array.from({ length: NFC_HISTORY_LIMIT + 30 }, (_, i) => ({ ...snap(T0 + i * 1000), id: `i${i}` }));
    expect(sanitizeNfcHistory(many)).toHaveLength(NFC_HISTORY_LIMIT);
  });
});

describe('appending', () => {
  it('adds a first record, refuses duplicates and records identical to the newest', () => {
    const a = snap(T0);
    const first = appendNfcSnapshot([], a);
    expect(first.added).toBe(true);
    expect(appendNfcSnapshot(first.list, a)).toMatchObject({ added: false, reason: 'duplicate' });
    expect(appendNfcSnapshot(first.list, snap(T0 + 60_000))).toMatchObject({ added: false, reason: 'unchanged' });
  });
  it('adds a record after a real change, including a change back to an earlier state', () => {
    let list = appendNfcSnapshot([], snap(T0)).list;
    const r = appendNfcSnapshot(list, snap(T0 + 60_000, nfcOff()));
    expect(r.added).toBe(true);
    list = r.list;
    expect(appendNfcSnapshot(list, snap(T0 + 120_000)).added).toBe(true);
  });
  it('counts a changed check result as a change', () => {
    const a = snap(T0);
    const b = { ...snap(T0 + 1000), checks: { ...a.checks, tagDetection: 'passed' as const } };
    expect(sameNfcState(a, b)).toBe(false);
    expect(appendNfcSnapshot([a], b).added).toBe(true);
  });
  it('keeps at most 100, newest first, and rejects an invalid record', () => {
    let list: ReturnType<typeof snap>[] = [];
    for (let i = 0; i < NFC_HISTORY_LIMIT + 10; i++) list = appendNfcSnapshot(list, snap(T0 + i * 60_000, i % 2 ? nfcOff() : nfcStatus())).list;
    expect(list).toHaveLength(NFC_HISTORY_LIMIT);
    expect(list[0].at).toBeGreaterThan(list[1].at);
    expect(appendNfcSnapshot([], { ...snap(), state: 'bad' as never })).toMatchObject({ added: false, reason: 'invalid' });
  });
  it('tallies passed and tested checks', () => {
    expect(nfcCheckTally(snap())).toEqual({ passed: 5, tested: 5 });
  });
});

describe('insights', () => {
  const base = (o: Partial<NfcInsightInput> = {}): NfcInsightInput => ({ status: nfcStatus(), ran: false, scan: NO_NFC_SCAN, checks: checksFor(), ...o });
  const ids = (i: NfcInsightInput, h = [] as ReturnType<typeof snap>[]) => nfcInsights(i, h, T0).findings.map(f => f.id);
  const scanned = (o: Partial<typeof NO_NFC_SCAN> = {}) => ({ ...NO_NFC_SCAN, requested: true, started: true, runMs: 12_000, ...o });

  it('says there is not enough information when Android gave no status', () => {
    const r = nfcInsights(base({ status: null }), [], T0);
    expect(r.findings.map(f => f.id)).toEqual(['insufficient-information']);
    expect(r.findings[0].limitations.join(' ')).toMatch(/does not mean NFC is faulty/);
  });
  it('reports NFC supported and enabled, with its basis', () => {
    const f = nfcInsights(base(), [], T0).findings.find(x => x.id === 'nfc-ready')!;
    expect(f.evidence.map(e => e.label)).toContain('NFC state');
    expect(f.limitations.length).toBeGreaterThan(0);
  });
  it('reports NFC supported but disabled as information, never as a defect', () => {
    const r = nfcInsights(base({ status: nfcOff() }), [], T0);
    expect(r.findings.find(x => x.id === 'nfc-disabled')!.severity).toBe('info');
    expect(r.findings.map(f => f.id)).toContain('reader-mode-unavailable');
    expect(JSON.stringify(r)).not.toMatch(/defective|broken|faulty hardware/i);
    expect(ids(base({ status: nfcOff() }))).not.toContain('nfc-ready');
  });
  it('reports unsupported hardware as different from disabled', () => {
    const r = nfcInsights(base({ status: nfcNone() }), [], T0);
    expect(r.findings.map(f => f.id)).toContain('hardware-unavailable');
    expect(r.findings.map(f => f.id)).not.toContain('nfc-disabled');
    expect(r.findings.find(f => f.id === 'hardware-unavailable')!.explanation).toMatch(/different from NFC being switched off/);
  });
  it('reports reader mode as not measured while NFC is in between', () => {
    expect(ids(base({ status: nfcStatus({ state: 'turningOn' }) }))).toContain('reader-mode-unavailable');
  });
  it('reports no tag detected only after a long enough scan, without blaming NFC', () => {
    expect(ids(base({ scan: scanned() }))).toContain('no-tag-detected');
    expect(nfcInsights(base({ scan: scanned() }), [], T0).findings.find(f => f.id === 'no-tag-detected')!.limitations.join(' ')).toMatch(/not proof of a problem/);
    expect(ids(base({ scan: scanned({ runMs: 2000 }) }))).not.toContain('no-tag-detected');
    expect(ids(base({ scan: scanned({ detections: 1, latest: tag() }) }))).not.toContain('no-tag-detected');
    expect(ids(base({ scan: { ...NO_NFC_SCAN, requested: true, blockedBy: 'nfcDisabled' } }))).not.toContain('no-tag-detected');
  });
  it('reports a detected tag, its technologies and NDEF absence', () => {
    const withTag = (latest: TagDetection) => ids(base({ scan: scanned({ detections: 1, latest }) }));
    expect(withTag(tag())).toEqual(expect.arrayContaining(['tag-detected', 'tech-available']));
    expect(withTag(tag())).not.toContain('ndef-unavailable');
    expect(withTag(tag({ ndef: null }))).toContain('ndef-unavailable');
    expect(withTag(tag({ techs: [] }))).not.toContain('tech-available');
  });
  it('never puts tag content or an id in a finding', () => {
    const r = nfcInsights(base({ ran: true, scan: scanned({ detections: 2, latest: tag({ techs: ['NfcA'] }) }) }), [], T0);
    expect(JSON.stringify(r)).not.toMatch(/https?:|uid|serial|04:/i);
  });
  it('summarises a completed diagnostic only after it was run', () => {
    expect(ids(base())).not.toContain('diagnostic-complete');
    expect(nfcInsights(base({ ran: true }), [], T0).findings.find(f => f.id === 'diagnostic-complete')!.explanation).toMatch(/5 of 8 checks were tested: 5 passed/);
    expect(nfcInsights(base(), [], T0).notes[0]).toMatch(/Run the diagnostic/);
  });
  it('notes a change since the last saved diagnostic, and sorts by severity', () => {
    const saved = [snap(T0 - 3600_000)];
    expect(ids(base({ status: nfcOff() }), saved)).toContain('state-changed');
    expect(ids(base(), saved)).not.toContain('state-changed');
    expect(nfcInsights(base({ status: nfcNone(), ran: true }), [], T0).findings[0].severity).toBe('warning');
  });
  it('claims neither ready nor disabled for an unknown state', () => {
    const r = ids(base({ status: nfcStatus({ state: 'unknown' }) }));
    expect(r).toEqual(['reader-mode-unavailable']);
  });
});
