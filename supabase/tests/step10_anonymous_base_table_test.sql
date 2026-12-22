-- Step 10, HIGH: anonymity holds on the BASE TABLE, not just the view.
--
-- The base suite only ever asked the masking views (v_prayer_requests) whether the
-- author was hidden -- which is exactly how the leak shipped green. These checks go
-- at the base tables as a signed-in group member and assert author_id cannot be read
-- at all: the column grant was taken away, so selecting it is denied outright, while
-- the publishable author_public is still there (null for anonymous rows).
--
-- Fixtures come from the base suite (backend/rls_test.sql): group 1 has B
-- (22222222…, co-leader) and T (33333333…, member). prayer_requests 1 and
-- discussions 1 are T's, anonymous; discussion_replies 1 is B's, not anonymous.

-- The row is readable (B is a member) -- proving the denials below are the column
-- grant, not RLS hiding the row.
select expect_count('member can read the anonymous prayer row (not its author)',
  '22222222-2222-2222-2222-222222222222',
  'select count(*)::int from prayer_requests where id = 1', 1);

-- author_id is ungranted: naming it, or select *, is denied straight off the table.
select expect_denied('member cannot read author_id off prayer_requests',
  '22222222-2222-2222-2222-222222222222',
  'select author_id from prayer_requests where id = 1');
select expect_denied('member cannot read author_id off discussions',
  '22222222-2222-2222-2222-222222222222',
  'select author_id from discussions where id = 1');
select expect_denied('member cannot read author_id off discussion_replies',
  '22222222-2222-2222-2222-222222222222',
  'select author_id from discussion_replies where id = 1');
select expect_denied('select * does not leak author_id from prayer_requests',
  '22222222-2222-2222-2222-222222222222',
  'select * from prayer_requests where id = 1');

-- author_public is readable and tells the truth: null when anonymous, the author
-- otherwise.
select expect_count('anonymous prayer: author_public is null on the base table',
  '22222222-2222-2222-2222-222222222222',
  'select count(*)::int from prayer_requests where id = 1 and author_public is null', 1);
select expect_count('anonymous question: author_public is null on the base table',
  '22222222-2222-2222-2222-222222222222',
  'select count(*)::int from discussions where id = 1 and author_public is null', 1);
select expect_count('non-anonymous reply: author_public is the author',
  '22222222-2222-2222-2222-222222222222',
  'select count(*)::int from discussion_replies
     where id = 1 and author_public = ''22222222-2222-2222-2222-222222222222''', 1);

-- Regression: the rewritten view still masks the author (now via author_public).
select expect_count('v_prayer_requests still hides the anonymous author',
  '22222222-2222-2222-2222-222222222222',
  'select count(*)::int from v_prayer_requests where id = 1 and author_id is null', 1);
