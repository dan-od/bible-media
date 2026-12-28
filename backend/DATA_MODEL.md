# Data model brief — Bible feed app

Written before step 7, because every decision here is expensive to change once real
accounts exist. Postgres on Supabase. Row Level Security is the enforcement boundary,
not the client.

## Five decisions that shape everything

### 1. A passage is a range, not a verse

The feed's unit is one complete thought — normally 1–3 verses — addressed as a range.
`passage_refs` is translation-independent (`John 1:1-3`), and `verses` holds the text
per translation. Themes, stars, saves, notes and reposts all hang off `passage_refs`,
never off the text. This is what lets a reader star a passage in KJV and see it starred
in BSB, and it is why the lead-in verse is computable rather than stored.

### 2. "No counters" is a UI rule, not a storage rule

Store `reading_events` honestly. Leaders need "day 12 of 21", growth points need
countable activity, and you cannot add analytics later to data you never wrote. The rule
is that nothing in the reader's UI renders a streak, a feed-progress count, a follower
count or a public total. Keep the discipline in the components, not the schema.

### 3. Anonymous means hidden from members, not untraceable

`author_id` is always stored. Postgres RLS filters rows, not columns, so a policy cannot
hide one field. Anonymous content is therefore read through `v_discussion_replies` and
`v_prayer_requests`, views that null the author when `is_anonymous` is true. The base
tables stay closed to clients. This keeps abuse traceable by the service role while
members genuinely cannot see who asked.

### 4. Connections are one undirected row

A connection is stored once with `user_low < user_high` enforced by a check constraint,
not twice as a follow pair. There is no asymmetric follow in this product, and storing
it as a pair invites a bug where A sees B but not the reverse. Type is `friend`,
`family` or `guardian`.

### 5. Religious belief is special-category data

Situations, notes, prayer requests and group membership all reveal religious belief,
which is GDPR Article 9 special-category data. Three consequences you cannot bolt on:

- **Consent must be explicit and recorded** — a `consents` row with a timestamp and a
  version, captured at sign-up, not implied by use.
- **Export and erasure have to work** — one function per user that returns everything,
  and one that deletes it. Content in a group thread needs a tombstone, so deleting a
  member does not delete the group's history.
  Deleting an account (`delete_user()`) removes the auth user too: the email, sign-in
  identities, sessions and tokens, and auth's audit log entries about the person
  (`20260101000008_delete_user_removes_sign_in.sql`). Its client ids in `claim_ledger`
  are burned: each row stays, loses its account and can never be claimed again
  (`20260101000005_ledger_burn.sql`). A check scans every table in every schema after a
  deletion and fails if any row still holds the email.
- **Private notes stay private from you too.** No admin screen reads them. If you ever
  need support access, it is an explicit, logged, time-boxed grant.

## What syncs and what stays on the phone

| Data | Where | Why |
|---|---|---|
| Public-domain verse text | Bundled in the binary | Offline from first launch, no account |
| Licensed verse text | Fetched, cached per YouVersion terms | Terms unconfirmed — assume no offline until they are |
| Themes, passage refs, context cards, explained phrases | Bundled, refreshed from server | Small, and the feed must work offline |
| Situations, level, translation choice | Both — local first, synced on sign-in | Onboarding happens before an account exists |
| Stars, saves, notes | Both — local first, synced on sign-in | Step 5 already writes these locally; migrate on first sign-in |
| Reposts, circle, messages, groups, prayer, Sunday notes | Server | Shared by definition |

The local-first path for the first five rows is not optional. Onboarding completes with
no account, so there must be a migration that claims anonymous local data into a new
user id on first sign-in.

## The hard parts

**Minor DM protection is a database policy, not a UI check.** A 13–17 account can only
exchange messages with an accepted connection, and an adult can only message a minor if
they share a group or a guardian approved it. That rule lives in the `messages` insert
policy. A client-side check is a suggestion; an RLS policy is the rule.

**Invite tokens must expire in the database.** Personal QR tokens rotate every few
minutes and invite links last 24 hours or one use. Enforce `expires_at` and `uses` in the
redeem function, not in the app.

**Group roles are hierarchical but stored flat.** `role` is an enum with an explicit
rank function, so a policy asks `role_rank(role) >= role_rank('coleader')` rather than
listing roles in every policy.

**The Sunday note that shapes the feed is a flag, not a sort.** One `is_active` note per
user at a time, enforced by a partial unique index. The feed reads the active note's
themes; it does not guess from recency.

## Decisions (resolved 2026-11-15)

1. **Region: `ca-central-1`.** App Store and Play availability is restricted to Canada
   and the US for v1, which keeps GDPR out of scope. Expanding to the EU or UK requires a
   **new EU-region project** — region is fixed at project creation and cannot be moved —
   **and an Article 27 representative**. Treat that as a migration, not a settings change.

