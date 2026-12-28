-- Step 11, part 2: invite codes. People are found by a code handed to them, never by
-- a name, handle, directory or search. This is the first time two real accounts meet
-- through the app, so the code system is hardened from the database outward.
--
-- Design:
--   * Server-generated, high entropy (~49 bits), from an alphabet with no look-alike
--     characters, not sequential and not derived from the user id.
--   * Single use: the first redeemer wins, claimed atomically; the row then carries who
--     redeemed it and when.
--   * Short expiry (24h) and revocable by its creator.
--   * Redemption is rate-limited in the database as a PROGRESSIVE DELAY: the first few
--     wrong codes cost nothing, then each further one waits a little longer, so a human
--     mistype never notices but a script crawls to a halt. Generous ceilings sit on top
--     (20 failures / 15 min, 50 / 24h), enforced per account AND per IP separately, so a
--     fresh account cannot reset the limit. A successful redemption clears the counter.
--     An account is never locked permanently — every window rolls.
--   * A wrong code, an expired code, a used code and a revoked code return the SAME
--     thing. Redemption never confirms that a code exists or how many are outstanding.
--
-- Redemption creates a PENDING connection whose requester is the redeemer; the code's
-- owner — "the person asked" — accepts it with accept_connection (migration 14). The
-- owner confirms the real redeemer, which is what defends a code that leaked or was
-- screenshotted into a group chat. The flow is identical whether either party is a
-- minor: nothing here reads age, and messaging stays gated by may_message.
--
-- A Finder interface (sync/finder on the client) wraps "find a person"; this code
-- redemption is its first implementation, with QR able to become a second later.

-- ---------------------------------------------------------------- tables
create table connection_invites (
  id          bigserial primary key,
  owner_id    uuid not null references profiles(id) on delete cascade,
  code        text not null unique,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  redeemed_by uuid references profiles(id) on delete set null,
  redeemed_at timestamptz
);
create index on connection_invites (owner_id, created_at desc);
alter table connection_invites enable row level security;

-- The owner may read their own codes to show and manage them. Nobody else can read a
-- row at all: that is what stops a code, or a count of outstanding codes, leaking.
-- Every write is through a function below (no insert/update/delete policy exists).
create policy connection_invites_own_read on connection_invites for select
  using (owner_id = auth.uid());

-- Every redemption attempt, for the rate limiter. account_id is the signed-in redeemer;
-- ip is the client address (best-effort, from the gateway). No policy: only the
-- SECURITY DEFINER functions below read or write it, and SELECT is revoked from clients
-- outright so even a future RLS slip cannot turn it into a who-tried-what log.
create table redemption_attempts (
  id           bigserial primary key,
  account_id   uuid references profiles(id) on delete cascade,
  ip           inet,
  succeeded    boolean not null,
  attempted_at timestamptz not null default now()
);
create index on redemption_attempts (account_id, attempted_at desc) where not succeeded;
create index on redemption_attempts (ip, attempted_at desc) where not succeeded;
alter table redemption_attempts enable row level security;

-- ---------------------------------------------------------------- client ip
-- The client address, best-effort, from PostgREST's request headers. Supabase's
-- gateway sets x-forwarded-for to the real client chain; the first hop is the client.
-- A client can append to the header but not forge the gateway's leading entry, so this
-- is good enough for a rate-limit key, never for authorization. Any malformed value
-- yields null (the limiter then falls back to the per-account key) and never raises.
-- Lives in private: no client may call it.
create function private._client_ip() returns inet
language plpgsql stable set search_path = private, public as $$
declare raw text; first text;
begin
  raw := current_setting('request.headers', true);
  if raw is null or raw = '' then return null; end if;
  first := btrim(split_part((raw::json ->> 'x-forwarded-for'), ',', 1));
  if first = '' then return null; end if;
  return first::inet;
exception when others then
  return null;
end $$;

