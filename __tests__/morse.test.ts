import {
  charOf,
  classifyGap,
  classifyPress,
  clampWpm,
  decodeMorse,
  durationMs,
  encodeText,
  keyedEndLetter,
  keyedInitial,
  keyedPress,
  MORSE_TABLE,
  patternOf,
  resumeIndex,
  searchReference,
  timelineToMs,
  toTimeline,
  totalUnits,
  unitMsFromWpm,
} from '../src/core/morse';
import { Q_CODES, searchQCodes } from '../src/core/qcodes';

const enc = (s: string) => encodeText(s).morse;

describe('the Morse table', () => {
  it('has only dots and dashes, and no pattern or character twice (so decoding is unambiguous)', () => {
    for (const [, p] of MORSE_TABLE) expect(p).toMatch(/^[.-]+$/);
    expect(new Set(MORSE_TABLE.map(([, p]) => p)).size).toBe(MORSE_TABLE.length);
    expect(new Set(MORSE_TABLE.map(([c]) => c)).size).toBe(MORSE_TABLE.length);
  });
  it('covers A-Z, 0-9 and the common punctuation', () => {
    const chars = MORSE_TABLE.map(([c]) => c).join('');
    for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') expect(chars).toContain(c);
    for (const c of '.,?\'!/()&:;=+-_"$@') expect(chars).toContain(c);
  });
  it('matches the ITU patterns for a few well-known characters', () => {
    expect(patternOf('E')).toBe('.');
    expect(patternOf('T')).toBe('-');
    expect(patternOf('Q')).toBe('--.-');
    expect(patternOf('0')).toBe('-----');
    expect(patternOf('.')).toBe('.-.-.-');
    expect(patternOf('?')).toBe('..--..');
    expect(patternOf('@')).toBe('.--.-.');
    expect(charOf('...---...')).toBeNull();
  });
});

describe('text to Morse', () => {
  it.each([
    ['A', '.-'],
    ['B', '-...'],
    ['SOS', '... --- ...'],
    ['HELLO', '.... . .-.. .-.. ---'],
    ['WORLD', '.-- --- .-. .-.. -..'],
    ['123', '.---- ..--- ...--'],
  ])('%s -> %s', (text, morse) => {
    expect(enc(text)).toBe(morse);
  });

  it('is case-insensitive', () => {
    expect(enc('hello')).toBe(enc('HELLO'));
    expect(enc('HeLLo')).toBe('.... . .-.. .-.. ---');
  });
  it('keeps words apart with " / " and collapses extra spaces, tabs and line breaks', () => {
    expect(enc('HELLO WORLD')).toBe('.... . .-.. .-.. --- / .-- --- .-. .-.. -..');
    expect(enc('  HELLO   \t WORLD \n')).toBe(enc('HELLO WORLD'));
    expect(enc('A\nB')).toBe('.- / -...');
  });
  it('encodes numbers and punctuation', () => {
    expect(enc('1234567890')).toBe('.---- ..--- ...-- ....- ..... -.... --... ---.. ----. -----');
    expect(enc('SOS?')).toBe('... --- ... ..--..');
    expect(enc('A.B,C')).toBe('.- .-.-.- -... --..-- -.-.');
    expect(enc("what's up")).toBe('.-- .... .- - .----. ... / ..- .--.');
  });
  it('handles empty and whitespace-only input without error', () => {
    for (const s of ['', '   ', '\n\t']) {
      const r = encodeText(s);
      expect(r.empty).toBe(true);
      expect(r.morse).toBe('');
      expect(r.skipped).toEqual([]);
    }
  });
  it('skips characters that have no Morse code, and reports each once', () => {
    const r = encodeText('A~B~C^');
    expect(r.morse).toBe('.- -... -.-.');
    expect(r.skipped).toEqual(['~', '^']);
  });
  it('does not turn look-alike letters into Morse (é, ß, dotless ı, emoji, other scripts)', () => {
    for (const s of ['é', 'ß', 'ı', '😀', 'ж', '中']) {
      const r = encodeText(s);
      expect(r.empty).toBe(true);
      expect(r.skipped).toEqual([s]);
    }
  });
  it('a word made only of unsupported characters leaves no empty word behind', () => {
    expect(enc('A ~~~ B')).toBe('.- / -...');
  });
});

