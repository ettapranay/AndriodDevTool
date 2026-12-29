import React from 'react';
import { AppState } from 'react-native';
import { renderScreen, textOf } from '../testUtils/helpers';

// ---- native wrappers are mocked: the tests feed edge-case payloads straight to the real screens ----
const mockNetwork = jest.fn();
const mockCameras = jest.fn();
const mockDisplay = jest.fn();
jest.mock('../src/native/memoryInfo', () => ({ getMemoryInfo: jest.fn() }));
jest.mock('../src/native/storageInfo', () => ({ getStorageInfo: jest.fn() }));
jest.mock('../src/native/networkTest', () => ({ dnsTest: jest.fn(), latencyTest: jest.fn(), gatewayTest: jest.fn(), downloadTest: jest.fn(), uploadTest: jest.fn(), cancelTests: jest.fn() }));
jest.mock('../src/native/networkInfo', () => ({
  getNetworkInfo: () => mockNetwork(),
  getWifiIdentity: jest.fn(),
}));
jest.mock('../src/native/morsePlayer', () => ({
  playSegments: jest.fn(), stopPlayback: jest.fn(), keyDown: jest.fn(), keyUp: jest.fn(),
  copyText: jest.fn(), pasteText: jest.fn(), onMorseEvent: () => ({ remove: () => {} }),
}));
jest.mock('../src/native/cameraInfo', () => ({ getCameras: () => mockCameras() }));
jest.mock('../src/native/displayInfo', () => ({ getDisplayInfo: () => mockDisplay() }));
jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  getAppInfo: () => ({ versionName: '1.0', versionCode: 1, packageName: 'x', targetSdk: 37, minSdk: 26, debuggable: true }),
}));
jest.mock('../src/native/hardwareTest', () => ({
  getCapabilities: jest.fn().mockResolvedValue({ vibrator: true, flash: true, speaker: true, microphone: true, earpiece: true, mediaVolume: 5, mediaVolumeMax: 15, headphonesConnected: false }),
  setTorch: jest.fn(), vibrate: jest.fn(), cancelVibration: jest.fn(), playTone: jest.fn(), playEarpieceTone: jest.fn(), stopTone: jest.fn(),
  startMic: jest.fn(), stopMic: jest.fn(), onMicLevel: () => ({ remove: () => {} }),
}));
const mockBattery = jest.fn();
jest.mock('../src/native/batteryInfo', () => ({ getBatteryInfo: () => mockBattery() }));
jest.mock('../src/native/sensorInfo', () => ({
  getSensors: jest.fn().mockResolvedValue([]),
  startSensor: jest.fn().mockResolvedValue({ status: 'started' }),
  stopSensor: jest.fn(), stopAllSensors: jest.fn(),
  onSensorEvent: () => ({ remove: () => {} }),
}));

import { CameraTab } from '../src/screens/hardware/CameraTab';
import { DisplayTab } from '../src/screens/hardware/DisplayTab';
import { NetworkTab } from '../src/screens/hardware/NetworkTab';
import { SettingsScreen } from '../src/screens/SettingsScreen';
import { TestsScreen } from '../src/screens/TestsScreen';
import { ToolsScreen } from '../src/screens/ToolsScreen';
import { CameraMeasureTool } from '../src/screens/tools/CameraMeasureTool';
import { CompassTool } from '../src/screens/tools/CompassTool';
import { LevelerTool } from '../src/screens/tools/LevelerTool';
import { BarometerTool as BaroTool, RotationMeterTool, SteadinessMeterTool } from '../src/screens/tools/GyroBaroTools';
import { AltimeterTool, GForceTool, LightMeterTool, MetalDetectorTool, PedometerTool, SlopeMeterTool, SoundMeterTool } from '../src/screens/tools/SensorTools';
import { GyroscopeTest } from '../src/screens/tests/InputTests';
import { BarometerTest, ChargingTest, CompassTest, LightSensorTest, MultiTouchTest, StepCounterTest } from '../src/screens/tests/MoreTests';

beforeAll(() => {
  // The live hooks only poll while the app is in the foreground.
  (AppState as { currentState: string }).currentState = 'active';
});

const noSimOffline = {
  airplaneMode: true, wifiEnabled: false, connected: false, transports: [], link: null, onWifi: false, wifi: null,
  cellular: { simState: 1, operatorName: null, simOperatorName: null, mcc: null, mnc: null, countryIso: null, roaming: false, generationNeedsPermission: true, signalLevel: null },
};