2. **Leaders do not see who prayed — count only.** `prayer_prayed` stays as it is; no one
   reads another member's prayed row (the `prayed_read` policy already restricts to the
   caller's own row). Knowing who prayed would turn the prayer wall into an attendance
   register, the opposite of its purpose. The public total and the private "did I pray"
   are kept as two separate facts: `prayer_requests.prayed_count` (a stored counter
   maintained by a `SECURITY DEFINER` trigger on `prayer_prayed`, clamped at zero) and
   `v_prayer_requests.i_prayed` (an `EXISTS` subquery that, under the view's
   `security_invoker`, resolves to the caller's own row). This replaces the original
   `count(*)` in the view, which ran under the caller's RLS and so always read 0 or 1 — a
   real total is what the "N people prayed for your request" notification needs.

3. **The last leader cannot simply leave.** Enforced in the database, not the client
   (trigger `enforce_group_has_leader` + `archive_group()`): a leader who is the only
   leader of a non-archived group is blocked from leaving or demoting themselves. They must
   either appoint a successor first or explicitly archive the group. Archived groups
   (`groups.archived_at`) are read-only — members keep their history, nobody can post. No
   auto-promotion (it hands the role to someone who never agreed) and no claim-it flow (a
   takeover risk in a group containing minors).

4. **Messages are kept until deleted, with two hard rules and a minor's cap.** All
   enforced in the database:
   - Removing a connection **hard-deletes** the one-to-one thread between those two people,
     messages included (trigger `delete_dm_thread_on_unfriend`).
   - Deleting an account **tombstones** authored content: group discussions/replies/prayers
     and sent messages survive with the author/sender nulled (`ON DELETE SET NULL`), so the
     content and history remain but the identity does not (`delete_user()`).
   - For accounts **under 18**, messages older than **12 months** are purged on a schedule
     (`purge_minor_messages()`, run nightly by pg_cron) — data minimisation where the risk
     is highest.

These four live as a second migration (`20260101000001_decisions.sql`), and the
`prayed_count` fix for decision 2 as a third (`20260101000002_prayed_count.sql`); the
baseline schema above is unchanged. Their authorization and behaviour are covered by
`supabase/tests/decisions_test.sql` and `supabase/tests/prayer_count_test.sql`, run
alongside the 22-check base suite (49 checks in total).

## What testing the policies found

The schema and the 22 authorization checks were run against real Postgres 16, as a
non-superuser `authenticated` role with a JWT subject set per caller. Two things only
came out because the policies were executed rather than read.

**1. Infinite recursion in every membership helper.** `in_group()` reads
`group_members`, and the policy on `group_members` calls `in_group()`. Postgres recursed
until it gave up. This is the single most common Supabase RLS failure and it does not
show up until a non-owner role runs a query — an owner bypasses RLS and sees nothing
wrong. Fixed by making `is_minor`, `is_connected`, `in_group`, `group_rank`, `in_thread`
and `may_message` `SECURITY DEFINER` with a pinned `search_path`.

Those helpers exist for policies only, and since migration 7 they live in a `private`
schema that grants clients no USAGE, so a policy can still call them (it holds them by
id) but no client can (`POST /rpc/is_minor` used to tell any signed-in account which
ids belonged to minors). Revoking EXECUTE instead would break every policy that calls
them: Postgres checks EXECUTE as the querying user. Signed-in users may call only the
client RPCs on `backend/client_guard.sql`'s allowlist, each with its reason.

**2. A denied UPDATE is silent, and RLS cannot protect a column.** A member marking a
reply "clarified by leader" was not rejected — the row policy simply matched nothing, so
the statement succeeded and changed zero rows. Two consequences:

- Clarifying moved out of a policy and into `mark_clarified()`, a `SECURITY DEFINER`
  function that checks rank and raises. `clarified_by` and `clarified_at` are removed
  from the client's UPDATE grant, so the only way to set them is that function. An author
  keeps a plain `UPDATE (body)` grant to edit their own reply — which no policy allowed
  before, so that gap is now closed too.
- Everywhere else, the client must check the affected row count. "No error" does not mean
  "it worked" under RLS.

**3. Supabase's default grants make a forgotten RLS line a public write.** Every table
created in `public` is granted insert, update, delete and truncate to `anon` (the public
key, no sign-in), and every function is executable by it. The eight reference tables had
RLS off, so anyone could delete every verse. Migration 3 fixed those eight; migration 4
(`20260101000004_client_write_lockdown.sql`) removes the grants for every object, now
and for objects created later. `backend/client_guard.sql` then checks every table, view
and `SECURITY DEFINER` function in `public` on every run, before the suites, and fails
the build if any:

- has RLS off;
- can be written or truncated by `anon`, or truncated by `authenticated` (truncate
  ignores RLS);
- is a view that isn't `security_invoker`, or a materialized view or foreign table a
  client can read (neither can carry RLS);
- is a `SECURITY DEFINER` function `anon` can execute, or one a signed-in user can call
  (USAGE on its schema and EXECUTE on it) that isn't on the client RPC allowlist.

Anything that must be let through goes on the guard's allowlist with the reason. It's
empty today. In CI, `stub_auth.sql` recreates Supabase's default grants, and checks it
still does, so the guard sees what a real project would.

**4. Anyone could make themselves someone's connection.** `is_connected()` trusts any
row with status `accepted`, and either person could write that row. So anyone signed in
could read a stranger's circle notes, profile and reposts. Migration 6
(`20260101000006_connections_not_self_accepted.sql`) leaves clients able to ask, block
and remove, but not accept; accepting belongs to the circles work, below.

Run everything with `npm run test:rls` (bare Postgres, as CI does) or `npm run db:test`
(the local Supabase stack). `scripts/rls-test.sh` applies `stub_auth.sql` (which stands
in for `auth.users`, `auth.uid()` and Supabase's default grants) and the migrations, runs
the client guard, then the base suite and every file in `supabase/tests`.

## Before circles ship (required) — shipped in step 11

Notes have been marked "My circle" since step 5, and step 7 copies them to the server
as marked. Every one of those choices was made before the person had a circle to show
anything to. So turning circles on must not make any of them visible by itself.

All three held before circles shipped (migrations 14–16):

1. **Accepting is a server function, and only the person asked can call it.**
   `accept_connection(connection_id)` (migration 14) sets a pending row to `accepted`,
   and refuses unless `auth.uid()` is the participant who did *not* start the request
   (`connections.requested_by`) and the row is still pending. The connection id names
   the row; it never establishes identity. The direct client INSERT path is gone — a
   pending row is created only by redeeming an invite code — which also closes the
   request-spam vector (security review LOW-4). `step7_no_self_connection_test.sql` was
   updated to assert these rules.
2. **Existing circle notes are confirmed before any become visible.** `notes` carries
   `circle_confirmed_at` (migration 14); a circle note reaches a connection only when it
   is non-null, enforced in `notes_read`, not the app. The claim never sets it, so every
   note copied from a phone arrives unconfirmed. `confirm_circle_notes(client_ids[])`
   (owner-only) sets it — the app calls it for a note the person deliberately marks "My
   circle" now, and the first-connection flow walks the backlog.
3. **A check proves it:** `step7_no_self_connection_test.sql` makes an unconfirmed circle
   note, accepts a connection, and asserts the connection reads nothing until the owner
   confirms.

## Circles (step 11)

**People are found by an invite code, never a name.** No username, handle, directory or
search by name. `connection_invites` holds server-generated, single-use codes
(migration 15): ten characters from a look-alike-free alphabet (~49 bits), not sequential
and not derived from the user id, with a 24-hour expiry, revocable by their creator. The
owner reads only their own codes (RLS); nobody else can read a row, so neither a code nor
a count of outstanding codes leaks. Creation, redemption and revocation are all
`SECURITY DEFINER` functions. Redemption creates a *pending* connection requested by the
redeemer; the owner — "the person asked" — accepts it, which is how the owner confirms the
real redeemer and defends a code that leaked or was screenshotted into a group chat.

**Redemption is rate-limited in the database as a progressive delay.** The first five
wrong codes in a 15-minute window cost nothing; then each waits a little longer (2s, 4s,
8s, 16s, capped at 30s), so a mistype never notices but a script dies. Generous ceilings
sit on top (20 failures / 15 min, 50 / 24h), measured **per account and per IP
separately** so a fresh account cannot reset an IP's history. A successful redemption
clears the counter. No account is ever permanently locked — every window rolls. A wrong,
expired, used or revoked code all return the **same** result; redemption never confirms a
code exists. The limiter is a pure function (`private.redeem_rate_decision`) of the
attempt log, so it is tested against seeded history without real waiting. The per-IP key
comes from the gateway's `x-forwarded-for`; it is good enough to rate-limit, never to
authorize.

**A minor's status never shows.** An adult may hold a minor's code (handed in person), so
connecting is allowed and looks identical whether either party is a minor — nothing in the
connect or accept path reads age. `date_of_birth` was taken off the client read surface
(migration 16, the author_public pattern): a connection reads the profile but not the
birth date, closing the one route by which an accepted connection could have learned a
minor's status. Messaging stays gated by `may_message`, unchanged.
