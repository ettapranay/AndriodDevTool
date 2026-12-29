import type { NetworkInfo } from '../src/native/networkInfo';
import {
  addressView, classifyAddress, describeConnection, dnsResult, downloadResult, errorText, gatewayResult, latencySummary, mbpsOf,
  networkKey, reachability, securityLabel, signalQuality, uploadResult, validRssi, wifiView,
} from '../src/core/networkAnalyzer';

const base = (o: Partial<NetworkInfo> = {}): NetworkInfo =>
  ({
    airplaneMode: false, wifiEnabled: true, connected: true, transports: ['wifi'], hasInternet: true, validated: true, metered: false,
    link: { interfaceName: 'wlan0', ipv4: ['192.168.1.20'], ipv6: ['fe80::1'], ipv4Prefix: 24, dns: ['192.168.1.1'], gatewayV4: '192.168.1.1', gatewayV6: null, mtu: 1500, privateDnsActive: false, privateDnsName: null, hasProxy: false },
    onWifi: true,
    wifi: { rssiDbm: -55, linkSpeedMbps: 144, frequencyMhz: 5180, txSpeedMbps: 144, rxSpeedMbps: 130, standard: 6, dhcpServer: null, dhcpLeaseSeconds: null, security: 'wpa3-sae' },
    cellular: null,
    ...o,
  }) as NetworkInfo;

describe('connection type and transports', () => {
  it('names Wi-Fi, mobile, ethernet, none, unknown', () => {
    expect(describeConnection(base()).type).toBe('wifi');
    expect(describeConnection(base({ transports: ['cellular'] })).label).toBe('Mobile data');
    expect(describeConnection(base({ transports: ['ethernet'] })).type).toBe('ethernet');
    expect(describeConnection(base({ connected: false, transports: [] })).type).toBe('none');
    expect(describeConnection(null).type).toBe('unknown');
    expect(describeConnection(base({ transports: [] })).type).toBe('unknown');
    expect(describeConnection(base({ transports: ['bluetooth'] })).type).toBe('other');
  });
  it('reports a VPN over its underlying transports and flags multiple transports', () => {
    const c = describeConnection(base({ transports: ['wifi', 'vpn'] }));
    expect(c.type).toBe('vpn');
    expect(c.label).toBe('VPN over Wi-Fi');
    expect(c.multiple).toBe(true);
  });
});

describe('reachability: connected is not the same as online', () => {
  it('distinguishes every state', () => {
    expect(reachability(base())).toBe('internet');
    expect(reachability(base({ validated: false }))).toBe('notValidated');
    expect(reachability(base({ hasInternet: false, validated: false }))).toBe('localOnly');
    expect(reachability(base({ connected: false }))).toBe('disconnected');
    expect(reachability(base({ hasInternet: undefined, validated: undefined }))).toBe('unknown');
    expect(reachability(null)).toBe('unreadable');
  });
});

describe('networkKey', () => {
  it('changes with the network and is null when disconnected', () => {
    const a = networkKey(base({ networkId: '100' }));
    expect(a).toBe(networkKey(base({ networkId: '100' })));
    expect(a).not.toBe(networkKey(base({ networkId: '101' })));
    expect(a).not.toBe(networkKey(base({ networkId: '100', transports: ['cellular'] })));
    expect(networkKey(base({ connected: false }))).toBeNull();
    expect(networkKey(null)).toBeNull();
  });
});

describe('Wi-Fi signal quality from real RSSI only', () => {
  it('uses the documented thresholds', () => {
    expect([-30, -50].map(signalQuality)).toEqual(['excellent', 'excellent']);
    expect([-51, -60].map(signalQuality)).toEqual(['good', 'good']);
    expect([-61, -70].map(signalQuality)).toEqual(['fair', 'fair']);
    expect([-71, -80].map(signalQuality)).toEqual(['weak', 'weak']);
    expect([-81, -100].map(signalQuality)).toEqual(['poor', 'poor']);
  });
  it('never labels an unavailable or impossible RSSI', () => {
    for (const v of [null, undefined, 0, 5, -127, -200, NaN, Infinity]) {
      expect(signalQuality(v as number)).toBeNull();
      expect(validRssi(v)).toBe(false);
    }
  });
});

