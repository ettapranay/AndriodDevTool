import React from 'react';
import { act } from 'react-test-renderer';
import { renderScreen, textOf } from '../testUtils/helpers';

jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  getAppInfo: () => ({ versionName: '1.0', versionCode: 1, packageName: 'x', targetSdk: 37, minSdk: 26, debuggable: true }),
}));

import { SideMenu } from '../src/components/SideMenu';
import { useMenuStore } from '../src/store/menuStore';
import { TESTS } from '../src/core/hwtests';
import { TOOLS } from '../src/screens/tools/toolList';
import { HARDWARE_TABS, isHardwareTab } from '../src/screens/hardware/hardwareTabs';

const press = async (tree: any, label: RegExp | string) => {
  const nodes = tree.root.findAll(
    (n: any) => typeof n.props.onPress === 'function' && typeof n.props.accessibilityLabel === 'string' && (typeof label === 'string' ? n.props.accessibilityLabel === label : label.test(n.props.accessibilityLabel)),
  );
  expect(nodes.length).toBeGreaterThan(0);
  await act(async () => nodes[0].props.onPress());
};

const pressText = async (tree: any, text: string) => {
  const nodes = tree.root.findAll((n: any) => typeof n.props.onPress === 'function' && n.findAll((c: any) => c.children?.includes?.(text)).length > 0);
  expect(nodes.length).toBeGreaterThan(0);
  await act(async () => nodes[nodes.length - 1].props.onPress());
};

beforeEach(() => {
  useMenuStore.setState({ open: false, intent: null });
});

describe('menu store', () => {
  it('opens, closes and records an intent with a fresh nonce each time', () => {
    const s = useMenuStore.getState();
    s.setOpen(true);
    expect(useMenuStore.getState().open).toBe(true);
    s.go('tool', 'compass');
    const a = useMenuStore.getState().intent!;
    s.go('tool', 'compass');
    const b = useMenuStore.getState().intent!;
    expect(a.kind).toBe('tool');
    expect(b.nonce).toBeGreaterThan(a.nonce);
    s.clearIntent();
    expect(useMenuStore.getState().intent).toBeNull();
  });
});

describe('menu lists', () => {
  it('knows every hardware tab, test and tool by id', () => {
    expect(HARDWARE_TABS.map(h => h.key)).toEqual(['cpu', 'battery', 'memory', 'network', 'display', 'camera']);
    expect(isHardwareTab('cpu')).toBe(true);
    expect(isHardwareTab('nonsense')).toBe(false);
    expect(new Set(TOOLS.map(t => t.id)).size).toBe(TOOLS.length);
    expect(TESTS.length).toBe(17);
  });
});

describe('side menu', () => {
  it('renders nothing while closed', async () => {
    const tree = await renderScreen(<SideMenu />);
    expect(textOf(tree)).toBe('');
  });

  it('lists every bottom tab when open, with groups collapsed so the list is short', async () => {
    useMenuStore.setState({ open: true });
    const tree = await renderScreen(<SideMenu />);
    const text = textOf(tree);
    for (const s of ['Dashboard', 'Hardware', 'Sensors', 'Tests', 'Tools', 'Settings']) expect(text).toContain(s);
    // none of the group contents are showing yet
    expect(text).not.toContain('Camera measure');
    expect(text).not.toContain('Dead pixels');
    expect(text).not.toContain('Battery');
  });

  it('opens one group at a time and closes it again', async () => {
    useMenuStore.setState({ open: true });
    const tree = await renderScreen(<SideMenu />);
    await press(tree, /^Tools, 17 items/);
    expect(textOf(tree)).toContain('Camera measure');
    await press(tree, /^Hardware, 6 items/);
    const t2 = textOf(tree);
    expect(t2).toContain('Battery');
    expect(t2).not.toContain('Camera measure'); // Tools closed when Hardware opened
    await press(tree, /^Hardware, 6 items, tap to show less/);
    expect(textOf(tree)).not.toContain('Battery');
  });

  it('tapping an item closes the menu and records where to go', async () => {
    useMenuStore.setState({ open: true });
    const tree = await renderScreen(<SideMenu />);
    await press(tree, /^Tools, 17 items/);
    await pressText(tree, 'Compass');
    expect(useMenuStore.getState().open).toBe(false);
    expect(useMenuStore.getState().intent).toMatchObject({ kind: 'tool', id: 'compass' });
  });

  it('a plain tab (Sensors) closes the menu without any intent', async () => {
    useMenuStore.setState({ open: true });
    const tree = await renderScreen(<SideMenu />);
    await press(tree, 'Sensors');
    expect(useMenuStore.getState().open).toBe(false);
    expect(useMenuStore.getState().intent).toBeNull();
  });

  it('Dashboard is a group with one item, worded in the singular, hidden until opened', async () => {
    useMenuStore.setState({ open: true });
    const tree = await renderScreen(<SideMenu />);
    expect(textOf(tree)).not.toContain('Health history');
    await press(tree, /^Dashboard, 1 item, tap to show more$/);
    const text = textOf(tree);
    expect(text).toContain('Open Dashboard');
    expect(text).toContain('Health history');
    expect(text).not.toContain('1 items');
    await press(tree, /^Dashboard, 1 item, tap to show less$/);
    expect(textOf(tree)).not.toContain('Health history');
  });

  it('Health history closes the menu and records a dashboard intent', async () => {
    useMenuStore.setState({ open: true });
    const tree = await renderScreen(<SideMenu />);
    await press(tree, /^Dashboard, 1 item/);
    await pressText(tree, 'Health history');
    expect(useMenuStore.getState().open).toBe(false);
    expect(useMenuStore.getState().intent).toMatchObject({ kind: 'dashboard', id: 'health' });
  });

  it('"Open Dashboard" goes to the tab with no intent', async () => {
    useMenuStore.setState({ open: true });
    const tree = await renderScreen(<SideMenu />);
    await press(tree, /^Dashboard, 1 item/);
    await pressText(tree, 'Open Dashboard');
    expect(useMenuStore.getState().open).toBe(false);
    expect(useMenuStore.getState().intent).toBeNull();
  });

  it('no group says "1 items"', async () => {
    useMenuStore.setState({ open: true });
    const tree = await renderScreen(<SideMenu />);
    const labels = tree.root.findAll((n: any) => typeof n.props.accessibilityLabel === 'string').map((n: any) => n.props.accessibilityLabel);
    expect(labels.filter((l: string) => /\b1 items\b/.test(l))).toEqual([]);
  });
});
