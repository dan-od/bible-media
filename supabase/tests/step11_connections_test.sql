-- Step 11: invite codes, redemption rate limiting, and the confidentiality proofs.
-- Runs after the base suite, inheriting its harness (results, expect_*) and its read
-- surface (the base suite re-asserts every column lockdown the blanket grant undoes).

-- ---------------------------------------------------------------- helpers
-- Call a client RPC as a given account, from a given IP, the way PostgREST would:
-- authenticated role, jwt subject set, x-forwarded-for set. Returns the result status.
-- set_config(...,true) is local to this one function-call transaction.
create or replace function redeem_as(p_uid text, p_code text, p_ip text default '198.51.100.7')
returns text language plpgsql as $$
declare res jsonb;
begin
  perform set_config('request.jwt.claim.sub', p_uid, true);
  perform set_config('request.headers', json_build_object('x-forwarded-for', p_ip)::text, true);
  execute 'set local role authenticated';
  res := redeem_connection_invite(p_code);
  reset role;
  return res->>'status';
end $$;

create or replace function create_code_as(p_uid text) returns text language plpgsql as $$
declare res jsonb;
begin
  perform set_config('request.jwt.claim.sub', p_uid, true);
  execute 'set local role authenticated';
  res := create_connection_invite();
  reset role;
  return res->>'code';
end $$;

create or replace function revoke_as(p_uid text, p_invite_id bigint) returns boolean
language plpgsql as $$
declare ok boolean;
begin
  perform set_config('request.jwt.claim.sub', p_uid, true);
  execute 'set local role authenticated';
  ok := revoke_connection_invite(p_invite_id);
  reset role;
  return ok;
end $$;

-- Seed failed redemption attempts for the rate-limit decision tests. Ensures the
-- account exists first (the attempt log has an FK to profiles).
create or replace function seed_fails(p_account text, p_ip text, p_n int, p_age interval default interval '1 minute')
returns void language plpgsql as $$
begin
  insert into auth.users (id) values (p_account::uuid) on conflict do nothing;
  insert into profiles (id, display_name, date_of_birth)
    values (p_account::uuid, 'seed', '1990-01-01') on conflict do nothing;
  insert into redemption_attempts (account_id, ip, succeeded, attempted_at)
    select p_account::uuid, p_ip::inet, false, now() - p_age from generate_series(1, p_n);
end $$;
create or replace function decide(p_account text, p_ip text)
returns text language sql stable as $$
  select blocked::text || '/' || delay_seconds::text
  from private.redeem_rate_decision(p_account::uuid, p_ip::inet);
$$;

-- ---------------------------------------------------------------- fixtures
insert into auth.users (id) values
  ('a1100000-0000-4000-8000-000000000001'),  -- A  code owner (adult)
  ('a1100000-0000-4000-8000-000000000002'),  -- B  redeemer (adult)
  ('a1100000-0000-4000-8000-000000000003'),  -- C  redeemer (adult)
  ('a1100000-0000-4000-8000-000000000004'),  -- M  code owner (minor, 14)
  ('a1100000-0000-4000-8000-000000000005'),  -- D  redeemer of M's code (adult)
  ('a1100000-0000-4000-8000-000000000008'),  -- T  success-clears account
  ('a1100000-0000-4000-8000-000000000009');  -- N  pure stranger, no connections
insert into profiles (id, display_name, date_of_birth) values
  ('a1100000-0000-4000-8000-000000000001','Avery','1990-01-01'),
  ('a1100000-0000-4000-8000-000000000002','Blair','1991-01-01'),
  ('a1100000-0000-4000-8000-000000000003','Quinn','1992-01-01'),
  ('a1100000-0000-4000-8000-000000000004','Milo','2012-01-01'),
  ('a1100000-0000-4000-8000-000000000005','Dana','1988-01-01'),
  ('a1100000-0000-4000-8000-000000000008','Tan','1993-01-01'),
  ('a1100000-0000-4000-8000-000000000009','Noa','1994-01-01');

