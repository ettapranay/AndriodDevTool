import React from 'react';
import { renderScreen, textOf } from '../testUtils/helpers';
import { collapseSatellites } from '../src/core/gps';
import { SkyPlot } from '../src/components/SkyPlot';
import { useSettingsStore } from '../src/store/settingsStore';

jest.mock('../src/native/appStorage', () => ({ appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, getAppInfo: () => null }));

const sats = collapseSatellites([
  { constellation: 1, svid: 3, cn0: 40, elevation: 60, azimuth: 10, used: true, carrierHz: null },
  { constellation: 6, svid: 11, cn0: 25, elevation: 20, azimuth: 200, used: false, carrierHz: null },
  { constellation: 3, svid: 8, cn0: 0, elevation: 0, azimuth: 0, used: false, carrierHz: null },
]);
const label = (tree: any) => tree.root.findAll((n: any) => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Satellite sky plot'))[0]?.props.accessibilityLabel;

describe('SkyPlot', () => {
  it('draws only satellites with a real position and explains the rest and has a legend', async () => {
    const tree = await renderScreen(<SkyPlot satellites={sats} />);
    expect(label(tree)).toContain('2 satellites drawn, 1 used in the fix');
    const text = textOf(tree);
    expect(text).toContain('Used in fix');
    expect(text).toContain('In view only');
    expect(text).toContain('1 satellite without a known position is listed but not drawn');
  });
  it('handles zero satellites and satellites with no positions', async () => {
    expect(textOf(await renderScreen(<SkyPlot satellites={[]} />))).toContain('No satellites to draw.');
    const none = collapseSatellites([{ constellation: 1, svid: 1, cn0: 30, elevation: null, azimuth: null, used: true, carrierHz: null }]);
    expect(textOf(await renderScreen(<SkyPlot satellites={none} />))).toContain('No satellite has a known position yet.');
  });
  it('renders in the dark theme', async () => {
    useSettingsStore.setState({ themeMode: 'dark' } as never);
    expect(label(await renderScreen(<SkyPlot satellites={sats} />))).toContain('Satellite sky plot');
    useSettingsStore.setState({ themeMode: 'light' } as never);
  });
});
