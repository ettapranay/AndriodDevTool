import React from 'react';
import { Modal, View } from 'react-native';
import type { TestId } from '../../core/hwtests';
import { useTheme } from '../../theme/ThemeProvider';
import { AccelerometerTest, GyroscopeTest, MicrophoneTest, ProximityTest } from './InputTests';
import { BarometerTest, ChargingTest, CompassTest, LightSensorTest, MultiTouchTest, StepCounterTest } from './MoreTests';
import { EarpieceTest, FlashlightTest, SpeakerTest, VibrationTest } from './OutputTests';
import { ColourTest, DeadPixelTest, TouchTest } from './ScreenTests';

const COMPONENTS: Record<TestId, React.ComponentType<{ onClose: () => void }>> = {
  touch: TouchTest,
  colour: ColourTest,
  deadPixel: DeadPixelTest,
  speaker: SpeakerTest,
  earpiece: EarpieceTest,
  vibration: VibrationTest,
  flashlight: FlashlightTest,
  proximity: ProximityTest,
  accelerometer: AccelerometerTest,
  gyroscope: GyroscopeTest,
  microphone: MicrophoneTest,
  multiTouch: MultiTouchTest,
  lightSensor: LightSensorTest,
  compass: CompassTest,
  barometer: BarometerTest,
  stepCounter: StepCounterTest,
  charging: ChargingTest,
};

/** Opens one test full-screen (over the tab bar). Back button / gesture closes it. */
export function TestRunner({ testId, onClose }: { testId: TestId | null; onClose: () => void }) {
  const t = useTheme();
  const Test = testId ? COMPONENTS[testId] : null;
  return (
    <Modal
      visible={testId != null}
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: t.background }}>{Test ? <Test onClose={onClose} /> : null}</View>
    </Modal>
  );
}
