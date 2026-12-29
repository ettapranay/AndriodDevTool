import React from 'react';
import { Text } from 'react-native';
import { InfoCard } from '../../components/InfoCard';
import { Screen } from '../../components/Screen';
import { useTheme } from '../../theme/ThemeProvider';
import { spacing, typography } from '../../theme/tokens';

const SECTIONS: { title: string; body: string[] }[] = [
  {
    title: 'The short version',
    body: [
      'Everything this app shows is read on your phone and stays on your phone. It has no account, no analytics, no advertising and no connection to any server.',
    ],
  },
  {
    title: 'What the app reads',
    body: [
      'Hardware and system information that Android makes available to apps: device model and Android version, processor details, battery status, memory and storage, sensor lists and live sensor values, network connection details, display properties and camera specifications.',
      'It deliberately does not read your IMEI, serial number, phone number, SIM serial, advertising ID, contacts, messages, photos or files. It does not look up your public IP address.',
    ],
  },
  {
    title: 'Permissions, and when they are used',
    body: [
      'Location: only if you tap Show next to the Wi-Fi name or access-point address on the Network tab. Android requires it before it shares those two values. Your location is never read or stored.',
      'Microphone: only when you press Start in the Microphone test or the Sound meter. The app measures loudness while the test is open. Audio is not recorded, saved or sent.',
      'Camera: only when you tap Allow camera in the Camera measure tool. It shows the live picture so you can place the measuring markers. The app never takes a photo, records video, or saves or sends any image, and the camera is switched off when you leave that screen or the app goes to the background.',
      'Physical activity: only if you open the step counter or step detector sensor.',
      'Vibration: used by the Vibration test. The camera flash is switched on by the Flashlight test without needing the camera permission.',
      'Network and Wi-Fi state: read-only, to show connection details. The Compass and Leveler use motion and magnetic sensors, which need no permission. Debug builds can also reach a development server; release builds make no network connections.',
    ],
  },
  {
    title: 'What is stored on your phone',
    body: [
      'Your settings (theme, refresh interval, units, the battery design capacity if you enter one) and the latest result of each hardware test. They are kept in the app\'s private storage, are excluded from Android backups, and are removed when you reset the app data or uninstall it.',
      'You can erase them at any time with "Reset settings and results" in Settings.',
      'Morse history: the Morse tool saves your Morse settings (speed, tone, and whether sound, vibration and flash are on), your last Learn settings, and the results of your latest 50 Learn practice rounds: the time, level, mode, direction, answer type, and how many answers were correct out of how many. The text you type or translate is not saved. It is kept in the same private storage, is excluded from Android backups, and is never sent anywhere. Erase the practice results with "Clear history" in the Morse tool\'s Learn tab. "Reset settings and results" does not erase them. Clearing the app data or uninstalling removes everything.',
    ],
  },
  {
    title: 'Health history',
    body: [
      'Health history saves small snapshots of numbers the app already shows: battery level, temperature, voltage, charging state and the health, cycle count and state of health that Android reports, how much memory is free, whether Android signals low memory, how full the internal storage is, and Android\'s heat status word. For each finished full diagnosis it also saves the result counts and which checks passed, warned, failed or were unavailable.',
      'Nothing else is saved with a snapshot: no location, no network or Wi-Fi names, no identifiers, no photos or files. A missing value is saved as missing, with the reason, never as a guess.',
      'Snapshots are taken only while the app is open: when you tap Take snapshot, when a full diagnosis finishes, or when you switch on automatic recording (off every time the screen opens; it runs only while the Health history screen is open and the app is in front). There is no background service, and no permission is needed.',
      'The newest 200 snapshots are kept; each new one beyond that replaces the oldest. They are stored in the same private app storage as your settings, excluded from Android backups, never sent anywhere, and erased by Clear history, by clearing the app data, or by uninstalling. "Reset settings and results" does not erase them.',
    ],
  },
  {
    title: 'Sharing',
    body: [
      'The app does not share data with anyone, because it never sends data anywhere.',
      'It has no server, no backend and no cloud account of its own. Nothing is uploaded, synced or backed up to any cloud, and Android cloud backup and phone-to-phone transfer are switched off for this app. Your settings, test results, Morse history and Health history exist only on this phone.',
    ],
  },
  {
    title: 'Changes',
    body: ['If a future version changes any of this, this page will be updated first. Last updated: 29 December 2026 (added Health history, and described the Morse history storage).'],
  },
];

export function PrivacyScreen({ onBack }: { onBack: () => void }) {
  const t = useTheme();
  return (
    <Screen title="Privacy policy" subtitle="What this app does with information" onBack={onBack}>
      {SECTIONS.map(s => (
        <InfoCard key={s.title} title={s.title}>
          {s.body.map((p, i) => (
            <Text key={i} style={[typography.body, { color: t.text, marginTop: i ? spacing.sm : 0 }]}>
              {p}
            </Text>
          ))}
        </InfoCard>
      ))}
    </Screen>
  );
}
