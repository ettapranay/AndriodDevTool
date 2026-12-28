import {
  accuracyLabel,
  axisLabel,
  chartAxisCount,
  formatSensorValue,
  groupSensors,
  isStreamable,
  magnitude,
  maxRateHz,
  missingKeySensors,
  sensorTitle,
} from '../src/core/sensors';
import type { SensorDescriptor } from '../src/native/sensorInfo';

const sensor = (over: Partial<SensorDescriptor>): SensorDescriptor => ({
  id: 1,
  name: 'acc_bma510',
  vendor: 'bosch',
  version: 1,
  type: 1,
  stringType: 'android.sensor.accelerometer',
  maxRange: 78,
  resolution: 0.0024,
  powerMa: 0.18,
  minDelayUs: 5000,
  maxDelayUs: 320000,
  reportingMode: 0,
  isWakeUp: false,
  isDynamic: false,
  fifoMaxEventCount: 100,
  fifoReservedEventCount: 0,
  ...over,
});

describe('sensorTitle', () => {
  it('uses friendly names for Android sensor types', () => {
    expect(sensorTitle(sensor({ type: 1 }))).toBe('Accelerometer');
    expect(sensorTitle(sensor({ type: 9 }))).toBe('Gravity');
  });

  it('derives a title for vendor sensors from their string type', () => {
    expect(sensorTitle(sensor({ type: 65539, stringType: 'com.spreadtrum.tap', name: 'Tap' }))).toBe('Tap');
    expect(sensorTitle(sensor({ type: 65583, stringType: 'com.spreadtrum.elevator', name: 'x' }))).toBe('Elevator');
  });

  it('falls back to the sensor name when there is no string type', () => {
    expect(sensorTitle(sensor({ type: 99999999, stringType: '', name: 'Mystery' }))).toBe('Mystery');
  });
});

describe('groupSensors', () => {
  it('groups by category, sorts, and drops empty groups', () => {
    const groups = groupSensors([
      sensor({ id: 1, type: 9 }),
      sensor({ id: 2, type: 1 }),
      sensor({ id: 3, type: 8 }),
      sensor({ id: 4, type: 65539, stringType: 'com.spreadtrum.tap', name: 'Tap' }),
    ]);
    expect(groups.map(g => g.category)).toEqual(['motion', 'environment', 'other']);
    expect(groups[0].sensors.map(s => s.type)).toEqual([1, 9]); // Accelerometer before Gravity
  });
});

describe('missingKeySensors', () => {
  it('reports only the key sensors this device lacks', () => {
    const have = [1, 2, 5, 8, 9, 11].map((type, id) => sensor({ id, type }));
    expect(missingKeySensors(have)).toEqual(['Gyroscope', 'Pressure']);
  });

  it('reports nothing when everything is present', () => {
    const have = [1, 4, 8, 5, 2, 9, 11, 6].map((type, id) => sensor({ id, type }));
    expect(missingKeySensors(have)).toEqual([]);
  });
});

describe('helpers', () => {
  it('knows one-shot sensors cannot stream', () => {
    expect(isStreamable({ reportingMode: 2 })).toBe(false);
    expect(isStreamable({ reportingMode: 0 })).toBe(true);
    expect(isStreamable({ reportingMode: 3 })).toBe(true);
  });

  it('converts minimum delay to a maximum rate', () => {
    expect(maxRateHz(5000)).toBe(200);
    expect(maxRateHz(10000)).toBe(100);
    expect(maxRateHz(0)).toBeNull();
    expect(maxRateHz(-1)).toBeNull();
  });

  it('labels accuracy and axes', () => {
    expect(accuracyLabel(3)).toBe('High');
    expect(accuracyLabel(-1)).toBe('No contact');
    expect(axisLabel(1, 0)).toBe('X');
    expect(axisLabel(5, 0)).toBe('Illuminance');
    expect(axisLabel(65539, 2)).toBe('Value 3');
  });

  it('computes vector magnitude', () => {
    expect(magnitude([3, 4, 0])).toBe(5);
    expect(magnitude([0, 0, 9.81])).toBeCloseTo(9.81);
    expect(magnitude([3, 4, 12, 99], 3)).toBe(13);
  });

  it('chooses how many chart lines to draw', () => {
    expect(chartAxisCount(1, 3)).toBe(3);
    expect(chartAxisCount(5, 1)).toBe(1);
    expect(chartAxisCount(14, 6)).toBe(3);
  });

  it('formats values using the sensor resolution', () => {
    expect(formatSensorValue(9.8123456, 0.0024)).toBe('9.812'); // resolution 0.0024 -> 3 decimals
    expect(formatSensorValue(9.8123456, 0.00001)).toBe('9.8123'); // capped at 4 decimals
    expect(formatSensorValue(5, 1)).toBe('5.00');
    expect(formatSensorValue(1234.5, 1)).toBe('1235');
    expect(formatSensorValue(NaN, 1)).toBe('-');
  });
});
