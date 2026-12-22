-- Step 10, LOW: scope the audit-log deletion to the account being deleted.
--
-- delete_user (migration 8) also clears auth.audit_log_entries for the person, since
-- those rows repeat the email and record IP addresses and have no foreign key to
-- cascade. It matched them two ways:
--   payload ->> 'actor_id' = uid                              -- the account, exactly
--   strpos(lower(payload::text), lower(email)) > 0            -- the email, anywhere
-- The second is a substring search over the whole JSON of every audit row, so it
-- would also delete another account's entries whenever this email appears inside
-- them -- an invite the person sent, a shared device, or simply one address being a
-- substring of another ('an@x.co' inside 'dan@x.com'). One person deleting their
-- account could erase audit history belonging to others.
--
-- GoTrue writes the email into known fields, so match those by equality instead of
-- scanning the serialized row: actor_username is the actor's email, and traits
-- carries user_email on the events that have it. Still case-insensitive, still inside
-- the same transaction (if anything fails, nothing is deleted), and still removes the
-- person's own email-bearing rows -- just no longer anyone else's.

create or replace function delete_user(uid uuid) returns boolean
language plpgsql security definer set search_path = public, auth as $$
declare
  v_email text;
begin
  if uid is null or uid is distinct from auth.uid() then
    raise exception 'you may only delete your own account';
  end if;
  select email into v_email from auth.users where id = uid;
  delete from auth.users where id = uid;
  delete from auth.audit_log_entries a
   where a.payload ->> 'actor_id' = uid::text
      or (v_email is not null
          and (lower(a.payload ->> 'actor_username') = lower(v_email)
               or lower(a.payload -> 'traits' ->> 'user_email') = lower(v_email)));
  return true;
end $$;
