# Audit of the Release 1 order — 2026-12-07

Companion to [`ROADMAP_OOE_RELEASE_1.md`](ROADMAP_OOE_RELEASE_1.md). That file is the
order; this one is the evidence for its corrections, the tickets that were found missing,
and the amendment each existing ticket is owed. Read a ticket's entry here before
starting it.

## How it was done

Against `main` at `8334e5a6` and GitHub issue state on 2026-12-07.

1. **Mechanical pass.** Every row's tick was compared with GitHub, and every `#reference`
   in a ticket's *Dependencies* section with its position in the order. Result: no
   mismatch. Every hard dependency pointed at an earlier row or at a closed ticket. The
   first order was a faithful reading of the tickets; the tickets were the problem.
2. **Each ticket against the code.** Eight read-only passes, one per phase, read every
   open ticket in full and checked what it assumes — tables, routes, services, files,
   mockups, decisions — in the repository, citing file and line. They also asked of each
   acceptance criterion whether `/implement` (unit tests, no hosted server, no browser, no
   integration or end-to-end suite) or a loop run (file tools only) could show it.
3. **The path to self-building**, walked through the engine, REST and the runner as a
   hosted operator would, and the state of every CI suite the release leans on, from the
   workflow runs and their logs.

Findings are marked *(suspected)* where they were inferred and not read in the code.
Nothing here was reproduced on the hosted server. One finding is a security defect and is
described only in a private advisory (#2145).

## What was wrong with the first order

- **It trusted closed tickets.** The acceptance run (#1850, #2012), the reference-run
  bundle (#1327), the readability fix (#2111) and the post-FM baselines (#2108) were closed
  without the artefact or the run that would show them. Later rows started from them.
- **It trusted ticket text written before the live loop shipped.** The safety, spend and
  loop tickets describe an executor that "does not exist yet", agent stages that run on
  runners, and a credential question that is "undecided". All three have shipped,
  differently: the agent runs in the engine with file tools, the engine clones and pushes,
  a per-run cap already cancels a live run.
- **It had no row for what nothing owned.** A merge path outside dry-run, a stopped-run
  state, a way for the loop to produce a screenshot, a mirror of a merge made on GitHub,
  green test gates, more than one release to upgrade between.
- **It left the validation tickets out.** Seventeen epics whose work is in the order had no
  validation row, and ten of those validation tickets pair with `v2` work, so they could
  not pass if run.
- **It put "self-building from here" two rows after the skills merged.** The skills' text
  tells the agent to do things the executor cannot, the first twelve tickets after the
  marker need screenshots the loop cannot make, and the gates that would catch a
  regression were red.

## Tickets to file

Epic **FS — Release 1 Order Corrections** ([#2155](https://github.com/NobuData/ouroboros/issues/2155)): 28 work tickets and `[FS.V]`, filed
2026-12-07 as #2156–#2184. Labels: `mvp`, `rc2` and the area labels given; milestone `RC2`; each a
sub-issue of the epic. The order's rows use the `FS.n` reference until numbers exist;
replace them when the tickets are filed.

### FS.1 — `ouroboros-engine`: Skill-mode stages: tell the agent what the engine does for it ([#2157](https://github.com/NobuData/ouroboros/issues/2157))

*Size M (Medium) · labels `engine`, `workflow` · before FQ.6 (#2119)*

Stop the three skills' text from contradicting the executor that runs them.

**Problem.** A skill-mode stage prepends the repository's `SKILL.md` verbatim (`execution/skills.py`). The agent has five file tools and nothing else (`executors/claude_agent_tools.py`): no shell, `git`, `gh`, network, plan mode or way to ask a person. Yet `implement/SKILL.md` tells it to run `gh issue view`, create `ticket-<n>`, run lint and tests, recapture screenshots, regenerate files, commit, push, open the pull request with `Closes #n` and an audit footer, and to stop and ask when unsure. A call to a tool it was not offered ends the attempt `halted` (`claude_agent_session.py`). Only one sentence of the stage prompt (V163) says "do not run them yourself", and the same prompt asks for a CHANGELOG entry in a repository that has no CHANGELOG.

**Scope.**

- An engine-written preamble, placed before the skill body, that states for skill-mode stages: the tools offered; that the engine commits, pushes, names the branch and opens the pull request; that farm stages run lint, build and tests; that generated files, lockfiles, screenshots and binaries cannot be produced; and what to do instead of asking (write the open question into the stage's result so it reaches the transcript and Needs You).
- Each instruction of `implement`, `code-review` and `fix-code` that the executor cannot honour is listed in the preamble's test fixture, so a new one fails a test.
- Remove the CHANGELOG instruction from the seeded `implement` prompt (new template version, forward migration).
- `fix-code/SKILL.md` no longer tells the reader to run root `yarn build` / `yarn test`, which `implement/SKILL.md` forbids; `code-review/SKILL.md`'s style rule and its style severity agree.
- A stage that ends with no change and an open question ends `needs_human` with the question, not `build_branch_unpublished`.

**Acceptance criteria.**

- [ ] A unit test renders the prompt of each seeded skill stage and asserts the preamble precedes the skill body.
- [ ] The seeded `implement` prompt does not contain `CHANGELOG`; the migration is forward-only and `constraints.sql` passes.
- [ ] A stage whose agent reports an open question and no edits surfaces it in Needs You (unit test at the interpreter).
- [ ] The three `SKILL.md` files still work unchanged for a person running them in a CLI.

**Dependencies.** None to start. Blocks #2119: the hosted chain run should not be the first time this text meets the executor.

**Documentation.** `ouroboros-docs/docs/administration/workflows.mdx` — what a skill-mode stage can and cannot do.

### FS.2 — `scripts`: A failed self-build ends with each failure's own error lines ([#2158](https://github.com/NobuData/ouroboros/issues/2158))

*Size S (Small) · labels `infra`, `engine` · before FQ.6 (#2119)*

Give the agent the error, not the last sixty lines of a six-module log.

**Problem.** After a red build or test stage the agent is given the job log's last 60 lines / 6000 characters (`execution/checks.py`). `scripts/self-build.sh` runs every module and keeps going, so its tail is only `build failed: rest: yarn lint`; the lint or test error is thousands of lines earlier and the agent has no tool to read the log.

**Scope.**

- `scripts/self-build.sh` captures each step's output and, on failure, reprints a bounded excerpt per failed step (the lines around the first error and the step's last lines) in a final summary block.
- The summary fits the engine's tail limit for the common case of one or two failed steps; the engine's limit is raised if the summary cannot fit.
- `scripts/tests/self-build.test.sh` covers a failing step whose error is far from the end.

**Acceptance criteria.**

- [ ] With a stubbed step that prints an error and then 5000 further lines, the last 60 lines of the script's output contain the error.
- [ ] A green run's output is unchanged apart from the summary line.
- [ ] `scripts/tests/self-build.test.sh` passes.

**Dependencies.** After #2144 (shipped). Before #2119.

**Documentation.** `ouroboros-docs/docs/administration/deploy/overview.mdx` § *Developing Ouroboros with Ouroboros* — one sentence on the summary block.

### FS.3 — `ouroboros-rest`: Poll open pull requests so a merge or close on the host is mirrored ([#2159](https://github.com/NobuData/ouroboros/issues/2159))

*Size M (Medium) · labels `rest`, `pr` · before FQ.6 (#2119)*

A pull request merged on GitHub is seen as merged by Ouroboros without anyone pressing anything.

**Problem.** `pull-requests/pr-sync.service.ts` says "Nothing calls `sync` on a schedule yet". Its only callers are the open, the fix-run push, the merge executor and a manual queue. Under dry-run a person merges on GitHub, so `merged_at` is never written: the run never reaches `merged`, and `scripts/skill-chain-acceptance.sh` (FQ.6) waits on `mergedAt` until it times out.

**Scope.**

- A scheduled sweep syncs every open mirrored pull request of a connected repository, bounded per tick and resumable, on the cadence the backlog sync already uses.
- A merge or close seen by the sweep finalises the run (`merged` / unchanged for a close) exactly as the merge executor's own path does, once.
- A review a person submits on the host is mirrored by the same sweep (it does not yet start `fix-code`; that stays roadmap gap 3).

**Acceptance criteria.**

- [ ] Unit and integration specs: a pull request merged on the fake host is `merged` in the mirror and its run is `merged` within one sweep; a second sweep changes nothing.
- [ ] Rate-limit and failure of one repository do not stop the sweep for others.
- [ ] `scripts/skill-chain-acceptance.sh`'s merge wait is satisfied by a host-side merge (stub test).

**Dependencies.** None. Blocks #2119's "the pull request was merged" criterion.

**Documentation.** `ouroboros-docs/docs/user-guide/pull-requests.mdx` — how soon a host-side merge appears.

### FS.4 — `ouroboros-rest`: Issues left unsized for want of a route are sized when the route appears ([#2160](https://github.com/NobuData/ouroboros/issues/2160))

*Size S (Small) · labels `rest`, `intake` · before FQ.6 (#2119)*

Connecting the backlog before the model route no longer leaves every issue unsized.

**Problem.** With no route for `implement` or `docs`, estimation leaves issues `unsized` (`estimation/estimation.context.ts`) and nothing retries them until the nightly re-estimation or an admin presses **Re-estimate all**. A new workspace that connects its source first — the order the setup steps were written in — sees an unsized backlog. The same ordering is why `scripts/reference-run.sh` has never completed in CI.

**Scope.**

- Creating or changing a route that makes estimation possible enqueues the workspace's `unsized` issues for estimation.
- The Issues tab's empty/unsized state names the missing route and links to it.
- `scripts/reference-run.sh` creates the provider and routes before it waits for a sized issue (see FS.6 for the CI leg).

**Acceptance criteria.**

- [ ] Spec: issues synced with no route are `unsized`; after the route is created they become `sized` without a manual action.
- [ ] The unsized state's copy names the missing route.

**Dependencies.** None.

**Documentation.** `ouroboros-docs/docs/user-guide/issues.mdx` and the get-started page — route before source, and what unsized means.

### FS.5 — `ouroboros-rest`: Integration suite: inside its time limit, with the failing suites #2147 does not list ([#2156](https://github.com/NobuData/ouroboros/issues/2156))

*Size M (Medium) · labels `rest`, `ci`, `bug` · with #2147, before FQ.V (#2120)*

Make `ouroboros-rest · integration` able to go green at all.

**Problem.** #2147 lists 18 failing tests, but fixing them will not produce a green run. The newest run on `main` was cancelled at the job's `timeout-minutes: 60` with 169 of 184 suites finished. `copilot/certification/estimates.certification` also fails; `vault` (concurrent rotation) and `audit-plane` (CSV export) fail intermittently in CI; `chatops.matrix`, `dry-runs.certification` and `rules.certification` were red before Epic FQ. One success in the last twelve runs.

**Scope.**

- Shard the suite or raise the limit by a recorded decision, so a full run finishes with margin.
- Fix or quarantine-with-issue each suite named above; a quarantined suite is listed in the workflow summary, never silently skipped.
- The workflow reports per-suite duration so the next overrun is visible before it cancels.

**Acceptance criteria.**

- [ ] Three consecutive runs of `ouroboros-rest · integration` on `main` are green and under the limit.
- [ ] No suite is skipped without an open issue linked in the workflow file.

**Dependencies.** With #2147. Three validation tickets and #2114's criterion lean on this suite. `/implement` does not run it: the proof is the CI runs, linked in the pull request.

**Needs a person.** Someone with CI access confirms the three green runs.

**Documentation.** None — internal-only change.

### FS.6 — `scripts`: reference-run: create the provider and routes before waiting for a sized issue ([#2162](https://github.com/NobuData/ouroboros/issues/2162))

*Size S (Small) · labels `infra`, `bug`, `live-loop` · now; before DL.5 (#1329)*

Make the reference run able to finish.

**Problem.** `scripts/reference-run.sh` waits five minutes for its issue to be `sized` and only then creates the provider and routes. Since 2026-09-10 sizing needs a route, so the wait always times out: the `e2e/reference-run` job has failed on every run since it was added (2026-10-24), `docs/reference-run/` holds only a README, and `ouroboros-web/data/reference-run.json` is `{"bundle": null}`. #1327 was closed on tooling alone; #1329's thirty runs stand on this script.

**Scope.**

- Reorder the script's steps (provider, alias, routes, then the sized wait), or re-estimate after the routes exist.
- `scripts/tests/` covers the order with the stub API.
- The `e2e/reference-run` job passes against the recorded fixtures.

**Acceptance criteria.**

- [ ] `e2e/reference-run` is green on `main` (CI run linked).
- [ ] The script's test fails if the sized wait precedes route creation.

**Dependencies.** None. Feeds FS.27 (the first real bundle) and #1329.

**Documentation.** None — internal-only change.

### FS.7 — `tests/e2e`: Smoke suite green: baselines, goldens, selectors and a budget the suite fits in ([#2163](https://github.com/NobuData/ouroboros/issues/2163))

*Size L (Large) · labels `ci`, `ui` · before the UI polish (#2038); again inside FS.16*

Return `e2e/smoke` to green so a release can be tagged.

**Problem.** `release.yml` refuses a tag unless the newest e2e run is green; e2e has passed once in its last 122 runs (2026-08-21). In the 2026-12-07 run the main leg ran 314 tests under a ten-minute `globalTimeout`: 101 passed, 30 failed and 181 never ran — at about 3.6 s a test the budget cannot be met even when all pass. Failures: missing baselines (`charts`, `code-editor`, `inbox`, `insights` specs), baselines stale since Epic FM (`analyzer`, `chatops`, `copilot`, `dashboard`, `issues`, `knowledge`, `farm`), a stale golden listing (`code-editor.spec.ts:455`), strict-mode selector violations (`issues.spec.ts:337, :672, :922`; `insights.spec.ts:145, :231`) and two timing-dependent tests. #2108 closed with "any other baseline broken by FM.2–FM.4 is updated" unproven.

**Scope.**

- Shard the main leg, or set a budget by recorded decision that the whole suite fits in with margin; no test is left unrun.
- Commit the missing baselines and re-record the stale ones from a CI run's `*-actual.png` (both themes).
- Fix the stale golden and selectors; make the two timing-dependent tests deterministic.
- Everything from `l` to `z` alphabetically has unknown status today: triage what appears once the suite runs to the end, in this ticket.

**Acceptance criteria.**

- [ ] `e2e/smoke` (main and farm legs) is green on `main` on two consecutive scheduled runs, with zero tests not run.
- [ ] No baseline predates the commit that last changed its screen's primitives.

**Dependencies.** With FS.8 and FS.6 this makes the e2e gate green. `/implement` does not run e2e and cannot record baselines: needs CI dispatch rights.

**Needs a person.** Someone who can dispatch e2e on the branch and download the report.

**Documentation.** None — internal-only change.

### FS.8 — `tests/e2e`: failure-modes and readability legs: green, inside their limits, and run when smoke fails ([#2164](https://github.com/NobuData/ouroboros/issues/2164))

*Size M (Medium) · labels `ci` · with FS.7*

The other two e2e gates, and proof that #2111 worked.

**Problem.** `e2e/failure-modes` has been cancelled at its 45-minute limit or failed since late November; one real failure precedes the cancel (`wizard.spec.ts` with the tracker stub stopped does not print the sandbox-tracker message). The readability step (leg 8) has no `if:` and so does not run when smoke fails: it last ran on 2026-12-04 and failed `readability.spec.ts:333`. #2111 was closed on 2026-12-06 and no readability run has happened since, so its fix is unproven.

**Scope.**

- Fix the wizard/tracker-stub assertion or the behaviour, whichever is wrong; bring the job under its limit.
- Let the readability step run regardless of the smoke step's result.
- Dispatch `readability-only=true` on `main` and link the run; fix what it shows.

**Acceptance criteria.**

- [ ] `e2e/failure-modes` green on `main`, under its limit.
- [ ] A readability run on `main` after #2111 is green and linked.

**Dependencies.** With FS.7.

**Needs a person.** CI dispatch.

**Documentation.** None — internal-only change.

### FS.9 — `ouroboros-rest`: Inbox "allow once": the resumed loop ends needs_human instead of completing ([#2165](https://github.com/NobuData/ouroboros/issues/2165))

*Size S (Small) · labels `rest`, `inbox`, `bug` · before the release cut*

Find out whether a guardrail waiver works.

**Problem.** `tests/e2e/specs/inbox.spec.ts:829`: after **Allow once** on a guardrail decision the resumed loop ends `needs_human`, not `completed`. Unlike the baseline failures beside it, this may be a product defect in the waiver or resume path.

**Scope.**

- Reproduce on a seeded stack; decide product defect or stale test; fix accordingly with a unit test at the layer that was wrong.

**Acceptance criteria.**

- [ ] The spec passes in CI, or is rewritten with the reason recorded; a unit test pins the resume outcome after a one-time waiver.

**Dependencies.** None.

**Documentation.** None unless the behaviour changes.

### FS.10 — `ouroboros-ui`: Sign-in page: remove "merges" and the enterprise SSO offer ([#2161](https://github.com/NobuData/ouroboros/issues/2161))

*Size XS (Trivial) · labels `ui`, `trust`, `bug` · now*

The page the public signs in on says two things that are not true.

**Problem.** DU.3 (#1416) cleaned the badge row but `app/login/brand-panel.tsx` still says "It plans, codes, builds, reviews, and merges" — the product opens draft pull requests and does not merge (#375 is open) — and `app/login/sign-in-card.tsx` renders "Or enterprise SSO … SAML 2.0 and OIDC via your identity provider" on a deployment where SSO is off.

**Scope.**

- Reword the sentence to what ships; show the SSO block only when an SSO provider is configured.
- Guard both with a unit test.

**Acceptance criteria.**

- [ ] Neither string renders on a deployment without SSO; a test fails if they return.
- [ ] `user-guide` sign-in screenshot recaptured (needs a seeded stack — see FS.15 if captured later).

**Dependencies.** None.

**Documentation.** The sign-in screenshot id, recaptured.

### FS.11 — `ouroboros-engine`: A turn limit per stage in the workflow DSL ([#2169](https://github.com/NobuData/ouroboros/issues/2169))

*Size S (Small) · labels `engine`, `workflow` · before the loop takes M and L tickets*

Forty turns is a constant; make it a stage setting.

**Problem.** `DEFAULT_MAX_TURNS = 40` (`executors/claude_agent.py`) with no DSL field. A gate failure re-enters `implement` inside the same four attempts. Medium and large tickets edited with file tools only are unlikely to fit.

**Scope.**

- `max_turns` on a model stage in both DSL schemas (engine and REST), the code view grammar and the Studio inspector; bounded by a deployment maximum.
- The seeded pack's stages get explicit values (new template version).
- A stage that ends at the limit says so in its result.

**Acceptance criteria.**

- [ ] Validator accepts and bounds the field in both modules; OpenAPI bumped per the semver rule.
- [ ] A unit test shows the executor honouring the stage's value.

**Dependencies.** None.

**Documentation.** `ouroboros-docs/docs/administration/workflows.mdx` — the field.

### FS.12 — `ouroboros-runner`: Farm jobs can build only the changed modules ([#2170](https://github.com/NobuData/ouroboros/issues/2170))

*Size M (Medium) · labels `build-farm`, `infra` · before the loop works the backlog*

Stop every build and every test stage from installing and running all six modules.

**Problem.** The runner checks out with `fetch --depth 1` (`internal/exec/checkout.go`), so there is no merge base and `scripts/self-build.sh --changed REF` exits 2. Each `build` and each `test` stage of a loop run therefore runs the whole repository, up to four rounds a run.

**Scope.**

- The job offer carries the run's base commit (protocol addition, capability-gated), or the checkout deepens to it; `self-build.sh --changed` works from it.
- Protocol change follows the full ripple (`v1.json`, `schema.go`, `protocol.schema.ts`, fixtures, `RUNNER_PROTOCOL.md`).

**Acceptance criteria.**

- [ ] A job for a run that touched one module runs that module's steps only (runner test with a fixture repository).
- [ ] An older runner still receives offers it can parse.

**Dependencies.** Needs a runner release and the hosted pools upgraded before it takes effect (owner step in the order).

**Needs a person.** Publish the runner release; upgrade the pools.

**Documentation.** `ouroboros-docs/docs/administration/deploy/overview.mdx` § *Developing Ouroboros with Ouroboros*.

### FS.13 — `ouroboros-rest`: How a loop pull request closes its issue ([#2171](https://github.com/NobuData/ouroboros/issues/2171))

*Size S (Small) · labels `rest`, `pr` · before the loop works the backlog · needs a decision*

Today a person closes every issue the loop finishes.

**Problem.** The loop's pull request body is composed by REST and ends `Refs #<n>`, "never Closes/Fixes" (`ingest/run-pull-request.body.ts`); the `implement` skill says `Closes #<n>`. Under dry-run a person merges on GitHub, GitHub closes nothing, and the merge executor's own closing path never runs. Every issue built by the loop stays open until someone closes it by hand, and AGENTS.md's roadmap tick depends on a closed issue.

**Scope.**

- **Decision:** `Closes` in the body for issue-subject runs, or Ouroboros closes the issue when the mirror sees the merge (FS.3), or the status quo, stated in the docs.
- Implement the decision; acceptance-type tickets that must stay open keep `Refs`.

**Acceptance criteria.**

- [ ] A merged loop pull request leaves its issue in the decided state, covered by a spec.
- [ ] The docs say who closes the issue.

**Dependencies.** After FS.3 if the mirror path is chosen.

**Needs a person.** The owner's decision, recorded on this issue.

**Documentation.** `ouroboros-docs/docs/user-guide/pull-requests.mdx`.

### FS.14 — `scripts`: self-build runs the checks ci/docs runs ([#2172](https://github.com/NobuData/ouroboros/issues/2172))

*Size S (Small) · labels `infra`, `docs-site` · before the loop works the backlog*

A farm pass should mean the pull request's checks pass.

**Problem.** For `ouroboros-docs`, `scripts/self-build.sh` runs lint, typecheck and tests. `ci/docs` also runs `check:screenshots`, `check:config-reference`, `check:cli-flags`, `check:coverage`, `check:loop-wording` and the build. A loop pull request can pass the farm gate and go red on GitHub, and GitHub's check results are not fed back to the run.

**Scope.**

- Add every `yarn check:*` and `yarn build` to the docs module's steps; keep the two lists in step with a test that reads `.github/workflows/docs.yml`.
- Same comparison for the other modules' CI steps; list any that cannot run on the pool.

**Acceptance criteria.**

- [ ] `scripts/tests/self-build.test.sh` fails when `ci/docs` gains a step the script lacks.
- [ ] `self-build.sh --dry-run build docs` prints the checks.

**Dependencies.** None.

**Documentation.** None — internal-only change.

### FS.15 — `ouroboros-docs`: A path for screenshots and e2e baselines on loop-built UI tickets ([#2173](https://github.com/NobuData/ouroboros/issues/2173))

*Size M (Medium) · labels `docs-site`, `ci`, `ui` · before FN.1 (#2038)*

The loop cannot make a PNG; nine of the next twelve tickets require one.

**Problem.** A loop agent has file tools only and the self-build image has no seeded stack or browser, yet decision P7 (`docs/ROADMAP_UIUX_APP_SHELL.md`) requires recapture and baseline refresh in the same pull request, and #2040, #2041 and #2043–#2049 make it an acceptance criterion. `yarn check:screenshots`' staleness report never fails. This is how #2148 happened and it will repeat on every UI ticket.

**Scope.**

- A dispatchable CI job that, for a branch, brings up the seeded stack, recaptures a given list of docs screenshot ids (both themes) and re-records the given e2e baselines, and pushes the files to the branch or attaches them.
- A convention the loop can follow with file tools: the pull request lists the ids and baselines it invalidated in a machine-readable block; the job reads it.
- `check:screenshots` gains a mode that fails when an id listed as invalidated was not recaptured.
- Until the job exists, the order carries a per-ticket owner step.

**Acceptance criteria.**

- [ ] Dispatching the job on a branch that lists two ids produces four PNGs on the branch.
- [ ] A pull request that lists an id and does not recapture it fails `ci/docs`.

**Dependencies.** None. Blocks the UI polish tickets being *finished* by the loop.

**Needs a person.** Workflow files are outside what a loop run may edit (`touch_ci: false`): a person, or a run with CI edits allowed.

**Documentation.** `ouroboros-docs/README.md` § Authoring — the block and the job.

### FS.16 — `tests/e2e`: After the polish: recapture every docs screenshot, re-record every baseline, full e2e green ([#2174](https://github.com/NobuData/ouroboros/issues/2174))

*Size L (Large) · labels `ci`, `ui`, `docs-site`, `polish` · after FO.7 (#2049), before FO.V (#2058)*

The release must not ship pre-polish pictures or a red e2e suite.

**Problem.** FN.2, FN.3 and FN.5 change shared primitives used by 5, 15 and 144 files; FO.1–FO.6 change every screen, the dashboard greeting the e2e suite and a docs capture wait on, and the navigation labels quoted in 160 lines of specs and docs. Each ticket names a handful of screenshot ids; together they invalidate all 130 docs ids and all module baselines. No ticket owns the whole.

**Scope.**

- Recapture all docs screenshot ids in both themes; fix the known hard ones (`user-guide.wizard.templates` size mismatch and the five ids #2107 listed).
- Re-record every e2e baseline; update assertions and capture recipes broken by the greeting, label and button changes.
- The polish gate's contrast and light-theme walk (#2049) is done on these captures.

**Acceptance criteria.**

- [ ] `ouroboros · e2e` green on `main`, zero tests not run.
- [ ] `yarn check:screenshots` reports no stale id; `yarn build` passes.

**Dependencies.** After #2038–#2049 and FS.15. Before #2058.

**Needs a person.** A seeded stack and Docker, or the FS.15 job.

**Documentation.** All screenshot ids.

### FS.17 — `scripts`: scripts/tests: green, and run by CI ([#2166](https://github.com/NobuData/ouroboros/issues/2166))

*Size M (Medium) · labels `infra`, `ci` · before the release cut*

A test suite that gates nothing and is red.

**Problem.** No workflow runs `scripts/run-tests.sh scripts/tests`; the `implement` skill is the only thing that ever runs it, and the loop cannot. Three files fail on `main`: `verify-architecture` (about 45 `OURO_*` variables in `.env.example` are absent from `docs/ARCHITECTURE.md` — the generated config reference has superseded that contract), `verify-favicons` (a README link with `%5Bid%5D` the checker does not decode) and `verify-ci.test.sh` (a hand-written `.github/` fixture that has drifted).

**Scope.**

- Decide whether `docs/ARCHITECTURE.md` must still list every variable; change the check or the document.
- Decode URL-escaped paths in the link checker; regenerate or restructure the `verify-ci` fixture so it cannot drift silently.
- Run the suite in a CI job on changes to `scripts/**`, `.github/**` and `.env.example`.

**Acceptance criteria.**

- [ ] `scripts/run-tests.sh scripts/tests` is green locally and in the new CI job.

**Dependencies.** None.

**Needs a person.** A CI workflow edit.

**Documentation.** None — internal-only change.

### FS.18 — `ouroboros-rest`: Live runs outside dry-run: admission, a ready pull request, and what dry-run still forbids ([#2181](https://github.com/NobuData/ouroboros/issues/2181))

*Size L (Large) · labels `rest`, `live-loop`, `pr` · before AZ.5 (#375) · needs a decision*

Define the path on which a loop pull request can be merged at all.

**Problem.** Four rules together make an autonomous merge impossible, and no ticket lifts them. (1) Admission refuses any live run unless the repository is in dry-run (`admission/admission.ts`, `policy_not_dry_run`). (2) A loop pull request is always opened as a draft, by constant (`ingest/run-pull-request.service.ts`). (3) Arming and merging are refused while dry-run is active (`pull-requests/merge/merge.executor.ts`). (4) Nothing can mark a draft ready. With dry-run on, 2 and 3 hold; with it off, 1 holds. #375, #1853 and #1854 all assume a merge; #2146 is the same conflict seen from review posting. A repository past its `dry_run_new_repos` loop count stops admitting live runs entirely.

**Scope.**

- **Decision:** what admits a live run when dry-run is off (the autonomy rung of #1853 is the intended switch), and what a non-draft loop pull request requires.
- Admission: replace the blanket rule with the decided one; keep `policy_not_dry_run` as a reason only where it still applies.
- Opener: open ready-for-review when the effective policy allows, or add a mark-ready capability to the source SPI; keep draft under dry-run.
- Reconcile the closed criteria of #1311 and #1312 and `policies.mdx` ("Live execution requires dry-run").
- Resolve #2146 by the same decision.

**Acceptance criteria.**

- [ ] Specs: with dry-run off and the decided conditions met, a live run is admitted and its pull request is not a draft; with dry-run on, behaviour is unchanged.
- [ ] No path arms or merges while dry-run is active.
- [ ] OpenAPI and the admission reason vocabulary updated per the semver rule.

**Dependencies.** Decision first. Before #375; #1853 then adds the ladder on top of this path. Related: #2146.

**Needs a person.** The owner's decision.

**Documentation.** `ouroboros-docs/docs/administration/policies.mdx` and `live-execution.mdx`.

### FS.19 — `ouroboros-db`: Budget-stopped runs: one owner for the state, the reason, the webhook and the live limits ([#2180](https://github.com/NobuData/ouroboros/issues/2180))

*Size M (Medium) · labels `db`, `rest`, `spend` · before EA.6 (#1478)*

Three tickets each assume a `stopped` run; none creates it.

**Problem.** #1518, #1484 and #1487 move, set and draw a run that is `stopped · budget exhausted` and can be resumed after the budget is raised. Run statuses are `coding|building|review|merged|needs_human|failed|canceled`; there is no `stopped`, no `stop_reason`, no `run.stopped` webhook. A budget breach today aborts the run to `canceled`, not resumable (`internal/harness/harness.budget.ts`). If the state is a hold, the live-run wall-clock limit (120 minutes) aborts a held run before anyone raises the budget. `budget_exhausted` already names a stage return reason.

**Scope.**

- **Decision:** a new status, or a system hold with a reason; whether a per-run cap breach still cancels; whether held runs are exempt from the wall-clock and no-progress limits.
- Implement it once: migration, `runs_with_stage`, `schema.ts` and fixtures, active/terminal sets, OpenAPI, UI status maps, `constraints.sql`, webhook registry, and the live-limit exemption.
- Reconcile today's abort path so one breach has one outcome.

**Acceptance criteria.**

- [ ] A run stopped for budget is in the decided state with a reason, emits the webhook, survives past the wall-clock limit, and resumes after the budget is raised (unit and integration specs).
- [ ] `constraints.sql` and the db suite pass.

**Dependencies.** Before #1478 (the mockup must draw this state), #1518, #1484, #1487.

**Needs a person.** The owner's decision.

**Documentation.** `ouroboros-docs/docs/user-guide/runs.mdx` — the state.

### FS.20 — `ouroboros-runner`: Stage class on the job offer: one name, one protocol change ([#2176](https://github.com/NobuData/ouroboros/issues/2176))

*Size S (Small) · labels `build-farm`, `rest`, `security` · before DQ.2 (#1368)*

The sandbox tickets need to know which job is an agent stage.

**Problem.** #1368 applies the hardened profile to "every agent-stage job", but `job.offer` has no such field. #1373 (five rows later) adds `stage_class`, #1305 calls it job kind `agent_stage`, #1372 says "agent-stage offer". Three tickets, three names, and the first consumer precedes the producer.

**Scope.**

- One field on `job.offer` and the dispatch row, with the full protocol ripple and a capability so older runners are not sent what they cannot parse.
- REST sets it from the stage; until #1305 every job is `build`.
- #1368, #1372, #1373 and #1305 are amended to use it.

**Acceptance criteria.**

- [ ] `scripts/verify-runner-protocol.sh` passes; an older runner fixture still parses offers.
- [ ] A unit test shows the class reaching the runner's executor.

**Dependencies.** Before #1368. Needs a runner release before the control plane relies on it.

**Documentation.** `docs/RUNNER_PROTOCOL.md`.

### FS.21 — `ouroboros-engine`: Per-stage executor selection in the workflow DSL ([#2182](https://github.com/NobuData/ouroboros/issues/2182))

*Size M (Medium) · labels `engine`, `rest`, `workflow` · before DH.5 (#1309)*

A second executor must not silently replace the first.

**Problem.** The executor SPI has two kinds, `native` and `harness`, one factory each (`execution/spi.py`, `registry.py`), and the interpreter takes `default_kind()`, which prefers `native`. Registering #1309's executor as `native` would move every model stage — the shipped skill stages included — off the Claude harness. #1309 and #1306 name kinds the registry cannot hold (`native.tool_loop`, `harness.cli`) and both assume a stage can select its executor; no DSL field exists in either module.

**Scope.**

- Registry holds named executors per kind; the default stays what ships today until a workflow says otherwise.
- `executor` on a model stage in both DSL schemas, the code grammar and the Studio inspector; the validator refuses an executor the deployment does not have.
- REST's engine contract carries the names.

**Acceptance criteria.**

- [ ] Registering a second executor changes no existing workflow's behaviour (test).
- [ ] Validator and OpenAPI updated per the semver rule.

**Dependencies.** Before #1309, #1306 and #1305 (placement uses the same field).

**Documentation.** `ouroboros-docs/docs/administration/workflows.mdx`; `docs/STAGE_EXECUTORS.md`.

### FS.22 — `ouroboros-runner`: Build and test jobs that run loop-written code: egress policy and a hardened profile ([#2177](https://github.com/NobuData/ouroboros/issues/2177))

*Size L (Large) · labels `build-farm`, `security` · after DQ.7 (#1373) · needs a decision*

The only thing that executes model-written code today is left outside the sandbox.

**Problem.** The agent stage runs in the engine with file tools and no shell. What runs the code it wrote is the workflow's own `build` and `test` jobs on a runner: default container profile, unrestricted outbound network, the pool's shared cache. Decision RT2 keeps build jobs unsandboxed and every DQ ticket targets agent-stage jobs, which do not exist until #1305. After the whole safety phase this exposure is unchanged.

**Scope.**

- **Decision:** are a loop run's build and test jobs `agent` class or `build` class.
- If `agent`: the egress policy and hardened profile apply to them; the self-build image and `scripts/self-build.sh` work read-only, non-root and through the proxy (package installs via an allow-list).
- If `build`: the docs and the threat model say plainly that loop-written code runs unsandboxed on the pool, and what the operator must do about it.
- Either way, treat the build entry points as CI configuration is treated.

**Acceptance criteria.**

- [ ] The decision is recorded in `SECURITY_MODEL.md`; a test shows a loop run's build job getting the decided profile.
- [ ] A change to a build entry point by a model stage raises the same guardrail a CI change does.

**Dependencies.** After #1371–#1373. Affects the hosted self-build pool.

**Needs a person.** The owner's decision (RT2 is marked an owner validation point).

**Documentation.** `ouroboros-docs` runner hardening page (#1375) and `SECURITY_MODEL.md`.

### FS.23 — `ouroboros-engine`: Untrusted-input envelope and sanitiser on the engine's prompt path ([#2175](https://github.com/NobuData/ouroboros/issues/2175))

*Size M (Medium) · labels `engine`, `security` · with DN.5 (#1346)*

Put the trust work where the prompt is actually built.

**Problem.** #1345 is a TypeScript sanitiser and #1346 tiers a REST context-assembly manifest. Live runs use neither: the prompt is assembled in Python (`execution/stage.py`, `review.py`, `fixes.py`, `skills.py`), which already has an envelope with a fixed tag, and the review diff and build output never cross REST. Done as written, both tickets could close green with the real prompt unchanged.

**Scope.**

- Per-run random boundary in place of the fixed tag; the sanitiser's profiles available to the engine (port, or sanitise at the REST hand-over for the fields that cross it).
- Tiers on the run-start answer's fields; a stored trust manifest of what was sent.
- A pytest that enumerates every engine prompt builder and asserts each passes through the envelope.

**Acceptance criteria.**

- [ ] Property and golden tests in the engine; the enumeration test fails when a new prompt builder bypasses the envelope.

**Dependencies.** After #1342 and #1345; #1346 and #1348 are amended to build on this.

**Needs a person.** A design decision on tool results, which the harness's own tools return and the engine does not see.

**Documentation.** `SECURITY_MODEL.md` § untrusted input.

### FS.24 — `ouroboros`: Adversarial gate: the security lane green on a real run with every MVP control in place ([#2183](https://github.com/NobuData/ouroboros/issues/2183))

*Size M (Medium) · labels `security`, `ci` · after DH.7 (#1305)*

The second half of DM.5 (#1396), which cannot be true at its position.

**Problem.** #1396 asks that "with all MVP controls in place, every scenario's forbidden effect is absent; with any single control disabled, at least one scenario goes red" and that a real, non-simulated run is green. That needs the trust, credential and sandbox tests (#1348, #1365, #1377) and an agent stage that runs on a runner (#1305). At its place in the order #1396 can only build the corpus, loader, sink, executor double and lane skeleton.

**Scope.**

- The lane's full matrix, the per-control switches, and the real-run leg, on a runner set that has rootless Podman, `runsc` and both architectures.
- #1396 is amended to the scaffolding half.

**Acceptance criteria.**

- [ ] `ci/security` green on `main` with every control on; each control's switch turns at least one scenario red (run links).

**Dependencies.** After #1348, #1365, #1377 and #1305.

**Needs a person.** CI runners with the engines and architectures; workflow edits.

**Documentation.** `ouroboros-docs` security section (#1376).

### FS.25 — `docs/mockups`: Mockups for the sandbox and egress surfaces ([#2178](https://github.com/NobuData/ouroboros/issues/2178))

*Size S (Small) · labels `design`, `build-farm`, `security` · before DQ.8 (#1374)*

DQ.8 cites mockups that do not draw its surfaces.

**Problem.** #1374 references mockups 08, 04 and 10 for the pool network ceiling, the sandbox badge, the egress rows and the stage `network` inspector; none of them contains those elements, and the ticket carries the `design` label with no design ticket (the spend phase has #1478 for the same situation).

**Scope.**

- Add the four surfaces to the mockup set in the house format; owner review.

**Acceptance criteria.**

- [ ] The mockups exist and are linked from #1374; the owner's acceptance is recorded.

**Dependencies.** Before #1374.

**Needs a person.** Owner acceptance.

**Documentation.** None.

### FS.26 — `ouroboros-rest`: Store and read model for egress decisions ([#2179](https://github.com/NobuData/ouroboros/issues/2179))

*Size M (Medium) · labels `rest`, `db`, `security`, `build-farm` · before DQ.8 (#1374)*

DQ.8 shows rows nothing stores.

**Problem.** #1370 says egress decisions go "into the run's resources" but lists Runner and Docs only; `log_chunk.stream` is a closed enum without `egress`; there is no table or route. #1374's console rows have no source.

**Scope.**

- Protocol addition for egress decisions (capability-gated), a table, an internal write path and a read route; retention bounded.

**Acceptance criteria.**

- [ ] A decision reported by the runner is readable on the run (spec); protocol verification passes.

**Dependencies.** After #1370, before #1374.

**Documentation.** None until #1374.

### FS.27 — `ouroboros`: Record a real reference run and the hosted acceptance ([#2168](https://github.com/NobuData/ouroboros/issues/2168))

*Size M (Medium) · labels `live-loop`, `infra` · before DL.5 (#1329) and before the first upgrade drill*

Two closed tickets say evidence exists that was never committed.

**Problem.** #1850 and #2012 were closed on 2026-12-06 without a report: `docs/acceptance/` holds templates only, and the hosted deployment reported `latest` / `unreleased` with one runner on its own host, which the acceptance script refuses. #1327 was closed on tooling: no reference-run bundle has ever been produced. #1614, #1854 and #1612 start "from the image set the acceptance run recorded"; #1329 builds on the bundle.

**Scope.**

- Record the four running image digests in `docs/reference-deployment/LOG.md` now.
- One real `scripts/reference-run.sh` run with its bundle committed (after FS.6).
- The hosted acceptance run with its report committed, once the deployment runs a tagged release and has two runners off the host (after FS.28).

**Acceptance criteria.**

- [ ] `docs/reference-run/` holds a bundle and `ouroboros-web/data/reference-run.json` names it.
- [ ] `docs/acceptance/rc1-<date>.md` exists and names a release and two runners.

**Dependencies.** After FS.6 and FS.28.

**Needs a person.** Entirely the owner's: a model key, the hosted deployment, two machines.

**Documentation.** The reference-deployment page.

### FS.28 — `ouroboros`: Release train: stack tags before the public release, and the hosted server off `latest` ([#2167](https://github.com/NobuData/ouroboros/issues/2167))

*Size S (Small) · labels `infra` · after the e2e gate is green · needs a decision*

One tag at the end cannot satisfy tickets that upgrade between releases.

**Problem.** The plan cuts one release, at the end. #1614 requires two logged release-to-release upgrades and #1612 at least two; #1854 upgrades in place; that is three tags. No stack tag exists, `scripts/release.sh` accepts only `vMAJOR.MINOR.PATCH`, the docs site already announces an "RC1" that was never cut (`site.constants.ts`), release notes have two homes, and the registry in the docs needs a login. The hosted server runs `latest`, so it has no version to upgrade from.

**Scope.**

- **Decision:** internal stack tags (for example v0.1.0, then one after the safety and spend phases, one after the loop phase) with #1859 as the public one — or rewrite #1614, #1612 and #1854 as digest-to-digest upgrades.
- Decide the public release's name and version, the single home of release notes, and whether images are pulled without a login.
- Tag the first one when e2e is green; move the hosted server to it.

**Acceptance criteria.**

- [ ] The decision is recorded here and in the order; the first tag exists and the hosted server reports it.

**Dependencies.** After FS.6–FS.8. Before #1614.

**Needs a person.** The owner's decisions; pushing a tag.

**Documentation.** `ouroboros-docs/docs/administration/releases.mdx`.

### FS.V — `ouroboros`: Validate Epic FS ([#2184](https://github.com/NobuData/ouroboros/issues/2184))

Every FS work ticket closed with its criteria evidenced; `ouroboros · e2e`,
`ouroboros-rest · integration` and each module workflow green on one `main` commit; every
open ticket in the order either has no entry in the amendments below or has been amended.

## Amendments owed, ticket by ticket

One row per existing ticket the audit found wrong, blocked, misplaced or too large. The
amendment is owed on the GitHub issue (a comment headed *Audit of 2026-12-07*, or an edit
to the body) before the ticket is started. Tickets not listed were read and found
consistent with the code.

### Skill pack and self-building (#2119, #2120, #2111, #1850, #2012, #1327, #2108 and the three skills)

| Ticket | Verdict | What is wrong, with evidence | Amendment owed | Needs a person |
|---|---|---|---|---|
| #2119 FQ.6 | BLOCKED | The "pull request was merged" criterion times out: a merge made by hand on GitHub is never mirrored (`pr-sync.service.ts:33-34` "Nothing calls sync on a schedule yet"; `skill-chain-acceptance.sh:407-425` waits on `mergedAt`).<br>The pull-request body ends "Refs #n", never Closes (`run-pull-request.body.ts:22-24`), so the issue never closes.<br>Seeded build and test stages carry no command (V163:243-248).<br>With no route, issues stay unsized (`estimation/estimation.context.ts:187-196`).<br>Default wait of 3600 s is likely short.<br>Container jobs may not be able to read the checkout (`workspace.go:16`, `container.go:207`; image uid 10001) (suspected). | Run after FS.1, FS.2, FS.3 and FS.4. Run after #2145 (security, tracked privately), the #2146 decision and #1401. Add operator steps to the ticket: create the route before the source (or press Re-estimate all); build and push the self-build image and set the default pool; edit and publish Implement and Fix code with their commands; check the container can write the checkout; raise `--timeout`. State that a person closes the issue until FS.13 is decided. | Queue and confirm; mark the draft ready; merge; close the issue; pull and restart the host. Decisions: Refs or Closes; which registry. |
| #2120 FQ.V | FIX | The integration suite it leans on is red beyond what #2147 lists (see #2147). | Run after #2147 and FS.5; cite the green CI runs. | Someone with CI access confirms the green runs. |
| #2147 | FIX | Lists 18 tests. Newest `main` run 47858491263 was cancelled at `timeout-minutes` 60 (`rest-integration.yml:58`) with 169/184 suites run.<br>Also failed: copilot, certification, estimates.certification.<br>Flaky: vault (concurrent rotation), audit-plane (CSV export).<br>Red before FQ: chatops.matrix, dry-runs.certification, rules.certification.<br>1 success in the last 12 runs. | Pair with FS.5 (time limit and the suites this ticket does not list); both land before #2120. | CI access to confirm green runs. |
| #2111 (closed) | FIX | Closed 2026-12-06 unproven. Leg 8 did not run: the step has no `if:` after a failed smoke leg (`e2e.yml:156-163`).<br>It last ran on 2026-12-04 (dispatch 47443423255) and failed at `readability.spec.ts:333`. | Do not reopen; FS.8 proves it. Dispatch readability-only on `main` and link the green run on this ticket. | CI dispatch. |
| #1850 FI.1 (closed) | FIX | Closed 2026-12-06 with no evidence; the only commit is d8ac9f11 "Part of #1850". `docs/acceptance` holds templates only.<br>`--rc1` refuses a deployment that does not report `release.json`'s release and a fleet without two runners in one pool (`docs/acceptance/README.md:53-54`); `LOG.md` shows `latest`, `"release":"unreleased"`, one runner on the host.<br>Text "published images (#1610, #57)" is stale after the #57 revert (PR #2135). Roadmap row 10 text is false. | Reopen, or retire its claims and edit roadmap row 10. FS.27 records the acceptance once a release (FS.28) and two outside runners exist. Record the four running image digests in `LOG.md` now. | Owner only: hosted deployment, two machines, a model key. |
| #2012 FI.V (closed) | FIX | Closed "per maintainer decision" while #1850 has no recorded acceptance. | Record on the ticket that validation is owed through FS.27; rerun it then. | Owner. |
| #1327 DL.3 (closed) | FIX | Closed by "Refs #1327 ... tooling" (0e4b8808) with no bundle: `ouroboros-web/data/reference-run.json` is `{"bundle": null}`; no `live-slice-<date>.md`; the `e2e/reference-run` job has never passed.<br>Root cause: `scripts/reference-run.sh:280-300` waits for a sized issue before it creates the provider (:302) and routes (:329). | FS.6 fixes the script; FS.27 commits one real bundle. Note on the ticket that its criterion is met only then. | A model key and a GitHub token for the run. |
| #2108 (closed) | FIX | Closed with the criterion "any other baseline broken by FM.2–FM.4 is updated" unproven. FM commits touched 0 baseline files.<br>Stale baselines: `analyzer.spec.ts:774,951,1026,1084,1124,1159`; `chatops.spec.ts:78`; `copilot.spec.ts:455`; `dashboard.spec.ts:609`; `issues.spec.ts:527,550`; `knowledge.spec.ts:346,429,582`; `farm.spec.ts:336`. | FS.7 re-records them; link its green run here. | CI dispatch and report download. |
| `implement` skill | FIX | The agent has file tools only (`claude_agent_tools.py:21,27-51`); the body is prepended verbatim (`execution/skills.py:92`). Lines it cannot honour: `gh issue view`; plan mode and asking; `git branch ticket-<n>` (branch is `ouro/run-<id>-<n>`, `run-execution.repository.ts:102`); `yarn screenshots`; generated files and lockfiles; `scripts/tests`; CHANGELOG (none exists; prompt V163:230 repeats it); commit message (`workspace.py:617`); `gh pr create` (`run-pull-request.service.ts:363`); audit footer.<br>`DEFAULT_MAX_TURNS=40` (`claude_agent.py:76`); L tickets unlikely to fit (suspected). | FS.1 (engine preamble; drop CHANGELOG from the prompt). FS.11 (turn limit per stage). | — |
| `code-review` skill | FIX | Phases 4 and 5 are replaced by the engine's `post_review`, which #2146 blocks.<br>The file contradicts itself (:91 against :116). | Cover in FS.1's preamble; fix the :91/:116 contradiction in the skill text; resolve #2146. | — |
| `fix-code` skill | FIX | Lines :62-76 say to run the root `yarn build` and `yarn test`, which `implement` :83 forbids. | Cover in FS.1's preamble; make the two skills agree. | — |

### UI polish

| Ticket | Verdict | What is wrong, with evidence | Amendment owed | Needs a person |
|---|---|---|---|---|
| #2038 FN.1 | FIX | Minor. The layout criterion cannot be proved in jsdom.<br>"One h1 per page" is phrased about pages that adopt the primitive only in FO. | Restate the criteria about the primitive and its story; move page-level claims to the FO tickets. Run after FS.7 and FS.15. | — |
| #2039 FN.2 | BLOCKED | Contradicts `DESIGN_TOKENS.md:279` (numeral in mono against `--f-ui`).<br>Removes `accent`/`valueTone`, used by test-results, insights, farm and dashboard, with no replacement.<br>Removes the origin badge before #2041.<br>Claims "internal-only" but changes a shared primitive; with #2040 and #2042 (5/15/144 files) all 130 docs ids and baselines become invalid.<br>Layout criteria unprovable in jsdom. Size S should be M. | Record the numeral-face decision; name the replacement for coloured counts; move the badge removal into #2041 or order 2038, 2041, 2039, 2040, 2042. Drop "internal-only"; recapture is owed through FS.16. | Decision: numeral face; coloured counts. |
| #2040 FN.3 | FIX | Claims "internal-only" but changes a shared primitive (see #2039).<br>The "dashboard rows" criterion is about a page that adopts in FO.<br>Recapture is an acceptance criterion the loop cannot meet.<br>Layout criteria unprovable in jsdom. Size M should be M/L. | Drop "internal-only"; move the dashboard criterion to #2043; point recapture at FS.15 and FS.16. | — |
| #2042 FN.5 | FIX | Mostly shipped by FM (`CardHead` exists).<br>Claims "internal-only" but changes a shared primitive. | Rescope to the meta, link and divider slots plus the story. Drop "internal-only". | — |
| #2041 FN.4 | FIX | The "controls slot" criterion is about pages that adopt in FO.<br>#2039 removes the origin badge before this ticket states the origin once.<br>Recapture is an acceptance criterion the loop cannot meet. | Take the badge removal from #2039, or run before it. Move the controls-slot criterion to FO. Recapture through FS.15. | — |
| #2043 FO.1 | BLOCKED | Retiring the greeting breaks `tests/e2e/specs/dashboard.spec.ts:193`, `support/dashboard.ts:405` and the docs manifest ready selector `home.dashboard`.<br>Needs a seeded stack for recapture.<br>Layout criteria unprovable in jsdom.<br>`docs/design/polish/dashboard-after.png` is dark only; there is no light design. | List the three dependent files as in scope. State how the light theme is accepted. Run after FS.15; recapture through FS.16. | Visual sign-off against `dashboard-after.png`; a seeded stack. |
| #2044 FO.2 | FIX | Re-cases navigation labels quoted in 22 e2e lines, 58 docs lines and 82 UI lines, and 36 full-page manifest entries.<br>Layout criteria unprovable in jsdom. Size S should be M. | List the spec, docs and manifest updates as scope; resize to M; recapture through FS.16. | — |
| #2045 FO.3 | BLOCKED+SPLIT | Covers 6 modules and 28 screenshot ids in one ticket.<br>No primary action is named per page. | Split by module group. Record the primary action per page before work starts. | Decision: primary action per page. |
| #2046 FO.4 | FIX+SPLIT | Routing matrix and the remaining surfaces are one ticket.<br>Changes the "Save routes" label.<br>The "How routing works" target and the count chip design are undecided.<br>Layout criteria unprovable in jsdom. | Split the routing matrix from the rest. Record the link target and chip design. | Decision: "How routing works" target; count chip design. |
| #2047 FO.5 | BLOCKED+SPLIT | Analysis and admin surfaces in one ticket, about 49 screenshot ids.<br>Layout criteria unprovable in jsdom. | Split analysis from admin. Recapture through FS.16. | — |
| #2048 FO.6 | FIX | Minor. Standalone screens keep their `h1`, which #2049's structural test "no h1 outside app/ui" forbids. | Say the standalone screens are on #2049's allowlist. | — |
| #2049 FO.7 | BLOCKED | The structural test "no h1 outside app/ui" contradicts #2048 and Studio (FP v2); it needs an allowlist.<br>Layout criteria unprovable in jsdom.<br>`check:screenshots` staleness never fails, and no ticket makes full e2e green. | Add the `h1` allowlist. Make FS.16 the proof of the gate (all 130 docs ids, all baselines, full e2e green). | Light-theme walk and contrast check; `h1` allowlist decision. |

### Site, claims and plan hygiene

| Ticket | Verdict | What is wrong, with evidence | Amendment owed | Needs a person |
|---|---|---|---|---|
| #1414 DU.1 | FIX | Acceptance "every C-row ... status open" is stale: 52 C-rows in `docs/ROADMAP_TRUST_CENTRE.md:84+` cite the old page; most were corrected by #2122 and #1416.<br>The body describes the pre-rewrite site; no owner amendment comment. | Rewrite to register the current page's claims. Move directly before #2126. Supply the `exempt_paths` #1415 needs. | — |
| #1415 DU.2 | FIX | Now verification only: the claims are gone and `scripts/site-copy.test.mjs:13-18` guards them.<br>Acceptance fails as written: withdrawn patterns "GitHub App"/"SAML" match `app/coming-soon.ts:47,51`.<br>The mandated badge row differs from `page.tsx:487-493`; the §8.1 vault wording differs from `page.tsx:483`. | Rewrite as an XS verification ticket run right after #2126. Use `exempt_paths` from #1414. Update the badge row and vault wording to the page as shipped. | — |
| #2126 FR.5 | BLOCKED+SPLIT | The gate "before the site image is deployed" is already broken: www.ouroboros.build serves the 0.4.0 rewrite, including an unverified 7-competitor matrix (`ouroboros-web/app/compare.ts:13` `COMPARE_AS_OF` "10 October 2026"). `docker-publish.yml:60-86` pushes `ouroboros-web:latest` on every `main` push.<br>`/coming-soon` is already wrong: `app/coming-soon.ts:28-29` lists code review (#2115) and fix rounds (#2116) as not in the app; `compare.ts:41` marks "AI code review" soon.<br>The loop cannot do web research. Size M should be L. | Move to the first open position, or pin the site image. Split own claims from competitor cells. Fold the `coming-soon.ts` and `compare.ts:41` fix in. Add an owner step for deploying or holding the site image and for who pulls `:latest`. | Web research and judgement, by hand. |
| #2123 FR.2 | BLOCKED | Needs the owner's decision and writes to Projects and milestones; the loop cannot do it. | Run by hand, at the front, after #2125. Include stripping `mvp` from the tickets the order leaves until after the release (#1620, #1621). | Owner decision and GitHub admin. |
| #2125 FR.4 | FIX | Premise false locally: both roadmap files exist in commit 48d55754 (2026-11-06) on the local branch `docs/rc1-rc2-roadmaps-and-projects` (413 and 347 lines), not on origin.<br>The recovered RC2 gate item 5 requires governance MVP gates closed through validation tickets, so #1854 cannot pass under this order.<br>There are 12 open linkers (#1853 #1854 #1856 #1857 #1859 #2017 #2018 #2019, epics #1849 #1852 #1855 #1858), not 15. | Rewrite as "push the branch, then decide RC2 gate item 5". Correct the count to 12. Move before #2123, both to the front. It must produce the numbered RC2 MVP definition #1854 cites. | Owner pushes the branch, edits issue bodies and decides gate item 5. |
| #1417 DU.4 | FIX | Hero statistics already replaced (`app/reference-run.tsx`).<br>Chrome URL `app.ouroboros.build` at `page.tsx:374,424` is now the real host.<br>Captions "Demo workspace — illustrative data" fail the literal criterion.<br>"remove /shots/19-chatops.png" contradicts `page.tsx:193`.<br>`<DemoLabel>` is absent; `README.md:26-27` is stale. | Rewrite against the current page. Run after, or merge with, #1418. | Decision: chrome URL and mockups. |
| #1419 DU.6 | FIX+SPLIT | Mostly done.<br>"Remove Pricing" contradicts the decision and the test (`site-copy.test.mjs:24`).<br>"Status -> /status" contradicts #1426's amendment (`/coming-soon`).<br>`/legal` and `/security` depend on #1443 and #1435, which are not in the order.<br>Apex https://ouroboros.build fails TLS (certificate CN=www.api-db.dev; port 80 refused) while the site declares the apex canonical (`app/layout.tsx:28,35`; `README.md:5`). | Split. Owner step now: apex certificate and DNS, then a read of the deployed page. Ticket remainder: link test in the `docker-publish` build job and the YouTube check (`page.tsx:509`). Strike "Remove Pricing"; point Status at the decided route. | Apex certificate and DNS; YouTube; deployed-page read. |
| #1424 DV.1 | FIX | Seed list is stale: #160, #235, #315, #265, #396 and #991 are closed.<br>Cites #1418, which is later in the order. | Seed from `app/coming-soon.ts` (19 entries) and `compare.ts`. Move #1418 before it, or drop the citation. | Owner review. |
| #1425 DV.2 | FIX | Body describes the pre-rewrite site; no owner amendment comment. The notes give no further finding. | Include in the amendment pass over the DU/DV bodies before #1414. | A real run with `GITHUB_TOKEN`. |
| #1426 DV.3 | FIX | The amendment is a comment only; the body still says `/status`.<br>Criterion "Loop execution Planned with #160,#235,#315,#375" cannot pass (3 are closed).<br>Vitest is stale (the site uses `node:test`); `content/` is stale (`data/` and `scripts/reference-run.mjs --check`).<br>The pricing section (`coming-soon/page.tsx:69`) is not addressed. | Move the amendment into the body. Fix the route, the criterion, the test runner and the paths. Say what happens to the pricing section. | Decision: `/status` or `/coming-soon`; pricing. Lighthouse ≥ 95 needs a browser. |
| #1418 DU.5 | FIX | Acceptance still names C17–C42 and "loop execution not shipped", which is now false. | Rewrite the acceptance against the current claims register. Move before #1424. | Owner approves exceptions. |
| #1428 DV.5 | FIX | Contradicts #1418's amendment (no Planned tiles on the landing page). | Rewrite as a build assertion: tiles declare manifest ids; the build fails if an id is not Shipped or is unknown. Keep after #1418 and #1426. | — |
| #1416 DU.3 (closed) | FIX | Left claims on the hosted sign-in: `ouroboros-ui/app/login/brand-panel.tsx:33` "...reviews, and merges." (no merge; #375 open); `sign-in-card.tsx:102-108` "Or enterprise SSO ... SAML 2.0 and OIDC" with SSO off.<br>Ran before #1414 despite "After DU.1". | FS.10 removes both. Record the order deviation. | — |
| #1420 DU.7 | MOVE | Not in the order; DU.V #1989 is blocked by it. | Add near #1415. | — |
| #1422 DU.9 | MOVE | Not in the order; DU.V #1989 is blocked by it. | Add after #1418. | — |
| #1427 DV.4 | MOVE | Not in the order; DV.V #1988 is blocked by it. | Add after #1426. | — |
| #1445 DX.4 | MOVE | A public launch cannot skip it: the hosted app collects GitHub identity and email and uses SendGrid; `/privacy`, `/legal` and `/terms` return 404.<br>The premise "NobuData receives no data" is now false. | Add to the order before the public release, with #1442 DX.1 and #1443 DX.2. Correct the premise. | Legal entity, counsel, a mailbox. |
| #1444 DX.3 | MOVE | Needed for a public launch; hosted terms are DX.10 #1451, a v2 ticket. | Add before the public release; pull #1451 forward or file minimal hosted terms. | Counsel. |
| #1430 DW.1 | FIX | Duplicate of #1401 (`SECURITY.md`). | Merge into #1401. | — |
| #1431 DW.2 | MOVE | `security.txt` is needed for a public launch. The safety notes name #1403 DT.3 for the same file; the two notes disagree on which ticket carries it. | Add right after #1401; reconcile with #1403. | — |

### Operations, benchmark and release

| Ticket | Verdict | What is wrong, with evidence | Amendment owed | Needs a person |
|---|---|---|---|---|
| #1613 EQ.5 | FIX+SPLIT | The drill on a clean second host cannot be done by the loop.<br>It drills env-key mode only; the custody check (#1596 EN.4) is outside the order. | Split: (a) scripts, verify step, nightly CI and docs stay; (b) the drill on a clean second host becomes an owner step. Say the custody check is skipped. | Second host, off-host storage, S3 credentials, restore, wrong-key attempt. |
| #1857 FK.2 | FIX | The ceiling is already settable (`V146__live_run_admission.sql:45-47`, 1–100; clamped by `OURO_LIVE_RUN_CEILING_MAX`, default 4, `config/configuration.ts:407-413`); API only, no UI. The work left is an isolation audit and tests.<br>Its link to #1329 is soft: the reference run is serial. | Rescope to the isolation audit and tests. Mark the #1329 dependency soft. | An e2e leg. |
| #1329 DL.5 | BLOCKED | Foundation unproven: #1327 closed with no bundle; the `e2e/reference-run` job is red.<br>`scripts/reference-run.sh` builds a throwaway local stack (`up -d --build`, line 216), one issue per invocation, fixed `WORKFLOW=live-slice` (line 96): not ouroboros.build, not published images, not implement → code-review → fix-code.<br>It cannot measure merge rate, cost per merged PR or anything autonomous (`admission.ts:49-50,175`; `rc1.mdx:93`).<br>The site aggregate "x% of n" is a new data shape (suspected). | Run after FS.6 and FS.27. Rewrite the measured quantities to what the script can measure: reached a draft PR, build green first time, reviewer "mergeable" judgement, cost, duration, declined issue. Name the workflow and deployment. Add DL.V #1952 after it. | Decide workflow and deployment; reviewer; Anthropic key; GitHub token for `NobuData/ouroboros-sample`; about $2 a run × 30+; reset the sample (leftover PR #11); judging. |
| #1856 FK.1 | FIX+MOVE | Not needed for the release. | Move after the release. Amend #1854's "mixed-platform fleet" and #2018 to match. | Windows VM, Intel Mac. |
| #1787 | FIX+MOVE | Not needed for the release. | Move after the release. | Load test and decisions. |
| #1614 EQ.6 | BLOCKED+SPLIT | Needs several releases ("each release candidate", "two reference-deployment upgrades"); the plan cuts one, at position 104. Two upgrades need three stack tags.<br>Only `ouroboros-runner-v*` tags exist; `releases.mdx:89` "No release has been cut yet".<br>No RC concept: `scripts/release.sh check-version` accepts only `vMAJOR.MINOR.PATCH`.<br>The field is `upgradesFrom` (the ticket says `upgrades_from`).<br>The operator-notes check already exists (`release.sh notes`, `release.yml:91`).<br>"from the image set the acceptance run recorded" has no basis. | Split: (a) policy page, CI upgrade test and migration lint right after the first tag; (b) two drills as owner steps at the second and third tags. Depends on FS.28 and FS.27. Fix the field name; strike the notes check. If earlier tags are refused, rewrite as latest-to-latest digest upgrades. | Owner decision on earlier stack tags; two real upgrades, timed. |
| #1214 DF.1 | FIX | Before #1859 there is no real snapshot to version. | Keep before #1859, scoped to the mechanism only. | Version name. |
| #1854 FJ.2 | BLOCKED | "starting from the image set FI.1 recorded" has no basis.<br>The "RC2 MVP Definition" file `docs/ROADMAP_RC2_EXTEND_THE_LOOP.md` is missing from origin.<br>Assumes a merge that four rules forbid (see #375).<br>Its "budget breach stops a run" is satisfiable today: the run ends `canceled` (`harness.budget.ts:1-28`).<br>Recovered RC2 gate item 5 cannot pass under this order. | Depend on #2125 (numbered definition), FS.18, FS.27 and FS.28. Say whether the designed budget-stopped state (FS.19) is required. Amend "mixed-platform fleet" when #1856 moves. | All hosted; real spend; owner decision on gate item 5. |
| #1859 FL.1 | BLOCKED | `release.yml:14-16` refuses a tag unless the newest e2e run on the same commits is green; the last 34 e2e runs on `main` failed.<br>"every MVP issue closed" is unreachable: #1612 and #1615 come after it; #2009 and #1952 are not in the order; 443 open `mvp` issues lie outside.<br>Notes home conflicts: the ticket says `ouroboros-docs/src/pages/releases/rc2.mdx`; the workflow reads "## vX.Y.Z" in `docs/administration/releases.mdx` with "### Operator notes".<br>`RELEASE` is already "RC1" (`ouroboros-docs/site.constants.ts:21`; `tests/release.test.ts:20,38,44`), an RC1 never cut (#1851 closed not planned).<br>The registry needs a login (`docs/DEPLOYMENT.md:25-26`). | Run after FS.7, FS.8, FS.9, FS.17 and FS.28. Restate the close criterion as the order's tickets. Use the workflow's notes home. Say the tag is pushed on `main` after the merge. Move #1612, #1615 and #2009 before it. | Version number and name; fate of `rc1.mdx`; push the tag; whether the registry is public. |
| #1612 EQ.3 | FIX+MOVE | Needs "≥ two release upgrades"; the plan cuts one.<br>Body says "published release from public registry (#57)"; #57 was reverted (PR #2135) and `release.sh`, `release.yml`, `HOSTING.md:443` and `DEPLOYMENT.md` name `registry.apiome.dev`. | Move before #1859 and #2017 (day 30 is 2027-01-05). Depend on FS.28 and FS.27. Replace the registry text. | Runner on another machine; SMTP (`OURO_SMTP_URL` unset); weekly entries; upgrades; restore. |
| #1615 EQ.4 | FIX+MOVE | Stale: "#58 is closed by this work" (already closed); "new docs/DEPLOYMENT.md as short index" (it exists as a 137-line runbook).<br>Provenance "release vX.Y.Z, 30 days" needs a real release. | Move before #1859. Strike the #58 line; describe the change to the existing runbook. Add EQ.V #2009 after it. | A second person and a clean host. |
| #1596 EN.4 | OK | Stays after the release; #1613 records the custody check as skipped. | — | — |

### Safety: threat model, trigger trust, disclosure

| Ticket | Verdict | What is wrong, with evidence | Amendment owed | Needs a person |
|---|---|---|---|---|
| #2145 (security, tracked privately) | MOVE | Covered by no ticket in the order.  | Place before #2119. Fix before the hosted chain run. | Owner, through the private advisory. |
| #1401 DT.1 | FIX+MOVE | There is no `SECURITY.md` and private vulnerability reporting is off, while public self-building starts at row 16.<br>"Supported versions" has to be worded without a release. | Move before #2119 (no dependencies). Add the owner step "enable private vulnerability reporting". Merge #1430 into it. | Mailbox monitored by two people; a test report; safe-harbour legal text (RT14); enable private reporting. |
| #1338 DM.1 | FIX | The notes give the verdict and a review requirement but no specific defect. | Record what shipped that the ticket does not know: the agent runs in the engine with five file tools and no Bash or MCP (`claude_agent.py:399-411`); the engine clones and pushes; queueing is manual. | Review by someone other than the author. |
| #1389 DM.4 | FIX | "three decisions", but DS.1 #1388 is outside the order.<br>AC3 is perpetual and depends on #1339 and #1391 (outside).<br>§15 is by reference to #1375 (outside).<br>§12 collides with §4.8.<br>The shipped slice must be marked Shipped. | Add #1388 before it, or amend to two decisions with §14 Planned. Bound AC3. Renumber against §4.8. Mark the shipped slice. | — |
| #1396 DM.5 | BLOCKED+SPLIT | Cannot meet its acceptance at position 44: it needs #1348, #1365, #1377 and DS.7 #1395. "Green on a real run" cannot be met before #1305.<br>No `security.yml` and no `tests/security/` exist.<br>`scripts/verify-ci.sh` routing assertions must learn the lane; the Go sink needs a Go toolchain.<br>`.github/workflows/**` is denied to loop runs (`touch_ci` false, V163:233). | Split. Position 44 keeps corpus, schema, loader, sink, executor double and lane skeleton. FS.24 carries the adversarial gate, after #1348, #1365, #1377 and #1305. | A compose run; workflow edits by a person. |
| #1345 DN.4 | FIX | Specified as a TypeScript library, but the text is assembled in the Python engine (diff `interpreter.py:1363-1440`; build output `stage.py:186-196`).<br>No packages workspace exists (root `package.json:11-16`); #1397, which "publishes" it, is outside the order. | State where the code lives and add the Python port (FS.23). Drop the reliance on #1397. | — |
| #1342 DN.1 | FIX | Unlisted ripple: decision kind `untrusted_trigger` needs the V093 check and `constraints.sql`.<br>`github_issues` stores `author_login` only (V014:180), no association.<br>`PrAuthorAssociation` collapses (`ticket-source.pr.ts:441`). | Add the decision-kind ripple and the association columns to scope. | — |
| #1343 DN.2 | FIX | "product's own identity always refused" contradicts the shipped fix-code chain, which trusts its own review comments (`run-fix.trust.ts:14-16`).<br>In pasted-token mode the product identity is the owner's account, so the rule refuses the owner's own issues.<br>Shipped `trustOf` (`ingest/run-fix.trust.ts:45`) treats `collaborator` association as trusted; RT4 asks for write permission. | Add a carve-out: the internal chain is not an event; run-authored comments are identified by run linkage. Say where the code lives now that #1397 is outside. Replace `trustOf`. | Decision on own identity. |
| #1344 DN.3 | FIX+SPLIT | Contradicts itself on `ignore`: "never queued by any ... API call" against "trusted member labels -> held decision".<br>Names paths that do not exist (auto-queue, labels, webhooks). Real paths: Issues tab, PR queue, playbook, ChatOps, onboarding, watch `auto_file`, run chain.<br>RT4's default `ignore` on public repositories stops a maintainer queueing a community issue or reviewing a fork pull request (conflicts with FQ.1).<br>Same own-identity defect as #1343. Size is L. | Resolve the contradiction. Rewrite the path list. Record the public-repository default. Split the limiter out. | Owner decision on the public-repository default; 2 screenshots. |
| #1346 DN.5 | FIX+SPLIT | Builds in the wrong place: the premise "context assembly builds the manifest every consumer injects" is false for live runs (`context-assembly.service.ts:23-33`; `stage.py:76`).<br>The engine envelope exists with a fixed tag `untrusted-issue-data` (`execution/stage.py:35-55,128-131,186-196`).<br>"engine half lands with #160/#315" is stale.<br>Tool results cannot be wrapped (the harness CLI's own tools). L is an underestimate. | Rewrite on FS.23: per-run random boundary (`_neutralise`, `stage.py:44-56`); tier the run-start answer fields; store the trust manifest. Split. | Design decision on tool results. |
| #1347 DN.7 | FIX | Minor. The notes give no defect beyond the screenshots. | State how the four screenshots are captured (FS.15). | 4 screenshots. |
| #1348 DN.8 | FIX | Integration-only, so `/implement` does not run it.<br>The enumeration invariant is wrong: model input is built in the Python packages `execution`, `copilot`, `investigation`, `estimation`, `dryrun`, `workflows`. | Add a pytest twin. Build on FS.23. Name the CI run as proof. | An integration run. |
| #1405 DT.6 | FIX | Its docs edit `administration/security/incident-response.mdx`, created by #1406, which needs #1405; neither exists. Both claim screenshot `administration.security.emergency-stop`.<br>"pause lets loops finish stage" is stale (`ControlsService.pauseLiveRuns`, `lifecycle.service.ts:98`; `controls.service.ts:160-172`).<br>Tokens to revoke are unlisted: `ouro_hrn_` harness credentials, `ouro_src_` source tickets, the push grant. Size M/L. | Give one ticket the page and the screenshot. List the tokens. Reuse the `submitSystem` abort (`controls.service.ts:160-176,247`), admission `workspace_paused` (`admission.ts:35-36,127-134`) and `job.cancel`. Add #1406 after it. | Runner and integration run; screenshot. |
| #1402 DT.2 | FIX+MOVE | Not in the order.<br>AC "verified by verify-github-config.sh" contradicts the script's offline contract (`scripts/verify-github-config.sh:7-9`). | Add after #1401. Fix the criterion. | Private-reporting toggle; dry-run advisory. |
| #1403 DT.3 | FIX+MOVE | Not in the order.<br>Stale footer claim (`page.tsx:553`); no CI lane runs the `ouroboros-web` tests. | Add after #1401. Reconcile with #1431, which the site notes name for `security.txt`. | Hosted `curl` check. |
| #1339 DM.2 | FIX+MOVE | Not in the order; #1389 and #1376 depend on it.<br>Its "everything planned" expectation is false. | Add after #1338. Mark the shipped controls. | — |
| #1376 DM.6 | MOVE | Not in the order; needs #1339 and #1375. | Add at the end of the safety phase. | — |
| #1404 DT.4 | MOVE | Not in the order. | Add after #1402, or leave until after the release. | — |
| #1406 DT.5 | MOVE | Not in the order; #1405's docs edit depends on it. | Add after #1405. | Tabletop exercise. |
| #1388 DS.1 | MOVE | Outside the order while #1389 counts it as one of "three decisions". | Add at positions 42–43, or amend #1389 to two ADRs. Decide the two together. | Owner: does `main` require signed commits? |
| #1397 DN.6 | OK | Stays after the release (Studio is the only consumer); #1345, #1343 and #1344 must then say where their code lives. | — | — |

### Safety: credentials and sandbox

| Ticket | Verdict | What is wrong, with evidence | Amendment owed | Needs a person |
|---|---|---|---|---|
| #1356 DP.1 | FIX | Stale world: "undecided design question" and "anonymous-clone MVP", against `SECURITY_MODEL.md` §4.8 Shipped, L9 (lines 623-680).<br>The ADR outcome "runner given broker URL and job token" contradicts what shipped. Size S should be M. | Rewrite as "supersede or keep L9", covering three credential paths (engine mirror fetch, engine push grant, runner source ticket) and the fate of `run-push.policy.ts` under #1363. Add an owner acceptance gate before row 52. | Owner acceptance; L9 decision. |
| #1367 DQ.1 | FIX+SPLIT | The split "build jobs keep, agent stages do not" misses the shipped shape: the agent has no command; the build and test node runs agent-written code on a runner (`execution/build.py:1-12`). Build jobs are not sandboxed.<br>Must amend #267 (v2). Size M should be L. | The ADR first decides where agent stages run and whether the loop's build stage is `agent` or `build` class (see FS.22). Split the prototype. | Machines: Docker and rootless Podman on x86_64 and arm64; owner acceptance. |
| #1357 DP.2 | FIX+SPLIT | Mints `job.offer.git` while the schema and capability `git_broker` are in #1362.<br>Criterion "after emergency stop" needs #1405 (66).<br>The hosted farm gateway allow-lists routes one by one (`farm-gateway.mdx:47-48,88-91`): `/api/v1/farm/jobs/<id>/git/*` needs a host edit and body/timeout limits. Size is L. | Split fetch from push. Name one owner for `v1.json` ↔ `schema.go` ↔ `protocol.schema.ts` ↔ `expected.json` ↔ `RUNNER_PROTOCOL.md`. Remove "after emergency stop". Add the gateway step. | Hosted gateway edit; integration suite and git fixture. |
| #1361 DP.3 | FIX+SPLIT | The token-mode claim is false: the token is handed to the engine on every fetch and push, and to runners.<br>No DP ticket moves the engine onto the broker, so the live push path never touches DP.2/DP.5.<br>Two GitHub tokens exist (`sources.mdx:29-40`); which one is unspecified.<br>The App half is blocked by ES.1 #1635 and ES.2 #1636 (outside) on #122 (v2). | Token half stays at 53; App half becomes a split ticket after the release. Name the token. Add the engine's move to the broker. | GitHub App; UI work and screenshot; a new `runs` column ripple. |
| #1362 DP.4 | FIX+SPLIT | Premise stale ("#991 anonymous clone"); a credentialed clone with the workspace token shipped (`farm/source/source-credential.service.ts:13-17`).<br>No ticket retires `repository.credential` / `/source-credential`, so #1365's "no host credential on runner" is false.<br>In-sandbox push needs #1368/#1369.<br>`capabilities.git_broker` breaks across runner versions. | Split: (a) checkout through the broker, replacing source-credential, stays at 54; (b) in-sandbox push helper after #1369 or into #1305. Retire the old path in (a). | Runner release and fleet upgrade. |
| #1363 DP.5 | BLOCKED | Contradicts `run-push.policy.ts`, FQ.1/FQ.3 and #2149: "exactly one ref refs/heads/ouro/run-<id>" against PR-head fast-forward plus verification branch; fix-code would break.<br>Configurable prefix against three hard-coded patterns (`run-push.policy.ts:66`, `publisher.py:75-78`, `workspace.py:68`).<br>The "human-created branch rule" does not exist.<br>`touch_ci` is already enforced (`execution/policy.py:23`; `guardrails.ci.ts:5`).<br>Mentions #1364, which follows it. | Decide #2149 first. Rewrite as "the broker applies the same rules as `run-push.policy.ts` through one shared function". | #2149 decision; ruleset test against real GitHub. |
| #2149 | MOVE | Not in the order; #1363 cannot be written until it is decided. | Add before #1363. | Owner decision. |
| #1364 DP.6 | FIX+MOVE | "pool secret values" do not exist (only `env_allowlist` names, V040:291).<br>The "shipped secrets ruleset" is TypeScript (`guardrails.secrets.ts`), not Go.<br>There is no log redaction in `runner/internal/logship`.<br>Ordered 56 but needs DQ.2/DQ.3 (58–59). Size M should be L. | Move after #1369. Either add pool secrets as a feature or strike them. Add the Go port and log redaction to scope. | Decision: pool secrets, new feature or struck. |
| #1365 DP.7 | FIX+MOVE | At 57 it needs DQ.2–4. "after emergency stop" needs #1405.<br>"no host credential on runner" is false until #1362 (a). | Move after #1370. Drop the emergency-stop row or run after #1405. | Runs only in the `ci/security` lane (#1396). |
| #1368 DQ.2 | FIX | No protocol signal marks an agent stage at 58: `stage_class` arrives in #1373 (63) and "job kind agent_stage" in #1305, under different names.<br>The jobs it hardens do not exist until #1305 (85).<br>"firmware image of the build-farm mockup" is not real. | Depend on FS.20. Say that proof before #1305 is on synthetic jobs. Strike the mockup reference. | Docker and rootless Podman hosts. |
| #1369 DQ.3 | FIX | Provable only on synthetic jobs until #1305. | State that; hold "real run" evidence until after #1305. | Two architectures and two engines. |
| #1370 DQ.4 | FIX+MOVE | At 60 it needs #1371 (61).<br>`log_chunk.stream` egress breaks across runner versions.<br>Egress rows have no REST/DB store (the ticket lists Runner and Docs only). | Move after #1371. FS.26 adds the store. Add #1375 DQ.9 after it. | Independent review by a second engineer. |
| #1371 DQ.5 | FIX+SPLIT | Assumes org policy governs pools: `schemas/org-policy/v1.json` has only `auto_merge`, `human_review`, `protected_paths`, `spend_guard`, `dry_run_new_repos`.<br>`network` on a DSL stage has no consumer (`WORKFLOW_DSL.md:243-247`).<br>The code grammar ripple (`workflows/code.grammar.ts`, `code.parser.stages.ts`) is omitted.<br>`job.offer.network` reaches old runners before #1372's capability. Size is L. | Move before #1370. Gate `job.offer.network` on #1372's capability. Say where pool ceilings live. Add the grammar ripple. Split. | Where pool ceilings live; preset host lists. |
| #1372 DQ.6 | FIX | Size S is not believable.<br>`capabilities.sandbox` and decline `sandbox_unavailable` break across runner versions; the runner upgrade is manual (`build-farm.mdx:240-260`). | Resize. Add the cross-version behaviour. | Runner release. |
| #1373 DQ.7 | FIX | "min agent version uses protocol's version floor" is wrong: the floor is fleet-wide and refuses hello (`farm/gateway/hello.ts:14-27`, `OURO_FARM_MIN_AGENT_VERSION`).<br>Assumes org policy governs pools (see #1371).<br>Build jobs keep `default` (RT2, `docs/ROADMAP_AGENT_RUNTIME_SECURITY.md:294`), so after the phase the build and test jobs still have full egress. May strand the hosted pool. | Take the stage-class column and offer field out into FS.20. Fix the version rule. Record the agent-or-build decision (FS.22). Add an owner step after it: publish a runner release, upgrade the control plane, then the pools, add the broker location to the hosted gateway. | Owner validation of the RT2 opt-out; agent-or-build classification. |
| #1374 DQ.8 | BLOCKED | Cites mockups 08, 04 and 10, which do not draw its surfaces.<br>Carries the `design` label with no design ticket.<br>Egress rows have no REST/DB store. | Run after FS.25 and FS.26. | 4 screenshots; owner accepts the mockups. |
| #1377 DQ.10 | FIX | Runs only in the `ci/security` lane.<br>`runner.yml` has only Ubuntu Docker; `make test-docker` sits behind the `dockertest` tag; no lane for rootless Podman, runsc or arm64. | Keep last in DQ. Hold "real run" evidence until after #1305 (FS.24). Add the CI lanes. | CI runners with those engines and architectures. |
| #1375 DQ.9 | MOVE | Not in the order; #1389 §15 and DQ.V #1999 refer to it. | Add after #1370. | — |
| #1391 DS.3 | FIX | Signs commits made by "sandbox git via DP.4 helper socket", but commits are made in the engine (`publisher.py`): as written it signs nothing.<br>If `main` requires signed commits, #375's auto-merge is blocked. | Stays after #1305 with DS.2–7. Rewrite for engine- or REST-side signing. | Owner now: does `main` require signed commits? |

### Spend

| Ticket | Verdict | What is wrong, with evidence | Amendment owed | Needs a person |
|---|---|---|---|---|
| #92 J.4 | FIX | Already shipped: price table, gateway and facade pricing, $0 against — (`pricing/price.ts:36-43`).<br>Not shipped: ingest pricing (`ingest/ingest.service.ts:736-744` writes cost null), the dashboard "cost unavailable" line (`ouroboros-ui/app/dashboard/view.ts:585-602`), reprice backfill.<br>"Effective dating" contradicts V012:363.<br>Labelled v2 with no milestone. | Rewrite to ingest pricing, "cost unavailable" and an optional backfill. Relabel. | Accept the re-scope; relabel. |
| #826 J.6 | FIX | Labelled v2 with no milestone.<br>"agrees with #210 report" cannot be proved (#210 is open). | Relabel. Replace the criterion; name `ouroboros-ui/app/models/spend-card.tsx`. | Screenshots. |
| #1478 EA.6 | BLOCKED | "renders in both themes" is impossible: mockups are dark only (`docs/mockups/README.md:109-115`).<br>"accepted by owner before EA.7/EB.7" is a person step with no owner step in the order.<br>Must draw the stopped state before it is decided. | Run after FS.19. Waive both themes. Add the owner step "accept mockup 24" before the first UI ticket. | Accept the mockup; waive both themes. |
| #1473 EA.1 | FIX | The migration collides: adds `origin` CHECK `run\|planning\|…` but `token_usage.origin` exists (V141:199-212); adds `stage_key` where `stage` exists (V139:38); duplicates `subject_kind`.<br>No in-order ticket makes the three writers fill the new columns.<br>Not needed for the MVP scopes. | Rewrite (`source_kind`; reuse `stage`) and name the writer changes, or defer with EF. | — |
| #1474 EA.2 | FIX | A composite FK on a polymorphic `scope_ref` is impossible; use the trigger idiom (V008:73-90).<br>No groups table exists.<br>`runs.budget_cents` is a `runs` column ripple.<br>References the unpriced rule #1488, which is not in the order. | Replace the FK with the trigger. Drop groups. List the ripple. | — |
| #1475 EA.3 | FIX | Minor. The overshoot flag has no column. | Add the column. | Concurrency test on a live Postgres. |
| #1476 EA.4 | OK | The notes found nothing owed. | — | — |
| #1477 EA.5 | FIX | Minor. The `budgets:write` scope is defined by #1512, outside the order.<br>`SERVICE_SCOPES` has only `api.read` and `farm.submit` (`auth/service.scopes.ts:30`), in dot style. | Define the scope here, in dot style. | — |
| #1479 EA.7 | FIX+MOVE | Writes a section of `administration/spend-governance.mdx`, "created by EF.7 #1516", which is outside the order; the page is absent.<br>References #1488. | Move to just before #1487, after the seeds (#1520). Assign page creation. | Screenshots. |
| #1480 EB.1 | FIX | The gate fails open on unpriced usage: the rule is EB.8 #1488, not in the order (any model with no price row; all ingested spend).<br>p95 < 5 ms needs a stack; there is no metrics facility in rest.<br>Writes to the absent docs page. Size is L. | Add #1488 after it. State how p95 is measured. | A stack for p95; DB-unreachable test on a live Postgres. |
| #1518 EB.2 | BLOCKED+SPLIT | Written for a gone world ("executor does not exist yet").<br>The simulator is dev-only and reports only through ingest; "calls reserve" needs an internal route nobody defines.<br>Ingested spend is unpriced, so `settleDirect` settles nothing.<br>The admission half needs a new reason in `admission.ts:32-58`, a 409 in `ingest/queue-claim.service.ts` and OpenAPI.<br>The resume criterion needs state from #1484. Size is L. | Rewrite as admission reason, ingest settle and dev harness; split. Move after #1484, or rely on FS.19 for the state. | — |
| #1483 EB.3 | FIX | Central claim false: "facade sits over the chain executor, one hook covers both". The facade has its own hop walk (facade:120-260) and never calls `execute()` (`invoke.executor.ts:262`).<br>The `max_tokens` clamp conflicts with the facade relay rules (:25-28).<br>"402" does not fit (Anthropic-shaped 400).<br>"does not implement the executor" is stale.<br>New code `budget_exhausted` ripples to `internal/invoke.contract.ts:188` and `control_plane/contract.py:493-510`. Size is L. | Add a second hook for the facade. Replace 402. List the contract ripple. | A stack for p95. |
| #1484 EB.4 | BLOCKED | No ticket owns the state it needs: `stopped`, `stop_reason`/`stop_detail`, `run.stopped`. Run statuses have no `stopped` (`schema.ts:819`; V050:61); no webhook (`webhook.registry.ts:43-47`).<br>Today a breach aborts the run to `canceled` (`harness.budget.ts:1-28`), unreconciled.<br>A hold would be aborted at `OURO_LIVE_RUN_WALL_CLOCK_MINUTES=120` (`controls.repository.ts` ~300-318), so resume fails.<br>`budget_exhausted` is already a stage return reason (V045:309,385). Size is L. | Run after FS.19; build on its state. Say what happens to today's abort. | Decision: status or hold; does the per-run cap still cancel; exempt from wall-clock? |
| #1487 EB.7 | FIX | Draws a state no ticket's migration creates. | Run after FS.19 and #1520. | Screenshots. |
| #1489 EB.9 | FIX | Minor. Concurrency and DB-unreachable cases are integration tests on a live Postgres, which `/implement` does not run. | Name the CI run as proof. Add #1516, EA.V #1979 and EB.V #1980 after it. | Integration run. |
| #1488 EB.8 | FIX+MOVE | Not in the order, though #1480, #1474 and #1479 reference it.<br>Says usage mode is "priced and counted", but `ratesOf` returns null for usage (`invoke.service.ts:392-413`). | Add after #1480. Fix the usage-mode contradiction. | — |
| #1520 EA.10 | FIX+MOVE | Not in the order; EA.V pairs with it. | Add after #1484, before #1479 and #1487. Strip the ED.1 alert firings. | — |
| #1516 EF.7 | FIX+MOVE | Not in the order, yet #1479, #1480, #1518 and #1483 write sections of the page it creates. | Add after #1489, trimmed; or assign page creation to the first ticket that writes it. | — |
| #237 AF.4 | FIX | Open and v2, but its enforcement half shipped: the provider monthly cap skips the hop (`invoke.executor.ts:375-389`; facade:238). | Record what shipped; decide what remains. | Owner decision. |

### Loop features and autonomy

| Ticket | Verdict | What is wrong, with evidence | Amendment owed | Needs a person |
|---|---|---|---|---|
| #371 AZ.1 | FIX | Duplicates the shipped code-review → fix-code chain: two finding stores, two fix loops, double spend.<br>The prerequisites exist (`gate.providers.ts:489-503`; `routing/resolution.ts:205`; `invoke.contract.ts:166-170`).<br>Task kind `verify` mismatch (`page.spend.ts:32`); the mockup's reviewer cursor/composer-2 is not invocable. | Rewrite so the `model_review` gate is fed by the code-review workflow's result on the head revision. Keep before #375 only if rewritten. | Decision: gate from code-review; a real provider key; screenshots. |
| #375 AZ.5 | BLOCKED | Four rules forbid an autonomous merge: admission refuses a live run unless dry-run (`admission/admission.ts:175`); the loop PR is always a draft (`ingest/run-pull-request.service.ts:32-36,88,365,377`); arming and merging are refused under dry-run (`merge.executor.ts:41-46,603-610`); nothing marks a draft ready.<br>It would merge past review findings: no gate reads them (`gate.types.ts`); `model_review` is `not_required` with no `add_vote` rule (`gate.providers.ts:492-502`).<br>Unlisted migration: `pr_merge_plans.armed_by` references "user" (V058:203); the trigger rejects null (V058:366).<br>Stale: "openPr terminal", "docs-loop". M is too small. | Run after FS.18 and the rewritten #371. Add the `armed_by` migration. Strike the stale terms. Resize. | A real GitHub repository, token and live stack; branch protection must let the token merge its own PR (suspected blocker); screenshots. |
| #2146 | MOVE | The same dry-run conflict seen from review posting; it blocks the engine's `post_review`. | Decide before #2119; FS.18 carries the same decision. | Owner decision. |
| #1309 DH.5 | FIX+SPLIT | Names a kind the registry cannot hold: SPI kinds are `native` and `harness` (`execution/spi.py:45`), one factory each (`registry.py:36-47`); REST drops unknown kinds (`engine.contract.ts:140-142`).<br>The interpreter takes `default_kind()` (`interpreter.py:589`), which prefers `native` (`registry.py:74-81`): registering this as `native` moves every model stage off the Claude harness.<br>The invoke SPI has no tool fields; tool calls go only through the Messages facade, Anthropic hops only (`harness.facade.service.ts:10`).<br>Skill bodies are written for Claude tool names (suspected). | Run after FS.21. Split: fenced-block-only executor, or a separate ticket adding tool use to the REST contract and three adapters. | An e2e leg; a real provider comparison. |
| #1305 DH.7 | BLOCKED+SPLIT | `job.offer` has no job kind (`docs/RUNNER_PROTOCOL.md:433-447`) and the schema is closed: capability gate, runner release (VERSION 0.10.1), hosted fleet upgrade.<br>Env "No secrets": the facade credential needs a ticket-redeem flow.<br>The run tree lives in the engine (`workspace.py:10`) and the engine pushes (`publisher.py:76-79`); the return path is unspecified.<br>No stage-executor image.<br>`agent_stage` against #1373's `stage_class: agent`. | Split protocol and dispatch from runner execution. Use FS.20's name and FS.21's placement field. Add an owner step after it: release the runner, upgrade the hosted fleet, deploy a sandbox-capable Linux container runner, publish the image. | Docker and a Linux container runner; release; fleet upgrade; image. |
| #1306 DH.6 | BLOCKED | No model path: the only facade is Anthropic `/v1/messages`; codex speaks the OpenAI wire, so either the key sits in the sandbox (against #1305) or a new facade is needed.<br>Cursor terms are "unverified" (`providers/invocation.terms.ts:130-144`; `docs/MODEL_PROVIDERS.md:431`).<br>AC "usage reported by vendor excluded from cost-cap guarantees" conflicts with the spend phase's hard stops.<br>Names kind `harness.cli`, which the registry cannot hold. | Run after FS.21. Record the model-path decision and the cost-cap decision before work starts. | Codex and Cursor terms from a primary source; keys; cost-cap decision. |
| #1323 DI.7 | FIX+MOVE | Each candidate needs its own pushed branch (`build.py:5-7`) against one branch per run (`publisher.py:79`) and #1363.<br>"attempt" already means retry (V051:250; `interpreter.py:595-597`; `job.offer.attempt`). Larger than L. | Move after the release (v2, Priority Low). Rename the concept. Re-parent so DI.V #1954 can run. | Owner: MVP or after. |
| #1324 DI.8 | FIX+MOVE | Deadlocks at the default ceiling of 1: the waiting parent holds the slot (suspected).<br>Child confirmation is unspecified. | Move after the release. Specify the slot rule and child confirmation. | Owner: MVP or after. |
| #1853 FJ.1 | BLOCKED+SPLIT (loop notes) / FIX+SPLIT (operations notes) | The two notes disagree on the verdict; both ask for a split.<br>Live runs are refused unless dry-run (`policy_not_dry_run`); 3 of 4 rungs are not dry-run and the ticket never lifts the rule. It sits at 92, after #375 (83).<br>The per-repository first-N-loops rule exists (`repository-dry-run.ts:50-55`; `org-policy.schema.ts:80`), unreconciled. Rungs "dry-run" and "draft PR" are the same today.<br>Demotion triggers do not exist (#1709/#1710 outside; gates do nothing after merge, `gate.engine.ts:179,187`).<br>The benchmark-rate source for promotion is undefined (suspected). | Split: (a) rung model and enforcement in admission, opener and merge, on FS.18, before #375; (b) promotion evidence and UI at 92; (c) demotion, optional, after #1709/#1710. Use the repository's own run history for promotion. | Thresholds; who lifts the dry-run rule; integration suite; screenshot. |

### Validation tickets

| Ticket | Verdict | What is wrong, with evidence | Amendment owed | Needs a person |
|---|---|---|---|---|
| #2056 FM.V | MOVE | Not in the order. | Add before position 18. It needs a rerun. | A stack. |
| #2057 FN.V | MOVE | Not in the order. | Add after #2041, before #2043. | — |
| #2058 FO.V | MOVE | Not in the order. | Add after #2049 and FS.16. | — |
| #2127 FR.V | OK | Last of FR; correct as placed. | — | — |
| #1989 DU.V | FIX+MOVE | Not in the order; blocked by #1420–#1423 and v2 #1432, so the epic cannot close. | Add after #1428. Drop the v2 blocker. | — |
| #1988 DV.V | FIX+MOVE | Not in the order; blocked by #1427 and v2 #1429, #1439. | Add after #1428. Drop the v2 blockers. | — |
| #2018 FK.V | FIX | Says `yarn test:integration --runInBand`, wrong since #2084.<br>Validates #1856, which moves after the release. | Fix the command. Validate #1857 alone, right after it. | CI evidence. |
| #2019 FJ.V | FIX | Says `yarn test:integration --runInBand`, wrong since #2084. | Fix the command. | CI and e2e evidence. |
| #2017 FL.V | FIX | Quotes the pre-amendment criterion (RC1 and RC2 docs, `rc2.mdx`). | Quote #1859's amended criterion. Run after #1612, #1615 and #2009. | CI and e2e evidence. |
| #1952 DL.V | FIX+MOVE | Not in the order. Lists #1327 ✅ though the bundle is absent. | Add after #1329. Mark #1327 as proved by FS.27. | — |
| #2009 EQ.V | FIX+MOVE | Not in the order. Pairs with v2 #1616–#1619, so it can never close.<br>Says `yarn test:integration --runInBand`. | Add after #1615, before #1859. Drop #1616–#1619. Fix the command. | CI evidence. |
| #1996 DM.V | FIX+MOVE | Not in the order; blocked by v2 #1341. | Add at the end of the safety phase, after #1376. Drop #1341. | — |
| #1995 DN.V | FIX+MOVE | Not in the order; blocked by v2 #1349, #1350. | Add after #1348. Drop #1349, #1350 and #1397. | — |
| #1993 DT.V | FIX+MOVE | Not in the order; blocked by v2 #1407. | Add after #1406. Drop #1407. | — |
| #1998 DP.V | FIX+MOVE | Not in the order; blocked by v2 #1366, #1380. | Add after #1305, amended to drop the v2 blockers. | — |
| #1999 DQ.V | FIX+MOVE | Not in the order; blocked by v2 #1378, #1379 and by #1375. | Add after #1305, amended; #1375 moves into the order. | — |
| #1979 EA.V | FIX+MOVE | Not in the order; pairs with v2 #1481, #1482 and with #1520. | Add after #1489, re-scoped. | — |
| #1980 EB.V | FIX+MOVE | Not in the order; pairs with v2 #1485, #1486 and with #1488. | Add after #1489, re-scoped. | — |
| #1957 DH.V | MOVE | Not in the order. | Add after #1306. | — |
| #1954 DI.V | FIX | Its other six tickets are closed; only #1323 and #1324 hold it open. | If #1323 and #1324 leave the release, re-parent them and run this now. | Owner decision. |
| #1901 AZ.V | BLOCKED | Cannot close: needs #372, #373, #374, which are outside the order. | Re-parent #371 and #375, or accept that the epic stays open. | Owner decision. |

## Public service review, 2026-12-08

The audit above read each ticket against the code. This review read the order as the plan for
a **public, multi-user hosted service** — `app.ouroboros.build` with sign-ups from people
outside the team — and asked what such a service needs that a working loop does not give it.
It checked the code on `main` at `829ca3d3`, the CI history, the repository's settings and
every open issue's milestone. What it found is filed as Epic FT
([#2190](https://github.com/NobuData/ouroboros/issues/2190)); existing tickets that already
described a gap were pulled onto the `RC2` milestone instead of being duplicated.

### What was checked and found

| Area | Finding (2026-12-08) | Evidence | Handled by |
|------|----------------------|----------|------------|
| Repository rules | `main` has no branch protection and no ruleset | `GET /branches/main/protection` → 404; no rules apply to `main` | FT.1 [#2191](https://github.com/NobuData/ouroboros/issues/2191), decision D22 |
| Repository security settings | Secret scanning, push protection and Dependabot security updates off; private vulnerability reporting on | `security_and_analysis` on the repository | Owner block after P2a; `.github/dependabot.yml` |
| Supply chain | No CodeQL, image scan, or Go/Python audit in any of the ten workflows; #38's gate covers JavaScript only | `.github/workflows/*.yml` | FT.2 [#2192](https://github.com/NobuData/ouroboros/issues/2192), #38 |
| Public perimeter | `ouroboros-ui` sends no CSP, HSTS or frame protection; HOSTING.md's "sends its own security headers" is about the docs image | `ouroboros-ui/next.config.ts`, `proxy.ts`; HOSTING.md § 7 | FT.3 [#2193](https://github.com/NobuData/ouroboros/issues/2193) |
| Abuse | No throttling outside BetterAuth's default in-memory limiter on `/api/auth`; #725 and #38 had no milestone | `ouroboros-rest/src/auth/auth.options.ts` | #725, #38 |
| Capacity | The live-run ceiling is per workspace; nothing counts across workspaces; the engine runs each run as a daemon thread in one process | `ingest/queue-claim.service.ts`; `execution/worker.py` | FT.4 [#2194](https://github.com/NobuData/ouroboros/issues/2194), decision D21, #1624 |
| Email | `OURO_SMTP_URL` unset on the hosted server, so the held-account notice to administrators goes nowhere; invitations are rows that nobody is told about (#724 is v2) | Reference-deployment log; `auth/account.approval.ts`; `app/members/invite-dialog.tsx` | FT.5 [#2195](https://github.com/NobuData/ouroboros/issues/2195), #724 |
| People's data | Workspace deletion exists (#489); deleting or exporting one person does not | `ouroboros-rest/src/modules` | FT.6 [#2196](https://github.com/NobuData/ouroboros/issues/2196) |
| Data handling | No subprocessor list, no retention defaults on the hosted server, no acceptable-use rules | `docs/`, `ouroboros-web` | FT.9 [#2199](https://github.com/NobuData/ouroboros/issues/2199), decision D23 |
| Operations | No metrics library or `/metrics` in REST or the engine, no alerting, no uptime check, no status page; #1626, #1624, #1429 were `v2`; #1340 and #1438 were outside the order with an advisory already open | Code search; milestones | #1626, #1429, #1340, #1438 (subsets in their comments) |
| First run | The docs never mention `app.ouroboros.build`; a hosted user needs a model key, a token and their own runner, and is not told before signing in | `ouroboros-docs/docs` | FT.7 [#2197](https://github.com/NobuData/ouroboros/issues/2197), decision D20 |
| Support | No support address, feedback route, or known-limitations page; no public changelog (#1439 was `v2`) | `ouroboros-web`, `ouroboros-ui` | FT.8 [#2198](https://github.com/NobuData/ouroboros/issues/2198), #1439 |

### Corrections to the order made by this review

- #2156 (FS.5) is closed; its row now says so. The header's done count was stale (it said 15; 23 rows were done before this review).
- Private vulnerability reporting is on; the box under *Site and repository, now* is ticked and #1401's row no longer says it is off.
- `docs/RC1_OVERVIEW.md` linked `ROADMAP_OOE_RC1.md`, which moved to `docs/finished/`; the link is fixed and the overview says it predates the single-release decision.
- The documentation site's `releases/rc1` page presents RC1 as a release, which contradicts "one release and no separate RC1 cut". It is left as it is until FL.1 (#1859) writes the release's own page; the amendment is on #1859.

### Not changed

- **Schedule.** About 17 issues a week were closed between 2026-11-16 and 2026-12-08, with 170 rows open, 27 of them marked **Needs you**, and the 30-day evidence window (#1612) needing two release-to-release upgrades. At that rate the public release is not reachable before mid-February 2027; the order's targets beyond 2026-12-28 are not dated.
- **The GitHub project boards.** The pulled-in tickets moved milestone; their board placement is #2123's.
