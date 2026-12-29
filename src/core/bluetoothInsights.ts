import { BondedState, BtCheck, CAPABILITY_IDS, PermState, ScanFacts, SCAN_OK_AFTER_MS, STATE_LABEL, scanErrorText } from './bluetooth';
import type { BluetoothSnapshot } from './bluetoothHistory';
import type { FindingSeverity } from './health';
import type { BluetoothStatus } from '../native/bluetoothInfo';

/**
 * Bluetooth insights: conservative, explainable observations from real readings. Each one names its basis and what it
 * cannot show. None says Bluetooth is defective: switched off, permission refused and "nothing nearby" are normal conditions.
 */

export type BluetoothFindingId =
  | 'hardware-unavailable'
  | 'bluetooth-disabled'
  | 'bluetooth-ready'
  | 'ble-unsupported'
  | 'permission-unavailable'
  | 'paired-unavailable'
  | 'scan-unavailable'
  | 'scan-no-devices'
  | 'state-changed'
  | 'diagnostic-complete'
  | 'insufficient-information';

export type BluetoothFinding = {
  id: BluetoothFindingId;
  severity: FindingSeverity;
  title: string;
  explanation: string;
  evidence: { label: string; value: string }[];
  records: number;
  window: { from: number; to: number } | null;
  limitations: string[];
};

export type BluetoothInsights = { findings: BluetoothFinding[]; notes: string[] };

export type BluetoothInsightInput = {
  status: BluetoothStatus | null;
  ran: boolean;
  connect: PermState;
  scanPerm: PermState;
  bonded: BondedState;
  scan: ScanFacts;
  checks: BtCheck[];
};

const rank: Record<FindingSeverity, number> = { serious: 0, warning: 1, info: 2 };
const NOT_VERDICT = 'This reflects settings, permissions and what Android reports. It is not a test of the Bluetooth chip or antenna.';

