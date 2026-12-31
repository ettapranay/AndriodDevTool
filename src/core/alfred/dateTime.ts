/**
 * Date and time helpers and a small natural-language "when" reader for Alfred. Pure: the current time is always passed in.
 * Dates are local calendar days ("YYYY-MM-DD"), times are local 24-hour ("HH:mm").
 */

const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n));

export const dateKey = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

export const isValidDateKey = (s: unknown): s is string => {
  if (typeof s !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]);
};

export const isValidTime = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

const parseKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const addDays = (key: string, n: number): string => {
  const d = parseKey(key);
  d.setDate(d.getDate() + n);
  return dateKey(d.getTime());
};

/** Milliseconds for a date and optional time. With no time the end of that day is used (for "overdue" checks). */
export const toMs = (date: string, time: string | null): number => {
  const d = parseKey(date);
  if (time && isValidTime(time)) {
    const [h, m] = time.split(':').map(Number);
    d.setHours(h, m, 0, 0);
  } else {
    d.setHours(23, 59, 59, 999);
  }
  return d.getTime();
};

export const timeOf = (ms: number): string => {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "8:00 PM" */
export const formatTime = (time: string): string => {
  if (!isValidTime(time)) return time;
  const [h, m] = time.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad2(m)} ${suffix}`;
};

/** "today", "tomorrow", "yesterday" or "Mon 5 Jan". */
export const describeDate = (date: string, nowMs: number): string => {
  const today = dateKey(nowMs);
  if (date === today) return 'today';
  if (date === addDays(today, 1)) return 'tomorrow';
  if (date === addDays(today, -1)) return 'yesterday';
  const d = parseKey(date);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;
};

export const describeWhen = (date: string | null, time: string | null, nowMs: number): string => {
  if (date && time) return `${describeDate(date, nowMs)} at ${formatTime(time)}`;
  if (date) return describeDate(date, nowMs);
  if (time) return `at ${formatTime(time)}`;
  return 'no date or time';
};

/** Time written by a person: "8 pm", "8:30", "20:00", "noon". Returns "HH:mm", or null when it cannot be read. */
export function parseTimeText(text: string): string | null {
  const t = text.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
  if (t === 'noon') return '12:00';
  if (t === 'midnight') return '00:00';
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    if (m[3] === 'pm' && h !== 12) h += 12;
    if (m[3] === 'am' && h === 12) h = 0;
  } else if (h > 23) return null;
  return `${pad2(h)}:${pad2(min)}`;
}

// ---- natural-language "when" ------------------------------------------------------------------------------

const WEEKDAYS: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  tues: 2, thurs: 4,
};
const MONTHS: Record<string, number> = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
  jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
};
const FILLERS = new Set(['at', 'on', 'by', 'in', 'the', 'this', 'next', 'for', 'around', 'until', 'till', 'from']);
const PERIOD_TIME: Record<string, string> = { morning: '09:00', afternoon: '15:00', evening: '18:00', night: '21:00' };

export type When = {
  /** "YYYY-MM-DD" or null when the words did not give a day. */
  date: string | null;
  /** "HH:mm" or null. */
  time: string | null;
  /** The hour (1-12) when the user said a bare hour such as "at 8" with no AM/PM or time of day: ask before guessing. */
  needsMeridiem: { hour: number; minute: number } | null;
  /** Which tokens belonged to the date/time words (same length as the input tokens). */
  consumed: boolean[];
  /** Interpretations Alfred should say out loud, for example that "tomorrow morning" was read as 9:00 AM. */
  assumptions: string[];
  /** The user named a day (as opposed to a day Alfred chose because only a time was given). */
  dateExplicit: boolean;
  found: boolean;
};

const isNum = (s: string | undefined) => s != null && /^\d{1,2}$/.test(s);
const WORD_NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, sixty: 60 };

/**
 * Finds date and time words in a token list ("tomorrow", "friday", "5 january", "at 8 pm", "20:00", "in 30 minutes", "tonight",
 * "tomorrow morning"). It never invents a day or time the user did not say; where a word needs interpreting (a time of day, or a
 * time with no day) the interpretation is returned in `assumptions` so Alfred can state it.
 */
export function extractWhen(tokens: string[], nowMs: number): When {
  const consumed = tokens.map(() => false);
  const assumptions: string[] = [];
  const today = dateKey(nowMs);
  let date: string | null = null;
  let time: string | null = null;
  let period: string | null = null;
  let relativeAbs: number | null = null;
  let bare: { hour: number; minute: number } | null = null;

  const mark = (from: number, to: number) => {
    for (let k = from; k < to; k++) consumed[k] = true;
    // absorb a filler word directly in front ("at", "on", "by", "the", "this", "next" ...)
    let b = from - 1;
    while (b >= 0 && !consumed[b] && FILLERS.has(tokens[b])) {
      consumed[b] = true;
      b--;
    }
  };

  let i = 0;
  while (i < tokens.length) {
    const w = tokens[i];
    const n1 = tokens[i + 1];
    const n2 = tokens[i + 2];
    if (consumed[i]) { i++; continue; }

    if (w === 'day' && n1 === 'after' && n2 === 'tomorrow') { date = addDays(today, 2); mark(i, i + 3); i += 3; continue; }
    if (w === 'tomorrow') { date = addDays(today, 1); mark(i, i + 1); i++; continue; }
    if (w === 'today') { date = today; mark(i, i + 1); i++; continue; }
    if (w === 'tonight') { date = today; period = 'night'; mark(i, i + 1); i++; continue; }
    if (w === 'noon' || w === 'midnight') { time = w === 'noon' ? '12:00' : '00:00'; mark(i, i + 1); i++; continue; }

    if (w in WEEKDAYS) {
      const target = WEEKDAYS[w];
      const cur = new Date(nowMs).getDay();
      let diff = (target - cur + 7) % 7;
      if (diff === 0) diff = 7;
      date = addDays(today, diff);
      mark(i, i + 1); i++; continue;
    }

    // month + day ("january 5") or day + month ("5 january" / "5 of january")
    if (w in MONTHS && isNum(n1) && Number(n1) >= 1 && Number(n1) <= 31) {
      date = monthDay(MONTHS[w], Number(n1), nowMs); mark(i, i + 2); i += 2; continue;
    }
    if (isNum(w) && Number(w) >= 1 && Number(w) <= 31) {
      const off = n1 === 'of' ? 2 : 1;
      const mon = tokens[i + off];
      if (mon && mon in MONTHS) {
        date = monthDay(MONTHS[mon], Number(w), nowMs); mark(i, i + off + 1); i += off + 1; continue;
      }
    }

    // relative: "in 30 minutes", "in an hour", "in half an hour", "in 2 days"
    if (w === 'in') {
      let amount: number | null = null;
      let unitAt = i + 2;
      if (n1 === 'half' && n2 === 'an' && /^hours?$/.test(tokens[i + 3] ?? '')) { amount = 0.5; unitAt = i + 3; }
      else if (isNum(n1)) amount = Number(n1);
      else if (n1 && n1 in WORD_NUM) amount = WORD_NUM[n1];
      const unit = tokens[unitAt];
      if (amount != null && unit) {
        const u = /^(minutes?|mins?)$/.test(unit) ? 'min' : /^(hours?|hrs?)$/.test(unit) ? 'hour' : /^days?$/.test(unit) ? 'day' : /^weeks?$/.test(unit) ? 'week' : null;
        if (u) {
          if (u === 'min') relativeAbs = nowMs + amount * 60000;
          else if (u === 'hour') relativeAbs = nowMs + amount * 3600000;
          else date = addDays(today, amount * (u === 'week' ? 7 : 1));
          mark(i, unitAt + 1); i = unitAt + 1; continue;
        }
      }
    }

    // clock time
    if (/^\d{1,2}(:\d{2})?$/.test(w)) {
      const suffix = n1 === 'am' || n1 === 'pm' ? n1 : null;
      const hasColon = w.includes(':');
      const prev = tokens[i - 1];
      const hint = prev === 'at' || prev === 'by' || prev === 'around' || prev === 'before' || prev === 'until';
      if (suffix || hasColon || hint) {
        const [hs, ms] = w.split(':');
        const h = Number(hs);
        const min = ms ? Number(ms) : 0;
        if (min <= 59) {
          if (suffix) {
            if (h >= 1 && h <= 12) {
              time = `${pad2(suffix === 'pm' ? (h % 12) + 12 : h % 12)}:${pad2(min)}`;
              mark(i, i + 2); i += 2; continue;
            }
          } else if (h === 0 || h > 12) {
            if (h <= 23) { time = `${pad2(h)}:${pad2(min)}`; mark(i, i + 1); i++; continue; }
          } else {
            bare = { hour: h, minute: min }; mark(i, i + 1); i++; continue;
          }
        }
      }
    }

    if (w in PERIOD_TIME) { period = w; mark(i, i + 1); i++; continue; }
    i++;
  }

  // a bare hour is settled by a time of day, otherwise the caller must ask
  let needsMeridiem: When['needsMeridiem'] = null;
  if (bare && time == null) {
    if (period) {
      const pm = period !== 'morning';
      const h24 = pm ? (bare.hour % 12) + 12 : bare.hour % 12;
      time = `${pad2(h24)}:${pad2(bare.minute)}`;
    } else needsMeridiem = bare;
  }

  const dateExplicit = date != null || relativeAbs != null;
  if (relativeAbs != null) {
    date = dateKey(relativeAbs);
    time = timeOf(relativeAbs);
  } else if (time == null && period && !needsMeridiem) {
    time = PERIOD_TIME[period];
    assumptions.push(`I read "${period === 'night' ? (date === today ? 'tonight' : 'night') : period}" as ${formatTime(time)}.`);
  }

  if (time && !date && !needsMeridiem) {
    date = toMs(today, time) > nowMs ? today : addDays(today, 1);
    assumptions.push(date === today ? 'No day was given, so I used today.' : `${formatTime(time)} has already passed today, so I used tomorrow.`);
  }

  const found = consumed.some(Boolean);
  return { date, time, needsMeridiem, consumed, assumptions, dateExplicit, found };
}

/** Next occurrence of a month and day; null for a day that does not exist (31 February). */
function monthDay(month: number, day: number, nowMs: number): string | null {
  const now = new Date(nowMs);
  let d = new Date(now.getFullYear(), month, day);
  if (d.getMonth() !== month) return null;
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (d < todayStart) d = new Date(now.getFullYear() + 1, month, day);
  return dateKey(d.getTime());
}
