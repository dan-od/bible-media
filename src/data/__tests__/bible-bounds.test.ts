import boundsData from '../bible-bounds.json';
import { bookChapterCount, chapterVerseCount, isWithinCanon } from '../bible-bounds';

const BOUNDS: Record<string, number[]> = boundsData;

describe('isWithinCanon — coordinates the canon carries', () => {
  it('accepts a real chapter and verse', () => {
    expect(isWithinCanon('Genesis', 1, 1)).toBe(true);
    expect(isWithinCanon('Genesis', 1, 31)).toBe(true); // Genesis 1 ends at 31
    expect(isWithinCanon('Psalms', 23, 6)).toBe(true); // Psalm 23 ends at 6
    expect(isWithinCanon('Psalms', 119, 176)).toBe(true); // the longest chapter
    expect(isWithinCanon('John', 3, 16)).toBe(true);
    expect(isWithinCanon('Revelation', 22, 21)).toBe(true); // the last verse of the Bible
    expect(isWithinCanon('3 John', 1, 14)).toBe(true); // a one-chapter book
  });

  it('accepts a bare chapter with no verse', () => {
    expect(isWithinCanon('Psalms', 23)).toBe(true);
    expect(isWithinCanon('Obadiah', 1)).toBe(true);
  });

  it('accepts a verse range inside the chapter', () => {
    expect(isWithinCanon('Matthew', 6, 25, 34)).toBe(true); // Matthew 6 ends at 34
    expect(isWithinCanon('Psalms', 23, 1, 6)).toBe(true);
  });

  it('accepts the curated and abbreviated spellings (via canonicalBookName)', () => {
    expect(isWithinCanon('Psalm', 23, 6)).toBe(true); // the seed's "Psalm"
    expect(isWithinCanon('ps', 23, 6)).toBe(true);
    expect(isWithinCanon('1 cor', 13, 13)).toBe(true);
  });
});

describe('isWithinCanon — coordinates no translation carries are rejected', () => {
  it('rejects a chapter past the book (the "Psalm 151" case)', () => {
    expect(isWithinCanon('Psalms', 151)).toBe(false);
    expect(isWithinCanon('Psalms', 151, 1)).toBe(false);
    expect(isWithinCanon('Genesis', 51, 1)).toBe(false); // Genesis has 50 chapters
    expect(isWithinCanon('Obadiah', 2)).toBe(false); // one chapter only
  });

  it('rejects a verse past the chapter (the "Psalm 23:100" case)', () => {
    expect(isWithinCanon('Psalms', 23, 7)).toBe(false); // 6 verses
    expect(isWithinCanon('Psalms', 23, 100)).toBe(false);
    expect(isWithinCanon('John', 3, 37)).toBe(false); // 36 verses
    expect(isWithinCanon('3 John', 1, 15)).toBe(false); // 14 verses
    expect(isWithinCanon('3 John', 2, 1)).toBe(false); // no second chapter
  });

  it('rejects a reversed or out-of-range verse range', () => {
    expect(isWithinCanon('Matthew', 6, 27, 25)).toBe(false); // end before start
    expect(isWithinCanon('Psalms', 23, 5, 100)).toBe(false); // end past the bound
  });

  it('rejects an unknown book and non-positive coordinates', () => {
    expect(isWithinCanon('Nephi', 1, 1)).toBe(false);
    expect(isWithinCanon('', 1, 1)).toBe(false);
    expect(isWithinCanon('Psalms', 0, 1)).toBe(false);
    expect(isWithinCanon('Psalms', 23, 0)).toBe(false);
    expect(isWithinCanon('Psalms', 1.5, 1)).toBe(false);
  });
});

describe('bookChapterCount / chapterVerseCount', () => {
  it('reports the chapter count for a book, by any spelling', () => {
    expect(bookChapterCount('Psalms')).toBe(150);
    expect(bookChapterCount('Psalm')).toBe(150);
    expect(bookChapterCount('Genesis')).toBe(50);
    expect(bookChapterCount('Nephi')).toBe(0);
  });

  it('reports the verse count for a chapter, 0 when out of range', () => {
    expect(chapterVerseCount('Psalms', 119)).toBe(176);
    expect(chapterVerseCount('Psalms', 151)).toBe(0);
    expect(chapterVerseCount('Matthew', 6)).toBe(34);
  });
});

describe('bounds data integrity', () => {
  it('covers all 66 books, each with at least one chapter and every chapter at least one verse', () => {
    const names = Object.keys(BOUNDS);
    expect(names).toHaveLength(66);
    for (const name of names) {
      const chapters = BOUNDS[name];
      expect(chapters.length).toBeGreaterThan(0);
      for (const verses of chapters) expect(verses).toBeGreaterThan(0);
    }
  });
});
