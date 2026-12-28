import { DEFAULT_WPM, clampWpm, isSupportedChar, normaliseMorse, patternOf } from './morse';

/**
 * Learn mode. Levels add characters in order of how short their Morse code is (the shortest are the
 * easiest to hear). Question building and answer checking are pure so they can be tested with a fixed
 * random source.
 */

export const LEARN_LEVELS: string[][] = [
  ['E', 'T'],
  ['I', 'A', 'N', 'M'],
  ['S', 'U', 'R', 'W', 'D', 'K', 'G', 'O'],
  ['H', 'V', 'F', 'L', 'P', 'J', 'B', 'X', 'C', 'Y', 'Z', 'Q'],
  ['1', '2', '3', '4', '5'],
  ['6', '7', '8', '9', '0'],
  ['.', ',', '?', '/', '='],
];
export const MAX_LEVEL = LEARN_LEVELS.length;
export const SESSION_LENGTH = 10;
export const OPTION_COUNT = 4;
export const MIN_CUSTOM_CHARS = 2;

/** Mode: Normal = see and hear it. Silent = see it only. Listening = hear it only. */
export type LearnMode = 'normal' | 'silent' | 'listening';
export type LearnDirection = 'morseToText' | 'textToMorse' | 'both';
/** type = type the answer; select = pick from options; button = key the Morse with dot and dash buttons. */
export type LearnAnswer = 'type' | 'select' | 'button';

export type LearnSettings = {
  level: number;
  /** When set, replaces the level's characters. */
  custom: string[] | null;
  mode: LearnMode;
  direction: LearnDirection;
  answer: LearnAnswer;
};

export const DEFAULT_LEARN: LearnSettings = { level: 1, custom: null, mode: 'normal', direction: 'both', answer: 'select' };

/** All characters up to and including `level`. */
export function levelPool(level: number): string[] {
  const n = Math.min(MAX_LEVEL, Math.max(1, Math.round(level)));
  return LEARN_LEVELS.slice(0, n).flat();
}

export const poolOf = (s: LearnSettings): string[] => (s.custom && s.custom.length >= MIN_CUSTOM_CHARS ? s.custom : levelPool(s.level));

export type QuestionDirection = 'morseToText' | 'textToMorse';
export type Effective = { mode: LearnMode; direction: QuestionDirection | 'both'; answer: LearnAnswer };

/**
 * Some combinations cannot work, so they are resolved in one place:
 *  - Listening plays Morse, so questions are always Morse -> text.
 *  - Keying with the buttons answers in Morse, so questions are always Text -> Morse.
 *  - Listening with the buttons would contradict both, so the answer becomes "select".
 */
export function effectiveSettings(s: LearnSettings): Effective {
  let { mode, direction, answer } = s;
  if (mode === 'listening' && answer === 'button') answer = 'select';
  if (mode === 'listening') direction = 'morseToText';
  else if (answer === 'button') direction = 'textToMorse';
  return { mode, direction, answer };
}

export type Question = {
  direction: QuestionDirection;
  char: string;
  morse: string;
  answer: LearnAnswer;
  /** For "select": the choices (characters for Morse -> text, patterns for Text -> Morse). */
  options: string[];
  /** The expected answer: a character, or a Morse pattern. */
  correct: string;
};

export type Rng = () => number;

const pick = <T,>(items: T[], rng: Rng): T => items[Math.min(items.length - 1, Math.floor(rng() * items.length))];

function shuffle<T>(items: T[], rng: Rng): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function makeQuestion(pool: string[], eff: Effective, rng: Rng = Math.random, avoid?: string): Question {
  const chars = pool.filter(isSupportedChar);
  const candidates = chars.length > 1 && avoid ? chars.filter(c => c !== avoid) : chars;
  const char = pick(candidates, rng);
  const direction: QuestionDirection = eff.direction === 'both' ? (rng() < 0.5 ? 'morseToText' : 'textToMorse') : eff.direction;
  const morse = patternOf(char)!;
  const correct = direction === 'morseToText' ? char : morse;
  let options: string[] = [];
  if (eff.answer === 'select') {
    const others = shuffle(chars.filter(c => c !== char), rng).slice(0, OPTION_COUNT - 1);
    const all = shuffle([char, ...others], rng);
    options = direction === 'morseToText' ? all : all.map(c => patternOf(c)!);
  }
  return { direction, char, morse, answer: eff.answer, options, correct };
}

