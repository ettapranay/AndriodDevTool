import React from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { CameraMeasureTool } from './CameraMeasureTool';
import { CompassTool } from './CompassTool';
import { BarometerTool, RotationMeterTool, SteadinessMeterTool } from './GyroBaroTools';
import { LevelerTool } from './LevelerTool';
import { ChargingAnalyzerTool } from './ChargingAnalyzerTool';
import { StorageAnalyzerTool } from './StorageAnalyzerTool';
import { NetworkAnalyzerTool } from './NetworkAnalyzerTool';
import { BluetoothAnalyzerTool } from './BluetoothAnalyzerTool';
import { NfcAnalyzerTool } from './NfcAnalyzerTool';
import { UsbAnalyzerTool } from './UsbAnalyzerTool';
import { GpsAnalyzerTool } from './GpsAnalyzerTool';
import { MorseTool } from './morse/MorseTool';
import { AltimeterTool, GForceTool, LightMeterTool, MetalDetectorTool, PedometerTool, SlopeMeterTool, SoundMeterTool } from './SensorTools';

export type ToolId =
  | 'compass'
  | 'leveler'
  | 'cameraMeasure'
  | 'lightMeter'
  | 'soundMeter'
  | 'metalDetector'
  | 'slopeMeter'
  | 'gForce'
  | 'pedometer'
  | 'altimeter'
  | 'rotationMeter'
  | 'steadiness'
  | 'barometer'
  | 'morse'
  | 'charging'
  | 'storage'
  | 'network'
  | 'gps'
  | 'bluetooth'
  | 'nfc'
  | 'usb';

const COMPONENTS: Record<ToolId, React.ComponentType<{ onClose: () => void }>> = {
  compass: CompassTool,
  leveler: LevelerTool,
  cameraMeasure: CameraMeasureTool,
  lightMeter: LightMeterTool,
  soundMeter: SoundMeterTool,
  metalDetector: MetalDetectorTool,
  slopeMeter: SlopeMeterTool,
  gForce: GForceTool,
  pedometer: PedometerTool,
  altimeter: AltimeterTool,
  rotationMeter: RotationMeterTool,
  steadiness: SteadinessMeterTool,
  barometer: BarometerTool,
  morse: MorseTool,
  charging: ChargingAnalyzerTool,
  storage: StorageAnalyzerTool,
  network: NetworkAnalyzerTool,
  gps: GpsAnalyzerTool,
  bluetooth: BluetoothAnalyzerTool,
  nfc: NfcAnalyzerTool,
  usb: UsbAnalyzerTool,
};

/** Opens one tool full-screen over the tab bar. Back button / gesture closes it. */
export function ToolRunner({ toolId, onClose }: { toolId: ToolId | null; onClose: () => void }) {
  const t = useTheme();
  const Tool = toolId ? COMPONENTS[toolId] : null;
  return (
    <Modal visible={toolId != null} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={[styles.fill, { backgroundColor: t.background }]}>{Tool ? <Tool onClose={onClose} /> : null}</View>
    </Modal>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
