import type { BatteryInfo } from '../native/batteryInfo';
import type { CameraDevice } from '../native/cameraInfo';
import type { CpuSample, CpuStatic } from '../native/cpuInfo';
import type { StaticDeviceInfo } from '../native/deviceInfo';
import type { DisplayInfo } from '../native/displayInfo';
import type { MemoryInfo } from '../native/memoryInfo';
import type { NetworkInfo } from '../native/networkInfo';
import type { SensorDescriptor } from '../native/sensorInfo';
import type { SensorProbe } from '../native/sensorProbe';
import { capacityHealthPercent, estimateFullCapacityMah, healthLabel, sanitizeCycleCount, statusLabel as chargeLabel } from './battery';
import { facingLabel, megapixels } from './camera';
import { averageLoad, computeCoreLoads } from './cpu';
import { brightnessPercent, formatHz, refreshRates } from './display';
import { formatBytes, formatPatchDate, percent } from './format';
import { buildRamBreakdown, buildStorage, volumeLabel } from './memory';
import { connectionLabel, signalPercent, simStateLabel } from './network';
import { UnavailableReason, unavailableMessage } from './readable';
import { KEY_SENSOR_TYPES, missingKeySensors, sensorTitle } from './sensors';
import { formatTemperature } from './settings';

/**
 * One-Tap Full Diagnosis: pure evaluators. Each takes the REAL data an existing native module
 * returned and turns it into a verdict. Nothing here reads hardware, and nothing is invented:
 * a value the phone did not give is shown as "unavailable" with a reason.
 */

export type CheckId = 'software' | 'cpu' | 'battery' | 'memory' | 'storage' | 'network' | 'display' | 'camera' | 'sensors';

/**
 * passed      - every value the phone gave us is in the normal range.
 * warning     - something deserves attention, but it is not a fault (low battery, weak signal ...).
 * failed      - the phone itself reports a problem, or sent invalid numbers.
 * unavailable - the phone/Android did not give enough data to judge (the reason is shown).
 */
export type CheckStatus = 'passed' | 'warning' | 'failed' | 'unavailable';

export type CheckDetail = { label: string; value: string; status?: CheckStatus };

export type CheckResult = {
  id: CheckId;
  title: string;
  status: CheckStatus;
  summary: string;
  details: CheckDetail[];
  reason?: UnavailableReason;
};

export const CHECKS: { id: CheckId; title: string }[] = [
  { id: 'software', title: 'Software and security patch' },
  { id: 'cpu', title: 'Processor (CPU)' },
  { id: 'battery', title: 'Battery' },
  { id: 'memory', title: 'Memory (RAM)' },
  { id: 'storage', title: 'Storage' },
  { id: 'network', title: 'Network' },
  { id: 'display', title: 'Display' },
  { id: 'camera', title: 'Cameras' },
  { id: 'sensors', title: 'Sensors' },
];

export const checkStatusLabel: Record<CheckStatus, string> = {
  passed: 'Passed',
  warning: 'Warning',
  failed: 'Failed',
  unavailable: 'Unavailable',
};

export type Formatters = { bytes: (n: number) => string; temp: (celsius: number) => string };
export const DEFAULT_FORMATTERS: Formatters = {
  bytes: n => formatBytes(n),
  temp: c => formatTemperature(c, 'celsius'),
};

// ---- thresholds (this app's own limits; shown in the UI text next to the values) ----------------------
export const SECURITY_PATCH_MAX_AGE_DAYS = 365;
export const CPU_BUSY_PERCENT = 90;
export const BATTERY_LOW_PERCENT = 15;
export const BATTERY_WARM_C = 45;
export const BATTERY_HOT_C = 60;
export const CAPACITY_LOW_PERCENT = 70;
export const SOH_LOW_PERCENT = 80;
export const RAM_LOW_AVAILABLE_PERCENT = 10;
export const STORAGE_WARN_PERCENT = 90;
export const STORAGE_FAIL_PERCENT = 97;
export const WIFI_WEAK_DBM = -80;

// ---- helpers --------------------------------------------------------------------------------------------

const RANK: Record<CheckStatus, number> = { unavailable: -1, passed: 0, warning: 1, failed: 2 };

/** Worst of the rated details (passed < warning < failed). "Unavailable" and unrated details do not count. */
function rate(details: CheckDetail[]): CheckStatus | null {
  let worst: CheckStatus | null = null;
  for (const d of details) {
    if (!d.status || d.status === 'unavailable') continue;
    if (worst == null || RANK[d.status] > RANK[worst]) worst = d.status;
  }
  return worst;
}