describe('Morse to text', () => {
  it('decodes letters, numbers and punctuation', () => {
    expect(decodeMorse('.... . .-.. .-.. ---').text).toBe('HELLO');
    expect(decodeMorse('.---- ..--- ...--').text).toBe('123');
    expect(decodeMorse('... --- ... ..--..').text).toBe('SOS?');
  });
  it('splits words on "/", "|", a line break or three spaces', () => {
    const expected = 'HELLO WORLD';
    expect(decodeMorse('.... . .-.. .-.. --- / .-- --- .-. .-.. -..').text).toBe(expected);
    expect(decodeMorse('.... . .-.. .-.. ---/.-- --- .-. .-.. -..').text).toBe(expected);
    expect(decodeMorse('.... . .-.. .-.. --- | .-- --- .-. .-.. -..').text).toBe(expected);
    expect(decodeMorse('.... . .-.. .-.. ---   .-- --- .-. .-.. -..').text).toBe(expected);
    expect(decodeMorse('.... . .-.. .-.. ---\n.-- --- .-. .-.. -..').text).toBe(expected);
  });
  it('accepts look-alike dot and dash symbols', () => {
    expect(decodeMorse('·−· ···').text).toBe('RS');
    expect(decodeMorse('•—•').text).toBe('R');
  });
  it('is tolerant of extra and leading or trailing whitespace', () => {
    expect(decodeMorse('  ...  ---  ...  ').text).toBe('SOS');
  });
  it('handles empty input', () => {
    expect(decodeMorse('').empty).toBe(true);
    expect(decodeMorse('   ').empty).toBe(true);
    expect(decodeMorse(' / ').empty).toBe(true);
  });
  it('marks invalid groups with ? and lists them once', () => {
    const r = decodeMorse('... ......... ... ---');
    expect(r.text).toBe('S?SO');
    expect(r.invalid).toEqual(['.........']);
    const letters = decodeMorse('A .-');
    expect(letters.text).toBe('?A');
    expect(letters.invalid).toEqual(['A']);
    expect(decodeMorse('.-x').invalid).toEqual(['.-x']);
  });
});

describe('round trips', () => {
  it('every character in the table survives text -> Morse -> text', () => {
    for (const [c] of MORSE_TABLE) expect(decodeMorse(enc(c)).text).toBe(c);
  });
  it('whole sentences come back as the original (upper-case, single spaces)', () => {
    for (const s of ['SOS', 'The quick brown fox jumps over the lazy dog 0123456789', "What's up? Fine, thanks (really)!", 'a=b+c-d/e @home $5 & more; ok: yes "no"']) {
      expect(decodeMorse(enc(s)).text).toBe(s.toUpperCase().replace(/\s+/g, ' ').trim());
    }
  });
  it('unsupported characters are dropped, the rest survives', () => {
    expect(decodeMorse(enc('Café ~ au lait')).text).toBe('CAF AU LAIT');
  });
});

