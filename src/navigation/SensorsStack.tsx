import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SensorDetailScreen } from '../screens/SensorDetailScreen';
import { SensorsScreen } from '../screens/SensorsScreen';

export type SensorsStackParamList = {
  SensorList: undefined;
  SensorDetail: { sensorId: number };
};

const Stack = createNativeStackNavigator<SensorsStackParamList>();

/** Sensors tab: list -> detail. Screens draw their own headers (consistent with the other tabs). */
export function SensorsStack() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="SensorList" component={SensorsScreen} />
      <Stack.Screen name="SensorDetail" component={SensorDetailScreen} />
    </Stack.Navigator>
  );
}
