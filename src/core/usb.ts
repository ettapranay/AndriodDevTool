import type { UsbDeviceInfo, UsbInterfaceInfo, UsbPlugged, UsbStatus } from '../native/usbInfo';

/**
 * USB and OTG analyzer: pure logic. Nothing here touches Android. Every function takes what Android reported and says
 * what it does and does not prove. A value Android did not give is "not reported" or "unavailable", never a guess.
 * Nothing here can hold a serial number: the native module never reads one.
 */

export type UsbReadingKind =
  | 'available'
  | 'supported'
  | 'unsupported'
  | 'connected'
  | 'disconnected'
  | 'noDevice'
  | 'permissionRequired'
  | 'notReported'
  | 'notMeasured'
  | 'unavailable'
  | 'error';
export type UsbReading = { kind: UsbReadingKind; text: string };

export const OTG_UNCONFIRMED = 'OTG capability cannot be confirmed from Android hardware information.';
const NO_ANSWER: UsbReading = { kind: 'unavailable', text: 'Android did not answer.' };

export const hostFeatureReading = (s: UsbStatus | null): UsbReading =>
  !s ? NO_ANSWER : s.featureHost ? { kind: 'supported', text: 'The phone declares USB host support (android.hardware.usb.host)' } : { kind: 'unsupported', text: 'The phone does not declare USB host support, so apps cannot talk to USB peripherals here' };

export const accessoryFeatureReading = (s: UsbStatus | null): UsbReading =>
  !s ? NO_ANSWER : s.featureAccessory ? { kind: 'supported', text: 'The phone declares USB accessory support (android.hardware.usb.accessory)' } : { kind: 'unsupported', text: 'The phone does not declare USB accessory support. Many phones do not; it is not a fault' };

export const hostApiReading = (s: UsbStatus | null): UsbReading =>
  !s ? NO_ANSWER : s.managerAvailable ? { kind: 'available', text: 'Android gave this app its USB manager (UsbManager)' } : { kind: 'unavailable', text: 'Android gave this app no USB manager' };

/** Hardware capability is one thing; "something is plugged in right now" is another. This reports only the second. */
export function attachmentReading(s: UsbStatus | null, devices: UsbDeviceInfo[] | null): UsbReading {
  if (!s) return NO_ANSWER;
  if (!s.featureHost || !s.managerAvailable) return { kind: 'unsupported', text: 'Not applicable: USB host support is not declared, so attached peripherals are not listed to apps' };
  const n = devices ? devices.length : s.deviceCount;
  if (n === null || n === undefined) return { kind: 'unavailable', text: 'Android did not give the list of attached devices' };
  if (n === 0) return { kind: 'noDevice', text: 'No USB peripheral is attached right now. That is normal and says nothing about the port' };
  return { kind: 'connected', text: `${n} USB ${n === 1 ? 'peripheral is' : 'peripherals are'} attached and listed by Android` };
}

export type OtgAssessment = { kind: UsbReadingKind; text: string; detail: string };

/**
 * Android has no universal "OTG supported" flag. The only conclusive evidence is a peripheral that Android has actually
 * enumerated, which means the port is acting as a host right now. The host feature alone is necessary but not sufficient
 * (it says nothing about whether the port or a cable can supply an OTG role), and its absence is not proof the port can never host.
 */
export function otgAssessment(s: UsbStatus | null, devices: UsbDeviceInfo[] | null): OtgAssessment {
  if (!s) return { kind: 'unavailable', text: 'Android did not answer, so OTG could not be assessed.', detail: '' };
  const n = devices ? devices.length : (s.deviceCount ?? 0);
  if (s.featureHost && s.managerAvailable && n > 0) {
    return { kind: 'available', text: 'An attached peripheral is enumerated, so the port is acting as a USB host right now.', detail: 'This confirms OTG host mode for that port and cable. It does not show the peripheral works, or that every port or adapter does.' };
  }
  if (!s.featureHost) {
    return { kind: 'notReported', text: OTG_UNCONFIRMED, detail: 'The phone does not declare USB host support, which suggests apps cannot use OTG here. That is not proof about the hardware itself, so no conclusion is drawn.' };
  }
  return { kind: 'notReported', text: OTG_UNCONFIRMED, detail: 'The phone declares USB host support. That is necessary for OTG but not enough to confirm it: it does not tell whether the port, an OTG adapter or a peripheral is present. Plug in an OTG adapter and a peripheral to confirm.' };
}

export const PLUGGED_LABEL: Record<UsbPlugged, string> = {
  usb: 'USB',
  ac: 'AC charger',
  wireless: 'Wireless charger',
  dock: 'Dock',
  none: 'Nothing plugged in',
  unknown: 'Not reported by Android',
};

