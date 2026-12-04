# tests/e2e — the end-to-end smoke suite

## Purpose

The executable definition of *everything is green*, and the MVP's exit gate
([#56](https://github.com/NobuData/ouroboros/issues/56)).

Every module has its own suite, and each of them necessarily stubs the other side of every
boundary it touches: `ouroboros-rest`'s tests replace the engine with an object,
`ouroboros-ui`'s replace the API with a `fetch` stub, `ouroboros-engine`'s never see a
browser. Each is right to. What none of them can answer is whether the *images* built from
this checkout, brought up together, migrated, seeded and reached through a browser, add up
to the product — and that question is what this directory exists to ask.

It is deliberately a **smoke** suite. It does not re-test what a module already covers; it
walks one path through each boundary and asserts the things that are only true of a running
deployment. Five legs from the issue, and twenty-five amended in since:

| Leg | Spec | What only this can see |
|---|---|---|
| 1 | [`specs/shell.spec.ts`](specs/shell.spec.ts) | The title, the favicon actually copied into the image, and a palette that flips because the stylesheet shipped |
| 2 | [`specs/sign-in.spec.ts`](specs/sign-in.spec.ts) | A session authenticated by `ouroboros-rest` against rows Flyway seeded, rendered as a workspace |
| 3 | [`specs/tenants.spec.ts`](specs/tenants.spec.ts) | The workspace roundtrip against a real migrated database: the plugin's write (#704) read back through this service's listing (#714) |
| 4 | [`specs/engine.spec.ts`](specs/engine.spec.ts) | The gateway calling the engine over the compose network — and the boundary still being closed |
| 5 | [`specs/health.spec.ts`](specs/health.spec.ts) | Both probes, and the two dependencies readiness names |
| 6 | [`specs/dashboard.spec.ts`](specs/dashboard.spec.ts) | Mockup 02 drawn from the rows Flyway seeded — and the same page telling the truth in a workspace that has none |
| 7 | [`specs/shell-nav.spec.ts`](specs/shell-nav.spec.ts) | The shell's promises on a laid-out page: chrome that holds still under a deep pane scroll, containment nothing escapes, the sidebar's eleven honest entries, the rail and the drawer — in both themes, and the reader's own font-size stepper taken to 150% and back |
| 8 | [`specs/readability.spec.ts`](specs/readability.spec.ts) | Whether the product is still usable at the top of the font-size range: {100%, 125%, 150%} × both palettes × the dense pages, diffed; and the four things at 150% a screenshot review cannot see — pane-level scroll, clipped labels, chrome over chrome, AA contrast |
| 9 | [`specs/routing.spec.ts`](specs/routing.spec.ts) | Mockup 06 against four seeded tables and the resolution engine: a chain reordered, saved and re-read; a rule switched off changing what the simulator answers; a floor turning a degradable run into a designed failure; and a member served the page read-only |
| 10 | [`specs/providers.spec.ts`](specs/providers.spec.ts) | Mockup 07's credential lifecycle across four layers: a key the provider refuses connecting **no** card; a rotation that failed leaving the old key *still working*, proved by testing it; a reveal shown, recorded and masked again; a pull whose progress survives a reload; and a provider that really goes away |
| 11 | [`specs/issues.spec.ts`](specs/issues.spec.ts) | Mockup 03 against the intake seed: a selection refused by name and then queued, with the *dashboard page* moving by exactly one row's worth; a press of **Re-estimate** that really goes through the engine and comes back as a new version the panel draws without a reload; the filter bar's address reloaded into the identical view; and the personal workspace's guidance |
| 12 | [`specs/studio.spec.ts`](specs/studio.spec.ts) | Mockup 04's canvas as a browser draws it: the five node treatments printing the chips the seeded document's configs become, the octagonal flow nodes and the mini pill, the ouroboros edge dashed and glowing in each palette's own accent-deep, and the `.sel` ring — with the canvas diffed in both palettes; S.6's dry run of `#485`, painting the mockup's active path in the accent in both palettes and clearing on the first edit; and S.8's authoring loop — the rail and *Implement*'s inspector at parity, a chip that moves only on **Apply** and survives a reload, a sabotaged draft refused at **Publish** by *its* finding on *Code the change*, repaired in the inspector and published as the next version, a member served no **Publish** and the service's `403`, and the shell at 125% |
| 13 | [`specs/code-editor.spec.ts`](specs/code-editor.spec.ts) | Mockup 05's editor as a browser draws it: the seeded file in CodeMirror with every syntax colour, the current line and the accent caret on each palette's own token and none of CodeMirror's defaults; a member served the read-only variant; a long line scrolling the editor and not the pane; keystrokes that cost a fraction of a frame — with the editor diffed in both palettes; and V.8's cross-editor round-trip — the file at parity with U.1's golden listing, a token budget typed in code that *Implement*'s inspector shows and a stage nudged on the canvas that the file's layout block moves, in one test; an unknown alias typed in code refused at **Publish** by its finding, marked back on *Implement*'s lines, repaired and published as the next version in both editors; a member served no **Publish** and the service's `403`; the workbench diffed in both palettes; and the shell at 125% |
| 14 | [`specs/registry.spec.ts`](specs/registry.spec.ts) | Mockup 21's promises composed: an alias created, tuned and **rebound in the inspector, with the routing matrix on another page redrawing its resolution line**; a delete refused by the service's `409` to a page drawn before the route existed; an import landing a row; an orphan's **Fix in Providers →**; a switch-off that drops a hop in the next simulation; a raw model id refused at **Publish**; and a member served every control inert — with the page diffed in both palettes |
| 15 | [`specs/planning.spec.ts`](specs/planning.spec.ts) | Mockup 09's four cards and its gantt against the planning seed, in both palettes — and the longest chain in the product, in one traversal: an outline planned by the engine into sized drafts, one deselected, pushed to a **sandbox tracker** with one creation refused mid-batch, the issues *and their native dependencies and epic parent* read back **through the tracker's own API**, ordinary sync adopting each of them as exactly one canonical ticket, a **Resume push** that leaves the tracker holding the intended issues and not one more, and the small ones landing on the **dashboard's** queue card; plus a bar moved and an epic round-tripped, the *Blocked* meter shifting because the push wired real dependencies, and a member who may draft and may not push |
| 16 | [`specs/farm.spec.ts`](specs/farm.spec.ts) | Mockup 08 against the farm seed in both palettes — and **the first chain that leaves the stack's language and its network**: a fresh workspace walked from *no pools* to *no runners, enrol first* to a live row by **pasting the page's copied command, verbatim, into a bare machine**, where a real Go agent installs itself over TLS, enrols with a single-use token against a farm CA made a second earlier, and connects out over mTLS through a certificate-forwarding gateway; a token revoked in the browser **refused by the control plane in its own words**; a drain that round-trips on the agent's heartbeat; and the machine killed with `SIGKILL`, its row flipping to `offline` *because nothing is heartbeating* — plus a stale-data banner over a refused poll, a member served everything and offered nothing, and the shell at 125%; and ([#991](https://github.com/NobuData/ouroboros/issues/991)) **a real build**: a private repository on the suite's own git host, submitted to the enrolled machine, **checked out with a credential the runner redeemed from the control plane**, its log streaming the checkout and then the command's output in order, the pill swapping on the terminal state and *Builds today* moving by one |
| 17 | [`specs/runs.spec.ts`](specs/runs.spec.ts) | Mockup 10's run controls against **a run that really answers them**: the run simulator (#307), started on the host, opens a run through the ingestion contract, and the leg presses **Pause loop** until the chip reads *acknowledged* and the button becomes **Resume**, resumes it the same way, double-clicks Pause into exactly one queued control, takes the run over (the branch's commands, the JSONL export, the #316 limitation), shows a member none of it and has the service refuse their direct call, has a forged abort confirmation refused with `422`, and aborts the run for real — the page going `canceled` without a reload, the timeline drawing the stage it died on as failed, and the driver reporting `aborted`; and (#311) a stage timeline that moves on the poll, filters by stage in the address across a reload, and at phone width in both palettes scrolls in its own box while the pane does not; and (#312) the seeded transcript's nine entries screenshot in both palettes, and a steer typed into a live simulated run that comes back as the service's own `user` entry, *acknowledged*, with the box closed and saying why once the run has ended; and (#313) the seeded right column — three files, two commits, both meters, `forge-02 reserved`, four guardrail marks under a computed `clean` pill — screenshot in both palettes, and at phone width a pane that never scrolls sideways |
| 18 | [`specs/run-console.spec.ts`](specs/run-console.spec.ts) | **The Run Console MVP gate (#314)** — the whole stack moving together against a run that is genuinely moving: a finished seeded run (`#474`, merged) screenshot in both palettes with its outcome pill, frozen elapsed, pull-request link and closed steering; the driver's `482-gate-return` watched as its stepper advances, its transcript appends, a steer typed mid-attempt comes back *acknowledged*, guardrail verdicts render and a pause and resume both reach *acknowledged*; a second run aborted through the typed confirmation into the terminal state, and its JSONL export carrying the simulated watermark on every line; and the shell's promises on the console — fixed chrome under a pane scroll, the origin's sidebar entry lit, the 125% step |
| 19 | [`specs/test-results.spec.ts`](specs/test-results.spec.ts) | **The test-results page's states (#342)** against the AS.5 seed: mockup 11's Build 3 screenshot in both palettes with its figures labelled *partial* and the ingest-lag banner naming when a report last arrived; a finished build with neither; a run without results leading to its console; a run that does not exist as the page's own not-found; an `?attempt=` naming a build the run never made; a report that parsed in part naming what failed and what is missing; a member served the re-runs and the classify form and offered no waive; **Mark & Route (#340)** — a rule's pick labelled `heuristic` and never a percentage, a decision answered with its routed receipt whose link leads into the run console and which is still on the card after a reload, both toggles stored when pressed, and a waiver asked its reason first in a dialog that keeps focus and closes on Escape; and the shell at 125%. The live chain — upload → parse → classify → correction → re-run → green — is written and **parked** on [#265](https://github.com/NobuData/ouroboros/issues/265) and [#991](https://github.com/NobuData/ouroboros/issues/991) |
| 20 | [`specs/pr-verification.spec.ts`](specs/pr-verification.spec.ts) | **The PR verification page's states (#370)** against the AW.5 seed: mockup 12's `#514` screenshot in both palettes, saying that no sync has ever asked the host about it; a merged PR opening with its receipt and offering nothing to arm; a closed one; a disarmed plan naming **which** re-check refused; a blocked PR leading with *Return to loop*; a member offered no arm, no waive and no approve; the shell at 125% — and **the TOCTOU assertion, for real**: the seeded PR armed, a gate turned red before the last one is green, and **no merge**, with the executor's reason on the page. The live chain — sandbox PR → sync → gates → waive → arm → merged — is written and **parked** on a PR sync trigger, run linking ([#375](https://github.com/NobuData/ouroboros/issues/375)) and a sandbox host that serves pull requests |
| 21 | [`specs/knowledge.spec.ts`](specs/knowledge.spec.ts) | **The knowledge page's states, and the Knowledge MVP gate (#422)**: what a new org sees — `acme-onboarding`, with no knowledge at all — five cards that teach rather than apologise, in both palettes, and a `repo-map` *pending its first generation* drawn apart from one a generation the host really refused left *failed*; mockup 14's seeded page in both palettes; a member's page, and each write they may not make refused when it is made past the page; the shell at 125% — and **the chain that makes it a knowledge *layer***: import the fixture `CLAUDE.md` and `.cursorrules` from the sandbox host, preview, apply, find the drafts in the table and the candidates in the card, confirm one fact, see it in the manifest preview, and then read **the estimator's own request to the engine off the wire** and find that fact in it; switch a skill off and watch the preview drop it; learn a playbook from a finished run, run it on an issue, and find the queue holding that issue **under that playbook**, with the fact in the context it attaches |
| 22 | [`specs/insights.spec.ts`](specs/insights.spec.ts) | **The Insights MVP gate (#447)** against the #436 rollup seed: every visual of mockup 15 screenshot in both palettes; one press of the range segment moving every consumer to the same window, agreeing with the API; the DORA strip's `proxy` tags on change failure rate and MTTR, and each popover printing the registry's formula and caveat; a re-categorization made in the card that moves the bars at once (and is put back); **a digest subscription made in the sheet, the scheduler's real tick sending at the slot, and the mail in mailpit carrying the page's own headline and merge rate under the preview's subject**; the routing suggestion and the cost alerts claim absent from the payload and the page; a cold workspace saying *not enough data* with no curve drawn; rollups held back raising the lag banner with the real last-filled time; and the shell at 125% |
| 23 | [`specs/analyzer.spec.ts`](specs/analyzer.spec.ts) | **The Build Analyzer's suggestion cards (#518)** against the #509 seed: mockup 18's two cards as the seed composes them — titles, evidence lines, impact pills, confidences, `4 open` and the spike row offering **Draft spike ticket**; **an Apply whose effect is its preview** — the pool move's dialog names the runner, pool, UTC window and days, and after the confirm *the farm's own route* holds exactly that window; **a workflow draft that is real** — *Draft as vN →* previews the stage delta, says publishing remains human, opens the studio, and the draft the workflow route answers cites the suggestion in its change note; **a dismissal that outlives a real re-analysis**, on the page and in the database; and a member reading the same preview with the confirm inert while the service refuses their direct apply. Since #519, **the drafted-tickets card as the seed composes it** too: mockup 18's four rows with their keys, titles, estimator chips and evidence lines, `est. total ~1.5 days of loop time`, an evidence line opening references that land on a loop's test results, a tick that moves the push button's count at once and the total when the service answers (and is put back), and a member who may tick and may not push. Since #520, **the predicted-vs-measured and how-it-works cards**: mockup 18's pair with the miss drawn as plainly as the delivery (the same face and weight, three distinct hues in both palettes), *retrains* opening the service's formula and the calibration cells the two closes moved, and the three steps with the tenant-locality link; then, through the writers, **the apply's own measurement as a third row** (`day 0 of 14`, naming its metric) that the applied row's link lands on, and **an ingest line that stops claiming rig telemetry** once a real analysis has read a corpus without it. Since #521 — **the Build Analyzer's MVP gate** — the page as a whole and the states mockup 18 does not draw: the seven regions photographed in both themes on the mockup's own calendar; provenance that claims no model and no `$`; the three chips on the shifts the seed plants; fixed chrome, **Build Farm** lit and the 125% step; a member's page; **insufficient corpus for real** on the two seeded repositories that are that thin (the count and the floor from the service, and no chart or suggestion drawn); and — by answering the page's poll with the service's answer, changed — **never run**, **running**, **failed** and **stopped at its budget**, each over the results that were already there. Its writers then prove the chain: **a real analysis reproduces the seeded findings** (the chart redrawn from the new run carries the same three chips), and the dismissal now spans **two real runs**, asserting that the one suggestion a live run re-finds keeps its identity. Cold-only: a resolution is final |
| 24 | [`specs/tickets.spec.ts`](specs/tickets.spec.ts) | **The Build Analyzer's drafted tickets, pushed (#519)** — the chain behind mockup 18's **Push 4 tickets to backlog →**, in one traversal: **Edit drafts** opens the planning editor on the analyzer's batch, whose **Regenerate** is inert, and a title edited there is the title the card shows on return; `BA-3` unticked and the batch pushed to the **sandbox tracker** with one creation refused mid-batch — the failed row says why and offers **Retry**, the others link to their tracker issues; after the retry the tracker holds **exactly the three ticked drafts, each once**, read back through its own API with the evidence line, the references and the suggestion in each body; a further push is refused rather than filed again; the toast links to Issues, where the backlog's own sync shows them; and the card is left a summary, not an empty box. Named to sort last: it files canonical tickets the planning, intake and dashboard legs' parity counts. Cold-only: a pushed batch is closed |
| 25 | [`specs/inbox.spec.ts`](specs/inbox.spec.ts) | **The Needs-You inbox's MVP gate (#470)** against the #460 seed: mockup 16 photographed whole in both palettes; the **This week** card reading `11 decisions` and *median answer time 41s · loops never waited longer than 6m* as `GET /api/v1/inbox/stats` does — and reading four more after the chain; **all three answers asserted on their effect** — *Approve & merge* merging PR `#504` **on the sandbox host**, at the sha the receipt names; *Allow once* resuming a simulated loop past its protected-path stop until its `implement` stage succeeds and the driver reports `completed`; *Waive & annotate* leaving the claim, the note and the waiver's author **in the host PR's conversation**; **the daily digest, sent by the scheduler's real tick, read out of mailpit** — its *Deny* link answering loop `#1844` with one signed-out `POST` (and refusing a second), its merge-class *Approve & merge* link showing *Sign in to confirm*, answering a signed-out `POST` `401` and merging nothing; a one-minute snooze that dims the card and leaves the badge's count, and **expires back into the queue with its age intact**, and *Wake now*; **two concurrent answers making exactly one resolution and one guardrail exception**, the stale card saying *Answered by …*; a member whose approver-only answers are inert on the page and `403` past it; a queue that cannot be refreshed naming its last refresh to the second, and *Retry*; inbox zero with every answer a resolved row in its resolver's class, the email answer tagged `email`, and the **Needs You** badge gone; and the shell at 125%. Cold-only: an answer is final |
| 26 | [`specs/settings.spec.ts`](specs/settings.spec.ts) | **The Settings MVP gate (#496)** against the #484 seed: mockup 17's hub photographed whole in both palettes, for an owner and for a member who is served the same page read-only and refused past it; and **each card asserted on the plane it governs** — the protected-paths rule published off while a simulated loop is *already held* at `boot/can_bringup.c`, so that a plain resume (no allow-once) makes the driver report the same change-set to a gate that now passes it, with zero exceptions granted, the publish in the audit log and the version tag one higher; *Can approve loops* unticked for an admin, whose approver-class answer the service then refuses `403` where it had asked for its note; the retention select saved, and the new tier in the service's read, in the rows a sweep computes its cutoff from, and in the audit trail; **a webhook endpoint made in the sheet, its secret read off the one-time dialog, and the test ping found at a fixture receiver signed with that secret**; the audit log filtered and exported, the downloaded CSV equal to the filtered view row for row and the export itself the newest `audit.exported`; **pause-all pressed mid-stage — that stage reported `succeeded` afterwards, the next refused `409 workspace_paused`, no new loop able to open, the banner on the dashboard for a member too, and one press of *Resume* there clearing it everywhere** before a fresh loop runs through; a delete rehearsal on a workspace of the leg's own — the exact name, a step-up demanded of an aged session and answered with the password, the recovery screen's countdown, every other surface `403 workspace_pending_delete`, a member told who can act, and **Restore**; and the shell at 125% |
| 27 | [`specs/wizard.spec.ts`](specs/wizard.spec.ts) | **The Get Started wizard's MVP gate (#395)** — the states mockup 13 cannot draw, and the chain that certifies the onboarding roadmap from a cold rail: standalone chrome (no shell header, sidebar or pane; nothing fixed to the viewport; no mockup topbar), the head, rail and action bar holding still while only the step content scrolls, the 125 % step, the seeded wizard in both palettes, and a fresh workspace's dashboard offer dismissed for good while `/get-started` stays reachable; then, in `acme-robotics` on a repository it has never onboarded (the sandbox tracker's `helios-bootloader`), **every step undone and done for real**: GitHub connected through the embedded add-source dialog (the service validates the token against the sandbox tracker), the repository switched on through the embedded enablement switch — recorded, enabled, scanned — **detection rows read off the fixture repository's own files**, the issue the leg filed sized through the engine and picked, *Quick fixes* selected and **found in the Studio**, *Run my first loop →* and its receipt, the **dashboard's** queue count moving by exactly one with the queue API holding the issue pinned `quick-fixes` v1 `explicit`, **dry-run really flipped on** by the launch (Settings → Policies and the policy API), the simulated driver's `first-loop` opening a **watermarked** run of that issue under the wizard's own workflow and walking it to *Open PR & auto-merge* — the rail reading *run started* — and the **regression leg**: the source paused in its own row, step 1 un-ticked with the service's reason and a fix path, resumed and done again. Named to sort last: it files a ticket and a queue row the planning, intake and dashboard legs' parity counts. Cold-only: a repository is onboarded once |
| 28 | [`specs/research.spec.ts`](specs/research.spec.ts) | **The Research MVP gate (#634)** against the #613 seed: mockup 22's seven regions photographed one by one in both palettes; **every superscript of the featured brief resolving to the source row the ledger holds under that marker**, and lighting it; the exported artifact read back — claims with their markers, the matrix, the proposal and all 44 sources; `ROADMAP.md` as projected and the tracker's issue rows agreeing item for item; the page **without the invocation gateway** — said once, both start controls inert with the reason, and an owner's *Apply* refused by the engine with nothing changed; a member's page read-only and the service refusing past it; fixed chrome, *Research* lit and the 125 % step; a tool **enabled through the schema-driven sheet** and its dot turning healthy; *Draft epic from gaps* opening a batch in Planning whose drafts name their gap and cite their sources **with nothing filed on the tracker**; and a **planted drift detected by a real nightly comparison**, rested at *needs repro* by the scheduler's pass and dismissed by an owner. Four chains — investigate → brief, cancel, apply → re-run → writeback, and bisected → forensics → fix draft — are parked on #235 and #991 |
| 29 | [`specs/copilot.spec.ts`](specs/copilot.spec.ts) | **The Workflow Copilot MVP gate (#569)** against the #558 seed: the safety strip's columns **equal to the columns `GET …/dry-runs/safety` asserts**, in its order and verbatim, each ⓘ opening the mechanism the payload names; the page **without the invocation gateway** — the prerequisite named, the workspace's provider status reported, the link to Providers, the conversation readable and the composer inert with the reason; the seeded dry run's pill, rows with their `how` labels, simulated diff and suggestions; a member's page read-only with promote and discard inert; fixed chrome, *Workflows* and *Copilot* lit, **the surface segment sticky in the pane** and the 125 % step; and the strip photographed in both palettes, closed and with a mechanism open. The chain — brief → draft → chips → dry run → apply → re-run → promote → tri-surface parity — is parked on #235 (the copilot's route is seeded since #1748, and a blank draft publishes since #1744) |
| 30 | [`specs/chatops.spec.ts`](specs/chatops.spec.ts), [`specs/slack.spec.ts`](specs/slack.spec.ts) | **The Chat Ops MVP gate (#545)** against the #534 seed and the suite's own Slack ([`fixtures/slack-stub`](fixtures/slack-stub/server.mjs)): mockup 19's page photographed whole in both palettes; a member with no linked Slack identity **told so once, in the mirror**, and a linked owner not; and the chain no module can walk alone — the app **installed** through Slack's consent screen and a channel **bound** in the picker; a simulated loop's question **published to Slack and shown in the mirror within a poll**; **Allow once pressed in Slack**, signed as Slack signs, **resuming the driver's run**, the card edited and the system line posted in both places; `/ouro status` and `/ouro queue` answering **the console and Slack alike**; a route moved on the card **changing where the next card lands**; an unanswered question **escalating** — inbox priority, the card's annotation, the on-call DM; a post Slack refuses raising **the publish-health banner**, gone once **Retry now** delivers it; a bot removed from a channel explained with the way back; and a revoked app turning the page to **history** until it is re-installed |
| 31 | [`specs/live-slice-fixtures.spec.ts`](specs/live-slice-fixtures.spec.ts) | **The live slice's sandbox** ([#1314](https://github.com/NobuData/ouroboros/issues/1314), DI.5), each fixture held to its contract from the host, with no browser: the git host **accepts a push to a run branch and refuses one to the default branch** in git's own words; the sandbox tracker **records a branch and a draft pull request** and answers the reads the draft publisher makes; and the provider fixture **replays the recorded exchange** and, for a harness other than the one it was recorded with, **says so** rather than answering wrongly. Stated budget: thirty seconds; the DI.6 leg (#1321) that runs the whole path on these stands on this one |
| 32 | [`specs-unseeded/origin-empty.spec.ts`](specs-unseeded/origin-empty.spec.ts) | A stack migrated **without** the development seed: a stranger signs up and every surface DJ.3 labels draws its empty state — no invented `0`, no name, number or run from the demo tenant, no **Demo data** label ([#1316](https://github.com/NobuData/ouroboros/issues/1316)). Its own command: `yarn unseeded` against `scripts/run.sh --unseeded`'s stack |
| 33 | [`specs-production/simulator-unreachable.spec.ts`](specs-production/simulator-unreachable.spec.ts) | A **production-mode** stack (`rest` on `NODE_ENV=production`, no run-simulator secret): with an owner's session minted in the database, the simulator's routes exist on no origin, its secret opens nothing on the ingestion contract, and opening every page that starts or queues work leaves no simulated run ([#1317](https://github.com/NobuData/ouroboros/issues/1317)). Its own command: `yarn production` against `scripts/run.sh --production`'s stack |
| 34 | [`specs/live-loop.spec.ts`](specs/live-loop.spec.ts) | **The live loop — the MVP gate** ([#1321](https://github.com/NobuData/ouroboros/issues/1321), DI.6), from cold compose on DI.5's fixtures with nothing faked above the provider's socket: a **subscription-shaped credential refused**; with the deployment switch **off**, and then with the repository **not under dry-run**, a confirmed item **admitted to nothing**; then the same item **claimed by the engine**, a run opened **live** with no simulated banner, `plan` and `implement` served by **their own recorded sessions** through the facade — `implement` in **three attempts** ([#1817](https://github.com/NobuData/ouroboros/issues/1817)): a **planted write outside the tree refused** and halting the first, a wrong fix whose **build fails once** so the gate **returns the run with the failing output in the retry's prompt**, and a fix whose build **passes** — with nothing of the planted write left on the engine's disk; the tree cloned and the branch **pushed over TLS** to the git host, `sh tests/check.sh` run on the **enrolled runner** against that commit, and a **draft pull request** opened with the run's id — the dashboard, console, farm and PR pages agreeing and the usage **reconciling to a cost**; last, the simulator's secret **cannot open a run that renders as live**. Warm or cold: it asserts only on runs it caused. Stated budget: six minutes (about 75 s here). The real-provider run is `scripts/live-slice-acceptance.sh` ([docs/acceptance](../../docs/acceptance/README.md)) |

Leg 7 is [#647](https://github.com/NobuData/ouroboros/issues/647)'s, the shell roadmap's
route-migration gate. Its containment assertions come with their own falsifier:
[`scripts/verify-containment.sh`](scripts/verify-containment.sh) plants a viewport-fixed
element and a pane-level horizontal overflow (`support/shell.ts` grows both) and requires
the leg to go red naming each — the same philosophy as the failure-modes script, applied
to CSS instead of services.

Leg 8 is [#650](https://github.com/NobuData/ouroboros/issues/650)'s, CQ.3 — the readability
bar of `docs/DESIGN_SYSTEM_APP_SHELL.md` § 4, which is a *bar* rather than a promise: *at
150% no clipped labels, no overlapping chrome, tables degrade to horizontal scroll in their
wrappers; screenshot matrix (scale × theme × key pages) in CI*. It is the one leg that does
not run under [`playwright.config.ts`](playwright.config.ts) — see § *The three budgets* — and
it comes with its own falsifier,
[`scripts/verify-readability.sh`](scripts/verify-readability.sh), which plants four offences
and requires the audit to go red naming each. Its own note and
[`support/readability.ts`](support/readability.ts) argue the roster: the issue names five
dense pages, one is built, and the four that are not are asserted **absent** so that the day
one lands this leg says so.

Leg 6 is [#88](https://github.com/NobuData/ouroboros/issues/88), the dashboard roadmap's MVP
gate, and it is the first leg amended in by a mockup roadmap. Its subject is the distance
between a row and a figure: `3` loops live is a `count` over `runs`, `9h 40m` is a `sum` over
`queue_items` that skips the one item nobody has estimated, and `4.2M` is a day of token
spend. *PRs merged · 7d* and the pulse card are the exception: since #437 they are windowed
metrics of whole UTC days over a seed timed relative to `now()`, so their figures move with
the hour the stack came up, and the leg holds them to the payload the page was drawn from
(#2025). Every card is thoroughly unit-tested in `ouroboros-ui` against a payload; nothing
but this leg asks whether the payload is the database. It also
carries the shell assertions that are only true of a laid-out page — four regions of which
exactly one scrolls, the sidebar entry that knows where the reader is, and the whole page at
the 125% font scale — and screenshot-diffs both palettes.

Leg 9 is [#206](https://github.com/NobuData/ouroboros/issues/206), the routing roadmap's MVP
gate, and it is the leg with the sharpest single assertion in the directory: **switching an
escalation rule off must change what the simulator answers.** If it does not, the switches on
mockup 06 are decoration and escalation is not a feature — and nothing else in the repository
can see that, because the rules are a table in one service, the switch is a control in
another, and the only place the two meet is a running stack. Around it: seeded parity for the
five surfaces the page draws, where three of the figures are *computed* (`$0.87` is an average
over fifteen ledger rows, `41.0s` a median, `31%` a ratio — decision **M7**, which forbids
storing any of them); a chain reordered, committed with **Save routes** and re-read, with the
matrix's resolution lines redrawn from what the server now holds; a floor switched on over a
route whose primary is genuinely unreachable, so the run **stops and says so** as a designed
outcome rather than an error; and the same page served to `jorge@acme-robotics.dev`, a
`member` — a session, not a fixture. It also walks AA.6's guidance path in the personal
workspace, which carries no connection, no alias, no task kind and no usage row, so the page's
zero states are a *workspace* rather than a mocked payload. It carries the same shell
assertions leg 6 does and screenshot-diffs both palettes.

Leg 10 is [#233](https://github.com/NobuData/ouroboros/issues/233), the providers roadmap's
MVP gate, and its sharpest assertion is a **negative** one: **a rotation the provider refused
must leave the old key working.** A rotation is verify-then-retire across four layers — the
browser sends a candidate, the service asks the provider, the vault swaps a ciphertext only if
the provider agreed, and the card has to say which of those happened. Neither side of that
boundary can see the whole of it: `ouroboros-ui` proves the dialog renders a failure,
`ouroboros-rest` proves the vault was not written, and *neither* can prove that what is still
in the vault is a key the provider will accept. This leg rotates to a key the stub refuses and
then presses **Test connection**, which passes only if the stored ciphertext still opens to a
working key.

Around it: seeded parity for five cards and the security strip; the add flow through the
catalog to the adapter's own form, with the negative case that matters (a refused key must
leave **no** card, on the page and after a reload); a reveal shown in place with its countdown
and its audited notice, masked again by the timer and by a navigation; an Ollama pull whose
bar is still moving after a **mid-pull page reload**, which is what makes the progress the
service's record rather than this browser's animation; a cap saved and a warn meter that moves
with it; the audit sheet listing four operations performed in one test; and the same page
served to `jorge@acme-robotics.dev`, a `member`. It carries the same shell assertions leg 6
does and screenshot-diffs both palettes.

It is also the first leg with a **provider** in the stack.
`docker-compose.e2e.yml` grew a fourth service for it —
[`fixtures/provider-stub`](fixtures/provider-stub/server.mjs), a small Node server speaking the
OpenAI-compatible listing route and Ollama's version, tags and NDJSON pull — because a card
only exists if an adapter reached something and it answered. The seeded five keep their
unreachable fixture addresses and are never written to; the leg connects **its own** cards to
the stub and removes them again. It is the one thing in this suite a spec stops and starts
(`support/compose.ts`), which is how *a provider went away* becomes a state transition rather
than a fixture.

It needs one thing from the stack, and the compose override (§ *Signing in*) supplies it:
**the provider health sweep is slowed to a day**. Z.3's sweep really does probe each seeded
connection every sixty seconds and write what it finds back onto the row — and the seeded
connections point at addresses that exist only in the fixture, so about a minute into any
stack the health strip stops being the seed's and becomes a report of five failed probes.
Without that line this leg's parity, its screenshots and even *which model the simulator
resolves to* depend on how long the stack has been up; `docker-compose.e2e.yml` argues it in
full.

Leg 12 is [#149](https://github.com/NobuData/ouroboros/issues/149)'s — S.3, the workflow
studio's node and edge components — and the studio's first leg, which S.8
([#154](https://github.com/NobuData/ouroboros/issues/154)) extends. Its subject is the one
thing `ouroboros-ui`'s suites cannot see about mockup 04's visual language: a pixel. Every
decision behind the canvas is unit-tested — which treatment a stage takes, what chips its
config becomes, what tone a label's condition gives it — but jsdom applies no stylesheet, so
this leg asks a browser for what only a browser computes: the flow nodes' octagonal clip-path,
the mini pill's 176 × 44, the ouroboros edge's dash, glow and `--accent-deep` in each palette,
and the selection's flat ring. It screenshot-diffs the canvas region with *Implement*
selected in both palettes.

S.8 ([#154](https://github.com/NobuData/ouroboros/issues/154)), the workflow studio roadmap's MVP
gate, extends the leg with the authoring loop, which spans the browser, `ouroboros-rest`, the engine
and the database. Its sharpest assertion is the publish gate's: **a draft sabotaged with an alias the
registry does not hold must be refused with that finding, anchored to *Code the change*** — not
merely refused — and the finding must take the reader to the stage, where the inspector repairs it
and the next publish takes, moving the version by exactly one. Around it: the rail's five entries and
*Implement*'s inspector at parity (the model pill is an inherited route's answer); a skill typed in
that moves no chip until **Apply**, moves it after, and survives a reload; the seeded member served
the read-only note, no **Publish**, inert controls carrying their reasons, and the service's own
`403`; and the shell's fixed chrome, lit entries and 125% font scale. It writes `standard-fix`'s
draft and restores it in teardown. **The publish is append-only**, unlike every other write here, and
needs no undoing: the version it freezes is the seeded document, and the leg reads the version number
off the head rather than writing it down — so, unlike leg 11, a second run against the same volume
is green. `verify-failure-modes.sh` registers an `engine` pair for it beside the `db` one.

Leg 13 is [#170](https://github.com/NobuData/ouroboros/issues/170)'s — V.2, the code view's
CodeMirror editor — and the code view's first leg, which V.8
([#176](https://github.com/NobuData/ouroboros/issues/176)) extends. `ouroboros-ui`'s suites prove
which of CodeMirror's parts each variant mounts and that the sheet re-colours every rule of the
library's base theme on a token; this leg asks the browser whether it does. In each palette it
reads the five syntax colours, the gutter, the current line with its accent-deep inset and the
accent caret against `support/code.ts`, and requires that neither CodeMirror's default gutter nor its
default caret is what the browser computed. It opens the file as the seeded member and finds the
read-only variant with nothing to type into; types a 500-character line and finds the editor
scrolling sideways and the pane not; types two hundred keystrokes and finds no key handler that
took a frame; and screenshot-diffs the editor, caret on line 3, in both palettes. Those cases write
nothing.

V.8 ([#176](https://github.com/NobuData/ouroboros/issues/176)), the workflow-as-code roadmap's MVP
gate, extends the leg with the page's central claim — *every graph compiles to this typed DSL and
back, losslessly* — which spans the browser, `ouroboros-rest`, the engine and the database. Its
sharpest assertion is the round-trip's, **in both directions in one test**: `tokenBudget: 400_000`
retyped as `500_000` in the file must be the `500k` the canvas's inspector shows after the **Visual**
tab, and *Implement* nudged on that canvas must be the position the file's layout block prints after
the **Code** tab — with the budget still there, so neither editor's write undid the other's. Around it:
the file at parity with U.1's golden fixture, line for line and whitespace for whitespace, under
mockup 05's subline and over a synced status bar; a publish gate proved from code — `coder-maxx`
typed over *Implement*'s route refused with CH.6's finding, the finding's jump putting the cursor on
`llm("implement", {` and the error marked on that stage's lines and not on *Understand & scope*'s, the
line typed back and published, and the version moving by exactly one in the code view, after a
reload, and on the Visual tab; the seeded member served the read-only note, no **Publish**, a file
nobody can type into and the service's `403`; the whole workbench diffed in both palettes, with the
status bar's `vN draft` masked because every green publish moves it; and the shell's fixed chrome,
lit entries and 125% font scale. The whole-file cases run in a 5000px-tall window, because CodeMirror
draws only the lines inside its 70vh scroller and the file is about 3,250px tall. It writes `standard-fix`'s draft and restores it in teardown;
the publish is append-only and needs no undoing, for S.8's reason. `verify-failure-modes.sh` registers
an `engine` pair for it beside the `db` one. `openPublish` and `expectPublished` moved to
`support/studio.ts` so both editors' legs drive the one dialog the same way.

Leg 14 is [#597](https://github.com/NobuData/ouroboros/issues/597)'s — CI.7, the model registry
roadmap's MVP gate — and its sharpest assertion crosses a page: **an alias rebound in the
registry's inspector must change the resolution line the routing matrix draws on `/models`.** The
line is read before the rebind and after it, so a matrix that stopped re-reading bindings goes red.
Around it: the eight seeded rows, the inspector, the why-card and run #482's chain card at parity
in both palettes; a delete guard proved from both sides — **Remove** inert on a page that knows the
alias is referenced, and the service's `409` answered to a second tab drawn before the route
existed; an import through the head's dropdown; a *bind later* alias whose **Fix in Providers →**
lands on Providers & keys; a switch-off whose confirm names the routes that will lose a hop, and a
simulation on the routing page that drops it; a draft pinning a raw model id refused at
**Publish** with CH.6's finding; the personal workspace's guidance; and the page served to
`jorge@acme-robotics.dev` with every control inert and explained. It writes more than any leg
before it, and puts every write back in teardown: its own aliases by their `e2e-` prefix, the
`docs` route, `local-free`'s switch and `standard-fix`'s draft (`support/registry.ts`).

Leg 15 is [#288](https://github.com/NobuData/ouroboros/issues/288)'s — AM.6, mockup 09's MVP gate
— and it is **the longest chain in the product**. Every other leg here crosses two or three
boundaries; this one crosses six: the browser, `ouroboros-rest`, `ouroboros-engine` twice (the
planner and the estimator), a **tracker**, the canonical sync that reads it back, the intake mirror
that reads it back again, and INTAKE-M.3's queue — which lands on the *dashboard*, a different page
owned by a different roadmap.

Its three sharpest assertions are all about things that are only true of a running deployment.
**Sync-back**: an issue the push service filed is not a special object, so ordinary WF-Q sync has to
walk the tracker and keep it as *the* canonical ticket — one, never a second beside the row the
push already wrote. **Queue-small**: decision N7 says the toggle reuses M.3 rather than adding a
queue path, and the only way to check that is to follow a pushed small ticket onto the dashboard's
queue card. **Resume**: one creation is refused mid-batch, the resume re-runs what failed, and the
tracker must then hold the intended issues and **not one more** — a claim about what was *not*
written. Around them: seeded parity for all four cards and the gantt in both palettes, a bar moved
and an epic round-tripped through its editor, the *Blocked* meter shifting because the push wired
real dependencies, a member who may draft and may not push, and the shell's own promises.

It is also the first leg with a **tracker** in the stack. `docker-compose.e2e.yml` grew a fifth
service for it — [`fixtures/tracker-stub`](fixtures/tracker-stub/server.mjs), a small Node server
holding issues, milestones, `blocked_by` relations and sub-issue links and answering GitHub's
documented shapes — because a push is only real if something created the issues, and neither of the
alternatives works: a tracker nobody may write to cannot be pushed to, and a suite that runs nightly
must not file six issues a night in somebody's repository. `ouroboros-rest` reaches it through the
same provider, the same client and the same rate-limit guard it reaches github.com with; the one
thing the deployment needs is to know where to send the request, which is
`OURO_GITHUB_API_BASE_URL` — a `baseUrl` `github.octokit.ts` has carried for GitHub Enterprise
Server since K.3 and that nothing could reach until this ticket gave it a setting. It is the only
fixture in this directory that **publishes a host port**, because the acceptance criterion is that
the pushed issues are verified *through the tracker API rather than the UI*.

**It is green from a cold volume**, and that is leg 11's position for leg 11's reason: the batch it
generates, the issues it files, the tickets those become and the one queue row have no undo on the
API. What can be put back is put back — the tracker is reset, the workspace's GitHub token is
removed, the lane it moved is moved back and the epic it edited is restored —
and `support/planning.ts` carries the table of what is not and why.

Leg 18 is [#314](https://github.com/NobuData/ouroboros/issues/314)'s — AQ.6, **the Run Console
milestone's MVP gate**. Leg 17 certifies the console's parts where each was built; this certifies
them together, against the run simulator (#307) reporting through the real ingestion
contract, in about forty-five seconds of the suite's ten minutes. Its three live tests are a
parity pair of a *finished* run (mockup 10 draws only a live one, which leg 17's pairs already
photograph), the `482-gate-return` scenario watched end to end, and a second scenario aborted into
the terminal state; the fourth holds the console to the shell's promises at the 125% step.

**Each layer under it was broken on purpose, and the leg went red naming it.** The ticket asks for
the leg to fail meaningfully "by disabling ingestion, control delivery and guardrail evaluation in
turn". Those are three code paths inside `rest`, so — for the routing pair's reason (§ *Verifying
the suite still asserts something*) — the automated pair is `db`, and the three were stubbed by
hand in `ouroboros-rest`, rebuilt into the stack, and the leg run against each:

| stubbed in `ouroboros-rest` | red | the message the log carries |
|---|---|---|
| ingestion — `IngestRepository.appendEvents` stores nothing | the live test; the abort test at the export | *transcript entries must arrive and append — the ingestion contract stores what the driver reports* |
| control delivery — `ControlsService.fetch` hands the driver nothing | the live test at the steer's ack; the abort test at `canceled` | *the control must be acknowledged — control delivery hands it to the driver at a safe boundary* |
| guardrail evaluation — `GuardrailsService.evaluate` writes no verdict | the live test only | *guardrail verdicts must render — the control plane evaluates every reported change-set* |

The seeded parity pair and the shell test stayed green under all three — neither reads anything
the driver reports — which is what makes the red ones evidence rather than collateral. Repeat it
with the recipe the farm leg used: stub, `up -d --build rest`, recreate `ui` (it shares `rest`'s
network namespace), restore the source at once, `grep` the stub in `/app/ouroboros-rest/dist`, run
the spec, rebuild clean and `grep` for none.

Leg 19 is [#342](https://github.com/NobuData/ouroboros/issues/342)'s — AU.8, the states mockup 11
does not draw — in about fourteen seconds of the suite's ten minutes. **It is not yet the Test
Results milestone's gate, and #342 stays open**: the issue's live chain needs a route from a run's
build stage to the farm that does not exist (#265) and a runner that can run a build (#991), so
that test is `test.fixme` with its reason, as leg 16's build test is. What runs is everything the
seed can show.

**The Mark & Route card is built** ([#340](https://github.com/NobuData/ouroboros/issues/340)), and
the leg drives it as far as the seed allows: the affix on mockup 11's failure, a decision sent and
answered with its receipt, the receipt's link followed into the run console, the decision read
back after a reload, the toggles stored when pressed, and the waiver's dialog. What it cannot show
is the half that needs an executor — **the note's text in the run console's transcript and the
attempt incrementing**. The `failing-hil` driver moves a run and writes no test result (those are
the farm's uploads), so a run a driver moves has nothing to classify, and a run the seed gave
results has no driver to acknowledge the steer. That half is proved beneath the browser, by
`ouroboros-rest`'s `triage.integration-spec.ts`, and stays owed to the parked chain.

**The card's tests write, so they write where nobody photographs.** A decision cannot be undone
and a correction round is a steer in a run's transcript. They decide on `#479` — the seed's other
run with test results — because legs 17 and 18 and this leg's own parity test photograph `#482`,
which these tests only read. The toggles are put back as they were found, and against a stack an
earlier run already decided on the test re-classifies, which is the card's own affordance.

The `db` pair was run and went red at sign-in (`sign-in for … answered 500`) on all eight tests.
The issue's three breakages — the upload path, the parser, the routing dispatch — are the parked
chain's, and its pair is registered by name so the script reports it `--` until it runs.

**The routing dispatch was broken by hand once the card could be driven** (#340), by the recipe
the farm leg used: `TriageService.route` stubbed to dispatch nothing, the service rebuilt, the
source restored at once and the stub confirmed in the container's `dist`.

| Broken | Went red | With |
|---|---|---|
| routing — `TriageService.route` dispatches nothing | *a decision is answered with its routed receipt* only | *the routed receipt must draw — classifying dispatches a correction round and answers with its control* |

The parity pair, the affix, the toggles, the waiver and the member's view stayed green — none of
them reads a receipt — and the card under the stub said *Nothing was dispatched for this decision*
beside a decision that was still recorded, which is the service's own contract. The upload path
and the parser remain the parked chain's.

The parse-warning test **rewrites the browser's own poll** of the attempt's page, adding one
warning to the service's real answer: no seeded attempt carries one, and writing one into the seed
would put a truncated report on mockup 11's page. It certifies the page's half; the parser's is
`ouroboros-rest`'s suite (#329).

Leg 20 is [#370](https://github.com/NobuData/ouroboros/issues/370)'s — AY.8, the states mockup 12
does not draw — in about twenty seconds of the suite's ten minutes. **It is not yet the PR
Verification milestone's gate, and #370 stays open**: the issue's live chain stands on four things
that do not exist, so that test is `test.fixme` with its reasons, as leg 19's is.

| The chain needs | What there is |
|---|---|
| a PR opened on a host to **appear** | nothing triggers a PR sync: `PrSyncService.sync` has one caller, the merge executor, after a merge — no poll loop, no webhook, no route |
| gates that can turn **green** | a synced PR has no run ([#375](https://github.com/NobuData/ouroboros/issues/375) links one), so every gate is required, `model_review` stays `unavailable`, and a waive answers `409 criterion_waiver_needs_run` |
| a **sandbox host** | `fixtures/tracker-stub` is a GitHub that holds issues: no pulls, merges, comments or refs |
| a **credential** that opens | the seeded source's is a placeholder on purpose (`R__dev_seed_sources.sql`) |

What the chain would prove beneath the browser is proved by `ouroboros-rest`'s suites on the
in-memory host — the squash, the branch, the ticket, the evidence comment and the epic note
(`merge.integration-spec.ts`), the annotation (`criteria.integration-spec.ts`) and revision 1
(`pr-sync.integration-spec.ts`).

**The TOCTOU test runs for real, against the seeded PR.** It is the assertion the roadmap calls its
most important, and it does not need a host: the executor's re-check reads the gates *before* it
asks the host anything (`merge.recheck.ts`), so a gate that went red after arming is refused in
the database and the seeded source's credential is never reached. The test arms `#514` through the
card's confirmation, reloads to prove the arm was stored, asks for a human review and declines it
— which is how a person turns a gate red — and then requires **no merge**: the banner *Disarmed —
A gate went red* with the service's own sentence (*Human approval is red on revision 2.*), the PR
`blocked`, the plan neither armed nor merged, and the same after a reload. What it cannot assert is
the *host's* side of no merge, because there is no host; that is the parked chain's.

**It changes the seeded PR for good, so it runs last and the leg is green from a cold volume.** An
approval slot is answered once and a declined one leaves the gate red, so nothing puts `#514`
back — the planning leg's position (leg 15), for its reason. The file's `beforeAll` reads the
seeded PR once and says so in words when the stack has already run the leg, rather than leaving
twelve assertions to time out on a pill; `docker compose down -v` is the fix. The parked chain is
in a block of its own, outside that guard, so `verify-failure-modes.sh` finds it parked rather
than red. **Nothing after this leg reads `#514`'s state**: legs 17, 18 and 19 and both shell legs
were run before and after it on one stack, with the same results.

The merged, closed, blocked and disarmed states **rewrite the browser's own poll** of the page
(`support/pull-requests.ts`), as leg 19's parse warning does: the seed holds one PR and it is
`verifying`, and four more PRs in the seed would be four more rows on every surface that lists
them. The first paint is the service's answer; the poll carries the service's answer with a state
changed.

The `db` pair was run and went red at sign-in (`sign-in for … answered 500`), before the TOCTOU
test, so it leaves the stack cold. The issue's three breakages are sync, the gate engine and the
merge re-check. Sync is the parked chain's, registered by name. **The other two were broken by
hand**, by the recipe the farm leg used — stub, `up -d --build rest`, recreate `ui`, restore the
source at once, `grep` the stub in the container's `dist`, run the test, rebuild clean and `grep`
for none — each against a cold database:

| Broken | Went red | With | And left |
|---|---|---|---|
| the gate engine — `GateEngineService.notify` evaluates nothing | the TOCTOU test, at the gate | *human approval must turn red — the gate engine re-evaluates the gate when an approval is answered* | the plan **armed**, the row still `not required` |
| the re-check — `recheckVerification` no longer looks at a red gate | the TOCTOU test, at the banner | *the plan must disarm naming the red gate — the merge executor re-checks the gates before it asks the host anything* | the plan **armed on a blocked PR** — the state the re-check exists to prevent |
| the re-check — `recheckVerification` answers `ok` to everything | the TOCTOU test, at the arm | *the plan must arm — arming records the intent against the revision looked at, in the merge executor* | the plan disarmed `host_refused`: an unready PR went straight to the host, which could not be read |

Leg 21 is [#422](https://github.com/NobuData/ouroboros/issues/422)'s — BG.6, the Knowledge
roadmap's MVP gate — in about fifteen seconds of the suite's ten minutes; the issue allows two and
a half. Six tests, in two blocks: four that read a page as the seed left it, and two that write.

**Two workspaces, because no seeded one is both cold and able to run a loop.** The issue's chain
opens *cold org → import …* and closes *… → run on issue → queue*, and the seed is right not to
offer one workspace for both: `acme-onboarding` has no knowledge at all and — by its own seed's
assertion — no workflow, route or provider; `acme-robotics` has all of those and mockup 14's six
skills. So what a new org **sees** is asserted where a new org is, and the chain runs in the one
workspace with an estimator route, a published workflow and a finished, pinned run, importing from
a repository the seed holds no knowledge for (`acme-robotics/helios-console`).

| The chain needed | What there was | What the leg brings |
|---|---|---|
| a host that serves **files** | `fixtures/tracker-stub` held issues only | GitHub's contents and trees routes over `fixtures/tracker-stub/repos/` — a `CLAUDE.md` and a `.cursorrules` |
| a **credential** that opens | the seeded source's is a placeholder on purpose | the leg stores one on the source, as a person connecting it under Settings → Sources would |
| a **finished run with a pin** | the only pinned run was the live `#482` | the seed pins `#471` under its playbook's `standard-fix` v14 (`R__dev_seed_workspace_knowledge.sql`, decision 8) |
| an issue the queue does **not** hold | the issues leg queues the last free seeded one | a sandbox issue filed on the host and brought home by the intake mirror — which is also what makes the estimator run |
| a way to **see the estimator's request** | none: the engine reads none of it and nothing stores it | `fixtures/engine-tap`, below |

**The estimator assertion reads the wire.** The gate is that a fact confirmed in the browser is
*present in the estimator's request payload*. `rest` posts that payload to the engine; the engine's
`heuristic-v0` reads none of it, its answer does not echo it, and nothing stores it. What `rest`
does store is the injection record it writes beside the request — and a leg asserting that would
pass with the payload builder deleted, which the hand-breakage below shows. So
`fixtures/engine-tap` sits between the two (`docker-compose.e2e.yml` points `rest`'s
`OURO_ENGINE_URL` at it): it forwards everything to the engine unchanged, returns the engine's own
answer, and keeps each `POST /v0/estimate` body. The leg confirms the fact in the card, files an
issue on the host, lets the intake mirror bring it home, waits for the estimator to size it — the
estimator runs because an issue arrived, which is how it runs — and then reads **that issue's
request** off the tap and requires `context.facts` to hold the fact, by id and text, and not the
candidate beside it that nobody confirmed. The tap publishes its controls only; the listener that
forwards has no host port, so the engine is as unreachable from the host as leg 5 asserts.

**Verified on the queue.** After *Run on issue…*, the leg reads `GET /api/v1/queue` and requires
the issue's own entry to name the playbook (`playbookId`, new with this ticket), its workflow and
its pinned version, `explicit` — and then reads the context that playbook attaches for the
repository and requires the confirmed fact in it. Both reads come after the browser has pressed
the button and read the receipt; neither replaces a browser assertion.

**Pending and failed are both the service's.** In the cold workspace both repositories' `repo-map`
are *pending first generation* — nothing has been attempted. The leg then presses **↻** on one,
and the generation is refused for real: that workspace's source holds the seed's placeholder
credential, so the read never reaches the host. The row turns *generation failed* with why, the
other stays pending, a reload draws the same two, and the pair is photographed side by side.
Nothing is intercepted or rewritten anywhere in this leg.

**It changes both workspaces for good, so the two tests that write run last and the leg is green
from a cold volume.** An import has no un-import, a confirmed fact's audit is append-only, the
queue has no remove and every generation is audited — the planning leg's position (leg 15), for
its reason. The first block's `beforeAll` reads both workspaces once and says so in words when the
stack has already run the leg; the two writers sit outside that guard and state their own
preconditions, so a worker restarted after one of them failed does not report the other as *not
cold*. What can be put back, is: the sandbox issue is closed on its host, the workspace's GitHub
token is removed, and the skill the chain switches off is switched on again — in the test, and
again in teardown. **Nothing after this leg reads what it leaves**: every other leg was run in file
order on one cold stack with it and without it, and each gave the same result both times.

The four pairs were run and went red, each from a cold database: `db` at sign-in
(`sign-in for … answered 500`), before any write; `tracker-stub` at the preview, which found no
rules files; `engine-tap` at its first step, naming the fixture; and `engine` where the sandbox
issue must be sized — last, because that one leaves the import behind. The issue asks for each
hop to fail meaningfully when **its own layer** is broken, and those layers are code paths inside
`rest`, so each was **broken by hand**, by leg 20's recipe — stub, `up -d --build rest`, recreate
`ui`, restore the source at once, `grep` the stub in the container's `dist`, run the chain,
rebuild clean and `grep` for none — each against a cold database:

| Broken | Went red | With | And left |
|---|---|---|---|
| the importer — `RuleImportService.probe` asks the host for no files | the chain, at the preview | *the preview must find the fixture's CLAUDE.md and .cursorrules — the import reads the repository on its host through the connected source* | the files table reading `CLAUDE.md not found`; nothing imported |
| context assembly — `facts()` no longer selects the confirmed ones | the chain, at the manifest preview | *the manifest preview must list the confirmed fact — context assembly resolves the confirmed facts of the repository* | the fact confirmed in the card, and a preview reading `Confirmed facts (0)` |
| the estimator — `withFacts` sends an empty `context.facts` | the chain, at the tap | *the estimator's request must carry the confirmed fact in context.facts — estimation builds its context from the estimator manifest* | the issue **sized**, the wire carrying `[]` — and the fact's `usedCount` at **1** |
| assembly's switch — a switched-off skill is read as enabled | the chain, at the second preview | *the manifest preview must follow the skill's switch at once — the switch is recorded and the next preview resolves without it* | the switch off in the table, `pr-etiquette@v4` still in the manifest |
| the launch — the queue write drops the launch's playbook | the chain, on the queue | *the queue entry must name its playbook, and that playbook's context must carry the confirmed fact — the launch attaches the recipe and its manifest* | the receipt drawn as usual, the queue's entry with `playbookId: null` |

**The third row is why the tap exists.** With the payload builder sending no facts, the estimator's
request reached the engine empty — and the injection record `rest` writes beside it still named
the fact, so the card read *used 1×*. A leg that asserted the record, or the count, or the
estimator's manifest preview, would have passed.

Leg 16 is [#262](https://github.com/NobuData/ouroboros/issues/262)'s — AI.7, mockup 08's MVP gate —
and it is different in kind from the fifteen before it. They certify a UI against services in the
same compose stack, written in the same language. This one certifies a chain that crosses a
**language boundary and a network boundary**: `ouroboros-runner` is a Go binary that speaks
`https://` and `wss://` and nothing else, runs on a machine nobody here administers, and is tested
in its own module against an in-process fake farm — exactly as `ouroboros-rest` tests its gateway
against a fake agent. Nothing but this leg has both halves be real at once.

So the stack has a **machine**. `docker-compose.yml` grew a `runner` profile for it (#55's
amendment), and `docker-compose.e2e.yml` puts its three services in `full` as well, which is why no
script here had to change:

| service | what it is |
|---|---|
| [`farm-gateway`](fixtures/farm-gateway/nginx.conf) | `docs/SECURITY_MODEL.md` § 7.6's proxy: TLS in front of `rest`, asking for the runner's client certificate and **forwarding it**, with a CA made when it first starts and never committed |
| [`runner-release`](fixtures/runner-release/Dockerfile) | `make release` over this checkout's `ouroboros-runner`, copied into the volume `rest` serves as `OURO_FARM_RELEASES_DIR` — so the agent under test is today's |
| [`runner`](fixtures/runner-machine/Dockerfile) | a **bare Debian machine with no agent on it**: `curl`, `git`, a trust store holding the gateway's CA, and a forty-line [`systemctl` shim](fixtures/runner-machine/systemctl), because `install.sh` always installs a systemd unit and a container has no systemd |
| [`git-stub`](fixtures/git-stub/server.go) | the suite's **git host** (#991): `git http-backend` behind Go's `net/http/cgi`, serving three deterministic fixture repositories — one public, two behind basic auth whose password is the sandbox GitHub token — so a build on the real runner clones from the stack and never from the internet; `OURO_GITHUB_CLONE_BASE_URL` points `rest` at it. Since [#1314](https://github.com/NobuData/ouroboros/issues/1314) every repository **accepts a push to `ouro/run-*` and refuses one to anything else**, the default branch first — an `update` hook each repository carries, so the slice's single-branch push is judged by git itself — and `GET /refs/{owner}/{name}` lists the branches that landed; the third repository, `helios-greeter`, is the live slice's (built from [`fixtures/git-stub/repos`](fixtures/git-stub/repos/acme-robotics/helios-greeter), the tree the provider fixture's recording edits) |
| [`provider-fixture`](fixtures/provider-fixture/server.mjs) | the **recorded provider** (#1314, DI.5): an Anthropic Messages-format server replaying a recorded, tool-using exchange for the slice's fixture issue — the harness's requests captured from the pinned Claude Agent SDK, the assistant's turns scripted, one deliberate failure-then-correction among them — behind the real facade, adapter and routing; a harness other than the one the recording names is **told so** in the provider's own error shape. The sixth seeded workspace's one connection points at it (`R__dev_seed_live_slice.sql`); the recording and its provenance sit in `fixtures/provider-fixture/recordings/` |

Its sharpest assertions are the three the ticket names, and each is a claim about something no
module's own suite can see. **The row appears because a pasted line worked**: the clipboard's
contents go into the machine *verbatim* (`support/farm-runner.ts`), so for a row to come online the
installer has to be served with this deployment's address in it, the binary has to match its
SHA-256, the token has to open in the vault, the CA has to sign a CSR, the gateway has to forward
the certificate and the control plane has to accept it. **A revoked token is refused in the
service's own words** — `farm_enrollment_refused`, in the installer's transcript — rather than by a
list that stopped drawing a row. **Presence is real**: the machine is killed with `SIGKILL`, so the
agent says no goodbye, and the row must flip, dim and trade its telemetry for em-dashes because the
presence sweep noticed — nothing in this suite writes that status.

Two things about it are decisions rather than accidents, and the spec's header argues both. **The
chain runs in a workspace it creates**, because the seeded workspace's farm CA is a placeholder on
purpose and nothing can enrol there — which also makes the chain the ticket's *fresh organization*,
walked through its states by their own buttons, and makes this leg **green on a second run against
the same volume**, unlike legs 11 and 15. And **the seed holds still without a setting**: the
presence sweep would call the seed's un-heartbeated fleet `offline` half a minute after the stack
came up, no cadence line can slow it without defeating the kill assertion, so
`R__dev_seed_farm.sql` dates its live runners' last heartbeat a day *ahead* instead — that file and
`docker-compose.e2e.yml` both say why.

**The build test runs since [#991](https://github.com/NobuData/ouroboros/issues/991).** *Submit a
build → dispatch → live log streams → terminal state → stats update* was parked while the agent
declined every offer that named a repository; it now checks the repository out. The test enrols a
machine of its own (the chain kills its), records the git host's **private** repository in the
fresh workspace, stores that repository's password as the workspace's GitHub token, submits a
build of the host's HEAD by its sha, and watches the LIVE card: the agent's own checkout line
first, then what `cat README.md` printed from the checked-out tree, in that order — which is the
offset fetch, the log ingest and the dispatcher seen to work in one assertion — then the pill on
the terminal state and *Builds today* moving by one. Nothing is faked: a log that streams is a
credential hand-over that worked, and the page is checked for never showing the token or a ticket.
Its failure-mode pair stops `git-stub` (§ *Adding a leg*): the checkout fails, and the test's own
assertion says the log never streamed past the agent's first line. The **seeded** log is still
asserted in reading order by the parity group.

Leg 23 is [#521](https://github.com/NobuData/ouroboros/issues/521)'s — BW.6, the Build Analyzer
roadmap's MVP gate — and #518, #519 and #520's before it: twenty-five tests in about forty-two
seconds of the suite's ten minutes. #521 added eleven of them and about twenty-six seconds; the
issue allows three minutes. Three blocks: fifteen that read the page as the seed left it, five
that draw the states mockup 18 does not, and five that write.

**What is real, and what is rewritten.** A seeded stack cannot hold every state: an analysis
takes two seconds, so *running* is over before a browser can look; nothing seeded has failed or
stopped at its budget; and the one repository with ninety days of builds was analysed by the
seed. Those four are drawn leg 20's way — the page's own poll answered with **the service's real
answer, changed** (`rewriteAnalyzerPoll`, `support/analyzer.ts`) — and prove what the page draws
for such an answer; that the service produces them is the REST suites'. **Insufficient corpus
needs no rewrite**: `atlas-scheduler` has no build and `helios-telemetry` has builds on three
days, and the leg reads the count and the floor from the service before it reads them off the
page. The last writer then runs a real analysis of `helios-telemetry` and requires the page to
stay insufficient — the service holds the three days that run timed, and the page draws no chart
from them.

**The chain.** *Run analysis → findings reproduce* is a real run through the real engine: three
analyzers complete (the four others say which input a live corpus lacks), the chart read then
answers from the **new** run, and its change-points are the seeded ones — same days, same deltas,
same top candidates. *Apply → farm* and *Draft → studio* are #518's; *push → tracker → intake* is
leg 24. *Dismiss → re-run* runs the analyzer **twice**, once on each side of the dismissal.

**What the dismissal test can and cannot say about identity.** No suggestion a person can dismiss
is re-found by a live run today: their analyzers (`workflow_outcome`, `cache_window`,
`queue_correlation`) are skipped until the corpus assembler fills their inputs. The one
suggestion both runs do meet again is the fixture-timeout ticket the seed drafted (`BA-1`, from
`log_signature`), so that is where identity across real runs is asserted: after both, it is still
one drafted suggestion, with nothing by its title under *Not drafted yet*. For the dismissed row
the leg proves that the dismissal holds across both runs and a reload.

**The three breakages #521 asks for**, each done by hand once — the layer stubbed, its image
rebuilt into the stack, the database put back to cold, the one test run, the source restored:

| Broken | Went red | With |
|---|---|---|
| change-point detection returns nothing — `_detect` in the engine's `changepoint.py` | *run analysis: a real run reproduces the seeded findings* | *the change-point analyzer reproduces the seeded findings* — three expected, none received |
| the farm plane is handed four of the preview's five days — `execute` in `actions.service.ts` | *apply: the pool move's preview names the change* | the farm's window against `MOVE_PREVIEW.window`: Mon–Thu held where Mon–Fri was previewed |
| the fixture-timeout ticket cites every log signature, a different identity — `composer.templates.ts` | *dismiss: a dismissed row stays dismissed across two real analyses* | *nothing was composed again under a new identity* — `BA-1`'s title, open, under *Not drafted yet* |

The registered pairs (`scripts/verify-failure-modes.sh`) are `db`, which takes legs 23 and 24
down at sign-in, and `engine`, against the one test that starts an analysis: the start is refused
before a run exists, and the leg reports *the analysis could not be started* in the page's words.

Leg 25 is [#470](https://github.com/NobuData/ouroboros/issues/470)'s — BO.5, the Needs-You inbox
roadmap's MVP gate — and #466–#469's before it: twelve tests in one serial chain, budgeted at the
issue's three minutes and expected at about two and a half, most of it two waits that are run on
top of each other — the channels scheduler's one-minute tick, which sends the digest, and the
one-minute snooze the leg watches run out. The simulated loop is started under the same wait.

**The chain's order is its argument.** The tests that read run first, against the seed as it
loaded (parity, the stat card, the lag banner, the shell, the member); the answers follow, in the
one order each can be made in: the snooze starts its clock; the digest is read and its merge-class
link refused while PR `#504` is still open to merge; the simulated loop's allow-once is raced;
the leg's own claim is waived; and only then is `#504` approved, because a PR carrying an
unverified claim is not one to ask the merge plan to land. The spec's header has the table of what
the seed could not give the chain and what the leg brings — a claim-waiver card on an unverified
criterion of `#504` (filed through psql, as its emitter would), the simulator's
`protected-path-allow-once` scenario (the seeded `#1844` stop always answers
`409 allow_once_still_blocked`, so it is answered **Deny**, from the mail), and a credential for
the seeded GitHub source, which is put back as it was found afterwards.

**Every answer is asserted on its effect, not its receipt.** The merge is the sandbox host's
`GET /__sandbox/pulls/…`; the annotation its `GET /__sandbox/comments/…`; the allow-once the
driver's own exit and `GET /api/v1/runs/{id}`'s `implement` stage; the race the resolved list and
`guardrail_exceptions` beneath the service; the deny-by-mail the resolved row's `channel`; the
badge `GET /api/v1/inbox/feed`; and the snooze's preserved age `GET /api/v1/inbox`'s `ageSeconds`.

**What it leaves behind** is in the spec's header, and was checked against every leg that sorts
after it. **The digest is once per twenty hours**, so a second run against the same stack fails at
the email test's precondition, by name — the insights leg's position (leg 22) for its own digest.

The skeleton, a card that throws while drawing and the stat card's own fault are not reachable
from a browser against a healthy stack — each is painted from a *server* read — and are
`ouroboros-ui`'s (`inbox-skeleton`, `card-boundary`, `stats-card`). A viewer's inert *Wake now*
needs a viewer, and the seed has none.

The registered pairs (`scripts/verify-failure-modes.sh`) are `db`, which takes the leg down at
sign-in; `tracker-stub`, which takes it down where it resets the sandbox, before any write; and
`mailpit`, against the email test alone, which must say the digest never arrived rather than time
out on a link.

Leg 26 is [#496](https://github.com/NobuData/ouroboros/issues/496)'s — BS.6, the Workspace Settings
roadmap's MVP gate — and #491–#495's before it: ten tests in one file, budgeted at the issue's three
added minutes and expected at about two minutes forty. Every card on mockup 17's hub draws state
some **other** plane owns, so the leg's rule is the inbox leg's: press the page, then ask the plane
that owns the effect.

**The nine legs the issue names, and what each is asserted on.** *Policy* on the simulated driver's
own exit and `GET /api/v1/runs/{id}`'s `implement` stage, with `guardrail_exceptions` read beneath
the service to show nobody allowed the edit; *capability* on the service's refusal of the member's
answer; *retention* on `GET /api/v1/settings/retention`, the `retention_policies` rows and the audit
trail; *webhook* on the fixture receiver's own record and an HMAC the leg computes; *audit* on the
downloaded file; *pause-all* on the run's stages after the driver stopped, and on a second driver
refused and a third let through; *delete* on the lifecycle, a frozen route, and two people's recovery
screens. The shell and the both-theme pictures are the eighth and ninth.

**The policy test's order is its argument.** A loop is started first and reaches its hold under the
version in force — the gate is red — *then* the rule is published off, and the loop is resumed with
no grant. The same change-set, reported twice, refused once and passed once, with one publish
between: that is a gate flipping, where a loop simply started after the publish would only show a
gate that was green.

**It needs one more fixture**, and the compose override supplies it:
[`fixtures/webhook-receiver`](fixtures/webhook-receiver/server.mjs), an **https** endpoint on the
compose network that keeps what it is sent. `ouroboros-rest` delivers webhooks over https and
nothing else, and refuses internal addresses, so `docker-compose.e2e.yml` gives `rest` the two
things an operator with an internal collector gives it — the host in
`OURO_WEBHOOK_INTERNAL_ALLOWLIST` and the receiver's CA in `NODE_EXTRA_CA_CERTS` — and nothing
that relaxes either rule. The receiver does not hold the endpoint's secret; the leg verifies
`X-Ouro-Signature` itself, with the value it read off the browser's one-time dialog.

**What it leaves behind** is in the spec's header, test by test. In short: `acme-robotics` is put
back — the policy document (as a newer version), the capability, the tiers, the endpoint count, the
lifecycle — and what stays is audit events, two extra policy versions, three simulated runs and one
answered card. It is **re-runnable**, unlike leg 25: nothing in it assumes a version number or a
cold stack, which is what lets its falsifier run its tests one at a time.

**What it does not do, and says so.** No retention sweep is *watched running* with the new cutoff:
the sweeps are hourly, with no trigger and no cadence setting, so the leg asserts everything a sweep
reads and leaves the sweep's arithmetic to `ouroboros-rest`'s own specs. The purge is the BR.6
harness's (#490). The hub's skeleton and read-failure banner are painted from server reads and are
`ouroboros-ui`'s. **Disconnect is not pressed** — it deletes the stored GitHub token, which no route
puts back; the pause dialog's in-flight count is read from the same preview, so that read is
exercised.

**The nine breakages #496 asks for** are a script rather than a table of things done by hand:
[`scripts/verify-settings.sh`](scripts/verify-settings.sh) breaks each layer once — seven beneath
the service (`support/settings-hub.ts` § *BREAKS*), two with `support/plants.ts`'s CSS plants —
runs the one test that should notice, and requires it to go red by name:

| Broken | Test | With |
|---|---|---|
| the repository's own rows keep `boot/**` protected whatever the org policy publishes | *policy* | *the gate must flip* |
| the capability is granted again beneath the unticked box | *capability* | *approval must be refused* |
| the stored tiers are put back after the card saved them | *retention* | *the tier the next sweep reads* |
| the receiver answers `503` | *webhook* | *Ping succeeded* |
| an event the filtered view never showed is written into the log before the export | *audit* | *matches the filtered view* |
| the lifecycle row is set back to `active` after the pause | *pause* | *the next stage must hold* |
| the session is left fresh, so the delete needs no step-up | *delete* | *must demand a step-up* |
| a 3000px box in the pane | *shell* | *pane-level horizontal scroll* |
| the pane pulled up under the header | *parity* | the screenshot diff |

The registered pairs (`scripts/verify-failure-modes.sh`) are `db`, which takes the leg down at the
owner's sign-in, and `webhook-receiver`, against the webhook test alone, which must name the fixture
before it creates anything.

Leg 28 is [#634](https://github.com/NobuData/ouroboros/issues/634)'s — CN.8, the Research
roadmap's MVP gate — over #627–#633's page and #613's seed: fourteen tests in one file, ten that run
in about forty-five seconds and four that are parked. The issue's allowance is three added minutes.

**What runs, and what each is asserted on.** *Parity* is seven screenshots a palette, one a region.
*Citations* walks every marker of RS-127's brief: the row it addresses exists, carries the marker's
own label and the title `GET …/brief` holds for that record, and is the one row lit after the
press — then *all ↗* opens the ledger with the heading's count. *Export* presses the link and reads
the **downloaded file**. *Pipeline* reads the raw `ROADMAP.md` off the card and requires each line's
issue, title, size and tick to be the tracker row in the same position. *No gateway* and *member*
are the page's two guards. *Tool enable* runs in the personal workspace, which has enabled nothing:
web search through its sheet, the dot the deployment's own SearXNG answering. *Gaps → Planning*
reads the batch back through `GET /api/v1/planning/batches/{id}` and the sandbox tracker's issue
count before and after. *The watch* is below.

**The watch's fixture is one row.** `support/research.ts` plants a release baseline for a HIL
metric the seed measures and never baselined, names the metric as watched with **no replay test**,
and calls `POST …/regression-watch/comparisons` — the route the nightly tick calls. The telemetry
tool reads the seeded measurements, the drift rule opens the item, the card draws it, and the
scheduler's next pass rests it at *needs repro: no replayable test is configured…*. An owner then
dismisses it in the dialog. The pass is the real one: `docker-compose.e2e.yml` sets
`OURO_RESEARCH_REGRESSION_TICK_MS` to the ten-second floor, where the default is five minutes.

**Four chains are parked**, each a `test.fixme` naming the issue that un-parks it, and each
registered as a parked pair:

| Chain | Waits on | Asserted meanwhile |
|---|---|---|
| start → source count ticks → `brief_ready` → citation → export | the invocation gateway, [#235](https://github.com/NobuData/ouroboros/issues/235) — every step of an investigation asks a model | citations and export on the seeded brief; the start controls inert with the reason |
| cancel mid-run, partial state and ledger kept | #235 | — |
| apply → re-run → new version; `create-issues` → writeback ≡ tracker | #235 — both skills are model calls | the engine's refusal with the document untouched; document ≡ tracker on the seeded roadmap |
| drift → bisected with its culprit → forensics → fix draft | a runner that can check a commit out, [#991](https://github.com/NobuData/ouroboros/issues/991), and a host the engine can clone from | drift → *needs repro*, live; the later states on the seeded rows' screenshot |

A replayable metric is deliberately **not** planted: its bisect would ask the real host for a clone
on every ten-second pass.

**What it leaves behind.** The tool row and the planted baseline are taken back out in a `finally`
(`disableTool`, `removeDrift` — the baseline is immutable by trigger, so the delete is the migration
owner's). *Draft epic from gaps* leaves its batch in Planning; a second run reopens that batch
without being asked for a tracker, and the test follows either path. So the leg is **re-runnable**,
and it sorts after the planning leg, which counts batches.

**The breakages #634 asks for**, each done once by hand on a compose stack:

| Broken | Test | Went red with |
|---|---|---|
| the sources panel's rows given a different `id` (`brief-sources.tsx`, the image rebuilt) | *citations* | *a citation marker no longer resolves to its source row … [07] addresses no row* |
| issue `#743` closed in `tickets` beneath the document | *pipeline* | *ROADMAP.md and the tracker disagree* |
| `engine` stopped | *no gateway* | *was not refused by the engine for want of a model* |
| `searxng` stopped | *tool enable* | *the fixture tool's dot did not turn healthy* |
| `db` stopped | the whole leg | the sign-in's `5xx` |

The last three are the registered pairs (`scripts/verify-failure-modes.sh`).

Leg 30 is [#545](https://github.com/NobuData/ouroboros/issues/545)'s — CA.5, the Chat Ops roadmap's
MVP gate — over #541–#544's page, #534's seed and #540's Slack harness: seven tests in two files,
about two minutes together. The issue's allowance is three added minutes.

**Two files, because of where each has to sort.** `specs/chatops.spec.ts` reads the seeded page
and writes nothing: parity in both palettes, the shell, and what a member with no Slack link is
told. `specs/slack.spec.ts` is the chain, and it answers decisions in the seeded workspace — which
the inbox leg counts a week of and the dashboard leg reads the runs of. Playwright runs files in
name order, so the chain is named for what it talks to and runs after both.

**The suite's own Slack.** [`fixtures/slack-stub`](fixtures/slack-stub/server.mjs) is the receiving
half of `ouroboros-rest`'s integration harness (#540) as a container: the Web API methods the
service calls, the `response_url`s it answers, a declared workspace, and failures scripted one call
at a time. `docker-compose.e2e.yml` registers a Slack app on the stack and points
`OURO_SLACK_API_BASE_URL` at it. The emitting half is [`support/slack.ts`](support/slack.ts), which
signs a command or a button press as Slack does and sends it to the service's own inbound routes.
Slack's consent screen is the one thing a browser would leave the stack for; the leg answers that
redirect with the return an approving admin's click makes.

**What the chain borrows, and gives back.** The seeded connection holds a token no Slack honours,
so the leg re-installs the seeded workspace against the stub, binds one channel of its own
(`#e2e-drills`), moves the *Blocking questions* route to it and shortens one decision kind's
escalation window to six seconds. Binding its channel for alerts takes that purpose from the seeded
`#helios-alerts` — a purpose has one channel. Its `afterAll` restores the connection row, the
route and the window, unbinds its channel and binds the seeded one again. The cards it published stay in the mirror's record. Before it
starts it also delivers whatever the outbox was holding — questions earlier legs' loops asked,
which the seeded token could not send — so that *one message could not be delivered* means the
one it refused.

**What it asserts the resume on.** The driver's own output: `resume: resumed at implement`. The
scenario then re-reports its change-set, and whether that passes its guardrails is the guardrail
plane's and the inbox leg's to hold — an in-app answer and a press in Slack go through one
executor.

**It can go red.** [`scripts/verify-chatops.sh`](scripts/verify-chatops.sh) breaks publishing,
the interactivity handler, the dispatcher and the timer in turn, each beneath the service, and
requires the one test that should notice to fail naming it.

Leg 29 is [#569](https://github.com/NobuData/ouroboros/issues/569)'s — CE.5, the Workflow Copilot
roadmap's MVP gate — over #565–#568's page and #558's seed: ten tests in one file, nine that run in
about ten seconds and one that is parked. The issue's allowance is four added minutes.

**What runs, and what each is asserted on.** *The safety strip* reads
`GET /api/v1/workflows/{id}/dry-runs/safety` and requires the page's `[data-claim]` columns to be
that payload's served-and-holding columns, in its order, each with the issue's verbatim sentence —
and each ⓘ to open the payload's own mechanism: its words, the service's `detail`, its tools and its
path. The comparison is page ≡ payload, so a claim drawn from copy, or a claim the harness backs
that the page drops, is the same red. *No gateway* is decision W1's state, asserted whenever the
service's readiness says so and skipped — not failed — on a stack that has one. *The seeded dry
run* is the card of #568 on the run the seed completed. *A member* is Jorge's page. *The shell* is
§ 5.9's three assertions plus the one this page adds: scrolled to its foot, the Visual · Code ·
Copilot segment is still at the pane's top edge.

**The chain is parked**, a `test.fixme` naming the issues that un-park it, registered as a parked
pair:

| Chain | Waits on | Asserted meanwhile |
|---|---|---|
| brief → the draft builds → chips → dry run on `#489` → rows, diff, suggestions → **Apply** → re-run honours the predicate → **promote** → v1 with guards → canvas ≡ code ≡ copilot | the invocation gateway, [#235](https://github.com/NobuData/ouroboros/issues/235) — every reply and every model stage asks a model, and *real models* is the claim under test | the strip, the gateway state and the seeded run above; the layers themselves in #564's certification suites |

**Its body has never been run.** It is the issue's steps in the page's own labels and is to be
corrected against a live stack by whoever un-parks it — as are the four breakages #569 asks for
(the operation applier, the harness guards, the suggestion rules and the promote gate, each broken
once), which need the chain to go red against.

**What it leaves behind.** Nothing: every running test reads, and the font scale is put back.

**The breakage done by hand** on a compose stack:

| Broken | Test | Went red with |
|---|---|---|
| `engine` stopped | *the safety strip* | *reading the dry run's safety strip answered 5xx* |

That and the sign-in's `5xx` with `db` stopped are the registered pairs
(`scripts/verify-failure-modes.sh`).

## Stack

[Playwright](https://playwright.dev) on Node 24, Chromium only, over the stack
[`docker-compose.yml`](../../docker-compose.yml) brings up with `--profile full`.

**This directory is not a workspace.** It keeps its own `package.json`, `yarn.lock` and
`.yarnrc.yml`, exactly as [`ouroboros-web`](../../ouroboros-web) does, and for a reason of
the same kind: it runs on its own pipeline. Putting it in the root roster would put it in
the Turborepo task graph, where `turbo run test` would pick it up — and `yarn test` at the
repository root would then need a Docker daemon and a five-service stack to pass. It is
also not a module: it ships nothing, so it carries no `Dockerfile`, and
`docs/CONVENTIONS.md` § 1 lists it beside `scripts/` as repo-level tooling rather than
among the `ouroboros-*` directories.

## Run

The stack has to be up. `scripts/run.sh` is the one command that does both, and it is what
CI runs, so there is one definition of what running this suite means:

```bash
cd tests/e2e
yarn install
yarn browsers            # once: downloads Chromium and its system libraries

scripts/run.sh           # cold build → up --wait → suite → down
scripts/run.sh --keep    # …and leave the stack up, settled for the next leg (#2092)
scripts/run.sh --no-build   # reuse the images already built
```

Against a stack you already have up — much faster, and what you want while writing a leg:

```bash
docker compose --profile full up --wait -d
cd tests/e2e && yarn e2e
yarn e2e --ui                          # Playwright's watch mode
yarn e2e specs/engine.spec.ts          # one leg
```

From the repository root, `yarn e2e` is the same thing.

**Legs 17, 18, 25 and 26 need [uv](https://docs.astral.sh/uv/) on the machine running the suite.** Their runs are
opened by the run simulator, which is development-only — not in the engine image — so
`support/simulator.ts` runs it on the host as `uv run python -m ouroboros_simulator`, against
REST on `localhost:4000`, presenting the simulator secret `docker-compose.e2e.yml` gives
`rest`. `uv sync --locked` in `ouroboros-engine` once beforehand saves the leg resolving Python
inside their own budget; CI does exactly that.

**Leg 8 is a separate command**, because it is a separate gate with a separate budget:

```bash
yarn readability                       # the matrix and the 150% audit
yarn readability --grep "the 150% audit"    # the probes only, no screenshots
```

**Leg 32 needs a stack without the seed**, so it is its own command too:

```bash
scripts/run.sh --unseeded              # its own compose project (ouroboros-unseeded), no seed, leg 32
yarn unseeded                          # leg 32 against an unseeded stack already up
```

**Leg 33 needs `rest` in production mode**, which turns password sign-in off — the leg mints its
session in the database (`support/mint-session.ts`):

```bash
scripts/run.sh --production            # ouroboros-production: unseeded, production rest, no simulator, leg 33
yarn production                        # leg 33 against a production-mode stack already up
```

**Where the run simulator is still used, and why.** Ten calls across six legs keep the
simulator (`support/simulator.ts`), each because it needs a scripted scenario a single live run
cannot reach on cue — a run that honours controls at a known pace, a gate that fails and returns,
a protected-path stop. Each call carries a one-line `// Driver (DJ.4): …` reason; the full
inventory is [`docs/RUN_SIMULATOR.md`](../../docs/RUN_SIMULATOR.md).

### Verifying the suite still asserts something

A green suite cannot tell you whether the system works or whether the tests assert nothing;
the two look identical from outside. The issue's second acceptance criterion is therefore
that **each leg fails when its service is stopped**, and that is a script rather than a
habit:

```bash
scripts/verify-failure-modes.sh --up
```

Two sibling scripts ask the same question of CSS rather than of services — a green layout
assertion is exactly as uninformative as a green service one:

```bash
scripts/verify-containment.sh          # #647: a viewport-fixed bar, a pane-level overflow
scripts/verify-readability.sh          # #650: overflow, a clipped label, two chrome collisions
```

And one asks it of the settings leg's nine layers — state broken beneath the service rather than a
service stopped (§ leg 26):

```bash
scripts/verify-settings.sh             # #496: nine layers, each broken once, each named
```

And one of the Chat Ops chain's four (§ leg 30):

```bash
scripts/verify-chatops.sh              # #545: publishing, interactivity, dispatcher, timer
```

Each plants an offence, runs the leg that should catch it, and requires the run to go red
with the matching assertion *by name*. The plants live in
[`support/plants.ts`](support/plants.ts), in one table beside the list of which assertion
must catch each, so a rewritten probe that no longer sees its plant fails loudly instead of
passing quietly.

`verify-failure-modes.sh` stops a service, runs the one leg that depends on it, requires that
leg to fail, and requires the output to *name* the failure — `engine_unavailable`, a `503`,
`internal_error`, `ECONNREFUSED` — because a leg that fails with an unexplained timeout is
a leg somebody will mark flaky and retry. It runs nightly in CI, after the suite, and its
runtime is not charged against the suite's budget.

## Configuration

Everything has the value `docker-compose.yml` publishes, so a clean checkout with no `.env`
works as-is. Override only when the stack is somewhere else.

| Variable | Default | What it is |
|---|---|---|
| `OURO_E2E_UI_URL` | `http://localhost:3000` | Where `ouroboros-ui` answers |
| `OURO_E2E_REST_URL` | `http://localhost:4000` | Where `ouroboros-rest` answers |
| `OURO_E2E_TRACKER_URL` | `http://localhost:4100` | Where the suite's own sandbox tracker answers (legs 15, 21 and 24) |
| `OURO_E2E_TAP_URL` | `http://localhost:4200` | Where the engine tap's **controls** answer — the estimate requests it has seen (leg 21) |
| `OURO_E2E_RECEIVER_URL` | `http://localhost:4300` | Where the webhook receiver's **controls** answer — the deliveries it was sent (leg 26) |
| `OURO_E2E_SLACK_URL` | `http://localhost:4400` | Where the Slack stub answers — its controls, and what the service posted to it (leg 30) |
| `OURO_E2E_CHATOPS_BREAK` | unset | One of `publishing`, `interactivity`, `dispatcher`, `timer` — set by `scripts/verify-chatops.sh` to break that layer beneath the service (leg 30) |

There is no address for `ouroboros-engine`, and there cannot be: it publishes no host port
(`docs/ARCHITECTURE.md` § 10). Leg 4 reaches it the only way anything outside the compose
network can, and leg 5 asserts that is still the only way. The engine tap does not change that:
the listener that forwards to the engine is not published, and the one that is published forwards
nothing (`fixtures/engine-tap/server.mjs`).

### Signing in

The suite signs in the way the login form does: `signIn()` in
[`support/session.ts`](support/session.ts) is one HTTP call to the development
email/password route ([#705](https://github.com/NobuData/ouroboros/issues/705)),
presenting the seeded credential
([#709](https://github.com/NobuData/ouroboros/issues/709)) and putting the session cookie
the service issued into the browser's jar. What a signed-in leg proves is therefore the
real chain — route, hash comparison, session **row**
([#703](https://github.com/NobuData/ouroboros/issues/703)) — and no spec knows how the
cookie got there.

That route only answers because of the one override this suite composes over the stack
(**[#647](https://github.com/NobuData/ouroboros/issues/647)**): the repo-root
`docker-compose.e2e.yml`, which `scripts/run.sh` adds with a second `-f`, runs `rest`
under `NODE_ENV=test` — the single flag the password routes turn on — and sets
`OURO_LISTEN_HOST=0.0.0.0`, the validated override `ouroboros-rest` grew for exactly this
stack, because non-production otherwise binds a loopback interface Docker's port
publishing cannot reach. The override file's header says why that is safe there and
nowhere else; the host ports stay published on `127.0.0.1`. It carries one more line since
leg 9 ([#206](https://github.com/NobuData/ouroboros/issues/206)) —
`OURO_PROVIDER_HEALTH_INTERVAL_SECONDS=86400`, which keeps the health sweep from rewriting
the seed in the middle of a suite — and, since leg 10
([#233](https://github.com/NobuData/ouroboros/issues/233)), one more service:
`provider-stub`, the model host that answers so that a provider can actually be connected.
That file argues both in full. Leg 11 ([#121](https://github.com/NobuData/ouroboros/issues/121)) added the fourth
line — `OURO_ESTIMATION_STALE_SECONDS=86400`, which keeps L.3's recovery sweep from
re-sizing the seed's own `estimating…` row ten minutes into a stack; that file argues it
beside the health sweep's. Between #703 and #647 the
signed-in legs were **parked** under `test.fixme` — `support/session.ts` § *The parking,
and what ended it* is that history.

The alternatives were weighed and rejected: reaching into PostgreSQL from here would break
the rule this directory is built on — everything reaches a service over HTTP, enforced by
[`eslint.config.mjs`](eslint.config.mjs) — and the real GitHub handshake needs a human at a
consent screen. `specs/sign-in.spec.ts` still proves the boundary from the outside: a
visitor with no session is sent to the login screen, a cookie naming no session is worth
nothing, and #33's `ouro_session` is neither honoured nor crashed into.

## Layout

```
tests/e2e/
├── playwright.config.ts        # the runner: the 10-minute budget, no retries, no webServer, one worker
├── playwright.readability.config.ts  # leg 8's: its own 3-minute budget, one worker
├── playwright.email.config.ts  # the digest email's four client profiles: no stack, its own spec directory (#440)
├── playwright.unseeded.config.ts  # leg 32's: a stack migrated without the seed (#1316), one worker
├── specs-unseeded/             # leg 32: what a fresh deployment shows
├── playwright.production.config.ts  # leg 33's: rest in production mode, no simulator (#1317)
├── specs-production/           # leg 33: nothing a person reaches starts the run simulator
├── email/                      # the digest email rendered from ouroboros-rest's golden HTML, and its baselines
├── specs/                      # one file per leg
│   └── __screenshots__/        # legs 6, 9, 10, 11, 12, 15, 16, 17, 18, 19, 20, 21, 23, 26, 27, 28 and 29's baselines, and leg 8's matrix under readability/
├── support/
│   ├── stack.ts                # addresses, timeouts, and the three budgets
│   ├── seed.ts                 # the values R__dev_seed.sql writes, copied on purpose
│   ├── dashboard.ts            # what mockup 02 renders against those values (leg 6)
│   ├── routing.ts              # what mockup 06 renders, and putting a route or a rule back (leg 9)
│   ├── providers.ts            # what mockup 07 renders, the stub's keys, and removing what leg 10 connects
│   ├── issues.ts               # what mockup 03 renders against the intake seed, and what each flow leaves behind (leg 11)
│   ├── studio.ts               # what mockup 04's canvas draws for the seeded standard-fix, stage by stage (leg 12)
│   ├── registry.ts             # what mockup 21 renders, and putting back every alias, route, switch and draft leg 14 writes
│   ├── planning.ts             # what mockup 09 renders, the sandbox tracker as a client, and what leg 15 can put back
│   ├── compose.ts              # stopping and starting the one service a spec may stop (leg 10)
│   ├── farm.ts                 # what mockup 08 renders, the fresh workspace the real chain runs in, and what leg 16 leaves
│   ├── farm-runner.ts          # the build machine's three verbs: a fresh one, a pasted line, a pulled plug (leg 16)
│   ├── simulator.ts            # the run simulator, started on the host, and the run it opened (legs 17, 18, 25, 26)
│   ├── pull-requests.ts        # what mockup 12 renders for the seeded PR, and the page's poll rewritten into the states the seed does not hold (leg 20)
│   ├── knowledge.ts            # the cold workspace and the seeded one, the fixture import's figures, the sandbox issue, and the two reads beneath the browser (leg 21)
│   ├── inbox.ts                # the inbox's REST surface as a person, the digest's links, the card leg 25 files, and the source credential it puts back
│   ├── sandbox.ts              # the sandbox tracker's PR plane, read back: a merge and an annotation (leg 25)
│   ├── analyzer.ts             # what mockup 18's seven regions and the page's other states render, the reads beneath the browser, the poll rewriter and the calendar pin, and what legs 23 and 24 put back
│   ├── wizard.ts               # the Get Started wizard's words, the never-onboarded repository the chain runs on, and the reads beneath the browser: sources, mirror, queue, dry-run (leg 27)
│   ├── research.ts             # mockup 22's seven regions, the page's refusals in its own words, the planted baseline and the reads beneath the browser (leg 28)
│   ├── copilot.ts              # mockup 20's Copilot page for the seeded security-patch: the strip's claims, the gateway state's words and the reads beneath the browser (leg 29)
│   ├── shell.ts                # the containment contract as assertions (leg 7)
│   ├── readability.ts          # the matrix roster and the 150% probes (leg 8)
│   ├── contrast.ts             # WCAG ratios over what the browser painted (leg 8)
│   ├── settle.ts               # read it twice: why an `evaluate` needs what a screenshot gets free
│   ├── plants.ts               # the offences planted on purpose, and what must catch each
│   ├── theme.ts                # pinning a palette through the control a reader would use
│   ├── session.ts              # signing in — one HTTP call; read the header
│   ├── workspace.ts            # putting a context into a workspace without re-clicking
│   ├── settings.ts             # the font scale and the auto-merge switch, set and put back
│   ├── settings-hub.ts         # mockup 17's hub: what it says, the planes beneath each card, the rows no route gives, and the nine breakages (leg 26)
│   ├── receiver.ts             # the webhook receiver as a client: what it was sent, and the signature a delivery must carry (leg 26)
│   ├── chatops.ts              # mockup 19's page: what it says, the install the chain stands on, the seeded connection held and put back, and the four breakages (leg 30)
│   ├── slack.ts                # the Slack stub as a client, and Slack as an emitter: signed commands and button presses (leg 30)
│   ├── live-slice.ts           # the live slice's seeded workspace, its fixtures' addresses, the fixture key set at test time, and the reads beneath the browser (leg 31)
│   ├── live-loop.ts            # the live loop's workspace made ready through its routes, the deployment switch, the queue and run reads, and waiting out a runner's reconnect (leg 34)
│   ├── rest.ts                 # a write on a context's behalf, and a restore that never throws
│   └── api.ts                  # scripted requests and their failure messages
├── fixtures/
│   ├── provider-stub/          # the provider leg 10 connects to, and really stops
│   ├── tracker-stub/           # the sandbox tracker legs 15 and 24 push to, and read back — the host leg 21 imports rules files from (repos/), and the PR `#504` leg 25 merges and annotates
│   ├── engine-tap/             # the wire between rest and the engine: forwards everything, remembers each estimate request (leg 21)
│   ├── webhook-receiver/       # an https endpoint that keeps what rest delivers to it, with a certificate made on first start (leg 26)
│   ├── slack-stub/             # the workspace rest posts to as Slack: Web API, response_urls, scripted failures (leg 30)
│   ├── farm-gateway/           # TLS in front of rest, forwarding the runner's client certificate (leg 16)
│   ├── runner-release/         # this checkout's agent release, for rest to serve (leg 16)
│   ├── runner-machine/         # the bare machine the copied enroll command is pasted into (leg 16)
│   ├── git-stub/               # the suite's git host: three fixture repositories, pushes to ouro/run-* only (legs 16, 31)
│   └── provider-fixture/       # the recorded provider: replays the live slice's exchange, names its harness (leg 31)
└── scripts/
    ├── run.sh                  # stack up (with the e2e compose override) → suite → down
    ├── verify-failure-modes.sh # #56 acceptance criterion 2
    ├── verify-containment.sh   # #647's spot-verify: planted offences must go red
    ├── verify-readability.sh   # #650's, at 150%: four offences, four probes
    ├── verify-settings.sh      # #496's: nine layers of the settings leg, each broken once
    └── verify-chatops.sh       # #545's: the Chat Ops chain's four layers, each broken once
```

### The three budgets

There are three gates here and they are timed separately, which is the one place this
directory's *the budget is one number* rule (§ *Adding a leg*) has an exception — argued
in [`playwright.readability.config.ts`](playwright.readability.config.ts) and
[`playwright.farm.config.ts`](playwright.farm.config.ts) rather than assumed:

| gate | budget | enforced by | what it answers |
|---|---|---|---|
| the smoke suite, every leg but 8 and 16 | 10 minutes | `SUITE_BUDGET_MS` | is the deployment the product? (#56) |
| the readability matrix, leg 8 | 3 minutes | `READABILITY_BUDGET_MS` | is it still usable at 150%? (#650) |
| the farm leg, leg 16 | 5 minutes | `FARM_BUDGET_MS` | does a real runner build a real checkout? (#2020) |

All three are `globalTimeout`s rather than sentences somebody measures. They are separate
because they are separate acceptance criteria owned by separate issues: folded into one
number, the first gate to grow would spend the other's allowance and neither issue's
criterion would still be checked. In CI they are steps of the same job, sharing one compose
stack — bringing the stack up is the expensive part, and `run.sh --keep` has already paid
for it.

The farm leg runs even when the smoke suite is red (#2020). Inside the suite its build test
came last, and a red run spent the ten minutes before it reported, so epic #239's gate never
got an answer. Run it locally against a kept stack with `scripts/run.sh --keep` then
`yarn farm`.

Five things in [`playwright.config.ts`](playwright.config.ts) are decisions rather than
defaults, and each is argued in that file: there is **no `webServer`** (what is under test
is the compose stack, and `docker compose up --wait` is a stronger definition of ready than
a port opening), the ten-minute budget is **enforced** by `globalTimeout` rather than
measured by hand, there are **no retries** (a gate that needs a second attempt is not
reporting on the system, and it is precisely the mechanism by which "each leg fails
meaningfully" quietly stops being true), there is **one worker**, and screenshot baselines
live in **one directory for the suite** with the platform in each name, because pixels are a
platform artefact.

The single worker is [#206](https://github.com/NobuData/ouroboros/issues/206)'s, and it is
the one of the five that changed. Every browser leg signs the **same seeded owner** into the
**same seeded workspace**, and three of them now write the reader's font scale — a row keyed
on the person. Run side by side they photograph each other's preference, which reads as flake
rather than as the ordering nobody declared: about one run in four went red, on a different
test each time. The same is true of every other row a leg arranges — the auto-merge switch, a
route's chain, an escalation rule — and the suite is scheduled to gain a dozen more legs that
will each want to arrange them. Forty seconds serial against twelve parallel, inside a
ten-minute budget, is the whole of the cost.

### Screenshot baselines

Leg 6 diffs the dashboard in both palettes. Baselines are Linux's — what CI renders — and
Playwright refuses a comparison it has no baseline for rather than silently recording one,
which is what makes the first run on a new page red instead of green:

```bash
yarn e2e specs/dashboard.spec.ts --update-snapshots   # record, then read the diff before committing
```

The first baselines were recorded by #647, in the change that unparked the leg — a
signed-in dashboard is what recording one needs, and § *Signing in* is how the suite got
one. Both palettes live in `specs/__screenshots__/`, masked where the seeded group's prose
explains.

Leg 8 adds twelve more under `specs/__screenshots__/readability/`, named
`<page>-<scale>-<theme>-chromium-linux.png`. Same rules, one more axis. Since #496 the settings hub
is the matrix's third page — six more, `settings-<scale>-<theme>`, masked where leg 26's own pair is.

In CI the matrix runs only after the smoke suite passes, so while the smoke suite is red its
baselines can be neither checked nor re-recorded from CI's own renders. Since #2108 a dispatch can
run the matrix alone against a freshly built stack, skipping every other leg:

```bash
gh workflow run e2e.yml --ref <branch> -f readability-only=true
```

Take the `*-actual.png` files from the run's `e2e-report` artefact
(`test-results/readability/`) as the new baselines. The dark expectation of each pair runs only
once the light one passes, so a full re-record takes two dispatches.

Legs 9, 10 and 11 add pairs, taken through a **larger window** than the suite's Desktop
Chrome: `PARITY_WINDOW` in [`specs/routing.spec.ts`](specs/routing.spec.ts) is 1920 × 2200,
[`specs/providers.spec.ts`](specs/providers.spec.ts)'s is 1920 × 1800 and
[`specs/issues.spec.ts`](specs/issues.spec.ts)'s is 1920 × 1700 — two pairs there, the seeded
backlog with `#485` checked and open, and the personal workspace's guidance —
and the routing file says why. The short version is that the shell's pane is the only scroll
container, so an element screenshot of a `<main>` taller than the viewport cannot reveal what
is below the fold — it records the tail as bare ground, which is how the first recording of
this pair lost two of the five cards it was meant to be comparing. Giving the window the
page's own height makes the pane not scroll, and the leg asserts that it does not, so a page
that outgrows the window turns red rather than being quietly cropped.

Leg 16's pair is the whole page through a 1920 × 1700 window, asserted not to scroll, and masks the
three things the seed wrote relative to the moment it migrated: the LIVE card's elapsed time, and the
two places `forge-03`'s age is printed (`offline · 2h` on the first tile, *last seen 2h ago* on its
row). The words around them are asserted as text, as patterns, for the same reason. What the pair
*does* photograph is the point of it — all five status archetypes on one table, which is only still
true on a running stack because the seed's live heartbeats are dated ahead.

Leg 18's pair is the whole console of the seeded **merged** run `#474` through a 1920 × 1400
window, and it needs no mask: every figure on a finished run is final — the elapsed is its cycle
(`11m 00s`), the pull request is `#512`, and nothing ticks. That is the point of photographing it.

Leg 19's pairs are four. `test-results-running-{light,dark}` is the whole page of the seeded `#482`,
Build 3, through a 1920 × 2400 window, with **three masks** — the lag banner's headline, the
attempt cards' times and the timeline's `started` caption — because each prints an instant the seed
wrote relative to the moment it migrated. The browser's clock is moved three minutes on first, so
the banner is always there and the layout under it never depends on how old the stack is.
`test-results-empty`, `test-results-missing` and `test-results-parse-warning` need none.

Leg 20's pairs are nine. `pr-verification-{light,dark}` is the whole page of the seeded `#514`
through a 1920 × 3200 window, with **two masks** — the strip's step labels and every `<time>` —
because each prints an instant the seed wrote relative to the moment it migrated. Its sync-lag
banner needs none: the seeded PR has never been synced, so the banner claims no time. The other
eight are of one region each, so a change to a card they are not about moves none of them:
`-merged`, `-closed`, `-disarmed` and `-toctou` are the state banner (`-merged` masks its merge
time), `-blocked-head` and `-blocked-gates` the head and the gates card of a blocked PR,
`-member-gates` the gates card as a member reads a waiting review, and `-sync-lag` the lag banner
with its headline masked, since it names the day the leg ran.

Leg 21's pairs are three. `knowledge-cold-{light,dark}` is the whole page of a workspace with no
knowledge — the five empty states and both repositories' `repo-map` pending — and
`knowledge-{light,dark}` the whole seeded page, each through a 1920 × 3200 window.
**Three masks**, each over an age the seed wrote relative to the moment it migrated: the skills
table's Updated cells that print one (the required and the generated rows' tags stay in view),
the facts' source lines, and the environment recipe's version line. `knowledge-maps-{light,dark}`
is the maps list alone, with one map pending and one failed side by side — the criterion that the
two are visually distinct, as a picture — masking the failed row's sentence, which says how long
ago it failed.

Leg 23's pairs are twelve. `analyzer-{strip,chart,process,workflow,tickets,measured,how}-{light,dark}`
are mockup 18's seven regions, each photographed alone through a 1680 × 1050 window — wide enough
that the chart is drawn whole rather than scrolled inside its card. **The calendar is pinned
rather than masked**: the seed dates everything from the day it ran, and a chip's width and row
follow from its date's text, so today's chart and tomorrow's are different pictures and no mask
would hold them together. For these pictures only, the page's answer has its UTC days moved so
the seed day reads as the mockup's (`onMockupDay`) — the chips are *May 18*, *Jun 22* and
*Jul 30*, the two measurements *Jul 2* and *Jul 9* — and the test beside it asserts the real
dates as text. **Two masks**: the strip's *Last run* (measured against the clock) and the pool
move's confidence (84 or 85 by the seed's weekday). `analyzer-insufficient-{light,dark}` is the
panel for a repository with no build, unmasked; `analyzer-never-run-{light,dark}` the same panel
with its call to action, masking the count; and `analyzer-{running,failed,budget}-{light,dark}`
the progress panel in each of those endings, masking the one line that says how long ago the
last finished analysis was.

Leg 25's pair, `inbox-{light,dark}`, is the whole seeded inbox through a 1440 × 2400 window the
leg asserts does not scroll, with **five masks** — the cards' ages, the snoozed card's age,
countdown and wake time, and the resolved list's times — each an instant the seed wrote relative to
the moment it migrated, or the moment the sweeper settled the seed's claim-waiver card. **It is not
recorded yet**, as leg 22's are not: it needs a cold stack, which is the next recording's step 1.
It has leg 6's kind of calendar precondition too: on a **Monday** the seed's clamp puts the week's
eleven answers on today (its header says so), and *Resolved today* draws more rows than the pair —
record and verify on any other day.

Leg 28's pairs are seven: `research-{head,composer,tools,watch,brief,pipeline,investigations}-{light,dark}`,
mockup 22's regions each photographed alone through a 1440 × 1100 window, **unmasked** — nothing
the page prints is measured against the clock (a tool's latency is in its dot's tooltip, not on the
card). They are of the seeded page with the gateway notice above the grid, which is every stack's
page until #235; that issue re-records `head` and `composer`.

Leg 30's pair is one: `chatops-{light,dark}` — the seeded Chat Ops page whole, through a
1440 × 2200 window, with the mirror's own scroller let grow to its content for the photograph (a
mask is painted at an element's layout box even where a scroller clips it). Masked: when the
token was verified, the mirror's freshness, the seed's clock times and day rules, and how long
the open question has waited. The strip's *3 scopes missing* is the seed's own grant.

Leg 29's pairs are two: `copilot-safety-{light,dark}` and `copilot-safety-mechanism-{light,dark}` —
the safety strip alone, closed and with **Simulated writes**' mechanism open, through the leg's
1440 × 1000 window, **unmasked**: everything on the card is the harness's configuration, none of it
measured against the clock. A harness that changes a tool's name or a path re-records the second
pair, which is the point of photographing it.

Leg 26 records five pairs. `settings-{light,dark}` and `settings-member-{light,dark}` are the whole
hub through a 1440 × 3600 window the leg asserts does not scroll — an owner's and a member's — and
they share one stylesheet, argued region by region in
[`support/settings-hub.ts`](support/settings-hub.ts)'s `steadyHub`: the hub draws every other
plane's *present* state, so its ages, its policy version tag, its audit rows, the SIEM row's health
and the two tiles composed from moving planes are facts about when the picture was taken. They are
taken out of sight rather than masked, because several of them change **size** as well as content
— a tile gains a reason line, the SIEM sentence wraps — and a mask is only as wide as what it
covers. Recorded on a used stack and verified on a cold one, the pairs are the same.
`settings-paused-banner-{light,dark}` and `settings-paused-danger-{light,dark}` are the shell's
banner and the Danger zone card while the workspace is paused (the card masks *Paused since …*), and
`settings-pending-delete-{light,dark}` is the recovery screen, full page, masking the countdown and
the date its lead names, with the owner's list of other workspaces taken out of the layout (every
run of the leg adds a row to it). The recovery screen has no account menu, so its palette is
written where the UI stores the reader's choice and the screen reloaded.

Leg 12's pair is of the **canvas region alone** rather than the page —
`studio-canvas-{light,dark}` in [`specs/studio.spec.ts`](specs/studio.spec.ts), through a
1920 × 1400 window the leg asserts the canvas fits whole. The studio's head says *Last edited 2h
ago*, measured from a draft stamp that moves with the clock, and the canvas is what #149's
parity criterion is about. The pair draws **no accent path**: the mockup's four accent edges are
an execution path, and nothing on the page draws one until S.6's dry run
([#152](https://github.com/NobuData/ouroboros/issues/152)), which re-records the pair. S.5
([#151](https://github.com/NobuData/ouroboros/issues/151)) last re-recorded it, with the toolbar's editing
controls (**Undo**, **Redo**, a live **Add stage ▾**), the mockup's whole hint, and the narrower canvas
S.4's inspector track leaves (#150 had not re-recorded it). A selected stage shows no connection dots,
because they appear only under the pointer, so *Implement* still wears the mockup's `.sel` picture.

#### Refreshing them

A baseline nobody can refresh becomes a suite somebody disables, so the procedure is written
down rather than remembered. It has one precondition and it is the one that actually catches
people out.

**The seed must be fresh.** `R__dev_seed_dashboard.sql` dates its rows relative to `now()`,
so a database volume that has been up for a week has an empty *7 days* window — the stat
tiles read `0`, the pulse card's rates move, and baselines recorded against it are baselines
of a stale fixture that CI, which always starts cold, will never reproduce. Recording begins
by throwing the volume away:

```bash
# 1. A cold stack on a fresh volume — `-v` is the load-bearing flag.
docker compose --profile full down -v --remove-orphans
docker compose -f docker-compose.yml -f docker-compose.e2e.yml --profile full up --build --wait -d

# 2. Record. Delete first: --update-snapshots rewrites what it compares, but it will not
#    notice a baseline whose test no longer exists, and a stale file is invisible forever.
cd tests/e2e
rm -rf specs/__screenshots__/readability
yarn readability --update-snapshots

# 3. Verify, twice. The first run proves the baselines match the pages they came from; the
#    second proves they are stable rather than a lucky frame.
yarn readability
yarn readability

# 4. Read the diff before committing. `git diff --stat` says which images moved; open the
#    ones that did and satisfy yourself the change is the one you made. A screenshot suite
#    is only worth its disk if somebody looks.
git status --short specs/__screenshots__
```

Legs 6, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21 and 23's pairs refresh the same way with `yarn e2e specs/dashboard.spec.ts
--update-snapshots` — or `specs/routing.spec.ts`, `specs/providers.spec.ts`,
`specs/issues.spec.ts`, `specs/studio.spec.ts`, `specs/code-editor.spec.ts`,
`specs/registry.spec.ts`, `specs/planning.spec.ts`, `specs/farm.spec.ts`, `specs/runs.spec.ts`,
`specs/run-console.spec.ts`, `specs/test-results.spec.ts`, `specs/pr-verification.spec.ts`,
`specs/knowledge.spec.ts` or `specs/analyzer.spec.ts` — at step 2. The precondition is the same,
and it is the same seed.

**Leg 20's pairs need a cold volume, as leg 15's do**, for the reason its section gives: its last
test changes the seeded PR for good, and every pair before it photographs that PR as the seed left
it. **Leg 21's do too**: its chain imports into the seeded workspace and its refused generation
is recorded in the cold one, and all three pairs photograph those workspaces as the seed left
them. **Leg 23's do too**: its writers apply, draft, dismiss and analyse for good, and every pair
is of the page before any of that — the seeded run, six open suggestions, four drafts unpushed.

**Leg 15's pair has one more precondition, and it is the same volume rule its whole file lives
under.** The parity group asserts the seeded OTA batch *before* it has been pushed, so the pair
must be recorded on a volume the chain has not yet run against — which is to say, immediately
after step 1 above. Recording it on a stack that has already run the suite photographs a batch
somebody has pushed.

**Leg 11 makes the fresh volume a precondition of a green run, not only of a recording.**
Two of its writes have no undo on the API — the queue row it creates (`GET /api/v1/queue`
is deliberately read-only) and the estimate version it produces (versions are append-only)
— and the tenants leg's rule applies: the leg does not pretend to clean up. The version is
made harmless by choice of issue (`support/issues.ts` § re-estimate: the rule engine
reproduces `#487`'s seeded row, so the table's parity survives it); the queue row cannot be.
A second run against the same volume finds `#484` already queued and the dashboard's
*Queued issues* at thirteen, and both that leg and leg 6 are red at parity **by design**
until `docker compose down -v`. `scripts/run.sh` keeps the volume on purpose (its header
says why), so a developer re-running it starts with step 1 above; CI always starts cold.

Leg 10's pair masks one thing, and it is worth knowing why before re-recording: each card's
meta row ends in a **relative** time. `R__dev_seed_providers.sql` writes `last_used_at` as
`now() - interval`, and that `now()` is *migration* time — so the same card reads *last used
3m ago* on a stack that has just come up and *1h 13m ago* an hour later. The row is masked
rather than the clock pinned; its stable half, `Added by Ken Suenobu · 2026-06-12`, is
asserted as text elsewhere in the leg.

Leg 6's pair has **one more precondition, and it is a clock.**
`R__dev_seed_dashboard.sql` dates its merged runs relative to `now()`, and the page head's
second sentence counts what merged *since midnight UTC* — so a stack seeded in the first
three quarters of an hour after UTC midnight has nothing to count, the sentence collapses
from two lines to one, and every card below it moves up twenty-odd pixels. That seed's own
header says as much: *a stack brought up at 00:05 has no morning to have merged six things
in*. It is not a regression and it is not something to re-record over — record and verify
outside that window, as CI's 03:17 schedule always does.

**Baselines are Linux's.** A refresh recorded on macOS will be rejected by CI for a reason
that is not a regression; the platform is in every filename so this is visible rather than
mysterious.

This procedure was exercised once when #650 landed, which is how the stale-seed precondition
came to be written down: the first recording of the matrix was made against a week-old
volume and produced a dashboard reading zeroes.

### The digest email's client profiles

Not a leg: it needs no stack. `yarn email` ([#440](https://github.com/NobuData/ouroboros/issues/440))
renders the weekly Insights email — the HTML part `ouroboros-rest` actually sends, read from its
golden file `src/modules/insights/digest/digest.golden.json` — under four **client profiles** and
compares each with a committed baseline in `email/__screenshots__/`:

| Project | What it emulates |
| ------- | ---------------- |
| `desktop-600` | a desktop client's reading pane, 600 px wide |
| `mobile-360` | a phone, 360 px wide |
| `dark-scheme` | a client in dark mode; the mail declares itself light and must stay as drawn |
| `style-stripped` | a client that removes `<style>` blocks, leaving only inline styles |

These are Chromium emulating things mail clients do to a message. They are not Outlook, Gmail
or Apple Mail, and a green run does not say the mail is right in those — it says the layout
survives a narrow pane, a dark scheme and a stripped stylesheet, in each of the digest's four
states (priced, partly priced, unpriced, empty). Each profile also asserts that nothing overflows
sideways, that nothing is fetched, and that every colour is a light token from
`docs/design/tokens.css`.

The text is drawn in Liberation Sans for the camera: the mail asks for the reader's system
font, which differs per machine, and a baseline of that would be a baseline of the machine.

```bash
yarn email                      # compare
yarn email --update-snapshots   # after the renderer changed: regenerate the golden first, in
                                # ouroboros-rest: OURO_UPDATE_GOLDENS=1 yarn jest src/modules/insights/digest/digest.render
```

The nightly workflow runs it before the stack is built.

### Adding a leg

This suite is scheduled to grow. Every mockup roadmap amends a leg into
[#56](https://github.com/NobuData/ouroboros/issues/56) — the dashboard leg in
[#88](https://github.com/NobuData/ouroboros/issues/88) was the first, the issues leg in
[#121](https://github.com/NobuData/ouroboros/issues/121), the studio's in
[#149](https://github.com/NobuData/ouroboros/issues/149) the latest (S.8,
[#154](https://github.com/NobuData/ouroboros/issues/154), extends it), and a dozen more — each with a
stated runtime budget of its own. Two rules keep that from becoming a suite nobody can run:

1. **The budget is one number.** `SUITE_BUDGET_MS` in `support/stack.ts` is the total, and
   the runner enforces it. A leg that does not fit is a leg that has to be made cheaper, not
   a number to raise quietly. Leg 6's own stated allowance is **two minutes**, which fits
   inside the ten with room to spare, so the total did not move.

   Leg 15's stated allowance is **three minutes** — the largest of any leg, because it is the
   only one that waits on the engine twice and on two sync cycles. `SUITE_BUDGET_MS` did not
   move for it either, and that is the rule rather than an observation: if the total overruns
   once this leg is in, the leg is what has to become cheaper. Its chain is a single `slow()`
   test, which raises that test's own timeout and leaves the suite's number alone.

   Leg 16's stated allowance is **three minutes** too, and it spends about half of it: the chain
   is one `slow()` test of roughly a minute, most of which is the product's own clock — a
   ten-second heartbeat waited on twice, and the thirty-two-second presence threshold waited on
   once. None of those can be hurried without ceasing to be what is under test, which is why the
   chain is a single traversal rather than four tests that would each pay for an enrolment.
   Building the agent release and the machine's image is `run.sh`'s time, not the suite's.
   The build test (#991) is the one other enrolment the leg pays for — about a minute, most of it
   the same heartbeat and the dispatcher's five-second tick — and the leg still fits its three.

   Leg 27's stated allowance is **three minutes**, and its chain is one `slow()` test of about
   two: two sync cycles, one estimate through the engine, the simulated driver's scripted two and
   a half minutes compressed twenty-fold, and the regression's two polls. The connect, the
   enablement and the template selection are seconds each. `SUITE_BUDGET_MS` did not move.

   Leg 28's stated allowance is **three minutes** and it spends about forty-five seconds: nothing
   in it waits on a model, and its longest wait is one ten-second pass of the watch's scheduler.
   The four parked chains are where the rest of the allowance goes when #235 and #991 land.
   `SUITE_BUDGET_MS` did not move.

   Leg 29's stated allowance is **four minutes** and it spends about ten seconds: nothing that
   runs waits on a model. The parked chain is where the allowance goes when #235 lands — two dry
   runs and a promote, as a single `slow()` test. `SUITE_BUDGET_MS` did not move.

   Leg 30's stated allowance is **three minutes** and it spends about two: the seeded page in
   six seconds, and a chain that waits on two simulated loops, the dispatcher's five-second tick
   and a six-second escalation window. `SUITE_BUDGET_MS` did not move.

   Leg 8 is the exception that proves the rule and is allowed to be one for a stated
   reason: its runtime *is* an acceptance criterion of a different issue, so it has a
   config, a budget and a CI step of its own rather than three minutes of #56's ten (§ *The
   three budgets*). Leg 16 is the second (#2020): its build test is epic #239's gate, and a
   red suite starved it before it could answer. That is the bar for another number — a leg
   with its own gate to answer for, not a leg that turned out to be slow.
2. **A new leg brings its failure mode.** Add the pair to
   `scripts/verify-failure-modes.sh` — or, for a leg whose subject is CSS rather than a
   service, a plant to `support/plants.ts` and a step to the matching `verify-*.sh`. A leg
   that has never been seen to fail is a leg that has never been shown to assert anything.

   A pair whose leg is **parked** is registered anyway and reports itself as parked — not as
   a pass, which would claim it had been shown to fail, and not as a failure, which would
   turn the nightly job red for a decision somebody made on purpose. Leaving it out until
   the leg runs is how a leg ships with no failure mode at all.

## Related issues

- [#56](https://github.com/NobuData/ouroboros/issues/56) — this suite, and the MVP exit gate
- [#55](https://github.com/NobuData/ouroboros/issues/55) — the compose stack it runs against
- [#23](https://github.com/NobuData/ouroboros/issues/23) — the development seed it asserts against
- [#29](https://github.com/NobuData/ouroboros/issues/29) — the two probes leg 5 tells apart
- [#703](https://github.com/NobuData/ouroboros/issues/703) — database-backed sessions, which parked this suite's sign-in
- [#15](https://github.com/NobuData/ouroboros/issues/15) — the icon `<link>` tags leg 1 cannot assert yet
- [#88](https://github.com/NobuData/ouroboros/issues/88) — leg 6, the dashboard, and the mockup 02 roadmap's MVP gate
- [#68](https://github.com/NobuData/ouroboros/issues/68) — the dashboard seed leg 6 asserts against
- [#647](https://github.com/NobuData/ouroboros/issues/647) — leg 7, the shell's containment, and the compose override that unparked sign-in
- [#650](https://github.com/NobuData/ouroboros/issues/650) — leg 8, the readability matrix and the 150% audit
- [#649](https://github.com/NobuData/ouroboros/issues/649) — the font-size preference legs 7 and 8 drive
- [#206](https://github.com/NobuData/ouroboros/issues/206) — leg 9, routing, and the mockup 06 roadmap's MVP gate
- [#192](https://github.com/NobuData/ouroboros/issues/192) — the routing seed leg 9 asserts against
- [#196](https://github.com/NobuData/ouroboros/issues/196) — the provider health sweep leg 9 asks the stack to slow down
- [#233](https://github.com/NobuData/ouroboros/issues/233) — leg 10, providers, and the mockup 07 roadmap's MVP gate
- [#221](https://github.com/NobuData/ouroboros/issues/221) — the providers seed leg 10 asserts against
- [#223](https://github.com/NobuData/ouroboros/issues/223) — the credential lifecycle leg 10 certifies end to end
- [#121](https://github.com/NobuData/ouroboros/issues/121) — leg 11, issues, and the mockup 03 roadmap's MVP gate
- [#103](https://github.com/NobuData/ouroboros/issues/103) — the intake seed leg 11 asserts against
- [#112](https://github.com/NobuData/ouroboros/issues/112) — the queue write leg 11 follows onto the dashboard
- [#108](https://github.com/NobuData/ouroboros/issues/108) — the re-estimation leg 11 drives through the engine
- [#107](https://github.com/NobuData/ouroboros/issues/107) — the recovery sweep leg 11 asks the stack to hold still
- [#149](https://github.com/NobuData/ouroboros/issues/149) — leg 12, the studio canvas in mockup 04's visual language
- [#154](https://github.com/NobuData/ouroboros/issues/154) — S.8, the studio leg's extension: editing, publish, the dry-run highlight, the member view
- [#597](https://github.com/NobuData/ouroboros/issues/597) — leg 14, the model registry, and the mockup 21 roadmap's MVP gate
- [#582](https://github.com/NobuData/ouroboros/issues/582) — the registry seed leg 14 asserts against
- [#288](https://github.com/NobuData/ouroboros/issues/288) — leg 15, planning, and the mockup 09 roadmap's MVP gate
- [#275](https://github.com/NobuData/ouroboros/issues/275) — the planning seed leg 15 asserts against
- [#279](https://github.com/NobuData/ouroboros/issues/279) — the push service leg 15 drives into the sandbox tracker
- [#280](https://github.com/NobuData/ouroboros/issues/280) — the planning API the chain is pressed through
- [#112](https://github.com/NobuData/ouroboros/issues/112) — the queue write leg 15's small tickets land in, again
- [#262](https://github.com/NobuData/ouroboros/issues/262) — leg 16, the build farm, and the mockup 08 roadmap's MVP gate
- [#249](https://github.com/NobuData/ouroboros/issues/249) — the farm seed leg 16 asserts against
- [#248](https://github.com/NobuData/ouroboros/issues/248) — the installer and release leg 16 pastes and downloads
- [#251](https://github.com/NobuData/ouroboros/issues/251) — the agent gateway and the presence sweep leg 16 holds to their word
- [#991](https://github.com/NobuData/ouroboros/issues/991) — agent source checkout, which un-parks leg 16's build test
- [#310](https://github.com/NobuData/ouroboros/issues/310) — leg 17, the run console's pause, abort and take-over
- [#311](https://github.com/NobuData/ouroboros/issues/311) — leg 17's stage timeline
- [#312](https://github.com/NobuData/ouroboros/issues/312) — leg 17's agent transcript and steering
- [#313](https://github.com/NobuData/ouroboros/issues/313) — leg 17's changes, resources and guardrails cards
- [#314](https://github.com/NobuData/ouroboros/issues/314) — leg 18, the run console's states and the Run Console MVP gate
- [#342](https://github.com/NobuData/ouroboros/issues/342) — leg 19, the test-results page's states; its live chain is parked
- [#340](https://github.com/NobuData/ouroboros/issues/340) — the Mark & Route card, and leg 19's tests of it
- [#265](https://github.com/NobuData/ouroboros/issues/265) — the build-stage integration that un-parks leg 19's live chain
- [#370](https://github.com/NobuData/ouroboros/issues/370) — leg 20, the PR verification page's states and the TOCTOU assertion; its live chain is parked
- [#360](https://github.com/NobuData/ouroboros/issues/360) — the merge executor and its re-check, which leg 20's TOCTOU test holds to its word
- [#358](https://github.com/NobuData/ouroboros/issues/358) — the gate engine leg 20 turns a gate red through
- [#375](https://github.com/NobuData/ouroboros/issues/375) — loop-created PRs, whose run linking is one of the things that un-parks leg 20's live chain
- [#422](https://github.com/NobuData/ouroboros/issues/422) — leg 21, the knowledge page's states and the Knowledge MVP gate
- [#521](https://github.com/NobuData/ouroboros/issues/521) — leg 23's states, screenshots and chain, and the Build Analyzer MVP gate
- [#518](https://github.com/NobuData/ouroboros/issues/518), [#519](https://github.com/NobuData/ouroboros/issues/519), [#520](https://github.com/NobuData/ouroboros/issues/520) — the cards legs 23 and 24 were built up from
- [#509](https://github.com/NobuData/ouroboros/issues/509) — the analyzer seed leg 23's parity asserts against, and whose planted shifts its real run reproduces
- [#409](https://github.com/NobuData/ouroboros/issues/409) — the knowledge seed leg 21's parity asserts against
- [#413](https://github.com/NobuData/ouroboros/issues/413) — the rules-file import leg 21's chain begins with
- [#414](https://github.com/NobuData/ouroboros/issues/414) — context assembly, whose manifest leg 21 follows a fact through
- [#105](https://github.com/NobuData/ouroboros/issues/105) — the estimator, whose request leg 21 reads off the wire
- [#415](https://github.com/NobuData/ouroboros/issues/415) — playbooks and the repo-map generator leg 21 launches and refuses
- [#470](https://github.com/NobuData/ouroboros/issues/470) — leg 25, the Needs-You inbox's states, its answer chains and the inbox MVP gate
- [#466](https://github.com/NobuData/ouroboros/issues/466), [#467](https://github.com/NobuData/ouroboros/issues/467), [#468](https://github.com/NobuData/ouroboros/issues/468), [#469](https://github.com/NobuData/ouroboros/issues/469) — the frame, the decision cards, inbox zero and the side column leg 25 drives
- [#460](https://github.com/NobuData/ouroboros/issues/460) — the inbox seed leg 25's parity and stat card assert against
- [#496](https://github.com/NobuData/ouroboros/issues/496) — leg 26, the settings hub's cards on the planes they govern, and the Settings MVP gate
- [#491](https://github.com/NobuData/ouroboros/issues/491), [#492](https://github.com/NobuData/ouroboros/issues/492), [#493](https://github.com/NobuData/ouroboros/issues/493), [#494](https://github.com/NobuData/ouroboros/issues/494), [#495](https://github.com/NobuData/ouroboros/issues/495) — the frame and the cards leg 26 drives
- [#484](https://github.com/NobuData/ouroboros/issues/484) — the settings seed leg 26 starts from
- [#487](https://github.com/NobuData/ouroboros/issues/487) — outbound webhooks, whose URL policy is why leg 26's receiver speaks TLS
- [#489](https://github.com/NobuData/ouroboros/issues/489) — the workspace lifecycle leg 26 pauses, deletes and restores through
- [#490](https://github.com/NobuData/ouroboros/issues/490) — the governance harness, where the purge leg 26 does not wait for is asserted
- [#634](https://github.com/NobuData/ouroboros/issues/634) — leg 28, the Research page's citations, export, pipeline, guards, hand-off and watch, and the Research MVP gate
- [#627](https://github.com/NobuData/ouroboros/issues/627)–[#633](https://github.com/NobuData/ouroboros/issues/633) — the frame, the cards and the states leg 28 drives
- [#613](https://github.com/NobuData/ouroboros/issues/613) — the research seed leg 28's parity asserts against
- [#235](https://github.com/NobuData/ouroboros/issues/235) — the invocation gateway, which un-parks three of leg 28's chains
- [#991](https://github.com/NobuData/ouroboros/issues/991) — runner source checkout, which un-parks the bisect half of leg 28's watch chain
- [#545](https://github.com/NobuData/ouroboros/issues/545) — leg 30, the Chat Ops page's states and the install → publish → answer → command → escalation chain, and the Chat Ops MVP gate
- [#541](https://github.com/NobuData/ouroboros/issues/541)–[#544](https://github.com/NobuData/ouroboros/issues/544) — the page leg 30 reads; [#534](https://github.com/NobuData/ouroboros/issues/534) — its seed; [#540](https://github.com/NobuData/ouroboros/issues/540) — the harness its Slack stub is the container of
- [#569](https://github.com/NobuData/ouroboros/issues/569) — leg 29, the Copilot page's safety strip, states and shell, and the Workflow Copilot MVP gate
- [#565](https://github.com/NobuData/ouroboros/issues/565)–[#568](https://github.com/NobuData/ouroboros/issues/568) — the frame and the cards leg 29 drives
- [#558](https://github.com/NobuData/ouroboros/issues/558) — the copilot seed leg 29 asserts against
- [#1748](https://github.com/NobuData/ouroboros/issues/1748) — the seeded copilot route; [#1744](https://github.com/NobuData/ouroboros/issues/1744) — the blank-draft fix, which with #235 un-parks leg 29's chain
- [#306](https://github.com/NobuData/ouroboros/issues/306) — the control queue leg 17's presses travel through
- [#307](https://github.com/NobuData/ouroboros/issues/307) — the run simulator that acknowledges them