-- ---------------------------------------------------------------- rate decision
-- The whole limiter as a pure read of the attempt history, so it can be tested against
-- seeded history without any real waiting. Returns whether to refuse outright (a
-- ceiling is hit) and how many seconds to wait first. Both keys — account and IP — are
-- measured and the worse one governs, so a new account on the same IP inherits the IP's
-- recent failures. Only failures count; a success clears them.
create function private.redeem_rate_decision(p_account uuid, p_ip inet)
returns table (blocked boolean, delay_seconds int)
language plpgsql stable security definer set search_path = private, public as $$
declare a15 int; i15 int; a24 int; i24 int; f int;
begin
  select count(*) into a15 from redemption_attempts
    where not succeeded and account_id = p_account and attempted_at > now() - interval '15 minutes';
  select count(*) into i15 from redemption_attempts
    where not succeeded and p_ip is not null and ip = p_ip and attempted_at > now() - interval '15 minutes';
  select count(*) into a24 from redemption_attempts
    where not succeeded and account_id = p_account and attempted_at > now() - interval '24 hours';
  select count(*) into i24 from redemption_attempts
    where not succeeded and p_ip is not null and ip = p_ip and attempted_at > now() - interval '24 hours';

  blocked := greatest(a15, i15) >= 20 or greatest(a24, i24) >= 50;
  -- First 5 failures in the 15-minute window are free; then 2s, 4s, 8s, 16s, capped 30s.
  f := greatest(a15, i15);
  delay_seconds := case when f < 5 then 0 else least(30, (2 ^ (f - 4))::int) end;
  return next;
end $$;

-- ---------------------------------------------------------------- create
-- Mints a code for the caller. The alphabet omits 0/O/1/I/L so a handed-over code is
-- unambiguous; ten characters give ~49 bits, drawn from gen_random_bytes with rejection
-- sampling so every character is uniform (no modulo bias). A modest cap on outstanding
-- codes keeps the space sparse and bounds abuse.
-- extensions is on the path for gen_random_bytes: Supabase keeps pgcrypto there, while
-- bare Postgres installs it into public (the missing schema is simply skipped there).
create function create_connection_invite() returns jsonb
language plpgsql security definer set search_path = public, extensions, auth as $$
declare
  me       uuid := auth.uid();
  alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';  -- 31 chars, no look-alikes
  n        int  := length(alphabet);
  code     text;
  ch       int;
  i        int;
  ttl      interval := interval '24 hours';
  exp      timestamptz;
  new_id   bigint;
begin
  if me is null then raise exception 'create_connection_invite: not signed in'; end if;
  if not exists (select 1 from profiles where id = me) then
    raise exception 'create_connection_invite: no profile';
  end if;
  if (select count(*) from connection_invites
        where owner_id = me and redeemed_at is null and expires_at > now()) >= 10 then
    raise exception 'create_connection_invite: too many codes are already open; revoke one first';
  end if;

  exp := now() + ttl;
  loop
    code := '';
    for i in 1..10 loop
      loop
        ch := get_byte(gen_random_bytes(1), 0);   -- 0..255
        exit when ch < (256 - (256 % n));          -- reject the biased tail (248..255)
      end loop;
      code := code || substr(alphabet, (ch % n) + 1, 1);
    end loop;
    begin
      insert into connection_invites (owner_id, code, expires_at)
        values (me, code, exp) returning id into new_id;
      exit;
    exception when unique_violation then
      -- astronomically rare; draw another code
    end;
  end loop;

  return jsonb_build_object('code', code, 'expires_at', exp, 'invite_id', new_id);
end $$;

-- ---------------------------------------------------------------- revoke
-- The creator revokes an unredeemed code by removing it; it then reads exactly like a
-- code that never existed. Only the caller's own codes.
create function revoke_connection_invite(p_invite_id bigint) returns boolean
language plpgsql security definer set search_path = public, auth as $$
declare me uuid := auth.uid(); gone int;
begin
  if me is null then raise exception 'revoke_connection_invite: not signed in'; end if;
  with d as (delete from connection_invites where id = p_invite_id and owner_id = me returning 1)
  select count(*) into gone from d;
  return gone > 0;
end $$;

-- ---------------------------------------------------------------- redeem
-- Redeems a code into a pending connection. Returns a result object rather than raising
-- for an ordinary bad code, so the recorded attempt commits (a raised exception would
-- roll the whole call back and the rate limiter would never see the failure):
--   { status: 'pending' | 'accepted', connection_id, already }  — success
--   { status: 'own_code' }                                       — your own code
--   { status: 'failed' }                                         — everything else,
--       indistinguishable: wrong, expired, used, revoked, blocked, or rate-ceilinged.
create function redeem_connection_invite(p_code text) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare
  me       uuid := auth.uid();
  ip       inet := private._client_ip();
  norm     text;
  d        record;
  inv      record;
  lo       uuid; hi uuid;
  existing record;
  conn_id  bigint;