const title = (id: CheckId) => CHECKS.find(c => c.id === id)!.title;

export function unavailableResult(id: CheckId, reason: UnavailableReason, details: CheckDetail[] = [], summary?: string): CheckResult {
  return { id, title: title(id), status: 'unavailable', summary: summary ?? unavailableMessage[reason], details, reason };
}

/** A check whose native read threw. The error text is shown; no value is guessed. */
export function errorResult(id: CheckId, message: string): CheckResult {
  return { id, title: title(id), status: 'unavailable', summary: `This check could not run: ${message}`, details: [], reason: 'notReported' };
}

function build(id: CheckId, details: CheckDetail[], summaries: Record<'passed' | 'warning' | 'failed', string>, noDataReason: UnavailableReason): CheckResult {
  const status = rate(details);
  if (status == null) return unavailableResult(id, noDataReason, details);
  return { id, title: title(id), status, summary: summaries[status as 'passed' | 'warning' | 'failed'], details };
}

const missing = (label: string, why: string): CheckDetail => ({ label, value: why, status: 'unavailable' });

// ---- software -------------------------------------------------------------------------------------------

export function evaluateSoftware(info: StaticDeviceInfo, now: Date): CheckResult {
  const details: CheckDetail[] = [
    { label: 'Device', value: `${info.manufacturer} ${info.model}` },
    { label: 'Android', value: `${info.androidVersion} (API ${info.apiLevel})` },
    { label: 'Processor type', value: `${info.is64Bit ? '64-bit' : '32-bit'}, ${info.supportedAbis[0] ?? 'unknown ABI'}` },
  ];
  const m = info.securityPatch ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(info.securityPatch) : null;
  if (!m) {
    details.push(missing('Security patch', info.securityPatch ? 'Not a readable date' : 'Android did not report one'));
  } else {
    const patch = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    const days = Math.floor((now.getTime() - patch) / 86_400_000);
    if (!Number.isFinite(days) || days < 0) {
      details.push(missing('Security patch', `${formatPatchDate(info.securityPatch!)} (a future date, cannot be judged)`));
    } else {
      details.push({
        label: 'Security patch',
        value: `${formatPatchDate(info.securityPatch!)} (${days} days old)`,
        status: days > SECURITY_PATCH_MAX_AGE_DAYS ? 'warning' : 'passed',
      });
    }
  }
  return build(
    'software',
    details,
    {
      passed: `The last security update is less than ${SECURITY_PATCH_MAX_AGE_DAYS} days old.`,
      warning: `The last security update is older than ${SECURITY_PATCH_MAX_AGE_DAYS} days. Check for a system update.`,
      failed: '',
    },
    'notReported',
  );
}

// ---- cpu --------------------------------------------------------------------------------------------------

export function evaluateCpu(stat: CpuStatic, first: CpuSample | null, second: CpuSample | null): CheckResult {
  if (!stat.cores.length) return unavailableResult('cpu', 'blockedByManufacturer', [], 'Android did not list any CPU cores for this app.');
  const details: CheckDetail[] = [
    { label: 'Cores', value: `${stat.cores.length}${stat.is64Bit ? ' (64-bit)' : ''}` },
  ];
  const loads = first && second ? computeCoreLoads(first, second) : [];
  const avg = averageLoad(loads);
  if (avg == null) {
    details.push(missing('Load (about 1 s)', unavailableMessage.restrictedByAndroid));
  } else {
    details.push({
      label: 'Load (about 1 s, includes this app)',
      value: `${Math.round(avg)}%`,
      status: avg >= CPU_BUSY_PERCENT ? 'warning' : 'passed',
    });
  }
  const live = second ? second.cores.filter(c => c.curKhz != null).length : 0;
  details.push({ label: 'Cores reporting speed', value: `${live} of ${stat.cores.length}` });

  const th = second?.thermalStatus ?? null;
  if (th == null) {
    details.push(missing('Thermal state', 'This device did not report one'));
  } else {
    const status: CheckStatus = th === 'none' || th === 'light' ? 'passed' : th === 'moderate' ? 'warning' : 'failed';
    details.push({ label: 'Thermal state (Android)', value: th, status });
  }
  return build(
    'cpu',
    details,
    {
      passed: 'The processor is not overloaded and Android reports no heat problem.',
      warning: 'The processor is very busy or getting warm.',
      failed: 'Android reports a serious heat condition for the processor.',
    },
    'restrictedByAndroid',
  );
}

