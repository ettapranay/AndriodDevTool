/**
 * Result of reading one hardware/system value: either a real reading or an explained absence.
 * Used everywhere so "N/A" always has a reason and we never fabricate data.
 */
export type UnavailableReason =
  | 'restrictedByAndroid'
  | 'notSupportedByHardware'
  | 'blockedByManufacturer'
  | 'permissionRequired'
  | 'requiresNewerAndroid'
  | 'needsMoreData'
  | 'notReported';

export const unavailableMessage: Record<UnavailableReason, string> = {
  restrictedByAndroid: 'Android does not allow apps to read this value on this version.',
  notSupportedByHardware: "This device's hardware does not provide this value.",
  blockedByManufacturer: 'The device manufacturer does not expose this value.',
  permissionRequired: 'A permission is required to read this value.',
  requiresNewerAndroid: 'This value needs a newer Android version.',
  needsMoreData: 'Not enough data yet (for example, the battery level is too low for a reliable estimate).',
  notReported: 'The device did not report a usable value.',
};

export type Readable<T> =
  | { available: true; value: T }
  | { available: false; reason: UnavailableReason };

export const available = <T,>(value: T): Readable<T> => ({ available: true, value });

export const unavailable = <T = never>(reason: UnavailableReason): Readable<T> => ({
  available: false,
  reason,
});

/** Wraps a nullable reading: null/undefined becomes unavailable(reason). */
export const fromNullable = <T,>(
  value: T | null | undefined,
  reasonIfNull: UnavailableReason = 'notReported',
): Readable<T> => (value == null ? unavailable<T>(reasonIfNull) : available(value));

export const valueOrNull = <T,>(r: Readable<T>): T | null => (r.available ? r.value : null);

export const mapReadable = <T, R>(r: Readable<T>, fn: (v: T) => R): Readable<R> =>
  r.available ? available(fn(r.value)) : unavailable<R>(r.reason);
