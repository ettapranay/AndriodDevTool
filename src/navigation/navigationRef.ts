import { createNavigationContainerRef } from '@react-navigation/native';
import type { RootTabParamList } from './RootNavigator';

/** Lets the side menu switch bottom tabs from outside any screen. */
export const navigationRef = createNavigationContainerRef<RootTabParamList>();

export function currentTab(): keyof RootTabParamList | null {
  if (!navigationRef.isReady()) return null;
  return (navigationRef.getCurrentRoute()?.name as keyof RootTabParamList | undefined) ?? null;
}
