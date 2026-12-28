/**
 * Per-book chapter and verse bounds for the whole canon — the data that lets the
 * app reject a coordinate no translation carries ("Psalm 151:1", "Psalm 23:100")
 * before it opens, stores or sends it. The numbers are generated from the bundled
 * database (`npm run build:bible-bounds` → bible-bounds.json), where a chapter's
 * bound is the highest verse any bundled translation (BSB/KJV/WEB) has, so only
 * coordinates no edition carries are refused.
 *
 * This mirrors the server's bible_books/bible_chapters check (migration 13): the
 * client refuses to send what the server would refuse to mint. We constrain the
 * data on both sides and never rely on one to protect the other.
 */
import boundsData from './bible-bounds.json';
import { canonicalBookName } from './search';

/** canonical book name → verse count per chapter (index 0 is chapter 1). */
const BOUNDS: Record<string, number[]> = boundsData;

/** Chapters in a book, accepting any spelling the parser accepts; 0 if unknown. */
export function bookChapterCount(book: string): number {
  return BOUNDS[canonicalBookName(book)]?.length ?? 0;
}

/**
 * Verses in a chapter — the highest number any bundled translation carries —
 * or 0 when the book is unknown or the chapter is out of range.
 */
export function chapterVerseCount(book: string, chapter: number): number {
  const arr = BOUNDS[canonicalBookName(book)];
  if (!arr || !Number.isInteger(chapter) || chapter < 1 || chapter > arr.length) return 0;
  return arr[chapter - 1];
}

/**
 * Does the canon actually carry this coordinate? Any reference the app is about
 * to open, store or send must pass here first. `verse` and `verseEnd` are
 * optional: a bare "Psalms 23" checks only the chapter; with a verse, the verse
 * must be in range; with a range, verseEnd must not precede verse and must stay
 * in range.
 */
export function isWithinCanon(book: string, chapter: number, verse?: number, verseEnd?: number): boolean {
  const verses = chapterVerseCount(book, chapter);
  if (verses === 0) return false;
  if (verse === undefined) return true;
  if (!Number.isInteger(verse) || verse < 1 || verse > verses) return false;
  if (verseEnd === undefined) return true;
  return Number.isInteger(verseEnd) && verseEnd >= verse && verseEnd <= verses;
}
