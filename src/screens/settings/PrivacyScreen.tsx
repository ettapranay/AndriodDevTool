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
    ],
  },
  {
    title: 'Sharing',
    body: ['The app does not share data with anyone, because it never sends data anywhere.'],
  },
  {
    title: 'Changes',
    body: ['If a future version changes any of this, this page will be updated first. Last updated: 23 December 2026 (added the Camera permission for Camera measure).'],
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
