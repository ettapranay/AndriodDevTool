import type { AdapterState, BluetoothEvent, BluetoothStatus, BondedDevice, CapabilityId, RawScanDevice } from '../native/bluetoothInfo';

/**
 * Bluetooth analyzer: pure logic. Nothing here touches Android. Every function takes what Android reported and says
 * what it does and does not prove. A value Android did not give is "not measured" or "unavailable", never a guess.
 */

export type PermState = 'unknown' | 'granted' | 'denied' | 'blocked';

/** The seven ways a reading can be shown. Every row on the screen is exactly one of these. */
export type ReadingKind = 'available' | 'unavailable' | 'unsupported' | 'permissionRequired' | 'disabled' | 'notMeasured' | 'error';

export type Reading = { kind: ReadingKind; text: string };

export const SCAN_MAX_MS = 30_000;
/** A scan counts as "ran" for the diagnostic after this long without an error from Android. */
export const SCAN_OK_AFTER_MS = 3_000;
export const SCAN_DEVICE_CAP = 200;

export const STATE_LABEL: Record<AdapterState, string> = {
  on: 'On',
  off: 'Off',
  turningOn: 'Turning on',
  turningOff: 'Turning off',
  unavailable: 'Unavailable',
  unknown: 'Unknown',
};

export const ADAPTER_STATES: AdapterState[] = ['on', 'off', 'turningOn', 'turningOff', 'unavailable', 'unknown'];
export const CAPABILITY_IDS: CapabilityId[] = ['central', 'peripheral', 'multipleAdvertisement', 'extendedAdvertising', 'periodicAdvertising', 'le2mPhy', 'leCodedPhy', 'offloadedFiltering'];

export const CAPABILITY_LABEL: Record<CapabilityId, string> = {
  central: 'BLE central (client, can scan and connect)',
  peripheral: 'BLE peripheral (server, can advertise)',
  multipleAdvertisement: 'Multiple advertisements',
  extendedAdvertising: 'Extended advertising',
  periodicAdvertising: 'Periodic advertising',
  le2mPhy: 'LE 2M PHY',
  leCodedPhy: 'LE Coded PHY',
  offloadedFiltering: 'Offloaded scan filtering',
};

const LE_ONLY: CapabilityId[] = CAPABILITY_IDS;

/** What the phone says about Classic Bluetooth, from the hardware feature flag only. */
export function classicReading(s: BluetoothStatus | null): Reading {
  if (!s) return { kind: 'unavailable', text: 'Unavailable. Android did not answer.' };
  return s.featureBluetooth
    ? { kind: 'available', text: 'Supported (the phone declares Classic Bluetooth)' }
    : { kind: 'unsupported', text: 'Not reported by this phone' };
}

export function bleReading(s: BluetoothStatus | null): Reading {
  if (!s) return { kind: 'unavailable', text: 'Unavailable. Android did not answer.' };
  return s.featureBle
    ? { kind: 'available', text: 'Supported (the phone declares Bluetooth Low Energy)' }
    : { kind: 'unsupported', text: 'Not reported by this phone' };
}

export function stateReading(s: BluetoothStatus | null): Reading {
  if (!s) return { kind: 'unavailable', text: 'Unavailable. Android did not answer.' };
  if (!s.adapterPresent || s.state === 'unavailable') return { kind: 'unavailable', text: 'No Bluetooth adapter is available to apps' };
  if (s.state === 'on') return { kind: 'available', text: 'On' };
  if (s.state === 'off') return { kind: 'disabled', text: 'Off (switched off in Android settings)' };
  if (s.state === 'unknown') return { kind: 'error', text: 'Android gave a state this app does not recognise' };
  return { kind: 'notMeasured', text: STATE_LABEL[s.state] };
}

/**
 * One capability. Android answers "false" for most of these while Bluetooth is off, so a false answer is trusted only
 * when the adapter is on; otherwise the capability is "not measured", not "unsupported".
 */