// ---- battery ----------------------------------------------------------------------------------------------

export function evaluateBattery(info: BatteryInfo, fmt: Formatters, designCapacityMah: number | null): CheckResult {
  const details: CheckDetail[] = [];

  if (info.percent == null) details.push(missing('Level', unavailableMessage.notReported));
  else {
    const draining = info.status === 'discharging' || info.status === 'notCharging' || info.status === 'unknown';
    details.push({
      label: 'Level',
      value: `${info.percent}%`,
      status: info.percent < BATTERY_LOW_PERCENT && draining ? 'warning' : 'passed',
    });
  }
  details.push({ label: 'State', value: chargeLabel[info.status] });

  if (info.health === 'unknown') details.push(missing('Health (Android report)', unavailableMessage.notReported));
  else {
    const status: CheckStatus = info.health === 'good' ? 'passed' : info.health === 'cold' ? 'warning' : 'failed';
    details.push({ label: 'Health (Android report)', value: healthLabel[info.health], status });
  }

  if (info.temperatureC == null) details.push(missing('Temperature', unavailableMessage.notReported));
  else {
    const c = info.temperatureC;
    details.push({
      label: 'Temperature',
      value: fmt.temp(c),
      status: c >= BATTERY_HOT_C ? 'failed' : c >= BATTERY_WARM_C || c <= 0 ? 'warning' : 'passed',
    });
  }
  if (info.voltageMv != null) details.push({ label: 'Voltage', value: `${(info.voltageMv / 1000).toFixed(3)} V` });

  if (info.stateOfHealthPercent != null) {
    details.push({
      label: 'State of health (Android)',
      value: `${info.stateOfHealthPercent}%`,
      status: info.stateOfHealthPercent < SOH_LOW_PERCENT ? 'warning' : 'passed',
    });
  }
  const cycles = sanitizeCycleCount(info.cycleCount);
  if (cycles != null) details.push({ label: 'Charge cycles', value: String(cycles) });
  else if (info.cycleCount != null) details.push(missing('Charge cycles', 'The reported value is not believable, so it is ignored'));

  const est = estimateFullCapacityMah(info.chargeCounterUah, info.percent);
  const capPct = capacityHealthPercent(est, designCapacityMah);
  if (est != null && capPct != null) {
    details.push({
      label: 'Estimated capacity vs. your design value',
      value: `${capPct}% (about ${est} mAh of ${designCapacityMah} mAh, an estimate)`,
      status: capPct < CAPACITY_LOW_PERCENT ? 'warning' : 'passed',
    });
  } else if (est != null) {
    details.push({ label: 'Estimated full capacity', value: `about ${est} mAh (add your battery's design capacity in Settings to compare)` });
  }

  return build(
    'battery',
    details,
    {
      passed: 'Battery level, health report and temperature look normal.',
      warning: 'The battery is low, cold or warm, or its capacity looks reduced.',
      failed: 'Android reports a battery problem (health or very high temperature).',
    },
    'notReported',
  );
}

// ---- memory and storage -----------------------------------------------------------------------------------

export function evaluateMemory(info: MemoryInfo, fmt: Formatters): CheckResult {
  if (!(info.totalRamBytes > 0)) return unavailableResult('memory', 'notReported');
  const b = buildRamBreakdown(info);
  const availPct = percent(b.availableBytes, b.totalBytes);
  const details: CheckDetail[] = [
    { label: 'Total RAM', value: fmt.bytes(b.totalBytes) },
    {
      label: 'Available now',
      value: `${fmt.bytes(b.availableBytes)} (${availPct}%)`,
      status: availPct < RAM_LOW_AVAILABLE_PERCENT ? 'warning' : 'passed',
    },
    { label: 'Android low-memory signal', value: info.lowMemory ? 'Low memory' : 'Normal', status: info.lowMemory ? 'warning' : 'passed' },
  ];
  if (info.isLowRamDevice) details.push({ label: 'Device class', value: 'Marked by the maker as a low-RAM device' });
  return build(
    'memory',
    details,
    {
      passed: 'There is enough free memory and Android does not report memory pressure.',
      warning: 'Memory is running low. Closing apps may help.',
      failed: '',
    },
    'notReported',
  );
}

