import { keywords, matchScore, normalize, ordinalOf } from './text';
import { makeId, Note } from './types';

export const NOTE_TITLE_MAX = 80;
export const NOTE_CONTENT_MAX = 4000;

const sentence = (s: string) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
};

/** A title made from the first words of the content, for a note the user did not name. */
export function deriveTitle(content: string): string {
  const words = content.replace(/\s+/g, ' ').trim().split(' ');
  const t = sentence(words.slice(0, 6).join(' '));
  return (words.length > 6 ? `${t}...` : t).slice(0, NOTE_TITLE_MAX);
}

export function newNote(input: { title?: string | null; content: string; category?: string | null }, now: number): Note {
  const content = input.content.trim().slice(0, NOTE_CONTENT_MAX);
  const title = sentence(input.title ?? '').slice(0, NOTE_TITLE_MAX) || deriveTitle(content);
  return { id: makeId('n', now), title, content, category: input.category ?? null, favourite: false, createdAt: now, updatedAt: now };
}

/** Newest update first; favourites are not pinned, so "sort by latest update" stays literal. */
export const sortNotes = (notes: Note[]): Note[] => [...notes].sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt);

/** Notes whose title or content contains every search word (small slips forgiven), best title match first. */
export function searchNotes(notes: Note[], query: string): Note[] {
  const q = keywords(query);
  if (!q.length) return [];
  const scored = notes
    .map(n => ({ n, s: Math.min(matchScore(q, `${n.title} ${n.content}`), 1), t: matchScore(q, n.title) }))
    .filter(x => x.s >= (q.length === 1 ? 1 : 0.67));
  scored.sort((a, b) => b.t - a.t || b.s - a.s || b.n.updatedAt - a.n.updatedAt);
  return scored.map(x => x.n);
}

export type NoteFind = { matches: Note[]; byOrdinal: boolean };

/** "my last note" / "the first note" use the latest-update order; otherwise the words are matched against the title, then the content. */
export function findNotes(notes: Note[], phrase: string): NoteFind {
  const sorted = sortNotes(notes);
  const n = normalize(phrase);
  if (/\b(?:latest|newest|recent)\b/.test(n)) return { matches: sorted.slice(0, 1), byOrdinal: true };
  const ord = ordinalOf(phrase);
  if (ord != null) {
    // "last note" means the most recently written one; "first" means the top of the list
    const pick = ord === -1 ? sorted[0] : sorted[ord - 1];
    return { matches: pick ? [pick] : [], byOrdinal: true };
  }
  const q = keywords(phrase);
  if (!q.length) return { matches: [], byOrdinal: false };
  const byTitle = sorted.map(x => ({ x, s: matchScore(q, x.title) })).filter(y => y.s >= (q.length === 1 ? 1 : 0.6));
  if (byTitle.length) {
    const top = Math.max(...byTitle.map(y => y.s));
    return { matches: byTitle.filter(y => y.s === top).map(y => y.x), byOrdinal: false };
  }
  return { matches: searchNotes(notes, phrase), byOrdinal: false };
}
