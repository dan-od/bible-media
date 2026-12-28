-- Step 11, part 3: a connection must not be able to read another person's age.
--
-- is_minor was moved into the private schema (migration 7) so no client could probe
-- which account ids are minors. But profiles.date_of_birth is the very fact is_minor
-- computes, and profiles_read opens a profile to every accepted connection — so once
-- connections exist (this step), a connection could read date_of_birth straight off
-- the row and learn a minor's status, re-opening exactly what migration 7 closed.
--
-- Row-level security filters rows, not columns, so the fix is the author_public
-- pattern (migration 9): take SELECT away wholesale and hand back every column except
-- date_of_birth. A connection still reads the profile; the birth date is readable by
-- no client role. It is written only through create_profile (SECURITY DEFINER) and
-- read only by is_minor/may_message (also definer), so nothing a client does needs it.
--
-- The flow to connect and the decision to message therefore look identical whether the
-- other person is an adult or a minor: there is no age field, and no "can't be messaged"
-- state to read, until a guardian approval actually exists (may_message is unchanged).

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    -- anon has no auth.uid, so profiles_read already yields it nothing; drop the grant too.
    revoke select on profiles from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke select on profiles from authenticated;
    grant select (id, display_name, avatar_url, level, translation_id, created_at)
      on profiles to authenticated;
  end if;
end $$;
