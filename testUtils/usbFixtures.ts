import type { UsbDeviceInfo, UsbInterfaceInfo, UsbStatus } from '../src/native/usbInfo';

/** A phone declaring USB host support, Android 15, nothing plugged in. */
export const usbStatus = (o: Partial<UsbStatus> = {}): UsbStatus => ({
  sdk: 35,
  featureHost: true,
  featureAccessory: true,
  managerAvailable: true,
  deviceCount: 0,
  plugged: 'none',
  monitoring: false,
  ...o,
});

/** A phone with no USB host support (like many budget phones). */
export const usbNoHost = (o: Partial<UsbStatus> = {}): UsbStatus =>
  usbStatus({ featureHost: false, featureAccessory: false, managerAvailable: false, deviceCount: null, ...o });

export const itf = (cls: number, subclass = 0, protocol = 0, endpoints = 2): UsbInterfaceInfo => ({ cls, subclass, protocol, endpoints });

export const usbDevice = (o: Partial<UsbDeviceInfo> = {}): UsbDeviceInfo => ({
  key: 1002,
  vendorId: 0x0781,
  productId: 0x5581,
  deviceClass: 0,
  deviceSubclass: 0,
  deviceProtocol: 0,
  interfaceCount: 1,
  interfaces: [itf(0x08, 6, 0x50)],
  manufacturer: 'Test Maker',
  product: 'Test Drive',
  hasPermission: false,
  ...o,
});

export const keyboard = (o: Partial<UsbDeviceInfo> = {}) => usbDevice({ key: 1003, vendorId: 0x046d, productId: 0xc31c, interfaces: [itf(3, 1, 1, 1)], product: 'Test Keyboard', ...o });
export const mouse = (o: Partial<UsbDeviceInfo> = {}) => usbDevice({ key: 1004, vendorId: 0x046d, productId: 0xc077, interfaces: [itf(3, 1, 2, 1)], product: 'Test Mouse', ...o });
export const headset = (o: Partial<UsbDeviceInfo> = {}) =>
  usbDevice({ key: 1005, vendorId: 0x0d8c, productId: 0x0014, interfaceCount: 3, interfaces: [itf(1, 1, 0, 0), itf(1, 2, 0, 1), itf(3, 0, 0, 1)], product: 'Test Headset', ...o });
