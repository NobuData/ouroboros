# Roadmap — Order of Execution (Release 1: RC1 + RC2, hosted)

## Description

> Walk through the current state of the project and produce the order of execution that
> covers RC1 and RC2 as one singular, hosted release: a table of the tickets in exact
> order, each with a one-sentence summary, a done indicator beside the issue number and a
> link to its GitHub issue. The repository skills `implement`, `code-review` and
> `fix-code` are the guaranteed first workflows; where no issue covered them, issues were
> created. Name the competitors, our advantage
> against each, the gaps in the design and where the job coordination and workflow engine
> could lead the market.

*Written 2026-12-05 against `main` at `f237fe19` and GitHub issue state on that day:
883 open and 616 closed before the issues filed here. It succeeds [`finished/ROADMAP_OOE_RC1.md`](finished/ROADMAP_OOE_RC1.md).*

**Where the project stands.** The first RC1 plan is complete (44 of 44). The `RC1`
milestone holds 56 closed issues; what remains open is Epic FI's acceptance run on a real host and
its validation (the separate RC1 cut, #1851, was closed as superseded). The `RC2` milestone holds 18 open
issues, but its acceptance (FJ.2) also depends on about 55 issues on other milestones.
The project boards are wider still: *RC2 — Extend the Loop* holds 427 items, about 280 of
them open work tickets that are **not** in this order (FR.2, #2123, settles them). No deployment has ever run outside a developer
machine, and only the runner has tagged releases; the stack has none.

**Decisions taken (owner, 2026-12-05).** The hosted server is `ouroboros.build`. There is
one release and no separate RC1 cut. The owner hosts it from the published Docker images,
so the machine, the model key, SSO and KMS custody are deployment configuration, not
release decisions. A person queues each issue from the Issues tab, by design; pairing
that with order-of-execution planning is after the MVP. The marketing site shows only
what ships now, with everything else and pricing on a Coming soon page; that rewrite and
a feature matrix against other products are done in `ouroboros-web` (0.4.0), and the
site tickets below keep it true as features land. The MVP skill
pack is `implement`, `code-review` and `fix-code`, with `fix-code` running automatically
after the code review completes; the roadmap skills and later skills are out of scope.

**What this order concentrates on.** Building Ouroboros *using* Ouroboros, as early as
possible, and then building the rest of the application that way. The first sixteen open tickets are the shortest path to that: land the plan,
stand the hosted server up, and ship the three skills as workflows. Everything after the
*Self-building* marker is work the loop can then be given, starting with the UI polish.

**The release in one line.** Hosted server, then the three skills, then the loop works on
its own backlog: a measured success rate, the controls that make autonomy safe, the RC2
loop features, then cut **one** public release at FL.1 (#1859).

**How to read the table.** Work top to bottom; a ticket never depends on one below it.
**✅** = closed on GitHub, **⬜** = open. GitHub wins over this file. Epics are not rows:
each closes with its `[X.V]` validation ticket. 3 of 107 are done (#2122 is closed by the pull request that lands this file).

**▶ You do this** rows are not tickets. They mark when to set up the hosted site, when to
deploy workers, and when to hook up the hosted team, at the point in the order where the
next ticket needs them.

**Size** is the ticket's own *Level of effort* (XS, S, M, L), for choosing the model to run
`/implement` with; a `*` marks the three tickets that state none, sized here by their
scope. Open tickets by size: XS 1 · S 24 · M 54 · L 25. Tickets are started by hand with
`/implement <number>`, one at a time, in this order.

## The next few weeks

Dates are targets, not measurements: no velocity has been recorded for this order yet.
Positions refer to the table below.

| Week of | Goal | Tickets | Needs the owner |
|---------|------|---------|-----------------|
| 2026-12-07 | Plan landed, tree green, runbook and preflight written; first skill ticket started | #2122 (merge), #2124, #2111, #2100, #58, #1611; start #2114 | Merge #2122; decide in or after for the ~280 RC2-board tickets (recorded on #2123) |
| 2026-12-14 | Hosted server live at `ouroboros.build` and accepted | #1612, #1416, #1850, #2012; #2115 and #2116 alongside | ▶ Set up the hosted site; ▶ deploy the first two workers |
| 2026-12-21 | The three skills chained and run on the hosted server — **self-building** | #2118, #2119, #2120 | ▶ Hook up the hosted team; ▶ deploy the self-build workers; queue the first issue and merge the first loop-built pull request |
| 2026-12-28 | The loop works its own backlog; the benchmark starts | UI polish #2038 onward, #2126 (before the site image is deployed), #1857, #1329 | Queue from the Issues tab; name the benchmark's reviewer and criteria |

## What you set up, and when

Four steps are yours, not a ticket's. Each appears in the table below as a **▶ You do this**
row at the point where the next ticket needs it. Hostnames are the ones [`HOSTING.md`](../HOSTING.md)
§ 1 calls `app` and `farm`, on the release's domain; change them if you prefer others.

### 1. Set up the hosted site

**When:** after #58 (runbook) and #1611 (preflight) are merged, before #1612. Target: week of 2026-12-14.

- [ ] A host with Docker, reachable on 443, and nothing else published
- [ ] DNS: `app.ouroboros.build` → the application; `farm.ouroboros.build` → the build-farm gateway (`ouroboros.build` itself stays the marketing site)
- [ ] TLS certificates for both names; the farm gateway also verifies runner client certificates (`HOSTING.md` § 4)
- [ ] A GitHub OAuth app whose callback is on `app.ouroboros.build`, with `BETTER_AUTH_URL` set to that origin, not REST's address
- [ ] Production secrets generated — none of the `.env.example` values
- [ ] The stack started from the published images: `db`, `flyway` (once), `engine`, `rest`, `ui` (`HOSTING.md` § 6)
- [ ] SMTP for invitations and Needs You email
- [ ] Left off for this release: SSO and KMS custody

**Done when:** the preflight passes, a full GitHub sign-in works, `/internal/*` is unreachable from outside, and `ouroboros.users` holds no demo accounts (`HOSTING.md` § *Things to verify before going live*).

### 2. Deploy the first workers for testing

**When:** after #1416, before #1850 (the acceptance run uses them). Target: week of 2026-12-14.

- [ ] The runner release that carries the #2100 fix is published
- [ ] Two machines other than the host
- [ ] On the Build Farm page, mint an enrollment token for each and run the install one-liner (`https://farm.ouroboros.build/install.sh`); run one of the two as the container image
- [ ] A pool containing both, set as the workspace default

**Done when:** both show **online** on the Build Farm page with a version and a memory figure, and a submitted build runs on each.

### 3. Hook up the hosted team for testing the build

**When:** after #2118 (the skill templates), before #2119. Target: week of 2026-12-21.

- [ ] A workspace for Ouroboros on `app.ouroboros.build`, with the people who will test invited and given roles (at least one with loop approval)
- [ ] The backlog source connected to `NobuData/ouroboros` with a GitHub token that can push a branch and open a pull request
- [ ] A model provider key, an alias and a route for each stage the three workflows use
- [ ] The three templates instantiated and published: `implement`, `code-review`, `fix-code`
- [ ] Live execution switched on for the deployment; the workspace left in dry-run, so every pull request is a draft
- [ ] Slack connected for Needs You questions

**Done when:** the Get Started readiness check shows nothing blocking, and an issue from this repository appears, sized, on the Issues tab.

### 4. Deploy the self-build workers

**When:** with step 3, before #2119 (its first run is on this pool). Target: week of 2026-12-21.

- [ ] A runner (or pool) with what this repository builds with: Node and yarn, Python and uv, Go, and PostgreSQL 17 for `ouroboros-db`'s tests
- [ ] The pool bound as the Ouroboros workspace's default for build and test nodes
- [ ] The workspace build configuration set to the per-module commands the `implement` skill lists, with the half-CPU test cap

**Done when:** a manually submitted build of `main` passes lint, typecheck and unit tests for each module on that pool.

## The order

| # | Issue | Size | Ref · module | What it does |
|--:|-------|:----:|--------------|--------------|
| | **P0 — Already shipped, listed because everything below stands on it** | | | |
| 1 | ✅ [#57](https://github.com/NobuData/ouroboros/issues/57) | S | 7.3 · `ouroboros` | Publishes the stack's container images to GHCR so a host can pull a release instead of building one. |
| 2 | ✅ [#1610](https://github.com/NobuData/ouroboros/issues/1610) | M | EQ.1 · `ouroboros` | Defines the release train: one stack version mapped to the image tags and module versions that make it up. |
| | **P1 — Fast path to self-building: the hosted server** | | | |
| 3 | ✅ [#2122](https://github.com/NobuData/ouroboros/issues/2122) | S | FR.1 · `ouroboros` | Commits the order document and the marketing-site rewrite, which exist only on a working tree; first, because `/implement` commits with `git add -A`. Landing it also removes the withdrawn claims from the public site. |
| 4 | ⬜ [#2124](https://github.com/NobuData/ouroboros/issues/2124) | S | FR.3 · `ouroboros` | Writes this order's amendments onto the seven issues that still describe the plan it replaced. |
| 5 | ⬜ [#2111](https://github.com/NobuData/ouroboros/issues/2111) | S* | bug · `e2e` | Moves three shipped pages into the readability matrix so e2e leg 8 goes green again. |
| 6 | ⬜ [#2100](https://github.com/NobuData/ouroboros/issues/2100) | S* | AG.V · `ouroboros` | Fixes the runner heartbeat reporting no memory figure on macOS 27. |
| 7 | ⬜ [#58](https://github.com/NobuData/ouroboros/issues/58) | S | 7.4 · `ouroboros` | Writes the deployment runbook: compose on one host from published images, TLS, production env checklist, backup and upgrade. |
| 8 | ⬜ [#1611](https://github.com/NobuData/ouroboros/issues/1611) | M | EQ.2 · `ouroboros-rest` | Turns HOSTING.md's go-live checklist into a `preflight` command that fails on a misconfigured deployment. |
| ▶ | **You do this** | | operator step | **Set up the hosted site.** Bring the stack up at `ouroboros.build` from the published images, following the runbook (#58) and passing the preflight (#1611): host, DNS and TLS, the GitHub OAuth app, the model key. #1612 records it. |
| 9 | ⬜ [#1612](https://github.com/NobuData/ouroboros/issues/1612) | L | EQ.3 · `ouroboros` | Stands up the hosted reference deployment (real domain, TLS, GitHub OAuth, a runner on another machine) at `ouroboros.build`, pointed at `NobuData/ouroboros`; SSO and KMS custody are optional configuration, and it stays open for its 30-day evidence window. |
| 10 | ⬜ [#1416](https://github.com/NobuData/ouroboros/issues/1416) | S | DU.3 · `ouroboros-ui` | Removes the same withdrawn claims (SOC 2, SSO/SAML) from the application's sign-in page, which the hosted server will show. |
| ▶ | **You do this** | | operator step | **Deploy the first workers for testing.** Enroll two runners on machines other than the host, one of them as a container, on the runner release that carries the #2100 fix; confirm both heartbeat on the Build Farm page. The acceptance run (#1850) uses them. |
| 11 | ⬜ [#1850](https://github.com/NobuData/ouroboros/issues/1850) | M | FI.1 · `ouroboros` | Records the acceptance run on the hosted server with two outside runners, a planned build failure and a draft pull request; its recorded image set is the checkpoint the upgrade drill starts from. |
| 12 | ⬜ [#2012](https://github.com/NobuData/ouroboros/issues/2012) | S | FI.V · `ouroboros` | Validates Epic FI on one `main` commit and closes it. |
| | **P2 — Fast path to self-building: the three skills (`implement` → `code-review` → `fix-code`)** | | | |
| 13 | ⬜ [#2114](https://github.com/NobuData/ouroboros/issues/2114) | L | FQ.1 · `ouroboros-rest` | Lets a run take an existing pull request as its subject, check out its branch and push only to that branch. |
| 14 | ⬜ [#2115](https://github.com/NobuData/ouroboros/issues/2115) | L | FQ.2 · `ouroboros-engine` | Ships `code-review` as a workflow that starts when `implement` opens its pull request, posts one review with severity-tagged suggested diffs, and never approves or merges. |
| 15 | ⬜ [#2116](https://github.com/NobuData/ouroboros/issues/2116) | L | FQ.3 · `ouroboros-engine` | Ships `fix-code` as a workflow that starts itself when the code review completes with findings, fixes them, builds, pushes to the same branch and reports per comment. |
| 16 | ⬜ [#2118](https://github.com/NobuData/ouroboros/issues/2118) | M | FQ.5 · `ouroboros-db` | Seeds `implement`, `code-review` and `fix-code` as chained product templates bound to registry skills, with the repository's own copy taking precedence. |
| ▶ | **You do this** | | operator step | **Hook up the hosted team for testing the build.** On `ouroboros.build`, create the Ouroboros workspace: invite the people who will test, connect `NobuData/ouroboros` as its repository, add the model key and routes, instantiate the three skill templates (#2118), and connect Slack for Needs You. |
| ▶ | **You do this** | | operator step | **Deploy the self-build workers.** Add a runner pool that can build and unit-test every module of this repository (Node and yarn, Python and uv, Go, PostgreSQL 17), bind it as the workspace's default pool, and set the half-CPU test cap in the build configuration. #2119 is the first run on it. |
| 17 | ⬜ [#2119](https://github.com/NobuData/ouroboros/issues/2119) | M | FQ.6 · `ouroboros` | Runs the three-skill chain once against `NobuData/ouroboros` on `ouroboros.build` and counts every human action it needed. |
| 18 | ⬜ [#2120](https://github.com/NobuData/ouroboros/issues/2120) | S | FQ.V · `ouroboros` | Validates Epic FQ on one `main` commit and closes it. |
| | **Self-building from here — every ticket below can be queued from the Issues tab on `ouroboros.build` and implemented by the loop** | | | |
| | **P3 — First work for the loop: small, well-specified tickets** | | | |
| 19 | ⬜ [#2038](https://github.com/NobuData/ouroboros/issues/2038) | M | FN.1 · `ouroboros-ui` | Adds the one PageHeader primitive every screen's title, status line and actions will use. |
| 20 | ⬜ [#2039](https://github.com/NobuData/ouroboros/issues/2039) | S | FN.2 · `ouroboros-ui` | Rebuilds StatCard so labels and values sit on a shared baseline. |
| 21 | ⬜ [#2040](https://github.com/NobuData/ouroboros/issues/2040) | M | FN.3 · `ouroboros-ui` | Makes tables one line per row with right-aligned numerals and truncating titles. |
| 22 | ⬜ [#2042](https://github.com/NobuData/ouroboros/issues/2042) | S | FN.5 · `ouroboros-ui` | Gives every card the same header pattern. |
| 23 | ⬜ [#2041](https://github.com/NobuData/ouroboros/issues/2041) | M | FN.4 · `ouroboros-ui` | States a page's data origin once in a strip instead of on every badge. |
| 24 | ⬜ [#2043](https://github.com/NobuData/ouroboros/issues/2043) | M | FO.1 · `ouroboros-ui` | Applies the approved design to the dashboard. |
| 25 | ⬜ [#2044](https://github.com/NobuData/ouroboros/issues/2044) | S | FO.2 · `ouroboros-ui` | Flattens the shell's header and sidebar. |
| 26 | ⬜ [#2045](https://github.com/NobuData/ouroboros/issues/2045) | L | FO.3 · `ouroboros-ui` | Applies the page patterns to Issues, Planning, Needs You, PRs, Runs and Test results. |
| 27 | ⬜ [#2046](https://github.com/NobuData/ouroboros/issues/2046) | L | FO.4 · `ouroboros-ui` | Applies the page patterns to Models, Providers, Registry, Build Farm, Knowledge and the workflow list. |
| 28 | ⬜ [#2047](https://github.com/NobuData/ouroboros/issues/2047) | L | FO.5 · `ouroboros-ui` | Applies the page patterns to Insights, Analyzer, Research, ChatOps, Settings and Accounts. |
| 29 | ⬜ [#2048](https://github.com/NobuData/ouroboros/issues/2048) | S | FO.6 · `ouroboros-ui` | Applies the type roles and flat controls to sign-in, the wizard and get-started. |
| 30 | ⬜ [#2049](https://github.com/NobuData/ouroboros/issues/2049) | M | FO.7 · `ouroboros-ui` | Runs the polish QA gate: light theme, 150% scale and contrast, with guard tests on. |
| 31 | ⬜ [#1414](https://github.com/NobuData/ouroboros/issues/1414) | S | DU.1 · `ouroboros` | Writes the claims register and the list of withdrawn claims, so the public site at `ouroboros.build` has a record to be checked against. |
| 32 | ⬜ [#1415](https://github.com/NobuData/ouroboros/issues/1415) | S | DU.2 · `ouroboros-web` | Confirms the withdrawn certification, identity and residency claims are gone from the marketing site after #2122 and closes the ticket against the claims register. |
| 33 | ⬜ [#2126](https://github.com/NobuData/ouroboros/issues/2126) | M | FR.5 · `ouroboros-web` | Traces every claim on the rewritten landing page to a closed issue and re-reads each competitor's documentation for the feature matrix, before the site image is deployed. |
| 34 | ⬜ [#2123](https://github.com/NobuData/ouroboros/issues/2123) | M | FR.2 · `ouroboros` | Makes the RC1 and RC2 boards, milestones and labels match this order, and records the decision on the ~280 open RC2-board tickets that are outside it. |
| 35 | ⬜ [#2125](https://github.com/NobuData/ouroboros/issues/2125) | S | FR.4 · `ouroboros` | Restores the two missing RC roadmap files or retires them, so fifteen issues stop linking to nothing and the RC2 gate has a readable definition. |
| 36 | ⬜ [#2127](https://github.com/NobuData/ouroboros/issues/2127) | S | FR.V · `ouroboros` | Validates Epic FR and closes it. |
| 37 | ⬜ [#1613](https://github.com/NobuData/ouroboros/issues/1613) | M | EQ.5 · `ouroboros` | Adds backup and restore scripts and proves them with a restore onto a clean host. |
| | **P3b — Proof: a published success rate, before the long safety and spend phases** | | | |
| 38 | ⬜ [#1857](https://github.com/NobuData/ouroboros/issues/1857) | M | FK.2 · `ouroboros-rest` | Audits and tests concurrent live runs so the ceiling can be raised above one, which the benchmark needs. |
| 39 | ⬜ [#1329](https://github.com/NobuData/ouroboros/issues/1329) | M | DL.5 · `ouroboros` | Runs the reference benchmark, thirty runs or more, and publishes the draft-pull-request loop's success rate with its failures; the acceptance run (#1854) repeats the issue set once the loop is autonomous. |
| | **MVP checkpoint — a hosted server, a loop that develops Ouroboros itself, and a published success rate** | | | |
| | **P4 — Safety floor: required before agents get a shell or a merge button on a public repository** | | | |
| 40 | ⬜ [#1401](https://github.com/NobuData/ouroboros/issues/1401) | S | DT.1 · `ouroboros` | Publishes SECURITY.md and the vulnerability disclosure policy. |
| 41 | ⬜ [#1338](https://github.com/NobuData/ouroboros/issues/1338) | L | DM.1 · `ouroboros` | Writes the agent-loop threat model that every control below is traced to. |
| 42 | ⬜ [#1356](https://github.com/NobuData/ouroboros/issues/1356) | S | DP.1 · `ouroboros` | Decides how a runner reaches a private repository without holding its credential. |
| 43 | ⬜ [#1367](https://github.com/NobuData/ouroboros/issues/1367) | M | DQ.1 · `ouroboros-runner` | Decides the sandbox profile and egress mechanism for agent stages. |
| 44 | ⬜ [#1389](https://github.com/NobuData/ouroboros/issues/1389) | M | DM.4 · `ouroboros` | Adds the runtime sections to SECURITY_MODEL.md from the three decisions. |
| 45 | ⬜ [#1396](https://github.com/NobuData/ouroboros/issues/1396) | L | DM.5 · `ouroboros` | Builds the adversarial test harness and the `ci/security` lane the later test tickets add scenarios to. |
| 46 | ⬜ [#1345](https://github.com/NobuData/ouroboros/issues/1345) | M | DN.4 · `ouroboros-rest` | Strips hidden and invisible content from untrusted text deterministically. |
| 47 | ⬜ [#1342](https://github.com/NobuData/ouroboros/issues/1342) | M | DN.1 · `ouroboros-db` | Adds the schema for content origin, author-trust snapshots and held triggers. |
| 48 | ⬜ [#1343](https://github.com/NobuData/ouroboros/issues/1343) | M | DN.2 · `ouroboros-rest` | Resolves an author's repository permission into a trust verdict. |
| 49 | ⬜ [#1344](https://github.com/NobuData/ouroboros/issues/1344) | L | DN.3 · `ouroboros-rest` | Gates queueing and dispatch on author trust, with per-author limits and a self-trigger guard. |
| 50 | ⬜ [#1346](https://github.com/NobuData/ouroboros/issues/1346) | L | DN.5 · `ouroboros-rest` | Labels every context segment with a trust tier and quotes untrusted text as data. |
| 51 | ⬜ [#1347](https://github.com/NobuData/ouroboros/issues/1347) | M | DN.7 · `ouroboros-ui` | Adds the trigger-trust settings and shows trust on issues and runs. |
| 52 | ⬜ [#1348](https://github.com/NobuData/ouroboros/issues/1348) | M | DN.8 · `ouroboros-rest` | Proves trigger trust with a permission matrix and injection-corpus replays. |
| 53 | ⬜ [#1357](https://github.com/NobuData/ouroboros/issues/1357) | L | DP.2 · `ouroboros-rest` | Adds the git broker: clone and push through the control plane with a job-scoped token. |
| 54 | ⬜ [#1361](https://github.com/NobuData/ouroboros/issues/1361) | M | DP.3 · `ouroboros-rest` | Narrows each run's upstream credential to one repository and minimal permissions. |
| 55 | ⬜ [#1362](https://github.com/NobuData/ouroboros/issues/1362) | M | DP.4 · `ouroboros-runner` | Moves the runner's checkout and push onto the broker with a memory-only token. |
| 56 | ⬜ [#1363](https://github.com/NobuData/ouroboros/issues/1363) | M | DP.5 · `ouroboros-rest` | Enforces one branch per run at the broker: no delete, tag or forced update. |
| 57 | ⬜ [#1364](https://github.com/NobuData/ouroboros/issues/1364) | M | DP.6 · `ouroboros-runner` | Builds the sandbox environment from an allow-list and redacts registered secrets. |
| 58 | ⬜ [#1365](https://github.com/NobuData/ouroboros/issues/1365) | M | DP.7 · `ouroboros-rest` | Proves credential isolation with canary hunts, ref-policy attacks and token replay. |
| 59 | ⬜ [#1368](https://github.com/NobuData/ouroboros/issues/1368) | L | DQ.2 · `ouroboros-runner` | Adds the hardened container profile for agent stages. |
| 60 | ⬜ [#1369](https://github.com/NobuData/ouroboros/issues/1369) | M | DQ.3 · `ouroboros-runner` | Runs the sandbox with no network and a per-job proxy socket. |
| 61 | ⬜ [#1370](https://github.com/NobuData/ouroboros/issues/1370) | L | DQ.4 · `ouroboros-runner` | Adds the allow-listing egress proxy that fails closed. |
| 62 | ⬜ [#1371](https://github.com/NobuData/ouroboros/issues/1371) | L | DQ.5 · `ouroboros-rest` | Adds the network policy model: workflow request, pool ceiling and the offer field. |
| 63 | ⬜ [#1372](https://github.com/NobuData/ouroboros/issues/1372) | S | DQ.6 · `ouroboros-runner` | Makes each runner report the isolation it actually enforces. |
| 64 | ⬜ [#1373](https://github.com/NobuData/ouroboros/issues/1373) | M | DQ.7 · `ouroboros-rest` | Dispatches agent stages only to runners with an enforced sandbox and egress policy. |
| 65 | ⬜ [#1374](https://github.com/NobuData/ouroboros/issues/1374) | M | DQ.8 · `ouroboros-ui` | Adds the network policy and sandbox surfaces to the UI. |
| 66 | ⬜ [#1377](https://github.com/NobuData/ouroboros/issues/1377) | L | DQ.10 · `ouroboros-runner` | Proves the sandbox with escape, bypass and fail-open tests. |
| 67 | ⬜ [#1405](https://github.com/NobuData/ouroboros/issues/1405) | M | DT.6 · `ouroboros-rest` | Adds the emergency stop that aborts every running agent stage and blocks new ones. |
| | **P5 — Spend floor: a budget that stops a run** | | | |
| 68 | ⬜ [#92](https://github.com/NobuData/ouroboros/issues/92) | M | J.4 · `ouroboros-rest` | Settles priced token accounting (finish it or close it as superseded by the registry price catalogue), which the ledger's price column depends on. |
| 69 | ⬜ [#826](https://github.com/NobuData/ouroboros/issues/826) | M | J.6 · `ouroboros-rest` | Records metered against unmetered spend as a billing mode on the ledger. |
| 70 | ⬜ [#1478](https://github.com/NobuData/ouroboros/issues/1478) | M | EA.6 · `ouroboros-ui` | Produces the missing mockup and design spec for budgets and stopped states. |
| 71 | ⬜ [#1473](https://github.com/NobuData/ouroboros/issues/1473) | M | EA.1 · `ouroboros-db` | Adds repository, workflow, PR, user, stage and price provenance to every usage ledger row. |
| 72 | ⬜ [#1474](https://github.com/NobuData/ouroboros/issues/1474) | M | EA.2 · `ouroboros-db` | Adds the budgets schema with scopes, periods and limit outcomes. |
| 73 | ⬜ [#1475](https://github.com/NobuData/ouroboros/issues/1475) | L | EA.3 · `ouroboros-db` | Adds budget counters, expiring reservations and single-use grants. |
| 74 | ⬜ [#1476](https://github.com/NobuData/ouroboros/issues/1476) | M | EA.4 · `ouroboros-rest` | Resolves which budgets cover a call, strictest first. |
| 75 | ⬜ [#1477](https://github.com/NobuData/ouroboros/issues/1477) | M | EA.5 · `ouroboros-rest` | Adds the budgets API with role checks and audit. |
| 76 | ⬜ [#1479](https://github.com/NobuData/ouroboros/issues/1479) | M | EA.7 · `ouroboros-ui` | Adds the `/settings/spend` budgets surface. |
| 77 | ⬜ [#1480](https://github.com/NobuData/ouroboros/issues/1480) | L | EB.1 · `ouroboros-rest` | Adds BudgetGate, the reserve-and-settle service every spender calls. |
| 78 | ⬜ [#1518](https://github.com/NobuData/ouroboros/issues/1518) | M | EB.2 · `ouroboros-rest` | Wires the gate to ingested runs and to run admission. |
| 79 | ⬜ [#1483](https://github.com/NobuData/ouroboros/issues/1483) | M | EB.3 · `ouroboros-rest` | Calls the gate inside the executor's pre-flight and clamps output tokens to headroom. |
| 80 | ⬜ [#1484](https://github.com/NobuData/ouroboros/issues/1484) | M | EB.4 · `ouroboros-engine` | Turns a budget refusal into a designed stopped state in the engine, with a clean resume. |
| 81 | ⬜ [#1487](https://github.com/NobuData/ouroboros/issues/1487) | M | EB.7 · `ouroboros-ui` | Shows budget-stopped states on the run, queue and dashboard. |
| 82 | ⬜ [#1489](https://github.com/NobuData/ouroboros/issues/1489) | M | EB.9 · `ouroboros-rest` | Proves enforcement under concurrency, fallback hops and period turnover, failing closed. |
| | **P6 — Extend the loop (the RC2 feature set)** | | | |
| 83 | ⬜ [#371](https://github.com/NobuData/ouroboros/issues/371) | L | AZ.1 · `ouroboros-engine` | Makes the second-model review gate real: a second model reads the diff and votes. |
| 84 | ⬜ [#375](https://github.com/NobuData/ouroboros/issues/375) | M | AZ.5 · `ouroboros-engine` | Closes the loop: policy arms the merge and loop-created pull requests merge when every gate is green. |
| 85 | ⬜ [#1309](https://github.com/NobuData/ouroboros/issues/1309) | L | DH.5 · `ouroboros-engine` | Adds the provider-neutral native tool-loop executor so stages are no longer Claude-only. |
| 86 | ⬜ [#1305](https://github.com/NobuData/ouroboros/issues/1305) | L | DH.7 · `ouroboros-runner` | Runs agent stages on the customer's runners inside the P4 sandbox. |
| 87 | ⬜ [#1306](https://github.com/NobuData/ouroboros/issues/1306) | M | DH.6 · `ouroboros-engine` | Adds the CLI harness adapter kind (Codex, Cursor) for sandboxed stages. |
| 88 | ⬜ [#1323](https://github.com/NobuData/ouroboros/issues/1323) | L | DI.7 · `ouroboros-engine` | Adds best-of-n attempts, with the gates' evidence choosing the winner. |
| 89 | ⬜ [#1324](https://github.com/NobuData/ouroboros/issues/1324) | L | DI.8 · `ouroboros-engine` | Adds coordinator runs that plan and wait on child runs. |
| 90 | ⬜ [#1856](https://github.com/NobuData/ouroboros/issues/1856) | L | FK.1 · `ouroboros-runner` | Adds Windows and Intel-Mac runner builds with a PowerShell installer. |
| 91 | ⬜ [#1787](https://github.com/NobuData/ouroboros/issues/1787) | M* | — · `ouroboros-rest` | Brings invoke streaming overhead down to the +50 ms first-token bar. |
| 92 | ⬜ [#2018](https://github.com/NobuData/ouroboros/issues/2018) | S | FK.V · `ouroboros` | Validates Epic FK on one `main` commit and closes it. |
| | **P7 — Autonomy, a truthful site and the one public release** | | | |
| 93 | ⬜ [#1853](https://github.com/NobuData/ouroboros/issues/1853) | L | FJ.1 · `ouroboros-rest` | Adds the per-repository autonomy ladder from dry-run to auto-merge, promoted on evidence and demoted on regression. |
| 94 | ⬜ [#1614](https://github.com/NobuData/ouroboros/issues/1614) | M | EQ.6 · `ouroboros` | Writes the upgrade policy and drills an in-place upgrade of the hosted server from the image set the acceptance run recorded. |
| 95 | ⬜ [#1214](https://github.com/NobuData/ouroboros/issues/1214) | M | DF.1 · `ouroboros-docs` | Snapshots the documentation per release. |
| 96 | ⬜ [#1854](https://github.com/NobuData/ouroboros/issues/1854) | M | FJ.2 · `ouroboros` | Records the acceptance run: autonomous merge on the hosted server, with a budget breach and an egress denial each stopping a run. |
| 97 | ⬜ [#2019](https://github.com/NobuData/ouroboros/issues/2019) | S | FJ.V · `ouroboros` | Validates Epic FJ on one `main` commit and closes it. |
| 98 | ⬜ [#1417](https://github.com/NobuData/ouroboros/issues/1417) | S | DU.4 · `ouroboros-web` | Removes or labels the remaining demo statistics and mockup imagery on the marketing site. |
| 99 | ⬜ [#1419](https://github.com/NobuData/ouroboros/issues/1419) | XS | DU.6 · `ouroboros-web` | Fixes the marketing site's dead links, calls to action and footer. |
| 100 | ⬜ [#1424](https://github.com/NobuData/ouroboros/issues/1424) | M | DV.1 · `ouroboros` | Adds the feature-status manifest mapping each buyer-visible feature to the issues that make it true. |
| 101 | ⬜ [#1425](https://github.com/NobuData/ouroboros/issues/1425) | M | DV.2 · `ouroboros` | Generates the site's status data from the manifest and GitHub issue state. |
| 102 | ⬜ [#1426](https://github.com/NobuData/ouroboros/issues/1426) | M | DV.3 · `ouroboros-web` | Generates the Coming soon page from issue state, replacing the hand-written list at `/coming-soon`. |
| 103 | ⬜ [#1418](https://github.com/NobuData/ouroboros/issues/1418) | M | DU.5 · `ouroboros-web` | Brings the landing page and its feature matrix up to the MVP as released, moving each shipped feature off Coming soon. |
| 104 | ⬜ [#1428](https://github.com/NobuData/ouroboros/issues/1428) | S | DV.5 · `ouroboros-web` | Makes the landing page's feature tiles read the status data, so a tile cannot claim more than has shipped. |
| 105 | ⬜ [#1859](https://github.com/NobuData/ouroboros/issues/1859) | S | FL.1 · `ouroboros` | Cuts the release: the stack tag, release notes and `RELEASE` constant. This is the single public release. |
| 106 | ⬜ [#2017](https://github.com/NobuData/ouroboros/issues/2017) | S | FL.V · `ouroboros` | Validates Epic FL on one `main` commit and closes it. |
| 107 | ⬜ [#1615](https://github.com/NobuData/ouroboros/issues/1615) | M | EQ.4 · `ouroboros-docs` | Reconciles the runbook, HOSTING.md and the docs site against what the 30-day hosted window showed; lands when #1612's window ends. |

## Issues created for this plan

All are on the `RC1` or `RC2` milestone and on the matching project board.

| Issue | Ref | Covers |
|-------|-----|--------|
| ⬜ [#2113](https://github.com/NobuData/ouroboros/issues/2113) | Epic FQ | Skill Workflows — `implement`, `code-review`, `fix-code` (`RC2`) |
| ⬜ [#2114](https://github.com/NobuData/ouroboros/issues/2114)–[#2116](https://github.com/NobuData/ouroboros/issues/2116), [#2118](https://github.com/NobuData/ouroboros/issues/2118)–[#2120](https://github.com/NobuData/ouroboros/issues/2120) | FQ.1–FQ.3, FQ.5, FQ.6, FQ.V | Pull-request runs, the two new workflows, the template pack, the acceptance run, validation |
| ⬜ [#2121](https://github.com/NobuData/ouroboros/issues/2121) | Epic FR | Release 1 Readiness — the loose ends (`RC1`) |
| ✅ [#2122](https://github.com/NobuData/ouroboros/issues/2122) | FR.1 | Uncommitted order document and site rewrite |
| ⬜ [#2123](https://github.com/NobuData/ouroboros/issues/2123) | FR.2 | Boards, milestones and labels disagree with the order; Priority and Effort fields have no options |
| ⬜ [#2124](https://github.com/NobuData/ouroboros/issues/2124) | FR.3 | Amendments not yet written onto their issues |
| ⬜ [#2125](https://github.com/NobuData/ouroboros/issues/2125) | FR.4 | The two missing RC roadmap files |
| ⬜ [#2126](https://github.com/NobuData/ouroboros/issues/2126) | FR.5 | Unverified landing-page claims and two-month-old competitor data |
| ⬜ [#2127](https://github.com/NobuData/ouroboros/issues/2127) | FR.V | Validation |

[#2117](https://github.com/NobuData/ouroboros/issues/2117) (FQ.4, the roadmap skills) is deferred: open, `v2`, off the milestone and
not in this order. [#1851](https://github.com/NobuData/ouroboros/issues/1851) was closed as superseded. [#1612](https://github.com/NobuData/ouroboros/issues/1612), [#1418](https://github.com/NobuData/ouroboros/issues/1418) and [#1426](https://github.com/NobuData/ouroboros/issues/1426)
carry decision comments.

## Amendments (applied by FR.3, [#2124](https://github.com/NobuData/ouroboros/issues/2124))

| Issue | Amendment |
|-------|-----------|
| [#1850](https://github.com/NobuData/ouroboros/issues/1850) | Cite runbook #58, not #1615, which waits on a window FI.1 itself starts. |
| [#1859](https://github.com/NobuData/ouroboros/issues/1859), [#1854](https://github.com/NobuData/ouroboros/issues/1854), [#2012](https://github.com/NobuData/ouroboros/issues/2012) | One release: one docs snapshot and one set of notes; the upgrade starts from FI.1's recorded images; #1851 is superseded. |
| [#1612](https://github.com/NobuData/ouroboros/issues/1612) | SSO and KMS custody are optional configuration; domain `ouroboros.build`. |
| [#1305](https://github.com/NobuData/ouroboros/issues/1305) | Name DP.2–DP.6 and DQ.2–DQ.7 as its prerequisites. |
| [#1329](https://github.com/NobuData/ouroboros/issues/1329) | It measures the draft-pull-request loop; #1854 repeats the set. |

## Competitors and where Ouroboros wins

Competitor facts are from the gap analysis of 2026-10-10
(`ouroboros-studio/reports/Ouroboros competitor gap analysis.md`) and were not re-checked
for this document; the Ouroboros column is today's issue state.

| Competitor | What it is | Where it is ahead today | Our advantage |
|------------|-----------|-------------------------|---------------|
| **Cognition Devin** | Broadest executor: many intake surfaces, coordinator and child sessions, Devin Review with an auto-merge toggle | Intake breadth, auto-merge, self-fixing review, recorded test sessions | Third-party model keys are stated unsupported and the control plane is theirs; ours is self-hosted with any provider per stage, and merge is gated on evidence per acceptance criterion |
| **Cursor cloud agents** | Agents started from Slack, GitHub, Linear and API; Automations; self-hosted worker pools | Event and alert triggers, evidence (video, logs) on the PR, post-deploy "Rollouts" | No on-premises control plane; no stage-based workflow with a different model per stage; no merge gate |
| **GitHub Copilot cloud agent / Agentic Workflows** | Owns the system of record; Markdown workflows compiled to Actions with safe outputs and budgets | Zero-install distribution, native checks and approvals | Bounded to one repository, one PR and a 59-minute session; our runs span stages, retries, a farm on owned hardware and a visual builder with a lossless code DSL |
| **Claude Code (cloud) / Codex cloud** | Model vendors' own executors and review | Executor quality, review, scheduling | Single-vendor; Ouroboros routes them as stage executors (#1308 shipped, #1306 planned) and adds routing, gates, budgets and a farm around them |
| **Factory** | Enterprise executor, self-hosted including air-gapped | Shipped self-hosted control plane with SSO; the closest like-for-like | Open Apache-2.0 core, visual builder plus DSL, pre-run sizing, evidence matrix; they publish no price |
| **Linear** | Tracker with "Loops", coding sessions, adaptive routing and spend limits at list price | Owns the backlog; spend limits and an inbox already shipped | Tracker-neutral (GitHub today; Jira, Linear and GitLab filed), customer-hosted, builds and tests on customer hardware |
| **Warp Oz, Tembo, Coder** | Orchestrators over other vendors' agents, with self-hosted workers or in-VPC | Multi-harness today; Coder has an AI gateway and agent firewall | Orchestration and transcripts stay in the vendor cloud for Warp; none shows a stage workflow, per-stage routing or an evidence-gated merge |
| **OpenHands** | Open-source executor with an enterprise self-hosted tier | Mature open executor and community | An executor, not a delivery loop: no intake sizing, gates, farm or decision inbox |
| **CodeRabbit and review point products** | AI review on pull requests | Review depth, installed base | Review is one gate among several here, and its findings start a fix round on their own (#2115, #2116) |
| **Temporal, Hatchet** | General durable workflow engines | Durability, replay, scale | They are engines without the software-delivery domain; the execution ADR already weighed them as the layer underneath |

**The advantages that are real today** (closed issues): a control plane the customer hosts
end to end; a visual workflow builder with a round-trip code DSL; per-stage routing across
Anthropic, OpenAI-compatible and Ollama; pre-run issue sizing; the acceptance-criteria
evidence matrix; builds and hardware-in-the-loop tests on customer machines; the Needs You
inbox. **The ones that are still claims** until this order lands: autonomous merge (#375),
AI review (#371), spend hard stops (P5), a sandbox (P4), a deployment that has run in
production (#1612) and a published success rate (#1329).

## Gaps in the design

| # | Gap | Effect | Where it is handled |
|--:|-----|--------|---------------------|
| 1 | `docs/ROADMAP_RC1_WORKERS_ONLINE.md` and `docs/ROADMAP_RC2_EXTEND_THE_LOOP.md` are linked from 15 open issues and exist in no branch or history of this repository | The "RC2 MVP Definition" that FJ.2 must evidence cannot be read; P4–P6 here are reconstructed from the issues' own dependency lines | FR.4, #2125 |
| 2 | The RC2 milestone (18 issues), the RC2 board (427 items) and this order (107) disagree; about 280 open board tickets are outside the order | Nothing on GitHub says what the release contains | FR.2, #2123 — needs the owner's in-or-after decision |
| 3 | Intake and PR state are polled; webhooks (Epic ES, #122), event triggers (EW.2–EW.5) and the SSE channels (#89, #317) are outside this order | The hosted server sees new issues on a poll interval (a person queues them from the Issues tab, by design), and a review a *person* submits on GitHub does not start `fix-code` (Ouroboros's own review does) | First promotion after the release |
| 4 | No revert detection in the order (FC.1 #1709, FC.2 #1710) | The ladder can demote only on a red post-merge gate, not on a revert | Promote FC.1 and FC.2 with their two prerequisites, or accept for Release 1 |
| 5 | Commit provenance and signing (Epic DS) is outside the order | Auto-merged commits are unsigned; a branch rule requiring signatures blocks the loop | Add DS.1–DS.5 to P4 if `main` requires signed commits |
| 6 | Nothing coordinates concurrent runs on one repository beyond isolation (#1857): no rebase onto a moved base, no merge-queue awareness, no ordering by issue dependency | Raising the ceiling yields pull requests that conflict with each other | Not filed — see expansion 1 |
| 7 | `code-review` and `fix-code` chaining can loop | Two workflows that trigger each other need a stop | Round limit in #2116 |
| 8 | `fix-code` hard-codes `KenSuenobu/apiome` and `code-review` cites `apiome-rest` rules | The skills the workflows are modelled on point at another repository | #2118 |
| 9 | No MCP client or server (Epics ET, EU) | Every listed competitor has one; agents cannot use customer tools, and other tools cannot drive Ouroboros | Protocols & Surfaces, after the release |

## Where to expand to lead on job coordination and workflow execution

1. **A delivery scheduler, not a queue.** Order runs by issue dependency, detect overlapping
   change sets before dispatch, rebase and re-verify when the base moves, and feed a merge
   queue. No competitor in the analysis describes this; it is what makes many concurrent
   loops on one repository useful. Builds on #1324 and #1857. Not filed.
2. **Event, schedule and alert triggers** (EW.2–EW.5, #1683) with trigger trust (P4) already
   in place — this is table stakes at Devin, Cursor and Linear, and the trust gate is the
   part they do not document.
3. **Workflows that are measured like code.** Turn the reference benchmark (#1329) into a
   regression suite a workflow version must pass to publish, with canary publishing and
   side-by-side versions; feed outcomes into learned routing (#209) and best-of-n (#1323).
4. **Replay and fork.** Re-run a finished run from any stage with a different model or
   prompt, from recorded inputs. Durable-engine vendors have replay; none ties it to
   cost, gates and evidence. Not filed.
5. **Publish the gate as a required status check** and an attestation, so evidence is
   judged in GitHub's own vocabulary (the gap analysis's recommendation; pairs with DS).
6. **Fleet economics.** Auto-scaling runners (#263), a shared build cache (#264), warm
   per-repository workspaces and cost-aware placement — the farm is the one asset no
   executor vendor has.
7. **Open on both sides.** MCP client and server (ET, EU), Agent Skills import and export
   (#1693, #1698) and an importer for GitHub Agentic Workflow Markdown, so Ouroboros is
   where other vendors' agents and workflow files are governed.
8. **Timed escalation on human decisions** (#475). The analysis found no competitor that
   describes it; with the inbox shipped it is a small step to a stated differentiator.
9. **Multi-repository changes.** Coordinator runs (#1324) are confined to the parent's
   repositories; a change set spanning services with one linked verification is unclaimed
   ground.