describe('timing (international Morse)', () => {
  it('dot = 1, dash = 3, element gap = 1, letter gap = 3, word gap = 7', () => {
    expect(toTimeline('.')).toEqual([{ on: true, units: 1 }]);
    expect(toTimeline('-')).toEqual([{ on: true, units: 3 }]);
    expect(toTimeline('.-')).toEqual([{ on: true, units: 1 }, { on: false, units: 1 }, { on: true, units: 3 }]);
    expect(toTimeline('. .')).toEqual([{ on: true, units: 1 }, { on: false, units: 3 }, { on: true, units: 1 }]);
    expect(toTimeline('. / .')).toEqual([{ on: true, units: 1 }, { on: false, units: 7 }, { on: true, units: 1 }]);
  });
  it('SOS is 27 units and each PARIS (the standard word, with its word gap) is 50', () => {
    expect(totalUnits(toTimeline(enc('SOS')))).toBe(27);
    expect(totalUnits(toTimeline(enc('PARIS')))).toBe(43); // the word itself; the standard "50" also counts the 7-unit gap after it
    expect(totalUnits(toTimeline(enc('PARIS PARIS'))) - totalUnits(toTimeline(enc('PARIS')))).toBe(50);
  });
  it('always alternates tone and silence, starting and ending with a tone', () => {
    const tl = toTimeline(enc('HELLO WORLD 123'));
    tl.forEach((s, i) => expect(s.on).toBe(i % 2 === 0));
    expect(tl[0].on).toBe(true);
    expect(tl[tl.length - 1].on).toBe(true);
  });
  it('speed in words per minute sets the unit: 1200 / wpm ms', () => {
    expect(unitMsFromWpm(20)).toBe(60);
    expect(unitMsFromWpm(15)).toBe(80);
    expect(timelineToMs(toTimeline('.-'), 20)).toEqual([60, 60, 180]);
    expect(durationMs(toTimeline('.-'), 20)).toBe(300);
  });
  it('a faster speed is always shorter, and speed is limited to 5-40 wpm', () => {
    const tl = toTimeline(enc('SOS'));
    expect(durationMs(tl, 30)).toBeLessThan(durationMs(tl, 10));
    expect(clampWpm(1)).toBe(5);
    expect(clampWpm(999)).toBe(40);
    expect(clampWpm(NaN)).toBe(15);
  });
  it('ignores invalid groups when playing', () => {
    expect(toTimeline('abc ... xyz')).toEqual(toTimeline('...'));
    expect(toTimeline('')).toEqual([]);
  });
  it('resumes from the tone that was cut off, or the next tone after a silence', () => {
    expect(resumeIndex(0)).toBe(0);
    expect(resumeIndex(4)).toBe(4);
    expect(resumeIndex(3)).toBe(4);
  });
});

describe('sending by hand', () => {
  const unit = 80;
  it('classifies presses and pauses against the unit', () => {
    expect(classifyPress(80, unit)).toBe('.');
    expect(classifyPress(159, unit)).toBe('.');
    expect(classifyPress(240, unit)).toBe('-');
    expect(classifyGap(80, unit)).toBe('element');
    expect(classifyGap(240, unit)).toBe('letter');
    expect(classifyGap(560, unit)).toBe('word');
  });
  it('decodes keyed letters and words', () => {
    let s = keyedInitial;
    for (const ms of [80, 80, 80]) s = keyedPress(s, ms, unit);
    s = keyedEndLetter(s);
    expect(s.text).toBe('S');
    for (const ms of [240, 240, 240]) s = keyedPress(s, ms, unit);
    s = keyedEndLetter(s);
    expect(s.text).toBe('SO');
    s = keyedPress(s, 80, unit, true); // a long pause came first
    s = keyedEndLetter(s);
    expect(s.text).toBe('SO E');
    expect(s.sent).toContain('/');
  });
  it('shows ? for a pattern that is not a character', () => {
    let s = keyedInitial;
    for (let i = 0; i < 9; i++) s = keyedPress(s, 80, unit);
    expect(keyedEndLetter(s).text).toBe('?');
  });
});

describe('the reference list', () => {
  it('searches by character and by pattern', () => {
    expect(searchReference('k').map(([c]) => c)).toEqual(['K']);
    expect(searchReference('-.-').map(([c]) => c)).toContain('K');
    expect(searchReference('-.-').every(([, p]) => p.includes('-.-'))).toBe(true);
    expect(searchReference('')).toHaveLength(MORSE_TABLE.length);
    expect(searchReference('zzz')).toEqual([]);
  });
});

describe('Q-codes', () => {
  it('are unique three-letter codes starting with Q, each with a statement and a question', () => {
    expect(new Set(Q_CODES.map(q => q.code)).size).toBe(Q_CODES.length);
    for (const q of Q_CODES) {
      expect(q.code).toMatch(/^Q[A-Z]{2}$/);
      expect(q.statement.length).toBeGreaterThan(5);
      expect(q.question.endsWith('?')).toBe(true);
    }
  });
  it('can be searched by code or meaning', () => {
    expect(searchQCodes('qth').map(q => q.code)).toEqual(['QTH']);
    expect(searchQCodes('frequency').map(q => q.code)).toEqual(expect.arrayContaining(['QRG', 'QRH', 'QSY']));
    expect(searchQCodes('nonsense-xyz')).toEqual([]);
    expect(searchQCodes('')).toHaveLength(Q_CODES.length);
  });
  it('every code can be turned into Morse', () => {
    for (const q of Q_CODES) expect(encodeText(q.code).skipped).toEqual([]);
  });
});