-- ================================================================ the code itself
insert into results
  select 'a minted code is 10 look-alike-free characters', 'ok',
         case when c ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$' then 'ok' else coalesce(c,'(null)') end,
         c ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$'
  from (select create_code_as('a1100000-0000-4000-8000-000000000001') as c) t;
insert into results
  select 'two codes from one account differ (not sequential)', 'differ',
         case when x <> y then 'differ' else 'same' end, x <> y
  from (select create_code_as('a1100000-0000-4000-8000-000000000001') as x,
               create_code_as('a1100000-0000-4000-8000-000000000001') as y) t;

-- ================================================================ redemption happy path
insert into results
  select 'redeeming a valid code makes a pending connection', 'pending', s, s = 'pending'
  from (select redeem_as('a1100000-0000-4000-8000-000000000002',
                         create_code_as('a1100000-0000-4000-8000-000000000001')) as s) t;
insert into results
  select 'the pending connection names the redeemer as requester', 'ok',
         case when requested_by = 'a1100000-0000-4000-8000-000000000002' and status = 'pending'
              then 'ok' else 'no' end,
         requested_by = 'a1100000-0000-4000-8000-000000000002' and status = 'pending'
  from connections
  where user_low = least('a1100000-0000-4000-8000-000000000001'::uuid,'a1100000-0000-4000-8000-000000000002'::uuid)
    and user_high = greatest('a1100000-0000-4000-8000-000000000001'::uuid,'a1100000-0000-4000-8000-000000000002'::uuid);

select expect_denied('the redeemer cannot accept their own request',
  'a1100000-0000-4000-8000-000000000002',
  'select accept_connection((select id from connections where user_low = least(''a1100000-0000-4000-8000-000000000001''::uuid,''a1100000-0000-4000-8000-000000000002''::uuid) and user_high = greatest(''a1100000-0000-4000-8000-000000000001''::uuid,''a1100000-0000-4000-8000-000000000002''::uuid)))');
select expect_allowed('the code owner accepts the redeemer',
  'a1100000-0000-4000-8000-000000000001',
  'select accept_connection((select id from connections where user_low = least(''a1100000-0000-4000-8000-000000000001''::uuid,''a1100000-0000-4000-8000-000000000002''::uuid) and user_high = greatest(''a1100000-0000-4000-8000-000000000001''::uuid,''a1100000-0000-4000-8000-000000000002''::uuid)))');

-- ================================================================ same answer for every bad code
insert into results select 'a wrong code returns failed', 'failed', s, s = 'failed'
  from (select redeem_as('a1100000-0000-4000-8000-000000000003','ZZZZZZZZZZ') as s) t;

do $$
declare v_code text;
begin
  v_code := create_code_as('a1100000-0000-4000-8000-000000000001');
  update connection_invites set expires_at = now() - interval '1 minute' where code = v_code;
  perform set_config('t.expired_code', v_code, false);
end $$;
insert into results select 'an expired code returns failed (same as wrong)', 'failed', s, s = 'failed'
  from (select redeem_as('a1100000-0000-4000-8000-000000000003', current_setting('t.expired_code')) as s) t;

do $$
declare v_code text;
begin
  v_code := create_code_as('a1100000-0000-4000-8000-000000000001');
  perform set_config('t.used_code', v_code, false);
end $$;
insert into results select 'first redemption of a fresh code succeeds', 'pending', s, s = 'pending'
  from (select redeem_as('a1100000-0000-4000-8000-000000000003', current_setting('t.used_code')) as s) t;
insert into results select 'the same code cannot be redeemed twice', 'failed', s, s = 'failed'
  from (select redeem_as('a1100000-0000-4000-8000-000000000005', current_setting('t.used_code')) as s) t;

do $$
declare v_code text; v_id bigint;
begin
  v_code := create_code_as('a1100000-0000-4000-8000-000000000001');
  select id into v_id from connection_invites where code = v_code;
  perform set_config('t.revoked_code', v_code, false);
  perform set_config('t.revoked_id', v_id::text, false);
end $$;
select expect_allowed('the creator revokes their own code',
  'a1100000-0000-4000-8000-000000000001',
  'select revoke_connection_invite(' || current_setting('t.revoked_id') || ')');
