import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CHECKS,
  CheckId,
  CheckResult,
  DiagnosisReport,
  errorResult,
  evaluateBattery,
  evaluateCamera,
  evaluateCpu,
  evaluateDisplay,
  evaluateMemory,
  evaluateNetwork,
  evaluateSensors,
  evaluateSoftware,
  evaluateStorage,
  Formatters,
  overallResult,
} from '../core/diagnosis';
import { KEY_SENSOR_TYPES } from '../core/sensors';
import { formatTemperature } from '../core/settings';
import { getBatteryInfo } from '../native/batteryInfo';
import { getCameras } from '../native/cameraInfo';
import { getCpuSample, getCpuStatic } from '../native/cpuInfo';
import { getStaticInfo } from '../native/deviceInfo';
import { getDisplayInfo } from '../native/displayInfo';
import { getMemoryInfo } from '../native/memoryInfo';
import { getNetworkInfo } from '../native/networkInfo';
import { getSensors, SensorDescriptor } from '../native/sensorInfo';
import { probeSensors } from '../native/sensorProbe';
import { useSettingsStore } from '../store/settingsStore';
import { useBytesFormatter } from './useBytesFormatter';

/** Everything the diagnosis reads. Defaults to the app's real native wrappers; tests pass fakes. */
export type DiagnosisDeps = {
  getStaticInfo: typeof getStaticInfo;
  getCpuStatic: typeof getCpuStatic;
  getCpuSample: typeof getCpuSample;
  getBatteryInfo: typeof getBatteryInfo;
  getMemoryInfo: typeof getMemoryInfo;
  getNetworkInfo: typeof getNetworkInfo;
  getDisplayInfo: typeof getDisplayInfo;
  getCameras: typeof getCameras;
  getSensors: typeof getSensors;
  probeSensors: typeof probeSensors;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
};

export const realDeps: DiagnosisDeps = {
  getStaticInfo,
  getCpuStatic,
  getCpuSample,
  getBatteryInfo,
  getMemoryInfo,
  getNetworkInfo,
  getDisplayInfo,
  getCameras,
  getSensors,
  probeSensors,
  now: () => Date.now(),
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
};

export const CPU_SAMPLE_GAP_MS = 1000;
export const SENSOR_PROBE_MS = 1500;

export type RowState = 'pending' | 'running' | 'done';
export type DiagnosisRow = { id: CheckId; title: string; state: RowState; result?: CheckResult };
export type DiagnosisPhase = 'idle' | 'running' | 'done' | 'cancelled';

const initialRows = (): DiagnosisRow[] => CHECKS.map(c => ({ id: c.id, title: c.title, state: 'pending' }));

/** The sensors worth probing: one continuous (streaming) sensor per key type. */
function probeCandidates(list: SensorDescriptor[]): SensorDescriptor[] {
  const out: SensorDescriptor[] = [];
  for (const type of KEY_SENSOR_TYPES) {
    const s = list.find(x => x.type === type && !x.isDynamic);
    if (s && s.reportingMode === 0) out.push(s);
  }
  return out;
}

/**
 * Runs every supported check one after another and reports live progress. It reuses the app's
 * native wrappers and core logic; each check is isolated, so one failing read never stops the rest.
 * Nothing runs until start() is called, and everything stops if the screen unmounts or cancel() is called.
 */
