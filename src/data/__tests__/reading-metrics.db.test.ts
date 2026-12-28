/// <reference types="node" />
/**
 * The per-chapter reading metric stored in assets/bible.db. For each
 * (translation, book, chapter) it records two facts measured from the corpus
 * and the embedded fonts:
 *   - max_verse: the highest verse number present — the chapter's verse bound,
 *     used to resolve references and reject "John 3:999";
 *   - widest_word / widest_em: the widest unbreakable run in the chapter, in the
 *     reading serif, so the reading surface can size each chapter's type from
 *     its OWN widest word. A corpus-wide ceiling would let one eighteen-letter
 *     name in Isaiah shrink the type in Genesis; per chapter, each gets the
 *     largest type its own content allows.
 *
 * Measured here from the fonts the app embeds and committed into the database,
 * exactly as word-metrics.json is for the feed (the app can't read font files
 * at runtime). Regenerate after any change to the corpus or the reading face:
 *
 *   npm run measure:reading
 *
 * Without the flag this asserts the stored chapter rows still match a fresh
 * measurement, so a rebuilt-but-not-re-measured database fails loudly.
 */
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

import { readingBreakUnits } from '@/lib/reading-break';

import { loadFont } from '../../../jest/font-metrics';

const DB_PATH = join(__dirname, '../../../assets/bible.db');

// The reading surface sets Scripture in the text serif — the reading-body face,
// as the feed's lead-in is. Widths come from that face, with its own kerning.
const READING_FACE = 'serifText' as const;

/** Rounded up, so a stored width never under-states the real one. */
const ceil4 = (n: number) => Math.ceil(n * 10000) / 10000;

interface ChapterRow {
  translation: string;
  book_order: number;
  chapter: number;
  max_verse: number;
  widest_word: string;
  widest_em: number;
}

interface VerseRow {
  translation: string;
  book_order: number;
  chapter: number;
  verse: number;
  text: string;
}

/** Measure every chapter's verse bound and widest run straight from the verses. */
function measure(raw: DatabaseSync): ChapterRow[] {
  const font = loadFont(READING_FACE);
  const verses = raw
    .prepare(
      'SELECT translation, book_order, chapter, verse, text FROM verse ORDER BY translation, book_order, chapter, verse',
    )
    .all() as unknown as VerseRow[];

  const byChapter = new Map<string, ChapterRow>();
  for (const v of verses) {
    const key = `${v.translation}|${v.book_order}|${v.chapter}`;
    let row = byChapter.get(key);
    if (!row) {
      row = {
        translation: v.translation,
        book_order: v.book_order,
        chapter: v.chapter,
        max_verse: 0,
        widest_word: '',
        widest_em: 0,
      };
      byChapter.set(key, row);
    }
    if (v.verse > row.max_verse) row.max_verse = v.verse;
    for (const w of readingBreakUnits(v.text)) {
      const em = font.width(w);
      if (em > row.widest_em) {
        row.widest_em = em;
        row.widest_word = w;
      }
    }
  }

  const rows = [...byChapter.values()];
  for (const r of rows) r.widest_em = ceil4(r.widest_em);
  rows.sort(
    (a, b) =>
      a.translation.localeCompare(b.translation) || a.book_order - b.book_order || a.chapter - b.chapter,
  );
  return rows;
}

function readStored(raw: DatabaseSync): ChapterRow[] {
  return raw
    .prepare(
      'SELECT translation, book_order, chapter, max_verse, widest_word, widest_em FROM chapter ORDER BY translation, book_order, chapter',
    )
    .all() as unknown as ChapterRow[];
}