describe('Network tab edge cases', () => {
  it('airplane mode, no SIM, no Wi-Fi: renders and explains', async () => {
    mockNetwork.mockResolvedValue(noSimOffline);
    const text = textOf(await renderScreen(<NetworkTab active={true} />));
    expect(text).toContain('Not connected');
    expect(text).toContain('Airplane mode is on');
    expect(text).toContain('No SIM card');
    expect(text).toContain('Off'); // Wi-Fi off
  });

  it('a device with no cellular radio says so instead of crashing', async () => {
    mockNetwork.mockResolvedValue({ ...noSimOffline, airplaneMode: false, cellular: null });
    const text = textOf(await renderScreen(<NetworkTab active={true} />));
    expect(text).toContain('Cellular radio');
    expect(text).toContain('Unavailable');
  });

  it('Wi-Fi connected but every optional value missing: no crash, no invented numbers', async () => {
    mockNetwork.mockResolvedValue({
      airplaneMode: false, wifiEnabled: true, connected: true, transports: ['wifi'], onWifi: true,
      link: { interfaceName: null, ipv4: [], ipv6: [], ipv4Prefix: null, dns: [], gatewayV4: null, gatewayV6: null, mtu: null, privateDnsActive: null, privateDnsName: null, hasProxy: false },
      wifi: { rssiDbm: null, linkSpeedMbps: null, frequencyMhz: null, txSpeedMbps: null, rxSpeedMbps: null, standard: null, dhcpServer: null, dhcpLeaseSeconds: null },
      cellular: null,
    });
    const text = textOf(await renderScreen(<NetworkTab active={true} />));
    expect(text).toContain('Wi-Fi');
    expect(text).toContain('Unavailable');
    expect(text).not.toContain('NaN');
    expect(text).not.toContain('undefined');
  });

  it('a native failure shows an error card', async () => {
    mockNetwork.mockRejectedValue(new Error('boom'));
    const text = textOf(await renderScreen(<NetworkTab active={true} />));
    expect(text).toContain('Could not read network information');
    expect(text).toContain('boom');
  });
});

describe('Camera tab edge cases', () => {
  it('no cameras', async () => {
    mockCameras.mockResolvedValue([]);
    expect(textOf(await renderScreen(<CameraTab active={true} />))).toContain('Android reports no cameras');
  });

  it('a camera that reports nothing', async () => {
    mockCameras.mockResolvedValue([
      { id: '0', facing: -1, sensorOrientation: -1, hardwareLevel: -1, pixelArray: null, sensorSizeMm: null, focalLengths: [], apertures: [], oisModes: [], afModes: [], capabilities: [], flash: false, maxDigitalZoom: null, minFocusDiopters: null, maxJpeg: null, maxVideo: null, physicalIds: [] },
    ]);
    const text = textOf(await renderScreen(<CameraTab active={true} />));
    expect(text).toContain('Unknown camera (ID 0)');
    expect(text).toContain('Unavailable');
    expect(text).toContain('No (fixed focus)');
    expect(text).not.toContain('NaN');
  });
});

describe('Display tab edge cases', () => {
  it('manufacturer brightness scale and no HDR / modes', async () => {
    mockDisplay.mockResolvedValue({
      name: null, widthPx: 720, heightPx: 1640, densityDpi: 272, density: 1.7, xdpi: 0, ydpi: 0, fontScale: 1, rotation: 0,
      refreshRate: 60, modes: [], activeModeId: -1, wideColorGamut: false, hdrTypes: [], hdrMaxLuminance: null,
      brightness: 497, autoBrightness: null, screenTimeoutMs: null,
    });
    const text = textOf(await renderScreen(<DisplayTab active={true} />));
    expect(text).toContain('497 (manufacturer scale)');
    expect(text).toContain('None reported');
    expect(text).not.toContain('NaN');
    expect(text).not.toContain('%'); // no made-up brightness percentage
  });
});