export function bluetoothInsights(input: BluetoothInsightInput, history: BluetoothSnapshot[], now: number): BluetoothInsights {
  const findings: BluetoothFinding[] = [];
  const notes: string[] = [];
  const win = { from: now, to: now };
  const add = (f: Omit<BluetoothFinding, 'records' | 'window'> & { records?: number; window?: BluetoothFinding['window'] }) => {
    if (!findings.some(x => x.id === f.id)) findings.push({ records: 1, window: win, ...f });
  };
  const s = input.status;

  if (!s) {
    add({
      id: 'insufficient-information',
      severity: 'info',
      title: 'Not enough information for a conclusion',
      explanation: 'Android did not answer the Bluetooth status request, so nothing can be said about this phone yet.',
      evidence: [{ label: 'Bluetooth status', value: 'No answer' }],
      limitations: ['This build or phone may not expose Bluetooth information to apps. It does not mean Bluetooth is faulty.'],
    });
    return { findings, notes };
  }

  if (!s.featureBluetooth) {
    add({
      id: 'hardware-unavailable',
      severity: 'warning',
      title: 'This phone does not report Bluetooth hardware',
      explanation: 'The phone does not declare the Bluetooth hardware feature to apps, so Bluetooth features are unavailable here.',
      evidence: [
        { label: 'Hardware feature', value: 'Not declared' },
        { label: 'Adapter', value: s.adapterPresent ? 'Present' : 'None' },
      ],
      limitations: ['This is what the phone declares. A missing declaration is not a measurement of the hardware.'],
    });
  } else if (s.state === 'off') {
    add({
      id: 'bluetooth-disabled',
      severity: 'info',
      title: 'Bluetooth is currently switched off',
      explanation: 'Bluetooth is off in Android settings. Many capabilities can only be read while it is on, so they are shown as not measured. Switch it on yourself whenever you want; this app never does.',
      evidence: [{ label: 'Adapter state', value: STATE_LABEL[s.state] }],
      limitations: [NOT_VERDICT],
    });
  } else if (s.state === 'on' && s.featureBle) {
    const yes = CAPABILITY_IDS.filter(c => s.capabilities[c] === true).length;
    add({
      id: 'bluetooth-ready',
      severity: 'info',
      title: 'Bluetooth is on and available',
      explanation: 'Android reports an adapter that is switched on, with Bluetooth Low Energy support.',
      evidence: [
        { label: 'Adapter state', value: 'On' },
        { label: 'Capabilities reported as supported', value: `${yes} of ${CAPABILITY_IDS.length}` },
      ],
      limitations: ['This shows availability. It does not measure range, speed or connection quality.'],
    });
  }

  if (s.featureBluetooth && !s.featureBle) {
    add({
      id: 'ble-unsupported',
      severity: 'info',
      title: 'Bluetooth Low Energy is not supported',
      explanation: 'The phone declares Classic Bluetooth but not Low Energy, so BLE scanning and the BLE capabilities are unavailable.',
      evidence: [
        { label: 'Classic Bluetooth', value: 'Declared' },
        { label: 'Low Energy', value: 'Not declared' },
      ],
      limitations: ['This is what the phone declares, not a measured fault.'],
    });
  }

  const refused = [input.connect, input.scanPerm].filter(p => p === 'denied' || p === 'blocked');
  if (refused.length) {
    add({
      id: 'permission-unavailable',
      severity: 'info',
      title: 'A Bluetooth permission is not allowed',
      explanation: 'Paired-device information and scanning need the Nearby devices permission on Android 12 and newer (location on Android 11 and older). Without it those two features stay off. Everything else works.',
      evidence: [
        { label: 'Paired-device access', value: input.connect === 'granted' ? 'Allowed' : input.connect === 'unknown' ? 'Not asked' : 'Not allowed' },
        { label: 'Scanning', value: input.scanPerm === 'granted' ? 'Allowed' : input.scanPerm === 'unknown' ? 'Not asked' : 'Not allowed' },
      ],
      limitations: ['A permission is your choice. It says nothing about the hardware.'],
    });
  }

  const b = input.bonded;
  if (b.kind === 'permissionRequired' || b.kind === 'bluetoothOff' || b.kind === 'failed' || b.kind === 'unavailable') {
    add({
      id: 'paired-unavailable',
      severity: 'info',
      title: 'Paired-device information is unavailable',
      explanation:
        b.kind === 'permissionRequired'
          ? 'The paired-device list needs the Nearby devices permission, which was not given.'
          : b.kind === 'bluetoothOff'
            ? 'The paired-device list is read only while Bluetooth is on.'
            : b.kind === 'unavailable'
              ? 'There is no Bluetooth adapter to read paired devices from.'
              : 'Android returned an error while the list was being read.',
      evidence: [{ label: 'Result', value: b.kind === 'permissionRequired' ? 'Permission required' : b.kind === 'bluetoothOff' ? 'Bluetooth off' : b.kind === 'unavailable' ? 'No adapter' : 'Error' }],
      limitations: ['No device names or addresses were read.'],
    });
  }

  const sc = input.scan;
  if (sc.requested && (sc.blockedBy || sc.errorCode !== null)) {
    add({
      id: 'scan-unavailable',
      severity: 'info',
      title: 'Scanning was not possible',
      explanation:
        sc.errorCode !== null
          ? scanErrorText(sc.errorCode)
          : sc.blockedBy === 'bluetoothOff'
            ? 'The scan did not start because Bluetooth is off.'
            : sc.blockedBy === 'locationOff'
              ? 'Android 11 and older return no scan results while location services are off.'
              : sc.blockedBy === 'unsupported'
                ? 'The phone reports no Low Energy scanner.'
                : sc.blockedBy === 'failed'
                  ? 'Android could not start the scan.'
                  : 'The scan needs a permission that was not given.',
      evidence: [{ label: 'Scan result', value: sc.errorCode !== null ? `Android error ${sc.errorCode}` : (sc.blockedBy ?? 'Not started') }],
      limitations: ['A refused or blocked scan is not proof of a hardware fault.'],
    });
  } else if (sc.requested && sc.started && sc.errorCode === null && sc.devices === 0 && sc.runMs >= SCAN_OK_AFTER_MS) {
    add({
      id: 'scan-no-devices',
      severity: 'info',
      title: 'No devices were discovered during the scan',
      explanation: 'The scan ran without error but Android reported no advertising device. That is common when nothing nearby is advertising, and some devices only advertise after you put them in pairing mode.',
      evidence: [
        { label: 'Scan length', value: `${Math.floor(sc.runMs / 1000)} s` },
        { label: 'Advertisers seen', value: '0' },
      ],
      limitations: ['A short scan can miss devices that advertise rarely. This is not proof of a problem with Bluetooth.'],
    });
  }

  if (history.length > 0 && s.adapterPresent) {
    const last = history[0];
    if (last.state !== s.state && last.at <= now) {
      add({
        id: 'state-changed',
        severity: 'info',
        title: 'Bluetooth state differs from your last saved diagnostic',
        explanation: `The last saved diagnostic found Bluetooth ${STATE_LABEL[last.state].toLowerCase()}; it is now ${STATE_LABEL[s.state].toLowerCase()}. Run and save a new diagnostic to record the current state.`,
        evidence: [
          { label: 'Last saved', value: STATE_LABEL[last.state] },
          { label: 'Now', value: STATE_LABEL[s.state] },
        ],
        records: history.length,
        window: { from: last.at, to: now },
        limitations: ['Only snapshots you chose to save are compared.'],
      });
    }
  }

  if (input.ran) {
    const tested = input.checks.filter(c => c.result !== 'notTested');
    const passed = tested.filter(c => c.result === 'passed').length;
    const failed = tested.filter(c => c.result === 'failed').length;
    const warned = tested.filter(c => c.result === 'warning').length;
    add({
      id: 'diagnostic-complete',
      severity: 'info',
      title: 'Bluetooth diagnostic completed',
      explanation: `${tested.length} of ${input.checks.length} checks were tested: ${passed} passed, ${warned} with a warning, ${failed} failed. Checks that need a paired-device read or a scan are tested only after you use those features.`,
      evidence: [
        { label: 'Passed', value: String(passed) },
        { label: 'Warnings', value: String(warned) },
        { label: 'Failed', value: String(failed) },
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
      explanation: 'Android reports Bluetooth, but its state is in between or unknown, so no careful conclusion can be drawn yet.',
      evidence: [{ label: 'Adapter state', value: STATE_LABEL[s.state] }],
      limitations: [NOT_VERDICT],
    });
  }
  findings.sort((x, y) => rank[x.severity] - rank[y.severity]);
  return { findings, notes };
}
