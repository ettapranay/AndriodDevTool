import type { Transport } from '../native/networkInfo';

/** Wi-Fi standard from WifiInfo.getWifiStandard(). null/0 means Android could not tell. */
export function wifiStandardLabel(standard: number | null): string | null {
  switch (standard) {
    case 1:
      return 'Wi-Fi (802.11a/b/g)';
    case 4:
      return 'Wi-Fi 4 (802.11n)';
    case 5:
      return 'Wi-Fi 5 (802.11ac)';
    case 6:
      return 'Wi-Fi 6 (802.11ax)';
    case 7:
      return 'WiGig (802.11ad)';
    case 8:
      return 'Wi-Fi 7 (802.11be)';
    default:
      return null;
  }
}

export type WifiBand = '2.4 GHz' | '5 GHz' | '6 GHz';

export function wifiBand(frequencyMhz: number | null): WifiBand | null {
  if (frequencyMhz == null) return null;
  if (frequencyMhz >= 2400 && frequencyMhz <= 2500) return '2.4 GHz';
  if (frequencyMhz >= 4900 && frequencyMhz <= 5895) return '5 GHz';
  if (frequencyMhz >= 5925 && frequencyMhz <= 7125) return '6 GHz';
  return null;
}

/** IEEE channel number from the centre frequency; null for frequencies outside the Wi-Fi bands. */
export function wifiChannel(frequencyMhz: number | null): number | null {
  const band = wifiBand(frequencyMhz);
  if (frequencyMhz == null || band == null) return null;
  if (band === '2.4 GHz') return frequencyMhz === 2484 ? 14 : (frequencyMhz - 2407) / 5;
  if (band === '5 GHz') return (frequencyMhz - 5000) / 5;
  return (frequencyMhz - 5950) / 5;
}

/** Signal quality 0-100 from RSSI: -100 dBm or worse = 0%, -50 dBm or better = 100%. */
export function signalPercent(rssiDbm: number | null): number | null {
  if (rssiDbm == null) return null;
  return Math.max(0, Math.min(100, Math.round((rssiDbm + 100) * 2)));
}

/** 0-4 bars for the signal icon. */
export function signalBars(percent: number | null): number {
  if (percent == null) return 0;
  if (percent >= 75) return 4;
  if (percent >= 55) return 3;
  if (percent >= 35) return 2;
  if (percent >= 15) return 1;
  return 0;
}

/** /24 -> 255.255.255.0. null for an invalid prefix. */
export function prefixToMask(prefix: number | null): string | null {
  if (prefix == null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
  const bits = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return [bits >>> 24, (bits >>> 16) & 255, (bits >>> 8) & 255, bits & 255].join('.');
}

export const TRANSPORT_LABEL: Record<Transport, string> = {
  wifi: 'Wi-Fi',
  cellular: 'Mobile data',
  ethernet: 'Ethernet',
  bluetooth: 'Bluetooth',
  vpn: 'VPN',
};

/** Main connection label. A VPN is reported alongside the underlying transport. */
export function connectionLabel(connected: boolean, transports: Transport[]): string {
  if (!connected) return 'Not connected';
  const base = transports.find(t => t !== 'vpn');
  const label = base ? TRANSPORT_LABEL[base] : transports.includes('vpn') ? 'VPN' : 'Connected';
  return base && transports.includes('vpn') ? `${label} (via VPN)` : label;
}

export function formatKbps(kbps: number | null | undefined): string | null {
  if (kbps == null || kbps <= 0) return null;
  return kbps >= 1000 ? `${Math.round(kbps / 100) / 10} Mbps` : `${kbps} kbps`;
}

/** DHCP lease seconds -> "13 hours" / "45 minutes". */
export function formatLease(seconds: number | null): string | null {
  if (seconds == null || seconds <= 0) return null;
  if (seconds >= 86400) {
    const d = Math.round(seconds / 864) / 100;
    return `${d} ${d === 1 ? 'day' : 'days'}`;
  }
  if (seconds >= 3600) {
    const h = Math.round(seconds / 36) / 100;
    return `${h} ${h === 1 ? 'hour' : 'hours'}`;
  }
  const m = Math.max(1, Math.round(seconds / 60));
  return `${m} ${m === 1 ? 'minute' : 'minutes'}`;
}

export function simStateLabel(state: number): string {
  switch (state) {
    case 1:
      return 'No SIM card';
    case 2:
      return 'Locked (PIN required)';
    case 3:
      return 'Locked (PUK required)';
    case 4:
      return 'Network locked';
    case 5:
      return 'Ready';
    case 6:
      return 'Not ready';
    case 7:
      return 'Permanently disabled';
    case 8:
      return 'Card error';
    case 9:
      return 'Restricted';
    default:
      return 'Unknown';
  }
}
