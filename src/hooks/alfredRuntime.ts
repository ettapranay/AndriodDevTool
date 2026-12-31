import { Linking, PermissionsAndroid } from 'react-native';
import type { AlfredDeps, ReminderOutcome } from '../core/alfred/engine';
import type { NavTarget } from '../core/alfred/intents';
import { createService, ServiceDeps } from '../core/alfred/service';
import type { AlfredService } from '../core/alfred/service';
import { DEFAULT_CATEGORIES as DEFAULT_CATEGORY_LIST, Reminder } from '../core/alfred/types';
import { formatBytes } from '../core/format';
import { stopSpeaking } from '../native/alfredVoice';
import { cancelReminder, clearFiredReminders, getFiredReminders, getReminderStatus, getScheduledIds, scheduleReminder } from '../native/alfredReminders';
import { getBatteryInfo } from '../native/batteryInfo';
import { getBluetoothStatus } from '../native/bluetoothInfo';
import { getStaticInfo } from '../native/deviceInfo';
import { getGnssStatus } from '../native/gnss';
import { getTorchState, setTorchHold } from '../native/hardwareTest';
import { getMemoryInfo } from '../native/memoryInfo';
import { getNfcStatus } from '../native/nfcInfo';
import { getStorageInfo } from '../native/storageInfo';
import { isHardwareTab } from '../screens/hardware/hardwareTabs';
import { isToolId } from '../screens/tools/toolList';
import { navigationRef } from '../navigation/navigationRef';
import { commitAlfredState, recoverAlfredState, useAlfredNotes, useAlfredReminders, useAlfredSettings, useAlfredTasks, useAlfredChat, useAlfredCommands, useAlfredUi } from '../store/alfredStores';
import { useMenuStore } from '../store/menuStore';
import { useSettingsStore } from '../store/settingsStore';

/** Connects Alfred's engine to the real phone: native readings, the saved data, notifications and navigation. */

/** A reading that fails (module missing, Android error) becomes null so Alfred can say it could not read it. */
const safe = async <T,>(fn: () => Promise<T>): Promise<T | null> => {
  try {
    return await fn();
  } catch {
    return null;
  }
};

let notifAsk: 'never' | 'denied' | 'blocked' = 'never';
/** Test hook: forget what was asked this session. */
export const resetNotificationMemory = () => {
  notifAsk = 'never';
};

/**
 * Makes sure Android can show a reminder. On Android 13+ the Notifications permission is asked here, and only here: when the user
 * saves a reminder. A refusal is remembered for the session so the dialog does not keep returning.
 */
export async function ensureNotifications(): Promise<'ok' | 'denied' | 'unknown'> {
  const st = await getReminderStatus();
  if (!st) return 'unknown';
  if (st.permissionRequired && !st.permissionGranted && notifAsk !== 'blocked' && notifAsk !== 'denied') {
    try {
      const r = await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS' as never);
      if (r !== PermissionsAndroid.RESULTS.GRANTED) notifAsk = r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'blocked' : 'denied';
    } catch {
      notifAsk = 'denied';
    }
  }
  const after = await getReminderStatus();
  return after?.notificationsEnabled && !after.channelBlocked ? 'ok' : 'denied';
}

/**
 * Sets the alarm and reports whether Android will be able to show the notification. The alarm is set even when notifications are
 * blocked, so the reminder starts working if the user allows notifications later.
 */
export async function scheduleWithPermission(r: Reminder): Promise<ReminderOutcome> {
  const access = await ensureNotifications();
  const res = await scheduleReminder(r.id, r.title, 'Reminder from Alfred', r.atMs);
  if (res.status === 'unavailable') return 'unavailable';
  if (res.status === 'past') return 'past';
  if (res.status !== 'scheduled') return 'failed';
  return access === 'denied' ? 'noPermission' : 'scheduled';
}

/** Opens a screen using the app's existing navigation. Only real, registered destinations are used. */
export function navigateTo(t: NavTarget): 'ok' | 'unavailable' {
  const ui = useAlfredUi.getState();
  if (t.type === 'alfred') {
    ui.show(t.section);
    return 'ok';
  }
  if (!navigationRef.isReady()) return 'unavailable';
  const names = (navigationRef.getRootState()?.routeNames ?? []) as string[];
  if (!names.includes(t.tab)) return 'unavailable';
  if (t.kind && t.id) {
    const known =
      t.kind === 'hardware' ? isHardwareTab(t.id) : t.kind === 'tool' ? isToolId(t.id) : t.kind === 'settings' ? t.id === 'privacy' || t.id === 'about' : t.kind === 'dashboard' ? t.id === 'health' || t.id === 'diagnosis' : false;
    if (!known) return 'unavailable';
  }
  ui.hide();
  if (t.kind && t.id) useMenuStore.getState().go(t.kind, t.id);
  navigationRef.navigate(t.tab);
  return 'ok';
}

