/// <reference types="node" />
/**
 * The bundled Bible database and src/data/bible-db.ts, against the real
 * assets/bible.db via node:sqlite. Run with: npm run test:bible-db
 *
 * These prove the SQL and the FTS ranking that the app can't exercise under
 * jest-expo (which stubs native sqlite).
 */
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

import {
  chapterCount,
  chapterMetric,
  chapterVerses,
  ftsMatchExpression,
  ftsSearch,
  getVerse,
  listBooks,
  maxVerse,
  type BindValue,
  type SqliteLike,
} from '@/data/bible-db';

const DB_PATH = join(__dirname, '../../../assets/bible.db');

/** Wrap node:sqlite in the same async interface expo's SQLiteDatabase exposes. */
function adapter(db: DatabaseSync): SqliteLike {
  return {
    async getAllAsync<T>(sql: string, ...params: BindValue[]) {
      return db.prepare(sql).all(...params) as T[];
    },
    async getFirstAsync<T>(sql: string, ...params: BindValue[]) {
      return (db.prepare(sql).get(...params) ?? null) as T | null;
    },
  };
}

let raw: DatabaseSync;
let db: SqliteLike;

beforeAll(() => {
  raw = new DatabaseSync(DB_PATH, { readOnly: true });
  db = adapter(raw);
});
afterAll(() => raw.close());

describe('book metadata', () => {
  it('has all 66 books in canonical order', async () => {
    const books = await listBooks(db);
    expect(books).toHaveLength(66);
    expect(books[0].name).toBe('Genesis');
    expect(books[65].name).toBe('Revelation');
    // strictly increasing order values
    expect(books.map((b) => b.order)).toEqual(books.map((_, i) => i + 1));
  });

  it('reports correct chapter counts', async () => {
    expect(await chapterCount(db, 'Psalms')).toBe(150);
    expect(await chapterCount(db, 'Genesis')).toBe(50);
    expect(await chapterCount(db, 'Jude')).toBe(1);
    expect(await chapterCount(db, 'Nonesuch')).toBe(0);
  });
});

describe('chapter and verse reads', () => {
  it('returns a whole chapter in verse order', async () => {
    const ps23 = await chapterVerses(db, 'KJV', 'Psalms', 23);
    expect(ps23).toHaveLength(6);
    expect(ps23[0].verse).toBe(1);
    expect(ps23[0].text).toBe('The LORD is my shepherd; I shall not want.');
    // NOTE: this ascending-order check is belt-and-suspenders only. Mutation
    // testing showed it does not bite — rows are stored in verse order, so it
    // passes even without `ORDER BY verse`. The ORDER BY stays in the query as
    // defence against a different engine/storage order; the FTS ordering test
    // below (which DOES bite) is what actually proves ORDER BY is honoured.
    expect(ps23.map((v) => v.verse)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('reads a single verse and carries clean text', async () => {
    const v = await getVerse(db, 'KJV', 'John', 3, 16);
    expect(v?.text).toMatch(/^For God so loved the world/);
    expect(v?.text).not.toMatch(/[\\|¶]|strong=/); // no leaked USFM markup
    expect(v?.book).toBe('John');
    expect(v?.chapter).toBe(3);
  });

  it('differs honestly between translations', async () => {
    const kjv = await getVerse(db, 'KJV', 'John', 3, 16);
    const bsb = await getVerse(db, 'BSB', 'John', 3, 16);
    expect(kjv?.text).toContain('begotten');
    expect(bsb?.text).toContain('one and only');
  });

  it('omits disputed verses in the critical-text translations', async () => {
    // Acts 8:37 is in the KJV (Textus Receptus) but omitted by BSB and WEB.
    expect(await getVerse(db, 'KJV', 'Acts', 8, 37)).not.toBeNull();
    expect(await getVerse(db, 'BSB', 'Acts', 8, 37)).toBeNull();
    expect(await getVerse(db, 'WEB', 'Acts', 8, 37)).toBeNull();
  });

  it('bounds a chapter with maxVerse', async () => {
    expect(await maxVerse(db, 'KJV', 'Psalms', 23)).toBe(6);
    expect(await maxVerse(db, 'KJV', 'Psalms', 119)).toBe(176);
    expect(await maxVerse(db, 'KJV', 'John', 999)).toBe(0); // no such chapter
  });
});

describe('per-chapter reading metric', () => {
  it('reads a chapter’s verse bound and widest run', async () => {
    const isa8 = await chapterMetric(db, 'KJV', 'Isaiah', 8);
    expect(isa8?.maxVerse).toBe(22);
    // Reading breaks at em dashes but not hyphens (lib/reading-break), so the
    // hyphenated name Maher-shalal-hash-baz. stays one run and is the chapter's
    // (and the whole KJV's) widest — this is why Isaiah 8 gets the smallest type.
    expect(isa8?.widestWord).toBe('Maher-shalal-hash-baz.');
    expect(isa8?.widestEm).toBeCloseTo(11.258, 3);

    expect((await chapterMetric(db, 'KJV', 'Psalms', 119))?.maxVerse).toBe(176);
  });

  it('bounds by the highest verse number, not the verse count', async () => {
    // BSB omits Acts 8:37, so the chapter has 39 verses but its bound is 40 —
    // a reference like Acts 8:40 must still resolve.
    expect((await chapterMetric(db, 'BSB', 'Acts', 8))?.maxVerse).toBe(40);
  });

  it('is null for a book the database does not carry', async () => {
    expect(await chapterMetric(db, 'KJV', 'Nonesuch', 1)).toBeNull();
  });
});

describe('full-text search', () => {
  it('builds a safe, ANDed MATCH expression', () => {
    expect(ftsMatchExpression('afraid')).toBe('"afraid"');
    expect(ftsMatchExpression('do not be afraid')).toBe('"do" "not" "be" "afraid"');
    // FTS operators and punctuation are disarmed, never passed through raw
    expect(ftsMatchExpression('fear NEAR/2 "death" OR *')).toBe('"fear" "near" "2" "death" "or"');
    expect(ftsMatchExpression('   ')).toBe('');
    expect(ftsMatchExpression('!@#$')).toBe('');
  });

  it('finds verses by their words, best match first, every hit containing the term', async () => {
    const hits = await ftsSearch(db, 'WEB', 'afraid', 10);
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) {
      expect(h.text.toLowerCase()).toContain('afraid');
      expect(h.translation).toBe('WEB');
    }
    // bm25 is a non-decreasing order (best/most-negative first)
    const ranks = hits.map((h) => h.rank);
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
  });

  it('matches a multi-word query only where all words co-occur', async () => {
    const hits = await ftsSearch(db, 'KJV', 'shepherd want', 20);
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) {
      const t = h.text.toLowerCase();
      expect(t).toContain('shepherd');
      expect(t).toContain('want');
    }
  });

  it('returns nothing for a wordless query rather than erroring', async () => {
    expect(await ftsSearch(db, 'KJV', '   ', 10)).toEqual([]);
    expect(await ftsSearch(db, 'KJV', '???', 10)).toEqual([]);
  });

  it('finds the crisis-query verses a full Bible now contains', async () => {
    // The spec's example: "I want to die" finds Jonah/Job in a full Bible.
    const hits = await ftsSearch(db, 'WEB', 'better to die than to live', 20);
    const refs = hits.map((h) => `${h.book} ${h.chapter}:${h.verse}`);
    expect(refs.some((r) => r.startsWith('Jonah'))).toBe(true);
  });
});
