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
      'Everything this app shows is read on your phone and stays on your phone. It has no account, no analytics, no advertising and no server of its own. The one exception is the optional Network analyzer tests, which use the internet only when you start them (see "Network analyzer and network history" below).',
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
      'Location: used in two places, and only when you ask. (1) If you tap Show next to the Wi-Fi name or access-point address on the Network tab, Android requires it before it shares those two values. (2) If you tap Start in the GPS and GNSS analyzer, Android requires precise location before it shares satellite information. The app asks only at that moment, after explaining why, only for use while the app is open (never background location). Your latitude and longitude are never read by the app, stored or sent.',
      'Nearby devices (Bluetooth): only in the Bluetooth analyzer, and only when you ask. Tap Show paired devices and, on Android 12 and newer, Android asks for "Nearby devices" (the Bluetooth connect permission) so it can list your paired devices. Tap Start scan and Android asks for "Nearby devices" (the Bluetooth scan permission) so the phone can listen for nearby Bluetooth devices. The app declares that this scan is not used to find your location, so it does not need location on Android 12 and newer. On Android 11 and older only, Android requires the location permission for any Bluetooth scan: the app then asks for it when you tap Start scan, uses it only for that scan, and never reads your location. The app never switches Bluetooth on or off, never pairs, never connects, and has no background Bluetooth permission.',
      'USB: no permission is needed. The USB analyzer lists the USB devices Android reports and listens for devices being plugged in or removed only while its screen is open. It never opens a device, never reads or writes a connected drive, and never reads a serial number. Android\'s own USB access dialog appears only if you tap Check access for one chosen device.',
      'NFC: the NFC permission is a normal Android permission that is granted when the app is installed, so there is no prompt. The app uses NFC only in the NFC analyzer, only after you tap Start NFC scan, and only while the screen is open. It never switches NFC on or off (it can open Android\'s NFC settings screen if you tap Open NFC settings, and you change the setting yourself), and it has no background NFC use.',
      'Microphone: only when you press Start in the Microphone test or the Sound meter, or tap the microphone button in Alfred. The tests measure loudness while they are open. Audio is not recorded, saved or sent by this app. When you use Alfred\'s microphone button, the speech recognition service installed on your phone listens and turns your speech into text; see "Alfred, the assistant" below for what that service may do.',
      'Notifications (Android 13 and newer): asked only when you save a reminder in Alfred. If you refuse, reminders stay saved but Android may not show them. The app also holds the "run at start-up" permission (a normal permission with no prompt) so saved reminders can be set again after the phone restarts. It does not use exact alarms and does not ask for special alarm access.',
      'Camera: only when you tap Allow camera in the Camera measure tool. It shows the live picture so you can place the measuring markers. The app never takes a photo, records video, or saves or sends any image, and the camera is switched off when you leave that screen or the app goes to the background.',
      'Physical activity: only if you open the step counter or step detector sensor.',
      'Vibration: used by the Vibration test. The camera flash is switched on by the Flashlight test without needing the camera permission.',
      'Network and Wi-Fi state: read-only, to show connection details. The Compass and Leveler use motion and magnetic sensors, which need no permission. The Internet permission is used only by the Network analyzer tests you start yourself; nothing else in the release app connects to the internet. Debug builds can also reach a development server.',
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
    title: 'Charging history',
    body: [
      'The Charging analyzer reads the battery state that Android already reports: percentage, charging or not, which kind of charger is connected, temperature, voltage and, only if the phone shares it, battery current. It adds nothing from outside the phone, and a value the phone does not share is shown as unavailable, never guessed.',
      'Automatic charging monitoring is off until you turn it on in Settings or in the analyzer. While it is on, each charging session is saved on this phone: start and end time, start and end percentage, temperatures, charger type, and a few voltage and current readings. Nothing else is saved: no location, no identifiers, no network names.',
      'Monitoring works only while the Charging analyzer screen is open and the app is in front. It stops when you leave or the app goes to the background; there is no background service and no extra permission. If the app is closed during a charge, that session is saved as incomplete and its real end is not guessed.',
      'The newest 100 sessions are kept. They are stored in the same private storage as your settings, excluded from Android backups, never sent anywhere, and erased by Clear charging history, by clearing the app data, or by uninstalling. "Reset settings and results" does not erase them.',
    ],
  },
  {
    title: 'Storage analyzer and storage history',
    body: [
      'The Storage analyzer reads how big the internal storage is and how much is free, using Android\'s own storage calls (StatFs and the storage statistics service), plus the file system type if Android shows it, and the size of this app\'s own code, data and cache. It does not open, list, scan, upload, move or delete any of your files, photos or other apps\' data, and it needs no file, media or special-access permission. The app never sends you to Settings to grant any.',
      'Android does not let a normal app measure other apps, photos, videos, audio or system files, so those are shown as unavailable. The breakdown is never presented as complete.',
      'Snapshots (time, total, used and free space, and this app\'s own storage use) are saved on this phone only when you tap Take snapshot, or while optional automatic recording is on. That switch is off every time the screen opens, works only while the Storage analyzer is open and the app is in front, and stops when you leave. There is no background service.',
      'The newest 100 snapshots are kept. They are stored in the same private storage as your settings, excluded from Android backups, never sent anywhere, and erased by Clear storage history (in the analyzer or in Settings), by clearing the app data, or by uninstalling. "Reset settings and results" does not erase them.',
    ],
  },
  {
    title: 'Network analyzer and network history',
    body: [
      'The Network analyzer shows the connection details Android reports: connection type, whether Android has confirmed internet access, Wi-Fi signal strength, link speed, frequency, band, channel and security type, and the addresses, gateway and DNS servers of the active network. These are read on the phone and need no internet. It does not scan for nearby networks, does not read Wi-Fi passwords or keys, and does not read the hardware (MAC) address. The Wi-Fi name and router address stay hidden, because Android requires location permission for them; the analyzer never asks for it.',
      'Connectivity tests and the speed test are the only parts of the app that use the internet, which is why the app has the Internet permission. They run only when you tap the button and confirm a message that names what will be contacted. They never run by themselves, never run in the background, and stop if you tap Cancel or leave the screen. The connectivity tests look up the name example.com using your network\'s own DNS server (that server can see the name), ask your router if it answers, and open 5 short connections to 1.1.1.1 (Cloudflare\'s public service) to time them, sending no data. That uses well under 10 kB. The speed test downloads up to 5 MB from and uploads up to 2 MB to Cloudflare\'s public speed-test service (speed.cloudflare.com), at most 7 MB in total, which may use your data allowance on mobile data. The data moved is meaningless test data. Cloudflare and your network can see that your phone connected, as with any internet connection. The app sends them no account, name, location, identifier or browsing information, and does not record which sites you visit.',
      'Network history saves a snapshot only when you tap Save snapshot, or when a test you started finishes: the time, connection type, internet status, Wi-Fi signal, link speed and frequency, and the results of any test you ran. It holds no Wi-Fi name, no address of any kind, no hardware address and no browsing. The newest 100 are kept. They are stored in the same private storage as your settings, excluded from Android backups, never sent anywhere, and erased by Clear network history (in the analyzer or in Settings), by clearing the app data, or by uninstalling. "Reset settings and results" does not erase them.',
      'The analyzer reads the connection every few seconds only while its screen (or the Dashboard) is open and the app is in front. There is no background service and no permanent listener.',
    ],
  },
  {
    title: 'GPS analyzer and GPS history',
    body: [
      'The GPS and GNSS analyzer shows what Android\'s location system reports about satellites: how many are in view and used, their constellation, signal strength (C/N0), elevation and azimuth, whether a new GPS location fix was obtained, an estimated accuracy in metres, and the time from your tap to the first new fix. It uses the GPS provider only, never a cached or network-based location.',
      'It works only while you run a session. A session starts only when you tap Start, after you have read why location permission is needed and allowed it. The app listens for satellites and locations only while the session runs, and stops when you tap Stop, leave the screen, switch to another app, lose the permission, or after 10 minutes. There is no background service, no background location permission and no automatic tracking. The Dashboard card and Settings never turn it on.',
      'Your coordinates (latitude, longitude, altitude) are deliberately never passed from the phone\'s location system into the app\'s screens, so they cannot be displayed, saved or sent. Nothing about your position is sent to any server.',
      'GPS history saves a result only when you tap Save result to history after a session: the time, session length, satellites in view and used, average, strongest and weakest signal, accuracy, whether a fix was obtained and the time to first fix. It holds no coordinates, address, route or location trail. The newest 100 are kept in the same private storage as your settings, excluded from Android backups, never sent anywhere, and erased by Clear GPS history (in the analyzer or in Settings), by clearing the app data, or by uninstalling. "Reset settings and results" does not erase them.',
      'Satellite readings vary by phone and surroundings, and some information may be unavailable. A reading that is missing is shown as unavailable with the reason, never guessed.',
    ],
  },
  {
    title: 'Bluetooth analyzer and Bluetooth history',
    body: [
      'The Bluetooth analyzer shows what Android reports about Bluetooth: whether the phone declares Bluetooth and Bluetooth Low Energy, whether the adapter is on or off, and which Low Energy capabilities the phone supports (central, peripheral, multiple and extended advertising, 2M and Coded PHY and so on). When Bluetooth is off Android cannot answer most capability questions, so they are shown as not measured, never as unsupported. The Bluetooth version and chipset are not exposed to apps, so they are shown as unavailable. The Bluetooth name of your phone is deliberately not shown.',
      'Paired devices are listed only when you tap Show paired devices. The list shows each device\'s name, whether it is paired, its type and category, and whether it is connected for audio. The names are held in memory on this screen only: they are not saved, not sent anywhere, and no hardware address is read. A paired device is shown as connected only when Android\'s audio connection says so; otherwise the app says it cannot tell.',
      'The nearby scan starts only when you tap Start scan, after you have read what it does and allowed the permission. It lists nearby devices that advertise over Bluetooth Low Energy, with the name they advertise, their signal strength and a few advertisement facts. It runs for at most 30 seconds and stops when you tap Stop, leave the screen, switch to another app, lose the permission, or switch Bluetooth off. The results exist only in memory while the screen is open. They are never saved or sent, the app does not read the hardware address of any device, and it never connects to or pairs with anything. There is no background scanning.',
      'Bluetooth history saves a result only when you tap Save result to history after running a diagnostic: the time, the Android version number, the adapter state, the capability results and the result of each of the eight checks. It holds no device names, no hardware addresses, no scan results and no identifiers, and a result identical to the newest one is not saved again. The newest 100 are kept in the same private storage as your settings, excluded from Android backups, never sent anywhere, and erased by Clear Bluetooth history (in the analyzer or in Settings), by clearing the app data, or by uninstalling. "Reset settings and results" does not erase them.',
      'Bluetooth readings depend on the phone and on Android, and some information may be unavailable. A missing reading is shown with the reason, never guessed, and the app never says your Bluetooth is faulty because it is switched off, a permission is refused or nothing is nearby.',
    ],
  },
  {
    title: 'NFC analyzer and NFC history',
    body: [
      'The NFC analyzer shows what Android reports about NFC: whether the phone declares NFC hardware, whether it has an NFC adapter, whether NFC is on or off, and which optional features Android reports (secure NFC, the reader option on Android 14 and newer, and whether the phone declares host card emulation). A phone without NFC is shown as unsupported, which is different from NFC being switched off. The NFC chipset and version are not exposed to apps, so they are shown as unavailable.',
      'The tag scan starts only when you tap Start NFC scan, after you have read how it works. It uses Android\'s reader mode while the screen is open and the app is in front, for at most 60 seconds, and stops when you tap Stop, leave the screen, switch to another app, switch NFC off or close the app. It never runs in the background and has no service.',
      'When a tag is detected the app shows only information Android had already gathered: the names of the tag\'s technologies, whether it holds NDEF data, the NDEF type, its maximum size, the space used, the number of records and a coarse kind for each record (for example "URI" or "text"). It never reads the tag\'s identifier (UID) or serial number, never reads or shows a tag\'s content, never opens a link found on a tag, and never writes to, formats, authenticates against or emulates a tag. It does not talk to payment or credential cards (ISO-DEP).',
      'Detected tags are held in memory on the screen only. Tag identifiers, serial numbers, technology lists, names and payloads are never stored and never sent anywhere.',
      'NFC history saves a result only when you tap Save result to history after running a diagnostic: the time, the Android version number, the NFC state, the capability results and the result of each of the eight checks. It holds no tag data of any kind, and a result identical to the newest one is not saved again. The newest 100 are kept in the same private storage as your settings, excluded from Android backups, never sent anywhere, and erased by Clear NFC history (in the analyzer or in Settings), by clearing the app data, or by uninstalling. "Reset settings and results" does not erase them.',
      'NFC readings depend on the phone and on Android, and some information may be unavailable. A missing reading is shown with the reason, never guessed, and the app never says your NFC is faulty because it is switched off, no tag was found or a tag has no NDEF data.',
    ],
  },
  {
    title: 'USB analyzer and USB history',
    body: [
      'The USB analyzer shows what Android reports about USB: whether the phone declares USB host support and USB accessory support, how many peripherals are attached right now, and, for each, descriptor information Android already holds (vendor and product numbers, class codes, interface and endpoint counts and the manufacturer and product text the device gives). It does not read the serial number. USB host support alone does not prove OTG, so the analyzer says OTG capability cannot be confirmed until a peripheral actually appears.',
      'While the analyzer is open, it listens for Android\'s plugged-in and removed broadcasts (no polling). It stops when you leave the screen, switch to another app or close the app. There is no service and no background USB monitoring.',
      'The app never opens a USB device, never sends it or reads anything from it, and never reads, copies, modifies or uploads the contents of a USB drive. It does not run speed tests or write test files. If you tap Check access for one chosen device, Android shows its own permission dialog for that device only; refusing it changes nothing.',
      'Attached-device details are shown on the screen only and are not saved. USB history saves a result only when you tap Save result to history after running a diagnostic: the time, the Android version number, whether the phone declares USB host and accessory support, how many devices were attached, the kinds of device (such as storage or keyboard), what is plugged into the phone for charging and the result of each of the eight checks. It holds no vendor or product numbers, serial numbers, device names or file information, and a result identical to the newest one is not saved again. The newest 100 are kept in the same private storage as your settings, excluded from Android backups, never sent anywhere, and erased by Clear USB history (in the analyzer or in Settings), by clearing the app data, or by uninstalling. "Reset settings and results" does not erase them.',
      'USB readings depend on the phone and on Android. Android does not report the negotiated USB speed, voltage, current or power, so those are shown as not reported. A missing reading is shown with the reason, never guessed, and the app never says a port or cable is faulty because nothing is attached or a permission was refused.',
    ],
  },
  {
    title: 'Alfred, the assistant',
    body: [
      'Alfred is a built-in assistant that understands a fixed list of commands. It runs entirely on your phone, needs no account, uses no cloud AI and no paid AI service, and sends nothing to any server of this app. It is not a general chatbot and cannot look anything up online; for anything outside its list it tells you so.',
      'Voice input starts only when you tap the microphone button, and the microphone indicator is shown while Alfred listens. Alfred never listens in the background, has no always-on microphone and no wake word, and stops listening when you tap Stop or Cancel, leave Alfred, switch to another app or close the app. The words you say are turned into text by the speech recognition service installed on your phone (usually from Google or your phone maker). That service may process speech on the phone or over the internet, according to its own settings and privacy policy, which this app does not control. Alfred itself never records, stores or uploads audio, and keeps only the text.',
      'Spoken answers use the Text-to-Speech engine installed on your phone. You can switch them off in Alfred settings.',
      'Alfred saves, on this phone only: your conversation with it (the newest 200 messages), your tasks, your notes, your reminders and its settings. Tasks, notes and reminders are never deleted automatically and never to make room. Alfred asks before it deletes anything, and clearing the conversation does not touch tasks, notes or reminders. These records hold only what you typed or said; they hold no device identifiers, no sensor readings and no audio.',
      'Alfred acts only on commands it recognises: the flashlight, reading information such as battery, memory, storage, Bluetooth, NFC and location state, opening screens of this app, and managing tasks, notes and reminders. It does not send messages, make calls, make payments, change phone settings, open web links or run anything you type as code.',
      'Reminders use Android\'s alarm and notification services. Android decides when exactly to deliver a reminder, so one can arrive a little late, and it may not be delivered if notifications are blocked or the app was force-stopped. A reminder\'s title is shown in the notification, so anyone looking at your lock screen could read it.',
    ],
  },
  {
    title: 'Sharing',
    body: [
      'The app does not share your data with anyone: it sends no readings, history or personal information anywhere. The only network traffic is the test traffic described above, started by you.',
      'It has no server, no backend and no cloud account of its own. Nothing is uploaded, synced or backed up to any cloud, and Android cloud backup and phone-to-phone transfer are switched off for this app. Your settings, test results, Morse history, Health history, charging history, storage history, network history, GPS history, Bluetooth history, NFC history, USB history and Alfred\'s conversation, tasks, notes and reminders exist only on this phone.',
    ],
  },
  {
    title: 'Changes',
    body: ['If a future version changes any of this, this page will be updated first. Last updated: 30 December 2026 (added Alfred, the assistant, with its microphone, notification and start-up permissions, and its saved conversation, tasks, notes and reminders; earlier: added Health history, Charging history, Storage history, Network history, GPS history, Bluetooth history, NFC history and USB history, described the Morse history storage, disclosed the Internet permission used only by the Network analyzer tests you start, explained the location use of the GPS analyzer, described the Nearby devices permission used only by the Bluetooth analyzer, described the NFC permission used only by the NFC analyzer, and described the USB analyzer, which needs no permission).'],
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
