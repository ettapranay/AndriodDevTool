import { DeviceEventEmitter, EmitterSubscription } from 'react-native';
import NativeUsbInfo from './NativeUsbInfo';

export const USB_EVENT_NAME = 'AndriodCheckUsb';

export type UsbPlugged = 'usb' | 'ac' | 'wireless' | 'dock' | 'none' | 'unknown';

/** What Android says about USB right now. */
export type UsbStatus = {
  sdk: number;
  /** PackageManager: android.hardware.usb.host. */
  featureHost: boolean;
  /** PackageManager: android.hardware.usb.accessory. */
  featureAccessory: boolean;
  /** Context.USB_SERVICE returned a UsbManager. */
  managerAvailable: boolean;
  /** Devices in UsbManager.getDeviceList(). null = could not be read. */
  deviceCount: number | null;
  /** Battery state: which source is plugged into the phone. This says nothing about a peripheral. */
  plugged: UsbPlugged;
  monitoring: boolean;
};

export type UsbInterfaceInfo = { cls: number; subclass: number; protocol: number; endpoints: number };

/** Descriptor information only. Never a serial number. `key` is UsbDevice.getDeviceId(): valid only while attached. */
export type UsbDeviceInfo = {
  key: number;
  vendorId: number;
  productId: number;
  deviceClass: number;
  deviceSubclass: number;
  deviceProtocol: number;
  interfaceCount: number;
  interfaces: UsbInterfaceInfo[];
  manufacturer: string | null;
  product: string | null;
  hasPermission: boolean | null;
};

export type UsbDevicesResult = { status: 'ok'; devices: UsbDeviceInfo[] } | { status: 'unsupported' | 'error' };

export type UsbMonitorResult = { status: 'started' | 'unsupported' | 'failed' };

export type UsbPermissionResult = { status: 'granted' | 'denied' | 'deviceGone' | 'busy' | 'unsupported' | 'failed' };

export type UsbEvent = { type: 'changed'; sessionId: number; kind: 'attached' | 'detached'; deviceKey: number | null };

export const getUsbStatus = async (): Promise<UsbStatus | null> => {
  try {
    if (!NativeUsbInfo) return null;
    return (await NativeUsbInfo.getStatus()) as UsbStatus;
  } catch {
    return null;
  }
};

export const getUsbDevices = async (): Promise<UsbDevicesResult> => {
  try {
    if (!NativeUsbInfo) return { status: 'error' };
    return (await NativeUsbInfo.getDevices()) as UsbDevicesResult;
  } catch {
    return { status: 'error' };
  }
};

export const startUsbMonitoring = async (sessionId: number): Promise<UsbMonitorResult> => {
  try {
    if (!NativeUsbInfo) return { status: 'failed' };
    return (await NativeUsbInfo.startMonitoring(sessionId)) as UsbMonitorResult;
  } catch {
    return { status: 'failed' };
  }
};

export const stopUsbMonitoring = (): void => {
  try {
    NativeUsbInfo?.stopMonitoring();
  } catch {
    // nothing is registered if this fails
  }
};

export const requestUsbPermission = async (deviceKey: number): Promise<UsbPermissionResult> => {
  try {
    if (!NativeUsbInfo) return { status: 'failed' };
    return (await NativeUsbInfo.requestPermission(deviceKey)) as UsbPermissionResult;
  } catch {
    return { status: 'failed' };
  }
};

export const onUsbEvent = (cb: (e: UsbEvent) => void): EmitterSubscription => DeviceEventEmitter.addListener(USB_EVENT_NAME, cb);