export function evaluateStorage(info: MemoryInfo, fmt: Formatters): CheckResult {
  const vols = info.volumes.filter(v => v.totalBytes > 0);
  if (!vols.length) return unavailableResult('storage', 'notReported');
  const details: CheckDetail[] = vols.map(v => {
    const u = buildStorage(v);
    const value = `${fmt.bytes(u.usedBytes)} used of ${fmt.bytes(u.totalBytes)} (${u.usedPercent}% full)`;
    // The system partition is read-only and full by design, so it is shown but never rated.
    if (v.kind === 'system') return { label: volumeLabel[v.kind], value };
    return {
      label: volumeLabel[v.kind],
      value,
      status: u.usedPercent >= STORAGE_FAIL_PERCENT ? 'failed' : u.usedPercent >= STORAGE_WARN_PERCENT ? 'warning' : 'passed',
    };
  });
  return build(
    'storage',
    details,
    {
      passed: 'There is plenty of free storage.',
      warning: `A storage area is more than ${STORAGE_WARN_PERCENT}% full.`,
      failed: `A storage area is more than ${STORAGE_FAIL_PERCENT}% full. Free some space.`,
    },
    'notReported',
  );
}

// ---- network ----------------------------------------------------------------------------------------------

export function evaluateNetwork(info: NetworkInfo): CheckResult {
  const details: CheckDetail[] = [];
  details.push({ label: 'Airplane mode', value: info.airplaneMode ? 'On' : 'Off', status: info.airplaneMode ? 'warning' : 'passed' });
  details.push({
    label: 'Connection',
    value: connectionLabel(info.connected, info.transports),
    status: info.connected ? 'passed' : 'warning',
  });
  if (info.connected) {
    if (info.hasInternet == null && info.validated == null) {
      details.push(missing('Internet access (Android)', 'This Android version did not report it'));
    } else {
      const ok = info.hasInternet !== false && info.validated !== false;
      details.push({
        label: 'Internet access (Android\'s own check)',
        value: ok ? 'Verified' : info.hasInternet === false ? 'No internet on this connection' : 'Android could not verify it',
        status: ok ? 'passed' : 'warning',
      });
    }
  }
  if (info.onWifi && info.wifi) {
    const rssi = info.wifi.rssiDbm;
    if (rssi == null) details.push(missing('Wi-Fi signal', unavailableMessage.notReported));
    else {
      details.push({
        label: 'Wi-Fi signal',
        value: `${rssi} dBm (${signalPercent(rssi)}%)`,
        status: rssi <= WIFI_WEAK_DBM ? 'warning' : 'passed',
      });
    }
  }
  if (info.cellular) details.push({ label: 'SIM', value: simStateLabel(info.cellular.simState) });
  return build(
    'network',
    details,
    {
      passed: 'Connected, and Android verified internet access. (This app sends nothing; it only reads Android\'s verdict.)',
      warning: 'Not connected, in airplane mode, or the connection is weak or unverified. This can be normal if you are offline.',
      failed: '',
    },
    'notReported',
  );
}

// ---- display ----------------------------------------------------------------------------------------------

export function evaluateDisplay(info: DisplayInfo): CheckResult {
  if (!(info.widthPx > 0) || !(info.heightPx > 0)) return unavailableResult('display', 'notReported');
  const rates = refreshRates(info.modes, info.widthPx, info.heightPx);
  const details: CheckDetail[] = [
    { label: 'Screen mode', value: `${info.widthPx} × ${info.heightPx} px at ${info.densityDpi} dpi`, status: info.densityDpi > 0 ? 'passed' : 'warning' },
    info.refreshRate > 0
      ? { label: 'Refresh rate now', value: formatHz(Math.round(info.refreshRate * 10) / 10), status: 'passed' }
      : missing('Refresh rate now', unavailableMessage.notReported),
  ];
  if (rates.length) details.push({ label: 'Supported rates', value: rates.map(formatHz).join(', ') });
  if (info.hdrTypes.length) details.push({ label: 'HDR formats', value: String(info.hdrTypes.length) });
  const b = brightnessPercent(info.brightness);
  if (b != null) details.push({ label: 'Brightness setting', value: `${b}%` });
  return build(
    'display',
    details,
    {
      passed: 'Android reports a valid screen mode. This cannot find dead pixels or touch faults: use the Tests tab for those.',
      warning: 'Android reported an unusual screen value.',
      failed: '',
    },
    'notReported',
  );
}

// ---- cameras ----------------------------------------------------------------------------------------------

