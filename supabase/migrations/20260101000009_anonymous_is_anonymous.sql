-- Step 10, HIGH: anonymous means anonymous, at the column level.
--
-- Row-level security filters ROWS, never COLUMNS. The three tables that let a
-- member post anonymously -- discussions, discussion_replies, prayer_requests --
-- each carry author_id, and the app reads the anonymous ones back through
-- security_invoker views that null author_id out. But Supabase grants SELECT on
-- every column of every table to the signed-in role, and nothing revoked it, so a
-- group member could skip the view and read author_id straight off the base table:
--
--   select author_id, is_anonymous from prayer_requests where group_id = $mine;
--
-- The view hid the author; the base table handed it over. This closes that.
--
--   * author_public: a generated column that is author_id when the row is public
--     and null when it is anonymous. Generated (not a trigger): a client can never
--     set it, it recomputes whenever is_anonymous or author_id changes -- including
--     when deleting an account nulls author_id through the ON DELETE SET NULL FK --
--     and it cannot drift from the rule the way a trigger body can.
--   * The masking views now read author_public, so they no longer touch author_id
--     at all (they are security_invoker; a view that named author_id would need the
--     caller to hold SELECT on it, which is exactly what we are removing).
--   * SELECT on each base table is revoked and re-granted column by column, every
--     column EXCEPT author_id. The signed-in role can still read the row and the
--     publishable author; the private author_id is unreadable to it.
--
-- INSERT is untouched: the signed-in role keeps table-level INSERT (gated by the
-- *_insert policies, which still require author_id = auth.uid()), so a member still
-- writes their own author_id; they just cannot read anyone's back.
--
-- discussions has no masking view and does not need one -- it is read straight from
-- the base table -- but it does have a settable is_anonymous, so an anonymous
-- question is possible and its author must be hidden the same way. It gets the
-- column and the grant, not a view.
--
-- backend/client_guard.sql fails if any is_anonymous table ever exposes author_id
-- to a client role again (the read-surface check added in this step).

-- ---------------------------------------------------------------- author_public
alter table discussions
  add column author_public uuid
  generated always as (case when is_anonymous then null else author_id end) stored;

alter table discussion_replies
  add column author_public uuid
  generated always as (case when is_anonymous then null else author_id end) stored;

alter table prayer_requests
  add column author_public uuid
  generated always as (case when is_anonymous then null else author_id end) stored;

-- ---------------------------------------------------------------- views
-- Both read author_public now and never name author_id. CREATE OR REPLACE keeps the
-- output column list identical (author_id is still the column name the API serves;
-- its value is now the publishable one), so nothing downstream changes shape.
create or replace view v_discussion_replies with (security_invoker = true) as
  select r.id, r.discussion_id, r.body, r.clarified_by, r.clarified_at, r.created_at,
         r.is_anonymous,
         r.author_public as author_id
  from discussion_replies r;

create or replace view v_prayer_requests with (security_invoker = true) as
  select p.id, p.group_id, p.body, p.visibility, p.answered_at, p.testimony,
         p.last_update_at, p.created_at, p.is_anonymous,
         p.author_public as author_id,
         p.prayed_count,
         exists (select 1 from prayer_prayed pp
                 where pp.request_id = p.id and pp.user_id = auth.uid()) as i_prayed
  from prayer_requests p;

-- ---------------------------------------------------------------- column grants
-- Take SELECT away wholesale, then hand back every column but author_id. anon is
-- not re-granted: RLS already blocks it from these group tables (it has no auth.uid),
-- and it never needs to read them.
do $$
declare
  has_anon boolean := exists (select 1 from pg_roles where rolname = 'anon');
  has_auth boolean := exists (select 1 from pg_roles where rolname = 'authenticated');
begin
  if has_anon then
    revoke select on discussions, discussion_replies, prayer_requests from anon;
  end if;
  if has_auth then
    revoke select on discussions, discussion_replies, prayer_requests from authenticated;
    grant select (id, group_id, chapter, question, is_anonymous, created_at, author_public)
      on discussions to authenticated;
    grant select (id, discussion_id, is_anonymous, body, clarified_by, clarified_at,
                  created_at, author_public)
      on discussion_replies to authenticated;
    grant select (id, group_id, is_anonymous, body, visibility, answered_at, testimony,
                  last_update_at, created_at, prayed_count, author_public)
      on prayer_requests to authenticated;
  end if;
end $$;
