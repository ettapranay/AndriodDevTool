import { NFC_STATE_LABEL, NfcCheck, NfcScanFacts, NO_TAG_AFTER_MS, TagDetection } from './nfc';
import type { NfcSnapshot } from './nfcHistory';
import type { FindingSeverity } from './health';
import type { NfcStatus } from '../native/nfcInfo';

/**
 * NFC insights: conservative, explainable observations from real readings. Each names its basis and what it cannot show.
 * None says NFC is defective: switched off, no tag nearby, an unsupported tag and a tag without NDEF are normal conditions.
 */

export type NfcFindingId =
  | 'hardware-unavailable'
  | 'nfc-ready'
  | 'nfc-disabled'
  | 'reader-mode-unavailable'
  | 'no-tag-detected'
  | 'tag-detected'
  | 'tech-available'
  | 'ndef-unavailable'
  | 'state-changed'
  | 'diagnostic-complete'
  | 'insufficient-information';

export type NfcFinding = {
  id: NfcFindingId;
  severity: FindingSeverity;
  title: string;
  explanation: string;
  evidence: { label: string; value: string }[];
  records: number;
  window: { from: number; to: number } | null;
  limitations: string[];
};

export type NfcInsights = { findings: NfcFinding[]; notes: string[] };

export type NfcInsightInput = { status: NfcStatus | null; ran: boolean; scan: NfcScanFacts; checks: NfcCheck[] };

const rank: Record<FindingSeverity, number> = { serious: 0, warning: 1, info: 2 };
const NOT_VERDICT = 'This reflects settings and what Android reports. It is not a test of the NFC controller or antenna.';

