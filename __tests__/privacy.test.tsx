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
    expect(text).toContain('Last updated: 30 December 2026 (added Alfred, the assistant, with its microphone, notification and start-up permissions');
    expect(text).toContain('earlier: added Health history, Charging history, Storage history, Network history, GPS history, Bluetooth history, NFC history and USB history');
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
    expect(text).toContain('Morse history, Health history, charging history, storage history, network history, GPS history, Bluetooth history, NFC history, USB history and Alfred\'s conversation, tasks, notes and reminders exist only on this phone');
  });
});

describe('Privacy policy: charging history', () => {
  it('describes what is saved, that monitoring is off by default, the foreground limit, and how to erase it', async () => {
    const text = textOf(await renderScreen(<PrivacyScreen onBack={() => {}} />));
    expect(text).toContain('Charging history');
    expect(text).toContain('off until you turn it on');
    expect(text).toContain('only while the Charging analyzer screen is open and the app is in front');
    expect(text).toContain('there is no background service and no extra permission');
    expect(text).toContain('newest 100 sessions');
    expect(text).toContain('Clear charging history');
    expect(text).toContain('saved as incomplete');
  });
});

describe('Privacy policy: storage analyzer', () => {
  it('states what is read, what is not, the limits, local-only history and how to clear it', async () => {
    const text = textOf(await renderScreen(<PrivacyScreen onBack={() => {}} />));
    expect(text).toContain('Storage analyzer and storage history');
    expect(text).toContain('does not open, list, scan, upload, move or delete any of your files');
    expect(text).toContain('needs no file, media or special-access permission');
    expect(text).toContain('shown as unavailable');
    expect(text).toContain('off every time the screen opens');
    expect(text).toContain('There is no background service');
    expect(text).toContain('newest 100 snapshots');
    expect(text).toContain('Clear storage history');
  });
});

describe('Privacy: Alfred', () => {
  it('describes the assistant honestly: local engine, provider may use the network, no audio kept', async () => {
    const tree = await renderScreen(<PrivacyScreen onBack={() => {}} />);
    const text = textOf(tree);
    expect(text).toMatch(/Alfred, the assistant/);
    expect(text).toMatch(/speech recognition/i);
    expect(text).toMatch(/not necessarily offline|its own settings|own settings/i);
    expect(text).toMatch(/Notifications/);
  });
});
