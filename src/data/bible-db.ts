/**
 * Queries over the bundled Bible database (assets/bible.db) — the full reading
 * corpus and its FTS5 index. This is the reading surface's data source; it is
 * entirely separate from the curated feed/theme set in passages.ts.
 *
 * The functions here take a minimal async database interface rather than
 * importing expo-sqlite, so the exact same code runs two ways:
 *   - at runtime against an expo `SQLiteDatabase` (its getAllAsync/getFirstAsync
 *     match this shape), opened from the bundled asset (see use-bible-db.native);
 *   - in tests against a thin node:sqlite adapter over the real .db file, so the
 *     SQL and the FTS ranking are proven without a device.
 */

export type BindValue = string | number | null;

/** The subset of expo-sqlite's SQLiteDatabase these queries use. */
export interface SqliteLike {
  getAllAsync<T>(sql: string, ...params: BindValue[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, ...params: BindValue[]): Promise<T | null>;
}

export interface BibleVerse {
  translation: string;
  bookOrder: number;
  book: string;
  chapter: number;
  verse: number;
  text: string;
}

export interface BookMeta {
  order: number;
  name: string;
  chapters: number;
}

export interface ChapterMetric {
  /** Highest verse number present — the chapter's verse bound. */
  maxVerse: number;
  /** The widest unbreakable run in the chapter (in the reading serif). */
  widestWord: string;
  /** That run's width in em; the reading surface sizes the chapter from it. */
  widestEm: number;
}

export interface FtsHit extends BibleVerse {
  /** bm25 relevance (lower is a better match); kept for ordering, never shown. */
  rank: number;
}

const VERSE_COLS =
  'translation, book_order AS bookOrder, book_name AS book, chapter, verse, text';

/** Every book in canonical order, with its chapter count. */
export function listBooks(db: SqliteLike): Promise<BookMeta[]> {
  return db.getAllAsync<BookMeta>(
    'SELECT book_order AS "order", name, chapters FROM book ORDER BY book_order',
  );
}

/** The chapter count for a book, or 0 if the book is unknown. */
export async function chapterCount(db: SqliteLike, book: string): Promise<number> {
  const row = await db.getFirstAsync<{ chapters: number }>(
    'SELECT chapters FROM book WHERE name = ?',
    book,
  );
  return row?.chapters ?? 0;
}

/** Every verse of a chapter, in order, for one translation. */
export function chapterVerses(
  db: SqliteLike,
  translation: string,
  book: string,
  chapter: number,
): Promise<BibleVerse[]> {
  return db.getAllAsync<BibleVerse>(
    `SELECT ${VERSE_COLS} FROM verse
     WHERE translation = ? AND book_name = ? AND chapter = ?
     ORDER BY verse`,
    translation,
    book,
    chapter,
  );
}

/** A single verse, or null if this translation does not carry it. */
export function getVerse(
  db: SqliteLike,
  translation: string,
  book: string,
  chapter: number,
  verse: number,
): Promise<BibleVerse | null> {
  return db.getFirstAsync<BibleVerse>(
    `SELECT ${VERSE_COLS} FROM verse
     WHERE translation = ? AND book_name = ? AND chapter = ? AND verse = ?`,
    translation,
    book,
    chapter,
    verse,
  );
}

/** The highest verse number present in a chapter for a translation (0 if none). */
export async function maxVerse(
  db: SqliteLike,
  translation: string,
  book: string,
  chapter: number,
): Promise<number> {
  const row = await db.getFirstAsync<{ n: number | null }>(
    'SELECT MAX(verse) AS n FROM verse WHERE translation = ? AND book_name = ? AND chapter = ?',
    translation,
    book,
    chapter,
  );
  return row?.n ?? 0;
}

/**
 * The per-chapter reading metric (see the `chapter` table, filled by
 * `npm run measure:reading`): the chapter's verse bound and the widest run the
 * reading surface must fit. Null if the translation does not carry the chapter.
 */
export function chapterMetric(
  db: SqliteLike,
  translation: string,
  book: string,
  chapter: number,
): Promise<ChapterMetric | null> {
  return db.getFirstAsync<ChapterMetric>(
    `SELECT c.max_verse AS maxVerse, c.widest_word AS widestWord, c.widest_em AS widestEm
     FROM chapter c JOIN book b ON b.book_order = c.book_order
     WHERE c.translation = ? AND b.name = ? AND c.chapter = ?`,
    translation,
    book,
    chapter,
  );
}

/**
 * Turn a reader's words into a safe FTS5 MATCH expression. Each run of letters
 * and digits becomes a quoted term (quoting disarms FTS5 operators like NEAR,
 * OR, `*`, `-`, `"`, so arbitrary input can never be a syntax error or an
 * injection). Terms are ANDed — every word must appear in the verse.
 * Returns '' when the query has no searchable word.
 */
export function ftsMatchExpression(query: string): string {
  const terms = query.toLowerCase().match(/[\p{L}\p{N}]+/gu);
  if (!terms || terms.length === 0) return '';
  return terms.map((t) => `"${t}"`).join(' ');
}

/**
 * Full-text search within one translation, best matches first (bm25). Returns
 * [] for a query with no searchable word, so the caller never builds an empty
 * MATCH. `limit` caps the rows; `offset` pages through more.
 */
export async function ftsSearch(
  db: SqliteLike,
  translation: string,
  query: string,
  limit = 25,
  offset = 0,
): Promise<FtsHit[]> {
  const match = ftsMatchExpression(query);
  if (!match) return [];
  return db.getAllAsync<FtsHit>(
    `SELECT v.translation, v.book_order AS bookOrder, v.book_name AS book,
            v.chapter, v.verse, v.text, bm25(verse_fts) AS rank
     FROM verse_fts
     JOIN verse v ON v.id = verse_fts.rowid
     WHERE verse_fts MATCH ? AND v.translation = ?
     ORDER BY rank
     LIMIT ? OFFSET ?`,
    match,
    translation,
    limit,
    offset,
  );
}