export function capabilityReading(s: BluetoothStatus | null, id: CapabilityId): Reading {
  if (!s) return { kind: 'unavailable', text: 'Unavailable. Android did not answer.' };
  if (!s.adapterPresent) return { kind: 'unavailable', text: 'No Bluetooth adapter' };
  if (LE_ONLY.includes(id) && !s.featureBle) return { kind: 'unsupported', text: 'Unsupported (the phone declares no Bluetooth Low Energy)' };
  if (s.state !== 'on') return { kind: s.state === 'off' ? 'disabled' : 'notMeasured', text: s.state === 'off' ? 'Not measured: Bluetooth is off' : 'Not measured: Bluetooth is not fully on' };
  const v = s.capabilities[id];
  if (v === true) return { kind: 'available', text: 'Supported' };
  if (v === false) return { kind: 'unsupported', text: 'Not supported by this phone' };
  return { kind: 'unavailable', text: 'Unavailable. Android did not say.' };
}

export const permissionText = (p: PermState, runtime: boolean): string =>
  !runtime && p === 'granted' ? 'Granted when the app was installed' : p === 'granted' ? 'Allowed' : p === 'denied' ? 'Not allowed' : p === 'blocked' ? 'Blocked in Android settings' : 'Not asked yet';

/** Merges what Android says (granted) with what this screen remembers about a refusal. */
export const permState = (granted: boolean | undefined, remembered: PermState): PermState => (granted ? 'granted' : remembered === 'denied' || remembered === 'blocked' ? remembered : 'unknown');

// ------------------------------------------------------------------ paired devices

const MAJOR_CLASS: Record<number, string> = {
  0x0000: 'Miscellaneous',
  0x0100: 'Computer',
  0x0200: 'Phone',
  0x0300: 'Networking',
  0x0400: 'Audio or video',
  0x0500: 'Input device',
  0x0600: 'Imaging',
  0x0700: 'Wearable',
  0x0800: 'Toy',
  0x0900: 'Health',
  0x1f00: 'Uncategorised',
};

export const majorClassLabel = (c: number | null): string => (c === null ? 'Unavailable' : (MAJOR_CLASS[c] ?? 'Unavailable'));

export const deviceTypeLabel = (t: number): string => (t === 1 ? 'Classic' : t === 2 ? 'Low Energy' : t === 3 ? 'Dual mode (Classic and Low Energy)' : 'Unavailable');

export const bondLabel = (b: BondedDevice['bond']): string => (b === 'bonded' ? 'Paired' : b === 'bonding' ? 'Pairing in progress' : 'Not paired');

/** A paired device is never called connected unless Android's audio profiles said so. */
export function connectionLabel(d: BondedDevice, connectionChecked: boolean): string {
  if (d.audioConnection === 'connected') return 'Connected (audio)';
  if (d.audioConnection === 'notConnected' && connectionChecked) return 'Not connected to audio. Other connection types are not checked.';
  return 'Unavailable';
}

export type BondedState =
  | { kind: 'notRequested' }
  | { kind: 'loading' }
  | { kind: 'ok'; devices: BondedDevice[]; connectionChecked: boolean }
  | { kind: 'permissionRequired' | 'bluetoothOff' | 'unavailable' | 'failed' };

// ------------------------------------------------------------------ scan

export type ScanDevice = RawScanDevice & { firstSeen: number; lastSeen: number };

export type ScanSession = {
  id: number;
  startedAt: number;
  devices: ScanDevice[];
  resultEvents: number;
  errorCode: number | null;
  endReason: 'timeLimit' | 'bluetoothOff' | 'permissionLost' | null;
};

export const newScan = (id: number, startedAt: number): ScanSession => ({ id, startedAt, devices: [], resultEvents: 0, errorCode: null, endReason: null });

const finiteRssi = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= -127 && n <= 20;

