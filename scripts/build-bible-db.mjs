// Build the bundled Bible database (assets/bible.db) from USFM sources.
//
// This runs at AUTHOR time, never in the app. It reads the public-domain USFM
// bundles (downloaded separately from ebible.org) and emits a prebuilt SQLite
// database with the full reading corpus and an FTS5 full-text index. The app
// ships that .db as an asset and only ever reads it (see src/data/bible-db.ts).
//
//   node scripts/build-bible-db.mjs <srcDir> <outDb>
//
// <srcDir> holds one subdirectory per translation (web/ kjv/ bsb/), each the
// unzipped *_usfm bundle. <outDb> is the SQLite file to write.
//
// The database is built with the system `sqlite3` (FTS5 must be compiled in);
// verse text is handed over as a TSV via `.import`, so no SQL-escaping of
// Scripture is ever attempted.
//
// The per-chapter reading metric (the `chapter` table: each chapter's verse
// bound and its widest unbreakable run) is NOT filled here — it needs the
// embedded font files to measure word widths, which this plain-Node builder
// does not load. After building, run `npm run measure:reading` to populate it.
// The table is created empty here so the schema lives in one place.

import { readFileSync, writeFileSync, readdirSync, rmSync, existsSync, mkdtempSync } from 'node:fs';
import { join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

const SCHEMA_VERSION = 2;

// The three public-domain translations, in bundle-folder → catalogue order.
// Licence provenance is reported from each bundle's own copr.htm at build time.
const TRANSLATIONS = [
  { id: 'KJV', dir: 'kjv' },
  { id: 'BSB', dir: 'bsb' },
  { id: 'WEB', dir: 'web' },
];

// USFM book code → [canonical app name, canonical order]. The names match
// src/data/search.ts exactly so references resolve against the same vocabulary.
// Only these 66 are imported; any other code (KJV Apocrypha: JDT, TOB, …) is
// skipped.
const BOOKS = [
  ['GEN', 'Genesis'], ['EXO', 'Exodus'], ['LEV', 'Leviticus'], ['NUM', 'Numbers'],
  ['DEU', 'Deuteronomy'], ['JOS', 'Joshua'], ['JDG', 'Judges'], ['RUT', 'Ruth'],
  ['1SA', '1 Samuel'], ['2SA', '2 Samuel'], ['1KI', '1 Kings'], ['2KI', '2 Kings'],
  ['1CH', '1 Chronicles'], ['2CH', '2 Chronicles'], ['EZR', 'Ezra'], ['NEH', 'Nehemiah'],
  ['EST', 'Esther'], ['JOB', 'Job'], ['PSA', 'Psalms'], ['PRO', 'Proverbs'],
  ['ECC', 'Ecclesiastes'], ['SNG', 'Song of Songs'], ['ISA', 'Isaiah'], ['JER', 'Jeremiah'],
  ['LAM', 'Lamentations'], ['EZK', 'Ezekiel'], ['DAN', 'Daniel'], ['HOS', 'Hosea'],
  ['JOL', 'Joel'], ['AMO', 'Amos'], ['OBA', 'Obadiah'], ['JON', 'Jonah'],
  ['MIC', 'Micah'], ['NAM', 'Nahum'], ['HAB', 'Habakkuk'], ['ZEP', 'Zephaniah'],
  ['HAG', 'Haggai'], ['ZEC', 'Zechariah'], ['MAL', 'Malachi'], ['MAT', 'Matthew'],
  ['MRK', 'Mark'], ['LUK', 'Luke'], ['JHN', 'John'], ['ACT', 'Acts'],
  ['ROM', 'Romans'], ['1CO', '1 Corinthians'], ['2CO', '2 Corinthians'], ['GAL', 'Galatians'],
  ['EPH', 'Ephesians'], ['PHP', 'Philippians'], ['COL', 'Colossians'], ['1TH', '1 Thessalonians'],
  ['2TH', '2 Thessalonians'], ['1TI', '1 Timothy'], ['2TI', '2 Timothy'], ['TIT', 'Titus'],
  ['PHM', 'Philemon'], ['HEB', 'Hebrews'], ['JAS', 'James'], ['1PE', '1 Peter'],
  ['2PE', '2 Peter'], ['1JN', '1 John'], ['2JN', '2 John'], ['3JN', '3 John'],
  ['JUD', 'Jude'], ['REV', 'Revelation'],
];
const BOOK_NAME = new Map(BOOKS.map(([code, name]) => [code, name]));
const BOOK_ORDER = new Map(BOOKS.map(([code], i) => [code, i + 1]));

/** Strip USFM markup from one verse's text, leaving clean reading prose. */
function cleanVerseText(s) {
  // Footnotes, endnotes and cross-references are dropped whole (they carry
  // their own nested markers and digits; removing them first keeps the \c/\v
  // scan honest).
  s = s.replace(/\\(f|fe|x|ef|ex)\b[\s\S]*?\\\1\*/g, ' ');
  // Word/char attributes: |strong="H1254" (and any |key="val") up to the marker.
  s = s.replace(/\|[^\\\n]*?(?=\\)/g, '');
  // Closing then opening markers — keep the inner text, drop the tags
  // (\w* \add* \nd* \wj*, then \w \add \p \q1 \m …).
  s = s.replace(/\\\+?[a-z0-9]+\*/g, '');
  s = s.replace(/\\\+?[a-z0-9]+\b ?/g, '');
  // USFM typographic hints: ~ = non-breaking space, // = optional line break.
  s = s.replace(/~/g, ' ').replace(/\/\//g, ' ');
  // Literal pilcrows mark paragraph starts in some sources (KJV); not verse text.
  s = s.replace(/¶/g, ' ');
  // Any stray lone backslash, then collapse whitespace (also kills tabs/newlines
  // so the row is one clean TSV field).
  s = s.replace(/\\/g, ' ').replace(/\s+/g, ' ').trim();
  return s;
}

/** Parse one book's USFM into {chapter, verse, text} rows for the 66-book canon. */
function parseBook(raw) {
  const idMatch = raw.match(/^\\id\s+(\w+)/m);
  const code = idMatch ? idMatch[1].toUpperCase() : null;
  if (!code || !BOOK_NAME.has(code)) return null; // Apocrypha / front matter / glossary

  // Drop note spans before scanning, so no \fr "1:3" is mistaken for structure.
  const text = raw.replace(/\\(f|fe|x|ef|ex)\b[\s\S]*?\\\1\*/g, ' ');

  const rows = [];
  const re = /\\c\s+(\d+)|\\v\s+(\d+)([a-z]?(?:[-\u2013]\d+[a-z]?)?)/g;
  let m;
  let chap = 0;
  let open = null; // { verse, start }
  const flush = (endIdx) => {
    if (!open) return;
    const t = cleanVerseText(text.slice(open.start, endIdx));
    if (t) rows.push({ chapter: chap, verse: open.verse, text: t });
    open = null;
  };
  while ((m = re.exec(text))) {
    flush(m.index);
    if (m[1] !== undefined) {
      chap = Number(m[1]);
    } else {
      open = { verse: Number(m[2]), start: re.lastIndex };
    }
  }
  flush(text.length);
  return { code, name: BOOK_NAME.get(code), order: BOOK_ORDER.get(code), rows };
}

/** Read the human-readable licence line out of a bundle's copr.htm. */
function licenceOf(dir) {
  const p = join(dir, 'copr.htm');
  if (!existsSync(p)) return 'unknown';
  const txt = readFileSync(p, 'utf8').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  const m = txt.match(/(Public Domain|CC0[^.]*|Creative Commons[^.]*)/i);
  return m ? m[1].trim() : 'see copr.htm';
}

function main() {
  const [, , srcDir, outDb] = process.argv;
  if (!srcDir || !outDb) {
    console.error('usage: node scripts/build-bible-db.mjs <srcDir> <outDb>');
    process.exit(1);
  }

  const tsvRows = []; // id \t translation \t book_order \t book_name \t chapter \t verse \t text
  const report = { schemaVersion: SCHEMA_VERSION, translations: [] };
  let id = 0;

  for (const { id: tid, dir } of TRANSLATIONS) {
    const tdir = join(srcDir, dir);
    const files = readdirSync(tdir).filter((f) => /\.usfm$/i.test(f));
    const t = { id: tid, licence: licenceOf(tdir), books: 0, verses: 0, source: basename(tdir) };
    const perBook = [];
    for (const f of files.sort()) {
      const parsed = parseBook(readFileSync(join(tdir, f), 'utf8'));
      if (!parsed) continue;
      t.books += 1;
      t.verses += parsed.rows.length;
      perBook.push({ book: parsed.name, order: parsed.order, verses: parsed.rows.length, chapters: parsed.rows.at(-1)?.chapter ?? 0 });
      for (const r of parsed.rows) {
        tsvRows.push(`${id}\t${tid}\t${parsed.order}\t${parsed.name}\t${r.chapter}\t${r.verse}\t${r.text}`);
        id += 1;
      }
    }
    perBook.sort((a, b) => a.order - b.order);
    t.perBook = perBook;
    report.translations.push(t);
  }

  // Book metadata is taken from the first translation's per-book chapter counts.
  const base = report.translations.find((t) => t.id === 'KJV') ?? report.translations[0];
  const bookRows = base.perBook.map((b) => `${b.order}\t${b.book}\t${b.chapters}`);

  // --- Emit the database via the FTS5-capable system sqlite3 -----------------
  const work = mkdtempSync(join(tmpdir(), 'bibledb-'));
  const versesTsv = join(work, 'verses.tsv');
  const booksTsv = join(work, 'books.tsv');
  const sqlPath = join(work, 'build.sql');
  writeFileSync(versesTsv, tsvRows.join('\n') + '\n');
  writeFileSync(booksTsv, bookRows.join('\n') + '\n');

  const metaRows = [
    `schema_version|${SCHEMA_VERSION}`,
    `built_at|${new Date().toISOString().slice(0, 10)}`,
    `translations|${report.translations.map((t) => t.id).join(',')}`,
    ...report.translations.map((t) => `verses_${t.id}|${t.verses}`),
  ];

  const sql = `
PRAGMA journal_mode = DELETE;
PRAGMA page_size = 4096;
DROP TABLE IF EXISTS verse;
DROP TABLE IF EXISTS book;
DROP TABLE IF EXISTS chapter;
DROP TABLE IF EXISTS meta;
DROP TABLE IF EXISTS verse_fts;

CREATE TABLE verse (
  id INTEGER PRIMARY KEY,
  translation TEXT NOT NULL,
  book_order INTEGER NOT NULL,
  book_name TEXT NOT NULL,
  chapter INTEGER NOT NULL,
  verse INTEGER NOT NULL,
  text TEXT NOT NULL
);
CREATE TABLE book (book_order INTEGER PRIMARY KEY, name TEXT NOT NULL, chapters INTEGER NOT NULL);
-- Per-chapter reading metric, populated by \`npm run measure:reading\` (needs the
-- embedded fonts). Created empty here so a fresh build has the table; the
-- reading-metrics suite fails loudly if it is left empty after a rebuild.
CREATE TABLE chapter (
  translation TEXT NOT NULL,
  book_order INTEGER NOT NULL,
  chapter INTEGER NOT NULL,
  max_verse INTEGER NOT NULL,
  widest_word TEXT NOT NULL,
  widest_em REAL NOT NULL,
  PRIMARY KEY (translation, book_order, chapter)
);
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

.mode tabs
.import ${JSON.stringify(versesTsv).slice(1, -1)} verse
.import ${JSON.stringify(booksTsv).slice(1, -1)} book

${metaRows.map((r) => `INSERT INTO meta(key,value) VALUES(${r.split('|').map((x) => `'${x.replace(/'/g, "''")}'`).join(',')});`).join('\n')}

CREATE INDEX idx_verse_ref ON verse(translation, book_order, chapter, verse);

CREATE VIRTUAL TABLE verse_fts USING fts5(
  text,
  content='verse',
  content_rowid='id',
  tokenize='porter unicode61 remove_diacritics 2'
);
INSERT INTO verse_fts(rowid, text) SELECT id, text FROM verse;
INSERT INTO verse_fts(verse_fts) VALUES('optimize');

PRAGMA journal_mode = DELETE;
VACUUM;
`;
  writeFileSync(sqlPath, sql);

  if (existsSync(outDb)) rmSync(outDb);
  execFileSync('sqlite3', [outDb, `.read ${sqlPath}`], { stdio: ['ignore', 'inherit', 'inherit'] });
  rmSync(work, { recursive: true, force: true });

  // --- Report ---------------------------------------------------------------
  const totalVerses = report.translations.reduce((n, t) => n + t.verses, 0);
  console.log('\n=== Bible DB build report ===');
  for (const t of report.translations) {
    console.log(`${t.id}: ${t.books} books, ${t.verses} verses — licence: ${t.licence} (src ${t.source})`);
  }
  console.log(`TOTAL verses across translations: ${totalVerses}`);
  const sizeMB = (readFileSync(outDb).length / 1024 / 1024).toFixed(2);
  console.log(`Wrote ${outDb} (${sizeMB} MB)`);

  // Flag any book whose chapter/verse counts differ between translations.
  const byBook = new Map();
  for (const t of report.translations) {
    for (const b of t.perBook) {
      const e = byBook.get(b.book) ?? {};
      e[t.id] = b.verses;
      byBook.set(b.book, e);
    }
  }
  const mism = [...byBook.entries()].filter(([, e]) => new Set(Object.values(e)).size > 1);
  console.log(`\nBooks whose verse counts differ across translations (versification/combined verses): ${mism.length}`);
  for (const [book, e] of mism) console.log(`  ${book}: ${TRANSLATIONS.map((t) => `${t.id}=${e[t.id] ?? '-'}`).join(' ')}`);
}

main();