insert into results select 'a revoked code returns failed (same as wrong)', 'failed', s, s = 'failed'
  from (select redeem_as('a1100000-0000-4000-8000-000000000002', current_setting('t.revoked_code')) as s) t;

-- own code: distinct, harmless message; the code is not spent.
do $$
declare v_code text; v_id bigint;
begin
  v_code := create_code_as('a1100000-0000-4000-8000-000000000001');
  select id into v_id from connection_invites where code = v_code;
  perform set_config('t.own_code', v_code, false);
  perform set_config('t.own_id', v_id::text, false);
end $$;
insert into results select 'redeeming your own code says so', 'own_code', s, s = 'own_code'
  from (select redeem_as('a1100000-0000-4000-8000-000000000001', current_setting('t.own_code')) as s) t;
insert into results select 'the own code was not consumed', 'ok',
    case when redeemed_at is null then 'ok' else 'spent' end, redeemed_at is null
  from connection_invites where code = current_setting('t.own_code');

-- someone cannot revoke another person's code.
insert into results select 'revoking is a no-op on a code you do not own', 'false',
    r::text, r = false
  from (select revoke_as('a1100000-0000-4000-8000-000000000003', current_setting('t.own_id')::bigint) as r) t;
insert into results select 'the code you do not own still exists after', 'ok',
    case when count(*) = 1 then 'ok' else 'gone' end, count(*) = 1
  from connection_invites where id = current_setting('t.own_id')::bigint;

-- ================================================================ rate limit (progressive delay)
-- Tested through the pure decision function against seeded failure history: no waiting.
insert into results select 'no prior failures: no wait', 'false/0', d, d = 'false/0'
  from (select decide('a1100000-0000-4000-8000-000000000009','203.0.113.1') as d) t;
select seed_fails('b2200000-0000-4000-8000-000000000001','203.0.113.2', 4);
insert into results select 'the first few failures still cost nothing', 'false/0', d, d = 'false/0'
  from (select decide('b2200000-0000-4000-8000-000000000001','203.0.113.2') as d) t;
select seed_fails('b2200000-0000-4000-8000-000000000002','203.0.113.3', 5);
insert into results select 'the fifth failure starts a short wait', 'false/2', d, d = 'false/2'
  from (select decide('b2200000-0000-4000-8000-000000000002','203.0.113.3') as d) t;
select seed_fails('b2200000-0000-4000-8000-000000000003','203.0.113.4', 6);
insert into results select 'the wait grows', 'false/4', d, d = 'false/4'
  from (select decide('b2200000-0000-4000-8000-000000000003','203.0.113.4') as d) t;
select seed_fails('b2200000-0000-4000-8000-000000000004','203.0.113.5', 8);
insert into results select 'and grows', 'false/16', d, d = 'false/16'
  from (select decide('b2200000-0000-4000-8000-000000000004','203.0.113.5') as d) t;
select seed_fails('b2200000-0000-4000-8000-000000000005','203.0.113.6', 11);
insert into results select 'the wait is capped, never a lockout', 'false/30', d, d = 'false/30'
  from (select decide('b2200000-0000-4000-8000-000000000005','203.0.113.6') as d) t;

-- ceilings: ~20 / 15 min, ~50 / 24h, per account OR per IP.
select seed_fails('b2200000-0000-4000-8000-000000000006','203.0.113.7', 20);
insert into results select 'the 15-minute ceiling refuses outright', 'true/30', d, d = 'true/30'
  from (select decide('b2200000-0000-4000-8000-000000000006','203.0.113.7') as d) t;
select seed_fails('b2200000-0000-4000-8000-000000000007','203.0.113.8', 31, interval '30 minutes');
select seed_fails('b2200000-0000-4000-8000-000000000007','203.0.113.8', 19, interval '1 minute');
insert into results select 'the daily ceiling refuses even when the 15-min window is calm', 'true',
    split_part(d,'/',1), split_part(d,'/',1) = 'true'
  from (select decide('b2200000-0000-4000-8000-000000000007','203.0.113.8') as d) t;

