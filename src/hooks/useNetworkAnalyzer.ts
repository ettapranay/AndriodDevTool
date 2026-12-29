import { useCallback, useEffect, useRef, useState } from 'react';
import {
  describeConnection,
  Diagnostics,
  dnsResult,
  downloadResult,
  gatewayResult,
  latencySummary,
  networkKey,
  reachability,
  SpeedTest,
  TEST_ENDPOINTS as E,
  uploadResult,
} from '../core/networkAnalyzer';
import { buildNetworkSnapshot, NetworkSnapshot, NetworkSource } from '../core/networkHistory';
import { getNetworkInfo, NetworkInfo } from '../native/networkInfo';
import * as nativeTests from '../native/networkTest';
import { useNetworkStore } from '../store/networkStore';
import { useSettingsStore } from '../store/settingsStore';
import { useNetworkMonitor } from './useNetworkMonitor';

/** Everything the tests use. Defaults to the app's real native wrappers; tests pass fakes. */
export type NetworkTestDeps = {
  dnsTest: typeof nativeTests.dnsTest;
  latencyTest: typeof nativeTests.latencyTest;
  gatewayTest: typeof nativeTests.gatewayTest;
  downloadTest: typeof nativeTests.downloadTest;
  uploadTest: typeof nativeTests.uploadTest;
  cancelTests: typeof nativeTests.cancelTests;
  getNetworkInfo: typeof getNetworkInfo;
  now: () => number;
};

export const realNetworkDeps: NetworkTestDeps = {
  dnsTest: nativeTests.dnsTest,
  latencyTest: nativeTests.latencyTest,
  gatewayTest: nativeTests.gatewayTest,
  downloadTest: nativeTests.downloadTest,
  uploadTest: nativeTests.uploadTest,
  cancelTests: nativeTests.cancelTests,
  getNetworkInfo,
  now: () => Date.now(),
};

export type RunKind = 'diagnostics' | 'speed';
export type RunStatus = { kind: RunKind; step: string } | null;

/** Shared by all screens, so two analyzers can never run tests at once and run ids never repeat. */
let nextRunId = 1;
let activeRun: { id: number; kind: RunKind } | null = null;

/**
 * Network analyzer state and the tests the user starts.
 *
 * - The connection details are read with the existing cheap local reader every few seconds, but ONLY while the screen is
 *   focused and the app is active (useNetworkMonitor stops its timer otherwise). That reading touches no network.
 * - No test ever starts by itself. runDiagnostics() and runSpeedTest() run only when the user taps and confirms.
 * - A run can be cancelled at any time; leaving the screen cancels it too, so nothing keeps using the network.
 * - A finished (not cancelled) run is saved to the local history as one snapshot.
 */