if (process.env.WRITE_READING_METRICS) {
  it('writes the per-chapter reading metric into assets/bible.db', () => {
    const raw = new DatabaseSync(DB_PATH); // read-write
    try {
      const rows = measure(raw);
      raw.exec(`
        CREATE TABLE IF NOT EXISTS chapter (
          translation TEXT NOT NULL,
          book_order INTEGER NOT NULL,
          chapter INTEGER NOT NULL,
          max_verse INTEGER NOT NULL,
          widest_word TEXT NOT NULL,
          widest_em REAL NOT NULL,
          PRIMARY KEY (translation, book_order, chapter)
        );
        DELETE FROM chapter;
      `);
      const ins = raw.prepare(
        'INSERT INTO chapter(translation, book_order, chapter, max_verse, widest_word, widest_em) VALUES(?,?,?,?,?,?)',
      );
      for (const r of rows) ins.run(r.translation, r.book_order, r.chapter, r.max_verse, r.widest_word, r.widest_em);
      raw
        .prepare("INSERT INTO meta(key,value) VALUES('schema_version','2') ON CONFLICT(key) DO UPDATE SET value=excluded.value")
        .run();
      console.log(`wrote ${rows.length} chapter rows`);
    } finally {
      raw.close();
    }
  });
} else {
  describe('per-chapter reading metric', () => {
    let raw: DatabaseSync;
    beforeAll(() => {
      raw = new DatabaseSync(DB_PATH, { readOnly: true });
    });
    afterAll(() => raw.close());

    it('is present and matches a fresh measurement from the embedded fonts', () => {
      const stored = readStored(raw);
      // ~1189 chapters × 3 translations (versification differs a little).
      expect(stored.length).toBeGreaterThan(3000);
      expect(stored).toEqual(measure(raw));
    });

    it('bounds each chapter by its real highest verse', () => {
      const row = raw
        .prepare("SELECT max_verse FROM chapter WHERE translation='KJV' AND book_order=19 AND chapter=119")
        .get() as { max_verse: number };
      expect(row.max_verse).toBe(176); // Psalm 119, the longest chapter
    });

    it('sizes per chapter: the metric varies, it is not one corpus-wide word', () => {
      const distinct = raw
        .prepare("SELECT COUNT(DISTINCT widest_em) AS n FROM chapter WHERE translation='KJV'")
        .get() as { n: number };
      // If a single corpus-wide word drove every chapter this would be 1.
      expect(distinct.n).toBeGreaterThan(200);
    });

    it('finds the genuinely widest run — a real chapter word, not a self-consistent stub', () => {
      // Anchors the measurement to a known fact rather than only to itself.
      // Reading breaks at em dashes but NOT at hyphens (lib/reading-break — the
      // renderers disagree about the hyphen, so the whole hyphenated name stays
      // one run), so the widest chapter in the KJV is Isaiah 8, driven by the
      // name Maher-shalal-hash-baz. A tokenizer that broke at hyphens would move
      // this to Jeremiah 23 (RIGHTEOUSNESS.); a wrong face would move it too.
      const widest = raw
        .prepare(
          `SELECT b.name AS book, c.chapter, c.widest_word AS word
           FROM chapter c JOIN book b ON b.book_order = c.book_order
           WHERE c.translation = 'KJV' ORDER BY c.widest_em DESC, c.book_order, c.chapter LIMIT 1`,
        )
        .get() as { book: string; chapter: number; word: string };
      expect(widest.book).toBe('Isaiah');
      expect(widest.chapter).toBe(8);
      expect(widest.word).toBe('Maher-shalal-hash-baz.');
    });

    it('holds every chapter at or above the 34pt reading floor at AX5, bar a named few', () => {
      // The reading floor, measured against the smallest phone we budget for
      // (iPhone SE, 375pt) at the largest accessibility size, with the 12pt AX5
      // margins (lib/reading-fit.readingPadding). Below it, the body would be
      // smaller than a reader at AX5 should ever have to accept.
      //
      // The chapters that fall below all carry a HYPHENATED run that Android
      // will not break: Minikin wraps a hyphen-minus mid-letter, not at the
      // hyphen (see lib/reading-break), so the whole run must fit one line and
      // the type is held down to keep it unbroken. Each is named here with the
      // word responsible, the way verse-fit's feed floor names its offenders.
      //
      // These are Hebrew compound names — Maher-shalal-hash-baz, Pochereth-
      // hazzebaim, Chephar-haammonai — plus one English compound, "second-in-
      // command." The list is forced by the Bible's own vocabulary, not tunable:
      // adding a chapter here is a real decision (a genuinely unbreakable run the
      // text forces on us), never a rubber stamp to quiet the guard. The reading
      // screen offers these chapters a "rotate for larger text" hint instead,
      // since landscape nearly doubles the column.
      const FLOOR = 34;
      const COLUMN = 375 - 2 * 12; // 375pt budget device, 12pt AX5 margins
      const below = (
        raw
          .prepare(
            `SELECT c.translation AS t, b.name AS book, c.chapter AS ch, c.widest_word AS w, c.widest_em AS em
             FROM chapter c JOIN book b ON b.book_order = c.book_order`,
          )
          .all() as { t: string; book: string; ch: number; w: string; em: number }[]
      )
        .filter((r) => COLUMN / (r.em * 1.02) < FLOOR)
        .map((r) => `${r.t} ${r.book} ${r.ch}: "${r.w}"`)
        .sort();
      expect(below).toEqual(
        [
          'BSB 1 Samuel 23: "second-in-command."',
          'BSB Ezra 2: "Pochereth-hazzebaim,"',
          'BSB Isaiah 8: "Maher-shalal-hash-baz."',
          'BSB Nehemiah 7: "Pochereth-hazzebaim,"',
          'KJV Isaiah 8: "Maher-shalal-hash-baz."',
          'KJV Joshua 18: "Chephar-haammonai,"',
        ].sort(),
      );
    });
  });
}
