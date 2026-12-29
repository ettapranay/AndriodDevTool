import React from 'react';
import { renderScreen, textOf } from '../testUtils/helpers';

jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  getAppInfo: () => null,
}));

import { PrivacyScreen } from '../src/screens/settings/PrivacyScreen';

describe('Privacy policy: health history', () => {
  it('has a Health history section that states what is saved, when, how long and how to erase it', async () => {
    const text = textOf(await renderScreen(<PrivacyScreen onBack={() => {}} />));
    expect(text).toContain('Health history');
    expect(text).toContain('only while the app is open');
    expect(text).toContain('no background service');
    expect(text).toContain('no permission is needed');
    expect(text).toContain('newest 200 snapshots');
    expect(text).toContain('excluded from Android backups');
    expect(text).toContain('never sent anywhere');
    expect(text).toContain('Clear history');
    expect(text).toContain('does not erase them');
    expect(text).toContain('no location, no network or Wi-Fi names, no identifiers');
  });

  it('keeps the earlier sections and gives the new last-updated date', async () => {
    const text = textOf(await renderScreen(<PrivacyScreen onBack={() => {}} />));
    for (const s of ['The short version', 'What the app reads', 'Permissions, and when they are used', 'What is stored on your phone', 'Sharing', 'Changes']) expect(text).toContain(s);
    expect(text).toContain('Last updated: 29 December 2026 (added Health history, and described the Morse history storage)');
  });

  it('describes the Morse history: what is kept, what is not, where, and how to clear it', async () => {
    const text = textOf(await renderScreen(<PrivacyScreen onBack={() => {}} />));
    expect(text).toContain('Morse history');
    expect(text).toContain('latest 50 Learn practice rounds');
    expect(text).toContain('The text you type or translate is not saved');
    expect(text).toContain('"Clear history" in the Morse tool');
    expect(text).toContain('"Reset settings and results" does not erase them');
  });

  it('states there is no backend or cloud upload', async () => {
    const text = textOf(await renderScreen(<PrivacyScreen onBack={() => {}} />));
    expect(text).toContain('no server, no backend and no cloud account');
    expect(text).toContain('Nothing is uploaded, synced or backed up to any cloud');
    expect(text).toContain('Morse history and Health history exist only on this phone');
  });
});
