import NativeAlfredReminders from './NativeAlfredReminders';

export type ReminderStatus = {
  sdk: number;
  /** Android 13+ asks for the Notifications permission at runtime. */
  permissionRequired: boolean;
  permissionGranted: boolean;
  /** Notifications are allowed for this app overall (permission and the app's notification switch). */
  notificationsEnabled: boolean;
  /** The Alfred reminders channel was switched off in Android settings. */
  channelBlocked: boolean;
  scheduledCount: number;
};

export type ScheduleResult = { status: 'scheduled' | 'past' | 'failed' | 'unavailable'; message?: string };

export const getReminderStatus = async (): Promise<ReminderStatus | null> => {
  try {
    return NativeAlfredReminders ? ((await NativeAlfredReminders.getStatus()) as ReminderStatus) : null;
  } catch {
    return null;
  }
};

export const scheduleReminder = async (id: string, title: string, body: string, atMs: number): Promise<ScheduleResult> => {
  try {
    if (!NativeAlfredReminders) return { status: 'unavailable', message: 'This build has no reminder module.' };
    return (await NativeAlfredReminders.schedule(id, title, body, atMs)) as ScheduleResult;
  } catch (e) {
    return { status: 'failed', message: e instanceof Error ? e.message : undefined };
  }
};

export const cancelReminder = async (id: string): Promise<void> => {
  try {
    await NativeAlfredReminders?.cancel(id);
  } catch {}
};

export const cancelAllReminders = async (): Promise<void> => {
  try {
    await NativeAlfredReminders?.cancelAll();
  } catch {}
};

export const getScheduledIds = async (): Promise<string[] | null> => {
  try {
    if (!NativeAlfredReminders) return null;
    const r = (await NativeAlfredReminders.getScheduledIds()) as { ids?: string[] };
    return Array.isArray(r.ids) ? r.ids : [];
  } catch {
    return null;
  }
};

export const openNotificationSettings = async (): Promise<'opened' | 'unavailable'> => {
  try {
    if (!NativeAlfredReminders) return 'unavailable';
    const r = (await NativeAlfredReminders.openNotificationSettings()) as { status?: string };
    return r.status === 'opened' ? 'opened' : 'unavailable';
  } catch {
    return 'unavailable';
  }
};

export type FiredReminder = { id: string; firedAt: number; shown: boolean };

/** Reminders whose alarm really went off since they were last cleared. Null when the module is missing. */
export const getFiredReminders = async (): Promise<FiredReminder[] | null> => {
  try {
    if (!NativeAlfredReminders) return null;
    const r = (await NativeAlfredReminders.getFired()) as { fired?: FiredReminder[] };
    return Array.isArray(r.fired) ? r.fired.filter(f => f && typeof f.id === 'string' && Number.isFinite(f.firedAt)) : [];
  } catch {
    return null;
  }
};

export const clearFiredReminders = async (ids: string[]): Promise<void> => {
  try {
    if (ids.length) await NativeAlfredReminders?.clearFired(ids);
  } catch {}
};