/** Charging source from the battery state. It describes what powers the phone, not an attached peripheral. */
export const chargingSourceReading = (s: UsbStatus | null): UsbReading =>
  !s ? NO_ANSWER : s.plugged === 'unknown' ? { kind: 'notReported', text: PLUGGED_LABEL.unknown } : { kind: 'available', text: PLUGGED_LABEL[s.plugged] };

/** Android gives apps no negotiated speed, voltage, current or wattage for USB. They are never invented. */
export const notReported = (): UsbReading => ({ kind: 'notReported', text: 'Not reported by Android' });

// ------------------------------------------------------------------ hex and class names

export const hex4 = (n: number): string => `0x${(Math.max(0, Math.floor(n)) % 0x10000).toString(16).toUpperCase().padStart(4, '0')}`;
export const hex2 = (n: number): string => `0x${(Math.max(0, Math.floor(n)) % 0x100).toString(16).toUpperCase().padStart(2, '0')}`;

const CLASS_NAME: Record<number, string> = {
  0x00: 'Defined per interface',
  0x01: 'Audio',
  0x02: 'Communications (CDC)',
  0x03: 'Human interface (HID)',
  0x05: 'Physical',
  0x06: 'Still image',
  0x07: 'Printer',
  0x08: 'Mass storage',
  0x09: 'Hub',
  0x0a: 'CDC data',
  0x0b: 'Smart card',
  0x0d: 'Content security',
  0x0e: 'Video',
  0x0f: 'Personal healthcare',
  0x10: 'Audio/video',
  0x11: 'Billboard',
  0xdc: 'Diagnostic',
  0xe0: 'Wireless controller',
  0xef: 'Miscellaneous',
  0xfe: 'Application specific',
  0xff: 'Vendor specific',
};
export const className = (c: number): string => CLASS_NAME[c] ?? 'Unknown class';

// ------------------------------------------------------------------ categories

export type UsbCategory = 'storage' | 'keyboard' | 'mouse' | 'audio' | 'camera' | 'network' | 'hub' | 'serial' | 'hid' | 'other' | 'unknown';
export const USB_CATEGORIES: UsbCategory[] = ['storage', 'keyboard', 'mouse', 'audio', 'camera', 'network', 'hub', 'serial', 'hid', 'other', 'unknown'];
export const CATEGORY_LABEL: Record<UsbCategory, string> = {
  storage: 'USB storage',
  keyboard: 'Keyboard',
  mouse: 'Mouse',
  audio: 'Audio',
  camera: 'Camera',
  network: 'Network adapter',
  hub: 'USB hub',
  serial: 'Serial device',
  hid: 'HID device',
  other: 'Other',
  unknown: 'Unknown',
};

/** Category of one interface, from its class codes only. The device's name is never used. */
export function interfaceCategory(i: UsbInterfaceInfo): UsbCategory {
  switch (i.cls) {
    case 0x08:
      return 'storage';
    case 0x03:
      return i.subclass === 1 && i.protocol === 1 ? 'keyboard' : i.subclass === 1 && i.protocol === 2 ? 'mouse' : 'hid';
    case 0x01:
      return 'audio';
    case 0x0e:
      return 'camera';
    case 0x09:
      return 'hub';
    case 0x02:
      // CDC control: ACM (2) is a serial port; Ethernet/NCM/MBIM (6, 0xD, 0xE) are network adapters. Others are not guessed.
      return i.subclass === 2 ? 'serial' : i.subclass === 6 || i.subclass === 0x0d || i.subclass === 0x0e ? 'network' : 'other';
    case 0x0a:
      return 'other'; // CDC data: its meaning comes from the control interface next to it
    case 0xff:
      return 'other'; // vendor specific: could be anything, so it is not guessed
    default:
      return 'other';
  }
}

export type UsbClassification = { categories: UsbCategory[]; composite: boolean };

/**
 * Categories of a device. A device may expose several interfaces (a composite device), so the result is a list, never one
 * forced category. With no readable interface and no device-level class, the category is "unknown".
 */
export function classifyDevice(d: UsbDeviceInfo): UsbClassification {
  const set = new Set<UsbCategory>();
  if (d.deviceClass === 0x09) set.add('hub');
  for (const i of d.interfaces) set.add(interfaceCategory(i));
  // CDC control + CDC data pairs: the data interface adds nothing once the control interface has a category.
  if (set.size > 1 && set.has('other') && d.interfaces.some(i => i.cls === 0x0a) && !d.interfaces.some(i => i.cls === 0xff)) {
    const hasNamed = [...set].some(c => c !== 'other');
    if (hasNamed && d.interfaces.every(i => i.cls === 0x0a || interfaceCategory(i) !== 'other')) set.delete('other');
  }
  if (set.size === 0) set.add(d.deviceClass === 0 && d.interfaceCount === 0 ? 'unknown' : d.deviceClass !== 0 ? 'other' : 'unknown');
  const categories = USB_CATEGORIES.filter(c => set.has(c));
  const real = categories.filter(c => c !== 'other' && c !== 'unknown');
  return { categories, composite: d.interfaceCount > 1 && (real.length > 1 || categories.length > 1) };
}

