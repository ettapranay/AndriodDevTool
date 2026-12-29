import NativeNetworkTest from './NativeNetworkTest';

/** Every native test resolves with one of these; `error` is a short code, never raw text from the network. */
export type TestError = 'cancelled' | 'noNetwork' | 'permission' | 'timeout' | 'unknownHost' | 'failed' | `http${number}`;

type Base = { ok: boolean; cancelled: boolean; error: TestError | null };
export type DnsRaw = Base & { durationMs?: number; addressCount?: number };
export type LatencyRaw = Base & { samples?: (number | null)[] };
export type GatewayRaw = Base & { reachable?: boolean; durationMs?: number };
export type DownloadRaw = Base & { totalBytes?: number; measuredBytes?: number; measuredMs?: number; ttfbMs?: number };
export type UploadRaw = Base & { measuredBytes?: number; measuredMs?: number; complete?: boolean };

export const dnsTest = (runId: number, host: string, timeoutMs: number) => NativeNetworkTest.dnsTest(runId, host, timeoutMs) as Promise<DnsRaw>;
export const latencyTest = (runId: number, ip: string, port: number, count: number, timeoutMs: number) =>
  NativeNetworkTest.latencyTest(runId, ip, port, count, timeoutMs) as Promise<LatencyRaw>;
export const gatewayTest = (runId: number, ip: string, timeoutMs: number) => NativeNetworkTest.gatewayTest(runId, ip, timeoutMs) as Promise<GatewayRaw>;
export const downloadTest = (runId: number, url: string, maxBytes: number, maxMs: number) =>
  NativeNetworkTest.downloadTest(runId, url, maxBytes, maxMs) as Promise<DownloadRaw>;
export const uploadTest = (runId: number, url: string, bytes: number, maxMs: number) => NativeNetworkTest.uploadTest(runId, url, bytes, maxMs) as Promise<UploadRaw>;
export const cancelTests = (runId: number) => NativeNetworkTest.cancelTests(runId);
