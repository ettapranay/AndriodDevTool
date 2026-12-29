import NativeNetworkInfo from './NativeNetworkInfo';

export type Transport = 'wifi' | 'cellular' | 'ethernet' | 'bluetooth' | 'vpn';

export type LinkInfo = {
  interfaceName: string | null;
  ipv4: string[];
  ipv6: string[];
  ipv4Prefix: number | null;
  dns: string[];
  gatewayV4: string | null;
  gatewayV6: string | null;
  mtu: number | null;
  privateDnsActive: boolean | null;
  privateDnsName: string | null;
  hasProxy: boolean;
};

export type WifiLink = {
  rssiDbm: number | null;
  linkSpeedMbps: number | null;
  frequencyMhz: number | null;
  txSpeedMbps: number | null;
  rxSpeedMbps: number | null;
  /** 0 unknown, 1 legacy, 4 n, 5 ac, 6 ax, 7 ad, 8 be; null below Android 11. */
  standard: number | null;
  dhcpServer: string | null;
  dhcpLeaseSeconds: number | null;
  /** Security of the current connection (Android 12+): open, wep, wpa-psk, wpa3-sae, enterprise, owe, wapi, wpa3-enterprise. null = not reported. */
  security?: string | null;
};

export type CellularInfo = {
  /** TelephonyManager.SIM_STATE_*: 1 absent, 5 ready, ... */
  simState: number;
  operatorName: string | null;
  simOperatorName: string | null;
  mcc: string | null;
  mnc: string | null;
  countryIso: string | null;
  roaming: boolean;
  generationNeedsPermission: boolean;
  /** 0-4 bars, or null when Android does not allow reading it. */
  signalLevel: number | null;
};

/** Raw reading from the Kotlin NetworkInfoModule. No SSID/BSSID and no hardware identifiers. */
export type NetworkInfo = {
  airplaneMode: boolean;
  wifiEnabled: boolean;
  connected: boolean;
  transports: Transport[];
  hasInternet?: boolean;
  validated?: boolean;
  /** Android found a sign-in page instead of the internet. */
  captivePortal?: boolean;
  /** Android's id for the active network. Used only to notice a change; never stored. */
  networkId?: string | null;
  metered?: boolean;
  roaming?: boolean;
  estDownKbps?: number | null;
  estUpKbps?: number | null;
  signalDbm?: number | null;
  link: LinkInfo | null;
  onWifi: boolean;
  wifi: WifiLink | null;
  cellular: CellularInfo | null;
};

export type WifiIdentity =
  | { status: 'ok'; ssid: string | null; bssid: string | null }
  | { status: 'permissionRequired'; permission: string }
  | { status: 'locationOff' }
  | { status: 'unavailable' };

export const getNetworkInfo = () => NativeNetworkInfo.getNetworkInfo() as Promise<NetworkInfo>;
export const getWifiIdentity = () => NativeNetworkInfo.getWifiIdentity() as Promise<WifiIdentity>;