export const deviceTitle = (d: UsbDeviceInfo): string => {
  const c = classifyDevice(d);
  const first = c.categories[0];
  return c.composite ? 'Composite USB device' : CATEGORY_LABEL[first];
};

export function endpointTotal(d: UsbDeviceInfo): number | null {
  if (d.interfaces.length === 0) return null;
  return d.interfaces.reduce((n, i) => n + i.endpoints, 0);
}

// ------------------------------------------------------------------ list reducer

/** Keeps one record per device key, ordered by key, and drops anything malformed. Never throws. */
export function cleanDevices(raw: unknown): UsbDeviceInfo[] {
  if (!Array.isArray(raw)) return [];
  const out = new Map<number, UsbDeviceInfo>();
  const int = (v: unknown, max: number): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : null);
  const str = (v: unknown): string | null => (typeof v === 'string' && v.trim().length > 0 ? v.trim().slice(0, 64) : null);
  for (const r of raw.slice(0, 64)) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const key = typeof o.key === 'number' && Number.isInteger(o.key) ? o.key : null;
    const vendorId = int(o.vendorId, 0xffff);
    const productId = int(o.productId, 0xffff);
    if (key === null || vendorId === null || productId === null || out.has(key)) continue;
    const interfaces: UsbInterfaceInfo[] = [];
    if (Array.isArray(o.interfaces)) {
      for (const i of o.interfaces.slice(0, 32)) {
        const io = i as Record<string, unknown> | null;
        const cls = int(io?.cls, 255);
        const subclass = int(io?.subclass, 255);
        const protocol = int(io?.protocol, 255);
        const endpoints = int(io?.endpoints, 255);
        if (cls !== null && subclass !== null && protocol !== null && endpoints !== null) interfaces.push({ cls, subclass, protocol, endpoints });
      }
    }
    out.set(key, {
      key,
      vendorId,
      productId,
      deviceClass: int(o.deviceClass, 255) ?? 0,
      deviceSubclass: int(o.deviceSubclass, 255) ?? 0,
      deviceProtocol: int(o.deviceProtocol, 255) ?? 0,
      interfaceCount: int(o.interfaceCount, 255) ?? interfaces.length,
      interfaces,
      manufacturer: str(o.manufacturer),
      product: str(o.product),
      hasPermission: typeof o.hasPermission === 'boolean' ? o.hasPermission : null,
    });
  }
  return [...out.values()].sort((a, b) => a.key - b.key);
}

// ------------------------------------------------------------------ diagnostic checks

export type UsbCheckResult = 'passed' | 'warning' | 'failed' | 'unavailable' | 'notTested';
export type UsbCheckId = 'hostHw' | 'accessoryHw' | 'hostApi' | 'attachment' | 'discovery' | 'permission' | 'interfaces' | 'otg';
export const USB_CHECK_IDS: UsbCheckId[] = ['hostHw', 'accessoryHw', 'hostApi', 'attachment', 'discovery', 'permission', 'interfaces', 'otg'];
export const USB_CHECK_RESULTS: UsbCheckResult[] = ['passed', 'warning', 'failed', 'unavailable', 'notTested'];

export type UsbCheckInput = { status: UsbStatus | null; devices: UsbDeviceInfo[] | null; ran: boolean };
export type UsbCheck = { id: UsbCheckId; label: string; result: UsbCheckResult; detail: string };

const LABEL: Record<UsbCheckId, string> = {
  hostHw: 'USB host hardware support',
  accessoryHw: 'USB accessory hardware support',
  hostApi: 'USB host API',
  attachment: 'USB attachment state',
  discovery: 'Attached device discovery',
  permission: 'USB device permission',
  interfaces: 'Device interface information',
  otg: 'OTG capability assessment',
};

/**
 * The eight checks. Failed means "the phone reports it does not have this", never "it is broken". No peripheral attached,
 * a refused permission and an unconfirmed OTG capability are conditions, so they are warnings, unavailable or not tested.
 */