-- per IP, separately: a brand-new account on an IP already failing is limited too.
select seed_fails('b2200000-0000-4000-8000-00000000000a','203.0.113.9', 20);
insert into results select 'a fresh account does not reset an IP already failing', 'true/30', d, d = 'true/30'
  from (select decide('a1100000-0000-4000-8000-000000000009','203.0.113.9') as d) t;

-- a window that has rolled past no longer counts (never a permanent lock).
select seed_fails('b2200000-0000-4000-8000-00000000000b','203.0.113.10', 30, interval '20 minutes');
insert into results select 'failures older than the window are forgiven', 'false/0', d, d = 'false/0'
  from (select decide('b2200000-0000-4000-8000-00000000000b','203.0.113.10') as d) t;

-- a successful redemption clears the counter.
select seed_fails('a1100000-0000-4000-8000-000000000008','198.51.100.50', 4);
insert into results select 'the counter stands before success', '4',
    n::text, n = 4
  from (select count(*) as n from redemption_attempts
        where account_id = 'a1100000-0000-4000-8000-000000000008' and not succeeded) t;
do $$
declare v_code text;
begin
  v_code := create_code_as('a1100000-0000-4000-8000-000000000002');
  perform redeem_as('a1100000-0000-4000-8000-000000000008', v_code, '198.51.100.50');
end $$;
insert into results select 'a success clears the account''s recent failures', '0',
    n::text, n = 0
  from (select count(*) as n from redemption_attempts
        where account_id = 'a1100000-0000-4000-8000-000000000008' and not succeeded
          and attempted_at > now() - interval '15 minutes') t;

-- ================================================================ minors look identical
insert into results
  select 'redeeming a minor''s code behaves exactly like an adult''s', 'pending', s, s = 'pending'
  from (select redeem_as('a1100000-0000-4000-8000-000000000005',
                         create_code_as('a1100000-0000-4000-8000-000000000004')) as s) t;
select expect_allowed('the minor (the one asked) accepts',
  'a1100000-0000-4000-8000-000000000004',
  'select accept_connection((select id from connections where user_low = least(''a1100000-0000-4000-8000-000000000004''::uuid,''a1100000-0000-4000-8000-000000000005''::uuid) and user_high = greatest(''a1100000-0000-4000-8000-000000000004''::uuid,''a1100000-0000-4000-8000-000000000005''::uuid)))');
select expect_denied('a connection cannot read a minor''s date of birth',
  'a1100000-0000-4000-8000-000000000005',
  'select date_of_birth from profiles where id = ''a1100000-0000-4000-8000-000000000004''');
select expect_count('a connection can still read the ordinary profile',
  'a1100000-0000-4000-8000-000000000005',
  'select count(*) from profiles where id = ''a1100000-0000-4000-8000-000000000004'' and display_name = ''Milo''', 1);

-- ================================================================ nobody can discover who is connected
select expect_count('a stranger cannot read a connection they are not in',
  'a1100000-0000-4000-8000-000000000009', 'select count(*) from connections', 0);
select expect_count('a stranger cannot read anyone''s invite codes',
  'a1100000-0000-4000-8000-000000000009', 'select count(*) from connection_invites', 0);
select expect_count('no client can read the redemption attempt log',
  'a1100000-0000-4000-8000-000000000009', 'select count(*) from redemption_attempts', 0);
select expect_count('a stranger cannot read a connected person''s profile',
  'a1100000-0000-4000-8000-000000000009',
  'select count(*) from profiles where id = ''a1100000-0000-4000-8000-000000000001''', 0);
select expect_count('the owner never sees another account''s codes',
  'a1100000-0000-4000-8000-000000000001',
  'select count(*) from connection_invites where owner_id <> ''a1100000-0000-4000-8000-000000000001''', 0);

-- ---------------------------------------------------------------- cleanup
drop function redeem_as(text, text, text);
drop function create_code_as(text);
drop function revoke_as(text, bigint);
drop function seed_fails(text, text, int, interval);
drop function decide(text, text);
