import {
  connectionLabel,
  formatKbps,
  formatLease,
  prefixToMask,
  signalBars,
  signalPercent,
  simStateLabel,
  wifiBand,
  wifiChannel,
  wifiStandardLabel,
} from '../src/core/network';

describe('wifi helpers', () => {
  it('maps frequency to band and channel (5785 MHz = channel 157, from a real phone)', () => {
    expect(wifiBand(5785)).toBe('5 GHz');
    expect(wifiChannel(5785)).toBe(157);
    expect(wifiBand(2437)).toBe('2.4 GHz');
    expect(wifiChannel(2437)).toBe(6);
    expect(wifiChannel(2484)).toBe(14);
    expect(wifiBand(5955)).toBe('6 GHz');
    expect(wifiChannel(5955)).toBe(1);
  });

  it('returns null for unknown frequencies', () => {
    expect(wifiBand(null)).toBeNull();
    expect(wifiChannel(900)).toBeNull();
  });

  it('labels Wi-Fi standards', () => {
    expect(wifiStandardLabel(5)).toBe('Wi-Fi 5 (802.11ac)');
    expect(wifiStandardLabel(6)).toBe('Wi-Fi 6 (802.11ax)');
    expect(wifiStandardLabel(0)).toBeNull();
    expect(wifiStandardLabel(null)).toBeNull();
  });

  it('converts RSSI to a percentage and bars (-52 dBm = 96%)', () => {
    expect(signalPercent(-52)).toBe(96);
    expect(signalPercent(-100)).toBe(0);
    expect(signalPercent(-120)).toBe(0);
    expect(signalPercent(-30)).toBe(100);
    expect(signalPercent(null)).toBeNull();
    expect(signalBars(96)).toBe(4);
    expect(signalBars(60)).toBe(3);
    expect(signalBars(40)).toBe(2);
    expect(signalBars(20)).toBe(1);
    expect(signalBars(5)).toBe(0);
    expect(signalBars(null)).toBe(0);
  });
});

describe('addresses and units', () => {
  it('converts a prefix length to a subnet mask', () => {
    expect(prefixToMask(24)).toBe('255.255.255.0');
    expect(prefixToMask(16)).toBe('255.255.0.0');
    expect(prefixToMask(32)).toBe('255.255.255.255');
    expect(prefixToMask(0)).toBe('0.0.0.0');
    expect(prefixToMask(33)).toBeNull();
    expect(prefixToMask(null)).toBeNull();
  });

  it('formats bandwidth and lease times', () => {
    expect(formatKbps(390000)).toBe('390 Mbps');
    expect(formatKbps(1500)).toBe('1.5 Mbps');
    expect(formatKbps(800)).toBe('800 kbps');
    expect(formatKbps(0)).toBeNull();
    expect(formatLease(13 * 3600)).toBe('13 hours');
    expect(formatLease(3600)).toBe('1 hour');
    expect(formatLease(45 * 60)).toBe('45 minutes');
    expect(formatLease(2 * 86400)).toBe('2 days');
    expect(formatLease(null)).toBeNull();
  });
});

describe('connectionLabel', () => {
  it('describes the active connection', () => {
    expect(connectionLabel(false, [])).toBe('Not connected');
    expect(connectionLabel(true, ['wifi'])).toBe('Wi-Fi');
    expect(connectionLabel(true, ['cellular'])).toBe('Mobile data');
    expect(connectionLabel(true, ['wifi', 'vpn'])).toBe('Wi-Fi (via VPN)');
    expect(connectionLabel(true, ['vpn'])).toBe('VPN');
  });

  it('labels SIM states', () => {
    expect(simStateLabel(5)).toBe('Ready');
    expect(simStateLabel(1)).toBe('No SIM card');
    expect(simStateLabel(99)).toBe('Unknown');
  });
});