export function usbChecks(i: UsbCheckInput): UsbCheck[] {
  const mk = (id: UsbCheckId, result: UsbCheckResult, detail: string): UsbCheck => ({ id, label: LABEL[id], result, detail });
  if (!i.ran) return USB_CHECK_IDS.map(id => mk(id, 'notTested', 'Not tested yet. Tap Run diagnostic.'));
  const s = i.status;
  if (!s) return USB_CHECK_IDS.map(id => mk(id, 'unavailable', 'Android did not answer, so this could not be checked.'));
  const out: UsbCheck[] = [];
  const host = s.featureHost;
  const devs = i.devices ?? [];
  const read = i.devices !== null;

  out.push(
    host
      ? mk('hostHw', 'passed', 'The phone declares USB host support (android.hardware.usb.host). This is a declaration, not a test of the port.')
      : mk('hostHw', 'failed', 'The phone does not declare USB host support. USB peripherals are unsupported for apps here; this is not a measured fault and not a failed connection.'),
  );
  out.push(
    s.featureAccessory
      ? mk('accessoryHw', 'passed', 'The phone declares USB accessory support (android.hardware.usb.accessory).')
      : mk('accessoryHw', 'unavailable', 'The phone does not declare USB accessory support. Many phones do not, and it is not a fault.'),
  );
  out.push(
    s.managerAvailable
      ? mk('hostApi', 'passed', 'Android gave this app its USB manager.')
      : host
        ? mk('hostApi', 'failed', 'USB host support is declared, but Android gave this app no USB manager.')
        : mk('hostApi', 'unavailable', 'No USB manager, which matches the missing host support.'),
  );

  if (!host || !s.managerAvailable) {
    out.push(mk('attachment', 'unavailable', 'Attached peripherals are not listed to apps without USB host support. This is unsupported hardware, not a failed connection.'));
    out.push(mk('discovery', 'unavailable', 'Device discovery needs USB host support.'));
    out.push(mk('permission', 'unavailable', 'USB device permission only applies to attached peripherals, which this phone does not list.'));
    out.push(mk('interfaces', 'unavailable', 'Interface information needs an attached peripheral.'));
  } else if (!read) {
    out.push(mk('attachment', 'unavailable', 'Android did not give the device list.'));
    out.push(mk('discovery', 'unavailable', 'Android did not give the device list.'));
    out.push(mk('permission', 'notTested', 'Needs an attached device.'));
    out.push(mk('interfaces', 'notTested', 'Needs an attached device.'));
  } else if (devs.length === 0) {
    out.push(mk('attachment', 'unavailable', 'No USB peripheral is attached right now. That is normal and does not mean the port is faulty. Plug in an OTG adapter and a peripheral to test.'));
    out.push(mk('discovery', 'notTested', 'Not tested: nothing is attached.'));
    out.push(mk('permission', 'notTested', 'Not tested: nothing is attached.'));
    out.push(mk('interfaces', 'notTested', 'Not tested: nothing is attached.'));
  } else {
    out.push(mk('attachment', 'passed', `${devs.length} USB ${devs.length === 1 ? 'peripheral is' : 'peripherals are'} attached. Android detecting a device does not show it works.`));
    out.push(mk('discovery', 'passed', 'Android listed the attached device information (identifiers, classes and interfaces). The app did not open or talk to any device.'));
    const missing = devs.filter(d => d.hasPermission === false).length;
    const unknown = devs.filter(d => d.hasPermission === null).length;
    if (unknown === devs.length) out.push(mk('permission', 'unavailable', 'Android did not say whether access has been granted.'));
    else if (missing > 0) out.push(mk('permission', 'warning', `Access has not been granted for ${missing} of ${devs.length} ${devs.length === 1 ? 'device' : 'devices'}. Listing a device needs no permission. A refusal is your choice, not a hardware failure.`));
    else out.push(mk('permission', 'passed', 'Android has granted this app access to every attached device. The app has not opened any of them.'));
    const withIf = devs.filter(d => d.interfaces.length > 0).length;
    if (withIf === devs.length) out.push(mk('interfaces', 'passed', 'Android listed interface and endpoint information for every attached device.'));
    else if (withIf > 0) out.push(mk('interfaces', 'warning', 'Interface information was not available for some attached devices.'));
    else out.push(mk('interfaces', 'unavailable', 'Android listed no interface information for the attached devices.'));
  }

  const o = otgAssessment(s, i.devices);
  out.push(o.kind === 'available' ? mk('otg', 'passed', `${o.text} ${o.detail}`) : mk('otg', 'unavailable', `${o.text} ${o.detail}`));
  return out;
}

export const USB_CHECK_MARK: Record<UsbCheckResult, string> = { passed: '✓ Passed', warning: '! Warning', failed: '✕ Failed', unavailable: 'i Unavailable', notTested: '– Not tested' };