describe('wifiView', () => {
  it('fills everything from a real connection', () => {
    const w = wifiView(base())!;
    expect(w).toMatchObject({ rssiDbm: -55, quality: 'good', linkSpeedMbps: 144, frequencyMhz: 5180, band: '5 GHz', channel: 36, security: 'wpa3-sae', reasons: [] });
  });
  it('explains missing values instead of inventing them', () => {
    expect(wifiView(base({ wifiEnabled: false, onWifi: false, wifi: null, transports: [] }))!.reasons[0]).toMatch(/switched off/);
    expect(wifiView(base({ onWifi: false, wifi: null, transports: ['cellular'] }))!.reasons[0]).toMatch(/not using Wi-Fi/);
    const hidden = wifiView(base({ wifi: { ...base().wifi!, rssiDbm: 0, frequencyMhz: 0, linkSpeedMbps: -1, security: null } }))!;
    expect(hidden.rssiDbm).toBeNull();
    expect(hidden.quality).toBeNull();
    expect(hidden.band).toBeNull();
    expect(hidden.linkSpeedMbps).toBeNull();
    expect(hidden.reasons.join(' ')).toMatch(/signal strength/);
    expect(hidden.reasons.join(' ')).toMatch(/security type/);
    expect(wifiView(null)).toBeNull();
  });
  it('labels security types', () => {
    expect(securityLabel('open')).toMatch(/Open/);
    expect(securityLabel('wpa-psk')).toBe('WPA/WPA2 Personal');
    expect(securityLabel('weird')).toBeNull();
    expect(securityLabel(null)).toBeNull();
  });
});

describe('IP classification and address view', () => {
  it('classifies by range only', () => {
    expect(classifyAddress('192.168.0.5')).toBe('private');
    expect(classifyAddress('10.1.2.3')).toBe('private');
    expect(classifyAddress('172.16.0.1')).toBe('private');
    expect(classifyAddress('172.32.0.1')).toBe('other');
    expect(classifyAddress('100.64.1.1')).toBe('shared');
    expect(classifyAddress('169.254.3.3')).toBe('linkLocal');
    expect(classifyAddress('127.0.0.1')).toBe('loopback');
    expect(classifyAddress('8.8.8.8')).toBe('other');
    expect(classifyAddress('fe80::1')).toBe('linkLocal');
    expect(classifyAddress('fd00::1')).toBe('uniqueLocal');
    expect(classifyAddress('::1')).toBe('loopback');
    expect(classifyAddress('2001:db8::1')).toBe('other');
    for (const bad of ['', 'abc', '300.1.1.1', '1.2.3', null, undefined]) expect(classifyAddress(bad as string)).toBe('invalid');
  });
  it('lists the active network and explains what is missing', () => {
    const a = addressView(base())!;
    expect(a.ipv4[0]).toEqual({ address: '192.168.1.20', kind: 'private' });
    expect(a.gatewayV4).toBe('192.168.1.1');
    expect(a.ipv4Prefix).toBe(24);
    expect(a.reasons).toEqual([]);
    const empty = addressView(base({ link: { ...base().link!, ipv4: [], ipv6: [], dns: [], gatewayV4: null } }))!;
    expect(empty.reasons.length).toBe(4);
    expect(addressView(base({ link: null }))!.reasons[0]).toMatch(/did not share/);
    expect(addressView(base({ connected: false }))).toBeNull();
  });
});