begin
  if me is null then raise exception 'redeem_connection_invite: not signed in'; end if;
  if not exists (select 1 from profiles where id = me) then
    raise exception 'redeem_connection_invite: no profile';
  end if;

  norm := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');

  select * into d from private.redeem_rate_decision(me, ip);
  if d.blocked then
    insert into redemption_attempts (account_id, ip, succeeded) values (me, ip, false);
    return jsonb_build_object('status', 'failed');
  end if;
  -- The wait depends only on prior failures, never on this code, so its timing cannot
  -- reveal whether the code exists.
  if d.delay_seconds > 0 then perform pg_sleep(d.delay_seconds); end if;

  -- Claim it single-use and race-safe: only an unredeemed, unexpired code wins.
  update connection_invites
     set redeemed_by = me, redeemed_at = now()
   where code = norm and norm <> '' and redeemed_at is null and expires_at > now()
   returning * into inv;
  if not found then
    insert into redemption_attempts (account_id, ip, succeeded) values (me, ip, false);
    return jsonb_build_object('status', 'failed');
  end if;

  if inv.owner_id = me then
    update connection_invites set redeemed_by = null, redeemed_at = null where id = inv.id;
    return jsonb_build_object('status', 'own_code');
  end if;

  lo := least(me, inv.owner_id);
  hi := greatest(me, inv.owner_id);
  select * into existing from connections where user_low = lo and user_high = hi;
  if found then
    if existing.status = 'blocked' then
      -- Never resurrect or reveal a blocked relationship; release the code, record a failure.
      update connection_invites set redeemed_by = null, redeemed_at = null where id = inv.id;
      insert into redemption_attempts (account_id, ip, succeeded) values (me, ip, false);
      return jsonb_build_object('status', 'failed');
    end if;
    perform private._clear_redeem_failures(me, ip);
    insert into redemption_attempts (account_id, ip, succeeded) values (me, ip, true);
    return jsonb_build_object('status', existing.status::text, 'connection_id', existing.id, 'already', true);
  end if;

  insert into connections (user_low, user_high, status, requested_by)
    values (lo, hi, 'pending', me) returning id into conn_id;
  perform private._clear_redeem_failures(me, ip);
  insert into redemption_attempts (account_id, ip, succeeded) values (me, ip, true);
  return jsonb_build_object('status', 'pending', 'connection_id', conn_id, 'already', false);
end $$;

-- A success clears the recent failures for both keys, so one good redemption resets the
-- progressive delay for the account and its IP.
create function private._clear_redeem_failures(p_account uuid, p_ip inet) returns void
language sql security definer set search_path = private, public as $$
  delete from redemption_attempts
   where not succeeded
     and attempted_at > now() - interval '15 minutes'
     and (account_id = p_account or (p_ip is not null and ip = p_ip));
$$;

-- ---------------------------------------------------------------- grants
-- The private helpers are created fresh in this schema, so (unlike the migration-7
-- helpers) they still carry PUBLIC's default EXECUTE. Take it away: only the definer
-- functions above, running as their owner, call them. The client guard would otherwise
-- flag them as reachable.
revoke execute on function private._client_ip() from public;
revoke execute on function private.redeem_rate_decision(uuid, inet) from public;
revoke execute on function private._clear_redeem_failures(uuid, inet) from public;

revoke execute on function create_connection_invite() from public;
revoke execute on function revoke_connection_invite(bigint) from public;
revoke execute on function redeem_connection_invite(text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke execute on function create_connection_invite() from anon;
    revoke execute on function revoke_connection_invite(bigint) from anon;
    revoke execute on function redeem_connection_invite(text) from anon;
    revoke select on connection_invites, redemption_attempts from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function create_connection_invite() to authenticated;
    grant execute on function revoke_connection_invite(bigint) to authenticated;
    grant execute on function redeem_connection_invite(text) to authenticated;
    -- The owner reads their own codes (RLS limits the rows); the attempt log is never
    -- client-readable.
    revoke select on redemption_attempts from authenticated;
    -- Only functions mutate these tables; no client writes them directly.
    revoke insert, update, delete on connection_invites, redemption_attempts from authenticated;
  end if;
end $$;
