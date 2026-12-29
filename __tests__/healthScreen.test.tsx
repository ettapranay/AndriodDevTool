import React from 'react';
import { Alert, AppState } from 'react-native';
import { act } from 'react-test-renderer';
import { renderScreen, textOf } from '../testUtils/helpers';
import type { BatteryInfo } from '../src/native/batteryInfo';
import type { MemoryInfo } from '../src/native/memoryInfo';

jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}));
jest.mock('../src/native/batteryInfo', () => ({ getBatteryInfo: jest.fn() }));
jest.mock('../src/native/memoryInfo', () => ({ getMemoryInfo: jest.fn() }));
jest.mock('../src/native/cpuInfo', () => ({ getCpuSample: jest.fn(), getCpuStatic: jest.fn() }));

import { buildChartShapes, chartDomain } from '../src/components/TrendChart';
import { buildSnapshot, DiagnosisSummary, HealthSnapshot } from '../src/core/health';
import { HealthDeps } from '../src/hooks/useHealthSnapshot';
import { HealthHistoryModal, HealthHistoryScreen } from '../src/screens/HealthHistoryScreen';
import { useHealthStore } from '../src/store/healthStore';
import { useSettingsStore } from '../src/store/settingsStore';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 29, 12, 0, 0);

const battery = (over: Partial<BatteryInfo> = {}): BatteryInfo =>
  ({ percent: 80, status: 'discharging', health: 'good', voltageMv: 4000, temperatureC: 31, stateOfHealthPercent: null, chargeCounterUah: null, cycleCount: null, ...over }) as unknown as BatteryInfo;
const memory = (): MemoryInfo =>
  ({ totalRamBytes: 4e9, availableRamBytes: 1.6e9, lowMemory: false, procMeminfoKb: null, volumes: [{ kind: 'internal', totalBytes: 54e9, availableBytes: 27e9 }] }) as unknown as MemoryInfo;

/** A saved snapshot built the same way the app builds one, optionally with a few fields replaced. */
const snap = (at: number, over: Partial<HealthSnapshot> = {}, bat: Partial<BatteryInfo> = {}, apiLevel = 35, diagnosis?: DiagnosisSummary): HealthSnapshot => {
  const s = buildSnapshot({ at, source: 'manual', battery: battery(bat), memory: memory(), thermal: 'none', apiLevel, diagnosis })!;
  return { ...s, ...over };
};
const seed = (list: HealthSnapshot[]) => useHealthStore.setState({ snapshots: list });

let clock = NOW;
const fakes = () => ({
  getBatteryInfo: jest.fn(async () => battery()),
  getMemoryInfo: jest.fn(async () => memory()),
  getCpuSample: jest.fn(async () => ({ timestampUs: 1, cores: [], thermalStatus: 'none', thermalHeadroom: null })),
});
const makeDeps = (f = fakes()): HealthDeps => ({ ...(f as any), apiLevel: 35, now: () => clock });

const flush = async () => {
  for (let i = 0; i < 8; i++) await act(async () => { await new Promise<void>(r => setImmediate(() => r())); });
};
const pressables = (tree: any, text: string) =>
  tree.root.findAll((n: any) => typeof n.props.onPress === 'function' && n.findAll((c: any) => c.children?.includes?.(text)).length > 0);
const pressText = async (tree: any, text: string) => {
  const nodes = pressables(tree, text);
  expect(nodes.length).toBeGreaterThan(0);
  await act(async () => nodes[nodes.length - 1].props.onPress());
};
const byLabel = (tree: any, label: string) => tree.root.findAll((n: any) => n.props.accessibilityLabel === label);

beforeEach(() => {
  clock = NOW;
  seed([]);
  useSettingsStore.setState({ temperatureUnit: 'celsius', themeMode: 'light' } as any);
});
afterEach(() => jest.restoreAllMocks());

