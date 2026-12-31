import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec for the Kotlin module `AlfredReminders` (android/.../alfred/AlfredRemindersModule.kt): local reminder
 * notifications for Alfred's tasks. Typed shapes live in ./alfredReminders.ts.
 *
 * Reminders use AlarmManager's inexact, idle-friendly alarm, so no exact-alarm special access is requested and Android may
 * deliver a reminder a little late (and never after a force-stop until the app is opened again). Nothing is sent anywhere.
 * The module keeps its own small list of scheduled reminders so they can be set again after the phone restarts.
 * The module is looked up with get() so a build or test without it degrades to "unavailable".
 */
export interface Spec extends TurboModule {
  /** Resolves { sdk, permissionRequired, permissionGranted, notificationsEnabled, channelBlocked, scheduledCount }. */
  getStatus(): Promise<Object>;
  /** Schedules (or replaces) one reminder. Resolves { status: 'scheduled' | 'past' | 'failed', message? }. */
  schedule(id: string, title: string, body: string, atMs: number): Promise<Object>;
  /** Cancels one reminder. Safe when it does not exist. */
  cancel(id: string): Promise<Object>;
  cancelAll(): Promise<Object>;
  /** Resolves { ids: string[] } for the reminders still waiting to fire. */
  getScheduledIds(): Promise<Object>;
  /** Resolves { fired: { id, firedAt, shown }[] }: reminders whose alarm really went off (shown = Android was allowed to show it). */
  getFired(): Promise<Object>;
  /** Forgets fired reminders the app has saved. */
  clearFired(ids: string[]): Promise<Object>;
  /** Opens this app's notification settings in Android (the user changes the setting). Resolves { status: 'opened' | 'unavailable' }. */
  openNotificationSettings(): Promise<Object>;
}

export default TurboModuleRegistry.get<Spec>('AlfredReminders');
