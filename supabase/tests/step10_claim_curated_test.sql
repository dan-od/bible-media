-- Step 10, MEDIUM: the claim resolves themes against the curated set and refuses to
-- create one. An unknown label rejects just its own record; the batch carries on.
--
-- Caller is profile A (11111111…, from the base suite). claim_records needs a
-- special-category consent, so record one first. The batch has a known theme
-- (Anxiety, seeded) and an unknown one (never seeded): one accepted, one rejected,
-- and no themes row is created for the unknown label.

insert into consents (user_id, kind, version)
  values ('11111111-1111-1111-1111-111111111111', 'special_category', '1')
  on conflict do nothing;

select expect_count('claim accepts the curated theme',
  '11111111-1111-1111-1111-111111111111',
  $q$ select jsonb_array_length(
        (claim_records('[
          {"kind":"tuned","client_id":"b0000000-0000-4000-8000-000000000001","label":"Anxiety"},
          {"kind":"tuned","client_id":"b0000000-0000-4000-8000-000000000002","label":"No Such Theme"}
        ]'::jsonb, null)) -> 'accepted')::int $q$, 1);

select expect_count('claim rejects an unknown theme label',
  '11111111-1111-1111-1111-111111111111',
  $q$ select jsonb_array_length(
        (claim_records('[
          {"kind":"tuned","client_id":"b0000000-0000-4000-8000-000000000001","label":"Anxiety"},
          {"kind":"tuned","client_id":"b0000000-0000-4000-8000-000000000002","label":"No Such Theme"}
        ]'::jsonb, null)) -> 'rejected')::int $q$, 1);

select expect_count('an unknown theme label is never created',
  '11111111-1111-1111-1111-111111111111',
  'select count(*)::int from themes where slug = ''no-such-theme''', 0);

select expect_count('the curated theme was actually tuned',
  '11111111-1111-1111-1111-111111111111',
  'select count(*)::int from tuned_themes t join themes h on h.id = t.theme_id
     where t.user_id = ''11111111-1111-1111-1111-111111111111'' and h.slug = ''anxiety''', 1);

-- passage_refs stays create-on-demand but is constrained to a canonical coordinate:
-- any real verse is minted, a non-canonical book or non-positive range is rejected,
-- and a rejected record writes nothing.
select expect_count('claim mints a ref for a canonical verse',
  '11111111-1111-1111-1111-111111111111',
  $q$ select jsonb_array_length((claim_records('[{"kind":"star",
        "client_id":"b0000000-0000-4000-8000-000000000010",
        "passage":{"book":"Psalms","chapter":23,"verse_start":1,"verse_end":1}}]'::jsonb, null))
        -> 'accepted')::int $q$, 1);
select expect_count('the canonical star landed in passage_refs as "Psalms"',
  '11111111-1111-1111-1111-111111111111',
  'select count(*)::int from passage_refs
     where book = ''Psalms'' and chapter = 23 and verse_start = 1 and verse_end = 1', 1);
select expect_count('claim rejects a non-canonical book spelling ("Psalm")',
  '11111111-1111-1111-1111-111111111111',
  $q$ select jsonb_array_length((claim_records('[{"kind":"star",
        "client_id":"b0000000-0000-4000-8000-000000000011",
        "passage":{"book":"Psalm","chapter":23,"verse_start":1,"verse_end":1}}]'::jsonb, null))
        -> 'rejected')::int $q$, 1);
select expect_count('claim rejects a made-up book',
  '11111111-1111-1111-1111-111111111111',
  $q$ select jsonb_array_length((claim_records('[{"kind":"star",
        "client_id":"b0000000-0000-4000-8000-000000000012",
        "passage":{"book":"Totally Fake Book","chapter":1,"verse_start":1,"verse_end":1}}]'::jsonb, null))
        -> 'rejected')::int $q$, 1);
select expect_count('claim rejects a non-positive chapter',
  '11111111-1111-1111-1111-111111111111',
  $q$ select jsonb_array_length((claim_records('[{"kind":"star",
        "client_id":"b0000000-0000-4000-8000-000000000013",
        "passage":{"book":"Psalms","chapter":0,"verse_start":1,"verse_end":1}}]'::jsonb, null))
        -> 'rejected')::int $q$, 1);
select expect_count('a rejected passage writes nothing to passage_refs',
  '11111111-1111-1111-1111-111111111111',
  'select count(*)::int from passage_refs where book in (''Psalm'', ''Totally Fake Book'')', 0);
