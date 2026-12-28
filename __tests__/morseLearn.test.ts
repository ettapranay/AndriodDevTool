import {
  accuracy,
  checkAnswer,
  DEFAULT_LEARN,
  DEFAULT_PREFS,
  effectiveSettings,
  HISTORY_LIMIT,
  LEARN_LEVELS,
  levelPool,
  makeQuestion,
  MAX_LEVEL,
  poolOf,
  sanitizePrefs,
} from '../src/core/morseLearn';
import { patternOf } from '../src/core/morse';

/** A repeatable "random" sequence for the tests. */
const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

describe('levels', () => {
  it('level 1 is E and T, and every level adds characters on top of the earlier ones', () => {
    expect(levelPool(1)).toEqual(['E', 'T']);
    expect(levelPool(2)).toEqual(['E', 'T', 'I', 'A', 'N', 'M']);
    for (let l = 2; l <= MAX_LEVEL; l++) expect(levelPool(l).length).toBeGreaterThan(levelPool(l - 1).length);
  });
  it('covers every letter and digit exactly once', () => {
    const all = LEARN_LEVELS.flat();
    expect(new Set(all).size).toBe(all.length);
    for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') expect(all).toContain(c);
  });
  it('clamps the level and prefers a valid custom set', () => {
    expect(levelPool(0)).toEqual(levelPool(1));
    expect(levelPool(99)).toEqual(levelPool(MAX_LEVEL));
    expect(poolOf({ ...DEFAULT_LEARN, custom: ['A', 'B', 'C'] })).toEqual(['A', 'B', 'C']);
    expect(poolOf({ ...DEFAULT_LEARN, custom: ['A'] })).toEqual(levelPool(1)); // too few: ignored
  });
});

describe('combinations that cannot work are resolved in one place', () => {
  it('listening always asks Morse to text', () => {
    expect(effectiveSettings({ ...DEFAULT_LEARN, mode: 'listening', direction: 'textToMorse', answer: 'type' })).toEqual({ mode: 'listening', direction: 'morseToText', answer: 'type' });
  });
  it('answering with buttons always asks text to Morse', () => {
    expect(effectiveSettings({ ...DEFAULT_LEARN, mode: 'normal', direction: 'morseToText', answer: 'button' }).direction).toBe('textToMorse');
  });
  it('listening with buttons falls back to choices', () => {
    const e = effectiveSettings({ ...DEFAULT_LEARN, mode: 'listening', direction: 'both', answer: 'button' });
    expect(e.answer).toBe('select');
    expect(e.direction).toBe('morseToText');
  });
  it('leaves valid settings alone', () => {
    expect(effectiveSettings({ ...DEFAULT_LEARN, mode: 'silent', direction: 'both', answer: 'type' })).toEqual({ mode: 'silent', direction: 'both', answer: 'type' });
  });
});

describe('questions', () => {
  const pool = levelPool(3);
  it('Morse to text: shows a pattern, expects the character, offers 4 unique choices that include it', () => {
    for (let r = 0; r < 30; r++) {
      const q = makeQuestion(pool, { mode: 'normal', direction: 'morseToText', answer: 'select' });
      expect(q.morse).toBe(patternOf(q.char));
      expect(q.correct).toBe(q.char);
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      expect(q.options).toContain(q.correct);
    }
  });
  it('Text to Morse: expects the pattern and offers patterns', () => {
    const q = makeQuestion(pool, { mode: 'normal', direction: 'textToMorse', answer: 'select' });
    expect(q.correct).toBe(q.morse);
    expect(q.options).toContain(q.morse);
    for (const o of q.options) expect(o).toMatch(/^[.-]+$/);
  });
  it('a tiny pool offers fewer choices instead of repeating', () => {
    const q = makeQuestion(['E', 'T'], { mode: 'normal', direction: 'morseToText', answer: 'select' });
    expect(q.options.sort()).toEqual(['E', 'T']);
  });
  it('does not give choices when the answer is typed or keyed', () => {
    expect(makeQuestion(pool, { mode: 'normal', direction: 'morseToText', answer: 'type' }).options).toEqual([]);
  });
  it('"both" mixes the two directions', () => {
    const dirs = new Set<string>();
    for (const r of [0.1, 0.9]) dirs.add(makeQuestion(pool, { mode: 'normal', direction: 'both', answer: 'type' }, seq(0, r)).direction);
    expect(dirs.size).toBe(2);
  });
  it('avoids repeating the previous character when it can', () => {
    for (let r = 0; r < 40; r++) expect(makeQuestion(['E', 'T'], { mode: 'normal', direction: 'morseToText', answer: 'type' }, Math.random, 'E').char).toBe('T');
  });
});

