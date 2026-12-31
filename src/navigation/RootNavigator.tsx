import React, { useEffect } from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DarkTheme, DefaultTheme, NavigationContainer, Theme } from '@react-navigation/native';
import { Icon, IconName } from '../components/Icon';
import { SideMenu } from '../components/SideMenu';
import { AlfredModal } from '../screens/alfred/AlfredScreen';
import { useAlfredLink } from '../hooks/useAlfredLink';
import { syncReminders } from '../hooks/alfredRuntime';
import { navigationRef } from './navigationRef';
import { DashboardScreen } from '../screens/DashboardScreen';
import { HardwareScreen } from '../screens/HardwareScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { TestsScreen } from '../screens/TestsScreen';
import { ToolsScreen } from '../screens/ToolsScreen';
import { useWindowClass } from '../theme/responsive';
import { useTheme } from '../theme/ThemeProvider';
import { tabBarLayout } from './responsiveNavigation';
import { SensorsStack } from './SensorsStack';

export type RootTabParamList = {
  Dashboard: undefined;
  Hardware: undefined;
  Sensors: undefined;
  Tests: undefined;
  Tools: undefined;
  Settings: undefined;
};

const Tab = createBottomTabNavigator<RootTabParamList>();

const ICONS: Record<keyof RootTabParamList, IconName> = {
  Dashboard: 'dashboard',
  Hardware: 'hardware',
  Sensors: 'sensors',
  Tests: 'tests',
  Tools: 'tools',
  Settings: 'settings',
};

export function RootNavigator() {
  useAlfredLink();
  const t = useTheme();
  const w = useWindowClass();
  // Once at start-up: set any reminder Android lost (for example after a force-stop) again. Reads nothing else and asks nothing.
  useEffect(() => {
    syncReminders().catch(() => {});
  }, []);
  const base = t.isDark ? DarkTheme : DefaultTheme;
  const navTheme: Theme = {
    ...base,
    colors: {
      ...base.colors,
      background: t.background,
      card: t.surface,
      text: t.text,
      border: t.border,
      primary: t.primary,
    },
  };

  return (
    <NavigationContainer theme={navTheme} ref={navigationRef}>
      <Tab.Navigator
        screenOptions={({ route }) => ({
          headerShown: false,
          ...tabBarLayout(w.cls, w.height),
          tabBarActiveTintColor: t.primary,
          tabBarInactiveTintColor: t.textMuted,
          tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
          // Keep the six labels on one line however large the system font is.
          tabBarAllowFontScaling: false,
          tabBarIcon: ({ color, size }) => (
            <Icon name={ICONS[route.name]} color={color} size={size} />
          ),
        })}>
        <Tab.Screen name="Dashboard" component={DashboardScreen} />
        <Tab.Screen name="Hardware" component={HardwareScreen} />
        <Tab.Screen name="Sensors" component={SensorsStack} />
        <Tab.Screen name="Tests" component={TestsScreen} />
        <Tab.Screen name="Tools" component={ToolsScreen} />
        <Tab.Screen name="Settings" component={SettingsScreen} />
      </Tab.Navigator>
      <SideMenu />
      <AlfredModal />
    </NavigationContainer>
  );
}
