import React from 'react';
import { AppState } from 'react-native';
import { act } from 'react-test-renderer';
import { renderScreen, textOf } from '../testUtils/helpers';

jest.mock('../src/native/storageInfo', () => ({ getStorageInfo: jest.fn() }));
jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  getAppInfo: () => null,
}));
jest.mock('../src/native/batteryInfo', () => ({ getBatteryInfo: jest.fn() }));
jest.mock('../src/native/memoryInfo', () => ({ getMemoryInfo: jest.fn() }));
jest.mock('../src/native/cpuInfo', () => ({ getCpuSample: jest.fn(), getCpuStatic: jest.fn() }));
jest.mock('../src/native/deviceInfo', () => ({ getStaticInfo: jest.fn(), getLiveStatus: jest.fn() }));
jest.mock('../src/native/cameraInfo', () => ({ getCameras: jest.fn() }));
jest.mock('../src/native/displayInfo', () => ({ getDisplayInfo: jest.fn() }));
jest.mock('../src/native/networkTest', () => ({ dnsTest: jest.fn(), latencyTest: jest.fn(), gatewayTest: jest.fn(), downloadTest: jest.fn(), uploadTest: jest.fn(), cancelTests: jest.fn() }));
jest.mock('../src/native/networkInfo', () => ({ getNetworkInfo: jest.fn(() => Promise.resolve(null)), getWifiIdentity: jest.fn() }));
jest.mock('../src/native/sensorInfo', () => ({ getSensors: jest.fn(), startSensor: jest.fn(), stopSensor: jest.fn(), onSensorEvent: jest.fn() }));
jest.mock('../src/native/sensorProbe', () => ({ probeSensors: jest.fn() }));

// The Dashboard's own live readings are not what is tested here, so they are replaced with empty ones.
jest.mock('../src/hooks/useDeviceInfo', () => ({
  useStaticInfo: () => ({ info: null, error: null }),
  useLiveStatus: () => ({ status: null, error: null }),
}));
jest.mock('../src/hooks/useCpuMonitor', () => ({
  useCpuMonitor: () => ({ totalLoad: null, history: [], sample: null, loadUnavailable: false }),
}));
let mockFocused = true;
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => mockFocused }));

import { DashboardScreen } from '../src/screens/DashboardScreen';
import { useMenuStore } from '../src/store/menuStore';

const pressText = async (tree: any, text: string) => {
  const nodes = tree.root.findAll((n: any) => typeof n.props.onPress === 'function' && n.findAll((c: any) => c.children?.includes?.(text)).length > 0);
  expect(nodes.length).toBeGreaterThan(0);
  await act(async () => nodes[nodes.length - 1].props.onPress());
};

beforeEach(() => {
  mockFocused = true;
  useMenuStore.setState({ open: false, intent: null });
});

describe('Dashboard: health history entry', () => {
  it('has a Health history card that opens the screen and Back closes it', async () => {
    const tree = await renderScreen(<DashboardScreen />);
    const before = textOf(tree);
    expect(before).toContain('Open health history');
    expect(before).toContain('Run full diagnosis'); // the existing card is still there
    expect(before).not.toContain('Readings saved on this phone');
    await pressText(tree, 'Open health history');
    expect(textOf(tree)).toContain('Readings saved on this phone');
    const back = tree.root.findAll((n: any) => n.props.accessibilityLabel === 'Go back');
    await act(async () => back[0].props.onPress());
    expect(textOf(tree)).not.toContain('Readings saved on this phone');
  });

  it('opens from the side menu intent and consumes it', async () => {
    const tree = await renderScreen(<DashboardScreen />);
    await act(async () => useMenuStore.getState().go('dashboard', 'health'));
    expect(textOf(tree)).toContain('Readings saved on this phone');
    expect(useMenuStore.getState().intent).toBeNull();
  });

  it('waits for the Dashboard to be in front before opening, and then opens', async () => {
    mockFocused = false;
    const tree = await renderScreen(<DashboardScreen />);
    await act(async () => useMenuStore.getState().go('dashboard', 'health'));
    expect(textOf(tree)).not.toContain('Readings saved on this phone');
    expect(useMenuStore.getState().intent).not.toBeNull();
    mockFocused = true;
    await act(async () => useMenuStore.getState().go('dashboard', 'health')); // re-renders with focus; a fresh intent
    expect(textOf(tree)).toContain('Readings saved on this phone');
  });

  it('ignores intents meant for other tabs and unknown dashboard ids', async () => {
    const tree = await renderScreen(<DashboardScreen />);
    await act(async () => useMenuStore.getState().go('tool', 'compass'));
    expect(textOf(tree)).not.toContain('Readings saved on this phone');
    expect(useMenuStore.getState().intent).toMatchObject({ kind: 'tool' }); // left for the Tools tab
    await act(async () => useMenuStore.getState().go('dashboard', 'nonsense'));
    expect(textOf(tree)).not.toContain('Readings saved on this phone');
    expect(useMenuStore.getState().intent).toBeNull();
  });

  it('stops automatic recording when the Dashboard loses focus while the screen is open', async () => {
    (AppState as { currentState: string }).currentState = 'active';
    jest.spyOn(AppState, 'addEventListener').mockImplementation((() => ({ remove: () => {} })) as any);
    const tree = await renderScreen(<DashboardScreen />);
    await pressText(tree, 'Open health history');
    const sw = () => tree.root.findAll((n: any) => n.props.accessibilityLabel === 'Automatic recording')[0];
    await act(async () => sw().props.onValueChange(true));
    expect(textOf(tree)).toContain('Status: Recording now');
    mockFocused = false;
    await act(async () => useMenuStore.getState().go('tool', 'compass')); // any store change re-renders the Dashboard
    expect(textOf(tree)).toContain('Status: Paused');
    jest.restoreAllMocks();
  });
});
