import { allGuideTerms, GUIDE } from '../src/core/guide';
import { TESTS } from '../src/core/hwtests';

describe('about guide', () => {
  it('has unique section ids and no empty text', () => {
    expect(new Set(GUIDE.map(s => s.id)).size).toBe(GUIDE.length);
    for (const s of GUIDE) {
      expect(s.title.trim()).not.toBe('');
      expect(s.intro.trim().length).toBeGreaterThan(20);
      expect(s.items.length).toBeGreaterThan(0);
      for (const i of s.items) {
        expect(i.term.trim()).not.toBe('');
        expect(i.text.trim().length).toBeGreaterThan(10);
      }
    }
  });

  it('covers every screen of the app', () => {
    const ids = GUIDE.map(s => s.id);
    for (const id of ['dashboard', 'cpu', 'battery', 'memory', 'network', 'display', 'camera', 'sensors', 'tests', 'tools', 'settings', 'unavailable', 'safe']) {
      expect(ids).toContain(id);
    }
  });

  it('explains all seventeen hardware tests', () => {
    const terms = allGuideTerms().join(' | ').toLowerCase();
    for (const t of TESTS) expect(terms).toContain(t.title.toLowerCase().replace('display colours', 'display colours'));
  });

  it('has no duplicate terms inside a section', () => {
    for (const s of GUIDE) expect(new Set(s.items.map(i => i.term)).size).toBe(s.items.length);
  });
});

describe('about guide: health history', () => {
  const dash = GUIDE.find(s => s.id === 'dashboard')!;
  const find = (term: string) => dash.items.find(i => i.term === term)?.text ?? '';

  it('explains health history, its charts and findings, and automatic recording on the Dashboard section', () => {
    expect(find('Health history')).toContain('Clear history');
    expect(find('Health history')).toContain('200');
    expect(find('Reading the health charts and findings')).toContain('never draws a line across a long gap');
    expect(find('Automatic recording')).toContain('off each time you open the screen');
    expect(find('Automatic recording')).toContain('never keeps working in the background');
  });

  it('does not claim Reset erases the health history', () => {
    const reset = GUIDE.find(s => s.id === 'settings')!.items.find(i => i.term === 'Reset settings and results')!.text;
    expect(reset).toContain('Health history');
    expect(reset).toContain('not touched');
  });
});