export function nfcInsights(input: NfcInsightInput, history: NfcSnapshot[], now: number): NfcInsights {
  const findings: NfcFinding[] = [];
  const notes: string[] = [];
  const win = { from: now, to: now };
  const add = (f: Omit<NfcFinding, 'records' | 'window'> & { records?: number; window?: NfcFinding['window'] }) => {
    if (!findings.some(x => x.id === f.id)) findings.push({ records: 1, window: win, ...f });
  };
  const s = input.status;
  if (!s) {
    add({
      id: 'insufficient-information',
      severity: 'info',
      title: 'Not enough information for a conclusion',
      explanation: 'Android did not answer the NFC status request, so nothing can be said about this phone yet.',
      evidence: [{ label: 'NFC status', value: 'No answer' }],
      limitations: ['This build or phone may not expose NFC information to apps. It does not mean NFC is faulty.'],
    });
    return { findings, notes };
  }

  if (!s.featureNfc) {
    add({
      id: 'hardware-unavailable',
      severity: 'warning',
      title: 'This phone does not report NFC hardware',
      explanation: 'The phone does not declare the NFC hardware feature to apps, so NFC features are unsupported here. This is different from NFC being switched off.',
      evidence: [
        { label: 'Hardware feature', value: 'Not declared' },
        { label: 'Adapter', value: s.adapterPresent ? 'Present' : 'None' },
      ],
      limitations: ['This is what the phone declares. A missing declaration is not a measurement of the hardware.'],
    });
  } else if (s.state === 'off') {
    add({
      id: 'nfc-disabled',
      severity: 'info',
      title: 'NFC is supported but switched off',
      explanation: 'The phone has NFC, but it is off in Android settings, so scanning is not possible. Switch it on yourself whenever you want; this app never does.',
      evidence: [{ label: 'NFC state', value: NFC_STATE_LABEL[s.state] }],
      limitations: [NOT_VERDICT],
    });
  } else if (s.state === 'on') {
    add({
      id: 'nfc-ready',
      severity: 'info',
      title: 'NFC is supported and enabled',
      explanation: 'Android reports an NFC adapter that is switched on, so a reader-mode scan can be started.',
      evidence: [
        { label: 'NFC state', value: 'On' },
        { label: 'Foreground screen', value: s.activityAvailable ? 'Available' : 'Not available' },
      ],
      limitations: ['This shows availability. It does not measure range, speed or antenna quality.'],
    });
  }
  if (s.featureNfc && s.state !== 'on' && s.state !== 'off') {
    add({
      id: 'reader-mode-unavailable',
      severity: 'info',
      title: 'Reader mode was not measured',
      explanation: 'Reader mode can only be used while NFC is fully on, and NFC is currently changing state or unreadable.',
      evidence: [{ label: 'NFC state', value: NFC_STATE_LABEL[s.state] }],
      limitations: [NOT_VERDICT],
    });
  }
  if (s.featureNfc && s.state === 'off') {
    add({
      id: 'reader-mode-unavailable',
      severity: 'info',
      title: 'Reader mode is unavailable while NFC is off',
      explanation: 'Android offers reader mode only while NFC is on. Nothing was measured.',
      evidence: [{ label: 'NFC state', value: 'Off' }],
      limitations: [NOT_VERDICT],
    });
  }

  const sc = input.scan;
  const latest: TagDetection | null = sc.latest;
  if (sc.requested && sc.started && sc.detections === 0 && sc.runMs >= NO_TAG_AFTER_MS && !sc.blockedBy) {
    add({
      id: 'no-tag-detected',
      severity: 'info',
      title: 'No NFC tag was detected during the scan',
      explanation: 'The scan ran without error but Android reported no tag. That is common: the tag may be too far, behind a thick case or metal, of a type the phone cannot read, or held against the wrong part of the phone.',
      evidence: [
        { label: 'Scan length', value: `${Math.floor(sc.runMs / 1000)} s` },
        { label: 'Tags reported', value: '0' },
      ],
      limitations: ['This is not proof of a problem with NFC. Try another tag and move it slowly across the back of the phone.'],
    });
  }
  if (latest) {
    add({
      id: 'tag-detected',
      severity: 'info',
      title: 'An NFC tag was detected',
      explanation: 'Android reported a tag during the scan. Only technology names and NDEF metadata are shown. The tag\'s identifier and content are never read or kept.',
      evidence: [
        { label: 'Detections this scan', value: String(sc.detections) },
        { label: 'Technologies listed', value: String(latest.techs.length) },
      ],
      limitations: ['One tag says nothing about how well the phone reads other tag types.'],
    });
    if (latest.techs.length > 0) {
      add({
        id: 'tech-available',
        severity: 'info',
        title: 'Tag technology information is available',
        explanation: 'Android listed the technologies the tag uses, which tells what kind of tag it is.',
        evidence: [{ label: 'Technologies', value: latest.techs.join(', ') }],
        limitations: ['Only the technologies of the tag you scanned are shown, not everything the phone can read.'],
      });
    }
    if (!latest.ndef) {
      add({
        id: 'ndef-unavailable',
        severity: 'info',
        title: 'No NDEF information for this tag',
        explanation: latest.formatable ? 'The tag has no NDEF data but could be formatted by another app (it looks blank).' : 'The tag holds no NDEF data. Many tags and cards use other formats.',
        evidence: [{ label: 'NDEF', value: latest.formatable ? 'Formattable (blank)' : 'Not present' }],
        limitations: ['A tag without NDEF is normal and says nothing about the phone.'],
      });
    }
  }

  if (history.length > 0 && s.adapterPresent) {
    const last = history[0];
    if (last.state !== s.state && last.at <= now) {
      add({
        id: 'state-changed',
        severity: 'info',
        title: 'NFC state differs from your last saved diagnostic',
        explanation: `The last saved diagnostic found NFC ${NFC_STATE_LABEL[last.state].toLowerCase()}; it is now ${NFC_STATE_LABEL[s.state].toLowerCase()}. Run and save a new diagnostic to record the current state.`,
        evidence: [
          { label: 'Last saved', value: NFC_STATE_LABEL[last.state] },
          { label: 'Now', value: NFC_STATE_LABEL[s.state] },
        ],
        records: history.length,
        window: { from: last.at, to: now },
        limitations: ['Only snapshots you chose to save are compared.'],
      });
    }
  }

  if (input.ran) {
    const tested = input.checks.filter(c => c.result !== 'notTested');
    const count = (r: string) => tested.filter(c => c.result === r).length;
    add({
      id: 'diagnostic-complete',
      severity: 'info',
      title: 'NFC diagnostic completed',
      explanation: `${tested.length} of ${input.checks.length} checks were tested: ${count('passed')} passed, ${count('warning')} with a warning, ${count('failed')} failed. The tag checks are tested only after you scan a tag.`,
      evidence: [
        { label: 'Passed', value: String(count('passed')) },
        { label: 'Warnings', value: String(count('warning')) },
        { label: 'Failed', value: String(count('failed')) },
        { label: 'Not tested', value: String(input.checks.length - tested.length) },
      ],
      limitations: [NOT_VERDICT],
    });
  } else {
    notes.push('Run the diagnostic to test the eight checks. Until then, the overview shows only what Android reports right now.');
  }
  if (findings.length === 0) {
    add({
      id: 'insufficient-information',
      severity: 'info',
      title: 'Not enough information for a conclusion',
      explanation: 'Android reports NFC, but its state is in between or unknown, so no careful conclusion can be drawn yet.',
      evidence: [{ label: 'NFC state', value: NFC_STATE_LABEL[s.state] }],
      limitations: [NOT_VERDICT],
    });
  }
  findings.sort((x, y) => rank[x.severity] - rank[y.severity]);
  return { findings, notes };
}