describe('checking answers', () => {
  const m2t = makeQuestion(['K', 'M'], { mode: 'normal', direction: 'morseToText', answer: 'type' }, seq(0));
  const t2m = makeQuestion(['K', 'M'], { mode: 'normal', direction: 'textToMorse', answer: 'type' }, seq(0));
  it('typed characters ignore case and surrounding spaces', () => {
    expect(m2t.char).toBe('K');
    expect(checkAnswer(m2t, 'k')).toBe(true);
    expect(checkAnswer(m2t, ' K ')).toBe(true);
    expect(checkAnswer(m2t, 'M')).toBe(false);
    expect(checkAnswer(m2t, '')).toBe(false);
  });
  it('Morse answers ignore spaces and look-alike symbols', () => {
    expect(t2m.morse).toBe('-.-');
    expect(checkAnswer(t2m, '-.-')).toBe(true);
    expect(checkAnswer(t2m, '- . -')).toBe(true);
    expect(checkAnswer(t2m, '−·−')).toBe(true);
    expect(checkAnswer(t2m, '--')).toBe(false);
    expect(checkAnswer(t2m, '')).toBe(false);
  });
  it('accuracy is a whole percentage', () => {
    expect(accuracy({ correct: 7, total: 10 })).toBe(70);
    expect(accuracy({ correct: 1, total: 3 })).toBe(33);
    expect(accuracy({ correct: 0, total: 0 })).toBe(0);
  });
});

describe('saved settings are validated', () => {
  it('garbage becomes the defaults', () => {
    for (const bad of [null, undefined, 5, 'x', [], { wpm: 'fast', learn: 7, history: 'no' }]) expect(sanitizePrefs(bad)).toEqual(DEFAULT_PREFS);
  });
  it('clamps numbers and keeps valid choices', () => {
    const p = sanitizePrefs({ wpm: 500, toneHz: 5, sound: false, flash: true, learn: { level: 99, mode: 'listening', direction: 'nonsense', answer: 'type' } });
    expect(p.wpm).toBe(40);
    expect(p.toneHz).toBe(400);
    expect(p.sound).toBe(false);
    expect(p.flash).toBe(true);
    expect(p.learn.level).toBe(MAX_LEVEL);
    expect(p.learn.mode).toBe('listening');
    expect(p.learn.direction).toBe('both');
    expect(p.learn.answer).toBe('type');
  });
  it('custom characters keep only supported, unique, upper-case ones and need at least two', () => {
    expect(sanitizePrefs({ learn: { custom: ['a', 'A', 'b', '~', 5] } }).learn.custom).toEqual(['A', 'B']);
    expect(sanitizePrefs({ learn: { custom: ['A'] } }).learn.custom).toBeNull();
  });
  it('drops broken history entries and caps the length', () => {
    const good = { at: 1, level: 2, mode: 'normal', direction: 'both', answer: 'select', correct: 7, total: 10 };
    const p = sanitizePrefs({ history: [good, { ...good, correct: 11 }, { ...good, total: 0 }, null, 'x', { at: 'now' }] });
    expect(p.history).toHaveLength(1);
    expect(p.history[0].correct).toBe(7);
    const many = Array.from({ length: HISTORY_LIMIT + 20 }, (_, i) => ({ ...good, at: i }));
    expect(sanitizePrefs({ history: many }).history).toHaveLength(HISTORY_LIMIT);
  });
});