export function useNetworkAnalyzer(focused = true, deps: NetworkTestDeps = realNetworkDeps) {
  const refreshMs = useSettingsStore(s => s.refreshMs);
  const monitor = useNetworkMonitor(Math.max(3000, refreshMs), focused);
  const [running, setRunning] = useState<RunStatus>(null);
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null);
  const [speed, setSpeed] = useState<SpeedTest | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const mounted = useRef(true);
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const infoRef = useRef<NetworkInfo | null>(null);
  infoRef.current = monitor.info;
  const cancelRef = useRef(false);
  const [readAt, setReadAt] = useState<number | null>(null);
  useEffect(() => {
    if (monitor.info) setReadAt(depsRef.current.now());
  }, [monitor.info]);

  const cancel = useCallback(() => {
    cancelRef.current = true;
    if (activeRun) depsRef.current.cancelTests(activeRun.id);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // leaving the screen stops any test and its network use
      if (activeRun) {
        cancelRef.current = true;
        depsRef.current.cancelTests(activeRun.id);
      }
    };
  }, []);

  // Losing focus or going to the background also cancels a running test.
  useEffect(() => {
    if (!focused && activeRun) cancel();
  }, [focused, cancel]);

  const save = useCallback((source: NetworkSource, info: NetworkInfo | null, d: Diagnostics | null, s: SpeedTest | null, at: number): NetworkSnapshot | null => {
    const snap = buildNetworkSnapshot({ at, source, info, diagnostics: d, speed: s });
    if (!snap) return null;
    return useNetworkStore.getState().addSnapshot(snap).added ? snap : null;
  }, []);

  /** Starts a run unless one is already going. Returns the id, or null. */
  const begin = useCallback((kind: RunKind, step: string): number | null => {
    if (activeRun) return null;
    const info = infoRef.current;
    if (!info || !info.connected) {
      setNotice(info ? 'There is no active network, so the tests cannot run.' : 'The network state has not been read yet.');
      return null;
    }
    setNotice(null);
    cancelRef.current = false;
    activeRun = { id: nextRunId++, kind };
    setRunning({ kind, step });
    return activeRun.id;
  }, []);

  const finish = useCallback(() => {
    activeRun = null;
    if (mounted.current) setRunning(null);
  }, []);

  /** Re-reads the connection after a run, to see whether the network changed while the tests were running. */
  const changedSince = async (keyBefore: string | null): Promise<boolean> => {
    try {
      return networkKey(await depsRef.current.getNetworkInfo()) !== keyBefore;
    } catch {
      return false;
    }
  };

  const runDiagnostics = useCallback(async (): Promise<Diagnostics | null> => {
    const id = begin('diagnostics', 'Starting...');
    if (id === null) return null;
    const d = depsRef.current;
    const info = infoRef.current as NetworkInfo;
    const keyBefore = networkKey(info);
    const step = (s: string) => mounted.current && setRunning({ kind: 'diagnostics', step: s });
    const startedAt = d.now();
    try {
      step('Looking up a name (DNS)...');
      const dns = dnsResult(E.dnsHost, await d.dnsTest(id, E.dnsHost, E.dnsTimeoutMs).catch(() => null));
      let gateway = null;
      const gw = info.link?.gatewayV4 ?? null;
      if (!cancelRef.current && gw) {
        step('Asking the router (gateway)...');
        gateway = gatewayResult(gw, await d.gatewayTest(id, gw, E.gatewayTimeoutMs).catch(() => null));
      }
      let latency = null;
      if (!cancelRef.current) {
        step('Timing connections...');
        const ep = `${E.latencyIp}:${E.latencyPort}`;
        latency = latencySummary(ep, await d.latencyTest(id, E.latencyIp, E.latencyPort, E.latencyCount, E.latencyTimeoutMs).catch(() => null));
      }
      const cancelled = cancelRef.current;
      const result: Diagnostics = {
        at: startedAt,
        connection: describeConnection(info).type,
        reachability: reachability(info),
        dns,
        gateway,
        latency,
        changedDuringRun: await changedSince(keyBefore),
        cancelled,
      };
      if (mounted.current) setDiagnostics(result);
      if (!cancelled) save('diagnostics', info, result, null, startedAt);
      return result;
    } finally {
      finish();
    }
  }, [begin, finish, save]);

  const runSpeedTest = useCallback(async (): Promise<SpeedTest | null> => {
    const id = begin('speed', 'Starting...');
    if (id === null) return null;
    const d = depsRef.current;
    const info = infoRef.current as NetworkInfo;
    const keyBefore = networkKey(info);
    const step = (s: string) => mounted.current && setRunning({ kind: 'speed', step: s });
    const startedAt = d.now();
    try {
      step('Measuring download...');
      const download = downloadResult(await d.downloadTest(id, E.downloadUrl, E.downloadBytes, E.maxTransferMs).catch(() => null));
      let upload = null;
      if (!cancelRef.current) {
        step('Measuring upload...');
        upload = uploadResult(await d.uploadTest(id, E.uploadUrl, E.uploadBytes, E.maxTransferMs).catch(() => null));
      }
      const cancelled = cancelRef.current;
      const result: SpeedTest = { at: startedAt, endpoint: 'speed.cloudflare.com', download, upload, changedDuringRun: await changedSince(keyBefore), cancelled };
      if (mounted.current) setSpeed(result);
      if (!cancelled && (download || upload)) save('speed', info, null, result, startedAt);
      return result;
    } finally {
      finish();
    }
  }, [begin, finish, save]);

  const saveSnapshot = useCallback((): 'added' | 'rejected' | 'noData' => {
    const info = infoRef.current;
    if (!info) return 'noData';
    return save('manual', info, null, null, depsRef.current.now()) ? 'added' : 'rejected';
  }, [save]);

  return { info: monitor.info, readAt, error: monitor.error, running, diagnostics, speed, notice, runDiagnostics, runSpeedTest, cancel, saveSnapshot };
}
