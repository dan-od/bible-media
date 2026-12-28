-- Step 11, part 1: the three things owed before circles ship (DATA_MODEL.md,
-- "Before circles ship"). Accepting a connection, and confirming circle notes.
--
-- Until now no client could make a connection 'accepted' (migration 6): any signed-in
-- stranger could otherwise write themselves an accepted connection to anyone and read
-- their circle notes. Accepting is restored here as a function that only the person
-- who did NOT start the request may call, verified against auth.uid() — never against
-- anything the client passes. The client passes only which row to accept; who the
-- caller is comes from the token.
--
-- Creation also moves off the client entirely. Discovery is by invite code only
-- (migration 15), so there is no legitimate way for a client to name a stranger and
-- insert a pending row; the direct INSERT path was only ever request spam (security
-- review LOW-4). Clients may still block and remove their own connections; a pending
-- row is created only by redeeming a code (a SECURITY DEFINER function).
--
-- Circle notes were marked "My circle" since step 5 and copied to the server by the
-- claim (step 7), every one of them before the person had a circle to show anything
-- to. Turning circles on must not make any of them visible by itself. A note marked
-- 'circle' is visible to a connection only once its owner has confirmed it; the read
-- policy enforces this, so an unconfirmed note stays invisible even if a client asks
-- for it directly.

-- ---------------------------------------------------------------- who asked
-- requested_by records who started a pending request, so the other party — and only
-- the other party — can accept it. SET NULL on delete, like the other authorship FKs
-- (decisions migration): a deleted account leaves the row, not a dangling id.
alter table connections add column requested_by uuid references profiles(id) on delete set null;

-- ---------------------------------------------------------------- connection policies
-- No client INSERT path: a pending connection is created only by redeeming an invite
-- code (migration 15, SECURITY DEFINER). Accepting is accept_connection() below.
-- Clients keep two direct powers over a connection they are part of: blocking it and
-- removing it. Neither can reach 'accepted'.
drop policy connections_ask on connections;
drop policy connections_change on connections;
-- connections_read (participant) and connections_remove (participant) are kept as-is.

create policy connections_block on connections for update
  using (auth.uid() in (user_low, user_high))
  with check (auth.uid() in (user_low, user_high) and status = 'blocked');

-- Only the invited party accepts, checked against auth.uid(). The connection id names
-- the row; it never establishes identity. SECURITY DEFINER so it can write 'accepted'
-- (no policy allows that), but it refuses unless the caller is the participant who did
-- not start the request, and the request is still pending.
create function accept_connection(p_connection_id bigint) returns boolean
language plpgsql security definer set search_path = public, auth as $$
declare
  me uuid := auth.uid();
  c  connections%rowtype;
begin
  if me is null then raise exception 'accept_connection: not signed in'; end if;
  select * into c from connections where id = p_connection_id;
  if not found then raise exception 'accept_connection: no such request'; end if;
  if me <> c.user_low and me <> c.user_high then
    raise exception 'accept_connection: not your connection';
  end if;
  if c.requested_by is not distinct from me then
    raise exception 'accept_connection: the one who asked cannot accept their own request';
  end if;
  if c.status <> 'pending' then
    raise exception 'accept_connection: only a pending request can be accepted';
  end if;
  update connections set status = 'accepted' where id = p_connection_id;
  return true;
end $$;

-- ---------------------------------------------------------------- circle note gate
-- Null until the owner confirms the note may be shown to connections. Existing circle
-- notes (claimed before circles) are null, so they are invisible to connections until
-- the owner confirms them. The claim (claim_records) never sets this, so a note copied
-- from a phone — old or new — arrives unconfirmed; the app confirms a note the person
-- deliberately marks "My circle" now, and the first-connection flow confirms (or not)
-- the backlog.
alter table notes add column circle_confirmed_at timestamptz;

-- A circle note reaches a connection only when confirmed. is_connected lives in the
-- private schema since migration 7; name it qualified so this policy resolves it (it
-- is then held by id, and runs for the signed-in role without private being reachable).
drop policy notes_read on notes;
create policy notes_read on notes for select
  using (user_id = auth.uid()
         or (visibility = 'circle'
             and circle_confirmed_at is not null
             and private.is_connected(auth.uid(), user_id)));

-- The owner confirms specific circle notes (by their client id), choosing which the
-- circle may see. Only ever the caller's own rows (user_id = auth.uid()); a connection
-- cannot confirm someone else's note, here or by a direct write (notes_write is
-- own-rows-only). Idempotent: an already-confirmed note keeps its first confirmation.
create function confirm_circle_notes(p_client_ids uuid[]) returns int
language plpgsql security definer set search_path = public, auth as $$
declare me uuid := auth.uid(); n int;
begin
  if me is null then raise exception 'confirm_circle_notes: not signed in'; end if;
  if p_client_ids is null then return 0; end if;
  with done as (
    update notes set circle_confirmed_at = coalesce(circle_confirmed_at, now())
     where user_id = me and visibility = 'circle' and client_id = any (p_client_ids)
    returning 1)
  select count(*) into n from done;
  return n;
end $$;

-- ---------------------------------------------------------------- grants
revoke execute on function accept_connection(bigint) from public;
revoke execute on function confirm_circle_notes(uuid[]) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke execute on function accept_connection(bigint) from anon;
    revoke execute on function confirm_circle_notes(uuid[]) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function accept_connection(bigint) to authenticated;
    grant execute on function confirm_circle_notes(uuid[]) to authenticated;
  end if;
end $$;
