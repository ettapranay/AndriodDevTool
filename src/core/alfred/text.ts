/**
 * Turns what the user typed or said into tokens Alfred can match, and forgives small speech-recognition slips.
 * `tokens` keeps the user's own words (used for task and note text). `snapped` has the same length, with near-misses of known
 * command words corrected ("flashlite" -> "flashlight"), and is what the intent patterns read.
 */

const NUMBER_WORDS: Record<string, string> = {
  one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12',
};

/** Words Alfred knows how to match. Only distinctive ones: a near-miss of one of these is corrected, nothing else is. */
const VOCAB = [
  'flashlight', 'battery', 'bluetooth', 'tomorrow', 'afternoon', 'evening', 'morning', 'dashboard', 'hardware', 'sensors', 'storage',
  'memory', 'privacy', 'settings', 'analyzer', 'diagnosis', 'reminder', 'reminders', 'temperature', 'notifications',
  'conversation', 'favourite', 'tonight', 'priority', 'category',
];
const VOCAB_SET = new Set(VOCAB);
/** Common slips that are more than two letters away from the right word. */
const ALIASES: Record<string, string> = { flashlite: 'flashlight', flashlit: 'flashlight', flashligt: 'flashlight', torchlight: 'torch', tomorow: 'tomorrow', tommorow: 'tomorrow' };

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Lower-case words with punctuation removed. Keeps "8:30"; splits "8pm" into "8 pm". */
export function normalize(input: string, keepCase = false): string {
  let s = keepCase ? input : input.toLowerCase();
  s = s.replace(/[\u2018\u2019']/gi, ''); // don't -> dont
  s = s.replace(/\b([ap])\.\s?m\.?/gi, '$1m');
  s = s.replace(/\bflash\s+light\b/gi, 'flashlight').replace(/\btorch\s*light\b/gi, 'torch').replace(/\bblue\s+tooth\b/gi, 'bluetooth');
  s = s.replace(/\bto[\s-]do\b/gi, 'todo');
  s = s.replace(/\b(tomorrow|today)s\b/gi, '$1');
  s = s.replace(/(\d)(am|pm)\b/gi, '$1 $2');
  s = s.replace(/(\d)(st|nd|rd|th)\b/gi, '$1');
  s = s.replace(/\bo\s?clock\b/gi, '');
  s = s.replace(/(\d):(\d)/g, '$1\uE000$2'); // protect the colon of a clock time
  s = s.replace(/[^a-z0-9\uE000\s]/gi, ' ').replace(/\uE000/g, ':');
  s = s.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b(?=\s+(?:am|pm)\b)/gi, (_, w: string) => NUMBER_WORDS[w.toLowerCase()]);
  s = s.replace(/\bat\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi, (_, w: string) => `at ${NUMBER_WORDS[w.toLowerCase()]}`);
  return s.replace(/\s+/gi, ' ').trim();
}

const POLITE_PREFIXES: RegExp[] = [
  /^(?:hey|hi|hello|ok|okay)\s+alfred\s+(?=\S)/i,
  /^alfred\s+(?!settings\b)(?=\S)/i,
  /^(?:can|could|would|will)\s+you\s+(?:please\s+)?/i,
  /^(?:i\s+would\s+like|i\s+d\s+like|i\s+want|i\s+wanna)\s+(?:you\s+)?to\s+(?=\S)/i,
];

/** Drops the name "Alfred", "please", and polite lead-ins ("can you ...") so the command itself is what is matched. */
export function cleanTokens(norm: string): string[] {
  let s = norm;
  for (const r of POLITE_PREFIXES) s = s.replace(r, '');
  // The name is dropped at the start (above) and at the end ("hello alfred"); in the middle it is part of "alfred settings".
  s = s.replace(/\s+alfred$/i, '').replace(/^alfred$/i, '').replace(/\bplease\b/gi, ' ').replace(/\s+/g, ' ').trim();
  return s ? s.split(' ') : [];
}

/** Corrects a token that is one letter (two for long words) away from a known command word. Known words are left alone. */
export function snapToken(tok: string): string {
  if (tok in ALIASES) return ALIASES[tok];
  if (tok.length < 5 || VOCAB_SET.has(tok) || /\d/.test(tok)) return tok;
  const limit = tok.length >= 8 ? 2 : 1;
  let best = tok;
  let bestD = limit + 1;
  for (const v of VOCAB) {
    if (Math.abs(v.length - tok.length) > limit) continue;
    const d = levenshtein(tok, v);
    if (d < bestD) { best = v; bestD = d; }
  }
  return bestD <= limit ? best : tok;
}

export type Parsed = {
  raw: string;
  /** The user's words, cleaned and lower-case. */
  tokens: string[];
  /** The same words with the capitals the user used. Task titles and notes are written from these. */
  display: string[];
  /** Same length as tokens, with near-misses of command words corrected. Intent patterns read this. */
  snapped: string[];
  text: string;
};

export function parseText(raw: string): Parsed {
  const tokens = cleanTokens(normalize(raw));
  const shown = cleanTokens(normalize(raw, true));
  const snapped = tokens.map(snapToken);
  return { raw, tokens, display: shown.length === tokens.length ? shown : tokens, snapped, text: snapped.join(' ') };
}

export const countTokens = (s: string | undefined): number => (s ? s.split(' ').filter(Boolean).length : 0);

/** Words typed or said for "yes" and "no". */
export const isYes = (t: string) => /^(?:yes|yeah|yep|yup|sure|ok|okay|confirm|confirmed|do it|go ahead|please do|correct|affirmative)$/.test(t.trim());
export const isNo = (t: string) => /^(?:no|nope|nah|cancel|stop|dont|do not|never mind|nevermind|negative|abort)$/.test(t.trim());

const STOP = new Set(['my', 'the', 'a', 'an', 'task', 'tasks', 'note', 'notes', 'reminder', 'reminders', 'to', 'of', 'for', 'about', 'on', 'in', 'todo', 'list']);

/** Meaningful words of a phrase, for matching a task or note by what the user called it. */
export const keywords = (phrase: string): string[] => normalize(phrase).split(' ').filter(w => w && !STOP.has(w));

/** A rough stem so "groceries" and "grocery", "tasks" and "task", "walking" and "walk" match. */
export function stem(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('es') && /(?:ss|sh|ch|x|z)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** 0..1: how well `query` words appear in `title`. Forgives one-letter slips in longer words. */
export function matchScore(query: string[], title: string): number {
  if (!query.length) return 0;
  const tt = normalize(title).split(' ').filter(Boolean);
  let hits = 0;
  for (const q of query) {
    const ok = tt.some(t => t === q || stem(t) === stem(q) || (q.length >= 5 && t.length >= 5 && levenshtein(q, t) <= 1) || (q.length >= 4 && (t.startsWith(q) || q.startsWith(t)) && Math.min(q.length, t.length) >= 4));
    if (ok) hits++;
  }
  return hits / query.length;
}

const ORDINAL_WORDS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, last: -1 };

/** "first", "second", "last" or "number 3" -> 1-based position (-1 = last); null if the phrase has none. */
export function ordinalOf(phrase: string): number | null {
  const w = normalize(phrase).split(' ');
  for (let i = 0; i < w.length; i++) {
    if (w[i] in ORDINAL_WORDS) return ORDINAL_WORDS[w[i]];
    if ((w[i] === 'number' || w[i] === 'no') && /^\d{1,3}$/.test(w[i + 1] ?? '')) return Number(w[i + 1]);
  }
  return null;
}
