-- Step 8 (per-book bounds): claim_passage_ref now mints a ref only for a
-- coordinate the canon actually carries. A verse that exists is accepted; a
-- chapter past the book ("Psalm 151") or a verse past the chapter ("Psalm
-- 23:100") is rejected, and a rejected record writes nothing. The bounds live
-- in bible_books.chapters and bible_chapters (seeded by migration 13 from the
-- bundled text).
--
-- Caller is profile A (11111111…, from the base suite); claim_records needs a
-- special-category consent, so ensure one first.

insert into consents (user_id, kind, version)
  values ('11111111-1111-1111-1111-111111111111', 'special_category', '1')
  on conflict do nothing;

-- The bounds data landed.
select expect_count('Psalms is seeded with 150 chapters',
  '11111111-1111-1111-1111-111111111111',
  'select chapters::int from bible_books where name = ''Psalms''', 150);
select expect_count('Psalm 119 is seeded with 176 verses',
  '11111111-1111-1111-1111-111111111111',
  'select verse_count::int from bible_chapters c join bible_books b on b.ordinal = c.book_ordinal
     where b.name = ''Psalms'' and c.chapter = 119', 176);

-- A coordinate that exists is minted.
select expect_count('claim mints a ref for a verse that exists (Psalm 119:176)',
  '11111111-1111-1111-1111-111111111111',
  $q$ select jsonb_array_length((claim_records('[{"kind":"star",
        "client_id":"b0000000-0000-4000-8000-000000000020",
        "passage":{"book":"Psalms","chapter":119,"verse_start":176,"verse_end":176}}]'::jsonb, null))
        -> 'accepted')::int $q$, 1);
select expect_count('the in-bounds star landed in passage_refs',
  '11111111-1111-1111-1111-111111111111',
  'select count(*)::int from passage_refs
     where book = ''Psalms'' and chapter = 119 and verse_start = 176 and verse_end = 176', 1);

-- A chapter past the book is rejected ("Psalm 151" — there is no 151st psalm).
select expect_count('claim rejects a chapter past the book (Psalm 151:1)',
  '11111111-1111-1111-1111-111111111111',
  $q$ select jsonb_array_length((claim_records('[{"kind":"star",
        "client_id":"b0000000-0000-4000-8000-000000000021",
        "passage":{"book":"Psalms","chapter":151,"verse_start":1,"verse_end":1}}]'::jsonb, null))
        -> 'rejected')::int $q$, 1);

-- A verse past the chapter is rejected ("Psalm 23:100" — Psalm 23 has 6 verses).
select expect_count('claim rejects a verse past the chapter (Psalm 23:100)',
  '11111111-1111-1111-1111-111111111111',
  $q$ select jsonb_array_length((claim_records('[{"kind":"star",
        "client_id":"b0000000-0000-4000-8000-000000000022",
        "passage":{"book":"Psalms","chapter":23,"verse_start":100,"verse_end":100}}]'::jsonb, null))
        -> 'rejected')::int $q$, 1);

-- A verse range that overruns the chapter bound is rejected (Psalm 23:5-100).
select expect_count('claim rejects a range past the chapter bound (Psalm 23:5-100)',
  '11111111-1111-1111-1111-111111111111',
  $q$ select jsonb_array_length((claim_records('[{"kind":"star",
        "client_id":"b0000000-0000-4000-8000-000000000023",
        "passage":{"book":"Psalms","chapter":23,"verse_start":5,"verse_end":100}}]'::jsonb, null))
        -> 'rejected')::int $q$, 1);

-- Nothing out of bounds reached the shared table.
select expect_count('a rejected out-of-bounds passage writes nothing',
  '11111111-1111-1111-1111-111111111111',
  'select count(*)::int from passage_refs
     where book = ''Psalms'' and (chapter = 151 or (chapter = 23 and verse_end = 100))', 0);
