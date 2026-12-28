-- Circles have shipped (migration 14). These checks were written to fail the moment
-- accepting became possible; they now assert the rules that replaced the lockdown:
--
--   * A client cannot create a connection directly at all — a pending row is made
--     only by redeeming an invite code (migration 15). The old direct-INSERT path was
--     request spam (security review LOW-4) and is gone.
--   * Only the party who did NOT start the request may accept it, through
--     accept_connection(), verified against auth.uid().
--   * A circle note marked before circles shipped stays invisible to an accepted
--     connection until its owner confirms it (DATA_MODEL.md "Before circles ship" #3).

insert into auth.users (id) values
  ('f1000000-0000-4000-8000-000000000001'),   -- F1: has an unconfirmed circle note
  ('f1000000-0000-4000-8000-000000000002');   -- F2: the one who redeemed F1's code
insert into profiles (id, display_name, date_of_birth) values
  ('f1000000-0000-4000-8000-000000000001','F1','1995-01-01'),
  ('f1000000-0000-4000-8000-000000000002','F2','1995-01-01');
select setval(pg_get_serial_sequence('notes', 'id'), (select max(id) from notes));
-- A circle note copied from F1's phone before circles existed: unconfirmed (null).
insert into notes (user_id, passage_ref_id, body, visibility, client_id)
  select 'f1000000-0000-4000-8000-000000000001', min(id), 'circle note from the phone', 'circle',
         'f1c0ffee-0000-4000-8000-000000000001' from passage_refs;

-- A client cannot write a connection row directly: no INSERT policy exists.
select expect_denied('a client cannot create a connection directly',
  'f1000000-0000-4000-8000-000000000002',
  'insert into connections (user_low, user_high, status) values (''f1000000-0000-4000-8000-000000000001'', ''f1000000-0000-4000-8000-000000000002'', ''pending'')');
select expect_denied('not even a plain pending row',
  'f1000000-0000-4000-8000-000000000002',
  'insert into connections (user_low, user_high) values (''f1000000-0000-4000-8000-000000000001'', ''f1000000-0000-4000-8000-000000000002'')');

-- The pending request as redeeming a code would leave it: F2 redeemed F1's code, so
-- F2 is requested_by and F1 is the one who must confirm. (Inserted here as the owner,
-- standing in for redeem_connection_invite, which migration 15 tests end to end.)
insert into connections (user_low, user_high, status, requested_by) values
  (least('f1000000-0000-4000-8000-000000000001'::uuid,'f1000000-0000-4000-8000-000000000002'::uuid),
   greatest('f1000000-0000-4000-8000-000000000001'::uuid,'f1000000-0000-4000-8000-000000000002'::uuid),
   'pending', 'f1000000-0000-4000-8000-000000000002');

select expect_denied('the one who asked cannot accept their own request',
  'f1000000-0000-4000-8000-000000000002',
  'select accept_connection((select id from connections where user_low = ''f1000000-0000-4000-8000-000000000001''))');
select expect_count('still pending after the asker tried', 'f1000000-0000-4000-8000-000000000001',
  'select count(*) from connections where user_low = ''f1000000-0000-4000-8000-000000000001'' and status = ''pending''', 1);
select expect_count('the asker still cannot read the unconfirmed circle note',
  'f1000000-0000-4000-8000-000000000002',
  'select count(*) from notes where user_id = ''f1000000-0000-4000-8000-000000000001''', 0);

-- The one asked accepts, through the function.
select expect_allowed('the one asked can accept',
  'f1000000-0000-4000-8000-000000000001',
  'select accept_connection((select id from connections where user_low = ''f1000000-0000-4000-8000-000000000001''))');
select expect_count('now accepted', 'f1000000-0000-4000-8000-000000000001',
  'select count(*) from connections where user_low = ''f1000000-0000-4000-8000-000000000001'' and status = ''accepted''', 1);

-- The required check (DATA_MODEL.md): accepted, but the circle note was never
-- confirmed, so the new connection reads nothing.
select expect_count('an accepted connection reads nothing until the note is confirmed',
  'f1000000-0000-4000-8000-000000000002',
  'select count(*) from notes where user_id = ''f1000000-0000-4000-8000-000000000001''', 0);

-- F1 confirms the note; only then does F2 see it.
select expect_allowed('the owner confirms the note',
  'f1000000-0000-4000-8000-000000000001',
  'select confirm_circle_notes(array[''f1c0ffee-0000-4000-8000-000000000001''::uuid])');
select expect_count('the confirmed circle note is now visible to the connection',
  'f1000000-0000-4000-8000-000000000002',
  'select count(*) from notes where user_id = ''f1000000-0000-4000-8000-000000000001''', 1);

-- A connection cannot confirm the owner's note for them.
select expect_count('a connection cannot confirm the owner''s notes',
  'f1000000-0000-4000-8000-000000000002',
  'select confirm_circle_notes(array[''f1c0ffee-0000-4000-8000-000000000001''::uuid])', 0);

-- Either party can block, and either can remove.
select expect_allowed('either person can block', 'f1000000-0000-4000-8000-000000000001',
  'update connections set status = ''blocked'' where user_low = ''f1000000-0000-4000-8000-000000000001''');
select expect_denied('blocking cannot be used to self-accept', 'f1000000-0000-4000-8000-000000000002',
  'update connections set status = ''accepted'' where user_low = ''f1000000-0000-4000-8000-000000000001''');
select expect_allowed('either person can remove the connection', 'f1000000-0000-4000-8000-000000000001',
  'delete from connections where user_low = ''f1000000-0000-4000-8000-000000000001''');
select expect_count('removed', 'f1000000-0000-4000-8000-000000000001',
  'select count(*) from connections where user_low = ''f1000000-0000-4000-8000-000000000001''', 0);
