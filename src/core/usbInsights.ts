import { CATEGORY_LABEL, classifyDevice, hex4, OTG_UNCONFIRMED, otgAssessment, UsbCheck } from './usb';
import type { UsbSnapshot } from './usbHistory';
import type { FindingSeverity } from './health';
import type { UsbDeviceInfo, UsbStatus } from '../native/usbInfo';

/**
 * USB insights: conservative, explainable observations from real readings. Each names its basis and what it cannot show.
 * None says a port or cable is defective: nothing attached, a refused permission and an unconfirmed OTG capability are normal conditions.
 */

export type UsbFindingId =
  | 'host-supported'
  | 'host-unsupported'
  | 'accessory-unavailable'
  | 'no-peripheral'
  | 'peripheral-detected'
  | 'device-info-available'
  | 'permission-required'
  | 'device-disconnected'
  | 'otg-unconfirmed'
  | 'power-unavailable'
  | 'state-changed'
  | 'diagnostic-complete'
  | 'insufficient-information';

export type UsbFinding = {
  id: UsbFindingId;
  severity: FindingSeverity;
  title: string;
  explanation: string;
  evidence: { label: string; value: string }[];
  records: number;
  window: { from: number; to: number } | null;
  limitations: string[];
};

export type UsbInsights = { findings: UsbFinding[]; notes: string[] };

export type UsbInsightInput = {
  status: UsbStatus | null;
  devices: UsbDeviceInfo[] | null;
  ran: boolean;
  checks: UsbCheck[];
  /** A device the user had selected was detached while the screen was open. */
  goneWhileSelected: boolean;
};

const rank: Record<FindingSeverity, number> = { serious: 0, warning: 1, info: 2 };
const NOT_VERDICT = 'This reflects what Android reports. It is not a test of the port, cable or peripheral.';

