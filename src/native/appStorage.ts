import NativeAppStorage from './NativeAppStorage';

export type AppInfo = {
  versionName: string;
  versionCode: number;
  packageName: string;
  targetSdk: number;
  minSdk: number;
  debuggable: boolean;
};

/** Storage adapter for zustand's persist middleware. Never throws: a storage failure must not crash the app. */
export const appStorage = {
  getItem: (key: string): string | null => {
    try {
      return NativeAppStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key: string, value: string): void => {
    try {
      NativeAppStorage.setItem(key, value);
    } catch {}
  },
  removeItem: (key: string): void => {
    try {
      NativeAppStorage.removeItem(key);
    } catch {}
  },
};

export const getAppInfo = (): AppInfo | null => {
  try {
    return NativeAppStorage.getAppInfo() as AppInfo;
  } catch {
    return null;
  }
};