/** Applies one native event. Events from another scan, and malformed devices, are ignored. */
export function reduceBluetoothEvent(s: ScanSession, e: BluetoothEvent, now: number): ScanSession {
  if (!e || e.scanId !== s.id) return s;
  if (e.type === 'error') return { ...s, errorCode: typeof e.code === 'number' ? e.code : -1 };
  if (e.type === 'ended') return { ...s, endReason: e.reason };
  if (e.type !== 'results' || !Array.isArray(e.devices)) return s;
  const map = new Map(s.devices.map(d => [d.key, d]));
  for (const d of e.devices) {
    if (!d || typeof d.key !== 'number' || !finiteRssi(d.rssi)) continue;
    const old = map.get(d.key);
    if (!old && map.size >= SCAN_DEVICE_CAP) continue;
    map.set(d.key, {
      key: d.key,
      name: typeof d.name === 'string' && d.name.trim() ? d.name.trim().slice(0, 64) : null,
      rssi: d.rssi,
      connectable: typeof d.connectable === 'boolean' ? d.connectable : null,
      txPower: typeof d.txPower === 'number' && Number.isFinite(d.txPower) ? d.txPower : null,
      serviceCount: typeof d.serviceCount === 'number' && d.serviceCount >= 0 ? Math.min(d.serviceCount, 99) : 0,
      firstSeen: old?.firstSeen ?? now,
      lastSeen: now,
    });
  }
  return { ...s, devices: [...map.values()], resultEvents: s.resultEvents + 1 };
}

/** Strongest first. */
export const sortedDevices = (s: ScanSession): ScanDevice[] => [...s.devices].sort((a, b) => b.rssi - a.rssi || a.key - b.key);

/** This app's own words for RSSI (dBm, closer to 0 is stronger). Android has no official bands. */
export const RSSI_BANDS = { strong: -60, fair: -75 } as const;
export const rssiBand = (rssi: number): 'Strong' | 'Fair' | 'Weak' => (rssi >= RSSI_BANDS.strong ? 'Strong' : rssi >= RSSI_BANDS.fair ? 'Fair' : 'Weak');

const SCAN_ERRORS: Record<number, string> = {
  1: 'a scan was already running',
  2: 'the scan could not be registered',
  3: 'Android had an internal error',
  4: 'this phone does not support the scan type',
  5: 'the Bluetooth chip is out of scan resources',
  6: 'scans were started too often',
};
export const scanErrorText = (code: number): string => `Android refused or stopped the scan: ${SCAN_ERRORS[code] ?? `error code ${code}`}.`;

export const SCAN_END_TEXT: Record<NonNullable<ScanSession['endReason']>, string> = {
  timeLimit: `The scan stopped by itself after ${SCAN_MAX_MS / 1000} seconds to save battery.`,
  bluetoothOff: 'The scan stopped because Bluetooth was switched off.',
  permissionLost: 'The scan stopped because the permission was removed.',
};

export const formatSeconds = (ms: number): string => `${Math.max(0, Math.floor(ms / 1000))} s`;

// ------------------------------------------------------------------ diagnostic checks

export type CheckResult = 'passed' | 'warning' | 'failed' | 'unavailable' | 'notTested';
export type BtCheckId = 'hardware' | 'adapter' | 'enabled' | 'ble' | 'bleCapability' | 'permission' | 'bonded' | 'scan';
export const CHECK_IDS: BtCheckId[] = ['hardware', 'adapter', 'enabled', 'ble', 'bleCapability', 'permission', 'bonded', 'scan'];
export const CHECK_RESULTS: CheckResult[] = ['passed', 'warning', 'failed', 'unavailable', 'notTested'];

export type ScanFacts = {
  requested: boolean;
  /** Why the scan could not start, if it did not. */
  blockedBy: null | 'permissionRequired' | 'bluetoothOff' | 'locationOff' | 'unsupported' | 'failed' | 'denied' | 'blocked';
  started: boolean;
  runMs: number;
  devices: number;
  errorCode: number | null;
};

export const NO_SCAN: ScanFacts = { requested: false, blockedBy: null, started: false, runMs: 0, devices: 0, errorCode: null };

