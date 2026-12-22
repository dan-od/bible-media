-- Step 10, MEDIUM: the claim path must not write the curated theme taxonomy.
--
-- claim_records (migration 3) accepts a situation or tuned record carrying a theme
-- *label*, and claim_theme inserted a new themes row for any label it had not seen.
-- themes is globally readable (reference-table read policy, migration 3), so a
-- signed-in attacker could inject arbitrary rows into the shared taxonomy -- spam
-- labels visible to everyone -- straight past the client write-lockdown, because the
-- insert ran inside a SECURITY DEFINER function, not as the caller.
--
-- Themes are a set we author. A client resolves against it and never adds to it:
-- claim_theme now looks the label up by slug and RAISES on an unknown one. In
-- claim_records each record is applied inside its own BEGIN/EXCEPTION, so an unknown
-- theme rejects just that record -- it comes back under "rejected" with the offending
-- label in the detail -- and the rest of the batch still applies. Nothing is created.
--
-- The curated set is seeded below: the "what's on your heart" chips (HEART_THEMES)
-- and every theme tag the curated passages carry -- exactly the labels the client can
-- send as a situation or a tuned theme. Resolution is by slug, so stored label casing
-- does not matter. Idempotent (on conflict do nothing), so it is safe to re-run and
-- it keeps any theme a previous build already created.
--
-- passage_refs is deliberately NOT locked to a seeded set. A passage ref is a verse
-- coordinate, not authored content: a reader may star any verse in the Bible (the
-- step-7 claim test itself stars Psalm 23:1, outside the twelve curated passages, and
-- step 8 opens the whole canon to starring). An orphan ref is never surfaced -- the
-- feed and theme search run through passage_themes, which clients cannot write -- so
-- the exposure is catalogue bloat, not visible content. claim_passage_ref keeps
-- creating valid coordinates on demand; its book/chapter/verse sanity checks stay.
-- (Locking it down would need the whole canon seeded and the book-name split between
-- the curated passages' "Psalm" and step 8's "Psalms" resolved first.)

-- ---------------------------------------------------------------- curated themes
insert into themes (slug, label) values
  ('a-breakup',    'A breakup'),
  ('anxiety',      'Anxiety'),
  ('contentment',  'Contentment'),
  ('courage',      'Courage'),
  ('discipline',   'Discipline'),
  ('faith-doubts', 'Faith doubts'),
  ('fear',         'Fear'),
  ('grief',        'Grief'),
  ('hope',         'Hope'),
  ('loneliness',   'Loneliness'),
  ('money',        'Money'),
  ('new-job',      'New job'),
  ('peace',        'Peace'),
  ('provision',    'Provision'),
  ('purpose',      'Purpose'),
  ('strength',     'Strength'),
  ('thankful',     'Thankful'),
  ('waiting',      'Waiting'),
  ('weariness',    'Weariness'),
  ('worry',        'Worry')
on conflict (slug) do nothing;

-- ---------------------------------------------------------------- resolve, never create
create or replace function claim_theme(p_label text) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  l      text := btrim(p_label);
  v_slug text;
  tid    bigint;
begin
  if l is null or l = '' or length(l) > 60 then raise exception 'bad theme label'; end if;
  v_slug := trim(both '-' from regexp_replace(lower(l), '[^a-z0-9]+', '-', 'g'));
  if v_slug = '' then raise exception 'bad theme label'; end if;
  -- Resolve against the curated set only. An unknown label is rejected, not created;
  -- the caller (claim_records) turns this into a per-record rejection.
  select t.id into tid from themes t where t.slug = v_slug;
  if tid is null then
    raise exception 'unknown theme: %', l;
  end if;
  return tid;
end $$;