describe('test results', () => {
  it('DNS: success, failure, cancelled, bad values', () => {
    expect(dnsResult('example.com', { ok: true, cancelled: false, error: null, durationMs: 23.456, addressCount: 2 })).toEqual({ host: 'example.com', ok: true, durationMs: 23.5, addressCount: 2, error: null });
    expect(dnsResult('example.com', { ok: false, cancelled: false, error: 'timeout' })!.error).toBe('timeout');
    expect(dnsResult('example.com', { ok: true, cancelled: false, error: null, durationMs: -1 })!.ok).toBe(false);
    expect(dnsResult('example.com', { ok: false, cancelled: true, error: 'cancelled' })).toBeNull();
    expect(dnsResult('example.com', null)).toBeNull();
  });
  it('gateway: no answer is not a failure; an error is "could not test"', () => {
    expect(gatewayResult('1.1.1.1', { ok: true, cancelled: false, error: null, reachable: false })).toEqual({ address: '1.1.1.1', answered: false, durationMs: null, error: null });
    expect(gatewayResult('1.1.1.1', { ok: true, cancelled: false, error: null, reachable: true, durationMs: 3.21 })!.durationMs).toBe(3.2);
    expect(gatewayResult('1.1.1.1', { ok: false, cancelled: false, error: 'failed' })!.answered).toBeNull();
  });
  it('latency summary: min, median, max, loss, all lost, error', () => {
    const s = latencySummary('1.1.1.1:443', { ok: true, cancelled: false, error: null, samples: [30, null, 10, 20] })!;
    expect(s).toMatchObject({ sent: 4, received: 3, lost: 1, minMs: 10, medianMs: 20, maxMs: 30 });
    expect(latencySummary('x', { ok: true, cancelled: false, error: null, samples: [10, 20, 30, 40] })!.medianMs).toBe(25);
    const none = latencySummary('x', { ok: true, cancelled: false, error: null, samples: [null, null] })!;
    expect(none).toMatchObject({ received: 0, lost: 2, medianMs: null });
    expect(latencySummary('x', { ok: false, cancelled: false, error: 'noNetwork' })!.error).toBe('noNetwork');
    expect(latencySummary('x', { ok: false, cancelled: true, error: 'cancelled' })).toBeNull();
  });
  it('speed: computed from real bytes and time, and not claimed from too little', () => {
    expect(mbpsOf(5_000_000, 4000)).toBe(10);
    expect(mbpsOf(50_000, 1000)).toBeNull();
    expect(mbpsOf(5_000_000, 100)).toBeNull();
    expect(mbpsOf(NaN, 1000)).toBeNull();
    expect(downloadResult({ ok: true, cancelled: false, error: null, totalBytes: 5e6, measuredBytes: 4.9e6, measuredMs: 3000 })).toMatchObject({ mbps: 13.1, complete: true, error: null });
    expect(downloadResult({ ok: false, cancelled: false, error: 'timeout', totalBytes: 0 })).toMatchObject({ mbps: null, complete: false, error: 'timeout' });
    expect(downloadResult({ ok: true, cancelled: true, error: 'cancelled', totalBytes: 1e6, measuredBytes: 9e5, measuredMs: 900 })).toMatchObject({ complete: false, error: 'cancelled' });
    expect(downloadResult({ ok: false, cancelled: true, error: 'cancelled' })).toBeNull();
  });
  it('upload: no speed from an incomplete upload', () => {
    expect(uploadResult({ ok: true, cancelled: false, error: null, measuredBytes: 2e6, measuredMs: 2000, complete: true })!.mbps).toBe(8);
    expect(uploadResult({ ok: true, cancelled: false, error: null, measuredBytes: 2e6, measuredMs: 2000, complete: false })).toMatchObject({ mbps: null, error: 'incomplete' });
    expect(uploadResult({ ok: false, cancelled: false, error: 'http500' })!.error).toBe('http500');
  });
  it('error texts are plain words', () => {
    expect(errorText('timeout')).toMatch(/time limit/);
    expect(errorText('http503')).toMatch(/503/);
    expect(errorText('whatever')).toMatch(/could not complete/);
    expect(errorText(null)).toBe('');
  });
});
