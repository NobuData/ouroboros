-- seed.sql — what the development seeds put in the database, as assertions.
--
-- The other half of the seeds' tests. tests/seed.test.sh reads the two migrations and the
-- two configuration files and asserts the properties that make them safe — guarded,
-- idempotent, deterministic. This asserts the one thing a file read cannot: that
-- applying them to a real PostgreSQL produces exactly the demo content every mockup, and
-- every e2e test written against it, expects to find — mockup 01 Step 2's three
-- organizations and mockup 02's dashboard, number for number.
--
-- Six migrations, one suite, because they describe one database: R__dev_seed.sql (#23)
-- is *who exists*, R__dev_seed_dashboard.sql (#68) is *what the loop has done*,
-- R__dev_seed_intake.sql (#103) is *what it has an opinion about next*,
-- R__dev_seed_providers.sql (#221) is *what it is allowed to call*,
-- R__dev_seed_routing.sql (#192) is *where the calls go*, and R__dev_seed_audit.sql (#225)
-- is *who touched the keys* — and a dashboard assertion that could not name `acme-robotics`
-- would be asserting nothing. Two of them share a table: a provider card's monthly meter is
-- the dashboard seed's spend of today plus the providers seed's spend of earlier this month,
-- so the figures below are asserted over the sum rather than over either file's rows. Two
-- more share a *fact*: the intake seed's estimates and the dashboard seed's queue rows have
-- to agree about how long the same issue takes, and the assertion that they do is the
-- intake block's rather than either seed's.
--
-- Run it against a database migrated **with the seed enabled** — the compose stack, or
-- `scripts/migrate --config flyway.seed.toml`:
--
--   PGPASSWORD=ouroboros psql -h localhost -p 5432 -U ouroboros -d ouroboros \
--     -v ON_ERROR_STOP=1 -f ouroboros-db/tests/seed.sql
--
-- Run against a database migrated the production way it fails on the first assertion,
-- which is the correct answer rather than a shortcoming: a seeded database is what this
-- file describes, and #24's `ci/db` pass is where both configurations get their run.
--
-- **Running it after two `migrate` passes is the idempotency test.** Every assertion
-- below says "exactly one", so a seed that inserted its rows a second time fails here.
-- That is the acceptance criterion "running migrate twice changes nothing", stated in
-- the only place it can be observed.
--
-- Read-only: it opens no transaction, creates no fixture, and writes nothing. Safe
-- against a database somebody is working in.
--
-- Filed as issue #23; moved to the BetterAuth shape by #708; grown to the full
-- auth-aware demo set — three organizations, password sign-in — by #709; extended with
-- the dashboard read-model — mockup 02, number for number — by #68, with mockup 07's
-- five provider cards by #221, with the credential trail behind that page's **Audit
-- log** button by #225, with mockup 21's registry over the routing rows — eight
-- aliases with their params, a price override and run #482's resolution snapshot — by
-- #582, with mockup 03's backlog — nine mirrored issues and the estimates behind
-- their chips — by #103, and with mockup 09's planning page — the canonical backlog, the
-- roadmap lanes and the OTA draft batch — by #275, and with mockup 08's build farm — two
-- pools, six runners of which one is removed, forty-nine builds and the live log's chunks —
-- by #249 and #302, with mockup 10's run console — one run in detail, transcript and all
-- four cards — by #302, with mockup 11's test results by #328, and with mockup 12's PR
-- verification — PR #514's two revisions, gates, criteria, thread, plan and spend — by #356,
-- and with mockup 14's Knowledge page — six skills, five facts, three playbooks, the env
-- recipe and the injection records every usage figure is counted from — by #409, and with
-- mockup 13's mid-wizard moment — a fourth workspace, `acme-onboarding`, whose rail, lock and
-- first-issue pick are all recomputed here from subsystem rows — by #383.

\set ON_ERROR_STOP on

-- Passing assertions return void, so the only thing printed would be a screenful of
-- empty one-row tables; errors still reach stderr and still abort the script. A failure
-- is therefore the only thing this prints. Same reasoning as constraints.sql.
\o /dev/null

-- must_hold, shared with constraints.sql.
\ir lib/assert.sql

-- ---------------------------------------------------------------------------
-- The organizations and the domain.
--
-- Mockup 01 Step 2's three rows. `metadata` is asserted on all three — null on the
-- shared workspaces, `{"personal": true}` on Ken's — because the pill that column
-- renders is the visible difference between the rows, and a seed that quietly moved
-- the flag would change what that screen shows. The column is text carrying JSON;
-- the cast normalises spelling so the assertion is about content, not whitespace.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.organization
   where "id" = '5eed0001-0000-4000-8000-000000000001'
     and "slug" = 'acme-robotics'
     and "name" = 'Acme Robotics'
     and "metadata" is null),
  'the demo organization acme-robotics is seeded, exactly once, and is not personal');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.organization
   where "id" = '5eed0001-0000-4000-8000-000000000002'
     and "slug" = 'acme-labs'
     and "name" = 'Acme Labs'
     and "metadata" is null),
  'the demo organization acme-labs is seeded, exactly once, and is not personal');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.organization
   where "id" = '5eed0001-0000-4000-8000-000000000003'
     and "slug" = 'kensuenobu'
     and "name" = 'Ken Suenobu'
     and "metadata"::jsonb = '{"personal": true}'::jsonb),
  'kensuenobu is seeded, exactly once, and is the personal workspace');

-- …and no fourth of this seed's: a stray organization would be a row Step 2 renders that no
-- mockup shows. Counted over `5eed0001…`, the base seed's own organization prefix: the
-- fourth seeded workspace, `acme-onboarding`, is R__dev_seed_onboarding.sql's (#383) and is
-- asserted in that seed's block, where the total of four is as well.
select pg_temp.must_hold(
  (select count(*) = 3 from ouroboros.organization where "id" like '5eed0001-%'),
  'the base seed creates exactly three organizations');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.tenant_domains
   where id = '5eed0002-0000-4000-8000-000000000001'
     and domain = 'acme-robotics.dev'
     and is_primary
     and organization_id = '5eed0001-0000-4000-8000-000000000001'),
  'acme-robotics.dev resolves the acme-robotics organization and is its primary domain');

-- The other two organizations have no domain, so the address path resolves to exactly
-- one workspace.
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.tenant_domains
   where organization_id in ('5eed0001-0000-4000-8000-000000000002',
                             '5eed0001-0000-4000-8000-000000000003')),
  'only acme-robotics carries a domain');

-- ---------------------------------------------------------------------------
-- The people, how they sign in, and their roles.
-- ---------------------------------------------------------------------------

select pg_temp.must_hold(
  (select count(*) = 3 from ouroboros."user"
   where ("id", "email", "name") in (
     ('5eed0003-0000-4000-8000-000000000001', 'ken@acme-robotics.dev',   'Ken Suenobu'),
     ('5eed0003-0000-4000-8000-000000000002', 'maya@acme-robotics.dev',  'Maya Chen'),
     ('5eed0003-0000-4000-8000-000000000003', 'jorge@acme-robotics.dev', 'Jorge Reyes'))),
  'the three demo people are seeded with the documented ids and addresses');

-- Verified, because Ken's GitHub sign-in only completes with a verified primary
-- address, and because a false here would put a verification step no development stack
-- can send an email for in front of every password sign-in.
select pg_temp.must_hold(
  (select count(*) = 3 from ouroboros."user"
   where "id" like '5eed0003-%' and "emailVerified"),
  'every demo person is emailVerified');

-- Account approval (V149). The three demo people were never strangers, so they hold the
-- column default; one held and one refused person exist for the /admin/accounts page, with
-- no membership, account or workspace between them; one address is pre-approved.
select pg_temp.must_hold(
  (select count(*) = 3 from ouroboros."user"
   where "id" like '5eed0003-%' and account_status = 'approved'),
  'the three demo people are approved');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros."user"
   where "id" = '5eed009d-0000-4000-8000-000000000001'
     and "email" = 'priya@contractor.dev' and "name" = 'Priya Raman'
     and account_status = 'pending' and account_status_reason = 'held'
     and github_login = 'priyaraman'
     and "createdAt" < now() - interval '2 days'),
  'Priya Raman is held as pending, with a GitHub login and an older first sign-in');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros."user"
   where "id" = '5eed009d-0000-4000-8000-000000000002'
     and "email" = 'sam@unknown.example'
     and account_status = 'denied' and account_status_reason = 'denied_by_admin'
     and account_status_changed_by = 'ken@acme-robotics.dev'),
  'sam@unknown.example is denied by an administrator');

select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.member where "userId" like '5eed009d-%')
  and (select count(*) = 0 from ouroboros.session where "userId" like '5eed009d-%'),
  'the held and refused people have no membership or session');

-- …but they can sign in with the documented password, as the demo people can, so the docs
-- can show the waiting page and the refusal. A credential account and nothing else.
select pg_temp.must_hold(
  (select count(*) = 2 from ouroboros.account acct
     join ouroboros."user" person on person."id" = acct."userId"
    where acct."id" like '5eed009d-%'
      and acct."providerId" = 'credential'
      and acct."accountId" = person."id"
      and acct."password" ~ '^[0-9a-f]{32}:[0-9a-f]{128}$')
  and (select count(*) = 2 from ouroboros.account where "userId" like '5eed009d-%'),
  'the held and refused people each hold one credential account and no other');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.app_preapproved_emails
   where email = 'lee@acme-robotics.dev' and note = 'starts Monday'
     and added_by = 'ken@acme-robotics.dev'),
  'lee@acme-robotics.dev is pre-approved, noted "starts Monday"');

select pg_temp.must_hold(
  (select count(*) = 4 from ouroboros.app_account_events where id::text like '5eed009d-%'),
  'the seeded decisions left four account events');

-- Null on purpose: the mockups draw monogram avatars, and null is what makes the UI take
-- that path. An assertion rather than an omission, because a seed that quietly gained an
-- image URL would change what every one of those screens renders.
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros."user"
   where "id" like '5eed%' and "image" is not null),
  'no demo person carries an image URL, so the UI renders its monogram');

-- One GitHub-shaped account, Ken's — mockup 01's "Continue with GitHub" resolves to
-- the person driving the dev stack, and to nobody else.
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.account acct
     join ouroboros."user" person on person."id" = acct."userId"
    where acct."providerId" = 'github'
      and acct."id" like '5eed%'
      and acct."id" = '5eed0004-0000-4000-8000-000000000001'
      and acct."accountId" = '900000001'
      and person."email" = 'ken@acme-robotics.dev'),
  'Ken holds the one GitHub-shaped account, with the documented id');

-- Three credential accounts, one per person (#705, #709): `accountId` is the user's
-- own id — what the library's credential provider writes — and `password` is a real
-- scrypt hash in the `salt:key` shape BetterAuth's verifier accepts. The hash is
-- asserted by shape rather than by value: the shape is the contract with the
-- verifier, and tests/seed.test.sh pins the exact literals.
select pg_temp.must_hold(
  (select count(*) = 3 from ouroboros.account acct
     join ouroboros."user" person on person."id" = acct."userId"
    where acct."providerId" = 'credential'
      and acct."id" like '5eed0008-%'
      and acct."accountId" = person."id"
      and acct."password" ~ '^[0-9a-f]{32}:[0-9a-f]{128}$'),
  'each demo person holds a credential account with a verifier-shaped password hash');

-- Nothing but identity and the documented dev credential came across: no token,
-- because a null there is the honest state "recognised, has not signed in yet" — and a
-- password hash on anything but a credential account would be a row no provider
-- writes.
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.account
   where "id" like '5eed%'
     and ("accessToken" is not null or "refreshToken" is not null)),
  'no demo account carries a token');

select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.account
   where "id" like '5eed%'
     and "providerId" <> 'credential'
     and "password" is not null),
  'only credential accounts carry a password hash');

-- ---------------------------------------------------------------------------
-- Who they are in each workspace.
--
-- The roles spread so every organization has exactly one owner and the role gate has
-- someone to refuse in each shared workspace; Ken belongs to all three, which is what
-- makes Step 2 render three rows for the person the dev stack signs in as.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 3 from ouroboros.member membership
     join ouroboros."user" person on person."id" = membership."userId"
    where membership."organizationId" = '5eed0001-0000-4000-8000-000000000001'
      and (person."email", membership."role") in (
        ('ken@acme-robotics.dev',   'owner'),
        ('maya@acme-robotics.dev',  'admin'),
        ('jorge@acme-robotics.dev', 'member'))),
  'the three demo people hold owner, admin and member in acme-robotics');

select pg_temp.must_hold(
  (select count(*) = 2 from ouroboros.member membership
     join ouroboros."user" person on person."id" = membership."userId"
    where membership."organizationId" = '5eed0001-0000-4000-8000-000000000002'
      and (person."email", membership."role") in (
        ('maya@acme-robotics.dev', 'owner'),
        ('ken@acme-robotics.dev',  'member'))),
  'acme-labs is Maya''s: she owns it, and Ken is only a member there');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.member membership
     join ouroboros."user" person on person."id" = membership."userId"
    where membership."organizationId" = '5eed0001-0000-4000-8000-000000000003'
      and person."email" = 'ken@acme-robotics.dev'
      and membership."role" = 'owner'),
  'Ken owns his personal workspace');

-- Each organization has one owner and no more: the invariant the schema leaves to the
-- application is at least satisfied by the data every developer starts from.
select pg_temp.must_hold(
  (select count(*) = 3 from ouroboros.member
   where "organizationId" like '5eed0001-%' and "role" = 'owner'),
  'each of the three demo organizations has exactly one owner');

-- …and exactly the six memberships above — a seventh row would be invisible to the
-- pair assertions and would put a stranger into every member list the mockups render.
select pg_temp.must_hold(
  (select count(*) = 6 from ouroboros.member
   where "organizationId" like '5eed0001-%'),
  'the three demo organizations have exactly six memberships between them');

-- ---------------------------------------------------------------------------
-- Where the loop may run.
--
-- Step 2's numbers: acme-robotics on with four repositories, acme-labs off with none,
-- kensuenobu on with two.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.github_orgs
   where id = '5eed0005-0000-4000-8000-000000000001'
     and organization_id = '5eed0001-0000-4000-8000-000000000001'
     and login = 'acme-robotics'
     and enabled
     and installed_at is null),
  'the org acme-robotics is seeded and enabled, with no GitHub App installation claimed');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.github_orgs
   where id = '5eed0005-0000-4000-8000-000000000002'
     and organization_id = '5eed0001-0000-4000-8000-000000000002'
     and login = 'acme-labs'
     and not enabled
     and installed_at is null),
  'the org acme-labs is seeded and disabled — the row whose switch Step 2 draws off');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.github_orgs
   where id = '5eed0005-0000-4000-8000-000000000003'
     and organization_id = '5eed0001-0000-4000-8000-000000000003'
     and login = 'kensuenobu'
     and enabled
     and installed_at is null),
  'the org kensuenobu is seeded and enabled, with no GitHub App installation claimed');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.github_repos
   where id = '5eed0006-0000-4000-8000-000000000001'
     and org_id = '5eed0005-0000-4000-8000-000000000001'
     and name = 'helios-firmware'
     and enabled
     and default_branch = 'main'),
  'the repo helios-firmware is seeded under acme-robotics and enabled');

-- The counts the screen shows are counts of *enabled* repositories, and every seeded
-- repository is enabled — so these are also counts of rows.
select pg_temp.must_hold(
  (select count(*) = 4 from ouroboros.github_repos
   where org_id = '5eed0005-0000-4000-8000-000000000001' and enabled),
  'acme-robotics holds four enabled repositories — the count Step 2 renders');

select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.github_repos
   where org_id = '5eed0005-0000-4000-8000-000000000002'),
  'acme-labs holds no repositories at all');

select pg_temp.must_hold(
  (select count(*) = 2 from ouroboros.github_repos
   where org_id = '5eed0005-0000-4000-8000-000000000003' and enabled),
  'kensuenobu holds two enabled repositories — the count Step 2 renders');

-- Scope is the conjunction of the two flags (V003), so what is *in scope* is a
-- different statement from any row count: acme-labs's org flag is off, and the six
-- runnable repositories all belong to the two enabled orgs.
select pg_temp.must_hold(
  (select count(*) = 6 from ouroboros.github_repos repo
     join ouroboros.github_orgs org on org.id = repo.org_id
    where org.organization_id like '5eed0001-%'
      and repo.enabled and org.enabled),
  'six repositories are in scope across the three demo organizations: both flags true');

-- ---------------------------------------------------------------------------
-- The id convention.
--
-- Every row this seed creates carries a `5eed…` id, and that is what lets a developer
-- reading a log or a URL tell demo data from something they made. Asserted per table
-- rather than trusted, because a row added to the seed with a generated id would be
-- invisible to every assertion above and would break the convention silently.
--
-- The BetterAuth tables hold their ids as text, the extension tables as uuids; casting
-- the latter makes the union one type.
--
-- `member` is deliberately not in the union. On a database seeded from empty its six
-- rows carry `5eed0007…` ids; on a database V006 *migrated*, the three memberships
-- that predate #709 exist under ids the migration minted — the pair was the old
-- primary key, so there was no id to preserve — and the seed's inserts land on the
-- (organizationId, userId) conflict and change nothing. Both are correct states, the
-- membership content itself is pinned by the assertions above, and an id-shape
-- assertion here would fail every developer whose database was migrated rather than
-- recreated.
-- ---------------------------------------------------------------------------
-- Each table is counted over the prefix the base seed gives it (`5eed0001…` organizations
-- through `5eed0008…` credential accounts), not over `5eed…` at large: R__dev_seed_onboarding.sql
-- (#383) writes an organization, a GitHub account and two repositories of its own under
-- `5eed0049…`–`5eed004c…`, and those are that seed's to count.
select pg_temp.must_hold(
  (select count(*) = 20 from (
     select "id" from ouroboros.organization where "id" like '5eed0001-%'
     union all
     select "id" from ouroboros."user" where "id" like '5eed0003-%'
     union all
     select "id" from ouroboros.account where "id" like '5eed0004-%' or "id" like '5eed0008-%'
     union all
     select id::text from ouroboros.tenant_domains where id::text like '5eed0002-%'
     union all
     select id::text from ouroboros.github_orgs where id::text like '5eed0005-%'
     union all
     select id::text from ouroboros.github_repos where id::text like '5eed0006-%'
   ) as seeded),
  'the base seed created its twenty fixed-id rows and no twenty-first');

-- ===========================================================================
-- R__dev_seed_dashboard.sql — mockup 02, number for number.
--
-- Every assertion below is scoped to the ids the dashboard seed creates
-- (`5eed0009…` runs, `5eed000a…` queue items, `5eed000b…` usage events) rather than to
-- the tables at large. A developer who inserted a run of their own to try something must
-- not fail this suite, and an aggregate over "every row in `runs`" would be an assertion
-- about their afternoon rather than about the seed.
--
-- The counts are exact, which is what makes this file the idempotency test for the
-- dashboard seed as well: applying it twice would double every one of them.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Active loops — the `c-8` card and the *Loops live* stat.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 3 from ouroboros.runs run
     join ouroboros.organization org on org."id" = run.organization_id
    where org."slug" = 'acme-robotics'
      and run.id::text like '5eed0009%'
      and run.finished_at is null),
  'three loops are live in acme-robotics — the Loops live stat');

-- Row for row, with the stage meter and the model pill the card renders. `finished_at` is
-- null on all three (runs_terminal_finished_at), which is what puts them in this card and
-- not the completions one.
select pg_temp.must_hold(
  (select count(*) = 3 from ouroboros.runs run
    where run.id::text like '5eed0009%'
      and (run.issue_number, run.workflow_tag, run.model, run.status,
           run.stage_label, run.stage_index, run.stage_total) in (
        (482, 'standard-fix', 'claude-fable-5',     'coding',   'Implementing', 4, 6),
        (479, 'feature-loop', 'claude-sonnet-5',    'building', 'Build farm',   5, 7),
        (476, 'deps-refresh', 'ollama/qwen3-coder', 'review',   'Self-review',  6, 6))),
  'the three live runs are #482 coding, #479 building and #476 in review, as the mockup draws them');

-- No pull request on a live run: the active table has no PR column, and a number here
-- would be a number outside the mockup.
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.runs run
    where run.id::text like '5eed0009%'
      and run.finished_at is null
      and (run.pr_number is not null or run.checks_total is not null)),
  'no live run claims a pull request or a check count');

-- ---------------------------------------------------------------------------
-- Recently closed by the loop — the four rows of the `c-7` card.
--
-- The card is `order by finished_at desc limit 4`, so this asserts both the content and
-- that these four are the newest terminal runs in the workspace — a fifth, newer row
-- would render in their place.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 4 from (
     select run.issue_number, run.pr_number, run.model, run.status,
            run.checks_passed, run.checks_total,
            (run.finished_at - run.started_at) as cycle
       from ouroboros.runs run
       join ouroboros.organization org on org."id" = run.organization_id
      where org."slug" = 'acme-robotics'
        and run.id::text like '5eed0009%'
        and run.finished_at is not null
      order by run.finished_at desc
      limit 4) as newest
   where (newest.issue_number, newest.pr_number, newest.model, newest.status,
          newest.checks_passed, newest.checks_total, newest.cycle) in (
     (474, 512, 'claude-fable-5',      'merged',      14, 14, interval '11 minutes'),
     (471, 509, 'copilot/gpt-5-codex', 'merged',      14, 14, interval '19 minutes'),
     (468, 507, 'ollama/qwen3-coder',  'merged',      12, 12, interval  '6 minutes'),
     (465, 504, 'claude-sonnet-5',     'needs_human', 13, 14, interval '42 minutes'))),
  'the four newest closed runs are #474→PR#512 … #465→PR#504, with the mockup''s cycles and checks');

-- ---------------------------------------------------------------------------
-- The stat row's history, and the loop-pulse metrics.
--
-- These are the numbers #70 computes; asserting them here is what makes "the aggregate
-- endpoint reproduces every mockup number" a property of the data rather than a hope
-- about the query.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 27 from ouroboros.runs run
     join ouroboros.organization org on org."id" = run.organization_id
    where org."slug" = 'acme-robotics'
      and run.id::text like '5eed0009%'
      and run.status = 'merged'
      and run.finished_at >= now() - interval '7 days'),
  'twenty-seven runs merged in the trailing seven days — PRs merged · 7d');

-- `▲ 8 vs last week` is a comparison, so the week before has to hold nineteen.
select pg_temp.must_hold(
  (select count(*) = 19 from ouroboros.runs run
     join ouroboros.organization org on org."id" = run.organization_id
    where org."slug" = 'acme-robotics'
      and run.id::text like '5eed0009%'
      and run.status = 'merged'
      and run.finished_at >= now() - interval '14 days'
      and run.finished_at <  now() - interval  '7 days'),
  'nineteen merged in the week before that, which is what makes the delta ▲ 8');

select pg_temp.must_hold(
  (select count(*) = 2 from ouroboros.runs run
     join ouroboros.organization org on org."id" = run.organization_id
    where org."slug" = 'acme-robotics'
      and run.id::text like '5eed0009%'
      and run.status = 'needs_human'
      and run.finished_at >= now() - interval '7 days'),
  'two runs stopped for a human this week — Human interventions');

-- *Avg. cycle time* — over every run that closed in the window, including the two that
-- stopped for a human. Exact rather than approximate: the seed's cycle spread is built to
-- sum to 29 × 860s, and a row added or removed without re-doing that arithmetic fails
-- here rather than quietly rendering 14m 19s.
select pg_temp.must_hold(
  (select avg(run.finished_at - run.started_at) = interval '14 minutes 20 seconds'
     from ouroboros.runs run
     join ouroboros.organization org on org."id" = run.organization_id
    where org."slug" = 'acme-robotics'
      and run.id::text like '5eed0009%'
      and run.finished_at >= now() - interval '7 days'),
  'the twenty-nine runs closed this week average exactly 14m 20s — Avg. cycle time');

-- *Autonomous merge rate* — 46 merged of 50 closed across the fourteen days #68 seeded, which
-- is 92% with no rounding. See R__dev_seed_dashboard.sql's header for why the population
-- is the seeded history and not the trailing week: 27 merged of *any* integer number of
-- closed runs cannot be 92%. Scoped to fourteen days — the dashboard's own window — since
-- #409 added five older `CVE bump` launches (R__dev_seed_workspace_knowledge.sql) that no
-- dashboard window reaches.
select pg_temp.must_hold(
  (select count(*) filter (where run.status = 'merged') = 46 and count(*) = 50
     from ouroboros.runs run
     join ouroboros.organization org on org."id" = run.organization_id
    where org."slug" = 'acme-robotics'
      and run.id::text like '5eed0009%'
      and run.finished_at >= now() - interval '14 days'),
  'forty-six of the fifty closed runs merged — 92% exactly, the Autonomous merge rate');

-- Every status the CHECK admits is exercised, `failed` included — the one outcome no card
-- on mockup 02 draws, and the one a fixture is otherwise least likely to have.
select pg_temp.must_hold(
  (select count(distinct run.status) = 6 from ouroboros.runs run
    where run.id::text like '5eed0009%'),
  'the seeded runs exercise all six statuses, including failed');

-- The failed run is the one with no pull request — a run can fail before it opens one,
-- which is the case runs_merged_has_pr deliberately permits and runs_checks_paired
-- requires to be both-null rather than 0/0.
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.runs run
    where run.id::text like '5eed0009%'
      and run.status = 'failed'
      and run.pr_number is null
      and run.checks_passed is null and run.checks_total is null),
  'the one failed run carries no pull request and no checks');

-- Fifty-three are #68's; the five below `#300` are the knowledge seed's older `CVE bump`
-- launches (#409), built from the same recipe and prefix.
select pg_temp.must_hold(
  (select count(*) = 58 and count(*) filter (where run.issue_number >= 300) = 53
     from ouroboros.runs run
    where run.id::text like '5eed0009%'),
  'the dashboard seed created fifty-three runs, the knowledge seed five older ones, and no fifty-ninth');

-- ---------------------------------------------------------------------------
-- The loop numbers, and the stage history behind the meter (#298).
--
-- V045 gave a run three facts the Run Console's page head is rendered from and made the
-- stage meter derivable from history rather than stored on the run. Both halves are
-- asserted here, because both are things only a seeded database can show: that the seed
-- writes the numbers mockup 10 prints, and that the derived meter and V008's columns agree
-- for every run in the workspace — which is the amendment on #64 verified against these
-- seeds rather than promised.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 58 and count(distinct loop_seq) = 58
      and bool_and(loop_seq = 1365 + issue_number)
     from ouroboros.runs run
    where run.id::text like '5eed0009%')
   and (select loop_seq = 1847 from ouroboros.runs
         where id::text like '5eed0009%' and issue_number = 482),
  'every seeded run carries a distinct loop number, and #482 is Loop #1847 — the number mockup 10''s page head prints');

select pg_temp.must_hold(
  (select count(*) = 20 from ouroboros.run_stages stage
    where stage.id::text like '5eed000c%'),
  'the dashboard seed created twenty stage rows and no twenty-first');

-- The three live loops, and only they, have history. The fifty closed runs keep V008's
-- columns and nothing else, which is what leaves both sides of the amendment exercised by
-- one database.
select pg_temp.must_hold(
  (select count(*) = 3 from (
     select distinct run.issue_number
       from ouroboros.run_stages stage
       join ouroboros.runs run on run.id = stage.run_id
      where stage.id::text like '5eed000c%') live)
   and (select count(*) = 0
          from ouroboros.run_stages stage
          join ouroboros.runs run on run.id = stage.run_id
         where stage.id::text like '5eed000c%' and run.finished_at is not null),
  'the three live loops carry stage history and the fifty closed runs do not');

-- The acceptance criterion the amendment is answerable to: the dashboard's stage display
-- is the same after it. `runs_with_stage` is what a DASH read moves onto, and for every one
-- of the fifty-eight it answers exactly what `runs` answers today — derived for the three
-- that have history, fallen back for the fifty-five that do not.
select pg_temp.must_hold(
  (select count(*) = 0
     from ouroboros.runs_with_stage staged
     join ouroboros.runs plain on plain.id = staged.id
    where plain.id::text like '5eed0009%'
      and (staged.stage_label, staged.stage_index, staged.stage_total)
          is distinct from (plain.stage_label, plain.stage_index, plain.stage_total)),
  'the derived stage meter agrees with V008''s columns for all fifty-eight seeded runs — the dashboard renders identically after the amendment');

-- #482's stepper, as mockup 10 draws it: three stages done, `implement` on its second of
-- three attempts, and the warn note composed from the transition rather than written by
-- this seed — which could not write it if it wanted to, `note` being generated always.
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.run_stages stage
     join ouroboros.runs run on run.id = stage.run_id
    where run.id::text like '5eed0009%' and run.issue_number = 482
      and stage.stage_key = 'implement' and stage.attempt = 1
      and stage.status = 'failed')
   and (select stage.max_attempts = 3 and stage.status = 'active'
           and stage.note = 'attempt 1 failed tests — loop returned from gate ↺'
          from ouroboros.run_stages stage
          join ouroboros.runs run on run.id = stage.run_id
         where run.id::text like '5eed0009%' and run.issue_number = 482
           and stage.stage_key = 'implement' and stage.attempt = 2),
  'run #482 is on attempt 2 of 3 at Implementing, with attempt 1 failed and the gate-return note composed from the transition');

-- And the three captions mockup 10's first three nodes print, computed from the timestamps
-- the seed wrote rather than stored anywhere.
select pg_temp.must_hold(
  (select count(*) = 3 from ouroboros.run_stages stage
     join ouroboros.runs run on run.id = stage.run_id
    where run.id::text like '5eed0009%' and run.issue_number = 482
      and (stage.stage_key, stage.finished_at - stage.started_at) in (
        ('queued',  interval '4 seconds'),
        ('analyze', interval '1 minute 12 seconds'),
        ('plan',    interval '2 minutes 5 seconds'))),
  'the first three stages of #482 last 0m 04s, 1m 12s and 2m 05s — mockup 10''s own captions, computed from two timestamps');

-- ---------------------------------------------------------------------------
-- Up next in queue — the `c-5` card and the *Queued issues* stat.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 12 and sum(item.est_minutes) = 580
     from ouroboros.queue_items item
     join ouroboros.organization org on org."id" = item.organization_id
    where org."slug" = 'acme-robotics'
      and item.id::text like '5eed000a%'),
  'twelve issues are queued and their estimates total 580 minutes — 12, est. 9h 40m');

-- The five the card draws, in the order it draws them.
select pg_temp.must_hold(
  (select count(*) = 5 from ouroboros.queue_items item
    where item.id::text like '5eed000a%'
      and (item.position, item.issue_number, item.effort, item.workflow_tag) in (
        (1, 485, 'm',  'standard-fix'),
        (2, 486, 'l',  'feature-loop'),
        (3, 488, 'xs', 'docs-loop'),
        (4, 490, 'xl', 'deps-refresh'),
        (5, 491, 's',  'standard-fix'))),
  'the queue head is #485 M, #486 L, #488 XS, #490 XL, #491 S — the five rows the card draws');

-- Dense from 1, which is the writer's convention rather than a constraint (V009 leaves
-- density to the writer so a reorder can defer). The seed is that writer, so it keeps it.
select pg_temp.must_hold(
  (select min(item.position) = 1 and max(item.position) = 12
          and count(distinct item.position) = 12
     from ouroboros.queue_items item
    where item.id::text like '5eed000a%'),
  'the queue is densely ordered from 1 to 12, with no position claimed twice');

-- All five chips, which is what makes the card's styling and #73's filters honest.
select pg_temp.must_hold(
  (select count(distinct item.effort) = 5 from ouroboros.queue_items item
    where item.id::text like '5eed000a%'),
  'the queue exercises all five effort chips');

-- One item is deliberately unestimated — null is *not estimated*, which is not zero, and
-- `sum` skipping it is what the 580 above already depends on.
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.queue_items item
    where item.id::text like '5eed000a%' and item.est_minutes is null),
  'exactly one queued issue carries no estimate, so the null path has a fixture');

-- ---------------------------------------------------------------------------
-- Token spend · today — the ledger behind the fourth stat.
--
-- The day is UTC, fixed by `token_usage_daily` rather than by the session (V010), so this
-- reads the view rather than the table and gets the same answer from any connection.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select sum(day.tokens_total) = 4200000 and count(*) = 4 and sum(day.events) = 18
     from ouroboros.token_usage_daily day
     join ouroboros.organization org on org."id" = day.organization_id
    where org."slug" = 'acme-robotics'
      and day.day = (now() at time zone 'utc')::date),
  'today holds 4.2M tokens across four providers, in eighteen events — Token spend · today');

-- **Sixteen and not twelve, and 4.2M all the same** (#302). The card prints a token total, a
-- cost and a provider count; it does not print how many calls those took. AO.5 needed `#482`'s
-- own spend to be four rows of its own — mockup 10's Resources card is a `sum` over them —
-- so R__dev_seed_dashboard.sql's one 900 000-token `claude-fable-5` event gave up 212 000 of
-- them and its attribution, and R__dev_seed_run_console.sql wrote them back as four. The
-- three figures above are what the mockup fixes and they are exactly where they were; the
-- event count is this seed's own bookkeeping, and it moved.
--
-- **Eighteen since #356** (AW.5), for the same reason one page on: mockup 12's Spend card sums
-- `#482` to 284k, so the same unattributed event gave up another 72 000 tokens and
-- R__dev_seed_verification.sql wrote them back as two rows — the correction round and the
-- verification pass.

-- `≈ $18.60`, and the `≈` itself: the priced events total 1 860 cents, and the three
-- unpriced ones (local inference on the workstation) are why the figure is a lower bound.
select pg_temp.must_hold(
  (select sum(day.cost_cents) = 1860 and sum(day.unpriced_events) = 3
     from ouroboros.token_usage_daily day
     join ouroboros.organization org on org."id" = day.organization_id
    where org."slug" = 'acme-robotics'
      and day.day = (now() at time zone 'utc')::date),
  'the priced events total $18.60 and three are unpriced — which is what the card''s ≈ means');

-- Every event is today's, whatever hour the stack came up at. An event that fell into
-- yesterday would silently shrink the card rather than fail anything.
select pg_temp.must_hold(
  (select count(*) = 12 from ouroboros.token_usage usage
    where usage.id::text like '5eed000b%'
      and (usage.occurred_at at time zone 'utc')::date = (now() at time zone 'utc')::date
      and usage.occurred_at <= now()),
  'all twelve usage events fall inside the current UTC day, and none is in the future');

-- Attribution follows the model, and the events no run caused are the ordinary case V010
-- made `run_id` nullable for.
select pg_temp.must_hold(
  (select count(*) filter (where usage.run_id is not null) = 4
      and count(*) filter (where usage.run_id is null)     = 8
     from ouroboros.token_usage usage
    where usage.id::text like '5eed000b%'),
  'four of the dashboard''s usage events are attributed to a run and eight are not');

-- The fifth was the `claude-fable-5` one, and #302 took its attribution rather than its
-- tokens: `#482`'s spend has to total the 212k mockup 10's meter divides into 400k, and a
-- 900 000-token event is not that. It is four rows of `5eed002e…` now, asserted below with
-- the rest of the console's card.
select pg_temp.must_hold(
  (select count(*) = 4 and sum(usage.tokens_in + usage.tokens_out) = 212000
      and sum(usage.cost_cents) = 114
     from ouroboros.token_usage usage
    where usage.id::text like '5eed002e%'
      and right(usage.id::text, 6)::integer <= 4),
  'and the fifth became four rows of #482''s own, totalling 212k tokens and $1.14');

-- ---------------------------------------------------------------------------
-- Auto-merge when checks pass — the page's only write.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.workspace_settings settings
     join ouroboros.organization org on org."id" = settings.organization_id
     join ouroboros."user" person   on person."id" = settings.updated_by
    where org."slug" = 'acme-robotics'
      and settings.auto_merge_on_checks
      and person."email" = 'ken@acme-robotics.dev'),
  'acme-robotics has auto-merge on, attributed to the person who owns it');

-- ---------------------------------------------------------------------------
-- The empty-state fixture.
--
-- `kensuenobu` is the personal workspace #86 renders the zero-state cards against, and
-- `acme-labs` is empty for the same reason. This is the acceptance criterion "switching
-- the active organization to kensuenobu yields all-empty cards", stated where it can be
-- observed: the seed puts nothing in any of the four tables for either of them.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.runs run
     join ouroboros.organization org on org."id" = run.organization_id
    where org."slug" in ('kensuenobu', 'acme-labs')),
  'neither the personal workspace nor acme-labs has a run');

select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.queue_items item
     join ouroboros.organization org on org."id" = item.organization_id
    where org."slug" in ('kensuenobu', 'acme-labs')),
  'neither the personal workspace nor acme-labs has a queued issue');

select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.token_usage usage
     join ouroboros.organization org on org."id" = usage.organization_id
    where org."slug" in ('kensuenobu', 'acme-labs')),
  'neither the personal workspace nor acme-labs has spent a token');

-- No settings *row*, which is not the same as a row saying false — and the difference is
-- what V011's lazy creation is about. The view is what resolves it, so both halves are
-- asserted: no row, and a `false` that is not explicit.
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.workspace_settings settings
     join ouroboros.organization org on org."id" = settings.organization_id
    where org."slug" in ('kensuenobu', 'acme-labs')),
  'neither the personal workspace nor acme-labs has a settings row');

select pg_temp.must_hold(
  (select count(*) = 2 from ouroboros.workspace_settings_effective effective
     join ouroboros.organization org on org."id" = effective.organization_id
    where org."slug" in ('kensuenobu', 'acme-labs')
      and not effective.auto_merge_on_checks
      and not effective.is_explicit),
  'both empty workspaces read auto-merge off, and read it as a default rather than a choice');

-- ---------------------------------------------------------------------------
-- The id convention, for the dashboard seed's own rows.
--
-- Seventy-seven rows, seventy-seven `5eed…` ids, each under the prefix its table was
-- given — so a run, a queue item and a usage event are told apart on sight in a log or a
-- URL, and a row added later with a generated id is caught here rather than by nobody.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 77 from (
     -- #68's own fifty-three; the knowledge seed's five older launches share the prefix.
     select id from ouroboros.runs        where id::text like '5eed0009-0000-4000-8000-%'
                                            and issue_number >= 300
     union all
     select id from ouroboros.queue_items where id::text like '5eed000a-0000-4000-8000-%'
     union all
     select id from ouroboros.token_usage where id::text like '5eed000b-0000-4000-8000-%'
   ) as seeded),
  'the dashboard seed created its seventy-seven prefixed rows and no seventy-eighth');

-- ===========================================================================
-- R__dev_seed_providers.sql — mockup 07, card for card.
--
-- The third seed's rows: five `provider_connections` (`5eed000c…`), eleven
-- `provider_models` (`5eed000d…`) and the eleven `token_usage` events (`5eed000e…`) that
-- make the meters read what the mockup prints. Scoped to those ids and to `acme-robotics`,
-- for the reason the dashboard's assertions are: a developer who added a provider of their
-- own must not fail this suite.
--
-- The counts are exact, so this is the providers seed's idempotency test as well.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- The five cards.
--
-- One assertion per card, naming everything on it that is not a live API call: the kind
-- and name in its head, the status pill, the switch, the cap field, the capability line,
-- and the meta row's date and person. A seed that moved any of them would change what
-- mockup 07 renders, and this is where that is noticed.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.provider_connections conn
     join ouroboros.organization org  on org."id" = conn.organization_id
     join ouroboros."user" person     on person."id" = conn.added_by
    where conn.id = '5eed000c-0000-4000-8000-000000000001'
      and org."slug" = 'acme-robotics'
      and person."email" = 'ken@acme-robotics.dev'
      and conn.kind = 'anthropic'
      and conn.display_name = 'Anthropic Claude'
      and conn.status = 'active'
      and conn.enabled
      and conn.monthly_cap_cents = 60000
      and conn.capability_note = 'api.anthropic.com · primary coding lane'
      and (conn.created_at at time zone 'utc')::date = date '2026-06-12'
      and conn.credentials_encrypted like 'ouro.v1.%'),
  'the Anthropic card is seeded — connected, on, $600 cap, added by Ken on 2026-06-12');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.provider_connections conn
    where conn.id = '5eed000c-0000-4000-8000-000000000002'
      and conn.kind = 'cursor'
      and conn.display_name = 'Cursor'
      and conn.status = 'active'
      and conn.enabled
      and conn.monthly_cap_cents = 12000
      and conn.capability_note = 'api.cursor.com · used for second-opinion reviews'
      and (conn.created_at at time zone 'utc')::date = date '2026-07-02'
      and conn.credentials_encrypted like 'ouro.v1.%'),
  'the Cursor card is seeded — connected, on, $120 cap');

-- The one card that is not green. `status = 'error'` is what AC.1's taxonomy coarsens an
-- upstream failure to (#216), and `health` is what the last check measured — which #192
-- corrected to the `.phealth` chip mockup 06 draws, *degraded · elevated latency*. Mockup
-- 07's `△ 503 upstream · retrying` sits beside its *Test connection* button and is the reply
-- to a probe somebody clicked, not a stored snapshot; see the seed's header.
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.provider_connections conn
    where conn.id = '5eed000c-0000-4000-8000-000000000003'
      and conn.kind = 'copilot'
      and conn.display_name = 'GitHub Copilot'
      and conn.status = 'error'
      and conn.enabled
      and conn.monthly_cap_cents = 9500
      and conn.health ->> 'detail' = 'elevated latency'
      and conn.capability_note = 'billed through GitHub org acme-robotics'
      and (conn.created_at at time zone 'utc')::date = date '2026-06-18'),
  'the Copilot card is seeded — degraded upstream, still switched on, $95 cap');

-- The two local providers: an address, no cap, and no credential. Their cards are the ones
-- that render the mockup's em-dash where a cap would be.
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.provider_connections conn
    where conn.id = '5eed000c-0000-4000-8000-000000000004'
      and conn.kind = 'openai_compatible'
      and conn.display_name = 'OpenAI-compatible · local vLLM'
      and conn.base_url = 'http://10.0.4.20:8000/v1'
      and conn.status = 'active'
      and conn.enabled
      and conn.monthly_cap_cents is null
      and conn.credentials_encrypted is null
      and conn.capability_note = 'self-hosted · A100 ×2'),
  'the local vLLM card is seeded — an address, no cap, no key configured');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.provider_connections conn
    where conn.id = '5eed000c-0000-4000-8000-000000000005'
      and conn.kind = 'ollama'
      and conn.display_name = 'Ollama · workstation'
      and conn.base_url = 'http://ken-station.local:11434'
      and conn.status = 'active'
      and conn.enabled
      and conn.monthly_cap_cents is null
      and conn.credentials_encrypted is null
      and conn.capability_note = 'zero-cost lane — used for docs & commit messages'),
  'the Ollama card is seeded — a host, no cap, and no credential to hold');

-- …and no sixth, which would be a card mockup 07 does not draw.
select pg_temp.must_hold(
  (select count(*) = 5 from ouroboros.provider_connections conn
     join ouroboros.organization org on org."id" = conn.organization_id
    where org."slug" = 'acme-robotics'),
  'acme-robotics has exactly the mockup''s five connections');

-- The meta row's second half. *last used 3m ago* is only true measured from now, so these
-- are relative — and every one of them is in the past and recent, whatever hour the stack
-- came up at.
select pg_temp.must_hold(
  (select count(*) = 5 from ouroboros.provider_connections conn
    where conn.id::text like '5eed000c%'
      and conn.last_used_at <= now()
      and conn.last_used_at > now() - interval '2 hours'
      and conn.last_checked_at <= now()),
  'every seeded connection was used minutes ago and checked minutes ago');

-- ---------------------------------------------------------------------------
-- What discovery found — the chips and the pull-list.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 11 from ouroboros.provider_models model
    where model.id::text like '5eed000d%'),
  'the seed discovered eleven models across the five connections');

select pg_temp.must_hold(
  (select count(*) = 5
     from (select conn.kind, count(model.id) as chips
             from ouroboros.provider_connections conn
             left join ouroboros.provider_models model
               on model.provider_connection_id = conn.id
            where conn.id::text like '5eed000c%'
            group by conn.kind) as card
    where (card.kind, card.chips) in (('anthropic', 4), ('cursor', 1), ('copilot', 1),
                                      ('openai_compatible', 2), ('ollama', 3))),
  'each card lists what the mockup shows: four Anthropic chips, one each for Cursor and Copilot, two vLLM and three Ollama');

-- The pull-list's three tags, in bytes. `19 GB`, `63 GB` and `9.1 GB` are what AE.4 (#230)
-- formats these into — base ten, which is the unit Ollama itself prints.
select pg_temp.must_hold(
  (select array_agg(model.size_bytes order by model.size_bytes desc)
            = array[63000000000, 19000000000, 9100000000]::bigint[]
     from ouroboros.provider_models model
     join ouroboros.provider_connections conn on conn.id = model.provider_connection_id
    where conn.kind = 'ollama' and conn.id::text like '5eed000c%'),
  'the workstation''s three models carry the sizes the pull-list renders as 63 GB, 19 GB and 9.1 GB');

-- Only a locally-pulled model has a size. A cloud chip with a byte count would be a tag
-- claiming something nobody downloaded.
select pg_temp.must_hold(
  (select count(*) = 8 from ouroboros.provider_models model
     join ouroboros.provider_connections conn on conn.id = model.provider_connection_id
    where model.id::text like '5eed000d%'
      and conn.kind <> 'ollama'
      and model.size_bytes is null),
  'every model that is not on the workstation carries no size at all');

-- The chips print `display`, which is why the local ones differ from their model ids —
-- `llama-4-maverick` is served as `local/llama-4-maverick`.
select pg_temp.must_hold(
  (select array_agg(model.display order by model.display)
            = array['local/deepseek-v3.2', 'local/llama-4-maverick']
     from ouroboros.provider_models model
     join ouroboros.provider_connections conn on conn.id = model.provider_connection_id
    where conn.kind = 'openai_compatible' and conn.id::text like '5eed000c%'),
  'the vLLM chips print the namespaced display, not the raw model id');

-- The `priority tier` pill's *real signal* (AE.2): it is on the discovered models rather
-- than invented by the card, and no other connection claims one.
select pg_temp.must_hold(
  (select count(*) = 4 from ouroboros.provider_models model
     join ouroboros.provider_connections conn on conn.id = model.provider_connection_id
    where conn.kind = 'anthropic'
      and conn.id::text like '5eed000c%'
      and model.meta ->> 'tier' = 'priority')
   and (select count(*) = 0 from ouroboros.provider_models model
          join ouroboros.provider_connections conn on conn.id = model.provider_connection_id
         where conn.kind <> 'anthropic'
           and model.id::text like '5eed000d%'
           and model.meta ? 'tier'),
  'the priority-tier pill has four rows behind it, and no other card claims a tier');

-- Every chip carries the context length CH.2 (#585) merges with an adapter's param schema,
-- under the key `model_prices.meta` already uses.
select pg_temp.must_hold(
  (select count(*) = 11 from ouroboros.provider_models model
    where model.id::text like '5eed000d%'
      and (model.meta -> 'context_tokens') is not null
      and jsonb_typeof(model.meta -> 'context_tokens') = 'number'),
  'every discovered model reports a context length, spelled the way the price catalog spells it');

-- ---------------------------------------------------------------------------
-- The meters — the arithmetic three seeds share.
--
-- A card's *This month* figure is calendar-month spend over `token_usage`, summed for the
-- connection's kind, and it is **two seeds added together**: #68's twelve events of today
-- (beside #302's four, which came out of one of them) and this seed's eleven from earlier in
-- the month. The query below is the one V017's
-- header documents, so what is asserted is the meter itself rather than a restatement of
-- the seed.
--
-- **On the first of a month there is no "earlier this month"**, and the providers seed says
-- so: its rows fall on the last day of the previous one, and the meters read the day's
-- spend alone. Both branches are asserted, because a fixture that quietly meant something
-- else for one day in thirty is worse than one that says which day it is.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select coalesce(sum(usage.cost_cents), 0)
            = case when date_trunc('day', now() at time zone 'utc')
                        = date_trunc('month', now() at time zone 'utc')
                   then 1140 else 41280 end
     from ouroboros.token_usage usage
     join ouroboros.organization org on org."id" = usage.organization_id
    where org."slug" = 'acme-robotics'
      and usage.provider = 'anthropic'
      and usage.occurred_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'),
  'the Anthropic meter reads $412.80 of its $600 cap — or the day''s $11.40 alone, on the first of a month');

select pg_temp.must_hold(
  (select coalesce(sum(usage.cost_cents), 0)
            = case when date_trunc('day', now() at time zone 'utc')
                        = date_trunc('month', now() at time zone 'utc')
                   then 180 else 6410 end
     from ouroboros.token_usage usage
     join ouroboros.organization org on org."id" = usage.organization_id
    where org."slug" = 'acme-robotics'
      and usage.provider = 'cursor'
      and usage.occurred_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'),
  'the Cursor meter reads $64.10 of its $120 cap — or the day''s $1.80 alone, on the first of a month');

select pg_temp.must_hold(
  (select coalesce(sum(usage.cost_cents), 0)
            = case when date_trunc('day', now() at time zone 'utc')
                        = date_trunc('month', now() at time zone 'utc')
                   then 540 else 7600 end
     from ouroboros.token_usage usage
     join ouroboros.organization org on org."id" = usage.organization_id
    where org."slug" = 'acme-robotics'
      and usage.provider = 'copilot'
      and usage.occurred_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'),
  'the Copilot meter reads $76.00 of its $95 cap, which is the 80% the mockup draws as a warning');

-- The two zero meters, and they are zero for different reasons — which is the whole of
-- DASH-J.4's (#92) distinction, seeded in one workspace so it can be tested rather than
-- promised. Ollama's `$0.00 · 2.1M tokens on-box` is `null` costs: calls **nobody priced**.
-- vLLM's `$0.00 · no metered spend` is `cost_cents = 0`: calls that were priced, at nothing,
-- which is the only honest route to the `$0.00` mockup 06's `commit-msg` row prints
-- (decision M7). Until #192 it had no rows at all and its zero was an absence; a matrix that
-- has to compute an average cannot be given an absence to average.
select pg_temp.must_hold(
  (select coalesce(sum(usage.cost_cents), 0) = 0
      and sum(usage.tokens_in + usage.tokens_out)
            = case when date_trunc('day', now() at time zone 'utc')
                        = date_trunc('month', now() at time zone 'utc')
                   then 500000 else 2100000 end
     from ouroboros.token_usage usage
     join ouroboros.organization org on org."id" = usage.organization_id
    where org."slug" = 'acme-robotics'
      and usage.provider = 'ollama'
      and usage.occurred_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'),
  'the Ollama meter costs nothing and counts 2.1M on-box tokens — unpriced is not free of charge');

select pg_temp.must_hold(
  (select count(*) > 0
      and count(*) filter (where usage.cost_cents is null) = 0
      and sum(usage.cost_cents) = 0
     from ouroboros.token_usage usage
     join ouroboros.organization org on org."id" = usage.organization_id
    where org."slug" = 'acme-robotics'
      and usage.provider = 'openai_compatible'),
  'the local vLLM meter is zero because every call was priced at nothing, not because none was priced');

-- The other half of the same rule, stated the way a re-pricing pass would ask it: the
-- workspace holds **both** states, so a service that conflated them fails one assertion or
-- the other rather than passing both by accident.
select pg_temp.must_hold(
  (select count(*) filter (where usage.cost_cents is null) > 0
      and count(*) filter (where usage.cost_cents = 0)     > 0
     from ouroboros.token_usage usage
     join ouroboros.organization org on org."id" = usage.organization_id
    where org."slug" = 'acme-robotics'
      and usage.provider in ('ollama', 'openai_compatible')),
  'the local providers hold unpriced rows and zero-priced rows at once — the two are not the same state');

-- **Nothing this seed wrote lands on today**, which is what keeps mockup 02's *Token spend
-- · today* card #68's twelve events and #302's four and nothing besides. The dashboard
-- section above asserts the totals; this asserts the rule that protects them.
select pg_temp.must_hold(
  (select count(*) = 11 from ouroboros.token_usage usage
    where usage.id::text like '5eed000e%'
      and usage.occurred_at < date_trunc('day', now() at time zone 'utc') at time zone 'utc'
      and usage.occurred_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'
                                - interval '14 days'),
  'all eleven provider-spend events fall before today and inside the fortnight behind it');

-- ---------------------------------------------------------------------------
-- The empty workspaces, again — this time as the providers guidance fixture.
--
-- AE.6 (#233) renders the *connect your first provider* path against a workspace with no
-- connections, and `kensuenobu` is it. `acme-labs` is empty for the same reason the
-- dashboard seed leaves it empty.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.provider_connections conn
     join ouroboros.organization org on org."id" = conn.organization_id
    where org."slug" in ('kensuenobu', 'acme-labs')),
  'neither the personal workspace nor acme-labs has a provider connection — AE.6''s guidance fixture');

select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.provider_models model
     join ouroboros.provider_connections conn on conn.id = model.provider_connection_id
     join ouroboros.organization org on org."id" = conn.organization_id
    where org."slug" in ('kensuenobu', 'acme-labs')),
  'and neither has a discovered model, because neither has a connection to discover one on');

-- ---------------------------------------------------------------------------
-- The id convention, for the providers seed's own rows.
--
-- Twenty-seven rows under three prefixes — `5eed000c…` a connection, `5eed000d…` a
-- discovered model, `5eed000e…` a spend event — so a row added later with a generated id is
-- caught here rather than by nobody.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 27 from (
     select id from ouroboros.provider_connections where id::text like '5eed000c-0000-4000-8000-%'
     union all
     select id from ouroboros.provider_models      where id::text like '5eed000d-0000-4000-8000-%'
     union all
     select id from ouroboros.token_usage          where id::text like '5eed000e-0000-4000-8000-%'
   ) as seeded),
  'the providers seed created its twenty-seven prefixed rows and no twenty-eighth');

-- ===========================================================================
-- R__dev_seed_routing.sql — mockup 06, surface for surface.
--
-- The fourth seed's rows: nine `model_aliases` (`5eed000f…`), ten `task_kinds`
-- (`5eed0010…`), their ten `routes` plus the copilot's (`5eed0011…`), twenty-two ordered
-- `route_hops` (`5eed0012…`), three `escalation_rules` (`5eed0013…`) and the 370 routed `token_usage`
-- calls (`5eed0014…`) every number on the screen is aggregated out of.
--
-- **What this section is really testing is decision M7.** Every assertion below that names a
-- figure computes it — `avg`, `percentile_cont`, `sum` — because that is the only way to
-- prove the figure was not stored. An assertion that read a `dollars_per_run` column would
-- pass against a seed that had defeated the point of the ticket.
--
-- The counts are exact, so this is the routing seed's idempotency test as well.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- The nine aliases — eight bound, and what each resolves to; one unbound.
--
-- The matrix's pills and their grey resolution lines — `coder-max` → `claude-fable-5 ·
-- Anthropic`. Asserted through the join rather than against `model_id` alone, because the
-- line prints both halves and decision M1's whole point is that the second half lives in
-- exactly one place. `gpt5-experiments` cannot join: it is mockup 21's `gpt5-experiments`, and
-- the assertions after this one are about it.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 8 from (
     select alias.alias
       from (values
              ('coder-max',      'claude-fable-5',   'Anthropic Claude'),
              ('researcher-long-ctx', 'claude-sonnet-4-6', 'Anthropic Claude'),
              ('coder-std',      'claude-sonnet-5',  'Anthropic Claude'),
              ('sizer',          'claude-haiku-4-5', 'Anthropic Claude'),
              ('coder-fallback', 'gpt-5-codex',      'GitHub Copilot'),
              ('local-docs',     'qwen3-coder:32b',  'Ollama · workstation'),
              ('local-free',     'llama-4-maverick', 'OpenAI-compatible · local vLLM'),
              ('second-opinion', 'composer-2',       'Cursor')
            ) as expected (alias, model_id, connection)
       join ouroboros.organization org on org."slug" = 'acme-robotics'
       join ouroboros.model_aliases alias
         on alias.organization_id = org."id"
        and alias.alias = expected.alias
        and alias.model_id = expected.model_id
        and alias.enabled
       join ouroboros.provider_connections conn
         on conn.id = alias.provider_connection_id
        and conn.display_name = expected.connection
   ) as resolved),
  'the eight bound aliases resolve to the models and connections the matrix prints under them');

-- `gpt5-experiments` is unbound — no connection, `enabled = false` as V019 requires of it, naming a
-- model no provider here serves. It is the registry's `✗ no key — connect a provider` row
-- (CG.4, #582; decision R2), and the one alias the matrix never draws.
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.model_aliases alias
     join ouroboros.organization org on org."id" = alias.organization_id
    where org."slug" = 'acme-robotics'
      and alias.alias = 'gpt5-experiments'
      and alias.provider_connection_id is null
      and alias.model_id = 'gpt-5.2-preview'
      and not alias.enabled),
  'gpt5-experiments is seeded unbound, disabled, and naming gpt-5.2-preview — the registry''s no-key row');

select pg_temp.must_hold(
  (select count(*) = 9 from ouroboros.model_aliases alias
     join ouroboros.organization org on org."id" = alias.organization_id
    where org."slug" = 'acme-robotics'),
  'acme-robotics has exactly nine aliases — mockup 21''s eight plus #622''s researcher-long-ctx — and no tenth');

-- ---------------------------------------------------------------------------
-- Params and restrictions — mockup 21's chips, as the structure CH.2 (#585) derives them from.
--
-- Nine documents, asserted exactly, because the chips are a *derivation* and a derivation is
-- only tested if its inputs are known: `(max thinking)(400k budget)` is `{"thinking": "max",
-- "token_budget": 400000}`, `(8k out)` is `8192` and `(ctx 32k)` is `32768` — the powers of
-- two the chips abbreviate — and the two `—` cells are two empty documents. No display
-- string is stored anywhere, which tests/seed.test.sh asserts over the file itself.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 9 from (
     select alias.alias
       from (values
              ('coder-max',        '{"thinking": "max", "token_budget": 400000}', '{}'),
              ('researcher-long-ctx', '{"thinking": "std"}',                      '{}'),
              ('coder-std',        '{"thinking": "std"}',                         '{}'),
              ('sizer',            '{"temperature": 0, "max_output": 8192}',      '{}'),
              ('coder-fallback',   '{}',                                          '{}'),
              ('second-opinion',   '{}',                   '{"review_vote_only": true}'),
              ('local-docs',       '{"context_clamp": 32768}',                    '{}'),
              ('local-free',       '{}',                          '{"batch_ok": true}'),
              ('gpt5-experiments', '{}',                                          '{}')
            ) as expected (alias, params, restrictions)
       join ouroboros.organization org on org."slug" = 'acme-robotics'
       join ouroboros.model_aliases alias
         on alias.organization_id = org."id"
        and alias.alias = expected.alias
        and alias.params = expected.params::jsonb
        and alias.restrictions = expected.restrictions::jsonb
   ) as chipped),
  'all nine aliases carry exactly the params and restrictions mockup 21''s chips derive from, and the two dash cells carry nothing');

-- `second-opinion`'s restriction is the one a rule relies on: the review escalation adds it
-- as a vote, which is exactly what `review_vote_only` says this workspace allows (V019, R3).
-- And the effort ≥ L rule's `thinking: max` now sits on `coder-max` too — a *merge* at
-- resolution rather than a no-op, because the rule's document names `thinking` alone and
-- the merged result still carries the alias's budget.
select pg_temp.must_hold(
  (select (alias.params || (rule."then" #> '{use_alias,params}'))
            = '{"thinking": "max", "token_budget": 400000}'::jsonb
     from ouroboros.model_aliases alias
     join ouroboros.organization org on org."id" = alias.organization_id
     join ouroboros.escalation_rules rule
       on rule.organization_id = org."id" and rule.sort_order = 1
    where org."slug" = 'acme-robotics' and alias.alias = 'coder-max'),
  'the effort ≥ L rule merged over coder-max keeps the alias''s token budget — a merge, not a swap');

-- ---------------------------------------------------------------------------
-- The matrix — ten kinds, their descriptions, and the first two hops of each chain.
--
-- One assertion for the whole table, because the table is one thing: a row is its mono name,
-- the grey line under it, its route's tag pill, and the two alias pills to the right. Ten
-- rows match or this fails — the eight of mockup 06, then #622's research family.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 10 from (
     select kind.name
       from (values
              (1, 'analyze',    'Read the issue, map the affected code paths',
                  'analyze-primary',   'coder-std',      'local-docs'),
              (2, 'estimate',   'Size effort XS–XL before queueing',
                  'estimate-primary',  'sizer',          'local-free'),
              (3, 'plan',       'Decompose into steps, pick a workflow',
                  'plan-primary',      'coder-max',      'coder-std'),
              (4, 'implement',  'Write the change, run tests, iterate to green',
                  'implement-primary', 'coder-max',      'coder-fallback'),
              (5, 'test-gen',   'Generate unit and regression tests for the diff',
                  'testgen-primary',   'coder-fallback', 'coder-std'),
              (6, 'review',     'Self-review the PR against the acceptance criteria',
                  'review-primary',    'coder-max',      'coder-std'),
              (7, 'docs',       'Update READMEs, changelogs, operator manual',
                  'docs-primary',      'local-docs',     'sizer'),
              (8, 'commit-msg', 'Conventional-commit message from the staged diff',
                  'commitmsg-primary', 'local-free',     'sizer'),
              (9, 'research-plan', 'Plan an investigation and size its source budget',
                  'researchplan-primary', 'sizer',       'local-free'),
              (10, 'research',  'Synthesize cited findings into a research brief',
                  'research-primary',  'researcher-long-ctx', 'coder-std')
            ) as expected (sort_order, name, description, tag, primary_alias, fallback_alias)
       join ouroboros.organization org on org."slug" = 'acme-robotics'
       join ouroboros.task_kinds kind
         on kind.organization_id = org."id"
        and kind.name = expected.name
        and kind.description = expected.description
        and kind.sort_order = expected.sort_order
       join ouroboros.routes route
         on route.task_kind_id = kind.id and route.tag = expected.tag
       join ouroboros.route_hops first_hop
         on first_hop.route_id = route.id and first_hop.position = 1
       join ouroboros.model_aliases primary_alias
         on primary_alias.id = first_hop.model_alias_id
        and primary_alias.alias = expected.primary_alias
       join ouroboros.route_hops second_hop
         on second_hop.route_id = route.id and second_hop.position = 2
       join ouroboros.model_aliases fallback_alias
         on fallback_alias.id = second_hop.model_alias_id
        and fallback_alias.alias = expected.fallback_alias
   ) as rows_of_the_matrix),
  'the ten matrix rows are seeded in order, with the task, tag, primary and fallback each renders');

-- Every route has exactly one chain and every chain is dense from 1, which V016 makes a
-- correctness rule rather than a convention: `floor_hop_index` is a statement about a hop
-- *number*, and a chain numbered 1, 2, 5 makes "below fallback 2" mean nothing.
select pg_temp.must_hold(
  (select count(*) = 11 from (
     select route.id
       from ouroboros.routes route
       join ouroboros.organization org on org."id" = route.organization_id
       join ouroboros.route_hops hop on hop.route_id = route.id
      where org."slug" = 'acme-robotics'
      group by route.id
     having count(*) = max(hop.position) and min(hop.position) = 1
   ) as dense_chains),
  'every seeded chain numbers its hops densely from 1, which is what a floor index can mean');

-- ---------------------------------------------------------------------------
-- The route inspector — `implement-primary`, its three hops, and its three policies.
--
-- The one route the mockup opens. Hop 2 and hop 3 carry the sentences it prints; hop 1
-- carries **none**, because *"Primary · API key valid, 42ms to us-east"* is composed from
-- the position, the connection's status and a latency measured minutes ago. A note holding
-- that sentence would freeze the latency and make the hop disagree with the health chip.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 3 from (
     select hop.position
       from (values
              (1, 'coder-max',      null),
              (2, 'coder-fallback', 'Fallback on 5xx / timeouts'),
              (3, 'local-docs',     'Offline mode — keeps the loop turning without a network')
            ) as expected (position, alias, note)
       join ouroboros.organization org on org."slug" = 'acme-robotics'
       join ouroboros.routes route
         on route.organization_id = org."id" and route.tag = 'implement-primary'
       join ouroboros.route_hops hop
         on hop.route_id = route.id
        and hop.position = expected.position
        and hop.note is not distinct from expected.note
       join ouroboros.model_aliases alias
         on alias.id = hop.model_alias_id and alias.alias = expected.alias
   ) as inspector_chain),
  'the implement chain is coder-max → coder-fallback → local-docs, with the mockup''s two hop notes');

-- Local fallback **on**, the floor switch **off**, and `$2.50` — and the cap is this route's
-- alone. Null on the other nine is *no cap configured*, which is not the same as a default
-- of 250 quietly applied everywhere.
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.routes route
     join ouroboros.organization org on org."id" = route.organization_id
    where org."slug" = 'acme-robotics'
      and route.tag = 'implement-primary'
      and route.allow_local_fallback
      and route.floor_hop_index is null
      and route.max_cost_cents_per_run = 250),
  'implement-primary allows local fallback, sets no floor, and caps a run at $2.50');

select pg_temp.must_hold(
  (select count(*) = 10 from ouroboros.routes route
     join ouroboros.organization org on org."id" = route.organization_id
    where org."slug" = 'acme-robotics'
      and route.tag <> 'implement-primary'
      and route.allow_local_fallback
      and route.floor_hop_index is null
      and route.max_cost_cents_per_run is null),
  'the other ten routes allow local fallback and set neither a floor nor a cap');

-- The copilot's route (#1748): V142 gives every workspace the `copilot-workflow` kind, and this
-- workspace's is routed — one hop, `coder-std` — so a seeded copilot can reach a model.
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.task_kinds kind
     join ouroboros.organization org on org."id" = kind.organization_id
     join ouroboros.routes route on route.task_kind_id = kind.id and route.tag = 'copilot-primary'
     join ouroboros.route_hops hop on hop.route_id = route.id and hop.position = 1
     join ouroboros.model_aliases alias on alias.id = hop.model_alias_id and alias.alias = 'coder-std'
    where org."slug" = 'acme-robotics'
      and kind.name = 'copilot-workflow'
      and not exists (select 1 from ouroboros.route_hops other
                       where other.route_id = route.id and other.position > 1)),
  'the copilot-workflow kind routes through copilot-primary, one hop, coder-std');

-- …and every workspace has exactly one copilot kind, whether or not it is routed.
select pg_temp.must_hold(
  (select bool_and(copilot_kinds = 1) from (
     select count(kind.id) filter (where kind.name = 'copilot-workflow') as copilot_kinds
       from ouroboros.organization org
       left join ouroboros.task_kinds kind on kind.organization_id = org."id"
      group by org."id"
   ) as per_workspace),
  'every workspace has the copilot-workflow task kind (V142)');

-- …and exactly one estimate kind (V144, #123): the acme workspace's is the seed's, routed
-- through `estimate-primary`; every other workspace's is unrouted, which means the Ollama default.
select pg_temp.must_hold(
  (select bool_and(estimate_kinds = 1) from (
     select count(kind.id) filter (where kind.name = 'estimate') as estimate_kinds
       from ouroboros.organization org
       left join ouroboros.task_kinds kind on kind.organization_id = org."id"
      group by org."id"
   ) as per_workspace),
  'every workspace has the estimate task kind (V144)');

-- …and one each of `implement` and `docs` (V165, #2160): the kinds the estimator reads routes
-- for, so every workspace can create them on Model routing.
select pg_temp.must_hold(
  (select bool_and(implement_kinds = 1 and docs_kinds = 1) from (
     select count(kind.id) filter (where kind.name = 'implement') as implement_kinds,
            count(kind.id) filter (where kind.name = 'docs') as docs_kinds
       from ouroboros.organization org
       left join ouroboros.task_kinds kind on kind.organization_id = org."id"
      group by org."id"
   ) as per_workspace),
  'every workspace has the implement and docs task kinds (V165)');

select pg_temp.must_hold(
  (select sort_order = 2 and description = 'Size effort XS–XL before queueing'
     from ouroboros.task_kinds kind
     join ouroboros.organization org on org."id" = kind.organization_id
    where org."slug" = 'acme-robotics' and kind.name = 'estimate'),
  'the seeded workspace''s estimate kind keeps its place and description in the matrix');

-- ---------------------------------------------------------------------------
-- The escalation rules — `3 active`, and their sentences character for character.
--
-- `display` is generated by V018 from `"when"` and `"then"`, so what this asserts is that the
-- seeded *structure* renders the card. tests/constraints.sql asserts the same three strings
-- against hand-made fixtures; this asserts the workspace a developer actually opens has them.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 3 from (
     select rule.sort_order
       from (values
              (1, 'effort ≥ L → implement uses coder-max (max thinking)'),
              (2, 'security label → review adds second-opinion vote'),
              (3, 'docs-only diff → everything routes local')
            ) as expected (sort_order, display)
       join ouroboros.organization org on org."slug" = 'acme-robotics'
       join ouroboros.escalation_rules rule
         on rule.organization_id = org."id"
        and rule.sort_order = expected.sort_order
        and rule.display = expected.display
        and rule.enabled
   ) as active_rules),
  'the three escalation rules are enabled and render the card''s three sentences exactly');

-- The names inside those documents are names this workspace has, which is what V018's
-- deferred trigger enforces at write time — asserted here as the state it produced, because a
-- rule naming an alias nobody seeded would be a card pointing at nothing.
select pg_temp.must_hold(
  (select count(*) = 2 from ouroboros.escalation_rules rule
     join ouroboros.organization org on org."id" = rule.organization_id
     join ouroboros.task_kinds kind
       on kind.organization_id = org."id"
      and kind.name = coalesce(rule."then" #>> '{use_alias,task_kind}',
                               rule."then" #>> '{add_vote,task_kind}')
     join ouroboros.model_aliases alias
       on alias.organization_id = org."id"
      and alias.alias = coalesce(rule."then" #>> '{use_alias,alias}',
                                 rule."then" #>> '{add_vote,alias}')
    where org."slug" = 'acme-robotics'),
  'both rules that name a kind and an alias name ones this workspace has — the third names neither');

-- ---------------------------------------------------------------------------
-- `$/run avg` and `p50 latency` — computed, which is the whole of decision M7.
--
-- Eight rows, eight pairs, and every one of them an aggregate: `avg(cost_cents)` over the
-- kind's calls in the trailing thirty days, and `percentile_cont(0.5)` over their latencies.
-- Nothing on a route, an alias or a connection holds either figure, and this assertion could
-- not pass if anything did — it never reads such a column.
--
-- The `having` is exact equality with no rounding anywhere: the seed spreads each kind's
-- calls symmetrically around the mockup's figure, so the mean *is* the centre and the median
-- *is* the row at it.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 8 from (
     select expected.task_kind
       from (values
              ('analyze',     4.0000,  3100.0),
              ('estimate',    1.0000,  1200.0),
              ('plan',       31.0000,  9800.0),
              ('implement',  87.0000, 41000.0),
              ('test-gen',   12.0000, 17400.0),
              ('review',     22.0000, 12600.0),
              ('docs',        0.0000,  6300.0),
              ('commit-msg',  0.0000,   800.0)
            ) as expected (task_kind, cost_cents, latency_ms)
       join ouroboros.organization org on org."slug" = 'acme-robotics'
       join ouroboros.token_usage usage
         on usage.organization_id = org."id"
        and usage.task_kind = expected.task_kind
        and usage.occurred_at >= now() - interval '30 days'
      group by expected.task_kind, expected.cost_cents, expected.latency_ms
     having avg(usage.cost_cents) = expected.cost_cents
        and percentile_cont(0.5) within group (order by usage.latency_ms)
              = expected.latency_ms
   ) as computed_rows),
  'all eight matrix rows compute the mockup''s $/run avg and p50 latency out of usage alone');

-- The research family (#622) has done nothing yet, so its two rows have nothing to average and
-- nothing to take a median of — M7's em-dash, observed in the populated workspace rather than
-- only in an empty one. A seeded figure here would be a cost nobody incurred.
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.token_usage usage
     join ouroboros.organization org on org."id" = usage.organization_id
    where org."slug" = 'acme-robotics'
      and usage.task_kind in ('research', 'research-plan')),
  'the research and research-plan rows carry no usage, so their $/run and p50 are the em-dash');

-- ---------------------------------------------------------------------------
-- Spend by provider · 30d, and the local share.
--
-- Every seeded row falls inside the trailing thirty days, so this card is the calendar-month
-- meters mockup 07 draws — on every day of the month, including the first, when the month
-- window collapses and this one does not.
--
-- **Two of the four are not the mockup's**, and cannot be: thirty days is a superset of
-- month-to-date, so mockup 06's Cursor figure of $54.10 is $10.00 *below* a month total
-- mockup 07 pins at $64.10 over the same rows, and no seed can make a superset smaller than
-- what it contains. Copilot's $96.40 would need spend dated before the month began, in a
-- window that is empty on the last day of a 31-day month. The seed lands on the reading both
-- screens can hold at once and #192 asks for the design to be amended; what is asserted here
-- is that the figures are *computed*, and which four they are.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 4 from (
     select expected.provider
       from (values
              ('anthropic',         41280.0000),
              ('copilot',            7600.0000),
              ('cursor',             6410.0000),
              ('openai_compatible',     0.0000)
            ) as expected (provider, cost_cents)
       join ouroboros.organization org on org."slug" = 'acme-robotics'
       join ouroboros.token_usage usage
         on usage.organization_id = org."id"
        and usage.provider = expected.provider
        and usage.occurred_at >= now() - interval '30 days'
      group by expected.provider, expected.cost_cents
     having sum(usage.cost_cents) = expected.cost_cents
   ) as metered),
  'the 30-day spend card computes $412.80 Anthropic, $76.00 Copilot, $64.10 Cursor and $0.00 local');

-- *"Local models served 31% of all tokens."* — `tokens on the two local kinds / all tokens`,
-- over the same window, and it is exactly 31 rather than 31-ish.
select pg_temp.must_hold(
  (select 100 * sum(usage.tokens_in + usage.tokens_out)
                  filter (where usage.provider in ('ollama', 'openai_compatible'))
              = 31 * sum(usage.tokens_in + usage.tokens_out)
     from ouroboros.token_usage usage
     join ouroboros.organization org on org."id" = usage.organization_id
    where org."slug" = 'acme-robotics'
      and usage.occurred_at >= now() - interval '30 days'),
  'local models served exactly 31% of the workspace''s tokens over thirty days');

-- ---------------------------------------------------------------------------
-- The window, and the two figures this seed must not move.
--
-- Nothing lands on today, because mockup 02's *Token spend · today* card is #68's twelve
-- events and nothing else — the dashboard section above pins that number, and this is the
-- rule that protects it. Everything is inside thirty days, because the card and the matrix
-- both read that window and a row outside it would be a call the screen cannot see.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 370 from ouroboros.token_usage usage
    where usage.id::text like '5eed0014%'
      and usage.occurred_at < date_trunc('day', now() at time zone 'utc') at time zone 'utc'
      and usage.occurred_at >= now() - interval '30 days'
      and usage.task_kind is not null
      and usage.latency_ms is not null
      and usage.run_id is null),
  'all 370 routed calls fall before today and inside thirty days, each with a kind and a latency');

-- The rows the other three seeds wrote are the em-dash fixture from the other side: they are
-- spend, and they are not *routed* spend, so they contribute to the card and to no matrix row.
-- Twelve from the dashboard, eleven from the providers seed, and since #302 four more —
-- `#482`'s own, which mockup 10's Resources card sums and mockup 06's matrix must not: a
-- kind on them would join a p50 and a $/run that neither page asked this seed to move. #356
-- added two more of `#482`'s: the correction round's, untagged, and the verification pass's,
-- tagged `verify` — a name no task kind of the workspace has, so the matrix, which reads stats
-- only for its own kinds, still counts neither.
select pg_temp.must_hold(
  (select count(*) = 28 from ouroboros.token_usage usage
     join ouroboros.organization org on org."id" = usage.organization_id
    where org."slug" = 'acme-robotics'
      and usage.task_kind is null
      and usage.latency_ms is null),
  'the twenty-eight unrouted usage events carry no task kind and no latency, and no matrix row counts them');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.token_usage usage
     join ouroboros.organization org on org."id" = usage.organization_id
    where org."slug" = 'acme-robotics'
      and usage.task_kind is not null
      and usage.latency_ms is null
      and usage.task_kind = 'verify'
      and not exists (select 1 from ouroboros.task_kinds kind
                       where kind.organization_id = org."id" and kind.name = usage.task_kind)),
  'the one tagged but unrouted event is #482''s verification pass, under a kind no matrix row has');

-- ---------------------------------------------------------------------------
-- The empty workspace, again — this time as AA.6's routing-guidance fixture, and as the
-- only place M7's em-dash can actually be observed.
--
-- A workspace with no usage has nothing to average and nothing to take a median of, so both
-- aggregates are **null** — which is what the screen must render as `—` rather than as
-- `$0.00` and `0.0s`, both of which are excellent figures for work nobody has done.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 0 from (
     select 1 from ouroboros.model_aliases a
       join ouroboros.organization o on o."id" = a.organization_id
      where o."slug" in ('kensuenobu', 'acme-labs')
     union all
     select 1 from ouroboros.task_kinds k
       join ouroboros.organization o on o."id" = k.organization_id
      where o."slug" in ('kensuenobu', 'acme-labs')
        -- V142's copilot kind, V144's estimate kind and V165's implement and docs kinds are
        -- every workspace's; none has a route here (#1748, #123, #2160).
        and k.name not in ('copilot-workflow', 'estimate', 'implement', 'docs')
     union all
     select 1 from ouroboros.routes r
       join ouroboros.organization o on o."id" = r.organization_id
      where o."slug" in ('kensuenobu', 'acme-labs')
     union all
     select 1 from ouroboros.route_hops h
       join ouroboros.organization o on o."id" = h.organization_id
      where o."slug" in ('kensuenobu', 'acme-labs')
     union all
     select 1 from ouroboros.escalation_rules e
       join ouroboros.organization o on o."id" = e.organization_id
      where o."slug" in ('kensuenobu', 'acme-labs')
     union all
     select 1 from ouroboros.model_prices p
       join ouroboros.organization o on o."id" = p.organization_id
      where o."slug" in ('kensuenobu', 'acme-labs')
     union all
     select 1 from ouroboros.resolution_snapshots s
       join ouroboros.organization o on o."id" = s.organization_id
      where o."slug" in ('kensuenobu', 'acme-labs')
   ) as routing_rows),
  'neither the personal workspace nor acme-labs has an alias, a kind, a route, a hop, a rule, a price override or a resolution — the empty registry CI.6 renders its guidance against');

select pg_temp.must_hold(
  (select avg(usage.cost_cents) is null
      and percentile_cont(0.5) within group (order by usage.latency_ms) is null
     from ouroboros.token_usage usage
     join ouroboros.organization org on org."id" = usage.organization_id
    where org."slug" = 'kensuenobu'),
  'the personal workspace computes neither a $/run nor a p50 — the em-dash M7 requires, not a zero');

-- ---------------------------------------------------------------------------
-- The health strip — five chips, and two of them measured nothing.
--
-- #221 owns these rows; #192 corrected what `health` holds to the snapshot mockup 06's strip
-- prints, and this is the strip read back. Cursor's empty document is the load-bearing one:
-- *no latency was taken* is said by leaving the key out, never by a zero (V015, decision M8).
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 5 from (
     select conn.id
       from (values
              ('Anthropic Claude',               'active', '{"latency_ms": 42}'),
              ('Cursor',                         'active', '{}'),
              ('GitHub Copilot',                 'error',  '{"detail": "elevated latency"}'),
              ('OpenAI-compatible · local vLLM', 'active', '{"detail": "vLLM local"}'),
              ('Ollama · workstation',           'active',
               '{"detail": "workstation", "models": 3}')
            ) as expected (display_name, status, health)
       join ouroboros.organization org on org."slug" = 'acme-robotics'
       join ouroboros.provider_connections conn
         on conn.organization_id = org."id"
        and conn.display_name = expected.display_name
        and conn.status = expected.status
        and conn.health = expected.health::jsonb
   ) as chips),
  'the five health chips are seeded as mockup 06 draws them — 42ms, nothing, elevated latency, vLLM local, workstation · 3 models');

-- The registry's `⚠ degraded` cell is a provider fact, not a stored word: `coder-fallback`
-- binds to the one connection in `error`, with the detail the chip prints beside it, and
-- the word CH.5 (#588) derives from that appears in no row (tests/seed.test.sh holds the
-- file to it too). Decision R8 — alias health is derived, never probed and never typed.
select pg_temp.must_hold(
  (select conn.status = 'error' and conn.health ->> 'detail' = 'elevated latency'
     from ouroboros.model_aliases alias
     join ouroboros.organization org on org."id" = alias.organization_id
     join ouroboros.provider_connections conn on conn.id = alias.provider_connection_id
    where org."slug" = 'acme-robotics' and alias.alias = 'coder-fallback'),
  'coder-fallback binds to the Copilot connection in error with its note — what the registry derives ⚠ degraded from');

-- ---------------------------------------------------------------------------
-- `$ per 1M in·out` — four shapes and an absence, read through V012's lookup (#582).
--
-- The column is `ouroboros.model_price(workspace, kind, model)` per row, and six of the eight
-- answers come out of the bundled catalog without the seed's help: three `token` rows for
-- the Anthropic trio, `seat` for the Copilot kind, `usage` for the Cursor kind and `free`
-- for the Ollama kind. The seventh priced cell is the one override the routing seed writes —
-- `openai_compatible` is deliberately not free by kind (V012's header) — and the eighth is
-- **no row at all**: `gpt5-experiments` has no provider to look up by, `gpt-5.2-preview` is
-- in no catalog, and the cell renders `—` because R4 forbids inventing the number.
--
-- **The Anthropic figures are the catalog's, not the drawing's.** Mockup 21 reads `$15 · $75`
-- and `$3 · $15`; the vendored snapshot prices claude-fable-5 at $10 · $50 and claude-sonnet-5
-- at $2 · $10, and CG.2 (#580) settled that the catalog is the truth source. What is asserted
-- is that the priced cells are *computed* through the lookup, and which shape each is. #622's
-- `researcher-long-ctx` is a fourth token row: the catalog's claude-sonnet-4-6, 300¢ · 1500¢ per
-- 1M — the rate CM.3's research estimate prices synthesis at.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 8 from (
     select alias.alias
       from (values
              ('coder-max',      'token', 'bundled',  1000.0000, 5000.0000),
              ('researcher-long-ctx', 'token', 'bundled', 300.0000, 1500.0000),
              ('coder-std',      'token', 'bundled',   200.0000, 1000.0000),
              ('sizer',          'token', 'bundled',   100.0000,  500.0000),
              ('coder-fallback', 'seat',  'bundled',  null,      null),
              ('second-opinion', 'usage', 'bundled',  null,      null),
              ('local-docs',     'free',  'bundled',  null,      null),
              ('local-free',     'free',  'override', null,      null)
            ) as expected (alias, billing_mode, source, input_cents, output_cents)
       join ouroboros.organization org on org."slug" = 'acme-robotics'
       join ouroboros.model_aliases alias
         on alias.organization_id = org."id" and alias.alias = expected.alias
       join ouroboros.provider_connections conn
         on conn.id = alias.provider_connection_id
       cross join lateral ouroboros.model_price(org."id", conn.kind, alias.model_id) as price
      where price.billing_mode = expected.billing_mode
        and price.source = expected.source
        and price.input_cents_per_1m is not distinct from expected.input_cents
        and price.output_cents_per_1m is not distinct from expected.output_cents
   ) as priced),
  'the eight bound aliases price through model_price() as four token rows, a seat, a usage and two free — one of them the seeded override');

-- The override is one row, in one workspace, for the model `local-free` binds — both halves
-- of its match are read from the alias and the connection rather than typed, so it cannot
-- drift from the row it prices.
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.model_prices price
     join ouroboros.organization org on org."id" = price.organization_id
     join ouroboros.model_aliases alias
       on alias.organization_id = org."id" and alias.alias = 'local-free'
     join ouroboros.provider_connections conn on conn.id = alias.provider_connection_id
    where org."slug" = 'acme-robotics'
      and price.source = 'override'
      and price.match_provider_kind = conn.kind
      and price.match_model = alias.model_id
      and price.billing_mode = 'free'
      and price.id::text like '5eed0016-0000-4000-8000-%')
   and (select count(*) = 1 from ouroboros.model_prices where source = 'override'),
  'exactly one price override exists, and it is acme-robotics'' free vLLM row for the model local-free binds');

-- The absence, asserted: no row anywhere prices the unbound alias's model, so its cell is an
-- honest em-dash and not a zero.
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.model_prices where match_model = 'gpt-5.2-preview'),
  'gpt-5.2-preview has no price row, bundled or override — the registry''s dash is unpriced, not free');

-- ---------------------------------------------------------------------------
-- `Used by`, computed out of these rows and stored in none of them (#581).
--
-- CG.3's `alias_references` is the one definition mockup 21's count column, chip list and
-- delete guard all read (decision **R5**), and the seed is where it meets rows somebody
-- else wrote. `coder-max` is the assertion the ticket names: the inspector draws four chips
-- beside it, and three of them are routes whose chains this file seeds while the fourth is
-- the escalation rule that names it. Nothing stores that four.
--
-- **Eight aliases, and four of the counts are not the drawing's.** Mockup 21 reads
-- `3 routes` beside `coder-std`, `1 route` beside `sizer`, `2 routes` beside `local-docs`
-- and `1 route` beside `local-free`; the chains mockup 06 draws — and #192 seeds, hop for
-- hop — reference them 4, 3, 3 and 2 times. Both drawings cannot be right about the same
-- rows, and R5 settles which one moves: the column is *computed*, so the routing matrix is
-- the truth and the registry's four figures are a layout. #582's PR asks for the design to
-- be amended to these; what is asserted is that every count, the unbound row's zero
-- included, falls out of the view and is stored nowhere. #622's research routes move three of
-- them again — `coder-std` 5, `local-free` 3, `sizer` 4 — and add `researcher-long-ctx` at 1.
-- #1748's copilot route takes `coder-std` to 6.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(refs.ref_label order by refs.kind, refs.ref_label)
            = array['escalation:effort≥L', 'implement-primary', 'plan-primary', 'review-primary']
     from ouroboros.alias_references refs
     join ouroboros.organization org on org."id" = refs.organization_id
    where org."slug" = 'acme-robotics' and refs.alias = 'coder-max'),
  'the seeded coder-max reads back mockup 21''s four inspector chips — three route tags and the rule — and no fifth');

select pg_temp.must_hold(
  (select array_agg(counted.line order by counted.line) = array[
            'coder-fallback=2', 'coder-max=4', 'coder-std=6', 'gpt5-experiments=0',
            'local-docs=3', 'local-free=3', 'researcher-long-ctx=1', 'second-opinion=1',
            'sizer=4']
     from (select alias.alias || '=' || count(refs.ref_id) as line
             from ouroboros.model_aliases alias
             join ouroboros.organization org on org."id" = alias.organization_id
             left join ouroboros.alias_references refs on refs.alias_id = alias.id
            where org."slug" = 'acme-robotics'
            group by alias.alias) counted),
  'every seeded alias has a Used by count computed by a left join over the view, and none of them stores one');

-- The one the routing seed's own header argues about: `second-opinion` is in no chain at
-- all, and its count is real because the security-label rule names it. A reference index
-- that only followed foreign keys would report it as unreferenced and offer to delete it —
-- which V018 would then refuse, from a screen that had just said it was safe.
select pg_temp.must_hold(
  (select refs.kind = 'escalation' and refs.ref_label = 'escalation:security label'
     from ouroboros.alias_references refs
     join ouroboros.organization org on org."id" = refs.organization_id
    where org."slug" = 'acme-robotics' and refs.alias = 'second-opinion'),
  'second-opinion''s single reference is the rule that votes with it, and not a route');

-- ---------------------------------------------------------------------------
-- Run #482's resolution — the chain card as a stored row (#582, V024, decision R9).
--
-- One snapshot, for the run the dashboard seed already has, in the shape CH.6 (#589) reads
-- back: `implement` → `implement-primary` → `coder-max` → Anthropic (…Xq4A) →
-- `claude-fable-5`, resolved, 42ms. The card's nouns are asserted through the row's columns
-- and its first hop; the run number through the foreign key, because "run #482" is
-- `runs.issue_number` and not a label anybody typed.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.resolution_snapshots snap
     join ouroboros.organization org on org."id" = snap.organization_id
     join ouroboros.runs run on run.id = snap.run_id and run.organization_id = org."id"
    where org."slug" = 'acme-robotics'
      and run.issue_number = 482
      and snap.shape_version = 1
      and snap.task_kind = 'implement'
      and snap.route_tag = 'implement-primary'
      and snap.outcome = 'resolved'
      and snap.duration_ms = 42
      and snap.rules = '[]'::jsonb
      and snap.chain -> 0 ->> 'alias' = 'coder-max'
      and snap.chain -> 0 ->> 'model_id' = 'claude-fable-5'
      and snap.chain -> 0 -> 'provider' ->> 'kind' = 'anthropic'
      and snap.chain -> 0 -> 'provider' ->> 'key_suffix' = 'Xq4A'
      and snap.chain -> 0 -> 'provider' ->> 'status' = 'active'
      and (snap.chain -> 0 -> 'provider' ->> 'latency_ms')::int = 42
      and snap.chain -> 0 ->> 'decision' = 'kept'
      and snap.chain -> 0 ->> 'code' = 'provider_healthy'
      and snap.chain -> 0 ->> 'explanation' = 'Primary · healthy · 42ms'
      and (snap.chain -> 0 ->> 'duration_ms')::int = 42),
  'run #482''s snapshot reads back the chain card verbatim — implement → implement-primary → coder-max → Anthropic (…Xq4A) → claude-fable-5, resolved in 42ms');

-- The chain is the whole of `implement-primary` as Z.1 would have walked it, not the card's
-- one hop: the Copilot fallback is *dropped* because that connection is seeded in `error`,
-- with the sentence resolve() writes for it and no timing, and the local hop is kept in
-- reserve. That is the run console's transcript, and the caption's promise.
select pg_temp.must_hold(
  (select jsonb_array_length(snap.chain) = 3
      and snap.chain -> 1 ->> 'alias' = 'coder-fallback'
      and snap.chain -> 1 ->> 'decision' = 'dropped'
      and snap.chain -> 1 ->> 'code' = 'provider_error'
      and snap.chain -> 1 ->> 'explanation'
            = 'Fallback 1 dropped — GitHub Copilot is unreachable (elevated latency).'
      and snap.chain -> 1 -> 'provider' -> 'key_suffix' = 'null'::jsonb
      and snap.chain -> 1 -> 'duration_ms' = 'null'::jsonb
      and snap.chain -> 1 ->> 'note' = 'Fallback on 5xx / timeouts'
      and snap.chain -> 2 ->> 'alias' = 'local-docs'
      and snap.chain -> 2 ->> 'decision' = 'kept'
      and snap.chain -> 2 ->> 'code' = 'provider_healthy'
      and snap.chain -> 2 ->> 'explanation' = 'Fallback 2 · healthy · workstation'
      and snap.chain -> 2 ->> 'note' = 'Offline mode — keeps the loop turning without a network'
     from ouroboros.resolution_snapshots snap
    where snap.id::text like '5eed0017-0000-4000-8000-%'),
  'the stored chain is all three hops of implement-primary, with the Copilot fallback dropped for the error its connection is seeded in');

-- Every hop copies what its rows say rather than restating it: the chain's params are the
-- aliases' params, its provider names and states are the connections', and the first hop's
-- latency is the Anthropic connection's measured 42ms — the number the inspector prints.
select pg_temp.must_hold(
  (select count(*) = 3 from ouroboros.resolution_snapshots snap
     cross join lateral jsonb_array_elements(snap.chain) as hop
     join ouroboros.model_aliases alias
       on alias.organization_id = snap.organization_id
      and alias.alias = hop ->> 'alias'
      and alias.model_id = hop ->> 'model_id'
      and alias.params = hop -> 'params'
     join ouroboros.provider_connections conn
       on conn.id = alias.provider_connection_id
      and conn.kind = hop -> 'provider' ->> 'kind'
      and conn.display_name = hop -> 'provider' ->> 'display_name'
      and conn.status = hop -> 'provider' ->> 'status'
      and conn.health -> 'latency_ms'
            is not distinct from nullif(hop -> 'provider' -> 'latency_ms', 'null'::jsonb)
    where snap.id::text like '5eed0017-0000-4000-8000-%'),
  'every stored hop agrees with the alias and connection rows it was copied from');

-- The read the chain card makes — the latest snapshot touching an alias — finds it by
-- containment, and the unbound alias, which no chain can contain, is found by nothing.
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.resolution_snapshots
    where chain @> '[{"alias": "coder-max"}]'::jsonb)
   and (select count(*) = 0 from ouroboros.resolution_snapshots
         where chain @> '[{"alias": "gpt5-experiments"}]'::jsonb),
  'the chain card''s containment read finds run #482 by coder-max and finds nothing for the unbound alias');

-- It happened inside the run: after the run started, and before now.
select pg_temp.must_hold(
  (select snap.resolved_at > run.started_at and snap.resolved_at < now()
     from ouroboros.resolution_snapshots snap
     join ouroboros.runs run on run.id = snap.run_id
    where snap.id::text like '5eed0017-0000-4000-8000-%'),
  'the snapshot is stamped inside the run it belongs to, and moves with now() as the run does');

-- ---------------------------------------------------------------------------
-- The id convention, for the routing seed's own rows.
--
-- 426 rows under eight prefixes — an alias, a kind, a route, a hop, a rule, a routed call, a
-- price override and a resolution are each recognisable on sight in a log or a URL — so a
-- row added later with a generated id is caught here rather than by nobody. The `estimate`
-- and `copilot-workflow` kinds are not the seed's rows: V144 and V142 give every workspace
-- one, with a generated id, and the seed only places the first in the matrix (#123).
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 426 from (
     select id from ouroboros.model_aliases    where id::text like '5eed000f-0000-4000-8000-%'
     union all
     select id from ouroboros.task_kinds       where id::text like '5eed0010-0000-4000-8000-%'
     union all
     select id from ouroboros.routes           where id::text like '5eed0011-0000-4000-8000-%'
     union all
     select id from ouroboros.route_hops       where id::text like '5eed0012-0000-4000-8000-%'
     union all
     select id from ouroboros.escalation_rules where id::text like '5eed0013-0000-4000-8000-%'
     union all
     select id from ouroboros.token_usage      where id::text like '5eed0014-0000-4000-8000-%'
     union all
     select id from ouroboros.model_prices     where id::text like '5eed0016-0000-4000-8000-%'
     union all
     select id from ouroboros.resolution_snapshots
                                               where id::text like '5eed0017-0000-4000-8000-%'
   ) as seeded),
  'the routing seed created its 426 prefixed rows and no 427th');


-- ===========================================================================
-- R__dev_seed_audit.sql — the credential trail the Audit log button opens.
--
-- The fifth seed's rows: fourteen `audit_events` (`5eed0015…`), which are what mockup 07's
-- **Audit log** sheet renders and the only fixture any test of that sheet has.
--
-- **The assertions here are about coverage rather than about figures**, which is the
-- difference between this section and the four above it. A dashboard number is right or
-- wrong; a trail is *useful or not*, and what makes it useful is that it contains the rows a
-- renderer would otherwise meet for the first time in production — an event with no actor, an
-- operation that failed, a payload with no secret in it. Each of those is asserted below
-- because each is a fixture the UI is entitled to assume exists.
--
-- The counts are exact, so this is the audit seed's idempotency test as well.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Fourteen events, all in the workspace every mockup is drawn in.
-- ---------------------------------------------------------------------------
--
-- Scoped to the audit seed's own ids since #509: the Build Analyzer seed's two applies are
-- audited too (`analysis_suggestion.applied`, V081's apply record), in the same workspace's trail.
select pg_temp.must_hold(
  (select count(*) = 14 from ouroboros.audit_events event
     join ouroboros.organization org on org."id" = event.organization_id
    where org."slug" = 'acme-robotics' and event.id::text like '5eed0015-%'),
  'the audit seed put its fourteen events in acme-robotics');

select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.audit_events event
     join ouroboros.organization org on org."id" = event.organization_id
    where org."slug" in ('kensuenobu', 'acme-labs')),
  'and nowhere else — the trail endpoint is organization-scoped, so a second workspace with events would hide a scoping bug rather than expose it');

-- ---------------------------------------------------------------------------
-- Every action AD.4 defines appears, which is what makes this the sheet's fixture.
--
-- Nine names: eight `provider.*` and AD.3's `credential.lease_granted`. A renderer that
-- switches on the action has a row for every branch here, so a branch that renders badly is
-- found by looking rather than by waiting.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(distinct event.action order by event.action) =
          array['credential.lease_granted', 'provider.added', 'provider.cap_changed',
                'provider.disabled', 'provider.enabled', 'provider.revealed',
                'provider.rotated', 'provider.tested']
     from ouroboros.audit_events event
     join ouroboros.organization org on org."id" = event.organization_id
    where org."slug" = 'acme-robotics' and event.id::text like '5eed0015-%'),
  'the seeded trail exercises every action the vocabulary has a renderer for');

-- ---------------------------------------------------------------------------
-- The three rows a fixture exists to carry.
-- ---------------------------------------------------------------------------

-- A failed rotation is still an event. AD.4's first criterion covers the failure paths, so a
-- trail with nothing but successes in it would leave the row that renders a failure untested.
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.audit_events event
     join ouroboros.organization org on org."id" = event.organization_id
    where org."slug" = 'acme-robotics'
      and event.action = 'provider.rotated'
      and event.detail ->> 'outcome' = 'failure'),
  'one rotation in the seeded history failed, so the sheet is drawn against a trail in which something went wrong');

-- A lease grant has no person behind it, and a sheet that assumed one would render nothing
-- sensible against the one event class that never has an actor.
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.audit_events event
     join ouroboros.organization org on org."id" = event.organization_id
    where org."slug" = 'acme-robotics'
      and event.action = 'credential.lease_granted'
      and event.actor_id is null),
  'the lease grant has no actor, because a worker authenticates with a service key rather than as a person');

-- Every other event does have one, and it is a real person — so the sheet's join has
-- something to find and the trail names two different people rather than one.
select pg_temp.must_hold(
  (select count(*) = 13 from ouroboros.audit_events event
     join ouroboros.organization org on org."id" = event.organization_id
     join ouroboros."user" person on person."id" = event.actor_id
    where org."slug" = 'acme-robotics' and event.id::text like '5eed0015-%')
   and (select count(distinct event.actor_id) = 2 from ouroboros.audit_events event
          join ouroboros.organization org on org."id" = event.organization_id
         where org."slug" = 'acme-robotics' and event.actor_id is not null
           and event.id::text like '5eed0015-%'),
  'the other thirteen name a seeded person, and two different ones, so an actor column is worth rendering');

-- ---------------------------------------------------------------------------
-- The invariant, over the rows rather than over the writer.
--
-- `ouroboros-rest`'s `audit.secrecy.spec.ts` greps what the service writes. This greps what
-- the *seed* writes, which is the other place a credential could reach the trail — a fixture
-- carrying a plausible-looking key would be copied into a test, and from there into an
-- expectation that a key in a payload is normal.
--
-- **Three assertions rather than one keyword sweep**, because a single `~* 'password|token'`
-- over the rendered document is the check that looks strictest and is worth least: it fires
-- on `{"step_up": "password"}`, which is the *name of a re-authentication method* and is
-- exactly the field an audit of a reveal exists to carry. A check that has to be weakened the
-- first time it is right about nothing gets weakened until it is right about nothing at all.
--
-- So the three are separated by what they are actually about:
--
--   * **no value that is shaped like a credential** — the vault's own `ouro.v1.` envelope
--     prefix and the recognisable vendor key forms;
--   * **no field named as a credential field**, whatever it holds, checked against the *keys*
--     rather than the rendered text, which is where `step_up` and `password` stop being the
--     same string;
--   * **and every payload flat and scalar**, which is what makes the first two exhaustive
--     rather than top-level-only.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.audit_events event
    where event.detail::text ~* '(ouro\.v1\.|\msk-[a-z0-9]{8}|\mghp_|\mgho_|\mbearer\M)'),
  'no seeded audit payload holds anything shaped like a credential — no envelope, and no vendor key form');

select pg_temp.must_hold(
  (select count(*) = 0
     from ouroboros.audit_events event,
          lateral jsonb_object_keys(event.detail) as payload_key
    where payload_key ~* '(api[-_]?key|secret|password|credential|authorization|\mtoken\M)'),
  'no seeded audit payload has a field named as a credential field, which is the check that survives step_up meaning password');

select pg_temp.must_hold(
  (select count(*) = 0
     from ouroboros.audit_events event,
          lateral jsonb_each(event.detail) as payload (key, value)
    where jsonb_typeof(payload.value) in ('object', 'array')),
  'every seeded payload is flat and scalar, so enumerating its keys is the whole of reading it');

-- The five arrival events agree with the cards about when each provider arrived, which is the
-- one place this seed and the providers seed have to say the same thing.
select pg_temp.must_hold(
  (select count(*) = 5 from ouroboros.audit_events event
     join ouroboros.provider_connections conn on conn.id::text = event.subject_id
    where event.action = 'provider.added'
      and conn.created_at = event.occurred_at),
  'each provider.added is stamped with the moment its card says the connection was created');

-- ---------------------------------------------------------------------------
-- The id convention, for the audit seed's own rows.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 14 from ouroboros.audit_events
    where id::text like '5eed0015-0000-4000-8000-%'),
  'the audit seed created its fourteen prefixed rows and no fifteenth');

-- ===========================================================================
-- R__dev_seed_intake.sql — mockup 03's backlog, row for row.
--
-- The sixth seed's rows: nine `github_issues` (`5eed0018…`) in
-- `acme-robotics / helios-firmware`, and the nine `issue_estimates` (`5eed0019…`) that
-- size eight of them. Scoped to those ids and to that repository, for the reason every
-- other seed's assertions are scoped: a developer who mirrored a repository of their own
-- must not fail this suite.
--
-- The repository is named **by its id**, `5eed0006…0001`, wherever the workspace is not already
-- in the join. Since #383 a second seeded workspace, `acme-onboarding`, mirrors a repository
-- that is also called `helios-firmware` — the same GitHub repository, connected twice — and a
-- match on the name alone would count both mirrors.
--
-- The counts are exact, so this is the intake seed's idempotency test as well — and it is
-- a sharper one than the others', because `issue_estimates` carries a BEFORE INSERT
-- trigger that would *raise* on a second application rather than quietly duplicate. A
-- second `migrate` that reached it at all would fail the run before it reached this file.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- The nine issues, and the page head's two counts.
--
-- *"9 open issues. 7 already sized."* — the acceptance criterion, and the whole of what
-- M.1's `meta` computes. The mockup prints 42/38; those are design copy over a backlog
-- forty-two issues deep, and the seed's truth is nine (the migration's header says why at
-- length). Asserted as counts rather than as a stored figure, because counting them is
-- exactly what the endpoint does.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 9
     from ouroboros.github_issues issue
     join ouroboros.github_repos  repo on repo.id = issue.github_repo_id
     join ouroboros.github_orgs   gh   on gh.id = repo.org_id
     join ouroboros.organization  org  on org."id" = issue.organization_id
    where org."slug" = 'acme-robotics'
      and gh.login = 'acme-robotics'
      and repo.name = 'helios-firmware'),
  'the nine mockup-03 issues are mirrored into acme-robotics/helios-firmware, exactly once');

select pg_temp.must_hold(
  (select array_agg(issue.number order by issue.number) = array[483, 484, 485, 486, 487, 488, 489, 490, 491]
     from ouroboros.github_issues issue
     join ouroboros.github_repos repo on repo.id = issue.github_repo_id
    where repo.id = '5eed0006-0000-4000-8000-000000000001'),
  'they are #483 through #491, with no tenth and no gap');

select pg_temp.must_hold(
  (select count(*) = 9 and count(*) filter (where issue.sizing_status = 'sized') = 7
     from ouroboros.github_issues issue
     join ouroboros.github_repos repo on repo.id = issue.github_repo_id
    where repo.id = '5eed0006-0000-4000-8000-000000000001'
      and issue.state = 'open'),
  'the page head computes to "9 open issues. 7 already sized." over the seeded rows');

-- The other two of the nine, and they are the two the status pill has a colour for:
-- `#483` is mid-flight and `#490` came back for a human.
select pg_temp.must_hold(
  (select count(*) = 2
     from ouroboros.github_issues issue
     join ouroboros.github_repos repo on repo.id = issue.github_repo_id
    where repo.id = '5eed0006-0000-4000-8000-000000000001'
      and (issue.number, issue.sizing_status) in ((483, 'estimating'), (490, 'needs_human'))),
  '#483 is estimating and #490 needs a human — the two rows that are not sized');

-- One poll confirmed all nine at once, which is what `synced_at` records and what makes
-- `max(synced_at)` over the mirror the freshness tag mockup 03 prints. The repository's
-- own watermark stays null: it is the sync's record of itself, and K.4 is what stamps it.
select pg_temp.must_hold(
  (select count(distinct issue.synced_at) = 1
     from ouroboros.github_issues issue
     join ouroboros.github_repos repo on repo.id = issue.github_repo_id
    where repo.id = '5eed0006-0000-4000-8000-000000000001'),
  'all nine carry the same synced_at, because one poll is what would have confirmed them');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.github_repos
    where id = '5eed0006-0000-4000-8000-000000000001'
      and issues_synced_at is null
      and issues_sync_cursor is null),
  'the seed stamps no sync watermark on the repository — that is K.4''s to write, not a fixture''s');

-- The authors, including the one the panel names and the one V028 exists for.
select pg_temp.must_hold(
  (select count(*) = 9 and count(*) filter (where issue.author_login = 'renovate[bot]') = 1
     from ouroboros.github_issues issue
     join ouroboros.github_repos repo on repo.id = issue.github_repo_id
    where repo.id = '5eed0006-0000-4000-8000-000000000001'
      and issue.author_login is not null),
  'every mirrored issue has an author, and exactly one of them is a GitHub App (V028''s [bot] suffix)');

-- `#488` was opened with a title and no description, which is a null body rather than an
-- empty one — V014 makes the column nullable so the panel can render the absence.
select pg_temp.must_hold(
  (select count(*) = 1
     from ouroboros.github_issues issue
     join ouroboros.github_repos repo on repo.id = issue.github_repo_id
    where repo.id = '5eed0006-0000-4000-8000-000000000001'
      and issue.body is null
      and issue.number = 488),
  '#488 alone has no body — the issue opened with a title and nothing else');

-- ---------------------------------------------------------------------------
-- `#485`, field for field — the detail panel's fixture.
--
-- Acceptance criterion: *the detail panel for #485 matches the mockup content field for
-- field*. Everything the panel prints is below — the meta line's author, the heading, the
-- four tags (the table cell draws three of them; the row has one label set), the body it
-- excerpts, and the href behind *Open on GitHub ↗*.
--
-- `opened 2d ago` is asserted as a window rather than as an instant, because the seed's
-- clock is `now()` and the assertion runs some seconds after the insert did.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1
     from ouroboros.github_issues issue
     join ouroboros.github_repos repo on repo.id = issue.github_repo_id
    where repo.id = '5eed0006-0000-4000-8000-000000000001'
      and issue.id = '5eed0018-0000-4000-8000-000000000485'
      and issue.number = 485
      and issue.title = 'Watchdog reset on I²C bus lockup'
      and issue.state = 'open'
      and issue.sizing_status = 'sized'
      and issue.author_login = 'field-support'
      and issue.labels = '["bug", "i2c", "watchdog", "priority-high"]'::jsonb
      and issue.gh_url = 'https://github.com/acme-robotics/helios-firmware/issues/485'
      and issue.gh_created_at between now() - interval '49 hours' and now() - interval '47 hours'),
  '#485 is the panel''s issue: its title, its four tags, field-support, its link, and opened 2d ago');

select pg_temp.must_hold(
  (select issue.body = 'Unit 07 in the Fremont pilot rebooted 14 times overnight. Logs show '
                    || 'the IMU holding SDA low after a burst read; the bus never recovers '
                    || 'and the hardware watchdog fires ~2 s later. We need a bus-recovery '
                    || 'sequence (9 clock pulses + re-init) before the watchdog trips.'
     from ouroboros.github_issues issue
    where issue.id = '5eed0018-0000-4000-8000-000000000485'),
  '#485''s body is the text the panel excerpts, without the quotation marks the blockquote adds');

select pg_temp.must_hold(
  (select count(*) = 1
     from ouroboros.issue_estimates est
    where est.github_issue_id = '5eed0018-0000-4000-8000-000000000485'
      and est.version = 1
      and est.effort = 'm'
      and est.confidence = 92
      and est.suggested_workflow = 'standard-fix'
      and est.routed_model = 'claude-fable-5'
      and est.risk = 'low'
      and est.risk_note = 'Isolated to the I²C driver path; full HIL coverage exists for bus recovery.'
      and est.breakdown->'files' = '["drivers/i2c_recovery.c", "drivers/imu_bmi270.c", "tests/unit/test_i2c_lockup.c"]'::jsonb
      and est.breakdown->>'est_tokens' = '180000'
      and est.breakdown->>'cycle_min' = '12'
      and est.breakdown->>'cycle_max' = '18'
      and est.breakdown->>'est_minutes' = '45'),
  '#485''s AI Work Breakdown is the mockup''s: M at 92%, three files, ~180k tokens, a 12-18 min cycle, low risk');

-- ---------------------------------------------------------------------------
-- The table's other seven sized rows.
--
-- The *Effort*, *Suggested workflow* and *Routed model* columns of mockup 03, asserted as
-- one set: a row is its chip, its confidence, its tag and its pill, and asserting them
-- separately would let a seed that paired the right values with the wrong issue pass.
-- `#487`'s is the estimate **in force**, which is version 2 — see the latest-wins block
-- below.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 8
     from ouroboros.github_issues issue
     join ouroboros.github_repos repo on repo.id = issue.github_repo_id
     join lateral (select est.*
                     from ouroboros.issue_estimates est
                    where est.github_issue_id = issue.id
                    order by est.version desc
                    limit 1) latest on true
    where repo.id = '5eed0006-0000-4000-8000-000000000001'
      and (issue.number, latest.effort, latest.confidence,
           latest.suggested_workflow, latest.routed_model) in (
        (484, 'm',  88, 'standard-fix', 'cursor/composer-2'),
        (485, 'm',  92, 'standard-fix', 'claude-fable-5'),
        (486, 'l',  84, 'feature-loop', 'claude-sonnet-5'),
        (487, 'l',  71, 'feature-loop', 'claude-fable-5'),
        (488, 'xs', 98, 'docs-loop',    'ollama/qwen3-coder'),
        (489, 'm',  78, 'standard-fix', 'claude-sonnet-5'),
        (490, 'xl', 61, 'deps-refresh', 'claude-fable-5'),
        (491, 's',  95, 'standard-fix', 'copilot/gpt-5-codex'))),
  'the eight sized rows carry the mockup''s effort, confidence, workflow and model, issue by issue');

-- `#483` has no estimate at all, which is what `estimating` means: `issue_estimates` has
-- no partial row, because effort and confidence are not null and an estimate is one
-- answer rather than four fields that arrive separately.
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.issue_estimates
    where github_issue_id = '5eed0018-0000-4000-8000-000000000483'),
  '#483 is mid-flight, so it has no estimate row rather than an empty one');

-- The sort M.1 documents is **total** over these rows: no two issues share an
-- (effort, confidence) pair, so `effort` ascending with `confidence` descending has
-- exactly one answer and a parity test cannot flake on a tie the planner broke.
select pg_temp.must_hold(
  (select count(*) = count(distinct (latest.effort, latest.confidence))
     from ouroboros.github_issues issue
     join ouroboros.github_repos repo on repo.id = issue.github_repo_id
     join lateral (select est.effort, est.confidence
                     from ouroboros.issue_estimates est
                    where est.github_issue_id = issue.id
                    order by est.version desc
                    limit 1) latest on true
    where repo.id = '5eed0006-0000-4000-8000-000000000001'),
  'no two issues share an effort and a confidence, so sort=effort is total over the fixture');

-- All five effort chips and all three risk levels appear, which is what makes the CHECKs
-- on both columns something the fixture exercises rather than something only
-- tests/constraints.sql has ever seen.
select pg_temp.must_hold(
  (select array_agg(distinct effort order by effort) = array['l', 'm', 's', 'xl', 'xs']
      and array_agg(distinct risk   order by risk)   = array['high', 'low', 'medium']
     from ouroboros.issue_estimates
    where id::text like '5eed0019-0000-4000-8000-%'),
  'the seeded estimates exercise all five efforts and all three risk levels');

-- ---------------------------------------------------------------------------
-- Latest wins — `#487`, the one issue estimated twice.
--
-- Decision K4: re-estimation is a new row and the highest version is in force. Against a
-- fixture where every issue has exactly one estimate, a latest-wins join, a min(version)
-- join and a join that takes an arbitrary row all pass; this is the row that separates
-- them, and every visible field differs between the two versions so the failure is
-- legible rather than subtle.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 2 from ouroboros.issue_estimates
    where github_issue_id = '5eed0018-0000-4000-8000-000000000487'),
  '#487 carries two estimates, which is what makes latest-wins observable');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.issue_estimates
    where github_issue_id = '5eed0018-0000-4000-8000-000000000487'
      and version = 1
      and effort = 's'
      and confidence = 55
      and suggested_workflow = 'standard-fix'
      and routed_model = 'ollama/qwen3-coder'
      and risk = 'low'),
  'the superseded estimate differs from the one in force in every field a screen renders');

-- ---------------------------------------------------------------------------
-- Decision K10 — every estimate says what produced it, and says nothing it cannot.
--
-- `heuristic-v0` on all nine, `tokens_used` 0 because a rule engine called no model, and
-- `signals` empty because there is no knowledge layer yet to have retrieved anything. The
-- mockup's trace line — *sized by claude-sonnet-5 · 2m ago · 41k tokens*, over three
-- named signals — is design copy for a component O.4 will write, and seeding it would be
-- a screen showing a provenance nothing produced.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 9
     from ouroboros.issue_estimates
    where id::text like '5eed0019-0000-4000-8000-%'
      and trace->>'estimator' = 'heuristic-v0'
      and trace->>'tokens_used' = '0'
      and trace->'signals' = '[]'::jsonb),
  'every seeded estimate is heuristic-v0''s, cost no tokens, and claims no signal (decision K10)');

-- `sized_at` is the estimator's clock and `created_at` is the row's, and for a synchronous
-- estimator they are the same instant — which is what makes them worth asserting together:
-- a seed that let them drift would make the panel's "2m ago" disagree with the row.
select pg_temp.must_hold(
  (select count(*) = 9
     from ouroboros.issue_estimates
    where id::text like '5eed0019-0000-4000-8000-%'
      and date_trunc('second', (trace->>'sized_at')::timestamptz)
            = date_trunc('second', created_at)),
  'sized_at and created_at name the same instant, as they do for a synchronous estimator');

-- `#488`'s breakdown names no files, and that is an answer rather than a gap — the panel
-- renders the absence instead of guessing, and a fixture where every estimate happened to
-- name files would leave that path unexercised.
select pg_temp.must_hold(
  (select count(*) = 1
     from ouroboros.issue_estimates
    where id::text like '5eed0019-0000-4000-8000-%'
      and breakdown->'files' = '[]'::jsonb),
  'exactly one seeded estimate names no files, which is the empty-list path V026 makes valid');

-- ---------------------------------------------------------------------------
-- The queue rows are DASH-F.5's, and this seed added none.
--
-- Acceptance criterion: *consistent with DASH-F.5 queue seeds (no double-queued rows)*.
-- Two halves. The count is still twelve — a thirteenth written from here would break
-- mockup 02's *Queued issues* stat and its `est. 9h 40m` — and where an issue is queued in
-- the same repository, its estimate's `est_minutes` is the number the queue row carries,
-- because M.3 copies one into the other and the two must not disagree about the same work.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 12 from ouroboros.queue_items
    where id::text like '5eed000a-0000-4000-8000-%'),
  'the queue still holds the dashboard seed''s twelve items and no thirteenth');

select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.queue_items
    where id::text like '5eed0018-0000-4000-8000-%'
       or id::text like '5eed0019-0000-4000-8000-%'),
  'the intake seed writes no queue item — the queue rows are cross-referenced, not duplicated');

select pg_temp.must_hold(
  (select count(*) = 5 and bool_and((latest.breakdown->>'est_minutes')::integer = item.est_minutes)
     from ouroboros.github_issues issue
     join ouroboros.github_repos repo on repo.id = issue.github_repo_id
     join ouroboros.queue_items item on item.github_repo_id = repo.id
                                    and item.issue_number = issue.number
     join lateral (select est.breakdown
                     from ouroboros.issue_estimates est
                    where est.github_issue_id = issue.id
                    order by est.version desc
                    limit 1) latest on true
    where repo.id = '5eed0006-0000-4000-8000-000000000001'),
  'where a seeded issue is already queued, its estimate and its queue row agree about est_minutes');

-- ---------------------------------------------------------------------------
-- The empty-state fixture, for the backlog this time.
--
-- Acceptance criterion: *the personal org yields zero backlog rows*. N.6 (#120) renders
-- its empty state against `kensuenobu`, which has two enabled repositories and no
-- mirrored issue in either — the absence itself, in the same database as the presence,
-- rather than a screenshot of one.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.github_issues issue
     join ouroboros.organization org on org."id" = issue.organization_id
    where org."slug" in ('kensuenobu', 'acme-labs')),
  'neither the personal workspace nor acme-labs has a mirrored issue');

select pg_temp.must_hold(
  (select count(*) = 0
     from ouroboros.issue_estimates est
     join ouroboros.github_issues issue on issue.id = est.github_issue_id
     join ouroboros.organization org on org."id" = issue.organization_id
    where org."slug" in ('kensuenobu', 'acme-labs')),
  'and therefore neither has an estimate');

-- The other three enabled repositories of acme-robotics are empty too: the backlog screen
-- is scoped to one repository, and a fixture that spread rows across four would make the
-- *Repository* select untestable.
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.github_issues issue
     join ouroboros.github_repos repo on repo.id = issue.github_repo_id
    where repo.name in ('helios-console', 'helios-telemetry', 'atlas-scheduler')),
  'the mirror holds helios-firmware and nothing else, so the Repository select has an empty side');

-- ---------------------------------------------------------------------------
-- The id convention, for the intake seed's own rows.
--
-- Eighteen rows under two prefixes — `5eed0018…` a mirrored issue, `5eed0019…` an
-- estimate of one — so the two are told apart on sight in a log or a URL, and a row added
-- later with a generated id is caught here rather than by nobody.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 18 from (
     select id from ouroboros.github_issues   where id::text like '5eed0018-0000-4000-8000-%'
     union all
     select id from ouroboros.issue_estimates where id::text like '5eed0019-0000-4000-8000-%'
   ) as seeded),
  'the intake seed created its eighteen prefixed rows and no nineteenth');


-- ===========================================================================
-- R__dev_seed_sources.sql — where acme-robotics' work comes from.
--
-- The seventh seed's rows: two `ticket_sources` (`5eed001a…`) in `acme-robotics`, one
-- `github` and one `jira`. Scoped to those ids and that workspace, for the reason every
-- other seed's assertions are scoped: a developer who configured a source of their own must
-- not fail this suite.
--
-- The counts are exact, so this is the sources seed's idempotency test too. The canonical
-- tickets the GitHub source holds are R__dev_seed_ticket_planning.sql's (#275), and are
-- asserted in that seed's block below.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Two sources, two kinds, one workspace.
--
-- The pair is the point: source-neutrality is only visible where two kinds coexist. Both are
-- connected since #275, because mockup 09's *Tracker Sync* card draws both with an ok dot.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 2
     from ouroboros.ticket_sources src
     join ouroboros.organization org on org."id" = src.organization_id
    where org."slug" = 'acme-robotics'
      and src.id::text like '5eed001a-0000-4000-8000-%'),
  'the sources seed configured two ticket sources for acme-robotics');

select pg_temp.must_hold(
  (select array_agg(src.kind order by src.kind) = array['github', 'jira']
     from ouroboros.ticket_sources src
    where src.id::text like '5eed001a-0000-4000-8000-%'),
  'one GitHub and one Jira — a development stack in which a second tracker is not hypothetical');

select pg_temp.must_hold(
  (select array_agg(src.status order by src.kind) = array['active', 'active']
     from ouroboros.ticket_sources src
    where src.id::text like '5eed001a-0000-4000-8000-%'),
  'both sources are active — mockup 09 draws GitHub and Jira as connected');

-- ---------------------------------------------------------------------------
-- The GitHub source: the four repositories R__dev_seed.sql enables, in config.
--
-- Decision P6 is what this asserts: the repository list is a provider's idea of scope kept
-- in `config`, not a column or a join table, and the Jira row below is why.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select src.display_name = 'GitHub · acme-robotics'
          and src.config->>'login' = 'acme-robotics'
          and src.config->'repos' @> '["helios-firmware"]'::jsonb
          and jsonb_array_length(src.config->'repos') = 4
     from ouroboros.ticket_sources src
    where src.id = '5eed001a-0000-4000-8000-000000000001'),
  'the GitHub source names the workspace''s org and its four enabled repositories in config');

-- Its credential is a real envelope the vault's own CHECK accepted, and it opens nothing —
-- the base64url body is a sentence saying so, and there is no key anywhere that would
-- decrypt it. Asserted against the envelope grammar rather than with a `like 'ouro.v1.%'`,
-- which is what the providers seed's assertions settle for: the grammar is the thing
-- V030's CHECK enforces, so it is the thing worth asserting the seed produced.
select pg_temp.must_hold(
  (select src.credentials_encrypted ~ '^ouro\.v1\.[0-9]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'
     from ouroboros.ticket_sources src
    where src.id = '5eed001a-0000-4000-8000-000000000001'),
  'the GitHub source carries one of the vault''s envelopes, not a token');

-- ---------------------------------------------------------------------------
-- The Jira source: no repository anywhere in it.
--
-- The row the whole seed exists to put in a development database. A site and a project key,
-- and nothing a GitHub-shaped reader could have assumed.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select src.display_name = 'Jira · PROJ'
          and src.config->>'base_url' = 'https://acme-robotics.atlassian.net'
          and src.config->'project_keys' = '["PROJ"]'::jsonb
          and not src.config ? 'repos'
          and not src.config ? 'login'
     from ouroboros.ticket_sources src
    where src.id = '5eed001a-0000-4000-8000-000000000002'),
  'the Jira source is a site and a project key — no repository, no login, no issue numbers');

select pg_temp.must_hold(
  (select src.credentials_encrypted
            = 'ouro.v1.1.c2VlZC1ub25jZS01.ZGV2LXNlZWQtdmFsdWUtbm90LWEtcmVhbC1jcmVkZW50aWFsLWppcmE'
     from ouroboros.ticket_sources src
    where src.id = '5eed001a-0000-4000-8000-000000000002'),
  'and it carries its own sealed development credential, which is what lets it be active');

-- There is no third kind. The *Tracker Sync* card's `Linear · not connected` row and its
-- **connect ↗** are rendered from this absence, so a seeded `linear` source would silently
-- take the CTA away.
select pg_temp.must_hold(
  (select count(*) = 0
     from ouroboros.ticket_sources src
     join ouroboros.organization org on org."id" = src.organization_id
    where org."slug" = 'acme-robotics'
      and src.kind = 'linear'),
  'acme-robotics has no Linear source, so its tracker card offers to connect one');

-- ---------------------------------------------------------------------------
-- Neither source has been polled.
--
-- The same restraint R__dev_seed_intake.sql showed when it left
-- `github_repos.issues_synced_at` null: a stamp here would claim a poll that never happened.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 2
     from ouroboros.ticket_sources src
    where src.id::text like '5eed001a-0000-4000-8000-%'
      and src.sync_cursor is null and src.synced_at is null),
  'no sync has run against either source, and neither claims one has');

-- ---------------------------------------------------------------------------
-- The id convention, for the sources seed's own rows.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 2 from ouroboros.ticket_sources
    where id::text like '5eed001a-0000-4000-8000-%'),
  'the sources seed created its two prefixed rows and no third');


-- ===========================================================================
-- R__dev_seed_workflows.sql — mockup 04's studio.
--
-- The eighth seed's rows: five `workflows` (`5eed001b…`) and nineteen
-- `workflow_versions` (`5eed001c…`), all of them `acme-robotics`'. Scoped to those ids and
-- that workspace, for the reason every other seed's assertions are scoped: a developer who
-- built a workflow of their own must not fail this suite.
--
-- The counts are exact, so this is the workflows seed's idempotency test too — and it is the
-- one seed where that matters most, because `workflow_version_next` raises on a second
-- application unless the statement's `not exists` guard holds it off, and a seed that lost
-- that guard would fail `migrate` rather than fail quietly.
--
-- It asserts three kinds of thing, and they are worth telling apart:
--
--   * **What the seed wrote** — the entities, the history, the draft, and the canvas node for
--     node and edge for edge against mockup 04.
--   * **What the DSL requires of a document and JSON Schema cannot say** — one trigger,
--     somewhere to end, every stage reachable from the trigger. `schemas/workflow-dsl/v1.json`
--     describes values, and *"every node is reachable"* is not a property of a value, so it is
--     asserted here over every stored definition. The grammar's own validator lives in
--     `ouroboros-rest` and `dsl.seed.spec.ts` runs it over these same documents.
--   * **What P.4 then renders** — the five rail captions and the head's usage share,
--     recomputed here the way `stats.captions.ts` composes them, because a caption is the
--     acceptance criterion and not the column it is derived from.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- The five entities the rail lists.
--
-- The order is the assertion worth reading twice: P.4 lists `order by created_at asc, slug
-- asc`, so the mockup's rail is a claim about *when each workflow was created* and an
-- alphabetical seed would have put `deps-refresh` at the top of the studio.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 5
     from ouroboros.workflows wf
     join ouroboros.organization org on org."id" = wf.organization_id
    where org."slug" = 'acme-robotics'
      and wf.id::text like '5eed001b-0000-4000-8000-%'),
  'the workflows seed created acme-robotics'' five workflows');

select pg_temp.must_hold(
  (select array_agg(wf.slug order by wf.created_at, wf.slug)
            = array['standard-fix', 'feature-loop', 'deps-refresh', 'docs-loop', 'hotfix-p0']
     from ouroboros.workflows wf
    where wf.id::text like '5eed001b-0000-4000-8000-%'),
  'and they are the rail''s five entries, in the rail''s order — which is created_at, not the alphabet');

select pg_temp.must_hold(
  (select count(*) = 5 from ouroboros.workflows wf
    where wf.id::text like '5eed001b-0000-4000-8000-%' and wf.name = wf.slug),
  'the name is the slug on all five, which is what mockup 04 renders in both places it names one');

select pg_temp.must_hold(
  (select array_agg(wf.status order by wf.created_at) = array['active', 'active', 'active', 'active', 'paused']
     from ouroboros.workflows wf
    where wf.id::text like '5eed001b-0000-4000-8000-%'),
  'four are active and hotfix-p0 is paused — the rail''s err-dot as a column');

select pg_temp.must_hold(
  (select array_agg(wf.current_version order by wf.created_at) = array[14, 1, 1, 1, 1]
     from ouroboros.workflows wf
    where wf.id::text like '5eed001b-0000-4000-8000-%'),
  'standard-fix runs v14 — the page head''s chip — and the other four their first publish');

select pg_temp.must_hold(
  (select count(*) = 5
     from ouroboros.workflows wf
     join ouroboros.workflow_versions first
       on first.workflow_id = wf.id and first.version = 1
    where wf.id::text like '5eed001b-0000-4000-8000-%'
      and date_trunc('minute', wf.created_at) = date_trunc('minute', first.published_at)),
  'each workflow is exactly as old as its own history — created_at is when its v1 was published');

select pg_temp.must_hold(
  (select count(*) = 0
     from ouroboros.workflows wf
     join ouroboros.organization org on org."id" = wf.organization_id
    where org."slug" in ('acme-labs', 'kensuenobu')),
  'and the personal and second workspaces have none — the empty-state fixture S.7 renders against');


-- ---------------------------------------------------------------------------
-- The history — fourteen versions, because v14 is a number the database counts to.
--
-- `workflow_version_next` holds versions dense from 1, so *v14, active* is fourteen rows and
-- the ticket's *"version history depth ≥ 2"* comes with them. What the seed does not do is
-- invent thirteen graphs: v1–v13 are one predecessor changed one true way each, and the
-- assertion below is that every change note names the number its own document carries.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 19 from ouroboros.workflow_versions
    where id::text like '5eed001c-0000-4000-8000-%'),
  'nineteen version rows — fourteen of standard-fix, one apiece for the other four, and one draft');

select pg_temp.must_hold(
  (select array_agg(v.version order by v.version) = (select array_agg(n) from generate_series(1, 14) as n)
     from ouroboros.workflow_versions v
     join ouroboros.workflows wf on wf.id = v.workflow_id and wf.slug = 'standard-fix'
    where v.version is not null),
  'standard-fix''s history is dense from 1 to 14, because v14 is a number the trigger counts to');

select pg_temp.must_hold(
  (select count(*) = 13
     from ouroboros.workflow_versions v
     join ouroboros.workflows wf on wf.id = v.workflow_id and wf.slug = 'standard-fix'
    where v.version between 1 and 13
      and jsonb_array_length(v.definition -> 'nodes') = 6
      and (v.definition #>> '{nodes,3,config,limits,token_budget}')::int = 120000 + v.version * 20000),
  'v1-v13 are the six-node predecessor, each raising the implement budget by 20k as its note says');

select pg_temp.must_hold(
  (select count(*) = 12
     from ouroboros.workflow_versions v
     join ouroboros.workflows wf on wf.id = v.workflow_id and wf.slug = 'standard-fix'
    where v.version between 2 and 13
      and v.change_note = 'Raise the implement stage''s token budget to '
                          || ((120000 + v.version * 20000) / 1000)::text || 'k.'),
  'and every one of those notes names the number its own document carries');

select pg_temp.must_hold(
  (select v.published_by is null and v.change_note = 'Imported from the standard-fix template.'
     from ouroboros.workflow_versions v
     join ouroboros.workflows wf on wf.id = v.workflow_id and wf.slug = 'standard-fix'
    where v.version = 1),
  'v1 was published by nobody — the template import, and the fixture for published_by''s null');

select pg_temp.must_hold(
  (select count(distinct v.published_by) = 3
     from ouroboros.workflow_versions v
    where v.id::text like '5eed001c-0000-4000-8000-%' and v.published_by is not null),
  'three people have published into this workspace, so published_by has more than one answer');

select pg_temp.must_hold(
  (select count(*) = 19
     from ouroboros.workflow_versions v
    where v.id::text like '5eed001c-0000-4000-8000-%'
      and (v.version is null) = (v.published_at is null)
      and (v.published_at is not null or (v.published_by is null and v.change_note is null))),
  'every row is a published version or the draft, and no row is half of each');


-- ---------------------------------------------------------------------------
-- The draft — the row the page head's *Last edited 2h ago* is read from.
--
-- An hour either side of two hours, which is `#485`'s *opened 2d ago* band and for its
-- reason: the suite runs some time after `migrate` did, and a stamp relative to `now()`
-- drifts by exactly that much.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1
     from ouroboros.workflow_versions v
     join ouroboros.workflows wf on wf.id = v.workflow_id
    where v.id::text like '5eed001c-0000-4000-8000-%'
      and v.version is null
      and wf.slug = 'standard-fix'),
  'exactly one workflow is being edited, and it is standard-fix');

select pg_temp.must_hold(
  (select v.updated_at between now() - interval '3 hours' and now() - interval '1 hour'
     from ouroboros.workflow_versions v
     join ouroboros.workflows wf on wf.id = v.workflow_id and wf.slug = 'standard-fix'
    where v.version is null),
  'the draft was last edited two hours ago — the page head''s *Last edited 2h ago*');

select pg_temp.must_hold(
  (select draft.updated_at > published.published_at
     from ouroboros.workflows wf
     join ouroboros.workflow_versions draft on draft.workflow_id = wf.id and draft.version is null
     join ouroboros.workflow_versions published on published.workflow_id = wf.id and published.version = 14
    where wf.slug = 'standard-fix'),
  'and it was opened after the version it was copied from was published, which is the only order it could have happened in');

select pg_temp.must_hold(
  (select draft.definition = published.definition
     from ouroboros.workflows wf
     join ouroboros.workflow_versions draft on draft.workflow_id = wf.id and draft.version is null
     join ouroboros.workflow_versions published on published.workflow_id = wf.id and published.version = 14
    where wf.slug = 'standard-fix'),
  'and its document is v14''s, which is what *start editing* leaves behind and what the canvas renders');


-- ---------------------------------------------------------------------------
-- The canvas, against mockup 04.
--
-- Positions matter here in a way they did not on any previous screen: parity means the graph
-- renders where the mockup draws it, so the nodes are asserted with their coordinates and the
-- edges with their labels and kinds. The `left:`/`top:` values in
-- `docs/mockups/04-workflow-builder.html` are the numbers on the right-hand side of these
-- arrays.
--
-- The Implement stage is asserted as a whole object rather than field by field, which is what
-- makes it the *inspector*: a field added to that config by a later edit fails here instead of
-- appearing in a panel nobody drew.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(n.value ->> 'id' || ' ' || (n.value ->> 'type') || ' '
                    || (n.value #>> '{position,x}') || ',' || (n.value #>> '{position,y}')
                    order by n.ord)
          = array[
              'issue-queued trigger 24,40',
              'analyze llm 306,40',
              'effort-recheck flow 588,40',
              'plan llm 588,230',
              'split llm 306,230',
              'back-to-queue term 32,260',
              'implement llm 588,420',
              'build infra 306,420',
              'test infra 24,420',
              'review llm 24,630',
              'checks-green flow 306,630',
              'open-pr term 588,630']
     from ouroboros.workflows wf
     join ouroboros.workflow_versions v on v.workflow_id = wf.id and v.version = wf.current_version
    cross join lateral jsonb_array_elements(v.definition -> 'nodes') with ordinality as n(value, ord)
    where wf.slug = 'standard-fix'),
  'the canvas is mockup 04''s twelve nodes at mockup 04''s twelve positions, in its own order');

select pg_temp.must_hold(
  (select n.value -> 'config' = jsonb_build_object(
            'mode', 'skill',
            'skill', 'zephyr-conventions',
            'prompt_template', 'Implement the approved plan.

Issue: {{issue.title}}
Plan:  {{plan}}
Rules: touch only files named in the plan; follow the skill.',
            'routing', jsonb_build_object('inherit_task', 'implement'),
            'limits', jsonb_build_object('max_retries', 2, 'token_budget', 400000),
            'permissions', jsonb_build_object('push_fixup', true, 'touch_ci', false))
     from ouroboros.workflows wf
     join ouroboros.workflow_versions v on v.workflow_id = wf.id and v.version = wf.current_version
    cross join lateral jsonb_array_elements(v.definition -> 'nodes') as n
    where wf.slug = 'standard-fix' and n.value ->> 'id' = 'implement'),
  'and the Implement stage is the inspector field for field — skill mode, the prompt with its two variables, the inherited implement route, 2 retries, a 400k budget, fixups on and CI off');

select pg_temp.must_hold(
  (select array_agg(e.value ->> 'from' || ' -> ' || (e.value ->> 'to') || ' ' || (e.value ->> 'kind')
                    || coalesce(' ' || (e.value ->> 'label'), '') order by e.ord)
          = array[
              'issue-queued -> analyze default',
              'analyze -> effort-recheck default',
              'effort-recheck -> plan branch ≤ M ↓',
              'effort-recheck -> split branch > M ↘',
              'split -> back-to-queue default',
              'plan -> implement default',
              'implement -> build default',
              'build -> test default',
              'test -> review default',
              'review -> checks-green default',
              'checks-green -> open-pr branch pass →',
              'checks-green -> implement loop fail ↺']
     from ouroboros.workflows wf
     join ouroboros.workflow_versions v on v.workflow_id = wf.id and v.version = wf.current_version
    cross join lateral jsonb_array_elements(v.definition -> 'edges') with ordinality as e(value, ord)
    where wf.slug = 'standard-fix'),
  'and its twelve edges carry the mockup''s four labels and its three kinds — including the one dashed loop back from the gate to implement');


-- ---------------------------------------------------------------------------
-- What every stored definition has to be — the rules JSON Schema cannot state.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 19
     from ouroboros.workflow_versions v
    where v.id::text like '5eed001c-0000-4000-8000-%'
      and (select count(*) from jsonb_array_elements(v.definition -> 'nodes') as n
            where n.value ->> 'type' = 'trigger') = 1
      and (select count(*) from jsonb_array_elements(v.definition -> 'nodes') as n
            where n.value ->> 'type' = 'term') >= 1),
  'every stored definition has exactly one trigger and somewhere for a run to end');

with recursive
  doc as (select v.id, v.definition as d
            from ouroboros.workflow_versions v
           where v.id::text like '5eed001c-0000-4000-8000-%'),
  node as (select doc.id, n.value ->> 'id' as nid, n.value ->> 'type' as type
             from doc, jsonb_array_elements(doc.d -> 'nodes') as n),
  edge as (select doc.id, e.value ->> 'from' as src, e.value ->> 'to' as dst,
                  e.value ->> 'kind' as kind, e.value -> 'condition' as cond
             from doc, jsonb_array_elements(doc.d -> 'edges') as e),
  reached as (
    select node.id, node.nid from node where node.type = 'trigger'
    union
    select edge.id, edge.dst
      from reached join edge on edge.id = reached.id and edge.src = reached.nid
  )
select pg_temp.must_hold(
  (select count(*) = 0
     from node
    where not exists (select 1 from reached
                       where reached.id = node.id and reached.nid = node.nid)),
  'and every stage in every one of them is reachable from its trigger');

with doc as (select v.id, v.definition as d
               from ouroboros.workflow_versions v
              where v.id::text like '5eed001c-0000-4000-8000-%'),
     node as (select doc.id, n.value ->> 'id' as nid, n.value ->> 'type' as type
                from doc, jsonb_array_elements(doc.d -> 'nodes') as n),
     edge as (select doc.id, e.value ->> 'from' as src, e.value ->> 'to' as dst,
                     e.value ->> 'kind' as kind, e.value -> 'condition' as cond
                from doc, jsonb_array_elements(doc.d -> 'edges') as e)
select pg_temp.must_hold(
  (select count(*) = 0
     from edge
     join node as source on source.id = edge.id and source.nid = edge.src
     join node as target on target.id = edge.id and target.nid = edge.dst
    where target.type = 'trigger'
       or source.type = 'term'
       or edge.src = edge.dst
       or (edge.kind = 'branch' and edge.cond is null)
       or (edge.kind = 'default' and edge.cond is not null)),
  'nothing returns to a trigger, nothing leaves a terminal, every branch decides and no default pretends to');


-- ---------------------------------------------------------------------------
-- The rail P.4 then renders, and the one caption that is not the mockup's string.
--
-- `standard-fix` reads `12 stages`, not the mockup's `6`. #135 left that choice to this seed
-- and the seed made it: a stage is a node, the ticket asks for the twelve-node canvas, and the
-- caption is honest about the document in force. The six-stage document the mockup's string
-- was written for is v13 — see the migration's header.
-- ---------------------------------------------------------------------------
with rail as (
  select wf.slug, wf.status, wf.created_at,
         case when jsonb_typeof(v.definition -> 'nodes') = 'array'
              then jsonb_array_length(v.definition -> 'nodes') end as stage_count,
         coalesce((select array_agg(n.value -> 'config' ->> 'action')
                     from jsonb_array_elements(v.definition -> 'nodes') as n
                    where n.value ->> 'type' = 'term'
                      and n.value -> 'config' ->> 'action' is not null), '{}'::text[]) as terminals
    from ouroboros.workflows wf
    join ouroboros.organization org on org."id" = wf.organization_id
    left join ouroboros.workflow_versions v
      on v.workflow_id = wf.id and v.version = wf.current_version
   where org."slug" = 'acme-robotics' and wf.status <> 'archived'
)
select pg_temp.must_hold(
  (select array_agg(
            case when stage_count is null then 'not published'
                 else stage_count::text || ' stage' || case when stage_count = 1 then '' else 's' end end
            || coalesce(' · ' || case when status = 'paused'                        then 'paused'
                                      when 'open_pr_automerge' = any(terminals)     then 'draft PR'
                                      when 'needs_review'      = any(terminals)     then 'needs review'
                                      when 'back_to_queue'     = any(terminals)     then 'back to queue' end,
                        '')
            order by created_at, slug)
          = array['12 stages · draft PR',
                  '7 stages · draft PR',
                  '5 stages · needs review',
                  '4 stages · draft PR',
                  '5 stages · paused',
                  'not published']
     from rail),
  'the rail reads what P.4 computes from these rows — the mockup''s four captions exactly, 12 stages where the mockup wrote 6, and mockup 20''s unpublished security-patch draft (#558) last');

-- The insights seed's (#436) nine graded loops merged inside the same thirty days, four of them on
-- `standard-fix`, so the share is 26 of 62 — the same 42%.
select pg_temp.must_hold(
  (select count(*) filter (where r.workflow_tag = 'standard-fix') = 26
          and count(*) = 62
          and count(*) filter (where r.id::text like '5eed0009%') = 53
          and round(count(*) filter (where r.workflow_tag = 'standard-fix') * 100.0 / count(*)) = 42
     from ouroboros.runs r
     join ouroboros.organization org on org."id" = r.organization_id
    where org."slug" = 'acme-robotics'
      and r.started_at >= now() - interval '30 days'),
  'and the page head reads *used by 42% of runs* — 26 of 62: the dashboard seed''s 53 and the insights seed''s nine, which is the share these seeds earn rather than the mockup''s unreachable 61%');


-- ---------------------------------------------------------------------------
-- The dry run of `#485`, which is the acceptance criterion as a query.
--
-- The intake seed sizes `#485` as an `m`, this seed's trigger fires at `effort ≤ M`, and the
-- walk below follows every edge whose condition holds for that ticket — the effort predicates
-- against the estimate in force, the check predicates on the happy path, where everything
-- passes. What it must produce is *one* path, which is the graph being deterministic for this
-- ticket, and that path must be the expected one.
--
-- It is a walk rather than a list of nodes for a reason worth stating: an edge deleted from
-- the seeded document, or a predicate inverted, changes the path and fails here, while a
-- static list of ten ids would still pass.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select array_position(array['xs', 's', 'm', 'l', 'xl'], est.effort)
          <= array_position(array['xs', 's', 'm', 'l', 'xl'],
                            v.definition #>> '{trigger,conditions,effort_lte}')
     from ouroboros.workflows wf
     join ouroboros.workflow_versions v on v.workflow_id = wf.id and v.version = wf.current_version
     join ouroboros.organization org on org."id" = wf.organization_id
     join ouroboros.github_issues issue on issue.organization_id = org."id" and issue.number = 485
     join ouroboros.issue_estimates est on est.github_issue_id = issue.id
    where org."slug" = 'acme-robotics' and wf.slug = 'standard-fix'
    order by est.version desc
    limit 1),
  'the seeded #485 is an M, so standard-fix''s `effort ≤ M` trigger fires for it');

with recursive
  scale as (select array['xs', 's', 'm', 'l', 'xl'] as steps),
  ticket as (
    select est.effort
      from ouroboros.github_issues issue
      join ouroboros.issue_estimates est on est.github_issue_id = issue.id
      join ouroboros.organization org on org."id" = issue.organization_id
     where org."slug" = 'acme-robotics' and issue.number = 485
     order by est.version desc
     limit 1
  ),
  doc as (
    select v.definition as d
      from ouroboros.workflows wf
      join ouroboros.organization org on org."id" = wf.organization_id
      join ouroboros.workflow_versions v
        on v.workflow_id = wf.id and v.version = wf.current_version
     where org."slug" = 'acme-robotics' and wf.slug = 'standard-fix'
  ),
  node as (select n.value ->> 'id' as nid, n.value ->> 'type' as type
             from doc, jsonb_array_elements(doc.d -> 'nodes') as n),
  edge as (select e.value ->> 'from' as src, e.value ->> 'to' as dst,
                  e.value -> 'condition' as cond
             from doc, jsonb_array_elements(doc.d -> 'edges') as e),
  taken as (
    select edge.src, edge.dst
      from edge, scale, ticket
     where edge.cond is null
        or (edge.cond ->> 'kind' = 'checks' and edge.cond ->> 'op' = 'all_passed')
        or (edge.cond ->> 'kind' = 'effort'
            and case edge.cond ->> 'op'
                  when 'lt'  then array_position(scale.steps, ticket.effort)
                               <  array_position(scale.steps, edge.cond ->> 'value')
                  when 'lte' then array_position(scale.steps, ticket.effort)
                               <= array_position(scale.steps, edge.cond ->> 'value')
                  when 'eq'  then ticket.effort = edge.cond ->> 'value'
                  when 'gte' then array_position(scale.steps, ticket.effort)
                               >= array_position(scale.steps, edge.cond ->> 'value')
                  when 'gt'  then array_position(scale.steps, ticket.effort)
                               >  array_position(scale.steps, edge.cond ->> 'value')
                end)
  ),
  walk as (
    select node.nid as at, array[node.nid] as path from node where node.type = 'trigger'
    union all
    select taken.dst, walk.path || taken.dst
      from walk join taken on taken.src = walk.at
     where not (taken.dst = any(walk.path))
  )
select pg_temp.must_hold(
  (select count(*) = 1
     from walk
    where not exists (select 1 from taken where taken.src = walk.at)
      and walk.path = array['issue-queued', 'analyze', 'effort-recheck', 'plan', 'implement',
                            'build', 'test', 'review', 'checks-green', 'open-pr']),
  'and a dry run of it walks one path and the expected one — down the `≤ M` branch, through implement, build, test and review, and out of the gate to the pull request');


-- ---------------------------------------------------------------------------
-- The id convention, for the workflows seed's own rows.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 5 from ouroboros.workflows
    where id::text like '5eed001b-0000-4000-8000-%'),
  'the workflows seed created its five prefixed entities and no sixth');

select pg_temp.must_hold(
  (select count(*) = 19 from ouroboros.workflow_versions
    where id::text like '5eed001c-0000-4000-8000-%'),
  'and its nineteen prefixed versions and no twentieth');

-- ===========================================================================
-- R__dev_seed_ticket_planning.sql — mockup 09, card for card.
--
-- The ninth seed's rows (#275): fifty-two canonical tickets (`5eed001d…`), ten dependency
-- edges (`5eed001e…`), five planning epics (`5eed001f…`) and their forty-two ticket links
-- (`5eed0020…`), one draft batch (`5eed0021…`), its six drafts (`5eed0022…`) and their six
-- estimates (`5eed0023…`) — all in `acme-robotics`.
--
-- Every figure the page prints is asserted **as the aggregate that computes it**, never
-- read back out of a column, because the acceptance criterion is that nothing is stored. Where
-- the seed carries a row built to catch a nearly-right query, the nearly-right reading is
-- asserted too, so a later edit that quietly removed the trap fails here rather than in the
-- service it was set for. Exact counts, so this is the seed's idempotency test as well.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Exactly the rows the seed names, once each.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select (select count(*) from ouroboros.tickets
            where id::text like '5eed001d-0000-4000-8000-%') = 52
      and (select count(*) from ouroboros.ticket_dependencies
            where id::text like '5eed001e-0000-4000-8000-%') = 10
      and (select count(*) from ouroboros.planning_epics
            where id::text like '5eed001f-0000-4000-8000-%') = 5
      and (select count(*) from ouroboros.epic_tickets
            where id::text like '5eed0020-0000-4000-8000-%') = 42
      and (select count(*) from ouroboros.draft_batches
            where id::text like '5eed0021-0000-4000-8000-%') = 1
      and (select count(*) from ouroboros.ticket_drafts
            where id::text like '5eed0022-0000-4000-8000-%') = 6
      and (select count(*) from ouroboros.issue_estimates
            where id::text like '5eed0023-0000-4000-8000-%') = 6),
  'the planning seed wrote 52 tickets, 10 edges, 5 epics, 42 links, 1 batch, 6 drafts and 6 estimates — once');

select pg_temp.must_hold(
  (select count(*) = 52
     from ouroboros.tickets t
     join ouroboros.ticket_sources src on src.id = t.source_id
     join ouroboros.organization org on org."id" = t.organization_id
    where t.id::text like '5eed001d-0000-4000-8000-%'
      and org."slug" = 'acme-robotics'
      and src.kind = 'github'
      and src.display_name = 'GitHub · acme-robotics'),
  'every seeded ticket is acme-robotics'' and was ingested from its GitHub source');

-- Shaped as Q.3's GitHub mapping writes a row, so a real sync of the same issue upserts it.
select pg_temp.must_hold(
  (select bool_and(t.external_key = '#' || t.external_id
                   and t.external_url = 'https://github.com/acme-robotics/'
                                        || (t.meta->'github'->>'repo') || '/issues/'
                                        || t.external_id
                   and t.meta->'github'->>'owner' = 'acme-robotics'
                   and src.config->'repos' ? (t.meta->'github'->>'repo')
                   and t.source_updated_at >= t.source_created_at)
     from ouroboros.tickets t
     join ouroboros.ticket_sources src on src.id = t.source_id
    where t.id::text like '5eed001d-0000-4000-8000-%'),
  'each ticket carries GitHub''s identity, link and repository in the shape the provider maps them');

-- ---------------------------------------------------------------------------
-- Tracker Sync and Backlog Health — `42 open`, `38/42`, `4`, `6` on mockup 09; 46 and 39/46 since
-- #460 filed the canonical twins of #465, #479, #486 and #490 (open; #486 sized) for the inbox's
-- ticket refs; 47 and 40/47 since #558 filed #489's (open, sized) for mockup 20's dry run; 55 and
-- 45/55 since #613 filed mockup 22's (#498, #512, #517 open and unsized; #743–#747 open and sized).
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 55
     from ouroboros.tickets t
     join ouroboros.ticket_sources src on src.id = t.source_id
     join ouroboros.organization org on org."id" = t.organization_id
    where org."slug" = 'acme-robotics'
      and src.kind = 'github'
      and t.state = 'open'),
  'the GitHub source holds 55 open tickets — the sync row''s count and the health card''s tag');

select pg_temp.must_hold(
  (select count(*) filter (where t.sizing_status = 'sized') = 45 and count(*) = 55
     from ouroboros.tickets t
     join ouroboros.organization org on org."id" = t.organization_id
    where org."slug" = 'acme-robotics'
      and t.state = 'open'),
  'Sized computes to 45 of 55 open tickets');

-- Over the planning seed's own rows: `#482` (below) is a closed, sized ticket of the same
-- workspace, so counting the whole workspace reads 49 of 53 and would say nothing about this
-- seed's trap.
select pg_temp.must_hold(
  (select count(*) filter (where t.sizing_status = 'sized') = 48 and count(*) = 52
     from ouroboros.tickets t
     join ouroboros.organization org on org."id" = t.organization_id
    where org."slug" = 'acme-robotics'
      and t.id::text like '5eed001d-0000-4000-8000-%'),
  'and 48 of 52 when the closed tickets are not excluded, so forgetting the state is visible');

-- ---------------------------------------------------------------------------
-- `#482` — mockup 10's ticket, for the simulated-run driver (#307).
--
-- One row, in the GitHub source, closed so that none of mockup 09's open-ticket figures
-- moves, and on no lane. Its title is the dashboard seed's run's, so a run the driver opens
-- for it is titled like the console's own.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1
     from ouroboros.tickets t
     join ouroboros.ticket_sources src on src.id = t.source_id
     join ouroboros.organization org on org."id" = t.organization_id
    where t.id = '5eed0030-0000-4000-8000-000000000482'
      and org."slug" = 'acme-robotics'
      and src.display_name = 'GitHub · acme-robotics'
      and t.external_key = '#482'
      and t.external_id = '482'
      and t.state = 'closed'
      and t.external_url = 'https://github.com/acme-robotics/helios-firmware/issues/482'
      and t.meta->'github'->>'repo' = 'helios-firmware'),
  '#482 is mirrored once, closed, in the GitHub source, from helios-firmware');

select pg_temp.must_hold(
  (select t.title = run.issue_title
     from ouroboros.tickets t
     join ouroboros.runs run on run.organization_id = t.organization_id
                            and run.issue_number = 482
                            and run.simulated
    where t.id = '5eed0030-0000-4000-8000-000000000482'
    order by run.started_at
    limit 1),
  '#482''s title is the console run''s, so a simulated run opened for it reads the same');

select pg_temp.must_hold(
  (select not exists (select 1 from ouroboros.epic_tickets
                       where ticket_id = '5eed0030-0000-4000-8000-000000000482')
      and not exists (select 1 from ouroboros.ticket_dependencies
                       where '5eed0030-0000-4000-8000-000000000482'
                             in (blocked_ticket_id, blocker_ticket_id))),
  '#482 is on no lane and in no dependency, so mockup 09''s gantt and Blocked meter are untouched');

select pg_temp.must_hold(
  (select count(distinct blocked.id) = 4
     from ouroboros.ticket_dependencies dep
     join ouroboros.tickets blocked on blocked.id = dep.blocked_ticket_id
     join ouroboros.tickets blocker on blocker.id = dep.blocker_ticket_id
     join ouroboros.organization org on org."id" = dep.organization_id
    where org."slug" = 'acme-robotics'
      and blocked.state = 'open'
      and blocker.state = 'open'),
  'Blocked computes to 4 — open tickets with an open blocker, over both origins');

select pg_temp.must_hold(
  (select count(*) = 6
          and count(distinct dep.blocked_ticket_id) filter (where dep.origin = 'planned') = 3
          and count(*) filter (where dep.origin = 'synced') = 2
          and count(*) filter (where blocker.state = 'closed') = 1
     from ouroboros.ticket_dependencies dep
     join ouroboros.tickets blocker on blocker.id = dep.blocker_ticket_id
     join ouroboros.organization org on org."id" = dep.organization_id
    where org."slug" = 'acme-robotics'
      and dep.blocked_ticket_id is not null),
  'and the edges carry the traps: six edges, two synced, one resolved by a closed blocker, one ticket blocked twice');

select pg_temp.must_hold(
  (select count(*) filter (where t.state = 'open') = 6 and count(*) = 14
     from ouroboros.tickets t
     join ouroboros.organization org on org."id" = t.organization_id
    where org."slug" = 'acme-robotics'
      and t.source_updated_at < now() - interval '30 days'),
  'Stale > 30d computes to 6 open tickets, and to 14 if the closed ones are not excluded');

select pg_temp.must_hold(
  (select count(*) = 1
     from ouroboros.tickets t
     join ouroboros.organization org on org."id" = t.organization_id
    where org."slug" = 'acme-robotics'
      and t.state = 'open'
      and t.source_updated_at between now() - interval '30 days' and now() - interval '25 days'),
  'and one open ticket sits just inside the threshold, the near miss on the other side of it');

-- ---------------------------------------------------------------------------
-- The roadmap — five lanes, their chips, and a TODAY that lands in the second column.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(p.name || '|' || p.tint || '|' || p.status || '|'
                    || p.ticket_count || '|' || p.done_count order by p.sort_order)
          = array['OTA hardening|accent|active|12|8',
                  'BLE provisioning v2|model|active|9|2',
                  'Motor control refactor|warn|active|14|0',
                  'Fleet telemetry dashboard|ok|active|7|0',
                  'Zephyr 4.2 migration|neutral|proposed|0|0']
     from ouroboros.planning_epic_progress p
     join ouroboros.organization org on org."id" = p.organization_id
    where org."slug" = 'acme-robotics'),
  'the five lanes compute the mockup''s chips — 12·8, 9·2, 14·0, 7·0 and the unscoped Zephyr lane');

select pg_temp.must_hold(
  (select bool_and(case e.sort_order
                     when 5 then e.start_month is null and e.end_month is null
                     else e.start_month = (date_trunc('month', now())
                                           + make_interval(months => e.sort_order - 2))::date
                      and e.end_month   = (date_trunc('month', now())
                                           + make_interval(months => e.sort_order))::date
                   end)
          and min(e.start_month) = (date_trunc('month', now()) - interval '1 month')::date
          and bool_and(e.roadmap_name = 'Helios 2.1')
     from ouroboros.planning_epics e
     join ouroboros.organization org on org."id" = e.organization_id
    where org."slug" = 'acme-robotics'),
  'lane months are offsets from the current month, which is always the gantt''s second column — so TODAY never rots');

select pg_temp.must_hold(
  (select bool_and(e.roadmap_window
                   = 'Q' || extract(quarter from min_start)
                     || case when extract(year from min_start) = extract(year from max_end)
                             then '' else ' ' || extract(year from min_start) end
                     || '–Q' || extract(quarter from max_end) || ' ' || extract(year from max_end))
     from ouroboros.planning_epics e
     join ouroboros.organization org on org."id" = e.organization_id
     cross join (select min(start_month) as min_start, max(end_month) as max_end
                   from ouroboros.planning_epics x
                   join ouroboros.organization o on o."id" = x.organization_id
                  where o."slug" = 'acme-robotics') span
    where org."slug" = 'acme-robotics'),
  'and the roadmap''s window tag names the quarters the lanes actually span');

select pg_temp.must_hold(
  (select count(*) = 10
     from ouroboros.tickets t
     join ouroboros.organization org on org."id" = t.organization_id
    where org."slug" = 'acme-robotics'
      and t.id::text like '5eed001d-0000-4000-8000-%'
      and not exists (select 1 from ouroboros.epic_tickets et where et.ticket_id = t.id)),
  'ten open tickets belong to no lane, so a chip counted over the source instead of the links is wrong');

-- ---------------------------------------------------------------------------
-- Generate Tickets — the OTA batch, `✓ all sized`, `~3 days`, `$14`.
--
-- Scoped to the OTA batch's id since #509: the Build Analyzer drafts its BA-1…BA-4 into a batch
-- of its own in the same workspace, older than this one.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select b.planner = 'outline-v0'
          and b.status = 'sized'
          and b.target_milestone = 'Helios 2.1'
          and b.auto_size and not b.queue_small
          and src.kind = 'github'
          and epic.name = 'OTA hardening'
          and b.source_prompt like 'We need OTA updates to survive power loss mid-flash:%'
     from ouroboros.draft_batches b
     join ouroboros.organization org on org."id" = b.organization_id
     join ouroboros.ticket_sources src on src.id = b.target_source_id
     join ouroboros.planning_epics epic on epic.id = b.epic_id
    where org."slug" = 'acme-robotics' and b.id = '5eed0021-0000-4000-8000-000000000001'),
  'the batch is outline-v0''s, sized, bound for GitHub and Helios 2.1, in the OTA hardening lane');

select pg_temp.must_hold(
  (select array_agg(d.local_key || '|' || upper(e.effort) || '|' || d.suggested_workflow || '|'
                    || coalesce(notes.blocks, '') order by d.local_key)
          = array['OTA-1|L|feature-loop|blocks OTA-3',
                  'OTA-2|M|feature-loop|blocks OTA-3',
                  'OTA-3|L|feature-loop|blocks OTA-5',
                  'OTA-4|M|feature-loop|blocks OTA-5',
                  'OTA-5|M|hil-verify|',
                  'OTA-6|XS|docs-loop|']
     from ouroboros.ticket_drafts d
     join ouroboros.draft_batches b on b.id = d.batch_id
     join ouroboros.organization org on org."id" = b.organization_id
     join lateral (select ie.effort from ouroboros.issue_estimates ie
                    where ie.draft_id = d.id order by ie.version desc limit 1) e on true
     left join lateral (select 'blocks ' || string_agg(blocked.local_key, ', '
                                                       order by blocked.local_key) as blocks
                          from ouroboros.ticket_dependencies dep
                          join ouroboros.ticket_drafts blocked on blocked.id = dep.blocked_draft_id
                         where dep.blocker_draft_id = d.id) notes on true
    where org."slug" = 'acme-robotics' and b.id = '5eed0021-0000-4000-8000-000000000001'),
  'the six drafts render the mockup''s keys, effort chips, workflow tags and dependency notes');

select pg_temp.must_hold(
  (select bool_and(d.selected and d.push_state = 'pending' and d.provenance = 'planned'
                   and exists (select 1 from ouroboros.issue_estimates ie
                                where ie.draft_id = d.id
                                  and ie.github_issue_id is null
                                  and ie.trace->>'estimator' = 'heuristic-v0'
                                  and ie.trace->'signals' = '[]'::jsonb))
          and count(*) = 6
     from ouroboros.ticket_drafts d
     join ouroboros.draft_batches b on b.id = d.batch_id
     join ouroboros.organization org on org."id" = b.organization_id
    where org."slug" = 'acme-robotics' and b.id = '5eed0021-0000-4000-8000-000000000001'),
  'every draft is selected, pending and sized through issue_estimates.draft_id — so the pill reads all sized');

select pg_temp.must_hold(
  (select sum((e.breakdown->>'est_minutes')::numeric) / (24 * 60) = 3
     from ouroboros.ticket_drafts d
     join ouroboros.draft_batches b on b.id = d.batch_id
     join ouroboros.organization org on org."id" = b.organization_id
     join lateral (select ie.breakdown from ouroboros.issue_estimates ie
                    where ie.draft_id = d.id order by ie.version desc limit 1) e on true
    where org."slug" = 'acme-robotics' and b.id = '5eed0021-0000-4000-8000-000000000001'
      and d.selected),
  'the drafts'' est_minutes sum to three loop-days');

-- The `$` the way AL.4's repository prices it: the routed model's connection kind through the
-- workspace's aliases, then `model_price()` — a token rate at its input rate, free as zero.
select pg_temp.must_hold(
  (select count(*) = 6
          and count(p.billing_mode) = 6
          and round(sum(case p.billing_mode
                          when 'token' then (e.breakdown->>'est_tokens')::numeric
                                            * p.input_cents_per_1m / 1000000
                          when 'free'  then 0
                        end)) = 1400
     from ouroboros.ticket_drafts d
     join ouroboros.draft_batches b on b.id = d.batch_id
     join ouroboros.organization org on org."id" = b.organization_id
     join lateral (select ie.breakdown, ie.routed_model from ouroboros.issue_estimates ie
                    where ie.draft_id = d.id order by ie.version desc limit 1) e on true
     left join lateral (select c.kind
                          from ouroboros.model_aliases a
                          join ouroboros.provider_connections c
                            on c.id = a.provider_connection_id
                           and c.organization_id = a.organization_id
                         where a.organization_id = b.organization_id
                           and a.model_id = e.routed_model
                         order by a.alias
                         limit 1) k on true
     left join lateral ouroboros.model_price(b.organization_id, k.kind, e.routed_model) p on true
    where org."slug" = 'acme-robotics' and b.id = '5eed0021-0000-4000-8000-000000000001'
      and d.selected
      and (p.billing_mode is null or p.billing_mode in ('token', 'free'))),
  'every draft is priced by a seeded rate, and the priced subtotal is 1400 cents — the footer''s $14');

-- ---------------------------------------------------------------------------
-- No collision with the intake mirror or the dashboard's queue and runs.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select not exists (select 1
                        from ouroboros.tickets t
                       where t.id::text like '5eed001d-0000-4000-8000-%'
                         and (t.external_id::integer in (select number from ouroboros.github_issues)
                              or t.external_id::integer in (select issue_number from ouroboros.runs)
                              or t.external_id::integer in (select issue_number
                                                              from ouroboros.queue_items))))
      and (select count(*) = 9 from ouroboros.github_issues
            where id::text like '5eed0018-0000-4000-8000-%'),
  'no canonical ticket reuses an issue number the intake or dashboard seeds use, and the intake mirror still holds its nine');

-- ---------------------------------------------------------------------------
-- The personal workspace is empty, and so is acme-labs.
-- ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select not exists (select 1 from ouroboros.tickets t
                        join ouroboros.organization o on o."id" = t.organization_id
                       where o."slug" in ('kensuenobu', 'acme-labs'))
      and not exists (select 1 from ouroboros.ticket_sources s
                        join ouroboros.organization o on o."id" = s.organization_id
                       where o."slug" in ('kensuenobu', 'acme-labs'))
      and not exists (select 1 from ouroboros.planning_epics e
                        join ouroboros.organization o on o."id" = e.organization_id
                       where o."slug" in ('kensuenobu', 'acme-labs'))
      and not exists (select 1 from ouroboros.draft_batches b
                        join ouroboros.organization o on o."id" = b.organization_id
                       where o."slug" in ('kensuenobu', 'acme-labs'))
      and not exists (select 1 from ouroboros.ticket_dependencies d
                        join ouroboros.organization o on o."id" = d.organization_id
                       where o."slug" in ('kensuenobu', 'acme-labs'))),
  'the personal workspace has no source, ticket, lane, batch or edge — AM.5''s guidance path, with no $ to show');

select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.epic_mirrors),
  'and nothing has been pushed, so no epic has a tracker mirror');


-- ===========================================================================
-- R__dev_seed_farm.sql — mockup 08's build farm (#249)
-- ===========================================================================
--
-- The tenth seed, and the one whose rows are *live entities*: a `runners` row claims a
-- machine somewhere is heartbeating. Every figure mockup 08 prints is asserted here as the
-- aggregate it is, and each one is asked in a form that a nearly-right query gets wrong —
-- the near misses are asserted too, because a fixture that stopped distinguishing them would
-- leave every figure below passing for the wrong reason.

-- --- the fleet, the pools, and the sixth runner that is not in either count ------
select pg_temp.must_hold(
  (select count(*) = 2 from ouroboros.runner_pools p
     join ouroboros.organization o on o."id" = p.organization_id
    where o."slug" = 'acme-robotics')
   and (select count(*) = 5 from ouroboros.runners r
          join ouroboros.organization o on o."id" = r.organization_id
         where o."slug" = 'acme-robotics' and r.status <> 'removed'),
  'the head reads "5 runners. 2 pools." — both counted, neither stored');

select pg_temp.must_hold(
  (select count(*) = 6 from ouroboros.runners r
     join ouroboros.organization o on o."id" = r.organization_id
    where o."slug" = 'acme-robotics'),
  'and forge-00 is the sixth: a count that forgets to exclude `removed` reads 6');

select pg_temp.must_hold(
  (select count(*) = 4 from ouroboros.runners r
     join ouroboros.organization o on o."id" = r.organization_id
    where o."slug" = 'acme-robotics' and r.status not in ('offline', 'removed')),
  'the stat row reads 4/5 online, which is every runner the fleet can currently reach');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.runners r
     join ouroboros.organization o on o."id" = r.organization_id
    where o."slug" = 'acme-robotics' and r.status = 'building'),
  'and the RUNNERS card''s pill reads "1 building"');

select pg_temp.must_hold(
  (select round(extract(epoch from now() - r.last_seen_at) / 3600) = 2
     from ouroboros.runners r
     join ouroboros.organization o on o."id" = r.organization_id
    where o."slug" = 'acme-robotics' and r.name = 'forge-03'),
  'forge-03 was last seen two hours ago, which is what "offline · 2h" is computed from');

-- #262: a seeded runner has no agent heartbeating for it, so on a running stack the presence
-- sweep would call all four live ones offline half a minute after boot. Their stamp is a day
-- ahead, which no sweep reaches; the two the sweep never looks at keep their real ages.
select pg_temp.must_hold(
  (select count(*) = 4 and bool_and(r.last_seen_at > now() + interval '23 hours')
     from ouroboros.runners r
     join ouroboros.organization o on o."id" = r.organization_id
    where o."slug" = 'acme-robotics' and r.status in ('online', 'building', 'draining')),
  'the four live runners'' last heartbeat is dated a day ahead, so a presence sweep leaves the fixture alone');

select pg_temp.must_hold(
  (select count(*) = 2 and bool_and(r.last_seen_at < now())
     from ouroboros.runners r
     join ouroboros.organization o on o."id" = r.organization_id
    where o."slug" = 'acme-robotics' and r.status in ('offline', 'removed')),
  'and the offline and the removed runner keep a last heartbeat in the past, which is what their ages are read from');

select pg_temp.must_hold(
  (select telemetry = '{}'::jsonb and uptime_seconds is null
     from ouroboros.runners r
     join ouroboros.organization o on o."id" = r.organization_id
    where o."slug" = 'acme-robotics' and r.name = 'forge-03'),
  'and it carries no snapshot and no uptime, so its row prints the mockup''s dashes');

-- Three runners in pool-a and two in pool-b — the pool card's meta lines — which is also
-- where the removed runner is: counted, pool-a would read four.
select pg_temp.must_hold(
  (select count(*) = 3 from ouroboros.runners r
     join ouroboros.runner_pools p on p.id = r.pool_id
     join ouroboros.organization o on o."id" = p.organization_id
    where o."slug" = 'acme-robotics' and p.name = 'pool-a' and r.status <> 'removed')
   and (select count(*) = 2 from ouroboros.runners r
          join ouroboros.runner_pools p on p.id = r.pool_id
          join ouroboros.organization o on o."id" = p.organization_id
         where o."slug" = 'acme-robotics' and p.name = 'pool-b' and r.status <> 'removed'),
  'the pools card reads "3 runners" and "2 runners", counted the same way the head is');

-- --- the executor worlds, and the degraded connection ---------------------------
select pg_temp.must_hold(
  (select executor = 'container' and image is not null and autoscale_pref ->> 'enabled' = 'false'
     from ouroboros.runner_pools p
     join ouroboros.organization o on o."id" = p.organization_id
    where o."slug" = 'acme-robotics' and p.name = 'pool-a')
   and (select executor = 'shell' and image is null and tags @> '["hil"]'::jsonb
          from ouroboros.runner_pools p
          join ouroboros.organization o on o."id" = p.organization_id
         where o."slug" = 'acme-robotics' and p.name = 'pool-b'),
  'pool-a is a container world with a pinned image and an auto-scale preference that is off (B9); pool-b is a shell world tagged hil (#776)');

-- AH.4's (#252) fallback: pool-a's builds are all one command, which is its default and what
-- AI.5's (#260) submit dialog prefills; pool-b runs two kinds of job and has none, so a
-- submission there has to name its command.
select pg_temp.must_hold(
  (select default_command = 'west build -b helios_mainboard app'
     from ouroboros.runner_pools p
     join ouroboros.organization o on o."id" = p.organization_id
    where o."slug" = 'acme-robotics' and p.name = 'pool-a')
   and (select default_command is null
          from ouroboros.runner_pools p
          join ouroboros.organization o on o."id" = p.organization_id
         where o."slug" = 'acme-robotics' and p.name = 'pool-b'),
  'pool-a defaults to its one build command; pool-b, which runs two kinds of job, has no default');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.runners r
     join ouroboros.organization o on o."id" = r.organization_id
    where o."slug" = 'acme-robotics'
      and r.security_mode = 'bearer_fallback' and r.cert_serial is null and r.name = 'anvil-mac'
      and r.bearer_sealed like 'ouro.v1.%'),
  'anvil-mac fell back to a bearer token, which AI.2 (#257) has a row to render as degraded — and the fallback carries its own sealed secret (#250)');

-- --- the farm CA, and the certificates the fleet is holding (#250) ---------------
--
-- One authority per workspace; its key sealed, because every secret in this schema is. The
-- certificate rows pair with `runners.cert_serial` in both directions — an mTLS runner has one
-- and a fallback runner has none — which is the pairing V041's live index makes unambiguous.
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.farm_authorities a
     join ouroboros.organization o on o."id" = a.organization_id
    where o."slug" = 'acme-robotics'
      and a.key_sealed like 'ouro.v1.%'
      and a.certificate_pem like '-----BEGIN CERTIFICATE-----%'
      and a.not_after > now()),
  'the workspace has one farm CA, its key sealed and its certificate live');

select pg_temp.must_hold(
  (select count(*) = 5 from ouroboros.runner_certificates c
     join ouroboros.organization o on o."id" = c.organization_id
    where o."slug" = 'acme-robotics')
   and (select count(*) = 1 from ouroboros.runner_certificates c
          join ouroboros.organization o on o."id" = c.organization_id
         where o."slug" = 'acme-robotics' and c.revoked
           and c.revoked_at is not null and c.revocation_reason = 'runner_removed'),
  'five certificates for the five mTLS runners, one of them revoked because its runner was removed');

select pg_temp.must_hold(
  (select bool_and(exists (select 1 from ouroboros.runner_certificates c
                            where c.runner_id = r.id and c.serial = r.cert_serial))
     from ouroboros.runners r
     join ouroboros.organization o on o."id" = r.organization_id
    where o."slug" = 'acme-robotics' and r.security_mode = 'mtls'),
  'and every mTLS runner''s cert_serial names a certificate that was actually issued — the pointer V041 deliberately does not spell as a foreign key');

-- --- the enrollment tokens ------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 2 from ouroboros.enrollment_tokens t
     join ouroboros.organization o on o."id" = t.organization_id
    where o."slug" = 'acme-robotics')
   and (select count(*) = 1 from ouroboros.enrollment_tokens t
          join ouroboros.organization o on o."id" = t.organization_id
         where o."slug" = 'acme-robotics' and t.revoked and t.revoked_at is not null)
   and (select bool_and(t.token_sealed like 'ouro.v1.%' and t.expires_at > t.created_at)
          from ouroboros.enrollment_tokens t
          join ouroboros.organization o on o."id" = t.organization_id
         where o."slug" = 'acme-robotics'),
  'two enrollment tokens, one revoked, both sealed envelopes with a positive TTL');

-- --- the stat row, every number of it -------------------------------------------
--
-- One partition of today's terminal jobs answers the card's headline and its three-part
-- delta, which is why the three numbers add up: they are one `group by`, not three queries.
--
-- **25 and 21 since #356** (AW.5, decision 5): mockup 12's Build gate cites a finished build of
-- each PR revision, and the farm had none, so R__dev_seed_verification.sql adds `#484` and `#485`
-- on `forge-01`, both clean. Mockup 08 draws 23 and 19; the farm seed's own jobs still do.
select pg_temp.must_hold(
  (with today as (
     select j.status from ouroboros.build_jobs j
       join ouroboros.organization o on o."id" = j.organization_id
      where o."slug" = 'acme-robotics'
        and j.status in ('succeeded', 'failed', 'retried', 'canceled')
        and j.finished_at >= date_trunc('day', now()))
   select count(*) = 25
      and count(*) filter (where status = 'succeeded') = 21
      and count(*) filter (where status = 'retried')   = 3
      and count(*) filter (where status = 'failed')    = 1
     from today),
  'Builds today reads 25, and 21 clean · 3 retried · 1 failed partitions it');

select pg_temp.must_hold(
  (select count(*) = 31 from ouroboros.build_jobs j
     join ouroboros.organization o on o."id" = j.organization_id
    where o."slug" = 'acme-robotics' and j.queued_at >= date_trunc('day', now())),
  'and the two running, three queued and one reserved job are the near miss: counted by queued_at it reads 31');

-- The near misses are the farm seed's own jobs (`5eed0028…`, #435–#485): since #509 the Build
-- Analyzer's corpus adds ninety days of helios-firmware history to the same table, and *without
-- the day window* is a statement about the twenty prior-week jobs, not about that history.
select pg_temp.must_hold(
  (select count(*) = 45 from ouroboros.build_jobs j
     join ouroboros.organization o on o."id" = j.organization_id
    where o."slug" = 'acme-robotics' and j.finished_at is not null
      and j.id::text like '5eed0028-%'),
  'and the prior week''s twenty are the other one: without the day window it reads 45');

-- Each retried attempt has a successor among the nineteen, so a retry is one failure and one
-- success rather than two of either.
select pg_temp.must_hold(
  (select count(*) = 3 from ouroboros.build_jobs retry
     join ouroboros.build_jobs original on original.id = retry.retry_of
     join ouroboros.organization o on o."id" = retry.organization_id
    where o."slug" = 'acme-robotics'
      and original.status = 'retried' and retry.status = 'succeeded'
      and retry.finished_at >= date_trunc('day', now())),
  'each of today''s three retried attempts has the successful attempt that replaced it');

select pg_temp.must_hold(
  (select round(extract(epoch from avg(j.finished_at - j.started_at))) = 240
     from ouroboros.build_jobs j
     join ouroboros.organization o on o."id" = j.organization_id
    where o."slug" = 'acme-robotics'
      and j.status in ('succeeded', 'failed', 'retried', 'canceled')
      and j.finished_at >= date_trunc('day', now())),
  'Avg build time is 240 seconds, which the card prints as 4m 00s — mockup 08''s 4m 12s before #356''s two builds');

select pg_temp.must_hold(
  (select round(extract(epoch from avg(j.finished_at - j.started_at))) = 290
     from ouroboros.build_jobs j
     join ouroboros.organization o on o."id" = j.organization_id
    where o."slug" = 'acme-robotics'
      and j.finished_at <  date_trunc('day', now())
      and j.finished_at >= date_trunc('day', now()) - interval '7 days'),
  'and the prior week''s is 290, so the delta the card prints is 50 seconds down');

-- --- the cache rate, weighted, and null is not zero ------------------------------
select pg_temp.must_hold(
  (select round(100.0 * sum((j.ccache_stats ->> 'hits')::numeric)
              / sum((j.ccache_stats ->> 'hits')::numeric
                    + (j.ccache_stats ->> 'misses')::numeric)) = 78
     from ouroboros.build_jobs j
     join ouroboros.organization o on o."id" = j.organization_id
    where o."slug" = 'acme-robotics'
      and j.ccache_stats is not null
      and j.finished_at >= date_trunc('day', now())),
  'Cache hit rate is 78% — Σ hits over Σ objects across today''s jobs that measured any');

select pg_temp.must_hold(
  (select count(*) = 9 from ouroboros.build_jobs j
     join ouroboros.organization o on o."id" = j.organization_id
    where o."slug" = 'acme-robotics'
      and j.ccache_stats is null
      and j.status in ('succeeded', 'failed', 'retried', 'canceled')
      and j.finished_at >= date_trunc('day', now())),
  'nine of today''s twenty-five measured no cache at all, and null is not zero (B5)');

select pg_temp.must_hold(
  (select round(100.0 * sum((j.ccache_stats ->> 'hits')::numeric)
              / sum((j.ccache_stats ->> 'hits')::numeric
                    + (j.ccache_stats ->> 'misses')::numeric)) = 74
     from ouroboros.build_jobs j
     join ouroboros.organization o on o."id" = j.organization_id
    where o."slug" = 'acme-robotics' and j.id::text like '5eed0028-%'
      and j.ccache_stats is not null and j.finished_at is not null),
  'and the prior week''s builds are the near miss: without the day window the rate reads 74%');

-- --- the queue chips, and what is in flight -------------------------------------
select pg_temp.must_hold(
  (select count(*) = 2 from ouroboros.build_jobs j
     join ouroboros.runners r on r.id = j.runner_id
    where r.name = 'forge-01' and j.status in ('queued', 'offered'))
   and (select count(*) = 1 from ouroboros.build_jobs j
          join ouroboros.runners r on r.id = j.runner_id
         where r.name = 'bigiron' and j.status in ('queued', 'offered')),
  'the runners table reads q:2 on forge-01 and q:1 on bigiron, counted from the queue itself');

select pg_temp.must_hold(
  (select bool_and((r.telemetry ->> 'queue_depth')::int = q.depth)
     from ouroboros.runners r
     join ouroboros.organization o on o."id" = r.organization_id
     join lateral (select count(*) as depth from ouroboros.build_jobs j
                    where j.runner_id = r.id and j.status in ('queued', 'offered')) q on true
    where o."slug" = 'acme-robotics' and r.telemetry ? 'queue_depth'),
  'and every heartbeat''s queue_depth agrees with the rows behind it');

select pg_temp.must_hold(
  (select count(*) = 2 from ouroboros.build_jobs j
     join ouroboros.organization o on o."id" = j.organization_id
    where o."slug" = 'acme-robotics' and j.status = 'running'),
  'two builds are running — forge-01''s #479 and the sweep a draining bigiron is finishing');

-- --- run_id is null on every dispatched row, which is decision B6 in the data ------
--
-- Amended by #302, and narrowed rather than dropped. AH.1's sentence was *no seeded job is
-- attributed to a loop run*, which held while nothing in this database had a run to be
-- attributed to. `#483` now does: it is `#482`'s **reservation** on `forge-02`, the row
-- mockup 10's *forge-02 reserved* is drawn from and the other half of
-- `runs.reserved_build_job_id`. A reservation is not a dispatch, so AJ.3 (#265) is still
-- what fills `run_id` in for a build that actually ran — which is why this asserts the
-- exception is exactly one row, queued, and the one the run points back at.
--
-- Amended again by AJ.3 (#265), which is the product's path to a dispatched build with a loop:
-- `#479`, forge-01's live build, is run `#479`'s `build` stage, and the run reserves it back.
select pg_temp.must_hold(
  (select count(*) = 2 from ouroboros.build_jobs j
     join ouroboros.organization o on o."id" = j.organization_id
    where o."slug" = 'acme-robotics' and j.run_id is not null)
   and (select j.number = 483 and j.status = 'queued' and j.finished_at is null
           and j.stage_key is null
           and r.issue_number = 482 and r.reserved_build_job_id = j.id
          from ouroboros.build_jobs j
          join ouroboros.runs r on r.id = j.run_id
         where j.run_id is not null and j.number = 483),
  'job #483 is #482''s reservation, and it points back (B6)');

select pg_temp.must_hold(
  (select j.status = 'running' and j.stage_key = 'build' and j.stage_attempt = 1
          and r.issue_number = 479 and r.status = 'building'
          and r.reserved_build_job_id = j.id
          and s.status = 'active'
     from ouroboros.build_jobs j
     join ouroboros.organization o on o."id" = j.organization_id
     join ouroboros.runs r on r.id = j.run_id
     join ouroboros.run_stages s
       on s.run_id = r.id and s.stage_key = j.stage_key and s.attempt = j.stage_attempt
    where o."slug" = 'acme-robotics' and j.number = 479),
  'job #479 is run #479''s active build stage, reserved back — building is a real job (AJ.3)');

-- --- the live log, and the row it has to agree with ------------------------------
select pg_temp.must_hold(
  (select count(*) = 3 from ouroboros.build_log_chunks c
     join ouroboros.build_jobs j on j.id = c.job_id
     join ouroboros.organization o on o."id" = j.organization_id
    where o."slug" = 'acme-robotics' and j.number = 479)
   and (select count(*) = 7 from ouroboros.build_log_chunks c
          join ouroboros.build_jobs j on j.id = c.job_id
          join ouroboros.organization o on o."id" = j.organization_id
         where o."slug" = 'acme-robotics'
           and c.id::text not like '5eed0063-%'),
  'the LIVE card''s listing is three chunks of #479, of seven in the whole seed — #484''s and #485''s memory maps are #356''s, and the Build Analyzer''s log tails (#509) are counted in its own section');

select pg_temp.must_hold(
  (select (j.ccache_stats ->> 'hits')::int = 412
      and (j.ccache_stats ->> 'misses')::int = 113
      and convert_from(c.content, 'UTF8') like '%(412/525 objects)%'
     from ouroboros.build_jobs j
     join ouroboros.build_log_chunks c on c.job_id = j.id and c.seq = 1
     join ouroboros.organization o on o."id" = j.organization_id
    where o."slug" = 'acme-robotics' and j.number = 479),
  'and the log''s ccache line and the job''s ccache_stats tell the same story about one build');

-- The cap trigger's arithmetic, as the seed leaves it: the offsets are contiguous, the job's
-- running total is the sum of its chunks, and nothing was elided.
select pg_temp.must_hold(
  (select bool_and(agreed) from (
     select j.log_bytes = sum(octet_length(c.content))
        and min(c.byte_start) = 0
        and j.log_dropped_bytes = 0
        and j.log_truncated_at is null as agreed
       from ouroboros.build_jobs j
       join ouroboros.build_log_chunks c on c.job_id = j.id
       join ouroboros.organization o on o."id" = j.organization_id
      where o."slug" = 'acme-robotics'
      group by j.id, j.log_bytes, j.log_dropped_bytes, j.log_truncated_at) totals),
  'each logged job''s running total is the sum of its own chunks, and no seeded log was truncated');

-- #262: the trigger assigns byte_start in the order rows reach it, so the seed's insert is
-- ordered. Unordered, PostgreSQL 17 stored #479 as 3, 2, 1 and the LIVE card read backwards.
select pg_temp.must_hold(
  (select bool_and(in_order) from (
     select c.byte_start = coalesce(sum(octet_length(c.content)) over (
              partition by c.job_id order by c.seq
              rows between unbounded preceding and 1 preceding), 0) as in_order
       from ouroboros.build_log_chunks c
       join ouroboros.build_jobs j on j.id = c.job_id
       join ouroboros.organization o on o."id" = j.organization_id
      where o."slug" = 'acme-robotics') offsets),
  'every seeded chunk starts where the chunks before it in seq order end, so a log reads in the order it was printed');

-- --- the pool-assignment window (#514) -------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.runner_pool_windows w
     join ouroboros.organization o on o."id" = w.organization_id
    where o."slug" = 'acme-robotics'
      and w.days_of_week = '[1, 2, 3, 4, 5]'::jsonb
      and w.starts_at = '14:00'::time and w.ends_at = '16:00'::time),
  'one time-windowed pool assignment exists, so #514''s capability has a fixture to read');

-- --- the whole seed belongs to one workspace, and the others are empty ------------
select pg_temp.must_hold(
  (select count(*) = 51 from ouroboros.build_jobs j
     join ouroboros.organization o on o."id" = j.organization_id
    where o."slug" = 'acme-robotics'
      and j.id::text like '5eed0028-%'),
  'fifty-one build jobs in all — twenty last week, twenty-five today, five in flight and one reserved');

select pg_temp.must_hold(
  (select not exists (select 1 from ouroboros.runner_pools p
                        join ouroboros.organization o on o."id" = p.organization_id
                       where o."slug" in ('kensuenobu', 'acme-labs'))
      and not exists (select 1 from ouroboros.runners r
                        join ouroboros.organization o on o."id" = r.organization_id
                       where o."slug" in ('kensuenobu', 'acme-labs'))
      and not exists (select 1 from ouroboros.build_jobs j
                        join ouroboros.organization o on o."id" = j.organization_id
                       where o."slug" in ('kensuenobu', 'acme-labs'))
      and not exists (select 1 from ouroboros.enrollment_tokens t
                        join ouroboros.organization o on o."id" = t.organization_id
                       where o."slug" in ('kensuenobu', 'acme-labs'))),
  'the personal workspace has no pool, runner, job or token — AI.7''s (#262) guidance path');

-- ===========================================================================
-- R__dev_seed_run_console.sql — mockup 10's run console (#302, AO.5)
-- ===========================================================================
--
-- The eleventh seed, and the one that is a *page* rather than a table: everything below is
-- read off docs/mockups/10-run-detail.html, and the acceptance criterion it answers is
-- *the console renders the mockup from seeds alone, with no simulator running*. So each
-- assertion asks for a figure the way the card that draws it would have to — a `sum` where
-- the card sums, a `count` where it counts, a division where it draws a meter — because a
-- fixture asserted against the numbers it stored proves only that it stored them.
--
-- Three of the run's facts were already here before this seed: `loop_seq`, the stage history
-- and the composed warn note are #68's and #298's, asserted in the dashboard section above.
-- This section is the rest of the page, and the coherence between the two.

-- --- the page head ------------------------------------------------------------------
--
-- `Run Console · Loop #1847`, `standard-fix v14`, `claude-fable-5`, `elapsed 12m 40s`,
-- `branch loop/482-canbus-flake`. The version tag is two columns composed and not a string:
-- `workflow_tag` carries the slug and `workflow_version_pin` the number, so a run cannot
-- print a version its pin disagrees with.
select pg_temp.must_hold(
  (select run.loop_seq = 1847
      and run.branch_name = 'loop/482-canbus-flake'
      and run.workflow_tag = 'standard-fix'
      and run.workflow_version_pin = 14
      and run.model = 'claude-fable-5'
      and run.merge_strategy = 'squash'
      and run.status = 'coding'
     from ouroboros.runs run
    where run.id::text like '5eed0009%' and run.issue_number = 482),
  'the console head reads Loop #1847 · standard-fix v14 · claude-fable-5 on branch loop/482-canbus-flake');

-- `elapsed 12m 40s` and the Resources card's `Wall clock 12m 40s` are one number, computed
-- from one timestamp — and it is a number that grows, which is what makes it the one figure
-- on the page nothing can assert as an equality. What *is* fixed is the arithmetic the seed
-- laid down: the run opens at the instant its first stage does, and its 760 seconds are the
-- span of the stage timeline drawn over it. That holds at any age, which is the property
-- `recompute-stable relative to now()` actually names.
select pg_temp.must_hold(
  (select run.finished_at is null
      and queued.started_at = run.started_at
      and review.finished_at is null
      and now() - run.started_at >= interval '12 minutes 40 seconds'
     from ouroboros.runs run
     join ouroboros.run_stages queued
       on queued.run_id = run.id and queued.stage_key = 'queued'
     join ouroboros.run_stages review
       on review.run_id = run.id and review.stage_key = 'review'
    where run.id::text like '5eed0009%' and run.issue_number = 482),
  'the run opens with its first stage, has not finished, and is at least the mockup''s 12m 40s in');

-- And the transcript spans the 10m 08s the mockup's own timestamps do — `14:02:11` to
-- `14:12:19` — inside a run that had been going for 12m 40s when the page was drawn. Both
-- are differences between two seeded instants, so both are the same at any wall-clock time.
select pg_temp.must_hold(
  (select max(event.ts) - min(event.ts) = interval '10 minutes 8 seconds'
      and min(event.ts) - run.started_at = interval '2 minutes 11 seconds'
     from ouroboros.run_events event
     join ouroboros.runs run on run.id = event.run_id
    where event.id::text like '5eed002b%'
    group by run.started_at),
  'the transcript opens 2m 11s into the run and spans 10m 08s — mockup 10''s own clock, as arithmetic');

-- --- decision R4: the watermark, on the run and on every line of the export -----------
select pg_temp.must_hold(
  (select run.simulated from ouroboros.runs run
    where run.id::text like '5eed0009%' and run.issue_number = 482)
   and (select bool_and(event.simulated) from ouroboros.run_events event
         where event.id::text like '5eed002b%'),
  'the seeded run and every entry of its transcript carry the simulated watermark (R4)');

-- The acceptance criterion says the *export* carries it, so the export is what is read —
-- `run_events_jsonl` is AP.2's `Raw JSONL ↗` button, one row to one line.
select pg_temp.must_hold(
  (select count(*) = 9 from ouroboros.run_events_jsonl line
     join ouroboros.runs run on run.id = line.run_id
    where run.id::text like '5eed0009%' and run.issue_number = 482
      and line.line like '%"simulated": true%'),
  'and the JSONL export watermarks all nine of its lines');

-- --- the transcript, as the card draws it ---------------------------------------------
--
-- Nine entries, numbered densely from 1 by the database, and — this is the part a seed can
-- get wrong without failing anything — numbered in the order of their own clocks. The
-- `order by` in that statement is what makes the two agree; without it PostgreSQL is free to
-- hand the rows to the allocator in any order, and the card would draw the gate before the
-- test run it followed.
select pg_temp.must_hold(
  (select array_agg(event.seq order by event.seq) = array[1, 2, 3, 4, 5, 6, 7, 8, 9]
      and array_agg(event.seq order by event.ts)  = array[1, 2, 3, 4, 5, 6, 7, 8, 9]
     from ouroboros.run_events event
    where event.id::text like '5eed002b%')
   and (select run.event_seq = 9 from ouroboros.runs run
         where run.id::text like '5eed0009%' and run.issue_number = 482),
  'the transcript is nine entries, densely numbered in clock order, and the run''s counter agrees');

-- The nine shapes, in order: the plan note, `read_file`, a model paragraph, `edit_file` with
-- its diff, `run_tests` with its warn result, the gate's return, a second model paragraph, a
-- second `edit_file`, and the live one. Asserted as the whole sequence rather than nine
-- separate rows, because it is the *sequence* the card is.
select pg_temp.must_hold(
  (select array_agg(event.actor || coalesce(':' || event.tool_tag, '') order by event.seq)
            = array['plan', 'tool:read_file', 'model', 'tool:edit_file', 'tool:run_tests',
                    'gate', 'model', 'tool:edit_file', 'tool:run_tests']
     from ouroboros.run_events event
    where event.id::text like '5eed002b%'),
  'the nine entries are the nine shapes mockup 10 draws, in its order');

-- Vocabulary coverage, from the seed's side: the transcript exercises four of the six actor
-- chips and all three tool tags the console knows how to render. `user` and `system` are the
-- two it does not — a steer that has been echoed back, and the cap's elision marker — and
-- neither belongs on a page that draws neither.
select pg_temp.must_hold(
  (select array_agg(distinct event.actor order by event.actor)
            = array['gate', 'model', 'plan', 'tool']
     from ouroboros.run_events event
    where event.id::text like '5eed002b%')
   and (select array_agg(distinct event.tool_tag order by event.tool_tag)
                 filter (where event.tool_tag is not null)
            = array['edit_file', 'read_file', 'run_tests']
          from ouroboros.run_events event
         where event.id::text like '5eed002b%'),
  'the seeded transcript covers four actor chips and all three tool tags the console renders');

-- Decision R4's provenance: a model entry names the model and the attempt it reasoned in,
-- and the model it names is the one the head's pill prints.
select pg_temp.must_hold(
  (select count(*) = 2
      and bool_and(event.model_id = run.model)
      and array_agg(event.attempt order by event.seq) = array[1, 2]
     from ouroboros.run_events event
     join ouroboros.runs run on run.id = event.run_id
    where event.id::text like '5eed002b%' and event.actor = 'model'),
  'both model paragraphs name claude-fable-5 and the attempt they reasoned in — one per attempt');

-- The two diff payloads, with the hunk counts and kinds the mockup prints. The text carries
-- no `−` or `+`: the marker is what `kind` means, so storing it too would be the same fact
-- in two places and the renderer's job done twice.
select pg_temp.must_hold(
  (select jsonb_array_length(event.payload -> 'hunks') = 8
      and (select array_agg(hunk ->> 'kind')
             from jsonb_array_elements(event.payload -> 'hunks') hunk)
          = array['ctx', 'del', 'del', 'del', 'add', 'add', 'add', 'add']
     from ouroboros.run_events event
    where event.id::text like '5eed002b%' and event.seq = 4)
   and (select jsonb_array_length(event.payload -> 'hunks') = 5
           and (select array_agg(hunk ->> 'kind')
                  from jsonb_array_elements(event.payload -> 'hunks') hunk)
               = array['del', 'del', 'add', 'add', 'add']
          from ouroboros.run_events event
         where event.id::text like '5eed002b%' and event.seq = 8),
  'both edit_file entries carry their diff, typed — eight hunks then five, in the mockup''s order');

select pg_temp.must_hold(
  (select count(*) = 0
     from ouroboros.run_events event,
          lateral jsonb_array_elements(event.payload -> 'hunks') hunk
    where event.id::text like '5eed002b%'
      and (hunk ->> 'text') ~ '^[-+−]'),
  'and no hunk text carries the marker its kind already is');

-- The live entry: `running… 47/63 cases` over a meter at 74%. One fact — a fraction — and
-- the percentage is the division, which is why 74 appears nowhere in this database.
select pg_temp.must_hold(
  (select event.payload -> 'progress' ->> 'done' = '47'
      and event.payload -> 'progress' ->> 'total' = '63'
      and event.payload ->> 'state' = 'running'
      and floor(100.0 * (event.payload -> 'progress' ->> 'done')::numeric
                      / (event.payload -> 'progress' ->> 'total')::numeric) = 74
     from ouroboros.run_events event
    where event.id::text like '5eed002b%' and event.seq = 9),
  'the live entry is at 47 of 63 cases, and the meter''s 74% is that division and not a column');

-- --- the transcript agrees with the stage history it was written against ---------------
--
-- Every entry falls inside the run, and every entry that names a stage falls inside *that
-- stage's* own window. This is the assertion the attempt boundaries in
-- R__dev_seed_dashboard.sql were moved to satisfy (#302): with the earlier numbers the gate
-- fired inside the attempt it ended and attempt 2's first paragraph predated its own start.
select pg_temp.must_hold(
  (select count(*) = 0
     from ouroboros.run_events event
     join ouroboros.runs run on run.id = event.run_id
    where event.id::text like '5eed002b%'
      and not (event.ts between run.started_at and now()))
   and (select count(*) = 0
          from ouroboros.run_events event
          join ouroboros.run_stages stage
            on stage.run_id = event.run_id
           and stage.stage_key = event.stage_key
           and stage.attempt = event.attempt
         where event.id::text like '5eed002b%'
           and not (event.ts between stage.started_at
                                 and coalesce(stage.finished_at, now()))),
  'every transcript entry falls inside the run, and inside the stage attempt it names');

-- The gate is the one entry that names a node with no stage row — `checks-green`, the node
-- `run_stages.returned_from_stage_key` names — and it falls in the gap between the attempt
-- it ended and the attempt it opened. That gap is the whole of what the stepper's `↺` means.
select pg_temp.must_hold(
  (select gate.ts > failed.finished_at and gate.ts < active.started_at
     from ouroboros.run_events gate
     join ouroboros.run_stages failed
       on failed.run_id = gate.run_id and failed.stage_key = 'implement'
      and failed.attempt = 1
     join ouroboros.run_stages active
       on active.run_id = gate.run_id and active.stage_key = 'implement'
      and active.attempt = 2
    where gate.id::text like '5eed002b%' and gate.actor = 'gate')
   and (select active.returned_from_stage_key = gate.stage_key
          from ouroboros.run_events gate
          join ouroboros.run_stages active
            on active.run_id = gate.run_id and active.stage_key = 'implement'
           and active.attempt = 2
         where gate.id::text like '5eed002b%' and gate.actor = 'gate'),
  'the gate entry falls between the two attempts and names the node the retry says it returned from');

-- --- Changes so far --------------------------------------------------------------------
--
-- `3 files`, and the three counts. The tag is a `count` and the file rows are the columns;
-- no total of them is stored anywhere, which is decision R8 and the reason the card cannot
-- drift from the rows under it.
select pg_temp.must_hold(
  (select count(*) = 3 and sum(file.additions) = 68 and sum(file.deletions) = 15
     from ouroboros.run_files file
    where file.id::text like '5eed002c%')
   and (select count(*) = 3 from ouroboros.run_files file
         where file.id::text like '5eed002c%'
           and (file.path, file.additions, file.deletions, file.status) in (
                 ('drivers/can/telemetry_buf.c',        38, 12, 'modified'),
                 ('drivers/can/isr_fastpath.c',          9,  3, 'modified'),
                 ('tests/telemetry/test_frame_order.c', 21,  0, 'added'))),
  'the Changes card is three files at +38 −12, +9 −3 and +21 −0, counted and summed from the rows');

-- Every file the change-set names is a file the transcript was seen editing, and the other
-- way is deliberately *not* asserted: the test file was added by a tool call the mockup's
-- nine entries do not include, which is what a transcript being a window rather than a
-- ledger looks like.
select pg_temp.must_hold(
  (select count(*) = 2 from ouroboros.run_files file
    where file.id::text like '5eed002c%'
      and exists (select 1 from ouroboros.run_events event
                   where event.id::text like '5eed002b%'
                     and event.tool_tag = 'edit_file'
                     and event.body = file.path)),
  'the two files the transcript edits are two of the three the Changes card lists');

-- The two commits, in the card's order, inside the transcript rather than beside it.
select pg_temp.must_hold(
  (select array_agg(c.sha order by c.seq) = array['a41c9e2', '7f03b8d']
      and array_agg(c.message order by c.seq)
            = array['can: replace telemetry k_fifo with k_msgq + frame seq',
                    'can: assign frame seq in ISR before enqueue']
     from ouroboros.run_commits c
    where c.id::text like '5eed002d%')
   and (select bool_and(c.committed_at between run.started_at and now())
          from ouroboros.run_commits c
          join ouroboros.runs run on run.id = c.run_id
         where c.id::text like '5eed002d%'),
  'the card draws a41c9e2 then 7f03b8d, and both were committed inside the run');

-- --- Resources: two meters, four numbers, and none of them stored twice ----------------
--
-- `212k / 400k budget`. The numerator is a `sum` over `token_usage` for this run and the
-- denominator is the budget V045 pinned onto the run's model stages from the DSL — so the
-- meter is a division between two systems and a counter on `runs` would be a third answer.
--
-- **It reads 284k and $1.52 since #356** (AW.5, decision 3): mockup 12's Spend card is the same
-- `sum` over the same run once the PR's correction round and verification pass have spent, and
-- one ledger cannot give both pages their drawn figures. #302's own four rows still total
-- 212k and $1.14, asserted with the dashboard's ledger above.
select pg_temp.must_hold(
  (select sum(usage.tokens_in + usage.tokens_out) = 284000
      and sum(usage.cost_cents) = 152
     from ouroboros.token_usage usage
     join ouroboros.runs run on run.id = usage.run_id
    where run.id::text like '5eed0009%' and run.issue_number = 482)
   and (select count(distinct stage.token_budget) = 1 and max(stage.token_budget) = 400000
          from ouroboros.run_stages stage
          join ouroboros.runs run on run.id = stage.run_id
         where run.id::text like '5eed0009%' and run.issue_number = 482
           and stage.token_budget is not null),
  'the token meter is 284k summed from the ledger over the 400k pinned on the run''s model stages');

-- `$1.14 / $2.50 cap`. The cap is the route's — `implement-primary`, the only route mockup 06
-- gives one — read through the task kind the run's stage is, and it is not copied here.
select pg_temp.must_hold(
  (select route.max_cost_cents_per_run = 250
     from ouroboros.routes route
     join ouroboros.task_kinds kind on kind.id = route.task_kind_id
     join ouroboros.organization org on org."id" = route.organization_id
    where org."slug" = 'acme-robotics' and kind.name = 'implement'),
  'and the cost meter''s $2.50 cap is the implement route''s, where #192 put it');

-- The two meter widths, as the divisions they are: 284/400 is 71% and 152/250 is 61% (mockup
-- 10's 53% and 46% before #356's two rows), and neither percentage is stored anywhere.
select pg_temp.must_hold(
  (select round(100.0 * sum(usage.tokens_in + usage.tokens_out) / 400000) = 71
      and round(100.0 * sum(usage.cost_cents) / 250) = 61
     from ouroboros.token_usage usage
     join ouroboros.runs run on run.id = usage.run_id
    where run.id::text like '5eed0009%' and run.issue_number = 482),
  'the two meters read 71% and 61% — both computed, neither stored');

-- `forge-02 reserved`. The card names a runner and the run points at a *job*, so the name is
-- resolved through the job the way the console must resolve it.
select pg_temp.must_hold(
  (select runner.name = 'forge-02' and job.status = 'queued'
      and job.git_ref = 'refs/heads/' || run.branch_name
     from ouroboros.runs run
     join ouroboros.build_jobs job on job.id = run.reserved_build_job_id
     join ouroboros.runners runner on runner.id = job.runner_id
    where run.id::text like '5eed0009%' and run.issue_number = 482),
  'the Resources card''s "forge-02 reserved" is a held job on the loop''s own branch, named through its runner');

-- Every usage row of this run falls inside the current UTC day *and* inside the run, which is
-- the pair a seed relative to `now()` has to keep at once: `token_usage_daily` fixes the day
-- to UTC, and a run that started 12m 40s ago started yesterday at 00:05.
select pg_temp.must_hold(
  (select count(*) = 6
     from ouroboros.token_usage usage
     join ouroboros.runs run on run.id = usage.run_id
    where usage.id::text like '5eed002e%'
      and usage.occurred_at <= now()
      and usage.occurred_at >= greatest(run.started_at,
                                        date_trunc('day', now() at time zone 'utc')
                                          at time zone 'utc')),
  'all six of #482''s usage rows fall inside the current UTC day and inside the run, at any hour');

-- --- Guardrails ------------------------------------------------------------------------
--
-- Four rows through the view the card reads, three `pass` and the `○` that is not one.
select pg_temp.must_hold(
  (select count(*) = 4 from ouroboros.v_run_guardrails_latest latest
     join ouroboros.runs run on run.id = latest.run_id
    where run.id::text like '5eed0009%' and run.issue_number = 482
      and (latest."check", latest.verdict) in (
            ('allowed_paths',   'pass'),
            ('ci_config',       'pass'),
            ('secrets',         'pass'),
            ('review_required', 'not_applicable'))),
  'the Guardrails card is three passes and a not_applicable — the ○ that is a third answer, not a pass');

-- The footer reads *Policy: standard-fix v14 · tenant acme-robotics*, and the `14` in it is
-- the evaluation's own `policy_ref` rather than the run's pin read at render time — the two
-- agree here, which is the ordinary case, and the column exists for the day they do not.
select pg_temp.must_hold(
  (select bool_and(latest.policy_ref = run.workflow_version_pin)
      and count(*) = 4
     from ouroboros.v_run_guardrails_latest latest
     join ouroboros.runs run on run.id = latest.run_id
    where run.id::text like '5eed0009%' and run.issue_number = 482)
   and (select latest.ruleset_version = 'v3'
          from ouroboros.v_run_guardrails_latest latest
          join ouroboros.runs run on run.id = latest.run_id
         where run.id::text like '5eed0009%' and run.issue_number = 482
           and latest."check" = 'secrets'),
  'every verdict is answerable for standard-fix v14, and the secrets scan records ruleset v3');

-- Decision R5, from the seed's side: no verdict this seed wrote carries evidence at all. A
-- clean run has nothing to show, and the constraint that makes *showing* safe is asserted
-- against fixtures built to violate it in tests/constraints.sql.
select pg_temp.must_hold(
  (select bool_and(guard.evidence is null) from ouroboros.guardrail_evaluations guard
    where guard.id::text like '5eed002f%'),
  'and none of them carries evidence, because a pass has nothing to show (R5)');

-- --- the seed belongs to the one run, and the other workspaces have no console ----------
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.run_events event
     join ouroboros.runs run on run.id = event.run_id
    where run.issue_number <> 482)
   -- The inbox seed's (#460) change-sets of #1830 and #1844, and #1844's protected-path stop.
   and (select count(*) = 0 from ouroboros.run_files file
          join ouroboros.runs run on run.id = file.run_id
         where run.issue_number <> 482 and file.id::text not like '5eed007a-%')
   -- The interventions seed's (#434) review-required failures are policy gates, not a console.
   and (select count(*) = 0 from ouroboros.guardrail_evaluations guard
          join ouroboros.runs run on run.id = guard.run_id
         where run.issue_number <> 482 and guard.id::text not like '5eed005a-%'
           and guard.id::text not like '5eed007b-%')
   and (select count(*) = 0 from ouroboros.run_controls),
  'only #482 has a console, and nothing has been asked of any loop — the control queue is empty');

-- ===========================================================================
-- R__dev_seed_test_results.sql — mockup 11's test results for run #482 (#328, AS.5)
-- ===========================================================================
--
-- The page, number by number, recomputed from the rows rather than read back from the seed: the
-- attempts' totals against a recount of their cases, `▲ 12` as a difference, the verdict against
-- its value and limit, the comparative against Build 1's row, the flake state against AS.3's
-- formula, and the coverage delta against two reports' line counts. The counts are exact —
-- ci/db migrates this database twice before it runs this file, so *exactly* is the idempotency
-- assertion as well.

-- --- one #482 universe --------------------------------------------------------------------------
--
-- **Four attempts since #356** (AW.5, decision 1): mockup 12's revision 2 was judged on a fourth,
-- Build 4 at b7e41d0, which R__dev_seed_verification.sql adds with #328's recipes. Mockup 11's
-- page is Builds 1–3, and every assertion below that describes it by attempt still holds.
select pg_temp.must_hold(
  (select count(*) = 4
          and bool_and(run.id = '5eed0009-0000-4000-8000-000000000482'
                       and run.loop_seq = 1847 and run.branch_name = 'loop/482-canbus-flake')
     from ouroboros.test_runs attempt
     join ouroboros.runs run on run.id = attempt.run_id
    where run.issue_number = 482),
  'the four attempts belong to the dashboard''s #482 — Loop #1847 on loop/482-canbus-flake — and to no second #482');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.runs where issue_number = 482),
  'there is one run #482 in the database');

select pg_temp.must_hold(
  (select array_agg(format('%s:%s:%s', attempt.attempt_seq, attempt.status,
                           coalesce(attempt.commit_sha, '-')) order by attempt.attempt_seq)
     from ouroboros.test_runs attempt
     join ouroboros.runs run on run.id = attempt.run_id
    where run.issue_number = 482)
    = array['1:complete:a3f19c2', '2:complete:c81d4e7', '3:running:f42b9a0', '4:complete:b7e41d0'],
  'Build 1 at a3f19c2 and Build 2 are complete, Build 3 at f42b9a0 is running, and #356''s Build 4 at b7e41d0 is complete');

-- Every attempt is inside its run and none is in the future — the clock the header argues.
select pg_temp.must_hold(
  (select bool_and(attempt.started_at > run.started_at and attempt.started_at < now())
     from ouroboros.test_runs attempt
     join ouroboros.runs run on run.id = attempt.run_id
    where attempt.id::text like '5eed0031%'),
  'every seeded attempt starts inside its run and before now');

select pg_temp.must_hold(
  (select wall_ms = sim_ms + physical_ms and wall_ms = 372000 and sim_ms = 240000
          and attempt.started_at + make_interval(secs => wall_ms / 1000)
              = run.started_at + interval '12 minutes 40 seconds'
     from ouroboros.test_runs attempt
     join ouroboros.runs run on run.id = attempt.run_id
    where run.issue_number = 482 and attempt.attempt_seq = 3),
  'Build 3''s 6m 12s is 4m sim plus 2m 12s physical, and ends at the 12m 40s the console draws');

-- --- the head, the strip and the timeline -------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(format('%s/%s:%s:%s', attempt.passed, attempt.total, attempt.failed, attempt.flaky)
                    order by attempt.attempt_seq)
     from ouroboros.test_runs attempt
     join ouroboros.runs run on run.id = attempt.run_id
    where run.issue_number = 482)
    = array['49/63:14:0', '61/63:2:0', '61/63:1:1', '63/63:0:0'],
  'Build 1 is 49/63 with 14 failed, Build 2 61/63 with 2, Build 3 61 passed, 1 failed, 1 flaky of 63, and Build 4 63/63');

select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.test_results_count_drift drift
    where drift.test_run_id::text like '5eed0031%'),
  'and every stored total is a recount of the cases — nothing seeded disagrees with the counting view');

select pg_temp.must_hold(
  (select latest.passed - first.passed = 12
     from ouroboros.test_runs latest
     join ouroboros.test_runs first on first.run_id = latest.run_id and first.attempt_seq = 1
     join ouroboros.runs run on run.id = latest.run_id
    where run.issue_number = 482 and latest.attempt_seq = 3),
  'the head''s ▲ 12 is a difference of two attempts'' passed counts, never a stored figure');

-- --- the suites card ----------------------------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(format('%s|%s|%s|%s/%s', suite.name, suite.platform, suite.kind,
                           suite.passed, suite.total) order by suite.id)
     from ouroboros.test_suites suite
     join ouroboros.test_runs attempt on attempt.id = suite.test_run_id
     join ouroboros.runs run on run.id = attempt.run_id
    where run.issue_number = 482 and attempt.attempt_seq = 3)
    = array['unit · drivers|native_sim|sim|24/24',
            'telemetry integration|qemu_cortex_m3|sim|18/19',
            'motor control|qemu_cortex_m3|sim|12/12',
            'OTA update|native_sim|sim|6/6',
            'PHYSICAL · HIL rig|rig:helios-rig-02|physical|1/2'],
  'the five suites, on the mockup''s platforms, read 24/24, 18/19, 12/12, 6/6 and 1/2');

select pg_temp.must_hold(
  (select mode.bench = 'CAN bus + motor + power-cycler' and mode.mode = 'measured'
          and mode.results_format = 'hil'
     from ouroboros.hil_suite_modes mode
     join ouroboros.test_runs attempt on attempt.id = mode.test_run_id
     join ouroboros.runs run on run.id = attempt.run_id
    where run.issue_number = 482 and attempt.attempt_seq = 3),
  'the rig suite names its bench and every case it ran is measured');

-- --- the failing HIL case -----------------------------------------------------------------------
select pg_temp.must_hold(
  (select measurement.value = (select max((trial ->> 'overshoot_pct')::numeric)
                                 from jsonb_array_elements(measurement.trials) trial)
          and jsonb_array_length(measurement.trials) = 3
          and measurement.limit_kind = 'max'
          and measurement.verdict = ouroboros.hil_verdict(measurement.value, measurement.limit_value,
                                                          measurement.limit_kind)
          and measurement.verdict = 'fail'
          and measurement.context is null
          and measurement.value = 2.4 and measurement.limit_value = 2.0 and measurement.unit = '%'
          and case_row.classname || '::' || case_row.name
              = 'tests/hil/test_estop_release.py::overshoot_under_load'
          and measurement.procedure = 'dyno bench releases e-stop under 2 Nm load, 3 trials'
     from ouroboros.hil_measurements measurement
     join ouroboros.test_cases case_row on case_row.id = measurement.test_case_id
    where case_row.id = '5eed0033-0000-4000-8000-000048230501'),
  'Build 3''s overshoot is the worst of three trials, 2.4% against a 2.0% maximum, and fails because the verdict function says so');

select pg_temp.must_hold(
  (select case_row.status = 'failed'
          and case_row.failure ->> 'message' = 'AssertionError: max overshoot 2.4% > limit 2.0%'
          and (select count(*) from regexp_matches(case_row.failure ->> 'log_excerpt', '\[rig\] trial \d', 'g')) = 3
     from ouroboros.test_cases case_row
    where case_row.id = '5eed0033-0000-4000-8000-000048230501'),
  'and its failure payload carries the assertion and the three trials of the rig log');

select pg_temp.must_hold(
  (select array_agg(format('%s:%s:%s', attempt.attempt_seq, measurement.value,
                           coalesce(measurement.context, '-')) order by attempt.attempt_seq)
     from ouroboros.hil_measurements measurement
     join ouroboros.test_cases case_row  on case_row.id = measurement.test_case_id
     join ouroboros.test_suites suite    on suite.id = case_row.test_suite_id
     join ouroboros.test_runs attempt    on attempt.id = suite.test_run_id
    where measurement.metric = 'reordered_frames')
    = array['1:37:-', '2:0:was 37 in build 1', '3:0:was 37 in build 1', '4:0:was 37 in build 1'],
  'the frame-order measurement reads 0 reordered frames, was 37 in build 1 — composed from Build 1''s row');

-- --- the flaky telemetry case -------------------------------------------------------------------
select pg_temp.must_hold(
  (select case_row.status = 'flaky' and case_row.retries = 2
          and case_row.retry_outcomes = '["failed", "failed", "passed"]'::jsonb
     from ouroboros.test_cases case_row
    where case_row.id = '5eed0033-0000-4000-8000-000048230203'),
  'Build 3''s telemetry case passed on retry 2 of 3');

select pg_temp.must_hold(
  (select count(distinct history.case_key) = 1 and count(*) = 5
          and count(distinct attempt.run_id) = 2
     from ouroboros.test_case_history history
     join ouroboros.test_runs attempt on attempt.id = history.test_run_id
    where history.case_key = (select case_key from ouroboros.test_cases
                               where id = '5eed0033-0000-4000-8000-000048230203')),
  'its case_key is the same in #479 and in all four of #482''s attempts — five occurrences of one identity');

select pg_temp.must_hold(
  (select score.score = computed.score and score.window_runs = computed.window_runs
          and score.formula_version = 1
          and score.state = ouroboros.flake_state_next(1, null, computed.score, computed.window_runs)
          and score.state = 'watching'
     from ouroboros.flake_scores score
     cross join lateral ouroboros.flake_score(score.organization_id, score.case_key, 1) computed
    where score.id = '5eed0036-0000-4000-8000-000000000482'),
  'and its stored score is what flake score v1 computes from those occurrences today, which puts it at watching');

select pg_temp.must_hold(
  (select count(*) = 271 from ouroboros.test_case_history where id::text like '5eed0035%')
   and (select count(*) = 271 from ouroboros.test_cases where id::text like '5eed0033%')
   and (select count(*) = 0 from ouroboros.test_case_history_drift),
  'every seeded case has exactly one occurrence — #328''s 208 and Build 4''s 63 — and none has drifted from its case');

-- --- Mark & Route and the PR toggles ------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1
          and bool_and(classification.actor = 'heuristic' and classification.confidence is null
                       and classification.rule_id is not null and classification.class = 'product_bug'
                       and classification.routed is null and classification.superseded_by is null
                       and classification.test_case_id = '5eed0033-0000-4000-8000-000048230501')
     from ouroboros.failure_classifications classification
    where classification.id::text like '5eed0037%'
      and classification.id <> '5eed0037-0000-4000-8000-000000048201'),
  'one heuristic hint on Build 3''s overshoot: a product bug, a named rule, no confidence, nothing routed');

-- The correction note BF.3's proposer promotes (#412): Ken's, on Build 1, its first sentence the
-- knowledge seed's awaiting-review fact.
select pg_temp.must_hold(
  (select classification.actor = 'human' and classification.class = 'product_bug'
          and classification.created_by = '5eed0003-0000-4000-8000-000000000001'
          and classification.superseded_by is null
          and classification.test_case_id = '5eed0033-0000-4000-8000-000048210202'
          and classification.note like 'Team prefers `k_msgq` over `k_fifo` in ISR paths. %'
     from ouroboros.failure_classifications classification
    where classification.id = '5eed0037-0000-4000-8000-000000048201'),
  'Ken''s correction note on Build 1 leads with the rule the team holds');

select pg_temp.must_hold(
  (select intent.block_until_green and intent.auto_rerun_physical
          and intent.updated_by = '5eed0003-0000-4000-8000-000000000001'
     from ouroboros.run_pr_intents intent
     join ouroboros.runs run on run.id = intent.run_id
    where run.issue_number = 482),
  'Block PR until green and auto re-run physical are both on, set by Ken');

-- --- the artifacts card -------------------------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(format('%s:%s', artifact.name, artifact.kind) order by artifact.id)
     from ouroboros.test_artifacts artifact
     join ouroboros.test_runs attempt on attempt.id = artifact.test_run_id
    where attempt.id = '5eed0031-0000-4000-8000-000000004823')
    = array['junit-build3.xml:junit', 'rig-capture-estop.csv:capture',
            'serial-console.log:log', 'coverage.info:coverage'],
  'Build 3 uploaded the four artifacts the card lists');

select pg_temp.must_hold(
  (select round(artifact.size_bytes / 1048576.0, 1) = 2.1
     from ouroboros.test_artifacts artifact
    where artifact.id::text like '5eed0038%' and artifact.name = 'rig-capture-estop.csv'),
  'the rig capture is 2.1 MB');

select pg_temp.must_hold(
  (select count(*) = 5
          and bool_and(artifact.retained_until - artifact.created_at = interval '30 days')
          and bool_and(artifact.created_at < now() and artifact.retained_until > now())
          and bool_and(artifact.expired_at is null)
     from ouroboros.test_artifacts artifact
    where artifact.id::text like '5eed0038%'),
  'every artifact is retained 30 days from an upload in the past, so none has expired whenever the seed was applied');

select pg_temp.must_hold(
  (select array_agg(format('%s:%s:%s', coverage.attempt_seq, coverage.percent,
                           coalesce(coverage.delta::text, '-')) order by coverage.attempt_seq)
     from ouroboros.test_run_coverage coverage
     join ouroboros.runs run on run.id = coverage.run_id
    where run.issue_number = 482)
    = array['2:86.8:-', '3:87.4:0.6'],
  'coverage computes to 86.8% on Build 2 and 87.4% (+0.6%) on Build 3, from line counts');

-- ===========================================================================
-- R__dev_seed_verification.sql — mockup 12's PR Verification for PR #514 (#356, AW.5)
-- ===========================================================================
--
-- The page, number by number, recomputed from the rows: the aggregate through
-- `pr_gate_aggregate()`, the head's counts through the files snapshot, each gate line against
-- the row its evidence names, the HIL story across #328's Build 3 and Build 4, the thread's open
-- count, the template message and the spend under the cap. Exact counts double as the
-- idempotency assertion, as above.

-- --- one #482 universe --------------------------------------------------------------------------
--
-- The insights seed's (#436) nine merged PRs are its graded loops and the inbox seed's (#460) PR #504
-- is the merge card's, each asserted in its own section; every other PR in the database is this one.
select pg_temp.must_hold(
  (select count(*) = 1
          and bool_and(pr.run_id = '5eed0009-0000-4000-8000-000000000482'
                       and pr.ticket_id = '5eed0030-0000-4000-8000-000000000482'
                       and pr.head_branch = run.branch_name and pr.base_branch = 'main'
                       and pr.external_number = 514 and pr.state = 'verifying'
                       and pr.title = 'can: fix flaky telemetry frame order under ISR load'
                       and pr.external_url like 'https://github.com/%/helios-firmware/pull/514')
     from ouroboros.pull_requests pr
     join ouroboros.runs run on run.id = pr.run_id
    where pr.id::text not like '5eed0060-%' and pr.id::text not like '5eed007c-%'),
  'one PR, #514, verifying, from loop/482-canbus-flake into main — opened by #482 and closing the canonical #482');

-- No sync has run against #514 — the seed wrote it — so its stamp claims none (V066, #370). The
-- PR page's sync-lag banner reads this column, and says *never synced* of the seeded PR.
select pg_temp.must_hold(
  (select synced_at is null from ouroboros.pull_requests
    where id = '5eed003a-0000-4000-8000-000000000514'),
  'PR #514 has no sync stamp: a stamp here would claim a sync that never happened');

select pg_temp.must_hold(
  (select array_agg(format('%s:%s:%s', rev.revision_seq, rev.head_sha,
                           coalesce(rev.run_stage_id::text, '-')) order by rev.revision_seq)
     from ouroboros.pr_revisions rev
    where rev.pr_id = '5eed003a-0000-4000-8000-000000000514')
    = array['1:3f9c2ae:-', '2:b7e41d0:-'],
  'revision 1 at 3f9c2ae and revision 2 at b7e41d0, neither linked to a stage attempt (decision 2)');

-- Every instant the file wrote is inside the run and before now — the clock #302 draws.
select pg_temp.must_hold(
  (select bool_and(instant.at > run.started_at and instant.at < now())
     from ouroboros.runs run
     cross join lateral (
       select rev.pushed_at from ouroboros.pr_revisions rev
        where rev.pr_id = '5eed003a-0000-4000-8000-000000000514'
       union all
       select result.evaluated_at from ouroboros.pr_gate_results result
        where result.id::text like '5eed003d%'
       union all
       select entry.created_at from ouroboros.pr_thread_entries entry
        where entry.id::text like '5eed0040%'
       union all
       select job.finished_at from ouroboros.build_jobs job
        where job.id in ('5eed0028-0000-4000-8000-000000000484', '5eed0028-0000-4000-8000-000000000485')
       union all
       select attempt.started_at from ouroboros.test_runs attempt
        where attempt.id = '5eed0031-0000-4000-8000-000000004824'
     ) as instant (at)
    where run.id = '5eed0009-0000-4000-8000-000000000482'),
  'every PR instant — pushes, evaluations, thread entries, builds, Build 4 — falls inside #482 and before now');

-- --- the head: +68 −15 · 3 files ----------------------------------------------------------------
select pg_temp.must_hold(
  (select pr.additions = snapshot.additions and pr.deletions = snapshot.deletions
          and pr.changed_files = snapshot.files
          and snapshot.additions = 68 and snapshot.deletions = 15 and snapshot.files = 3
     from ouroboros.pull_requests pr
     cross join lateral (
       select sum((f ->> 'additions')::integer) as additions,
              sum((f ->> 'deletions')::integer) as deletions,
              count(*)                          as files
         from ouroboros.pr_revisions rev
         cross join lateral jsonb_array_elements(rev.files) f
        where rev.pr_id = pr.id and rev.revision_seq = 2) as snapshot
    where pr.id = '5eed003a-0000-4000-8000-000000000514'),
  'the head''s +68 −15 · 3 files is revision 2''s snapshot summed, and the PR''s counts agree with it');

select pg_temp.must_hold(
  (select rev.files = (select jsonb_agg(jsonb_build_object('path', f.path, 'additions', f.additions,
                                                           'deletions', f.deletions) order by f.path)
                         from ouroboros.run_files f where f.run_id = pr.run_id)
     from ouroboros.pr_revisions rev
     join ouroboros.pull_requests pr on pr.id = rev.pr_id
    where rev.pr_id = '5eed003a-0000-4000-8000-000000000514' and rev.revision_seq = 2),
  'and the changed-files card is the console''s change-set, row for row');

-- --- the gates card: 5 / 7 green, and revision 1's two reds -------------------------------------
select pg_temp.must_hold(
  (select count(*) = 7 and bool_and(gate.required and gate.source = 'standard-fix@v14 pin')
     from ouroboros.pr_gate_definitions gate
    where gate.pr_id = '5eed003a-0000-4000-8000-000000000514'),
  'seven required gates, each materialized from the standard-fix@v14 pin');

select pg_temp.must_hold(
  (select array_agg(format('%s:%s/%s:%s red:%s', rev.revision_seq, agg.green_count,
                           agg.required_count, agg.red_count, agg.merge_ready)
                    order by rev.revision_seq)
     from ouroboros.pr_revisions rev
     cross join lateral ouroboros.pr_gate_aggregate(rev.id) agg
    where rev.pr_id = '5eed003a-0000-4000-8000-000000000514')
    = array['1:3/7:2 red:f', '2:5/7:0 red:f'],
  'the aggregate computes 5 / 7 green on revision 2, and revision 1''s 2 gates red stay inspectable beside it');

select pg_temp.must_hold(
  (select array_agg(format('%s:%s:%s', rev.revision_seq, latest.gate_key, latest.verdict)
                    order by rev.revision_seq, latest.sort_order)
     from ouroboros.pr_gate_results_latest latest
     join ouroboros.pr_revisions rev on rev.id = latest.revision_id
    where latest.pr_id = '5eed003a-0000-4000-8000-000000000514'
      and latest.gate_key in ('test_suite', 'physical_hil', 'model_review', 'human_approval'))
    = array['1:test_suite:red', '1:physical_hil:red', '1:model_review:unavailable',
            '1:human_approval:not_required',
            '2:test_suite:green', '2:physical_hil:green', '2:model_review:unavailable',
            '2:human_approval:not_required'],
  'revision 1 is red on the test suite and the rig; model review is unavailable, never pending, and human approval is the policy''s');

-- Each gate line says what the row it cites says.
select pg_temp.must_hold(
  (select array_agg(format('%s:%s', latest.gate_key, latest.evidence) order by latest.sort_order)
     from ouroboros.pr_gate_results_latest latest
     join ouroboros.pr_revisions rev on rev.id = latest.revision_id
    where latest.pr_id = '5eed003a-0000-4000-8000-000000000514' and rev.revision_seq = 2
      and latest.evidence_ref is not null)
    = array['build:forge-01 · zephyr.elf · FLASH 43.5%',
            'test_suite:63/63 after attempt 4',
            'physical_hil:overshoot 1.7% ≤ 2.0% · rig helios-rig-02',
            'diff_vs_plan:all hunks map to planned files · 0 out-of-scope edits',
            'secrets_license:clean'],
  'revision 2''s five evidenced lines read as the mockup draws them');

select pg_temp.must_hold(
  (select bool_and(ouroboros.pr_gate_evidence_ref_resolves(pr.organization_id, result.evidence_ref))
          and count(*) filter (where result.evidence_ref is not null) = 10
          and count(distinct result.evidence_ref ->> 'kind') = 4
     from ouroboros.pr_gate_results result
     join ouroboros.pr_gate_definitions gate on gate.id = result.definition_id
     join ouroboros.pull_requests pr on pr.id = gate.pr_id
    where pr.id = '5eed003a-0000-4000-8000-000000000514'),
  'every gate evidence link resolves in the workspace, across all four resolvable kinds');

select pg_temp.must_hold(
  (select job.status = 'succeeded' and runner.name = 'forge-01'
          and job.commit_sha like rev.head_sha || '%'
          and convert_from(chunk.content, 'UTF8') like '%FLASH:%43.50%%'
          and job.run_id is null
     from ouroboros.pr_gate_results_latest latest
     join ouroboros.pr_revisions rev on rev.id = latest.revision_id
     join ouroboros.build_jobs job on job.id = (latest.evidence_ref ->> 'id')::uuid
     join ouroboros.runners runner on runner.id = job.runner_id
     join ouroboros.build_log_chunks chunk on chunk.job_id = job.id
    where latest.pr_id = '5eed003a-0000-4000-8000-000000000514'
      and latest.gate_key = 'build' and rev.revision_seq = 2),
  'the Build gate cites a clean forge-01 build of b7e41d0 whose memory map printed FLASH 43.50%, attributed to no loop (B6)');

-- --- the HIL story: 2.4% blocked, 1.7% passing --------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(format('%s:%s:%s:%s', rev.revision_seq, attempt.attempt_seq, measurement.value,
                           measurement.verdict) order by rev.revision_seq)
     from ouroboros.pr_gate_results_latest latest
     join ouroboros.pr_revisions rev on rev.id = latest.revision_id
     join ouroboros.hil_measurements measurement
       on measurement.id = (latest.evidence_ref ->> 'id')::uuid
     join ouroboros.test_cases case_row  on case_row.id = measurement.test_case_id
     join ouroboros.test_suites suite    on suite.id = case_row.test_suite_id
     join ouroboros.test_runs attempt    on attempt.id = suite.test_run_id
    where latest.pr_id = '5eed003a-0000-4000-8000-000000000514'
      and latest.gate_key = 'physical_hil')
    = array['1:3:2.4:fail', '2:4:1.7:pass'],
  'revision 1''s HIL gate is #328''s 2.4% in Build 3 and revision 2''s is 1.7% in Build 4 — one continuous story');

select pg_temp.must_hold(
  (select measurement.value = (select max((trial ->> 'overshoot_pct')::numeric)
                                 from jsonb_array_elements(measurement.trials) trial)
          and measurement.verdict = ouroboros.hil_verdict(measurement.value, measurement.limit_value,
                                                          measurement.limit_kind)
          and measurement.context = 'was 2.4% in build 3'
     from ouroboros.hil_measurements measurement
    where measurement.test_case_id = '5eed0033-0000-4000-8000-000048240501'),
  'Build 4''s 1.7% is its worst trial, passes by the verdict function, and V053 composes "was 2.4% in build 3"');

select pg_temp.must_hold(
  (select score.score = computed.score and score.window_runs = computed.window_runs
          and score.state = 'watching'
     from ouroboros.flake_scores score
     cross join lateral ouroboros.flake_score(score.organization_id, score.case_key, 1) computed
    where score.id = '5eed0036-0000-4000-8000-000000000482'),
  'Build 4''s pass is scored: the stored flake score is still what formula 1 computes, and still watching');

-- --- the criteria matrix ------------------------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(format('%s:%s', criterion.status, criterion.claim) order by criterion.sort_order)
     from ouroboros.pr_criteria criterion
    where criterion.pr_id = '5eed003a-0000-4000-8000-000000000514')
    = array['verified:Telemetry frames must arrive in ISR order under load',
            'verified:No regression in e-stop response envelope',
            'verified:Fix must not mask real ordering bugs in tests',
            'verified:Zero heap allocation in ISR fast path',
            'waived:Flake must not reappear across temperature range'],
  'five criteria: four verified and one waived');

select pg_temp.must_hold(
  (select array_agg(format('%s:%s', evidence.kind, evidence.display_text) order by evidence.id)
     from ouroboros.pr_criteria_evidence evidence
     join ouroboros.pr_criteria criterion on criterion.id = evidence.criterion_id
    where criterion.pr_id = '5eed003a-0000-4000-8000-000000000514')
    = array['test_case:test_frame_order_under_load (10⁶ frames, 0 reordered)',
            'hunk:hunk telemetry_buf.c:41–66',
            'hil_measurement:HIL overshoot 1.7% vs 2.0% limit (was 2.4% in rev 1)',
            'analysis_note:test asserts on seq gaps, not sleep-based',
            'analysis_note:static K_MSGQ_DEFINE · stack analysis clean'],
  'each verified criterion''s evidence renders as the matrix draws it');

select pg_temp.must_hold(
  (select bool_and(case evidence.kind
                     when 'test_case' then evidence.test_case_id = '5eed0033-0000-4000-8000-000048240502'
                     when 'hil_measurement' then measurement.test_case_id = '5eed0033-0000-4000-8000-000048240501'
                     when 'hunk' then rev.revision_seq = 2
                                      and rev.files @> jsonb_build_array(jsonb_build_object('path', evidence.hunk_path))
                     when 'analysis_note' then rev.revision_seq = 2
                   end)
          and bool_and(exists (select 1 from ouroboros.pr_criteria_evidence e
                                where e.criterion_id = criterion.id) = (criterion.status = 'verified'))
     from ouroboros.pr_criteria criterion
     left join ouroboros.pr_criteria_evidence evidence on evidence.criterion_id = criterion.id
     left join ouroboros.hil_measurements measurement on measurement.id = evidence.hil_measurement_id
     left join ouroboros.pr_revisions rev on rev.id = evidence.revision_id
    where criterion.pr_id = '5eed003a-0000-4000-8000-000000000514'),
  'the evidence resolves to Build 4''s rig cases and revision 2''s snapshot, and exactly the verified criteria have any');

select pg_temp.must_hold(
  (select waiver.run_id = pr.run_id and waiver.reason = 'rig runs at 22°C only — thermal chamber not in bench'
          and waiver.case_keys = '{}' and waiver.author = '5eed0003-0000-4000-8000-000000000001'
     from ouroboros.pr_criteria criterion
     join ouroboros.pull_requests pr on pr.id = criterion.pr_id
     join ouroboros.pr_waivers waiver on waiver.id = criterion.waiver_ref
    where criterion.pr_id = '5eed003a-0000-4000-8000-000000000514' and criterion.status = 'waived'),
  'the waived criterion links to Ken''s AS.4 thermal waiver on #482, whose reason is the row''s text');

-- --- the review thread: 3 entries · 0 open ------------------------------------------------------
select pg_temp.must_hold(
  (select summary.entry_count = 3 and summary.open_count = 0
     from ouroboros.pr_thread_summary('5eed003a-0000-4000-8000-000000000514') summary),
  'the thread card reads 3 entries · 0 open');

select pg_temp.must_hold(
  (select array_agg(format('%s|%s|%s|%s|%s|%s|%s', entry.author_kind, entry.author_name, entry.tag,
                           coalesce(rev.revision_seq::text, '-'), entry.blocking, entry.resolved,
                           entry.simulated) order by entry.id)
     from ouroboros.pr_thread_entries entry
     left join ouroboros.pr_revisions rev on rev.id = entry.revision_id
    where entry.pr_id = '5eed003a-0000-4000-8000-000000000514')
    = array['model|claude-fable-5|self-review|-|f|t|t',
            'model|cursor/composer-2|second opinion|1|t|t|t',
            'policy_bot|ouroboros policy bot|policy|2|f|f|f'],
  'both model-authored entries carry simulated (R4), and the second opinion on rev 1 was blocking and is resolved');

select pg_temp.must_hold(
  (select entry.resolution_body = 'Addressed in attempt 4 — sampling decoupled from telemetry drain.'
     from ouroboros.pr_thread_entries entry
    where entry.id = '5eed0040-0000-4000-8000-000000005142'),
  'its resolving reply is "Addressed in attempt 4"');

-- --- the merge plan -----------------------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1
          and bool_and(plan.strategy = 'squash' and plan.delete_branch
                       and plan.commit_message = ouroboros.pr_merge_commit_message_template(plan.pr_id)
                       and plan.commit_message like '%Closes #482.'
                       and plan.close_ticket and plan.comment_evidence and not plan.back_annotate_epic
                       and not plan.armed and plan.merged_result is null)
     from ouroboros.pr_merge_plans plan
    where plan.pr_id = '5eed003a-0000-4000-8000-000000000514'),
  'the merge plan is squash · delete branch, the template message ending Closes #482., toggles on/on/off, unarmed');

-- --- spend: 284k · $1.52 loop, 41k · $0.19 verification, $2.50 cap ------------------------------
select pg_temp.must_hold(
  (select sum(usage.tokens_in + usage.tokens_out) = 284000 and sum(usage.cost_cents) = 152
          and sum(usage.tokens_in + usage.tokens_out) filter (where usage.task_kind = 'verify') = 41000
          and sum(usage.cost_cents) filter (where usage.task_kind = 'verify') = 19
          and sum(usage.cost_cents) <= (select route.max_cost_cents_per_run
                                          from ouroboros.routes route
                                          join ouroboros.task_kinds kind on kind.id = route.task_kind_id
                                         where kind.organization_id = run.organization_id
                                           and kind.name = 'implement')
     from ouroboros.token_usage usage
     join ouroboros.runs run on run.id = usage.run_id
    where run.id = '5eed0009-0000-4000-8000-000000000482'
    group by run.organization_id),
  'the Spend card sums #482 to 284k · $1.52, 41k · $0.19 of it verification, within the $2.50 cap');

-- ===========================================================================
-- R__dev_seed_workspace_knowledge.sql — mockup 14's Knowledge page (#409, BE.5)
-- ===========================================================================
--
-- Every figure the page prints is recomputed here from the rows it is counted from, and the
-- rule that derives the Used-by cell is applied here in full — so a seed that stored a number,
-- or injection records that stopped adding up to it, fails in this block. tests/seed.test.sh
-- refuses the same figures as literals in the seed's text.

-- The roadmap pipeline's two skills (#624) are the research seed's rows and are asserted in its
-- block; mockup 14 predates them, so the table's six are counted without them here.
-- --- the skills card: six rows, the lock, the tint and the tag -----------------------------------
select pg_temp.must_hold(
  (select array_agg(skill.slug || ':' || skill.scope order by skill.id)
          = array['zephyr-conventions:repo', 'repo-map:repo', 'pr-etiquette:org',
                  'hil-safety:repo', 'commit-style:org', 'power-budget-checks:repo']
     from ouroboros.skills skill
     join ouroboros.organization org on org."id" = skill.organization_id
    where org."slug" = 'acme-robotics'
      and skill.slug not in ('create-roadmap', 'create-issues')),
  'six skills in the mockup''s order — four repo-scoped, two org-wide');

select pg_temp.must_hold(
  (select bool_and(case skill.slug
                     when 'hil-safety'          then skill.required and skill.enabled and not skill.draft
                     when 'power-budget-checks' then skill.draft and not skill.enabled and not skill.required
                     else skill.enabled and not skill.required and not skill.draft
                   end
                   and (skill.origin = 'generated') = (skill.slug = 'repo-map')
                   and (skill.repo_ref is not distinct from
                        case skill.scope when 'repo' then 'acme-robotics/helios-firmware' end))
     from ouroboros.skills skill
     join ouroboros.organization org on org."id" = skill.organization_id
    where org."slug" = 'acme-robotics'
      and skill.slug not in ('create-roadmap', 'create-issues')),
  'hil-safety is locked by required, power-budget-checks is tinted by draft (and off), repo-map is tagged by origin — and no other row carries any of the three');

-- `v12 · 2d ago`, `v4 · 3w ago`, `v2 · 2mo ago`, `v1 · 20m ago`: the pointer and the age of the
-- version it names. Each age is a range, because this file may run a while after the seed.
select pg_temp.must_hold(
  (select bool_and(case skill.slug
                     when 'zephyr-conventions'  then skill.current_version = 12
                                                     and now() - v.published_at >= interval '2 days'
                                                     and now() - v.published_at <  interval '3 days'
                     when 'pr-etiquette'        then skill.current_version = 4
                                                     and now() - v.published_at >= interval '21 days'
                                                     and now() - v.published_at <  interval '28 days'
                     when 'commit-style'        then skill.current_version = 2
                                                     and now() - v.published_at >= interval '60 days'
                                                     and now() - v.published_at <  interval '90 days'
                     when 'power-budget-checks' then skill.current_version = 1
                                                     and now() - v.published_at >= interval '20 minutes'
                                                     and now() - v.published_at <  interval '1 hour'
                     when 'hil-safety'          then skill.current_version = 3
                     when 'repo-map'            then skill.current_version = 60
                   end)
          and count(*) = 6
     from ouroboros.skills skill
     join ouroboros.organization org on org."id" = skill.organization_id
     join ouroboros.skill_versions v on v.skill_id = skill.id and v.version = skill.current_version
    where org."slug" = 'acme-robotics'
      and skill.slug not in ('create-roadmap', 'create-issues')),
  'the Updated column reads v12 · 2d, v4 · 3w, v2 · 2mo and v1 · 20m from the pointer and its version');

-- `auto-generated nightly`: repo-map's history is sixty versions a day apart, published by
-- nobody, the newest from last night — what the #415 generator will write.
select pg_temp.must_hold(
  (select count(*) = 60
          and bool_and(v.published_by is null and v.change_note = 'Nightly rebuild')
          and max(now() - v.published_at) >= interval '59 days'
          and min(now() - v.published_at) <  interval '1 day'
          and count(*) filter (where gap is not null and gap <> interval '1 day') = 0
     from (select v.*, v.published_at - lag(v.published_at) over (order by v.version) as gap
             from ouroboros.skill_versions v
            where v.skill_id = '5eed0042-0000-4000-8000-000000000002') as v),
  'repo-map''s history is a nightly job''s: sixty unattributed rebuilds, one a day, the last within a day');

select pg_temp.must_hold(
  (select bool_and(n.versions = n.highest and n.highest = skill.current_version)
     from ouroboros.skills skill
     join ouroboros.organization org on org."id" = skill.organization_id
     cross join lateral (select count(*) as versions, max(v.version) as highest
                           from ouroboros.skill_versions v
                          where v.skill_id = skill.id and v.version is not null) as n
    where org."slug" = 'acme-robotics'),
  'every skill''s versions are dense from 1, and the version in force is the newest');

-- --- the Used-by column: the rule, applied ------------------------------------------------------
--
-- Over the runs context was assembled for, in the skill's scope: nobody carried it → `—`; every
-- one did → `every run`; exactly the ones that opened a PR → `every PR`; exactly the ones that
-- took HIL measurements → `physical tests`; otherwise the rounded share.
select pg_temp.must_hold(
  (with injected as (
          select distinct injection.run_id, repo.name as repo_name,
                 run.pr_number is not null as opened_pr,
                 exists (select 1
                           from ouroboros.test_runs tr
                           join ouroboros.test_suites suite on suite.test_run_id = tr.id
                           join ouroboros.test_cases tc on tc.test_suite_id = suite.id
                           join ouroboros.hil_measurements m on m.test_case_id = tc.id
                          where tr.run_id = injection.run_id) as physical
            from ouroboros.context_injections injection
            join ouroboros.runs run on run.id = injection.run_id
            join ouroboros.github_repos repo on repo.id = run.github_repo_id
            join ouroboros.organization org on org."id" = injection.organization_id
           where org."slug" = 'acme-robotics'),
        cells as (
          select skill.id,
                 array(select j.run_id from injected j
                        where skill.scope = 'org'
                           or j.repo_name = split_part(skill.repo_ref::text, '/', 2)
                        order by 1) as in_scope,
                 array(select j.run_id from injected j
                        where (skill.scope = 'org'
                               or j.repo_name = split_part(skill.repo_ref::text, '/', 2))
                          and j.opened_pr
                        order by 1) as with_pr,
                 array(select j.run_id from injected j
                        where (skill.scope = 'org'
                               or j.repo_name = split_part(skill.repo_ref::text, '/', 2))
                          and j.physical
                        order by 1) as physical,
                 array(select distinct injection.run_id
                         from ouroboros.context_injections injection
                         join ouroboros.skill_versions v on v.id = any (injection.skill_version_ids)
                        where v.skill_id = skill.id and injection.run_id is not null
                        order by 1) as carried
            from ouroboros.skills skill
            join ouroboros.organization org on org."id" = skill.organization_id
           where org."slug" = 'acme-robotics'
             and skill.slug not in ('create-roadmap', 'create-issues'))
   select array_agg(case when cardinality(cells.carried) = 0 then '—'
                         when cells.carried = cells.in_scope then 'every run'
                         when cells.carried = cells.with_pr  then 'every PR'
                         when cells.carried = cells.physical then 'physical tests'
                         else round(100.0 * cardinality(cells.carried)
                                    / cardinality(cells.in_scope))::text || '% of runs'
                    end order by cells.id)
          = array['61% of runs', 'every run', 'every PR', 'physical tests', 'every run', '—']
     from cells),
  'the Used-by column derives from the injection records alone: 61% of runs, every run, every PR, physical tests, every run, —');

-- The 61% is 11 of 18, which is what it has to be: no smaller population rounds to it.
select pg_temp.must_hold(
  (select count(distinct injection.run_id) = 11
     from ouroboros.context_injections injection
     join ouroboros.skill_versions v on v.id = any (injection.skill_version_ids)
    where v.skill_id = '5eed0042-0000-4000-8000-000000000001'
      and injection.run_id is not null),
  'zephyr-conventions rode in eleven of the eighteen helios-firmware runs that had a manifest');

-- --- the injection records keep time -----------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 51
          and count(*) filter (where injection.consumer = 'run_stage') = 10
          and count(*) filter (where injection.consumer = 'playbook')  = 26
          and count(*) filter (where injection.consumer = 'estimator') = 15
     from ouroboros.context_injections injection
    where injection.id::text like '5eed0048-%'),
  'fifty-one manifests: ten from the live loops'' model stages, one per playbook launch, one per estimate');

-- Nothing is injected before it existed: every version a manifest carries is the one in force at
-- that instant, and every fact had been confirmed by then.
select pg_temp.must_hold(
  (select count(*) = 0
     from ouroboros.context_injections injection
     join ouroboros.skill_versions v on v.id = any (injection.skill_version_ids)
    where injection.id::text like '5eed0048-%'
      and (v.published_at > injection.injected_at
           or exists (select 1 from ouroboros.skill_versions later
                       where later.skill_id = v.skill_id
                         and later.version > v.version
                         and later.published_at <= injection.injected_at)))
   and (select count(*) = 0
          from ouroboros.context_injections injection
          join ouroboros.facts fact on fact.id = any (injection.fact_ids)
         where injection.id::text like '5eed0048-%'
           and fact.confirmed_at > injection.injected_at),
  'every manifest carries the skill versions in force at its instant and only facts already confirmed');

select pg_temp.must_hold(
  (select count(*) = 0
     from ouroboros.context_injections injection
     join ouroboros.skill_versions v on v.id = any (injection.skill_version_ids)
     join ouroboros.skills skill on skill.id = v.skill_id
    where skill.draft),
  'the draft skill was never injected — the — its row renders');

-- --- the facts card: 48×, 12×, two awaiting review, and the expired story -----------------------
select pg_temp.must_hold(
  (select array_agg(fact.status || ':' || coalesce(used.n::text, '-')
                    || ':' || coalesce(fact.previous_use_count::text, '-') order by fact.id)
          = array['confirmed:48:-', 'confirmed:12:-', 'proposed:0:-', 'proposed:0:-',
                  'expired:31:31']
     from ouroboros.facts fact
     join ouroboros.organization org on org."id" = fact.organization_id
     cross join lateral (select count(*) as n from ouroboros.context_injections injection
                          where injection.fact_ids @> array[fact.id]) as used
    where org."slug" = 'acme-robotics'),
  'used 48× and 12× are counts of injection records, and was used 31× is a snapshot equal to its own count');

select pg_temp.must_hold(
  (select count(*) = 2
     from ouroboros.facts fact
     join ouroboros.organization org on org."id" = fact.organization_id
    where org."slug" = 'acme-robotics' and fact.status = 'proposed'),
  '2 awaiting review');

select pg_temp.must_hold(
  (select array_agg(fact.provenance ->> 'line' order by fact.id)
          = array['from build-farm failure pattern', 'from PR #498 review cycle',
                  'from correction note (run #1847)', 'observed in loop #1847', 'imported from CLAUDE.md']
     from ouroboros.facts fact
    where fact.id::text like '5eed0044-%'),
  'each fact renders its provenance line — the mockup''s, except the correction note''s honest one (#412)');

-- `confirmed by Ken, 6w ago` and `confirmed by Maya, 3w ago`.
select pg_temp.must_hold(
  (select bool_and(case fact.id
                     when '5eed0044-0000-4000-8000-000000000001'
                       then confirmer."email" = 'ken@acme-robotics.dev'
                            and now() - fact.confirmed_at >= interval '42 days'
                            and now() - fact.confirmed_at <  interval '49 days'
                     when '5eed0044-0000-4000-8000-000000000002'
                       then confirmer."email" = 'maya@acme-robotics.dev'
                            and now() - fact.confirmed_at >= interval '21 days'
                            and now() - fact.confirmed_at <  interval '28 days'
                   end)
     from ouroboros.facts fact
     join ouroboros."user" confirmer on confirmer."id" = fact.confirmed_by
    where fact.status = 'confirmed' and fact.id::text like '5eed0044-%'),
  'confirmed by Ken, 6w ago and confirmed by Maya, 3w ago');

-- Every ref resolves — a run and the PR of the #482 universe, tickets that predate the fact
-- they are cited by, and the import. A provenance line that links nowhere fails here.
select pg_temp.must_hold(
  (select array_agg(fact.id::text || ':' || (ref ->> 'kind') || ':'
                    || coalesce(run.issue_number::text, pr.external_number::text,
                                ticket.external_key, ref ->> 'file', ref ->> 'id')
                    order by fact.id, ref ->> 'kind')
          = array['5eed0044-0000-4000-8000-000000000001:ticket:#552',
                  '5eed0044-0000-4000-8000-000000000002:ticket:#560',
                  '5eed0044-0000-4000-8000-000000000003:classification:5eed0037-0000-4000-8000-000000048201',
                  '5eed0044-0000-4000-8000-000000000003:pull_request:514',
                  '5eed0044-0000-4000-8000-000000000003:run:482',
                  '5eed0044-0000-4000-8000-000000000004:run:482',
                  '5eed0044-0000-4000-8000-000000000005:import:CLAUDE.md']
          and bool_and(ticket.id is null
                       or ticket.source_created_at < coalesce(fact.confirmed_at, fact.created_at))
     from ouroboros.facts fact
     cross join lateral jsonb_array_elements(fact.provenance -> 'refs') as ref
     left join ouroboros.runs run
            on ref ->> 'kind' = 'run' and run.id = (ref ->> 'id')::uuid
           and run.organization_id = fact.organization_id
     left join ouroboros.pull_requests pr
            on ref ->> 'kind' = 'pull_request' and pr.id = (ref ->> 'id')::uuid
           and pr.organization_id = fact.organization_id
     left join ouroboros.tickets ticket
            on ref ->> 'kind' = 'ticket' and ticket.id = (ref ->> 'id')::uuid
           and ticket.organization_id = fact.organization_id
    where fact.id::text like '5eed0044-%'),
  'every provenance ref resolves: run #482 and PR #514 on the proposals, tickets older than each confirmation, and the import');

-- The struck-through row, whole: the anchor that fired, the reason, the snapshot, and an audit
-- that walks proposed → confirmed (Ken) → stale (the sweep, nobody) → expired (Ken). Its status
-- is what makes Re-learn a legal insert (V071's facts_relearn_from_expired).
select pg_temp.must_hold(
  (select fact.status = 'expired' and fact.expired_reason = 'Zephyr 4.1 migration'
          and fact.relearned_from_fact_id is null
          and not exists (select 1 from ouroboros.facts relearned
                           where relearned.relearned_from_fact_id = fact.id)
     from ouroboros.facts fact
    where fact.id = '5eed0044-0000-4000-8000-000000000005')
   and (select count(*) = 1 from ouroboros.fact_anchors anchor
         where anchor.fact_id = '5eed0044-0000-4000-8000-000000000005'
           and anchor.kind = 'platform_version' and anchor.value = 'zephyr-4.0'
           and anchor.last_checked_at is not null)
   and (select array_agg(coalesce(t.from_status, '∅') || '→' || t.to_status || ':'
                         || coalesce(actor."email", 'sweep') order by t.at)
               = array['∅→proposed:sweep', 'proposed→confirmed:ken@acme-robotics.dev',
                       'confirmed→stale:sweep', 'stale→expired:ken@acme-robotics.dev']
          from ouroboros.fact_transitions t
          left join ouroboros."user" actor on actor."id" = t.actor_id
         where t.fact_id = '5eed0044-0000-4000-8000-000000000005'),
  'the expired fact tells its whole story: zephyr-4.0 anchor, the sweep''s stale, Ken''s expiry for the Zephyr 4.1 migration, and no re-learn yet');

select pg_temp.must_hold(
  (select count(*) = 3 from ouroboros.fact_transitions t
     join ouroboros."user" actor on actor."id" = t.actor_id
    where t.to_status = 'confirmed' and t.fact_id::text like '5eed0044-%'),
  'each confirmation is an audit row naming the person — the record the card''s confirmed-by line stands on');

-- --- the playbooks card: run 9×, 14×, 3× --------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(playbook.name || ':' || launches.n order by playbook.id)
          = array['Flaky test hunt:9', 'CVE bump:14', 'New driver bring-up:3']
     from ouroboros.playbooks playbook
     join ouroboros.organization org on org."id" = playbook.organization_id
     cross join lateral (select count(*) as n from ouroboros.runs run
                          where run.playbook_id = playbook.id) as launches
    where org."slug" = 'acme-robotics'),
  '3 recipes, run 9×, 14× and 3× — counted from the runs they launched');

-- Every launch ran the workflow its playbook pins, and the pin is a published version.
select pg_temp.must_hold(
  (select count(*) = 26
          and bool_and(run.workflow_tag = wf.slug)
          and bool_and(exists (select 1 from ouroboros.workflow_versions v
                                where v.workflow_id = playbook.workflow_id
                                  and v.version = playbook.workflow_version))
     from ouroboros.runs run
     join ouroboros.playbooks playbook on playbook.id = run.playbook_id
     join ouroboros.workflows wf on wf.id = playbook.workflow_id)
   and (select playbook.workflow_version = run.workflow_version_pin
          from ouroboros.runs run
          join ouroboros.playbooks playbook on playbook.id = run.playbook_id
         where run.id = '5eed0009-0000-4000-8000-000000000482'),
  'each launch runs its playbook''s pinned workflow, and #482 runs under Flaky test hunt''s v14 pin');

-- A playbook is learned from a **finished** run's pin (#422): exactly one terminal run carries
-- one — `#471`, merged, under the same v14 its playbook pins — so *+ New playbook from a past
-- run…* has a run it can capture, and every other finished run still says it has none.
select pg_temp.must_hold(
  (select count(*) = 1
          and bool_and(run.issue_number = 471)
          and bool_and(run.status = 'merged')
          and bool_and(run.workflow_tag = 'standard-fix')
          and bool_and(run.workflow_version_pin = playbook.workflow_version)
          and bool_and(playbook.name = 'Flaky test hunt')
     from ouroboros.runs run
     join ouroboros.organization org on org."id" = run.organization_id
     left join ouroboros.playbooks playbook on playbook.id = run.playbook_id
    where org."slug" = 'acme-robotics'
      and run.finished_at is not null
      and run.workflow_version_pin is not null),
  'one finished run carries a workflow pin — #471, on Flaky test hunt''s standard-fix v14');

-- The five older CVE-bump launches sit outside every window another page counts over.
select pg_temp.must_hold(
  (select count(*) = 5
          and bool_and(run.status = 'merged' and run.started_at < now() - interval '30 days')
     from ouroboros.runs run
     join ouroboros.playbooks playbook on playbook.id = run.playbook_id
    where run.issue_number between 290 and 294
      and playbook.name = 'CVE bump'),
  'the knowledge seed''s five older launches are merged CVE bumps, all older than thirty days');

-- --- the Repo Profile card's Environment block --------------------------------------------------
select pg_temp.must_hold(
  (select recipe.version = 3 and recipe.source = 'edited'
          and array(select entry ->> 'command'
                      from jsonb_array_elements(recipe.commands) with ordinality as e (entry, n)
                     order by n)
              = array['west init -m git@github.com:acme-robotics/helios-firmware',
                      'west update --narrow -o=--depth=1',
                      'zephyr-sdk-install 0.17.2 --toolchains arm-zephyr-eabi',
                      'ccache --set-config=max_size=8G']
     from ouroboros.env_recipes_current recipe
    where recipe.repo_ref = 'acme-robotics/helios-firmware'),
  'the Environment block is v3''s four commands, in order');

-- --- nothing is stored twice ---------------------------------------------------------------------
-- No knowledge table has a column a count could be written into; the one stored number is the
-- expiry snapshot, asserted equal to its count above.
select pg_temp.must_hold(
  (select count(*) = 0
     from information_schema.columns c
    where c.table_schema = 'ouroboros'
      and c.table_name in ('skills', 'skill_versions', 'facts', 'playbooks', 'env_recipes')
      and c.column_name ~ '(count|uses|used|percent|share|launches)'
      and c.column_name <> 'previous_use_count'),
  'no knowledge table stores a usage figure — only the expiry snapshot');

-- ===========================================================================
-- R__dev_seed_onboarding.sql — mockup 13's mid-wizard moment (#383, BA.4)
-- ===========================================================================
--
-- The fifteenth seed's rows, all in a workspace of its own, `acme-onboarding`. What is asserted
-- here is the thing that seed exists to prove: **the rail, the lock and the pick are derived**.
-- No step status, no `locked` flag and no figure is stored, so each is recomputed below from the
-- subsystem rows — by the derivation contract V070's header states — and required to come out as
-- the mockup draws it. tests/seed.test.sh pins the other half: that the seed's text writes no
-- such thing.

-- --- the workspace: a fourth, and Ken's --------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.organization
    where "id" = '5eed0049-0000-4000-8000-000000000001'
      and "slug" = 'acme-onboarding'
      and "name" = 'Acme Onboarding'
      and "metadata" is null),
  'acme-onboarding is seeded, exactly once, and is not a personal workspace');

select pg_temp.must_hold(
  (select count(*) = 5 from ouroboros.organization where "id" like '5eed%'),
  'five seeded organizations in all: mockup 01 Step 2''s three, the onboarding workspace and the live-slice workspace (#1314)');

select pg_temp.must_hold(
  (select count(*) = 1 and bool_and(person."email" = 'ken@acme-robotics.dev' and m."role" = 'owner')
     from ouroboros.member m
     join ouroboros."user" person on person."id" = m."userId"
    where m."organizationId" = '5eed0049-0000-4000-8000-000000000001'),
  'Ken owns the onboarding workspace, and is its only member');

-- --- the wizard owns four facts, and a step is none of them (decision O1) ------------------------
select pg_temp.must_hold(
  (select count(*) = 1
          and bool_and(state.id = '5eed0052-0000-4000-8000-000000000001'
                       and state.repo_ref = 'acme-robotics/helios-firmware'
                       and state.selected_template = 'quick-fixes'
                       and state.picked_ticket_id = '5eed0050-0000-4000-8000-000000000488'
                       and not state.dismissed
                       and state.completed_at is null
                       and state.bypassed_at is null)
     from ouroboros.onboarding_state state
    where state.organization_id = '5eed0049-0000-4000-8000-000000000001'),
  'one wizard: helios-firmware, quick-fixes selected, #488 picked — not dismissed, completed or bypassed');

-- --- the rail derives to ✓ ✓ ● ○ ----------------------------------------------------------------
--
-- V070's contract, a step at a time, over the rows the seed wrote. `done` is each subsystem's
-- own answer; a step that is not done is `active` when it is the first such and nothing after
-- it is done (and the wizard was never completed), otherwise `todo` — onboarding.derivation.ts's
-- rule, restated so that this file fails if the seed stops adding up to the mockup.
select pg_temp.must_hold(
  (with wizard as (
     select state.*, split_part(state.repo_ref, '/', 1) as owner,
            split_part(state.repo_ref, '/', 2) as name
       from ouroboros.onboarding_state state
      where state.id = '5eed0052-0000-4000-8000-000000000001'
   ), facts as (
     select
       -- 1: an active GitHub source naming the account and listing the repository.
       exists (select 1 from ouroboros.ticket_sources_public source
                where source.organization_id = wizard.organization_id
                  and source.kind = 'github' and source.status = 'active'
                  and source.config ->> 'login' = wizard.owner
                  and source.config -> 'repos' ? wizard.name) as connected,
       -- 2: the repository, enabled, under an enabled account.
       exists (select 1 from ouroboros.github_repos repo
                 join ouroboros.github_orgs gh on gh.id = repo.org_id
                where gh.organization_id = wizard.organization_id
                  and gh.login = wizard.owner and repo.name = wizard.name
                  and repo.enabled and gh.enabled) as picked,
       -- 3: a workflow of the workspace instantiated from the selected template.
       exists (select 1 from ouroboros.workflows wf
                where wf.organization_id = wizard.organization_id
                  and wf.template_slug = wizard.selected_template) as instantiated,
       -- 4: a queue item or a run for the picked ticket's issue, in that repository.
       exists (select 1
                 from ouroboros.tickets ticket
                 join ouroboros.ticket_sources source on source.id = ticket.source_id
                 join ouroboros.github_orgs gh
                   on gh.organization_id = wizard.organization_id and gh.login = wizard.owner
                 join ouroboros.github_repos repo on repo.org_id = gh.id and repo.name = wizard.name
                where ticket.id = wizard.picked_ticket_id
                  and source.kind = 'github'
                  and ticket.meta -> 'github' ->> 'owner' = wizard.owner
                  and ticket.meta -> 'github' ->> 'repo' = wizard.name
                  and (exists (select 1 from ouroboros.queue_items item
                                where item.organization_id = wizard.organization_id
                                  and item.github_repo_id = repo.id
                                  and item.issue_number = ticket.external_id::integer)
                       or exists (select 1 from ouroboros.runs run
                                   where run.organization_id = wizard.organization_id
                                     and run.github_repo_id = repo.id
                                     and run.issue_number = ticket.external_id::integer))) as launched,
       wizard.completed_at is not null as completed
       from wizard
   )
   select array[
            case when connected then 'done'
                 when not (picked or instantiated or launched or completed) then 'active'
                 else 'todo' end,
            case when picked then 'done'
                 when connected and not (instantiated or launched or completed) then 'active'
                 else 'todo' end,
            case when instantiated then 'done'
                 when connected and picked and not (launched or completed) then 'active'
                 else 'todo' end,
            case when launched then 'done'
                 when connected and picked and instantiated and not completed then 'active'
                 else 'todo' end]
          = array['done', 'done', 'active', 'todo']
     from facts),
  'the rail derives to done, done, active, todo from the seeded subsystem rows — no step is stored');

-- The two result lines the done steps print, each a fact of its subsystem: no GitHub App is
-- installed, so step 1 says `token`; a scan exists, so step 2 says `auto-detected below`.
select pg_temp.must_hold(
  (select count(*) = 1 and bool_and(gh.installed_at is null)
     from ouroboros.github_orgs gh
    where gh.organization_id = '5eed0049-0000-4000-8000-000000000001' and gh.login = 'acme-robotics'),
  'the account is connected by token: no installation is claimed that never happened');

-- Step 3 is *active* rather than *done* because nothing was instantiated — from quick-fixes or
-- from anything else: this workspace has no workflow at all.
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.workflows
    where organization_id = '5eed0049-0000-4000-8000-000000000001'),
  'no workflow exists in the onboarding workspace, so step 3 cannot read as done');

-- --- the lock is counted: 3 of 10 ---------------------------------------------------------------
select pg_temp.must_hold(
  (select ouroboros.merged_loop_count('5eed0049-0000-4000-8000-000000000001') = 3),
  'three merged loops, counted off the runs read-model');

select pg_temp.must_hold(
  (select count(*) = 3
          and bool_and(run.status = 'merged' and repo.name = 'helios-console'
                       and run.issue_number <> 488 and run.pr_number is not null)
          and array_agg(run.loop_seq order by run.loop_seq) = array[1, 2, 3]
     from ouroboros.runs run
     join ouroboros.github_repos repo on repo.id = run.github_repo_id
    where run.organization_id = '5eed0049-0000-4000-8000-000000000001'),
  'the three loops are merged, in helios-console, and none of them is #488 — helios-firmware has had no loop');

select pg_temp.must_hold(
  (select array_agg(tile.slug || ':' || tile.tier || ':' ||
                    ouroboros.workflow_template_unlocked(
                      tile.unlock_rule,
                      ouroboros.merged_loop_count('5eed0049-0000-4000-8000-000000000001'))::text
                    order by tile.sort_order)
          = array['quick-fixes:starter:true', 'feature-builder:starter:true',
                  'docs-chores:starter:true', 'deep-refactor:advanced:false',
                  'implement:starter:true', 'code-review:starter:true',
                  'fix-code:starter:true']
     from ouroboros.workflow_templates_for('5eed0049-0000-4000-8000-000000000001') tile),
  'the shipped templates, in order: deep-refactor locked — computed, not flagged — and the skill workflow pack (#2118) open');

select pg_temp.must_hold(
  (select ouroboros.merged_loop_count('5eed0049-0000-4000-8000-000000000001')
            || ' of ' || ouroboros.workflow_template_unlock_threshold(tile.unlock_rule)
          = '3 of 10'
     from ouroboros.workflow_templates_for('5eed0049-0000-4000-8000-000000000001') tile
    where tile.slug = 'deep-refactor'),
  'the locked tile can print "3 of 10 merged loops" from the count and the shipped rule');

select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.workflow_templates
    where organization_id = '5eed0049-0000-4000-8000-000000000001'),
  'the seed overrides no template: the tiles are V068''s shipped rows');

-- Why this is a workspace of its own, as two facts about the one it could not be. If either
-- stops holding, R__dev_seed_onboarding.sql's header is out of date and worth re-reading.
select pg_temp.must_hold(
  (select ouroboros.merged_loop_count('5eed0001-0000-4000-8000-000000000001') >= 10
          and exists (select 1 from ouroboros.queue_items item
                       where item.organization_id = '5eed0001-0000-4000-8000-000000000001'
                         and item.github_repo_id = '5eed0006-0000-4000-8000-000000000001'
                         and item.issue_number = 488)),
  'acme-robotics could not hold this moment: there deep-refactor is unlocked and #488 is already queued');

-- --- the scan: 38 seconds, six rows, each with its evidence -----------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1
          and bool_and(scan.id = '5eed0053-0000-4000-8000-000000000001'
                       and scan.scan_seq = 1
                       and scan.duration_ms = 38000
                       and scan.probe_budget_used = 9
                       and scan.scanned_at < now()
                       and scan.pack_versions
                           = '{"language": "1.0.0", "build": "1.0.0", "devcontainer": "1.0.0",
                               "tests": "1.0.0", "protected_paths": "1.0.0",
                               "conventions": "1.1.0"}'::jsonb)
     from ouroboros.repo_detection_scans scan
    where scan.organization_id = '5eed0049-0000-4000-8000-000000000001'
      and scan.repo_ref = 'acme-robotics/helios-firmware'),
  'one scan of helios-firmware: scan_seq 1, 38 000 ms — the card''s "scanned in 38s" — nine probes, six packs');

select pg_temp.must_hold(
  (select array_agg(row.row_key || '|' || row.verdict || '|' || row.label || '|' || row.value
                    order by row.id)
          = array[
              'language|ok|detected|C 92% · Zephyr RTOS 4.1',
              'build|ok|detected|west + twister (found west.yml)',
              'devcontainer|ok|detected|found .devcontainer.json → image ghcr.io/zephyrproject-rtos/ci:v0.27.4',
              'tests|ok|detected|5 suites, 63 tests (detected)',
              'protected_paths|ok|detected|boot/, keys/ suggested',
              'conventions|warn|detected|No CONTRIBUTING.md — a coming knowledge release will learn your conventions from merged PRs.']
          and bool_and(row.duration_ms = 38000 and row.scan_seq = 1)
     from ouroboros.repo_detections_latest row
    where row.organization_id = '5eed0049-0000-4000-8000-000000000001'
      and row.repo_ref = 'acme-robotics/helios-firmware'),
  'the card reads its six rows in order, all detected, conventions the one warn — BB.1''s lines for this repository');

-- Nothing is `measured`, and no row claims a boot time: detection saw a devcontainer file, and
-- nothing has timed one (decision O2).
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.repo_detections row
    where row.organization_id = '5eed0049-0000-4000-8000-000000000001'
      and (row.label <> 'detected' or row.value ~* '(env ready|snapshotted)')),
  'no row is labelled measured and none claims an environment boot time');

-- The evidence behind each conclusion — the probe that hit, the probe that missed, the counts.
select pg_temp.must_hold(
  (select bool_and(case row.row_key
                     when 'language' then row.evidence -> 'top' = '{"language": "C", "percent": 92}'::jsonb
                                          and row.evidence -> 'framework' ->> 'from' = 'west.yml'
                     when 'build' then row.evidence ->> 'hit' = 'west.yml'
                     when 'devcontainer' then row.evidence ->> 'hit' = '.devcontainer.json'
                                              and (row.evidence ->> 'parsed')::boolean
                     when 'tests' then (row.evidence ->> 'suites')::integer = 5
                                       and (row.evidence ->> 'tests')::integer = 63
                                       and (row.evidence ->> 'filesRead')::integer = 5
                     when 'protected_paths' then jsonb_array_length(row.evidence -> 'suggested') = 2
                     when 'conventions' then row.evidence -> 'contributing' = 'null'::jsonb
                   end)
     from ouroboros.repo_detections_latest row
    where row.organization_id = '5eed0049-0000-4000-8000-000000000001'),
  'each row carries its proof: the west.yml hit, the parsed devcontainer, the CONTRIBUTING.md miss, the test counts, C at 92%');

-- Every row names the pack that concluded it, at the version the scan row says it ran.
select pg_temp.must_hold(
  (select count(*) = 6
          and bool_and(row.evidence ->> 'pack' = row.row_key
                       and row.evidence ->> 'packVersion' = row.pack_versions ->> row.row_key
                       and jsonb_typeof(row.evidence -> 'probes') = 'array'
                       and row.evidence ->> 'confidence' in ('high', 'medium', 'low'))
     from ouroboros.repo_detections_latest row
    where row.organization_id = '5eed0049-0000-4000-8000-000000000001'),
  'each row''s evidence names its pack, that pack''s version as the scan recorded it, its probes and a confidence');

-- --- the protected paths the scan suggested -------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(policy.path_glob order by policy.id) = array['boot/**', 'keys/**']
          and bool_and(policy.source = 'suggested')
     from ouroboros.protected_path_policies policy
    where policy.organization_id = '5eed0049-0000-4000-8000-000000000001'
      and policy.repo_ref = 'acme-robotics/helios-firmware'),
  'boot/** and keys/** are protected, both still suggested — nobody has edited either');

-- The policy rows and the card row agree: the globs enforced are the globs the scan's own
-- evidence says it suggested.
select pg_temp.must_hold(
  (select array(select suggestion ->> 'glob'
                  from jsonb_array_elements(row.evidence -> 'suggested') with ordinality as s (suggestion, n)
                 order by n)
          = array(select policy.path_glob
                    from ouroboros.protected_path_policies policy
                   where policy.organization_id = row.organization_id
                     and policy.repo_ref = row.repo_ref
                   order by policy.path_glob)
     from ouroboros.repo_detections_latest row
    where row.organization_id = '5eed0049-0000-4000-8000-000000000001'
      and row.row_key = 'protected_paths'),
  'the protected-path policies are exactly the globs the scan''s protected_paths row suggested');

-- --- dry-run is on here, and in the live-slice workspace (#1314) -----------------------------------------
select pg_temp.must_hold(
  (select policy.dry_run and policy.is_explicit and policy.updated_by is null
     from ouroboros.org_policies_effective policy
    where policy.organization_id = '5eed0049-0000-4000-8000-000000000001'),
  'dry-run is on in the onboarding workspace — the onboarding default, with nobody''s name on it');

-- acme-robotics holds a policy handle since #484 seeded its published versions, but a handle a
-- publish created answers nothing about dry-run (V092: `dry_run` null), so it still reads off.
select pg_temp.must_hold(
  (select count(*) = 2 from ouroboros.org_policies
    where organization_id like '5eed%' and dry_run is not null)
  and (select not policy.dry_run and not policy.is_explicit
         from ouroboros.org_policies_effective policy
        where policy.organization_id = '5eed0001-0000-4000-8000-000000000001'),
  'acme-robotics has never answered dry-run and reads it off, so the merges its PR seed arms are not refused');

-- --- #488 is the intake seed's #488 ------------------------------------------------------------------
--
-- Both workspaces mirror the same GitHub repository, and this seed copies the intake seed's rows
-- by query. So the two mirrors must agree column for column, and so must the estimate in force
-- on each issue — that is what *coherent with the intake seeds* means, checked rather than hoped.
select pg_temp.must_hold(
  (select count(*) = 9
     from ouroboros.github_issues mirrored
     join ouroboros.github_issues source
       on source.id = ('5eed0018-0000-4000-8000-' || lpad(mirrored.number::text, 12, '0'))::uuid
    where mirrored.id::text like '5eed004e-%'
      and mirrored.organization_id = '5eed0049-0000-4000-8000-000000000001'
      and mirrored.github_repo_id = '5eed004c-0000-4000-8000-000000000001'
      and (mirrored.number, mirrored.title, mirrored.state, mirrored.labels, mirrored.author_login,
           mirrored.gh_created_at, mirrored.gh_updated_at, mirrored.gh_url, mirrored.sizing_status)
          = (source.number, source.title, source.state, source.labels, source.author_login,
             source.gh_created_at, source.gh_updated_at, source.gh_url, source.sizing_status)
      and mirrored.body is not distinct from source.body),
  'the nine helios-firmware issues are mirrored here field for field — the same issues on github.com');

select pg_temp.must_hold(
  (select count(*) = 8
     from ouroboros.issue_estimates copied
     join ouroboros.github_issues mirrored on mirrored.id = copied.github_issue_id
     join lateral (select est.*
                     from ouroboros.issue_estimates est
                    where est.github_issue_id
                          = ('5eed0018-0000-4000-8000-' || lpad(mirrored.number::text, 12, '0'))::uuid
                    order by est.version desc
                    limit 1) source on true
    where copied.id::text like '5eed004f-%'
      and (copied.version, copied.effort, copied.confidence, copied.suggested_workflow,
           copied.routed_model, copied.breakdown, copied.risk, copied.risk_note, copied.trace,
           copied.created_at)
          = (source.version, source.effort, source.confidence, source.suggested_workflow,
             source.routed_model, source.breakdown, source.risk, source.risk_note, source.trace,
             source.created_at)),
  'each of the eight sized issues carries the intake seed''s estimate in force, unchanged');

select pg_temp.must_hold(
  (select count(*) = 8 from ouroboros.issue_estimates est
     join ouroboros.github_issues mirrored on mirrored.id = est.github_issue_id
    where mirrored.organization_id = '5eed0049-0000-4000-8000-000000000001'),
  'one estimate per sized issue — the superseded #487 v1 is not copied, and #483 has none');

-- The pick itself, as the card prints it: XS, docs-loop, no file touched, a 3–6 minute cycle.
select pg_temp.must_hold(
  (select count(*) = 1
     from ouroboros.github_issues issue
     join ouroboros.issue_estimates est on est.github_issue_id = issue.id
    where issue.id = '5eed004e-0000-4000-8000-000000000488'
      and issue.title = 'Typo sweep in operator manual + pairing guide'
      and issue.sizing_status = 'sized'
      and est.effort = 'xs'
      and est.suggested_workflow = 'docs-loop'
      and est.breakdown -> 'files' = '[]'::jsonb
      and (est.breakdown ->> 'cycle_min')::integer = 3
      and (est.breakdown ->> 'cycle_max')::integer = 6),
  '#488 is the typo sweep: XS, docs-loop, no code path touched, a 3–6 minute cycle');

-- It is the only candidate of its kind, which is what makes "We picked a safe one" a pick: the
-- one sized issue at XS on docs-loop with an empty file list, among eight.
select pg_temp.must_hold(
  (select array_agg(issue.number) = array[488]
     from ouroboros.github_issues issue
     join ouroboros.issue_estimates est on est.github_issue_id = issue.id
    where issue.organization_id = '5eed0049-0000-4000-8000-000000000001'
      and est.effort = 'xs' and est.suggested_workflow = 'docs-loop'
      and est.breakdown -> 'files' = '[]'::jsonb),
  '#488 is the one XS docs-loop issue touching no file, among the eight sized candidates');

-- The canonical ticket the wizard references, built from the mirrored row.
select pg_temp.must_hold(
  (select count(*) = 1
          and bool_and(ticket.id = '5eed0050-0000-4000-8000-000000000488'
                       and ticket.source_id = '5eed004d-0000-4000-8000-000000000001'
                       and source.kind = 'github'
                       and ticket.external_id = '488'
                       and ticket.external_key = '#488'
                       and ticket.external_url = issue.gh_url
                       and ticket.title = issue.title
                       and ticket.body is not distinct from issue.body
                       and ticket.state = 'open'
                       and ticket.labels = issue.labels
                       and ticket.sizing_status = 'sized'
                       and ticket.meta = '{"github": {"owner": "acme-robotics", "repo": "helios-firmware"}}'::jsonb)
     from ouroboros.tickets ticket
     join ouroboros.ticket_sources source on source.id = ticket.source_id
     join ouroboros.github_issues issue on issue.id = '5eed004e-0000-4000-8000-000000000488'
    where ticket.organization_id = '5eed0049-0000-4000-8000-000000000001'),
  'the workspace''s one canonical ticket is #488, in the GitHub mapper''s shape, matching its mirror');

-- Nothing of this backlog has reached the loop — the difference between the two workspaces.
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.queue_items
    where organization_id = '5eed0049-0000-4000-8000-000000000001')
  and (select count(*) = 0 from ouroboros.runs
        where organization_id = '5eed0049-0000-4000-8000-000000000001'
          and github_repo_id = '5eed004c-0000-4000-8000-000000000001'),
  'nothing is queued in the onboarding workspace, and helios-firmware has no run: step 4 is still to do');

-- --- the source the rail's first step reads ------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1
          and bool_and(source.id = '5eed004d-0000-4000-8000-000000000001'
                       and source.kind = 'github'
                       and source.display_name = 'GitHub · acme-robotics'
                       and source.status = 'active'
                       and source.status_reason is null
                       and source.config = '{"login": "acme-robotics", "repos": ["helios-firmware", "helios-console"]}'::jsonb
                       and source.credentials_encrypted ~ '^ouro\.v1\.1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'
                       and source.sync_cursor is null and source.synced_at is null)
     from ouroboros.ticket_sources source
    where source.organization_id = '5eed0049-0000-4000-8000-000000000001'),
  'one active GitHub source: the account, both repositories, a sealed envelope, and no sync it never ran');

select pg_temp.must_hold(
  (select array_agg(repo.name order by repo.id) = array['helios-firmware', 'helios-console']
          and bool_and(repo.enabled and gh.enabled and gh.login = 'acme-robotics')
     from ouroboros.github_repos repo
     join ouroboros.github_orgs gh on gh.id = repo.org_id
    where gh.organization_id = '5eed0049-0000-4000-8000-000000000001'),
  'the workspace enables two repositories of the acme-robotics account: the one being onboarded and the one the loops ran in');

-- --- the id convention, and the idempotency test ------------------------------------------------------
-- Every row this seed writes carries one of its own prefixes, `5eed0049…`–`5eed0055…`, and the
-- counts are exact — so a second application that wrote anything fails here.
select pg_temp.must_hold(
  (select array[
     (select count(*) from ouroboros.organization            where "id" like '5eed0049-%'),
     (select count(*) from ouroboros.member                  where "id" like '5eed004a-%'),
     (select count(*) from ouroboros.github_orgs             where id::text like '5eed004b-%'),
     (select count(*) from ouroboros.github_repos            where id::text like '5eed004c-%'),
     (select count(*) from ouroboros.ticket_sources          where id::text like '5eed004d-%'),
     (select count(*) from ouroboros.github_issues           where id::text like '5eed004e-%'),
     (select count(*) from ouroboros.issue_estimates         where id::text like '5eed004f-%'),
     (select count(*) from ouroboros.tickets                 where id::text like '5eed0050-%'),
     (select count(*) from ouroboros.runs                    where id::text like '5eed0051-%'),
     (select count(*) from ouroboros.onboarding_state        where id::text like '5eed0052-%'),
     (select count(*) from ouroboros.repo_detection_scans    where id::text like '5eed0053-%'),
     (select count(*) from ouroboros.repo_detections         where id::text like '5eed0054-%'),
     (select count(*) from ouroboros.protected_path_policies where id::text like '5eed0055-%')]
   = array[1, 1, 1, 2, 1, 9, 8, 1, 3, 1, 1, 6, 2]::bigint[]),
  'the onboarding seed wrote its thirty-seven fixed-id rows — and, applied twice, no thirty-eighth');

-- And nothing of the wizard's exists outside that workspace: the other three have no state, no
-- scan and no protected path, so no other mockup's page gains a row from this seed.
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.onboarding_state
    where organization_id <> '5eed0049-0000-4000-8000-000000000001' and organization_id like '5eed%')
  and (select count(*) = 0 from ouroboros.repo_detection_scans
        where organization_id <> '5eed0049-0000-4000-8000-000000000001' and organization_id like '5eed%')
  and (select count(*) = 0 from ouroboros.protected_path_policies
        where organization_id <> '5eed0049-0000-4000-8000-000000000001' and organization_id like '5eed%'),
  'the wizard''s rows live in the onboarding workspace and in no other seeded one');

-- ===========================================================================
-- R__dev_seed_live_slice.sql — the thin vertical slice's workspace (#1314, DI.5)
-- ===========================================================================
--
-- A fifth workspace, `acme-live-slice`, holding exactly what DI.6's acceptance leg needs and
-- nothing it does not: one published `live-slice` workflow, routing for its two model stages to a
-- keyless Anthropic-format connection at the e2e stack's provider fixture, the fixture repository
-- `helios-greeter` and its one issue, the slice as a tile of the workspace's own, and dry-run on.
-- The seed file's header records the four decisions this block holds it to.

-- --- the workspace: a fifth, and Ken's ---------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.organization
    where "id" = '5eed009e-0000-4000-8000-000000000001'
      and "slug" = 'acme-live-slice'
      and "name" = 'Acme Live Slice'
      and "metadata" is null),
  'acme-live-slice is seeded, exactly once, and is not a personal workspace');

select pg_temp.must_hold(
  (select count(*) = 1 and bool_and(person."email" = 'ken@acme-robotics.dev' and m."role" = 'owner')
     from ouroboros.member m
     join ouroboros."user" person on person."id" = m."userId"
    where m."organizationId" = '5eed009e-0000-4000-8000-000000000001'),
  'Ken is its one member, as owner — the person a live run is started by');

-- --- the repository and the issue ----------------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1
     from ouroboros.github_orgs gh
     join ouroboros.github_repos repo on repo.org_id = gh.id
    where gh.organization_id = '5eed009e-0000-4000-8000-000000000001'
      and gh.login = 'acme-robotics' and gh.enabled and gh.installed_at is null
      and repo.id = '5eed00a1-0000-4000-8000-000000000001'
      and repo.name = 'helios-greeter' and repo.enabled and repo.default_branch = 'main'),
  'the account acme-robotics connects one enabled repository, helios-greeter, on main — the git fixture''s third');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.ticket_sources
    where organization_id = '5eed009e-0000-4000-8000-000000000001'
      and kind = 'github' and status = 'active'
      and config = '{"login": "acme-robotics", "repos": ["helios-greeter"]}'::jsonb
      and credentials_encrypted ~ '^ouro\.v1\.'),
  'one active GitHub source lists the repository, with a sealed placeholder credential');

select pg_temp.must_hold(
  (select count(*) = 1
     from ouroboros.github_issues issue
     join ouroboros.issue_estimates est on est.github_issue_id = issue.id
    where issue.id = '5eed00a3-0000-4000-8000-000000000001'
      and issue.github_repo_id = '5eed00a1-0000-4000-8000-000000000001'
      and issue.number = 1 and issue.state = 'open' and issue.sizing_status = 'sized'
      and issue.title = 'greet: the exclamation mark is missing'
      and issue.labels = '["live-slice"]'::jsonb
      and est.version = 1 and est.effort = 'xs' and est.suggested_workflow = 'live-slice'
      and est.breakdown -> 'files' = '["bin/greet"]'::jsonb),
  'issue #1 is the greeter''s one bug, sized XS with one file and the slice as its suggested workflow');

select pg_temp.must_hold(
  (select count(*) = 1
     from ouroboros.tickets t
     join ouroboros.github_issues issue on issue.title = t.title
    where t.id = '5eed00a5-0000-4000-8000-000000000001'
      and t.organization_id = '5eed009e-0000-4000-8000-000000000001'
      and issue.id = '5eed00a3-0000-4000-8000-000000000001'
      and t.external_key = '#1' and t.sizing_status = issue.sizing_status
      and t.meta = '{"github": {"owner": "acme-robotics", "repo": "helios-greeter"}}'::jsonb),
  'the canonical ticket mirrors the issue and names its repository, so the queue can pin it');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.tickets
    where organization_id = '5eed009e-0000-4000-8000-000000000001')
  and (select count(*) = 0 from ouroboros.queue_items
        where organization_id = '5eed009e-0000-4000-8000-000000000001')
  and (select count(*) = 0 from ouroboros.runs
        where organization_id = '5eed009e-0000-4000-8000-000000000001'),
  'one ticket, nothing queued and no run — the leg queues it, the seed does not');

-- --- the provider: the fixture, by address, without a key ---------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.provider_connections
    where id = '5eed00a6-0000-4000-8000-000000000001'
      and organization_id = '5eed009e-0000-4000-8000-000000000001'
      and kind = 'anthropic' and display_name = 'Anthropic · recorded fixture'
      and base_url = 'http://provider-fixture:8080'
      and credentials_encrypted is null
      and status = 'unknown' and last_checked_at is null and health = '{}'::jsonb
      and enabled and monthly_cap_cents is null),
  'the fixture connection is Anthropic-format, addressed at provider-fixture, keyless, enabled and never checked');

select pg_temp.must_hold(
  (select count(*) = 1 from ouroboros.provider_connections
    where organization_id = '5eed009e-0000-4000-8000-000000000001'),
  'and it is the workspace''s only connection');

-- --- the routing: two aliases, two kinds, two routes of one hop ----------------------------------
select pg_temp.must_hold(
  (select array_agg(a.alias || '→' || a.model_id order by a.id)
          = array['slice-planner→claude-sonnet-4-5', 'slice-coder→claude-sonnet-4-5-20250929']
     from ouroboros.model_aliases a
    where a.organization_id = '5eed009e-0000-4000-8000-000000000001'
      and a.provider_connection_id = '5eed00a6-0000-4000-8000-000000000001'
      and a.enabled),
  'two enabled aliases bind the fixture — one per model stage, told apart by model id');

select pg_temp.must_hold(
  (select array_agg(k.name order by k.sort_order)
          = array['plan', 'implement', 'copilot-workflow', 'estimate', 'docs']
     from ouroboros.task_kinds k
    where k.organization_id = '5eed009e-0000-4000-8000-000000000001'),
  'the workspace''s kinds are the seed''s plan and implement, then V142''s, V144''s and V165''s');

select pg_temp.must_hold(
  (select array_agg(r.tag || ':' || k.name || ':' || a.alias order by r.id)
          = array['plan-primary:plan:slice-planner', 'implement-primary:implement:slice-coder']
     from ouroboros.routes r
     join ouroboros.task_kinds k on k.id = r.task_kind_id
     join ouroboros.route_hops h on h.route_id = r.id and h.position = 1
     join ouroboros.model_aliases a on a.id = h.model_alias_id
    where r.organization_id = '5eed009e-0000-4000-8000-000000000001'
      and r.allow_local_fallback and r.floor_hop_index is null and r.max_cost_cents_per_run is null)
  and (select count(*) = 2 from ouroboros.route_hops
        where organization_id = '5eed009e-0000-4000-8000-000000000001'),
  'each stage''s kind routes to one hop on the fixture, and there is no second hop');

-- --- the workflow: live-slice, published once --------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 1
     from ouroboros.workflows wf
     join ouroboros.workflow_versions v on v.workflow_id = wf.id
    where wf.id = '5eed00ab-0000-4000-8000-000000000001'
      and wf.organization_id = '5eed009e-0000-4000-8000-000000000001'
      and wf.slug = 'live-slice' and wf.status = 'active' and wf.current_version = 1
      and v.id = '5eed00ac-0000-4000-8000-000000000001'
      and v.version = 1 and v.published_at is not null
      and v.change_note = 'First publish of the live slice.')
  and (select count(*) = 1 from ouroboros.workflow_versions
        where workflow_id = '5eed00ab-0000-4000-8000-000000000001'),
  'live-slice is published at v1, that version is in force, and there is no draft');

select pg_temp.must_hold(
  (select v.definition ->> 'dsl_version' = '1.0'
      and (select array_agg(node ->> 'id' order by ordinality)
             from jsonb_array_elements(v.definition -> 'nodes') with ordinality as n (node, ordinality))
          = array['issue-queued', 'plan', 'implement', 'build', 'gate', 'open-pr']
      and (select array_agg(node ->> 'type' order by ordinality)
             from jsonb_array_elements(v.definition -> 'nodes') with ordinality as n (node, ordinality))
          = array['trigger', 'llm', 'llm', 'infra', 'flow', 'term']
     from ouroboros.workflow_versions v
    where v.id = '5eed00ac-0000-4000-8000-000000000001'),
  'the document is plan → implement → build → gate → open a pull request');

-- `plan` has one retry; `implement` has two, so the recorded slice can lose an attempt to a
-- refused write, fail the build once and still pass (#1817).
select pg_temp.must_hold(
  (select bool_and(node -> 'config' -> 'permissions' = '{"push_fixup": false, "touch_ci": false}'::jsonb
                   and node -> 'config' -> 'limits' ->> 'max_retries'
                       = case node ->> 'id' when 'implement' then '2' else '1' end)
     from ouroboros.workflow_versions v,
          jsonb_array_elements(v.definition -> 'nodes') node
    where v.id = '5eed00ac-0000-4000-8000-000000000001'
      and node ->> 'type' = 'llm'),
  'both model stages declare exactly the permissions L5 allows; plan has one retry, implement two');

select pg_temp.must_hold(
  (select count(*) = 1
     from ouroboros.workflow_versions v,
          jsonb_array_elements(v.definition -> 'edges') edge
    where v.id = '5eed00ac-0000-4000-8000-000000000001'
      and edge ->> 'kind' = 'loop' and edge ->> 'from' = 'gate' and edge ->> 'to' = 'implement'),
  'a failed build loops back to implement');

-- --- the four variants: live-slice's document with another shipped template's ending (#2065, #2118) ---
select pg_temp.must_hold(
  (select array_agg(wf.slug || ':' || (node -> 'config' ->> 'action') || ':' || (node ->> 'title')
                    order by wf.slug)
          = array['live-slice-deep-refactor:needs_review:Open PRs for review',
                  'live-slice-docs-chores:open_pr_automerge:Open draft PR',
                  'live-slice-feature-builder:needs_review:Ask you',
                  'live-slice-implement:open_pr_automerge:Open draft PR']
     from ouroboros.workflows wf
     join ouroboros.workflow_versions v on v.workflow_id = wf.id and v.version = 1
    cross join lateral jsonb_array_elements(v.definition -> 'nodes') node
    where wf.organization_id = '5eed009e-0000-4000-8000-000000000001'
      and wf.slug like 'live-slice-%' and wf.status = 'active' and wf.current_version = 1
      and node ->> 'id' = 'open-pr'),
  'each variant is published at v1 and ends the way its shipped template does');

select pg_temp.must_hold(
  (select bool_and((v.definition - 'nodes') = (base.definition - 'nodes')
                   and (select array_agg(n ->> 'id' order by o)
                          from jsonb_array_elements(v.definition -> 'nodes') with ordinality as x (n, o))
                       = array['issue-queued', 'plan', 'implement', 'build', 'gate', 'open-pr'])
     from ouroboros.workflows wf
     join ouroboros.workflow_versions v on v.workflow_id = wf.id
     cross join ouroboros.workflow_versions base
    where wf.organization_id = '5eed009e-0000-4000-8000-000000000001'
      and wf.slug like 'live-slice-%'
      and base.id = '5eed00ac-0000-4000-8000-000000000001'),
  'the variants share live-slice''s trigger, edges and stages — only the ending differs');

-- --- the tile: the workspace's own, after the four shipped ones -------------------------------
select pg_temp.must_hold(
  (select array_agg(tile.slug || ':' || tile.tier || ':' || (tile.organization_id is null)::text
                    order by tile.sort_order, tile.slug)
          = array['quick-fixes:starter:true', 'feature-builder:starter:true',
                  'docs-chores:starter:true', 'deep-refactor:advanced:true',
                  'implement:starter:true', 'live-slice:starter:false',
                  'code-review:starter:true', 'fix-code:starter:true']
     from ouroboros.workflow_templates_for('5eed009e-0000-4000-8000-000000000001') tile),
  'the workspace is offered the shipped templates and live-slice as its own — the wizard shows the issue-subject ones as tiles (#2118)');

select pg_temp.must_hold(
  (select count(*) = 1
     from ouroboros.workflow_templates t
     join ouroboros.workflow_versions v on v.id = '5eed00ac-0000-4000-8000-000000000001'
    where t.id = '5eed00ad-0000-4000-8000-000000000001'
      and t.organization_id = '5eed009e-0000-4000-8000-000000000001'
      and t.slug = 'live-slice' and t.version = 1 and t.name = 'Live slice'
      and t.stage_dots = '["plan", "implement", "build", "gate", "PR"]'::jsonb
      and t.effort_range = array['xs', 's']
      and t.caption = 'the first live loop, end to end'
      and t.definition = v.definition),
  'the tile is the published document, read back, so what the wizard offers is what the workspace runs');

select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.workflow_templates
    where organization_id is not null
      and organization_id <> '5eed009e-0000-4000-8000-000000000001'),
  'no other seeded workspace carries a tile of its own');

-- --- dry-run is on ------------------------------------------------------------------------------
select pg_temp.must_hold(
  (select policy.dry_run and policy.is_explicit and policy.updated_by is null
     from ouroboros.org_policies_effective policy
    where policy.organization_id = '5eed009e-0000-4000-8000-000000000001'),
  'dry-run is on in the live-slice workspace — the policy a live run is admitted under, with nobody''s name on it');

-- --- and, applied twice, nothing more ----------------------------------------------------------
select pg_temp.must_hold(
  (select array[
     (select count(*) from ouroboros.organization where "id" like '5eed009e-%'),
     (select count(*) from ouroboros.member where "id" like '5eed009f-%'),
     (select count(*) from ouroboros.github_orgs where id::text like '5eed00a0-%'),
     (select count(*) from ouroboros.github_repos where id::text like '5eed00a1-%'),
     (select count(*) from ouroboros.ticket_sources where id::text like '5eed00a2-%'),
     (select count(*) from ouroboros.github_issues where id::text like '5eed00a3-%'),
     (select count(*) from ouroboros.issue_estimates where id::text like '5eed00a4-%'),
     (select count(*) from ouroboros.tickets where id::text like '5eed00a5-%'),
     (select count(*) from ouroboros.provider_connections where id::text like '5eed00a6-%'),
     (select count(*) from ouroboros.model_aliases where id::text like '5eed00a7-%'),
     (select count(*) from ouroboros.task_kinds where id::text like '5eed00a8-%'),
     (select count(*) from ouroboros.routes where id::text like '5eed00a9-%'),
     (select count(*) from ouroboros.route_hops where id::text like '5eed00aa-%'),
     (select count(*) from ouroboros.workflows where id::text like '5eed00ab-%'),
     (select count(*) from ouroboros.workflow_versions where id::text like '5eed00ac-%'),
     (select count(*) from ouroboros.workflow_templates where id::text like '5eed00ad-%')]
   = array[1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 5, 5, 1]::bigint[]),
  'the live-slice seed wrote its twenty-eight fixed-id rows — and, applied twice, no twenty-ninth');

-- ===========================================================================
-- R__dev_seed_workspace_interventions.sql — mockup 15's "where loops still need humans" (#434)
-- ===========================================================================

-- The card, from the rows: 21 in the 30-day window, 8 / 5 / 4 / 2 / 2 — mockup 15's 20 and
-- 8 / 5 / 4 / 2 / 1, plus the inbox seed's (#460) protected-path stop on #1844, cause `other`.
select pg_temp.must_hold(
  (select array_agg(cause || '=' || n order by n desc, cause)
            = '{infra_rig=8,ambiguous_ticket=5,policy_gate=4,model_disagreement=2,other=2}'
     from (select e.cause, count(*) as n
             from ouroboros.intervention_events e
             join ouroboros.organization org on org."id" = e.organization_id
            where org."slug" = 'acme-robotics'
              and e.detected_at > now() - interval '30 days'
            group by e.cause) counted),
  'the seeded 30-day window lands 8 / 5 / 4 / 2 / 2 across the five causes');

-- "Fix the top row and interventions drop ~38%" is arithmetic over those rows.
select pg_temp.must_hold(
  (select round(100.0 * count(*) filter (where cause = 'infra_rig') / count(*)) = 38
     from ouroboros.intervention_events e
     join ouroboros.organization org on org."id" = e.organization_id
    where org."slug" = 'acme-robotics' and e.detected_at > now() - interval '30 days'),
  'the top row is 8 of 21 — 38%');

-- Every event traces to its source record, and only one cause was typed by a person.
select pg_temp.must_hold(
  (select bool_and(case e.source
                     when 'needs_human_run' then exists (select 1 from ouroboros.runs r
                                                          where r.id::text = e.source_ref
                                                            and r.status = 'needs_human')
                     when 'classification'  then exists (select 1 from ouroboros.failure_classifications c
                                                          where c.id::text = e.source_ref
                                                            and c.actor = 'human')
                     when 'waiver'          then exists (select 1 from ouroboros.pr_waivers w
                                                          where w.id::text = e.source_ref)
                     when 'vote_block'      then e.source_ref = '5eed005b-0000-4000-8000-000000000333'
                     else exists (select 1 from ouroboros.guardrail_evaluations g
                                   where g.run_id = e.run_id and g.verdict = 'fail'
                                     and e.source_ref = g.run_id::text || '/' || g."check")
                   end)
          and count(*) filter (where e.cause_origin = 'human') = 1
     from ouroboros.intervention_events e
    where e.organization_id = '5eed0001-0000-4000-8000-000000000001'),
  'every seeded intervention names a real source record, and only the #482 waiver''s cause is a person''s');

select pg_temp.must_hold(
  (select o.from_cause = 'other' and o.to_cause = 'infra_rig' and ken.email = 'ken@acme-robotics.dev'
          and e.cause = 'infra_rig' and e.cause_origin = 'human'
     from ouroboros.intervention_overrides o
     join ouroboros.intervention_events e on e.id = o.event_id
     join ouroboros."user" ken on ken."id" = o.actor_id
    where o.id = '5eed005d-0000-4000-8000-000000000482'),
  'Ken re-categorized the #482 waiver from other to infra_rig, and the audit row says so');

select pg_temp.must_hold(
  (select array_agg(r.issue_number || '=' || e.cause order by r.issue_number)
            = '{311=ambiguous_ticket,333=model_disagreement,465=policy_gate}'
     from ouroboros.intervention_events e
     join ouroboros.runs r on r.id = e.run_id
    where e.source = 'needs_human_run'
      and e.organization_id = '5eed0001-0000-4000-8000-000000000001'),
  'each needs-human handoff is explained by its run''s records');

select pg_temp.must_hold(
  not exists (select 1 from ouroboros.test_results_count_drift d
                join ouroboros.test_runs t on t.id = d.test_run_id
               where t.id::text like '5eed0056-%'),
  'the interventions seed''s attempts are recounted from their cases');

-- The id convention, and the idempotency test: exact counts, so a second application that
-- wrote anything fails here.
select pg_temp.must_hold(
  (select array[
     (select count(*) from ouroboros.test_runs               where id::text like '5eed0056-%'),
     (select count(*) from ouroboros.test_suites             where id::text like '5eed0057-%'),
     (select count(*) from ouroboros.test_cases              where id::text like '5eed0058-%'),
     (select count(*) from ouroboros.failure_classifications where id::text like '5eed0059-%'),
     (select count(*) from ouroboros.guardrail_evaluations   where id::text like '5eed005a-%'),
     (select count(*) from ouroboros.intervention_events     where id::text like '5eed005c-%'),
     (select count(*) from ouroboros.intervention_overrides  where id::text like '5eed005d-%'),
     -- #509's three thermal waivers raise three events of their own, 33–57 days back and so
     -- outside the card's window; they are the Build Analyzer seed's, counted in its section.
     -- #460's protected-path stop on #1844 raises one more, counted in the inbox section.
     (select count(*) from ouroboros.intervention_events
       where organization_id = '5eed0001-0000-4000-8000-000000000001'
         and not (source = 'waiver' and source_ref like '5eed006d-%')
         and source_ref <> '5eed0009-0000-4000-8000-000000000479/allowed_paths'),
     (select count(*) from ouroboros.intervention_overrides
       where organization_id = '5eed0001-0000-4000-8000-000000000001')]
   = array[11, 11, 11, 11, 3, 1, 1, 20, 1]::bigint[]),
  'the interventions seed wrote its fixed-id rows, twenty events and one override — and, applied twice, nothing more');


-- ===========================================================================
-- R__dev_seed_workspace_metrics.sql — mockup 15's Insights page as rollup history (#436, BI.5)
-- ===========================================================================
--
-- Every figure is re-derived here the way the registry says a window re-derives it (V076, V078):
-- a sum sums values, a ratio sums its numerators and denominators and divides once, a median pools
-- every sample in the window. None of these numbers is stored anywhere in the seed — what is
-- stored is components — so each assertion below is the computation BJ.1 (#437) will run.
--
-- Days are UTC days before today: the page's 30d is d 0–29, its prior window d 30–59.

-- The window helpers, in pg_temp so they leave with the session.
create function pg_temp.bi5_sum(p_metric text, p_from int, p_to int, p_repo text default null,
                                p_dimension text default null)
returns numeric language sql stable as $$
  select coalesce(sum(d.value), 0)
    from ouroboros.metric_daily d
   where d.organization_id = '5eed0001-0000-4000-8000-000000000001'
     and d.metric_id = p_metric
     and (p_repo is null or d.repo_ref = p_repo)
     and (p_dimension is null or d.dimension = p_dimension)
     and d.day between (now() at time zone 'UTC')::date - p_to
                   and (now() at time zone 'UTC')::date - p_from
$$;

create function pg_temp.bi5_ratio(p_metric text, p_from int, p_to int)
returns numeric language sql stable as $$
  select sum(d.numerator) / sum(d.denominator)
    from ouroboros.metric_daily d
   where d.organization_id = '5eed0001-0000-4000-8000-000000000001'
     and d.metric_id = p_metric
     and d.day between (now() at time zone 'UTC')::date - p_to
                   and (now() at time zone 'UTC')::date - p_from
$$;

create function pg_temp.bi5_median(p_metric text, p_dimension text, p_from int, p_to int)
returns numeric language sql stable as $$
  select (percentile_cont(0.5) within group (order by s::numeric))::numeric
    from ouroboros.metric_daily d, jsonb_array_elements_text(d.meta -> 'samples') s
   where d.organization_id = '5eed0001-0000-4000-8000-000000000001'
     and d.metric_id = p_metric and d.dimension = p_dimension
     and d.day between (now() at time zone 'UTC')::date - p_to
                   and (now() at time zone 'UTC')::date - p_from
$$;

-- --- what was written, and where -----------------------------------------------------------------

-- Ninety days, every family, one workspace — and the grain once each, which is also the
-- idempotency test: a second application that wrote anything would collide or add.
select pg_temp.must_hold(
  (select count(distinct metric_id) = 24
          and min(day) = (now() at time zone 'UTC')::date - 89
          and count(distinct day) = 90
          and count(*) = count(distinct (repo_ref, metric_id, dimension, origin, day))
     from ouroboros.metric_daily
    where organization_id = '5eed0001-0000-4000-8000-000000000001'),
  'the insights seed fills ninety days of all twenty-four daily metrics for acme-robotics (the analyzer seed the build-duration family, #510, and the queue-wait family, #514), each grain once');

select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.metric_daily
    where organization_id <> '5eed0001-0000-4000-8000-000000000001'),
  'and no other workspace has a metric row — the personal one stays the zero state');

-- The registry rows not stored per day: cost per merged PR is computed for a window (V078),
-- calibration is read from estimate_outcomes (#435), the scoreboard's three columns are
-- computed from the source planes per request (V082, #439), and the decision metrics are read
-- from decision_metrics_weekly (V095, #458).
select pg_temp.must_hold(
  (select array_agg(metric_id order by metric_id)
            = '{cost_per_merged_pr,decision_answer_latency,decision_answer_latency_by_kind,decision_auto_accept_share,decision_loop_wait_max,decisions_resolved,estimate_band_bias,estimate_within_band_rate,estimate_within_band_rate_by_effort,scoreboard_cost_per_success,scoreboard_merged,scoreboard_trend}'
     from ouroboros.metric_definitions def
    where not exists (select 1 from ouroboros.metric_daily d where d.metric_id = def.metric_id)),
  'every registered metric has rows except the twelve computed per window, from estimate_outcomes or per request');

-- --- components seeded, values computed ----------------------------------------------------------
--
-- No rate's value was typed: each is its own numerator over its denominator, × 100 for pct.
select pg_temp.must_hold(
  (select bool_and(abs(d.value - d.numerator / d.denominator
                                   * case def.unit when 'pct' then 100 else 1 end) < 0.000001)
     from ouroboros.metric_daily d
     join ouroboros.metric_definitions def on def.metric_id = d.metric_id
    where d.is_rate and d.organization_id = '5eed0001-0000-4000-8000-000000000001'),
  'every seeded rate row''s value is numerator / denominator — no rate is seeded directly');

-- --- the KPI row, 30d against the prior 30d ------------------------------------------------------
select pg_temp.must_hold(
  round(100 * pg_temp.bi5_ratio('merge_rate', 0, 29)) = 92
    and round(100 * pg_temp.bi5_ratio('merge_rate', 30, 59)) = 89
    and round(100 * (pg_temp.bi5_ratio('merge_rate', 0, 29)
                     - pg_temp.bi5_ratio('merge_rate', 30, 59))) = 3,
  'Autonomous merge rate computes to 92%, from 89% — ▲ 3pts');

select pg_temp.must_hold(
  round(100 * pg_temp.bi5_ratio('merged_untouched_rate', 0, 29)) = 78
    and pg_temp.bi5_sum('merged_prs', 0, 29)
        = (select sum(denominator) from ouroboros.metric_daily
            where metric_id = 'merged_untouched_rate'
              and day >= (now() at time zone 'UTC')::date - 29),
  'Merged w/o human edits computes to 78% of all merged PRs, over the same merges the chart counts');

select pg_temp.must_hold(
  pg_temp.bi5_median('cycle_time', '', 0, 29) = 860000
    and pg_temp.bi5_median('cycle_time', '', 30, 59) = 980000,
  'Median cycle pools to 14m 20s, from 16m 20s — ▼ 2m');

select pg_temp.must_hold(
  pg_temp.bi5_sum('cost_cents', 0, 29) / pg_temp.bi5_sum('merged_prs', 0, 29) = 187
    and pg_temp.bi5_sum('cost_cents', 30, 59) / pg_temp.bi5_sum('merged_prs', 30, 59) = 228,
  'Cost per merged PR is Σ cost / Σ merges: $1.87, from $2.28 — ▼ $0.41');

-- The mockup's `2/wk` cannot stand beside its own twenty-event card; the count is what computes —
-- twenty-one since the inbox seed's (#460) stop on #1844.
select pg_temp.must_hold(
  pg_temp.bi5_sum('human_interventions', 0, 29) = 21
    and pg_temp.bi5_sum('human_interventions', 30, 59) = 25,
  'Human interventions: 21 in the window against 25 before it — ▼ 4');

-- --- throughput ------------------------------------------------------------------------------------
select pg_temp.must_hold(
  pg_temp.bi5_sum('merged_prs', 0, 0) = 6
    and pg_temp.bi5_sum('merged_prs', 0, 6)
        = (select count(*) from ouroboros.runs run
            where run.id::text like '5eed0009%' and run.status = 'merged'
              and run.finished_at >= now() - interval '7 days'),
  'the throughput line ends at 6, and its last seven days are the dashboard''s 27 — the head''s *27 PRs merged this week*');

-- The tooltip is one read: the chart row's meta is that day's cost and interventions.
select pg_temp.must_hold(
  (select d.value = 6 and (d.meta ->> 'cost_cents')::numeric = 912
          and (d.meta ->> 'cost_cents')::numeric
              = pg_temp.bi5_sum('cost_cents', 4, 4, 'acme-robotics/helios-firmware')
          and (d.meta ->> 'interventions')::numeric
              = pg_temp.bi5_sum('human_interventions', 4, 4, 'acme-robotics/helios-firmware')
     from ouroboros.metric_daily d
    where d.metric_id = 'merged_prs'
      and d.day = (now() at time zone 'UTC')::date - 4),
  'four days ago is the Aug-4 tooltip — 6 merged, $9.12 and that day''s interventions, read from its siblings');

select pg_temp.must_hold(
  (select bool_and((d.meta ->> 'cost_cents')::numeric = cost.value
                   and (d.meta ->> 'interventions')::numeric
                       = coalesce((select sum(i.value) from ouroboros.metric_daily i
                                    where i.metric_id = 'human_interventions'
                                      and i.repo_ref = d.repo_ref and i.day = d.day), 0))
     from ouroboros.metric_daily d
     join ouroboros.metric_daily cost
       on cost.metric_id = 'cost_cents' and cost.repo_ref = d.repo_ref and cost.day = d.day
    where d.metric_id = 'merged_prs'),
  'every day''s tooltip extras agree with that day''s cost and intervention rows');

-- --- the cost curve --------------------------------------------------------------------------------
select pg_temp.must_hold(
  pg_temp.bi5_sum('cost_cents', 0, 0) = 1860
    and pg_temp.bi5_sum('cost_cents', 0, 0)
        = (select sum(cost_cents) from ouroboros.token_usage_daily
            where organization_id = '5eed0001-0000-4000-8000-000000000001'
              and day = (now() at time zone 'UTC')::date)
    and pg_temp.bi5_sum('tokens', 0, 0)
        = (select sum(tokens_total) from ouroboros.token_usage_daily
            where organization_id = '5eed0001-0000-4000-8000-000000000001'
              and day = (now() at time zone 'UTC')::date),
  'the cost curve ends at $18.60 — the dashboard''s *Token spend · today*, cents and tokens');

select pg_temp.must_hold(
  (select max(value) = 3140
          and (array_agg(day order by value desc))[1] = (now() at time zone 'UTC')::date - 8
     from ouroboros.metric_daily
    where metric_id = 'cost_cents' and day >= (now() at time zone 'UTC')::date - 29),
  'the curve''s one spike is $31.40, eight days ago');

select pg_temp.must_hold(
  pg_temp.bi5_sum('tokens', 0, 29) = 126000000
    and pg_temp.bi5_sum('unpriced_tokens', 0, 29) < pg_temp.bi5_sum('tokens', 0, 29),
  'tokens total 126M over the window, the unpriced part inside them');

-- --- tokens by stage (V083, #438) --------------------------------------------------------------------
--
-- The card's six bars, in millions, and its line's local share. The seed stores each day's tokens
-- split by task kind and the part of each kind a local model served — never the bars themselves.
select pg_temp.must_hold(
  (select string_agg(dimension || '=' || round(tokens / 1000000)::text, ',' order by tokens desc)
            = 'implement=71,review=18,plan=14,analyze=12,test-gen=8,docs=3'
     from (select dimension, sum(value) as tokens
             from ouroboros.metric_daily
            where organization_id = '5eed0001-0000-4000-8000-000000000001'
              and metric_id = 'tokens_by_task_kind'
              and day >= (now() at time zone 'UTC')::date - 29
            group by dimension) bars),
  'tokens by stage reads implement 71M · review 18M · plan 14M · analyze 12M · test-gen 8M · docs 3M');

select pg_temp.must_hold(
  (select bool_and(kinds = tokens)
     from (select sum(value) filter (where metric_id = 'tokens_by_task_kind') as kinds,
                  sum(value) filter (where metric_id = 'tokens') as tokens
             from ouroboros.metric_daily
            where organization_id = '5eed0001-0000-4000-8000-000000000001'
            group by day) per_day),
  'every seeded day''s bars sum to that day''s tokens — the split invents and loses nothing');

select pg_temp.must_hold(
  round(100 * pg_temp.bi5_sum('local_tokens', 0, 29) / pg_temp.bi5_sum('tokens', 0, 29)) = 31
    and (select bool_and(local.value <= total.value)
           from ouroboros.metric_daily local
           join ouroboros.metric_daily total
             on total.organization_id = local.organization_id and total.day = local.day
            and total.repo_ref = local.repo_ref and total.metric_id = 'tokens'
          where local.metric_id = 'local_tokens'),
  'local models served 31% of the window''s tokens, and never more than a day''s total');

-- --- where loops still need humans ------------------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(dimension || '=' || n order by n desc, dimension)
            = '{infra_rig=8,ambiguous_ticket=5,policy_gate=4,model_disagreement=2,other=2}'
          and round(100.0 * max(n) / sum(n)) = 38
     from (select dimension, sum(value) as n from ouroboros.metric_daily
            where metric_id = 'human_interventions'
              and day >= (now() at time zone 'UTC')::date - 29
            group by dimension) causes),
  'the cause bars land 8 / 5 / 4 / 2 / 2 (#460''s stop is the second other), and the top row is 38% of them');

-- Derived, not summarised: the window is #434's events with the extractor's grouping, exactly.
select pg_temp.must_hold(
  (select count(*) = 0 from (
     (select gh.login || '/' || repo.name, v.day, v.cause, v.events::numeric
        from ouroboros.intervention_cause_daily v
        join ouroboros.github_repos repo on repo.id = v.github_repo_id
        join ouroboros.github_orgs gh on gh.id = repo.org_id
       where v.organization_id = '5eed0001-0000-4000-8000-000000000001'
         and v.day between (now() at time zone 'UTC')::date - 29 and (now() at time zone 'UTC')::date
      except
      select repo_ref, day, dimension, value from ouroboros.metric_daily
       where metric_id = 'human_interventions' and day >= (now() at time zone 'UTC')::date - 29)
     union all
     (select repo_ref, day, dimension, value from ouroboros.metric_daily
       where metric_id = 'human_interventions' and day >= (now() at time zone 'UTC')::date - 29
         and day <= (now() at time zone 'UTC')::date
      except
      select gh.login || '/' || repo.name, v.day, v.cause, v.events::numeric
        from ouroboros.intervention_cause_daily v
        join ouroboros.github_repos repo on repo.id = v.github_repo_id
        join ouroboros.github_orgs gh on gh.id = repo.org_id
       where v.organization_id = '5eed0001-0000-4000-8000-000000000001')) diff),
  'the window''s intervention rows are intervention_cause_daily over #434''s events, row for row');

-- --- cycle time by stage --------------------------------------------------------------------------
select pg_temp.must_hold(
  pg_temp.bi5_median('stage_duration', 'analyze', 0, 29) = 60000
    and pg_temp.bi5_median('stage_duration', 'plan', 0, 29) = 120000
    and pg_temp.bi5_median('stage_duration', 'implement', 0, 29) = 364000
    and pg_temp.bi5_median('stage_duration', 'build', 0, 29) = 120000
    and pg_temp.bi5_median('stage_duration', 'test', 0, 29) = 160000
    and pg_temp.bi5_median('stage_duration', 'review', 0, 29) = 40000,
  'the stage medians pool to 1m, 2m, 6m 04s, 2m, 2m 40s and 40s (Verify is the workflow''s review node)');

select pg_temp.must_hold(
  (select sum(pg_temp.bi5_median('stage_duration', stage, 0, 29)) = 500000
     from unnest(array['analyze', 'plan', 'build', 'test', 'review']) stage),
  'Implement dominates — the other five stages sum to 8m 20s');

-- --- build & test performance, helios-firmware ------------------------------------------------------
select pg_temp.must_hold(
  pg_temp.bi5_sum('builds', 0, 29, 'acme-robotics/helios-firmware') = 412
    and pg_temp.bi5_sum('build_failures', 0, 29, 'acme-robotics/helios-firmware') = 35
    and (select sum(numerator) = 377 and round(100 * sum(numerator) / sum(denominator), 1) = 91.5
           from ouroboros.metric_daily
          where metric_id = 'build_success_rate' and repo_ref = 'acme-robotics/helios-firmware'
            and day >= (now() at time zone 'UTC')::date - 29),
  'helios-firmware built 412 times in the window — 377 ✓ / 35 ✗, 91.5%');

-- The farm seed's jobs are inside the history: no day holds fewer than the farm finished, and
-- today — with no extra — holds exactly the farm.
with farm as (
  select gh.login || '/' || repo.name as repo_ref,
         (job.finished_at at time zone 'UTC')::date as day,
         count(*) as builds, count(*) filter (where job.status <> 'succeeded') as failed
    from ouroboros.build_jobs job
    join ouroboros.github_repos repo on repo.id = job.github_repo_id
    join ouroboros.github_orgs gh on gh.id = repo.org_id
   where job.organization_id = '5eed0001-0000-4000-8000-000000000001'
     and job.status in ('succeeded', 'failed', 'retried')
   group by 1, 2
)
select pg_temp.must_hold(
  (select bool_and(b.value >= farm.builds and f.value >= farm.failed)
          and bool_and(b.value = farm.builds and f.value = farm.failed)
                filter (where farm.day = (now() at time zone 'UTC')::date)
          and count(*) = (select count(*) from farm)
     from farm
     join ouroboros.metric_daily b on b.metric_id = 'builds' and b.repo_ref = farm.repo_ref
                                  and b.day = farm.day
     join ouroboros.metric_daily f on f.metric_id = 'build_failures' and f.repo_ref = farm.repo_ref
                                  and f.day = farm.day),
  'every repository-day the farm seed finished a build is covered — never below it, and today exactly it');

select pg_temp.must_hold(
  pg_temp.bi5_sum('test_cases_run', 0, 29, 'acme-robotics/helios-firmware') = 26430
    and (select array_agg(dimension || '=' || n order by n desc, dimension)
                  = '{telemetry integration=14,PHYSICAL · HIL rig=10,OTA update=5,motor control=3,unit · drivers=1}'
           from (select dimension, sum(value) as n from ouroboros.metric_daily
                  where metric_id = 'test_failures_by_suite'
                    and repo_ref = 'acme-robotics/helios-firmware'
                    and day >= (now() at time zone 'UTC')::date - 29
                  group by dimension) suites),
  'helios-firmware ran 26.4k cases; the suites failed 14 / 10 / 5 / 3 / 1 — HIL holds the test plane''s ten');

select pg_temp.must_hold(
  round(100 * pg_temp.bi5_sum('test_failures_by_suite', 0, 29, 'acme-robotics/helios-firmware')
            / pg_temp.bi5_sum('test_cases_run', 0, 29, 'acme-robotics/helios-firmware'), 2) = 0.12
    and pg_temp.bi5_sum('test_failures_by_suite', 0, 29, 'acme-robotics/helios-firmware') = 33,
  '33 failing cases total — 0.12% of everything that ran');

with plane as (
  select gh.login || '/' || repo.name as repo_ref,
         (attempt.started_at at time zone 'UTC')::date as day,
         btrim(left(btrim(suite.name), 200)) as suite,
         sum(suite.passed + suite.failed + suite.flaky) as ran, sum(suite.failed) as failed
    from ouroboros.test_runs attempt
    join ouroboros.test_suites suite on suite.test_run_id = attempt.id
    join ouroboros.runs run on run.id = attempt.run_id
    join ouroboros.github_repos repo on repo.id = run.github_repo_id
    join ouroboros.github_orgs gh on gh.id = repo.org_id
   where attempt.status <> 'running'
     and attempt.organization_id = '5eed0001-0000-4000-8000-000000000001'
   group by 1, 2, 3
)
select pg_temp.must_hold(
  (select bool_and(coalesce(f.value, 0) >= plane.failed)
          and bool_and((select sum(c.value) from ouroboros.metric_daily c
                         where c.metric_id = 'test_cases_run' and c.repo_ref = plane.repo_ref
                           and c.day = plane.day)
                       >= (select sum(p.ran) from plane p
                            where p.repo_ref = plane.repo_ref and p.day = plane.day))
     from plane
     left join ouroboros.metric_daily f on f.metric_id = 'test_failures_by_suite'
                                       and f.repo_ref = plane.repo_ref and f.day = plane.day
                                       and f.dimension = plane.suite),
  'every suite-day the test plane holds is covered — no seeded count is below it');

-- --- time to completion by effort, and the calibration line -----------------------------------------
select pg_temp.must_hold(
  pg_temp.bi5_median('completion_time_by_effort', 'xs', 0, 29) = 360000
    and pg_temp.bi5_median('completion_time_by_effort', 's', 0, 29) = 660000
    and pg_temp.bi5_median('completion_time_by_effort', 'm', 0, 29) = 1140000
    and pg_temp.bi5_median('completion_time_by_effort', 'l', 0, 29) = 2880000
    and pg_temp.bi5_median('completion_time_by_effort', 'xl', 0, 29) = 7800000,
  'the effort ladder pools to XS 6m, S 11m, M 19m, L 48m and XL 2h 10m');

select pg_temp.must_hold(
  (select sum(n) = 9 and sum(ok) = 8
          and round(100.0 * sum(ok) / sum(n)) = 89
          and array_agg(predicted_effort || '=' || ok || '/' || n order by predicted_effort)
                = '{l=1/2,m=2/2,s=2/2,xl=1/1,xs=2/2}'
     from (select predicted_effort, count(*) filter (where within_band) as ok, count(*) as n
             from ouroboros.estimate_outcomes
            where organization_id = '5eed0001-0000-4000-8000-000000000001'
              and merged_at >= now() - interval '30 days'
            group by predicted_effort) graded),
  'Estimator calibration: 89% — eight of nine graded merges in band, sliced across all five efforts');

select pg_temp.must_hold(
  (select bool_and(exists (select 1 from ouroboros.metric_daily d,
                                         jsonb_array_elements_text(d.meta -> 'samples') s
                            where d.metric_id = 'completion_time_by_effort'
                              and d.dimension = o.predicted_effort
                              and d.day = (o.merged_at at time zone 'UTC')::date
                              and s::bigint = o.actual_duration_ms))
          and bool_and(exists (select 1 from ouroboros.metric_daily m
                                where m.metric_id = 'merged_prs'
                                  and m.day = (o.merged_at at time zone 'UTC')::date
                                  and m.value >= 1))
     from ouroboros.estimate_outcomes o
    where o.organization_id = '5eed0001-0000-4000-8000-000000000001'),
  'each graded merge is a sample of its effort on its day, and a merge the chart counts');

-- --- delivery health ------------------------------------------------------------------------------
select pg_temp.must_hold(
  round(pg_temp.bi5_sum('deploy_frequency', 0, 29) / 30, 1) = 4.2
    and pg_temp.bi5_sum('deploy_frequency', 0, 29) > pg_temp.bi5_sum('deploy_frequency', 30, 59)
    and pg_temp.bi5_sum('deploy_frequency', 0, 14) > pg_temp.bi5_sum('deploy_frequency', 15, 29),
  'Deploy frequency is 4.2/day, up on the prior window and rising across this one');

select pg_temp.must_hold(
  pg_temp.bi5_ratio('lead_time', 0, 29) < pg_temp.bi5_ratio('lead_time', 30, 59)
    and pg_temp.bi5_ratio('lead_time', 0, 14) < pg_temp.bi5_ratio('lead_time', 15, 29)
    and (select sum(denominator) from ouroboros.metric_daily
          where metric_id = 'lead_time' and day >= (now() at time zone 'UTC')::date - 29)
        = pg_temp.bi5_sum('merged_prs', 0, 29),
  'Lead time is a mean over every merge in the window, and it is shrinking');

select pg_temp.must_hold(
  round(100 * pg_temp.bi5_ratio('change_failure_rate', 0, 29), 1) = 3.1
    and round(100 * pg_temp.bi5_ratio('change_failure_rate', 30, 59), 1) = 3.1,
  'Change failure rate is 3.1%, flat against the prior window');

select pg_temp.must_hold(
  pg_temp.bi5_ratio('mttr', 0, 29) = 1320000
    and pg_temp.bi5_ratio('mttr', 30, 59) = 1680000
    and pg_temp.bi5_ratio('mttr', 0, 14) < pg_temp.bi5_ratio('mttr', 15, 29),
  'MTTR is 22m, down from 28m, and falling across the window');

-- --- the other ranges -----------------------------------------------------------------------------
--
-- 7d and 90d are not the mockup, so they are asserted for coherence: every KPI computes, inside
-- the bounds the 30-day story sets, from the same rows.
select pg_temp.must_hold(
  (select bool_and(pg_temp.bi5_ratio('merge_rate', 0, w) between 0.85 and 1
                   and pg_temp.bi5_ratio('merged_untouched_rate', 0, w) between 0.7 and 0.85
                   and pg_temp.bi5_median('cycle_time', '', 0, w) between 660000 and 1140000
                   and pg_temp.bi5_sum('cost_cents', 0, w) / pg_temp.bi5_sum('merged_prs', 0, w)
                       between 150 and 250
                   and pg_temp.bi5_sum('human_interventions', 0, w) > 0
                   and pg_temp.bi5_sum('builds', 0, w) > pg_temp.bi5_sum('build_failures', 0, w)
                   and pg_temp.bi5_sum('test_cases_run', 0, w) > 0
                   and pg_temp.bi5_ratio('mttr', 0, w) > 0)
     from unnest(array[6, 29, 89]) w),
  '7d, 30d and 90d each compute every KPI, inside the same story');

select pg_temp.must_hold(
  pg_temp.bi5_ratio('merge_rate', 7, 13) is not null
    and pg_temp.bi5_sum('merged_prs', 7, 13) > 0
    and (select count(*) = 0 from ouroboros.metric_daily
          where organization_id = '5eed0001-0000-4000-8000-000000000001'
            and day < (now() at time zone 'UTC')::date - 89),
  'the 7d range has a whole prior week to compare with; the 90d range has none, so it shows no delta rather than a wrong one');

-- --- the rollup's bookkeeping, and what is not written ------------------------------------------
select pg_temp.must_hold(
  (select array_agg(family order by family)
            = '{build_duration,builds,cost,cycle,dora,effort,interventions,queue_wait,tests,throughput}'
          and bool_and(last_filled_day = (now() at time zone 'UTC')::date - 1
                       and last_run_status = 'succeeded' and backfill_cursor is null)
     from ouroboros.metric_rollup_state
    where organization_id = '5eed0001-0000-4000-8000-000000000001'),
  'every extractor family is filled through yesterday, so the first rollup tick backfills nothing over the history');

-- The flaky card reads the test plane's own scores; this seed adds none.
select pg_temp.must_hold(
  (select count(*) = 1 and bool_and(state = 'watching') from ouroboros.flake_scores
    where organization_id = '5eed0001-0000-4000-8000-000000000001')
    and (select count(*) = 0 from ouroboros.flake_scores where id::text not like '5eed0036-%'),
  'the flaky card references the test-results seed''s one watching case, and nothing new');

-- The id convention, and the idempotency test for the fixed-id rows.
select pg_temp.must_hold(
  (select array[
     (select count(*) from ouroboros.tickets          where id::text like '5eed005e-%'),
     (select count(*) from ouroboros.runs             where id::text like '5eed005f-%'),
     (select count(*) from ouroboros.pull_requests    where id::text like '5eed0060-%'
                                                         and state = 'merged'),
     (select count(*) from ouroboros.issue_estimates  where id::text like '5eed0061-%'),
     (select count(*) from ouroboros.estimate_outcomes
       where organization_id = '5eed0001-0000-4000-8000-000000000001')]
   = array[9, 9, 9, 9, 9]::bigint[]),
  'the insights seed wrote nine tickets, loops, merged PRs, estimates and grades — and, applied twice, nothing more');

-- ===========================================================================
-- V080 — the Build Analyzer's run records (#506, BU.1)
-- ===========================================================================
--
-- BU.4 (#509) writes the two runs mockup 18 draws, and this holds them to decision A3: no LLM pass
-- exists, so no seeded run carries an LLM cost, and none claims an LLM analyzer it did not run.
select pg_temp.must_hold(
  not exists (select 1 from ouroboros.analysis_runs where llm_cost_cents is not null)
  and not exists (select 1 from ouroboros.analysis_runs
                   where jsonb_path_exists(analyzer_set, '$.analyzers[*] ? (@.kind == "llm")')),
  'no seeded analysis run carries an LLM cost or names an LLM analyzer — deterministic runs show compute time only');

-- ===========================================================================
-- V081 — the Build Analyzer's findings and suggestions (#507, BU.2)
-- ===========================================================================
--
-- BU.4 (#509) seeds mockup 18's findings and suggestions. The probes hold from today so its
-- seed cannot be where unresolvable evidence or an identity nobody derived first appears.
select pg_temp.must_hold(
  not exists (select 1 from ouroboros.analysis_findings f, jsonb_array_elements(f.evidence_refs) r
               where not ouroboros.analysis_evidence_ref_resolves(f.organization_id, r)),
  'every seeded finding''s evidence resolves to a real row of its kind');

select pg_temp.must_hold(
  not exists (
    select 1 from ouroboros.analysis_suggestions s
     where s.identity_key is distinct from ouroboros.analysis_suggestion_identity(
             s.kind, array(select f.identity_key from ouroboros.analysis_suggestion_findings l
                             join ouroboros.analysis_findings f on f.id = l.finding_id
                            where l.suggestion_id = s.id))),
  'every seeded suggestion cites findings and carries the identity they derive');

-- ===========================================================================
-- V085 — application measurements and calibration (#508, BU.3)
-- ===========================================================================
--
-- BU.4 (#509) seeds mockup 18's predicted-vs-measured pair and the factor its miss moved. The
-- probes hold from today so its seed cannot be where a stale factor or a confound that names
-- nothing first appears.
select pg_temp.must_hold(
  not exists (select 1 from ouroboros.suggestion_measurements m, jsonb_array_elements(m.confounds) c
               where not ouroboros.suggestion_measurement_confound_resolves(
                       m.organization_id, m.repo_ref, m.suggestion_id, c)),
  'every seeded confound names a real application or change-point of its repository');

select pg_temp.must_hold(
  not exists (
    select 1 from ouroboros.analyzer_calibration c,
           ouroboros.analyzer_calibration_inputs(c.organization_id, c.repo_ref, c.analyzer,
                                                 c.impact_class) i
     where (c.sample_count, c.factor)
           is distinct from (i.sample_count, round(i.measured_sum / nullif(i.predicted_sum, 0), 4))),
  'every seeded calibration factor is the formula over its cell''s cleanly closed measurements');

-- ===========================================================================
-- R__dev_seed_workspace_metrics_analyzer.sql — mockup 18's Build Analyzer (#509, BU.4)
-- ===========================================================================
--
-- Every figure the page prints is re-derived here from the corpus — the builds, their log tails,
-- the merges, the waivers — by a query written for this file rather than copied from the seed's,
-- and then compared with what the stored finding says. That is #509's *"reproducible from the
-- seeded substrate, not read from a seeded finding row"*. The three change-points are the
-- engine's to find; tests/verify-analyzer-rediscovery.sh runs it. What is asserted about them
-- here is that the shifts are in the data.

create temporary view analyzer_corpus as
  select job.*, (job.finished_at at time zone 'UTC')::date as day,
         (now() at time zone 'UTC')::date - (job.finished_at at time zone 'UTC')::date as days_ago
    from ouroboros.build_jobs job
    join ouroboros.github_repos repo on repo.id = job.github_repo_id and repo.name = 'helios-firmware'
    join ouroboros.organization org  on org."id" = job.organization_id and org."slug" = 'acme-robotics'
   where (job.finished_at at time zone 'UTC')::date
         between (now() at time zone 'UTC')::date - 90 and (now() at time zone 'UTC')::date - 1;

create temporary view analyzer_lines as
  select job.id, job.number, job.label, line
    from analyzer_corpus job
    join ouroboros.build_log_chunks chunk on chunk.job_id = job.id
    cross join lateral regexp_split_to_table(convert_from(chunk.content, 'UTF8'), E'\n') line;

create temporary view analyzer_finding as
  select right(f.id::text, 3)::int as n, f.*
    from ouroboros.analysis_findings f
   where f.run_id = '5eed0065-0000-4000-8000-000000000002';

-- --- the ids, and the idempotency test --------------------------------------------------------
select pg_temp.must_hold(
  (select array[
     (select count(*) from ouroboros.build_jobs              where id::text like '5eed0062-%'),
     (select count(*) from ouroboros.build_log_chunks        where id::text like '5eed0063-%'),
     (select count(*) from ouroboros.analysis_schedules      where id::text like '5eed0064-%'),
     (select count(*) from ouroboros.analysis_runs           where id::text like '5eed0065-%'),
     (select count(*) from ouroboros.analysis_findings       where id::text like '5eed0066-%'),
     (select count(*) from ouroboros.analysis_suggestions    where id::text like '5eed0067-%'),
     (select count(*) from ouroboros.analysis_suggestion_findings l
        join ouroboros.analysis_suggestions s on s.id = l.suggestion_id
       where s.id::text like '5eed0067-%'),
     (select count(*) from ouroboros.audit_events            where id::text like '5eed0068-%'),
     (select count(*) from ouroboros.suggestion_measurements where id::text like '5eed0069-%'),
     (select count(*) from ouroboros.draft_batches           where id::text like '5eed006a-%'),
     (select count(*) from ouroboros.ticket_drafts           where id::text like '5eed006b-%'),
     (select count(*) from ouroboros.issue_estimates         where id::text like '5eed006c-%'),
     (select count(*) from ouroboros.pr_waivers              where id::text like '5eed006d-%'),
     (select count(*) from ouroboros.analyzer_calibration_history h
        join ouroboros.organization o on o."id" = h.organization_id where o."slug" = 'acme-robotics')]
   = array[1270, 233, 1, 2, 27, 12, 24, 2, 2, 1, 4, 4, 3, 2]::bigint[]),
  'the analyzer seed wrote its 1,270 builds, 233 tails, two runs, 27 findings, 12 suggestions and the rest — and, applied twice, nothing more');

-- --- the meta strip: the receipt is the rows ---------------------------------------------------
select pg_temp.must_hold(
  (select (r.corpus_manifest #>> '{counts,builds}')::int = (select count(*) from analyzer_corpus)
      and (r.corpus_manifest #>> '{counts,hil_sessions}')::int
          = (select count(*) from analyzer_corpus where label = 'HIL test rig')
      and (select count(*) from analyzer_corpus) = 1284
      and (select count(*) from analyzer_corpus where label = 'HIL test rig') = 62
      and r.corpus_manifest #> '{counts}' @> '{"loops": 312, "log_lines": 4100000}'
      and r.corpus_manifest #> '{window,days}' = '90'
      and (r.corpus_manifest #>> '{window,to}')::date = (now() at time zone 'UTC')::date - 1
      and r.corpus_manifest #> '{sources,log_lines}' @> '{"sampled": true, "rate": 0.3}'
     from ouroboros.analysis_runs r where r.id = '5eed0065-0000-4000-8000-000000000002'),
  'Corpus 1,284 builds · 312 loops · 90 days · 4.1M log lines · 62 HIL sessions — the builds and sessions counted, the log source sampled and saying so');

-- Seeded to scale (#510): every count on the strip is BV.1's definition over the rows — finished
-- builds, the ones on a pool tagged `hil`, the lines V086 counted on them, and the loops started
-- in the window — so the corpus assembly re-reads the same manifest the seed stored.
select pg_temp.must_hold(
  (select r.corpus_manifest -> 'counts'
          = jsonb_build_object(
              'builds',       (select count(*) from analyzer_corpus
                                where status in ('succeeded', 'failed', 'retried')),
              'hil_sessions', (select count(*) from analyzer_corpus job
                                 join ouroboros.runner_pools pool on pool.id = job.pool_id
                                where job.status in ('succeeded', 'failed', 'retried')
                                  and pool.tags ? 'hil'),
              'log_lines',    (select sum(log_lines) from analyzer_corpus
                                where status in ('succeeded', 'failed', 'retried')),
              'loops',        (select count(*) from ouroboros.runs run
                                 join ouroboros.github_repos repo on repo.id = run.github_repo_id
                                                                 and repo.name = 'helios-firmware'
                                 join ouroboros.organization org  on org."id" = run.organization_id
                                                                 and org."slug" = 'acme-robotics'
                                where (run.started_at at time zone 'UTC')::date
                                      between (now() at time zone 'UTC')::date - 90
                                          and (now() at time zone 'UTC')::date - 1))
      and r.corpus_manifest -> 'counts'
          = '{"builds": 1284, "loops": 312, "log_lines": 4100000, "hil_sessions": 62}'::jsonb
     from ouroboros.analysis_runs r where r.id = '5eed0065-0000-4000-8000-000000000002'),
  'the strip''s four counts are the rows'' — 1,284 finished builds, 62 on the hil pool, 4.1M counted lines, 312 loops started in the window');

-- Sampled at 0.3 because the cap allows that much of the volume, not because somebody said so.
select pg_temp.must_hold(
  (select round((r.corpus_manifest #>> '{budget,max_log_lines}')::numeric
                / (r.corpus_manifest #>> '{counts,log_lines}')::numeric, 2) = 0.3
      and (r.corpus_manifest #>> '{budget,max_log_lines}')::bigint = s.max_log_lines
     from ouroboros.analysis_runs r
     join ouroboros.analysis_schedules s on s.id = r.schedule_id
    where r.id = '5eed0065-0000-4000-8000-000000000002'),
  'the log source''s 0.3 is the schedule''s 1.23M-line cap over the 4.1M lines counted');

-- Every corpus build counted more lines than its kept tail holds; the tails are the farm's last
-- words, the count everything it said.
select pg_temp.must_hold(
  (select bool_and(job.log_lines >= ouroboros.log_newline_count(chunk.content))
          and count(*) = 233
     from ouroboros.build_jobs job
     join ouroboros.build_log_chunks chunk on chunk.job_id = job.id
    where job.id::text like '5eed0062-%'),
  'no corpus build counts fewer lines than its kept tail holds');

-- The older loops are what they say: helios-firmware's, 31–89 days back, standard-fix, merged with
-- a pull request number or failed at the farm without one — never stopped for a person, never
-- with a pull-request row or a build job, numbered below and apart from every other loop.
select pg_temp.must_hold(
  (select count(*) > 0
      and bool_and(repo.name = 'helios-firmware' and org."slug" = 'acme-robotics')
      and bool_and((now() at time zone 'UTC')::date - (run.started_at at time zone 'UTC')::date
                   between 31 and 89)
      and bool_and(run.workflow_tag = 'standard-fix' and not run.simulated)
      and bool_and(case run.status
                     when 'merged' then run.pr_number is not null
                     when 'failed' then run.pr_number is null and run.checks_total is null
                     else false end)
      and count(*) filter (where run.status = 'failed') > 0
      and bool_and(run.issue_number between 3001 and 3399 and run.loop_seq between 1301 and 1699)
      and not exists (select 1 from ouroboros.pull_requests pr where pr.run_id in
                        (select id from ouroboros.runs where id::text like '5eed006e-%'))
      and not exists (select 1 from ouroboros.build_jobs job where job.run_id in
                        (select id from ouroboros.runs where id::text like '5eed006e-%'))
      and not exists (select 1 from ouroboros.intervention_events e where e.run_id in
                        (select id from ouroboros.runs where id::text like '5eed006e-%'))
      and max(run.loop_seq) < (select min(other.loop_seq) from ouroboros.runs other
                                 join ouroboros.organization o on o."id" = other.organization_id
                                where o."slug" = 'acme-robotics'
                                  and other.id::text not like '5eed006e-%')
     from ouroboros.runs run
     join ouroboros.github_repos repo on repo.id = run.github_repo_id
     join ouroboros.organization org  on org."id" = run.organization_id
    where run.id::text like '5eed006e-%'),
  'the older loops are helios-firmware standard-fix loops 31–89 days back, merged or failed, with no PR row, build or intervention, and loop numbers below every other');

-- Both runs ended composing, and their progress names every analyzer of their set, completed,
-- with exactly the findings it wrote (#510).
select pg_temp.must_hold(
  (select bool_and(r.phase = 'composing'
                   and jsonb_array_length(r.progress -> 'analyzers')
                       = jsonb_array_length(r.analyzer_set -> 'analyzers')
                   and not exists (
                     select 1 from jsonb_array_elements(r.progress -> 'analyzers') tick
                      where tick ->> 'status' <> 'completed'
                         or (tick ->> 'findings')::int
                            <> (select count(*) from ouroboros.analysis_findings f
                                 where f.run_id = r.id and f.analyzer = tick ->> 'id'
                                   and f.analyzer_version = (tick ->> 'version')::int)))
          and count(*) = 2
     from ouroboros.analysis_runs r where r.id::text like '5eed0065-%'),
  'both seeded runs ended composing, every analyzer ticked completed with the findings it wrote');

-- The duration series is the farm plane's, derived the build_duration extractor's way: one row per
-- (repository, label, day) with succeeded builds, every build's milliseconds as a sample (#510).
select pg_temp.must_hold(
  (select count(*) = (select count(*) from (
                        select distinct job.github_repo_id, job.label,
                               (job.finished_at at time zone 'UTC')::date
                          from ouroboros.build_jobs job
                          join ouroboros.organization org on org."id" = job.organization_id
                                                         and org."slug" = 'acme-robotics'
                         where job.status = 'succeeded'
                           and (job.finished_at at time zone 'UTC')::date
                               between (now() at time zone 'UTC')::date - 89
                                   and (now() at time zone 'UTC')::date) g)
      and bool_and(jsonb_array_length(d.meta -> 'samples') = (
            select count(*) from analyzer_corpus job
             where job.status = 'succeeded' and job.label = d.dimension and job.day = d.day)
            or d.repo_ref <> 'acme-robotics/helios-firmware'
            or d.day = (now() at time zone 'UTC')::date)
     from ouroboros.metric_daily d
    where d.metric_id = 'build_duration'
      and d.organization_id = '5eed0001-0000-4000-8000-000000000001'),
  'build_duration holds a median per repository, label and day with succeeded builds, each build a sample');

select pg_temp.must_hold(
  (select r.status = 'complete' and r.trigger = 'every_n_builds'
      and r.analyzer_set ->> 'label' = 'deterministic analyzers v1'
      and jsonb_array_length(r.analyzer_set -> 'analyzers') = 7
      and not jsonb_path_exists(r.analyzer_set, '$.analyzers[*] ? (@.kind != "deterministic")')
      and r.llm_cost_cents is null
      and r.compute_seconds = 41 * 60
      and now() - r.finished_at between interval '119 minutes' and interval '2 hours 30 minutes'
      and r.confidence_note = 'high — 90d of stable telemetry'
     from ouroboros.analysis_runs r where r.id = '5eed0065-0000-4000-8000-000000000002'),
  'Analyzed by deterministic analyzers v1 · Last run 2h ago · 41 min — and no $, because no model ran');

-- BW.1 (#516): the confidence tag's popover shows the basis stored with the note, and that basis
-- is the run's own manifest — its builds, its window — judged by BV.1's rule.
select pg_temp.must_hold(
  (select c ->> 'level' = 'high'
      and (c ->> 'builds')::integer = (r.corpus_manifest #>> '{counts,builds}')::integer
      and (c ->> 'window_days')::integer = (r.corpus_manifest #>> '{window,days}')::integer
      and (c ->> 'days_with_builds')::integer between 81 and 90
      and (c ->> 'coverage')::numeric >= 0.9 and (c ->> 'per_day')::numeric >= 5
      and c -> 'rule' = '{"high": {"coverage": 0.9, "per_day": 5}, "medium": {"coverage": 0.6, "per_day": 1}}'::jsonb
     from ouroboros.analysis_runs r
     cross join lateral (select r.corpus_manifest -> 'confidence') as basis (c)
    where r.id = '5eed0065-0000-4000-8000-000000000002'),
  'Confidence: high — 90d of stable telemetry, with the basis that produced it');

-- BW.2 (#517): the duration chart draws the series the change-points were detected on — the job
-- label the run's manifest names, which is the one the findings' evidence builds carry — and that
-- series has a rolled-up median for every breakpoint day, so each chip has a point to sit on.
select pg_temp.must_hold(
  (select r.corpus_manifest ->> 'duration_label' = 'zephyr build'
      and (select count(*) = 3
              and bool_and(exists (
                    select 1 from ouroboros.metric_daily d
                     where d.organization_id = r.organization_id and d.repo_ref = r.repo_ref
                       and d.metric_id = 'build_duration'
                       and d.dimension = r.corpus_manifest ->> 'duration_label'
                       and d.day = (f.data ->> 'date')::date))
              and bool_and(not exists (
                    select 1 from jsonb_array_elements(f.evidence_refs) ref
                      join ouroboros.build_jobs job on job.id::text = ref ->> 'id'
                     where ref ->> 'kind' = 'build'
                       and job.label <> r.corpus_manifest ->> 'duration_label'))
             from ouroboros.analysis_findings f
            where f.run_id = r.id and f.finding_type = 'change_point')
     from ouroboros.analysis_runs r where r.id = '5eed0065-0000-4000-8000-000000000002'),
  'the run names the job label its durations are of, and every change-point sits on a day of that series');

select pg_temp.must_hold(
  (select s.enabled and s.weekly_enabled and s.weekly_day = 1 and s.weekly_time = '06:00'
      and s.every_n_builds = 50
     from ouroboros.analysis_schedules s where s.id = '5eed0064-0000-4000-8000-000000000001'),
  'Schedule: weekly + every 50 builds');

-- --- the corpus is the insights ledger's, not a parallel one ----------------------------------
select pg_temp.must_hold(
  (select bool_and(b.value = coalesce(c.builds, 0) and f.value = coalesce(c.failed, 0)
                   and dep.value = coalesce(c.deploys, 0))
     from ouroboros.metric_daily b
     join ouroboros.metric_daily f on f.metric_id = 'build_failures' and f.repo_ref = b.repo_ref
                                  and f.day = b.day
     join ouroboros.metric_daily dep on dep.metric_id = 'deploy_frequency'
                                    and dep.repo_ref = b.repo_ref and dep.day = b.day
     left join (select day, count(*) as builds,
                       count(*) filter (where status <> 'succeeded') as failed,
                       count(*) filter (where status = 'succeeded' and git_ref = 'refs/heads/main')
                         as deploys
                  from analyzer_corpus group by day) c on c.day = b.day
    where b.metric_id = 'builds' and b.repo_ref = 'acme-robotics/helios-firmware'
      and b.day between (now() at time zone 'UTC')::date - 89 and (now() at time zone 'UTC')::date - 1),
  'every day of helios-firmware''s history is exactly its builds, its failures and its main-branch deploys — the rollup re-deriving a day finds what Insights shows');

-- --- the shifts are in the data ---------------------------------------------------------------
--
-- Each day's median of the firmware build, then each segment's median of those: 252, 342, 212,
-- 252 seconds — the chips' +1m 30s, −2m 10s and +40s, and the curve's 4m 12s endpoint.
select pg_temp.must_hold(
  (select array_agg(level order by segment)
          = array[252, 342, 212, 252]::float8[]
     from (select segment, percentile_cont(0.5) within group (order by median) as level
             from (select case when days_ago >= 83 then 1 when days_ago >= 48 then 2
                               when days_ago >= 10 then 3 else 4 end as segment,
                          percentile_cont(0.5) within group
                            (order by extract(epoch from finished_at - started_at)) as median
                     from analyzer_corpus
                    where label = 'zephyr build' and status = 'succeeded'
                    group by days_ago) daily
            group by segment) levels),
  'the firmware build''s daily medians sit at 252 s, then 342 s from 82 days ago, 212 s from 47, 252 s from 9');

select pg_temp.must_hold(
  (select array_agg(first.days_ago || '=' || first.title order by first.days_ago desc, first.title)
       from (select distinct on (commit_sha) commit_sha, title,
                    (now() at time zone 'UTC')::date - (queued_at at time zone 'UTC')::date as days_ago
               from analyzer_corpus where git_ref = 'refs/heads/main'
              order by commit_sha, queued_at) first
      where first.days_ago between 79 and 85 or first.days_ago between 44 and 50
         or first.days_ago between 6 and 12)
      = array['82=Zephyr 4.1 migration', '79=docs: README typo',
              '48=can: driver timeout tweak', '47=ccache enabled',
              '9=twister suite growth',
              '7=Motor PID: clamp the integral term on saturation',
              '7=Tune the brown-out threshold for writes during flashing',
              '6=Publish OTA progress events on the telemetry channel',
              '6=Refactor the telemetry buffer allocation']::text[],
  'within three days of each shift the merges are its anchor and the near misses, and nothing else');

-- --- log_signature: the fixture timeout and ccache#1412 ----------------------------------------
select pg_temp.must_hold(
  (select (select count(distinct id) from analyzer_lines
            where line like 'FAIL - ota.fixture.shared_setup: fixture ''ota_image_server'' setup timed out after %s') = 31
      and (select count(*) from analyzer_lines where line like 'FAIL - ota.%') = 430
      and f.data @> jsonb_build_object(
            'count', (select count(distinct id) from analyzer_lines
                       where line like '%fixture ''ota_image_server'' setup timed out after %'),
            'share', round((select count(*) from analyzer_lines
                             where line like '%setup timed out after %')::numeric
                           / (select count(*) from analyzer_lines where line like 'FAIL - ota.%'), 3))
      and f.data ->> 'share' = '0.072'
      and jsonb_array_length(f.evidence_refs) = 31
     from analyzer_finding f where f.n = 111),
  '7.2% of OTA suite failures share one fixture timeout signature (31 builds) — 31 of 430 failure lines, and 31 builds cited');

select pg_temp.must_hold(
  (select (select count(distinct id) from analyzer_lines where line like '%(ccache#1412)') = 118
      and (f.data ->> 'count')::int = (select count(distinct id) from analyzer_lines where line like '%(ccache#1412)')
     from analyzer_finding f where f.n = 112),
  'cache-miss signature matches ccache issue #1412 in 118 builds');

-- --- config_usage: twelve options nobody set ---------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 12
          and bool_and((f.data ->> 'occurrences')::int = 0
                       and (f.data ->> 'builds_considered')::int = (select count(*) from analyzer_corpus)
                       and not exists (select 1 from analyzer_corpus c
                                        where c.command like '%' || (f.data ->> 'option') || '%'))
          and count(*) filter (where exists (select 1 from analyzer_lines l
                                              where l.line like 'warning: ' || (f.data ->> 'option') || ' %'))
              = 4
          and count(*) filter (where (f.data ->> 'drift_warnings')::int > 0) = 4
     from analyzer_finding f where f.finding_type = 'config_usage')
  and exists (select 1 from analyzer_corpus where command like '%-DCONFIG_%=y%'),
  '0 of 1,284 builds toggled the twelve, while builds do toggle options; four still cause drift warnings');

-- --- cache_window: 78% → 31% for six hours after each deps refresh -----------------------------
select pg_temp.must_hold(
  (with refresh as (
     select distinct on (commit_sha) commit_sha, queued_at as at
       from analyzer_corpus where git_ref = 'refs/heads/main' and title = 'deps: refresh west manifest'
      order by commit_sha, queued_at),
   cached as (
     select c.*, exists (select 1 from refresh r
                          where c.queued_at >= r.at and c.queued_at < r.at + interval '6 hours') as after,
            (c.ccache_stats ->> 'hits')::numeric as hits,
            (c.ccache_stats ->> 'hits')::numeric + (c.ccache_stats ->> 'misses')::numeric as objects
       from analyzer_corpus c where c.ccache_stats is not null)
   select (select count(*) from refresh) = 14
      and round(sum(hits) filter (where not after) / sum(objects) filter (where not after), 2) = 0.78
      and round(sum(hits) filter (where after) / sum(objects) filter (where after), 2) = 0.31
      and round(count(*) filter (where after)::numeric / count(*), 2) = 0.20
      and (select f.data @> '{"hit_rate_before": 0.78, "hit_rate_after": 0.31, "window_hours": 6,
                              "occurrences": 14, "share": 0.20}'
             from analyzer_finding f where f.n = 141)
     from cached),
  'cache hit rate drops 78%→31% for ~6h after every deps-refresh merge (14 occurrences), on ~20% of cached builds');

-- --- queue_correlation: the last fourteen weekdays ----------------------------------------------
select pg_temp.must_hold(
  (with weekdays as (
     select day, (day + time '14:00') at time zone 'UTC' as opens,
            (day + time '16:00') at time zone 'UTC' as closes
       from (select (now() at time zone 'UTC')::date - n as day from generate_series(1, 30) n) d
      where extract(isodow from day) < 6 order by day desc limit 14),
   longest as (
     select w.day, max(extract(epoch from j.started_at - j.queued_at)) as wait
       from weekdays w
       join ouroboros.build_jobs j on j.queued_at >= w.opens and j.queued_at < w.closes
       join ouroboros.runner_pools p on p.id = j.pool_id and p.name = 'pool-a'
      group by w.day),
   busy as (
     select sum(extract(epoch from least(j.finished_at, w.closes) - greatest(j.started_at, w.opens))) as s
       from weekdays w
       join ouroboros.build_jobs j on j.started_at < w.closes and j.finished_at > w.opens
       join ouroboros.runner_pools p on p.id = j.pool_id and p.name = 'pool-b')
   select (select count(*) from longest where wait > 300) = 11
      and (select count(*) from weekdays) = 14
      and round(1 - busy.s / (2 * 7200 * 14), 2) = 0.82
      and (select f.data @> '{"days_exceeded": 11, "days_observed": 14, "idle_share": 0.82,
                              "threshold_seconds": 300}'
             from analyzer_finding f where f.n = 151)
     from busy),
  'pool-a queue exceeds 5 min in that window on 11 of last 14 weekdays; pool-b sits idle 82% of it');

-- --- waiver_cite and the test stages -----------------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 3
          and (select (data ->> 'waiver_count')::int = 3 from analyzer_finding where n = 161)
     from ouroboros.pr_waivers w
     join ouroboros.runs loop on loop.id = w.run_id
     join ouroboros.github_repos repo on repo.id = loop.github_repo_id and repo.name = 'helios-firmware'
    where w.reason ilike '%thermal%'
      and w.created_at >= now() - interval '60 days' and w.created_at < now() - interval '161 minutes'),
  '3 verification waivers in 60 days cite missing thermal coverage — the #482 waiver came after the run');

select pg_temp.must_hold(
  (select count(*) filter (where label = 'qemu_cortex_m3') = 214
      and count(*) filter (where label = 'qemu_cortex_m3' and status = 'failed'
                             and not exists (select 1 from analyzer_corpus twin
                                              where twin.commit_sha = c.commit_sha
                                                and twin.label = 'native_sim' and twin.status = 'failed')) = 0
      and count(*) filter (where label = 'HIL test rig' and status = 'failed'
                             and git_ref like 'refs/heads/gh-readonly-queue/%'
                             and exists (select 1 from analyzer_corpus twin
                                          where twin.commit_sha = c.commit_sha and twin.id <> c.id
                                            and twin.status = 'succeeded')
                             and not exists (select 1 from analyzer_corpus twin
                                              where twin.commit_sha = c.commit_sha and twin.id <> c.id
                                                and twin.status = 'failed')) = 9
      and count(*) filter (where label = 'HIL test rig' and status = 'failed') = 9
      and (select bool_and(data @> case n when 171 then '{"value": 0, "sample": 214}'::jsonb
                                          else '{"value": 9, "at_merge_gate": 9}'::jsonb end)
             from analyzer_finding where n in (171, 172))
     from analyzer_corpus c),
  'qemu_cortex_m3 caught 0 unique failures in 214 builds; HIL caught 9 — all at merge gates, each against a green native_sim and qemu run of the same commit');

-- --- the page's text ---------------------------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(s.kind || '|' || s.status || '|' || s.title || '|' || s.evidence_line || '|'
                    || s.confidence || '|' || coalesce(s.impact ->> 'estimate', '') || '|'
                    || s.needs_spike order by s.id)
          = array[
            'build_process|open|Split the test gate: native_sim every build, QEMU + HIL only before merge|qemu_cortex_m3 caught 0 unique failures in 214 builds; HIL caught 9 — all at merge gates|91|-220|false',
            'build_process|open|Re-warm ccache right after deps-refresh merges|cache hit rate drops 78%→31% for ~6h after every deps-refresh merge (14 occurrences)|88|-110|false',
            'build_process|open|Move forge-02 to pool-a during 14:00–16:00 UTC|pool-a queue exceeds 5 min in that window on 11 of last 14 weekdays; pool-b sits idle 82% of it|84|-240|false',
            'build_process|open|Link zephyr.elf incrementally (partial link cache)|link step grew from 18% to 42% of build time since v2.3 (LTO enabled)|72|-55|true',
            'workflow|open|standard-fix: run self-review BEFORE the build stage|34% of failed builds in standard-fix loops contained defects the later self-review flagged anyway — reordering catches them pre-build|89|-125|false',
            'workflow|open|Loops touching drivers/can/: add a ''flake-retry under load profile'' test stage|merges touching drivers/can are 3.1× more likely to flake the telemetry suite within 7 days (21 cases)|77|-1|false',
            'ticket_draft|drafted|Refactor tests/ota fixtures — shared setup times out under load|7.2% of OTA suite failures share one fixture timeout signature (31 builds)|86||false',
            'ticket_draft|drafted|Bump ccache 4.9 → 4.11 — upstream fixes the hash misses in our logs|cache-miss signature matches ccache issue #1412 in 118 builds|90||false',
            'ticket_draft|drafted|Add thermal chamber to rig helios-rig-02|3 verification waivers in 60 days cite missing thermal coverage|82||false',
            'ticket_draft|drafted|Delete 12 dead Kconfig options — never set in any build since '
              || to_char((now() at time zone 'UTC')::date - 90, 'FMMonth')
              || '|0 of 1,284 builds toggled them; 4 caused config-drift warnings|93||false']
     from ouroboros.analysis_suggestions s
    where s.last_run_id = '5eed0065-0000-4000-8000-000000000002'),
  'the six cards and BA-1…BA-4 read as mockup 18 prints them — titles, evidence lines, impacts, confidences and the spike flag');

-- The −1m 50s is the cache model's calibration applied, not a typed estimate.
select pg_temp.must_hold(
  (select (s.impact ->> 'estimate')::numeric = round(-168 * c.factor)
      and c.factor = round(-72 / -110.0, 4)
     from ouroboros.analysis_suggestions s
     join ouroboros.analyzer_calibration c on c.analyzer = 'cache_window'
                                          and c.organization_id = s.organization_id
    where s.id = '5eed0067-0000-4000-8000-000000000012'),
  'the re-warm card''s −1m 50s is its measured −168 s times the 0.6545 the ccache warm-up''s miss produced');

-- BV.4 (#513): every composed impact reconstructs from its basis, and every confidence from its
-- confidence_basis — the composer's arithmetic, stored, not typed.
select pg_temp.must_hold(
  (select bool_and((s.impact ->> 'estimate')::numeric
                     = round((s.impact #>> '{basis,raw}')::numeric
                             * (s.impact #>> '{basis,calibration,factor}')::numeric)
                   and s.impact #>> '{basis,formula}' like '% v1: %'
                   and s.impact #> '{basis,window}' = r.corpus_manifest -> 'window'
                   and (s.impact #>> '{basis,calibration,factor}')::numeric
                         = coalesce((select c.factor from ouroboros.analyzer_calibration c
                                      where c.organization_id = s.organization_id
                                        and c.repo_ref = s.repo_ref
                                        and c.analyzer = s.impact #>> '{basis,calibration,analyzer}'
                                        and c.impact_class = s.impact #>> '{basis,calibration,impact_class}'), 1))
            and count(*) = 6
     from ouroboros.analysis_suggestions s
     join ouroboros.analysis_runs r on r.id = s.last_run_id
    where s.last_run_id = '5eed0065-0000-4000-8000-000000000002' and s.impact is not null),
  'each card''s impact is its formula''s raw estimate times its model''s calibration factor (1 without one), over the run''s window');

select pg_temp.must_hold(
  (select bool_and(s.confidence = (s.confidence_basis ->> 'value')::integer
                   and s.confidence = round(100
                         * (1 - exp(-(s.confidence_basis #>> '{inputs,n}')::numeric
                                    / (s.confidence_basis #>> '{inputs,scale}')::numeric))
                         * (s.confidence_basis #>> '{inputs,stability}')::numeric
                         * (s.confidence_basis #>> '{inputs,effect}')::numeric))
            and count(*) = 10
     from ouroboros.analysis_suggestions s
    where s.last_run_id = '5eed0065-0000-4000-8000-000000000002'),
  'each of the ten confidences is round(100 × (1 − e^(−n/scale)) × stability × effect) over its stored inputs');

select pg_temp.must_hold(
  (select (f.data ->> 'slowdown_seconds')::int = 168 and f.data ->> 'trigger_title' = 'deps: refresh west manifest'
      and (q.data ->> 'queue_p95_seconds')::int > (q.data ->> 'threshold_seconds')::int
      and q.data ->> 'move_runner_id' = (select r.id::text from ouroboros.runners r
                                          where r.organization_id = f.organization_id and r.name = 'forge-02')
     from ouroboros.analysis_findings f, ouroboros.analysis_findings q
    where f.id = '5eed0066-0000-4000-8000-000000000141' and q.id = '5eed0066-0000-4000-8000-000000000151'),
  'the cache and queue findings carry the measured inputs their cards are composed from');

-- --- BA-1…BA-4 and est. total ~1.5 days -------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(d.local_key || '|' || upper(e.effort) order by d.local_key)
            = array['BA-1|M', 'BA-2|XS', 'BA-3|L', 'BA-4|S']
      and sum((e.breakdown ->> 'est_minutes')::numeric) / (24 * 60) = 1.5
      and bool_and(b.planner = 'analyzer-v1' and b.status = 'sized'
                   and d.push_state = 'pending' and d.title = s.title)
     from ouroboros.ticket_drafts d
     join ouroboros.draft_batches b on b.id = d.batch_id
     join ouroboros.issue_estimates e on e.draft_id = d.id
     join ouroboros.analysis_suggestions s on s.draft_batch_id = b.id and s.title = d.title
    where b.id = '5eed006a-0000-4000-8000-000000000001'),
  'BA-1 M · BA-2 XS · BA-3 L · BA-4 S, est. total 1.5 days of loop time — the estimator''s minutes summed, unpushed');

-- Each body is the one the composer writes (#514): the evidence line, one reference line per
-- distinct reference the cited findings carry, and the provenance line — because the
-- drafted-tickets card (#519) reads a draft's evidence back out of its body, and a push files it.
select pg_temp.must_hold(
  (select array_agg(listed.n order by d.local_key) = array[31, 118, 3, 5]::bigint[]
      and bool_and(listed.n = cited.n)
      and bool_and(starts_with(d.body, '**Evidence:** ' || s.evidence_line || E'\n\n**References:**\n- '))
      and bool_and(right(d.body, length(tail.line)) = tail.line)
     from ouroboros.ticket_drafts d
     join ouroboros.analysis_suggestions s
       on s.id = ('5eed0067-0000-4000-8000-' || lpad((20 + right(d.local_key, 1)::int)::text, 12, '0'))::uuid
    cross join lateral (select count(*) as n
                          from regexp_matches(d.body, '^- [a-z_]+ `[0-9a-f-]+`$', 'gn')) listed
    cross join lateral (select count(distinct ref) as n
                          from ouroboros.analysis_suggestion_findings l
                          join ouroboros.analysis_findings f on f.id = l.finding_id
                         cross join lateral jsonb_array_elements(f.evidence_refs) ref
                         where l.suggestion_id = s.id) cited
    cross join lateral (select E'\n\nDrafted by the Build Analyzer from suggestion `' || s.id::text
                               || '` (confidence ' || s.confidence::text || '%) over ' || s.repo_ref
                               || ', analysis run `' || s.last_run_id::text || '`.' as line) tail
    where d.batch_id = '5eed006a-0000-4000-8000-000000000001'),
  'each drafted ticket''s body carries its evidence line, every reference its findings cite — 31, 118, 3 and 5 — and the suggestion and run it came from');

-- --- predicted vs measured ---------------------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(s.title || '|' || ((now() at time zone 'UTC')::date - m.applied_on) || '|'
                    || (m.predicted ->> 'delta') || '|' || (m.measured ->> 'delta') || '|' || m.verdict
                    || '|' || coalesce(m.note, '') order by m.applied_at)
          = array['Test-suite split|37|-220|-235|delivered|',
                  'ccache warm-up|30|-110|-72|under|under-delivered — analyzer revised its cache model']
     from ouroboros.suggestion_measurements m
     join ouroboros.analysis_suggestions s on s.id = m.suggestion_id
    where m.id::text like '5eed0069-%'),
  'Test-suite split predicted −3m 40s, measured −3m 55s ✓; ccache warm-up −1m 50s, −1m 12s, under-delivered');

select pg_temp.must_hold(
  (select h.from_factor = 1 and h.to_factor = 0.6545
      and h.added_measurement_ids = array['5eed0069-0000-4000-8000-000000000002']::uuid[]
     from ouroboros.analyzer_calibration_history h
    where h.analyzer = 'cache_window' and h.impact_class = 'duration_delta'),
  'the analyzer revised its cache model: 1 → 0.6545, citing the measurement that moved it');

-- ===========================================================================
-- R__dev_seed_workspace_settings.sql — mockup 17's Settings page (#484, BQ.5)
-- ===========================================================================
--
-- Every card is asserted as the page would read it: the counts and ticks are computed here from
-- the rows (*Webhooks · 2 active*, *Stream to SIEM ✓*, the lock on PagerDuty), never read from a
-- stored literal, and every audit line's subject is required to exist. Times are checked against
-- the seed's own clock — the service key's *41s* is the one stamp written as `now()` minus a
-- constant, so `last_used_at + 41 s` is the moment the file ran, and Flyway runs a file in one
-- transaction, so every `now()` in it is that moment.

create temporary view settings_seed_clock as
  select token.last_used_at + interval '41 seconds' as seeded_at
    from ouroboros.service_tokens token
   where token.id = '5eed0072-0000-4000-8000-000000000001';

-- --- autonomy policies: policy v7, and a v6 one rule away --------------------------------------
select pg_temp.must_hold(
  (select handle.current_version = 7
          and (select array_agg(v.version order by v.version) = array[1, 2, 3, 4, 5, 6, 7]
                 from ouroboros.org_policy_versions v
                where v.organization_id = handle.organization_id)
     from ouroboros.org_policies handle
    where handle.organization_id = '5eed0001-0000-4000-8000-000000000001'),
  'acme-robotics is at policy v7, with a dense history v1 … v7 behind it');

select pg_temp.must_hold(
  (select array_agg(rule order by rule) = array['auto_merge']
     from ouroboros.org_policy_versions v6
     join ouroboros.org_policy_versions v7
       on v7.organization_id = v6.organization_id and v7.version = 7
     cross join lateral jsonb_object_keys(v7.document) rule
    where v6.organization_id = '5eed0001-0000-4000-8000-000000000001' and v6.version = 6
      and v6.document -> rule is distinct from v7.document -> rule)
  and (select (v6.document #> '{auto_merge,enabled}') = 'false'
              and (v7.document #> '{auto_merge,enabled}') = 'true'
              and v6.document #> '{auto_merge,conditions}' = v7.document #> '{auto_merge,conditions}'
         from ouroboros.org_policy_versions v6
         join ouroboros.org_policy_versions v7
           on v7.organization_id = v6.organization_id and v7.version = 7
        where v6.organization_id = '5eed0001-0000-4000-8000-000000000001' and v6.version = 6),
  'the history popover diffs v6 → v7 as one rule: auto-merge switched on, its conditions unchanged');

select pg_temp.must_hold(
  (select v7.document = '{"auto_merge":        {"enabled": true, "conditions": {"all": [{"effort_lte": "m"}, {"not": {"label": "refactor"}}]}},
                          "human_review":      {"enabled": true, "conditions": {"any": [{"label": "refactor"}, {"effort_gte": "l"}]}},
                          "protected_paths":   {"enabled": true, "conditions": {"path_globs": ["boot/**", "keys/**", ".github/**"]}},
                          "spend_guard":       {"enabled": true, "conditions": {"per_run_cap_cents": 250, "monthly_cap_cents": 60000}},
                          "dry_run_new_repos": {"enabled": true, "conditions": {"first_n_loops": 10}}}'::jsonb
     from ouroboros.org_policy_versions v7
    where v7.organization_id = '5eed0001-0000-4000-8000-000000000001' and v7.version = 7),
  'policy v7 carries the five mockup rules with their exact terms — effort ≤ M non-refactor, label:refactor OR effort ≥ L, boot/ keys/ .github/, $2.50/run and $600/provider, first 10 loops');

select pg_temp.must_hold(
  (select person."email" = 'ken@acme-robotics.dev' and v7.change_note = 'Enable auto-merge'
          and event.occurred_at = v7.published_at and event.actor_id = v7.published_by
          and event.detail = '{"version": 7, "previous_version": 6, "classification": "loosening", "changed_rules": "auto_merge", "loosening_rules": "auto_merge", "tightening_rules": "", "changes": "auto_merge:enabled", "change_note": "Enable auto-merge"}'::jsonb
     from ouroboros.org_policy_versions v7
     join ouroboros."user" person on person."id" = v7.published_by
     join ouroboros.audit_events event on event.id = '5eed0074-0000-4000-8000-000000000003'
    where v7.organization_id = '5eed0001-0000-4000-8000-000000000001' and v7.version = 7),
  'Ken published v7, and the audit line "Ken enabled auto-merge (policy v7)" is that publish — same person, same moment');

-- --- members: the five row classes ---------------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(person."email" || ':' || m."role" || ':'
                    || coalesce(cap.can_approve_loops::text, 'default') order by m."role" desc)
          = array['ken@acme-robotics.dev:owner:default',
                  'jorge@acme-robotics.dev:member:default',
                  'maya@acme-robotics.dev:admin:true']
     from ouroboros.member m
     join ouroboros."user" person on person."id" = m."userId"
     left join ouroboros.member_capabilities cap on cap.member_id = m."id"
    where m."organizationId" = '5eed0001-0000-4000-8000-000000000001'
      and person."email" like '%@acme-robotics.dev'),
  'the people: Ken the owner, Maya admin (Maintainer) with approve ✓ written down, Jorge a member (Viewer) on the role default');

select pg_temp.must_hold(
  (select account.name = 'devops-bot' and account.scopes = '["api.read", "farm.submit"]'::jsonb
          and account.disabled_at is null
          and (select count(*) = 1 from ouroboros.service_tokens t
                where t.service_account_id = account.id and t.revoked_at is null)
     from ouroboros.service_accounts account
    where account.organization_id = '5eed0001-0000-4000-8000-000000000001'),
  'the Service row: devops-bot, the only service account, holding one live key');

select pg_temp.must_hold(
  (select invite."email" = 'priya@acme.dev' and invite."role" = 'admin' and invite."status" = 'pending'
          and invite."createdAt" = clock.seeded_at - interval '2 hours'
          and invite."expiresAt" > invite."createdAt"
          and not exists (select 1 from ouroboros."user" u where u."email" = 'priya@acme.dev')
     from ouroboros.invitation invite, settings_seed_clock clock
    where invite."organizationId" = '5eed0001-0000-4000-8000-000000000001'),
  'the dimmed row: priya@acme.dev, a pending Maintainer invitation sent two hours before the seed ran, nobody yet');

-- --- the audit card: today's five lines, in the shared universe ------------------------------------
select pg_temp.must_hold(
  (select array_agg(event.action || ':' || event.actor_kind order by event.id)
          = array['pr_revision.pushed:bot', 'provider.rotated:human', 'policy.published:human',
                  'triage.waived:human', 'runner.marked_offline:system']
     from ouroboros.audit_events event
    where event.id::text like '5eed0074-%'),
  'five audit lines — push, rotation, policy, waiver, runner offline — across all three actor kinds: human, bot and system');

select pg_temp.must_hold(
  (select count(*) = 5 from ouroboros.audit_events event
     left join ouroboros.pr_revisions rev
       on event.subject_type = 'pr_revision' and rev.id::text = event.subject_id
      and rev.pushed_at = event.occurred_at and rev.revision_seq = 2
     left join ouroboros.pull_requests pr on pr.id = rev.pr_id and pr.external_number = 514
     left join ouroboros.provider_connections conn
       on event.subject_type = 'provider_connection' and conn.id::text = event.subject_id
      and conn.organization_id = event.organization_id and conn.kind = 'anthropic'
     left join ouroboros.org_policy_versions v7
       on event.subject_type = 'org_policy' and v7.organization_id = event.subject_id and v7.version = 7
     left join ouroboros.runs run
       on event.subject_type = 'run' and run.id::text = event.subject_id
      and run.organization_id = event.organization_id and run.pr_number = 509
     left join ouroboros.runners runner
       on event.subject_type = 'runner' and runner.id::text = event.subject_id
      and runner.organization_id = event.organization_id and runner.name = 'forge-03'
      and runner.status = 'offline' and event.occurred_at > runner.last_seen_at
    where event.id::text like '5eed0074-%'
      and coalesce(pr.id::text, conn.id::text, v7.organization_id, run.id::text, runner.id::text)
          is not null),
  'every line resolves: PR #514 rev 2 at its push, the Anthropic key, policy v7, run #471 (PR #509), and offline forge-03 after its last heartbeat');

select pg_temp.must_hold(
  (select bool_and(event.occurred_at <= clock.seeded_at
                   and event.occurred_at > clock.seeded_at - interval '3 hours')
     from ouroboros.audit_events event, settings_seed_clock clock
    where event.id::text like '5eed0074-%'),
  'all five happened in the three hours before the seed ran — the card''s today, never the future');

-- --- workspace card: retention ------------------------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(policy.data_class || '=' || policy.days order by policy.data_class)
          = array['artifacts=30', 'audit=400', 'build_logs=30', 'transcripts=30']
     from ouroboros.retention_policies policy
    where policy.organization_id = '5eed0001-0000-4000-8000-000000000001'),
  'retention is 30 days for transcripts, logs and artifacts and "retained 400d" for audit');

-- --- integrations: what is connected is what the rows say ------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 2 from ouroboros.webhook_endpoints e
    where e.organization_id = '5eed0001-0000-4000-8000-000000000001' and e.active),
  'Webhooks · 2 active — counted from the endpoints, not stored');

select pg_temp.must_hold(
  (select latest.status = 'succeeded'
     from ouroboros.webhook_endpoints siem
     cross join lateral (select d.status from ouroboros.webhook_deliveries d
                          where d.endpoint_id = siem.id
                          order by d.attempted_at desc, d.attempt desc limit 1) latest
    where siem.organization_id = '5eed0001-0000-4000-8000-000000000001'
      and siem.siem and siem.active and siem.event_families ? 'audit.*'),
  'Stream to SIEM ✓ — derived: the SIEM endpoint takes audit.* and its newest delivery succeeded');

select pg_temp.must_hold(
  (select count(*) filter (where d.status = 'failed') = 1
          and count(*) filter (where d.status = 'succeeded') = 6
     from ouroboros.webhook_deliveries d
    where d.organization_id = '5eed0001-0000-4000-8000-000000000001')
  and (select count(*) = 5 from ouroboros.webhook_deliveries d
         join ouroboros.audit_events event on event.id = d.event_id
        where d.event_type = 'audit.' || event.action),
  'the delivery log is not uniformly green — one 503, retried — and each of today''s audit lines reached the SIEM as audit.<action>');

-- Connected is `active`: the research seed's `Support` desk (#618) is a third source, `custom`
-- and `paused`, which nothing syncs and no tile counts.
select pg_temp.must_hold(
  (select array_agg(src.kind || ':' || src.status order by src.kind) filter (where src.status = 'active')
            = array['github:active', 'jira:active']
          and count(*) filter (where src.kind = 'linear') = 0
     from ouroboros.ticket_sources src
    where src.organization_id = '5eed0001-0000-4000-8000-000000000001'),
  'GitHub ✓ and Jira ✓ are the two connected sources, and no Linear source exists — its tile reads Connect');

-- --- notifications: the lock is derived, and Slack is absent ----------------------------------------
select pg_temp.must_hold(
  (select array_agg(r.kind || '|' || r.channel || '|' || r.delivering || '|' || coalesce(r.locked_reason, '')
                    || '|' || coalesce(r.config ->> 'time', '') order by r.kind)
          = array['daily_digest|email|true||09:00',
                  'loop_failures|pagerduty|false|connect PagerDuty first|',
                  'weekly_insights|email|true||09:00']
     from ouroboros.notification_routes_effective r
    -- The chat seed's five `custom:*` Slack routes (#534) are asserted in its own section.
    where r.organization_id = '5eed0001-0000-4000-8000-000000000001'
      and r.kind not like 'custom:%'),
  'daily digest 09:00 → email on, weekly insights → email on, loop failures → PagerDuty locked: "connect PagerDuty first"; no needs-you DM, since there is no Slack');

-- ===========================================================================
-- R__dev_seed_workspace_triage_inbox.sql — mockup 16's Needs-You inbox (#460, BM.4)
-- ===========================================================================
--
-- The page as it reads on a cold stack: three open cards whose facts are the rows their refs name,
-- five answers today, the week's arithmetic, and one snoozed and one expired row. Ages are checked
-- against the seed's own clock — the merge card is filed `now() − 8m`, and Flyway runs a file in
-- one transaction, so its created_at plus eight minutes is the moment every `now()` in it read.
-- The rules behind the rows (vocabularies, keys, tokens, exceptions, the oracle) are
-- tests/inbox-invariants.sql's.

create temporary view inbox_seed_clock as
  select item.created_at + interval '8 minutes' as seeded_at
    from ouroboros.decision_items item
   where item.id = '5eed0082-0000-4000-8000-000000000001';

-- --- exactly the rows the seed names, once each ------------------------------------------------
select pg_temp.must_hold(
  (select array[
     (select count(*) from ouroboros.tickets               where id::text like '5eed0079-%'),
     (select count(*) from ouroboros.run_files             where id::text like '5eed007a-%'),
     (select count(*) from ouroboros.guardrail_evaluations where id::text like '5eed007b-%'),
     (select count(*) from ouroboros.pull_requests         where id::text like '5eed007c-%'),
     (select count(*) from ouroboros.pr_revisions          where id::text like '5eed007d-%'),
     (select count(*) from ouroboros.pr_gate_definitions   where id::text like '5eed007e-%'),
     (select count(*) from ouroboros.pr_gate_results       where id::text like '5eed007f-%'),
     (select count(*) from ouroboros.pr_criteria           where id::text like '5eed0080-%'),
     (select count(*) from ouroboros.pr_criteria_evidence  where id::text like '5eed0081-%'),
     (select count(*) from ouroboros.decision_items        where id::text like '5eed0082-%'),
     (select count(*) from ouroboros.run_blocks            where id::text like '5eed0083-%'),
     (select count(*) from ouroboros.decision_resolutions  where item_id::text like '5eed0082-%'),
     (select count(*) from ouroboros.decision_snooze_events where item_id::text like '5eed0082-%'),
     -- Every decision row in the database is this seed's.
     (select count(*) from ouroboros.decision_items        where id::text not like '5eed0082-%')]
   = array[4, 9, 2, 1, 1, 14, 14, 3, 3, 16, 8, 11, 1, 0]::bigint[]),
  'the inbox seed wrote 4 tickets, 9 files, 1 stop and 1 warn-mode fail, PR #504 with 1 revision, 14 gates, 3 criteria, and 16 items, 8 blocks, 11 answers, 1 snooze — once');

-- V133 (#537): the database numbered them — the seed supplies no short number. Dense from 1,
-- whether the items were filed after V133 (the allocator) or were already there (its back-fill).
select pg_temp.must_hold(
  (select array_agg(item.short_seq order by item.short_seq)
            = (select array_agg(n) from generate_series(1, 16) n)
     from ouroboros.decision_items item
    where item.id::text like '5eed0082-%'),
  'the sixteen seeded decision items are q-1…q-16, each number once');

select pg_temp.must_hold(
  (select array_agg(t.external_key || ':' || t.state || ':' || t.sizing_status order by t.external_key)
          = array['#465:open:unsized', '#479:open:unsized', '#486:open:sized', '#490:open:needs_human']
          and bool_and(t.labels ? 'refactor') filter (where t.external_key = '#465')
     from ouroboros.tickets t
    where t.id::text like '5eed0079-%'),
  'the canonical twins of #465, #479, #486 and #490 are open, sized as their mirrors are, and #465 carries the refactor label');

-- --- the three cards, word for word ------------------------------------------------------------
select pg_temp.must_hold(
  (select array_agg(r.severity || ' | ' || r.question || ' | ' || r.why || ' | '
                    || array_to_string(r.tags, ',') || ' | '
                    || (select string_agg(ref ->> 'label', ' · ' order by ord)
                          from jsonb_array_elements(r.refs) with ordinality as x(ref, ord))
                    order by r.created_at desc)
          = array[
              'err | Approve merge for a refactor PR? | Policy: anything labeled refactor needs a human. 13/13 checks green, verification matrix all ✓, +214 −180 across 6 files. | refactor | loop #1830 · PR #504 · issue #465',
              'warn | Allow a one-time edit to a protected path? | Add OTA rollback on failed checksum wants to change 3 lines to boot/rollback_flag.c — a protected path. Diff is 3 lines, shown in the run console. |  | loop #1844 · issue #479 · boot/rollback_flag.c',
              'warn | Waive a claim the bench can''t verify? | “Flake must not reappear across temperature range” — the rig has no thermal chamber. Waiving annotates the PR publicly. | verification | PR #514']
     from ouroboros.decision_items_rendered r
    where r.status = 'open'
      and r.organization_id = '5eed0001-0000-4000-8000-000000000001'),
  'three open cards, newest first: the merge approval, the allow-once and the claim waiver, rendered from their facts');

select pg_temp.must_hold(
  (select array_agg(extract(epoch from clock.seeded_at - item.created_at)::integer
                    order by item.created_at desc) = array[480, 1260, 2040]
     from ouroboros.decision_items item, inbox_seed_clock clock
    where item.status = 'open'),
  'their ages are 8m, 21m and 34m counted from the load, not from a date');

select pg_temp.must_hold(
  (select count(*) = 3 from ouroboros.decision_items
    where organization_id = '5eed0001-0000-4000-8000-000000000001' and status = 'open'),
  'the sidebar pill counts three — the snoozed item is not one of them');

-- --- the merge card agrees with the PR page and the dashboard -----------------------------------
select pg_temp.must_hold(
  (select (item.payload ->> 'added')::integer = pr.additions
          and (item.payload ->> 'removed')::integer = pr.deletions
          and (item.payload ->> 'files')::integer = pr.changed_files
          and (pr.additions, pr.deletions, pr.changed_files) = (214, 180, 6)
          and (select (sum(f.additions), sum(f.deletions), count(*))
                 from ouroboros.run_files f where f.run_id = pr.run_id)
              = (pr.additions::bigint, pr.deletions::bigint, pr.changed_files::bigint)
     from ouroboros.decision_items item
     join ouroboros.pull_requests pr on item.refs @> jsonb_build_array(
                                          jsonb_build_object('type', 'pr', 'id', pr.id::text))
    where item.id = '5eed0082-0000-4000-8000-000000000001'),
  'the merge card''s +214 −180 across 6 files is PR #504''s head, and PR #504''s head is loop #1830''s change-set');

select pg_temp.must_hold(
  (select agg.required_count = run.checks_total and agg.green_count = run.checks_passed
          and (run.checks_passed, run.checks_total) = (13, 14)
          and (item.payload ->> 'checks_passed')::integer = agg.green_count
          and (item.payload ->> 'checks_total')::integer = agg.required_count - 1
          and not agg.merge_ready
     from ouroboros.decision_items item
     join ouroboros.pull_requests pr on pr.id = '5eed007c-0000-4000-8000-000000000504'
     join ouroboros.runs run         on run.id = pr.run_id
     join ouroboros.pr_revisions rev on rev.pr_id = pr.id and rev.revision_seq = 1
     cross join lateral ouroboros.pr_gate_aggregate(rev.id) agg
    where item.id = '5eed0082-0000-4000-8000-000000000001'),
  'PR #504 reads 13 of 14 green as the dashboard does, the pending one is the human approval, and the card counts the other 13/13');

select pg_temp.must_hold(
  (select count(*) = 3 and bool_and(c.status = 'verified')
     from ouroboros.pr_criteria c where c.pr_id = '5eed007c-0000-4000-8000-000000000504'),
  'the verification matrix is all ✓ — three claims, each verified against evidence');

-- --- every ref names a real row of acme-robotics -------------------------------------------------
select pg_temp.must_hold(
  (select bool_and(ouroboros.decision_ref_resolves(item.organization_id, ref)
                   and case ref ->> 'type'
                         when 'run' then exists (select 1 from ouroboros.runs r
                                                  where r.id = (ref ->> 'id')::uuid
                                                    and ref ->> 'label' = 'loop #' || r.loop_seq)
                         when 'pr' then exists (select 1 from ouroboros.pull_requests p
                                                 where p.id = (ref ->> 'id')::uuid
                                                   and ref ->> 'label' = 'PR #' || p.external_number)
                         when 'ticket' then exists (select 1 from ouroboros.tickets t
                                                     where t.id = (ref ->> 'id')::uuid
                                                       and ref ->> 'label' = 'issue ' || t.external_key)
                         else ref ->> 'id' = ref ->> 'label'
                       end)
     from ouroboros.decision_items item
     cross join lateral jsonb_array_elements(item.refs) ref
    where item.id::text like '5eed0082-%'),
  'every ref of every seeded item resolves, and its label is the natural key of the row it names');

-- --- Allow once has a stop to clear ---------------------------------------------------------------
select pg_temp.must_hold(
  (select stop.verdict = 'fail' and stop."check" = 'allowed_paths'
          and stop.evidence ->> 'path' = item.payload ->> 'path'
          and stop.evidence ->> 'path' like 'boot/%'
          and (select v.document #> '{protected_paths,conditions,path_globs}' ? 'boot/**'
                 from ouroboros.org_policy_versions v
                where v.organization_id = item.organization_id
                order by v.version desc limit 1)
          and latest.verdict = 'fail'
          and block.unblocked_at is null and block.blocked_at > stop.evaluated_at
          and not exists (select 1 from ouroboros.guardrail_exceptions e where e.run_id = stop.run_id)
     from ouroboros.decision_items item
     join ouroboros.guardrail_evaluations stop on stop.id = '5eed007b-0000-4000-8000-000479000001'
     join ouroboros.v_run_guardrails_latest latest
       on latest.run_id = stop.run_id and latest."check" = 'allowed_paths'
     join ouroboros.run_blocks block on block.decision_item_id = item.id and block.run_id = stop.run_id
    where item.id = '5eed0082-0000-4000-8000-000000000002'),
  'loop #1844''s latest allowed_paths verdict is the fail on boot/rollback_flag.c that policy v7 protects, it is blocked on the card, and no exception has been granted yet');

-- --- resolved today · 5, one of them a policy's ---------------------------------------------------
select pg_temp.must_hold(
  (select count(*) = 11
          and count(*) filter (where (r.resolved_at at time zone 'UTC')::date
                                     = (clock.seeded_at at time zone 'UTC')::date) >= 5
          and bool_and(r.resolved_at <= clock.seeded_at)
     from ouroboros.decision_resolutions r, inbox_seed_clock clock
    where r.organization_id = '5eed0001-0000-4000-8000-000000000001'),
  'eleven answers this week, at least five of them today (exactly five unless the stack started on a Monday), none after the load');

select pg_temp.must_hold(
  (select r.resolver = 'policy' and r.resolved_by_policy = 'auto_accept_resize'
          and r.resolved_by_user is null and r.channel = 'api' and r.action_id = 'accept_resize'
          and exists (select 1 from ouroboros.org_policy_versions v
                       where v.organization_id = r.organization_id
                         and v.version = (r.outcome ->> 'org_policy_version')::integer)
          and item.payload = '{"ticket_key": "#486", "from_effort": "L", "to_effort": "M", "confidence": 82}'
     from ouroboros.decision_resolutions r
     join ouroboros.decision_items item on item.id = r.item_id
    where item.id = '5eed0082-0000-4000-8000-000000000101'),
  'the estimator re-size of #486 L→M was auto-accepted by policy over the API, and its policy ref names a published policy version');

select pg_temp.must_hold(
  (select r.resolver = 'human' and person.email = 'ken@acme-robotics.dev' and r.channel = 'web'
          and r.action_id = 'approve_split' and item.payload ->> 'draft_count' = '6'
          and item.refs @> jsonb_build_array(jsonb_build_object('type', 'ticket', 'label', 'issue #490'))
     from ouroboros.decision_resolutions r
     join ouroboros.decision_items item on item.id = r.item_id
     join ouroboros."user" person      on person."id" = r.resolved_by_user
    where item.id = '5eed0082-0000-4000-8000-000000000102'),
  'Ken approved splitting #490 into 6 tickets, on the web');

-- --- this week: 11 decisions · median 41s · never longer than 6m ----------------------------------
select pg_temp.must_hold(
  (select w.decisions = 11 and w.median_answer_latency = interval '41 seconds'
          and w.max_loop_wait = interval '6 minutes' and w.policy_resolutions = 1
     from ouroboros.decision_metrics_weekly w, inbox_seed_clock clock
    where w.organization_id = '5eed0001-0000-4000-8000-000000000001'
      and w.week = (date_trunc('week', clock.seeded_at at time zone 'UTC'))::date),
  'the stat card computes to 11 decisions · median 41s · loops never waited longer than 6m');

-- --- the state-coverage rows ------------------------------------------------------------------------
select pg_temp.must_hold(
  (select item.status = 'snoozed' and item.kind_id = 'fact_review'
          and item.snoozed_until > clock.seeded_at
          and event.scope = 'item' and event."until" = item.snoozed_until
          and event.actor = item.snoozed_by
     from ouroboros.decision_items item
     join ouroboros.decision_snooze_events event on event.item_id = item.id,
          inbox_seed_clock clock
    where item.id = '5eed0082-0000-4000-8000-000000000201'),
  'one snoozed item — the proposed k_msgq fact — hidden until after the load, with the event that snoozed it');

select pg_temp.must_hold(
  (select count(*) filter (where item.status = 'expired') = 1
          and count(*) filter (where r.channel = 'email') = 1
     from ouroboros.decision_items item
     left join ouroboros.decision_resolutions r on r.item_id = item.id
    where item.id::text like '5eed0082-%'),
  'one expired item, and one answer that came in by email');

-- ===========================================================================
-- R__dev_seed_research.sql — RS-127's citation ledger and brief (#609, CK.2)
-- ===========================================================================
--
-- Mockup 22's sources card and brief, read back from the rows: `44 sources` counted, the five
-- featured citations verbatim as the card prints them (scheme dropped; the git locator rendered
-- `repo @ sha · path`), the numbers dense, and every finding of the brief cited.
select pg_temp.must_hold(
  (select inv.display_id = 'RS-127' and inv.status = 'brief_ready' and inv.depth = 'deep_dive'
          and kind.slug = 'gap_analysis'
          and (select count(*) from ouroboros.source_records s where s.investigation_id = inv.id) = 44
     from ouroboros.investigations inv
     join ouroboros.investigation_kinds kind on kind.id = inv.kind_id
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'
    where inv.seq = 127),
  'RS-127 is acme-robotics'' finished deep-dive gap analysis — 44 sources, counted');

select pg_temp.must_hold(
  (select array_agg(coalesce('[' || s.cite_key || ']', '[' || lpad(s.cite_no::text, 2, '0') || ']')
                    || '  ' || s.title || '  '
                    || case when s.kind = 'code'
                            then regexp_replace(s.locator, '^git://([^@]+)@([0-9a-f]+)/([^#]+)(#.*)?$', '\1 @ \2 · \3')
                            else regexp_replace(s.locator, '^https?://', '') end
                    order by s.cite_no)
          = array['[07]  Skylink S4 docking module — teardown & sensor BOM  droneanalysts.example.com/s4-teardown',
                  '[12]  Skylink firmware 6.2 release notes — "gust-adaptive final approach"  skylink.example.com/releases/6.2',
                  '[19]  Churn interviews Q2 — 9 of 14 cite docking reliability  issue-index://support/churn-2026-q2',
                  '[31]  "MPC for precision landing in turbulent flow" — conf. paper  arxiv.example.org/abs/2605.11423',
                  '[git]  dock_ctrl.c blame — gains last tuned 14 months ago  helios-firmware @ 8c1b2e4 · src/dock/dock_ctrl.c']
     from ouroboros.source_records s
     join ouroboros.investigations inv on inv.id = s.investigation_id and inv.seq = 127
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'
    where s.cite_no in (7, 12, 19, 31) or s.cite_key = 'git'),
  'the sources card reproduces mockup 22''s five citations verbatim, the two internal URIs included');

select pg_temp.must_hold(
  (select array_agg(s.cite_no order by s.cite_no) = array(select generate_series(1, 44))
          and bool_and(ouroboros.source_locator_valid(s.kind, s.locator))
          and bool_and(s.content_hash = 'sha256:' || encode(sha256(convert_to(s.excerpt, 'UTF8')), 'hex'))
     from ouroboros.source_records s
     join ouroboros.investigations inv on inv.id = s.investigation_id and inv.seq = 127
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'),
  'RS-127''s cite numbers are dense, 1…44, and every seeded locator and hash is well-formed');

select pg_temp.must_hold(
  (select array_agg(c.span_ref || ':' || (select string_agg(coalesce('[' || s.cite_key || ']',
                                                                      '[' || lpad(s.cite_no::text, 2, '0') || ']'),
                                                             '' order by s.cite_no)
                                             from ouroboros.brief_claim_sources l
                                             join ouroboros.source_records s on s.id = l.source_id
                                            where l.claim_id = c.id)
                    order by array_position(ouroboros.brief_body_claim_refs(b.body), c.span_ref))
          = array['sensors-match:[07]', 'control-mpc:[12][31]', 'pid-fixed-gains:[git]', 'abort-gives-up:[19]']
          and bool_and(c.claim_type = 'finding')
          and max(b.version) = 1
     from ouroboros.brief_claims c
     join ouroboros.briefs b on b.id = c.brief_id
     join ouroboros.investigations inv on inv.id = b.investigation_id and inv.seq = 127
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'),
  'the brief''s findings carry the mockup''s markers in reading order: [07] · [12][31] · [git] · [19]');

-- The discipline, asked of every seeded row rather than trusted to the commit-time trigger: a seed
-- that bypassed it would leave an uncited finding here.
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.brief_claims c
    where c.claim_type = 'finding'
      and not exists (select 1 from ouroboros.brief_claim_sources l where l.claim_id = c.id)),
  'no seeded finding claim is uncited');

-- RS-127's estimate and its reconciliation (#622, CM.3). The composer's `est. 40–60 sources · ~$6`
-- is stored as the calibration-v1 estimate RS-127 was started under, and V109's outcome row
-- compares it with what it used — 44 sources and 612¢, both inside — by generated verdict.
select pg_temp.must_hold(
  (select inv.estimate = '{"sources": {"min": 40, "max": 60}, "cost_cents": {"min": 522, "max": 687}}'::jsonb
          and inv.estimate_calibration_version = 1
          and (inv.estimate #>> '{cost_cents,min}')::int + (inv.estimate #>> '{cost_cents,max}')::int
                between 1100 and 1299  -- midpoint rounds to ~$6
     from ouroboros.investigations inv
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'
    where inv.seq = 127),
  'RS-127 stores the calibration-v1 estimate est. 40–60 sources · ~$6');

select pg_temp.must_hold(
  (select o.calibration_version = 1 and o.depth = 'deep_dive'
          and o.tools_enabled = '["web", "competitor", "code", "tickets", "telemetry"]'::jsonb
          and o.alias = 'researcher-long-ctx'
          and (o.estimated_sources_min, o.estimated_sources_max) = (40, 60)
          and (o.estimated_cost_cents_min, o.estimated_cost_cents_max) = (522, 687)
          and (o.actual_sources, o.actual_spend_cents) = (44, 612)
          and o.sources_within_estimate and o.cost_within_estimate
     from ouroboros.investigation_estimate_outcomes o
     join ouroboros.investigations inv on inv.id = o.investigation_id and inv.seq = 127
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics')
   and (select count(*) = 1 from ouroboros.investigation_estimate_outcomes),
  'RS-127''s outcome is recorded once: 44 sources and 612¢ against 40–60 and 522–687¢, both within');

-- ===========================================================================
-- Copilot messages carry no fabricated cost (#555, CC.1)
-- ===========================================================================
--
-- *"cost_cents is null for unpriced exchanges, and a probe asserts no seeded or fixture message
-- carries a fabricated cost."* V107's CHECKs refuse a cost on a user message or on an exchange
-- with no token counts; this asks the same of every row a seed left, so a seed that bypassed the
-- constraints — or a later one that copies a demo figure in — fails here by name. CC.4 (#558)
-- seeds mockup 20's exchange, so the probe reads its three costed replies.
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.copilot_messages
    where cost_cents is not null
      and (role <> 'copilot' or tokens_in is null or tokens_out is null)),
  'no seeded copilot message carries a cost for an exchange nothing was metered for');

-- ===========================================================================
-- Every seeded draft agrees with its operation log (#556, CC.2)
-- ===========================================================================
--
-- The consistency probe over the seeded database: any workflow whose draft carries an operation
-- log must replay to it exactly. CC.4 (#558) seeds mockup 20's v0.3 draft and its batches, and
-- it is the only seeded draft with a log.
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.workflow_draft_replay_mismatches),
  'every seeded draft with an operation log replays from its base to exactly the stored draft');

select pg_temp.must_hold(
  (select bool_and(w.draft_rev = 0
                   and w.provenance_summary = '{"canvas": 0, "code": 0, "copilot": 0, "suggestion": 0}')
     from ouroboros.workflows w
    where w.slug <> 'security-patch' or w.organization_id <> (select "id" from ouroboros.organization where "slug" = 'acme-robotics'))
   and (select w.draft_rev = 3
               and w.provenance_summary = '{"canvas": 1, "code": 0, "copilot": 2, "suggestion": 0}'
          from ouroboros.workflows w
          join ouroboros.organization org on org."id" = w.organization_id and org."slug" = 'acme-robotics'
         where w.slug = 'security-patch'),
  'only mockup 20''s security-patch draft carries a log — v0.3, the author''s batch and two copilot batches (#558)');

-- ===========================================================================
-- R__dev_seed_workspace_copilot.sql — mockup 20 from the rows (#558, CC.4)
-- ===========================================================================
--
-- The page renders from seeds alone: the conversation, the stage list, the dry-run card, the
-- suggestions and the history line — each read back from what the rows hold, never a literal.

-- The conversation: six messages, both chips answered, one bounced operation, every reply costed.
select pg_temp.must_hold(
  (select array_agg(m.role || ':' || left(m.body, 24) order by m.seq)
          = array['user:Create a workflow for se', 'copilot:Drafted security-patch —',
                  'user:label security. yes. als', 'copilot:Added a $5/run spend gua',
                  'user:dry run #489', 'copilot:Dry run finished — 2m 41']
          and (select array_agg(q ->> 'selected' order by o)
                 from ouroboros.copilot_messages c,
                      jsonb_array_elements(c.choices) with ordinality as x(q, o)
                where c.session_id = s.id and c.seq = 2) = array['label:security', 'Yes']
          and (select count(*) = 1 from ouroboros.copilot_messages c,
                      jsonb_array_elements(c.tool_trace -> 'operations') op
                where c.session_id = s.id and op ->> 'outcome' = 'bounced')
          and bool_and(m.role = 'user' or m.cost_cents is not null)
     from ouroboros.copilot_sessions s
     join ouroboros.copilot_messages m on m.session_id = s.id
     join ouroboros.workflows wf on wf.id = s.workflow_id and wf.slug = 'security-patch'
     join ouroboros.organization org on org."id" = s.organization_id and org."slug" = 'acme-robotics'
    group by s.id),
  'the conversation reads as mockup 20 draws it — six messages, both chips answered, one bounced edge, every reply costed');

-- The stage list: ten nodes, nine rows (review ×2), exploit-verify alone added by copilot, and the
-- history line's v0.3 · 2 copilot edits.
select pg_temp.must_hold(
  (select count(*) = 10 and count(distinct n ->> 'title') = 9
          and (select array_agg(p.node_id) from ouroboros.workflow_draft_node_provenance p
                where p.workflow_id = wf.id and p.provenance = 'copilot') = array['exploit-verify']
          and 'v' || coalesce(wf.current_version, 0) || '.' || wf.draft_rev = 'v0.3'
          and (wf.provenance_summary ->> 'copilot')::int = 2
     from ouroboros.workflows wf
     join ouroboros.organization org on org."id" = wf.organization_id and org."slug" = 'acme-robotics'
     join ouroboros.workflow_versions v on v.workflow_id = wf.id and v.version is null,
          jsonb_array_elements(v.definition -> 'nodes') n
    where wf.slug = 'security-patch'
    group by wf.id, wf.current_version, wf.draft_rev, wf.provenance_summary),
  'the draft is v0.3 (2 copilot edits applied): nine rows over ten stages, exploit-verify the copilot''s');

-- The dry-run card: #489 from the shared universe, seven rows with their how labels, the diff,
-- 2m 41s, $0.31, guards clean, and the history line's one dry run.
select pg_temp.must_hold(
  (select t.external_key = '#489' and t.title = mirror.title
          and r.status = 'complete' and r.duration_ms = 161000 and r.cost_cents = 31 and r.guards_clean
          and (select array_agg(st.display_name || ':' || st.verdict || ':'
                                || coalesce(ouroboros.dry_run_stage_how_label(st.how, st.metrics), st.how) order by st.seq)
                 from ouroboros.dry_run_stages st where st.dry_run_id = r.id)
              = array['analyze:ok:llm', 'plan:ok:llm', 'implement:ok:simulated',
                      'build:ok:replayed from history', 'exploit-verify:skipped:skipped',
                      'review ×2:ok:llm', 'open PR:not_reached:deterministic']
          and (select a.path_summary = '[{"path": "drivers/can/arbitration.c", "added": 41, "removed": 9}]'
                 from ouroboros.dry_run_artifacts a where a.dry_run_id = r.id and a.kind = 'overlay_diff')
          and (select count(*) = 1 from ouroboros.dry_runs h where h.workflow_id = r.workflow_id)
     from ouroboros.dry_runs r
     join ouroboros.tickets t on t.id = r.ticket_id
     join ouroboros.github_issues mirror on mirror.organization_id = t.organization_id and mirror.number = 489
                                        and mirror.title = t.title
     join ouroboros.workflows wf on wf.id = r.workflow_id and wf.slug = 'security-patch'),
  'the dry-run card reads #489''s run as mockup 20 draws it — rows, diff, 2m 41s, $0.31, guards clean, history: 1 dry run');

-- The build row is replayed from the farm's own history (#561, CD.3): the stored estimate, sample,
-- spread, window and class are V121's functions over the builds similar to the draft's `build`
-- stage — pool-a's executor, image and default command, on helios-firmware — in the policy's window
-- ending when the dry run started. Nothing in the row is typed, so it cannot drift from the
-- estimator; and the seeded history is enough to say a number.
select pg_temp.must_hold(
  (select st.metrics = jsonb_build_object(
                         'estimate_ms', s.median_ms, 'spread_ms', s.spread_ms,
                         'sample_count', s.sample_count, 'window_days', policy.window_days,
                         'similarity_class', ouroboros.build_similarity_class(
                            pool.name, repo.name, pool.executor, pool.image, pool.default_command))
          and st.note = ouroboros.replay_estimate_note('build', s.median_ms, s.sample_count, s.spread_ms)
          and s.sample_count >= policy.sample_floor
          and st.metrics ->> 'similarity_class'
              = 'pool-a · helios-firmware · container · ghcr.io/acme-robotics/zephyr-sdk · west build -b helios_mainboard app'
          and st.note ~ '^est\. [0-9]+m [0-9]{2}s \([0-9]+ similar builds, ±[0-9]+s\)$'
     from ouroboros.dry_run_stages st
     join ouroboros.dry_runs r on r.id = st.dry_run_id
     join ouroboros.workflows wf on wf.id = r.workflow_id and wf.slug = 'security-patch'
     join ouroboros.github_orgs gh on gh.organization_id = r.organization_id and gh.login = 'acme-robotics'
     join ouroboros.github_repos repo on repo.org_id = gh.id and repo.name = 'helios-firmware'
     join ouroboros.runner_pools pool on pool.organization_id = r.organization_id and pool.name = 'pool-a'
     cross join ouroboros.replay_estimate_policy() policy
     cross join lateral ouroboros.build_replay_sample(r.organization_id, repo.id, pool.id, pool.executor,
                                                      pool.image, pool.default_command, r.started_at,
                                                      policy.window_days) s
    where st.stage_key = 'build' and st.how = 'replayed'),
  'the dry run''s build row is the replay estimator''s arithmetic over the seeded farm history — est. Nm SSs (n similar builds, ±Ns), its window and its class — and no figure in it is typed');

-- The figure class mockup 20 draws (`est. 4m 02s (214 similar builds, ±20s)`): a median of a few
-- minutes over a couple of hundred builds, with a spread of some tens of seconds.
select pg_temp.must_hold(
  (select (st.metrics ->> 'estimate_ms')::bigint between 180000 and 300000
          and (st.metrics ->> 'sample_count')::bigint between 150 and 300
          and (st.metrics ->> 'spread_ms')::bigint between 5000 and 60000
     from ouroboros.dry_run_stages st
     join ouroboros.dry_runs r on r.id = st.dry_run_id
     join ouroboros.workflows wf on wf.id = r.workflow_id and wf.slug = 'security-patch'
    where st.stage_key = 'build'),
  'the seeded build estimate is in the mockup''s figure class: three to five minutes, a couple of hundred similar builds, tens of seconds of spread');

-- Test history in the seed is too thin to estimate from — which is the designed fallback, not a
-- gap: the estimator finds no measured test run for helios-firmware and says so.
select pg_temp.must_hold(
  (select s.sample_count < policy.sample_floor
     from ouroboros.organization org
     join ouroboros.github_orgs gh on gh.organization_id = org."id" and gh.login = 'acme-robotics'
     join ouroboros.github_repos repo on repo.org_id = gh.id and repo.name = 'helios-firmware'
     cross join ouroboros.replay_estimate_policy() policy
     cross join lateral ouroboros.test_replay_sample(org."id", repo.id, null, now(), policy.window_days) s
    where org."slug" = 'acme-robotics'),
  'the seeded test history is below the sample floor, so a test estimate on the seeded stack is the honest insufficient-history answer');

-- The suggestions: 93% and 81%, both rules, both with a basis; the 81% basis equals the replays.
select pg_temp.must_hold(
  (select array_agg(s.rule_id || ':' || s.confidence order by s.confidence desc)
          = array['skipped-nothing-to-do:93', 'reviewer-disagreement:81']
          and bool_and(s.source = 'rule' and s.status = 'open'
                       and ouroboros.dry_run_confidence_basis_valid(s.confidence_basis))
     from ouroboros.dry_run_suggestions s
     join ouroboros.dry_runs r on r.id = s.dry_run_id
     join ouroboros.workflows wf on wf.id = r.workflow_id and wf.slug = 'security-patch')
   and (select (s.confidence_basis #>> '{inputs,pairs}')::int = count(p.*)
               and (s.confidence_basis #>> '{inputs,style_disagreements}')::int
                   = count(p.*) filter (where p.disagreement_class = 'style')
          from ouroboros.dry_run_suggestions s
          join ouroboros.review_replay_pairs p
            on p.replay_set = (s.confidence_basis #>> '{inputs,replay_set}')::uuid
         where s.rule_id = 'reviewer-disagreement'
         group by s.id, s.confidence_basis),
  'both suggestions are rules with a confidence basis, and the 81% basis is the seeded replays — 6 of 10');

-- CD.5 (#563): the skipped row says why as a value, and each suggestion's confidence is its
-- basis's own arithmetic — rule strength x sample adequacy — not a typed figure.
select pg_temp.must_hold(
  (select count(*) = 1 and bool_and(st.stage_key = 'exploit-verify' and st.skip_kind = 'nothing_to_do'
                                    and st.skip_input = 'cve')
     from ouroboros.dry_run_stages st
     join ouroboros.dry_runs r on r.id = st.dry_run_id
     join ouroboros.workflows wf on wf.id = r.workflow_id and wf.slug = 'security-patch'
    where st.verdict = 'skipped')
  and (select count(*) = 2
              and bool_and(s.confidence_basis ->> 'method' = 'rule_strength_x_sample_adequacy'
                           and s.confidence = round((s.confidence_basis #>> '{inputs,rule_strength}')::numeric
                                                    * (s.confidence_basis #>> '{inputs,sample_adequacy}')::numeric
                                                    * 100)
                           and s.confidence_basis #>> '{inputs,rule}' = s.rule_id
                           and s.evidence <> '{}'::jsonb)
         from ouroboros.dry_run_suggestions s
         join ouroboros.dry_runs r on r.id = s.dry_run_id
         join ouroboros.workflows wf on wf.id = r.workflow_id and wf.slug = 'security-patch'),
  'the seeded skip names its kind and missing input, and each seeded confidence is rule strength x sample adequacy from its own basis');

-- ===========================================================================
-- Dry runs stay out of the run plane, and say what they rest on (#557, CC.3)
-- ===========================================================================
--
-- The W4 isolation probe over the seeded database — every migration and every seeded view in
-- place: no foreign key joins a dry_run* table to the run plane, and no view reads from both.
-- And the honesty probes over whatever dry runs exist: no replayed row without a sample count,
-- and no cost of 0 on a run that metered nothing. CC.4 (#558) seeds mockup 20's dry run.
select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.dry_run_isolation_violations),
  'no seeded foreign key or view couples the dry-run domain to the run plane');

select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.dry_run_stages
    where how = 'replayed' and not (metrics ? 'sample_count')),
  'no replayed dry-run row exists without the sample count its estimate rests on');

select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.dry_run_stages
    where how = 'replayed'
      and ((metrics ? 'estimate_ms') = (metrics ? 'insufficient_history')
           or not (metrics ? 'window_days'))),
  'every replayed dry-run row says a number or says insufficient history — never both, never neither — and names the window it read (#561)');

select pg_temp.must_hold(
  (select count(*) = 0 from ouroboros.dry_runs where cost_cents = 0 and tokens is null),
  'no seeded dry run carries a fabricated zero cost for a run nothing was metered for');

-- ===========================================================================
-- R__dev_seed_workspace_research.sql — the rest of mockup 22, from seeds alone (#613, CK.6)
-- ===========================================================================
--
-- Every region of the Research page, read back as the page reads it — and every number computed
-- from rows: `4 active · 23 this quarter`, `18` / `9` / `312` / `44 sources`, `4 rivals watched`,
-- `6 issues · 2 milestones`, `1/3 done`. Nothing in the seed is a stored total.

-- The four kinds, with their playbooks (V106 gives every workspace them).
select pg_temp.must_hold(
  (select array_agg(k.slug || ':' || (k.playbook -> 'deliverables')::text order by k.slug)
          = array['bug_root_cause:["brief", "fix_draft"]', 'gap_analysis:["brief", "matrix"]',
                  'regression_forensics:["brief", "fix_draft"]', 'roadmap_improvements:["brief", "roadmap_doc"]']
     from ouroboros.investigation_kinds k
     join ouroboros.organization org on org."id" = k.organization_id and org."slug" = 'acme-robotics'),
  'the four investigation kinds carry their playbooks'' deliverable sets');

-- The card head, computed: this quarter by created_at, active as not failed or cancelled.
select pg_temp.must_hold(
  (select count(*) filter (where inv.created_at >= date_trunc('quarter', now())) = 23
          and count(*) filter (where inv.created_at >= date_trunc('quarter', now())
                                 and inv.status not in ('failed', 'cancelled')) = 4
     from ouroboros.investigations inv
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'),
  'the investigations card head computes to 4 active · 23 this quarter');

select pg_temp.must_hold(
  (select array_agg(inv.display_id order by inv.seq) = array(select 'RS-' || n from generate_series(101, 127) n)
     from ouroboros.investigations inv
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'),
  'RS-101…RS-127 are dense — no gap in the workspace''s investigation numbers');

-- The four rows: kind, status, source count — counted.
select pg_temp.must_hold(
  (select array_agg(inv.display_id || ' ' || kind.tint_key || ' ' || inv.status || ' '
                    || (select count(*) from ouroboros.source_records s where s.investigation_id = inv.id)
                    order by inv.seq)
          = array['RS-118 bug brief_ready 18', 'RS-121 reg queued 9', 'RS-124 road issues_filed 312',
                  'RS-127 gap brief_ready 44']
     from ouroboros.investigations inv
     join ouroboros.investigation_kinds kind on kind.id = inv.kind_id
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'
    where inv.created_at >= date_trunc('quarter', now()) and inv.status not in ('failed', 'cancelled')),
  'the four active rows are RS-118 · RS-121 · RS-124 · RS-127 with 18 · 9 · 312 · 44 sources');

-- RS-124's ledger at scale: 312 ticket-kind records, numbered densely, seven themes.
select pg_temp.must_hold(
  (select array_agg(s.cite_no order by s.cite_no) = array(select generate_series(1, 312))
          and bool_and(s.kind = 'ticket' and ouroboros.source_locator_valid(s.kind, s.locator))
          and count(distinct s.meta ->> 'theme') = 7
     from ouroboros.source_records s
     join ouroboros.investigations inv on inv.id = s.investigation_id and inv.seq = 124
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'),
  'RS-124''s 312 sources are compact ticket records, numbered 1…312, clustered into 7 themes');

-- RS-121's evidence is the failing HIL measurement the test-results seed recorded.
select pg_temp.must_hold(
  (select m.metric = 'overshoot_pct' and m.verdict = 'fail'
          and suite.test_run_id = (s.meta ->> 'test_run_id')::uuid
     from ouroboros.source_records s
     join ouroboros.investigations inv on inv.id = s.investigation_id and inv.seq = 121
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'
     join ouroboros.hil_measurements m on m.id = (s.meta ->> 'hil_measurement_id')::uuid
     join ouroboros.test_cases tc on tc.id = m.test_case_id
     join ouroboros.test_suites suite on suite.id = tc.test_suite_id
    where s.cite_no = 1),
  'RS-121''s evidence → is the failing HIL overshoot measurement and its test run');

-- RS-118's deliverable is a fix draft with a repro test; RS-124's are the batch and the doc.
select pg_temp.must_hold(
  (select d.push_state = 'pending' and d.body like '%repro test%'
     from ouroboros.briefs b
     join ouroboros.investigations inv on inv.id = b.investigation_id and inv.seq = 118
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'
     join ouroboros.ticket_drafts d on d.id = (b.deliverables ->> 'fix_draft')::uuid)
  and (select doc.investigation_id = inv.id and batch.status = 'pushed'
         from ouroboros.briefs b
         join ouroboros.investigations inv on inv.id = b.investigation_id and inv.seq = 124
         join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'
         join ouroboros.roadmap_docs doc on doc.id = (b.deliverables ->> 'roadmap_doc')::uuid
         join ouroboros.draft_batches batch on batch.id = (b.deliverables ->> 'draft_batch')::uuid),
  'RS-118 delivers a fix draft with a repro test; RS-124 delivers its pushed batch and ROADMAP.md');

-- The capability matrix, cell by cell, with the honest unknown and the cited rest.
select pg_temp.must_hold(
  (select array_agg(r.capability || ': ' || (
            select string_agg(c.status || coalesce(' (' || c.note || ')', ''), ' | '
                              order by coalesce(array_position(m.rivals, c.competitor_id), 0))
              from ouroboros.matrix_cells c where c.row_id = r.id) || ' → ' || upper(r.gap_severity)
          order by r.sort_order)
          = array['Docking in >8 m/s gusts: partial | shipping | partial | none → HIGH',
                  'Visual-inertial approach (no beacon): none | shipping | shipping | partial (beta) → HIGH',
                  'Abort & retry recovery logic: partial | shipping | partial | none → MED',
                  'OTA resilience (A/B + rollback): wip (in flight) | shipping | none | none → WIP',
                  'Recovery beacon over BLE: shipping | none | unknown | none → LEAD']
     from ouroboros.capability_matrices m
     join ouroboros.matrix_rows r on r.matrix_id = m.id
     join ouroboros.investigations inv on inv.id = m.investigation_id and inv.seq = 127
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'),
  'the capability matrix reproduces mockup 22 — five rows × Helios · Skylink · AeroMesh · Novum, gaps HIGH · HIGH · MED · WIP · LEAD');

select pg_temp.must_hold(
  (select count(*) filter (where c.status = 'unknown') = 1
          and bool_and(c.status = 'unknown'
                       or exists (select 1 from ouroboros.matrix_cell_sources l where l.cell_id = c.id))
          and bool_and(c.status <> 'unknown'
                       or not exists (select 1 from ouroboros.matrix_cell_sources l where l.cell_id = c.id))
     from ouroboros.matrix_cells c
     join ouroboros.investigations inv on inv.id = c.investigation_id and inv.seq = 127
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'),
  'every matrix cell but the one honest ? unknown cites RS-127''s ledger');

-- RS-127's matrix input (#621): the deliverable input the matrix is built from — the same cells
-- as the matrix, the proposed gaps the severity rule takes, and the epic and ticket stubs behind
-- the card's "Proposed from gaps" chips.
select pg_temp.must_hold(
  (select d.payload ->> 'title' = 'Autonomous docking vs. the field'
          and d.payload ->> 'us' = 'Helios'
          and d.payload -> 'rivals' = '["Skylink", "AeroMesh", "Novum"]'::jsonb
          and (select array_agg((r.value ->> 'capability') || ': ' || (
                        select string_agg(c.value ->> 'status', ' | ' order by c.ord)
                          from jsonb_array_elements(r.value -> 'cells') with ordinality as c (value, ord))
                      || ' → ' || (r.value ->> 'gap') order by r.ord)
                 from jsonb_array_elements(d.payload -> 'rows') with ordinality as r (value, ord))
              = array['Docking in >8 m/s gusts: partial | shipping | partial | none → high',
                      'Visual-inertial approach (no beacon): none | shipping | shipping | beta → high',
                      'Abort & retry recovery logic: partial | shipping | partial | none → med',
                      'OTA resilience (A/B + rollback): in_flight | shipping | none | none → wip',
                      'Recovery beacon over BLE: shipping | none | unknown | none → lead']
     from ouroboros.investigation_deliverable_inputs d
     join ouroboros.investigations inv on inv.id = d.investigation_id and inv.seq = 127
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'
    where d.deliverable = 'matrix'),
  'RS-127''s matrix input carries the matrix''s cells as a playbook writes them, with each row''s proposed gap');

select pg_temp.must_hold(
  (select -- Every cell's sources are exactly the matrix cell's own links: 27 across 19 cited cells.
          (select count(*) from jsonb_array_elements(d.payload -> 'rows') r,
                               jsonb_array_elements(r.value -> 'cells') c,
                               jsonb_array_elements_text(c.value -> 'sources') s) = 27
          and (select count(*) from jsonb_array_elements(d.payload -> 'rows') r,
                                   jsonb_array_elements(r.value -> 'cells') c
                where jsonb_array_length(c.value -> 'sources') = 0) = 1
          and not exists (
                select 1 from jsonb_array_elements(d.payload -> 'rows') r,
                              jsonb_array_elements(r.value -> 'cells') c,
                              jsonb_array_elements_text(c.value -> 'sources') s
                 where not exists (select 1 from ouroboros.source_records src
                                    where src.id = s::uuid and src.investigation_id = d.investigation_id))
     from ouroboros.investigation_deliverable_inputs d
     join ouroboros.investigations inv on inv.id = d.investigation_id and inv.seq = 127
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'
    where d.deliverable = 'matrix'),
  'the matrix input cites RS-127''s own ledger — 27 links, and none for the one unknown cell');

select pg_temp.must_hold(
  (select d.payload ->> 'epic' = 'Docking parity'
          and (select array_agg((t.value ->> 'key') || ' ' || (t.value ->> 'title') || ' ['
                                || (t.value ->> 'effort') || '] ' || (t.value ->> 'capability')
                                || ' ×' || jsonb_array_length(t.value -> 'sources') order by t.ord)
                 from jsonb_array_elements(d.payload -> 'tickets') with ordinality as t (value, ord))
              = array['DOCK-1 wind-feedforward MPC [m] Docking in >8 m/s gusts ×2',
                      'DOCK-2 re-planned retry [m] Abort & retry recovery logic ×2',
                      'DOCK-3 gust estimator from IMU residuals [m] Docking in >8 m/s gusts ×1',
                      'DOCK-4 visual-inertial approach prototype [l] Visual-inertial approach (no beacon) ×1',
                      'DOCK-5 HIL gust-profile regression suite [s] Docking in >8 m/s gusts ×1']
          -- Each stub closes a row whose stored severity is HIGH or MED — what the chips count.
          and (select bool_and(exists (
                        select 1 from ouroboros.capability_matrices m
                          join ouroboros.matrix_rows r on r.matrix_id = m.id
                         where m.investigation_id = d.investigation_id
                           and r.capability = t.value ->> 'capability'
                           and r.gap_severity in ('high', 'med')))
                 from jsonb_array_elements(d.payload -> 'tickets') as t (value))
     from ouroboros.investigation_deliverable_inputs d
     join ouroboros.investigations inv on inv.id = d.investigation_id and inv.seq = 127
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'
    where d.deliverable = 'matrix'),
  'the matrix input proposes EPIC · Docking parity and DOCK-1…5 — DOCK-1 wind-feedforward MPC, DOCK-2 re-planned retry, +3 more — each closing a HIGH or MED row');

-- The competitor tracker: four rivals, three source kinds, and a citable archived diff.
select pg_temp.must_hold(
  (select sub_line = '4 rivals watched · release notes, changelogs, filings'
     from ouroboros.competitor_tracker_summary s
     join ouroboros.organization org on org."id" = s.organization_id and org."slug" = 'acme-robotics')
  and (select count(*) = 1 and bool_and(s.diff like '%Gust-adaptive final approach%' and s.previous_id is not null)
         from ouroboros.competitor_snapshots s
         join ouroboros.competitor_watches w on w.id = s.watch_id
         join ouroboros.competitors c on c.id = w.competitor_id
         join ouroboros.organization org on org."id" = c.organization_id and org."slug" = 'acme-robotics'
        where s.diff is not null),
  'the tracker reads 4 rivals watched · release notes, changelogs, filings, and one archived pair carries the 6.2 diff');

-- The tools card: five tools enabled, the sixth (docs) idle, and none holding a credential.
select pg_temp.must_hold(
  (select array_agg(s.tool_slug || ':' || s.has_credential order by s.tool_slug)
          = array['code:false', 'competitor:false', 'telemetry:false', 'tickets:false', 'web:false']
     from ouroboros.research_tool_settings_public s
     join ouroboros.organization org on org."id" = s.organization_id and org."slug" = 'acme-robotics'),
  'the five MVP research tools are enabled in acme-robotics and docs is not — the idle sixth row');

-- The regression watch card, row by row.
select pg_temp.must_hold(
  (select array_agg(i.severity || ' | ' || i.drift_display || ' | ' || b.release_tag || ' | '
                    || coalesce(left(i.bisect_result ->> 'culprit_sha', 7), '—') || ' | '
                    || coalesce(i.fix_ticket_ref ->> 'key', '—') || ' | ' || coalesce(i.pr_ref ->> 'key', '—')
                    || ' | ' || i.status
                    order by i.detected_at desc)
          = array['warn | +230 ms | v2.1.0-rc1 | 7c03d1e | #517 | — | fix_drafted',
                  'err | +14% | v2.0.4 | a41f2c9 | #512 | — | fix_running',
                  'ok | +2.8% | v2.0.4 | e19b6a4 | #639 | #641 | fixed_merged']
     from ouroboros.regression_watch_items i
     join ouroboros.regression_baselines b on b.id = i.baseline_id
     join ouroboros.organization org on org."id" = i.organization_id and org."slug" = 'acme-robotics'),
  'the regression watch rows read #512 fixing · #517 queued · PR #641 merged, with their bisect shas');

select pg_temp.must_hold(
  (select bool_and(t.organization_id = i.organization_id and t.external_key = i.fix_ticket_ref ->> 'key')
     from ouroboros.regression_watch_items i
     join ouroboros.tickets t on t.id = (i.fix_ticket_ref ->> 'id')::uuid
     join ouroboros.organization org on org."id" = i.organization_id and org."slug" = 'acme-robotics')
  and (select pr.state = 'merged' and pr.external_number = 641
         from ouroboros.regression_watch_items i
         join ouroboros.pull_requests pr on pr.id = (i.pr_ref ->> 'pull_request_id')::uuid
         join ouroboros.organization org on org."id" = i.organization_id and org."slug" = 'acme-robotics'),
  'every watch row''s ticket and PR reference resolves to a seeded row');

-- The pipeline document and the issues it filed.
select pg_temp.must_hold(
  (select doc.current_version = 1 and v.repo_projection ->> 'state' = 'committed'
          and v.repo_projection ->> 'committed_sha' = '8c1b2e4'
          and (select count(*) from ouroboros.roadmap_structure_refs(v.structure)) = 6
          and jsonb_array_length(v.structure -> 'milestones') = 2
          and (select array_agg(r.ticket_key order by r.ticket_key) from ouroboros.roadmap_structure_refs(v.structure) r)
                = array['#742', '#743', '#744', '#745', '#746', '#747']
          and v.markdown like '%- [x] #742 Wind-feedforward MPC in final approach `MVP` `L`%'
          and v.markdown like '%- [ ] #747 Operator recovery playbook docs `XS`%'
     from ouroboros.roadmap_docs doc
     join ouroboros.roadmap_doc_versions v on v.doc_id = doc.id and v.version = doc.current_version
     join ouroboros.investigations inv on inv.id = doc.investigation_id and inv.seq = 124
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'),
  'RS-124''s ROADMAP.md is committed at 8c1b2e4 with 6 issues · 2 milestones, rendered and raw');

-- The document's round trip (#624): where it is projected and filed, and the batch behind it.
select pg_temp.must_hold(
  (select src.kind = 'github' and src.organization_id = doc.organization_id
          and batch.status = 'pushed' and batch.target_source_id = doc.target_source_id
          and (select count(*) from ouroboros.roadmap_structure_refs(v.structure) r
                 join ouroboros.ticket_drafts d on d.id = r.draft_id and d.batch_id = batch.id) = 6
     from ouroboros.roadmap_docs doc
     join ouroboros.roadmap_doc_versions v on v.doc_id = doc.id and v.version = doc.current_version
     join ouroboros.ticket_sources src on src.id = doc.target_source_id
     join ouroboros.draft_batches batch on batch.id = doc.batch_id
     join ouroboros.investigations inv on inv.id = doc.investigation_id and inv.seq = 124
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'),
  'RS-124''s document names its GitHub source and the pushed batch whose six drafts its items point at');

-- The drafts the document's items point at are the pipeline's own: each says which item it is,
-- is filed under the item's milestone with its due date, and carries `mvp` exactly when the item
-- does (#624, V125) — so create-issues run again finds every item drafted and files nothing.
select pg_temp.must_hold(
  (select bool_and(d.research_provenance ->> 'origin' = 'roadmap'
                   and d.research_provenance ->> 'item_key' = item ->> 'key'
                   and (d.research_provenance ->> 'investigation_id')::uuid = doc.investigation_id
                   and d.milestone_name = ms ->> 'name'
                   and d.milestone_due = (ms ->> 'target_date')::date
                   and (d.labels ? 'mvp') = (item ->> 'mvp')::boolean)
          and count(*) = 6
     from ouroboros.roadmap_docs doc
     join ouroboros.roadmap_doc_versions v on v.doc_id = doc.id and v.version = doc.current_version
     join ouroboros.investigations inv on inv.id = doc.investigation_id and inv.seq = 124
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'
     cross join lateral jsonb_array_elements(v.structure -> 'milestones') ms
     cross join lateral jsonb_array_elements(ms -> 'items') item
     join ouroboros.ticket_drafts d on d.id = (item ->> 'draft_id')::uuid),
  'RS-124''s six drafts carry their roadmap item, milestone, due date and MVP label — what create-issues writes');

-- The tracker carries the document's MVP set as a label, so a drift check finds the two equal.
select pg_temp.must_hold(
  (select bool_and((t.labels ? 'mvp') = (item ->> 'mvp')::boolean
                   and (t.state = 'closed') = (item ->> 'checked')::boolean
                   and t.title = item ->> 'title')
          and count(*) = 6
     from ouroboros.roadmap_docs doc
     join ouroboros.roadmap_doc_versions v on v.doc_id = doc.id and v.version = doc.current_version
     join ouroboros.investigations inv on inv.id = doc.investigation_id and inv.seq = 124
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'
     cross join lateral jsonb_array_elements(v.structure -> 'milestones') m
     cross join lateral jsonb_array_elements(m -> 'items') item
     join ouroboros.tickets t on t.id = (item ->> 'ticket_id')::uuid),
  'document and tracker agree on every item''s title, MVP flag and done state — nothing has drifted');

-- The card's two skill chips are registry skills: generated, published by nobody, at v1.
select pg_temp.must_hold(
  (select array_agg(skill.slug order by skill.id) = array['create-roadmap', 'create-issues']
          and bool_and(skill.origin = 'generated' and skill.scope = 'org' and skill.enabled
                       and not skill.draft and not skill.required and skill.current_version = 1
                       and v.published_by is null and v.change_note = 'Shipped procedure'
                       and v.frontmatter ->> 'load' = 'on_trigger'
                       and v.frontmatter -> 'triggers' = jsonb_build_array(skill.slug)
                       and v.body like '# ' || skill.slug || '%')
     from ouroboros.skills skill
     join ouroboros.skill_versions v on v.skill_id = skill.id and v.version = skill.current_version
     join ouroboros.organization org on org."id" = skill.organization_id and org."slug" = 'acme-robotics'
    where skill.slug in ('create-roadmap', 'create-issues')),
  'create-roadmap and create-issues are generated org skills at v1, loaded only by their own name');

select pg_temp.must_hold(
  (select array_agg(s.author_kind || ':' || s.status order by s.created_at) = array['user:open', 'ai:open']
     from ouroboros.doc_suggestions s
     join ouroboros.roadmap_docs doc on doc.id = s.doc_id
     join ouroboros.investigations inv on inv.id = doc.investigation_id and inv.seq = 124
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'),
  'the document has two open suggestions, one a person''s and one the AI''s');

select pg_temp.must_hold(
  (select array_agg(m.key || ' ' || m.done || '/' || m.total order by m.key) = array['m1 1/3', 'm2 0/3']
     from (select r.milestone_key as key,
                  count(*) filter (where t.state = 'closed') as done, count(*) as total
             from ouroboros.roadmap_docs doc
             join ouroboros.roadmap_doc_versions v on v.doc_id = doc.id and v.version = doc.current_version
             join ouroboros.investigations inv on inv.id = doc.investigation_id and inv.seq = 124
             join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'
             cross join lateral ouroboros.roadmap_structure_refs(v.structure) r
             join ouroboros.tickets t on t.id = r.ticket_id
            group by r.milestone_key) m),
  'the milestone heads compute to 1/3 done and 0/3 done');

select pg_temp.must_hold(
  (select array_agg(t.external_key || ' ' || e.effort || ' ' || e.risk order by t.external_key)
          = array['#742 l high', '#743 m medium', '#744 m medium', '#745 m high', '#746 s low', '#747 xs low']
     from ouroboros.tickets t
     join ouroboros.issue_estimates e on e.ticket_id = t.id
     join ouroboros.organization org on org."id" = t.organization_id and org."slug" = 'acme-robotics'
    where t.external_key in ('#742', '#743', '#744', '#745', '#746', '#747')),
  'each filed issue carries the estimator''s effort and complexity — L · M · M · M · S · XS');

-- The history index's corpus (#618, CL.5): what RS-124 and RS-127 cite is really there.
select pg_temp.must_hold(
  (select src.kind = 'custom' and src.status = 'paused'
          and (select count(*) = 312 and count(*) filter (where t.state = 'open') = 0
                 from ouroboros.tickets t where t.source_id = src.id)
     from ouroboros.ticket_sources src
     join ouroboros.organization org on org."id" = src.organization_id and org."slug" = 'acme-robotics'
    where src.display_name = 'Support'),
  'the Support source is a paused second tracker holding 312 closed tickets — no open-ticket count moves');

select pg_temp.must_hold(
  (select count(*) = 312 and count(e.locator) = 312
     from ouroboros.source_records s
     join ouroboros.investigations inv on inv.id = s.investigation_id and inv.seq = 124
     join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'acme-robotics'
     left join ouroboros.history_index_entries e
            on e.organization_id = org."id" and e.locator = s.locator and e.kind = 'ticket'),
  'every one of RS-124''s 312 citations is a ticket the index holds, at the same locator');

select pg_temp.must_hold(
  (select (select jsonb_object_agg(theme, n)
             from (select s.meta ->> 'theme' as theme, count(*) as n
                     from ouroboros.source_records s
                     join ouroboros.investigations inv on inv.id = s.investigation_id and inv.seq = 124
                    where inv.organization_id = org."id"
                    group by 1) cited)
          = (select jsonb_object_agg(label, n)
               from (select tag.label, count(*) as n
                       from ouroboros.history_index_entries e
                      cross join lateral jsonb_array_elements_text(e.labels) as tag (label)
                      where e.organization_id = org."id" and e.set_key = 'support' and e.kind = 'ticket'
                        and tag.label <> 'support'
                      group by 1) indexed)
     from ouroboros.organization org where org."slug" = 'acme-robotics'),
  'counting the index by label reproduces RS-124''s seven themes — 45 · 45 · 45 · 45 · 44 · 44 · 44');

select pg_temp.must_hold(
  (select count(distinct tag.label) = 7 and min(n) = 44 and max(n) = 45 and sum(n) = 312
     from (select tag.label, count(*) as n
             from ouroboros.history_index_entries e
             join ouroboros.organization org on org."id" = e.organization_id and org."slug" = 'acme-robotics'
            cross join lateral jsonb_array_elements_text(e.labels) as tag (label)
            where e.set_key = 'support' and e.kind = 'ticket' and tag.label <> 'support'
            group by 1) tag),
  'the seven themes hold 312 tickets between them, 44 or 45 each');

-- Mockup 22's [19], imported: fourteen interviews, nine about docking, at the cited locator.
select pg_temp.must_hold(
  (select e.title = 'Support churn interviews Q2'
          and e.meta = '{"format": "csv", "documents": 14}'::jsonb
          and exists (select 1 from ouroboros.source_records s
                        join ouroboros.investigations inv on inv.id = s.investigation_id and inv.seq = 127
                       where inv.organization_id = e.organization_id
                         and s.cite_no = 19 and s.locator = e.locator)
     from ouroboros.history_index_entries e
     join ouroboros.organization org on org."id" = e.organization_id and org."slug" = 'acme-robotics'
    where e.kind = 'document_set'),
  'the churn interviews are an imported set of 14 at the locator RS-127 cites as [19]');

select pg_temp.must_hold(
  (select count(*) = 14 and count(*) filter (where e.labels ? 'docking') = 9
          and bool_and(e.locator like 'issue-index://support/churn-2026-q2/acct-%')
          and bool_and(ouroboros.source_locator_valid('ticket', e.locator))
     from ouroboros.history_index_entries e
     join ouroboros.organization org on org."id" = e.organization_id and org."slug" = 'acme-robotics'
    where e.kind = 'document'),
  '9 of the 14 interviews cite docking reliability — the citation''s own sentence, counted');

-- The tools card's sub-line is the corpus: counted, never stored.
select pg_temp.must_hold(
  (select count(*) filter (where e.kind = 'ticket')
            = (select count(*) from ouroboros.tickets t where t.organization_id = org."id")
          and count(*) filter (where e.kind = 'pr')
            = (select count(*) from ouroboros.pull_requests p where p.organization_id = org."id")
          and count(*) filter (where e.kind = 'ticket') >= 312
     from ouroboros.history_index_entries e
     join ouroboros.organization org on org."id" = e.organization_id and org."slug" = 'acme-robotics'
    group by org."id"),
  'the index counts every ticket and pull request of the workspace — the sub-line''s numbers');

-- A search for the diagram's query finds both halves of the corpus. Seven interviews, not the
-- nine that cite docking: the search is for both words, and two of the nine — Ridgeline Utilities
-- and Kestrel Security — say *docking reliability* without ever saying *abort*.
select pg_temp.must_hold(
  (select count(*) filter (where e.kind = 'document_set') = 1
          and count(*) filter (where e.kind = 'document') = 7
          and count(*) filter (where e.kind = 'ticket') >= 44
     from ouroboros.history_index_entries e
     join ouroboros.organization org on org."id" = e.organization_id and org."slug" = 'acme-robotics'
    where e.document @@ plainto_tsquery('english', 'docking abort')),
  'docking abort is found in the support tickets and in the churn interviews');

-- The personal workspace is the empty-state fixture.
select pg_temp.must_hold(
  exists (select 1 from ouroboros.organization org where org."slug" = 'kensuenobu' and org.metadata like '%"personal": true%')
  and not exists (select 1 from ouroboros.investigations inv
                    join ouroboros.organization org on org."id" = inv.organization_id and org."slug" = 'kensuenobu')
  and not exists (select 1 from ouroboros.competitors c
                    join ouroboros.organization org on org."id" = c.organization_id and org."slug" = 'kensuenobu')
  and not exists (select 1 from ouroboros.regression_baselines b
                    join ouroboros.organization org on org."id" = b.organization_id and org."slug" = 'kensuenobu')
  and not exists (select 1 from ouroboros.document_imports d
                    join ouroboros.organization org on org."id" = d.organization_id and org."slug" = 'kensuenobu'),
  'Ken''s personal workspace has no research rows — the empty state #633 verifies against');

-- ===========================================================================
-- R__dev_seed_workspace_triage_slack.sql — mockup 19 from the rows (#532, #533, #534)
-- ===========================================================================
--
-- The page's own invariants — vocabularies, uniqueness, the fixtures, every ref resolving — are
-- tests/chat-invariants.sql's (#534), which ci/db runs against this database and verifies
-- red-then-green. What is asked here is that the seeded rows say what the rows they are about say.

-- The completion card is the dashboard's merged loop of #474, with that run's own figures.
select pg_temp.must_hold(
  (select run.status = 'merged' and run.issue_number = 474
          and (m.facts ->> 'pr_number')::int = run.pr_number and run.pr_number = 512
          and (m.facts ->> 'checks_passed')::int = run.checks_passed
          and (m.facts ->> 'checks_total')::int = run.checks_total
          and (m.facts ->> 'cycle_seconds')::int = extract(epoch from run.finished_at - run.started_at)::int
          and m.facts ->> 'model' = run.model and m.facts ->> 'issue_title' = run.issue_title
          and m.refs -> 0 ->> 'label' = 'loop #' || run.loop_seq and jsonb_array_length(m.refs) = 1
     from ouroboros.chat_messages m
     join ouroboros.runs run on run.id = (m.refs -> 0 ->> 'id')::uuid
    where m.id = '5eed009c-0000-4000-8000-000000000101'),
  'the completion card is the merged loop of #474 — PR #512, its checks, its cycle and its model are the run''s own, and the run is its one live ref');

select pg_temp.must_hold(
  (select (m.facts ->> 'checks_passed') = '14' and (m.facts ->> 'checks_total') = '14'
          and (m.facts ->> 'cycle_seconds') = '660' and m.facts ->> 'model' = 'claude-fable-5'
     from ouroboros.chat_messages m where m.id = '5eed009c-0000-4000-8000-000000000101'),
  'and they are the mockup''s: 14/14 checks · 11m cycle · claude-fable-5');

select pg_temp.must_hold(
  (select count(*) > 0 and bool_and(ouroboros.decision_ref_resolves(m.organization_id, r))
     from ouroboros.chat_messages m, jsonb_array_elements(m.refs) r
     join ouroboros.organization org on org."slug" = 'acme-robotics'
    where m.organization_id = org."id"),
  'every ref of every seeded message resolves');

-- The resolved card says what the inbox says: the same action and person.
select pg_temp.must_hold(
  (select m.outcome = res.action_id and m.resolved_by = res.resolved_by_user and res.channel = 'slack'
          and person."email" = 'maya@acme-robotics.dev'
          and to_char(m.posted_at, 'HH24:MI') = '14:07' and to_char(m.resolved_at, 'HH24:MI') = '14:11'
          and m.edited_at = m.resolved_at
     from ouroboros.chat_messages m
     join ouroboros.decision_resolutions res on res.item_id = m.decision_item_id
     join ouroboros."user" person on person."id" = m.resolved_by
    where m.id = '5eed009c-0000-4000-8000-000000000103'),
  'the resolved card is the item Maya answered from Slack — its outcome and answerer are the resolution''s, posted 14:07 and edited 14:11');

select pg_temp.must_hold(
  (select item.status = 'open' and m.card_kind = 'protected_path_allow_once' and m.refs = item.refs
          and m.posted_at > (select max(posted_at) from ouroboros.chat_messages o
                              where o.channel_id = m.channel_id and o.id <> m.id)
     from ouroboros.chat_messages m
     join ouroboros.decision_items item on item.id = m.decision_item_id
    where m.id = '5eed009c-0000-4000-8000-000000000102' and m.state = 'open'),
  'the open card is the allow-once question the inbox still holds open, with the item''s own refs, after the mockup''s stream');

-- The status reply's figures are counts of what is there.
select pg_temp.must_hold(
  (select (m.facts ->> 'loops_live')::bigint
            = (select count(*) from ouroboros.runs r
                where r.organization_id = m.organization_id and r.status in ('coding', 'building', 'review'))
          and (m.facts ->> 'queued')::bigint
            = (select count(*) from ouroboros.queue_items q where q.organization_id = m.organization_id)
          and (m.facts ->> 'needs_you')::bigint
            = (select count(*) from ouroboros.decision_items i
                where i.organization_id = m.organization_id and i.status = 'open')
     from ouroboros.chat_messages m where m.id = '5eed009c-0000-4000-8000-000000000105'),
  'the status reply''s loops live, queued and needs-you are the workspace''s own counts');

-- Both commands are Ken's by his identity link, and each names the reply it produced. Who they
-- acted as is recorded on the row too (#539): the link's person.
select pg_temp.must_hold(
  (select count(*) = 2
          and bool_and(m.kind = 'command_reply' and link.state = 'linked'
                       and link.platform_user_id = c.platform_user_id
                       and c.invoker_user_id is not distinct from link.user_id
                       and person."email" = 'ken@acme-robotics.dev' and c.outcome = 'ok')
     from ouroboros.chat_commands c
     join ouroboros.chat_messages m on m.id = (c.result_ref ->> 'message')::uuid
     join ouroboros.chat_identity_links link on link.id = c.invoker_link_id
     join ouroboros."user" person on person."id" = link.user_id
    where c.channel_id = '5eed009c-0000-4000-8000-0000000000a1'),
  '/ouro status and /ouro dry-run are Ken''s by his identity link, and each names the reply it produced');

select pg_temp.must_hold(
  (select count(*) = 0
     from ouroboros.chat_commands c
     join ouroboros.chat_identity_links link on link.id = c.invoker_link_id
    where c.surface = 'slack' and link.user_id is not null
      and c.invoker_user_id is distinct from link.user_id)
  and (select count(*) = 0 from ouroboros.chat_commands
        where surface = 'console' and (connection_id is not null or invoker_link_id is not null)),
  'every Slack command with an identity link records the link''s person, and the seed holds no console command of a connection (#539)');

select pg_temp.must_hold(
  (select c.args = '{"issue": 486, "workflow": "feature-loop"}'::jsonb
          and m.refs -> 0 ->> 'label' = 'issue #486' and m.facts ->> 'workflow' = 'feature-loop'
          and exists (select 1 from ouroboros.workflows w
                       where w.organization_id = c.organization_id and w.slug = 'feature-loop')
     from ouroboros.chat_commands c
     join ouroboros.chat_messages m on m.id = (c.result_ref ->> 'message')::uuid
    where c.id = '5eed009c-0000-4000-8000-000000000202'),
  'the dry-run command''s reply names issue #486 as a live ref and the feature-loop workflow, which exists');

-- What each command said at once is kept on its row (#542, V137): the status line is built from
-- the figures its reply message stores, and the dry run's acknowledgement links the Copilot page.
select pg_temp.must_hold(
  (select c.reply ->> 'text'
            = format('%s %s live · %s queued · farm %s/%s online · spend today $%s · needs-you: %s',
                     m.facts ->> 'loops_live',
                     case (m.facts ->> 'loops_live')::bigint when 1 then 'loop' else 'loops' end,
                     m.facts ->> 'queued',
                     (select count(*) from ouroboros.runners r
                       where r.organization_id = c.organization_id
                         and r.status in ('online', 'building', 'draining')),
                     (select count(*) from ouroboros.runners r
                       where r.organization_id = c.organization_id and r.status <> 'removed'),
                     to_char(coalesce((m.facts ->> 'spend_today_cents')::numeric, 0) / 100, 'FM999999990.00'),
                     m.facts ->> 'needs_you')
          and not c.reply ? 'link'
     from ouroboros.chat_commands c
     join ouroboros.chat_messages m on m.id = (c.result_ref ->> 'message')::uuid
    where c.id = '5eed009c-0000-4000-8000-000000000201')
  and (select c.reply ->> 'text' like 'Dry run started — no writes, no PRs.%'
              and c.reply -> 'link' = '{"label": "Workflow Copilot", "url": "/workflows/feature-loop/copilot"}'::jsonb
         from ouroboros.chat_commands c where c.id = '5eed009c-0000-4000-8000-000000000202'),
  'each seeded command keeps what it said at once: the status line from its reply''s own figures, and the dry run''s acknowledgement with its Workflow Copilot link (#542)');

select pg_temp.must_hold(
  (select (m.facts ->> 'passed')::int = tr.passed and (m.facts ->> 'total')::int = tr.total and tr.passed = tr.total
     from ouroboros.chat_messages m
     join ouroboros.test_runs tr on tr.run_id = (m.refs -> 0 ->> 'id')::uuid and tr.status = 'complete'
                                and tr.passed = tr.total
    where m.id = '5eed009c-0000-4000-8000-000000000106'),
  'the build card''s count is its run''s all-green test run');

-- The chat routes are custom kinds on Slack; mockup 17's rows are as the settings seed left them.
select pg_temp.must_hold(
  (select count(*) = 5 and bool_and(not e.locked and e.delivering = e.enabled)
          and count(*) filter (where e.delivering) = 4
     from ouroboros.notification_routes_effective e
     join ouroboros.organization org on org."id" = e.organization_id and org."slug" = 'acme-robotics'
    where e.kind like 'custom:%' and e.channel = 'slack'),
  'the five chat routes are unlocked by the workspace''s Slack connection (V134, #536): four deliver, and stage transitions stay off');

-- The mirror's read of the seeded channel's most recent days reaches the table through an index.
set enable_seqscan = off;
select pg_temp.must_use_index(
  $$select id, kind, card_kind, refs, state, posted_at from ouroboros.chat_messages
     where channel_id = '5eed009c-0000-4000-8000-0000000000a1' and posted_at >= now() - interval '2 days'
     order by posted_at desc, id desc limit 50$$,
  'chat_messages_channel_posted_idx');
reset enable_seqscan;

-- The personal workspace has no chat install: the page's not-connected state.
select pg_temp.must_hold(
  not exists (select 1 from ouroboros.chat_connections c
                join ouroboros.organization org on org."id" = c.organization_id and org."slug" = 'kensuenobu'),
  'Ken''s personal workspace has no chat connection');


-- Every row the seed writes is seeded (DJ.1, #1313, V141): each seed file says so once, and the
-- origin triggers carry it onto every run and every row derived from one.
select pg_temp.must_hold(
  not exists (select 1 from ouroboros.runs where origin <> 'seeded')
  and not exists (select 1 from ouroboros.token_usage where origin <> 'seeded')
  and not exists (select 1 from ouroboros.build_jobs where origin <> 'seeded')
  and not exists (select 1 from ouroboros.pull_requests where origin <> 'seeded')
  and not exists (select 1 from ouroboros.test_runs where origin <> 'seeded')
  and not exists (select 1 from ouroboros.analysis_runs where origin <> 'seeded'),
  'the development seed is all seeded — runs, usage, builds, pull requests, test results and analyses');

\o
\echo 'seed.sql: all assertions passed'
