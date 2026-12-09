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

*Written 2026-12-05 against `main` at `f237fe19`. **Corrected 2026-12-07** against `main` at
`8334e5a6`, after the validation of the skill pack (#2120) failed. It succeeds
[`finished/ROADMAP_OOE_RC1.md`](finished/ROADMAP_OOE_RC1.md).*

**Why this was corrected.** The first version was built from each ticket's own
*Dependencies* line. Those lines were consistent — every hard dependency pointed at an
earlier row or a closed ticket — and the order was still wrong, because the tickets
themselves were: they named things that do not exist in the code, contradicted behaviour
that had shipped since they were written, depended on work no ticket owned, or had been
closed without their acceptance criteria being shown. For this version every open ticket
was read against the code. What that found, ticket by ticket, is in
[`ROADMAP_OOE_RELEASE_1_AUDIT.md`](ROADMAP_OOE_RELEASE_1_AUDIT.md); this file is the
order that results. It has 194 rows where the first had 107: 39 existing tickets added, 29 found missing (28 and their validation, filed 2026-12-07 as Epic FS [#2155](https://github.com/NobuData/ouroboros/issues/2155)), and 19 added on 2026-12-08 by the public service review (Epic FT's ten and nine pulled-in tickets); none removed. 24 of 194 are done. Open rows by size: XS 2 · S 49 · M 87 · L 32.

**Amended 2026-12-08: a public service floor.** The order was then read as the plan for a public, multi-user hosted service rather than for the loop alone. That review ([audit § Public service review](ROADMAP_OOE_RELEASE_1_AUDIT.md#public-service-review-2026-12-08)) found what a first launch needs beyond a working loop: rules on `main`, supply-chain scanning, security headers on the public application, a deployment-wide capacity limit, email that arrives, account erasure and export, a hosted quickstart, support, a data-handling record, operational metrics and alerts, a status page and a changelog. It adds phase **P5b**, Epic FT [#2190](https://github.com/NobuData/ouroboros/issues/2190) (nine tickets and a validation), nine existing tickets pulled onto the `RC2` milestone, decisions D20–D23 and one owner block. The order now has 194 rows.

**Where the project stands.** The hosted server is live at `app.ouroboros.build`, running
`latest` images with one runner on its own host; its thirty-day window opened on
2026-12-06 ([log](reference-deployment/LOG.md)). The three skill workflows are merged.
Their validation did not pass: five defects are open (#2145–#2149), one of them a security
defect tracked privately. No chain run has happened on the hosted server. Three things
this plan leaned on were closed without evidence: the acceptance run (#1850, #2012), the
reference-run bundle (#1327) and the readability fix (#2111). The end-to-end suite has
passed once in its last 122 runs, and the release workflow refuses a tag while it is red.
443 open tickets carry the `mvp` label and are not in this order.

**Decisions taken (owner, 2026-12-05).** The hosted server is `ouroboros.build`. There is
one release and no separate RC1 cut. The owner hosts it from the published Docker images,
so the machine, the model key, SSO and KMS custody are deployment configuration, not
release decisions. A person queues each issue from the Issues tab, by design. The
marketing site shows only what ships now, with everything else and pricing on a Coming
soon page. The MVP skill pack is `implement`, `code-review` and `fix-code`, with
`fix-code` running automatically after the code review completes; the roadmap skills and
later skills are out of scope.

**The release in one line.** Fix what the validation found and run the chain once on the
hosted server; make the test gates green and tag a first internal version; let the loop
work its own backlog, UI first; publish a success rate; add the safety and spend floors;
define the path on which a loop pull request can merge and extend the loop; prove it on
the hosted server; then cut **one** public release at FL.1 (#1859).

**How to read the table.** Work top to bottom; a ticket never depends on one below it.
**✅** = closed on GitHub, **⬜** = open, **🆕** = found missing by the audit and not yet
filed. The audit's 29 missing tickets are filed as Epic FS ([#2155](https://github.com/NobuData/ouroboros/issues/2155)); their
rows carry the issue number, and the `FS.n` reference in the text names the same ticket. GitHub wins over this file. Validation tickets (`[X.V]`) are rows: an
epic closes with its validation, and the first version left seventeen of them out.

Each row's last cell ends with what the audit found, in bold where it changes how the
ticket is run:

- **Amend first** / **Rewrite** — the ticket's text is wrong against the code; correct it
  from its audit entry before starting, or the work will be built to the wrong description.
- **Decision D*n*** — waits for one of the decisions listed below.
- **Needs you** — part or all of it cannot be done by `/implement` or by a loop run.
- **Added** / **Moved** — not where, or not at all, in the first version.
- **Split** — too large or two tickets in one; split it when it is started.

**▶ You do this** blocks are not tickets. They sit inside the order at the point where the
next ticket needs them.

**Size** is the ticket's own *Level of effort*; `*` marks a size given here because the
ticket states none. Several sizes are disputed by the audit and say so in the row.

## Decisions this order waits for

Each is recorded on the issue named, then in this table. A recommendation is the audit's,
not a decision.

| # | Decision | Recommended | Blocks |
|--:|----------|-------------|--------|
| D1 | May a comment-only review and a fix report be posted while the repository is in dry-run? (#2146) | Yes: they approve and merge nothing | #2119 and everything after it |
| D2 | Do pull-request runs keep their second, verification branch? (#2149) | **Decided 2026-12-07:** pushed so the farm can build the pull request's code, deleted when the run ends; correct the two criteria | #2120, #1363 |
| D3 | What admits a live run when dry-run is off, and when is a loop pull request not a draft? (FS.18) | The autonomy rung of #1853 is the switch; dry-run stays draft-only | #375, #1853, #1854 |
| D4 | Internal stack tags before the public release? Its name and version; one home for release notes; are images pulled without a login? (FS.28) | Tag internally from the first green e2e run; the public release is the last tag | #1614, #1612, #1854, #1859 |
| D5 | The 443 `mvp` tickets outside this order, and the recovered RC2 gate item that every governance roadmap's MVP gate be closed (#2123, #2125) | Drop that item for Release 1 and relabel what follows the release | #1859's "every MVP issue is closed" |
| D6 | Who closes the issue when a loop pull request merges? (FS.13) | Ouroboros, when its mirror sees the merge | The loop working its backlog without a person closing each issue |
| D7 | A budget-stopped run: a new status or a system hold; does a per-run cap breach still cancel; are held runs exempt from the wall-clock limit? (FS.19) | A hold with a reason, exempt from the limits | #1478, #1518, #1484, #1487 |
| D8 | Are a loop run's build and test jobs sandboxed as agent work? (FS.22) | Yes: they are what executes model-written code | #1373, the hosted self-build pool |
| D9 | Where an agent stage runs for Release 1: the engine (today) or a runner sandbox (#1305) | Keep the order, and say plainly in the threat model what P4 covers before #1305 | #1367, the meaning of P4 |
| D10 | Trigger trust: the default for untrusted authors on a public repository, and the carve-out for the product's own review comments (#1343, #1344) | Hold for approval; an internal chain is not an event | #1343, #1344 |
| D11 | One review mechanism or two (#371) | One: the merge gate reads the `code-review` run's result | #371, #375 |
| D12 | Do #1323, #1324, #1856 and #1787 follow the release? | Yes | Size of P6; #1854's "mixed-platform fleet" wording |
| D13 | UI polish: the stat numeral face and coloured counts (#2039); sign-off of the dashboard; splitting #2045–#2047 | Keep mono numerals; split per module | #2039, #2043, #2045–#2047 |
| D14 | Site: hold or redeploy the site image now; `/status` or `/coming-soon`; mockups framed with the real host name | Redeploy after #2126; keep `/coming-soon` | #2126, #1417, #1419, #1426 |
| D15 | Legal: is sign-up on the hosted application open, and who writes the privacy policy and hosted-use terms | Needs an entity and counsel; start now | #1442–#1445; a public launch |
| D16 | What the published success rate describes: which workflow, which deployment, judged by whom (#1329) | The shipped skill chain on the hosted server | #1329, the site figure |
| D17 | The ten-minute e2e budget (FS.7); whether `docs/ARCHITECTURE.md` still lists every variable (FS.17) | Shard; retire the list in favour of the generated reference | FS.7, FS.17 |
| D18 | #92's re-scope; fix or defer #1473 | Re-scope; defer #1473 with the usage API | #92, #826, #1473 |
| D19 | The model path for a non-Anthropic CLI harness; Cursor's terms (#1306) | An OpenAI-format facade, or #1306 follows the release | #1306 |
| D20 | Launch posture: is sign-up on the hosted application held for administrator approval at the public release, or open? | Held for approval (already built, account approval); open it only after FT.4, FT.5 and #1626 have run for a month | Opening sign-up; FT.5, FT.7 |
| D21 | A deployment-wide ceiling on live runs and the rule for sharing it between workspaces (FT.4) | Deployment ceiling 4; round-robin by workspace, oldest first within one | FT.4, #1624 |
| D22 | The checks required on `main`, and whether loop pull requests need one approving review (FT.1) | `rest`, `engine`, `ui`, `db`, `runner`, `docs` now; `e2e/smoke` once FS.7 holds; one review until the autonomy ladder promotes a repository | FT.1, #375 |
| D23 | Retention on the hosted server for run transcripts, diffs, build artifacts and audit rows (FT.9) | Transcripts and diffs 90 days, artifacts 30 days, audit 1 year | FT.9, #1444, #1445 |

## What a loop run can do

Read from the engine on `main`. A model stage has five tools — read, glob, grep, edit,
write — inside the run's working tree. It has no shell, no `git`, no `gh`, no network, no
way to delete or rename a file, to produce an image, or to ask a person a question. The
engine commits, names the branch and pushes; REST opens the pull request, as a draft,
with a body that says `Refs #n`; build and test stages run on the farm.

So a loop run cannot, today: regenerate a generated file or a lockfile, capture a
screenshot or an e2e baseline, run a script, edit a CI workflow (refused by policy), post
to GitHub, or run the integration and end-to-end suites. And after a loop pull request
is opened, a person marks it ready, merges it, closes the issue and redeploys the host.
FS.1–FS.4 and FS.11–FS.15 close the gaps that can be closed before the release; the rest
is why rows say **Needs you**.

Until the trigger-trust rows (#1342–#1348) are done: queue only issues written by
maintainers, and do not run workflows on pull requests from forks.

## The next few weeks

Dates are targets. No velocity has been recorded for this order.

| Week of | Goal | Rows | Needs the owner |
|---------|------|------|-----------------|
| 2026-12-07 | Decisions D1, D2, D4, D5; the security defect and the policy file; the suites able to go green | #2145, #1401, #2146, #2149, #2147, FS.5, FS.6 | Decide D1, D2, D4, D5; file the 🆕 tickets (✅ filed as #2155–#2184); fix the apex certificate; ▶ repository security settings and SMTP; hold or accept the public comparison; push the roadmap branch for #2125 |
| 2026-12-14 | The skill path made honest; green gates; first internal tag | FS.1–FS.4, FS.10, #2126, FS.7, FS.8, FS.17, FS.28 | CI dispatch for baselines; tag; move the hosted server off `latest` |
| 2026-12-21 | The chain run on the hosted server — **self-building** | #2119, #2148, #2120, FS.27 | ▶ Hook up the hosted team; ▶ deploy the self-build workers; the run itself |
| 2026-12-28 | The loop works its own backlog, UI first | FS.11–FS.15, #2056, #2038 onward | Queue, review, merge; screenshots until FS.15's job exists |

## The order

| # | Issue | Size | Ref · module | What it does |
|--:|-------|:----:|--------------|--------------|
| | **P0 — Already shipped, listed because everything below stands on it** | | | |
| 1 | ✅ [#57](https://github.com/NobuData/ouroboros/issues/57) | S | 7.3 · `ouroboros` | Published the stack's images to GHCR. **Reverted** by #2135 on 2026-12-06: images are published to `registry.apiome.dev`, which asks for a login (decision D4). |
| 2 | ✅ [#1610](https://github.com/NobuData/ouroboros/issues/1610) | M | EQ.1 · `ouroboros` | Defines the release train: one stack version mapped to the image tags and module versions that make it up. |
| | **P1 — The hosted server (done, with two things closed unproven)** | | | |
| 3 | ✅ [#2122](https://github.com/NobuData/ouroboros/issues/2122) | S | FR.1 · `ouroboros` | Commits the order document and the marketing-site rewrite, which exist only on a working tree; first, because `/implement` commits with `git add -A`. Landing it also removes the withdrawn claims from the public site. |
| 4 | ✅ [#2124](https://github.com/NobuData/ouroboros/issues/2124) | S | FR.3 · `ouroboros` | Writes this order's amendments onto the seven issues that still describe the plan it replaced. It amended seven issues; the site and safety tickets were not among them — see the audit. |
| 5 | ✅ [#2111](https://github.com/NobuData/ouroboros/issues/2111) | S* | bug · `e2e` | Moves three shipped pages into the readability matrix so e2e leg 8 goes green again. **Unproven:** no readability run has happened since it closed; FS.8 proves it. |
| 6 | ✅ [#2100](https://github.com/NobuData/ouroboros/issues/2100) | S* | AG.V · `ouroboros` | Fixes the runner heartbeat reporting no memory figure on macOS 27. |
| 7 | ✅ [#58](https://github.com/NobuData/ouroboros/issues/58) | S | 7.4 · `ouroboros` | Writes the deployment runbook: compose on one host from published images, TLS, production env checklist, backup and upgrade. |
| 8 | ✅ [#1611](https://github.com/NobuData/ouroboros/issues/1611) | M | EQ.2 · `ouroboros-rest` | Turns HOSTING.md's go-live checklist into a `preflight` command that fails on a misconfigured deployment. |

#### ▶ You do this — Set up the hosted site

**Done 2026-12-06** except SMTP (`OURO_SMTP_URL` is unset) and the apex certificate — see *Site and repository, now* below. **When:** after #58 (runbook) and #1611 (preflight) are merged, before #1416. Target: week of 2026-12-14.

- [ ] A host with Docker, reachable on 443, and nothing else published
- [ ] DNS: `app.ouroboros.build` → the application; `farm.ouroboros.build` → the build-farm gateway (`ouroboros.build` itself stays the marketing site)
- [ ] TLS certificates for both names; the farm gateway also verifies runner client certificates (`HOSTING.md` § 4)
- [ ] A GitHub OAuth app whose callback is on `app.ouroboros.build`, with `BETTER_AUTH_URL` set to that origin, not REST's address
- [ ] Production secrets generated — none of the `.env.example` values
- [ ] The stack started from the published images: `db`, `flyway` (once), `engine`, `rest`, `ui` (`HOSTING.md` § 6)
- [ ] SMTP for invitations and Needs You email
- [ ] Left off for this release: SSO and KMS custody

**Done when:** the preflight passes, a full GitHub sign-in works, `/internal/*` is unreachable from outside, and `ouroboros.users` holds no demo accounts (`HOSTING.md` § *Things to verify before going live*).

| # | Issue | Size | Ref · module | What it does |
|--:|-------|:----:|--------------|--------------|
| 9 | ✅ [#1416](https://github.com/NobuData/ouroboros/issues/1416) | S | DU.3 · `ouroboros-ui` | Removes the same withdrawn claims (SOC 2, SSO/SAML) from the application's sign-in page, which the hosted server will show. The badge row is clean; the sentence "…and merges" and the SSO offer remain (FS.10). |

#### ▶ You do this — Deploy the first workers for testing

**Not done as written:** the log records one runner, on the stack's own host. Repeated under *The first internal tag*. **When:** after #1416, before #1850 (the acceptance run uses them). Target: week of 2026-12-14.

- [ ] The runner release that carries the #2100 fix is published
- [ ] Two machines other than the host
- [ ] On the Build Farm page, mint an enrollment token for each and run the install one-liner (`https://farm.ouroboros.build/install.sh`); run one of the two as the container image
- [ ] A pool containing both, set as the workspace default

**Done when:** both show **online** on the Build Farm page with a version and a memory figure, and a submitted build runs on each.

| # | Issue | Size | Ref · module | What it does |
|--:|-------|:----:|--------------|--------------|
| 10 | ✅ [#1850](https://github.com/NobuData/ouroboros/issues/1850) | M | FI.1 · `ouroboros` | Closed by maintainer decision on 2026-12-06 **without a recorded run**: no report in `docs/acceptance/`, the deployment ran `latest` with one runner on its own host. FS.27 records it for real. |
| 11 | ✅ [#2012](https://github.com/NobuData/ouroboros/issues/2012) | S | FI.V · `ouroboros` | Validates Epic FI on one `main` commit and closes it. Closed by the same decision. |
| | **P2 — The three skills (`implement` → `code-review` → `fix-code`): shipped, validation failed** | | | |
| 12 | ✅ [#2114](https://github.com/NobuData/ouroboros/issues/2114) | L | FQ.1 · `ouroboros-rest` | Lets a run take an existing pull request as its subject, check out its branch and push only to that branch. |
| 13 | ✅ [#2115](https://github.com/NobuData/ouroboros/issues/2115) | L | FQ.2 · `ouroboros-engine` | Ships `code-review` as a workflow that starts when `implement` opens its pull request, posts one review with severity-tagged suggested diffs, and never approves or merges. Its review cannot post on a live run (#2146). |
| 14 | ✅ [#2116](https://github.com/NobuData/ouroboros/issues/2116) | L | FQ.3 · `ouroboros-engine` | Ships `fix-code` as a workflow that starts itself when the code review completes with findings, fixes them, builds, pushes to the same branch and reports per comment. Same (#2146). |
| 15 | ✅ [#2118](https://github.com/NobuData/ouroboros/issues/2118) | M | FQ.5 · `ouroboros-db` | Seeds `implement`, `code-review` and `fix-code` as chained product templates bound to registry skills, with the repository's own copy taking precedence. No test rehearses the three templates unedited. |

#### ▶ You do this — Site and repository, now

**When:** this week; none of it waits for a ticket.

- [ ] `https://ouroboros.build` presents a certificate for another host and port 80 is refused; only `www` works, while the site names the apex as canonical. Fix the DNS record or the certificate
- [ ] The comparison against seven products is public and unverified (`www.ouroboros.build`, dated 10 October): hold the site image at a tag before it, or accept it until #2126 closes (D14). Every push to `main` under `ouroboros-web/` publishes `latest`
- [x] Turn on private vulnerability reporting for the repository (with #1401) — on by 2026-12-08
- [ ] Record the four running image digests in `docs/reference-deployment/LOG.md` (FS.27)
- [ ] Push the local branch `docs/rc1-rc2-roadmaps-and-projects` (#2125)

**Done when:** each box is ticked or its decision is recorded.

| # | Issue | Size | Ref · module | What it does |
|--:|-------|:----:|--------------|--------------|
| | **P2a — Before the first chain run on the hosted server (was two rows; the validation of 2026-12-07 found the rest)** | | | |
| 16 | ✅ [#2145](https://github.com/NobuData/ouroboros/issues/2145) | M* | bug · `ouroboros` | Security defect, tracked in a private advisory. Fixed before the hosted chain run. |
| 17 | ⬜ [#1401](https://github.com/NobuData/ouroboros/issues/1401) | S | DT.1 · `ouroboros` | Publishes SECURITY.md and the vulnerability disclosure policy. **Moved up from 39.** No `SECURITY.md` exists while an advisory is already open. Private vulnerability reporting was turned on by 2026-12-08. **Needs you:** mailbox and safe-harbour wording. |
| 18 | ✅ [#2146](https://github.com/NobuData/ouroboros/issues/2146) | M* | bug · `ouroboros-rest` | **Decision D1.** Live runs need dry-run on; reviews and fix reports post only with it off. Blocks #2119. |
| 19 | ✅ [#2149](https://github.com/NobuData/ouroboros/issues/2149) | S* | bug · `ouroboros-rest` | Pull-request runs push a second, verification branch, deleted when the run ends (D2). #1363 must allow that push and that one delete. |
| 20 | ✅ [#2147](https://github.com/NobuData/ouroboros/issues/2147) | M* | bug · `ouroboros-rest` | Makes the 18 integration tests red since Epic FQ pass again, including the 14 that prove #2114's push refusal. |
| 21 | ✅ [#2156](https://github.com/NobuData/ouroboros/issues/2156) | M | FS.5 · `ouroboros-rest` | Make `ouroboros-rest · integration` able to go green at all. **Needs you:** someone with CI access confirms the three green runs. |
| 22 | ✅ [#2157](https://github.com/NobuData/ouroboros/issues/2157) | M | FS.1 · `ouroboros-engine` | Puts an engine preamble before every skill-mode stage's skill: the five file tools, what the engine publishes, what the farm checks, what cannot be produced, and an `OPEN QUESTION:` line that ends the run `needs_human`. V164 drops CHANGELOG from the seeded `implement` prompt. |
| 23 | ✅ [#2158](https://github.com/NobuData/ouroboros/issues/2158) | S | FS.2 · `scripts` | Gives the agent the error, not the last sixty lines of a six-module log: a red `scripts/self-build.sh` ends with an excerpt of each failed step that fits the engine's tail for one or two failures. |
| 24 | ✅ [#2159](https://github.com/NobuData/ouroboros/issues/2159) | M | FS.3 · `ouroboros-rest` | A pull request merged on GitHub is seen as merged by Ouroboros without anyone pressing anything: a sweep on the backlog sync's cadence syncs every open mirrored pull request of an active source, and the sync that first sees a merge finishes the run as `merged`. Host reviews are not stored yet. |
| 25 | ✅ [#2160](https://github.com/NobuData/ouroboros/issues/2160) | S | FS.4 · `ouroboros-rest` | Connecting the backlog before the model route no longer leaves every issue unsized: saving a route sizes the waiting issues, the Issues tab names the missing `implement`/`docs` route, and V165 gives every workspace both task kinds so the route can be created. |
| 26 | ✅ [#2161](https://github.com/NobuData/ouroboros/issues/2161) | XS | FS.10 · `ouroboros-ui` | The sign-in page says the loop opens a draft pull request, not that it merges, and offers enterprise SSO only where a provider is configured — none can be before #722. |
| 27 | ✅ [#2126](https://github.com/NobuData/ouroboros/issues/2126) | M | FR.5 · `ouroboros-web` | Traces every claim on the rewritten landing page to a closed issue and re-reads each competitor's documentation for the feature matrix, before the site image is deployed. **Moved up from 32.** The comparison it was meant to check before deployment is already public at `www.ouroboros.build`. **Needs you:** it reads seven vendors' documentation on the web; a loop run cannot. Also remove the two Coming-soon entries that shipped (#2115, #2116). |

#### ▶ You do this — Repository security settings and email

**When:** now; none of it waits for a ticket. Added by the public service review (2026-12-08); a Claude session could not change these settings (its GitHub access refuses repository-settings writes).

- [ ] Settings → Code security: turn on **secret scanning** and **push protection**
- [ ] Turn on **Dependabot alerts** and **Dependabot security updates**; `.github/dependabot.yml` (committed with this amendment) keeps version-update pull requests off, so only security updates open
- [ ] An SMTP provider for `ouroboros.build`, `OURO_SMTP_URL` set on the hosted server, and SPF, DKIM and DMARC records for the sending domain (FT.5 proves delivery)

**Done when:** the repository's security settings show all four on, and a held sign-in on the hosted server emails the administrators.

#### ▶ You do this — Hook up the hosted team for testing the build

**When:** after the rows above, before #2119.

- [ ] A workspace for Ouroboros on `app.ouroboros.build`, with the people who will test invited and given roles (at least one with loop approval)
- [ ] **First** a model provider key, an alias and a route for each stage the three workflows use — an issue synced before a route exists stays unsized until **Re-estimate all** is pressed (FS.4)
- [ ] Then the backlog source connected to `NobuData/ouroboros` with a GitHub token that can push a branch and open a pull request
- [ ] The three templates instantiated: `implement`, `code-review`, `fix-code`
- [ ] Live execution switched on for the deployment; the workspace left in dry-run, so every pull request is a draft (and, until D1 is implemented, no review is posted)
- [ ] Slack is optional: Needs You works in the application and by email

**Done when:** the Get Started readiness check shows nothing blocking, and an issue from this repository appears, sized, on the Issues tab.


#### ▶ You do this — Deploy the self-build workers

**When:** together with the hosted-team step, before #2119 (its first run is on this pool). The page is *Developing Ouroboros with Ouroboros* in the deployment docs.

- [ ] Build `scripts/self-build.Dockerfile` and push the image to a registry the runners can pull from
- [ ] A pool with **Executor** `container` and that image, a runner enrolled in it, set as the workspace default
- [ ] In **Implement** and **Fix code**, set the `build` stage's command to `scripts/self-build.sh build` and the `test` stage's to `scripts/self-build.sh test`, and publish both — the seeded stages carry no command
- [ ] Submit a build of `main` with each command. This is the first time five of the six module phases run in the image, and the check that a container job can read its checkout (the runner creates it for its own user; the image runs as another)
- [ ] Expect every build and test stage to run the whole repository until FS.12; give `scripts/skill-chain-acceptance.sh` a longer `--timeout` than its hour

**Done when:** both submitted builds pass on that pool.

| # | Issue | Size | Ref · module | What it does |
|--:|-------|:----:|--------------|--------------|
| 28 | ⬜ [#2119](https://github.com/NobuData/ouroboros/issues/2119) | M | FQ.6 · `ouroboros` | Runs the three-skill chain once against `NobuData/ouroboros` on `ouroboros.build` and counts every human action it needed. Tooling landed in #2144. The run is the owner's; it cannot pass until D1, #2145, FS.1–FS.4 are done. |
| 29 | ⬜ [#2148](https://github.com/NobuData/ouroboros/issues/2148) | S* | bug · `ouroboros-docs` | The four screenshots are captured from the real run. **Needs you:** a seeded stack and Docker, or the FS.15 job. |
| 30 | ⬜ [#2120](https://github.com/NobuData/ouroboros/issues/2120) | S | FQ.V · `ouroboros` | Validates Epic FQ on one `main` commit and closes it. Ran once on 2026-12-07: not passed. Re-run after the rows above. |
| | **P2b — Green gates: nothing below can be validated, benchmarked or released while these are red** | | | |
| 31 | ⬜ [#2162](https://github.com/NobuData/ouroboros/issues/2162) | S | FS.6 · `scripts` | Make the reference run able to finish. |
| 32 | ⬜ [#2163](https://github.com/NobuData/ouroboros/issues/2163) | L | FS.7 · `tests/e2e` | Return `e2e/smoke` to green so a release can be tagged. **Needs you:** someone who can dispatch e2e on the branch and download the report. |
| 33 | ⬜ [#2164](https://github.com/NobuData/ouroboros/issues/2164) | M | FS.8 · `tests/e2e` | The other two e2e gates, and proof that #2111 worked. **Needs you:** cI dispatch. |
| 34 | ⬜ [#2165](https://github.com/NobuData/ouroboros/issues/2165) | S | FS.9 · `ouroboros-rest` | Find out whether a guardrail waiver works. |
| 35 | ⬜ [#2166](https://github.com/NobuData/ouroboros/issues/2166) | M | FS.17 · `scripts` | A test suite that gates nothing and is red. **Needs you:** a CI workflow edit. |
| 36 | ⬜ [#2167](https://github.com/NobuData/ouroboros/issues/2167) | S | FS.28 · `ouroboros` | One tag at the end cannot satisfy tickets that upgrade between releases. **Needs a decision.** |

#### ▶ You do this — The first internal tag

**When:** after FS.6–FS.8 make `ouroboros · e2e` green and D4 is decided.

- [ ] Tag the stack (the release workflow refuses while e2e is red)
- [ ] Move the hosted server from `latest` to that version; log it
- [ ] Two runners on machines other than the host, in one pool — the acceptance script and #1612 both require it

**Done when:** the hosted server reports a release, not `unreleased`, and the log says so.

| # | Issue | Size | Ref · module | What it does |
|--:|-------|:----:|--------------|--------------|
| 37 | ⬜ [#2168](https://github.com/NobuData/ouroboros/issues/2168) | M | FS.27 · `ouroboros` | Two closed tickets say evidence exists that was never committed. **Needs you:** entirely the owner's: a model key, the hosted deployment, two machines. |
| 38 | ⬜ [#2125](https://github.com/NobuData/ouroboros/issues/2125) | S | FR.4 · `ouroboros` | Restores the two missing RC roadmap files or retires them, so fifteen issues stop linking to nothing and the RC2 gate has a readable definition. **Moved up from 34.** The two files exist — in commit `48d55754` on a local branch that was never pushed. **Needs you:** push it; then decide whether the recovered "RC2 MVP Definition" item 5 (every governance roadmap's MVP gate closed) is kept (decision D5). |
| 39 | ⬜ [#2123](https://github.com/NobuData/ouroboros/issues/2123) | M | FR.2 · `ouroboros` | Makes the RC1 and RC2 boards, milestones and labels match this order, and records the decision on the ~280 open RC2-board tickets that are outside it. **Moved up from 33; decision D5.** 443 open `mvp`-labelled tickets are outside this order, not ~280. Run it after this corrected order is merged, or it is wrong again at once. |
| 40 | ⬜ [#2127](https://github.com/NobuData/ouroboros/issues/2127) | S | FR.V · `ouroboros` | Validates Epic FR and closes it. |
| | **Self-building from here — what the loop can and cannot do is stated under *What a loop run can do*; rows marked **Needs you** are not loop work** | | | |
| | **P3 — Make the loop finish what it starts, then the UI polish** | | | |
| 41 | ⬜ [#2169](https://github.com/NobuData/ouroboros/issues/2169) | S | FS.11 · `ouroboros-engine` | Forty turns is a constant; make it a stage setting. |
| 42 | ⬜ [#2170](https://github.com/NobuData/ouroboros/issues/2170) | M | FS.12 · `ouroboros-runner` | Stop every build and every test stage from installing and running all six modules. **Needs you:** publish the runner release; upgrade the pools. |
| 43 | ⬜ [#2171](https://github.com/NobuData/ouroboros/issues/2171) | S | FS.13 · `ouroboros-rest` | Today a person closes every issue the loop finishes. **Needs a decision.** |
| 44 | ⬜ [#2172](https://github.com/NobuData/ouroboros/issues/2172) | S | FS.14 · `scripts` | A farm pass should mean the pull request's checks pass. |
| 45 | ⬜ [#2173](https://github.com/NobuData/ouroboros/issues/2173) | M | FS.15 · `ouroboros-docs` | The loop cannot make a PNG; nine of the next twelve tickets require one. **Needs you:** workflow files are outside what a loop run may edit (`touch_ci: false`): a person, or a run with CI edits allowed. |
| 46 | ⬜ [#2056](https://github.com/NobuData/ouroboros/issues/2056) | S | FM.V · `ouroboros` | **Added.** Validation of Epic FM; ran once on 2026-12-04, not passed; its three bugs are closed. Re-run before the patterns build on FM. |
| 47 | ⬜ [#2038](https://github.com/NobuData/ouroboros/issues/2038) | M | FN.1 · `ouroboros-ui` | Adds the one PageHeader primitive every screen's title, status line and actions will use. The one ticket of this group that is safe unattended as written. |
| 48 | ⬜ [#2041](https://github.com/NobuData/ouroboros/issues/2041) | M | FN.4 · `ouroboros-ui` | States a page's data origin once in a strip instead of on every badge. **Moved before #2039**, so no non-live figure is ever unlabelled; it owns removing the per-stat badges. Its `controls`-slot criterion belongs to FO. |
| 49 | ⬜ [#2039](https://github.com/NobuData/ouroboros/issues/2039) | S | FN.2 · `ouroboros-ui` | Rebuilds StatCard so labels and values sit on a shared baseline. **Amend first; decision D13.** Contradicts the numeral role in `DESIGN_TOKENS.md`, drops coloured counts with no replacement, and is not "internal-only": five screens change. |
| 50 | ⬜ [#2040](https://github.com/NobuData/ouroboros/issues/2040) | M | FN.3 · `ouroboros-ui` | Makes tables one line per row with right-aligned numerals and truncating titles. **Amend first.** `Table` has `align`/`mono`, not `primary`/`numeric`; fifteen screens change at merge; layout criteria need a browser. |
| 51 | ⬜ [#2042](https://github.com/NobuData/ouroboros/issues/2042) | S | FN.5 · `ouroboros-ui` | Gives every card the same header pattern. **Amend first.** Mostly shipped by Epic FM (`CardHead` exists); what remains is the meta, link and divider slots and a story. |
| 52 | ⬜ [#2057](https://github.com/NobuData/ouroboros/issues/2057) | S | FN.V · `ouroboros` | **Added.** Validation of Epic FN. |
| 53 | ⬜ [#2043](https://github.com/NobuData/ouroboros/issues/2043) | M | FO.1 · `ouroboros-ui` | Applies the approved design to the dashboard. **Needs you:** visual sign-off against the design image (dark only). Retiring the greeting breaks e2e assertions and a docs capture recipe the ticket does not name. |
| 54 | ⬜ [#2044](https://github.com/NobuData/ouroboros/issues/2044) | S | FO.2 · `ouroboros-ui` | Flattens the shell's header and sidebar. Partly shipped; re-casing navigation labels touches about 160 lines of specs and docs and every full-page capture. Size M, not S. |
| 55 | ⬜ [#2045](https://github.com/NobuData/ouroboros/issues/2045) | L | FO.3 · `ouroboros-ui` | Applies the page patterns to Issues, Planning, Needs You, PRs, Runs and Test results. **Split per module before starting** (the ticket allows it): six modules, 28 screenshot ids, and a primary action to choose per page. |
| 56 | ⬜ [#2046](https://github.com/NobuData/ouroboros/issues/2046) | L | FO.4 · `ouroboros-ui` | Applies the page patterns to Models, Providers, Registry, Build Farm, Knowledge and the workflow list. **Split** the routing matrix from the other five surfaces; "How routing works" has no target. |
| 57 | ⬜ [#2047](https://github.com/NobuData/ouroboros/issues/2047) | L | FO.5 · `ouroboros-ui` | Applies the page patterns to Insights, Analyzer, Research, ChatOps, Settings and Accounts. **Split** analysis from administration: about 49 screenshot ids, 14 routes. |
| 58 | ⬜ [#2048](https://github.com/NobuData/ouroboros/issues/2048) | S | FO.6 · `ouroboros-ui` | Applies the type roles and flat controls to sign-in, the wizard and get-started. Its screens keep their own `h1`; #2049's structural test must allow them. |
| 59 | ⬜ [#2049](https://github.com/NobuData/ouroboros/issues/2049) | M | FO.7 · `ouroboros-ui` | Runs the polish QA gate: light theme, 150% scale and contrast, with guard tests on. **Needs you** for the light-theme walk and contrast. Its `h1` test needs an allow-list; it gates only leg 8, so FS.16 follows. |
| 60 | ⬜ [#2174](https://github.com/NobuData/ouroboros/issues/2174) | L | FS.16 · `tests/e2e` | The release must not ship pre-polish pictures or a red e2e suite. **Needs you:** a seeded stack and Docker, or the FS.15 job. |
| 61 | ⬜ [#2058](https://github.com/NobuData/ouroboros/issues/2058) | S | FO.V · `ouroboros` | **Added.** Validation of Epic FO; closes the polish. |
| 62 | ⬜ [#1414](https://github.com/NobuData/ouroboros/issues/1414) | S | DU.1 · `ouroboros` | Writes the claims register and the list of withdrawn claims, so the public site at `ouroboros.build` has a record to be checked against. **Amend first.** Its 52 C-rows describe the page before the rewrite; it must register the current page's claims and exempt `coming-soon.ts`. |
| 63 | ⬜ [#1415](https://github.com/NobuData/ouroboros/issues/1415) | S | DU.2 · `ouroboros-web` | Confirms the withdrawn certification, identity and residency claims are gone from the marketing site after #2122 and closes the ticket against the claims register. A verification now: the claims are gone from the landing page. Its literal criteria fail on the Coming soon page and the shipped badge row. |
| 64 | ⬜ [#1420](https://github.com/NobuData/ouroboros/issues/1420) | S | DU.7 · `ouroboros-docs` | **Added.** Corrects the SSO and GitHub App statements in the docs. |
| 65 | ⬜ [#1613](https://github.com/NobuData/ouroboros/issues/1613) | M | EQ.5 · `ouroboros` | Adds backup and restore scripts and proves them with a restore onto a clean host. Scripts, verification, nightly job and docs are loop work. The restore onto a clean second host is the block below. |

#### ▶ You do this — Restore drill

**When:** after #1613's scripts are merged.

- [ ] A clean second host and off-host backup storage
- [ ] Back up the hosted server, restore onto the second host, try once with the wrong key, record the times in the log

**Done when:** the restored stack passes the preflight and the log entry is committed.

| # | Issue | Size | Ref · module | What it does |
|--:|-------|:----:|--------------|--------------|
| | **P3b — Proof: a published success rate** | | | |
| 66 | ⬜ [#1857](https://github.com/NobuData/ouroboros/issues/1857) | M | FK.2 · `ouroboros-rest` | Audits and tests concurrent live runs so the ceiling can be raised above one, which the benchmark needs. The ceiling is already settable (1–100, deployment maximum 4); this is the isolation audit and tests. Its e2e leg is not run by `/implement`. |
| 67 | ⬜ [#1329](https://github.com/NobuData/ouroboros/issues/1329) | M | DL.5 · `ouroboros` | Runs the reference benchmark, thirty runs or more, and publishes the draft-pull-request loop's success rate with its failures; the acceptance run (#1854) repeats the issue set once the loop is autonomous. **Needs you entirely; decision D16.** The script measures the `live-slice` workflow on a throwaway local stack, not the hosted skill chain; it can report draft pull requests reached and a reviewer's judgement, not a merge rate. After FS.6 and FS.27. |
| 68 | ⬜ [#1952](https://github.com/NobuData/ouroboros/issues/1952) | M | DL.V · `ouroboros` | **Added.** Validation of Epic DL; fails honestly until a bundle exists. |
| | **MVP checkpoint — a hosted server, a loop that develops Ouroboros itself, green gates and a published success rate** | | | |
| | **P4 — Safety floor. Today the agent runs in the engine with file tools and no shell; what runs the code it writes is the build and test job on a runner. The tickets below were written for a different shape — read each one's audit entry first** | | | |
| 69 | ⬜ [#1338](https://github.com/NobuData/ouroboros/issues/1338) | L | DM.1 · `ouroboros` | Writes the agent-loop threat model that every control below is traced to. Must describe the loop that shipped: agent in the engine, the existing envelope, fix-feedback trust, push policy, and the build job as the place model-written code runs. |
| 70 | ⬜ [#1339](https://github.com/NobuData/ouroboros/issues/1339) | M | DM.2 · `ouroboros` | **Added.** Control catalogue and its verifier; #1389 and #1376 depend on it. Its expectation that every control is "planned" is false today. |
| 71 | ⬜ [#1356](https://github.com/NobuData/ouroboros/issues/1356) | S | DP.1 · `ouroboros` | Decides how a runner reaches a private repository without holding its credential. **Amend first.** Written as if the credential question were open; § 4.8 shipped (decision L9). Rewrite as "supersede or keep L9" across the three shipped credential paths. **Needs you:** acceptance before #1357. |
| 72 | ⬜ [#1367](https://github.com/NobuData/ouroboros/issues/1367) | M | DQ.1 · `ouroboros-runner` | Decides the sandbox profile and egress mechanism for agent stages. **Amend first; decision D9.** Must first decide where an agent stage runs. The four-platform prototype needs machines. |
| 73 | ⬜ [#1388](https://github.com/NobuData/ouroboros/issues/1388) | S | DS.1 · `ouroboros` | **Added** (the ADR only). #1389 is written from three decisions; this is the third. Signing itself (DS.2–DS.7) follows the release: `main` has no signature rule. |
| 74 | ⬜ [#1389](https://github.com/NobuData/ouroboros/issues/1389) | M | DM.4 · `ouroboros` | Adds the runtime sections to SECURITY_MODEL.md from the three decisions. § 12 must reconcile with shipped § 4.8; its "status changes when DP.2, DQ.4, DS.3 close" criterion moves to those tickets. |
| 75 | ⬜ [#1396](https://github.com/NobuData/ouroboros/issues/1396) | L | DM.5 · `ouroboros` | Builds the adversarial test harness and the `ci/security` lane the later test tickets add scenarios to. **Scaffolding half only:** corpus, loader, sink, executor double, lane skeleton. The gate itself is FS.24. Workflow edits are not loop work. |
| 76 | ⬜ [#1402](https://github.com/NobuData/ouroboros/issues/1402) | M | DT.2 · `ouroboros` | **Added.** Private reporting and the advisory workflow. Its "verified by `verify-github-config.sh`" contradicts that script's offline contract. |
| 77 | ⬜ [#1403](https://github.com/NobuData/ouroboros/issues/1403) | S | DT.3 · `ouroboros-web` | **Added.** `security.txt`; `/.well-known/security.txt` is a 404 today. Duplicate of #1431. |
| 78 | ⬜ [#1404](https://github.com/NobuData/ouroboros/issues/1404) | S | DT.4 · `ouroboros-docs` | **Added.** Where an advisory is published; one is already open. |
| 79 | ⬜ [#1438](https://github.com/NobuData/ouroboros/issues/1438) | M | DW.8 · `ouroboros` | **Added 2026-12-08** (pulled in from Trust Centre MVP). The vulnerability handling runbook and where advisories are published; an advisory is already open (#2145). The changelog (#1439) links advisories from it. |
| 80 | ⬜ [#1345](https://github.com/NobuData/ouroboros/issues/1345) | M | DN.4 · `ouroboros-rest` | Strips hidden and invisible content from untrusted text deterministically. **Amend first.** A TypeScript library cannot clean text assembled in the Python engine; say where the code lives (there is no packages workspace) and see FS.23. |
| 81 | ⬜ [#1342](https://github.com/NobuData/ouroboros/issues/1342) | M | DN.1 · `ouroboros-db` | Adds the schema for content origin, author-trust snapshots and held triggers. Issues carry no author association today (only the login), so the trust snapshot has no synced source; the new decision kind has the usual ripple. |
| 82 | ⬜ [#1343](https://github.com/NobuData/ouroboros/issues/1343) | M | DN.2 · `ouroboros-rest` | Resolves an author's repository permission into a trust verdict. **Amend first; decision D10.** "The product's own identity is always refused" breaks the shipped `fix-code` chain and, with a pasted token, the owner's own issues. Replaces `trustOf`. |
| 83 | ⬜ [#1344](https://github.com/NobuData/ouroboros/issues/1344) | L | DN.3 · `ouroboros-rest` | Gates queueing and dispatch on author trust, with per-author limits and a self-trigger guard. **Amend first; decision D10.** Names trigger paths that do not exist; the real ones are the Issues tab, the pull-request queue, playbooks, ChatOps, onboarding, research watches and the run chain. Two of its criteria contradict each other. |
| 84 | ⬜ [#2175](https://github.com/NobuData/ouroboros/issues/2175) | M | FS.23 · `ouroboros-engine` | Put the trust work where the prompt is actually built. **Needs you:** a design decision on tool results, which the harness's own tools return and the engine does not see. |
| 85 | ⬜ [#1346](https://github.com/NobuData/ouroboros/issues/1346) | L | DN.5 · `ouroboros-rest` | Labels every context segment with a trust tier and quotes untrusted text as data. **Rewrite on FS.23.** Tiers a REST manifest live runs do not use. |
| 86 | ⬜ [#1347](https://github.com/NobuData/ouroboros/issues/1347) | M | DN.7 · `ouroboros-ui` | Adds the trigger-trust settings and shows trust on issues and runs. |
| 87 | ⬜ [#1348](https://github.com/NobuData/ouroboros/issues/1348) | M | DN.8 · `ouroboros-rest` | Proves trigger trust with a permission matrix and injection-corpus replays. Its enumeration test cannot see the Python prompt builders; needs the pytest twin from FS.23. Integration-only proof. |
| 88 | ⬜ [#1995](https://github.com/NobuData/ouroboros/issues/1995) | L | DN.V · `ouroboros` | **Added.** Validation of Epic DN, after dropping its two `v2` pairs. |
| 89 | ⬜ [#1357](https://github.com/NobuData/ouroboros/issues/1357) | L | DP.2 · `ouroboros-rest` | Adds the git broker: clone and push through the control plane with a job-scoped token. **Amend first.** One ticket must own `job.offer.git` end to end (it is split with #1362); the emergency-stop criterion belongs to #1405; the hosted farm gateway needs a new route by hand. |
| 90 | ⬜ [#1361](https://github.com/NobuData/ouroboros/issues/1361) | M | DP.3 · `ouroboros-rest` | Narrows each run's upstream credential to one repository and minimal permissions. Token half only; the App half waits for #122/#1636. Its claim that the token is used only by the broker is false of the shipped flow. |
| 91 | ⬜ [#1362](https://github.com/NobuData/ouroboros/issues/1362) | M | DP.4 · `ouroboros-runner` | Moves the runner's checkout and push onto the broker with a memory-only token. **Checkout half only**, and it must retire the shipped credential hand-over to the runner. The in-sandbox push helper moves into #1305. |
| 92 | ⬜ [#1363](https://github.com/NobuData/ouroboros/issues/1363) | M | DP.5 · `ouroboros-rest` | Enforces one branch per run at the broker: no delete, tag or forced update. D2 is decided (#2149). Rewrite as "the broker applies the rules `run-push.policy.ts` already enforces", through one shared function. |
| 93 | ⬜ [#2176](https://github.com/NobuData/ouroboros/issues/2176) | S | FS.20 · `ouroboros-runner` | The sandbox tickets need to know which job is an agent stage. |
| 94 | ⬜ [#1368](https://github.com/NobuData/ouroboros/issues/1368) | L | DQ.2 · `ouroboros-runner` | Adds the hardened container profile for agent stages. Inert until #1305 creates an agent-stage job; Podman criteria need CI. |
| 95 | ⬜ [#1369](https://github.com/NobuData/ouroboros/issues/1369) | M | DQ.3 · `ouroboros-runner` | Runs the sandbox with no network and a per-job proxy socket. |
| 96 | ⬜ [#1364](https://github.com/NobuData/ouroboros/issues/1364) | M | DP.6 · `ouroboros-runner` | Builds the sandbox environment from an allow-list and redacts registered secrets. **Moved after #1369**, which it configures. "Pool secrets", a Go secrets ruleset and log redaction do not exist. Size L. |
| 97 | ⬜ [#1371](https://github.com/NobuData/ouroboros/issues/1371) | L | DQ.5 · `ouroboros-rest` | Adds the network policy model: workflow request, pool ceiling and the offer field. **Moved before #1370.** The org-policy schema has no pool section; `network` on a stage has no consumer yet; the code grammar ripple is missing. Split. |
| 98 | ⬜ [#1370](https://github.com/NobuData/ouroboros/issues/1370) | L | DQ.4 · `ouroboros-runner` | Adds the allow-listing egress proxy that fails closed. **Needs you:** an independent review by a second engineer before it closes. |
| 99 | ⬜ [#1365](https://github.com/NobuData/ouroboros/issues/1365) | M | DP.7 · `ouroboros-rest` | Proves credential isolation with canary hunts, ref-policy attacks and token replay. **Moved after #1370.** Runs only in the security lane. |
| 100 | ⬜ [#1375](https://github.com/NobuData/ouroboros/issues/1375) | M | DQ.9 · `ouroboros-docs` | **Added.** The one place that says build jobs and shell pools are not sandboxed. |
| 101 | ⬜ [#1372](https://github.com/NobuData/ouroboros/issues/1372) | S | DQ.6 · `ouroboros-runner` | Makes each runner report the isolation it actually enforces. Size S is not believable: REST codec, decline reason, read model and OpenAPI are unlisted. |
| 102 | ⬜ [#1373](https://github.com/NobuData/ouroboros/issues/1373) | M | DQ.7 · `ouroboros-rest` | Dispatches agent stages only to runners with an enforced sandbox and egress policy. The fleet-wide version floor it cites would disconnect build-only runners; classification of loop build jobs is decision D8. |
| 103 | ⬜ [#2177](https://github.com/NobuData/ouroboros/issues/2177) | L | FS.22 · `ouroboros-runner` | The only thing that executes model-written code today is left outside the sandbox. **Needs a decision.** |
| 104 | ⬜ [#2178](https://github.com/NobuData/ouroboros/issues/2178) | S | FS.25 · `docs/mockups` | DQ.8 cites mockups that do not draw its surfaces. |
| 105 | ⬜ [#2179](https://github.com/NobuData/ouroboros/issues/2179) | M | FS.26 · `ouroboros-rest` | DQ.8 shows rows nothing stores. |
| 106 | ⬜ [#1374](https://github.com/NobuData/ouroboros/issues/1374) | M | DQ.8 · `ouroboros-ui` | Adds the network policy and sandbox surfaces to the UI. After FS.25 and FS.26. Four screenshots. |
| 107 | ⬜ [#1377](https://github.com/NobuData/ouroboros/issues/1377) | L | DQ.10 · `ouroboros-runner` | Proves the sandbox with escape, bypass and fail-open tests. Its "real run" evidence moves to FS.24. |
| 108 | ⬜ [#1405](https://github.com/NobuData/ouroboros/issues/1405) | M | DT.6 · `ouroboros-rest` | Adds the emergency stop that aborts every running agent stage and blocks new ones. Reuse the shipped pause and abort; revoke the harness, source and push credentials that exist, not only the broker's. |
| 109 | ⬜ [#1406](https://github.com/NobuData/ouroboros/issues/1406) | S | DT.5 · `ouroboros-docs` | **Added.** Operator incident runbook; creates the page #1405 says it edits. |
| 110 | ⬜ [#1376](https://github.com/NobuData/ouroboros/issues/1376) | M | DM.6 · `ouroboros-docs` | **Added.** Publishes the threat model on the docs site — the security roadmap's first MVP item. |
| 111 | ⬜ [#1996](https://github.com/NobuData/ouroboros/issues/1996) | M | DM.V · `ouroboros` | **Added.** Validation of Epic DM, after dropping its `v2` pair. |
| 112 | ⬜ [#1993](https://github.com/NobuData/ouroboros/issues/1993) | M | DT.V · `ouroboros` | **Added.** Validation of Epic DT, after dropping its `v2` pair. |

#### ▶ You do this — Runner release for the safety floor

**When:** after #1373, before any control plane setting relies on the new protocol fields.

- [ ] Publish a runner release carrying the broker, sandbox and stage-class changes
- [ ] Upgrade the hosted control plane first, then every runner pool
- [ ] Add the git broker's route to the hosted farm gateway, which allows routes one by one
- [ ] Confirm the Build Farm page shows the sandbox capability for each runner

**Done when:** a submitted build still runs on every pool after the upgrade.

| # | Issue | Size | Ref · module | What it does |
|--:|-------|:----:|--------------|--------------|
| | **P5 — Spend floor. A per-run cap already cancels a live run today; this phase adds a workspace budget, a resumable stop and the screens** | | | |
| 113 | ⬜ [#2180](https://github.com/NobuData/ouroboros/issues/2180) | M | FS.19 · `ouroboros-db` | Three tickets each assume a `stopped` run; none creates it. |
| 114 | ⬜ [#92](https://github.com/NobuData/ouroboros/issues/92) | M | J.4 · `ouroboros-rest` | Settles priced token accounting (finish it or close it as superseded by the registry price catalogue), which the ledger's price column depends on. **Rewrite; decision D18.** Half shipped. What remains: pricing on the ingest path, the dashboard's "cost unavailable" line, an optional backfill. Effective dating contradicts the one-row catalogue. |
| 115 | ⬜ [#826](https://github.com/NobuData/ouroboros/issues/826) | M | J.6 · `ouroboros-rest` | Records metered against unmetered spend as a billing mode on the ledger. Three writers fill the ledger and ingest resolves no price; name them. Its comparison with #210's report has no report. |
| 116 | ⬜ [#1478](https://github.com/NobuData/ouroboros/issues/1478) | M | EA.6 · `ouroboros-ui` | Produces the missing mockup and design spec for budgets and stopped states. **Needs you:** accept mockup 24 before the UI tickets. "Both themes" is impossible — mockups are dark-only. |
| 117 | ⬜ [#1473](https://github.com/NobuData/ouroboros/issues/1473) | M | EA.1 · `ouroboros-db` | Adds repository, workflow, PR, user, stage and price provenance to every usage ledger row. **Rewrite or defer (D18).** Its `origin` and `stage_key` columns collide with shipped ones; only later scopes read them. |
| 118 | ⬜ [#1474](https://github.com/NobuData/ouroboros/issues/1474) | M | EA.2 · `ouroboros-db` | Adds the budgets schema with scopes, periods and limit outcomes. A composite foreign key on a polymorphic reference is impossible; use the trigger idiom. `runs.budget_cents` has the runs-column ripple. |
| 119 | ⬜ [#1475](https://github.com/NobuData/ouroboros/issues/1475) | L | EA.3 · `ouroboros-db` | Adds budget counters, expiring reservations and single-use grants. |
| 120 | ⬜ [#1476](https://github.com/NobuData/ouroboros/issues/1476) | M | EA.4 · `ouroboros-rest` | Resolves which budgets cover a call, strictest first. |
| 121 | ⬜ [#1477](https://github.com/NobuData/ouroboros/issues/1477) | M | EA.5 · `ouroboros-rest` | Adds the budgets API with role checks and audit. Its `budgets:write` scope is defined by a ticket outside the order; define it here, in the dotted style. |
| 122 | ⬜ [#1480](https://github.com/NobuData/ouroboros/issues/1480) | L | EB.1 · `ouroboros-rest` | Adds BudgetGate, the reserve-and-settle service every spender calls. The provider-cap check it "moves" already shipped; p95 needs a stack; no metrics facility exists. |
| 123 | ⬜ [#1488](https://github.com/NobuData/ouroboros/issues/1488) | S | EB.8 · `ouroboros-rest` | **Added.** Without it the gate fails open on any usage that has no price. Fix its `usage`-mode contradiction first. |
| 124 | ⬜ [#1483](https://github.com/NobuData/ouroboros/issues/1483) | M | EB.3 · `ouroboros-rest` | Calls the gate inside the executor's pre-flight and clamps output tokens to headroom. **Amend first.** "One hook covers both" is false: the live path's facade has its own hop walk and needs a second hook, with an Anthropic-shaped refusal. |
| 125 | ⬜ [#1484](https://github.com/NobuData/ouroboros/issues/1484) | M | EB.4 · `ouroboros-engine` | Turns a budget refusal into a designed stopped state in the engine, with a clean resume. On FS.19. Must replace today's abort-to-canceled path. Size L. |
| 126 | ⬜ [#1518](https://github.com/NobuData/ouroboros/issues/1518) | M | EB.2 · `ouroboros-rest` | Wires the gate to ingested runs and to run admission. **Moved after #1484; rewrite.** Written for a world with no executor: admission reason, ingest settle and a development harness are what remain. |
| 127 | ⬜ [#1520](https://github.com/NobuData/ouroboros/issues/1520) | S | EA.10 · `ouroboros-db` | **Added.** Seeds and probes; screenshots need them. |
| 128 | ⬜ [#1479](https://github.com/NobuData/ouroboros/issues/1479) | M | EA.7 · `ouroboros-ui` | Adds the `/settings/spend` budgets surface. **Moved after the seeds.** |
| 129 | ⬜ [#1487](https://github.com/NobuData/ouroboros/issues/1487) | M | EB.7 · `ouroboros-ui` | Shows budget-stopped states on the run, queue and dashboard. |
| 130 | ⬜ [#1489](https://github.com/NobuData/ouroboros/issues/1489) | M | EB.9 · `ouroboros-rest` | Proves enforcement under concurrency, fallback hops and period turnover, failing closed. Both halves must be real at this position. |
| 131 | ⬜ [#1516](https://github.com/NobuData/ouroboros/issues/1516) | M | EF.7 · `ouroboros-docs` | **Added,** trimmed to budgets and enforcement: four tickets above write sections of a page only this one creates. |
| 132 | ⬜ [#1979](https://github.com/NobuData/ouroboros/issues/1979) | L | EA.V · `ouroboros` | **Added.** Validation of Epic EA, re-scoped to the tickets above. |
| 133 | ⬜ [#1980](https://github.com/NobuData/ouroboros/issues/1980) | M | EB.V · `ouroboros` | **Added.** Validation of Epic EB, re-scoped likewise. |
| | **P5b — Public service floor. Added 2026-12-08: what a public, multi-user hosted service needs beyond a working loop (Epic FT [#2190](https://github.com/NobuData/ouroboros/issues/2190)). Gaps 22–28 below** | | | |
| 134 | ⬜ [#2191](https://github.com/NobuData/ouroboros/issues/2191) | S | FT.1 · `ouroboros` | Rules on `main`: required checks and no force-push, so a red change cannot merge — before any armed loop merge (#375). **Decision D22. Needs you:** the ruleset is a repository-administration action. |
| 135 | ⬜ [#2192](https://github.com/NobuData/ouroboros/issues/2192) | M | FT.2 · `.github` | CodeQL, Go and Python audits, image scanning, and image digests in the release notes. **Needs you:** workflow edits. |
| 136 | ⬜ [#38](https://github.com/NobuData/ouroboros/issues/38) | S | 4.12 · `ouroboros-rest` | **Pulled in.** REST's headers, CORS allow-list, throttling on mutation routes, the JavaScript dependency audit gate and the cookie prefix review. |
| 137 | ⬜ [#725](https://github.com/NobuData/ouroboros/issues/725) | M | E.4 · `ouroboros-rest` | **Pulled in.** Rate limits on sign-in and domain discovery, and auth events in the audit log. Today only BetterAuth's default in-memory limiter applies. |
| 138 | ⬜ [#2193](https://github.com/NobuData/ouroboros/issues/2193) | M | FT.3 · `ouroboros-ui` | Security headers on the public application and the site: CSP with nonces, HSTS, `frame-ancestors 'none'` (one-click approvals are open to clickjacking today). |
| 139 | ⬜ [#2194](https://github.com/NobuData/ouroboros/issues/2194) | L | FT.4 · `ouroboros-rest` | A deployment-wide live-run ceiling and fair scheduling across workspaces; today the ceiling is per workspace and every run is a thread in one engine. **Decision D21.** |
| 140 | ⬜ [#1624](https://github.com/NobuData/ouroboros/issues/1624) | M | ER.4 · `ouroboros` | **Pulled in, Release 1 subset:** one 8-hour load and soak run of a tagged stack on a staging copy, at FT.4's ceiling. **Needs you:** the staging host. |
| 141 | ⬜ [#2195](https://github.com/NobuData/ouroboros/issues/2195) | S | FT.5 · `ouroboros-rest` | Email that arrives: a preflight test send and warning, a banner when mail is off, sender authentication documented. **Needs you:** the owner block after P2a. |
| 142 | ⬜ [#724](https://github.com/NobuData/ouroboros/issues/724) | M | E.3 · `ouroboros-rest` | **Pulled in.** Invitations are emailed (today they are rows nobody is told about), with a copyable link while mail is off. |
| 143 | ⬜ [#2196](https://github.com/NobuData/ouroboros/issues/2196) | M | FT.6 · `ouroboros-rest` | A person can export or erase their own account; erasure keeps the audit trail with a pseudonym. |
| 144 | ⬜ [#2199](https://github.com/NobuData/ouroboros/issues/2199) | S | FT.9 · `ouroboros` | Where hosted users' code and data go and for how long: subprocessors, retention defaults, acceptable use; inputs to #1444 and #1445. **Decision D23; needs you** with counsel. |
| 145 | ⬜ [#1340](https://github.com/NobuData/ouroboros/issues/1340) | S | DM.3 · `ouroboros` | **Pulled in.** The incident register, so the hosted service records incidents from its first day. |
| 146 | ⬜ [#1626](https://github.com/NobuData/ouroboros/issues/1626) | M | ER.6 · `ouroboros-rest` | **Pulled in, Release 1 subset:** `/metrics` on REST and the engine, alert rules, an external uptime check and 30 days of logs. The hosted server has none today. **Needs you:** the alert destination. |
| 147 | ⬜ [#1429](https://github.com/NobuData/ouroboros/issues/1429) | M | DV.7 · `ouroboros` | **Pulled in, Release 1 subset:** a status page on its own host (`status.ouroboros.build`) fed by the uptime check. Unblocked: the hosted tier exists. |
| 148 | ⬜ [#2197](https://github.com/NobuData/ouroboros/issues/2197) | M | FT.7 · `ouroboros-docs` | A hosted quickstart: approval, what to bring (model key, a fine-grained token, a runner), to a first draft pull request, timed. The docs never mention `app.ouroboros.build` today. **Needs you:** the walkthrough on the hosted server. |
| 149 | ⬜ [#2198](https://github.com/NobuData/ouroboros/issues/2198) | S | FT.8 · `ouroboros-web` | A support address, a feedback link and a Known limitations page. **Needs you:** the mailbox. |
| 150 | ⬜ [#1439](https://github.com/NobuData/ouroboros/issues/1439) | M | DV.6 · `ouroboros-web` | **Pulled in.** A public changelog built from each tag's release notes, linking advisories (#1438). |
| 151 | ⬜ [#2200](https://github.com/NobuData/ouroboros/issues/2200) | S | FT.V · `ouroboros` | Validates Epic FT on one `main` commit and on the hosted server, and closes it. |

#### ▶ You do this — Second internal tag and first upgrade

**When:** after P5.

- [ ] Tag; upgrade the hosted server in place from the first tag; time the downtime; log it (#1614's first drill, #1612's first upgrade)
- [ ] Set a workspace budget low enough to breach and watch a live run stop and resume — nothing else rehearses this before #1854

**Done when:** the upgrade and the budget stop are both in the log.

| # | Issue | Size | Ref · module | What it does |
|--:|-------|:----:|--------------|--------------|
| | **P6 — Extend the loop** | | | |
| 152 | ⬜ [#2181](https://github.com/NobuData/ouroboros/issues/2181) | L | FS.18 · `ouroboros-rest` | Define the path on which a loop pull request can be merged at all. **Needs a decision.** |
| 153 | ⬜ [#371](https://github.com/NobuData/ouroboros/issues/371) | L | AZ.1 · `ouroboros-engine` | Makes the second-model review gate real: a second model reads the diff and votes. **Rewrite; decision D11.** Duplicates the shipped `code-review` → `fix-code` loop. Feed the `model_review` gate from the review run's result instead — which is also what stops #375 merging past open findings. |
| 154 | ⬜ [#375](https://github.com/NobuData/ouroboros/issues/375) | M | AZ.5 · `ouroboros-engine` | Closes the loop: policy arms the merge and loop-created pull requests merge when every gate is green. **Blocked on FS.18.** Needs a migration it does not list (a policy cannot be the arming actor today). **Needs you:** a real repository whose rules let the token merge. |
| 155 | ⬜ [#2182](https://github.com/NobuData/ouroboros/issues/2182) | M | FS.21 · `ouroboros-engine` | A second executor must not silently replace the first. |
| 156 | ⬜ [#1309](https://github.com/NobuData/ouroboros/issues/1309) | L | DH.5 · `ouroboros-engine` | Adds the provider-neutral native tool-loop executor so stages are no longer Claude-only. On FS.21. The invoke contract has no tool fields: fenced-block tools only, or a contract change it does not count. |
| 157 | ⬜ [#1305](https://github.com/NobuData/ouroboros/issues/1305) | L | DH.7 · `ouroboros-runner` | Runs agent stages on the customer's runners inside the P4 sandbox. **Split** protocol and dispatch from runner execution. It absorbs the in-sandbox push helper. How the runner's changes return to the engine is unspecified. |

#### ▶ You do this — Runners that can host an agent stage

**When:** after #1305, before #1306 and FS.24.

- [ ] Publish the runner release and the stage-executor image
- [ ] Upgrade the hosted fleet; deploy at least one Linux container runner that reports the sandbox capability — without one, agent stages wait and never fall back
- [ ] Third internal tag; second in-place upgrade, logged

**Done when:** a loop run's agent stage executes on a runner and the run console looks as it did.

| # | Issue | Size | Ref · module | What it does |
|--:|-------|:----:|--------------|--------------|
| 158 | ⬜ [#1306](https://github.com/NobuData/ouroboros/issues/1306) | M | DH.6 · `ouroboros-engine` | Adds the CLI harness adapter kind (Codex, Cursor) for sandboxed stages. **Decision D19.** No model path for a non-Anthropic CLI keeps the key outside the sandbox; Cursor's terms record is unverified. |
| 159 | ⬜ [#2183](https://github.com/NobuData/ouroboros/issues/2183) | M | FS.24 · `ouroboros` | The second half of DM.5 (#1396), which cannot be true at its position. **Needs you:** cI runners with the engines and architectures; workflow edits. |
| 160 | ⬜ [#1998](https://github.com/NobuData/ouroboros/issues/1998) | M | DP.V · `ouroboros` | **Added.** Validation of Epic DP, after dropping its `v2` pairs. |
| 161 | ⬜ [#1999](https://github.com/NobuData/ouroboros/issues/1999) | L | DQ.V · `ouroboros` | **Added.** Validation of Epic DQ, likewise. |
| 162 | ⬜ [#1957](https://github.com/NobuData/ouroboros/issues/1957) | M | DH.V · `ouroboros` | **Added.** Validation of Epic DH. |
| 163 | ⬜ [#1323](https://github.com/NobuData/ouroboros/issues/1323) | L | DI.7 · `ouroboros-engine` | Adds best-of-n attempts, with the gates' evidence choosing the winner. **Recommended after the release (D12).** "Attempt" already means a retry; each candidate needs its own pushed branch. |
| 164 | ⬜ [#1324](https://github.com/NobuData/ouroboros/issues/1324) | L | DI.8 · `ouroboros-engine` | Adds coordinator runs that plan and wait on child runs. **Recommended after the release (D12).** A waiting parent holds the only slot at the default ceiling. |
| 165 | ⬜ [#1954](https://github.com/NobuData/ouroboros/issues/1954) | M | DI.V · `ouroboros` | **Added.** Validation of Epic DI; run it now if D12 moves the two rows above. |
| 166 | ⬜ [#1856](https://github.com/NobuData/ouroboros/issues/1856) | L | FK.1 · `ouroboros-runner` | Adds Windows and Intel-Mac runner builds with a PowerShell installer. **Recommended after the release (D12).** Needs a Windows VM; nothing in the release depends on it but #1854's wording. |
| 167 | ⬜ [#1787](https://github.com/NobuData/ouroboros/issues/1787) | M* | — · `ouroboros-rest` | Brings invoke streaming overhead down to the +50 ms first-token bar. **Recommended after the release (D12).** Not `mvp`, no epic. |
| 168 | ⬜ [#2018](https://github.com/NobuData/ouroboros/issues/2018) | S | FK.V · `ouroboros` | Validates Epic FK on one `main` commit and closes it. |
| | **P7 — Autonomy, a truthful site, the deployment evidence, then the one public release** | | | |
| 169 | ⬜ [#1853](https://github.com/NobuData/ouroboros/issues/1853) | L | FJ.1 · `ouroboros-rest` | Adds the per-repository autonomy ladder from dry-run to auto-merge, promoted on evidence and demoted on regression. On FS.18. Reconcile with the shipped per-repository first-N-loops rule; promotion evidence comes from the repository's own runs; no demotion trigger exists yet (gap 4). |
| 170 | ⬜ [#1614](https://github.com/NobuData/ouroboros/issues/1614) | M | EQ.6 · `ouroboros` | Writes the upgrade policy and drills an in-place upgrade of the hosted server from the image set the acceptance run recorded. Policy page, CI upgrade test and lint are loop work. The two drills are the block below. No "release candidate" exists; see D4. |

#### ▶ You do this — Upgrade drills

**When:** with the second and third tags above; listed here because #1614 and #1612 count them.

- [ ] Two release-to-release upgrades on `ouroboros.build`, each with downtime timed and the restore from #1613 as the rollback

**Done when:** both are in the log, each naming the two versions.

| # | Issue | Size | Ref · module | What it does |
|--:|-------|:----:|--------------|--------------|
| 171 | ⬜ [#1214](https://github.com/NobuData/ouroboros/issues/1214) | M | DF.1 · `ouroboros-docs` | Snapshots the documentation per release. Mechanism only; it must not cut the real snapshot. |
| 172 | ⬜ [#1854](https://github.com/NobuData/ouroboros/issues/1854) | M | FJ.2 · `ouroboros` | Records the acceptance run: autonomous merge on the hosted server, with a budget breach and an egress denial each stopping a run. **Needs you entirely.** Its definition file is restored by #2125; its starting image set by FS.27. |
| 173 | ⬜ [#2019](https://github.com/NobuData/ouroboros/issues/2019) | S | FJ.V · `ouroboros` | Validates Epic FJ on one `main` commit and closes it. |
| 174 | ⬜ [#1418](https://github.com/NobuData/ouroboros/issues/1418) | M | DU.5 · `ouroboros-web` | Brings the landing page and its feature matrix up to the MVP as released, moving each shipped feature off Coming soon. **Moved before #1424,** which cites it. |
| 175 | ⬜ [#1417](https://github.com/NobuData/ouroboros/issues/1417) | S | DU.4 · `ouroboros-web` | Removes or labels the remaining demo statistics and mockup imagery on the marketing site. After #1418; half done by the rewrite, the rest contradicts it. Decision D14. |
| 176 | ⬜ [#1419](https://github.com/NobuData/ouroboros/issues/1419) | XS | DU.6 · `ouroboros-web` | Fixes the marketing site's dead links, calls to action and footer. Mostly done. "Remove Pricing" and "/status" contradict decisions; the apex certificate is the block under P2a. |
| 177 | ⬜ [#1424](https://github.com/NobuData/ouroboros/issues/1424) | M | DV.1 · `ouroboros` | Adds the feature-status manifest mapping each buyer-visible feature to the issues that make it true. Seed from `coming-soon.ts`, not the stale list. |
| 178 | ⬜ [#1425](https://github.com/NobuData/ouroboros/issues/1425) | M | DV.2 · `ouroboros` | Generates the site's status data from the manifest and GitHub issue state. |
| 179 | ⬜ [#1426](https://github.com/NobuData/ouroboros/issues/1426) | M | DV.3 · `ouroboros-web` | Generates the Coming soon page from issue state, replacing the hand-written list at `/coming-soon`. **Decision D14:** `/status` or `/coming-soon`. One criterion is unpassable as written. |
| 180 | ⬜ [#1427](https://github.com/NobuData/ouroboros/issues/1427) | S | DV.4 · `ouroboros` | **Added.** Without it the generated page goes stale the first time an issue closes. |
| 181 | ⬜ [#1428](https://github.com/NobuData/ouroboros/issues/1428) | S | DV.5 · `ouroboros-web` | Makes the landing page's feature tiles read the status data, so a tile cannot claim more than has shipped. Rewrite as a build assertion; no Planned tiles exist to mark. |
| 182 | ⬜ [#1422](https://github.com/NobuData/ouroboros/issues/1422) | M | DU.9 · `ouroboros` | **Added.** The withdrawn-claims CI guard; without it #1414's list is an unread file. |
| 183 | ⬜ [#1989](https://github.com/NobuData/ouroboros/issues/1989) | L | DU.V · `ouroboros` | **Added.** Validation of Epic DU, after dropping its `v2` blocker. |
| 184 | ⬜ [#1988](https://github.com/NobuData/ouroboros/issues/1988) | M | DV.V · `ouroboros` | **Added.** Validation of Epic DV, likewise. |
| 185 | ⬜ [#1442](https://github.com/NobuData/ouroboros/issues/1442) | S | DX.1 · `ouroboros` | **Added; needs you; decision D15.** Legal entity and counsel. The hosted application collects GitHub identity and email; `/privacy`, `/terms` and `/legal` are 404s. |
| 186 | ⬜ [#1443](https://github.com/NobuData/ouroboros/issues/1443) | S | DX.2 · `ouroboros-web` | **Added.** The `/legal` scaffold. |
| 187 | ⬜ [#1445](https://github.com/NobuData/ouroboros/issues/1445) | M | DX.4 · `ouroboros-web` | **Added; amend first.** Its premise that no data is received is false for the hosted application. |
| 188 | ⬜ [#1444](https://github.com/NobuData/ouroboros/issues/1444) | S | DX.3 · `ouroboros-web` | **Added.** It forbids mentioning a hosted application; hosted-use terms need pulling forward. |
| 189 | ⬜ [#1612](https://github.com/NobuData/ouroboros/issues/1612) | L | EQ.3 · `ouroboros` | Closes the hosted reference deployment's 30-day evidence window at `ouroboros.build`: the log (`docs/reference-deployment/LOG.md`, started 2026-12-06) must hold thirty consecutive days, two upgrades (#1614), the restore drill (#1613), a runner on another machine and the steady-state figures; SSO and KMS custody are optional configuration. **Moved before the release.** Day 30 is 2027-01-05. Needs a runner off the host, SMTP, the two upgrades and the restore. |
| 190 | ⬜ [#1615](https://github.com/NobuData/ouroboros/issues/1615) | M | EQ.4 · `ouroboros-docs` | Reconciles the runbook, HOSTING.md and the docs site against what the 30-day hosted window showed; lands when #1612's window ends. **Moved before the release.** Needs a second person and a clean host. |
| 191 | ⬜ [#2009](https://github.com/NobuData/ouroboros/issues/2009) | L | EQ.V · `ouroboros` | **Added.** Validation of Epic EQ, after dropping its four `v2` pairs. |
| 192 | ⬜ [#2184](https://github.com/NobuData/ouroboros/issues/2184) | S | FS.V · `ouroboros` | Validates Epic FS — the tickets this audit found missing — and closes it. |
| 193 | ⬜ [#1859](https://github.com/NobuData/ouroboros/issues/1859) | S | FL.1 · `ouroboros` | Cuts the release: the stack tag, release notes and `RELEASE` constant. This is the single public release. **Decision D4.** Its "every MVP issue is closed" is reachable only after D5. The tag is pushed after the merge. |
| 194 | ⬜ [#2017](https://github.com/NobuData/ouroboros/issues/2017) | S | FL.V · `ouroboros` | Validates Epic FL on one `main` commit and closes it. Quotes the criterion #1859 dropped. |

## Issues created for this plan

All are on the `RC1` or `RC2` milestone and on the matching project board.

| Issue | Ref | Covers |
|-------|-----|--------|
| ⬜ [#2113](https://github.com/NobuData/ouroboros/issues/2113) | Epic FQ | Skill Workflows — `implement`, `code-review`, `fix-code` (`RC2`) |
| ✅ [#2114](https://github.com/NobuData/ouroboros/issues/2114)–[#2116](https://github.com/NobuData/ouroboros/issues/2116), [#2118](https://github.com/NobuData/ouroboros/issues/2118)–[#2120](https://github.com/NobuData/ouroboros/issues/2120) | FQ.1–FQ.3, FQ.5, FQ.6, FQ.V | Pull-request runs, the two new workflows, the template pack, the acceptance run, validation |
| ⬜ [#2121](https://github.com/NobuData/ouroboros/issues/2121) | Epic FR | Release 1 Readiness — the loose ends (`RC1`) |
| ✅ [#2122](https://github.com/NobuData/ouroboros/issues/2122) | FR.1 | Uncommitted order document and site rewrite |
| ⬜ [#2123](https://github.com/NobuData/ouroboros/issues/2123) | FR.2 | Boards, milestones and labels disagree with the order; Priority and Effort fields have no options |
| ✅ [#2124](https://github.com/NobuData/ouroboros/issues/2124) | FR.3 | Amendments not yet written onto their issues |
| ⬜ [#2125](https://github.com/NobuData/ouroboros/issues/2125) | FR.4 | The two missing RC roadmap files |
| ✅ [#2126](https://github.com/NobuData/ouroboros/issues/2126) | FR.5 | Unverified landing-page claims and two-month-old competitor data |
| ⬜ [#2127](https://github.com/NobuData/ouroboros/issues/2127) | FR.V | Validation |
| ⬜ [#2155](https://github.com/NobuData/ouroboros/issues/2155) | Epic FS | Release 1 Order Corrections — the tickets the 2026-12-07 audit found missing (`RC2`) |
| ✅ [#2157](https://github.com/NobuData/ouroboros/issues/2157) | FS.1 | Skill-mode stages: tell the agent what the engine does for it |
| ✅ [#2158](https://github.com/NobuData/ouroboros/issues/2158) | FS.2 | A failed self-build ends with each failure's own error lines |
| ✅ [#2159](https://github.com/NobuData/ouroboros/issues/2159) | FS.3 | Poll open pull requests so a merge or close on the host is mirrored |
| ✅ [#2160](https://github.com/NobuData/ouroboros/issues/2160) | FS.4 | Issues left unsized for want of a route are sized when the route appears |
| ⬜ [#2156](https://github.com/NobuData/ouroboros/issues/2156) | FS.5 | Integration suite: inside its time limit, with the failing suites #2147 does not list |
| ⬜ [#2162](https://github.com/NobuData/ouroboros/issues/2162) | FS.6 | reference-run: create the provider and routes before waiting for a sized issue |
| ⬜ [#2163](https://github.com/NobuData/ouroboros/issues/2163) | FS.7 | Smoke suite green: baselines, goldens, selectors and a budget the suite fits in |
| ⬜ [#2164](https://github.com/NobuData/ouroboros/issues/2164) | FS.8 | failure-modes and readability legs: green, inside their limits, and run when smoke fails |
| ⬜ [#2165](https://github.com/NobuData/ouroboros/issues/2165) | FS.9 | Inbox "allow once": the resumed loop ends needs_human instead of completing |
| ✅ [#2161](https://github.com/NobuData/ouroboros/issues/2161) | FS.10 | Sign-in page: remove "merges" and the enterprise SSO offer |
| ⬜ [#2169](https://github.com/NobuData/ouroboros/issues/2169) | FS.11 | A turn limit per stage in the workflow DSL |
| ⬜ [#2170](https://github.com/NobuData/ouroboros/issues/2170) | FS.12 | Farm jobs can build only the changed modules |
| ⬜ [#2171](https://github.com/NobuData/ouroboros/issues/2171) | FS.13 | How a loop pull request closes its issue |
| ⬜ [#2172](https://github.com/NobuData/ouroboros/issues/2172) | FS.14 | self-build runs the checks ci/docs runs |
| ⬜ [#2173](https://github.com/NobuData/ouroboros/issues/2173) | FS.15 | A path for screenshots and e2e baselines on loop-built UI tickets |
| ⬜ [#2174](https://github.com/NobuData/ouroboros/issues/2174) | FS.16 | After the polish: recapture every docs screenshot, re-record every baseline, full e2e green |
| ⬜ [#2166](https://github.com/NobuData/ouroboros/issues/2166) | FS.17 | scripts/tests: green, and run by CI |
| ⬜ [#2181](https://github.com/NobuData/ouroboros/issues/2181) | FS.18 | Live runs outside dry-run: admission, a ready pull request, and what dry-run still forbids |
| ⬜ [#2180](https://github.com/NobuData/ouroboros/issues/2180) | FS.19 | Budget-stopped runs: one owner for the state, the reason, the webhook and the live limits |
| ⬜ [#2176](https://github.com/NobuData/ouroboros/issues/2176) | FS.20 | Stage class on the job offer: one name, one protocol change |
| ⬜ [#2182](https://github.com/NobuData/ouroboros/issues/2182) | FS.21 | Per-stage executor selection in the workflow DSL |
| ⬜ [#2177](https://github.com/NobuData/ouroboros/issues/2177) | FS.22 | Build and test jobs that run loop-written code: egress policy and a hardened profile |
| ⬜ [#2175](https://github.com/NobuData/ouroboros/issues/2175) | FS.23 | Untrusted-input envelope and sanitiser on the engine's prompt path |
| ⬜ [#2183](https://github.com/NobuData/ouroboros/issues/2183) | FS.24 | Adversarial gate: the security lane green on a real run with every MVP control in place |
| ⬜ [#2178](https://github.com/NobuData/ouroboros/issues/2178) | FS.25 | Mockups for the sandbox and egress surfaces |
| ⬜ [#2179](https://github.com/NobuData/ouroboros/issues/2179) | FS.26 | Store and read model for egress decisions |
| ⬜ [#2168](https://github.com/NobuData/ouroboros/issues/2168) | FS.27 | Record a real reference run and the hosted acceptance |
| ⬜ [#2167](https://github.com/NobuData/ouroboros/issues/2167) | FS.28 | Release train: stack tags before the public release, and the hosted server off `latest` |
| ⬜ [#2184](https://github.com/NobuData/ouroboros/issues/2184) | FS.V | Validation |
| ⬜ [#2190](https://github.com/NobuData/ouroboros/issues/2190) | Epic FT | Public Service Floor — what a public, multi-user hosted service needs beyond a working loop (`RC2`) |
| ⬜ [#2191](https://github.com/NobuData/ouroboros/issues/2191) | FT.1 | Rules on `main`: required checks and no force-push before any loop merge |
| ⬜ [#2192](https://github.com/NobuData/ouroboros/issues/2192) | FT.2 | Supply-chain scanning: CodeQL, image scanning, Go and Python audits, and published image digests |
| ⬜ [#2193](https://github.com/NobuData/ouroboros/issues/2193) | FT.3 | Security headers for the product UI and the marketing site |
| ⬜ [#2194](https://github.com/NobuData/ouroboros/issues/2194) | FT.4 | A deployment-wide live-run ceiling and fair scheduling across workspaces |
| ⬜ [#2195](https://github.com/NobuData/ouroboros/issues/2195) | FT.5 | Hosted email that arrives |
| ⬜ [#2196](https://github.com/NobuData/ouroboros/issues/2196) | FT.6 | Erase or export one person's account |
| ⬜ [#2197](https://github.com/NobuData/ouroboros/issues/2197) | FT.7 | Hosted quickstart |
| ⬜ [#2198](https://github.com/NobuData/ouroboros/issues/2198) | FT.8 | Support, feedback and known limitations |
| ⬜ [#2199](https://github.com/NobuData/ouroboros/issues/2199) | FT.9 | Data handling for the hosted service |
| ⬜ [#2200](https://github.com/NobuData/ouroboros/issues/2200) | FT.V | Validation |

Pulled onto the `RC2` milestone on 2026-12-08, each keeping its epic: [#38](https://github.com/NobuData/ouroboros/issues/38), [#725](https://github.com/NobuData/ouroboros/issues/725), [#724](https://github.com/NobuData/ouroboros/issues/724), [#1438](https://github.com/NobuData/ouroboros/issues/1438), [#1340](https://github.com/NobuData/ouroboros/issues/1340), [#1626](https://github.com/NobuData/ouroboros/issues/1626), [#1624](https://github.com/NobuData/ouroboros/issues/1624), [#1429](https://github.com/NobuData/ouroboros/issues/1429), [#1439](https://github.com/NobuData/ouroboros/issues/1439).

[#2117](https://github.com/NobuData/ouroboros/issues/2117) (FQ.4, the roadmap skills) is deferred: open, `v2`, off the milestone and
not in this order. [#1851](https://github.com/NobuData/ouroboros/issues/1851) was closed as superseded. [#1612](https://github.com/NobuData/ouroboros/issues/1612), [#1418](https://github.com/NobuData/ouroboros/issues/1418) and [#1426](https://github.com/NobuData/ouroboros/issues/1426)
carry decision comments.

The audit of 2026-12-07 found 28 tickets missing, and a validation ticket for them (Epic FS). They were
filed on 2026-12-07 from [`ROADMAP_OOE_RELEASE_1_AUDIT.md`](ROADMAP_OOE_RELEASE_1_AUDIT.md) § *Tickets to file*; the text keeps the
`FS.n` references, which map to the numbers below. The validation of Epic FQ filed #2145–#2149.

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
Anthropic, OpenAI-compatible and Ollama for single-call stages (tool-using stages run on the Claude harness only); pre-run issue sizing; the acceptance-criteria
evidence matrix; builds and hardware-in-the-loop tests on customer machines; the Needs You
inbox. **The ones that are still claims** until this order lands: a review that reaches the
pull request on a live run (#2146), autonomous merge (FS.18, #375),
AI review (#371), spend hard stops (P5), a sandbox (P4), a deployment that has run in
production (#1612) and a published success rate (#1329).

## Gaps in the design

| # | Gap | Effect | Where it is handled |
|--:|-----|--------|---------------------|
| 1 | `docs/ROADMAP_RC1_WORKERS_ONLINE.md` and `docs/ROADMAP_RC2_EXTEND_THE_LOOP.md` are linked from 12 open issues and are not in this repository's history — they exist in commit `48d55754` on a local branch that was never pushed | The "RC2 MVP Definition" that FJ.2 must evidence cannot be read by anyone but the owner | #2125 — push the branch first |
| 2 | 443 open tickets carry `mvp` and were outside the first version of this order; the recovered RC2 gate also requires seven governance roadmaps' MVP gates to be closed | "Every MVP issue is closed" (#1859) is unreachable, and nothing on GitHub says what the release contains | #2123, decision D5 |
| 3 | Intake and pull-request state are polled; webhooks (Epic ES, #122), event triggers (EW.2–EW.5) and the SSE channels (#89, #317) are outside this order. Open pull requests are polled since FS.3 (#2159), but a person's review on the host is not stored | New issues appear, and a merge or close on GitHub is mirrored, on a poll interval; a person's review on GitHub is never stored | FS.3 ✅ for the mirror; the rest after the release. A person's review still does not start `fix-code` |
| 4 | No revert detection (FC.1 #1709, FC.2 #1710) and no gate evaluation after a merge | The autonomy ladder (#1853) has no automatic demotion at all | Drop the demotion criterion from #1853 for Release 1, or promote FC.1 and FC.2 |
| 5 | Commit signing (Epic DS) is outside the order except its decision record (#1388) | Loop commits are unsigned. `main` has no signature rule today, so nothing is blocked | After the release. As written, DS.3 signs commits made in a runner sandbox; the loop's commits are made in the engine |
| 6 | Nothing coordinates concurrent runs on one repository beyond isolation (#1857) | Raising the ceiling yields pull requests that conflict with each other | Not filed — see expansion 1 |
| 7 | `code-review` and `fix-code` chaining can loop | Two workflows that trigger each other need a stop | Round limit in #2116 (shipped: three rounds) |
| 8 | The skills' text is written for a person at a CLI | It tells the agent to run commands it does not have, and a call to an unoffered tool halts the attempt | FS.1 |
| 9 | No MCP client or server (Epics ET, EU) | Every listed competitor has one | Protocols & Surfaces, after the release |
| 10 | **No path to a merge.** Live runs are admitted only in dry-run; loop pull requests are always drafts; merging is refused in dry-run; nothing marks a draft ready | Autonomous merge (#375), the ladder (#1853) and the acceptance run (#1854) cannot work as specified | FS.18, decision D3 |
| 11 | **The sandbox has nothing to sandbox until #1305.** The agent runs in the engine with file tools; the P4 sandbox tickets target agent-stage jobs on runners | After P4 the one thing that executes model-written code — the build and test job — still has full network access and the default container profile | FS.22, decisions D8 and D9; say so in #1338 and #1375 |
| 12 | A loop run cannot make a screenshot, an e2e baseline, a generated file, a lockfile or a CI change | Nine of the twelve UI polish tickets, and every ticket with a `yarn gen:*` step, cannot be finished by the loop | FS.15, FS.14; **Needs you** on the rows |
| 13 | The gates are red: e2e has passed once in 122 runs and its ten-minute budget cannot hold its 314 tests; the integration suite is cancelled at its sixty-minute limit; `scripts/tests` is red and runs in no workflow | No tag can be cut; three validation tickets rest on suites that cannot go green | FS.5–FS.9, FS.17 |
| 14 | One release at the end, but #1614 and #1612 each need two upgrades between releases | Their criteria cannot be met; the hosted server on `latest` has no version to upgrade from | FS.28, decision D4 |
| 15 | Evidence closed unproven: the acceptance run (#1850, #2012), the reference-run bundle (#1327), the readability fix (#2111), the post-FM baselines (#2108) | Later tickets start from artefacts that do not exist | FS.27, FS.8, FS.7 |
| 16 | A merged change does not deploy itself, and a merged migration is applied only when a person restarts the host | "Self-building" still has a person between merge and running code | Not filed; an owner step after every merge |
| 17 | No merge gate reads the `code-review` run's findings | With policy auto-arm, a pull request could merge before the review ran or with open criticals | #371 rewritten per decision D11 |
| 18 | Spend: no ticket owned the budget-stopped state; the gate ignores usage with no price; the live path is not behind the hook #1483 describes | A workspace budget would stop nothing on a live run | FS.19, #1488, #1483 amended |
| 19 | The hosted application takes sign-ins with no privacy policy, terms or security contact (`/privacy`, `/terms`, `/.well-known/security.txt` are 404s; no `SECURITY.md`) | A public launch is not responsible without them | #1401–#1404, #1442–#1445, decision D15 |
| 20 | Validation tickets pair with `v2` work: DM.V, DN.V, DT.V, DP.V, DQ.V, DU.V, DV.V, EA.V, EB.V, EQ.V | As written none of them can pass, so none of those epics can close | Each is amended to its Release 1 tickets before it runs |
| 21 | `/implement` runs unit tests only | A criterion that rests on the integration suite, e2e, a browser or the hosted server is ticked unproven unless someone runs it | The pull request links the CI run; rows say **Needs you** |
| 22 | `main` has no branch protection or ruleset, and secret scanning, push protection and Dependabot security updates were off (2026-12-08) | A red change can merge on `main`, and an armed loop merge relies on Ouroboros's gates alone | FT.1, FT.2, the owner block after P2a |
| 23 | The public application sends no security headers; REST has no general rate limiting | Clickjacking of one-click approvals; no brake on scripted abuse | FT.3, #38, #725 |
| 24 | The concurrency ceiling is per workspace; every run is a thread in one engine | Many approved workspaces can overload the one hosted engine | FT.4 (decision D21), #1624 |
| 25 | Email is off on the hosted server; invitations are never sent | Approval-held sign-ups wait with nobody told; invited people are not told | FT.5, #724, the owner block after P2a |
| 26 | A person cannot export or erase their account; no record of where hosted data goes or for how long | The privacy policy cannot promise what the product cannot do | FT.6, FT.9 (decision D23), #1444, #1445 |
| 27 | No metrics, alerts, uptime check, status page, incident register or changelog for the hosted service | An outage is found by users; nothing records it | #1626, #1429, #1340, #1438, #1439 |
| 28 | The docs never mention the hosted application; no support contact or known-limitations page | A new user cannot get from sign-in to a first pull request alone | FT.7, FT.8, decision D20 |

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
