/**
 * International Morse code (ITU-R M.1677-1 characters plus the common punctuation extensions).
 * ONE table drives everything: text -> Morse, Morse -> text, the reference list, the learn mode and
 * playback timing. Nothing else in the app writes a Morse pattern by hand.
 */

/** [character, pattern]. Order here is the order the reference list shows. */
export const MORSE_TABLE: ReadonlyArray<readonly [string, string]> = [
  ['A', '.-'], ['B', '-...'], ['C', '-.-.'], ['D', '-..'], ['E', '.'], ['F', '..-.'],
  ['G', '--.'], ['H', '....'], ['I', '..'], ['J', '.---'], ['K', '-.-'], ['L', '.-..'],
  ['M', '--'], ['N', '-.'], ['O', '---'], ['P', '.--.'], ['Q', '--.-'], ['R', '.-.'],
  ['S', '...'], ['T', '-'], ['U', '..-'], ['V', '...-'], ['W', '.--'], ['X', '-..-'],
  ['Y', '-.--'], ['Z', '--..'],
  ['1', '.----'], ['2', '..---'], ['3', '...--'], ['4', '....-'], ['5', '.....'],
  ['6', '-....'], ['7', '--...'], ['8', '---..'], ['9', '----.'], ['0', '-----'],
  ['.', '.-.-.-'], [',', '--..--'], [':', '---...'], ['?', '..--..'], ["'", '.----.'],
  ['-', '-....-'], ['/', '-..-.'], ['(', '-.--.'], [')', '-.--.-'], ['"', '.-..-.'],
  ['=', '-...-'], ['+', '.-.-.'], ['@', '.--.-.'],
  [';', '-.-.-.'], ['!', '-.-.--'], ['&', '.-...'], ['_', '..--.-'], ['$', '...-..-'],
];

const ENCODE = new Map<string, string>(MORSE_TABLE);
const DECODE = new Map<string, string>(MORSE_TABLE.map(([c, p]) => [p, c]));

export const patternOf = (char: string): string | null => ENCODE.get(char.toUpperCase()) ?? null;
export const charOf = (pattern: string): string | null => DECODE.get(pattern) ?? null;
export const isSupportedChar = (ch: string): boolean => ch.length === 1 && ch.charCodeAt(0) < 128 && ENCODE.has(ch.toUpperCase());

/** Word separator used in the Morse this app writes. Letters are separated by one space. */
export const WORD_SEPARATOR = ' / ';

// ---- text -> Morse --------------------------------------------------------------------------------------

export type EncodeResult = {
  morse: string;
  /** Characters that have no Morse code and were left out (each listed once, in order of appearance). */
  skipped: string[];
  /** True when there is nothing to convert (empty input, or only unsupported characters). */
  empty: boolean;
};

export function encodeText(text: string): EncodeResult {
  const skipped: string[] = [];
  const words: string[] = [];
  let letters: string[] = [];
  const endWord = () => {
    if (letters.length) words.push(letters.join(' '));
    letters = [];
  };
  for (const ch of Array.from(text)) {
    if (/\s/.test(ch)) {
      endWord();
      continue;
    }
    const code = isSupportedChar(ch) ? ENCODE.get(ch.toUpperCase()) : undefined;
    if (code) letters.push(code);
    else if (!skipped.includes(ch)) skipped.push(ch);
  }
  endWord();
  const morse = words.join(WORD_SEPARATOR);
  return { morse, skipped, empty: morse === '' };
}

// ---- Morse -> text --------------------------------------------------------------------------------------

export type DecodeResult = {
  text: string;
  /** Groups that are not valid Morse (each listed once). Shown as "?" in the text. */
  invalid: string[];
  empty: boolean;
};

/** Accepts the usual look-alikes: · • ∙ for a dot, – — − for a dash. */
export const normaliseMorse = (input: string): string => input.replace(/[·•∙]/g, '.').replace(/[–—−]/g, '-');

/**
 * Splits Morse into words and letters. A word break is "/" or "|", a line break, or three or more
 * spaces. Letters are separated by whitespace.
 */
export function splitMorse(input: string): string[][] {
  const clean = normaliseMorse(input).trim();
  if (!clean) return [];
  return clean
    .split(/\s*[/|]\s*|\s*\n+\s*|\s{3,}/)
    .map(w => w.split(/\s+/).filter(Boolean))
    .filter(w => w.length > 0);
}

const isPattern = (token: string) => /^[.-]+$/.test(token);

export function decodeMorse(input: string): DecodeResult {
  const invalid: string[] = [];
  const words = splitMorse(input).map(word =>
    word
      .map(token => {
        const ch = isPattern(token) ? DECODE.get(token) : undefined;
        if (ch) return ch;
        if (!invalid.includes(token)) invalid.push(token);
        return '?';
      })
      .join(''),
  );
  const text = words.join(' ');
  return { text, invalid, empty: text === '' };
}