export function evaluateCamera(cams: CameraDevice[]): CheckResult {
  if (!cams.length) return unavailableResult('camera', 'notSupportedByHardware', [], 'Android lists no cameras on this device.');
  const details: CheckDetail[] = cams.map(c => {
    const mp = megapixels(c.maxJpeg ?? c.pixelArray);
    return {
      label: `${facingLabel(c.facing)} camera (id ${c.id})`,
      value: mp != null && mp > 0 ? `${mp} MP${c.flash ? ', flash' : ''}` : 'Android gave no picture size',
      status: mp != null && mp > 0 ? 'passed' : 'warning',
    };
  });
  return build(
    'camera',
    details,
    {
      passed: `Android describes ${cams.length} camera${cams.length === 1 ? '' : 's'}. This reads their specs only; it does not take a picture. Use Tools → Camera measure to see a live preview.`,
      warning: 'A camera is listed without a picture size. It may not work.',
      failed: '',
    },
    'notReported',
  );
}

// ---- sensors ----------------------------------------------------------------------------------------------

export function evaluateSensors(list: SensorDescriptor[], probes: SensorProbe[], probeMs: number): CheckResult {
  if (!list.length) return unavailableResult('sensors', 'notSupportedByHardware', [], 'Android lists no sensors on this device.');
  const details: CheckDetail[] = [{ label: 'Sensors listed by Android', value: String(list.length) }];
  for (const type of KEY_SENSOR_TYPES) {
    const s = list.find(x => x.type === type && !x.isDynamic);
    if (!s) continue;
    const name = sensorTitle(s);
    if (s.reportingMode !== 0) {
      details.push({ label: name, value: 'Present. It reports only when its value changes, so it is not probed here (see the Tests tab)' });
      continue;
    }
    const p = probes.find(x => x.id === s.id);
    if (!p) details.push({ label: name, value: 'Not probed' });
    else if (p.status === 'permissionRequired') details.push(missing(name, 'Needs a permission this check does not ask for'));
    else if (p.status === 'notStreamable') details.push(missing(name, 'Cannot be streamed'));
    else if (p.status === 'failed') details.push({ label: name, value: `Could not start${p.message ? `: ${p.message}` : ''}`, status: 'warning' });
    else if (p.events === 0) details.push({ label: name, value: `No readings in ${probeMs / 1000} s (it may be switched off by a privacy setting)`, status: 'warning' });
    else if (!p.allFinite) details.push({ label: name, value: 'Sent invalid numbers', status: 'failed' });
    else details.push({ label: name, value: `Live: ${p.events} readings in ${probeMs / 1000} s`, status: 'passed' });
  }
  const absent = missingKeySensors(list);
  if (absent.length) details.push(missing('Not on this phone', absent.join(', ')));
  return build(
    'sensors',
    details,
    {
      passed: 'Every continuous sensor that was probed delivered real readings.',
      warning: 'A sensor is listed but did not deliver readings.',
      failed: 'A sensor sent invalid numbers.',
    },
    'notSupportedByHardware',
  );
}

// ---- overall -----------------------------------------------------------------------------------------------

export type Overall = {
  status: CheckStatus;
  counts: Record<CheckStatus, number>;
  headline: string;
  note: string | null;
};

export function overallResult(results: CheckResult[]): Overall {
  const counts: Record<CheckStatus, number> = { passed: 0, warning: 0, failed: 0, unavailable: 0 };
  for (const r of results) counts[r.status] += 1;
  const status: CheckStatus = counts.failed ? 'failed' : counts.warning ? 'warning' : counts.passed ? 'passed' : 'unavailable';
  const headline =
    status === 'failed'
      ? `${counts.failed} problem${counts.failed === 1 ? '' : 's'} found`
      : status === 'warning'
        ? `Passed with ${counts.warning} warning${counts.warning === 1 ? '' : 's'}`
        : status === 'passed'
          ? 'Everything that could be checked passed'
          : 'Nothing could be checked';
  const note = counts.unavailable
    ? `${counts.unavailable} check${counts.unavailable === 1 ? '' : 's'} could not be completed on this device. They are not counted as passed.`
    : null;
  return { status, counts, headline, note };
}

export const DIAGNOSIS_DISCLAIMER =
  'This is a software check built from readings Android gives apps. It cannot find every fault, for example dead pixels, a weak speaker or a scratched camera lens. Use the Tests tab for those.';

export type DiagnosisReport = {
  startedAt: number;
  durationMs: number;
  results: CheckResult[];
  overall: Overall;
};