describe('TrendChart geometry', () => {
  const pt = (day: number, value: number) => ({ at: NOW + day * DAY, value });

  it('draws nothing for no readings or no width', () => {
    expect(buildChartShapes([], 300, 100, [0, 100])).toEqual([]);
    expect(buildChartShapes([pt(0, 5)], 0, 100, [0, 100])).toEqual([]);
  });

  it('draws one reading as a dot in the middle, not a line', () => {
    const s = buildChartShapes([pt(0, 50)], 300, 100, [0, 100]);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ kind: 'dot', x: 150 });
  });

  it('places each reading by its real time, not by its position in the list', () => {
    // 3 readings: day 0, day 1 and day 9. A time axis puts the middle one at 1/9 of the width.
    const s = buildChartShapes([pt(0, 10), pt(1, 20), pt(9, 30)], 312, 100, [0, 100], 100 * DAY);
    expect(s).toHaveLength(1);
    const line = s[0] as Extract<(typeof s)[number], { kind: 'line' }>;
    const xs = line.points.map(p => p.x);
    expect(xs[0]).toBeCloseTo(6);
    expect(xs[2]).toBeCloseTo(306);
    expect((xs[1] - xs[0]) / (xs[2] - xs[0])).toBeCloseTo(1 / 9, 5);
  });

  it('never joins readings more than a day apart: each side becomes its own piece', () => {
    const s = buildChartShapes([pt(0, 40), pt(0.1, 42), pt(5, 70)], 300, 100, [0, 100]);
    expect(s.map(x => x.kind)).toEqual(['line', 'dot']);
  });

  it('keeps exactly the readings it was given (no points added between them)', () => {
    const s = buildChartShapes([pt(0, 10), pt(0.2, 20), pt(0.4, 30)], 300, 100, [0, 100]);
    expect((s[0] as any).points).toHaveLength(3);
  });

  it('puts higher values higher up and keeps them inside the box', () => {
    const [a, b] = (buildChartShapes([pt(0, 0), pt(0.1, 100)], 300, 100, [0, 100])[0] as any).points;
    expect(b.y).toBeLessThan(a.y);
    expect(a.y).toBeLessThanOrEqual(100);
    expect(b.y).toBeGreaterThanOrEqual(0);
  });

  it('chooses 0-100 for percent charts and a real, padded range otherwise', () => {
    expect(chartDomain([5, 6], [0, 100])).toEqual([0, 100]);
    const [lo, hi] = chartDomain([30, 31]);
    expect(lo).toBeLessThanOrEqual(30);
    expect(hi).toBeGreaterThanOrEqual(31);
    expect(hi - lo).toBeGreaterThanOrEqual(10);
    expect(chartDomain([])).toEqual([0, 10]);
  });
});