// ---- timing ---------------------------------------------------------------------------------------------

/** International Morse timing, in "units": dot 1, dash 3, inside a letter 1, between letters 3, between words 7. */
export const UNITS = { dot: 1, dash: 3, element: 1, letter: 3, word: 7 } as const;

/** Words-per-minute range offered in the app. 1 unit = 1200 / wpm ms (the "PARIS" standard: 50 units per word). */
export const MIN_WPM = 5;
export const MAX_WPM = 40;
export const DEFAULT_WPM = 15;
export const clampWpm = (wpm: number): number => (Number.isFinite(wpm) ? Math.min(MAX_WPM, Math.max(MIN_WPM, Math.round(wpm))) : DEFAULT_WPM);
/** The native player renders the whole message in memory, so it is capped. */
export const MAX_PLAY_MS = 300_000;
export const unitMsFromWpm = (wpm: number): number => 1200 / clampWpm(wpm);

export type Segment = { on: boolean; units: number };

/** Alternating tone / silence segments, always starting with a tone. Invalid groups are ignored. */
export function toTimeline(morse: string): Segment[] {
  const words = splitMorse(morse)
    .map(w => w.filter(isPattern))
    .filter(w => w.length > 0);
  const out: Segment[] = [];
  words.forEach((word, wi) => {
    if (wi > 0) out.push({ on: false, units: UNITS.word });
    word.forEach((letter, li) => {
      if (li > 0) out.push({ on: false, units: UNITS.letter });
      Array.from(letter).forEach((el, ei) => {
        if (ei > 0) out.push({ on: false, units: UNITS.element });
        out.push({ on: true, units: el === '.' ? UNITS.dot : UNITS.dash });
      });
    });
  });
  return out;
}

export const totalUnits = (timeline: Segment[]): number => timeline.reduce((n, s) => n + s.units, 0);
export const durationMs = (timeline: Segment[], wpm: number): number => totalUnits(timeline) * unitMsFromWpm(wpm);

/** Durations in ms, alternating tone, silence, tone ... (index 0 is a tone). This is what the native player takes. */
export const timelineToMs = (timeline: Segment[], wpm: number): number[] => {
  const unit = unitMsFromWpm(wpm);
  return timeline.map(s => Math.max(1, Math.round(s.units * unit)));
};

/**
 * Where to continue after a pause. A tone that was cut off is played again from its start; if the pause
 * was in a silence, playback continues with the next tone. (The native player always starts with a tone.)
 */
export const resumeIndex = (pausedAt: number): number => (pausedAt % 2 === 0 ? pausedAt : pausedAt + 1);

// ---- manual key (the "send by hand" screen) ---------------------------------------------------------------

/** A press shorter than 2 units is a dot; longer is a dash. */
export const classifyPress = (pressMs: number, unitMs: number): '.' | '-' => (pressMs < 2 * unitMs ? '.' : '-');
/** A pause of 2 to 5 units continues a letter, 2+ units ends it, 5+ units ends the word. */
export const classifyGap = (gapMs: number, unitMs: number): 'element' | 'letter' | 'word' =>
  gapMs < 2 * unitMs ? 'element' : gapMs < 5 * unitMs ? 'letter' : 'word';

export type KeyedState = { current: string; text: string; sent: string };
export const keyedInitial: KeyedState = { current: '', text: '', sent: '' };

/** Adds one pressed element to the letter being keyed. `wordBreakBefore` inserts a space first (a long pause before this press). */
export function keyedPress(s: KeyedState, pressMs: number, unitMs: number, wordBreakBefore = false): KeyedState {
  const flushed = wordBreakBefore ? keyedEndLetter(s, true) : s;
  const el = classifyPress(pressMs, unitMs);
  return { ...flushed, current: flushed.current + el, sent: flushed.sent + el };
}

/** Ends the letter being keyed and decodes it ("?" if it is not a Morse character). */
export function keyedEndLetter(s: KeyedState, addSpace = false): KeyedState {
  if (!s.current) return addSpace && s.text && !s.text.endsWith(' ') ? { ...s, text: `${s.text} `, sent: `${s.sent} / ` } : s;
  const ch = DECODE.get(s.current) ?? '?';
  return {
    current: '',
    text: s.text + ch + (addSpace ? ' ' : ''),
    sent: s.sent + (addSpace ? ' / ' : ' '),
  };
}

// ---- reference list ---------------------------------------------------------------------------------------

/** Characters whose character or pattern contains the query (case-insensitive). Empty query returns everything. */
export function searchReference(query: string): ReadonlyArray<readonly [string, string]> {
  const q = normaliseMorse(query).trim().toUpperCase();
  if (!q) return MORSE_TABLE;
  const morseQuery = /^[.-]+$/.test(q);
  return MORSE_TABLE.filter(([c, p]) => (morseQuery ? p.includes(q) : c === q || c.includes(q)));
}