export type CheckInput = {
  status: BluetoothStatus | null;
  /** The user tapped Run diagnostic. */
  ran: boolean;
  connect: PermState;
  scanPerm: PermState;
  bonded: BondedState;
  scan: ScanFacts;
};

export type BtCheck = { id: BtCheckId; label: string; result: CheckResult; detail: string };

const LABEL: Record<BtCheckId, string> = {
  hardware: 'Bluetooth hardware',
  adapter: 'Bluetooth adapter',
  enabled: 'Bluetooth enabled',
  ble: 'Bluetooth Low Energy support',
  bleCapability: 'BLE capabilities',
  permission: 'Bluetooth permissions',
  bonded: 'Paired-device access',
  scan: 'BLE scan',
};

/**
 * The eight checks. Failed means "the phone reports it does not have this", never "it is broken". Switched off, permission
 * not given and nothing nearby are conditions and choices, so they are warnings or not tested, and the text says why.
 */
export function btChecks(i: CheckInput): BtCheck[] {
  const s = i.status;
  const mk = (id: BtCheckId, result: CheckResult, detail: string): BtCheck => ({ id, label: LABEL[id], result, detail });
  if (!i.ran) return CHECK_IDS.map(id => mk(id, 'notTested', 'Not tested yet. Tap Run diagnostic.'));
  if (!s) return CHECK_IDS.map(id => mk(id, 'unavailable', 'Android did not answer, so this could not be checked.'));

  const out: BtCheck[] = [];
  out.push(
    s.featureBluetooth
      ? mk('hardware', 'passed', 'The phone declares Bluetooth hardware (android.hardware.bluetooth).')
      : mk('hardware', 'failed', 'The phone does not report Bluetooth hardware to apps. This is what the phone declares, not a measured fault.'),
  );
  out.push(
    s.adapterPresent
      ? mk('adapter', 'passed', 'Android provides a Bluetooth adapter to apps.')
      : s.featureBluetooth
        ? mk('adapter', 'failed', 'The phone declares Bluetooth hardware, but Android gave this app no adapter.')
        : mk('adapter', 'unavailable', 'There is no hardware, so there is no adapter to check.'),
  );
  if (!s.adapterPresent) out.push(mk('enabled', 'unavailable', 'There is no adapter, so its state cannot be read.'));
  else if (s.state === 'on') out.push(mk('enabled', 'passed', 'Bluetooth is switched on.'));
  else if (s.state === 'off') out.push(mk('enabled', 'warning', 'Bluetooth is switched off. That is a setting, not a fault. Switch it on in Android settings; this app never does it for you.'));
  else if (s.state === 'turningOn' || s.state === 'turningOff') out.push(mk('enabled', 'warning', 'Bluetooth is changing state. Run the diagnostic again in a moment.'));
  else out.push(mk('enabled', 'unavailable', 'Android did not give a state this app could read.'));

  out.push(
    s.featureBle
      ? mk('ble', 'passed', 'The phone declares Bluetooth Low Energy (android.hardware.bluetooth_le).')
      : mk('ble', 'failed', 'The phone does not report Bluetooth Low Energy. This is what it declares, not a measured fault.'),
  );

  if (!s.featureBle) out.push(mk('bleCapability', 'unavailable', 'There is no Low Energy support, so its capabilities do not apply.'));
  else if (s.state !== 'on') out.push(mk('bleCapability', 'unavailable', 'Android reports most Low Energy capabilities only while Bluetooth is on. Not measured.'));
  else {
    const known = CAPABILITY_IDS.filter(c => s.capabilities[c] !== null && s.capabilities[c] !== undefined);
    const yes = known.filter(c => s.capabilities[c] === true).length;
    if (known.length === 0) out.push(mk('bleCapability', 'unavailable', 'Android gave no capability values.'));
    else if (s.capabilities.central === true) out.push(mk('bleCapability', 'passed', `Android reports ${yes} of ${known.length} capabilities as supported, including BLE central.`));
    else out.push(mk('bleCapability', 'warning', `Android reports ${yes} of ${known.length} capabilities as supported, but not BLE central (scanning).`));
  }

  const needScanText = s.runtimePermissions ? 'Nearby devices' : 'location (Android 11 and older need it to scan)';
  const grantedAll = i.connect === 'granted' && i.scanPerm === 'granted';
  const refused = i.connect === 'denied' || i.connect === 'blocked' || i.scanPerm === 'denied' || i.scanPerm === 'blocked';
  if (grantedAll) out.push(mk('permission', 'passed', s.runtimePermissions ? 'Nearby devices is allowed for paired-device access and scanning.' : 'Paired-device access is granted by install; scanning has its location permission.'));
  else if (refused) out.push(mk('permission', 'warning', `A permission was refused (${needScanText}). That is your choice, not a hardware result. You can allow it when you use that feature.`));
  else out.push(mk('permission', 'notTested', `Not asked yet. The app asks for ${needScanText} only when you tap Show paired devices or Start scan.`));

  const b = i.bonded;
  if (b.kind === 'notRequested' || b.kind === 'loading') out.push(mk('bonded', 'notTested', 'Not tested. Tap Show paired devices to test access.'));
  else if (b.kind === 'ok') out.push(mk('bonded', 'passed', `Android returned the paired-device list (${b.devices.length} ${b.devices.length === 1 ? 'device' : 'devices'}).`));
  else if (b.kind === 'permissionRequired') out.push(mk('bonded', 'warning', 'Paired-device access needs Nearby devices permission, which was not given. Not a hardware result.'));
  else if (b.kind === 'bluetoothOff') out.push(mk('bonded', 'warning', 'Bluetooth is off, so the paired-device list was not read.'));
  else if (b.kind === 'unavailable') out.push(mk('bonded', 'unavailable', 'There is no adapter to read paired devices from.'));
  else out.push(mk('bonded', 'failed', 'Android returned an error while reading the paired-device list.'));

  const sc = i.scan;
  if (!sc.requested) out.push(mk('scan', 'notTested', 'Not tested. Tap Start scan to test scanning.'));
  else if (sc.blockedBy === 'denied' || sc.blockedBy === 'blocked' || sc.blockedBy === 'permissionRequired') out.push(mk('scan', 'warning', 'The scan did not start because the permission was not given. Not a hardware result.'));
  else if (sc.blockedBy === 'bluetoothOff') out.push(mk('scan', 'warning', 'The scan did not start because Bluetooth is off.'));
  else if (sc.blockedBy === 'locationOff') out.push(mk('scan', 'warning', 'Android 11 and older return no scan results while location services are off. Switch them on in Android settings; this app never does.'));
  else if (sc.blockedBy === 'unsupported') out.push(mk('scan', 'failed', 'The phone reports no Low Energy scanner. This is what it declares, not a measured fault.'));
  else if (sc.blockedBy === 'failed') out.push(mk('scan', 'failed', 'Android could not start the scan.'));
  else if (sc.errorCode !== null) out.push(mk('scan', 'failed', scanErrorText(sc.errorCode)));
  else if (sc.started && (sc.runMs >= SCAN_OK_AFTER_MS || sc.devices > 0)) {
    out.push(mk('scan', 'passed', sc.devices > 0 ? `Android ran the scan without error and reported ${sc.devices} ${sc.devices === 1 ? 'advertiser' : 'advertisers'}.` : 'Android ran the scan without error. Finding no devices does not show a problem: nothing nearby may be advertising.'));
  } else out.push(mk('scan', 'notTested', 'The scan ran for too short a time to judge. Let it run for a few seconds.'));
  return out;
}

export const CHECK_MARK: Record<CheckResult, string> = { passed: '✓ Passed', warning: '! Warning', failed: '✕ Failed', unavailable: 'i Unavailable', notTested: '– Not tested' };
