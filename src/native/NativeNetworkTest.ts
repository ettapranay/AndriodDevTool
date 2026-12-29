import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `NetworkTest`
 * (android/app/src/main/java/com/pranay/androidcheck/nettest/NetworkTestModule.kt).
 *
 * This is the ONLY module that touches the network, and only when the user starts a test in the Network analyzer.
 * Every call resolves (it never rejects) with a plain result object. Typed shapes live in ./networkTest.ts.
 * `runId` identifies one run so that cancelTests(runId) stops it and anything still in flight.
 */
export interface Spec extends TurboModule {
  /** Resolves `host` through the active network's own DNS. */
  dnsTest(runId: number, host: string, timeoutMs: number): Promise<Object>;
  /** Opens `count` short TCP connections to a literal IP and port, one at a time, and times each. Sends no data. */
  latencyTest(runId: number, ip: string, port: number, count: number, timeoutMs: number): Promise<Object>;
  /** Asks whether the local gateway answers. A router that ignores this is normal and is not a failure. */
  gatewayTest(runId: number, ip: string, timeoutMs: number): Promise<Object>;
  /** Downloads up to maxBytes (or for at most maxMs) from an https URL and counts the bytes actually received. */
  downloadTest(runId: number, url: string, maxBytes: number, maxMs: number): Promise<Object>;
  /** Uploads up to bytes of zeros (or for at most maxMs) to an https URL and counts the bytes actually sent. */
  uploadTest(runId: number, url: string, bytes: number, maxMs: number): Promise<Object>;
  /** Stops run `runId` (and every older one) and closes its sockets. */
  cancelTests(runId: number): void;
}

export default TurboModuleRegistry.getEnforcing<Spec>('NetworkTest');