export function useFullDiagnosis(deps: DiagnosisDeps = realDeps) {
  const formatBytes = useBytesFormatter();
  const tempUnit = useSettingsStore(s => s.temperatureUnit);
  const designMah = useSettingsStore(s => s.designCapacityMah);

  const [phase, setPhase] = useState<DiagnosisPhase>('idle');
  const [rows, setRows] = useState<DiagnosisRow[]>(initialRows);
  const [report, setReport] = useState<DiagnosisReport | null>(null);

  const run = useRef(0); // id of the current run; changing it cancels older ones
  const mounted = useRef(true);
  const phaseRef = useRef<DiagnosisPhase>('idle');
  const previous = useRef<Promise<void>>(Promise.resolve()); // the last run, so a new one never overlaps it
  const latest = useRef({ formatBytes, tempUnit, designMah, deps });
  latest.current = { formatBytes, tempUnit, designMah, deps };

  const setPhaseBoth = (p: DiagnosisPhase) => {
    phaseRef.current = p;
    if (mounted.current) setPhase(p);
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      run.current += 1; // stop an unfinished run
    };
  }, []);

  const start = useCallback(async () => {
    if (phaseRef.current === 'running') return;
    const me = ++run.current;
    const alive = () => mounted.current && run.current === me;
    const { formatBytes: fb, tempUnit: tu, designMah: dm, deps: d } = latest.current;
    const fmt: Formatters = { bytes: n => fb(n), temp: c => formatTemperature(c, tu) };

    const startedAt = d.now();
    setReport(null);
    setRows(initialRows());
    setPhaseBoth('running');

    // A cancelled run may still be finishing its sensor probe; wait so the two never fight over a sensor.
    let release!: () => void;
    const wait = previous.current;
    previous.current = new Promise<void>(r => (release = r));
    await wait;
    try {
      await execute();
    } finally {
      release();
    }

    async function execute() {

      const memoryOnce = (() => {
        let p: ReturnType<typeof d.getMemoryInfo> | null = null;
        return () => (p ??= d.getMemoryInfo());
      })();

      const steps: { id: CheckId; run: () => Promise<CheckResult> }[] = [
        { id: 'software', run: async () => evaluateSoftware(await d.getStaticInfo(), new Date(d.now())) },
        {
          id: 'cpu',
          run: async () => {
            const stat = await d.getCpuStatic();
            const first = await d.getCpuSample().catch(() => null);
            await d.sleep(CPU_SAMPLE_GAP_MS);
            const second = await d.getCpuSample().catch(() => null);
            return evaluateCpu(stat, first, second);
          },
        },
        { id: 'battery', run: async () => evaluateBattery(await d.getBatteryInfo(), fmt, dm) },
        { id: 'memory', run: async () => evaluateMemory(await memoryOnce(), fmt) },
        { id: 'storage', run: async () => evaluateStorage(await memoryOnce(), fmt) },
        { id: 'network', run: async () => evaluateNetwork(await d.getNetworkInfo()) },
        { id: 'display', run: async () => evaluateDisplay(await d.getDisplayInfo()) },
        { id: 'camera', run: async () => evaluateCamera(await d.getCameras()) },
        {
          id: 'sensors',
          run: async () => {
            const list = await d.getSensors();
            const candidates = probeCandidates(list);
            const probes = candidates.length ? await d.probeSensors(candidates, SENSOR_PROBE_MS) : [];
            return evaluateSensors(list, probes, SENSOR_PROBE_MS);
          },
        },
      ];

      const results: CheckResult[] = [];
      for (const step of steps) {
        if (!alive()) break;
        setRows(rs => rs.map(r => (r.id === step.id ? { ...r, state: 'running' } : r)));
        let result: CheckResult;
        try {
          result = await step.run();
        } catch (e) {
          result = errorResult(step.id, String((e as Error)?.message ?? e));
        }
        if (!alive()) break;
        results.push(result);
        setRows(rs => rs.map(r => (r.id === step.id ? { ...r, state: 'done', result } : r)));
      }

      if (!alive()) return; // cancel() already moved the phase to 'cancelled'
      setReport({ startedAt, durationMs: d.now() - startedAt, results, overall: overallResult(results) });
      setPhaseBoth('done');
    }
  }, []);

  const cancel = useCallback(() => {
    if (phaseRef.current !== 'running') return;
    run.current += 1;
    setPhaseBoth('cancelled');
  }, []);

  const finished = rows.filter(r => r.state === 'done').length;
  return { phase, rows, report, start, cancel, progress: { done: finished, total: rows.length } };
}
