import type { BluetoothStatus } from '../src/native/bluetoothInfo';

export const CAPS_ON = { central: true, peripheral: true, multipleAdvertisement: true, extendedAdvertising: true, periodicAdvertising: true, le2mPhy: true, leCodedPhy: false, offloadedFiltering: true };
export const CAPS_NONE = { central: null, peripheral: null, multipleAdvertisement: null, extendedAdvertising: null, periodicAdvertising: null, le2mPhy: null, leCodedPhy: null, offloadedFiltering: null };

/** A phone with Bluetooth on, Android 15, every runtime permission granted. */
export const btStatus = (o: Partial<BluetoothStatus> = {}): BluetoothStatus => ({
  sdk: 35,
  featureBluetooth: true,
  featureBle: true,
  adapterPresent: true,
  state: 'on',
  runtimePermissions: true,
  connectGranted: true,
  scanGranted: true,
  locationServicesOn: null,
  scanning: false,
  capabilities: { ...CAPS_ON },
  ...o,
});

/** Bluetooth switched off: Android answers nothing about capabilities. */
export const btOff = (o: Partial<BluetoothStatus> = {}): BluetoothStatus => btStatus({ state: 'off', capabilities: { ...CAPS_NONE }, ...o });