describe('Settings and tests screens', () => {
  it('Settings renders every control', async () => {
    const text = textOf(await renderScreen(<SettingsScreen />));
    for (const s of ['Theme', 'Refresh interval', 'Temperature unit', 'Size units', 'Battery design capacity', 'Privacy policy', 'Reset settings and results']) {
      expect(text).toContain(s);
    }
  });

  it('Tests screen lists all seventeen tests', async () => {
    const text = textOf(await renderScreen(<TestsScreen />));
    for (const s of ['Touchscreen', 'Display colours', 'Dead pixels', 'Speaker', 'Call earpiece', 'Vibration', 'Flashlight', 'Proximity sensor', 'Accelerometer', 'Gyroscope', 'Microphone', 'Multi-touch', 'Light sensor', 'Compass', 'Barometer', 'Step counter', 'Charging']) {
      expect(text).toContain(s);
    }
    expect(text).toContain('0 of 17 tested');
  });

  it('Gyroscope test on a phone without a gyroscope reports "not on this device"', async () => {
    const text = textOf(await renderScreen(<GyroscopeTest onClose={() => {}} />));
    expect(text).toContain('no gyroscope');
  });

  it('sensor tests on a phone without those sensors say "not on this device"', async () => {
    const cases: [React.ReactElement, string][] = [
      [<LightSensorTest onClose={() => {}} />, 'no ambient light sensor'],
      [<CompassTest onClose={() => {}} />, 'no magnetometer'],
      [<BarometerTest onClose={() => {}} />, 'no barometer'],
      [<StepCounterTest onClose={() => {}} />, 'no hardware step counter'],
    ];
    for (const [el, msg] of cases) expect(textOf(await renderScreen(el))).toContain(msg);
  });

  it('Multi-touch test renders with its instructions and counters', async () => {
    const text = textOf(await renderScreen(<MultiTouchTest onClose={() => {}} />));
    expect(text).toContain('Most at once');
    expect(text).toContain('3 or more fingers');
  });

  it('Charging test shows the live charger state from the battery module', async () => {
    mockBattery.mockResolvedValue({ percent: 80, status: 'discharging', chargingSources: [] });
    const text = textOf(await renderScreen(<ChargingTest onClose={() => {}} />));
    expect(text).toContain('On battery');
    expect(text).toContain('Change seen');
  });

  it('Tools screen lists the three tools', async () => {
    const text = textOf(await renderScreen(<ToolsScreen />));
    for (const s of ['Compass', 'Leveler', 'Camera measure', 'Slope and angle meter', 'Light meter', 'Sound meter', 'Metal detector', 'G-force meter', 'Pedometer', 'Altimeter', 'Rotation meter', 'Steadiness meter', 'Barometer']) expect(text).toContain(s);
  });

  it('Compass and Leveler say so when the phone has no sensors', async () => {
    expect(textOf(await renderScreen(<CompassTool onClose={() => {}} />))).toContain('cannot make a compass');
    expect(textOf(await renderScreen(<LevelerTool onClose={() => {}} />))).toContain('no accelerometer');
  });

  it('Camera measure refuses to guess when the camera facts are missing', async () => {
    mockCameras.mockResolvedValue([{ id: '0', facing: 1, focalLengths: [], sensorSizeMm: null }]);
    expect(textOf(await renderScreen(<CameraMeasureTool onClose={() => {}} />))).toContain('will not guess');
  });

  it('Camera measure asks for the camera permission before showing anything', async () => {
    mockCameras.mockResolvedValue([{ id: '0', facing: 1, focalLengths: [3.08], sensorSizeMm: { width: 3.99, height: 3.0 } }]);
    const text = textOf(await renderScreen(<CameraMeasureTool onClose={() => {}} />));
    expect(text).toContain('Allow camera');
    expect(text).toContain('never takes a photo');
  });

  it('sensor tools say so plainly when the phone lacks the sensor', async () => {
    const cases: [React.ReactElement, string][] = [
      [<LightMeterTool onClose={() => {}} />, 'no ambient light sensor'],
      [<MetalDetectorTool onClose={() => {}} />, 'no magnetometer'],
      [<SlopeMeterTool onClose={() => {}} />, 'no accelerometer'],
      [<GForceTool onClose={() => {}} />, 'no accelerometer'],
      [<PedometerTool onClose={() => {}} />, 'no hardware step counter'],
      [<AltimeterTool onClose={() => {}} />, 'no barometer'],
      [<BaroTool onClose={() => {}} />, 'no barometer'],
      [<RotationMeterTool onClose={() => {}} />, 'no gyroscope'],
      [<SteadinessMeterTool onClose={() => {}} />, 'no gyroscope'],
    ];
    for (const [el, msg] of cases) expect(textOf(await renderScreen(el))).toContain(msg);
  });

  it('Sound meter explains what it records before the microphone is started', async () => {
    const text = textOf(await renderScreen(<SoundMeterTool onClose={() => {}} />));
    expect(text).toContain('Allow microphone and start');
    expect(text).toContain('nothing is recorded');
    expect(text).toContain('not "dB SPL"');
  });
});