export function buildEngineDeps(): AlfredDeps {
  return {
    now: () => Date.now(),
    settings: () => useAlfredSettings.getState().settings,
    categories: () => [...DEFAULT_CATEGORY_LIST, ...useAlfredSettings.getState().customCategories],
    formatBytes: b => formatBytes(b, 2, useSettingsStore.getState().unitSystem),
    torch: {
      state: () => safe(getTorchState),
      set: on => safe(() => setTorchHold(on)),
    },
    battery: () => safe(getBatteryInfo),
    device: () => safe(getStaticInfo),
    memory: () => safe(getMemoryInfo),
    storage: () => safe(getStorageInfo),
    bluetooth: () => safe(async () => (await getBluetoothStatus()) ?? null),
    nfc: () => safe(async () => (await getNfcStatus()) ?? null),
    gps: () => safe(async () => (await getGnssStatus()) ?? null),
    navigate: navigateTo,
    // loaded only when asked, so a question about the CPU is the only thing that touches that native module
    cpu: () =>
      safe(async () => {
        const m = await import('../native/cpuInfo');
        return { info: await m.getCpuStatic(), sample: await m.getCpuSample().catch(() => null) };
      }),
    sensors: () => safe(async () => (await (await import('../native/sensorInfo')).getSensors()).length),
    network: () => safe(async () => (await import('../native/networkInfo')).getNetworkInfo()),
    usb: () => safe(async () => (await (await import('../native/usbInfo')).getUsbStatus()) ?? null),
    openSystemSettings: async what => {
      const action: Record<string, string> = {
        bluetooth: 'android.settings.BLUETOOTH_SETTINGS',
        wifi: 'android.settings.WIFI_SETTINGS',
        location: 'android.settings.LOCATION_SOURCE_SETTINGS',
        nfc: 'android.settings.NFC_SETTINGS',
      };
      try {
        if (!action[what]) return false;
        await Linking.sendIntent(action[what]);
        return true;
      } catch {
        return false;
      }
    },
    voice: {
      muted: () => !useAlfredSettings.getState().settings.voiceResponses,
      setMuted: m => useAlfredSettings.getState().update({ voiceResponses: !m }),
      rate: () => useAlfredSettings.getState().settings.speechRate,
      setRate: r => useAlfredSettings.getState().update({ speechRate: r }),
    },
    commands: {
      aliases: () => useAlfredCommands.getState().aliases,
      addAlias: (phrase, target) => useAlfredCommands.getState().addAlias({ phrase, target }),
      removeAlias: phrase => useAlfredCommands.getState().removeAlias(phrase),
      favourites: () => useAlfredCommands.getState().favourites,
      addFavourite: t => useAlfredCommands.getState().addFavourite(t),
      removeFavourite: i => useAlfredCommands.getState().removeFavourite(i),
      history: () => useAlfredCommands.getState().history,
      record: t => useAlfredCommands.getState().record(t),
    },
    data: {
      tasks: () => useAlfredTasks.getState().items,
      notes: () => useAlfredNotes.getState().items,
      reminders: () => useAlfredReminders.getState().items,
      clearChat: () => useAlfredChat.getState().clear(),
    },
    repo: alfredService(),
    stopSpeaking,
  };
}


/** Schedules without ever showing a permission dialog (used when reconciling in the background). */
async function scheduleQuiet(r: Reminder): Promise<ReminderOutcome> {
  const res = await scheduleReminder(r.id, r.title, 'Reminder from Alfred', r.atMs);
  if (res.status === 'unavailable') return 'unavailable';
  if (res.status === 'past') return 'past';
  if (res.status !== 'scheduled') return 'failed';
  const st = await getReminderStatus();
  return st && (!st.notificationsEnabled || st.channelBlocked) ? 'noPermission' : 'scheduled';
}

export function buildServiceDeps(): ServiceDeps {
  return {
    now: () => Date.now(),
    taskNotifications: () => useAlfredSettings.getState().settings.taskNotifications,
    tasks: { get: () => useAlfredTasks.getState().items, set: t => useAlfredTasks.getState().set(t) },
    notes: { get: () => useAlfredNotes.getState().items, set: n => useAlfredNotes.getState().set(n) },
    reminders: { get: () => useAlfredReminders.getState().items, set: r => useAlfredReminders.getState().set(r) },
    schedule: scheduleWithPermission,
    scheduleQuiet,
    cancel: cancelReminder,
    commit: commitAlfredState,
    native: { ids: getScheduledIds, fired: getFiredReminders, clearFired: clearFiredReminders },
  };
}

let shared: AlfredService | null = null;
/** The one data service of the app (all operations are queued through shared lanes, so one instance or many behave the same). */
export function alfredService(): AlfredService {
  if (!shared) shared = createService(buildServiceDeps());
  return shared;
}

/**
 * Start-up: finishes an interrupted save, repairs links, then makes Android's alarms agree with the saved reminders (and marks the
 * ones that really went off). Does nothing for the alarms if the reminder module is missing.
 */
export async function syncReminders(now: number = Date.now()): Promise<{ rescheduled: number; cancelled: number; fired: number; repaired: number } | null> {
  recoverAlfredState(now);
  return createService({ ...buildServiceDeps(), now: () => now }).reconcile();
}
