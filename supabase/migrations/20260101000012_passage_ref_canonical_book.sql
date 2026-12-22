-- Step 10, MEDIUM (passage_refs): constrain the coordinate, keep it create-on-demand.
--
-- A passage ref is a verse coordinate, not text, so the claim still mints one for any
-- verse a reader stars -- the whole canon, no 31,000-row seed. What it must not do is
-- let a client write free text into a shared table: claim_passage_ref took book, chapter
-- and verse straight from the record and inserted them. So:
--
--   * book must be one of the 66 canonical names (seeded here, 66 rows, not the canon
--     itself). A client can address any verse and cannot store a single character of
--     free text.
--   * chapter and verse must be positive integers, and verse_end must not precede
--     verse_start.
--
-- This does NOT yet check that the chapter and verse exist in that book ("Psalm 151:1"
-- is still accepted). Once Step 8 lands per-book bounds, extend bible_books with them
-- and tighten the range check here against the book's real size.
--
-- The book names are the canonical spellings from src/data/search.ts (so "Psalms", not
-- "Psalm"): the one stored form. The app normalises every book to this spelling on the
-- way into a passage ref (src/data/search.ts canonicalBookName, used by the sync layer),
-- so a client never sends "Psalm" here. We do not rely on who reads passage_refs to keep
-- it clean; the data itself is constrained.

-- ---------------------------------------------------------------- the 66 canonical books
create table bible_books (
  ordinal int  primary key,
  name    text not null unique
);
insert into bible_books (ordinal, name) values
  (1,'Genesis'),(2,'Exodus'),(3,'Leviticus'),(4,'Numbers'),(5,'Deuteronomy'),
  (6,'Joshua'),(7,'Judges'),(8,'Ruth'),(9,'1 Samuel'),(10,'2 Samuel'),
  (11,'1 Kings'),(12,'2 Kings'),(13,'1 Chronicles'),(14,'2 Chronicles'),(15,'Ezra'),
  (16,'Nehemiah'),(17,'Esther'),(18,'Job'),(19,'Psalms'),(20,'Proverbs'),
  (21,'Ecclesiastes'),(22,'Song of Songs'),(23,'Isaiah'),(24,'Jeremiah'),(25,'Lamentations'),
  (26,'Ezekiel'),(27,'Daniel'),(28,'Hosea'),(29,'Joel'),(30,'Amos'),
  (31,'Obadiah'),(32,'Jonah'),(33,'Micah'),(34,'Nahum'),(35,'Habakkuk'),
  (36,'Zephaniah'),(37,'Haggai'),(38,'Zechariah'),(39,'Malachi'),(40,'Matthew'),
  (41,'Mark'),(42,'Luke'),(43,'John'),(44,'Acts'),(45,'Romans'),
  (46,'1 Corinthians'),(47,'2 Corinthians'),(48,'Galatians'),(49,'Ephesians'),(50,'Philippians'),
  (51,'Colossians'),(52,'1 Thessalonians'),(53,'2 Thessalonians'),(54,'1 Timothy'),(55,'2 Timothy'),
  (56,'Titus'),(57,'Philemon'),(58,'Hebrews'),(59,'James'),(60,'1 Peter'),
  (61,'2 Peter'),(62,'1 John'),(63,'2 John'),(64,'3 John'),(65,'Jude'),
  (66,'Revelation');

-- Reference data: readable by everyone, writable by no client (as the other reference
-- tables in migration 3).
alter table bible_books enable row level security;
create policy bible_books_read_all on bible_books for select using (true);
revoke insert, update, delete, truncate on bible_books from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke insert, update, delete, truncate on bible_books from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke insert, update, delete, truncate on bible_books from authenticated;
  end if;
end $$;

-- ---------------------------------------------------------------- constrained mint
create or replace function claim_passage_ref(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  b  text := btrim(p->>'book');
  c  int  := (p->>'chapter')::int;
  vs int  := (p->>'verse_start')::int;
  ve int  := (p->>'verse_end')::int;
  rid bigint;
begin
  if b is null or b = '' then raise exception 'bad passage book'; end if;
  if not exists (select 1 from bible_books where name = b) then
    raise exception 'unknown book: %', b;
  end if;
  if c is null or c < 1 or vs is null or vs < 1 or ve is null or ve < vs then
    raise exception 'bad passage range %:%-%', c, vs, ve;
  end if;
  insert into passage_refs (book, chapter, verse_start, verse_end) values (b, c, vs, ve)
    on conflict (book, chapter, verse_start, verse_end) do nothing;
  select r.id into rid from passage_refs r
   where r.book = b and r.chapter = c and r.verse_start = vs and r.verse_end = ve;
  return rid;
end $$;
