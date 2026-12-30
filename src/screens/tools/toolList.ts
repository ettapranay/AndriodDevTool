import type { ToolId } from './ToolRunner';

export const TOOLS: { id: ToolId; title: string; summary: string; uses: string }[] = [
  { id: 'compass', title: 'Compass', summary: 'Find magnetic north', uses: 'Uses the magnetometer and accelerometer' },
  { id: 'leveler', title: 'Leveler', summary: 'Check if a surface is flat or straight', uses: 'Uses the accelerometer' },
  { id: 'cameraMeasure', title: 'Camera measure', summary: 'Estimate the size of an object', uses: 'Shows the camera picture; saves nothing' },
  { id: 'slopeMeter', title: 'Slope and angle meter', summary: 'How steep is a ramp, roof or wall?', uses: 'Uses the accelerometer' },
  { id: 'lightMeter', title: 'Light meter', summary: 'Measure how bright a place is, in lux', uses: 'Uses the light sensor' },
  { id: 'soundMeter', title: 'Sound meter', summary: 'Measure how loud it is', uses: 'Uses the microphone; audio is never saved' },
  { id: 'metalDetector', title: 'Metal detector', summary: 'Find iron or steel very close by', uses: 'Uses the magnetometer' },
  { id: 'gForce', title: 'G-force meter', summary: 'See how hard the phone is pushed', uses: 'Uses the accelerometer' },
  { id: 'pedometer', title: 'Pedometer', summary: 'Count your steps', uses: 'Uses the step counter chip' },
  { id: 'rotationMeter', title: 'Rotation meter', summary: 'Count turns and measure spin speed', uses: 'Uses the gyroscope (not every phone has one)' },
  { id: 'steadiness', title: 'Steadiness meter', summary: 'How steady is your hand?', uses: 'Uses the gyroscope (not every phone has one)' },
  { id: 'barometer', title: 'Barometer', summary: 'Air pressure and its trend', uses: 'Uses the barometer (not every phone has one)' },
  { id: 'altimeter', title: 'Altimeter', summary: 'Measure how much higher or lower you went', uses: 'Uses the barometer (not every phone has one)' },
  { id: 'morse', title: 'Morse code', summary: 'Translate, play, send, learn and look up Morse', uses: 'Uses the speaker, flashlight and vibration motor, only when you play' },
  { id: 'charging', title: 'Charging analyzer', summary: 'Charging speed, temperature and session history', uses: 'Reads the battery state Android reports; saves sessions only if you turn monitoring on' },
  { id: 'storage', title: 'Storage analyzer', summary: 'How full the storage is, with history and insights', uses: 'Reads storage sizes Android reports; never opens your files; saves snapshots only when you ask' },
  { id: 'network', title: 'Network analyzer', summary: 'Connection, Wi-Fi link, addresses and tests you start yourself', uses: 'Reads the connection Android reports; tests use the internet only when you start them' },
  { id: 'gps', title: 'GPS and GNSS analyzer', summary: 'Satellites, signal strength, fix and accuracy', uses: 'Uses location only while you run a session; never saves or sends your position' },
  { id: 'bluetooth', title: 'Bluetooth analyzer', summary: 'Adapter, capabilities, paired devices and an optional BLE scan', uses: 'Reads what Android reports; scans only while you run a scan; saves no device names or addresses' },
  { id: 'nfc', title: 'NFC analyzer', summary: 'NFC hardware, state and an optional tag scan', uses: 'Reads what Android reports; scans only while you run a scan; never reads tag ids or content and saves none' },
  { id: 'usb', title: 'USB & OTG analyzer', summary: 'USB host support, attached devices and diagnostics', uses: 'Reads what Android reports; only lists devices, never opens them or reads serial numbers or files; saves no device ids' },
];

export const isToolId = (id: string): id is ToolId => TOOLS.some(t => t.id === id);