export function usbInsights(input: UsbInsightInput, history: UsbSnapshot[], now: number): UsbInsights {
  const findings: UsbFinding[] = [];
  const notes: string[] = [];
  const win = { from: now, to: now };
  const add = (f: Omit<UsbFinding, 'records' | 'window'> & { records?: number; window?: UsbFinding['window'] }) => {
    if (!findings.some(x => x.id === f.id)) findings.push({ records: 1, window: win, ...f });
  };
  const s = input.status;
  if (!s) {
    add({
      id: 'insufficient-information',
      severity: 'info',
      title: 'Not enough information for a conclusion',
      explanation: 'Android did not answer the USB status request, so nothing can be said about this phone yet.',
      evidence: [{ label: 'USB status', value: 'No answer' }],
      limitations: ['This does not mean USB is faulty.'],
    });
    return { findings, notes };
  }
  const devs = input.devices ?? [];
  if (s.featureHost) {
    add({
      id: 'host-supported',
      severity: 'info',
      title: 'USB host support is declared',
      explanation: 'The phone tells apps it can act as a USB host, the role needed to use peripherals through an OTG adapter.',
      evidence: [{ label: 'Host feature', value: 'Declared' }, { label: 'USB manager', value: s.managerAvailable ? 'Available' : 'Not available' }],
      limitations: ['A declaration is not a test. It does not show the port, an adapter or any peripheral works.'],
    });
  } else {
    add({
      id: 'host-unsupported',
      severity: 'warning',
      title: 'This phone does not declare USB host support',
      explanation: 'Android does not offer apps the USB host features here, so peripherals attached through an OTG adapter are not listed to apps.',
      evidence: [{ label: 'Host feature', value: 'Not declared' }],
      limitations: ['This is what the phone declares. It is not a measurement of the port, and it is not a failed connection.'],
    });
  }
  if (!s.featureAccessory) {
    add({
      id: 'accessory-unavailable',
      severity: 'info',
      title: 'USB accessory support is not declared',
      explanation: 'The phone does not declare USB accessory mode, in which a phone is the USB peripheral of an accessory. Many phones do not.',
      evidence: [{ label: 'Accessory feature', value: 'Not declared' }],
      limitations: ['Not a fault. It only affects accessory-style gadgets.'],
    });
  }
  if (s.featureHost && s.managerAvailable) {
    if (input.devices && devs.length === 0) {
      add({
        id: 'no-peripheral',
        severity: 'info',
        title: 'No USB peripheral is attached right now',
        explanation: 'Android lists no attached USB peripherals. That is the normal state without an OTG adapter and a device.',
        evidence: [{ label: 'Attached devices', value: '0' }],
        limitations: ['This says nothing about the port or cable. Plug in an OTG adapter and a peripheral to look at a device.'],
      });
    }
    if (devs.length > 0) {
      add({
        id: 'peripheral-detected',
        severity: 'info',
        title: devs.length === 1 ? 'A USB peripheral is detected' : `${devs.length} USB peripherals are detected`,
        explanation: 'Android has enumerated attached devices, so the port is acting as a USB host right now.',
        evidence: devs.slice(0, 4).map((d, i) => ({ label: `Device ${i + 1}`, value: classifyDevice(d).categories.map(c => CATEGORY_LABEL[c]).join(' + ') })),
        limitations: ['Detection is not proof the peripheral works. The app has not opened or talked to it.'],
      });
      add({
        id: 'device-info-available',
        severity: 'info',
        title: 'USB device information is available',
        explanation: 'Android listed the identifiers, classes and interfaces of the attached device(s). The identifiers are shown on screen only and never saved.',
        evidence: devs.slice(0, 4).map((d, i) => ({ label: `Device ${i + 1} (vendor:product)`, value: `${hex4(d.vendorId)}:${hex4(d.productId)}` })),
        limitations: ['Descriptors describe what a device claims to be. No serial number is read.'],
      });
      const need = devs.filter(d => d.hasPermission === false).length;
      if (need > 0) {
        add({
          id: 'permission-required',
          severity: 'info',
          title: 'USB access has not been granted for some devices',
          explanation: 'Listing a device needs no permission, but opening one does. This app does not open devices; you can still ask Android for access to one chosen device with Check access.',
          evidence: [{ label: 'Devices without access', value: `${need} of ${devs.length}` }],
          limitations: ['A refusal is your choice, not a hardware failure.'],
        });
      }
    }
  }
  if (input.goneWhileSelected) {
    add({
      id: 'device-disconnected',
      severity: 'info',
      title: 'A device was disconnected while you were inspecting it',
      explanation: 'The device you selected was detached, so its information and any pending permission request were dropped.',
      evidence: [{ label: 'Selected device', value: 'Detached' }],
      limitations: ['Unplugging is normal. It does not suggest a faulty cable.'],
    });
  }
  const o = otgAssessment(s, input.devices);
  if (o.kind !== 'available') {
    add({
      id: 'otg-unconfirmed',
      severity: 'info',
      title: OTG_UNCONFIRMED,
      explanation: o.detail,
      evidence: [{ label: 'Host feature', value: s.featureHost ? 'Declared' : 'Not declared' }, { label: 'Attached devices', value: String(devs.length) }],
      limitations: ['Android has no universal OTG flag, so no supported or unsupported conclusion is drawn without a peripheral.'],
    });
  }
  add({
    id: 'power-unavailable',
    severity: 'info',
    title: 'USB power and speed information is not reported',
    explanation: `Android does not give apps the negotiated USB speed, voltage, current or wattage. The only power fact it exposes here is what is plugged into the phone (${s.plugged === 'unknown' ? 'not reported' : s.plugged === 'none' ? 'nothing' : s.plugged}).`,
    evidence: [{ label: 'Charging source', value: s.plugged === 'unknown' ? 'Not reported by Android' : s.plugged }, { label: 'Speed / power', value: 'Not reported by Android' }],
    limitations: ['The charging source describes what powers the phone, not an attached peripheral.'],
  });

  if (history.length > 0 && input.devices) {
    const last = history[0];
    if (last.deviceCount !== null && last.deviceCount !== devs.length && last.at <= now) {
      add({
        id: 'state-changed',
        severity: 'info',
        title: 'Attached devices differ from your last saved diagnostic',
        explanation: `The last saved diagnostic saw ${last.deviceCount} attached ${last.deviceCount === 1 ? 'device' : 'devices'}; now there ${devs.length === 1 ? 'is' : 'are'} ${devs.length}. Run and save a new diagnostic to record this.`,
        evidence: [{ label: 'Last saved', value: String(last.deviceCount) }, { label: 'Now', value: String(devs.length) }],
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
      title: 'USB diagnostic completed',
      explanation: `${tested.length} of ${input.checks.length} checks were tested: ${count('passed')} passed, ${count('warning')} with a warning, ${count('failed')} failed. Device checks are tested only while a peripheral is attached.`,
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
  findings.sort((x, y) => rank[x.severity] - rank[y.severity]);
  return { findings, notes };
}