/** Typed characters are compared ignoring case; Morse answers ignore look-alike symbols and stray spaces. */
export function checkAnswer(q: Question, input: string): boolean {
  if (q.direction === 'morseToText') return input.trim().toUpperCase() === q.correct;
  return normaliseMorse(input).replace(/\s+/g, '') === q.correct;
}

export type LearnRecord = {
  at: number;
  level: number;
  custom: boolean;
  mode: LearnMode;
  direction: LearnDirection;
  answer: LearnAnswer;
  correct: number;
  total: number;
};

export const accuracy = (r: Pick<LearnRecord, 'correct' | 'total'>): number => (r.total > 0 ? Math.round((r.correct / r.total) * 100) : 0);

// ---- saved state -------------------------------------------------------------------------------------------

export type MorsePrefs = {
  wpm: number;
  toneHz: number;
  sound: boolean;
  vibrate: boolean;
  flash: boolean;
  learn: LearnSettings;
  history: LearnRecord[];
};

export const MIN_TONE_HZ = 400;
export const MAX_TONE_HZ = 1000;
export const HISTORY_LIMIT = 50;
export const DEFAULT_PREFS: MorsePrefs = { wpm: DEFAULT_WPM, toneHz: 600, sound: true, vibrate: false, flash: false, learn: DEFAULT_LEARN, history: [] };

const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);
const bool = (v: unknown, fb: boolean) => (typeof v === 'boolean' ? v : fb);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function sanitizeLearn(raw: unknown): LearnSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const custom = Array.isArray(r.custom) ? Array.from(new Set(r.custom.filter((c): c is string => typeof c === 'string' && isSupportedChar(c)).map(c => c.toUpperCase()))) : [];
  return {
    level: num(r.level) ? Math.min(MAX_LEVEL, Math.max(1, Math.round(r.level))) : 1,
    custom: custom.length >= MIN_CUSTOM_CHARS ? custom : null,
    mode: oneOf(r.mode, ['normal', 'silent', 'listening'] as const, 'normal'),
    direction: oneOf(r.direction, ['morseToText', 'textToMorse', 'both'] as const, 'both'),
    answer: oneOf(r.answer, ['type', 'select', 'button'] as const, 'select'),
  };
}

/** Everything read back from storage is checked field by field; anything else becomes the default. */
export function sanitizePrefs(raw: unknown): MorsePrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const history = (Array.isArray(r.history) ? r.history : [])
    .map((h): LearnRecord | null => {
      const x = (h && typeof h === 'object' ? h : {}) as Record<string, unknown>;
      if (!num(x.at) || !num(x.correct) || !num(x.total) || x.total <= 0 || x.correct < 0 || x.correct > x.total) return null;
      const l = sanitizeLearn({ level: x.level, mode: x.mode, direction: x.direction, answer: x.answer });
      return { at: x.at, level: l.level, custom: x.custom === true, mode: l.mode, direction: l.direction, answer: l.answer, correct: Math.round(x.correct), total: Math.round(x.total) };
    })
    .filter((h): h is LearnRecord => h !== null)
    .slice(0, HISTORY_LIMIT);
  return {
    wpm: num(r.wpm) ? clampWpm(r.wpm) : DEFAULT_PREFS.wpm,
    toneHz: num(r.toneHz) ? Math.min(MAX_TONE_HZ, Math.max(MIN_TONE_HZ, Math.round(r.toneHz))) : DEFAULT_PREFS.toneHz,
    sound: bool(r.sound, DEFAULT_PREFS.sound),
    vibrate: bool(r.vibrate, DEFAULT_PREFS.vibrate),
    flash: bool(r.flash, DEFAULT_PREFS.flash),
    learn: sanitizeLearn(r.learn),
    history,
  };
}