describe('Health history screen: empty and taking snapshots', () => {
  it('explains the empty state and disables clearing', async () => {
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    const text = textOf(tree);
    expect(text).toContain('Nothing is saved yet');
    expect(text).not.toContain('Current health');
    expect(text).toContain('No snapshots in this period yet.');
    expect(text).toContain('No readings with this value yet.');
    expect(pressables(tree, 'Clear history')[0].props.disabled).toBe(true);
  });

  it('takes a snapshot from the real readers, saves it and shows it as the current health', async () => {
    const f = fakes();
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps(f)} />);
    await pressText(tree, 'Take snapshot');
    await flush();
    expect(useHealthStore.getState().snapshots).toHaveLength(1);
    expect(useHealthStore.getState().snapshots[0].source).toBe('manual');
    const text = textOf(tree);
    expect(text).toContain('Snapshot saved.');
    expect(text).toContain('Current health');
    expect(text).toContain('Battery health (reported by Android)');
    expect(text).toContain('80%');
    expect(text).toContain('1 of 200 snapshots saved');
  });

  it('refuses a second snapshot straight away and says why, without saving another', async () => {
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    await pressText(tree, 'Take snapshot');
    await flush();
    await pressText(tree, 'Take snapshot');
    await flush();
    expect(textOf(tree)).toMatch(/Try again in \d+ s/);
    expect(useHealthStore.getState().snapshots).toHaveLength(1);
  });

  it('tells you when nothing could be read', async () => {
    const f = fakes();
    f.getBatteryInfo.mockRejectedValue(new Error('x'));
    f.getMemoryInfo.mockRejectedValue(new Error('x'));
    f.getCpuSample.mockRejectedValue(new Error('x'));
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps(f)} />);
    await pressText(tree, 'Take snapshot');
    await flush();
    expect(textOf(tree)).toContain('could not be read, so nothing was saved');
    expect(useHealthStore.getState().snapshots).toEqual([]);
  });

  it('Back and the bottom Back button both close the screen', async () => {
    const onClose = jest.fn();
    const tree = await renderScreen(<HealthHistoryScreen onClose={onClose} deps={makeDeps()} />);
    await act(async () => byLabel(tree, 'Go back')[0].props.onPress());
    await pressText(tree, 'Back');
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('Health history screen: saved readings', () => {
  const three = () => [snap(NOW - 3 * DAY, {}, { percent: 60 }), snap(NOW - 2 * DAY, {}, { percent: 70 }), snap(NOW - 1 * DAY, {}, { percent: 90 })];

  it('shows latest, lowest, highest and the number of readings in each trend', async () => {
    seed(three());
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    const text = textOf(tree);
    for (const title of ['Battery level', 'Battery temperature', 'RAM available', 'Internal storage used']) expect(text).toContain(title);
    expect(text).toContain('3 of 200 snapshots saved');
    expect(text).toContain('Lowest');
    expect(text).toMatch(/90%/);
    expect(text).toMatch(/60%/);
    expect(byLabel(tree, 'x').length).toBe(0);
    const charts = tree.root.findAll((n: any) => n.props.accessibilityRole === 'image');
    expect(charts.length).toBeGreaterThanOrEqual(4);
    expect(charts.map((c: any) => c.props.accessibilityLabel).join(' ')).toContain('Battery level chart. Latest 90%');
  });

  it('says so, instead of drawing a chart, when a metric has only one reading', async () => {
    seed([snap(NOW - DAY, {}, {})]);
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    expect(textOf(tree)).toContain('Needs at least 2 readings with this value; there is 1.');
  });

  it('names how many saved snapshots lack a value and leaves them out', async () => {
    seed([snap(NOW - 2 * DAY, {}, { temperatureC: null as any }), snap(NOW - DAY, {}, {}), snap(NOW - 3 * DAY, {}, { temperatureC: 33 })]);
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    expect(textOf(tree)).toContain('1 saved snapshot has no value for this, so it is left out (not filled in).');
  });

  it('filters by period and says how many snapshots it shows', async () => {
    seed([snap(NOW - 40 * DAY), snap(NOW - 10 * DAY), snap(NOW - 2 * DAY)]);
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    expect(textOf(tree)).toContain('Showing 2 snapshots from the last 30 days.');
    await pressText(tree, '7 days');
    expect(textOf(tree)).toContain('Showing 1 snapshot from the last 7 days.');
    await pressText(tree, 'All');
    expect(textOf(tree)).toContain('Showing 3 snapshots from all saved time.');
  });

  it('shows why a value is missing instead of a blank or a made-up number', async () => {
    seed([snap(NOW - DAY, {}, {}, 33)]); // Android 13: no state of health
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    const text = textOf(tree);
    expect(text).toContain('State of health (reported by the phone)');
    expect(text).toContain('Unavailable');
    expect(text).toContain('This value needs a newer Android version.');
  });

  it('labels what Android reports and what is only an estimate', async () => {
    seed([snap(NOW - DAY, {}, { stateOfHealthPercent: 90, cycleCount: 120, chargeCounterUah: 2_800_000 })]);
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    const text = textOf(tree);
    expect(text).toContain('Battery health (reported by Android)');
    expect(text).toContain('Charge cycles (reported by the phone)');
    expect(text).toContain('Estimated full capacity (an estimate)');
    expect(text).toContain('Thermal status (Android\'s own label)');
    expect(text).toContain('Normal (no heat limiting)');
  });

  it('shows a snapshot saved while the screen is open (for example by automatic recording) without pressing Refresh', async () => {
    seed([snap(NOW - DAY)]);
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    expect(textOf(tree)).toContain('Showing 1 snapshot from the last 30 days.');
    clock = NOW + 20 * 60_000; // time passes, then a snapshot is saved
    await act(async () => {
      useHealthStore.getState().addSnapshot(snap(clock, { source: 'auto' }));
    });
    const text = textOf(tree);
    expect(text).toContain('2 of 200 snapshots saved');
    expect(text).toContain('Showing 2 snapshots from the last 30 days.');
  });

  it('still leaves out a record dated after the phone clock', async () => {
    seed([snap(NOW - DAY), snap(NOW + 3 * DAY)]);
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    expect(textOf(tree)).toContain('Showing 1 snapshot from the last 30 days.');
  });

  it('shows temperatures in the unit chosen in Settings', async () => {
    seed([snap(NOW - DAY, {}, { temperatureC: 40 })]);
    useSettingsStore.setState({ temperatureUnit: 'fahrenheit' } as any);
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    expect(textOf(tree)).toContain('104');
    expect(textOf(tree)).toContain('°F');
  });

  it('works in the dark theme', async () => {
    seed(three());
    useSettingsStore.setState({ themeMode: 'dark' } as any);
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    expect(textOf(tree)).toContain('Current health');
  });
});

describe('Health history screen: findings and diagnosis history', () => {
  it('shows a finding with its symbol, word, evidence and how many readings it is based on', async () => {
    seed([snap(NOW - DAY, {}, { temperatureC: 48 })]);
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    const text = textOf(tree);
    expect(text).toMatch(/! Warning|✕ Needs attention/);
    expect(text).toContain('Based on 1 reading');
    expect(text).toContain('Latest temperature');
    expect(text).toContain('never prove that anything is broken');
  });

  it('says nothing is flagged when the readings are normal', async () => {
    seed([snap(NOW - DAY)]);
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    expect(textOf(tree)).toContain('Nothing worth flagging in these readings.');
  });

  const summary = (overall: DiagnosisSummary['overall'], checks: DiagnosisSummary['checks'], counts: DiagnosisSummary['counts']): DiagnosisSummary => ({ overall, checks, counts, durationMs: 4200 });

  it('lists saved diagnosis runs with counts and the checks that did not pass', async () => {
    seed([
      snap(NOW - 2 * DAY, {}, {}, 35, summary('warning', { battery: 'warning', memory: 'passed', network: 'unavailable' }, { passed: 1, warning: 1, failed: 0, unavailable: 1 })),
      snap(NOW - DAY, {}, {}, 35, summary('passed', { battery: 'passed' }, { passed: 9, warning: 0, failed: 0, unavailable: 0 })),
    ]);
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    const text = textOf(tree);
    expect(text).toContain('1 passed · 1 warning · 0 failed · 1 unavailable');
    expect(text).toContain('Not passed: Battery (warning), Network (unavailable).');
    expect(text).toContain('Every check passed or had nothing to flag.');
    expect(text).toContain('! Warning');
    expect(text).toContain('✓ Passed');
    expect(text).toContain('Took 4s.');
    expect(text).toContain('cannot be reopened in detail');
  });

  it('says so when no diagnosis has been saved', async () => {
    seed([snap(NOW - DAY)]);
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    expect(textOf(tree)).toContain('No full diagnosis has been saved in this period.');
  });
});

describe('Health history screen: clearing', () => {
  it('asks first, and erases only when you confirm', async () => {
    seed([snap(NOW - DAY)]);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    await pressText(tree, 'Clear history');
    expect(alert).toHaveBeenCalledTimes(1);
    expect(useHealthStore.getState().snapshots).toHaveLength(1);
    const buttons = alert.mock.calls[0][2]!;
    expect(buttons.map(b => b.text)).toEqual(['Cancel', 'Clear']);
    await act(async () => buttons[0].onPress?.());
    expect(useHealthStore.getState().snapshots).toHaveLength(1);
    await act(async () => buttons[1].onPress?.());
    expect(useHealthStore.getState().snapshots).toEqual([]);
    expect(textOf(tree)).toContain('Nothing is saved yet');
  });
});

describe('Health history screen: automatic recording', () => {
  beforeEach(() => {
    (AppState as { currentState: string }).currentState = 'active';
    jest.spyOn(AppState, 'addEventListener').mockImplementation((() => ({ remove: () => {} })) as any);
  });
  const toggle = async (tree: any, on: boolean) => act(async () => byLabel(tree, 'Automatic recording')[0].props.onValueChange(on));

  it('is off when the screen opens and explains its limits', async () => {
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    const text = textOf(tree);
    expect(text).toContain('Status: Off');
    expect(text).toContain('15 min');
    expect(text).toContain('1 hour');
    expect(text).toContain('nothing runs in the background');
    expect(text).toContain('replace older records');
    expect(byLabel(tree, 'Automatic recording')[0].props.value).toBe(false);
    expect(useHealthStore.getState().snapshots).toEqual([]);
  });

  it('records when switched on and the screen is in front, and pauses when it is not', async () => {
    const f = fakes();
    const deps = makeDeps(f);
    let setFocused!: (v: boolean) => void;
    const Host = () => {
      const [focused, set] = React.useState(true);
      setFocused = set;
      return <HealthHistoryScreen onClose={() => {}} deps={deps} focused={focused} />;
    };
    const tree = await renderScreen(<Host />);
    await toggle(tree, true);
    await flush();
    expect(textOf(tree)).toContain('Status: Recording now');
    expect(useHealthStore.getState().snapshots.map(s => s.source)).toEqual(['auto']);
    await act(async () => setFocused(false));
    expect(textOf(tree)).toContain('Status: Paused');
  });

  it('can be switched to 1 hour and off again', async () => {
    const tree = await renderScreen(<HealthHistoryScreen onClose={() => {}} deps={makeDeps()} />);
    await toggle(tree, true);
    await pressText(tree, '1 hour');
    await toggle(tree, false);
    await flush();
    expect(textOf(tree)).toContain('Status: Off');
  });
});

describe('Health history modal', () => {
  it('renders nothing of the screen while closed and the screen when open', async () => {
    const closed = await renderScreen(<HealthHistoryModal visible={false} onClose={() => {}} />);
    expect(textOf(closed)).not.toContain('Health history');
    const open = await renderScreen(<HealthHistoryModal visible onClose={() => {}} />);
    expect(textOf(open)).toContain('Health history');
  });
});
