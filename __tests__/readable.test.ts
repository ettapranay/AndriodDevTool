import {
  available,
  fromNullable,
  mapReadable,
  unavailable,
  valueOrNull,
} from '../src/core/readable';

describe('Readable', () => {
  it('wraps a non-null value as available', () => {
    expect(valueOrNull(fromNullable(42))).toBe(42);
  });

  it('turns null into unavailable with the given reason', () => {
    const r = fromNullable<number>(null, 'restrictedByAndroid');
    expect(r).toEqual({ available: false, reason: 'restrictedByAndroid' });
    expect(valueOrNull(r)).toBeNull();
  });

  it('maps available values and passes unavailable through', () => {
    expect(valueOrNull(mapReadable(available(5), v => v * 2))).toBe(10);
    const un = mapReadable(unavailable<number>('notReported'), v => v * 2);
    expect(un.available).toBe(false);
  });
});
