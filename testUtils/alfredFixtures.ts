import { AlfredDeps, createAlfred, ReminderOutcome } from '../src/core/alfred/engine';
import { DEFAULT_ALFRED_SETTINGS, DEFAULT_CATEGORIES, Note, Reminder, Task } from '../src/core/alfred/types';
import type { AlfredSettings } from '../src/core/alfred/types';
import { createLanes, createService } from '../src/core/alfred/service';

/** Wednesday 30 December 2026, 10:00 local time. */
export const NOW = new Date(2026, 11, 30, 10, 0, 0).getTime();

export type Harness = ReturnType<typeof makeHarness>;

/** A fake phone and an in-memory store, so the real engine can be driven end to end. Nothing here is a real reading of any device. */
export function makeHarness(over: Partial<AlfredDeps> = {}, settings: Partial<AlfredSettings> = {}) {
  const h = {
    clock: NOW,
    tasks: [] as Task[],
    notes: [] as Note[],
    reminders: [] as Reminder[],
    scheduled: [] as Reminder[],
    cancelled: [] as string[],
    navigated: [] as string[],
    stopped: 0,
    chatCleared: 0,
    torchOn: false,
    torchCalls: [] as boolean[],
    outcome: 'scheduled' as ReminderOutcome,
    settings: { ...DEFAULT_ALFRED_SETTINGS, ...settings } as AlfredSettings,
  };
  // The real repository over in-memory lists, so the engine's saves go through the same validation and reminder bookkeeping as the app.
  const repo = createService({
    now: () => h.clock,
    taskNotifications: () => h.settings.taskNotifications,
    tasks: { get: () => h.tasks, set: t => { h.tasks = t; } },
    notes: { get: () => h.notes, set: n => { h.notes = n; } },
    reminders: { get: () => h.reminders, set: r => { h.reminders = r; } },
    schedule: async r => {
      if (h.outcome === 'scheduled') h.scheduled.push(r);
      return h.outcome;
    },
    cancel: async id => { h.cancelled.push(id); },
    lanes: createLanes(),
  });
  const deps: AlfredDeps = {
    now: () => h.clock,
    settings: () => h.settings,
    categories: () => DEFAULT_CATEGORIES,
    formatBytes: b => `${(b / 1e9).toFixed(1)} GB`,
    torch: {
      state: async () => ({ supported: true, state: h.torchOn ? 'on' : 'off' }),
      set: async on => {
        h.torchCalls.push(on);
        h.torchOn = on;
        return { ok: true, systemConfirmed: true };
      },
    },
    battery: async () => ({ percent: 76, status: 'discharging', temperatureC: 31.4, chargingSources: [] } as never),
    device: async () => ({ manufacturer: 'Acme', model: 'Phone 1', androidVersion: '15', apiLevel: 35 } as never),
    memory: async () => ({ totalRamBytes: 4e9, availableRamBytes: 1.5e9 } as never),
    storage: async () => ({ statsManager: { totalBytes: 64e9, availableBytes: 20e9 }, data: null } as never),
    bluetooth: async () => ({ adapterPresent: true, state: 'on' } as never),
    nfc: async () => ({ featureNfc: false, adapterPresent: false, enabled: null } as never),
    gps: async () => ({ gpsHardware: true, gpsProviderPresent: true, locationEnabled: true, gpsProviderEnabled: true } as never),
    navigate: t => {
      h.navigated.push(t.label);
      return 'ok';
    },
    data: {
      tasks: () => h.tasks,
      notes: () => h.notes,
      reminders: () => h.reminders,
      clearChat: () => { h.chatCleared++; },
    },
    repo,
    stopSpeaking: () => { h.stopped++; },
    ...over,
  };
  const alfred = createAlfred(deps);
  const say = async (text: string) => (await alfred.handle(text)).text;
  return { ...h, h, deps, alfred, say, get state() { return h; } };
}
