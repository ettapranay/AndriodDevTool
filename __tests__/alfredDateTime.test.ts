import { addDays, dateKey, describeWhen, extractWhen, formatTime, isValidDateKey, isValidTime, parseTimeText, toMs } from '../src/core/alfred/dateTime';
import { normalize } from '../src/core/alfred/text';
import { NOW } from '../testUtils/alfredFixtures';

const w = (s: string, now = NOW) => extractWhen(normalize(s).split(' '), now);

describe('Alfred date and time helpers', () => {
  it('formats and validates', () => {
    expect(dateKey(NOW)).toBe('2026-12-30');
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(isValidDateKey('2026-02-30')).toBe(false);
    expect(isValidDateKey('2026-12-30')).toBe(true);
    expect(isValidTime('24:00')).toBe(false);
    expect(isValidTime('08:05')).toBe(true);
    expect(formatTime('20:00')).toBe('8:00 PM');
    expect(formatTime('00:15')).toBe('12:15 AM');
    expect(formatTime('12:00')).toBe('12:00 PM');
    expect(toMs('2026-12-30', '08:30')).toBe(new Date(2026, 11, 30, 8, 30).getTime());
    expect(describeWhen('2026-12-31', '09:00', NOW)).toBe('tomorrow at 9:00 AM');
    expect(describeWhen(null, null, NOW)).toBe('no date or time');
  });
  it('reads typed times', () => {
    expect(parseTimeText('8 pm')).toBe('20:00');
    expect(parseTimeText('8:30 am')).toBe('08:30');
    expect(parseTimeText('12 am')).toBe('00:00');
    expect(parseTimeText('12 pm')).toBe('12:00');
    expect(parseTimeText('20:15')).toBe('20:15');
    expect(parseTimeText('noon')).toBe('12:00');
    expect(parseTimeText('25:00')).toBeNull();
    expect(parseTimeText('13 pm')).toBeNull();
    expect(parseTimeText('later')).toBeNull();
  });
});

describe('extractWhen', () => {
  it('reads tomorrow with a clock time', () => {
    const r = w('drink water tomorrow at 9 am');
    expect(r.date).toBe('2026-12-31');
    expect(r.time).toBe('09:00');
    expect(r.consumed.filter(Boolean).length).toBe(4); // tomorrow at 9 am
  });
  it('treats 8 PM as today when it is still ahead, tomorrow once it has passed, and says so', () => {
    const a = w('at 8 pm');
    expect(a.date).toBe('2026-12-30');
    expect(a.time).toBe('20:00');
    expect(a.assumptions.join(' ')).toMatch(/used today/);
    const late = new Date(2026, 11, 30, 21, 0).getTime();
    const b = w('at 8 pm', late);
    expect(b.date).toBe('2026-12-31');
    expect(b.assumptions.join(' ')).toMatch(/already passed/);
  });
  it('asks instead of guessing AM or PM for a bare hour', () => {
    const r = w('at 8');
    expect(r.needsMeridiem).toEqual({ hour: 8, minute: 0 });
    expect(r.time).toBeNull();
  });
  it('uses the time of day to settle a bare hour', () => {
    expect(w('tomorrow at 8 evening').time).toBe('20:00');
    expect(w('tomorrow at 8 morning').time).toBe('08:00');
  });
  it('states the assumption for a time of day with no clock time', () => {
    const r = w('tomorrow morning');
    expect(r.date).toBe('2026-12-31');
    expect(r.time).toBe('09:00');
    expect(r.assumptions[0]).toMatch(/9:00 AM/);
  });
  it('reads 24-hour times, noon and midnight', () => {
    expect(w('at 20:30').time).toBe('20:30');
    expect(w('at noon').time).toBe('12:00');
    expect(w('tomorrow at midnight').time).toBe('00:00');
  });
  it('reads relative times', () => {
    const r = w('in 30 minutes');
    expect(r.time).toBe('10:30');
    expect(r.date).toBe('2026-12-30');
    expect(w('in an hour').time).toBe('11:00');
    expect(w('in half an hour').time).toBe('10:30');
    expect(w('in 2 days').date).toBe('2027-01-01');
    expect(w('in 2 days').time).toBeNull();
  });
  it('reads weekdays and month days', () => {
    expect(w('on friday').date).toBe('2027-01-01'); // today is Wednesday
    expect(w('on wednesday').date).toBe('2027-01-06'); // never "today" for a weekday name
    expect(w('on 5 january').date).toBe('2027-01-05');
    expect(w('january 5').date).toBe('2027-01-05');
    expect(w('on 30 december').date).toBe('2026-12-30');
    expect(w('on 31 february').date).toBeNull();
    expect(w('day after tomorrow').date).toBe('2027-01-01');
  });
  it('does not take ordinary numbers for times', () => {
    const r = w('buy 2 apples');
    expect(r.found).toBe(false);
    expect(r.time).toBeNull();
  });
  it('never invents a date or time when none was said', () => {
    const r = w('drink water');
    expect(r).toMatchObject({ date: null, time: null, found: false, needsMeridiem: null });
  });
  it('tonight means today and an evening time that it states', () => {
    const r = w('tonight');
    expect(r.date).toBe('2026-12-30');
    expect(r.time).toBe('21:00');
    expect(r.assumptions.length).toBe(1);
  });
});
