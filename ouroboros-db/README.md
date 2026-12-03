# ouroboros-db

> **Status:** the Flyway project is complete.
> [#10](https://github.com/NobuData/ouroboros/issues/10) added `migrations/` and the
> repo-root compose stack that applies it;
> [#19](https://github.com/NobuData/ouroboros/issues/19) added
> [`flyway.toml`](flyway.toml) — where every setting now lives, for the stack and for a
> hand-run migration alike — the [`scripts/`](scripts) commands, and
> [`tests/`](tests). The tenancy tables themselves start at `V001`
> ([#20](https://github.com/NobuData/ouroboros/issues/20) onwards) — `V001` (tenants and
> domains), `V002` (users, identities and membership) and `V003` (GitHub enablement) have
> all landed, and [`tests/constraints.sql`](tests/constraints.sql) asserts what they
> enforce. `V004` ([#706](https://github.com/NobuData/ouroboros/issues/706)) adds
> BetterAuth's four core tables and back-fills them from `V002` — see
> [The two generations of user table](#the-two-generations-of-user-table), and note that
> `"user"` is quoted everywhere because it is a reserved word. `V005`
> ([#707](https://github.com/NobuData/ouroboros/issues/707)) adds the organization
> plugin's `organization`, `member` and `invitation`, and the column that makes tenancy
> server state — see [The tenant pointer](#the-tenant-pointer). `V006`
> ([#708](https://github.com/NobuData/ouroboros/issues/708)) is the cut-over: it moves
> the tenancy rows into those tables, re-parents `tenant_domains` and `github_orgs`
> onto `organization_id`, and **drops `tenants`, `tenant_members`, `users` and
> `user_identities`** — see
> [The two generations of user table](#the-two-generations-of-user-table) for why that
> chapter is closed, and [`tests/rehearsal/`](tests/rehearsal) for the standing
> rehearsal `ci/db` runs it through.
> [#23](https://github.com/NobuData/ouroboros/issues/23) added the dev seed —
> [`migrations/R__dev_seed.sql`](migrations/R__dev_seed.sql), the demo workspace every
> mockup is drawn around, in a development database and nowhere else. And
> [#24](https://github.com/NobuData/ouroboros/issues/24) turned all of that into a gate:
> `ci/db` now starts a throwaway PostgreSQL on every pull request, migrates it from
> empty, validates it, and runs both `.sql` suites against the result — see
> [Continuous integration](#continuous-integration). What that pass proves is now also
> what ships: [`Dockerfile`](Dockerfile) is this module as a one-shot migration task, and
> `publish/db` pushes it once `ci/db` is green on `main` — see [The image](#the-image).
> Five product tables have landed on that base since the cut-over: `V007`
> ([#649](https://github.com/NobuData/ouroboros/issues/649)) adds `user_preferences`, the
> per-person font scale, and `V008`
> ([#64](https://github.com/NobuData/ouroboros/issues/64)), `V009`
> ([#65](https://github.com/NobuData/ouroboros/issues/65)), `V010`
> ([#66](https://github.com/NobuData/ouroboros/issues/66)) and `V011`
> ([#67](https://github.com/NobuData/ouroboros/issues/67)) add the whole of the
> **dashboard read-model** — `runs`, the entity mockup 02's stat row, *Active loops*
> and *Recently closed* cards are all views over, `queue_items`, the ordered queue behind
> *Up next in queue* and the *Queued issues* estimate, `token_usage`, the append-only
> spend ledger behind *Token spend · today* (with `token_usage_daily`, this schema's first
> view), and `workspace_settings`, the org-scoped home of the **Auto-merge when checks
> pass** switch — the page's only *write*, read through
> `workspace_settings_effective`. Each carries its own section in
> [`tests/constraints.sql`](tests/constraints.sql). With all four in place,
> [#68](https://github.com/NobuData/ouroboros/issues/68) fills them:
> [`migrations/R__dev_seed_dashboard.sql`](migrations/R__dev_seed_dashboard.sql) is
> **mockup 02 as rows** — every figure that screen renders, reproduced from data rather
> than asserted by a mock — and the personal workspace deliberately left empty as the
> zero-state fixture. See [The development seed](#the-development-seed).
> `V012` ([#580](https://github.com/NobuData/ouroboros/issues/580)) opens the **model
> registry** with `model_prices`, the pricing catalog mockup 21's `$ per 1M in·out`
> column is rendered from — and the first migration that ships *product* rows rather than
> dev-only ones:
> [`migrations/R__model_price_catalog.sql`](migrations/R__model_price_catalog.sql) applies
> a vendored, pinned snapshot of upstream prices in every environment, development and
> production alike. See [The bundled price catalog](#the-bundled-price-catalog).
> `V014` ([#99](https://github.com/NobuData/ouroboros/issues/99)) opens the **intake**
> read-model with `github_issues`, the mirror mockup 03's backlog table and detail panel
> are rendered from, and the per-repo sync cursor the incremental poller writes onto
> `github_repos`. It is the one migration that reads as a table you could let somebody
> edit and is not: decision **K3** makes it a *cache* whose source of truth is GitHub, and
> its header says so at the top for the reader who arrives with an `update` in mind. It is
> also the one migration that takes an extension — `pg_trgm`, so the backlog's search box
> is an index scan rather than a scan of every title; the header argues why `V001`'s
> no-extensions posture does not reach it.
> `V015` ([#189](https://github.com/NobuData/ouroboros/issues/189)) opens the **routing**
> domain with `provider_connections` and `model_aliases` — where a workspace's model
> providers are, and the names its routes are allowed to use. It is the one migration
> written for two roadmaps that have not started: decision **M2** makes it the shared
> foundation mockup 07 (*Providers & keys*) and mockup 21 (*Model registry*) will build
> their management UIs on, so the schema, its constraints and `ouroboros-rest`'s
> resolution accessors land here and every CRUD surface stays with them. Two of its
> rules are worth knowing before reading it: `model_aliases.model_id` is the **only**
> column in this schema where a raw provider model string may live (decision **M1**), and
> `provider_connections.credentials_encrypted` accepts an `ouro.v1.…` envelope and
> nothing else — so a plaintext API key cannot be stored in it by any writer.
> `V016` ([#190](https://github.com/NobuData/ouroboros/issues/190)) builds the routing
> matrix on top of it: `task_kinds`, `routes` and ordered `route_hops`. It is the one
> migration where **ordering is a correctness rule rather than a convention** — hop
> positions are unique *and* dense from 1, because `floor_hop_index` is a rule about a hop
> *number* and a chain that numbers itself 1, 2, 5 makes *"fail instead of degrading below
> fallback 2"* mean nothing. Both ordering rules are deferred to `commit`, so a drag-reorder
> is plain SQL with no ceremony in it; the header carries the transaction Z.2 is meant to
> inherit rather than reinvent. It is also where decision **M1** stops being a statement and
> becomes structural: a hop names a `model_aliases` row, and there is no column in any of
> the three tables a raw provider model string could be put in.
> `V018` ([#191](https://github.com/NobuData/ouroboros/issues/191)) finishes the routing
> foundation with `escalation_rules` — mockup 06's *"effort ≥ L → implement uses coder-max
> (max thinking)"* stored as a **structured predicate**, not as that sentence. `"when"` is
> the WF-P8 predicate grammar scoped to routing, `"then"` is one of exactly three route
> modifications, and `display` — the sentence the card prints — is a **stored generated
> column** derived from the pair, so a hand-written one is refused by PostgreSQL itself and
> the text can never drift from what the rule does. Both predicate columns are **domains**
> rather than table CHECKs, which is what puts the grammar's refusal *before* the
> derivation runs.
> `V019` ([#579](https://github.com/NobuData/ouroboros/issues/579)) opens the **model
> registry's management surface** by growing `V015`'s `model_aliases` rather than forking it
> — the enable switch, the **unbound** binding, and params that cannot lie. Three things
> arrive together and each is a rule the schema now holds rather than a service promising
> it: `enabled` is mockup 21's `On` switch and is neither provider health nor a delete;
> `provider_connection_id` becomes **nullable**, where null is an alias created ahead of its
> key; and a CHECK makes those two inseparable — `provider_connection_id is not null or
> enabled = false`, so an unbound alias can never be switched on and no service path can
> race past it. `params` stops being free-form and becomes a **closed vocabulary**
> (`thinking`, `token_budget`, `temperature`, `max_output`, `context_clamp`), joined by a
> `restrictions` document carrying the two registry-policy flags, because mockup 21's chips
> are *derived from* those documents and a derivation over free-form jsonb either drops what
> it cannot read or prints it raw. What this layer deliberately does **not** do is decide
> whether a well-formed param means anything for the bound model: that reads the adapter's
> schema and `provider_models`, neither of which a CHECK may look at, and it is CH.2's
> ([#585](https://github.com/NobuData/ouroboros/issues/585)).
> `V020` ([#192](https://github.com/NobuData/ouroboros/issues/192)) closes the routing
> foundation with the two facts a spend event had to carry before mockup 06's `$/run avg`
> and `p50 latency` columns could be *computed* rather than stored: `token_usage.task_kind`
> and `token_usage.latency_ms`. It is the smallest migration in the schema and the one that
> makes decision **M7** reachable — a ledger row already knew which *model* it paid for and
> never which *kind of work* it was doing, so a per-kind average had nothing to group by and
> a per-kind median had nothing to take the median of. Both columns are nullable and null is
> the load-bearing state: an aggregate over no rows is null, which renders the em-dash the
> rule requires rather than a `$0.00` and a `0.0s` nobody measured. `task_kind` is
> deliberately **text with no foreign key**, on `V008`'s decision **F8** precedent — a ledger
> records what happened, and retiring a task kind must not block, delete or rewrite the
> history routed under it. With it in place
> [`migrations/R__dev_seed_routing.sql`](migrations/R__dev_seed_routing.sql) is **mockup 06
> as rows** — seven aliases (eight since `V024`'s #582 drew mockup 21 over the same rows),
> eight kinds, their chains, three rules and the 370 routed calls every number on the screen
> is aggregated out of, with not one of those numbers stored anywhere. See
> [The development seed](#the-development-seed).
> `V021` ([#195](https://github.com/NobuData/ouroboros/issues/195)) adds the table `V016`
> anticipated in as many words — *"when versioned route configuration arrives it is history in
> a table of its own"*. Mockup 06's editing model is **staged**: edits accumulate in the
> browser and commit when somebody presses **Save routes**, and that press deserves a record,
> because *"somebody saved the routes at some point"* is not an answer to *"why did last
> Tuesday's runs go to the fallback provider"* — and it is the only answer `routes.updated_by`
> and `updated_at` can give, since both are overwritten by the next save. `route_revisions` is
> three facts and no more: an **actor** (`on delete set null`, so deleting the person does not
> delete the record of what they changed), a **stamp**, and a **diff** —
> `{routes: [{task_kind, changes: {<column>: {from, to}}}]}`, whose shape is CHECKed by
> `ouroboros.route_revision_diff_valid()` so that the audit log
> ([#26](https://github.com/NobuData/ouroboros/issues/26)) is not left reading a union of
> whatever four services happened to write. It is **history, not versions**: a revision records
> what changed rather than a copy of the route as it then stood, which is smaller, is the
> question anybody actually asks, and is why it names its routes by `task_kinds.name` and its
> hops by `model_aliases.alias` rather than by ids that may since have been repointed. Two
> consequences are structural rather than conventional: there is **no `updated_at`** and no
> touch trigger, because an event that can be edited is not one; and a save that changed
> nothing is **unstorable**, because `routes` and every `changes` must be non-empty — an audit
> trail whose rows mostly say *somebody pressed Save and nothing moved* is one nobody reads to
> the end.
> `V022` ([#225](https://github.com/NobuData/ouroboros/issues/225)) adds `audit_events` — and
> it is the one migration in this project that **lands somebody else's table**. Scaffolding
> [#26](https://github.com/NobuData/ouroboros/issues/26) specified it for the platform's audit
> log and is v2; AD.4 is MVP, because a page that reveals and rotates credentials while keeping
> no record of who did it fails its own stated security posture, and *"we'll add audit later"*
> means the first months of a credential store's history are simply gone. Two tables would have
> been the cheap way out of that ordering, so the coordination was made at filing time and is
> recorded in the migration's header: the shape is #26's column for column — tenant fk, nullable
> actor fk, action, subject type/id, jsonb detail, `occurred_at` — with one addition that issue
> did not name, `ip`, and #26 will inherit the table rather than create a second one.
> It is the schema's first **append-only** table in the database rather than by convention, and
> that takes two mechanisms because neither covers the other's case: `ouroboros_app` — a role
> this migration creates, `nologin` and unprivileged — is granted `select` and `insert` and
> nothing else, and `audit_events_no_update` refuses a revision from **any** role including the
> owner this stack connects as, since a superuser bypasses every grant in the catalogue and a
> rule that is true in production and false on a developer's machine is a rule nobody can test.
> Both of its foreign keys shape that trigger: `organization_id` cascades, which is why the
> trigger covers `update` and not `delete` — a delete-refusing trigger would not protect the
> trail, it would make removing a workspace impossible — and `actor_id`'s `on delete set null`
> *is* an update, so exactly that one statement is permitted and nothing beside it. The
> guarantee is therefore stated precisely rather than approximately: **what happened cannot be
> rewritten; who did it can be forgotten.** The invariant that matters most is enforced outside
> the schema, and the header says why: a CHECK against secret material could only pattern-match
> the credential shapes somebody thought of, so `detail` is built from a closed field set by
> `ouroboros-rest`'s audit module and grep-tested — here too, in `tests/seed.sql`, over the rows
> the seed writes.
> [`migrations/R__dev_seed_audit.sql`](migrations/R__dev_seed_audit.sql) is the fifth seed and
> the fixture mockup 07's **Audit log** sheet is drawn against: fourteen events covering every
> action in the vocabulary, including the three a renderer would otherwise meet for the first
> time in production — a failed rotation, a lease grant with **no actor**, and a worker's
> cluster address rather than a person's.
> `V023` ([#581](https://github.com/NobuData/ouroboros/issues/581)) adds
> [`alias_references`](migrations/V023__alias_reference_index.sql), the schema's third view
> and the one answer to *"what references this alias?"* that mockup 21 asks four times on one
> screen — the `USED BY` column, the inspector's chip list, the blocked **Remove** button and
> the rename beside it. The reference lives in four incompatible shapes: a `route_hops`
> **foreign key** (`V016`), an escalation rule's target **inside a jsonb document** (`V018`),
> a workflow `llm` node's alias **by name inside a versioned document**, and a chat route pin
> that does not exist yet — so decision **R5** refuses a stored counter, because four writers
> two of which write jsonb is exactly where a trigger-maintained count goes quietly wrong,
> and a wrong count here is a delete guard that lets a referenced alias vanish. `Used by` is
> therefore `count(*)` over this view and the mockup's `0 routes` is a **left join**, not a
> zero anybody stores. Two of the four legs are live and two are **declared and unbuilt**:
> `workflow` needs WF-P.1 ([#132](https://github.com/NobuData/ouroboros/issues/132)) and the
> P.2 amendment CH.6 ([#589](https://github.com/NobuData/ouroboros/issues/589)) carries, and
> `chat_pin` needs BZ.3 ([#537](https://github.com/NobuData/ouroboros/issues/537)) — while
> absent each contributes zero rows and never errors, the `alias_reference_kind` domain names
> all four so the output shape does not change when they arrive, and the migration's header
> carries the `create or replace view` that adds each. The other half is
> `alias_reference_guard()`, and it is a **lock before a count** rather than a count: check
> then delete is two statements, and between them a concurrent route save adds the hop the
> check did not see. It takes `for update` on the alias — not `for share`, because a hop
> insert takes `for key share` to satisfy its own foreign key and `for key share` does not
> conflict with `for share` — so the referrer list CH.1
> ([#584](https://github.com/NobuData/ouroboros/issues/584)) renders into a 409 is still true
> when the statement after it runs. A race needs two sessions, which `constraints.sql` does
> not have, so that half is proven by
> [`tests/verify-alias-reference-guard.sh`](tests/verify-alias-reference-guard.sh) — see
> [Proving the guard is a guard](#proving-the-guard-is-a-guard).
> `V024` ([#582](https://github.com/NobuData/ouroboros/issues/582)) adds
> [`resolution_snapshots`](migrations/V024__resolution_snapshots.sql) — what a run's routing
> resolution decided, **kept**. Mockup 21's *RESOLUTION CHAIN* card promises that every hop
> is inspectable in the run console, and decision **R9** says that promise is only honest
> over stored truth: a card that re-resolved on every render would show today's health beside
> last week's run number. So the card renders persisted snapshots, and until execution
> exists it renders one seeded run — #482 — as fixture data. It is the second migration here
> that **lands somebody else's table**, on `V022`'s reasoning: CH.6
> ([#589](https://github.com/NobuData/ouroboros/issues/589)) owns the snapshot contract, the
> executor that writes it (AF.2, [#235](https://github.com/NobuData/ouroboros/issues/235))
> and the endpoint that reads it, but a fixture needs a table to be persisted in, so the
> schema arrives with the migration that first needs a row and #589 inherits it — columns
> that are its own contract's nouns, a `shape_version` it may bump, and **no read path**.
> The chain names its alias, route, task kind and provider **by name**, never by id
> (`V021`'s argument: a transcript is read after the alias has been repointed), and the run
> is the one foreign key — **cascading**, because a transcript of a deleted run is a
> transcript of nothing, and held to the snapshot's own workspace by a trigger on `V008`'s
> precedent rather than by a composite key, because the composite key would be a second
> index on `runs` and `tests/constraints.sql` showed the planner taking it over `V008`'s
> own the moment it existed. Three
> `immutable` validators CHECK the jsonb clause by clause: every hop with its alias, model,
> params, the provider *as the health snapshot then saw it*, the masked `key_suffix` — at
> most sixteen alphanumerics, a shape no credential fits — `kept`/`dropped`, Z.1's `code`
> and sentence, and a timing only on a hop that was tried; `outcome` is held to the chain
> (resolved exactly when a hop was kept, which is the rule `resolve()` decides it by). It is
> **append-only** like `audit_events`, and simpler about it: both foreign keys cascade, so
> the refusing trigger has no exception to carve out. With it,
> [`migrations/R__dev_seed_routing.sql`](migrations/R__dev_seed_routing.sql) is **extended,
> not forked**, into mockup 21's registry over the same rows: an eighth alias — the unbound
> `gpt5-experiments`, disabled as `V019` requires — `params` and `restrictions` on all eight
> as the *structure* CH.2 derives the chips from, the one `model_prices` override `V012`'s
> header left to this seed (the local vLLM's `llama-4-maverick` at `$0`), and run #482's
> snapshot, derived hop by hop from the seeded route, aliases and connections rather than
> typed. `Used by` is computed by `V023`'s view over mockup 06's chains, and four of mockup
> 21's drawn counts are not what those chains yield — the seed's header and
> [`tests/seed.sql`](tests/seed.sql) say which, and why the routing matrix wins.
> [#622](https://github.com/NobuData/ouroboros/issues/622) (CM.3) extends it once more with the
> **`research` task-kind family** — `research-plan` (`researchplan-primary`: `sizer` →
> `local-free`) and `research` (`research-primary`: `researcher-long-ctx` → `coder-std`) — and a
> ninth alias, `researcher-long-ctx`, bound to the catalog's `claude-sonnet-4-6` (300¢ · 1500¢
> per 1M, a 1M context). The two kinds carry no usage, so their matrix figures are M7's em-dash.
> `V025` ([#584](https://github.com/NobuData/ouroboros/issues/584)) adds
> [`alias_revisions`](migrations/V025__alias_revisions.sql) — who changed a model alias, when,
> and what moved: the lightweight revision record every write the registry's lifecycle API
> makes leaves behind. `V021`'s table again, for the registry, and for `V021`'s reason —
> `model_aliases.updated_by` and `updated_at` say who wrote the state an alias is *in*, both
> are overwritten by the next edit, and *who rebound `coder-max` to what, when* lives in the
> transitions between them. An `actor` that **sets null**, an `alias_id` that **sets null** so
> a `deleted` revision outlives the row it describes, the name kept beside it as text for
> exactly that case, an `action` from a closed vocabulary of eight, and a
> `{<column>: {from, to}}` diff whose grammar `ouroboros.alias_revision_diff_valid()`
> CHECKs — so a write that changed nothing is unstorable rather than merely not written. It is
> deliberately **not** `audit_events`: CJ.2 ([#599](https://github.com/NobuData/ouroboros/issues/599))
> promotes these rows into that table with its own vocabulary and History tab, and what this
> migration owes it is a shape the promotion can copy — which is why the columns are
> `audit_events`' nouns. Append-only by construction, as `route_revisions` is: no `updated_at`,
> no touch trigger, and nothing updates it.
> `V026` ([#100](https://github.com/NobuData/ouroboros/issues/100)) adds
> [`issue_estimates`](migrations/V026__issue_estimates.sql) — everything mockup 03 calls
> *AI Work Breakdown*, as **versioned latest-wins rows**: effort, confidence, the workflow
> tag and routed model, the breakdown and trace jsonb, and the regression risk with the
> sentence under it. `V014` mirrors the issues; this is what sizing says about them, and
> decision **K4** is why it is a table of versions rather than columns on the issue — the
> mockup offers three separate ways to re-estimate, and an estimate that overwrote its
> predecessor would take the trace's meaning and O.2's audit trail with it. Three things in
> it are worth knowing before reading it. **Latest-wins needs no index of its own**: the
> unique key `(github_issue_id, version)` read *backwards* is the descending index the
> ticket asks for, so the second one was measured and not created — and
> [`tests/constraints.sql`](tests/constraints.sql) asserts that plan, and that it sorts
> nothing. **Versions ascend by trigger**, because unique alone accepts 3 then 2 and
> *latest* would then be the older answer. And it is **append-only** — `V024`'s posture,
> for `V024`'s reason and one of its own: BI.4 ([#435](https://github.com/NobuData/ouroboros/issues/435))
> grades a merged loop against the estimate that was in force when the work was queued, a
> join that only means anything while that row cannot change underneath it. Decision **K10**
> gets a constraint of its own — `trace->>'estimator'` is a non-blank string, always — so a
> rejected write names the decision rather than a document rule.
> `V027` ([#101](https://github.com/NobuData/ouroboros/issues/101)) adds
> [`github_credentials`](migrations/V027__github_credentials.sql) — the **per-workspace GitHub
> token** the backlog sync authenticates with (decision **K1**: the MVP's credential is a
> personal access token an administrator pastes in; the GitHub App flow is O.1,
> [#122](https://github.com/NobuData/ouroboros/issues/122)). One row per workspace, and **no
> row is the ordinary state** — clearing a token deletes the row rather than nulling a column,
> so *"this workspace has no token"* is one state to read instead of two that mean the same
> thing. `token_encrypted` holds one of the vault's envelopes (AD.1,
> [#222](https://github.com/NobuData/ouroboros/issues/222)) and
> `github_credentials_token_sealed` refuses anything else — `V015`'s posture, for its reason:
> the service is one writer and a CHECK is *every* writer, so a `ghp_…` pasted in by a seed, a
> fixture or a support script is rejected by the server rather than stored. There is
> deliberately **no mask column and no `rotated_at`**: a suffix stored beside the ciphertext is
> a second source of truth that a rotation can leave disagreeing with the first, and *who*
> rotated a token is `audit_events` (`V022`) rather than a timestamp that cannot say.
> `V028` ([#102](https://github.com/NobuData/ouroboros/issues/102)) widens
> [`github_issues.author_login`](migrations/V028__github_issue_bot_authors.sql) to accept the
> logins **GitHub Apps actually open issues under** — `dependabot[bot]`,
> `github-actions[bot]`, `renovate[bot]`. `V014` gave the column V003's *organisation* login
> rule, which is the right rule for `github_orgs.login` and the wrong one here, and nothing had
> noticed because nothing had written a row: the backlog sync is the table's first writer, and
> the behaviour would have been Renovate's dependency dashboard and every issue a workflow
> files silently missing from the backlog, refused one row at a time by a CHECK. Widened to the
> documented suffix and no further — a pattern that accepted brackets anywhere would accept the
> mapping bug the constraint exists to catch — with the bound raised from 39 to 44, which is
> GitHub's login cap plus the five characters of `[bot]`. `github_orgs.login` is deliberately
> left alone: an organisation is never a bot.
> [#103](https://github.com/NobuData/ouroboros/issues/103) added the **sixth seed** —
> [`migrations/R__dev_seed_intake.sql`](migrations/R__dev_seed_intake.sql), mockup 03's
> backlog as rows: the nine issues `#483`–`#491` in `acme-robotics / helios-firmware` and
> the estimates behind their effort chips, so design review, the intake screens and the e2e
> leg have the mockup's table without a live GitHub token. Four of its decisions are worth
> knowing before reading it, and each is the seed declining to make the product remember
> something it should compute. **The head counts are nine and seven**, not the mockup's
> 42/38 — *"9 open issues. 7 already sized."* is two aggregates over these rows, and padding
> the mirror with thirty-three issues nothing draws would buy the mockup's arithmetic at the
> price of a backlog no test can name. **Every trace says `heuristic-v0`** (decision
> **K10**), spent `0` tokens and names **no signals**: the mockup's *"sized by
> claude-sonnet-5 · 41k tokens"* over three retrieved signals describes a knowledge layer
> that does not exist yet, and seeding it would be a screen showing a provenance nothing
> produced — those lines are O.4's to supply. **The queue rows stay DASH-F.5's**: `queued`
> is a presentation over `queue_items` rather than a `sizing_status`, the twelve already
> seeded include six in this repository, and a thirteenth written from here would break
> mockup 02's *Queued issues* stat to decorate mockup 03 — so the two mockups' disagreement
> about which issues are queued is recorded in the header rather than resolved by inventing
> a row. And **the estimates carry a second guard**, a `not exists` mirroring
> `issue_estimate_version_monotonic`, because that trigger fires *before* `on conflict do
> nothing` can skip a row: without it a second application would fail the migration instead
> of writing nothing.
> `V029` ([#132](https://github.com/NobuData/ouroboros/issues/132)) opens the **workflow**
> domain with [`workflows`](migrations/V029__workflows_versions.sql) and
> `workflow_versions` — the entities mockup 04's rail lists, and the version history its
> `v14` chip and **Publish v15** button are two views of. It is decision **P1** made
> structural: *drafts are mutable, published versions never change*, because a run pins the
> version it executed and silently editing that definition would rewrite what every such run
> did. Three of its choices are worth knowing before reading it. **The draft is the row with
> `version is null`** rather than a row carrying an `is_draft` flag: a draft has no number
> because publishing is what confers one, and one column cannot disagree with itself the way
> a flag and a number can — *at most one draft* is then a partial unique index rather than a
> count somebody remembered to take. **Publishing promotes that row in place** to the next
> number, which makes the mockup's button literal and makes *a draft exists* mean *there are
> unpublished changes*, a signal a copy-on-publish model could only recover by comparing two
> jsonb documents. And **`current_version` is a pointer, not a cache** of `max(version)`:
> it records which published version is *in force*, held to a real version of its own
> workflow by a composite key, so rolling back to v12 after a bad publish is one column
> moving and no history changing. The opaque `workflow_tag` strings on `runs` and
> `queue_items` are deliberately **not** turned into foreign keys — decision **F8** has not
> weakened, and a closed run must still render under a workflow that has since been renamed —
> so the bridge is `slug`, bounded at the 64 characters those columns already allow and
> unique per workspace, which makes resolving a tag one indexed lookup with one answer.
> [`R__dev_seed_workflows.sql`](migrations/R__dev_seed_workflows.sql)
> ([#136](https://github.com/NobuData/ouroboros/issues/136)) is what finally writes both
> tables — see [The development seed](#what-it-does-with-the-work).

> `V030` ([#138](https://github.com/NobuData/ouroboros/issues/138)) opens the **sources**
> domain with [`ticket_sources` and
> `tickets`](migrations/V030__canonical_tickets.sql) — the source-agnostic intake
> read-model in which a Jira ticket and a GitHub issue are the same kind of row. It is
> decision **P6** made structural, and the reason mockup 04's trigger node reads *`Issue
> queued`* rather than *GitHub issue queued*: ingestion sources are pluggable from day one,
> so the model intake reads has to be the one every tracker can be mapped into. `V014`'s
> `github_issues` is GitHub-shaped in four ways that each become a special case the moment a
> second provider arrives — a repository foreign key, an integer `number`, and the two `gh_`
> timestamps and `gh_url` — and the canonical answers are `external_id` (identity, unique
> within its source), `external_key` (the display form), `external_url`, `source_created_at`
> / `source_updated_at`, and `meta` for the rest. **The repository linkage does not
> disappear, it moves** into the source's `config` and the ticket's `meta`, where
> `tickets_meta_idx` keeps the *Repository* filter an index scan without making it a column
> four of the five kinds hold null.
>
> **It is additive, and that is the whole of its relationship with `github_issues`.** The
> issue was filed recording that intake epic K was unbuilt and concluding that this
> migration replaces `V014`; the repository has since said otherwise — `V014`, `V026`,
> `V027` and `V028` all landed, and three `ouroboros-rest` modules read them — so this is
> the generalizing migration the issue's own scope anticipated for that case. No row is
> copied, no foreign key is re-pointed, and nothing outside this module changes. The
> cut-over belongs to the ticket that changes the *writer*: Q.2
> ([#139](https://github.com/NobuData/ouroboros/issues/139)) is the `TicketSourceProvider`
> SPI and the sync loop, Q.3 ([#140](https://github.com/NobuData/ouroboros/issues/140)) the
> GitHub provider that maps into these columns. A migration that copied nine rows here while
> the shipped sync kept writing `github_issues` would not have delivered the canonical model;
> it would have delivered two records of one backlog, diverging from the first poll.
>
> Three of its choices are worth knowing before reading it. **`external_id` and
> `external_key` are two columns, not one** — Linear identifies an issue by a uuid and
> *shows* `ENG-123`, so a single column would have to be either the thing the API takes or
> the thing a person reads; GitHub is the case that hides this, because `485` and `#485`
> differ by one character. **The backlog's `number desc` sort becomes `source_created_at
> desc`**, because over a text identifier `'9'` sorts above `'485'` and a uuid has no order
> at all — what a reader wants from that sort is *most recently opened first*, which is
> exactly what a GitHub number happens to encode, and `tests/constraints.sql` asserts the
> two orderings genuinely differ over a mixed backlog. And **the sealed credential is kept
> out of read paths by a view rather than by a convention**: `ticket_sources_public` is every
> column but `credentials_encrypted`, so the secret is absent rather than merely unselected,
> and a later migration that widened it back fails the build.

> `V031` ([#139](https://github.com/NobuData/ouroboros/issues/139)) adds
> [`ticket_sources.status_reason`](migrations/V031__ticket_source_status_reason.sql) — the
> sentence behind the status dot. `V030` left it out on purpose and named this ticket as the
> one that would add it, because *"a reason has to be stored somewhere"* and the ticket that
> writes that read is the ticket that adds the column.
>
> Q.2's sync loop is the first thing that has ever had an opinion about why a source is not
> working, and its criterion is that the opinion is *"rate limited until 14:20"* rather than
> *"error"*. It has to be a second column because `status` is the right width for what reads
> it — the loop's own filter, and the colour of a dot — and the wrong width for a person: all
> four of the provider-neutral failure classes (`auth`, `rate_limit`, `not_found`, `upstream`)
> coarsen into `error`, and only the reason separates *rotate a token* from *wait* from *fix a
> project key*. Widening `status` instead would make every reader re-derive *may the loop poll
> this* from a longer list.
>
> A **sentence** rather than a code, because `ticket_sources_kind` admits `custom` and the set
> of ways a provider can fail is therefore open — a coded vocabulary would need a migration per
> new failure. Null exactly when there is nothing to say, non-blank when there is, and bounded
> at 200 characters: it is a rendered line, not a place to paste a stack trace.
> `ouroboros-rest/src/modules/ticket-sources/ticket-source.errors.ts` composes every value the
> column can hold from a closed set of phrases and never from a tracker's error body.
>
> Deliberately **not** constrained to accompany `status = 'error'`: a paused source may keep
> the reason its last poll produced, and a status set by hand has none. The loop writes the
> pair in one statement, which is a property of one writer rather than of every writer, and a
> CHECK is for the second. `ticket_sources_public` gains the column — it is the opposite of a
> secret — appended last, so `V030`'s ten keep their ordinals.

> `V032` ([#143](https://github.com/NobuData/ouroboros/issues/143)) adds
> [`queue_items.workflow_version` and `queue_items.workflow_pin_reason`](migrations/V032__queue_items_workflow_pin.sql)
> — the pin R.1's trigger service stores on every queued issue: which version of the workflow
> in `workflow_tag` was in force at the moment of queueing, and which rung of the resolution
> order chose it (`explicit`, `predicate`, `most_specific`, `alphabetical`, `suggested`).
>
> There is **no `workflow_slug` column**: `workflow_tag` already holds the slug, and a second
> column a CHECK held equal to it would store nothing new. The version is nullable because a
> workflow with nothing published has nothing to pin, and every row queued before R.1 reads with
> both columns null. A version without a reason is refused; a reason without a version is allowed
> on purpose. Neither half is a foreign key (decision F8), and nothing ties the pin to
> `workflows.current_version` — a later publish moves the pointer and must not move the pin.

> `V033` ([#167](https://github.com/NobuData/ouroboros/issues/167)) adds
> [`workflow_versions.edited_in`](migrations/V033__workflow_draft_editor.sql) — which editor last
> wrote a workflow's draft, `visual` or `code`. Decision **C3** gives a workflow one draft and two
> editors, and a stale save's `409` names the editor whose change it lost to; the etag records
> that the draft moved, and this column records what moved it.
>
> Null is a draft neither editor has written — one `POST /api/v1/workflows` created, a seeded one,
> and every draft from before `V033`. **Only a draft records its editor**
> (`workflow_versions_edited_in_draft_only`): publishing writes a row of its own, and the
> constraint also stops the one update `V029` lets a published version take — the publisher's
> set-null, which its trigger recognises by `V029`'s own column list — from writing an editor
> onto a frozen row.

> `V034` ([#272](https://github.com/NobuData/ouroboros/issues/272)) opens the **planning**
> domain with
> [`draft_batches` and `ticket_drafts`](migrations/V034__draft_batches_ticket_drafts.sql) —
> mockup 09's *Generate Tickets* card as rows: the prompt, the optional outline, which planner
> answered, the target tracker and milestone, and the six `OTA-1`…`OTA-6` drafts under it.
> Decision **N1** is the whole reason they are rows — the page's safety promise is a review
> step, and a response held open in a browser tab cannot be re-opened tomorrow, reviewed by
> somebody else, or asked what happened to each draft when a push half succeeded.
>
> `planner` is **shaped rather than enumerated** (decision **N2**): `outline-v0` today,
> `llm-v1` with AN.1 ([#289](https://github.com/NobuData/ouroboros/issues/289)), and
> `analyzer-vN` for the Build Analyzer's batches
> ([#514](https://github.com/NobuData/ouroboros/issues/514)) — a family parameterised by a
> number no CHECK here can enumerate, so the rule is a name and a version rather than a list.
> Each draft records what happened to **it**: `pushed` with its ticket, or `failed` with a
> structured `push_error` — a `code` the card can branch on, never a stringified exception —
> and **`pushed` is terminal**, because a tracker will not un-create an issue.
>
> It also amends `V026` ([#100](https://github.com/NobuData/ouroboros/issues/100)) with a
> nullable **`draft_id`**, which is decision **N3**: there is one sizer in the product, so a
> draft is sized by the same table and the same orchestrator a mirrored issue is. An estimate
> now has exactly one subject, and because the column cascades from the *draft*, regeneration
> replaces the unselected drafts without orphaning the estimates of the ones that remain.
> `epic_id` is deliberately absent — AK.3
> ([#274](https://github.com/NobuData/ouroboros/issues/274)) adds it in the migration that
> creates the epics it would reference.

> `V035` ([#273](https://github.com/NobuData/ouroboros/issues/273)) adds
> [`ticket_dependencies`](migrations/V035__ticket_dependencies.sql) — the **`blocks` relation
> over drafts and live tickets alike**, which is decision **N4**. Mockup 09 draws it twice
> without saying so: the draft rows' `blocks OTA-3` note in the *Generate Tickets* card, and the
> **Backlog Health** card's `Blocked 4` meter over the live backlog. Those are the same relation
> at two moments in its life, so each end of an edge is **either a draft or a ticket** — a pair of
> nullable references with a CHECK admitting exactly one — and AL.3
> ([#279](https://github.com/NobuData/ouroboros/issues/279)) rewrites draft references to ticket
> references in the same transaction that creates the tickets. A batch caught half way through a
> push therefore has a *coherent* graph rather than an inconsistent one: some edges
> draft-to-draft, some ticket-to-ticket, some spanning.
>
> Three rules are worth knowing before reading it. `ticket_dependencies_pair_key` is `unique
> nulls not distinct`, because three of its four columns are null in any row and under the
> default rule the same edge would be unique against its own twin every time — `V012`'s
> argument, a second table on; `origin` (`planned` authored here, `synced` mirrored back from a
> tracker's native relations) is deliberately **outside** that key, so a sync adopts an edge
> Ouroboros authored instead of doubling it in the Blocked meter, which counts **both**
> provenances. And there is **no acyclicity constraint**: detecting a cycle means walking the
> graph, so AL.4 ([#280](https://github.com/NobuData/ouroboros/issues/280)) enforces it on every
> write and this schema's job is to keep a stored cycle *findable* — which AK.5's
> ([#276](https://github.com/NobuData/ouroboros/issues/276)) recursive-CTE probe does, over
> `coalesce(draft_id, ticket_id)` as node identity. A cycle is not an error anybody sees; it is a
> batch that can never be pushed, because a push runs in dependency order and a cycle has none.

> `V036` ([#274](https://github.com/NobuData/ouroboros/issues/274)) adds
> [`planning_epics`, `epic_tickets` and `epic_mirrors`](migrations/V036__planning_epics_mirrors.sql)
> — mockup 09's **Roadmap** card, whose five lanes become rows, and with them the
> `draft_batches.epic_id` column `V034` deferred to the migration that could create the epics it
> references. It is decision **N5** (option 4-A), the **ownership split**: Ouroboros owns a lane's
> dates, tint, status and order — planning *intent*, which no tracker stores — while the tracker
> owns ticket content. There is no field both sides can edit, so there is nothing to merge, and
> that is what makes two-way sync tractable rather than a merge problem nobody wins.
>
> The consequence worth knowing is a number that is deliberately **not** a column.
> `12 issues · 8 done` is tracker truth, so storing it would guarantee it goes stale — the chip
> would read `8 done` while GitHub said nine, and nobody could tell which to believe. There is no
> counter anywhere on these tables; `planning_epic_progress` computes it from joined ticket states
> on every read, as a view rather than an expression each caller re-types, for
> `ticket_sources_public`'s reason: AL.4 ([#280](https://github.com/NobuData/ouroboros/issues/280))
> and AM.4 ([#286](https://github.com/NobuData/ouroboros/issues/286)) both need it, and two
> hand-written counts would eventually disagree about which states are done.
>
> Three rules are worth knowing before reading it. The month columns are nullable **as a pair**
> and held to the first of the month, because the gantt's axis is months and half a range is a bar
> with one end — which is what makes `Zephyr 4.2 migration`, the dashed lane with no dates at all,
> a first-class row rather than one carrying placeholders and a flag saying to ignore them.
> `sort_order` is unique per workspace and **deferrable**, because two lanes sharing a number have
> no deterministic order and a reorder should be plain SQL inside one transaction
> (`task_kinds.sort_order`'s arrangement). And `epic_mirrors_epic_source_kind_key` is an
> **idempotency key** rather than decoration: it is what makes a second push adopt the parent issue
> it already created instead of creating a second one and splitting the epic across two containers
> — with `kind` inside the key, because a parent issue and a milestone in one source are two
> containers for one epic.

> `V037` ([#280](https://github.com/NobuData/ouroboros/issues/280)) adds
> [`ticket_drafts.provenance`](migrations/V037__ticket_draft_provenance.sql) — `planned` or
> `edited`. AL.4's planning API lets a reviewer rewrite a draft before it is pushed, and a draft a
> person rewrote must not be credited to the planner that produced the original. Closed, default
> `planned`, and never reset: regeneration replaces unpushed drafts with new rows rather than
> updating them. The research-provenance fields #624's amendment asks for wait for #624, whose
> tables they would reference.

> `V038` and `V039` ([#281](https://github.com/NobuData/ouroboros/issues/281)) are AL.5's — mockup
> 09's *Backlog Health* footnote, *"Estimator re-runs nightly on unsized issues"*, made a real job.
> [`V038`](migrations/V038__ticket_estimates.sql) adds `issue_estimates.ticket_id`, a **third
> subject** by `V034`'s pattern, so the one estimation pipeline can size canonical tickets:
> `issue_estimates_one_subject` now counts three columns, and a ticket gets its own version key and
> monotonic trigger. [`V039`](migrations/V039__reestimation_runs.sql) adds `reestimation_runs` —
> one row per night, **unique by night** so only the first replica to start runs it — and
> `reestimation_run_counts`, the per-workspace counts kept apart because a count of somebody's
> backlog is tenant data. Together they are what the card's last-run tooltip reads.

> `V040` ([#249](https://github.com/NobuData/ouroboros/issues/249)) opens the **build farm** —
> `runner_pools`, `runners`, `enrollment_tokens`, `runner_pool_windows`, `build_jobs` and
> `build_log_chunks`, which mockup 08 is a projection of. Three of its rules are worth knowing
> before reading it. `runners` is the one table in this schema that holds **live state**: a
> heartbeat every ten seconds writes `status`, `last_seen_at` and a telemetry snapshot, and every
> page load reads them back — so `runners_presence_idx` is shaped by a background sweep rather
> than by a page, and **observation and intent are two columns**: `status` is what the fleet last
> saw (`offline` is a measurement) and `desired_state` is what an operator decided (`draining` is
> a choice), with constraints that stop either from contradicting the other.
> `build_jobs.run_id` is **nullable on purpose** (decision **B6**): MVP builds are API- and
> UI-submitted, workflow execution is v2, and the column exists now so
> [AJ.3](https://github.com/NobuData/ouroboros/issues/265) fills it in rather than migrating a
> live table later — which it now does, with `V153`'s `stage_key` and `stage_attempt` naming the
> run's stage the job builds for. And the per-job **log cap is a trigger** — `build_log_chunk_cap()` clamps a
> job's stream at `build_jobs.log_cap_bytes`, assigns `byte_start` from the job's own running
> total, and writes an **elision marker** on the chunk it clamps, so the UI renders *"4.2 MB
> elided"* rather than a log that stops mid-line. Tenancy is held by **composite foreign keys**
> throughout: every reference between these tables carries `organization_id`, so a job on another
> workspace's runner is a row PostgreSQL refuses rather than a filter a service has to remember.

> `V041` ([#250](https://github.com/NobuData/ouroboros/issues/250)) gives that farm a **certificate
> authority**: `farm_authorities`, one per workspace with its private key as an AD.1 envelope, and
> `runner_certificates`, every certificate that authority has issued — which is also the
> **revocation list** the gateway ([AH.3](https://github.com/NobuData/ouroboros/issues/251)) checks
> at each handshake. Three rules carry the weight. `farm_authorities_key_sealed` means a row
> holding a plaintext CA key **cannot exist**, whoever the writer is; `runner_certificates_live_idx`
> is a partial unique index that gives a runner **at most one live certificate**, so *revoke this
> runner* is an unambiguous instruction rather than one a service has to get right; and the
> **bearer fallback carries its own evidence** — `workspace_settings.runner_bearer_fallback` is the
> switch, off by default, and `runners_bearer_sealed`/`runners_bearer_with_fallback` are the exact
> mirror of `V040`'s `runners_cert_serial_with_mtls`, so neither security mode can exist without
> the thing it authenticates with and neither can carry the other's. Rows in
> `runner_certificates` are **never deleted**: a revocation that vanished would be a serial the
> handshake check cannot find, and *not found* has to mean *refuse*.

> `V042` ([#251](https://github.com/NobuData/ouroboros/issues/251)) is what the farm's **agent
> gateway** has to remember. `runner_terminal_frames` is the receiver's half of the runner
> protocol's resume rule: every `job.finish` an agent delivers is recorded by its envelope id in
> the same transaction that applies it to its build, **before** the receipt is written, so a
> re-send after a dropped socket finds its row and is answered as a duplicate instead of
> finishing the build twice. The primary key `(runner_id, frame_id)` is the exactly-once rule —
> two copies racing each other lose to it rather than to a check — and it is keyed per runner
> rather than per session, because a reconnect that could not resume still delivers the frame
> it was holding. The ledger is **append-only** (`runner_terminal_frames_no_update`), a frame
> that finished a build names it (`runner_terminal_frames_applied_names_job`), and one that
> finished nothing is still recorded, so the agent can stop re-sending. `runners.hostname` is
> what `hello` reports — for recognition, never identity.

> `V043` ([#252](https://github.com/NobuData/ouroboros/issues/252)) gives a pool the command its
> builds usually run: `runner_pools.default_command`, which build dispatch copies onto a
> submission that names none and AI.5's submit dialog prefills. It is stored in the form
> `build_jobs.command` already holds — the canonical rendering of an argv, plain words bare and
> others single-quoted — so a fallback copies it unchanged, and `ouroboros-rest` reads it back as
> argv without ever splitting free text. Nullable, because a pool with no usual command is
> ordinary; `runner_pools_default_command_shape` refuses a blank one, which would dispatch
> builds with nothing to run.

> `V044` ([#253](https://github.com/NobuData/ouroboros/issues/253)) is what build-log ingest has to
> remember so a log says, once and truthfully, where its holes are. A log loses bytes in four
> places — the agent's throttle, the ingest rate guard, a frame lost with a socket, the per-job
> cap — and the columns keep them by *position*: before a chunk (`build_log_chunks.elided_bytes`,
> `missing_chunks`) or after the last stored byte (`build_jobs.log_dropped_bytes`, widened to carry
> the agent's own tail drops beside the cap's, and `log_missing_chunks`). The agent's cap and the
> control plane's describe the same end of the same log, so they are one figure and the console
> draws one marker. `build_jobs.log_agent_dropped_bytes` is the agent's running total, which is how
> a `job.finish` is split into drops already placed and its tail. `log_swept_at` is the retention
> sweep's tombstone — logs are removed whole, and only a finished job's
> (`build_jobs_log_swept_when_finished`).

> `V045` ([#298](https://github.com/NobuData/ouroboros/issues/298)) opens the **Run Console**
> domain with `run_stages` — one row per stage × attempt — and the three facts mockup 10's page
> head is rendered from: `runs.loop_seq`, `branch_name` and `workflow_version_pin`. Three of the
> stepper's facts are history rather than state, and `runs`' current-stage columns can hold none
> of them: a duration needs two timestamps, `attempt 2/3` needs a row that knows attempt 1
> happened and a snapshot of what the pinned workflow allowed, and the warn note
> — *"attempt 1 failed tests — loop returned from gate ↺"* — is the record of a gate sending the
> loop backwards. Roadmap decision **R1** says that note must be composed from the transition and
> never typed, so `note` is `generated always … stored` over three structured columns held to the
> workflow DSL's own vocabulary: **PostgreSQL refuses any statement that supplies one**, from any
> client in any role, which is `V018`'s answer to the same problem at `escalation_rules.display`.
> `loop_seq` — the `Loop #1847` counter — is allocated per workspace under a transaction-scoped
> advisory lock, so two runs starting in the same millisecond serialise rather than collide on
> `runs_organization_loop_seq_key`; a rolled-back transaction still takes its number with it,
> which is the one gap a display counter can afford. `V008`'s three stage columns are **kept**:
> `runs_with_stage` answers them from stage history where a run has any and from those columns
> where it has none, so a dashboard read moves onto the derivation one at a time and their
> removal is a later migration.

> `V046` ([#299](https://github.com/NobuData/ouroboros/issues/299)) adds `run_events` — mockup
> 10's **agent transcript**, which is the product's flight recorder: the artifact somebody reads
> when a run goes wrong at 3 a.m., and the thing every other card on the run page summarises.
> Roadmap decision **R3** is that it is *typed rather than logged*, so the chip, the tool tag,
> the stage and attempt the stepper filters by and the diff's `{kind, text}` hunks are columns
> and a checked `payload` instead of text somebody has to parse. Decision **R4** is that it never
> fabricates model reasoning, and two rules make that checkable: a `model` entry cannot exist
> without naming its model, stage and attempt, and `simulated` is **raised to the run's own** by
> the append trigger — `runs.simulated`, which the ingestion contract sets from the principal
> that opened the run and which is fixed from the run's first entry onwards — so no client can
> report an unwatermarked entry into a simulated run. `seq` is dense from 1 and the database's to
> assign, which is what makes the `?after=` cursor exact. The caps are `#247`'s honesty pattern
> carried from bytes onto rows, with the one difference the medium forces: a log can be clamped
> mid-line, but half an event is not an event, so an entry past `runs.event_cap` or
> `runs.event_byte_cap` is refused **whole** and the first refusal becomes a `system` **elision
> marker** in the transcript that records how many entries and bytes were dropped and over what
> span — a hole the console draws rather than a transcript that stops without saying so. The
> table is append-only by trigger and by grant, with exactly one permitted update: that marker's
> own figures, growing. And the JSONL projection is specified to the byte —
> `ouroboros.run_events_jsonl`, one row to one line, with
> [`tests/lib/run-events-jsonl.sql`](tests/lib/run-events-jsonl.sql) holding it to its word.

> `V047` ([#300](https://github.com/NobuData/ouroboros/issues/300)) is mockup 10's right-hand
> column, and it is two thirds table and one third restraint. The **Changes so far** card gets
> `run_files` and `run_commits`; the **Resources** card gets one foreign key and nothing else.
> `run_files` is the interesting one: an executor reports its change-set *repeatedly* as it
> works, and each report states **where a file stands** rather than what has changed since it
> last spoke — so a write is an upsert on `(run_id, path)` that **replaces** the counts, and an
> ingestion path that added instead would produce a file reading `+228 -72` after six honest
> reports of `+38 -12`. `run_commits` is the same shape with the opposite ending, because a
> commit is immutable: it carries two unique keys — `(run_id, sha)`, the commit's identity, and
> `(run_id, seq)`, its place in the list — and a redelivered report is written as an *untargeted*
> `on conflict do nothing`, which covers both where a target would name one and let the other
> raise. `runs` gains `merge_strategy`, the snapshot of the pinned workflow's
> `open_pr_automerge` `merge_method` that the *will squash on merge* tag is, and
> `reserved_build_job_id`, the link the *forge-02 reserved* row reads through to the farm's own
> rows. **The restraint is the point of the rest.** Roadmap decision **R8** says the console
> *reads* the systems that already own its resource numbers — `token_usage` for tokens and cost,
> the route for the cap, `run_stages.token_budget` for the budget, `build_jobs` for the
> reservation, the stage clock for wall time — so no `total_additions`, no `file_count`, no
> token or cost column went onto `runs`, and `tests/constraints.sql` asks the catalogue by name
> that none of them ever does. A second counter is a counter that will one day disagree with the
> first one, and then somebody has to work out which is lying.

> `V048` ([#301](https://github.com/NobuData/ouroboros/issues/301)) is the bottom of that
> column and the buttons at the top of the page, and both tables are shaped by a failure mode
> rather than by a card. `guardrail_evaluations` holds the **Guardrails** card's verdicts, and
> the whole of its design is decision **R5**: *"secrets scan: fail"* is useless and
> *"fail — `drivers/can/telemetry_buf.c:214`, rule `aws-access-key-id`"* is actionable, but the
> obvious way to make evidence actionable is to include the matched text, which would write a
> live credential into this database and every backup of it. So `evidence` is closed by CHECK
> to `{path, line, rule_id, glob, detail}`, each key is typed and shaped, and **no string value
> may contain an unbroken twenty-character run of letters and digits** — which is not a
> catalogue of credential formats (V022 explains why that would be worthless) but a statement
> about what evidence *is*: a place and a rule, broken up by slashes, dots, hyphens and spaces.
> Every credential is such a run, because one that was not would be guessable. Re-evaluation
> appends rather than replaces, so `v_run_guardrails_latest` is the card's four rows and the
> table is the history behind them. `run_controls` is decision **R6**: *Abort run* is needed
> exactly when the executor is wedged, which is when a fire-and-forget RPC fails — so a control
> is a durable row with acknowledgments, its state machine is enforced by
> `run_controls_transition()` rather than by whichever service happens to be writing, terminal
> states accept no update at all, and **everything describing what was asked is fixed at
> insert**, because a queue whose entries can be edited in flight is a queue where *abort* was
> once *pause* and nobody can tell. Every control write lands in `audit_events` by trigger —
> which knowingly amends V022's *"nothing writes this table from SQL"*, because the criterion is
> that a row exists for **every** control and a rule the schema keeps cannot be forgotten by the
> next writer — with a body of four fields, three closed vocabularies and a boolean, so the
> steering text has nowhere to go rather than being redacted on the way past.

> `V049` ([#303](https://github.com/NobuData/ouroboros/issues/303)) is the first of the run
> console's migrations that arrives *with* its reader, because the ingestion contract and the
> schema it needs are one ticket. Everything an executor reports already had a table; what none
> of them had was a memory of the **request** that wrote them, and three of AP.1's acceptance
> criteria are about requests rather than about rows. `run_ingest_receipts` is that memory: the
> operation, the caller's idempotency key, a digest of what they sent and the answer they were
> given, unique per workspace. A receipt rather than a natural key, because four of the six
> operations have none a caller could supply — opening a run has no natural identity, a stage
> transition *moves* a row that already exists, an event batch is numbered by the server, and a
> change-set report is idempotent in its rows and emphatically not in the evaluation it
> triggers. The digest is what makes storing a response safe: a key reused with a *different*
> body is refused rather than answered with the first body's result, which would tell a caller
> its report landed when it had not. Two counters go on `runs` beside V046's: `event_hint`, the
> highest executor-side ordering number accepted — `run_events.seq` is assigned on arrival and
> therefore cannot notice two batches that overtook one another, where the executor's own
> counter can — and `change_set_seq`, the number `guardrail_evaluations.change_set_seq` is
> allocated from, which V048 stores and deliberately does not assign. A run standing at `0` on
> the second has reported nothing, which is the schema half of *"a run with no file changes
> triggers no evaluation"*.
>
> `V050` ([#306](https://github.com/NobuData/ouroboros/issues/306)) is AP.4's two amendments
> to that queue. `runs.status` gains **`canceled`**, a fourth terminal status, because an
> acknowledged abort must leave the run terminal and none of V008's three is true of it:
> `failed` would draw a person's decision as the agent's failure, and `needs_human` would say
> the run is waiting for somebody. `runs_status` and `runs_terminal_finished_at` are widened
> under their V008 names. `run_controls` gains **`remember`**, the steer's explicit *remember
> this* flag (the #412 amendment, decision K5). It is steer-only, false unless set, and frozen
> at insert: `run_controls_transition()` is replaced with the flag added to its two row
> comparisons.
>
> `V051` ([#324](https://github.com/NobuData/ouroboros/issues/324)) opens the **Test
> Results** domain (mockup 11): `test_runs` → `test_suites` → `test_cases`, **one results tree
> per build attempt** (decision **T1**) — `(run_id, attempt_seq)` is the Build 1 · 2 · 3
> ordinal, and each attempt names the farm job that produced it. `case_key` is the **durable
> case identity** (decision **T2**): `ouroboros.test_case_key()` hashes repository, suite,
> classname and name, and a trigger derives it when a writer leaves it null and refuses one
> that disagrees, so a re-parse, a later attempt or another run of the same repository cannot
> produce a different key. `retry_outcomes` keeps every attempt's outcome, so *passed first
> time* and *passed on retry 2 of 3* are different rows. The totals are the one deliberate
> denormalisation: `ouroboros.test_run_recount()` rewrites them from the cases on every parse,
> and `test_results_count_drift` lists anything that disagrees. `run_check_reconciliation` maps
> them onto the dashboard's `checks_passed/checks_total` — see
> [Test results and the dashboard's check counts](#test-results-and-the-dashboards-check-counts).
>
> `V052` ([#352](https://github.com/NobuData/ouroboros/issues/352)) opens the **PR
> Verification** domain (mockup 12): `pull_requests`, the git host's PR mirrored from a
> git-host `ticket_sources` row, and `pr_revisions`, one row per push. Ownership is split
> (decision **V1**). The host owns the content — title, branches, counts and merge — which only
> the SPI sync ([#357](https://github.com/NobuData/ouroboros/issues/357)) writes; the migration
> header lists those columns. Ouroboros owns `run_id` (nullable until a loop opens the PR),
> `ticket_id` (the canonical ticket, so any tracker links the same way) and the revision's
> attempt link. `state` follows a graph enforced in the database: `merged` is terminal,
> `armed` is reached only from `verifying`, `armed → verifying` is a disarm, `blocked →
> verifying` is a new revision re-verifying, and a merge, close or reopen made on the host is
> mirrored. Each push is kept, so Revision 1 stays inspectable after Revision 2. A revision's
> `run_stage_id` is accepted only when its `head_sha` is a commit the PR's run reported
> (decision **V4**), and `pr_revision_attempts` joins the three.
>
> `V053` ([#325](https://github.com/NobuData/ouroboros/issues/325)) adds `hil_measurements`,
> the rows behind mockup 11's **Physical tests** card (option **2-A**). Each row is one metric a
> rig measured on a physical case: the procedure (the what-it-did line), ordered `trials`, a
> numeric `value` with its `unit`, a `limit_value` with a `limit_kind` of `max` or `min`, and a
> `verdict`. A CHECK holds the verdict to the numbers: `max` passes when `value <= limit_value`
> and `min` passes when `value >= limit_value`. `context` is the `(was 37 in build 1)`
> comparative. A trigger composes it from the latest earlier attempt whose value for the same
> case and metric differs. It is null when there is none, and a typed value that disagrees is
> refused. `test_suites` gains `results_format` (`junit` by default, or `hil`). A physical
> JUnit-only suite is **degraded** and carries no measurements. `hil_suite_modes` tells it apart
> from an **incomplete** `hil` suite that lost some. The rig's bench description is
> `test_suites.meta.bench`.
>
> `V054` ([#326](https://github.com/NobuData/ouroboros/issues/326)) adds the memory behind
> mockup 11's **Flaky** stat, `passed on retry 2/3 · quarantine watching` (option **4-A**,
> decision **T5**). `test_case_history` has one occurrence per test case per attempt. It is
> keyed on the durable `case_key`, and everything but the case is derived from the case by a
> trigger, so pass-on-retry occurrences accumulate across attempts and runs.
> `flake_score_formulas` versions the score, and published versions are frozen. Formula 1 takes
> the latest 20 non-skipped occurrences, newest first, weights them `0.9^i` and divides the
> weighted passes-on-retry by the total weight. `ouroboros.flake_score()` computes it, so the
> same occurrences always produce the same number. `flake_scores` holds one score per case per
> workspace, stamped with its `formula_version`. Its `state` is `healthy`, `watching` or
> `quarantined`, and `ouroboros.flake_state_next()` picks it: watching at 0.25, healthy below
> 0.10, unchanged in between. Only the moves `healthy ↔ watching ↔ quarantined` are allowed,
> and `state_changed_at` moves only on an actual change. `quarantined` is storable now and does
> nothing yet. The migration header documents it as a **soft signal**: reported distinctly,
> never hidden, never blocking. `flake_scorer_runs` records each nightly scorer pass.
>
> `V055` ([#327](https://github.com/NobuData/ouroboros/issues/327)) adds the rows behind mockup
> 11's **Mark & Route** and **Artifacts** cards (decisions **T7** and **T8**, option **3-A**).
> `failure_classifications` records one decision about one failing case occurrence: the
> `class`, the correction `note`, the `actor` (`human`, `heuristic` or `model`), the author and
> `routed`, a receipt of what was dispatched. A heuristic must name its `rule_id`, and only a
> model may carry a `confidence`. The receipt must name a real steer or re-run job of the case's
> own run, and it is written once. Re-classifying supersedes the current decision through
> `superseded_by` and keeps the old one, and nothing else about a decision can change.
> `run_pr_intents` stores the two PR toggles and `pr_waivers` stores waivers, each with an
> author, a required reason and the waived `case_key`s. Both are **intents, not gates**: nothing
> enforces them until mockup 12's PR plane (#358, #359, #360) consumes them. `test_artifacts`
> is the artifact registry. `storage_ref` is `{driver, key}`, so moving from the local volume
> to S3 is a row update. `retained_until` drives the retention sweep, `expired_at` is a
> tombstone that is kept rather than deleted, and a truncated upload carries its
> `truncation_note`.
>
> `V056` ([#353](https://github.com/NobuData/ouroboros/issues/353)) adds mockup 12's
> **Verification gates** card as rows (decision **V2**). `pr_gate_definitions` is the gate set a
> PR is held to, materialized from the pinned policy and org config. `gate_key` is one of the
> seven built-in keys or `custom:<name>`, so a new gate kind needs no migration, and `source`
> records which policy or config produced each gate. `pr_gate_results` holds one verdict per
> gate per revision, and a re-evaluation appends a row rather than overwriting one, so Revision
> 1's two red gates stay inspectable after Revision 2 turns them green.
> `pr_gate_results_latest` is the card's read: one row per gate per revision. The verdict
> vocabulary has six values. `waived` and `not_required` are policy, and **`unavailable`** (no
> provider yet) is kept distinct from `pending` (a provider evaluating).
> `pr_gate_aggregate(revision_id)` computes `x of y green` over the *required* definitions and
> the merge precondition: `waived` and `not_required` satisfy it, `pending` and `unavailable` do
> not. `evidence_ref` is a typed `{kind, id}` link resolved in the PR's workspace at write. The
> kinds `vote` and `approval` are reserved and refused until AZ.1 and AX.5 add their tables.
>
> `V057` ([#354](https://github.com/NobuData/ouroboros/issues/354)) adds mockup 12's
> **acceptance-criteria matrix** and **review thread** as rows (decision **V6**). `pr_criteria`
> holds one quoted claim per row, with a `source` (`plan`, `manual`, or `extracted`, which is
> reserved and refused until AZ.2) and a `status`. A claim can only become `verified` when it has
> at least one evidence row, and it is `waived` exactly when `waiver_ref` names an AS.4 waiver of
> the PR's own run. `pr_criteria_evidence` stores **typed references**, never free text:
> `test_case`, `hil_measurement`, `build_artifact` (an uploaded `test_artifacts` row), `hunk` (a
> path in the revision's files snapshot, with a `1 ≤ start ≤ end` line range) and `analysis_note`
> (tied to a revision). A dangling reference, or one from another workspace or PR, is refused at
> write. References cascade, so evidence leaves with the row it cited. When a verified claim loses
> its last evidence row, it drops back to `unverified`. `pr_thread_entries` records who wrote each
> entry in `author_kind` (`model`, `policy_bot` or `human`). Until AZ.1, a `model` entry must carry
> the R4 `simulated` watermark. `blocking` and `resolved` can be raised but never lowered, and
> `resolution_body` holds the resolving reply. `pr_thread_summary(pr_id)` computes
> `N entries · M open`, where an entry is open when it is `blocking and not resolved`.
>
> `V058` ([#355](https://github.com/NobuData/ouroboros/issues/355)) adds mockup 12's **Merge
> plan** card and its *Merge when all gates green* intent (decision **V3**). `pr_merge_plans` is
> one row per PR and holds:
> - `strategy` (`squash`, `merge` or `rebase`) and `delete_branch`.
> - An editable `commit_message`. When a plan is written without one, it is filled from
>   `pr_merge_commit_message_template(pr_id)`: the PR title plus `Closes <key>.` from the
>   canonical ticket, so `Closes #482.` on GitHub and `Closes PROJ-142.` on Jira.
> - Three action toggles. Back-annotation points at a planning epic in the same workspace and
>   switches off if that epic is deleted.
>
> Arming records `armed_by`, `armed_at` and **`armed_against_revision_id`** (a revision of the same
> PR) for the executor's TOCTOU re-check. A failed re-check disarms the plan and leaves a
> `disarm_reason` for the card to show. `merged_result` is exactly `{sha, identity_used,
> actions_executed, merged_at}`, and each executed action must be one the plan had switched on.
> **`identity_used` can't claim a `[bot]` identity**: until the GitHub App lands (AZ.4), every
> merge uses a person's token. A merged plan is final. Every arm, disarm, edit and merge writes an
> `audit_events` row in the AD.4 shape, and the commit message and disarm reason never go into
> the trail.
>
> `V059` ([#328](https://github.com/NobuData/ouroboros/issues/328)) gives mockup 11's
> `coverage 87.4% (+0.6%)` something to compute from (decision **T9**). A `coverage` artifact
> carries the two counts its report parses to — `lines_covered` and `lines_total` — and never a
> percentage. `test_run_coverage` divides them per attempt, summing an attempt's reports, and
> takes the delta against the previous attempt of the same run that has coverage.
>
> `V060` ([#330](https://github.com/NobuData/ouroboros/issues/330)) is how those artifacts get
> there: the build farm's **job-scoped upload** (decision **T4**). `build_job_artifact_uploads` is
> one row per build job — while open, the SHA-256 of the single-use token its offer carried (never
> the token); once closed, the upload's receipt: the attempt it filled, the **manifest** of every
> collected file (`stored`, `truncated` or `skipped`, with the reason) and the job **warnings** the
> page renders, a quota breach among them. It is `build_jobs`' result linkage. A re-offer re-mints
> an open ledger; a closed one is final (`build_job_artifact_uploads_lifecycle`), except the
> attempt reference its deletion clears. `runner_pools.artifact_globs` and
> `build_jobs.artifact_globs` (the pool's plus the submission's, snapshotted at submit) name what a
> build collects beyond the built-in result set, held by `artifact_globs_valid()` to paths inside
> the workspace.
>
> `V062` ([#359](https://github.com/NobuData/ouroboros/issues/359)) is the annotation half of
> *Waive & annotate PR* (decision **V9**): waiving an acceptance criterion writes the AS.4 waiver
> **and** posts it on the host PR, so `pr_waivers` now records where — `annotation_comment_id`,
> `annotation_url` (null when the host did not say, https when set) and `annotated_at`, set exactly
> when `annotation_state` is `annotated`. The vocabulary widens to `pending_pr_plane` (not posted),
> `annotated` (final) and `failed` (the host refused; waiving again retries). Everything else about
> a waiver stays append-only: `pr_waivers_annotation_only` lets only the four annotation columns
> change (and `author` go null with its person), and `ouroboros_app` may update only those four.
>
> `V063` ([#331](https://github.com/NobuData/ouroboros/issues/331)) lets the flake scorer's
> parse-time hook keep `test_case_history` true across a re-parse: AT.1 upserts a case by durable
> key and keeps its id, so a re-parse that changes a case's outcome would leave its occurrence in
> `test_case_history_drift`. `ouroboros_app` may now update an occurrence's `status`, `retries` and
> `pass_on_retry` — and nothing else — and `test_case_history_derive` still refuses a value the case
> does not have.
>
> `V064` ([#360](https://github.com/NobuData/ouroboros/issues/360)) is what the merge executor writes
> that `V058` had nowhere to put. `planning_epic_notes` holds mockup 12's *Back-annotate roadmap*
> toggle: one `pr_merged` note per epic and PR (`planning_epic_notes_pr_kind_key`, so a retried merge
> never annotates twice), about a PR of the epic's own workspace, released when the PR goes and
> leaving with its epic; `ouroboros_app` inserts and reads, never edits or deletes. And
> `pr_merge_plans_audit` now names `updated_by` on the `pr_merge_plan.merged` row — the person the
> merge was made for (who armed it, or who called merge), since every merge is somebody's.
>
> `V065` ([#361](https://github.com/NobuData/ouroboros/issues/361)) is what mockup 12's two composed
> head actions record. `pr_approvals` is the approval slot *Request human review* opens — `requested`,
> answered once as `approved` or `declined` (a decline carries a note), at most one open per PR
> (`pr_approvals_one_open`), frozen once answered but for set-null keys and the optional host review
> request's late answer. The open slot is the PR's needs-you item until mockup 16's inbox wraps it.
> `pr_loop_returns` records each *Return to loop*: the AP.4 correction round it queued (a control of
> the PR's own run, one row per control), the revision and gate keys whose evidence the steer
> carried, and the attempt the next revision is expected from; appended, never edited.
> `pr_gate_evidence_ref_resolves` now resolves V056's reserved `approval` kind to a slot of a
> workspace PR; `vote` stays reserved for AZ.1.
>
> `V066` ([#370](https://github.com/NobuData/ouroboros/issues/370)) is the PR's sync stamp.
> `pull_requests.synced_at` says when the SPI sync last asked the host about a PR and was
> answered — null until the first sync, and moved by a sync that found nothing changed. It is what
> the PR page's sync-lag banner reads, because `updated_at` cannot tell a quiet PR from a stalled
> sync: it moves only when the mirror changed. To keep it meaning that,
> `pull_requests_touch_updated_at` now fires only when something other than the stamp changed — a
> supplied `updated_at` included, which is still the server's to overwrite — and
> `pull_requests_synced_after_created` refuses a stamp earlier than the PR's mirroring.
>
> `V067` ([#380](https://github.com/NobuData/ouroboros/issues/380)) opens the **onboarding**
> domain: `onboarding_state` (the wizard's memory, one row per `(organization_id, repo_ref)`),
> `repo_detection_scans` and `repo_detections` (the *"We already figured this out"* card, versioned
> by `scan_seq`, read through `repo_detections_latest`) and `protected_path_policies`. Its header
> is the place to read before touching the wizard: `onboarding_state` has **no step-status
> columns** (decision **O1**) — every step is derived from the subsystem that owns it, and the
> derivation contract is written there. `repo_ref` is `owner/name`, a domain shared by all four
> tables. Detection rows carry their `evidence` and a `detected | measured` `label` (**O2**), and
> AP.3's `allowed_paths` guardrail now fails a change that touches a protected path.
>
> `V068` ([#381](https://github.com/NobuData/ouroboros/issues/381)) ships the **onboarding
> workflow templates** as data (decision **O4**): `workflow_templates` holds mockup 13's four
> tiles — `quick-fixes`, `feature-builder`, `docs-chores` and the locked `deep-refactor` — each
> with a real WF-P.2 `definition`. Rows are immutable and versioned per `(organization, slug)`;
> an organization's row shadows the global row of the same slug (`workflow_templates_for(org)`).
> `unlock_rule` (`{"merged_loops_gte": 10}`) is evaluated by
> `workflow_template_unlocked(rule, merged_loop_count(org), override)`, where the override is the
> operator's configured threshold. `workflows` gains `template_slug` + `template_version`, the
> provenance a workflow instantiated from a template records. Captions refuse digits and `%` (**O8**).
>
> `V069` ([#405](https://github.com/NobuData/ouroboros/issues/405)) opens the **knowledge**
> domain (decision **K1**): `skills` is mockup 14's skills card — slug unique per workspace, a
> typed `org|repo|workflow` scope whose referent (`repo_ref` or a same-workspace `workflow_id`) is
> CHECKed to agree, and the `enabled`, `required` and `draft` flags. `NOT (required AND NOT
> enabled)` is a database CHECK, so `hil-safety`'s lock is not one API call from being off; draft
> skills are never injected (enforced in context assembly). `origin` is
> `authored|imported|generated`, and generated skills (`repo-map`) are rebuilt by the #415 job.
> `skill_versions` follows `V029`'s model exactly — immutable once published, dense from 1, one
> draft row — with a markdown `body` and `frontmatter` typed by `skill_frontmatter_typed`.
> Usage (*61% of runs*) is derived from #406's injection records; no usage column exists.
>
> `V070` ([#385](https://github.com/NobuData/ouroboros/issues/385)) adds
> `onboarding_state.bypassed_at` — the wizard's *"I've done this before — import config"* skip,
> recorded as its own choice rather than folded into `dismissed`. Still no step-status column
> (**O1**); the bundle import behind the skip is BD.3 ([#398](https://github.com/NobuData/ouroboros/issues/398)).
>
> `V071` ([#406](https://github.com/NobuData/ouroboros/issues/406)) gives the knowledge domain
> its facts (decisions **K3**/**K4**). `facts` are born `proposed` and move only
> `proposed → confirmed | rejected`, `confirmed → stale`, `stale → expired | confirmed` — the
> `facts_legal_transition` trigger refuses anything else, and the human gates need
> `status_changed_by`. Every creation and move appends a `fact_transitions` row with its actor,
> written by a `security definer` trigger so the app role cannot forge one. Expiry requires
> `expired_reason` and the `previous_use_count` snapshot (*"was used 31×"*), and an expired row
> is frozen; *Re-learn* is a new proposal whose `relearned_from_fact_id` names the expired fact.
> `provenance` is typed (`{line, refs}` — run, PR, ticket or import refs, resolved in-workspace)
> and `proposer` reserves `llm`. `fact_anchors` (`path_glob|dependency|platform_version`,
> indexed by kind and value, matched with `path_glob_matches`) are why a fact can go stale.
> `context_injections` is the append-only record of each manifest as executed — the sole source
> of *used 48×* and *61% of runs*; it accepts only confirmed facts and published non-draft skill
> versions of its own workspace.
>
> `V072` ([#407](https://github.com/NobuData/ouroboros/issues/407)) adds `playbooks` — mockup 14's
> recipes (decision **K6**). A playbook pins a **published** workflow version
> (`workflow_version` is `not null` and keyed into `workflow_versions`, so it can never track
> head), carries typed `skill_overrides` (`{enable?, disable?}` skill ids of the workspace, never
> disabling a required skill), a typed `context_preset` (`{steer_notes?, fact_ids?}`), an optional
> `issue_filter` (`{labels?, repos?}`, applied by `playbook_issue_filter_admits`) and a nullable
> `source_run_id` that is set null when the run is deleted. `runs.playbook_id` and
> `queue_items.playbook_id` record launches; *run 9×* is `count(*)` of runs carrying the id —
> there is no count column. `runs_with_stage` carries `playbook_id` too.
>
> `V073` ([#408](https://github.com/NobuData/ouroboros/issues/408)) adds `env_recipes` — the
> Repo Profile card's **Environment** block (decision **K7**): a repository's ordered setup
> commands (`[{command, comment?}, …]`, typed by `env_recipe_commands_typed`), one immutable row
> per version, dense from 1 per `(organization_id, repo_ref)`. `source` is `detected` (seeded by
> BB.1's packs, unattributed) or `edited` (a person's, with `updated_by`), and a detected version
> cannot follow an edited one. `env_recipes_current` is the read path for the card and the three
> consumers the migration header names — farm container-pool setup, BD.4 prebuilds (#399) and
> AR.1 workspace prep (#315). Snapshot state and boot times are BD.4's, not stored here.
>
> `V074` ([#412](https://github.com/NobuData/ouroboros/issues/412)) is what BF.3's deterministic
> fact proposers need (decision **K5**). It widens `fact_provenance_typed` so a fact can cite the
> source that taught it — `classification`, `waiver`, `steer` (a `run_controls` steer),
> `run_stage` and `gate` by uuid, and the `person` who steered by user id — and
> `facts_guard_provenance()` resolves each to the fact's workspace (a person must be a member). It
> adds `fact_suppressions`: a candidate a proposer did **not** propose because its normalized text
> matched an existing fact in any status, with the proposer, its registry version, the matched fact
> (composite FK, same workspace), the candidate's typed provenance and a `source_key`, once per
> (source, matched fact); append-only by trigger and grant. The dev seed gained Ken's correction
> note on Build 1 of `#482`, whose first sentence is the awaiting-review k_msgq fact — now citing
> that classification with the honest line `from correction note (run #1847)`.
>
> `V075` ([#382](https://github.com/NobuData/ouroboros/issues/382)) adds `org_policies` — the
> workspace's **dry-run** policy the PR plane enforces (decision **O3**) — in `workspace_settings`'
> shape: one lazily created row per workspace, `dry_run boolean not null default true`,
> `updated_by` set null on delete. `org_policies_effective` reads a workspace with no row as
> dry-run **off**, so nothing changes for a workspace at deploy; onboarding completion's
> `insert … on conflict do nothing` writes `true` when unset and never overwrites an explicit
> `false`, and the owner/admin flip is an upsert audited in `audit_events`.
>
> `V076` ([#432](https://github.com/NobuData/ouroboros/issues/432)) opens the **Insights** domain
> (decisions **I1**/**I2**) on stock PostgreSQL. `metric_definitions` is the methodology
> registry — formula text, source planes, caveats, unit (`count|pct|duration_ms|cents|tokens`),
> `is_rate`, `version` and `proxy` — shipped with mockup 15's KPI, throughput, cost and DORA
> metrics (change failure rate and MTTR flagged `proxy`); changing what a metric means without
> bumping `version` is refused by `metric_definitions_version_guard`. `metric_daily` is the
> daily grain, unique **nulls not distinct** on `(organization_id, repo_ref, metric_id, day)` so
> an org-level row (`repo_ref` null) is storable today, with a BRIN index on `day` and `meta`
> carrying the tooltip's extras. Its header's **component rule** is structural: a composite
> foreign key holds each row's `is_rate` to its definition and a CHECK requires `numerator` and
> `denominator` exactly on rate rows, so a window re-sums components rather than averaging
> daily rates. `metric_rollup_state` keeps per-family `last_filled_day`, backfill cursor and
> last-run status; a day's rows and the cursor move commit together, so a restart neither skips
> nor double-counts.
>
> `V077` ([#435](https://github.com/NobuData/ouroboros/issues/435)) makes estimator calibration
> real (decision **I7**). `estimate_outcomes` holds one row per merged loop PR: the governing
> estimate — the newest `issue_estimates` row for the PR's ticket or the loop's mirrored issue
> created no later than the **queue instant** (`queue_items.enqueued_at` when it precedes the
> loop's start, else `runs.started_at`), never a later revision — its effort and cycle band as a
> snapshot, the actual as `ouroboros.lead_time_ms(runs.started_at, merged_at)` (the DORA lead
> time, one function so the two cannot disagree), and a **generated** grade: `within_band`
> (inclusive) and a signed `deviation_ms` from the band's midpoint. Unestimated merges are rows
> with a null prediction rather than omissions. `ouroboros.record_estimate_outcome(org, pr)` is
> the idempotent fill (an upsert on `pr_id`), and the registry gains the three `calibration`
> metrics.
>
> `V078` ([#433](https://github.com/NobuData/ouroboros/issues/433)) is what the rollup extractors
> need from the grain. `metric_daily.dimension` (`''` when undimensioned) joins the grain key —
> now unique nulls-not-distinct on `(organization_id, repo_ref, metric_id, dimension, day)` — so
> failures by suite, time by stage and completion by effort are rows. `metric_definitions` gains
> `aggregation` (`sum|ratio|median`, defaulted from `is_rate` on insert; `ratio` exactly the
> rates) and `dimension_kind` (`stage|suite|effort|cause`), both covered by the version guard.
> `metric_daily_shape_guard` holds a row to its definition: a non-empty dimension exactly when the
> metric has one, and a **median** row keeps its day's observations ascending in `meta.samples`
> with `value` equal to their median — so a window pools samples instead of averaging medians.
> The registry gains `cycle_time`, `stage_duration`, `builds`, `build_failures`,
> `build_success_rate`, `test_cases_run`, `test_pass_rate`, `test_failures_by_suite`,
> `completion_time_by_effort` and `unpriced_tokens`; `cost_per_merged_pr`'s caveat now says it is
> computed per window, never stored per day.
>
> `V154` ([#1315](https://github.com/NobuData/ouroboros/issues/1315), DJ.2) splits the grain per
> data origin: `metric_daily.origin` (`live|simulated|seeded`, defaulted by V141's
> `data_origin_default()`) joins the grain key — now `(organization_id, repo_ref, metric_id,
> dimension, origin, day)` — and `population` records how many source rows are behind a row (the
> count a read reports beside a figure; null only on a seed row that states none). The migration
> deletes every stored row and every family's bookkeeping, so the job rebuilds the horizon per
> origin and the seeds write their ledgers again. `metric_definitions.origin_rule` states each
> metric's origin rule (every non-`decisions` version is raised), and `token_usage_daily` gains
> an `origin` column so the dashboard's token card totals one origin.
>
> `V079` ([#434](https://github.com/NobuData/ouroboros/issues/434)) is the intervention-cause
> taxonomy (decision **I5**). `intervention_events` is one row per moment a person stepped into a
> loop — a needs-human handoff, a human failure classification, a waiver, the first failure of a
> guardrail check (`review_required` is recorded as the `policy_gate` source) or a blocking vote —
> unique on `(source, source_ref)`, so `sync_intervention_events(run)`, which every source-plane
> hook calls, is idempotent under replay. `intervention_cause_rules` maps an event's `signals` to
> `infra_rig|ambiguous_ticket|policy_gate|model_disagreement|other` (first match by priority; the
> residue rule means nothing is dropped), versioned like the metric registry. A needs-human
> handoff is explained by its run's context — current classifications, failed checks, votes.
> `recategorize_intervention()` writes an `intervention_overrides` row and sets
> `cause_origin = 'human'` together; the trigger refuses a human cause without that row and never
> lets a rule (or `apply_intervention_rules()`, the rule run) overwrite one.
> `intervention_cause_daily` is the per-day, per-cause shape the rollup reads, and
> `human_interventions` moves to version 2 with `dimension_kind = 'cause'` (its old undimensioned
> rows are deleted for the next tick to backfill). `check:rig_offline`, `gate:human` and
> `vote:blocking` are reserved signals whose source planes do not exist yet; #371's votes write
> through `record_intervention_event()`.
>
> `V080` ([#506](https://github.com/NobuData/ouroboros/issues/506), BU.1) opens the Build Analyzer (mockup 18, decisions **A2/A3/A7**).
> `analysis_runs` is one row per analysis and **the meta strip is its rendering**: `trigger`
> (`manual|weekly|every_n_builds`), `status` (`running|complete|failed|budget_exceeded` —
> budget-bound runs keep partial results and are not `failed`; terminal statuses never change),
> `corpus_manifest`, `analyzer_set`, timing, `compute_seconds`, `confidence_note` and
> `failure_reason`. `llm_cost_cents` is null unless the analyzer set contains an `llm` analyzer
> (`analysis_runs_cost_needs_llm`), so a deterministic run never shows a `$`. The partial unique
> index `analysis_runs_one_running` admits one `running` row per (workspace, repo), proven under
> a race by [`tests/verify-analysis-run-guard.sh`](tests/verify-analysis-run-guard.sh).
> `V155` ([#2022](https://github.com/NobuData/ouroboros/issues/2022)) adds `origin` — the one
> data origin the run read (`live`, `simulated`, `seeded`; the seed's runs are `seeded`) — and
> keys that guard on (workspace, repo, origin), so an analysis of the demo corpus never blocks
> the live scheduler.
> `analysis_schedules` holds the head's *Schedule* control per (workspace, repo) — weekly ISO day
> and UTC time, `every_n_builds` with a `build_counter` stored independently of it, and the
> budgets (`max_builds`, `max_log_lines`, `compute_ceiling_seconds`) on the same row. Runs and
> their findings belong to the settings retention plane's analysis class
> ([#482](https://github.com/NobuData/ouroboros/issues/482)), eligible by `finished_at`.
>
> **The manifest contract** — what BV.1 ([#510](https://github.com/NobuData/ouroboros/issues/510))
> writes and BW.1 renders, checked by `analysis_corpus_manifest_valid()`:
>
> ```json
> { "window":  { "from": "2026-07-03", "to": "2026-10-01", "days": 90 },
>   "counts":  { "builds": 1284, "loops": 312, "log_lines": 4100000, "hil_sessions": 62 },
>   "sources": { "log_lines": { "sampled": true, "rate": 0.3, "cap": "max_log_lines" }, "…": {} },
>   "budget":  { "max_builds": 2000, "max_log_lines": 1500000, "compute_ceiling_seconds": 3600 } }
> ```
>
> Every `counts` key has a `sources` entry: a full read is `sampled: false, rate: 1, cap: null`;
> a budget-bound read is `sampled: true` with `0 < rate < 1` and the budget key that bound it.
> `analyzer_set` is `{label, analyzers: [{id, version, kind: deterministic|llm}]}`, and `label`
> (`deterministic analyzers v1`) is what *Analyzed by* renders.
>
> `V081` ([#507](https://github.com/NobuData/ouroboros/issues/507), BU.2, decisions **A1/A4**) is what a run *found* and what it *suggests*.
> `analysis_findings` is one analyzer's output for one subject: `finding_type`
> (`change_point|log_signature|config_usage|cache_window|queue_correlation|waiver_cite|workflow_outcome`,
> or `custom:<name>` for BX.5) with `data` held to that type's schema by
> `analysis_finding_data_valid()` — a change-point is `{date, metric, delta_seconds, candidates:
> [{label, score, ref}]}` ranked best first, and the chart's `Jun 22 · ccache enabled −2m 10s` is
> its date, first candidate and delta. `evidence_refs` is a list of `{kind, id}` —
> `build|test_run|test_case|waiver|merge|workflow_version|runner_pool|runner` — each of which must
> **resolve to a real row of that kind in the workspace when written**
> (`analysis_findings_evidence_resolves`); any ref `data` cites must be in the list. `confidence`
> is 0–100 beside `confidence_basis` `{method, sample_size, effect_size, stability}`. A finding is
> written while its run is `running`, by an analyzer in its `analyzer_set`, and never revised.
>
> `analysis_suggestions` are the cards and ticket drafts: `kind`
> (`build_process|workflow|ticket_draft`), composer-stored `title`, `evidence_line` and
> `confidence`, `impact` `{estimate, unit, applies_to, share?, basis: {method, description,
> sample_size?}}` with a **mandatory basis** — an `unquantified` basis has no estimate and must set
> `needs_spike` — and `action_binding` `{plane, change}`. They cite findings many-to-many through
> `analysis_suggestion_findings`. **Identity survives re-analysis:** a finding's `identity_key` is
> `analyzer@v<version>/<subject_key>`, a suggestion's is its kind plus a sha256 of its findings'
> distinct identities (`analysis_suggestion_identity()`, checked at commit), unique per (workspace,
> repo), and `record_analysis_suggestion()` upserts on it — a re-run updates the row and links its
> findings, and a dismissal sticks. The A4 lifecycle is enforced:
>
> ```
> open ──▶ applied     applied_event_id: its analysis_suggestion.applied audit event; not a ticket draft or spike
>      ──▶ dismissed   an actor at the transition, and a reason
>      ──▶ drafted     draft_batch_id (#272): a ticket draft or a spike only
> ```
>
> Born `open`; the three others are terminal and freeze what was resolved. Suggestions outlive
> their findings' retention — the stored identity is what keeps a dismissal after the evidence ages
> out.
>
> `V085` ([#508](https://github.com/NobuData/ouroboros/issues/508), BU.3, decision **A6**) is the analyzer's accountability loop: what an
> applied suggestion predicted, what was measured, and how the model was corrected.
> `suggestion_measurements` is one row per applied suggestion. `baseline` `{window, value}` and
> `predicted` `{delta, unit, basis, calibration: {analyzer, impact_class, factor}}` are recorded
> at apply and are **write-once** (`suggestion_measurements_prediction_frozen`), as are the apply
> itself, `target_metric` (a `metric_definitions` id), `window_days` and the two verdict bands —
> all three copied from the workspace's configuration (`analyzer_measurement_policy()`) when the
> row is inserted, so a later change to the default never alters an open measurement. Days are UTC days: day 0 is the apply day,
> `window_ends_on` is `applied_on + window_days`, the row closes on any later day, and
> `suggestion_measurement_day(applied_at, window_days, at)` is the card's *day N of 14*.
>
> **The verdict is arithmetic over stored numbers** — `suggestion_measurement_verdict()`, which
> `suggestion_measurements_verdict_computed` holds every closed row to:
>
> ```
> measured.delta = measured.value − baseline.value        ratio = measured.delta ÷ predicted.delta
> any confound ⇒ confounded · ratio < verdict_under_below ⇒ under · ratio > verdict_over_above ⇒ over · else delivered
>
> predicted −220 · measured −235 ⇒ 1.07 ⇒ delivered ✓      predicted −110 · measured −72 ⇒ 0.65 ⇒ under
> ```
>
> The bands are configuration, not code: `analyzer_measurement_policies` holds one lazily created
> row per workspace — `verdict_under_below` (0.80), `verdict_over_above` (1.20) and `window_days`
> (14) — and `analyzer_measurement_policy()` answers the defaults for a workspace that has never
> set one. `confounds` lists what else happened inside the window —
> `{kind: application|change_point, id, date}`, each resolving when recorded — and any entry makes
> the only admissible verdict `confounded`: a muddied window is never counted as a win. A closed
> row is frozen.
>
> `analyzer_calibration` is the multiplier the composer applies per (repository, analyzer, impact
> class), and **its formula is the whole of "retrains on its own misses"**:
>
> ```
> factor = round( Σ measured.delta ÷ Σ (predicted.delta ÷ predicted.calibration.factor) , 4 )
>          over every measurement of the cell that closed delivered, under or over
> ```
>
> Dividing each prediction by the factor it was made with compares outcomes to the *uncorrected*
> prediction, so a correction is not applied twice. `recalibrate_analyzer()` is the write: it
> sets the factor and appends an `analyzer_calibration_history` row with `from_factor`,
> `to_factor`, both sums, every measurement the value is computed from and the ones that moved it
> (`1.00 → 0.65 from [the ccache measurement]`). A history row that is not exactly the cell's
> arithmetic is refused, the history is append-only, and a factor that is not its latest history
> row's is refused at commit (`analyzer_calibration_traces`) — no factor changes without a trail.
>
> `V086` ([#510](https://github.com/NobuData/ouroboros/issues/510), BV.1, decisions **A2/A7**) is
> what the run orchestrator needs from the schema:
>
> * **`build_jobs.log_lines`** — newline-terminated lines the farm stored for the job, counted
>   where the bytes land by `build_log_chunks_count_lines` (AFTER INSERT on `build_log_chunks`,
>   so after V040's cap: a clamped chunk counts what it kept, a past-cap chunk has no row and
>   counts nothing; `log_newline_count()` counts `0x0a` bytes through `escape` encoding). A
>   history count — the retention sweep does not decrement it — so the manifest's *4.1M log
>   lines* is a sum, never a read of four million lines. Existing jobs are counted once by the
>   migration.
> * **`analysis_runs.phase`** (`assembling\|analyzing\|composing`, default `assembling`; on a
>   terminal run the phase it ended in) and **`analysis_runs.progress`**
>   (`{analyzers: [{id, version, status, findings?, elapsed_seconds?, reason?}]}`, status
>   `pending\|running\|completed\|skipped\|failed\|timed_out\|memory_exceeded\|not_run`, held to
>   `analysis_progress_valid()`). `analysis_runs_progress_guard` refuses a phase moving backwards
>   and any change to either once the run is terminal; the statement that ends a run may still
>   set them. Progress on the row survives a restart and reads the same from every replica.
> * **The `build_duration` family** — one registry row, a **median** per **`job_label`** (a new
>   dimension kind) of succeeded farm jobs' start-to-finish `duration_ms`. The duration chart's
>   series, the corpus's, and the measurement job's target metric.
>
> `V087` ([#513](https://github.com/NobuData/ouroboros/issues/513), BV.4) gives a suggestion's
> confidence its arithmetic. It adds the column `analysis_suggestions.confidence_basis`:
> `{formula, inputs, value}`, checked by `analysis_suggestion_confidence_basis_valid()`, and
> `analysis_suggestions_confidence_basis_value` requires `value` to equal `confidence`. It is
> nullable only for rows written before the migration.
>
> `record_analysis_suggestion()` gains a last, defaulted `p_confidence_basis`, so a nine-argument
> call still resolves. The function takes the basis while the suggestion is open. The lifecycle
> guard freezes it with the rest of the composition once the suggestion is resolved.
>
> The analyzer seed's suggestions are now composed by the composer's formulas over the stored
> findings' measured fields, with no typed impact or confidence. Some measured inputs could not
> be computed from the seeded rows, so the seed **stores** them, as it already did for 173–175:
> - the ccache slowdown, 168 s. The engine's median-difference measure gives 45 s on these rows,
>   because the plant slows only the top half of each window;
> - the test gate's per-commit stage seconds, the queue wait reduction, the failed-attempt seconds
>   and the link step's growth;
> - the flake rate and baseline, the ccache release and the rig's missing capability.
>
> The stored findings' stabilities are tuned so that the documented confidence formula lands on
> mockup 18's figures.
>
> `V088` ([#514](https://github.com/NobuData/ouroboros/issues/514), BV.5) holds what the analyzer's
> **Apply** composes. The analyzer never writes another plane's tables; the planes gain what was
> missing:
> * **A draft may carry a proposed `change_note`.** `workflow_versions_draft_unattributed` now
>   forbids only a publisher on a draft. The analyzer's draft cites its suggestion, and publishing
>   keeps the note unless the publisher writes one.
> * **The `queue_wait` family.** A **median** per **`pool`** (a new dimension kind) of farm jobs'
>   queued-to-started `duration_ms`. The runner-move apply measures its p95 from the retained
>   samples. The analyzer seed fills it from the seeded jobs.
> * **`farm_job_hooks`.** A job the farm submits on every merge into a repository whose title
>   contains `title_contains`, in a pool of the same workspace. It is unique on its identity
>   (`farm_job_hooks_identity_idx`), so a retried apply is one hook.
> * **`analysis_suggestion_applications`.** One immutable row per apply: the plane, the resolved
>   payload, the preview the person confirmed, where it landed (`target {kind, id}`) and the
>   `reversal {action, target}` that undoes it, for BX.3. `applied_event_id` names the audit event.
>
> `V089` ([#515](https://github.com/NobuData/ouroboros/issues/515), BV.6) bounds the calibration
> formula against a single outlier. Each measurement contributes
> `analyzer_calibration_contribution(measured, raw) = clamp(measured ÷ raw, 0, 2) × raw`: a
> wrong-direction result counts as nothing, and an over-delivery counts at most double. The factor
> is `round(Σ contribution ÷ Σ raw, 4)`. Within the band this is V085's formula exactly, so the
> seeded 0.6545 is unchanged. History rows written before V089 keep the sums they were computed
> with.
>
> `V090` ([#489](https://github.com/NobuData/ouroboros/issues/489), BR.5) stores the Danger zone's
> mechanism. `workspace_lifecycle` is the organization state `active | paused | pending_delete`
> (no row is `active`) that every dispatch point consults; `purge_after` is set exactly while
> `pending_delete`. `audit_event_outbox` (V098's `webhook_outbox`) holds `audit.*` events awaiting BR.3's delivery, and
> `workspace_tombstones` is a purge's completion record (and, since V104, its progress record). Neither of those two has a foreign key to
> `organization`, because both must outlive the workspace they describe.
>
> `V091` ([#485](https://github.com/NobuData/ouroboros/issues/485), BR.1) makes the Members card's
> columns enforceable. `member_capabilities` holds an explicit `can_approve_loops` per member (no
> row is the role default; it dies with the membership). `service_accounts` are non-human
> principals whose `scopes` are CHECKed against the registered allow-list; `service_tokens` stores
> each token **hash-only** (`token_hash`, SHA-256) beside a vault-sealed masked hint, with at most
> one live token per account. `audit_events.actor_service` names the account a request
> authenticated as — exclusive with `actor_id`, and inside the append-only trigger's column list.
>
> `V092` ([#480](https://github.com/NobuData/ouroboros/issues/480), BQ.1) makes mockup 17's
> `policy v7` one artifact with a history. V075's `org_policies` becomes the **handle** —
> `current_version` names the version in force, only ever the newest — and
> `org_policy_versions` the **immutable** history: `(organization_id, version)` dense per policy,
> `document` (rule_id → `{enabled, conditions}`), `published_by`, `published_at`, `change_note`.
> A trigger refuses every `UPDATE` and `DELETE` (only the publisher's set-null and a deleted
> workspace's cascade pass), and `org_policy_publish(org, document, by, note)` appends and
> advances the pointer atomically. The CHECKs hold the envelope — the five rule ids or
> `custom:<slug>`, all five present, `{enabled: boolean, conditions: object}`, spend caps in
> positive integer cents — and [`schemas/org-policy/v1.json`](../schemas/org-policy/v1.json) the
> grammar inside `conditions` (the workflow DSL's predicates, #133). `dry_run` became nullable:
> a handle a publish created holds null, which reads as never answered, so publishing changes
> nobody's dry-run state. The migration's header is the absorption mapping BQ.2 (#481) wires —
> dry-run, the refactor-label review rule, protected paths and the provider caps, with the cap
> precedence (the stricter cap wins).
>
> `V093` ([#457](https://github.com/NobuData/ouroboros/issues/457), BM.1) is the **decision
> domain** mockup 16's Needs-You inbox stands on. `decision_kinds` holds **versioned, immutable
> declarations** — `(kind_id, version)` dense per kind; the nine MVP kinds, the five the
> Research and Marketplace amendments named, or `custom:<slug>` — each owning a severity
> default, `{slot}` question and why templates, a `payload_schema` (a closed JSON Schema subset
> the database enforces in full, refusing any keyword it would ignore), the ordered `actions`
> row, `resolution_semantics`, a `ref_shape` with the card's plain tags, an `escalation_window`
> and a `merge_class` marker. `merge_approval` is always merge-class, a merge-class kind is never
> auto-resolvable, and no later version may loosen either. `decision_items` carries **facts
> only** — `payload` validated against the pinned version at write time, typed canonical `refs`
> (run · pr · ticket · path) resolved in the item's own workspace, `severity` defaulted from the
> kind, `status`, and an `emitted_by:source_ref` idempotency key unique per workspace;
> `decision_item_emit` is the upsert, and `decision_items_rendered` composes every card's prose
> at the version it pinned. Only the three declarations the mockup fixes word for word ship
> (`merge_approval`, `protected_path_allow_once`, `claim_waiver`); every other kind's arrives
> with its emitter (BN.1, [#461](https://github.com/NobuData/ouroboros/issues/461)).
>
> `V094` ([#484](https://github.com/NobuData/ouroboros/issues/484), BQ.5) adds the three Settings
> tables mockup 17 renders that no plane had yet, built ahead of their REST tickets so the seed
> joins real tables: **`retention_policies`** (one tier per data class, audit at least 90 days and
> everything else at least 7 — BQ.3, [#482](https://github.com/NobuData/ouroboros/issues/482)),
> **`webhook_endpoints`** and **`webhook_deliveries`** (https-only endpoints subscribed to
> registered families, an HMAC key that is only ever sealed, at most one SIEM route subscribed to
> `audit.*`, and a per-attempt delivery log that only ever carries a subscribed family — BR.3,
> [#487](https://github.com/NobuData/ouroboros/issues/487)), and **`notification_routes`** read
> through `notification_routes_effective`, which derives the lock: email always delivers, a
> Slack route is locked while its workspace has no active Slack connection (since `V134`,
> [#536](https://github.com/NobuData/ouroboros/issues/536)) and a PagerDuty route always, each
> with the reason the card prints (BR.4,
> [#488](https://github.com/NobuData/ouroboros/issues/488)).
>
> `V095` ([#458](https://github.com/NobuData/ouroboros/issues/458), BM.2) is the inbox's
> **resolution truth and snooze mechanics**. `decision_resolutions` is one row per item: the
> action that ran (one of the pinned kind's `answered_by`, carrying a note exactly when it takes
> one), the resolver class — `human` with the person, or `policy` with the policy's name, which is
> how *auto-accepted by policy* is a resolution rather than a missing row, and only ever of an
> `auto_resolvable` kind — the channel, the handler's `outcome`, and two **computed, distinct
> spans**: `answer_latency` (asked → answered) and `loop_wait` (how long its run sat blocked, from
> the new `run_blocks`; null when no run was, never zero). An item is `resolved` exactly when it
> has one, and a resolution is history. Snooze (`snoozed_until`, `snoozed_by`, `snooze_reason`,
> and the `decision_snooze_events` trail where *Snooze all* is one scoped event) changes
> visibility, never age: `decision_items_wake` re-opens an item with its original `created_at`.
> `decision_metrics_weekly` (and `_by_kind`) computes the stat card per UTC ISO week — decisions,
> median answer latency, longest loop wait, auto-accept share, per-kind medians — and its five
> metrics join BI.1's methodology registry as family `decisions`
> ([#432](https://github.com/NobuData/ouroboros/issues/432), amendment).
>
> `V096` ([#459](https://github.com/NobuData/ouroboros/issues/459), BM.3) is **allow-once and
> answer-by-email**. `guardrail_exceptions` is the narrowest grant the schema can express — one
> run, one path glob (never `**`), granted by a person through a decision item about that run,
> expiring within the workspace's `guardrail_exception_max_ttl_minutes` (default 24 hours, at most
> 7 days) — and **single use**: AP.3 spends it through `guardrail_exception_consume` against the
> `allowed_paths` evaluation that relied on it, so the run's next attempt is refused again
> (`ouroboros-rest`'s guardrail service does this since #459). `action_tokens` stores an emailed
> action token as an **HMAC only** (algorithm and key ref recorded), one live token per item ×
> action × person (`action_token_mint` supersedes), lifetime `action_token_ttl_minutes` (default
> 48 hours), spent once by `action_token_use` — which answers `used`, `revoked`, `expired` or
> `unknown` differently — revoked the moment its item is resolved through any channel or expires,
> with `requires_confirm` copied from the kind's merge class so a token never merges on its own.
>
> `V097` ([#461](https://github.com/NobuData/ouroboros/issues/461), BN.1) declares the **six
> remaining MVP kinds** at v1 — `plan_sign_off`, `fact_review` (`info`), `run_needs_human`,
> `split_approval`, `resize_review` (the one auto-resolvable kind) and `spend_approval` (declared
> but dormant until AF.4 enforces caps) — and the **out-of-band closure**: an item whose source
> settled elsewhere (a PR merged on its host, a run that ended, a fact reviewed on the knowledge
> page) is closed by `decision_item_source_resolve` as resolver `policy`, policy `source_resolved`,
> action `source_resolved` — the one action no kind declares, allowed on merge-class kinds because
> it answers nothing (`decision_resolutions_source_resolved_pair` keeps the pair together and
> note-free). The weekly metrics count answers only, so closures are left out of them.
>
> `V098` ([#487](https://github.com/NobuData/ouroboros/issues/487), BR.3) is the **webhook
> delivery pipeline**: V090's outbox becomes **`webhook_outbox`** for all four families (every audit
> row writes `audit.<action>` in its own transaction; run transitions write `run.*`), stamped
> `dispatched_at` once each subscribed endpoint has an attempt queued; endpoints gain a
> `description`, the **`registry_version`** they subscribed under and **exact-type subscriptions**
> beside the `family.*` wildcards (`webhook_subscription_valid`); and the delivery log gains a
> per-(event, endpoint) **`delivery_key`** (the receiver's idempotency key), a `next_attempt_at`
> present exactly while pending, a bounded `error`, and at most one pending attempt per key.
>
> `V099` ([#462](https://github.com/NobuData/ouroboros/issues/462), BN.2) records **every press of a
> decision card's action** in `decision_action_attempts` — who, which action, which channel, under
> which idempotency key, and whether it succeeded (with the plane's receipt) or failed (with its
> error). One attempt per (item, key), so a retry never executes twice; one **running** attempt per
> item, so the first answer wins before any plane is called; a finished attempt is history. And
> `decision_item_source_resolve` now leaves an item alone while a person's answer to it is running,
> so *Approve & merge* never loses its resolution to the PR-merged watcher.
>
> `V100` ([#463](https://github.com/NobuData/ouroboros/issues/463), BN.3) holds the two real
> decision channels' state: **`action_token_keys`** — the per-workspace HMAC key V096's token hashes
> are taken under, vault-sealed (never key material), one live per workspace; **`decision_channel_mirrors`**
> — one PR comment per decision item, `revision`/`shown_revision` tracking pending edits, a failure
> recorded (`last_error`, `attempts`) never raised, `skip_reason` saying why there is no comment;
> **`notification_preferences`** — per person per workspace (digest off at 09:00 UTC, instant `err`
> mails on, nothing muted by default); and **`decision_mail_sends`** — every instant and digest mail
> claimed once per (person, item | slot, attempt) before it leaves.
>
> `V101` ([#482](https://github.com/NobuData/ouroboros/issues/482), BQ.3) makes `retention_policies`
> the one config every sweep reads: tiers are now bounded **above** as well as below
> (`retention_policies_days_ceiling` — loop data at most 365 days, audit and `custom:*` 3650); the
> `transcripts` tier gets its sweep — **`run_events_sweep()`**, a definer function that removes a
> finished run's whole transcript once it finished before the cutoff, refuses a cutoff inside the
> 7-day floor, and stamps the run's new **`events_swept_at`** tombstone (the touch trigger ignores
> it, and `runs_with_stage` carries it) while the application role still cannot delete one entry;
> and the artifact sweep's index moves to `created_at` (`test_artifacts_live_created_idx`), because
> the sweep now cuts on when an artifact was stored rather than on the `retained_until` stamped at
> upload.
>
> `V102` ([#486](https://github.com/NobuData/ouroboros/issues/486), BR.2) makes `audit_events`
> readable as the audit log: a stored **`actor_kind`** (`human | bot | service | system`, backfilled,
> filled by `audit_events_derive_actor_kind()` for a writer that omits it, consistent with the
> attribution, and still `human` after the person is erased — the append-only trigger now compares
> it too); a generated **`plane`** (the action's family); one index per query-API filter, each
> leading with the workspace and ending in the page order, plus a GIN containment index on
> `detail` for references (`pr_number`, `run_id`, `repo`); and **`audit_events_purge()`**, the
> definer function the `audit` retention tier's purge calls — it deletes a batch of a workspace's
> events older than the cutoff, oldest first, refuses a cutoff inside the 90-day floor, and holds
> back (and counts) events `analysis_suggestions` or `analysis_suggestion_applications` still
> reference. That reconciles #26: its table is V022's, plus `ip`, `actor_service`, `actor_kind` and
> `plane`, and its BRIN is superseded by the per-workspace purge.
>
> `V103` ([#488](https://github.com/NobuData/ouroboros/issues/488), BR.4) adds
> **`notification_route_sends`**, the send log of the org-level notification routes: the daily
> digest and weekly insights routes mail the route's `recipients` (or the owners and admins), and
> an address need not belong to a member — so their claims are keyed on the address, one per
> (workspace, kind, slot, recipient, attempt), separate from BN.3's and #440's per-person logs.
>
> `V104` ([#490](https://github.com/NobuData/ouroboros/issues/490), BR.6) makes a workspace purge
> **resumable**. `workspace_tombstones` becomes the purge's progress record as well as its
> completion record. It gains `started_at`, and `purged_at` turns nullable: null means the purge
> is in progress, and the sweep resumes it even after the organization row has cascaded away. The
> row is written before the DEK is destroyed, with that DEK's version count. A trigger
> (`workspace_tombstones_completed_immutable`) refuses changes to a completed tombstone, and to
> the identity, start or key count of an unfinished one; `ouroboros_app` gains `update` for that.
>
> `V105` ([#391](https://github.com/NobuData/ouroboros/issues/391), BC.2) adds
> `onboarding_state.protected_paths_edited_at` — when a person last saved the repository's
> protected-path list from the detection card. Once it is set, a scan writes no `suggested` glob
> for the repository, so a glob the person removed stays removed (an emptied list included). A
> choice, not a step status (**O1**); it cannot predate the row
> (`onboarding_state_protected_paths_edited_after_created`).
>
> `V106` ([#608](https://github.com/NobuData/ouroboros/issues/608), CK.1) opens the **Research**
> domain (mockup 22). `investigations` is the `RS-###` entity every card on that page is a view
> over — kind, question, depth (`quick|standard|deep_dive`), `tools_enabled`, a constrained
> lifecycle (`queued → running → brief_ready → issues_filed`, or `failed`/`cancelled` from
> `queued` or `running`), `estimate` and `actuals` (independently nullable), `provenance` and
> `origin` (`user|regression_watch|scheduled`). `investigation_kinds` is the per-workspace kind
> registry (decision **V10**): every workspace is given `bug_root_cause`,
> `regression_forensics`, `roadmap_improvements` and `gap_analysis` when it is created, each with
> a versioned `playbook` whose version must rise with any change. `research_tools` registers the
> adapter slugs a tool selection or playbook may name, checked at write. `seq` is drawn from a
> per-workspace counter row (`investigation_seq_counters`), so concurrent creates serialise, a
> rollback returns its number and a deleted number is never reused —
> [`tests/verify-investigation-seq.sh`](tests/verify-investigation-seq.sh) proves it under a race.
>
> `V107` ([#555](https://github.com/NobuData/ouroboros/issues/555), CC.1) records the **Workflow
> Copilot**'s conversations (mockup 20). `copilot_sessions` binds a conversation to the workflow
> whose shared draft it edits — `status` `active → promoted | discarded` (closing keeps the
> transcript), `model_provenance` (`[{seq, alias, model_id}]`, the resolved alias per exchange,
> appended to and never rewritten), `draft_name` — and **at most one session per draft is
> active** (`copilot_sessions_one_active`, a partial unique index). `copilot_messages` are the
> ordered exchange: `role` `user | copilot`, `body`, `choices` (the `ask_user` chip rows:
> `{prompt, options, selected, answered_at}`, each answerable once), `tool_trace`
> (`{operations: [{op, outcome proposed|applied|bounced, validator_message on a bounce}], reads,
> dry_run_proposals}`), `tokens_in`/`tokens_out`, `cost_cents` (**null when unpriced**, never set
> without token counts) and `status` `streaming → complete | interrupted`. `seq` is drawn from the
> session row's `last_seq`, so concurrent appends commit in seq order and history pagination is
> stable — [`tests/verify-copilot-sessions.sh`](tests/verify-copilot-sessions.sh) proves both
> guards under a race. Retention: `custom:copilot-chat` (discarded) and
> `custom:copilot-chat-promoted` (promoted, never cut earlier than the chat tier) through
> `copilot_sessions_sweep()`; the application role cannot delete either table.
>
> `V108` ([#609](https://github.com/NobuData/ouroboros/issues/609), CK.2) is the Research domain's
> **citation ledger** (decision **V3**, *every claim cited*). `source_records` archives what an
> investigation read: the adapter (`tool_slug`), `kind`
> (`web|competitor_diff|code|ticket|telemetry|doc`), `title`, a **`locator` validated per kind**
> (an `http(s)` URL, or `issue-index://<index>/<key>`, `git://<repo>@<sha>/<path>#L<n>`,
> `telemetry://<metric>/<window>` — widened by `V122` to baselines, comparisons and a query), `retrieved_at`, a `sha256:` `content_hash`, a bounded `excerpt`
> and `meta`. `cite_no` (`[07]`) is **dense and stable** — drawn from a per-investigation counter row
> (`source_cite_counters`) at write, never changed (records are never updated) — and `cite_key`
> (`[git]`) is an optional symbolic alias beside it. Archival caps: 4 KiB per excerpt, 8 KiB of
> `meta`, 1 000 records and 2 MiB of excerpts per investigation. `briefs` are versioned (1, 2, …,
> highest current) with a structured `body` of paragraphs and claim spans and `deliverables` refs;
> `brief_claims` are `finding | open_question`; `brief_claim_sources` links a claim to sources of
> the same investigation, many to many. Two deferred constraint triggers hold at commit: **a
> `finding` has at least one citation** (`brief_claims_finding_cited`), and an investigation is
> `brief_ready`/`issues_filed` only with a brief (`investigations_brief_exists`).
>
> `V109` ([#622](https://github.com/NobuData/ouroboros/issues/622), CM.3) makes the composer's
> estimate **answerable for** (decision **V5**). `investigations.estimate_calibration_version`
> names the set of CM.3 calibration constants that computed `estimate`, and is present exactly
> when `estimate` is (`investigations_estimate_calibration_version_paired`).
> `investigation_estimate_outcomes` holds one row per investigation with both an estimate and
> actuals: the estimate (its calibration version, depth, tools, alias, source and cost ranges) and
> the actuals, copied at reconciliation, plus two **generated** verdicts —
> `sources_within_estimate`, and `cost_within_estimate`, which is **null** when either side of the
> cost is unknown (an unpriced alias estimated no dollars; an unpriced run spent an unknown amount).
> Its one writer is `record_investigation_estimate_outcome(workspace, investigation)`, an
> idempotent upsert that runs as the caller and returns no row when there is nothing to compare —
> the BI.4 (`V077`) discipline, so recalibration is arithmetic over recorded history.
>
> `V110` ([#556](https://github.com/NobuData/ouroboros/issues/556), CC.2) puts **per-operation
> provenance on the shared draft** (decision **W2**) — mockup 20's `draft v0.3 (2 copilot edits
> applied)` and its `added by copilot` pill, readable by the canvas and the code editor without
> touching a copilot table. `draft_operations` records each typed operation —
> `add_stage{node}`, `set_stage{node}`, `remove_stage{id}`, `add_edge{edge}`,
> `remove_edge{from,to}`, `set_trigger{trigger}`, carrying DSL v1 objects — with its batch, its
> `draft_rev`, the `base_version` it was applied over, and its actor
> (`canvas|code|copilot|suggestion`, with user, session and suggestion references). The
> mockup's `set_guard` is not in the vocabulary yet: DSL v1 has no guard to set. Its one writer is
> `apply_draft_batch()` (security definer): it locks the workflow, applies the batch to the stored
> draft, records it, and moves `workflows.draft_rev` and `workflows.provenance_summary` (batches
> per actor) — the WF-P.1 amendment — atomically; publishing zeroes both. The log is append-only.
> `workflow_draft_node_provenance` gives each stage's origin (`copilot`/`suggestion` until a canvas
> or code operation touches it, then `human`; `published` when inherited), and the consistency
> probe `workflow_draft_replay_mismatches` lists any draft whose log, replayed over its base by
> `workflow_draft_replay()`, is not the stored draft. ci/db holds every stored operation to
> [`schemas/workflow-dsl/operations-v1.json`](../schemas/workflow-dsl/operations-v1.json), which
> `$ref`s the DSL, through [`scripts/draft-ops-parity.mjs`](scripts/draft-ops-parity.mjs) — a DSL
> change that would reject recorded history fails there. `V143`
> ([#1744](https://github.com/NobuData/ouroboros/issues/1744)) has the writer read a stored
> draft over `workflow_blank_document()` — `{"dsl_version": "1.0", "nodes": [], "edges": []}`,
> the stored draft's own keys taking precedence — so a draft built on a blank workflow's `{}` is a
> DSL document, the same one ouroboros-rest judged; it backfills the drafts that lacked those keys. Since
> [#1751](https://github.com/NobuData/ouroboros/issues/1751) canvas and code saves arrive as
> batches too — ouroboros-rest diffs the saved document into these operations and applies them as
> `canvas` or `code` — so a person's edit moves `draft_rev`, is counted in `provenance_summary` and
> reads `human`; the parity check holds those two actors' operations to the envelope only, since a
> person's draft meets the grammar at publish.
>
> `V111` ([#557](https://github.com/NobuData/ouroboros/issues/557), CC.3) records **deep dry
> runs in a domain of their own** (decision **W4**) — mockup 20's dry-run card. `dry_runs` holds
> one dry run of a draft revision (`base_version`, `draft_rev`) against a canonical ticket, with
> the copilot session that proposed it (nullable: the studio can start one; set null when the
> session is swept), `pinned_sha`, `mode` `deep|deep_build` (`deep_build` reserved for CF.3),
> `status` `precheck → running → complete|failed|budget_stopped` (three distinct terminals),
> totals (`cost_cents` **null when unpriced**), `guard_audit` (blocked calls — `[]` on a clean
> run, with a generated `guards_clean`), the R.2 `precheck_findings` and `failure_reason`.
> `dry_run_stages` are the result rows: `verdict` `ok|skipped|failed|not_reached`, `how`
> `llm|replayed|deterministic|skipped` (the card's label is `dry_run_stage_how_label()` —
> `simulated`, `replayed from history`, `skipped`), the composed `note`, `metrics` (a replayed
> row must carry `estimate_ms` **with** `sample_count` ≥ 1, `spread_ms` and `similarity_class` —
> or, since `V121`, `insufficient_history: true` with the count it found and no number)
> and `skip_reason`. `dry_run_artifacts` hold the overlay diff and plan/review excerpts, at most
> 64 KiB with an honest `truncated` flag and `original_bytes`, and a `path_summary` for the diff
> header. A finished dry run and its rows are final. History reads are backed by
> `dry_runs_workflow_history_idx` `(workflow_id, started_at desc)`. **Isolation is asserted**:
> `dry_run_isolation_violations` lists any foreign key between a `dry_run*` table and the run
> plane (`runs` and every table with a foreign-key path into it) and any view reading both — it
> is empty, and `constraints.sql` proves it names a planted coupling. Retention:
> `custom:dry-run` (records) and `custom:dry-run-artifacts` (the bulk, never kept longer than
> the record) through `dry_runs_sweep()`; the application role cannot delete.
>
> `V112` ([#610](https://github.com/NobuData/ouroboros/issues/610), CK.3) holds mockup 22's
> **capability matrix** and the **competitor watch registry** as evidence (decisions **V7**, **V9**).
> `competitors` are a workspace's rivals (`name` unique case-insensitively, `meta`
> `{site, aliases, notes}`); `competitor_watches` say what is watched — `source_kind`
> `release_notes|changelog|github_releases|rss|filings|page`, an `http(s)` `url`, an optional
> `selector` scoping the diff, `cadence` `hourly|daily|weekly`, `enabled`, and `render_required`
> for a JS-rendered page v1 cannot fetch (#637, v2), with `last_snapshot_at` kept by the snapshot
> insert. `competitor_snapshots` are the archive, one linear chain per watch (`previous_id`): a
> `sha256:` `content_hash`, a `content_ref` to the archived content, and a `diff` (≤ 64 KiB) present
> **exactly when the content changed** — two snapshots of a changed page produce one diff. A
> `competitor_diff` source record now names the snapshot whose diff it cites
> (`source_records.snapshot_id`, required for that kind and only that kind, of the investigation's
> own workspace). `capability_matrices` (one per investigation) carry the `us_label` and the
> `rivals` columns in order; `matrix_rows` the capability, `sort_order`, `gap_severity`
> `high|med|low|wip|lead` **with its `severity_derivation`** (a severity cannot change without
> it); `matrix_cells` one per row and subject (`competitor_id` null for us), `status`
> `shipping|partial|none|unknown|wip` and a `note` (`in flight`, `beta`); `matrix_cell_sources`
> link cells to their investigation's sources. Two deferred constraint triggers hold at commit:
> **a cell that is not `unknown` is cited** (`matrix_cells_cited`) and **every row has a cell for
> us and each rival** (`matrix_rows_complete`) — a blank is not an answer. The
> `competitor_tracker_summary` view computes the tracker's sub-line from the registry —
> `4 rivals watched · release notes, changelogs, filings` — counting enabled watches that are not
> `render_required`. Snapshots are never updated; a cited snapshot, and a rival a matrix names,
> cannot be deleted from under them (deferred foreign keys, so a workspace delete still cascades).
>
> `V113` ([#612](https://github.com/NobuData/ouroboros/issues/612), CK.5) makes mockup 22's
> `ROADMAP.md` a **versioned entity whose markdown is a projection** (decision **V8** — one owner, no
> drift). `roadmap_docs` hold the workspace, the investigation it was generated from (nullable, set
> null when it goes; one doc per investigation), the title and `current_version`, which follows each
> new version. `roadmap_doc_versions` are dense from 1 and **immutable** (the WF-P.1 pattern) —
> `structure` (milestones `{key, name, target_date}` with items `{key, title, draft_id, ticket_id,
> ticket_key, mvp, effort, checked}`), `markdown` (the regenerated projection), `generated_by` (the
> skill run) — except `repo_projection` `{state, path, pr_ref, committed_sha, observed_sha}`, whose
> state machine `pending → pr_open → committed → drift_detected` (plus `pending → committed`,
> `pr_open → pending`, `drift_detected → pr_open | committed`) is constrained and shaped per state.
> Items name a Planning draft before the push and the canonical ticket after it, with the draft kept
> and the ticket's `external_key` mirrored as `ticket_key`; refs are checked at write against the
> doc's workspace. Writeback lands in the **next** version. `doc_suggestions` are `user` (a person)
> or `ai` (an agent), with text and an optional `hint`, and move `open → applied` (recording the
> version the re-run produced and who applied it) or `open → dismissed` (who and when), terminal
> and never edited; indexed by `(doc_id, status)`.
>
> `V128` ([#563](https://github.com/NobuData/ouroboros/issues/563), CD.5) lets a skipped row say
> why **as a value**: `skip_kind` (`branch_not_taken | unreached | unresolved_reference |
> nothing_to_do`, allowed only on a skipped row and null on rows older than V128) and, on a
> `nothing_to_do` skip, `skip_input` — the ticket label that would have carried the input the
> stage needed. It also admits an **advisory** suggestion (`proposed_ops` may be `[]`; it has no
> batch to name, so it can be ignored but never applied) and an **unscored** one: `confidence`
> is null exactly when `source = 'llm'` (`dry_run_suggestions_confidence_scored`), and the basis
> is still required.
>
> `V114` ([#558](https://github.com/NobuData/ouroboros/issues/558), CC.4) makes a dry run's
> improvement suggestions **records with a basis**. `dry_run_suggestions` holds one per suggestion:
> `source` `rule|llm` (a rule names `rule_id` and `rule_version`), the rendered `title` and `body`,
> the `evidence` the rule computed, the **`proposed_ops`** Apply executes — V110 draft operations,
> computed when the suggestion is made so Apply never re-derives intent from prose — and a
> `confidence` (0–100) that cannot be stored without its `confidence_basis` (`{method, inputs}`).
> `status` `open → applied | ignored`, settled once; an applied suggestion names the
> `applied_op_batch_id`, which must be a `suggestion`-actor batch of it through
> `apply_draft_batch()`; the suggestion itself is never edited. `dry_run_suggestion_preview()` folds
> its operations over the current draft — what Apply would store. `review_replay_pairs` are
> reviewer-pair replays over historical changes (`agreed`, `disagreement_class` `style|substance`),
> the basis the reviewer-disagreement suggestion's confidence is computed from — CF.5
> ([#574](https://github.com/NobuData/ouroboros/issues/574)) produces them for real.
> `draft_operations.suggestion_id` gains its foreign key (deferred, set null when a swept dry run
> takes its suggestion, which V110's append-only trigger now allows). ci/db's parity step holds
> every suggestion's `proposed_ops` to the DSL, and the seeded-definitions step the draft each one
> produces.
>
> `V115` ([#611](https://github.com/NobuData/ouroboros/issues/611), CK.4) makes mockup 22's
> regression watch card data (decision **V6**). `regression_baselines` hold one baseline per
> workspace, repository, `release_tag` and `metric_key` — a BI metric id (`bi_metric`, held to
> `metric_definitions` through the generated `bi_metric_id`) or an AS/AT case metric
> `<case_key>:<measurement>` (`case_metric`) — with a `metric_class` (`timing | accuracy | resource |
> rate`) and the release's **window as statistics** (`{n, median, spread, spread_kind, unit, from,
> to}`), captured by the release trigger or by a person, and never edited.
> `regression_watch_items` hold a baseline's drift: the latest `current` window (in the baseline's
> unit), the **signed drift with its unit** (`drift_value` + `drift_unit`, `%` or the baseline's
> unit, rendered `+14%` / `+230 ms` by the generated `drift_display`), `severity` `err | warn | ok`,
> and `status` `detected → bisecting → bisected → investigation_open → fix_drafted → fix_running →
> fixed_merged`, or `dismissed`. `regression_watch_items_transition` holds every edge: an item opens
> `detected`; `bisected` needs a `bisect_result` (`{culprit_sha, farm_job_ids, steps,
> confidence_basis}`, the farm jobs the workspace's), `investigation_open` an investigation of the
> workspace with `origin` `regression_watch`, `fix_drafted` / `fix_running` a `fix_ticket_ref`
> (`{kind: ticket | draft, id, key}`, the key the row's own), `fixed_merged` a `pr_ref`
> (`{pull_request_id, key}`), and `dismissed` who, when and why; the bisect result and investigation
> are kept once recorded, and the two terminal states are final. A metric with no replayable test
> rests at `detected` with a `note` (`needs repro`) — or returns there from `bisecting`. One open
> item per baseline. `regression_watch_settings.thresholds` tunes per class and per metric over
> `regression_threshold_defaults()` (timing 5/15 %, accuracy 5/10 %, resource 10/25 %, rate 2/5 %
> lower-is-worse, each beyond 2× the baseline's spread over 5 or 10 samples);
> `regression_threshold(org, metric_key, metric_class)` answers the effective rule. V115 also gives
> `investigations` the `(id, organization_id)` key the item's composite foreign key needs.
>
> `V116` ([#615](https://github.com/NobuData/ouroboros/issues/615), CL.2) records the pages a
> research tool **would not read** — the honest half of the citation ledger. `source_skips` holds
> one row per investigation, tool, `locator` and `reason` (`robots_denied` — robots.txt forbids the
> page, the note naming the rule — or `unsupported_type`, the note saying what the type was, a PDF's
> *papers tool arrives in v2*), with a non-blank `note` (≤ 500), a `meta` object (≤ 8 KiB) and
> `skipped_at`. A repeat is ignored (`on conflict do nothing` on
> `source_skips_investigation_locator_key`); rows are never updated; they cascade with the
> investigation; `ouroboros_app` may select and insert.
>
> `V117` ([#616](https://github.com/NobuData/ouroboros/issues/616), CL.3) runs the competitor
> tracker over V112's registry. `competitor_watches` gains its schedule — `next_check_at` (the
> cadence with ±25 % jitter after a check, a shorter back-off after a failure; stored, so a
> restart does not check everything at once, and moved to a lease's end when a replica claims the
> watch with `for update skip locked`), `last_checked_at`, `last_success_at` (what the tracker's
> health ages), `last_outcome` (`first | changed | unchanged | failed | render_required |
> unsupported | robots_denied`) and `last_note` (≤ 500, the honest sentence — a JS-rendered page's
> *needs the render tier, arriving in v2*), with `competitor_watches_checked_together` and a due
> index on `next_check_at`. `competitor_snapshot_contents` archives each snapshot's
> selector-scoped text (≤ 1 MiB) — what the next check diffs against — and
> `competitor_snapshot_contents_hash` refuses text whose sha256 is not its snapshot's
> `content_hash`; never updated; cascades with the snapshot; `ouroboros_app` may select and
> insert. An unchanged check writes no snapshot.
>
> `V118` ([#617](https://github.com/NobuData/ouroboros/issues/617), CL.4) is the bisect
> primitive's state. `code_bisects` holds one bisect — repository, pool, `test_ref` and optional
> argv `command`, the good and bad refs and commits, the ref each build fetches, the first-parent
> candidate line (`commits`, 1–10 000, oldest first) and the **checkpoint** `lo`..`hi` the culprit
> is still among (`code_bisects_window`), so a restart resumes rather than starts again;
> `max_steps` (⌊log₂ n⌋ + 1, ≤ 32), `status` `running | converged | inconclusive | failed |
> canceled`, `culprit_sha` exactly when converged, `finished_at` exactly when not running.
> `code_bisect_steps` holds one farm job per step — the candidate, its commit, the job (the
> workspace's own, by a composite foreign key) and `verdict` `good | bad` with `decided_at`;
> `code_bisect_steps_guard` refuses a step past `max_steps` or a commit that is not the candidate
> it names. Both cascade with the workspace; `ouroboros_app` may select, insert and update.
> `source_locator_valid()` is widened so a `code` source may also be
> `bisect://<owner>/<name>@<culprit sha>?jobs=<uuid>[,…]` (1–32 jobs) — the converged bisect,
> cited with the jobs that proved it.
>
> `V119` ([#618](https://github.com/NobuData/ouroboros/issues/618), CL.5) is the issue & PR
> history index. `document_imports` holds one imported set — churn interviews, say — at
> `issue-index://<collection>/<name>` (unique per workspace), with its title, description,
> `format` `csv | markdown`, the file's `content_hash` and who imported it;
> `document_import_items` holds its documents — `item_key`, title, `body` (≤ 64 KiB), `labels`,
> `occurred_at`, `meta` (≤ 8 KiB) — at most 2 000 a set, in the set's workspace by a composite
> foreign key. Neither is ever updated (a document is what an investigation cited); both cascade
> with the workspace; `ouroboros_app` may select, insert and delete.
> `history_index_document(title, body)` is the one full-text definition (title weight A, the
> body's first 100 000 characters weight B, English), behind a GIN index on `tickets`,
> `pull_requests` and `document_import_items`. `history_index_entries` is the corpus as one view:
> every canonical ticket, mirrored PR, imported set and document with its `kind`, `locator`
> (`history_index_slug(source name)` + `history_index_key(external_id)` for a ticket,
> `…/pull/<number>` for a PR), `set_key`, labels, `repo`, dates and full-text `document`. **It
> never reads `ticket_sources.kind`** — which tracker fed a ticket is invisible to research
> (decision V2). `ouroboros_app` may select it.
>
> `V120` ([#620](https://github.com/NobuData/ouroboros/issues/620), CM.1) is the investigation
> loop's durable state — what outlives the engine process running it. `investigation_loops`
> holds one row per investigation the loop has started: `loop_version` (`loop-v1`, fixed once
> written), the `attempt` (1, then one more per restart), the **`checkpoint`** the engine wrote
> after its last step (an object ≤ 2 MiB) with `checkpoint_seq` and `checkpointed_at`,
> `duration_ms` across attempts, a cancel request (`cancel_requested_at` / `_by`), and — on a
> failed investigation only (`investigation_loops_failure_when_failed`) — `failure_reason`
> `tool_exhaustion | budget_breach | synthesis_failure | engine_error` with its `failure_detail`.
> Attempt, sequence and duration only move forward (`investigation_loops_checkpoint_forward`), so
> a worker that was replaced cannot overwrite its successor. `investigation_usage` holds one row
> per model call, as the invocation gateway reported it — `seq` (the loop's own number, so a
> re-sent write records a call once), `stage` `plan | select | digest | synthesize`, `alias`,
> `hop`, `connection`, `model`, tokens and `cost_cents` (`numeric`, null when unpriced) — and
> `investigation_spend_cents(investigation)` is the one definition `actuals.spend_cents` is
> written from: `0` with no calls, null when none is priced, otherwise the priced total rounded
> up. `investigation_deliverable_inputs` holds what a playbook produced besides the brief —
> `matrix`, `roadmap_doc` or `fix_draft`, an object ≤ 512 KiB, one per brief and deliverable, of
> the brief's own investigation. `brief_claims.demoted` records that an open question was offered
> as a finding and cited nothing (`brief_claims_demoted_is_open_question`). Usage and deliverable
> inputs are never updated; all three tables cascade with the investigation. `ouroboros_app` may
> select and insert all three and update `investigation_loops`.
>
> `V121` ([#561](https://github.com/NobuData/ouroboros/issues/561), CD.3) is what a dry run's
> replayed rows rest on — no table, only the definitions the estimator in `ouroboros-rest`, the
> Details popover and the dev seed must agree on. **The similarity class:** two builds are
> comparable when the workspace, repository, pool, executor and **configuration class** match;
> `build_config_class(executor, image, command)` is the image **without its tag or digest**
> (`build_image_name()`) plus the whitespace-collapsed command, or the command alone for a shell
> build — so an SDK bump keeps its history and a changed command starts a new one.
> `build_similarity_class()` prints it (`pool · repository · executor · configuration class`).
> **The sample:** `build_replay_sample(org, repo, pool, executor, image, command, until,
> window_days)` returns the count, the median and the **median absolute deviation** of the wall
> time of the *succeeded* similar builds that finished in the window, plus cache context counted
> apart — the warm (ccache hit rate ≥ ½) and cold halves of those that reported statistics, each
> with its own count and median. `test_replay_sample(org, repo, suites, until, window_days)` does
> the same over `test_runs.wall_ms` for complete runs of the repository that reported exactly a
> **suite set** (`test_suite_set()`: a run's distinct suite names, sorted; null takes the set the
> repository last measured), leaving out runs driven by a simulator. Neither applies a floor.
> **The policy:** `replay_estimate_policy()` — a 30-day window and a floor of 20 samples.
> **The words:** `replay_estimate_note(kind, estimate_ms, sample_count, spread_ms)` writes
> `est. 4m 02s (214 similar builds, ±20s)`, or with no estimate *insufficient history — the first
> real build will measure this (7 similar builds found)*. **The record:**
> `dry_run_stage_metrics_valid()` now lets a replayed row carry `window_days`, and — instead of
> `estimate_ms` and `spread_ms` — `insufficient_history: true` with the `sample_count` it found.
>
> `V122` ([#619](https://github.com/NobuData/ouroboros/issues/619), CL.6) widens what a
> `telemetry` source's locator may say — no table, one function. `source_locator_valid()` still
> accepts `telemetry://<segment>[/…]/<window>` with a window of `<n>h|d|w` or a date range, and
> now also: a window of **`baseline:<release tag>`** (the window a release's regression baseline
> was captured over, V115); **two windows compared**, `<window-a>-vs-<window-b>`; and a
> percent-encoded **query string** carrying what narrows the reading
> (`?repo=acme-robotics%2Fhelios-firmware`). That is what lets the build & test telemetry tool
> cite a comparison as one re-runnable locator —
> `telemetry://case/<case key>/hover_drift_cm/baseline:v2.0.4-vs-2026-10-03T02:35:00Z..2026-10-10T02:35:00Z`.
> The tool itself always writes absolute windows; the relative form stays legal for rows already
> stored. The other kinds' rules are unchanged, and the TypeScript mirror is
> `ouroboros-rest`'s `research-tool.citations.ts`.
>
> `V123` ([#625](https://github.com/NobuData/ouroboros/issues/625), CM.6) adds
> `workspace_settings.research_start_role` — the lowest role that may start an investigation:
> `member` (owner, admin and member; the default) or `admin`. `workspace_settings_effective`
> gains the column, so a workspace that never chose reads `member`. A `viewer` never starts
> one, and there is no owner-only value.
>
> `V124` ([#623](https://github.com/NobuData/ouroboros/issues/623), CM.4) gives the regression
> watch service what V115's records did not hold. `regression_watch_settings` gains `metrics` —
> the watched metrics, each `{repo, source, key, class, window_days, replay, nightly_ref}`, where
> `replay` (`{pool, command}` or null) is the metric's replayable test and null means *never
> bisected* (`regression_watch_metrics_valid()`) — the two policy switches `auto_bisect` (default
> true) and `auto_file` (default false: a fix is drafted, never filed, until a workspace opts
> in), `fix_source_id` and `last_compared_at`. `regression_watch_items` gains `bisect_id`, the
> `code_bisects` row an item in `bisecting` waits on. And the two inbox kinds V093 reserved —
> `regression_drift_detected` and `bisect_complete` — get their version-1 declarations: a link
> to the watch, and an admin's **Dismiss drift** that takes a reason.
>
> `V125` ([#624](https://github.com/NobuData/ouroboros/issues/624), CM.5) stores what the two
> paths from a brief to work need. `ticket_drafts` gains `research_provenance` — the provenance
> V037 deferred: `{investigation_id, origin gap|roadmap, capability, severity, item_key, effort,
> sources}`, shape-checked (`draft_research_provenance_valid()`) and held to the batch's
> workspace and the named investigation's own ledger
> (`ticket_drafts_research_provenance_same_workspace`) — plus a milestone of its own
> (`milestone_name`, `milestone_due`, winning over the batch's `target_milestone`) and `labels`
> (`draft_labels_valid()`), because a roadmap files six issues under two dated milestones and
> its MVP flag travels as a label. `roadmap_docs` gains `target_source_id` (the repository the
> file is projected to and the tracker its issues are filed in) and `batch_id` (the one batch
> create-issues composed — unique, so a re-run finds its drafts), both of the doc's workspace
> and set null on delete. `roadmap_pipeline_settings` is the workspace's one pipeline policy:
> `direct_commit`, default false — every projection goes through a pull request unless a
> workspace opts in. And `skills.origin`'s comment now says what `generated` covers: the
> nightly repo-map, and the pipeline's two skills shipped once on first use.
>
> [#558](https://github.com/NobuData/ouroboros/issues/558) seeds mockup 20 from those rows:
> [`R__dev_seed_workspace_copilot.sql`](migrations/R__dev_seed_workspace_copilot.sql) — see
> [What the copilot drafted, and what its dry run said](#what-the-copilot-drafted-and-what-its-dry-run-said).
> Its probes, [`tests/copilot-invariants.sql`](tests/copilot-invariants.sql), and
> [`tests/verify-copilot-invariants.sh`](tests/verify-copilot-invariants.sh), which proves each goes
> red, cover the suggestion vocabularies, every confidence with its basis, non-empty evidence,
> operations that apply, the replay-backed 81% basis, references into the shared universe and W7's
> unresolved references.
>
> [#484](https://github.com/NobuData/ouroboros/issues/484) (BQ.5) seeds mockup 17 from those rows:
> [`R__dev_seed_workspace_settings.sql`](migrations/R__dev_seed_workspace_settings.sql) — see
> [Who may do what, and where the record goes](#who-may-do-what-and-where-the-record-goes). Its
> probes, [`tests/settings-invariants.sql`](tests/settings-invariants.sql), and
> [`tests/verify-settings-invariants.sh`](tests/verify-settings-invariants.sh), which proves each
> goes red when its rule is broken, cover policy immutability, explicit capabilities, retention
> floors, sealed and hash-only keys and derived truth.
>
> [#460](https://github.com/NobuData/ouroboros/issues/460) (BM.4) seeds mockup 16 from V093–V097:
> [`R__dev_seed_workspace_triage_inbox.sql`](migrations/R__dev_seed_workspace_triage_inbox.sql) —
> see [What is waiting on a person](#what-is-waiting-on-a-person). Its probes,
> [`tests/inbox-invariants.sql`](tests/inbox-invariants.sql), and
> [`tests/verify-inbox-invariants.sh`](tests/verify-inbox-invariants.sh), which proves each goes red,
> cover vocabulary coverage, idempotency keys, one resolution per item, hash-only tokens, scoped
> allow-once grants, the weekly metrics against an oracle, and the cards against the universe.
>
> [#509](https://github.com/NobuData/ouroboros/issues/509) (BU.4) seeds the page those three built
> for, and plants the **corpus** rather than the answers:
> [`R__dev_seed_workspace_metrics_analyzer.sql`](migrations/R__dev_seed_workspace_metrics_analyzer.sql)
> is ninety days of helios-firmware builds, log tails, merges, waivers and pool windows, with mockup
> 18's three duration shifts in the data. BV.2's own change-point analyzer, run over it by
> [`tests/verify-analyzer-rediscovery.sh`](tests/verify-analyzer-rediscovery.sh), must emit exactly
> the findings the seed stored; every pattern figure is computed from the rows; and
> [`tests/analyzer-invariants.sql`](tests/analyzer-invariants.sql) with
> [`tests/verify-analyzer-invariants.sh`](tests/verify-analyzer-invariants.sh) are its red-then-green
> probes — see [What it could have done better](#what-it-could-have-done-better).
>
> [#436](https://github.com/NobuData/ouroboros/issues/436) (BI.5) seeds the page those four built
> for: [`R__dev_seed_workspace_metrics.sql`](migrations/R__dev_seed_workspace_metrics.sql) is
> ninety days of `metric_daily` in which **components are seeded and every value is computed**,
> so mockup 15's KPIs, deltas and insight lines fall out of the registry's own arithmetic — see
> [What it all added up to](#what-it-all-added-up-to). Its probes,
> [`tests/insights-invariants.sql`](tests/insights-invariants.sql), assert grain uniqueness,
> `value = numerator / denominator`, the registry behind every `metric_id`, the cause and effort
> vocabularies and the `meta` shapes over the stored rows, and
> [`tests/verify-insights-invariants.sh`](tests/verify-insights-invariants.sh) proves each one goes
> red when its rule is removed.
>
> `V082` ([#439](https://github.com/NobuData/ouroboros/issues/439), BJ.3) registers the popovers of
> mockup 15's model scoreboard as family `scoreboard`. `scoreboard_merged` is the row: task kind
> × serving hop, primary versus fallback, and the low-sample threshold. `scoreboard_cost_per_success`
> covers `$ / success`, with tokens shown when any usage is unpriced. `scoreboard_trend` compares
> against the prior window. The untouched column reuses `merged_untouched_rate`, because I6 allows
> one definition. Like `calibration`, the family is read from the source planes, so no extractor
> fills it and it has no `metric_daily` rows.
>
> `V083` ([#438](https://github.com/NobuData/ouroboros/issues/438), BJ.2) registers what mockup
> 15's *Tokens by stage* card needs: `tokens_by_task_kind` — `tokens` broken out by the task kind
> the usage was recorded for, which adds `task_kind` to the closed dimension vocabulary — and
> `local_tokens`, the tokens a provider on the workspace's own hardware served (the numerator of
> the card's local share). Both are cost-family sums on the daily grain. Usage with no task kind
> is in `tokens` and in no bar, and the caveat says so.
>
> `V126` ([#562](https://github.com/NobuData/ouroboros/issues/562), CD.4) gives the dry-run
> orchestration the two things V111 did not. **`workspace_settings.dry_run_cap_cents`** — the
> most one deep dry run may spend, in integer cents: 1–100000, default `1000` (`$10.00`), read
> through `workspace_settings_effective` like every other setting. It is a cap of its own
> rather than the org policy's `spend_guard.per_run_cap_cents`, which governs real loops; the
> orchestrator stops a dry run at the lower of it and the draft's own spend guard. And
> **`dry_runs.status = 'cancelled'`** — a fourth terminal state, for a run a person stopped:
> reached only from `running` (`dry_runs_transition`), carrying **no** `failure_reason`
> (V111's `dry_runs_failure_reason` is unchanged — nothing failed), final like every other
> end, and closed to new stage and artifact rows (`dry_run_children_open`). The rows the run
> had reached are its record.

> `V084` ([#440](https://github.com/NobuData/ouroboros/issues/440), BJ.4, decision **I9**) is the
> weekly Insights email's storage. It holds no metric — the email is assembled from the page's own
> payload — only consent, a schedule and a record:
>
> - `insights_digest_subscriptions` — one row per (workspace, person). **Opt-in is the row**:
>   there is no `enabled` column, and nobody is subscribed until they ask. Membership is checked
>   against BetterAuth's `member` at send time rather than by foreign key.
> - `insights_digest_schedules` — a workspace's weekly slot, `weekly_day` (ISO 1–7) and
>   `weekly_time` (UTC, whole minutes), as V080 stores a schedule. No row means Monday 09:00,
>   which the service applies.
> - `insights_digest_runs` — one row per (workspace, slot). The unique key
>   `insights_digest_runs_slot_key` is the claim across replicas. `content` (the assembly, with
>   `window_from`/`window_to` and `content_version`) is set **once** and every send of the run
>   renders from it, so a retry cannot print different numbers from the ones the row records.
>   `insights_digest_runs_guard` refuses to move a run's slot, revise its content or undo its
>   completion.
> - `insights_digest_sends` — the send audit: one row per (run, person, attempt), inserted
>   `claimed` **before** the mail leaves (the unique key `insights_digest_sends_attempt_key` stops
>   two senders mailing one person) and settled `sent` or `failed` exactly once.
>   `insights_digest_sends_guard` allows that one transition and the person foreign key's own
>   set-null, nothing else. The row keeps the SHA-256 of the unsubscribe token its mail carries —
>   never the token — and the recipient's address, which outlives the person: the audit is *what
>   was sent, to whom*. A deleted workspace takes all four tables' rows with it.

> `V130` ([#531](https://github.com/NobuData/ouroboros/issues/531), BY.1) is the Chat Ops domain's
> first migration: an installed chat workspace, its channels, and routes that target them.
>
> - **`chat_connections`** — one row per (workspace, `platform` `slack | teams`, platform
>   workspace id): `workspace_name`, `bot_user_id`, `install_meta` (`scopes`, `app_id`,
>   `app_version`), `installed_by`/`installed_at`, `last_verified_at`. **`bot_token_sealed` is the
>   vault's text envelope by CHECK** and is in no view: read paths select
>   `chat_connections_public`, which does not reference the column, and
>   [`tests/constraints.sql`](tests/constraints.sql) asserts no view depends on it.
> - **Revocation is a state.** `status` is `active | revoked | error`; `status_detail` carries the
>   platform's reason and is null exactly when active. A revoked connection may drop its token, an
>   active one must hold it, a re-install revives the same row, and `ouroboros_app` cannot delete.
> - **One active Slack connection per workspace** — `chat_connections_one_active_slack`, proven
>   under a race by [`tests/verify-chat-connection-guard.sh`](tests/verify-chat-connection-guard.sh).
>   `teams` is reserved for [#547](https://github.com/NobuData/ouroboros/issues/547): storable,
>   and counted by nothing.
> - **`chat_channels`** — `channel_id` (the address) and `channel_name` (the label, without `#`)
>   kept apart so a rename breaks no route; `is_private`, `joined` with `joined_at`,
>   `member_count`, `purpose_tag`, `archived`. *Not joined* and *archived* are separate facts.
> - **`notification_routes` gains `chat_channel_id` and `dm_on_call`** (the BR.4 amendment —
>   the route row is the binding). Only a Slack route carries either; an **enabled** Slack route
>   has a channel, the on-call DM, or is `needs_you_dm`; and the channel is the route's own
>   workspace's and platform's, by a deferred foreign key that also keeps a targeted channel from
>   being deleted. `notification_routes_effective` was unchanged by this migration; `V134`
>   ([#536](https://github.com/NobuData/ouroboros/issues/536)) lifts the Slack lock for a
>   workspace with an active connection.
> - Connection and channel rows are configuration, not telemetry: they are in no retention class
>   ([#482](https://github.com/NobuData/ouroboros/issues/482)).

> `V131` ([#532](https://github.com/NobuData/ouroboros/issues/532), BY.2) records every card
> published and every command invoked.
>
> - **`chat_messages`** — `kind` `decision_card | event_card | command_reply | system_line`;
>   `card_kind` (a decision kind's id, or `loop_finished | build_green | build_failed | digest`);
>   `refs` in BM.1's typed shape, each resolving in the message's workspace
>   (`chat_messages_refs_resolve`); `facts` (the figures a renderer prints); a decision card's
>   `state` `open | resolved` with `outcome`, `resolved_by`, `resolved_at`; `decision_item_id`,
>   whose kind is the row's `card_kind` by foreign key; `thread_ts`, `escalated_at`, `posted_at`,
>   `edited_at`. **No platform markup is stored** — a row re-renders from these.
> - **The edit key and the lookup** — `platform_ts` is null until the platform answers, then
>   unique per channel; `chat_messages_platform_ts_key` leads with it.
> - **Dedupe** — `payload_digest` (SHA-256 hex) with `dedupe_bucket`, `posted_at` binned to the
>   hour: `chat_messages_dedupe_key` is unique on (channel, digest, bucket), so a retried publish
>   creates no row. A retry that crosses the top of the hour is not caught by it;
>   `chat_messages_one_open_decision_card` — one **open** decision card per (channel, item), with
>   no window — is what keeps a decision to one answer path.
> - **`chat_commands`** — `surface` `slack | console`, `command`, parsed `args`, `raw_text`,
>   `outcome` `ok | error | denied | unlinked | async_pending`, `result_ref`, `error_detail`,
>   `invoked_at`, `completed_at`. A Slack invocation always keeps `platform_user_id`; an `unlinked`
>   one has no link. **`invoker_link_id` has no foreign key yet** — BY.3
>   ([#533](https://github.com/NobuData/ouroboros/issues/533)) adds it with the links table.
> - **Audit linkage** — `chat_commands.audit_event_id` names the command's `audit_events` entry,
>   and the services write chat provenance as
>   `detail.chat = {connection_id, channel_id, message_id}`, which V102's GIN index answers by
>   containment. No trigger writes audit rows.
> - **Retention** — classes `custom:chat-messages` and `custom:chat-commands` through
>   `chat_records_sweep()`: commands are never cut earlier than messages, and an open decision
>   card and a pending command are never swept. The application role cannot delete either table.
> - The mirror's read is `chat_messages_channel_posted_idx` (`channel_id, posted_at desc, id desc`).
>
> [`R__dev_seed_workspace_triage_slack.sql`](migrations/R__dev_seed_workspace_triage_slack.sql)
> seeds `acme-robotics`' Slack workspace, three channels and mockup 19's stream — see
> [The development seed](#the-development-seed).

> `V132` ([#533](https://github.com/NobuData/ouroboros/issues/533), BY.3) turns a platform user
> into a member, and names the human an escalation DMs.
>
> - **`chat_identity_links`** — `platform_user_id` ↔ `member_id` on a connection, `state`
>   `linked | pending | revoked`, `verified_via` `oauth_session | email_match_confirmed |
>   admin_assigned` (**a linked row cannot exist without it**), `display_name_cache`, `linked_at`,
>   `revoked_at`, `revoked_by`. Unique per connection in both directions among non-revoked rows —
>   and `chat_identity_links_platform_user_key` is the one indexed read behind *who is this?*.
> - **Pending is a handshake** — `link_token_hash` (SHA-256, never the token) and `expires_at`,
>   both cleared when the row leaves pending, so the token works once; an expired one cannot be
>   confirmed.
> - **Revoked is kept and final.** Linking again is a new row; commands invoked under the old one
>   still point at it. `ouroboros_app` cannot delete.
> - **A member who leaves is revoked by the database** — a trigger on BetterAuth's `member`
>   revokes their links, switches off their on-call assignments and clears `member_id`; the link
>   keeps `user_id`, copied from the member when it was made, so it still names a person.
> - **`on_call_assignments`** — one active designee per (workspace, `scope`); `scope` is an open
>   slug defaulting to `decisions`. Activation requires a `linked` identity on the workspace's
>   active Slack connection, and a designee whose link is revoked is stood down, leaving on-call
>   empty rather than a dead end. A connection going to `error` or `revoked` touches no assignment.
> - **`chat_commands.invoker_link_id` is now a foreign key** to a link of the command's own
>   connection (deferred, no action).
> - **Audit** is the services', with one vocabulary: `chat.identity_linked`,
>   `chat.identity_unlinked`, `chat.on_call_assigned`.

> `V133` ([#537](https://github.com/NobuData/ouroboros/issues/537), BZ.3) gives every decision
> item the number a person types: **`q-231` is `'q-' || decision_items.short_seq`**.
>
> - **Per workspace, from 1, assigned by the database.** `decision_items_short_seq_allocate`
>   takes a transaction-scoped advisory lock keyed on the workspace and gives the new item the
>   workspace's highest number plus one — `V045`'s `loop_seq` allocator, chosen over `V106`'s
>   counter table because an item is filed by an upsert: a counter bumped in a BEFORE INSERT
>   trigger stays bumped when `decision_item_emit` turns into a refresh, and `max + 1` spends
>   nothing.
> - **Never supplied, never changed.** An insert that brings a `short_seq` is refused, and
>   `decision_items_short_seq_fixed` refuses an update that moves one.
> - **Unique per workspace** (`decision_items_organization_short_seq_key`) — which is the lookup:
>   `where organization_id = $1 and short_seq = 231`. There is no lookup function.
> - **Never reused.** Nothing deletes an item (`ouroboros_app` holds no `delete`); a number goes
>   only with its workspace.
> - **Existing items are back-filled** in `created_at, id` order per workspace, with the table's
>   triggers off so no `updated_at` moves. A freshly seeded database numbers `acme-robotics`'
>   sixteen items `q-1`…`q-16` in the order the seed files them — the three open cards are
>   `q-1` (merge approval), `q-2` (allow once) and `q-3` (claim waiver); a database that held
>   them before `V133` numbers them by age instead.
>
> `V134` ([#536](https://github.com/NobuData/ouroboros/issues/536), BZ.2) records what is
> *about to be* said in a channel, and lets a Slack route deliver.
>
> - **`chat_outbox`** — the durable intent behind every `chat_messages` row, written in the
>   transaction of the event that caused it: a target (one channel, or one person to DM), a
>   `post` or an `update` of a stored message, the card's kind and the `subject` it is rendered
>   from (ids and instants, never prose), and the route that sent it there. `dedupe_key` is the
>   SHA-256 of what the row is about and is unique per target, so the same thing is intended
>   once. `pending` rows carry `next_attempt_at` and are claimed `for update skip locked`; a row
>   settles as `sent`, `absorbed` (the message already existed), `skipped` (nowhere left to say
>   it) or `dead_lettered` (attempts ran out — `last_error` says why). The application role may
>   delete: the dispatcher prunes settled rows.
> - **`notification_routes_effective` follows the connection.** A Slack route is locked —
>   *connect Slack first* — exactly while its workspace has no active Slack connection, and
>   delivers when enabled once it has one. PagerDuty stays locked (BT.3).
>
> `V135` ([#538](https://github.com/NobuData/ouroboros/issues/538), BZ.4) makes a decision card's
> *escalates to the Needs-you inbox in 26m* a fact rather than a caption.
>
> - **`decision_escalation_timers`** — one row per decision item, started
>   (`decision_escalation_timer_start`, once — a second card for the same decision shares it)
>   when the item's card is first intended for a channel, and due at the item's filing instant
>   plus its window: the two numbers the card's footnote prints. It ends exactly one way —
>   `fired_at`, or `cancelled_at` with a `cancel_reason` of `resolved`, `snoozed` or `withdrawn`
>   — and a settled timer never changes again (`decision_escalation_timers_settled_fixed`), nor
>   does a pending one's item, window or due instant. A timer that came due while the process
>   was down is still pending, and fires once on recovery. A timer that ended is not started
>   again: an item that is snoozed and wakes has no pending timer.
> - **The window is the kind's, unless the workspace says otherwise.**
>   `decision_escalation_overrides` holds a workspace's own window for a kind, within the
>   bounds a kind's own is (`> 0`, at most 7 days) and only for a declared kind;
>   `decision_escalation_window` answers the override, else the item's pinned kind version's.
>   A timer copies the window it started with, so a later override moves no running timer.
> - **Cancelling is the database's.** `decision_items_cancel_escalation` cancels the pending
>   timer the moment its item leaves `open` — answered, snoozed or expired — in the transaction
>   that moved it, so nothing has to hear about it for *a cancelled timer never fires* to hold.
> - **Escalating raises the item.** `decision_escalation_fire` refuses a timer that is not due,
>   has fired or was cancelled; otherwise it stamps the timer, `decision_items.escalated_at`
>   and `chat_messages.escalated_at` on the item's open decision cards, together.
>   `escalated_at` is stamped once and never moved or cleared
>   (`decision_items_escalated_at_fixed`); severity stays as the kind declared it.
>
> `V136` ([#539](https://github.com/NobuData/ouroboros/issues/539), BZ.5) makes the second
> surface `chat_commands` has named since `V131` — the app's own console — writable.
>
> - **A console command has no connection.** `chat_commands.connection_id` is nullable, and
>   `chat_commands_surface_shape` says which surface may leave it out: a Slack command always
>   has its connection and its platform user; a console command has neither, nor a channel or
>   an identity link. A workspace that never installed the Slack app still gets the grammar,
>   and removing a connection takes its Slack commands and leaves the console's trail.
>   With no connection to reach its workspace through, a command's own `organization_id` is a
>   key to the workspace (`chat_commands_organization_fk`, cascading), so a console command
>   names a workspace that exists and goes when it does.
> - **Who it acted as is a column.** `invoker_user_id` is the person the command ran as, on
>   both surfaces: the signed-in session's person in the console, the identity link's person
>   in Slack — null for an unlinked attempt. Existing Slack rows are back-filled from their
>   link. It is set null when the person is deleted: the row is a trail and outlives them.
>   `chat_commands_invoker_user_idx` reads one person's commands in a workspace, newest first.
> - **A late result is kept.** An asynchronous command answers at once and finishes later;
>   Slack is told through its `response_url`, and the console asks again — so `settled_reply`
>   stores what the command finally said: `{"text": …, "link": {"label": …, "url": …}}`, the
>   text a non-empty string and the link optional but whole
>   (`chat_commands_settled_reply_shape`), and only on a command that has completed
>   (`chat_commands_settled_reply_when_complete`).
>
> `V137` ([#542](https://github.com/NobuData/ouroboros/issues/542), CA.2) gives the channel
> mirror what it reads off a command: what it said, and which channel it was typed under.
>
> - **What a command said at once is kept.** `chat_commands.reply` is the words a command
>   answered with the moment it was typed, on both surfaces and whatever the outcome, in the
>   shape `settled_reply` has — `{"text": …, "link": {"label": …, "url": …}}`, the text a
>   non-empty string and the link optional but whole (`chat_commands_reply_shape`). Null means
>   nothing is recorded: a row from before `V137`, or a command that said nothing. It carries
>   no completion rule — a pending command has its acknowledgement in `reply` and, until it
>   settles, no `settled_reply`.
> - **A console command may be typed under a channel.** `chat_commands_surface_shape` no
>   longer refuses a console row a `channel_id`: a command typed in a channel's mirror names
>   that channel, one typed in the palette names none. It still has no connection, no platform
>   user and no identity link.
> - **The channel is the row's own workspace's.** `chat_commands_channel_fk` ties a channel to
>   the command's *connection*, and says nothing when the connection is null — so
>   `chat_commands_channel_organization_fk` (`channel_id, organization_id` →
>   `chat_channels`) holds on every surface: a console command cannot name another
>   workspace's channel, or one that does not exist.
> - **A console command outlives the channel it was typed under.** Before a channel row is
>   deleted, the trigger `chat_channels_release_console_commands` sets its console commands'
>   `channel_id` to null and keeps the rows, so removing a connection still leaves the
>   console's trail (`V136`); the channel's Slack commands go with it, as before.
>
> `V138` makes a ticket source removable. `V030` and the migrations after it already cascade
> from a source to everything mirrored through it — its tickets, pull request records, planning
> mirrors and the draft batches that target it — and a roadmap document (`V125`) keeps its row
> and loses the pointer. Removing a source nevertheless failed on
> `roadmap_docs_targets_same_workspace`: with the batch already cascaded away, clearing
> `target_source_id` re-checked a `batch_id` that pointed at nothing.
>
> - **A pointer is checked when it changed.** The trigger now tests the source, or the batch,
>   only when that column — or the workspace it is checked against — is what the statement
>   changed. What it refuses is the same: neither may name another workspace's row.
> - **One thing still keeps a source.** A draft batch that an analyzer suggestion was drafted
>   into cannot be deleted (`analysis_suggestions_draft_batch_id_fkey` restricts, and a drafted
>   suggestion is frozen), so neither can the source it targets. `ouroboros-rest` counts those
>   first and answers `409 ticket_source_in_use`.

> **If you have a database from before `V002` landed, reset it.** `V002` filled a version
> number `V003` had already passed, so a database carrying `V003` sees a pending
> migration *below* its current version — which `validate` rejects, and `migrate`
> therefore refuses before applying anything:
>
> ```
> ERROR: Validate failed: Migrations have failed validation
> Detected resolved migration not applied to database: 002.
> ```
>
> `docker compose down -v && docker compose up` from the repo root, or
> `ouroboros-db/scripts/clean-dev` followed by `ouroboros-db/scripts/migrate` for a
> database the stack does not own. Nothing is lost that a dev seed will not put back.
> `outOfOrder` stays off in [`flyway.toml`](flyway.toml) rather than being loosened for
> one gap that cannot recur — every version through `V003` is now taken, and a database
> created from empty applies them in order and never meets this.

## Purpose

The **tenancy database** — the PostgreSQL schema every other module hangs off, and the
Flyway migrations that own it. Organizations and their sign-in domains, people and the
accounts they authenticate with, per-organization membership roles, sessions, and GitHub
org/repo enablement live here — and, since `V008`, the **read-model** the product renders
over that boundary: what the loop has been doing, one row per run, since `V009` what
it will do next, one row per queued issue, since `V010` what it has spent doing so,
one row per call, and since `V011` what each workspace has told the loop it may do
unattended, one row per organization. Since `V014` it also holds the **backlog those runs
are drawn from** — one row per mirrored GitHub issue, which is a cache and not a fork
(decision **K3**). Since `V015` it also holds the **model providers a workspace has
configured and the aliases its routes name** — the foundation mockups 06, 07 and 21 all
read, and the only place a raw provider model string lives (decision **M1**) — and since
`V016` the **routing matrix over them**: which kinds of work exist, the one route each has,
and the ordered chain of aliases that route falls back through — with `V018` adding the
**escalation rules that modify a route** when an issue is large, labelled or docs-only.

Flyway is the **sole owner of DDL**. No application module creates or alters tables;
`ouroboros-rest` reads and writes through Kysely against a schema this module defines.

## Stack

| Concern | Choice |
|---|---|
| Database | PostgreSQL 17 |
| Migrations | Flyway 13, run from its container — no local Java required |
| Language | Plain SQL (no templating, no ORM DSL) |
| Schema | `ouroboros` |
| Configuration | [`flyway.toml`](flyway.toml) — one file, read by every path |
| CI | `flyway migrate` + `validate` against a throwaway PostgreSQL |
| Image | [`Dockerfile`](Dockerfile) — the migrations as a one-shot task, published by `publish/db` |

## Run

### The database

The short way, from the **repo root**, is the same command that starts everything else:

```bash
yarn dev                      # this database, migrated, plus the application services
```

That runs [`scripts/dev`](scripts/dev) first and waits for it: PostgreSQL up, healthcheck
passed, migrations applied. Run it directly — `ouroboros-db/scripts/dev` — for the data
tier alone. It goes through the compose file for both halves, which is what guarantees
the migration lands in the database it just started; `run.sh` below is the tool for
migrating a database that is already running somewhere else.

The stack it drives comes from the repo-root compose file
([#10](https://github.com/NobuData/ouroboros/issues/10)), and is equally usable by hand.
Run these from the **repo root**, not from this directory:

```bash
docker compose up             # PostgreSQL 17 on :5432, migrations applied
docker compose up db          # the database alone, without a migration pass
docker compose down           # stop; the data survives
docker compose down -v        # reset — drops the volume and all data
```

`up` starts PostgreSQL, waits for its healthcheck, then runs `flyway migrate` and exits;
the database stays up. It is safe to repeat — Flyway applies only what is pending, so a
second `up` reports "no migration necessary". The stack is the one place the development
seed is switched on, so what it leaves behind is a database with the demo tenant in it —
see [The development seed](#the-development-seed). No `.env` file is needed: every value
has a development default. Copy the repo-root `.env.example` to `.env` to change any of
them.

Confirm what was applied by reading Flyway's own history table:

```bash
docker compose exec db psql -U ouroboros -d ouroboros \
  -c 'select version, description, success from ouroboros.flyway_schema_history
      order by installed_rank;'
```

Or connect from the host with the development credentials — user `ouroboros`, password
`ouroboros`, database `ouroboros` on port 5432:

```bash
PGPASSWORD=ouroboros psql -h localhost -p 5432 -U ouroboros -d ouroboros
```

A reset is `docker compose down -v` followed by `docker compose up`: the named volume is
dropped, PostgreSQL initialises an empty cluster, and every migration is applied again
from scratch.

If `up` fails with `bind: address already in use`, something else on the machine already
holds 5432 — a system PostgreSQL, or another project's stack. Publish this one somewhere
else instead of stopping that:

```bash
OURO_DB_PORT=45432 docker compose up
```

The port only changes where the database is published on the host; inside the compose
network it is always `db:5432`, and it is only ever published on `127.0.0.1`.

### The four commands

`docker compose up` migrates on the way up, which covers most days. These are for
everything else — a migration you just wrote against a database already running, a
PostgreSQL installed on your machine, a server across the network:

```bash
ouroboros-db/scripts/migrate     # apply what is pending
ouroboros-db/scripts/info        # applied and pending versions
ouroboros-db/scripts/validate    # checksums and naming rules
ouroboros-db/scripts/clean-dev   # drop everything — development databases only
```

They connect by host and port like any other client, so **nothing has to be
containerised**. Out of the box they point at `localhost:5432`, which is both a default
PostgreSQL install and — with the port the compose stack publishes — the compose
database. Point them anywhere else with the `OURO_*` variables below:

```bash
OURO_DB_PORT=45432 OURO_DB_SCHEMA=scratch ouroboros-db/scripts/info
```

`clean-dev` drops **every object in the schema**, which is the reset for a migration you
have edited after it was applied — `validate` will refuse that database until you do.
Three things stand in its way, and all three have to be got past deliberately:
`flyway.toml` disables `clean` outright, only [`flyway.dev.toml`](flyway.dev.toml)
re-enables it and only `clean-dev` loads that file, and `clean-dev` itself refuses any
host that is not this machine and asks for the database name back before it drops
anything:

```bash
ouroboros-db/scripts/clean-dev          # names the database, waits for you to type it
ouroboros-db/scripts/clean-dev --yes    # no prompt — scripted resets and CI
```

There is deliberately no `scripts/clean`.

### The development seed

`docker compose up` leaves a database with data in it: the demo content every screen in
[`../docs/mockups`](../docs/mockups) is drawn around — mockup 01 Step 2's three
organizations and mockup 02's dashboard, number for number — so a UI has something to
render and an e2e test has something to assert against by name.

It is **sixteen migrations**, because they answer sixteen questions and change on different
days:

| File | Holds | Issue |
|---|---|---|
| [`R__dev_seed.sql`](migrations/R__dev_seed.sql) | *Who exists* — the workspaces, the people, and where the loop may run | [#23](https://github.com/NobuData/ouroboros/issues/23) |
| [`R__dev_seed_dashboard.sql`](migrations/R__dev_seed_dashboard.sql) | *What the loop has done* — runs, queue, spend, and the auto-merge switch | [#68](https://github.com/NobuData/ouroboros/issues/68) |
| [`R__dev_seed_intake.sql`](migrations/R__dev_seed_intake.sql) | *What it has an opinion about next* — mockup 03's nine mirrored issues and the estimates behind their effort chips | [#103](https://github.com/NobuData/ouroboros/issues/103) |
| [`R__dev_seed_providers.sql`](migrations/R__dev_seed_providers.sql) | *What it is allowed to call* — mockup 07's five provider cards, their discovered models, and the spend behind their meters | [#221](https://github.com/NobuData/ouroboros/issues/221) |
| [`R__dev_seed_routing.sql`](migrations/R__dev_seed_routing.sql) | *How it decides which one to call* — mockup 06's aliases, task kinds, chains, escalation rules, and the routed calls its numbers are computed from — and, since [#582](https://github.com/NobuData/ouroboros/issues/582), *what the registry says about the same names*: mockup 21's eighth (unbound) alias, the params behind every chip, the one price override, and run #482's resolution snapshot — and, since [#622](https://github.com/NobuData/ouroboros/issues/622), the `research-plan` and `research` task kinds, their routes and the `researcher-long-ctx` alias mockup 22's composer pill resolves to | [#192](https://github.com/NobuData/ouroboros/issues/192), [#582](https://github.com/NobuData/ouroboros/issues/582), [#622](https://github.com/NobuData/ouroboros/issues/622) |
| [`R__dev_seed_audit.sql`](migrations/R__dev_seed_audit.sql) | *Who touched the keys* — the credential trail mockup 07's **Audit log** sheet opens, including a failed rotation and a lease grant with no actor | [#225](https://github.com/NobuData/ouroboros/issues/225) |
| [`R__dev_seed_sources.sql`](migrations/R__dev_seed_sources.sql) | *Where the work comes from* — the two trackers `acme-robotics` ingests from: a `github` source over its four enabled repositories, and a `jira` source with no repository in it at all, both connected (sealed development credentials, `active`) since [#275](https://github.com/NobuData/ouroboros/issues/275) | [#138](https://github.com/NobuData/ouroboros/issues/138), [#275](https://github.com/NobuData/ouroboros/issues/275) |
| [`R__dev_seed_ticket_planning.sql`](migrations/R__dev_seed_ticket_planning.sql) | *The work and the plan over it* — mockup 09's planning page: a canonical backlog of fifty-two GitHub tickets whose aggregates are the *Tracker Sync* and *Backlog Health* cards, the five gantt lanes with months relative to `now()`, and the six-draft OTA batch sized through `issue_estimates.draft_id`; plus mockup 10's closed `#482`, for the run simulator | [#275](https://github.com/NobuData/ouroboros/issues/275), [#307](https://github.com/NobuData/ouroboros/issues/307) |
| [`R__dev_seed_farm.sql`](migrations/R__dev_seed_farm.sql) | *The machines that build it* — mockup 08's build farm: two pools with their executor configuration, six runners of which one is `removed` and one fell back to a bearer token, forty-nine builds — the forty-ninth being run `#482`'s `forge-02` reservation, added by [#302](https://github.com/NobuData/ouroboros/issues/302) — whose aggregates are the whole stat row (`23` today, `19 clean · 3 retried · 1 failed`, `4m 12s ▼ 38s`, `78%`), and the five chunks of the LIVE card's log. **Dev-only matters more here than anywhere else in the directory: a `runners` row claims a machine somewhere is heartbeating** | [#249](https://github.com/NobuData/ouroboros/issues/249) |
| [`R__dev_seed_workflows.sql`](migrations/R__dev_seed_workflows.sql) | *What it does with it* — mockup 04's studio: the rail's five workflows, `standard-fix`'s twelve-node canvas at v14 with the fourteen versions that number implies, the draft the page head's *Last edited 2h ago* is read from, and the paused `hotfix-p0` behind the rail's err-dot | [#136](https://github.com/NobuData/ouroboros/issues/136) |
| [`R__dev_seed_run_console.sql`](migrations/R__dev_seed_run_console.sql) | *One run, in detail* — mockup 10 for `#482`, caught mid-flight at 12m 40s: the nine-entry transcript with both diff payloads, the gate's return and the live `47/63`, all watermarked `simulated` (decision **R4**); three changed files and two commits under the squash snapshot; the four `token_usage` rows the `212k / 400k` and `$1.14 / $2.50` meters divide; the `forge-02` reservation; and the four guardrail verdicts. Every instant is an offset from `runs.started_at`, so the page's own arithmetic is exact at any hour | [#302](https://github.com/NobuData/ouroboros/issues/302) |
| [`R__dev_seed_test_results.sql`](migrations/R__dev_seed_test_results.sql) | *What the builds proved* — mockup 11 for the same `#482`: Build 1 `49/63 · 14 failed` at `a3f19c2`, Build 2 `61/63 · 2 failed`, Build 3 running the failed set at `f42b9a0` (61 passed, 1 failed, 1 flaky, `6m 12s · 4m sim · 2m 12s physical`); the five suites on their platforms; the HIL overshoot `2.4%` against a `2.0%` max and the frame-order `0 (was 37 in build 1)`; the telemetry case passed on retry 2/3 and scored `watching` by flake formula 1 over its history in `#479` and `#482`; a heuristic product-bug hint; both PR intents on; four artifacts plus Build 2's coverage report. **Every figure is computed** — totals by recount, `▲ 12` as a difference, the verdict by `hil_verdict()`, the comparative by V053's trigger, the flake state by `flake_state_next()`, `87.4% (+0.6%)` by `test_run_coverage` — and every instant, retention included, is an offset from `runs.started_at`. Where it and mockup 10 cannot both hold (the clocks, the shas, the farm) the header says which gave way | [#328](https://github.com/NobuData/ouroboros/issues/328) |
| [`R__dev_seed_verification.sql`](migrations/R__dev_seed_verification.sql) | *What the PR has to show before it merges* — mockup 12's PR `#514`, the outcome of `#482`: revision 1 at `3f9c2ae` blocked (test suite and HIL red on Build 3's `2.4%`) and revision 2 at `b7e41d0` live at `5 / 7` green, with `model_review` `unavailable` and `human_approval` `not_required`; seven gates from the `standard-fix@v14` pin, each verdict's line composed from the row its `evidence_ref` cites; a fourth test attempt (Build 4, `63/63`, overshoot `1.7%`) and two finished `forge-01` builds for those citations; five criteria (four verified with typed evidence, one waived against the AS.4 thermal waiver it seeds); three thread entries, both model rows `simulated`; the unarmed squash plan with V058's template message; and two ledger rows that bring the loop to `284k · $1.52`, `41k · $0.19` of it tagged `verify`. **Every figure is computed** — the aggregate by `pr_gate_aggregate()`, `+68 −15 · 3 files` from the snapshot, which is the console's change-set — and the header records the six places the PR's later chapter moves mockups 02, 08, 10 and 11 | [#356](https://github.com/NobuData/ouroboros/issues/356) |
| [`R__dev_seed_workspace_knowledge.sql`](migrations/R__dev_seed_workspace_knowledge.sql) | *What it has learned* — mockup 14's Knowledge page: six skills (the `hil-safety` lock is `required = true`, the tinted `power-budget-checks` is `draft = true`, `repo-map` is `origin = generated` with sixty nightly versions), five facts (two confirmed, two proposed from run `#482` and PR `#514`, one expired on the *Zephyr 4.1 migration* with its whole transition history), three playbooks and the helios-firmware environment recipe at v3. **No usage figure is stored**: 51 `context_injections` rows are written instead, and `used 48×`, `61% of runs`, `every run`, `every PR`, `physical tests`, `—` and `was used 31×` (a `count(*)` snapshot taken in the expiring statement) are counted from them; `run 9×` / `14×` / `3×` are 26 launches, five of them older `CVE bump` runs inserted here beyond every dashboard window. **One finished launch carries its workflow pin** — `#471`, under its playbook's `standard-fix` v14 — because a playbook is learned from a *terminal* run's pin and the only pinned run was the live `#482` ([#422](https://github.com/NobuData/ouroboros/issues/422)). The header records the eight decisions taken on the two issues | [#409](https://github.com/NobuData/ouroboros/issues/409) |
| [`R__dev_seed_onboarding.sql`](migrations/R__dev_seed_onboarding.sql) | *Where a team starts* — mockup 13's mid-wizard moment, in a **fourth workspace of its own**, `acme-onboarding`: an active GitHub source and an enabled `helios-firmware` (steps 1–2 derive *done*), `quick-fixes` selected with no workflow instantiated (step 3 *active*), `#488` picked and not queued (step 4 *todo*) — no step status is stored anywhere; one 38 s detection scan with BB.1's six rows and their evidence; `boot/**` and `keys/**` suggested; three merged runs so *Deep refactor* computes as locked at `3 of 10`; the intake seed's nine issues and estimates mirrored by query; and `dry_run` on | [#383](https://github.com/NobuData/ouroboros/issues/383) |
| [`R__dev_seed_live_slice.sql`](migrations/R__dev_seed_live_slice.sql) | *The first live loop, end to end* — the thin vertical slice's workspace, a **fifth of its own**, `acme-live-slice`: the published `live-slice` workflow (plan → implement → build → gate → open a pull request, in DSL v1), `plan` and `implement` routed to a keyless Anthropic-format connection addressed at the e2e stack's recorded provider fixture, the git fixture's `helios-greeter` with its one XS issue and ticket, the slice as a tile of the workspace's own, and `dry_run` on. Nothing runs and nothing is queued: that is the acceptance leg's to do | [#1314](https://github.com/NobuData/ouroboros/issues/1314) |

> **The names are load-bearing.** Flyway applies repeatable migrations in the order of
> their *descriptions*, and every row the later seeds write finds its parent by natural key —
> so `dev_seed_audit`, `dev_seed_dashboard`, `dev_seed_farm`, `dev_seed_intake`,
> `dev_seed_onboarding`, `dev_seed_providers`, `dev_seed_routing`, `dev_seed_run_console`, `dev_seed_sources`,
> `dev_seed_ticket_planning`, `dev_seed_verification`, `dev_seed_workflows` and
> `dev_seed_workspace_knowledge` all have to sort after `dev_seed`, `dev_seed_routing` after `dev_seed_providers` besides,
> since every alias binds to a connection by kind and name, and `dev_seed_ticket_planning`
> after `dev_seed_sources`, since every ticket hangs off the GitHub source — which is why it
> is not called `dev_seed_planning`. `dev_seed_workspace_knowledge` sorts last because its
> playbooks pin the workflows seed's versions and its facts and injections cite nearly every
> other seed's rows — which is why it is not called `dev_seed_knowledge`. `dev_seed_onboarding`
> must sort after `dev_seed_intake`, whose issues and estimates it copies into its own workspace
> by query. They do. `tests/seed.test.sh`
> asserts the whole order, because the failure mode is silent: applied in the wrong order,
> every join finds nothing, every insert inserts nothing, and a second `migrate` does not put
> it right (Flyway re-applies a repeatable migration only when its checksum changes).
>
> **`dev_seed_audit` sorts *before* `dev_seed_providers`, and is the one seed that does not
> care.** Its events name their connections by literal uuid rather than by join, because
> `audit_events.subject_id` is deliberately non-referential — an event about a connection has
> to outlive the connection — so there is nothing to join to and nothing for the ordering to
> break. The alternative would have been a seed that finds nothing on the first pass and
> inserts on the second, which is exactly the non-convergence the rule above exists to
> prevent.

#### Who exists

| Row | Value |
|---|---|
| Organizations | `acme-robotics` — *Acme Robotics*, shared · `acme-labs` — *Acme Labs*, shared · `kensuenobu` — Ken's personal workspace (`metadata.personal = true`) · and, from the onboarding seed, `acme-onboarding` — see [Where a team starts](#where-a-team-starts) |
| Domain | `acme-robotics.dev`, primary — the address domain mockup 01 resolves acme-robotics from |
| People | `ken@acme-robotics.dev` · `maya@acme-robotics.dev` · `jorge@acme-robotics.dev` |
| Roles | acme-robotics: Ken owner, Maya admin, Jorge member · acme-labs: Maya owner, Ken member · kensuenobu: Ken owner · acme-onboarding: Ken owner |
| Passwords | every person signs in with `ouroboros-dev-password` — a `credential` account holding a real scrypt hash BetterAuth's verifier accepts; the form only exists on a non-production stack |
| GitHub | one GitHub-shaped account, Ken's, so "Continue with GitHub" has someone deterministic to resolve to |
| Orgs | `acme-robotics` enabled · `acme-labs` disabled · `kensuenobu` enabled |
| Repos | acme-robotics: 4 enabled, incl. `helios-firmware` · acme-labs: none · kensuenobu: 2 enabled — all default branch `main` |

#### What the loop has done

All of it belongs to `acme-robotics`, and every window is relative to `now()`, so the
"today" and "seven day" arithmetic holds however long after the seed was written the stack
is brought up.

| Table | Rows | What mockup 02 renders from them |
|---|---|---|
| `runs` | 53 | 3 live (`#482` coding · `#479` building · `#476` in review), 50 closed — of which the four newest are the *Recently closed* card, `#474 → PR #512` … `#465 → PR #504` |
| `queue_items` | 12 | *Queued issues* `12`, `est. 9h 40m`, and the five the *Up next in queue* card draws — `#485` M, `#486` L, `#488` XS, `#490` XL, `#491` S |
| `run_stages` | 20 | the three live loops' stage timelines ([#298](https://github.com/NobuData/ouroboros/issues/298)) — `#482` on `Implementing` attempt 2 of 3 with attempt 1 failed and the gate-return note composed from the transition, which is mockup 10's stepper. The fifty closed runs keep `V008`'s columns and no history, so both sides of the `runs_with_stage` fallback are exercised by one database |
| `token_usage` | 12 | *Token spend · today* — `4.2M` tokens, `≈ $18.60 across 4 providers`; the `≈` is the three unpriced local-inference events |
| `workspace_settings` | 1 | *Auto-merge when checks pass*, on |

The *Loop pulse* metrics are aggregates over the same runs: **92%** autonomous merge rate
(46 merged of the 50 closed), **14m 20s** average cycle time (over the 29 that closed in
the trailing seven days), **2** human interventions this week, and **27** merged in seven
days against **19** the week before — the `▲ 8`.

> **One of the card's numbers cannot be true of one seven-day window**, and the migration
> header says so at length rather than leaving #70 to find out: 27 merged and 2
> interventions make the trailing week's merge rate 93.1%, and no integer count of closed
> runs divides 27 into 92%. The seed makes 92% exact over the population it can — the whole
> fourteen days it spans, 46 of 50 — and states both figures.

#### What it has an opinion about next

Mockup 03's backlog, all of it in one repository — `acme-robotics / helios-firmware`,
which is the repository that page's breadcrumb names. Every instant is relative to
`now()`, so *opened 2d ago* and the trace's *2m ago* stay true however long after the seed
was written the stack is brought up.

| Table | Rows | What mockup 03 renders from them |
|---|---|---|
| `github_issues` | 9 | The table's nine rows, `#483`–`#491` — titles, GitHub's own labels, authors, and the `#485` body the detail panel excerpts. Seven `sized`, `#483` `estimating`, `#490` `needs_human`; all nine `open` |
| `issue_estimates` | 9 | The *Effort* chip and its confidence, the *Suggested workflow* tag and the *Routed model* pill for eight of them — and `#485`'s *AI Work Breakdown* field for field: three files, `~180k` tokens, a `12–18 min` cycle, `low` risk and the sentence under the meter |

The page head is an aggregate over those rows and computes to **"9 open issues. 7 already
sized."** The mockup prints 42/38, which is design copy over a backlog forty-two issues
deep; the seed's truth is nine, and the migration's header says why at length.

> **Three things on that page are deliberately not in the database**, because writing them
> down would make the product remember what it is supposed to compute — or claim a
> provenance nothing produced:
>
> * **the trace line.** `trace.estimator` is `heuristic-v0` on every row (decision **K10**),
>   `tokens_used` is `0` — a rule engine called no model — and `signals` is `[]`. The
>   mockup's *"sized by claude-sonnet-5 · 2m ago · 41k tokens"* over three retrieved signals
>   describes a knowledge layer that does not exist yet; those lines are **O.4**'s seeds to
>   supply honestly.
> * **the queue rows.** `queued` is not a `sizing_status` — it is a presentation over
>   `queue_items`, which DASH-F.5 already seeds. Six of its twelve are in this repository,
>   so the seeded backlog presents `#485`, `#490` and `#491` as queued where mockup 03 draws
>   `#486`, `#488` and `#489`. The two mockups disagree — mockup 02's queue card draws
>   `#485` at position 1 while mockup 03 calls it `sized` — and a thirteenth queue row
>   written from the intake seed would break *Queued issues* to decorate the backlog.
> * **the sync watermark.** `github_repos.issues_synced_at` and `issues_sync_cursor` stay
>   null: they are K.4's record of its own poll, and a seeded cursor would hand the first
>   real poll a watermark no poll produced. What the fixture can honestly say is per-row,
>   and `max(github_issues.synced_at)` is the freshness tag computed from it.
>
> Two rows are there for coverage rather than for the mockup, and both are the argument
> DASH-F.5 made for its one unestimated queue item. **`#487` is estimated twice** — a
> superseded `s`/55% under the mockup's `l`/71% — because against a fixture where every
> issue has one estimate, a latest-wins join and a `min(version)` join both pass.
> **`#488`'s breakdown names no files**, which `V026` makes valid on purpose: an estimator
> that cannot say which paths a change touches says so, and the panel renders the absence.

#### What it may call

Mockup 07's five cards, and everything on one of them that is not a live API call. All of
it belongs to `acme-robotics`, and it is drawn from three tables:

| Table | Rows | What mockup 07 renders from them |
|---|---|---|
| `provider_connections` | 5 | The five cards — *Anthropic Claude* `$600` cap, *Cursor* `$120`, *GitHub Copilot* `$95` and *degraded upstream*, *OpenAI-compatible · local vLLM* and *Ollama · workstation* with no cap at all. Every switch is on; every meta row reads *Added by Ken · <date> · last used <minutes> ago* |
| `provider_models` | 11 | The chips — four Anthropic models carrying `"tier": "priority"`, one apiece for Cursor and Copilot, two `local/…` from vLLM — and the workstation's pull-list, `qwen3-coder:32b` `19 GB`, `llama4:scout` `63 GB`, `phi4:14b` `9.1 GB` |
| `token_usage` | 11 | The month's spend behind the meters, *earlier this month* |

> **The meters are three seeds added together.** A card's *This month* figure is calendar-
> month spend over `token_usage`; the dashboard seed writes twelve events dated *today* (and
> the run-console seed four more and the verification seed two, which came out of one of those
> twelve — see #302 and #356) and
> the routing seed writes the month's routed calls. So the providers seed writes the
> remainder — `$379.15` of Anthropic, `$62.30` of Cursor, `$68.80` of Copilot and 1.0M
> unpriced Ollama tokens — and the three together are the mockup's `$412.80`, `$64.10`,
> `$76.00` and *2.1M tokens on-box*. Nothing the providers seed
> writes lands on *today*, which is what keeps mockup 02's *Token spend · today* card the
> dashboard seed's twelve events, the run-console seed's four and the verification seed's two;
> `tests/seed.sql` asserts
> both totals and the
> rule that keeps them apart. On the first of a month there is no *earlier this month*: the
> rows fall on the last day of the previous one and the meters read the day's spend alone,
> which is the one day in thirty the cards are not the mockup's figures — asserted as such
> rather than left to be discovered.

The three cloud connections carry a sealed `ouro.v1.…` credential whose body decodes to
*dev-seed-value-not-a-real-credential-…*: it is a well-formed envelope, so the card renders
its masked key row and V015's envelope-only rule is exercised by the data a developer
actually has, and it is **not decryptable** — a real one is AES-256-GCM under a workspace
DEK bound to the row's id, which no SQL file can produce. *Reveal* against a seeded
connection therefore fails in the designed way rather than showing a key. The two local
connections carry none, because a local provider needs none.

#### How it decides which one to call

Mockup 06's routing screen, and everything on it. All of it belongs to `acme-robotics`, and
it is drawn from six tables plus the connections above:

| Table | Rows | What mockup 06 renders from them |
|---|---|---|
| `model_aliases` | 7 | The pills and their grey resolution lines — `coder-max` → *claude-fable-5 · Anthropic*, `coder-fallback` → *gpt-5-codex · GitHub Copilot*, `local-docs`, `local-free`, `coder-std`, `sizer`, and `second-opinion`, which no chain contains and the *security label* rule adds as a vote |
| `task_kinds` | 8 | The matrix's eight rows, in its order — the mono name and the grey line under it |
| `routes` | 8 | Each row's tag pill, and the inspector's policy triple: local fallback **on**, no floor, and `$2.50` — a cap only `implement-primary` carries |
| `route_hops` | 17 | The *Primary model* and *Fallback* columns, and the inspector's numbered rail — `coder-max → coder-fallback → local-docs`, with the mockup's two hop notes |
| `escalation_rules` | 3 | The card's three sentences, which V018 **generates** from the rules' structure rather than storing |
| `token_usage` | 370 | The routed calls every number on the screen is aggregated out of |

> **Not one figure on that screen is stored, and that is decision M7.** `$0.87` is the mean
> of fifteen `implement` costs, `41.0s` the median of fifteen `implement` latencies,
> `$412.80` a sum across three seeds and *31%* a ratio of two sums — so the seed shapes the
> *usage* and lets the aggregation land on the mockup. Storing the answers instead would
> leave the stats service ([#198](https://github.com/NobuData/ouroboros/issues/198))
> untested and the em-dash rule unverifiable: a number that was never computed cannot be
> *absent* in the way the rule requires. Each kind's calls are spread symmetrically around
> its figure, so the mean is exactly the centre and the median is exactly the row at it, with
> no rounding anywhere. `tests/seed.test.sh` asserts the file carries none of the rendered
> figures as a literal; `tests/seed.sql` computes all sixteen of them back.

> **`$0.00` is a price, not an absence.** The two local kinds route to vLLM and Ollama, and
> their rows carry `cost_cents = 0` — calls that were priced, at nothing. The earlier seeds'
> Ollama rows carry `null`, which says the other thing: *nobody priced this*. Both states now
> exist in one workspace, which is what makes
> [#92](https://github.com/NobuData/ouroboros/issues/92)'s honesty rule testable rather than
> promised — a re-pricing pass must fill the nulls and leave the zeros alone.

> **Two of mockup 06's spend figures cannot be reached by any seed.** *Spend by provider ·
> 30d* asks for `$96.40` of Copilot and `$54.10` of Cursor, while mockup 07's cards pin the
> same rows' calendar month at `$76.00` and `$64.10`. Thirty days is a **superset** of
> month-to-date, so a 30-day total can never be less than the month total inside it, and
> Cursor's figure is `$10.00` below one. Anthropic's `$412.80` and the local `$0.00` land
> exactly; the other two land on mockup 07's, which is the reading both screens can hold at
> once, and [#192](https://github.com/NobuData/ouroboros/issues/192) asks for the design to be
> amended. The seed's header carries the arithmetic and `tests/seed.sql` asserts all four.

**Nothing the routing seed writes lands on *today*** either, and its priced spend comes *out
of* the providers seed's remainder rather than on top of it — so mockup 02's *Token spend ·
today* card and mockup 07's month meters both read exactly what they read without it.

#### The work and the plan over it

Mockup 09's planning page, all of it in `acme-robotics`. **Every figure on the page is an
aggregate over these rows** and the migration contains none of them —
[`tests/seed.test.sh`](tests/seed.test.sh) refuses the literals and
[`tests/seed.sql`](tests/seed.sql) asserts each as the query that computes it.

| Table | Rows | What mockup 09 renders from them |
|---|---|---|
| `tickets` | 52 | `#540`–`#591` in the GitHub source, 42 open: *two-way sync · 42 issues*, the health card's `42 open`, **Sized** `38/42` (`sizing_status`; four newest are `unsized`) and **Stale > 30d** `6` (`source_updated_at`). The inbox seed (#460) adds four open canonical tickets, so a fully seeded database reads **46 open** and **Sized** `39/46` |
| `ticket_dependencies` | 10 | **Blocked** `4` — six ticket edges, two of them `synced` — and the drafts' four *blocks OTA-3 / OTA-5* notes |
| `planning_epics` | 5 | The gantt's lanes, tints and order; months are offsets from the current month, so the current month is always the second column and TODAY never rots. *Zephyr 4.2 migration* has null months and status `proposed` |
| `epic_tickets` | 42 | The chips `12 · 8`, `9 · 2`, `14 · 0`, `7 · 0`, through `planning_epic_progress` |
| `draft_batches` | 1 | The *Generate Tickets* card: the OTA prompt, an `outline-v0` outline, GitHub, *Helios 2.1*, `sized` |
| `ticket_drafts` | 6 | `OTA-1`…`OTA-6` — titles and workflow tags, all selected and pending |
| `issue_estimates` | 6 | The effort chips and `✓ all sized`; their `est_minutes` sum to three loop-days, and their `est_tokens` priced at the bundled catalog's rates for the routing seed's aliases come to `$14` (decision N10) |

> **Each metric has a row that catches a nearly-right query.** A ticket blocked twice counts
> once; a ticket blocked only by a closed one does not count; ten closed tickets are `sized`
> and eight of them untouched for months, so a count that forgets `state = 'open'` reads 48/52
> and 14; one open ticket was updated 28 days ago; and ten open tickets belong to no lane.
>
> **No ticket number collides with another seed.** The intake mirror is `#483`–`#491` and the
> dashboard's runs and queue name `#300`–`#345` and `#465`–`#496`, so mockup 03 still computes
> *9 open · 7 sized* over `github_issues` while mockup 09 computes 42/38 over `tickets`.
>
> **Deliberately absent:** no `epic_mirrors` (nothing has been pushed), no `linear` source
> (its absence is the *Tracker Sync* card's **connect ↗**), no price rows (the `$` exists
> because the bundled rates already do), and no source sync stamps.
>
> **One more ticket, and it is not mockup 09's: `#482`** (`5eed0030…`,
> [#307](https://github.com/NobuData/ouroboros/issues/307)). It is mockup 10's ticket, the one
> the dashboard seed's live run is for. It is mirrored so the run simulator can open runs
> against it, because `POST /internal/runs` opens a run for a **ticket** and the console's run
> was seeded straight into `runs`. It shares its number with that run on purpose. It is
> **closed**, so none of the open-ticket figures above moves (opening a run does not read a
> ticket's state), and it sits on no lane and in no dependency. The planning seed's own counts
> select the `5eed001d…` prefix, so they still read 52.

#### What it does with the work

Mockup 04's studio, all of it in `acme-robotics`. Two tables, and one of them holds documents
rather than columns:

| Table | Rows | What mockup 04 renders from them |
|---|---|---|
| `workflows` | 5 | The rail — `standard-fix`, `feature-loop`, `deps-refresh`, `docs-loop` and the paused `hotfix-p0` the err-dot belongs to — and the page head's title and `v14` chip |
| `workflow_versions` | 19 | `standard-fix`'s fourteen versions, one apiece for the other four, and the draft the head's *Last edited 2h ago* and its **Publish v15** button are both read from |

The definitions are P.2 documents
([`schemas/workflow-dsl/v1.json`](../schemas/workflow-dsl/v1.json)), and `standard-fix`'s v14
is the committed fixture `schemas/workflow-dsl/fixtures/valid/standard-fix.json` written out —
the canvas node for node, at the positions the mockup draws them at, with its twelve edges
including the dashed loop back from the gate to implement. A migration cannot read a file, so
the copy is closed from the other side:
`ouroboros-rest/src/modules/workflows/dsl.seed.spec.ts` runs the real validator over every
document in the seed and compares that one against the fixture, and
[`tests/seed.sql`](tests/seed.sql) asserts the graph against the mockup's own coordinates.

> **`v14` is fourteen rows, not a column with a 14 in it.** `workflow_version_next` (V029)
> holds version numbers dense from 1, so a workflow cannot be published straight to its
> fourteenth. What the seed does *not* do is invent thirteen graphs: v1–v13 are one six-node
> predecessor, each version raising the implement stage's token budget by 20k, and each change
> note naming the number its own document carries. That predecessor is also where the
> mockup's own disagreement with itself is resolved — see below.

> **The rail reads `12 stages · auto-merge` where the mockup wrote `6 stages`.** A stage is a
> node — the canvas toolbar's **Add stage** adds one, the inspector's **Delete stage** deletes
> one, and mockup 20 counts the same way — and the mockup's caption was written beside a
> canvas of six work stages that has since grown to twelve nodes.
> [#135](https://github.com/NobuData/ouroboros/issues/135) left the choice to this seed, which
> takes the ticket's twelve-node canvas and the caption it earns; the six-stage document the
> string was written for is v13. The other four captions are the mockup's exactly:
> `7 stages · auto-merge`, `5 stages · needs review`, `4 stages · auto-merge` and
> `5 stages · paused`.

> **The head's *used by 61% of runs* reads `used by 42% of runs`, and the seed does not fake
> it.** That share is computed over `runs`, where the dashboard seed's fifty-three rows in the
> trailing thirty days include twenty-two under `standard-fix`. No retagging reaches 61%
> either — 61% of 53 is 32.33, and 32 runs give 60% while 33 give 62% — so the mockup's string
> would need a different number of runs, which is mockup 02's figure and four of its cards'
> arithmetic. `tests/seed.sql` asserts 22 of 53, so an edit to either seed that moves the
> subline fails a test rather than a design review.

**`kensuenobu` and `acme-labs` get no dashboard rows at all.** That is not an omission: the
personal workspace is the *empty-state fixture* the zero-state cards
([#86](https://github.com/NobuData/ouroboros/issues/86)) are rendered against, so switching
the active organization to it is how a developer sees the empty dashboard. **Neither gets a
ticket, a roadmap lane or a draft batch** — mockup 09's guidance path
([#287](https://github.com/NobuData/ouroboros/issues/287)), whose generator footer has no `$`
to print. **Neither gets a
provider connection either**, which is the same fixture for mockup 07's *connect your first
provider* guidance ([#233](https://github.com/NobuData/ouroboros/issues/233)). Neither gets a
`workspace_settings` row either, which keeps "answered no" and "never asked" distinguishable
— `workspace_settings_effective` resolves both to `false`, and only it says which. **And
neither gets a workflow**, which is the studio's own empty state: a workspace that has never
opened it has an empty rail and a **+ New workflow** tile, and that is what switching to the
personal workspace shows.

**Every row a seed writes is `seeded`** (V141, DJ.1 [#1313](https://github.com/NobuData/ouroboros/issues/1313)).
`runs`, `token_usage`, `build_jobs`, `pull_requests` and `test_runs` carry an `origin` — `live`,
`simulated` or `seeded` — set once by the path that wrote the row and never updated. A derived
row inherits its run's (a trigger copies it and refuses a different one); a row with no run is
`live` unless the writer says otherwise. Each seed file says `seeded` once, as its first statement:

```sql
select set_config('ouroboros.seed_origin', 'seeded', true) where ${ouro_dev_seed};
```

so a new seed statement needs nothing of its own. `tests/seed.sql` asserts the whole seed comes out
`seeded`, and `ci/db` rehearses V141's back-fill (`tests/rehearsal/origin-*.sql`). That back-fill
refuses to guess: a run with neither a `5eed` id, the simulator's watermark nor an AP.1 receipt
stops the migration with a count.

Every seeded row carries an id beginning `5eed` —
`5eed0001-0000-4000-8000-000000000001` is the acme-robotics organization,
`5eed0009-…-000000000482` the run against issue `#482` — so demo data is recognisable on
sight in a log or a URL, and a test can name a row without looking it up. The workspace
seed lists all of its ids; the dashboard seed builds its seventy-seven from three
documented prefixes (`5eed0009…` runs, `5eed000a…` queue items, `5eed000b…` usage events)
and the issue number or ordinal of the row, which is as deterministic and rather more
readable than seventy-seven literals. The providers seed takes the three prefixes after
those — `5eed000c…` connections, `5eed000d…` discovered models, `5eed000e…` its own spend
events — which is also what keeps its usage rows and the dashboard's apart on sight in a
table both of them write. The routing seed takes the six after *those* — `5eed000f…`
aliases, `5eed0010…` task kinds, `5eed0011…` routes, `5eed0012…` hops, `5eed0013…` rules and
`5eed0014…` its own routed calls — so all three of the seeds that write `token_usage` are
told apart by the first two hex digits of a row's id. The workflows seed takes the two after
the sources seed's — `5eed001b…` a workflow and `5eed001c…` one of its versions — and builds
each id from the rail's ordinal and the version number, with `…0000000000` for the draft,
which is a version a row does not have. The planning seed takes the seven after those —
`5eed001d…` tickets, `5eed001e…` dependencies, `5eed001f…` epics, `5eed0020…` epic links,
`5eed0021…` the batch, `5eed0022…` drafts and `5eed0023…` their estimates — suffixed by issue
number, sort order or draft ordinal. The live-slice seed (#1314) takes sixteen prefixes of its
own, `5eed009e…` through `5eed00ad…`, one per table it writes, so that a count any other seed's
assertions make over its prefix is not moved by a fifth workspace.

**Neither can run against anything but a development database.** Each statement in either
seed ends `and ${ouro_dev_seed}`, a Flyway placeholder that is `false` in
[`flyway.toml`](flyway.toml) — the configuration `scripts/migrate`, CI and every
hand-run migration read. With it false the migration still applies and inserts nothing.
[`flyway.seed.toml`](flyway.seed.toml) is the one file that sets it `true`, the compose
stack is the one thing that loads it by itself, and this is the deliberate way to reach
it for a database the stack does not own:

```bash
ouroboros-db/scripts/migrate --config flyway.seed.toml
```

Both are repeatable migrations and both are idempotent: every id is fixed and every
statement ends `on conflict do nothing`, so applying either twice writes nothing the second
time and leaves even the timestamps alone. Child rows find their parent by slug, by email
or by repository name rather than by id, so a database somebody has edited by hand gets a
seed that re-creates what it can instead of failing.

> One consequence of Flyway's rules is worth knowing: a repeatable migration's checksum
> is taken of the file, *before* placeholders are substituted. A database that has
> already recorded these migrations un-seeded therefore does not pick the data up merely
> by being migrated again with the overlay — reachable only by pointing both
> configurations at the same database. `scripts/clean-dev` then a seeded `migrate` fixes
> it, or `docker compose down -v && docker compose up` for the stack's own database.

#### Where loops still needed a person

[`R__dev_seed_workspace_interventions.sql`](migrations/R__dev_seed_workspace_interventions.sql)
([#434](https://github.com/NobuData/ouroboros/issues/434)) is mockup 15's *"Where loops still
need humans"* card: twenty intervention events in the last thirty days landing **8 / 5 / 4 / 2 /
1** (`infra_rig`, `ambiguous_ticket`, `policy_gate`, `model_disagreement`, `other`). It writes
**source records, not causes** — eleven attempts with one failing case each on existing runs,
seven human `infra_rig` and four `unclear_requirements` classifications, three `review_required`
failures, and #333's blocking vote — and V079's hooks and rules do the rest, together with the
five events other seeds' records already produce (three needs-human handoffs, Ken's product-bug
call and the waiver on `#482`). The one cause typed by hand is Ken's re-categorization of that
waiver (*rig at 22 °C only*) from `other` to `infra_rig`, written through an override row. No run
is added, and every timestamp is an offset into its run. It sorts after the dashboard and
test-results seeds it reads.

#### What it all added up to

[`R__dev_seed_workspace_metrics.sql`](migrations/R__dev_seed_workspace_metrics.sql)
([#436](https://github.com/NobuData/ouroboros/issues/436)) is mockup 15's Insights page as
**rollup history**: ninety days of `metric_daily` for `acme-robotics` — the 30-day window, the
window every delta compares against, and thirty more, so 7d, 30d and 90d each read a whole range.
It writes a ledger of **components** — PRs closed, merged, merged autonomously and untouched,
reverts, spend, tokens, builds, cases, recoveries, and each day's merges by predicted effort —
and computes every `value` from them in the statement: a rate as numerator over denominator, a
median as `percentile_cont` over the samples the row carries. Re-windowed the registry's way, the
KPI row reads **92% (▲ 3pts from 89%) · 78% · 14m 20s (▼ 2m) · $1.87 (▼ $0.41) · 20 interventions
(▼ 5)**, the throughput line ends at 6 with the Aug-4 tooltip four days back
(`6 merged · $9.12 · 1 intervention`), the stage medians' other five sum to 8m 20s, helios-firmware
built 412 times (377 ✓ / 35 ✗), 33 failing cases are 0.12% of 26.4k, and DORA's four cells
trend the way the mockup's sparklines do. `tests/seed.sql` re-derives each of them.

Where another seed already holds the source plane, the history is **reconciled** with it:
the intervention bars for the last 30 days *are* `intervention_cause_daily` over #434's twenty
events; builds and tests are the farm's and test plane's own rows **plus** the ledger's extras, so
no seeded count is ever below what those seeds store and today is exactly theirs. Since
[#509](https://github.com/NobuData/ouroboros/issues/509) the extra builds are rows as well — the
Build Analyzer seed writes them — so a build day is exactly its rows. The rest
(throughput, cost, cycle, effort, DORA) are summaries, because their source planes hold days of
history, not months. The seed's header tabulates each boundary, and the places the source planes
overrule the mockup. The 30-day intervention count is 20, not `2/wk`. The suites are
14 / 10 / 5 / 3 / 1, because the test plane already holds ten HIL failures. The month costs about
$181 at $1.87 a merge.

Tokens by stage is seeded since `V083` (#438): each day's tokens are split across six task kinds
by weight, with the rounding left to the heaviest so a day's bars sum to its tokens exactly, and
`local_tokens` is the part of each kind a local model served — **71M / 18M / 14M / 12M / 8M /
3M** and **31% local** over the 30 days, neither figure typed.

Three visuals are not seeded here: the model scoreboard (BJ.3, #439, computed per request from
the source planes), the budget guide and cap (AF.4), and — by design — the flaky card, which
reads the test-results seed's `flake_scores`.

Calibration is real: nine closed tickets `#520`–`#528` each get a loop, a merged PR and the
estimate in force when it started, and #435's `record_estimate_outcome()` grades them — eight in
band, **89%**. Four of those loops are `standard-fix`, which keeps mockup 05's *used by 42% of
runs* true at 26 of 62. `metric_rollup_state` is written through yesterday for every extractor
family, so ouroboros-rest's first tick does not backfill over the history. Its hourly tail still
re-fills today from the source planes, which replaces the summarised families' today until the
seed is re-applied. It sorts after every seed it reads; only the Build Analyzer seed, whose
builds its ledger counts, follows it.

#### What it could have done better

[`R__dev_seed_workspace_metrics_analyzer.sql`](migrations/R__dev_seed_workspace_metrics_analyzer.sql)
([#509](https://github.com/NobuData/ouroboros/issues/509)) is mockup 18's Build Analyzer — and the
one seed whose findings have to be *rediscoverable*. A finding that says *"Jun 22, −2m 10s, ccache
enabled"* proves nothing if it was typed, so the seed's substance is the **corpus**: 1,270
helios-firmware builds over the eighty-nine days before today (`#10001`–`#11270`), which with the
farm seed's fourteen of the prior week are the strip's **1,284 builds**. A per-day `plan` of
components — zephyr builds and failures, native_sim/qemu pairs, the HIL sweep, the day's main
builds — expands into rows by formula. Mockup 18's *today* is Aug 8, so its May 18, Jun 22 and
Jul 30 are **82, 47 and 9 days ago**.

| The page | From the rows |
|---|---|
| The duration curve and its three chips | each day's firmware builds sit around a level that steps 252 → 342 → 212 → 252 s; the merge first built on main that day is the anchor, with near misses (an image bump, standard-fix v5 and v9, a typo fix, a CAN tweak, four farm merges) in reach |
| `7.2% … fixture timeout (31 builds)` · `ccache #1412 in 118 builds` | lines in the builds' log tails (`build_log_chunks`) — 31 of 430 OTA failure lines; 118 cached builds |
| `0 of 1,284 builds toggled them; 4 … drift` | no build command sets the twelve options; four tails carry Kconfig's drift warning |
| `78%→31% for ~6h … (14 occurrences)`, `~20%` | `ccache_stats` inside and outside six hours after each `deps: refresh west manifest` merge |
| `11 of last 14 weekdays`, `idle 82%` | pool-a's longest wait queued 14:00–16:00 each weekday; pool-b's HIL sweeps' overlap with it |
| `0 unique failures in 214 builds; HIL caught 9` | per commit, a stage's failure no other stage shared — all nine on merge-queue refs |
| `3 verification waivers in 60 days` | three thermal `pr_waivers` on helios-firmware loops, 33–57 days back |
| BA-1…BA-4, `est. total ~1.5 days` | four `ticket_draft` suggestions drafted into an `analyzer-v1` batch (BV.5's planner name), sized by `heuristic-v0`: 660 + 120 + 1 020 + 360 minutes. Each body is the one BV.5's composer writes — the evidence line, every reference its findings cite (31, 118, 3 and 5) and the suggestion and run it came from — because the drafted-tickets card (#519) reads a draft's evidence back out of its body, and a push files it |
| Predicted vs measured | the run before (38 days ago) proposed *Test-suite split* and *ccache warm-up*; both were applied, measured (V085's verdicts: delivered, under) and `recalibrate_analyzer()` turned the miss into the cache model's **0.6545** — which is why the re-warm card's raw −168 s reads −1m 50s |

`tests/seed.sql` re-derives every figure above from the rows by its own queries and compares it
with what the finding stored. Three numbers are **stored**, and the header says why: *34%*,
*3.1× (21 cases)* and *18% → 42%* are loop-stage, flake and per-step-timing correlations whose
planes are not seeded at that scale (decision B6 keeps builds unattributed to loops). Since #510
the page's manifest is **seeded to scale** and counted with BV.1's definitions: *1,284* finished
builds, *62* of them on a pool tagged `hil`, *4.1M* lines — V086's `log_lines` summed, the
corpus's builds' counts set so the window totals exactly that — and *312* loops, the other seeds'
recent ones plus older `standard-fix` loops (`5eed006e…`, 31–89 days back, merged or failed, no
PR row, build or intervention, loop numbers 1301+ below every other). Read under the schedule's
1.23M-line cap, the log source is sampled at 0.3. The `build_duration` series is seeded the way
its extractor derives it, and the family marked filled through yesterday. The page's run names
the job label that series is of — `duration_label: zephyr build`, by BV.1's rule (the commonest
succeeded label in the window) — which is what the duration chart draws under the change-points
([#517](https://github.com/NobuData/ouroboros/issues/517)). Both runs end
`composing` with every analyzer ticked completed. The
provenance is `deterministic analyzers v1` and `llm_cost_cents` is null on both runs — no model
ran, so no `$` (decision A3).

**It is the shared universe's corpus, not a parallel one.** Each day's builds and failures are
exactly the insights ledger's *extra builds* (whose days 30–87 gained 115 so the ninety days hold
1,284), its main-branch successes are that day's DORA deploys, and the HIL sweeps' lengths keep
the farm's prior-week mean at 290 s whatever weekday the seed runs on. The farm's *without the day
window* near misses are now asserted over its own jobs. It is named `workspace_metrics_analyzer`
to **sort after** the insights seed, which computes its history from the farm before these rows
exist.

#### Where a team starts

[`R__dev_seed_onboarding.sql`](migrations/R__dev_seed_onboarding.sql)
([#383](https://github.com/NobuData/ouroboros/issues/383)) is mockup 13's mid-wizard moment, and
the one seed that is **not** drawn in `acme-robotics`. It creates a fourth workspace,
`acme-onboarding`, owned by Ken — so the dev stack's sign-in lists four — because the moment
cannot be true of the workspace every other mockup uses: there the merged-loop count is 51, so
*Deep refactor* is unlocked; `#488` is already in the queue, so the rail would derive `✓ ✓ ○ ✓`;
and switching dry-run on would refuse the merges the PR verification seed arms. One database
cannot be a team's first week and its third month for the same workspace, so the first week
gets its own.

**Nothing in it is a step status.** `onboarding_state` has no column for one (decision O1,
V067), so the seed writes the subsystem rows and the rail is what they add up to:

| Step | Seeded | Derives |
|---|---|---|
| 1 Connect GitHub | an `active` GitHub source naming the account `acme-robotics` and listing the repository | ✓ done — `acme-robotics · token` (no App installation is claimed) |
| 2 Pick a repo | `helios-firmware`, enabled, under an enabled account — and a scan | ✓ done — `helios-firmware · auto-detected below` |
| 3 Choose a starting workflow | `selected_template = quick-fixes`, and no workflow in the workspace | ● active |
| 4 Run your first loop | `picked_ticket_id → #488`, and no queue item or run for it | ○ todo |

`tests/seed.sql` recomputes that table from the rows by V070's derivation contract and requires
`done, done, active, todo`; `tests/seed.test.sh` requires that the seed's text names no step.

| Row | Value |
|---|---|
| Workspace | `acme-onboarding` — *Acme Onboarding*, shared; Ken is its owner and only member |
| GitHub | the account `acme-robotics` again — one account connected to two workspaces — with `helios-firmware` (being onboarded) and `helios-console` enabled; one `active` source, sealed development credential |
| Wizard | one `onboarding_state` row for `acme-robotics/helios-firmware`: `quick-fixes`, `#488`, not dismissed, completed or bypassed |
| Scan | `scan_seq 1`, `duration_ms 38000` (the card's `scanned in 38s`), nine probes, six rule packs at `1.0.0` |
| Card rows | `C 92% · Zephyr RTOS 4.1` · `west + twister (found west.yml)` · `found .devcontainer.json → image ghcr.io/zephyrproject-rtos/ci:v0.27.4` · `5 suites, 63 tests (detected)` · `boot/, keys/ suggested` · `No CONTRIBUTING.md — …` (`warn`) — all `detected`, each with its evidence |
| Protected paths | `boot/**`, `keys/**`, both `suggested` |
| Backlog | the intake seed's nine `helios-firmware` issues and the estimate in force on each, **copied by query** — `#488` is XS, `docs-loop`, no file touched, here because it is there |
| Ticket | one canonical `tickets` row, `#488`, which the wizard's pick references |
| Loops | three `merged` runs in `helios-console` — `merged_loop_count()` is 3, so `deep-refactor`'s shipped `{"merged_loops_gte": 10}` evaluates to locked and the tile can print `3 of 10` |
| Policy | `org_policies.dry_run = true`, `updated_by` null — the onboarding default |

> **The card rows are the detector's lines, not the static mockup's.** They are what BB.1's rule
> packs ([#384](https://github.com/NobuData/ouroboros/issues/384)) store for this repository —
> the output of `runScan(CORE_PACKS)` over `ouroboros-rest`'s Zephyr golden fixture — so a real
> re-scan would write the same rows. The mockup's `env ready in 38s (snapshotted)` is a
> measurement nothing takes yet (decision O2), so the Devcontainer row says what was detected and
> every row is labelled `detected`. The `38s` that *is* data is the scan's duration.
>
> **The three loops are in the workspace's other repository**, which is what keeps *Run your
> first loop* true of `helios-firmware`: the wizard is per repository (V067), and a team that
> has merged three loops on its console and is now onboarding its firmware is the re-entry the
> schema was built for. They are read-model rows, as the dashboard seed's are; no workflow,
> route or provider is seeded behind them.
>
> **The four tiles are not seeded.** They ship with V068 as global rows and are in every
> migrated database.

#### The first live loop, end to end

[`R__dev_seed_live_slice.sql`](migrations/R__dev_seed_live_slice.sql)
([#1314](https://github.com/NobuData/ouroboros/issues/1314), DI.5) is the thin vertical slice's
workspace, and the second seed not drawn in `acme-robotics`. It creates a fifth workspace,
`acme-live-slice`, owned by Ken, because V016 makes a route unique per task kind per workspace
and `acme-robotics` already routes `plan` and `implement` to mockup 06's chains — the slice needs
both to resolve to an alias on the e2e stack's recorded provider fixture, in a workspace whose
rail, cards, registry and matrix no mockup or baseline is drawn from.

| Row | Value |
|---|---|
| Workspace | `acme-live-slice` — *Acme Live Slice*, shared; Ken is its owner and only member |
| GitHub | the account `acme-robotics` a third time, with `helios-greeter` enabled on `main` — the git fixture's third repository (`tests/e2e/fixtures/git-stub`) and the sandbox tracker's sixth; one `active` source, sealed placeholder credential |
| Issue | `#1` *greet: the exclamation mark is missing*, open, labelled `live-slice`, sized XS over `bin/greet` with `live-slice` suggested; its canonical ticket, nothing queued, no run |
| Provider | one `anthropic` connection, *Anthropic · recorded fixture*, `base_url` `http://provider-fixture:8080`, **no credential**, `unknown` and never checked — the e2e leg sets the fixture's key through the rotate route |
| Routing | `slice-planner` → `claude-sonnet-4-5` and `slice-coder` → `claude-sonnet-4-5-20250929` on that connection; kinds `plan` and `implement` (V142's and V144's two arrive by trigger); `plan-primary` and `implement-primary`, one hop each |
| Workflow | `live-slice` at v1, in force, no draft: `issue-queued` → `plan` (llm) → `implement` (llm) → `build` (infra, `pool-a`, `sh tests/check.sh`) → `gate` (`checks all_passed [build]`, loop edge back to `implement`) → `open-pr` (`open_pr_automerge`, squash) |
| Tile | `live-slice` v1, **the workspace's own** (`organization_id` set), sort order 5 after the four shipped globals, definition read back from the version row |
| Policy | `org_policies.dry_run = true`, nobody's name on it |

> **The slice is written in the language as it stands** (DSL v1). `implement` is an `llm` stage
> because the engine runs every model stage under the executor it registered — the Claude Agent
> harness, which hard-codes decision L5 — so `push_fixup: false, touch_ci: false` is exactly the
> permission set L5 allows. The gate is the build's exit status spelled as `checks`; the loop edge
> with `max_retries: 1` is the one retry. The terminal is `open_pr_automerge` and the pull request
> opens as a **draft** because the workspace's policy is dry-run, which live admission requires
> (decision L7). The seed's header records all four decisions.

#### Who may do what, and where the record goes

[`R__dev_seed_workspace_settings.sql`](migrations/R__dev_seed_workspace_settings.sql)
([#484](https://github.com/NobuData/ouroboros/issues/484)) is mockup 17's Settings page for
`acme-robotics`, and it **sorts last**, because every audit line names a row another seed writes and
takes its time from it.

| The card | From the rows |
|---|---|
| `policy v7` and the history popover | `org_policy_versions` v1–v7; v6 → v7 differs in one rule, auto-merge switched on, and v7 carries the mockup's five rules with their exact terms |
| Members & roles | Ken (owner), Maya (admin → *Maintainer*, approve ✓ written explicitly), Jorge (member → *Viewer*), `devops-bot` with one hash-only key used 41 s before the seed ran, and `priya@acme.dev` invited two hours before it |
| Audit log | five events: `ouroboros-app` pushed PR #514 rev 2 (bot, at the revision's own `pushed_at`), Ken rotated the Anthropic key, Ken published v7 (at its `published_at`), Maya's waiver on run #471 (PR #509), and the system marking forge-03 offline 32 s after its last heartbeat |
| `retained 400d` · `30 days` | `retention_policies` 30 / 30 / 30 / 400 |
| `Webhooks · 2 active` · *Stream to SIEM ✓* | two active `webhook_endpoints`, counted; the SIEM one takes `audit.*` and its newest delivery succeeded; the release bot's first try at PR #514 got a 503 and was retried |
| Notifications | daily digest 09:00 → email, weekly insights → an email list, loop failures → PagerDuty registered but off and locked (*connect PagerDuty first*, derived) |

**The honesty variants are seeded by absence.** The mockup draws `4 connected`; this deployment
has GitHub and Jira (the sources seed) and the webhooks, and **no Slack** — so there is no Slack
connection, no needs-you DM route and no Okta footer. The waiver line has **no `pr_waivers` row**
behind it: V079 makes every waiver an intervention, and one more would move mockup 15's cause bars.
No session is seeded (a session row carries a live bearer value), so Maya's and Jorge's *last
active* stay empty until they sign in. Every key column holds a sealed envelope whose body decodes
to `dev-seed-value-not-a-real-…`, or a digest of no known input.

#### What is waiting on a person

[`R__dev_seed_workspace_triage_inbox.sql`](migrations/R__dev_seed_workspace_triage_inbox.sql)
([#460](https://github.com/NobuData/ouroboros/issues/460)) is mockup 16's Needs-You inbox for
`acme-robotics`. It sorts after the settings seed, whose policy versions its auto-accept names, and
every card's facts are read from the rows its refs name.

| The page | From the rows |
|---|---|
| *Approve merge for a refactor PR?* · `8m` | `merge_approval` on loop **#1830** · **PR #504** · issue #465 — PR #504 is mirrored here (six files from #1830's change-set, 13 required gates green, `human_approval` pending, three verified criteria), so the card computes `13/13 · all ✓ · +214 −180 across 6 files` and the dashboard's `13/14` stays true |
| *Allow a one-time edit to a protected path?* · `21m` | `protected_path_allow_once` on loop **#1844** · issue #479 · `boot/rollback_flag.c` — a failing `allowed_paths` evaluation (`boot/**`), a 3-line change-set row and an open run block: the stop **Allow once** clears |
| *Waive a claim the bench can't verify?* · `34m` | `claim_waiver` on PR #514's thermal criterion — kept as drawn although that criterion is already waived on PR #514's page and the PR is minutes old |
| **Resolved today · 5** | the split of #490 into 6 tickets (Ken, web) and the estimator re-size of #486 L→M **auto-accepted by policy** `auto_accept_resize` (api), whose outcome names the published policy version it ran under, plus three more answers |
| `11 decisions · median 41s · never longer than 6m` | eleven `decision_resolutions` this UTC week, with run blocks shaped so the view computes exactly that; the head's *about 90 seconds* is the open kinds' medians (a kind unanswered this week takes the week's median) |
| state coverage | one snoozed `fact_review` (the proposed `k_msgq` fact, until tomorrow 09:00 UTC) and one expired plan sign-off; one answer by email |

**The mockup's numbers give way to the universe's.** The mockup's loop #1843 / PR #509 and loop
#1851 do not exist: issue #465 is loop #1830 → PR #504 (mockup 02) and issue #479 is loop #1844.
Every age is relative to the load, and every answer is clamped to today (UTC) or this Monday, so the
stat card is right on any day — on a Monday the week's answers land on today too. The stop on #1844
is an intervention (V079), so mockup 15 reads **8 / 5 / 4 / 2 / 2** and the stored rollup is brought
to match; and the four canonical tickets the refs need move mockup 09's counts to `46 open`.

#### What it found out, and from where

[`R__dev_seed_research.sql`](migrations/R__dev_seed_research.sql)
([#609](https://github.com/NobuData/ouroboros/issues/609)) is mockup 22's featured investigation
for `acme-robotics`: **RS-127**, a finished deep-dive gap analysis, with its citation ledger and
its brief.

| The page | From the rows |
|---|---|
| `RS-127 — Autonomous docking vs. the field` · `44 sources · deep dive` · `✓ brief ready` | the `investigations` row (`seq` 127, gap_analysis, `brief_ready`); `44` is the count of its `source_records` |
| `SOURCES — 44 CITED`: `[07]` `[12]` `[19]` `[31]` `[git]` | five `source_records` verbatim — the card drops the `https://` scheme and renders `git://helios-firmware@8c1b2e4/src/dock/dock_ctrl.c#L214` as `helios-firmware @ 8c1b2e4 · src/dock/dock_ctrl.c`; `[git]` is source 44 with `cite_key` `git` |
| The brief's markers `[07]` · `[12][31]` · `[git]` · `[19]` | brief v1's four `finding` claims and their `brief_claim_sources` links |
| The composer's `est. 40–60 sources · ~$6` | RS-127's stored `estimate` `{sources 40–60, cost_cents 522–687}` under calibration v1 ([#622](https://github.com/NobuData/ouroboros/issues/622)) — what CM.3's estimator computes for a five-tool deep dive at `researcher-long-ctx`'s price — and its `investigation_estimate_outcomes` row against the actuals (44 sources, 612¢), both within |

Cite numbers are dense by rule, so `[07]`…`[31]` exist only with the numbers around them: the
other 39 are the rest of RS-127's reading — rival spec sheets and reviews, papers, fleet telemetry,
support tickets and the docking controller's history
([#613](https://github.com/NobuData/ouroboros/issues/613), CK.6, replaced the placeholders a
database seeded before it still holds). It sorts after the base seed, which is all it reads.

#### The quarter, the rivals, the watch and the roadmap

[`R__dev_seed_workspace_research.sql`](migrations/R__dev_seed_workspace_research.sql)
([#613](https://github.com/NobuData/ouroboros/issues/613), CK.6) is the rest of mockup 22 for
`acme-robotics` — every region of the Research page from rows, every number computed.

| The page | From the rows |
|---|---|
| `INVESTIGATIONS 4 active · 23 this quarter` | RS-101…RS-127, dense: RS-105…RS-127 start inside the current quarter (fractions of it, from `now()`), RS-101…RS-104 in the one before. *Active* is counted as not `failed` or `cancelled` — the nineteen others of the quarter were superseded or failed. CM.6 ([#625](https://github.com/NobuData/ouroboros/issues/625)) owns the definition |
| `RS-118 bug fix … 18 sources` | `bug_root_cause`, `brief_ready`, 18 sources; its brief's `fix_draft` deliverable is a Planning draft with a −12 °C repro test for #498 |
| `RS-121 regression … queued` · `evidence →` | `regression_forensics`, `queued`, 9 sources; source 1 is the failing HIL overshoot measurement R__dev_seed_test_results.sql records, with its test run |
| `RS-124 roadmap … 312 sources · ✓ issues filed` | `roadmap_improvements`, `issues_filed`, **312 compact ticket-kind sources** (`issue-index://support/SUP-…`) over seven themes; its brief's deliverables are the pushed create-issues batch and the roadmap doc |
| The capability matrix | RS-127's `capability_matrices` row, five `matrix_rows` with severity and derivation, twenty `matrix_cells` — `◐ beta` and `◐ in flight` as notes — each citing RS-127's ledger but the one `? unknown` |
| `⌖ Competitor tracker — 4 rivals watched · release notes, changelogs, filings` | four `competitors`, four `competitor_watches`, read by `competitor_tracker_summary`; Skylink's release notes carry an archived snapshot pair whose second has the 6.2 diff |
| `REGRESSION WATCH` — `+14%` fixing #512 · `+230 ms` queued #517 · `✓ merged` PR #641 | three `regression_baselines` (`v2.0.4`; boot time's `v2.1.0-rc1`) over HIL case metrics and three `regression_watch_items` walked through V115's lifecycle — bisected (shas `a41f2c9`, `7c03d1e`, over the farm seed's jobs), fix tickets #512 · #517 · #639, PR #641 merged |
| `RS-124 — FROM BRIEF TO ROADMAP TO ISSUES`, ROADMAP.md rendered and raw, `SUGGESTED CHANGES — 2 OPEN` | the `roadmap_docs` row, version 1 (two milestones, six items, MVP flags, #742 checked, target dates the 15th and 51st day of the quarter, the markdown projection), committed at `8c1b2e4`; two open `doc_suggestions`, Ken's and the AI's |
| `skill · create-roadmap` → `skill · create-issues` | two `skills` rows, org-wide, `origin = generated`, each at a v1 published by nobody ([#624](https://github.com/NobuData/ouroboros/issues/624), CM.5) — the same text `ouroboros-rest` writes for a workspace that has neither, held equal by `pipeline.skills.spec.ts`. The doc names its round trip: `target_source_id` (the GitHub source) and `batch_id` (the pushed batch whose six drafts its items point at); and `#742`/`#743` carry the `mvp` label, so document and tracker agree on every item's title, MVP flag and done state — a drift check finds nothing |
| `6 issues · 2 milestones`, `1/3 done` · `0/3 done`, effort and `cx:` chips | canonical tickets #742…#747 (#742 closed) with `issue_estimates` (effort; risk as complexity; cycle time) and the batch's six pushed drafts — each carrying what `create-issues` writes (CM.7, [#626](https://github.com/NobuData/ouroboros/issues/626)): a `research_provenance` of origin `roadmap` with the item's key and effort, the item's milestone and due date, and `mvp` as a label, since a re-run finds its drafts by that provenance |

| `▤ Issue & PR history index` and `[19] … issue-index://support/churn-2026-q2` ([#618](https://github.com/NobuData/ouroboros/issues/618)) | a paused `custom`-kind ticket source named `Support` holding RS-124's 312 tickets as canonical rows (`SUP-3001`…, closed, labelled by theme — counting the index by label gives the seven themes, 44 or 45 each), and the `support/churn-2026-q2` import: fourteen interviews, nine labelled `docking` |

The filed issues and the watch's fix tickets move mockup 09's GitHub counts to 55 open, 45 sized.
The Support source's tickets are closed and recently touched, so they move no open or stale count.
Two of mockup 22's pills are not seeded: `fix loop live` (RS-118) and `loop live` (#743) are live
loops, and the workspace's three live loops are mockup 02's (`3 loops live`). The mockup's issue
#512 also shares GitHub's number space with mockup 02's merged PR #512. Ken's personal workspace
gets nothing — its empty Research page is the guidance fixture #633 verifies against. It sorts
after the research, sources, farm and test-results seeds, which it reads.

#### What the copilot drafted, and what its dry run said

[`R__dev_seed_workspace_copilot.sql`](migrations/R__dev_seed_workspace_copilot.sql)
([#558](https://github.com/NobuData/ouroboros/issues/558)) is mockup 20 for `acme-robotics`: the
security-patch conversation, its draft and the dry run on `#489` — left open, because its build
row is computed from farm history that a later seed writes.
[`R__dev_seed_workspace_replay.sql`](migrations/R__dev_seed_workspace_replay.sql)
([#561](https://github.com/NobuData/ouroboros/issues/561)) adds that row, completes the run and
files the two suggestions.

| The page | From the rows |
|---|---|
| The six-message conversation, `label:security ✓` and `Yes ✓` | `copilot_messages` 1–6 of the session; the second carries both chip questions answered, and tool traces record the applied operations, one bounced-then-corrected edge and the `$5/run` guard as a *proposed* `set_guard` (DSL v1 has no guard construct) |
| The nine-row stage list, `added by copilot` on exploit-verify | the draft's ten DSL nodes (`review ×2` is `review-primary` · `coder-max` and `review-second` · `second-opinion`); `workflow_draft_node_provenance` gives `copilot` to exploit-verify alone |
| W7's warnings on `skill:advisory-db` and `exploit-verify` | `analyze` loads skill `advisory-db`, which no skill names; `exploit-verify` routes by the task `exploit-verify`, which no task kind names |
| `history: 1 dry run · draft v0.3 (2 copilot edits applied)` | three `apply_draft_batch()` batches — Ken's canvas draft, then two copilot batches — and one `dry_runs` row |
| `✓ build (replayed from history) est. …` | **computed, not typed**: `build_replay_sample()` over the builds similar to the draft's `build` stage (pool-a's executor, image and default command, on helios-firmware) in the 30 days before the dry run started, worded by `replay_estimate_note()` — with the seeded history `est. 3m 42s (217 similar builds, ±22s)` or close to it, the mockup's `4m 02s (214 …, ±20s)` figure class rather than its digits |
| `DRY RUN — #489 …` · `2m 41s · $0.31`, seven rows, the diff | the dry run on `#489`'s canonical twin (copied from the intake mirror), seven `dry_run_stages` with their `how`, the `overlay_diff` (`drivers/can/arbitration.c +41 −9`), a clean guard audit |
| The 93% and 81% callouts | two `dry_run_suggestions`, both `source: rule` with typed `proposed_ops` — `skipped-nothing-to-do` and `reviewer-disagreement`, exactly what CD.5's rule pack (#563) computes from the seeded run (rule strength × sample adequacy: 0.95 × 0.98 and 0.9 × 0.9); the 81% basis is the ten seeded `review_replay_pairs` (6 style disagreements) |

The conditional exploit-verify is a `has-cve` decision node on the `cve` label, routing around the
stage: DSL v1 has no `issue.cve` predicate. `#489`'s twin moves mockup 09's GitHub counts to 47
open, 40 sized — the same move [#460](https://github.com/NobuData/ouroboros/issues/460)'s twins
made — and `security-patch` joins the studio rail as `not published`. It sorts after
`dev_seed_intake`, `dev_seed_routing` and `dev_seed_workflows`, which it reads; the replay seed
sorts after `dev_seed_workspace_metrics_analyzer`, whose builds are the history it reads.

[`R__dev_seed_workspace_triage_slack.sql`](migrations/R__dev_seed_workspace_triage_slack.sql)
([#534](https://github.com/NobuData/ouroboros/issues/534), over
[#532](https://github.com/NobuData/ouroboros/issues/532) and
[#533](https://github.com/NobuData/ouroboros/issues/533)) is mockup 19 for `acme-robotics`, written
**about rows the other seeds already hold**, so every ref resolves.

| The mockup | From the rows |
|---|---|
| `#ouroboros-loops · Slack · 24 members · Ouroboros app v2.4` | one active `chat_connections` row (`install_meta.app_version`, a token envelope that seals nothing) and its channel's `member_count`; beside it `#helios-alerts` and `#eng-leads` |
| 13:58 `✓ Loop … finished — PR #512 merged` · `14/14 checks · 11m cycle · claude-fable-5` | an `event_card` / `loop_finished` on the dashboard's merged loop of `#474`; the figures are that run's columns, and the run is its one live ref |
| 14:07 `⏸ a question for you`, resolved 14:11 | a `decision_card`, `resolved`, on the item Maya answered **from Slack** — outcome and answerer are that `decision_resolutions` row's (`keep_size`), with `edited_at` |
| 14:11 `✓ Maya Chen answered: …` | the `system_line` about the same item |
| 14:12 `/ouro status` · `3 loops live · 12 queued · … spend today $18.60 · needs-you: 3` | a `chat_commands` row by Ken's identity link, and a `command_reply` whose `facts` are **counted** from runs, the queue, open decision items and today's spend; the command's own `reply` (`V137`) is the whole line as the binding says it, built from those `facts` plus the farm's runners up out of those not removed |
| 14:13 `/ouro dry-run #486 feature-loop` | a second command, `ok`, and a reply naming issue `#486` (a live ref) and the workflow; its `reply` (`V137`) is the dry run's acknowledgement with one link, *Workflow Copilot* → `/workflows/feature-loop/copilot` (a path: a seed knows no UI origin) |
| 14:31 `⟳ Loop #1847 build … green — 63/63` | an `event_card` / `build_green` on run `#482` and PR `#514`, with its all-green test run's count |
| the five route rows, *every stage transition* off | five `custom:*` Slack routes — `loop-finished`, `blocking-questions` (channel **+ DM on-call**), `build-failures`, `weekly-insights`, and `stage-transitions` **disabled** — each locked *connect Slack first* until [#536](https://github.com/NobuData/ouroboros/issues/536) |
| *Same permissions, same audit trail* · `+ DM on-call` | `chat_identity_links` for Ken and Maya (`linked`, `oauth_session`) and Jorge (`revoked`); one active `on_call_assignments` row — Ken, for `decisions` |

Where it departs from the mockup, each because a row does not exist or another seed owns it in a
different state: the loop of `#474` is `#1839` here, not `#1846`; `PR #512` is a figure on the run,
since no `pull_requests` row or canonical ticket `#474` exists to be a ref; the resolved question
is a real answer rather than *allow once* on `#479`, which the inbox seed holds **open** — that
item is seeded as an open card after the mockup's stream, so both states have a fixture; and there
is no cost, farm or dry-run figure that no row holds. The stream carries the mockup's clock times,
on the day before the seed ran. The custom routes also appear on Settings' Notifications card,
which lists every stored route.

Its probes, [`tests/chat-invariants.sql`](tests/chat-invariants.sql), assert the vocabularies, the
uniqueness rules, the on-call rule, ref resolvability and each fixture above, and
[`tests/verify-chat-invariants.sh`](tests/verify-chat-invariants.sh) proves each goes red — nineteen
planted violations, each required to fail naming its invariant. It writes no audit event, and
sorts after `dev_seed_workspace_triage_inbox`, the last of the seeds it reads.

### The bundled price catalog

The other repeatable migration is not a seed, and it is the one piece of data this module
ships to **every** environment:
[`migrations/R__model_price_catalog.sql`](migrations/R__model_price_catalog.sql) fills
`model_prices` ([#580](https://github.com/NobuData/ouroboros/issues/580)) with what a
model costs, which is what mockup 21's `$ per 1M in·out` column renders and what
[#92](https://github.com/NobuData/ouroboros/issues/92)'s priced accounting will value
`token_usage` with.

It carries no `${ouro_dev_seed}` guard because it is not development data. A price is a
fact about the world, an air-gapped deployment needs it as much as a laptop does, and the
alternative — an empty column until somebody types a hundred models in — is the failure
mode [decision R4](migrations/V012__model_prices.sql) exists to avoid.

**Nothing reaches a network, at migration time or ever.** The catalog is data in the
repository, in three files with one direction of flow:

```
catalog/litellm-model-prices.json     a pruned extract of upstream, at a pinned commit
  └── scripts/price-catalog.mjs       the transform: per-token costs → cents per 1M
        └── migrations/R__model_price_catalog.sql   generated; one import call, rows as jsonb
```

```bash
ouroboros-db/scripts/price-catalog.mjs --check   # the migration is what the extract renders (ci/db)
ouroboros-db/scripts/price-catalog.mjs --write   # re-render it after the extract moves
ouroboros-db/scripts/price-catalog.mjs --vendor --commit <sha>   # refresh the pin — the only mode that downloads
```

The extract is a subset of
[LiteLLM's `model_prices_and_context_window.json`](https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json)
(MIT — the licence is committed as `catalog/LICENSE.litellm`), pruned to the providers
this product can reach and the fields it keeps, so it can be diffed against upstream
directly. Every row it renders is stamped with a `catalog_version` naming that commit and
its date. Three rows are *not* upstream's — Copilot's `seat`, Cursor's `usage` and
Ollama's `free` — because upstream publishes no rate for a provider that has none; they
are stamped `meta.catalog_source = 'ouroboros'`.

Re-running it is safe by construction. `ouroboros.import_model_price_catalog()`, which is
all the generated file calls, returns `(inserted, updated, unchanged, deleted)`: the same
snapshot twice is `(0, 0, n, 0)` and writes nothing at all, a newer snapshot updates the
bundled rows and sweeps the ones it dropped, and **no organization's override is reachable
from it** — every row it writes is `organization_id null`, so there is no key it can
produce that collides with one. A workspace that corrects a price for itself does so in a
row of its own, and it survives every re-import:

```sql
insert into ouroboros.model_prices
  (organization_id, match_provider_kind, match_model, billing_mode,
   input_cents_per_1m, output_cents_per_1m, source)
values ('org-acme', 'anthropic', 'claude-fable-5', 'token', 1200, 6000, 'override');

select * from ouroboros.model_price('org-acme', 'anthropic', 'claude-fable-5');
```

`ouroboros.model_price(organization, provider kind, model)` is how everything reads this
table: it returns the one row that prices that pair — override over bundled, exact model
over family row — or **no row at all** when the catalog does not cover the model, which is
what the registry renders as `—`. It never returns a zero for a model whose price is
unknown, and that distinction is the point of the table: `—` says *we do not know*, `$0`
says *this is free*, and only one of them is safe to be wrong about.

### The runner underneath

Each command is a name for one [`run.sh`](run.sh) invocation; use `run.sh` directly for
anything the four do not cover, and pass its flags through any of them:

```bash
ouroboros-db/run.sh repair                    # any Flyway command
ouroboros-db/scripts/migrate --dry-run        # print the command, run nothing
ouroboros-db/scripts/migrate --runner docker  # force a runner instead of choosing one
ouroboros-db/run.sh --help                    # every flag, and what it reads
```

Flyway itself comes from whichever is available, and `--runner` overrides the choice:

| Runner | What it uses | When it is chosen |
|---|---|---|
| `flyway` | the `flyway` on your PATH | automatically, if you have one — no Docker at all |
| `docker` | the pinned `flyway/flyway:13` image | otherwise, so no local Java is needed |

When the container runs against a database on this machine it is given host networking,
because a server bound to loopback — which both a default PostgreSQL install and the
compose stack are — is not otherwise reachable from inside a container. Only what Flyway
reads is mounted into it, read-only: `flyway.toml` and `migrations/`.

Parameters come from `ouroboros-db/.env`, then the repo-root `.env`, then the defaults,
and anything already in the environment beats all three. Any argument the runner does
not recognise goes to Flyway untouched, and the password is never printed — not in the
progress line, not by `--dry-run`.

> `run.sh` migrates whatever `OURO_DB_HOST`/`OURO_DB_PORT` resolve to, and the default
> is `localhost:5432`. If you have a PostgreSQL of your own there, that is the one it
> will migrate. `--dry-run` prints the target without touching it.

### The tests

The module's tooling has its own suite — the runner and the four commands, exercised
against a synthetic module with both Flyway runners stubbed out, so it needs no database
and no Docker:

```bash
scripts/run-tests.sh ouroboros-db/tests   # this module's suite
scripts/run-tests.sh                      # every suite in the repository
```

`ci/db` runs it on every pull request that touches this directory, after
[`scripts/verify-dev-env.sh`](../scripts/verify-dev-env.sh).

The three `.sql` suites are the other half, and they are separate because they need the one
thing the suite above deliberately does without: a database with the migrations applied.
They share their assertion helpers through [`tests/lib/assert.sql`](tests/lib/assert.sql),
as the shell suites share [`../scripts/lib/checks.sh`](../scripts/lib/checks.sh).

[`tests/constraints.sql`](tests/constraints.sql) asserts what the schema *enforces* —
every uniqueness rule, check constraint, cascade, trigger and index the migrations claim
— because `validate` compares checksums rather than behaviour, and a `unique` on the
wrong columns passes it. [`tests/seed.sql`](tests/seed.sql) asserts the opposite side:
what the thirteen `R__dev_seed*.sql` migrations actually put in a development database, one
assertion per row — the workspaces, mockup 02's dashboard number for number, mockup 03's
backlog and the estimates behind its chips, mockup 07's five provider cards with the
meters their two seeds add up to, mockup 04's studio: the canvas against the mockup's
own coordinates, the rail's five captions recomputed the way P.4 composes them, and a dry
run of the seeded `#485` walked edge by edge through the graph — mockup 11's test
results for `#482`, every figure recomputed from the rows rather than read back, and mockup
12's PR `#514`: `5 / 7` through `pr_gate_aggregate()`, the head's counts through the files
snapshot, and the HIL figure's one story from Build 3's `2.4%` to Build 4's `1.7%`.
[`tests/registry-invariants.sql`](tests/registry-invariants.sql) is the third, and it is a
second way into a file rather than a third body of assertions:
[`tests/lib/registry-invariants.sql`](tests/lib/registry-invariants.sql) is CG.5's
([#583](https://github.com/NobuData/ouroboros/issues/583)) list of the registry rules the
services over mockup 21 are written against, `constraints.sql` includes it as its last
section, and this runs the same file on its own — because the one database `constraints.sql`
cannot be pointed at is the *seeded* one, and that is the database #583 asks these probes of.
Run them against a migrated database:

```bash
PGPASSWORD=ouroboros psql -h localhost -p 5432 -U ouroboros -d ouroboros \
  -v ON_ERROR_STOP=1 -f ouroboros-db/tests/constraints.sql
PGPASSWORD=ouroboros psql -h localhost -p 5432 -U ouroboros -d ouroboros \
  -v ON_ERROR_STOP=1 -f ouroboros-db/tests/seed.sql
PGPASSWORD=ouroboros psql -h localhost -p 5432 -U ouroboros -d ouroboros \
  -v ON_ERROR_STOP=1 -f ouroboros-db/tests/registry-invariants.sql
PGPASSWORD=ouroboros psql -h localhost -p 5432 -U ouroboros -d ouroboros \
  -v ON_ERROR_STOP=1 -f ouroboros-db/tests/planning-invariants.sql
PGPASSWORD=ouroboros psql -h localhost -p 5432 -U ouroboros -d ouroboros \
  -v ON_ERROR_STOP=1 -f ouroboros-db/tests/insights-invariants.sql
PGPASSWORD=ouroboros psql -h localhost -p 5432 -U ouroboros -d ouroboros \
  -v ON_ERROR_STOP=1 -f ouroboros-db/tests/analyzer-invariants.sql
```

[`tests/planning-invariants.sql`](tests/planning-invariants.sql) is the same arrangement for
AK.5's ([#276](https://github.com/NobuData/ouroboros/issues/276)) planning invariants, kept in
[`tests/lib/planning-invariants.sql`](tests/lib/planning-invariants.sql). It writes nothing: it
reads the rows the database holds and the catalogue, so it is green against AK.4's
([#275](https://github.com/NobuData/ouroboros/issues/275)) seed and against any database whose
planning rows are sound. [`tests/insights-invariants.sql`](tests/insights-invariants.sql) does the
same for BI.5's ([#436](https://github.com/NobuData/ouroboros/issues/436)) rollup probes, kept in
[`tests/lib/insights-invariants.sql`](tests/lib/insights-invariants.sql), against the insights
seed's ninety days, and [`tests/analyzer-invariants.sql`](tests/analyzer-invariants.sql) for BU.4's
([#509](https://github.com/NobuData/ouroboros/issues/509)), kept in
[`tests/lib/analyzer-invariants.sql`](tests/lib/analyzer-invariants.sql), against the Build
Analyzer seed's runs.

`constraints.sql` creates its own fixtures inside a transaction and rolls back, so it
leaves no rows behind — including the seed's, which it clears and restores so its counts
mean what they say. `seed.sql` writes nothing at all. `registry-invariants.sql` writes and
rolls back like the first but clears nothing, because every count in it is scoped to two
workspaces it made itself — which is the property that lets it be pointed at a seeded
database, where clearing the schema is the one thing it must not do. All three are safe to
repeat against a database that is already in use. `seed.sql` wants a database migrated
*with* the seed enabled and fails on the first assertion against one that is not, which is
the answer it should give; running it after two `migrate` passes is how "migrate twice
changes nothing" is checked, since every assertion in it says *exactly one*.

A passing run prints one line; a failure names the rule and exits non-zero, which is what
makes each of them a CI step — [#24](https://github.com/NobuData/ouroboros/issues/24) wires
the first two into `ci/db` and [#583](https://github.com/NobuData/ouroboros/issues/583) the
third, below. A migration that adds a rule adds its assertion in the same change.

`constraints.sql`'s last two sections belong to no migration. Every assertion above them is
behavioural — a write the schema must refuse, attempted, and refused — and a behavioural
probe has one failure mode nothing can see from the outside: it can go **vacuous**, because
it depends on a fixture, and a fixture is a live thing that a later ticket can rename or
delete out from under it. So [#193](https://github.com/NobuData/ouroboros/issues/193)
enumerates the invariants routing resolution ([#194](https://github.com/NobuData/ouroboros/issues/194))
is *written against* rather than re-checks — hop ordering and density, one route per task
kind, the two `restrict` foreign keys, the rule `then` and `when` grammars, the provider
vocabularies, the floor-index bound — and asks the catalogue for each of them by name. It
asserts the **shape** where the shape is the rule: a foreign key is checked for `restrict`,
because a relaxation to `cascade` leaves the name exactly where it was. It deliberately does
not assert any rule's *body* — a CHECK's expression, a trigger function's source — because
those are legitimately rewritten, and a test that pins the wording of a rule fails on the
refactor rather than on the regression.

[#583](https://github.com/NobuData/ouroboros/issues/583) is the same list for the registry —
unbound ⇒ disabled, the params and restrictions vocabularies, alias uniqueness per
workspace, price coherence, price provenance and uniqueness, the reference view's columns,
and the two `restrict` foreign keys again — and it is the section kept in a file of its own,
[`tests/lib/registry-invariants.sql`](tests/lib/registry-invariants.sql), because it runs in
two places. Mostly behavioural rather than catalogue reads, unlike #193's: it can afford to
be, because its fixtures are two workspaces it creates and deletes itself, and a probe whose
fixture is its own cannot go vacuous when somebody else's moves.

[#276](https://github.com/NobuData/ouroboros/issues/276) is planning's list, and it is the one
that asks about **rows** as well as rules. Three of mockup 09's guarantees are kept by
application code, and each has a failure mode that lands in the database without raising
anything: a dependency cycle that got past AL.4's check is a batch AL.3 can *never* push, a
draft that leaves `pushed` is pushed twice, and a reversed or half-null month range is a gantt
lane drawn with negative width or not at all. So the fragment asserts, over every workspace,
that the stored dependency graph has no cycle — a recursive CTE,
[`tests/lib/dependency-cycles.sql`](tests/lib/dependency-cycles.sql), shared with the V035
section that proves it sees a planted one — that every endpoint is exactly one kind, that push
states, tints and lane statuses are in vocabulary, that month ranges run forwards and come in
pairs, and that no batch repeats a local key; and then asks the catalogue for each rule by name.
Every failure opens with the invariant's name, so a red build says which guarantee went.

Both of the first two are **one session inside one transaction**, which is what
[Proving the guard is a guard](#proving-the-guard-is-a-guard) exists for: a rule about what
two concurrent writers may do to each other cannot be asserted by one of them.

### Proving the assertions are load-bearing

A green `constraints.sql` does not prove its assertions are doing anything. A file that
asserted nothing at all would be exactly as green, and so would one whose probes had
drifted off the constraints they were written for — the two are indistinguishable from the
outside. The only way to tell them apart is to break a rule on purpose and check that the
right probe goes red for the right reason.

[`tests/verify-constraint-probes.sh`](tests/verify-constraint-probes.sh) is that check for
the dashboard read-model ([#69](https://github.com/NobuData/ouroboros/issues/69)), the
provider cards ([#221](https://github.com/NobuData/ouroboros/issues/221)), the routing
invariants ([#193](https://github.com/NobuData/ouroboros/issues/193)), the registry rules
([#583](https://github.com/NobuData/ouroboros/issues/583)), the intake schema
([#104](https://github.com/NobuData/ouroboros/issues/104)) and planning
([#276](https://github.com/NobuData/ouroboros/issues/276)). It drops one rule at
a time — the `runs.status` and `queue_items.effort` vocabularies, the terminal-run rule, the
queue's position and issue keys, the `workspace_settings` primary key; the monthly cap's
floor, the discovered catalog's uniqueness, the `enabled` switch's `not null` and the health
vocabulary beside it, the `added_by` reference; the hop position key, the
one-route-per-task-kind key, the rule `then` grammar and the provider `kind` vocabulary; the
unbound-alias switch, the params and restrictions vocabularies, alias uniqueness, the three
price-coherence rules, price provenance and the reference-kind vocabulary; the
`sizing_status` vocabulary, the `(github_repo_id, number)` key the backlog sync upserts on,
the `labels` array-of-names shape, the sync cursor that cannot precede its own sync, the
estimate-version trigger and the unique key beneath it, and decision **K10**'s mandatory
trace provenance; and of the workflow studio
([#137](https://github.com/NobuData/ouroboros/issues/137)), the trigger that keeps a published
version immutable, the `workflows.status` vocabulary, the numbering trigger and the version key
beneath it, and the one-draft index; and of planning, both dependency-endpoint one-kind checks,
the push-state vocabulary and the trigger that keeps `pushed` terminal, the month range's order
and pairing, the tint and lane-status vocabularies, and the batch-local key —
and rewrites the expressions a rule lives in where no drop can falsify it: the two
`token_usage_daily` computes its sums from, and the two tests inside `route_chain_intact()`
that hold a chain dense from 1 and its floor inside it. For each, it requires the suite to
fail **and** to name the assertion that caught it: a bare non-zero status would also be
produced by a mutation that broke on its own statement.

`issue_estimates_version_monotonic` is the one mutation that is a `drop trigger`. Versions
ascend within an issue by trigger rather than by CHECK, because a CHECK cannot see the other
rows of its own table; dropped, the version it refused is refused by the unique key beneath
it instead — which is the weaker rule and the whole reason the trigger exists, since unique
alone accepts 3 then 2 and *latest wins* then returns the estimate that was replaced. So that
probe reads `must_reject`'s *wrong rule fired* message rather than its *statement was
accepted* one, and both are the probe noticing.

One mutation is an **addition**, and it is the onboarding wizard's
([#383](https://github.com/NobuData/ouroboros/issues/383)). Decision O1 is the *absence* of
something — `onboarding_state` has no step-status column, so every step is derived on read — and
an absence can only be falsified by supplying it: the probe adds a `step_1_done` column and
requires the column-list assertion to go red. Beside it, #383 probes the rest of what its seed's
rows are written against and nothing re-validates: the detection `verdict` vocabulary, the
protected-path glob grammar, the unlock rule's shape, that a template `definition` is a document,
and the `(organization, repo_ref)` keys of the wizard and of a protected glob. The DSL grammar a
template's definition must speak is not a CHECK, so that one's red case lives in
[`tests/workflow-dsl-drift.test.sh`](tests/workflow-dsl-drift.test.sh) instead: a shipped
template the schema refuses turns the drift check red, by name.

Three mutations are *relaxations* rather than drops, and they are the ones worth
understanding. `route_hops_alias_fk` and `model_aliases_provider_fk` are re-added as
`on delete cascade`, because `restrict` → `cascade` is the refactor that really happens and
it leaves the constraint's name exactly where it was. Both fail **open**: the delete succeeds
and takes the dependent rows with it, so a provider removed on *Providers & keys* would empty
chains drawn on *Model routing*, and an alias retired in the model registry would shorten
every chain that named it — past the floor those chains were written against.
`model_prices_match_key` is the third, re-added without its `nulls not distinct`: every
bundled price row has a null `organization_id`, so under the ordinary spelling that key
separates none of them and the next snapshot import doubles the catalog instead of updating
it — while the override half goes on working, which is what would make the loss hard to
notice. All three are the class of regression a green suite cannot see, which is why they
are probed rather than trusted. Relaxing also probes harder than dropping would: a suite
that catches the relaxation catches the drop, since the drop refuses less.

```bash
PGPASSWORD=ouroboros ouroboros-db/tests/verify-constraint-probes.sh
```

It reads where to connect from `run.sh --print-target`, so the same `.env` precedence
applies; `PGPASSWORD` is the one thing it needs from the environment, because that is the
one thing `--print-target` will not print. Every mutation runs against a throwaway copy of
a template database it migrates for itself, inside a transaction that is never committed,
so it changes nothing that outlives the run — including the database you point it at. The
copy is what makes the runs *deterministic*: `constraints.sql` carries plan assertions, and
a plan is chosen from catalogue statistics rather than from the schema, so a database the
suite has already been run against and left dead rows in can plan differently once
autovacuum has recorded those tables as empty. A copy of a freshly migrated template always
has the statistics a freshly migrated database has.

### Proving the planning invariants read the rows

A stored dependency cycle is data, not a rule, so `verify-constraint-probes.sh` has nothing to
drop for it — and it could not plant one either, because `constraints.sql` clears every
workspace before its first assertion. [`tests/verify-planning-invariants.sh`](tests/verify-planning-invariants.sh)
is the other half of [#276](https://github.com/NobuData/ouroboros/issues/276), and it runs
against the **seeded** database: it requires `planning-invariants.sql` to be green there, then
plants a bad row and requires red naming the invariant — a cycle among the seeded tickets and
another among the seeded drafts, and, each under the rule it drops first, a two-kind and a
no-kind endpoint, a `queued` push state, a reversed and a half-null month range, a foreign tint
and status, and a second `OTA-3` in the seeded batch.

```bash
PGPASSWORD=ouroboros OURO_DB_NAME=ouroboros ouroboros-db/tests/verify-planning-invariants.sh
```

It refuses a database without the planning seed rather than going red for the wrong reason.
Every plant runs in a transaction that is never committed, so the seed is left as it was found —
`ci/db` re-runs `seed.sql` afterwards to say so. The whole run is well under a second.

### Proving the insights invariants read the rows

[`tests/verify-insights-invariants.sh`](tests/verify-insights-invariants.sh) is
[#436](https://github.com/NobuData/ouroboros/issues/436)'s *"every probe fails when its constraint
is removed"*, the same shape against the same seeded database. It requires
`insights-invariants.sql` to be green, then removes one rule at a time and writes the row that rule
refused. That covers a duplicate grain row, a rate without its denominator, a metric with no
registry entry, a median off its samples, a cost row with samples, a cause and a signal outside
the taxonomy, and an array where `meta` must be an object. For the two rules no constraint can
state, it makes an ordinary write instead: a merge rate typed as `92`, a cause bar relabelled
`flaky_env`, an effort rung `xxl` and a tooltip cost formatted as `"$18.60"`. Each run must fail
naming the invariant.

```bash
PGPASSWORD=ouroboros OURO_DB_NAME=ouroboros ouroboros-db/tests/verify-insights-invariants.sh
```

### Proving the analyzer invariants read the rows

[`tests/verify-analyzer-invariants.sh`](tests/verify-analyzer-invariants.sh) is
[#509](https://github.com/NobuData/ouroboros/issues/509)'s *"every probe is verified
red-then-green"*, the same shape again. It requires `analyzer-invariants.sql` to be green, then
removes one rule at a time — or switches off the trigger that is it — and writes the row that rule
refused: a finding typed outside the seven families, a suggestion kind no card has, an applied
suggestion with no audit event, evidence naming a build that does not exist, a confidence of 140,
a prediction rewritten after the apply, a verdict that is not its arithmetic, a `$2.86` on a
deterministic run, a calibration factor typed by hand and an identity nothing derives. Each run
must fail naming the invariant.

```bash
PGPASSWORD=ouroboros OURO_DB_NAME=ouroboros ouroboros-db/tests/verify-analyzer-invariants.sh
```

### Proving the analyzer rediscovers the seed

[`tests/verify-analyzer-rediscovery.sh`](tests/verify-analyzer-rediscovery.sh) reads the corpus out
of the seeded database in the engine's `Corpus` shape
([`tests/lib/analyzer-corpus.sql`](tests/lib/analyzer-corpus.sql) — the read shape BV.1's reader
must produce for `change_point`), runs BV.2's `ChangePointAnalyzer` over it under
`ouroboros-engine`'s locked environment ([`tests/lib/rediscover.py`](tests/lib/rediscover.py)), and
requires exactly the three findings the seed stored — dates, deltas, the ranked candidates with
every score, the evidence, the confidence and its basis — with each anchor out-ranking its near
misses. It then tampers one stored delta and requires the comparison to refuse it. It needs `uv`.

```bash
PGPASSWORD=ouroboros OURO_DB_NAME=ouroboros ouroboros-db/tests/verify-analyzer-rediscovery.sh
```

### Proving the settings invariants read the rows

[`tests/verify-settings-invariants.sh`](tests/verify-settings-invariants.sh) is
[#484](https://github.com/NobuData/ouroboros/issues/484)'s *"every probe is verified
red-then-green"*. It requires `settings-invariants.sql` to be green against the seeded database,
then breaks one rule at a time and writes what that rule refused: a published version revised, v7
missing a core rule, the policy pointer moved back, a nullable or defaulted capability, a service
account that starts with scopes, a 30-day audit tier, a signing key in the clear (or a new column
that could hold one), a service key stored as itself, an audit event sent to a PR-only endpoint,
a PagerDuty route that reads as delivering, and an audit line naming a runner that does not exist.
Each run must fail naming the invariant. The JSON Schema half of policy conformance is
`ci/db`'s org-policy schema step over the same seeded rows.

```bash
PGPASSWORD=ouroboros OURO_DB_NAME=ouroboros ouroboros-db/tests/verify-settings-invariants.sh
```

### Proving the inbox invariants read the rows

[`tests/verify-inbox-invariants.sh`](tests/verify-inbox-invariants.sh) is
[#460](https://github.com/NobuData/ouroboros/issues/460)'s *"probes fail red when a vocabulary
value, constraint or the metric oracle is broken"*. It requires `inbox-invariants.sql` to be green
against the seeded database, then plants seventeen breakages one at a time: a channel or a kind
with no seeded row, a dropped idempotency key, an item answered twice or re-keyed, a token stored as
itself, sharing a digest or beside a plaintext column, a `boot/**` or over-TTL grant, a stored
answer time, a median that drifts, a fourth open card, a dangling ref, PR #504's diff stat moving, a
later pass on loop #1844, and a snooze that already ran out. Each run must fail naming the invariant.

```bash
PGPASSWORD=ouroboros OURO_DB_NAME=ouroboros ouroboros-db/tests/verify-inbox-invariants.sh
```

### Proving the guard is a guard

`constraints.sql` is one session inside one transaction, and CG.3's delete guard
([#581](https://github.com/NobuData/ouroboros/issues/581)) is a rule about what a *second*
session may do while the first is deciding. `alias_reference_guard()` takes a row lock
before it counts, so what has to be proven is that a concurrent route save waits for it —
and that a plain `select` from `alias_references` does not make it wait, because a guard
nothing distinguishes from a bare count is not a guard.

[`tests/verify-alias-reference-guard.sh`](tests/verify-alias-reference-guard.sh) drives two
long-lived psql sessions through three interleavings against a database of its own:

1. **The guard holds.** A guards an unreferenced alias and is told it is unreferenced; B's
   route save naming that alias *waits* — asserted from `pg_stat_activity`, not inferred
   from a statement that has not finished; A deletes and commits; B wakes into a foreign key
   whose target is gone. No orphan, and the list A acted on was still true when A acted.
2. **Without the lock, that list goes stale.** The same interleaving through the bare view:
   B does not wait, B commits, and A's delete is refused by `route_hops_alias_fk` — still no
   orphan, because the foreign key is not optional, but a referential error where the user
   was owed a 409 naming the route. This is the probe, and it is what would go green if the
   guard ever stopped locking.
3. **The lock is no wider than the alias.** Two guards on two aliases of one workspace do
   not wait on each other.

```bash
PGPASSWORD=ouroboros ouroboros-db/tests/verify-alias-reference-guard.sh
```

Same connection rules as the probes above — `run.sh --print-target`, `PGPASSWORD` from the
environment — and its own database, dropped on the way out, because two sessions cannot see
each other's uncommitted rows and this suite therefore has to commit while it runs.

The Build Analyzer's one-running rule ([#506](https://github.com/NobuData/ouroboros/issues/506)) is the same kind of claim, and
[`tests/verify-analysis-run-guard.sh`](tests/verify-analysis-run-guard.sh) proves it the same
way, through the same harness ([`tests/lib/sessions.sh`](tests/lib/sessions.sh)):

1. **The guard holds.** A inserts a running analysis and has not committed; B's insert for the
   same repo *waits* on it, and is refused by `analysis_runs_one_running` when A commits.
2. **A rolled-back start does not wedge the repo.** A rolls back instead, and B goes through.
3. **The probe.** With the index dropped, the same race leaves two running analyses.
4. **It is no wider than one repo.** Two repos of one workspace start at once without waiting.

```bash
PGPASSWORD=ouroboros ouroboros-db/tests/verify-analysis-run-guard.sh
```

Research's `RS-###` numbers ([#608](https://github.com/NobuData/ouroboros/issues/608)) must be
gapless under concurrent creation, and
[`tests/verify-investigation-seq.sh`](tests/verify-investigation-seq.sh) proves it through the
same harness:

1. **Creates serialise.** A creates an investigation and has not committed; B's create in the
   same workspace *waits* on the counter row, then takes RS-002 when A commits.
2. **A rollback leaves no gap.** A rolls back instead, and B takes RS-001.
3. **The probe.** With the allocator swapped for a lock-free `max + 1`, the same race collides
   on `investigations_organization_seq_key`.
4. **Workspaces do not contend.** Two workspaces create at once without waiting.
5. **A burst stays gapless.** Six clients × ten creates, every third rolled back, commit
   exactly RS-001…RS-042.

```bash
PGPASSWORD=ouroboros ouroboros-db/tests/verify-investigation-seq.sh
```

The Workflow Copilot's conversations ([#555](https://github.com/NobuData/ouroboros/issues/555))
allow one active session per draft and number messages in commit order, and
[`tests/verify-copilot-sessions.sh`](tests/verify-copilot-sessions.sh) proves both through the same
harness:

1. **One active session per draft.** A starts a conversation and has not committed; B's start on
   the same draft waits, then is refused by `copilot_sessions_one_active`.
2. **A rollback does not wedge the draft.** A rolls back instead, and B's start succeeds.
3. **The probe.** With the index dropped, the same race leaves two active conversations.
4. **Drafts do not contend.** Conversations on two drafts start at once without waiting.
5. **Appends commit in seq order.** B's append waits on the session row while A's is
   uncommitted, then takes seq 2; a reader meanwhile sees only seq 1.
6. **The probe.** With the allocator swapped for a lock-free `max + 1`, the append race collides
   on `copilot_messages_session_seq_key`.
7. **A burst stays gapless.** Six clients × ten appends, every third rolled back, commit exactly
   seq 1…42.

```bash
PGPASSWORD=ouroboros ouroboros-db/tests/verify-copilot-sessions.sh
```

A workspace's one active Slack connection ([#531](https://github.com/NobuData/ouroboros/issues/531))
has the same shape, and
[`tests/verify-chat-connection-guard.sh`](tests/verify-chat-connection-guard.sh) proves it the same
way:

1. **The guard holds.** A installs a Slack workspace and has not committed; B's install of
   another for the same org waits, then is refused by `chat_connections_one_active_slack`.
2. **A rollback does not wedge the org.** A rolls back instead, and B's install succeeds.
3. **The probe.** With the index dropped, the same race leaves two active Slack connections.
4. **Orgs do not contend.** Two orgs install at once without waiting.
5. **Teams is outside the rule.** Two `teams` installs neither wait on an uncommitted Slack one
   nor are refused.

```bash
PGPASSWORD=ouroboros ouroboros-db/tests/verify-chat-connection-guard.sh
```

### The drift check

Every table BetterAuth uses is hand-ported into a `V###__*.sql` migration here, because
Flyway is the only thing allowed to change this schema and the library is never allowed to
change it itself. That is the right arrangement, and it is exactly what makes **drift**
possible: a `better-auth` upgrade, or a plugin added to `ouroboros-rest/src/auth`, can
move what the library expects while this copy stands still. Nothing about that is visible
until a query in production names a column that does not exist.

[`scripts/betterauth-schema.mjs`](scripts/betterauth-schema.mjs) is what makes it visible
on the pull request instead ([#710](https://github.com/NobuData/ouroboros/issues/710)). It
asks BetterAuth's own schema planner what it wants, and answers two different questions
depending on which database it is pointed at:

```bash
# does the applied schema still hold everything the library expects?
ouroboros-db/scripts/betterauth-schema.mjs --applied   # against a migrated database

# has what the library expects changed since the snapshot was rendered?
ouroboros-db/scripts/betterauth-schema.mjs --check     # against an empty schema
ouroboros-db/scripts/betterauth-schema.mjs --write     # …and re-render it
```

Both need `OURO_DATABASE_URL`, and both refuse the other's database rather than answering
the wrong question. The service's own `.env` supplies the rest, as it does for
`ouroboros-rest` itself; `--check` and `--write` want a scratch database whose `ouroboros`
schema is empty, because the planner reports what a database is *missing* and only an
empty one draws the whole picture. Both read `ouroboros-rest/dist`, so
`yarn workspace ouroboros-rest build` comes first.

[`betterauth-schema.sql`](betterauth-schema.sql) is the committed rendering — beside the
migrations rather than among them, because Flyway would otherwise try to apply it, and it
is a description of what the library wants rather than a migration. Committing it is what
turns an upgrade into a reviewable diff, and the diff is the DDL the new migration has to
apply. Neither mode ever writes to a database.

> Two things the check deliberately does not do. It does not shell out to
> `@better-auth/cli`, which brings its own copy of `better-auth` — the CLI's latest release
> carries 1.4.x while this repository pins 1.6.26 — so the core tables would be checked
> against a version the service does not run, and the two copies already disagree about
> `organization_slug_uidx`. And it cannot see **indexes**: the planner plans one only for a
> table it is creating or a column it is adding, so an index dropped from a table that
> otherwise still fits is invisible to it. That gap is closed in `tests/constraints.sql`,
> which asserts every index the snapshot lists, by name — and the suite that reads this
> file checks the two lists still agree.

### The workflow schema drift check

The workflow seed ([#136](https://github.com/NobuData/ouroboros/issues/136)) writes P.2
documents into `workflow_versions.definition`, and
[`schemas/workflow-dsl/v1.json`](../schemas/workflow-dsl/v1.json) is the language they are
written in. A Flyway migration cannot read a file, so nothing joins the two at the moment
either changes: a schema edit that tightens a rule leaves the seeds describing a language that
no longer exists.

[`scripts/workflow-dsl-drift.mjs`](scripts/workflow-dsl-drift.mjs) is the check that says so on
the pull request ([#137](https://github.com/NobuData/ouroboros/issues/137)). It validates the
**stored rows** — every version the seed wrote, v2–v13 of `standard-fix` included, which exist
only as a `jsonb_set` and appear in the migration as no literal at all — with ajv, compiled
exactly as `ouroboros-rest`'s conformance suite compiles the same schema.
[`tests/lib/seeded-definitions.sql`](tests/lib/seeded-definitions.sql) reads them out as one
JSON array, scoped to the seed's own `5eed001c…` ids so a draft made in the studio is not its
business — plus every global row of `workflow_templates` (V068, [#381](https://github.com/NobuData/ouroboros/issues/381)),
labelled `template/<slug>`, so a DSL change that would break a shipped template fails the build:

```bash
PGPASSWORD=ouroboros psql -h localhost -p 5432 -U ouroboros -d ouroboros_seed \
  -f ouroboros-db/tests/lib/seeded-definitions.sql > seeded-definitions.json
ouroboros-db/scripts/workflow-dsl-drift.mjs seeded-definitions.json
```

It wants a database migrated with `--config flyway.seed.toml`, and an empty result is red
rather than green, because a drift check over nothing proves nothing. It is the schema and
nothing more: the structural rules JSON Schema cannot state — one trigger, somewhere to end,
every stage reachable — are `tests/seed.sql`'s, and P.2's full validator runs over the
migration's documents in `ouroboros-rest`'s `dsl.seed.spec.ts`. `--schema PATH` validates
against another copy of the schema, which is how
[`tests/workflow-dsl-drift.test.sh`](tests/workflow-dsl-drift.test.sh) keeps *"red on drift"*
a standing assertion rather than a one-off: it tightens a copy and requires the committed
fixtures that pass the real one to fail against it.

### The org-policy schema check

`org_policy_versions.document` (V092, [#480](https://github.com/NobuData/ouroboros/issues/480))
has the same problem from the other side: the database holds its envelope, and the grammar
inside `conditions` is [`schemas/org-policy/v1.json`](../schemas/org-policy/v1.json), which a
migration cannot read. [`scripts/org-policy-schema.mjs`](scripts/org-policy-schema.mjs) joins
them in two modes:

```bash
ouroboros-db/scripts/org-policy-schema.mjs --fixtures       # valid/ pass, invalid/ are refused
PGPASSWORD=ouroboros psql -h localhost -p 5432 -U ouroboros -d ouroboros_seed \
  -f ouroboros-db/tests/lib/stored-policy-documents.sql > policies.json
ouroboros-db/scripts/org-policy-schema.mjs policies.json    # every stored version validates
```

The fixtures run in the module tooling step through
[`tests/org-policy-schema.test.sh`](tests/org-policy-schema.test.sh), which also holds the
mockup's `policy v7` to its exact chip terms, requires each named malformation (unknown rule
id, unknown predicate, non-integer cents, negative `first_n_loops`) to be refused, admits a
`custom:*` rule, asserts money is integer cents in the migration, schema and fixtures, and turns
the schema both tighter and looser to prove the check goes red either way. The stored-versions
mode runs against the seeded database; it is green over no rows, because policy versions are
published by people and the seeded `v6`/`v7` arrive with BQ.5
([#484](https://github.com/NobuData/ouroboros/issues/484)).

## Continuous integration

[`ci/db`](../.github/workflows/db.yml) is what runs all of the above on a pull request
that touches this directory, the compose file, `.env.example`, the workflow itself, or the
two things in `ouroboros-rest` that decide what BetterAuth expects — `src/auth/` and the
`package.json` that pins the library — or the workflow DSL's
[`schemas/workflow-dsl/v1.json`](../schemas/workflow-dsl/v1.json)
([#11](https://github.com/NobuData/ouroboros/issues/11) set the routing;
[#24](https://github.com/NobuData/ouroboros/issues/24) added the live pass;
[#710](https://github.com/NobuData/ouroboros/issues/710) added the two `ouroboros-rest`
paths, because a version bump touches no file in this directory and is exactly what the drift
check exists to catch; [#137](https://github.com/NobuData/ouroboros/issues/137) added the
schema, for the same reason one directory over, and
[#480](https://github.com/NobuData/ouroboros/issues/480) added `schemas/org-policy/**`). It runs in two halves, cheap first — a
misnamed migration is worth reporting before a database is waited on.

| Step | What it proves | Needs a database |
|---|---|---|
| `scripts/verify-dev-env.sh` | Migration naming, the pinned images and healthcheck gate, `flyway.toml`'s settings, credential hygiene, `.env.example` coverage | no |
| `scripts/run-tests.sh ouroboros-db/tests` | `run.sh` and the four commands, against stubbed runners | no |
| `scripts/migrate` | Every migration applies, in order, to a database that has never seen them | yes |
| `scripts/validate` | Checksums and the naming rule, read back from the history that pass wrote | yes |
| `tests/constraints.sql` | What the schema *enforces* — the half `validate` cannot see | yes |
| `tests/verify-constraint-probes.sh` | That those assertions are load-bearing — each goes red when the rule it watches is dropped, routing ([#193](https://github.com/NobuData/ouroboros/issues/193)), the registry ([#583](https://github.com/NobuData/ouroboros/issues/583)), intake ([#104](https://github.com/NobuData/ouroboros/issues/104)), the workflow studio ([#137](https://github.com/NobuData/ouroboros/issues/137)) and planning ([#276](https://github.com/NobuData/ouroboros/issues/276)) included | yes (copies of its own) |
| `tests/verify-alias-reference-guard.sh` | That the alias delete guard is a lock and not a count — the rule two concurrent writers make, which one session cannot assert | yes (one of its own) |
| `tests/verify-analysis-run-guard.sh` | That two triggers racing to analyse one repo leave one running analysis — and that without `analysis_runs_one_running` they leave two ([#506](https://github.com/NobuData/ouroboros/issues/506)) | yes (one of its own) |
| `tests/verify-investigation-seq.sh` | That concurrent investigation creates get gapless `RS-###` numbers, a rollback returns its number — and that a lock-free `max + 1` collides ([#608](https://github.com/NobuData/ouroboros/issues/608)) | yes (one of its own) |
| `tests/verify-copilot-sessions.sh` | That two conversations racing onto one draft leave one active, concurrent appends commit in seq order — and that without the index or the session row lock they do not ([#555](https://github.com/NobuData/ouroboros/issues/555)) | yes (one of its own) |
| `tests/verify-chat-connection-guard.sh` | That two Slack installs racing onto one org leave one active connection — and that without the index they do not; that `teams` rows are outside the rule ([#531](https://github.com/NobuData/ouroboros/issues/531)) | yes (one of its own) |
| `scripts/betterauth-schema.mjs --applied` | The applied schema still holds everything BetterAuth expects | yes |
| `scripts/betterauth-schema.mjs --check` | The library still expects what the committed snapshot describes | yes (an empty one) |
| `scripts/migrate --config flyway.seed.toml` ×2 | The seed applies, and applies twice without changing anything | yes (a second one) |
| `tests/seed.sql` | The demo tenant is there, exactly once, with the ids the documentation publishes | yes (that one) |
| `scripts/org-policy-schema.mjs` over `tests/lib/stored-policy-documents.sql` | Every stored org-policy version still validates against `schemas/org-policy/v1.json` ([#480](https://github.com/NobuData/ouroboros/issues/480)) | yes (that one) |
| `tests/planning-invariants.sql` | The planning invariants AL.3 and AL.4 rely on, against the *seeded* database — no stored dependency cycle among them ([#276](https://github.com/NobuData/ouroboros/issues/276)) | no |
| `tests/verify-planning-invariants.sh` | That those go red on a planted cycle, reversed or half-null month range, duplicate local key, bad push state, tint, status or endpoint, naming the invariant ([#276](https://github.com/NobuData/ouroboros/issues/276)) | yes (rolled back) |
| `tests/insights-invariants.sql` | The rollup invariants mockup 15 trusts, against the *seeded* history — grain, components, registry, vocabularies, meta shapes ([#436](https://github.com/NobuData/ouroboros/issues/436)) | no |
| `tests/verify-insights-invariants.sh` | That each of those goes red when its rule is removed and the refused row written, naming the invariant ([#436](https://github.com/NobuData/ouroboros/issues/436)) | yes (rolled back) |
| `tests/analyzer-invariants.sql` | The Build Analyzer invariants mockup 18 trusts, against the *seeded* runs — vocabularies, lifecycle, evidence, confidence, write-once predictions, verdicts, factors, no LLM cost, identity ([#509](https://github.com/NobuData/ouroboros/issues/509)) | no |
| `tests/verify-analyzer-invariants.sh` | That each of those goes red when its rule is removed and the refused row written, naming the invariant ([#509](https://github.com/NobuData/ouroboros/issues/509)) | yes (rolled back) |
| `tests/verify-analyzer-rediscovery.sh` | That BV.2's change-point analyzer, run over the seeded corpus, emits exactly the seeded change-point findings ([#509](https://github.com/NobuData/ouroboros/issues/509)) — after `uv sync --locked` in `ouroboros-engine` | no |
| `tests/decision-refs.sql` | BM.1's typed decision refs resolve against the *seeded* loop #1847, PR #514, canonical #482 and a file that loop changed, and from no other workspace ([#457](https://github.com/NobuData/ouroboros/issues/457)) | yes (rolled back) |
| `tests/registry-invariants.sql` | The registry rules again, against the *seeded* database — and `tests/seed.sql` a second time to say it survived them ([#583](https://github.com/NobuData/ouroboros/issues/583)) | yes (that one) |

The drift check is the one step that needs a Node toolchain, which is why the job installs
the workspace and builds `ouroboros-rest`: the configuration deciding the expected schema
is that module's, and reading it is the whole point — a plugin enabled there changes the
answer the same way an upgrade does, and neither has to be remembered.

The database is a `postgres:17-alpine` service container — **the same image
[`../docker-compose.yml`](../docker-compose.yml) pins**, so what a pull request proves is
what a developer gets; `scripts/verify-ci.sh` fails if the two ever drift apart. It is
created empty for every run and thrown away with the runner, which is what makes
"migrate from scratch" mean it.

Two details are the reason the job is worth its minute:

- **It runs the module's own commands**, not a `flyway` invocation written into the
  workflow. CI reads [`flyway.toml`](flyway.toml) through `-workingDirectory` exactly as
  `docker compose up` and a hand-run `scripts/migrate` do, so there is no configuration
  that only CI applies and none it can miss.
- **The seed gets a database of its own.** The first one has to go on proving what a
  production migration does — apply every `R__dev_seed*.sql` migration and insert
  nothing, because `${ouro_dev_seed}` is `false` in `flyway.toml` — so the overlay is
  layered onto a second database instead. Migrating it twice before asserting is the idempotency
  criterion, since every assertion in `seed.sql` says *exactly one*.
- **`OURO_*` enters the environment where the live pass begins**, not job-wide. Those
  variables are the last word in `run.sh`'s precedence, and the tooling suite two steps
  earlier is what tests that precedence — in job scope they point it at the workflow
  instead of at the `.env` files it writes. `scripts/verify-ci.sh` fails on an `OURO_*`
  key in job scope, so the mistake cannot come back quietly.

Everything the live pass runs is runnable by hand against any PostgreSQL, which is how a
failure is reproduced: start one, point the `OURO_*` variables at it, and run the same
commands in the same order.

A second job, `publish/db`, turns what that pass proved into [the image](#the-image). It
`needs: ci`, which is why it lives in this workflow rather than one of its own — the
image is the SQL the job above applied to a real database, validated and asserted
against, so a red run publishes nothing. The build itself runs on every event and needs
no credential, so a `Dockerfile` that stops building fails the pull request that broke
it; only the login and the push are held back to a push on `main`. Two things about the
artefact are checked before it is pushed, and neither needs a database: that it carries
every migration in the checkout — the allow-list in `.dockerignore` is what could
silently drop one — and that it still refuses to migrate a database nobody named.

## The image

Everything above assumes a checkout: `docker compose up` mounts this directory, and the
`scripts/` commands read it from disk. A deployment has neither. [`Dockerfile`](Dockerfile)
is this module in the form that needs no checkout — the migrations, `flyway.toml`, the
seed overlay and [`docker-entrypoint.sh`](docker-entrypoint.sh), on the same
`flyway/flyway:13-alpine` the compose stack and `run.sh` already use — and `publish/db`
pushes it as `ghcr.io/nobudata/ouroboros-db`, tagged `latest` and with the commit sha, short and
full. The image is public.

**It is a task, not a service.** It applies what is pending and exits, and its exit
status is the answer — which is what makes it a Kubernetes `Job`, a compose service with
`restart: "no"`, or a step in a deploy script:

```bash
docker run --rm \
  -e OURO_DB_HOST=db.internal \
  -e OURO_DB_USER=ouroboros \
  -e OURO_DB_PASSWORD="$PGPASSWORD" \
  ghcr.io/nobudata/ouroboros-db:latest            # migrate

docker run --rm … ghcr.io/nobudata/ouroboros-db:latest info       # or validate, repair, …
```

The parameters are the six this module already documents under
[Configuration](#configuration) — `OURO_DB_HOST`, `OURO_DB_PORT`, `OURO_DB_NAME`,
`OURO_DB_USER`, `OURO_DB_PASSWORD`, `OURO_DB_SCHEMA` — because a seventh that only the
image understood would be a parameter no other way of migrating had. Four details are
worth knowing before it goes near a production database:

- **`OURO_DB_HOST` has no default.** `localhost` inside a container is the container, so
  a default would turn a forgotten variable into a run that migrates nothing and reports
  success. Missing, it exits `2` naming the variable.
- **The password never reaches the command line.** The entrypoint sets Flyway's own
  `FLYWAY_*` environment variables rather than `-user=`/`-password=` arguments, which
  keeps the credential out of the container's process list and out of anything that logs
  a command. Anything you *do* pass on the command line goes to Flyway untouched and
  beats the environment, so `-url=… -user=… -password=… migrate` works with no
  `OURO_*` variable at all.
- **`clean` cannot be reached from it.** `flyway.toml` disables it and
  [`flyway.dev.toml`](flyway.dev.toml), the one file that re-enables it, is deliberately
  not in the image — so the command that drops every object in the schema is not
  available to a caller who asks for it by name.
- **The dev seed is inert unless it is named**, exactly as everywhere else. The overlay
  is in the image; Flyway loads no overlay it is not handed, and `-configFiles` *replaces*
  the auto-loaded file, so both have to be named to get a seeded database — which is how
  a test fixture asks for one:

  ```bash
  docker run --rm … ghcr.io/nobudata/ouroboros-db:latest \
    -configFiles=/flyway/project/flyway.toml,/flyway/project/flyway.seed.toml migrate
  ```

Build it yourself with the module as the context — nothing here installs through the
workspace lockfile, so unlike `ouroboros-ui` it needs nothing from the repository root:

```bash
docker build -t ouroboros-db ouroboros-db      # from the repo root
```

[`.dockerignore`](.dockerignore) is an allow-list: `*`, then the four paths the build
copies. That is what keeps this module's real `.env` — and `run.sh`, `tests/` and the
`clean` overlay — out of a published layer no matter what else lands in this directory.

## Configuration

Two questions, and three files: one project configuration, and two overlays that are
inert until something names them.

**[`flyway.toml`](flyway.toml) — how migrations are applied.** Where they are, that the
schema is created if absent, that a misnamed file fails the run, that `clean` is off,
and that the dev seed inserts nothing. Every path reads it: the compose stack, `run.sh`,
and the `scripts/` commands are all pointed at this directory with `-workingDirectory`,
so there is one place to change a rule and no way for `up` and a hand-run migration to
disagree.

The overlays each hold one setting, and hold it separately so that the safe
configuration is the one every command already reads. Flyway never loads either by
itself; it takes an explicit `-configFiles`, which `run.sh --config FILE` is the way to
pass:

| Overlay | Sets | Loaded by |
|---|---|---|
| [`flyway.dev.toml`](flyway.dev.toml) | `cleanDisabled = false` | `scripts/clean-dev`, and nothing else |
| [`flyway.seed.toml`](flyway.seed.toml) | `ouro_dev_seed = "true"` | the compose stack, and `scripts/migrate --config flyway.seed.toml` |

They stay two files rather than one because they are wanted in different places: the
compose stack needs the seed and must not be given a `clean` that drops the schema.
None of the three carries a url, a user or a password — those describe a machine, not a
project.

**`.env` — which database.** Development default port: **5432**.
[`.env.example`](.env.example) here is *which database the commands migrate*; the
repo-root [`../.env.example`](../.env.example) is *every `OURO_*` variable the whole
system reads*. Both carry development defaults, so the stack and the commands work with
no `.env` at all.

| Variable | Purpose |
|---|---|
| `OURO_DATABASE_URL` | Connection string used by `ouroboros-rest` |
| `OURO_DB_HOST` | Host the commands connect to, default `localhost` |
| `OURO_DB_PORT` | Port they connect to, and the one the container publishes, default `5432` |
| `OURO_DB_USER` / `OURO_DB_PASSWORD` | Credentials for the database |
| `OURO_DB_NAME` | Database name, default `ouroboros` |
| `OURO_DB_SCHEMA` | Schema Flyway owns and migrates, default `ouroboros` |

`OURO_DB_USER`, `OURO_DB_PASSWORD` and `OURO_DB_NAME` are read by PostgreSQL's own
first-boot initialisation. Changing one after the volume exists has no effect until the
volume is dropped — `docker compose down -v`, then `up`.

A local `flyway.user.toml` is Flyway's own per-developer override file and is
git-ignored; the committed project is `flyway.toml` and its overlay.

## Migration rules

These are non-negotiable. [`ci/db`](#continuous-integration) checks them on every pull
request touching this directory — first by reading the files, then by applying them to a
real PostgreSQL — and Flyway's own `validateMigrationNaming` and `validate` enforce them
again whenever the migrations are applied.

1. **Versioned migrations are immutable.** Once `V###__*.sql` has been applied
   anywhere, it is never edited — fix forward with a new version.
2. **Plain SQL only**, one concern per migration.
3. **Repeatable migrations (`R__*.sql`) are for seeds and views only** — never for
   schema that other migrations depend on.
4. **Naming:** `V###__snake_case_description.sql` / `R__snake_case_description.sql`.
   `validateMigrationNaming` fails the build on anything else.
5. **Dev seed data never runs in production** — every statement in every `R__dev_seed*.sql`
   ends `and ${ouro_dev_seed}`, which is `false` in `flyway.toml` and `true` only in
   `flyway.seed.toml`. A seed statement without that guard is the one thing
   `tests/seed.test.sh` counts.
6. **A seed that depends on another seed is named to sort after it.** Flyway orders
   repeatable migrations by description, so `R__dev_seed_dashboard.sql` runs after
   `R__dev_seed.sql` and finds the workspaces its rows hang off. `tests/seed.test.sh`
   asserts the ordering, because getting it wrong seeds nothing and says nothing.

## Layout

```
ouroboros-db/
├── flyway.toml                       # the project: locations, schema, naming, clean off, seed off
├── flyway.dev.toml                   # the overlay that re-enables clean — clean-dev only
├── flyway.seed.toml                  # the overlay that enables the dev seed — the stack, or --config
├── run.sh                            # apply migrations to a live database
├── Dockerfile                        # the published migration image — a task, not a service
├── docker-entrypoint.sh              # its front door: the OURO_ variables in, a connection out
├── .dockerignore                     # the allow-list that governs that image's build context
├── .env.example                      # which database the commands migrate
├── package.json                      # workspace adapter — `yarn dev` reaches scripts/dev
├── catalog/
│   ├── litellm-model-prices.json     # the vendored price extract, at a pinned commit — #580
│   └── LICENSE.litellm               # the MIT licence it came under
├── scripts/
│   ├── dev                           # up, healthy, migrated — the `dev` verb
│   ├── migrate                       # apply what is pending
│   ├── info                          # applied and pending versions
│   ├── validate                      # checksums and naming rules
│   ├── clean-dev                     # drop everything — gated three ways
│   ├── betterauth-schema.mjs         # what BetterAuth expects, rendered and checked — #710
│   ├── price-catalog.mjs             # the extract → R__model_price_catalog.sql transform — #580
│   └── org-policy-schema.mjs         # the org-policy schema vs its fixtures and the stored versions — #480
├── migrations/
│   ├── V000__bootstrap.sql           # the schema itself
│   ├── V001__tenants.sql             # tenants, tenant_domains — #20
│   ├── V002__users_membership.sql    # users, user_identities, tenant_members — #21
│   ├── V003__github_enablement.sql   # github_orgs, github_repos — #22
│   ├── V004__betterauth_core.sql     # "user", session, account, verification — #706
│   ├── V005__betterauth_organization.sql # organization, member, invitation — #707
│   ├── V006__tenancy_extensions.sql  # the cut-over: rows move, extensions re-point, V001/V002 drop — #708
│   ├── V007__user_preferences.sql    # user_preferences — the font scale — #649
│   ├── V008__dashboard_runs.sql      # runs — the loop lifecycle read-model — #64
│   ├── V009__dashboard_queue.sql     # queue_items — the ordered issue queue — #65
│   ├── V010__dashboard_usage.sql     # token_usage + token_usage_daily — the spend ledger — #66
│   ├── V011__workspace_settings.sql  # workspace_settings + …_effective — the auto-merge switch — #67
│   ├── V012__model_prices.sql        # model_prices + the lookup and import functions — #580
│   ├── V013__tenant_keys.sql         # tenant_keys — the sealed per-workspace DEKs — #222
│   ├── V014__github_issue_cache.sql  # github_issues + the per-repo sync cursor — #99
│   ├── V015__provider_connections_model_aliases.sql
│   │                                 # provider_connections + model_aliases — the routing foundation — #189
│   ├── V016__task_kinds_routes_hops.sql
│   │                                 # task_kinds + routes + ordered route_hops — the routing matrix — #190
│   ├── V017__provider_extensions_model_catalog.sql
│   │                                 # the provider cards' columns + provider_models — #221
│   ├── V018__escalation_rules.sql    # escalation_rules — structured predicates, derived display — #191
│   ├── V019__alias_lifecycle_binding_params.sql
│   │                                 # the alias switch, the unbound binding, structured params — #579
│   ├── V020__routing_usage_attribution.sql
│   │                                 # token_usage.task_kind + .latency_ms — what $/run and p50 compute from — #192
│   ├── V021__route_revisions.sql     # route_revisions — who changed the routing table, and what moved — #195
│   ├── V022__audit_events.sql        # audit_events — #26's table, landed early; append-only — #225
│   ├── V023__alias_reference_index.sql  # alias_references — what references an alias, and the delete/rename guard — #581
│   ├── V024__resolution_snapshots.sql   # resolution_snapshots — what a run's resolution decided, kept; append-only — #582
│   ├── V025__alias_revisions.sql        # alias_revisions — who changed an alias, when, and what moved — #584
│   ├── V026__issue_estimates.sql        # issue_estimates — the AI Work Breakdown, versioned latest-wins; append-only — #100
│   ├── V027__github_credentials.sql     # github_credentials — the per-workspace GitHub token, sealed by the vault — #101
│   ├── V028__github_issue_bot_authors.sql # github_issues.author_login accepts a GitHub App's [bot] login — #102
│   ├── V029__workflows_versions.sql     # workflows + workflow_versions — the studio's entities, immutable after publish — #132
│   ├── V030__canonical_tickets.sql      # ticket_sources + tickets — the source-agnostic intake model, additive — #138
│   ├── V031__ticket_source_status_reason.sql  # ticket_sources.status_reason — the sentence behind the status dot — #139
│   ├── V032__queue_items_workflow_pin.sql  # queue_items.workflow_version + workflow_pin_reason — the pin R.1 stores — #143
│   ├── V033__workflow_draft_editor.sql     # workflow_versions.edited_in — which editor last wrote the draft — #167
│   ├── V034__draft_batches_ticket_drafts.sql  # draft_batches + ticket_drafts, and issue_estimates.draft_id — #272
│   ├── V035__ticket_dependencies.sql       # ticket_dependencies — blocks over drafts and tickets, polymorphic ends — #273
│   ├── V036__planning_epics_mirrors.sql    # planning_epics + epic_tickets + epic_mirrors, and draft_batches.epic_id — #274
│   ├── V037__ticket_draft_provenance.sql   # ticket_drafts.provenance — planned | edited — #280
│   ├── V038__ticket_estimates.sql          # issue_estimates.ticket_id — the canonical ticket as a third subject — #281
│   ├── V039__reestimation_runs.sql         # reestimation_runs + reestimation_run_counts — the nightly job's record — #281
│   ├── V040__farm_schema.sql               # pools, runners, tokens, jobs, log chunks + the per-job log cap trigger — #249
│   ├── V041__farm_certificate_authority.sql # farm_authorities + runner_certificates, runners.bearer_sealed, the fallback setting — #250
│   ├── V042__farm_gateway.sql              # runner_terminal_frames — the exactly-once ledger — and runners.hostname — #251
│   ├── V043__farm_dispatch.sql             # runner_pools.default_command — what a submission falls back to — #252
│   ├── V044__farm_log_ingest.sql           # where a build log's holes are, and the retention tombstone — #253
│   ├── V045__run_stage_history.sql         # run_stages per stage × attempt, the generated note, runs.loop_seq — #298
│   ├── V046__run_event_store.sql           # run_events — the typed, capped, append-only transcript and its JSONL shape — #299
│   ├── V047__run_changes_and_links.sql     # run_files (cumulative, upserted), run_commits, runs.merge_strategy and the farm reservation — #300
│   ├── V048__run_guardrails_and_controls.sql # guardrail_evaluations with evidence that never carries the value, and the durable run_controls queue — #301
│   ├── V049__run_ingest_receipts.sql   # the ingestion contract's memory between requests: one receipt per answered submission, and the two counters it advances — #303
│   ├── V050__run_controls_delivery.sql # runs.status gains canceled (an aborted run), and run_controls gains the steer's remember flag — #306
│   ├── V051__test_results.sql          # test_runs → test_suites → test_cases per build attempt, durable case_key, retry truth, recount and DASH reconciliation — #324
│   ├── V052__pull_requests.sql         # pull_requests (host-mirrored, state graph) and pr_revisions (one per push, attempt link by sha) — #352
│   ├── V053__hil_measurements.sql      # hil_measurements (value vs limit, verdict held to it, composed comparative) and test_suites.results_format — #325
│   ├── V054__case_history_flake_scores.sql # test_case_history (occurrences by case_key), versioned flake score formulas, flake_scores (healthy/watching/quarantined) and scorer runs — #326
│   ├── V055__classifications_pr_intents_artifacts.sql # failure_classifications (actor honesty, receipts, supersession), run_pr_intents and pr_waivers (intents, not gates), test_artifacts (retention, tombstones) — #327
│   ├── V056__pr_gates.sql            # pr_gate_definitions (declarative, custom:*, provenance) and pr_gate_results (per-revision snapshots, six verdicts, typed evidence refs), latest view and x-of-y aggregate — #353
│   ├── V057__pr_criteria_thread.sql  # pr_criteria (plan/manual provenance, verified needs evidence, waived via AS.4), pr_criteria_evidence (typed refs resolved at write, hunks against the files snapshot) and pr_thread_entries (author provenance, simulated model rows, one-way blocking → resolved), open-count summary — #354
│   ├── V058__pr_merge_plans.sql      # pr_merge_plans (strategy, templated Closes #N message, toggles + epic, armed-against-revision intent, disarm reason, merged_result with no [bot] identity while token-based) and its audit trail — #355
│   ├── V059__test_coverage_summary.sql # test_artifacts.lines_covered/lines_total on coverage reports, and test_run_coverage (percent + delta vs the previous attempt) — #328
│   ├── V060__job_artifact_uploads.sql # build_job_artifact_uploads (the single-use upload token's ledger, then the receipt: attempt, manifest, warnings) and the artifact globs on runner_pools and build_jobs — #330
│   ├── V061__classification_routing.sql # the Mark & Route actions' columns: failure_classifications.subtype (unclear_requirements), run_controls.retry_stage (the correction round), the runner health note and build_jobs.test_selection — #332
│   ├── V062__pr_waiver_annotations.sql # pr_waivers' annotation half: annotation_comment_id, annotation_url, annotated_at; annotation_state pending_pr_plane|annotated|failed; only the annotation may change — #359
│   ├── V063__case_history_rewrite.sql # the app role may update test_case_history's status, retries and pass_on_retry, so a re-parse rewrites an occurrence with its case — #331
│   ├── V064__merge_executor.sql # planning_epic_notes (the back-annotation, one pr_merged note per epic and PR); the merged audit row names updated_by — #360
│   ├── V065__pr_approvals_loop_returns.sql # pr_approvals (Request human review's slot, answered once), pr_loop_returns (Return to loop's expectation); approval evidence resolves — #361
│   ├── V066__pull_request_sync_stamp.sql # pull_requests.synced_at (when the host was last asked, moved by a sync that found nothing new); updated_at no longer moves for the stamp alone — #370
│   ├── V067__onboarding_wizard_detections.sql # onboarding_state (no step columns, O1), repo_detection_scans + repo_detections (evidence, detected|measured, O2), repo_detections_latest, protected_path_policies; repo_ref domain — #380
│   ├── V068__workflow_templates.sql         # workflow_templates (four shipped tiles, versioned, immutable, org rows shadow global), unlock-rule evaluator, workflows.template_slug/template_version — #381
│   ├── V069__skills_versions.sql            # skills (scope + referent, enabled/required/draft, origin), skill_versions (immutable, dense, typed frontmatter); no usage columns — #405
│   ├── V070__onboarding_bypass.sql          # onboarding_state.bypassed_at (the import-skip, distinct from dismissed) — #385
│   ├── V071__facts_injections.sql           # facts (K3 lifecycle by trigger, typed provenance, expiry snapshot, re-learn lineage), fact_anchors, fact_transitions (audit), context_injections (append-only usage record) — #406
│   ├── V072__playbooks.sql                  # playbooks (pinned workflow version, typed skill overrides / context preset / issue filter, source run provenance), runs.playbook_id + queue_items.playbook_id; no count column — #407
│   ├── V073__env_recipes.sql                # env_recipes (ordered {command, comment?} setup commands per repo, immutable dense versions, detected|edited), env_recipes_current; no snapshot fields — #408
│   ├── V074__fact_proposers.sql             # fact provenance widened (classification, waiver, steer, run_stage, gate, person — resolved in-workspace); fact_suppressions (append-only dedupe record) — #412
│   ├── V075__org_policies.sql               # org_policies (dry_run, lazy rows) + org_policies_effective (no row ⇒ off; onboarding writes true when unset) — #382
│   ├── V076__metric_rollups.sql             # metric_definitions (versioned registry, proxy flags) + metric_daily (daily grain, rate components enforced) + metric_rollup_state — #432
│   ├── V077__estimate_outcomes.sql          # estimate_outcomes (merged loop ↔ estimate in force at queue time, generated within_band/deviation_ms), lead_time_ms(), record_estimate_outcome(), calibration registry rows — #435
│   ├── V078__metric_rollup_extractors.sql   # metric_daily.dimension in the grain key, registry aggregation (sum|ratio|median) + dimension_kind, metric_daily_shape_guard (median samples), the rollup families' registry rows — #433
│   ├── V079__intervention_events.sql        # intervention_events / _cause_rules / _overrides, idempotent source-plane hooks, recategorize_intervention(), intervention_cause_daily, human_interventions v2 by cause — #434
│   ├── V080__analysis_runs.sql              # analysis_runs (corpus manifest + sampling record, analyzer-set provenance, no cost without llm, one running per repo) + analysis_schedules (weekly, every-N + counter, budgets) — #506
│   ├── V081__analysis_findings_suggestions.sql # analysis_findings (typed data, resolvable evidence, bounded confidence + basis) + analysis_suggestions (stable identity, A4 lifecycle, impact basis / needs_spike) + their many-to-many citations, record_analysis_suggestion() — #507
│   ├── V082__scoreboard_registry.sql        # the model scoreboard's registry rows (scoreboard_merged, scoreboard_cost_per_success, scoreboard_trend; untouched stays merged_untouched_rate) — #439
│   ├── V083__token_metrics_by_task_kind.sql # the task_kind dimension kind + tokens_by_task_kind and local_tokens (cost family, sums) — #438
│   ├── V084__insights_digest.sql            # the weekly Insights email: opt-in subscriptions, a weekly slot per workspace, runs claimed by slot with their content stored once, and the send audit — #440
│   ├── V085__suggestion_measurements_calibration.sql # suggestion_measurements (prediction frozen at apply, per-row window + verdict bands, verdict as arithmetic, confounds) + analyzer_calibration and its history (the documented factor formula, traced to measurements), recalibrate_analyzer(), analyzer_measurement_policies (window + verdict bands per workspace) — #508
│   ├── V086__analysis_orchestration.sql     # build_jobs.log_lines (counted where chunks land), analysis_runs.phase + progress (forward-only, frozen when terminal), the build_duration family (median per job_label) — #510
│   ├── V087__analysis_suggestion_confidence_basis.sql # analysis_suggestions.confidence_basis {formula, inputs, value = confidence}, frozen when resolved; record_analysis_suggestion takes it — #513
│   ├── V088__analyzer_actions.sql           # drafts may carry a proposed change_note, the queue_wait family (median per pool), farm_job_hooks, analysis_suggestion_applications (payload, preview, target, reversal) — #514
│   ├── V089__calibration_bounded.sql        # analyzer_calibration_contribution(): each measurement's ratio held to [0, 2] before the factor's ratio of sums — #515
│   ├── V090__workspace_lifecycle.sql        # workspace_lifecycle (active | paused | pending_delete, purge_after), audit_event_outbox, workspace_tombstones — #489
│   ├── V091__members_service_accounts.sql   # member_capabilities (can_approve_loops), service_accounts (scopes allow-list), service_tokens (hash-only), audit_events.actor_service — #485
│   ├── V092__org_policy_versions.sql        # org_policies.current_version (the handle; dry_run nullable) + org_policy_versions (immutable, dense) + org_policy_publish — #480
│   ├── V093__decision_kinds_items.sql       # decision_kinds (versioned, immutable declarations) + decision_items (facts, typed refs, idempotency key) + decision_item_emit — #457
│   ├── V094__retention_webhooks_notification_routes.sql # retention_policies (floors), webhook_endpoints (sealed key, SIEM) + webhook_deliveries, notification_routes (+ _effective lock) — #484
│   ├── V095__decision_resolutions_snooze_metrics.sql # run_blocks, decision_resolutions (human|policy, channel, answer_latency + loop_wait), snooze columns + decision_snooze_events, decision_metrics_weekly (+ _by_kind) — #458
│   ├── V096__guardrail_exceptions_action_tokens.sql # guardrail_exceptions (one run, narrow glob, TTL, single use), action_tokens (HMAC only, one live, revoked on resolution), two TTL settings — #459
│   ├── V097__decision_kinds_mvp_source_resolved.sql # the six remaining MVP kind declarations, policy(source_resolved) closures (decision_item_source_resolve), metrics count answers only — #461
│   ├── V098__webhook_delivery_pipeline.sql  # audit_event_outbox → webhook_outbox (all four families, dispatched_at), endpoint registry_version + exact-type subscriptions, delivery_key / next_attempt_at / error — #487
│   ├── V099__decision_action_attempts.sql  # decision_action_attempts (one per item+key, one running per item, history), source-resolve waits for a running answer — #462
│   ├── V100__decision_channels.sql   # action_token_keys (vault-sealed HMAC keys), decision_channel_mirrors (one PR comment per item), notification_preferences, decision_mail_sends — #463
│   ├── V101__retention_ceiling_transcript_sweep.sql   # retention tier ceilings, run_events_sweep() + runs.events_swept_at, the artifact sweep's created_at index — #482
│   ├── V102__audit_plane.sql   # audit_events.actor_kind + plane, the audit query indexes, audit_events_purge() — #486
│   ├── V103__notification_route_sends.sql   # notification_route_sends — the org notification routes' per-address send log — #488
│   ├── V104__workspace_purge_resumable.sql  # workspace_tombstones as the purge's progress record (started_at, nullable purged_at) — #490
│   ├── V105__onboarding_protected_paths_edited.sql  # onboarding_state.protected_paths_edited_at — a saved protected-path list stops scan suggestions — #391
│   ├── V106__investigations.sql      # research_tools, investigation_kinds (versioned playbooks), investigations (RS-###) — #608
│   ├── V107__copilot_sessions_messages.sql # copilot_sessions (one active per draft), copilot_messages (seq, choices, tool_trace, cost) — #555
│   ├── V108__citation_ledger.sql     # source_records (dense [cite_no], validated locators), briefs, brief_claims, citation links — #609
│   ├── V109__investigation_estimate_outcomes.sql # estimate_calibration_version, investigation_estimate_outcomes + record_investigation_estimate_outcome() — #622
│   ├── V110__draft_operations.sql    # draft_operations, workflows.draft_rev/provenance_summary, apply_draft_batch(), node provenance + replay probe — #556
│   ├── V111__dry_run_records.sql     # dry_runs, dry_run_stages (verdict/how), dry_run_artifacts (bounded), W4 isolation probe, dry_runs_sweep() — #557
│   ├── V112__capability_matrices_competitor_watches.sql # competitors, watches, snapshot chain + diffs, competitor_diff → snapshot, matrices/rows/cells (cited, complete), tracker sub-line view — #610
│   ├── V113__roadmap_docs_suggestions.sql # roadmap_docs, immutable roadmap_doc_versions (structure, markdown projection, repo projection state machine), doc_suggestions (user|ai, applied@vN|dismissed) — #612
│   ├── V114__dry_run_suggestions.sql  # dry_run_suggestions (rule|llm, evidence, proposed_ops, confidence + basis, open→applied|ignored), review_replay_pairs, draft_operations.suggestion_id FK — #558
│   ├── V115__regression_baselines_watch_items.sql # regression_baselines (release window stats per metric), regression_watch_items (signed drift + unit, err|warn|ok, detected→…→fixed_merged|dismissed with bisect/investigation/fix/PR refs), regression_watch_settings (thresholds over per-class defaults) — #611
│   ├── V116__source_skips.sql        # source_skips (robots_denied|unsupported_type, note ≤ 500, one per investigation/tool/locator/reason, immutable) — #615
│   ├── V117__competitor_watch_checks.sql # competitor_watches schedule (next/last check, outcome, note), competitor_snapshot_contents (scoped text under the snapshot's hash) — #616
│   ├── V118__code_bisects.sql        # code_bisects (candidate line + lo..hi checkpoint, ≤ ⌊log₂ n⌋+1 steps), code_bisect_steps (one farm job each), bisect:// code locators — #617
│   ├── V119__history_index.sql       # document_imports + document_import_items (imported sets), history_index_document() + GIN indexes, history_index_entries view (tickets ∪ PRs ∪ imports, tracker-agnostic) — #618
│   ├── V120__investigation_loop.sql  # investigation_loops (attempt, checkpoint ≤ 2 MiB, cancel request, failure reason), investigation_usage + investigation_spend_cents(), investigation_deliverable_inputs, brief_claims.demoted — #620
│   ├── V121__infra_replay_estimates.sql # build_config_class / build_similarity_class, build_replay_sample + test_replay_sample (median, MAD, count; warm/cold cache context), replay_estimate_policy (30 d, floor 20), replay_estimate_note; a replayed stage row may carry window_days or insufficient_history — #561
│   ├── V122__telemetry_locators.sql  # source_locator_valid(): a telemetry locator may name baseline:<tag>, compare <a>-vs-<b> and carry a ?query — #619
│   ├── V123__research_start_role.sql # workspace_settings.research_start_role (member | admin) + the effective view — #625
│   ├── V124__regression_watch_config.sql # regression_watch_settings.metrics/auto_bisect/auto_file/fix_source_id, watch_items.bisect_id, the two inbox kinds — #623
│   ├── V125__research_planning_handoff.sql # ticket_drafts.research_provenance/milestone_name/milestone_due/labels, roadmap_docs.target_source_id/batch_id, roadmap_pipeline_settings (direct_commit) — #624
│   ├── V126__dry_run_orchestration.sql # workspace_settings.dry_run_cap_cents (default 1000) + the effective view; dry_runs.status gains cancelled (running → cancelled, no failure_reason) — #562
│   ├── V127__research_tool_settings.sql # research_tool_settings (workspace × tool → config + sealed credential; a row is "enabled") and its credential-free view — #629
│   ├── V128__suggestion_rules.sql    # dry_run_stages.skip_kind/skip_input; dry_run_suggestions: empty proposed_ops (advisory) and null confidence exactly on llm — #563
│   ├── V129__discard_workflow_draft.sql # discard_workflow_draft(): drops a draft with its current-base draft_operations, resets draft_rev/provenance_summary, closes the active copilot session as discarded — #565
│   ├── V130__chat_connections_channels.sql # chat_connections (sealed bot token, active|revoked|error, one active Slack per workspace) + chat_connections_public, chat_channels; notification_routes.chat_channel_id/dm_on_call — #531
│   ├── V131__chat_messages_commands.sql # chat_messages (kind, card_kind, typed refs, facts, state; platform_ts edit key; hourly dedupe key; one open decision card per channel+item), chat_commands (surface, outcome matrix, audit_event_id), chat_records_sweep() — #532
│   ├── V132__chat_identity_links_on_call.sql # chat_identity_links (platform user ↔ member, verified_via, hashed single-use pending token, revoke-not-erase), on_call_assignments (one active per workspace+scope, designee must be linked, stood down on revocation), chat_commands.invoker_link_id FK — #533
│   ├── V133__decision_item_short_seq.sql # decision_items.short_seq — the per-workspace number behind q-231: database-assigned (advisory lock + max + 1), immutable, unique per workspace, back-filled in creation order — #537
│   ├── V134__chat_outbox_slack_route_lock.sql # chat_outbox (the intent behind each chat message: target, post|update, dedupe key, pending|sent|absorbed|skipped|dead_lettered, attempts and next attempt), notification_routes_effective locks a Slack route only while no Slack connection is active — #536
│   ├── V135__decision_escalation_timers.sql # decision_escalation_timers (one per item: due at filing + window, ends fired or cancelled resolved|snoozed|withdrawn, cancelled by the item leaving open), decision_escalation_overrides (a workspace's own window for a kind), decision_items.escalated_at stamped once by decision_escalation_fire along with the item's open cards — #538
│   ├── V136__chat_commands_console.sql # chat_commands for the console: connection_id nullable (slack ⇒ connection + platform user, console ⇒ no connection, channel, platform user or link), organization_id keyed to the workspace, invoker_user_id (the person it acted as, back-filled from the link, set null with the person), settled_reply (what an async command finally said) — #539
│   ├── V137__chat_commands_reply_channel.sql # chat_commands for the channel mirror: reply (what a command said at once, settled_reply's shape, both surfaces), a console row may name a channel (surface shape relaxed), channel keyed to the row's own workspace (chat_commands_channel_organization_fk), console commands released before their channel is deleted — #542
│   ├── R__dev_seed.sql               # the demo workspaces, dev only — #23, reshaped by #708
│   ├── R__dev_seed_audit.sql         # the credential trail the Audit log sheet draws, dev only — #225
│   ├── R__dev_seed_dashboard.sql     # mockup 02 as rows, dev only — #68 (sorts after the above)
│   ├── R__dev_seed_farm.sql          # mockup 08's fleet, builds and live log, dev only — #249 (sorts after the above)
│   ├── R__dev_seed_intake.sql        # mockup 03's backlog and its estimates, dev only — #103 (sorts after the above)
│   ├── R__dev_seed_live_slice.sql    # the live slice's workspace acme-live-slice — the published live-slice workflow, routing to the recorded provider fixture, helios-greeter and its issue, the tile, dry-run on, dev only — #1314 (sorts after intake)
│   ├── R__dev_seed_onboarding.sql    # mockup 13 mid-wizard, in its own workspace acme-onboarding, dev only — #383 (sorts after intake)
│   ├── R__dev_seed_providers.sql     # mockup 07's connections and meters, dev only — #221
│   ├── R__dev_seed_research.sql      # mockup 22 — RS-127, its 44-source ledger (five featured verbatim), brief v1 and its estimate vs actuals, dev only — #609, #622, #613
│   ├── R__dev_seed_routing.sql       # mockup 06 as rows, mockup 21's registry over them, and the research routes, dev only — #192, #582, #622 (sorts after the above)
│   ├── R__dev_seed_run_console.sql   # mockup 10 — run #482 mid-flight, transcript and cards, dev only — #302 (sorts after dashboard and farm)
│   ├── R__dev_seed_sources.sql       # the two trackers acme-robotics ingests from, dev only — #138 (sorts after the above)
│   ├── R__dev_seed_test_results.sql  # mockup 11 — #482's three builds, suites, HIL, flaky case, artifacts, dev only — #328 (sorts after dashboard)
│   ├── R__dev_seed_ticket_planning.sql # mockup 09 — backlog, roadmap lanes, OTA batch, dev only — #275 (sorts after sources)
│   ├── R__dev_seed_verification.sql  # mockup 12 — PR #514's two revisions, gates, criteria, thread, plan, spend, dev only — #356 (sorts after test_results and ticket_planning)
│   ├── R__dev_seed_workflows.sql     # mockup 04's studio — five workflows, standard-fix at v14, dev only — #136 (sorts after the above)
│   ├── R__dev_seed_workspace_interventions.sql # mockup 15 — twenty intervention events, 8/5/4/2/1, from source records, dev only — #434 (sorts after test_results)
│   ├── R__dev_seed_workspace_knowledge.sql # mockup 14 — skills, facts, playbooks, env recipe, injection records, dev only — #409
│   ├── R__dev_seed_workspace_metrics.sql # mockup 15 — ninety days of metric_daily from components, nine graded merges, dev only — #436
│   ├── R__dev_seed_workspace_metrics_analyzer.sql # mockup 18 — the corpus, two analysis runs, findings, suggestions, measurements, dev only — #509
│   ├── R__dev_seed_workspace_research.sql # mockup 22 — RS-101…RS-126 (RS-118/121/124 featured, 312-source ledger), the matrix, four rivals, the regression watch, RS-124's ROADMAP.md, the Support source + churn import (#618), dev only — #613
│   ├── R__dev_seed_workspace_settings.sql # mockup 17 — policy v1–v7, members, today's audit lines, retention, webhooks, routes, dev only — #484
│   ├── R__dev_seed_workspace_copilot.sql # mockup 20 — the security-patch conversation, draft v0.3 with W7 warnings, the open dry run on #489, dev only — #558
│   ├── R__dev_seed_workspace_replay.sql # mockup 20 — the dry run's build row computed from farm history, its completion, the two suggestions, dev only — #561
│   ├── R__dev_seed_workspace_triage_inbox.sql # mockup 16 — three open cards, the week's eleven answers, PR #504, dev only — #460
│   ├── R__dev_seed_workspace_triage_slack.sql # mockup 19 — the Slack workspace, three channels and the stream at the mockup's clock times, the five route rows, three identities and the on-call designee, dev only — #532, #533, #534 (sorts last)
│   └── R__model_price_catalog.sql    # the bundled price snapshot, every environment — #580 (generated)
└── tests/
    ├── lib/
    │   ├── fixture.sh                # the synthetic module and stub runners the shell suites share
    │   ├── assert.sql                # the assertion helpers the live-database suites share
    │   ├── sessions.sh               # the two-session harness the concurrency scripts share — #581, #506
    │   ├── planning-invariants.sql   # the planning invariants, named — included twice — #276
    │   ├── insights-invariants.sql   # the rollup invariants mockup 15 trusts, named — #436
    │   ├── analyzer-invariants.sql   # the Build Analyzer invariants mockup 18 trusts, named — #509
    │   ├── settings-invariants.sql   # the Settings invariants mockup 17 trusts, named — #484
    │   ├── inbox-invariants.sql      # the Needs-You inbox invariants mockup 16 trusts, named — #460
    │   ├── copilot-invariants.sql    # the copilot seed's invariants mockup 20 trusts, named — #558
    │   ├── chat-invariants.sql       # the chat seed's invariants mockup 19 trusts, named — #534
    │   ├── analyzer-corpus.sql       # the seeded corpus as the engine's Corpus JSON — #509
    │   ├── rediscover.py             # runs the change-point analyzer over it and compares — #509
    │   ├── dependency-cycles.sql     # the recursive-CTE walk that finds a stored cycle — #276
    │   ├── run-events-jsonl.sql      # the JSONL export's bytes, for mockup 10's transcript — #299
    │   └── stored-policy-documents.sql # every stored org-policy version, as the schema check's JSON — #480
    ├── rehearsal/
    │   ├── pre.sql                   # a populated V005 database, rebuilt for every run — #708
    │   └── post.sql                  # what V006 must have done to those rows — #708
    ├── run.test.sh                   # the runner
    ├── scripts.test.sh               # the four commands and the project configuration
    ├── seed.test.sh                  # every seed's guard, order, idempotency and determinism — #23, #68
    ├── betterauth-schema.test.sh     # the drift check's contract, without a database — #710
    ├── price-catalog.test.sh         # the price transform, its provenance and --check — #580
    ├── org-policy-schema.test.sh     # the org-policy schema: mockup terms, malformations, cents, drift — #480
    ├── action-tokens.test.sh         # token plaintext appears nowhere: one hash column, no token argument — #459
    ├── constraint-probes.test.sh     # the probe verifier's usage and refusals — #69
    ├── verify-constraint-probes.sh   # that constraints.sql goes red when a rule is dropped — #69, #221, #193, #583, #104, #276
    ├── planning-invariants.test.sh   # the planting verifier's usage, and that its pieces agree — #276
    ├── planning-invariants.sql       # the planning invariants against the seeded database — #276
    ├── verify-planning-invariants.sh # that they go red on planted rows, naming the invariant — #276
    ├── insights-invariants.test.sh   # the insights verifier's usage, and that its pieces agree — #436
    ├── insights-invariants.sql       # the rollup invariants against the seeded history — #436
    ├── verify-insights-invariants.sh # that they go red when a rule is removed, naming it — #436
    ├── analyzer-invariants.test.sh   # the analyzer verifiers' usage, and that their pieces agree — #509
    ├── analyzer-invariants.sql       # the Build Analyzer invariants against the seeded runs — #509
    ├── verify-analyzer-invariants.sh # that they go red when a rule is removed, naming it — #509
    ├── verify-analyzer-rediscovery.sh # the change-point analyzer rediscovers the seeded chips — #509
    ├── settings-invariants.test.sh   # the settings verifier's usage, and that its pieces agree — #484
    ├── settings-invariants.sql       # the Settings invariants against the seeded rows — #484
    ├── verify-settings-invariants.sh # that they go red when a rule is broken, naming it — #484
    ├── inbox-invariants.test.sh      # the inbox verifier's usage, and that its pieces agree — #460
    ├── inbox-invariants.sql          # the Needs-You inbox invariants against the seeded rows — #460
    ├── verify-inbox-invariants.sh    # that they go red when a rule is broken, naming it — #460
    ├── copilot-invariants.test.sh    # the copilot verifier's usage, and that its pieces agree — #558
    ├── copilot-invariants.sql        # the copilot invariants against the seeded rows — #558
    ├── verify-copilot-invariants.sh  # that they go red when a rule is broken, naming it — #558
    ├── chat-invariants.test.sh       # the chat verifier's usage, and that its pieces agree — #534
    ├── chat-invariants.sql           # the chat invariants against the seeded rows — #534
    ├── verify-chat-invariants.sh     # that they go red when a rule is broken, naming it — #534
    ├── verify-analysis-run-guard.sh  # one running analysis per repo, under a two-session race — #506
    ├── verify-investigation-seq.sh   # gapless RS-### numbers under concurrent creates — #608
    ├── verify-copilot-sessions.sh    # one active copilot session per draft, ordered appends — #555
    ├── verify-chat-connection-guard.sh # one active Slack connection per org, teams outside the rule — #531
    ├── decision-refs.sql             # BM.1's typed decision refs against the seeded universe — #457
    ├── constraints.sql               # what the schema enforces, asserted against a live database
    └── seed.sql                      # what the seeds put there, asserted against a live database
```

Everything below `V000` is named for the issue that lands it. `tests/constraints.sql` is
not — it grows with every migration that adds a rule, rather than belonging to one of
them.

## Schema

What the applied migrations define. `ouroboros-rest` reads this through Kysely; nothing
outside this module alters it.

| Table | Since | Holds | Enforces |
|---|---|---|---|
| `"user"` | `V004` | The person, as BetterAuth holds them — `users`' successor, and since `V006` the only user table | `email` unique across the installation. **Quoted at every reference: `user` is a reserved word** |
| `session` | `V004` | One row per live sign-in, which is what makes sign-out revoke rather than forget | `token` unique; `userId` cascades from `"user"` |
| `account` | `V004` | How a person proves who they are: a provider, or a password | `(providerId, accountId)` unique, so one GitHub account is one person. **The one table here that holds credentials** |
| `verification` | `V004` | Short-lived one-time values — email verification, password reset | Unused until [#705](https://github.com/NobuData/ouroboros/issues/705) |
| `organization` | `V005` | The workspace, as BetterAuth's organization plugin holds it — `tenants`' successor, and since `V006` the root the extension tables cascade from | `slug` unique across the installation; `metadata` must be JSON, and carries the `personal` flag mockup 01 renders as a pill |
| `member` | `V005` | A person's role in one organization — `tenant_members`' successor | `(organizationId, userId)` unique, so a person joins an organization once; cascades from both sides |
| `invitation` | `V005` | Somebody asked to join who has not joined yet | `expiresAt` required — expiry is a timestamp, not a status. Written at the API level in MVP; [#724](https://github.com/NobuData/ouroboros/issues/724) delivers the email |
| `tenant_domains` | `V001`, re-parented `V006` | Email domains that resolve an organization at sign-in | Domain unique across *all* organizations and stored lower-cased; at most one `is_primary` per organization |
| `github_orgs` | `V003`, re-parented `V006` | GitHub orgs an organization has enabled | `login` unique *per organization*, stored lower-cased; `enabled` defaults false |
| `github_repos` | `V003`, cursor added `V014` | Repos within an org, and — since `V014` — when their issues were last polled | `name` unique per org, stored lower-cased; `enabled` defaults false; `issues_sync_cursor` is non-blank and cannot precede the `issues_synced_at` of the sync that produced it |
| `user_preferences` | `V007` | Per-person product preferences — today the font scale | One row per person, absent while every setting is at its default; `font_scale` is one of § 4's five steps; cascades from `"user"` |
| `runs` | `V008`, `canceled` added `V050` | One run of the loop against one issue — the dashboard read-model | `status` is one of `coding\|building\|review\|merged\|needs_human\|failed\|canceled` (`canceled` is an aborted run — [#306](https://github.com/NobuData/ouroboros/issues/306)), and a terminal status carries `finished_at` exactly when it is terminal; the run's repository must belong to the run's organization. `loop_seq` (`V045`, [#298](https://github.com/NobuData/ouroboros/issues/298)) is the `Loop #1847` counter — unique per workspace and allocated by `runs_allocate_loop_seq()` under an advisory lock when an insert supplies none — beside `branch_name` and `workflow_version_pin`, the version half of the pin whose slug half is `workflow_tag`. `V046` ([#299](https://github.com/NobuData/ouroboros/issues/299)) adds the transcript's accounting — `simulated`, decision **R4**'s watermark that every `run_events` row inherits and that is fixed once the run has written one; `event_cap` and `event_byte_cap`, the two caps bounding it; and `event_seq`, `event_bytes` and `events_elided_at`, which are `run_events_append()`'s alone, because a writer that could set them would be telling the store how much of itself it had used. `V047` ([#300](https://github.com/NobuData/ouroboros/issues/300)) adds the last two the console reads: `merge_strategy`, the snapshot of the pinned workflow's `open_pr_automerge` `merge_method` behind the *will squash on merge* tag — null when the pinned terminal opens no pull request, and the card then draws no tag — and `reserved_build_job_id`, a **composite** reference onto `build_jobs (id, organization_id)` so a run can only reserve a build of its own workspace, released with `on delete set null (reserved_build_job_id)` because an unqualified `set null` on a composite reference would try to null `organization_id` too and fail the delete instead. `V101` ([#482](https://github.com/NobuData/ouroboros/issues/482)) adds `events_swept_at`, the transcript's retention tombstone — set by `run_events_sweep()` alone, only on a finished run (`runs_events_swept_when_finished`), and ignored by the touch trigger so a swept run does not read as freshly heard from |
| `run_stages` | `V045` | One run of one workflow stage, one row per attempt ([#298](https://github.com/NobuData/ouroboros/issues/298), AO.1) — mockup 10's stage timeline, and the history `runs`' current-stage columns cannot hold | `(run_id, stage_key, attempt)` unique, so a retry is a new row and attempt 1 stays answerable; `status` is one of `pending\|active\|succeeded\|failed\|skipped` and `run_stages_clock` makes the timestamps agree with it, so a duration exists for exactly the rows the stepper prints one for and **no column stores one**; at most one stage per run is `active`; an attempt above 1 needs its predecessor to exist and to have ended (`run_stages_attempt_sequence`); `max_attempts` and `token_budget` are snapshots of the DSL's `limits` at pin time, bounded by the DSL's own ranges; and `note` is `generated always … stored` over `attempt` and three transition columns, so **no writer can supply one** (decision **R1**) |
| `run_events` | `V046` | Mockup 10's **agent transcript**, typed and append-only ([#299](https://github.com/NobuData/ouroboros/issues/299), AO.2, decisions **R3** and **R4**) — the product's flight recorder, and what every other card on the run page summarises | `seq` is dense from 1 and **the database's to assign** (`run_events_append()`), so the `?after=` cursor is exact and a supplied number that does not continue the transcript is refused rather than re-based; `actor` is one of `plan\|tool\|model\|gate\|user\|system` and `tool_tag` belongs to `tool` alone; a `model` entry **cannot exist without naming its model, stage and attempt** (decision **R4**); `stage_key` and `attempt` arrive together and are deliberately not a foreign key, because a report can reach here before the transition that created the row it names; a `payload`'s `hunks` are held to the three kinds the console can draw; `simulated` is **raised to `runs.simulated`** on write, so no client can report an unwatermarked entry into a simulated run, and the run's own flag is fixed from its first entry; the transcript is bounded by `runs.event_cap` and `runs.event_byte_cap` and bounded **visibly** — an entry past either is refused whole and the first refusal becomes a `system` **elision marker** carrying how many entries and bytes were dropped and over what span; and the table is append-only by trigger and by grant, with exactly one permitted update, which is that marker's figures growing |
| `run_files` | `V047` | Where each file of a run's change-set stands, **now** ([#300](https://github.com/NobuData/ouroboros/issues/300), AO.3) — the file rows of mockup 10's *Changes so far* card | `(run_id, path)` unique, which is the key a report **upserts** on: the counts are cumulative against the run's base and a report *replaces* them, because a delta added to a cumulative row is a count that climbs forever; `path` is repository-relative and segment-clean (no leading `/`, no `..`), because AO.4's allowed-path rules are matched against this column; `status` is one of `added\|modified\|deleted\|renamed` and is held to the counts beside it — an `added` file removes nothing and a `deleted` one adds nothing; counts cannot go negative; and there is **no `updated_at`**, because a report is the only thing that writes this table and `last_reported_at` is when it happened |
| `run_commits` | `V047` | The commits a run has made, in the order its card draws them ([#300](https://github.com/NobuData/ouroboros/issues/300), AO.3) | Two unique keys — `(run_id, sha)`, the commit's identity, and `(run_id, seq)`, its place in the list — so a **redelivered report is a no-op** and the order is a property of the rows; the write is an *untargeted* `on conflict do nothing`, since a target names one key and lets the other raise; `sha` is lower-case hex of seven to forty characters, so one commit cannot become two rows by case or by abbreviation width; `seq` is the writer's order rather than the clock's, because a rebase rewrites `committed_at` and a list that reordered itself when the loop rebased would disagree with the branch it describes |
| `guardrail_evaluations` | `V048` | The four verdicts mockup 10's *Guardrails* card draws, one row per evaluation ([#301](https://github.com/NobuData/ouroboros/issues/301), AO.4, decision **R5**) — history rather than state | `check` is one of `allowed_paths\|ci_config\|secrets\|review_required` and `verdict` one of `pass\|fail\|not_applicable\|pending`, where `not_applicable` is a **third** answer rather than a pass because *this did not apply to you* and *you were checked and were fine* are different things to tell somebody; `evidence` **cannot hold secret material** — its keys are closed by CHECK to `{path, line, rule_id, glob, detail}`, each is typed and shaped (`line` is a *number*, `path` carries the same grammar `run_files.path` does, `rule_id` is the ruleset's own hyphenated vocabulary), and no string value may contain an unbroken twenty-character alphanumeric run; a `pending` verdict carries no evidence, so the card cannot draw last time's offending path under this time's spinner; re-evaluation **appends**, and `v_run_guardrails_latest` is the card's read |
| `run_controls` | `V048`, `remember` added `V050`, `retry_stage` `V061` | The durable, ack-tracked queue behind *Pause loop*, *Abort run* and the steering box ([#301](https://github.com/NobuData/ouroboros/issues/301), AO.4, decision **R6**) | `kind` is one of `pause\|resume\|abort\|steer` and only `steer` carries a `payload`; `state` is one of `pending\|delivered\|acked\|expired\|rejected` and moves **forward only** along the five edges R6's diagram draws, enforced by `run_controls_transition()` — which also makes a terminal row refuse *every* update and freezes the run, kind, payload, requester, request time, TTL and idempotency key at insert, with one exception that is the foreign key's own: `requested_by` going from a person to null, so *what was asked cannot be rewritten; who asked can be forgotten*; `expires_at` is `not null` with no default, because a control with no expiry would sit pending for ever and be invisible to the sweep that exists for it; `(run_id, idempotency_key)` unique, so a duplicate submission is a no-op; and every write emits an `audit_events` row whose body is four fields — three closed vocabularies and a boolean — so the steer text has nowhere to go; `remember` (`V050`, [#306](https://github.com/NobuData/ouroboros/issues/306)) is the steer's explicit *remember this* flag — steer-only, false unless set, and frozen at insert with the rest of what was asked; `retry_stage` (`V061`, [#332](https://github.com/NobuData/ouroboros/issues/332)) makes a steer a **correction round** — the note goes into the planning context and the executor starts the current stage's next attempt — steer-only (`run_controls_retry_stage_belongs_to_steer`) and frozen at insert like `remember` |
| `run_ingest_receipts` | `V049` | One row per answered ingestion submission ([#303](https://github.com/NobuData/ouroboros/issues/303), AP.1, decision **R2**) — the ledger behind *"replaying any write with the same idempotency key is a no-op that returns the original result"* | `(organization_id, operation, idempotency_key)` unique, scoped by **workspace** rather than by run because `run.create`'s key is checked before its run exists, and with `operation` in the key so an executor numbering its submissions per kind does not have its first event batch answered with its first stage transition's result; `operation` is closed to the six routes `openapi.internal.yaml` publishes; `request_digest` is sixty-four lower-case hex characters, which is what makes a stored response safe — a key reused with a *different* body is refused rather than answered with the first body's result; `response` is an object, because a replay hands it straight back as a response body; append-only to the application by grant, and rows leave with their run |
| `test_runs` | `V051` | One **results tree per build attempt** ([#324](https://github.com/NobuData/ouroboros/issues/324), AS.1, decision **T1**) — mockup 11's Build 1 · 2 · 3, with the attempt's commit, stored totals, the wall / sim / physical split, `status` and `parse_warnings` | `(run_id, attempt_seq)` unique and `attempt_seq ≥ 1`; `run_id` and `build_job_id` are **composite** references onto `(id, organization_id)`, so an attempt names only its own workspace's run and job; the job is released with `on delete set null (build_job_id)` so results outlive a pruned job, a job produces at most one attempt, and a job attributed to a run must be this attempt's run (`test_runs_build_job_same_run`); `status` is one of `running\|complete\|error`; `total = passed + failed + flaky + skipped`, where `failed` counts `failed` and `error` cases; the split is all null or all set with `wall_ms = sim_ms + physical_ms`; `commit_sha` is 7–40 hex digits; `run_id` and `attempt_seq` are frozen once written, because the run's repository feeds every `case_key` beneath it; `ouroboros_app` may not delete an attempt |
| `test_suites` | `V051` | One suite on one platform within an attempt — a row of mockup 11's suites card, with its counts and a `meta` object that holds a rig's bench description | `(test_run_id, name, platform)` unique, which is also the index the suites card reads through; `platform` is a lowercase board/simulator tag or `rig:<name>`, and a `rig:` platform is always `kind = 'physical'`; `kind` is `sim\|physical`; counts sum like `test_runs`'; `name` is frozen once written because it feeds every `case_key` in the suite |
| `test_suites.results_format` | `V053` | Whether a suite's results came from JUnit alone or from `ouro-hil-results.json` ([#325](https://github.com/NobuData/ouroboros/issues/325)) | `junit` (default) or `hil`; a `hil` suite is `kind = 'physical'`; frozen once written; `meta.bench`, the rig's bench description, is text when present |
| `hil_measurements` | `V053` | One metric a rig measured on a physical case ([#325](https://github.com/NobuData/ouroboros/issues/325), AS.2, option **2-A**) — a measured line of mockup 11's *Physical tests* card: `procedure`, ordered `trials`, `metric`, `value`, `unit`, `limit_value`, `limit_kind`, `verdict` and the `context` comparative | Composite reference onto `test_cases (id, organization_id)` with cascade; `(test_case_id, metric)` unique; the case must be in a `results_format = 'hil'` suite (`hil_measurements_case_is_hil`); every measurement of a case shares one `procedure`; `trials` is an array of objects; `metric` is a lowercase identifier and `unit` 1–16 non-space characters; `value` and `limit_value` are finite; `limit_kind` is `max\|min` and `verdict` `pass\|fail`, and `verdict` must equal `ouroboros.hil_verdict(value, limit_value, limit_kind)` (inclusive on both kinds); `context` is composed by `hil_measurements_compose_context` from the latest earlier attempt of the same run whose value for the same `case_key` and metric differs, is null when there is none, and anything else is refused |
| `hil_suite_modes` | `V053` | Every physical suite with its platform, `bench` and a `mode` | A view: `degraded` (JUnit only, render plain cases with a hint), `incomplete` (a `hil` suite with a case that ran but has no measurement) or `measured` |
| `test_case_history` | `V054`, grant `V063` | One occurrence per test case per attempt ([#326](https://github.com/NobuData/ouroboros/issues/326), AS.3): `case_key`, `test_run_id`, `github_repo_id`, `status`, `retries`, `pass_on_retry` and `observed_at` | Composite references onto `test_cases` and `test_runs` with cascade; `test_case_id` unique; everything but the case is derived from it by `test_case_history_derive` and refused when it disagrees (`test_case_history_agrees_with_case`); `observed_at` defaults to the attempt's `started_at`; `pass_on_retry = (status = 'flaky')`; `test_case_history_recent_idx` on `(organization_id, case_key, observed_at desc)` includes the scored columns, so a window read is index-only; `ouroboros_app` inserts, never deletes, and updates only `status`, `retries` and `pass_on_retry` (`V063`, [#331](https://github.com/NobuData/ouroboros/issues/331)) — the parse-time hook rewriting an occurrence with its re-parsed case, still checked by the derive trigger |
| `test_run_coverage` | `V059` | One row per attempt with coverage: lines covered and instrumented, `percent` to one decimal, and `delta` against the latest earlier attempt of the run with coverage | A view — mockup 11's `coverage 87.4% (+0.6%)` computed from counts; the delta is taken from the unrounded ratios and rounded once; a tombstoned report still counts |
| `test_case_history_drift` | `V054` | Every occurrence whose `status` or `retries` no longer match its case | A view; empty is the invariant |
| `flake_score_formulas` | `V054` | Every flake score formula, by `version`: `window_size`, `decay`, `watch_at`, `clear_below`, `min_observations` and a description | Version 1 ships with the migration (20, 0.9, 0.25, 0.10, 3); frozen once written (`flake_score_formulas_frozen`), so a re-tuning is a new version; `0 < decay <= 1`, `0 <= clear_below <= watch_at <= 1`; read-only to `ouroboros_app` |
| `flake_scores` | `V054` | The current flake score and state of each case per workspace: `score`, `window_runs`, `formula_version`, `state`, `last_scored_at` and `state_changed_at` | `(organization_id, case_key)` unique; `score` is in [0, 1]; the case must have an occurrence in the workspace, in `github_repo_id` (`flake_scores_has_history`); `state` is `healthy\|watching\|quarantined`, never inserted as `quarantined`, and moves only `healthy ↔ watching ↔ quarantined` (`flake_scores_state_transition`); `state_changed_at` is set on an actual change and refused otherwise; `quarantined` is a soft signal (reported distinctly, never blocking), not consumed until AV.3 and mockup 12 |
| `flake_scorer_runs` | `V054` | One row per scorer pass per workspace: `formula_version`, `status`, `started_at`, `finished_at`, a generated `duration_ms`, `cases_scored`, `state_changes` and `error` | `status` is `running\|complete\|error`, and only a running pass is unfinished; an `error` pass carries its reason; `state_changes <= cases_scored`; indexed for *the last run* per workspace |
| `failure_classifications` | `V055` | One Mark & Route decision about one failing case occurrence ([#327](https://github.com/NobuData/ouroboros/issues/327), AS.4, decision **T7**): `class`, correction `note`, `actor`, `rule_id` or `confidence`, the `routed` dispatch receipt, `created_by`, `created_at` and `superseded_by` | Composite reference onto `test_cases (id, organization_id)` with cascade, and the case must be `failed`, `error` or `flaky`; `class` is `product_bug\|test_update\|flake_retry\|infra_rig` and `actor` is `human\|heuristic\|model`; `rule_id` is required exactly for `heuristic`; `confidence` (0–100) is allowed only for `model`; a `human` decision names `created_by` at insert (set null later if the person is removed); `routed` is null or an object with at least one of `control_id` (a `run_controls` row of the case's run), `rerun_job_id` (a `build_jobs` row of the workspace and of the case's run) and `target_attempt` (≥ 1), checked by the `security definer` `failure_classifications_routed_valid()` and written once; a new row supersedes the case's current one (`failure_classifications_supersede`), so each case has one current decision and keeps the earlier ones; only `routed`, `superseded_by` and a nulled `created_by` ever change (`failure_classifications_frozen`); `ouroboros_app` inserts, updates only `routed` and `superseded_by`, and never deletes; `subtype` (`V061`, [#332](https://github.com/NobuData/ouroboros/issues/332), the [#434](https://github.com/NobuData/ouroboros/issues/434) amendment) is null or `unclear_requirements` — *this ticket was underspecified*, stated rather than inferred from note text — and frozen with the decision |
| `run_pr_intents` | `V055` | The PR toggles of one run (decision **T8**): `block_until_green`, `auto_rerun_physical`, `updated_by` and `updated_at` | Keyed by `run_id`, a composite reference onto `runs` with cascade; **intents, not gates**: nothing in the schema reads them, and the activation point is documented on the table (the gate engine #358 and the merge re-check #360) |
| `pr_waivers` | `V055`, annotation `V062` | *Waive & annotate PR*: `author`, `reason`, the waived `case_keys`, `annotation_state` and `created_at` | `reason` is not null and not blank; `author` is required at insert; every `case_key` is a case of one of the run's attempts, and an empty list waives a criterion rather than cases; `annotation_state` is `pending_pr_plane`, `annotated` or `failed` (`V062`, #359), and an annotated waiver names its comment and instant (`annotation_comment_id`, `annotated_at`, and the https `annotation_url` when the host gave one) and is final; append-only to `ouroboros_app` but for those four annotation columns |
| `test_artifacts` | `V055` | One file an attempt uploaded (option **3-A**): `name`, `kind`, `size_bytes`, `storage_ref`, `checksum`, `retained_until`, `expired_at`, `truncated` and `truncation_note` | Composite reference onto `test_runs` with cascade; `(test_run_id, name)` unique; `kind` is `junit\|hil\|coverage\|log\|capture\|other`; `storage_ref` is `{"driver", "key"}`, with the driver as data (`local`, `s3`, …); `checksum` is `<algorithm>:<hex>`; `truncation_note` is present exactly when `truncated`; `test_artifacts_live_created_idx` (`V101`, replacing V055's `test_artifacts_retention_idx`) serves the sweep (`expired_at is null`, by `created_at` against the workspace's `artifacts` cutoff — [#482](https://github.com/NobuData/ouroboros/issues/482)); only `storage_ref`, `retained_until` and `expired_at` change, and nothing changes after expiry (`test_artifacts_lifecycle`); `ouroboros_app` cannot delete, so expiry is a tombstone. `V059` adds `lines_covered` and `lines_total`, required exactly on a `coverage` artifact (covered ≤ total, total > 0) and frozen with the file |
| `build_job_artifact_uploads` | `V060` | A build job's artifact upload ([#330](https://github.com/NobuData/ouroboros/issues/330), AT.2, decision **T4**): while open, `token_hash` (SHA-256 of the single-use token), `minted_at` and `expires_at`; once closed, `closed_at`, `test_run_id`, the `manifest` of every collected file, the job `warnings` and `stored_bytes` | Keyed by `build_job_id`, a composite reference onto `build_jobs` with cascade — `build_jobs`' result linkage. `token_hash` is 64 lowercase hex, so a token can never be stored as itself. `build_job_artifact_uploads_receipt` makes the receipt exist exactly when the upload closed. An open ledger is re-minted in place by a re-offer; once closed nothing changes but the attempt reference, which `on delete set null (test_run_id)` clears (`build_job_artifact_uploads_lifecycle`). `ouroboros_app` mints and closes but cannot delete |
| `test_cases` | `V051` | One test case's result, retries included — `case_key` (decision **T2**), `status`, `retries`, the ordered `retry_outcomes`, `duration_ms`, the `failure` payload (`message`, `log_excerpt`, `path`) and a parser-specific `meta` | `case_key` is `ouroboros.test_case_key(repo, suite, classname, name)`, derived when written null and refused when it disagrees (`test_cases_case_key_derived`), unique per suite and indexed with `organization_id` for case-history joins; `status` is `passed\|failed\|flaky\|skipped\|error`; `retry_outcomes` has `retries + 1` entries and agrees with `status` (`ouroboros.test_case_outcomes_valid()`); `failure`'s three keys are text when present |
| `test_suite_counts_computed`, `test_run_counts_computed` | `V051` | Each suite's and each attempt's counts **computed** from its cases — the one definition of counting | Views, so they enforce nothing; `ouroboros.test_run_recount(test_run_id)` writes the stored figures from them, and the parser calls it on every parse |
| `test_results_count_drift` | `V051` | Every attempt or suite whose stored `[total, passed, failed, flaky, skipped]` differ from the recompute | A view; **empty is the invariant**, and `tests/constraints.sql` asserts it for every attempt of its fixture |
| `run_check_reconciliation` | `V051` | A run's dashboard `checks_passed/checks_total` beside its latest complete attempt's `passed/total`, with `agrees` | A view — see [Test results and the dashboard's check counts](#test-results-and-the-dashboards-check-counts) |
| `pull_requests` | `V052`, sync stamp `V066` | A PR mirrored from its git host ([#352](https://github.com/NobuData/ouroboros/issues/352), AW.1, decision **V1**) — mockup 12's head: number, link, title, `head → base` branches, `+additions −deletions · changed_files`, merge, and the verification `state` | `(source_id, external_number)` unique, so one PR cannot be mirrored twice; the source is a `github`, `gitlab` or `custom` ticket source of the same workspace; **sync-owned** columns (`source_id`, `external_number`, `external_url`, `title`, `head_branch`, `base_branch`, `additions`, `deletions`, `changed_files`, `merged_at`, `merged_by`) are written only by the SPI sync and never edited locally; `run_id` is nullable and a **composite** reference onto `runs (id, organization_id)`, released with `on delete set null (run_id)`; `ticket_id` is the canonical ticket of the same workspace; `state` is `open\|verifying\|blocked\|armed\|merged\|closed` and moves only along `pull_requests_state_transition`'s graph — `merged` terminal, `armed` only from `verifying`, nothing inserted `armed`; `merged_at` is set exactly when merged; `synced_at` (`V066`, #370) is when the sync last asked the host — null until the first sync, never before `created_at`, and moved by a sync that found nothing new, which leaves `updated_at` where it was; `ouroboros_app` may not delete |
| `pr_revisions` | `V052` | One push to a PR — mockup 12's *Revision 1 · 3f9c2ae* and *Revision 2 · b7e41d0* — with the changed-files snapshot, a bounded diff excerpt and the run attempt it carries (decision **V4**) | `(pr_id, revision_seq)` and `(pr_id, head_sha)` unique; `head_sha` is 7–40 hex; `pr_id`, `revision_seq`, `head_sha` and `pushed_at` are frozen once written; `files` is an array of `{path, additions, deletions}` with whole non-negative counts, one per path; `diff_excerpt` is at most 16384 characters; `run_stage_id` is accepted only when the PR's run owns the stage **and reported `head_sha` in `run_commits`**; `ouroboros_app` may not delete |
| `pr_revision_attempts` | `V052` | Each revision with the run commit its sha matches and the stage attempt it links — the revision strip's *Revision 1 → Correction round · attempt 4 → Revision 2* as a join | A view; commit and stage columns are null for a PR no loop opened |
| `pr_gate_definitions` | `V056` | One gate a PR is held to ([#353](https://github.com/NobuData/ouroboros/issues/353), AW.2, decision **V2**) — a row of mockup 12's *Verification gates* card: `gate_key`, provenance `source`, `required`, `sort_order`, `label` | `(pr_id, gate_key)` unique; `gate_key` is `build\|test_suite\|physical_hil\|diff_vs_plan\|secrets_license\|model_review\|human_approval` or `custom:<name>` (lowercase); `source` and `label` are not blank; `pr_id` and `gate_key` are frozen once written; cascades from the PR; `ouroboros_app` may not delete |
| `pr_gate_results` | `V056` | One evaluation of one gate on one revision: `verdict`, the `evidence` mono line, the typed `evidence_ref`, `evaluated_at`, `provider_version` | `verdict` is `green\|red\|pending\|waived\|not_required\|unavailable`, and `unavailable` is never `pending`; `(definition_id, revision_id, evaluated_at)` unique, so re-evaluation appends; the revision must be the definition's PR's; `evidence` is at most 512 characters; `evidence_ref` is exactly `{kind, id}` and resolves, via the `security definer` `pr_gate_evidence_ref_resolves()`, to a `build_jobs`, `test_runs`, `hil_measurements` or `guardrail_evaluations` row of the PR's workspace, while `vote` and `approval` are reserved and refused; append-only to `ouroboros_app` |
| `pr_gate_results_latest` | `V056` | The newest result per gate per revision — the card's read | A `DISTINCT ON` view; `ouroboros.pr_gate_aggregate(revision_id)` computes `required_count` (y), `green_count` (x), `red_count`, `satisfied_count` (green, waived, not_required) and `merge_ready` from it |
| `pr_criteria` | `V057` | One claim of the ticket in mockup 12's *Does the PR do what the ticket says?* matrix ([#354](https://github.com/NobuData/ouroboros/issues/354), AW.3, decision **V6**): `claim`, provenance `source`, `status`, `waiver_ref`, `sort_order`, `created_by` | `source` is `plan\|manual\|extracted`, and `extracted` is reserved and refused until AZ.2; `status` is `unverified\|verified\|waived`; `verified` requires at least one evidence row, and a criterion drops back to `unverified` when its last one goes; `waived` exactly when `waiver_ref` is set, and the waiver must be one of the PR's own run and cannot be deleted from under it; `pr_id` frozen; cascades from the PR |
| `pr_criteria_evidence` | `V057` | One typed reference showing a criterion holds, and the `display_text` mono line the matrix renders | `kind` is `test_case\|hil_measurement\|hunk\|analysis_note\|build_artifact`, and exactly that kind's reference columns are set; `test_case_id`, `hil_measurement_id` and `test_artifact_id` are foreign keys to rows of the PR's workspace; `revision_id` is a revision of the criterion's PR; a hunk's `hunk_path` is in that revision's `files` snapshot, with `1 ≤ hunk_line_start ≤ hunk_line_end`; every reference cascades; never updated; `display_text` is at most 512 characters |
| `pr_thread_entries` | `V057` | One entry of mockup 12's review thread: `author_kind`, `author_name`, `tag`, `body`, the `blocking` → `resolved` lifecycle with `resolution_body`, and R4's `simulated` watermark | `author_kind` is `model\|policy_bot\|human`, and only a human entry has an `author_id`; `tag` is `self-review\|second opinion\|policy`; a `model` entry must be `simulated` until AZ.1; `blocking` and `resolved` are one-way, and `resolution_body` is only on a resolved entry and is fixed after it; the revision is one of the entry's PR; `ouroboros.pr_thread_summary(pr_id)` gives `entry_count` and `open_count` (blocking and not resolved); `ouroboros_app` may not delete |
| `pr_merge_plans` | `V058` | How a PR will be merged ([#355](https://github.com/NobuData/ouroboros/issues/355), AW.4, decision **V3**) — mockup 12's *Merge plan* card and the armed *Merge when all gates green* intent: `strategy`, `delete_branch`, `commit_message`, `close_ticket`, `comment_evidence`, `back_annotate_epic` + `epic_id`, `armed` / `armed_by` / `armed_at` / `armed_against_revision_id`, `disarm_reason`, `merged_result`, `updated_by` | `pr_id` unique (1:1) and frozen; `strategy` is `squash\|merge\|rebase`; `commit_message` defaults to `pr_merge_commit_message_template(pr_id)` (title + `Closes <external_key>.`); back-annotation needs an epic of the PR's workspace and falls off when the epic is deleted before merge; an armed plan has `armed_at` and a revision of its own PR, and names `armed_by` when armed; a disarmed one carries no arm columns; `disarm_reason` only when disarmed; `merged_result` is exactly `{sha, identity_used, actions_executed, merged_at}` with only switched-on actions, **never a `[bot]` identity** (`pr_merge_plans_identity_not_bot`) and never while armed; a merged plan is final; every arm, disarm, edit and merge writes an `audit_events` row — the merge's naming `updated_by`, the person it was made for (`V064`, [#360](https://github.com/NobuData/ouroboros/issues/360)); `ouroboros_app` may not delete |
| `queue_items` | `V009` | What the loop will do next — the ordered, estimable per-organization issue queue | `position` unique per organization and **deferrable**, so a reorder swaps inside a transaction; `(organization_id, issue_number)` unique, so an issue queues once; `effort` is one of `xs\|s\|m\|l\|xl`; the item's repository must belong to the item's organization |
| `token_usage` | `V010`, routing attribution `V020` | What the loop has spent — one append-only event per provider call, not one total per organization. Since `V020` it is also what mockup 06's routing matrix is computed from: `task_kind` says which routed kind of work a call served and `latency_ms` how long it took, so `$/run avg` and `p50 latency` are aggregates here rather than numbers stored on a route (decision **M7**) | Token counts and costs cannot go negative; `cost_cents` is nullable and null means **unpriced** ([#92](https://github.com/NobuData/ouroboros/issues/92) prices it) — never defaulted to 0; `provider` is stored folded, so the card counts providers rather than spellings; `run_id` is nullable and **sets null** rather than cascading, because deleting a run does not un-spend money; the usage's run must belong to the usage's organization. `task_kind` is shaped as `task_kinds.name` is but is deliberately **not** a foreign key (decision **F8**, as `runs.workflow_tag`): a ledger row records what happened, and retiring a kind must neither block, delete nor rewrite the history routed under it. `latency_ms` is non-negative, and **both are nullable, which is the point** — null is *not routed* and *not timed*, so an aggregate over none of either is null and the matrix renders the em-dash `M7` requires instead of a fabricated `$0.00` and `0.0s`; zero is permitted on `latency_ms` because a local daemon on loopback really answers inside a millisecond |
| `workspace_settings` | `V011`, `V041`, `V096`, `V123`, `V126` | Org-scoped typed product settings — the auto-merge switch, and since [#250](https://github.com/NobuData/ouroboros/issues/250) the `runner_bearer_fallback` switch that decides whether a machine may enrol in the farm without a client certificate (default **false**, so a deployment that never considers the question never has the weaker path); since [#459](https://github.com/NobuData/ouroboros/issues/459) `guardrail_exception_max_ttl_minutes` (default 1440, 1–10080) and `action_token_ttl_minutes` (default 2880, 5–10080); since [#562](https://github.com/NobuData/ouroboros/issues/562) `dry_run_cap_cents` (default 1000, 1–100000) — the most one deep dry run may spend | One row per organization, as a primary key, which is also what the settings upsert conflicts on; **absent while every setting is at its default** — read through `workspace_settings_effective`, never directly; `auto_merge_on_checks` is `not null default false`, so the switch has two positions and absence of the row is the only "unset"; `updated_by` references `"user"` and **sets null** rather than cascading, because deleting the person who flipped a switch must not turn it back off |
| `github_issues` | `V014`, author rule widened `V028` | The backlog as Ouroboros sees it — one row per mirrored GitHub issue, behind mockup 03's table and detail panel. **A cache, not a fork** (decision **K3**): GitHub owns every column but `sizing_status` | `(github_repo_id, number)` unique, which is also the sync's upsert key; `state` is `open\|closed` and `sizing_status` one of `unsized\|estimating\|sized\|needs_human`, defaulting to `unsized`; `labels` must be a JSON array of at most 100 non-empty **names** — GitHub's, not ours; `gh_url` must be `https` with a host, because it becomes an `href`; `gh_updated_at` cannot precede `gh_created_at`; `author_login` is GitHub's login rule with an optional literal `[bot]` suffix and a bound of 44 (`V028`, [#102](https://github.com/NobuData/ouroboros/issues/102)), because a GitHub App opens issues under one and `V014`'s org-login rule refused every one of them; the issue's repository must belong to the issue's organization |
| `provider_connections` | `V015`, cards' columns `V017` | Where a workspace's model providers are, and the sealed credential for the ones that need one — mockup 06's `.phealth` strip, and the shared foundation mockup 07 manages (decision **M2**). Since `V017` it also carries what a card *shows*: `monthly_cap_cents`, `added_by`, `last_used_at`, `capability_note` and the `enabled` switch | `kind` is one of `anthropic\|openai_compatible\|ollama\|copilot\|cursor\|custom` and `status` one of `active\|paused\|error\|unknown`, defaulting to `unknown` because a connection nothing has checked is genuinely unknown (decision **M8**); `credentials_encrypted` is **envelope-only** — an `ouro.v1.…` value or null, so a plaintext key cannot be stored by any writer — and null is legitimate, because a local provider needs none; `base_url` is `http`/`https` and required for `ollama` and `openai_compatible`, which have no public endpoint; `health` must be an object, may only carry content once `last_checked_at` exists, and a `latency_ms` must be a non-negative number — there is deliberately no defaulted `0ms`; `monthly_cap_cents` is non-negative and **nullable**, where null is *no cap* (the mockup's em-dash) and zero is the real instruction *spend nothing*; `added_by` references `"user"` and **sets null**, because deleting the person who added a provider must not delete the provider; `enabled` is `not null default true` and is **not** `status` — the switch is what a person decided, the status is what the last check measured, and a card draws both |
| `model_aliases` | `V015`, registry columns `V019` | The names a workspace's routes may use, and what each resolves to — and, since `V019`, the surface mockup 21 manages: the `enabled` switch, the unbound binding, `params`, `restrictions`, `notes` and `updated_by` | `alias` unique **per organization** and constrained to lower-case kebab, so uniqueness cannot be defeated by capitalisation; `model_id` is the raw provider model string and the **only** place one lives (decision **M1**); the connection is reached through a **composite** foreign key on `(organization_id, provider_connection_id)`, which is what holds an alias and its connection to one workspace, and it **restricts** on delete, so a provider aliases depend on cannot be removed out from under the routes that reach it. Since `V019` that binding is **nullable** — null is *unbound*, an alias created ahead of its key, admitted by the key's `MATCH SIMPLE` rather than by any change to it — and `enabled` is `not null default true` and **not** provider health: an **unbound alias can never be enabled**, by CHECK, so no service path can race past it and creating one without saying `enabled = false` is refused rather than corrected. `params` is a closed vocabulary — `thinking` (`off\|std\|max`), `token_budget`, `max_output` and `context_clamp` (whole tokens, 1 to 10000000) and `temperature` (0 to 2) — and `restrictions` a two-flag one (`review_vote_only`, `batch_ok`, boolean), because the table's chips are derived from both and a key nothing derives is a param that renders nowhere; whether a well-formed param *means* anything for the bound model is CH.2's ([#585](https://github.com/NobuData/ouroboros/issues/585)). `notes` is non-blank or absent; `updated_by` references `"user"` and **sets null**, because deleting the person who last edited an alias must not delete the alias |
| `provider_models` | `V017` | The models a connection has, as discovery reported them — the cards' chips and Ollama pull-list, mockup 21's registry, and what Y.1's aliases are validated against (decision **P6**) | `(provider_connection_id, model_id)` is unique, which is what makes discovery an **upsert** rather than a duplication; `display` is required, because a chip with no text is a chip nobody can click; `size_bytes` is positive or null — only a locally-pulled model has one, and null rather than zero is how *no size* is said; `meta` must be an object, and carries `context_tokens` under the key `model_prices.meta` already uses; cascades from the connection, which is deliberately its **only** tenancy — a discovered model is a fact about a connection, and every read enters through one |
| `task_kinds` | `V016` | The kinds of work a route can be written for — mockup 06's `8 task kinds`, and the vocabulary the WF stage catalog ([#145](https://github.com/NobuData/ouroboros/issues/145)), the estimator and the DSL's `route.task()` all read rather than each hardcode (decision **M3**) | `name` unique **per workspace** and lower-case kebab, so uniqueness cannot be defeated by capitalisation; `description` is required, because it is the matrix line that tells one row from its neighbour; `sort_order` is unique per workspace and **deferrable**, so a drag-reorder is plain SQL — and deliberately **not** dense, because nothing reads those numbers |
| `routes` | `V016` | One task kind's route: the owner of the ordered alias chain and of mockup 06's policy triple — **Allow fallback to local models**, the floor, and **Max cost per run** (decision **M4**) | **Exactly one route per task kind**, as a unique key rather than as application code, so resolution's *"the route of this kind"* has one answer; `tag` unique per workspace and its own column rather than derived, because the mockup's tags are not mechanical (`test-gen` → `testgen-primary`); `max_cost_cents_per_run` is **integer cents** — `$2.50` is `250`, never a float; `floor_hop_index` is null-permitting, at least 1 by CHECK and never past the end of the chain, which is `route_chain_intact()`; `updated_by` **sets null** rather than cascading, because deleting the person who last saved a route must not delete the route |
| `route_hops` | `V016` | The ordered fallback chain — mockup 06's numbered inspector rail, each hop naming a registry alias and carrying the hop-meta line beside it | `position` unique per route and **deferrable**, so a reorder swaps inside a transaction, and **dense from 1** by the `route_chain_intact()` constraint trigger — unlike `queue_items.position`, because these numbers are read: `floor_hop_index` counts them; a route may never be left with an empty chain; the alias is reached through a **composite** foreign key on `(organization_id, model_alias_id)` and it **restricts** on delete, so an alias a chain names cannot be retired out from under it; **there is no raw model id column here, in any of the three tables** — decision **M1** by construction |
| `escalation_rules` | `V018` | Mockup 06's *ESCALATION RULES* card — the three rules as **structured predicates that modify a route**, not as the sentences they read like (decision **M5**) | `"when"` is the WF-P8 predicate grammar scoped to routing — `effort_gte` (V009's five **F9** sizes, the same vocabulary the queue uses), `label` (GitHub's, as `V014` mirrors them) and `diff_kind` (`docs_only`), at least one, ANDed; `"then"` is **exactly one** of `{use_alias: {task_kind, alias, params?}}` — the mockup's *"(max thinking)"* is `params`, not prose — `{add_vote: {task_kind, alias}}` or `{route_local: {}}`; both are **domains**, so an unknown key is refused at the value rather than at the row; `display` is **`generated always … stored`** from the two, so a hand-written sentence is refused by PostgreSQL and an edited rule cannot keep the sentence it had; the task kind and alias a rule names must exist **in the rule's own workspace**, held by a deferred constraint trigger on all three tables; `sort_order` is unique per workspace and **deferrable**, which is what makes "which rule wins" have one answer and a drag-reorder plain SQL |
| `route_revisions` | `V021` | One row per press of mockup 06's **Save routes** — who changed the routing table, when, and exactly what moved ([#195](https://github.com/NobuData/ouroboros/issues/195)); the feed the audit log ([#26](https://github.com/NobuData/ouroboros/issues/26)) reads | `actor` references `"user"` and **sets null**, because deleting a person must not delete the record of what they changed; `diff` is CHECKed by `ouroboros.route_revision_diff_valid()` to `{routes: [{task_kind, changes: {<column>: {from, to}}}]}` — at least one route, at least one change each, every change a `{from, to}` pair — so a save that changed **nothing** is unstorable rather than merely not written; task kinds inside the document are *shaped* as `task_kinds.name` is but are deliberately **not** foreign keys, and hops are named by `model_aliases.alias`, because a revision is history a person reads months later and an id is a lookup into a row that may since have been repointed; there is **no `updated_at`** and no touch trigger, because an event that can be edited is not one; one index — `(organization_id, created_at desc, id desc)` — which is the only read this table has |
| `audit_events` | `V022` | Who did what to which credential, from where, and when — the platform audit trail ([#225](https://github.com/NobuData/ouroboros/issues/225)), in the shape [#26](https://github.com/NobuData/ouroboros/issues/26) specified and landed early because decision **P5** puts credential auditing in the MVP. `ouroboros-rest`'s audit module is the only writer; `GET /api/v1/providers/audit` is the only reader, and mockup 07's **Audit log** sheet is what it draws | **Append-only, enforced twice**: `ouroboros_app` — a role this migration creates `nologin` — holds `select` and `insert` and nothing else, and `audit_events_no_update` refuses a revision from *any* role including the owner, because a superuser bypasses every grant and a rule that is true only in production is a rule nobody can test. Both foreign keys shape that trigger: `organization_id` **cascades**, which is why the trigger covers `update` and not `delete` — a delete-refusing trigger would make removing a workspace impossible rather than protecting the trail — and `actor_id`'s `on delete set null` **is** an update, so exactly that one statement is permitted and nothing beside it (*what happened cannot be rewritten; who did it can be forgotten*). `actor_id` is nullable because a `credential.lease_granted` has no person behind it; the **subject** is `subject_type` + `subject_id` with deliberately **no** foreign key, because `provider.deleted` is exactly the row one would make unwritable; `action` and `subject_type` are CHECKed to an identifier *grammar* and not to a vocabulary, so adding an event is an application release while a misspelled one is still refused; `ip` is `inet`, which refuses a string that is not an address; `detail` must be an **object** so the secrecy grep can enumerate its keys — that it holds no secret material is enforced by the writer and by that grep, because a CHECK could only match the credential shapes somebody thought of. There is **no `updated_at`**. `V102` ([#486](https://github.com/NobuData/ouroboros/issues/486)) opens it as the audit log: a stored `actor_kind` (`human`/`bot`/`service`/`system`, consistent with the attribution and kept `human` after an erasure), a generated `plane`, one index per query filter beside V022's `(organization_id, occurred_at desc, id desc)` page index plus a GIN on `detail` for references, and `audit_events_purge()` — the only delete path, a definer function that refuses a cutoff inside the 90-day floor and holds back referenced events; #26's BRIN is superseded by that per-workspace purge |
| `resolution_snapshots` | `V024` | What a run's routing resolution decided, **kept** — the stored truth behind mockup 21's *RESOLUTION CHAIN* card and the run console's transcript ([#582](https://github.com/NobuData/ouroboros/issues/582), decision **R9**), in the versioned shape CH.6 ([#589](https://github.com/NobuData/ouroboros/issues/589)) contracts and AF.2 ([#235](https://github.com/NobuData/ouroboros/issues/235)) writes at execution time; until invocation exists, `R__dev_seed_routing.sql` writes run #482's. Landed here because a fixture needs a table, on `V022`'s reasoning; #589 inherits it and adds the read path | One row per resolution. The **run** is the one foreign key — **cascading**, because a transcript of a deleted run is a transcript of nothing, and held to the snapshot's workspace by `resolution_snapshots_run_in_organization`, a trigger on `V008`'s precedent rather than a composite key, so `runs` gains no second index for it; `task_kind` and `route_tag` are **names** with no foreign key (`V020`'s decision **F8** — a transcript survives a rename); `outcome` is `resolved\|fail_run`, held to the chain by `resolution_snapshots_outcome_coherent` (resolved exactly when a hop was kept); `duration_ms` is nullable and never defaulted (null is *nobody timed it*, `0` is a measurement — decision **M8**); `chain` and `rules` are jsonb whose grammar three `immutable` validators CHECK clause by clause — every hop with its `index` (dense from 1), alias, model, params, the provider *as the health snapshot then saw it*, the masked `key_suffix` (at most sixteen alphanumerics, a shape no credential fits), `kept`/`dropped`, Z.1's `code` and sentence, and a timing only on a hop that was tried; `shape_version` is CHECKed to exactly the versions the validators can read, so a writer ahead of the schema is refused rather than stored unreadably. **Append-only**: no `updated_at`, and `resolution_snapshots_no_update` refuses a revision from any role, with no exception because both foreign keys cascade. Three indexes — latest-first per workspace, per run, and a `jsonb_path_ops` GIN on `chain` for the card's `chain @> '[{"alias": …}]'` read. No read path: the endpoint is #589's |
| `alias_revisions` | `V025` | Who changed a model alias, when, and what moved — the lightweight revision record every write of the registry's lifecycle API ([#584](https://github.com/NobuData/ouroboros/issues/584), CH.1) leaves behind; `V021`'s table for the registry. Promoted into `audit_events` by CJ.2 ([#599](https://github.com/NobuData/ouroboros/issues/599)), whose nouns its columns are | One row per write. `alias_id` references `model_aliases` and **sets null**, so a `deleted` revision outlives the row it describes; `alias` is the name as it read after the write, text with no foreign key, kept for exactly that case; `actor` references `"user"` and **sets null**; `action` is one of `created\|renamed\|rebound\|enabled\|disabled\|edited\|duplicated\|deleted` (a `PATCH` that did several records the most consequential — the service ranks them — and its diff carries the rest); `diff` is `{<column>: {from, to}}`, at least one entry, every value a pair, every key a column name or `duplicate_of`, CHECKed by `ouroboros.alias_revision_diff_valid()` so a no-op is unstorable. **Append-only by construction**: no `updated_at`, no touch trigger. Two indexes — a workspace's history newest first, and one alias's (also the referencing side of the set-null key) |
| `issue_estimates` | `V026`, `V034`, `V038` | Everything mockup 03 calls **AI Work Breakdown**, as versioned latest-wins rows ([#100](https://github.com/NobuData/ouroboros/issues/100), decision **K4**) — effort, confidence, the workflow tag and routed model, the breakdown and trace documents, and the regression risk with the sentence under it. `V014` mirrors the issues; this is what sizing says about them, and re-estimation is the next row rather than an edit, because the mockup offers three ways to ask for one and a trace is only worth reading beside the answer it replaced. Written by L.3 ([#107](https://github.com/NobuData/ouroboros/issues/107)), seeded by K.5 ([#103](https://github.com/NobuData/ouroboros/issues/103)) | `(github_issue_id, version)` unique — and, **read backwards, the descending index latest-wins needs**, which is why no second one was created; `version` is held *ascending* within an issue by `issue_estimate_version_monotonic()`, because unique alone accepts 3 then 2 and *latest* would then be the older answer. `effort` is `xs\|s\|m\|l\|xl` and `risk` `low\|medium\|high` — the mockup's two vocabularies; `confidence` is 0-100 with both ends real answers. `suggested_workflow` and `routed_model` are **opaque** (decisions **K5**, **K6**), shaped and bounded as `runs.workflow_tag` and `runs.model` are under **F8** — no vocabulary, because mockup 04 turns the fixed four tags into workspace-defined entities, and no foreign key, because this records a resolution that happened rather than configures one (which is why it is no breach of **M1**). `breakdown` and `trace` are **closed** jsonb grammars CHECKed by `ouroboros.issue_estimate_breakdown_valid()` and `…_trace_valid()` — exactly `files[]`, `est_tokens`, `cycle_min`, `cycle_max`, `est_minutes`, and exactly `estimator`, `sized_at`, `tokens_used`, `signals[]` — with `sized_at` an ISO-8601 instant *with an offset*, checked by regex because a `timestamptz` cast reads the session's `TimeZone` and is not immutable. Decision **K10** is `issue_estimates_provenance`, its own constraint so a rejected write names the decision: `trace->>'estimator'` is a non-blank **string**, always. Every bound is the estimation contract's ([#105](https://github.com/NobuData/ouroboros/issues/105)) and never stricter — a column that refused a legal estimate would leave L.3 holding an answer it cannot store. **Append-only**: no `updated_at`, and `issue_estimates_no_update` refuses a revision from any role, with no exception because the one foreign key cascades. There is deliberately **no `organization_id`** — the issue is the whole of its tenancy, as `provider_models`' connection is. `V034` ([#272](https://github.com/NobuData/ouroboros/issues/272)) adds a nullable **`draft_id`** and makes `github_issue_id` nullable beside it: an estimate has **exactly one subject**, a mirrored issue or a ticket draft (`issue_estimates_one_subject`), which is decision **N3** — there is one sizer in the product, so mockup 09's drafts are sized by this table through this pipeline rather than by an estimation path of their own. Versions are per subject: `(draft_id, version)` is unique and `issue_estimate_draft_version_monotonic()` holds a draft's ascending, because `V026`'s key and trigger both go quiet against a null issue — `null = null` is unknown, and a unique key treats nulls as distinct. The column cascades from the **draft**, which is what lets regeneration replace the unselected drafts without orphaning the estimates of the ones that remain. `V038` ([#281](https://github.com/NobuData/ouroboros/issues/281)) adds `ticket_id` as a **third** subject by the same pattern — `issue_estimates_one_subject` now counts three columns, `(ticket_id, version)` is unique and `issue_estimate_ticket_version_monotonic()` holds a ticket's versions ascending — so AL.5's nightly job sizes canonical tickets through the one pipeline; it cascades from the ticket, whose `organization_id` is the whole of the estimate's tenancy |
| `github_credentials` | `V027` | The **per-workspace GitHub token** the backlog sync authenticates with ([#101](https://github.com/NobuData/ouroboros/issues/101), decision **K1** — the MVP's credential is a personal access token an administrator pastes in; the GitHub App installation flow is O.1, [#122](https://github.com/NobuData/ouroboros/issues/122), and brings its own columns rather than redefining this one). `V003` records *which* repositories a workspace has enabled and `V014` records what is in them; neither records how this product is allowed to ask. Written and read by `ouroboros-rest`'s `github/` module; K.4 ([#102](https://github.com/NobuData/ouroboros/issues/102)) is what will use it | One row per workspace, keyed by the workspace — `organization_id` is the primary key, because there is nothing else a row could be and because that value is half the envelope's additional authenticated data and must therefore never change. `token_encrypted` holds one of the vault's envelopes (AD.1, [#222](https://github.com/NobuData/ouroboros/issues/222)) and `github_credentials_token_sealed` refuses anything else — `V015`'s guarantee for `V015`'s reason: the service is one writer and a CHECK is *every* writer, so a plaintext `ghp_…` cannot be stored by a seed, a fixture or a hand-written `update`, and the vault's **adoption** path therefore has nothing to do on this table. Deliberately **no mask or suffix column** (a derived value in a second column is a second source of truth a rotation can leave disagreeing — the mask is computed from the plaintext at read time) and **no `rotated_at` or `last_used_at`** (`updated_at > created_at` already answers *has this been rotated*, *who* did is `audit_events`, and *when a repository was last polled* is `github_repos.issues_synced_at`). Clearing **deletes the row**: `token_encrypted` is `not null`, so "no token" is an absence rather than a row to inspect. `updated_at` is the `V001` trigger's. **Cascades from `organization`**, together with `tenant_keys` (`V013`) — deleting a workspace destroys both the ciphertext and the key that could open it, in live rows and in every backup |
| `workflows` | `V029` | A workspace's workflows — the entities mockup 04's `.wf-list` rail lists and its page head names ([#132](https://github.com/NobuData/ouroboros/issues/132), P.1), and the real thing behind the opaque `workflow_tag` strings `runs` and `queue_items` carry. Nothing writes it yet: P.2 ([#133](https://github.com/NobuData/ouroboros/issues/133)) is the DSL, P.3 the endpoints, [#136](https://github.com/NobuData/ouroboros/issues/136) the seed | `slug` unique **per organization**, lower-case kebab and bounded at **64 characters — the bound `runs.workflow_tag` and `queue_items.workflow_tag` already carry**, so every stored tag is a slug and the existing `standard-fix`, `feature-loop`, `docs-loop` and `deps-refresh` remain valid unchanged. Those columns are deliberately **not** turned into foreign keys (decision **F8**): a closed run must still render under a workflow that has since been renamed, so the bridge is a join on `(organization_id, slug)` — which is the unique key, so it has one answer and is one index probe. `status` is `active\|paused\|archived`, the vocabulary the rail's err-dot is rendered from, and there is deliberately **no `draft` value** — unpublished work is a draft row, not a status. `current_version` is a **pointer, not a cache** of `max(version)`: it names the published version *in force*, held to a real version **of this workflow** by the composite key `workflows_current_version_fk`, so a rollback to an earlier version is this column moving and no history changing; `MATCH SIMPLE` admits the null, which is a workflow that has only ever had a draft. `template_slug` + `template_version` (V068, [#381](https://github.com/NobuData/ouroboros/issues/381)) record the template a workflow was instantiated from — both or neither, a label rather than a key. Cascades from `organization` |
| `workflow_versions` | `V029` | A workflow's version history plus its one mutable draft — the two things mockup 04's head shows as `v14` and **Publish v15** ([#132](https://github.com/NobuData/ouroboros/issues/132), decision **P1**). A run pins the version it executed, which is why a published row is a record rather than a document | **Immutable once published**, by trigger rather than by grant — `V022`'s argument, since the development stack connects as the database owner and a superuser bypasses every grant. Two updates pass: any edit of the draft, and the `published_by` foreign key's own `ON DELETE SET NULL`, narrowed so an attribution may only ever be *erased* and never while another column moves (*what was published cannot be rewritten; who published it can be forgotten*). No delete counterpart, for `V022`'s reason — `workflow_id` cascades, and a delete-refusing trigger would make removing a workflow fail; what cannot be deleted is the version in force, which the pointer's key refuses. **The draft is the row with `version is null`**, not an `is_draft` flag: publishing is what confers a number, and `workflow_versions_version_publish_stamp` ties the number to the publish stamp so the two cannot disagree, while a draft carries neither a publisher nor a change note. *At most one draft* is the partial unique index `workflow_versions_one_draft_idx`, which is also the read that opens it. **Publishing creates version N+1** — `workflow_versions_next_version` refuses any other number rather than assigning the right one (`V026`'s argument: two publishers racing both compute `max + 1`, and the unique key lets exactly one commit), and versions are **dense from 1**, unlike `issue_estimates.version`, because a person reads `v14` as the fourteenth publish and nothing deletes a published version. `definition` is CHECKed to be a jsonb **object and no further** — the grammar is P.2's and an empty `{}` is the legal state of a canvas with nothing on it. `updated_at` is the draft's *last edited*, and its touch trigger is scoped to drafts so the stamp cannot come to mean *when somebody was forgotten*. No `organization_id`: tenancy is the workflow's, as `provider_models`' is its connection's |
| `ticket_sources` | `V030`, `V031` | Where a workspace's tickets come from — one row per configured tracker ([#138](https://github.com/NobuData/ouroboros/issues/138), decision **P6**), which is what makes ingestion pluggable rather than GitHub-shaped. Q.2's registry resolves a provider from `kind`, its sync loop iterates the `active` rows, and Q.4 ([#141](https://github.com/NobuData/ouroboros/issues/141)) manages them. Nothing writes it yet | `display_name` unique **per organization** — two sources with one name cannot be told apart by anything that renders them, and deliberately *not* unique on `kind`, because two GitHub sources in one workspace (two enterprises, or a personal account beside an org) is a legitimate configuration. `kind` is `github\|gitlab\|jira\|linear\|custom` — `custom` is in the set from the start so a community provider needs no migration before it can store a row — and `status` is `active\|paused\|error`, three states rather than a boolean so a failing source is never confused with one somebody switched off, defaulting to `active`. `config` is non-secret settings and is CHECKed to be an **object and no further**: the per-kind shape is Q.2's SPI contract, because a grammar spelled here would be GitHub's under a neutral name. `credentials_encrypted` is **`text` and envelope-only**, `V015`'s decision against the same ER diagram and `V027`'s after it — `ticket_sources_credentials_sealed` refuses anything that is not one of the vault's `ouro.v1.…` envelopes, so a plaintext token cannot be stored by any writer and #222's re-sealing sweep has nothing to do here; nullable, because a source exists before anybody has finished configuring it. `sync_cursor` is opaque text and non-blank and cannot precede the `synced_at` of the sync that produced it — `V014`'s decision **K2** one level up, and the watermark lives on the *source* for its reason. Cascades from `organization`, so a deleted workspace takes its sealed credentials with it. `V031` ([#139](https://github.com/NobuData/ouroboros/issues/139)) adds `status_reason`: the sentence behind the dot — `rate limited until 14:20 UTC`, `credentials rejected` — null when there is nothing to say, non-blank and ≤ 200 characters when there is, and a *sentence* rather than a code because `custom` makes the failure set open. Deliberately not tied to `status = 'error'`, since a paused source may keep the reason its last poll produced |
| `ticket_sources_public` | `V030`, `V031` | `ticket_sources` **without `credentials_encrypted`** — what every read path selects. The mechanism behind the acceptance criterion that the sealed credential *"is never selected by read paths"*: a comment asking readers not to select a column is not a mechanism and `select *` is one autocomplete away from breaking it, so the secret is **absent** rather than forgotten, and only the one code path that has to decrypt names the table | A view, so it enforces nothing itself — what is enforced is its shape. `tests/constraints.sql` asserts over `information_schema` that the column is not in it and that the other ten are, so a later migration that widened it back fails the build rather than quietly re-exposing the credential. `V031` ([#139](https://github.com/NobuData/ouroboros/issues/139)) appended `status_reason` — the eleventh column, added at the end because `create or replace view` may append and may not reorder, so every existing reader keeps its ordinal |
| `tickets` | `V030` | The canonical intake row ([#138](https://github.com/NobuData/ouroboros/issues/138), decision **P6**) — one per ticket per source, whatever tracker it came from, and source-agnostic by construction: no repository, no issue number, no `gh_` prefix. `github_issues` remains the shipped intake table until Q.3 ([#140](https://github.com/NobuData/ouroboros/issues/140)) cuts the sync over; this table is empty until then, which is the honest state and the reason the seed fills sources and not tickets | `(source_id, external_id)` unique — one row per ticket per source, the key a provider's sync upserts on, and two sources may each hold `PROJ-142` because an identifier is unique within the tracker that issued it and nowhere else. `external_key` is deliberately **not** unique: it is the display form, a label rather than an identity. `state` is `open\|closed`, the one vocabulary every tracker maps onto (collapsing Jira's or Linear's richer workflow is the provider's job, so the filter's options do not change with the tracker), and `sizing_status` is `unsized\|estimating\|sized\|needs_human` defaulting to `unsized` — **`V014`'s four values and default, verbatim and as an acceptance criterion**, because the estimation pipeline claims work by this column. `labels` is a JSON array of at most 100 non-blank names of at most 255 characters, through `V026`'s `jsonb_string_list_valid` rather than `V014`'s open-coded jsonpath; `meta` is an object and no further. `external_url` must be `https` with a host, `V014`'s rule verbatim, because it becomes an `href` and an `href` is a place a scheme executes. `author` carries **no login grammar** — `V014`'s GitHub pattern would reject a Jira account id and a Linear display name, which is three of the five kinds — only non-blank and bounded. `body` is bounded at 256 KiB, which is **storage sanity rather than a tracker's rule**: with an open provider set there is no single limit to copy, and this constraint must never be the reason a ticket a provider legitimately returned cannot be stored. `source_updated_at` cannot precede `source_created_at`; the ticket's source must belong to the ticket's workspace, by `tickets_source_in_organization` — `V009`'s and `V010`'s guard with a third parent column. Four indexes: the filter path `(organization_id, source_id, state)`, `jsonb_ops` GIN on `labels`, trigram GIN on `title`, and a GIN on `meta` for the *Repository* filter P6 moved out of a column. Cascades from both parents |
| `draft_batches` | `V034` | One press of mockup 09's **Generate Tickets** ([#272](https://github.com/NobuData/ouroboros/issues/272), AK.1) — the prompt, the optional outline, which planner answered, the target source and milestone, the two toggles, and where the batch is in its life. Decision **N1**: drafts are rows with a lifecycle rather than a response held open in a browser tab, because the page's safety promise is a review step and a tab cannot be re-opened tomorrow, reviewed by somebody else, or asked what happened to each draft when a push half succeeded. Nothing writes it yet — AL.4 ([#280](https://github.com/NobuData/ouroboros/issues/280)) is the API and AL.3 ([#279](https://github.com/NobuData/ouroboros/issues/279)) the push | `status` is `drafting\|sized\|pushing\|pushed\|abandoned`, closed because the card renders the word as a pill, and `abandoned` is deliberately not the same as failed — a batch somebody read and threw away. `planner` is **shaped rather than enumerated** (decision **N2**): a name and a version, so `outline-v0`, AN.1's `llm-v1` ([#289](https://github.com/NobuData/ouroboros/issues/289)) and the Build Analyzer's `analyzer-vN` ([#514](https://github.com/NobuData/ouroboros/issues/514)) all fit while the blank, the capitalised and the unversioned are refused — a closed CHECK would make every analyzer generation a migration, widened by whoever noticed the insert failing rather than by whoever chose the name. `source_prompt` is non-blank and both texts are bounded for **storage sanity rather than at anybody's limit**, `V030`'s argument for `tickets.body`. `target_milestone` is null or non-blank, because `''` is not *no milestone* — null is. A batch's target source must belong to the batch's workspace, by `draft_batches_target_source_in_organization` — `V030`'s guard reaching its parent through a differently named column, and a sibling rather than a reuse for that function's own reason. `created_by` set-nulls, since removing a person must not delete the work they planned. One index, `(organization_id, created_at desc)`, which is the page's own list; `target_source_id` is deliberately unindexed, leaving `ticket_sources`' cascade a scan of a table that holds a handful of rows per workspace. `epic_id` arrived with `V036` ([#274](https://github.com/NobuData/ouroboros/issues/274)) — the migration that creates the epics it references, which is why `V034` declined to add a bare uuid pointing at nothing. It **sets null** rather than cascading, `ticket_drafts.pushed_ticket_id`'s posture: a batch whose epic is deleted is still a batch somebody generated, reviewed and possibly pushed, and deleting that record to tidy up a lane would lose which issues exist. Null is a batch belonging to no lane, the ordinary case rather than a missing value, and `draft_batches_epic_in_organization` is the third of this table's workspace guards — deliberately unindexed, as `target_source_id` is, since the epic's set-null is a workspace-shaped event over a handful of batches |
| `ticket_drafts` | `V034`, `V037` | The draft tickets of one batch ([#272](https://github.com/NobuData/ouroboros/issues/272)) — mockup 09's `OTA-1`…`OTA-6` rows, each carrying the checkbox that makes the review step real and its own record of what the push did to it. Sized through `issue_estimates.draft_id` (decision **N3**), never through a sizer of its own | `(batch_id, local_key)` unique — `blocks OTA-3` resolves within its batch and nowhere else, and two batches may each hold an `OTA-1` because the key is the planner's numbering rather than an identity. Its leading column also serves the batch cascade and every read of a batch's drafts, which is why `batch_id` has no index of its own. `local_key` carries **no pattern**: `OTA-` is `outline-v0`'s prefix, not this schema's, and AN.1 may number its batches differently. `selected` defaults true, which is how a freshly generated batch is drawn — the reviewer's work is to *remove*. `suggested_workflow` is opaque (decision **K5**) and nullable, `V033`'s honest third state. `push_state` is `pending\|pushed\|failed`, **per draft rather than per batch**, because a partial push is the ordinary outcome and a batch-level failure would lose which issues exist: `ticket_drafts_push_state_coherent` gives each state its own evidence, and `ticket_draft_push_state_transition()` holds the two rules a CHECK cannot — a draft becomes pushed only with the ticket it became, and **`pushed` is terminal**, because a tracker will not un-create an issue. The one write that trigger lets through on a pushed draft is the foreign key's own `on delete set null`, since refusing it would let a planning draft veto the removal of a workspace — `V029`'s `published_by` exception, same shape. `push_error` is a **structured reason, not a stringified exception**: exactly `code` (a lower-case slug the card can branch on), `message`, and an optional `detail` object, by `ouroboros.ticket_draft_push_error_valid()`. There is deliberately **no `organization_id`** — the batch is the whole of a draft's tenancy, as the issue is an estimate's — so `ticket_drafts_ticket_in_organization` is what holds a pushed ticket to the batch's workspace `provenance` (`V037`, [#280](https://github.com/NobuData/ouroboros/issues/280)) is `planned\|edited`, closed — `edited` once a person has rewritten the title or body through the planning API, so the planner is never credited with text it did not produce |
| `ticket_dependencies` | `V035` | The **`blocks` relation over drafts and canonical tickets alike** ([#273](https://github.com/NobuData/ouroboros/issues/273), decision **N4**) — mockup 09's `blocks OTA-3` draft note and the Backlog Health card's `Blocked` meter, which are one relation seen at two moments in its life rather than two features. AL.3 ([#279](https://github.com/NobuData/ouroboros/issues/279)) rewrites draft references to ticket references in the same transaction that creates the tickets, so a half-pushed batch has a coherent graph rather than an inconsistent one; AL.5 ([#281](https://github.com/NobuData/ouroboros/issues/281)) counts the blocked end | Each endpoint is **exactly one** of a ticket draft or a canonical ticket — `num_nonnulls(…) = 1` per end, `V034`'s `issue_estimates_one_subject` for the same kind of polymorphic reference — stated once per end, so a rejected write names the end that was wrong. `ticket_dependencies_pair_key` is `unique **nulls not distinct**` over all four endpoint columns, which is what makes it a key at all: three of them are null in any row, and under the default nulls-are-distinct rule an identical edge would be unique against its twin every time (`V012`'s `model_prices_match_key`, a second table on; `V029` declined the same construct because *there* it would have folded two rules into one name, and here there is one rule the name states). `origin` is `planned\|synced` — authored here versus mirrored back from a tracker's native relations — a **closed** CHECK where `draft_batches.planner` is a grammar, because a dependency is either read out of a tracker or it is not; the Blocked metric counts **both**, and the column sits deliberately **outside** the pair key so a sync upserts an edge Ouroboros authored rather than doubling the number this table exists to make true. **Nothing blocks itself** — a one-node cycle, and the only unpushable shape a CHECK can catch without walking the graph — written as a null-guarded inequality per kind rather than with `is distinct from`, which reads better and would reject every same-kind edge, since `null is distinct from null` is false. All four endpoint references **cascade**, unlike `ticket_drafts.pushed_ticket_id`'s set-null, and the difference is not an inconsistency: a draft whose ticket is deleted was still truthfully pushed, but an edge whose end is gone is a dependency on nothing. That cascade is also what keeps regeneration safe, inheriting `V034`'s placement — replacing the unselected drafts takes their edges in both directions and nobody else's. There is deliberately **no acyclicity constraint**: a cycle is a *walk*, so AL.4 ([#280](https://github.com/NobuData/ouroboros/issues/280)) enforces it on every write and AK.5 ([#276](https://github.com/NobuData/ouroboros/issues/276)) probes the stored graph, whose node identity is `coalesce(draft_id, ticket_id)` — two uuid primary keys that cannot collide, which is what makes that probe one recursive CTE rather than a four-branch join. `organization_id` is **carried rather than inherited**, unlike `ticket_drafts`', because an edge has two parents of two possible kinds and no single one to take tenancy from — so `ticket_dependencies_endpoints_in_organization` holds all four references to it, a ticket directly and a draft through its batch |
| `planning_epics` | `V036` | The gantt lanes of mockup 09's **Roadmap** card as planning entities ([#274](https://github.com/NobuData/ouroboros/issues/274), decision **N5** / option 4-A) — name, tint, month range, status, lane order, and the roadmap head they belong to. Every column is planning **intent**: no tracker stores any of them, which is what makes Ouroboros their unambiguous owner and the other half of the split that leaves nothing to merge. Nothing writes it yet — AL.4 ([#280](https://github.com/NobuData/ouroboros/issues/280)) is the epic CRUD and the roadmap payload, AL.3 ([#279](https://github.com/NobuData/ouroboros/issues/279)) the push, AM.4 ([#286](https://github.com/NobuData/ouroboros/issues/286)) the gantt | **There is deliberately no progress counter**: `12 issues · 8 done` is tracker truth, so a stored count would read `8 done` while the tracker said nine — it is computed by `planning_epic_progress` instead. `tint` is `accent\|model\|warn\|ok\|neutral` and `status` is `active\|proposed\|done\|unscoped`, both closed because each selects a rendering rule, so a sixth value is a bar the card cannot draw. `start_month` and `end_month` are nullable **as a pair** by `num_nonnulls(…) <> 1` — `V035`'s endpoint idiom inverted, since half a range is a bar with one end — are held to the **first of the month** because the axis is months (the `::timestamp` cast in that CHECK is load-bearing: `date_trunc` over `timestamptz` is not immutable, `V026`'s reason), and must run forwards. Both null is the dashed `unscoped` lane, a first-class state rather than a row with placeholder dates; the pairing is deliberately **not** tied to `status`, because the two are set by different gestures and a CHECK binding them would refuse an epic mid-scheduling. `sort_order` is unique per workspace and **deferrable initially deferred** — uniqueness because two lanes sharing a number have no deterministic order, deferral so a reorder is plain SQL inside one transaction (`task_kinds.sort_order`, `V016`) — and positive, and deliberately **not dense**, because nothing reads these numbers. `roadmap_name` and `roadmap_window` are carried on the lane rather than in a `roadmaps` table: two strings nothing joins to, and the only read is the head of a card already selecting these rows |
| `planning_epic_progress` | `V036` | `12 issues · 8 done`, **computed** — the mechanism behind the acceptance criterion that no stored counter exists to go stale ([#274](https://github.com/NobuData/ouroboros/issues/274)), and the roadmap payload AL.4 returns. A view for `ticket_sources_public`'s reason: AL.4 and AM.4 both need this number, and two hand-written counts would eventually disagree about which states count as done, so the card and the API would print different chips for the same epic | A view, so it enforces nothing itself — what it guarantees is that there is **one** definition. `done` is `state = 'closed'`, `V030`'s two-word vocabulary and the only one every tracker maps onto, so collapsing Jira's or Linear's richer workflow stays the provider's job rather than becoming a per-tracker branch here. **`left join` twice**, so an epic with no linked tickets reads `0 · 0` rather than vanishing from the roadmap — which is exactly the unscoped lane, and a missing lane is the worst possible reading of *unscoped*. Grouped by the epic's primary key, which is what lets its own columns be selected without being repeated. `tests/constraints.sql` asserts the four mockup chips against fixtures **and** that closing a ticket underneath one moves it — the only way to tell a computed number from a cached one that happens to agree |
| `epic_tickets` | `V036` | Which canonical tickets are in a planning lane ([#274](https://github.com/NobuData/ouroboros/issues/274)) — the join `planning_epic_progress` computes the chip over | It holds **no tracker truth at all**: no state, no done flag, no ordinal, because each would be a second copy of something the ticket already knows and the point of **N5** is that nothing here can go stale. `(epic_id, ticket_id)` is unique — the pair rather than the ticket, deliberately: a ticket may serve two epics, and the mockup's five lanes partitioning its backlog (12 + 9 + 14 + 7 is the 42 the Backlog Health card counts) is that workspace's planning rather than a rule of the schema. Its leading column serves the epic cascade and the chip's own read, which is why `epic_id` carries no index of its own; `ticket_id` **is** indexed, unlike `epic_mirrors.source_id`, and the difference is the delete that really happens — a sync removes tickets one at a time, where a source leaves in one event. Both references cascade: a link to a deleted ticket would otherwise be counted into the chip as a ticket that no longer exists. No `updated_at` and no touch trigger, because nothing on the row is mutable — both columns are the key, so moving a ticket between lanes is a delete and an insert. There is deliberately **no `organization_id`** — the epic is the whole of a link's tenancy — so `epic_tickets_ticket_in_organization` is what stops one workspace's closed tickets being counted into another's chip |
| `epic_mirrors` | `V036` | Where a planning epic lives in a tracker ([#274](https://github.com/NobuData/ouroboros/issues/274)) — the bookkeeping **N5** needs on the push side. When AL.3 ([#279](https://github.com/NobuData/ouroboros/issues/279)) creates a GitHub parent issue for an epic and assigns it a milestone, those references must persist: otherwise the next push creates a *second* parent issue and the epic is split across two trackers' worth of container, which is **N6**'s idempotency failure one level above the drafts `V034` gave their own `push_state` | `(epic_id, source_id, kind)` unique is **the idempotency key**, not decoration — it is what makes *"a second push finds the existing parent issue rather than creating another"* true, and what the push upserts onto. `kind` is **in** the key rather than beside it: a `parent_issue` and a `milestone` in one GitHub source are two different containers for one epic, so a key without it would make the push's second write overwrite its first. The vocabulary is `milestone\|parent_issue\|jira_epic`, closed, and carrying `jira_epic` **ahead of its writer** for `V030`'s `custom` reason — AN.2 ([#290](https://github.com/NobuData/ouroboros/issues/290)) should not need a migration before it can store its first row. `external_ref` is text for `tickets.external_id`'s reason (a GitHub number, a milestone title and a Jira key are three shapes) and non-blank, because `''` would send the next push looking for a nameless container. `source_id` is deliberately unindexed, `V034`'s decision for `draft_batches.target_source_id` verbatim; a `(source_id, kind, external_ref)` index is left to AN.2, which brings the reader that wants it. No `organization_id` — the epic is the whole of a mirror's tenancy — so `epic_mirrors_source_in_organization` is what stops an epic being pushed into another workspace's repository |
| `planning_epic_notes` | `V064` | Annotations on a planning epic ([#360](https://github.com/NobuData/ouroboros/issues/360), AX.4) — mockup 12's *Back-annotate roadmap (OTA hardening)* toggle: the merge executor writes one line per merged PR, `merged PR #514 — <title> · closes #482 · 9a1f0c2` | `(epic_id, pr_id, kind)` unique is the executor's idempotency key (`on conflict do nothing`); `kind` is `pr_merged`, closed; `body` non-blank and at most 2048; the PR must be of the epic's workspace (`planning_epic_notes_pr_in_organization`); cascades with its epic, `pr_id` set null with its PR; `ouroboros_app` may insert and select only |
| `pr_approvals` | `V065` | A PR's human-approval slots ([#361](https://github.com/NobuData/ouroboros/issues/361), AX.5, decision **V5**) — *Request human review* opens one, an approve or decline answers it: `state`, `requested_revision_id` / `requested_by` / `requested_at`, `host_reviewer` / `host_request` / `host_detail` (the SPI `requestReview`), `decided_revision_id` / `decided_by` / `decided_at`, `note` | opens `requested` and is answered once (`pr_approvals_lifecycle`); at most one open per PR (`pr_approvals_one_open`); the answer's fields travel together and a decline has a note (≤ 2000); host columns together, `host_request` is `requested\|unsupported\|failed`; revisions of its own PR; an answered slot is frozen but for set-null keys and the host's answer; cascades with its PR; `ouroboros_app` may not delete |
| `pr_loop_returns` | `V065` | Each *Return to loop* of a PR ([#361](https://github.com/NobuData/ouroboros/issues/361), AX.5) — the AP.4 correction round it queued (`control_id`), the `revision_id` and `gate_keys` whose evidence the steer carried, and `expected_stage_key` × `expected_attempt` | one row per control (`pr_loop_returns_control_key`); 1–64 distinct V056 gate keys; the expectation complete or absent; the control is of the PR's own run (`pr_loop_returns_control_of_pr_run`); cascades with its PR; `ouroboros_app` may insert and select only |
| `reestimation_runs` | `V039` | One night of the nightly re-estimation job ([#281](https://github.com/NobuData/ouroboros/issues/281), AL.5, decision **N9**) — when it started, whether it finished, and the batch bound it ran under. What the Backlog Health card's last-run tooltip reads, so *"Estimator re-runs nightly"* is checkable rather than copy. Written by `ouroboros-rest`'s `ReestimationJob` | `night` is **unique** (`reestimation_runs_night_key`): every replica schedules the job, the first to start a night inserts it, and every later one collides and stands down — so a fleet does not multiply the batch bound. `status` is `running\|succeeded\|failed`, closed, with a finish time exactly when a run has settled and never before it started. `batch_limit` is at least one. Deployment-wide — no `organization_id` — because *when it ran* is any workspace's to read; `(started_at desc)` is indexed for the tooltip's latest-run read |
| `reestimation_run_counts` | `V039` | What one nightly run did in one workspace ([#281](https://github.com/NobuData/ouroboros/issues/281)) — the open unsized tickets it selected, how many it queued, and how many the pipeline was already sizing | Keyed `(run_id, organization_id)`, cascading from both: a count of somebody's backlog is tenant data, so it is never a column of the run. `queued + in_flight = found` and nothing is negative, by constraint — a count that did not add up would be a ticket the job lost track of. A workspace the run found nothing in has no row and reads zeros |
| `runner_pools` | `V040` | An execution world builds can be dispatched to ([#249](https://github.com/NobuData/ouroboros/issues/249), AH.1, decision **B4**) — mockup 08's POOLS card. Executor kind, the pinned image for a container pool, the environment a job may carry, how much one runner may run at once, and the queryable tags a marketplace snippet's `runner_tags` resolves against ([#776](https://github.com/NobuData/ouroboros/issues/776)) | `(organization_id, name)` unique and slug-shaped, because the name travels on a command line as `--pool`. `executor` is `container\|shell`, closed. `runner_pools_image_for_container` is a **biconditional**: a container pool has an image and a shell pool has none — half of it prevents a pool that cannot run anything, the other half a pinned image on the card that nothing will ever pull. `env_allowlist` is an allow-list rather than a deny-list, since the machines it reaches are the customer's. `autoscale_pref` is the mockup's *"Auto-scale to cloud when queue > 5"* — **stored and inert** (decision **B9**) until AJ.1 ([#263](https://github.com/NobuData/ouroboros/issues/263)), and still a closed document, because the point of storing an inert preference is that its activator can read it. `tags` is GIN-indexed and lower-case-slug-shaped, which is the difference between a tag being resolvable and being decoration. The runner counts the card prints are counts of `runners`, never a column here. `(id, organization_id)` is unique so every reference to a pool can carry the workspace. `default_command` (`V043`, [#252](https://github.com/NobuData/ouroboros/issues/252)) is what dispatch falls back to when a submission names no command — the canonical rendering of an argv, the form `build_jobs.command` holds — and `runner_pools_default_command_shape` refuses a blank one. `artifact_globs` (`V060`, [#330](https://github.com/NobuData/ouroboros/issues/330)) are the files every build of the pool uploads beyond the built-in result set, held by `artifact_globs_valid()` to at most 64 distinct relative globs that never climb out of the workspace |
| `runners` | `V040` | One machine in a workspace's farm ([#249](https://github.com/NobuData/ouroboros/issues/249)) — **the one table in this schema that holds live state**: a heartbeat every ten seconds writes `status`, `last_seen_at` and a `telemetry` snapshot (decision **B7**), and every load of mockup 08 reads them back | **Observation and intent are two columns.** `status` is what the fleet last saw — `online\|building\|draining\|offline\|removed` — and `desired_state` is what an operator decided — `active\|draining\|removed`. `runners_draining_is_intended` stops a heartbeat writing a pill nobody chose, and `runners_removed_is_intended` makes removal true on both sides or neither; without the pair, *"who drained this?"* has no row to answer from and a drained machine is indistinguishable from a dead one. Rows are **never deleted** — a removed runner's jobs reference it — so every count of the fleet excludes `removed`. `arch` is the three architectures AG.6 builds for, `security_mode` is `mtls\|bearer_fallback` (decision **B3**, so AI.2 can render a degraded connection rather than a green shield over a weaker one), and `runners_cert_serial_with_mtls` makes the serial follow the mode both ways. `last_seen_at` is null until the first heartbeat, because `now()` would render as health nothing has evidence for; `telemetry` is bounded by `farm_telemetry_valid` (a CPU meter cannot read 140%, and used memory cannot exceed total) and is emptied when the sweep flips a runner offline, since a stale snapshot renders exactly like a fresh one. `runners_presence_idx` is partial on the three live statuses — the sweep's index, so it grows with the fleet rather than with its history. `hostname` (`V042`, [#251](https://github.com/NobuData/ouroboros/issues/251)) is what the machine called itself in its last `hello` — recognition, never identity — and `runners_hostname_length` holds it to the protocol's 1–253 characters. `V061` ([#332](https://github.com/NobuData/ouroboros/issues/332)) adds the **farm health note** an `infra_rig` classification writes — `health_note` (not blank, ≤ 1024), `health_noted_at` and `health_noted_by` (set null when the person is removed) — set and cleared together (`runners_health_note_complete`); informational, never read by dispatch |
| `enrollment_tokens` | `V040` | The scoped secret the install one-liner carries so a machine can join one pool of one workspace ([#249](https://github.com/NobuData/ouroboros/issues/249), decision **B3**) — minted and revoked through AH.2 ([#250](https://github.com/NobuData/ouroboros/issues/250)), every action audited on AD.4's shape | `token_sealed` is an AD.1 ([#222](https://github.com/NobuData/ouroboros/issues/222)) envelope and `enrollment_tokens_sealed` refuses any other shape — `V015`'s and `V027`'s posture, for their reason: a rule about every writer rather than about the one service that is supposed to seal. `expires_at > created_at`, because a TTL is a positive interval and a token that expired before it was minted is unusable and uncollectable. `uses` between zero and `max_uses`, which is more than one so a rack installs with one command and bounded so a token is not a password. `revoked` and `revoked_at` are true together — revocation and expiry are different events and only one of them is an incident. There is deliberately **no lookup column**: the envelope is not searchable, the presented token carries its own row's id, and a second place for the secret to leak from is not worth a search that does not happen |
| `runner_pool_windows` | `V040` | A time-windowed pool assignment ([#249](https://github.com/NobuData/ouroboros/issues/249), for [#514](https://github.com/NobuData/ouroboros/issues/514)) — *"forge-02 joins pool-a between 14:00–16:00 UTC on weekdays"*, which is how the Build Analyzer's pool-move suggestion is applied. The analyzer composes it through the farm's own APIs and never writes farm tables, so the capability belongs here | `days_of_week` is an enumerated set of ISO weekday numbers by `farm_weekday_set_valid` — enumerated rather than range-checked, so `1.5` and `"mon"` are both refused and a window dispatch cannot interpret is not a window that silently never opens. Times are `time`, **UTC and only UTC**: a window stored in local time reshapes the farm twice a year. `ends_at > starts_at`, so a row lies inside one day and a wrapping window is split by its writer rather than understood by every reader. There is deliberately **no non-overlap constraint** — that is a rule about a set of rows under a moving clock, and resolving a runner's effective pool at an instant is AH.4's ([#252](https://github.com/NobuData/ouroboros/issues/252)) |
| `build_jobs` | `V040` | One build attempt ([#249](https://github.com/NobuData/ouroboros/issues/249)) — what was built, in which pool, on which runner, how it ended, and what its log cost. Mockup 08's stat row is four aggregates over these rows and stores none of them | **`run_id` is nullable on purpose** (decision **B6**): MVP builds are API- and UI-submitted, workflow execution is v2, and the column exists now so AJ.3 ([#265](https://github.com/NobuData/ouroboros/issues/265)) fills it in rather than migrating a live table later — composite with `organization_id` under MATCH SIMPLE, so null satisfies it and a value can only name this workspace's run. `number` is the job's public name per workspace, because until that linkage exists a job has no other one. `executor`, `image` and `command` are **snapshots** rather than reads through the pool: a pool edited later must not rewrite what an earlier build ran under, and CD.3's ([#561](https://github.com/NobuData/ouroboros/issues/561)) configuration class is derived from them. `status` is the seven-name lifecycle, closed, with a finish time exactly when a job has stopped, a start unless it was queued or cancelled, and a runner unless it is queued or cancelled. A `succeeded` job exited zero and a `failed` one did not. `ccache_stats` is nullable and **null is not zero** (decision **B5**): a shell job and a build that died before the summary have no rate, and `build_ccache_stats_valid` refuses a present-but-empty one, which the stat row would divide by. `retry_of` is a self-reference carrying the workspace; the earlier attempt keeps `retried`, so `19 clean · 3 retried · 1 failed` is one partition rather than three queries. Three partial indexes serve the reads that are not page loads: per-runner queue depth, per-pool queue depth, and `(organization_id, finished_at desc)` for the stat row's windows. `V044` ([#253](https://github.com/NobuData/ouroboros/issues/253)) widens `log_dropped_bytes` to everything elided after the last stored byte — the cap's count plus the agent's own tail drops and the rate guard's, one figure so one marker — and adds `log_agent_dropped_bytes` (the agent's running total, which splits a finish's total from its tail), `log_missing_chunks` (lost frames at the tail) and `log_swept_at`, the retention sweep's tombstone, which only a finished job may carry (`build_jobs_log_swept_when_finished`); `build_jobs_log_retained_idx` is the budget sweep's read. `V060` ([#330](https://github.com/NobuData/ouroboros/issues/330)) adds `artifact_globs`, the pool's globs plus the submission's, snapshotted like the rest; its artifact upload's ledger and receipt is `build_job_artifact_uploads`. `V061` ([#332](https://github.com/NobuData/ouroboros/issues/332)) adds `test_selection`, a re-run's case set snapshotted at submit — exactly `{scope: failed\|full, test_run_id, case_keys}` with at least one distinct 64-hex key (`build_jobs_test_selection_shaped()`), null for every job that is not a re-run. `V086` ([#510](https://github.com/NobuData/ouroboros/issues/510)) adds `log_lines`, the newline-terminated lines stored for the job, counted by `build_log_chunks_count_lines` as each chunk lands (after the cap; never decremented by the sweep). `V153` ([#265](https://github.com/NobuData/ouroboros/issues/265)) adds `stage_key` and `stage_attempt` — the workflow stage and attempt of the run a build stage's job builds for, set together or not at all (`build_jobs_stage_pair`), copied onto an automatic retry, and unique over first submissions (`build_jobs_run_stage_key`), which is the submit route's idempotency |
| `build_log_chunks` | `V040` | A build's log, in the chunks it was streamed as ([#249](https://github.com/NobuData/ouroboros/issues/249), decision **B8**) — the LIVE card's listing, read back by offset through AH.5 ([#253](https://github.com/NobuData/ouroboros/issues/253)) | **The per-job cap is a trigger, because one bug must not become an outage.** `build_log_chunk_cap()` locks the job row, assigns `byte_start` from its running total (and refuses an offset that does not continue the stream, since a gap in an offset-addressed log is a reader silently returning the wrong bytes), then writes the chunk whole, clamped with an **elision marker**, or not at all. The marker — `reason`, the cap, kept and dropped bytes, and when — is written by the trigger and refused from a caller, because a marker nobody earned describes an elision that did not happen; `build_jobs.log_dropped_bytes` carries the total, since every chunk past the cap has no row to hold a second one. Together they are what lets AI.6 ([#261](https://github.com/NobuData/ouroboros/issues/261)) render *"4.2 MB elided"* rather than a log that stops mid-line. `(job_id, seq)` unique is AG.1's resume as a key: a re-sent chunk collides and writes nothing. `retain_until` is a column rather than an interval applied at read time, so a retention policy that changes does not retroactively delete what was written under the old one. `elided_bytes` and `missing_chunks` (`V044`, [#253](https://github.com/NobuData/ouroboros/issues/253)) keep a hole *before* the chunk — the agent's throttle and the ingest rate guard, and frames that never arrived — so the console draws one marker per position; both are non-negative |
| `farm_authorities` | `V041` | One workspace's build-farm certificate authority ([#250](https://github.com/NobuData/ouroboros/issues/250), decision **B3**) — what turns `runners.cert_serial` from a string into an identity somebody issued | `key_sealed` is an AD.1 ([#222](https://github.com/NobuData/ouroboros/issues/222)) envelope and `farm_authorities_key_sealed` refuses any other shape, so **a row holding a plaintext CA key cannot exist** — `V015`'s, `V027`'s and `V040`'s posture at the most consequential column in the farm, and a rule about a migration run by hand as much as about application code. No API returns this column; `ouroboros-rest`'s `ouroboros/no-ca-key-escape` lint rule and its grep test are the other two thirds of that claim. `certificate_pem` and `fingerprint` are **public** — they are what a runner pins, and a fingerprint rather than the certificate because comparing it is a string comparison an agent implementation cannot get subtly wrong. `organization_id` is the primary key: one authority per workspace, because a second is a second chain a gateway would have to try. `not_after > not_before`, for `V040`'s reason about token TTLs |
| `runner_certificates` | `V041` | Every client certificate the farm CA has issued, and therefore the **revocation list** AH.3 ([#251](https://github.com/NobuData/ouroboros/issues/251)) checks at each handshake ([#250](https://github.com/NobuData/ouroboros/issues/250)) | **`runner_certificates_live_idx` is the load-bearing one**: a partial unique index over `runner_id` where the row is neither revoked nor superseded, so a runner has at most one live certificate and *revoke this runner* is unambiguous. Without it, a renewal whose two writes came apart would leave a runner with two valid identities and revoking one would leave the other working. `revoked` and `superseded_at` are **different states** — superseded is routine and revoked is an incident; the gateway refuses both and the audit trail has to tell them apart. Rows are **never deleted**: a revocation that vanished would be a serial the check cannot find, and *not found* has to mean *refuse*, so a deleted row would be safe by luck. `(organization_id, serial)` is unique because that pair is the handshake's lookup — a serial is 128 random bits, so what is being prevented is naming one workspace's certificate from another's query, not a collision. `issued_for` is `enrollment\|renewal`, closed, because a renewal with no prior enrollment is a question worth being able to ask. `runners.cert_serial` is deliberately **not** a foreign key onto this table: the two reference each other, and a cycle of non-deferrable keys is a pair of rows neither of which can be inserted first |
| `runner_terminal_frames` | `V042` | The agent gateway's ledger of terminal frames ([#251](https://github.com/NobuData/ouroboros/issues/251)) — the receiver's half of the runner protocol's resume rule. Every `job.finish` an agent delivers, by its envelope id, recorded in the transaction that applies it and before its receipt is written | **`runner_terminal_frames_pkey` on `(runner_id, frame_id)` is the exactly-once rule**: a re-send after a dropped socket finds its row and is answered `duplicate: true` without touching the build, and two copies racing each other lose to the key rather than to a check. Keyed per runner, not per session — a reconnect that could not resume still delivers the frame it held — and not globally, because the id is the agent's to choose and a shared key would let one workspace's frame be answered as another's duplicate. `frame_id` is a ULID and `frame_type` an enum of one (`job.finish`), mirroring `receipt.of_type`. `applied` says whether recording it finished a build and `job_id` names that build; `runner_terminal_frames_applied_names_job` refuses an application that names none, and a frame that finished nothing — another runner's job, an unknown one, one already finished — is recorded with `applied = false` so the agent can stop re-sending. **Append-only** (`runner_terminal_frames_no_update`, V022's argument), with no delete trigger for V024's reason: the workspace cascades. Both references are composite with `organization_id`. `(job_id)` is indexed, partial, for *how many times was this build finished?* |
| `onboarding_state` | `V067` | The onboarding wizard's memory per repository ([#380](https://github.com/NobuData/ouroboros/issues/380), BA.1, decision **O1**) — `repo_ref`, `selected_template`, `picked_ticket_id`, `dismissed`, `completed_at`, `bypassed_at` (V070, [#385](https://github.com/NobuData/ouroboros/issues/385) — the import-skip), and `protected_paths_edited_at` (V105, [#391](https://github.com/NobuData/ouroboros/issues/391) — a person saved the protected-path list, so scans stop suggesting) | one row per `(organization_id, repo_ref)`; **no step-status column** — step states are derived on read by BB.2 ([#385](https://github.com/NobuData/ouroboros/issues/385)) from `ticket_sources`, `github_repos`, `workflows` (template provenance) and `queue_items`/`runs`; `repo_ref` is `owner/name` (`ouroboros.repo_ref` domain); the template is a slug; the picked ticket is a canonical ticket of the same workspace (`onboarding_state_ticket_in_organization`), set null when deleted; `ouroboros_app` may not delete |
| `repo_detection_scans` | `V067` | One scan of a repository by the detection service ([#380](https://github.com/NobuData/ouroboros/issues/380), decision **O2**) — `scan_seq`, `scanned_at`, `duration_ms` (the card's `scanned in 38s`), `pack_versions`, `probe_budget_used` | `(organization_id, repo_ref, scan_seq)` unique, from 1 — a re-scan is a new row, never an overwrite; `duration_ms` ≥ 0; `ouroboros_app` may insert and select only |
| `repo_detections` | `V067` | One card row of one scan ([#380](https://github.com/NobuData/ouroboros/issues/380)) — `row_key`, `verdict`, `value` (the printed line), `evidence`, `label` | `row_key` is `language\|build\|devcontainer\|tests\|protected_paths\|conventions` or `custom:<name>`; `verdict` is `ok\|warn\|missing`; `label` is `detected\|measured`; one row per key per scan; belongs to a scan of the same workspace (composite key, cascade); `evidence` is an object; `ouroboros_app` may update only `verdict`, `value`, `evidence` and `label` |
| `repo_detections_latest` | `V067` | The card's read path — every row of each repository's newest scan, with `scanned_at`, `duration_ms` and `pack_versions` | a view |
| `protected_path_policies` | `V067` | Globs a change may not touch, per repository ([#380](https://github.com/NobuData/ouroboros/issues/380)) — `path_glob`, `source` | `(organization_id, repo_ref, path_glob)` unique; relative, forward slashes, no `..`; `source` is `suggested\|edited` and an edited row never returns to `suggested` (`protected_path_policies_provenance`); read by AP.3's `allowed_paths` check; absorbed into the org policy document by BQ.1 (#480) |
| `workflow_templates` | `V068` | The onboarding tiles as product data ([#381](https://github.com/NobuData/ouroboros/issues/381), BA.2, decision **O4**) — `slug`, `version`, `name`, `description`, `stage_dots`, `effort_range`, `caption`, `definition` (a WF-P.2 document), `tier`, `unlock_rule`, `sort_order` | `organization_id` null is a global, shipped row; an organization's row of the same slug shadows it (`workflow_templates_for(org)`); `(organization_id, slug, version)` unique with nulls not distinct; versions dense from 1 per `(organization, slug)` (`workflow_templates_next_version`); **immutable** (`workflow_templates_immutable`); `tier` is `starter\|advanced` and an advanced row carries `unlock_rule` `{"merged_loops_gte": N ≥ 1}` while a starter row carries none; `effort_range` ⊆ `xs\|s\|m\|l\|xl`; `caption` has no digit or `%` (**O8**); every global `definition` is validated against the DSL schema in ci/db; `ouroboros_app` may select and insert only |
| `skills` | `V069` | Mockup 14's skills card ([#405](https://github.com/NobuData/ouroboros/issues/405), BE.1, decision **K1**) — `slug`, `name`, `description`, `scope`, `repo_ref`, `workflow_id`, `enabled`, `required`, `draft`, `origin`, `current_version` | `slug` unique per organization (`skills_organization_slug_key`); `scope` is `org\|repo\|workflow` and `skills_scope_referent` holds a repo scope to a `repo_ref` and a workflow scope to a `workflow_id` (composite key to a workflow of the same workspace, cascading); `skills_required_enabled` refuses `required AND NOT enabled` and `skills_required_not_draft` a required draft; `draft` rows are never injected (context assembly); `origin` is `authored\|imported\|generated` — generated rows are rebuilt by #415; `current_version` points at a published version of this skill (`skills_current_version_fk`); **no usage column** — usage is #406's injection records; `ouroboros_app` has full DML |
| `skill_versions` | `V069` | A skill's version history plus its one draft ([#405](https://github.com/NobuData/ouroboros/issues/405)) — `version`, `body` (markdown), `frontmatter`, `published_at`, `published_by`, `change_note` | `V029`'s model: `version` null is the draft (one per skill, `skill_versions_one_draft_idx`), dense from 1 (`skill_versions_next_version`), **immutable once published** (`skill_versions_no_update`, the publisher set-null excepted); a published body is non-blank; `frontmatter` is typed by `skill_frontmatter_typed` — keys `name`, `description`, `scope`, `triggers`, `load` (`always\|on_trigger`, which needs triggers) and `provenance` (`{source, section?}`); `ouroboros_app` may not delete |
| `facts` | `V071` | Mockup 14's *Learned by the loop* card ([#406](https://github.com/NobuData/ouroboros/issues/406), BE.2, decisions **K3**/**K4**) — `repo_ref`, `text`, `status`, `proposer`, `provenance`, `confirmed_by`, `confirmed_at`, `expired_reason`, `previous_use_count`, `relearned_from_fact_id`, `status_changed_by`, `status_reason` | born `proposed`; `facts_legal_transition` allows only `proposed→confirmed\|rejected`, `confirmed→stale`, `stale→expired\|confirmed`, and `confirmed`/`rejected`/`expired` need `status_changed_by` (`facts_transition_actor`); `proposer` is `manual\|correction_note\|waiver\|steer\|import\|llm`; `provenance` is typed by `fact_provenance_typed` and its run/PR/ticket refs — since `V074` also classification/waiver/steer/run_stage/gate/person — resolve in-workspace (`facts_provenance_resolves`); `confirmed_at` exactly while confirmed/stale/expired; `expired_reason` and `previous_use_count` exactly when expired, and an expired row is frozen (`facts_expired_frozen`); re-learn names an expired fact of the same workspace (`facts_relearn_from_expired`); `ouroboros_app` may not delete |
| `fact_transitions` | `V071` | Every fact creation and status move ([#406](https://github.com/NobuData/ouroboros/issues/406)) — `from_status`, `to_status`, `actor_id`, `reason`, `at` | written only by the `security definer` `fact_transitions_record()` trigger; append-only (`fact_transitions_no_update`, the actor set-null excepted); `ouroboros_app` may only select |
| `fact_suppressions` | `V074` | A fact candidate a proposer did not propose ([#412](https://github.com/NobuData/ouroboros/issues/412), BF.3, decision **K5**) — `repo_ref`, `proposer`, `proposer_version`, `text`, `normalized_text`, `matched_fact_id`, `provenance`, `source_key`, `created_at` | `proposer` is `correction_note\|waiver\|steer\|import\|llm` (never `manual`); `matched_fact_id` is a fact of the same workspace in any status (composite FK, cascade); `provenance` typed and resolved as a fact's; one row per `(organization_id, source_key, matched_fact_id)`; append-only (`fact_suppressions_no_update`); `ouroboros_app` may select and insert only |
| `org_policies` | `V075`, `V092` | The workspace's **dry-run** policy ([#382](https://github.com/NobuData/ouroboros/issues/382), BA.3, decision **O3**) and, since V092, the policy document's **handle** ([#480](https://github.com/NobuData/ouroboros/issues/480)) — `dry_run`, `updated_by`, `created_at`, `updated_at`, `current_version` | one row per organization, as a primary key, which the onboarding default (`on conflict do update … where dry_run is null`) and the flip (`on conflict do update`) both conflict on; **never answered** is no row or `dry_run` null (a handle a publish created) — read through `org_policies_effective`, which reads both as `false`; `dry_run` defaults `true`; `updated_by` references `"user"` and sets null rather than cascading; `current_version` is null until the first publish, then only ever the newest version (`org_policies_current_is_latest`, `org_policies_current_version_fk`) |
| `decision_kinds` | `V093` | Versioned decision-kind declarations ([#457](https://github.com/NobuData/ouroboros/issues/457), BM.1, decision **X1**) — `kind_id`, `version`, `severity_default`, `question_template`, `why_template`, `payload_schema`, `actions`, `resolution_semantics`, `ref_shape`, `escalation_window`, `merge_class`, `created_at` | `(kind_id, version)` primary key, dense from 1 (`decision_kinds_next_version`); **immutable** (`decision_kinds_immutable`); kind ids from the vocabulary or `custom:<slug>`; template slots name required scalar facts; `payload_schema` a closed, fully enforced JSON Schema subset; actions, resolution semantics and ref shape each CHECKed; `merge_approval` ⇒ merge-class ⇒ never auto-resolvable, and no later version loosens either (`decision_kinds_no_loosening`); newest version per kind read through `decision_kinds_current`; three rows ship in the migration |
| `decision_items` | `V093`, `V133`, `V135` | Typed decision items ([#457](https://github.com/NobuData/ouroboros/issues/457), BM.1, decision **X2**) — `organization_id`, `kind_id`, `kind_version`, `payload`, `severity`, `status`, `refs`, `emitted_by`, `source_ref`, `idempotency_key` (generated), `created_at`, `updated_at` | `(kind_id, kind_version)` references a declaration, pinned for life (`decision_items_pinned`); `payload` conforms to that version's schema at write time; `refs` typed `{type: run\|pr\|ticket\|path, id, label}`, required types present, each resolving in the item's own workspace (`decision_ref_resolves`, definer); `severity` `err\|warn\|info` defaulting from the kind; `status` `open\|snoozed\|resolved\|expired`; `(organization_id, idempotency_key)` unique; indexed for the queue, the open-count pill and GIN reverse lookup; rendered through `decision_items_rendered`; filed through `decision_item_emit`; cascades with its workspace; `V095` adds `snoozed_until`, `snoozed_by`, `snooze_reason` — set exactly while `snoozed` (`decision_items_snooze_complete`) — and `resolved` exactly when a resolution exists (`decision_items_resolution_agrees`, deferred); `V133` adds `short_seq` — the `231` of `q-231` ([#537](https://github.com/NobuData/ouroboros/issues/537)): per workspace from 1, assigned on insert (`decision_items_short_seq_allocate`, never supplied), fixed (`decision_items_short_seq_fixed`), `> 0`, `(organization_id, short_seq)` unique; `V135` adds `escalated_at` — when the item's escalation timer fired ([#538](https://github.com/NobuData/ouroboros/issues/538)): stamped once by `decision_escalation_fire`, never moved or cleared (`decision_items_escalated_at_fixed`), null for an item that never escalated; leaving `open` cancels the item's pending timer (`decision_items_cancel_escalation`) |
| `run_blocks` | `V095` | How long a run sat blocked on a decision item ([#458](https://github.com/NobuData/ouroboros/issues/458), BM.2) — `decision_item_id`, `run_id`, `blocked_at`, `unblocked_at` | item and run of the row's own workspace (composite FKs, cascade); the run is one of the item's run refs (`run_blocks_item_names_run`); one per `(decision_item_id, run_id)`; `unblocked_at` after `blocked_at`, set once, nothing else moves (`run_blocks_close_once`); a late block refreshes its resolution's `loop_wait` |
| `decision_resolutions` | `V095` | How each decision item was answered ([#458](https://github.com/NobuData/ouroboros/issues/458), BM.2, decision **X4**) — `item_id`, `action_id`, `resolver`, `resolved_by_user`, `resolved_by_policy`, `channel`, `note`, `outcome`, `resolved_at`, `answer_latency`, `loop_wait` | `item_id` primary key (one answer per item); `resolver` `human\|policy` naming exactly its resolver (`decision_resolutions_resolver_class`, `decision_resolutions_human_named`); the action answers the pinned kind and carries a note iff it takes one; a policy answers only an `auto_resolvable` kind; only an open or snoozed item is answered, and answering resolves it; `channel` `web\|email\|github\|slack\|push\|api`; `answer_latency` and `loop_wait` computed (`decision_loop_wait`), the wait null rather than zero; immutable but for the person's set-null and a recomputed wait; read by `decision_metrics_weekly` and `decision_metrics_weekly_by_kind`; since `V097` the out-of-band closure — action `source_resolved` by policy `source_resolved`, no note, written by `decision_item_source_resolve` — closes any kind and is left out of the metrics |
| `decision_action_attempts` | `V099` | Every press of a decision card's action ([#462](https://github.com/NobuData/ouroboros/issues/462), BN.2, decision **X3**) — `item_id`, `action_id`, `actor_id`, `channel`, `idempotency_key`, `status`, `outcome`, `error_code`, `error_message`, `error_status`, `started_at`, `finished_at` | `(item_id, organization_id)` references its item; `(item_id, idempotency_key)` unique; at most one `running` per item (`decision_action_attempts_one_running`); written `running` naming its person; `succeeded` carries an object `outcome` and no error, `failed` an error code, sentence and 4xx/5xx status and no outcome (`decision_action_attempts_status_shape`); a finished attempt is immutable but for the person's set-null (`decision_action_attempts_history`); `channel` `web\|email\|github\|slack\|push\|api`; cascades with its item and workspace |
| `action_token_keys` | `V100` | The HMAC keys action-token hashes are taken under ([#463](https://github.com/NobuData/ouroboros/issues/463), BN.3) — `key_ref`, `organization_id`, `sealed_key`, `created_at`, `retired_at` | `key_ref` in V096's `hash_key_ref` grammar; `sealed_key` a vault envelope, `ouro.v1.…` (`action_token_keys_sealed_key_envelope` — never key material); one live (`retired_at is null`) key per workspace (`action_token_keys_one_live`); cascades with its workspace |
| `decision_channel_mirrors` | `V100` | One PR comment per decision item ([#463](https://github.com/NobuData/ouroboros/issues/463), BN.3, decision **X5**) — `item_id`, `revision`, `shown_revision`, `pr_id`, `comment_id`, `comment_url`, `skip_reason`, `last_error`, `attempts` | keyed by item; `shown_revision` between 1 and `revision` and only with a `comment_id`; a `skip_reason` (`no_pr`\|`no_comment_surface`) only without one; `last_error` trimmed and ≤ 500; cascades with its item and workspace |
| `notification_preferences` | `V100` | A person's decision-mail preferences in one workspace ([#463](https://github.com/NobuData/ouroboros/issues/463), BN.3) — `digest_enabled`, `digest_time` (UTC), `instant_severity`, `muted_kinds` | keyed by (workspace, person); `digest_time` to the minute; `instant_severity` `err`\|`off`; at most 64 non-null mutes; defaults digest off at 09:00, instant `err`, nothing muted |
| `decision_mail_sends` | `V100` | Every decision mail ([#463](https://github.com/NobuData/ouroboros/issues/463), BN.3) — `user_id`, `recipient`, `kind`, `item_id`, `slot_at`, `attempt`, `message_id`, `status`, `error`, `claimed_at`, `settled_at` | one instant claim per (workspace, person, item, attempt) and one digest claim per (workspace, person, slot, attempt); an instant names its item and no slot, a digest its slot and no item; `claimed` → `sent` \| `failed` with an error; the address outlives the person |
| `decision_snooze_events` | `V095` | The snooze audit trail ([#458](https://github.com/NobuData/ouroboros/issues/458), decision **X6**) — `scope`, `item_id`, `items`, `actor`, `until`, `reason`, `created_at` | `scope` `item` (exactly its item) or `all` (no item, the items it caught); `until` after `created_at`; written by `decision_item_snooze` and `decision_items_snooze_all`; `ouroboros_app` may select and insert only |
| `guardrail_exceptions` | `V096` | Allow-once guardrail exceptions ([#459](https://github.com/NobuData/ouroboros/issues/459), BM.3, decision **X3**) — `run_id`, `path_glob`, `granted_by`, `granted_via`, `expires_at`, `used_at`, `used_by_evaluation`, `revoked_at`, `revoked_by` | run and decision item of the row's own workspace (composite FKs, cascade); the item is about the run; `path_glob` repository-relative with no `**`; `expires_at` after `created_at` and within the workspace's `guardrail_exception_max_ttl_minutes` (read through the definer `decision_ttl_settings`); consumed once, with the `allowed_paths` evaluation of its own run (`guardrail_exception_consume`); revocable before use, never after; otherwise fixed (`guardrail_exceptions_history`); live grants read through `guardrail_exceptions_live` |
| `action_tokens` | `V096` | Single-use action tokens ([#459](https://github.com/NobuData/ouroboros/issues/459), decision **X5**) — `item_id`, `action_id`, `user_id`, `token_hash`, `hash_algorithm`, `hash_key_ref`, `channel`, `requires_confirm`, `expires_at`, `used_at`, `revoked_at`, `revoke_reason` | **hash only** — `token_hash` is 64 hex characters, unique, and no column or function takes the token (`tests/action-tokens.test.sh`); one live token per `(item_id, action_id, user_id)` (`action_tokens_live_key`), minted through `action_token_mint` which supersedes; the action answers the item's kind; lifetime bounded by `action_token_ttl_minutes`; `requires_confirm` = the kind's `merge_class`, never the caller's; revoked as `item_closed` when the item is resolved or expires; spent by `action_token_use`; states read through `action_tokens_state` |
| `org_policy_versions` | `V092` | Every published version of the org-policy document ([#480](https://github.com/NobuData/ouroboros/issues/480), BQ.1) — `version`, `document`, `published_by`, `published_at`, `change_note` | `(organization_id, version)` primary key, dense from 1 (`org_policy_versions_next_version`); **immutable** — `UPDATE`/`DELETE` refused for every role except the publisher's set-null and the workspace's cascade (`org_policy_versions_immutable`); `document` rule ids are the five or `custom:<slug>`, all five present, each `{enabled: boolean, conditions: object}`, spend caps positive integer cents; grammar in [`schemas/org-policy/v1.json`](../schemas/org-policy/v1.json); written through `org_policy_publish` |
| `metric_definitions` | `V076`, `V078` | The Insights methodology registry ([#432](https://github.com/NobuData/ouroboros/issues/432), BI.1, decision **I1**) — `metric_id`, `family`, `title`, `formula_text`, `source_planes`, `caveats`, `unit`, `is_rate`, `version`, `proxy`, `aggregation` (`sum\|ratio\|median`, #433), `dimension_kind` | ships its first 11 rows in the migration; `unit` is `count\|pct\|duration_ms\|cents\|tokens` and every `pct` is a rate; formula text, caveats and a non-empty `source_planes` are required; a change to `formula_text`, `source_planes`, `unit`, `is_rate` or `proxy` must raise `version`, which never decreases (`metric_definitions_version_guard`); `V086` ([#510](https://github.com/NobuData/ouroboros/issues/510)) adds `build_duration` (its own family, a median per `job_label`, a new dimension kind); `ouroboros_app` may only select |
| `metric_daily` | `V076`, `V078`, `V154` | The Insights daily grain ([#432](https://github.com/NobuData/ouroboros/issues/432), [#433](https://github.com/NobuData/ouroboros/issues/433), decision **I2**) — `repo_ref` (null = org-level), `metric_id`, `is_rate`, `dimension` (`''` = none), `day`, `value`, `numerator`, `denominator`, `meta`, `origin`, `population`, `computed_at` | unique nulls not distinct on `(organization_id, repo_ref, metric_id, dimension, origin, day)` — origins are never summed into one row (`V154`, [#1315](https://github.com/NobuData/ouroboros/issues/1315)); `population` ≥ 0; `metric_daily_shape_guard` holds the dimension to the definition's `dimension_kind`, and a median row to ascending `meta.samples` whose median is `value`; `(metric_id, is_rate)` is a foreign key to the registry, and `numerator`/`denominator` are required exactly on rate rows (`metric_daily_rate_components`); `value` ≥ 0; `meta` is an object; BRIN on `day`; cascades with the workspace |
| `metric_rollup_state` | `V076` | Rollup bookkeeping per (workspace, metric family) ([#432](https://github.com/NobuData/ouroboros/issues/432)) — `last_filled_day`, `backfill_cursor`, `backfill_until`, `last_run_status`, `last_run_at`, `last_error` | cursor and end are set and cleared together and the cursor never passes the end; status is `running\|succeeded\|failed` and stamped; `last_error` only on a failed run; `ouroboros_app` may not delete |
| `intervention_events` | `V079` | Every moment a person stepped into a loop ([#434](https://github.com/NobuData/ouroboros/issues/434), decision **I5**) — `run_id`, `source`, `source_ref`, `detected_at`, `signals`, `cause`, `cause_origin`, `rule_id`, `rule_version` | unique on `(source, source_ref)`; `source` is `needs_human_run\|classification\|waiver\|policy_gate\|guardrail\|vote_block`, `cause` is `infra_rig\|ambiguous_ticket\|policy_gate\|model_disagreement\|other`; a rule-origin cause is always recomputed from the signals by `intervention_events_apply_rules`, a human cause needs an override row from the same transaction and never returns to `rule`; source, ref and run are frozen; cascades with the run and the workspace |
| `intervention_cause_rules` | `V079` | The declarative, versioned cause mapping ([#434](https://github.com/NobuData/ouroboros/issues/434)) — `rule_id`, `version`, `priority`, `source`, `signal`, `cause`, `description` | lowest matching priority wins; a catch-all rule must map to `other`; signals are a closed vocabulary; a change to priority, source, signal or cause must raise `version` (`intervention_cause_rules_version_guard`); `ouroboros_app` may only select |
| `analysis_schedules` | `V080` | The Build Analyzer's schedule and budgets ([#506](https://github.com/NobuData/ouroboros/issues/506), BU.1, decision **A7**) — `repo_ref`, `enabled`, `weekly_enabled`, `weekly_day`, `weekly_time`, `every_n_builds`, `build_counter`, `max_builds`, `max_log_lines`, `compute_ceiling_seconds`, `updated_by` | unique on `(organization_id, repo_ref)`; weekly needs an ISO day (1–7) and a UTC time, kept when turned off; `every_n_builds` null = off, ≥ 1 otherwise; `build_counter` ≥ 0 and independent of the threshold; budgets ≥ 1 with defaults; `updated_by` sets null; cascades with the workspace |
| `analysis_runs` | `V080`, `V155` | One analysis — the meta strip's row ([#506](https://github.com/NobuData/ouroboros/issues/506), decisions **A2/A3**) — `repo_ref`, `trigger`, `schedule_id`, `status`, `corpus_manifest`, `analyzer_set`, `started_at`, `finished_at`, `compute_seconds`, `llm_cost_cents`, `confidence_note`, `failure_reason`, `origin` | `trigger` is `manual\|weekly\|every_n_builds`, `status` `running\|complete\|failed\|budget_exceeded`; `origin` is `live\|simulated\|seeded` — the one origin the run read (`V155`, [#2022](https://github.com/NobuData/ouroboros/issues/2022)); at most one `running` row per `(organization_id, repo_ref, origin)` (`analysis_runs_one_running`, partial unique); `corpus_manifest` and `analyzer_set` checked against their contracts, the manifest required on `complete` and `budget_exceeded`; `finished_at` exactly on terminal rows; `failure_reason` exactly on `failed` and `budget_exceeded`; `confidence_note` required on `complete`; `llm_cost_cents` only with an `llm` analyzer; terminal statuses never change (`analysis_runs_status_guard`); `V086` ([#510](https://github.com/NobuData/ouroboros/issues/510)) adds `phase` (`assembling\|analyzing\|composing`, forward-only) and per-analyzer `progress` (`analysis_progress_valid()`), both frozen once terminal (`analysis_runs_progress_guard`); the schedule is the run's own repo's (composite FK, set null); cascades with the workspace; `ouroboros_app` may not delete |
| `analysis_findings` | `V081` | One analyzer's output for one subject in one run ([#507](https://github.com/NobuData/ouroboros/issues/507), BU.2, decision **A1**) — `run_id`, `repo_ref`, `analyzer`, `analyzer_version`, `finding_type`, `subject_key`, `identity_key` (generated), `data`, `evidence_refs`, `confidence`, `confidence_basis` | `finding_type` is the seven families or `custom:*`; `data` held to its type (`analysis_finding_data_valid`); `evidence_refs` a non-empty list of distinct `{kind, id}` that resolve in the workspace when written, and every ref `data` cites is listed; `confidence` 0–100 with a `{method, sample_size, effect_size, stability}` basis; written only into a `running` run by an analyzer in its `analyzer_set`; unique on `(run_id, identity_key)`; never revised; cascades with the run; `ouroboros_app` may select and insert only |
| `workspace_lifecycle` | `V090` | The organization state ([#489](https://github.com/NobuData/ouroboros/issues/489), BR.5) — `state`, `changed_by`, `changed_at`, `purge_after` | `state` is `active\|paused\|pending_delete`; no row is `active`; `purge_after` non-null exactly while `pending_delete` (`workspace_lifecycle_purge_after_iff_pending`); cascades with the workspace; `workspace_lifecycle_due_idx` is the purge sweep's read |
| `webhook_outbox` | `V090`, `V098` | Events awaiting outbound webhook delivery ([#489](https://github.com/NobuData/ouroboros/issues/489) as `audit_event_outbox`; renamed and widened by BR.3, [#487](https://github.com/NobuData/ouroboros/issues/487)) — `event_type`, `payload`, `occurred_at`, `dispatched_at` | `event_type` is `audit.<family>.<event>` or `decision\|run\|pr.<event>`; `payload` an object; **no foreign key** to `organization`, so `audit.workspace.purged` survives the purge |
| `workspace_tombstones` | `V090`, `V104` | The progress and completion record of a workspace purge ([#489](https://github.com/NobuData/ouroboros/issues/489), [#490](https://github.com/NobuData/ouroboros/issues/490)) — name, slug, who asked when, `started_at`, `purged_at` (null while in progress), `dek_versions_destroyed` (counted before the shred), `artifacts_deleted`, `rows_remaining` | Keyed by the purged workspace's id with no foreign key; counts non-negative; `purged_at ≥ started_at`; a completed tombstone is immutable (trigger); `ouroboros_app` may select, insert and update |
| `member_capabilities` | `V091` | Explicit per-member capabilities ([#485](https://github.com/NobuData/ouroboros/issues/485), BR.1) — `member_id`, `can_approve_loops`, `updated_by`, `updated_at` | One row per member (primary key); no row means the role default; cascades with the membership and the workspace |
| `service_accounts` | `V091` | Non-human principals ([#485](https://github.com/NobuData/ouroboros/issues/485)) — `name`, `scopes`, `created_by`, `disabled_at` | `name` unique per workspace and `^[a-z][a-z0-9-]{1,38}[a-z0-9]$`; `scopes` an array within `["api.read", "farm.submit"]` (`service_accounts_scopes_registered`) |
| `retention_policies` | `V094` | How long each class of a workspace's data is kept ([#484](https://github.com/NobuData/ouroboros/issues/484), schema for BQ.3 [#482](https://github.com/NobuData/ouroboros/issues/482)) — `data_class`, `days`, `updated_by`, `updated_at` | `(organization_id, data_class)` primary key; class `transcripts\|build_logs\|artifacts\|audit` or `custom:<slug>`; `days` at least 90 for audit and 7 otherwise (`retention_policies_days_floor`); at most 365 for the loop classes and 3650 for audit and `custom:*` (`retention_policies_days_ceiling`, `V101`) |
| `webhook_endpoints` | `V094`, `V098` | Outbound webhook endpoints ([#484](https://github.com/NobuData/ouroboros/issues/484), schema for BR.3 [#487](https://github.com/NobuData/ouroboros/issues/487)) — `name`, `url`, `hmac_key_sealed`, `event_families`, `siem`, `active`, `description`, `registry_version` | `url` https with no user-info; `hmac_key_sealed` an AD.1 envelope, the only key column; `event_families` 1–64 family wildcards (`audit.* decision.* run.* pr.*`) or exact event types (V098); `siem` ⇒ subscribes to `audit.*`, at most one per workspace (`webhook_endpoints_one_siem_idx`) |
| `webhook_deliveries` | `V094`, `V098` | The delivery log, one row per attempt ([#484](https://github.com/NobuData/ouroboros/issues/484)) — `event_type`, `event_id`, `attempt`, `status`, `response_code`, `latency_ms`, `response_excerpt`, `attempted_at`, `delivery_key`, `next_attempt_at`, `error` | `(endpoint_id, organization_id)` references its endpoint; `event_type` `family.event` or `ping`, of a family the endpoint subscribes to (`webhook_deliveries_family_subscribed`); `status` `pending\|succeeded\|failed\|dead_lettered` agreeing with the response code; excerpt at most 1024 characters; `next_attempt_at` present exactly while pending; one pending attempt per `delivery_key`, attempt numbers unique per key; `error` at most 512 characters |
| `notification_routes` | `V094`, `V130` | Org-level notification routes ([#484](https://github.com/NobuData/ouroboros/issues/484), schema for BR.4 [#488](https://github.com/NobuData/ouroboros/issues/488)) — `kind`, `channel`, `config`, `enabled`, and since `V130` ([#531](https://github.com/NobuData/ouroboros/issues/531)) `chat_channel_id` and `dm_on_call` | `(organization_id, kind)` primary key; kind `needs_you_dm\|daily_digest\|loop_failures\|weekly_insights` or `custom:<slug>`; channel `email\|slack\|pagerduty`; config only `time` (HH:MM), `weekday`, `recipients`; read through `notification_routes_effective`, which derives `locked`, `locked_reason` and `delivering`; only a Slack route carries a chat target, an enabled one resolves to a channel, the on-call DM or `needs_you_dm`, and the channel is the route's own workspace's and platform's (deferred, no action) |
| `chat_connections` | `V130` | An installed chat workspace ([#531](https://github.com/NobuData/ouroboros/issues/531), BY.1) — `platform`, `workspace_id`, `workspace_name`, `bot_token_sealed`, `bot_user_id`, `install_meta`, `status`, `status_detail`, `installed_by`, `installed_at`, `last_verified_at` | platform `slack\|teams` (teams reserved, inert); one row per `(organization_id, platform, workspace_id)`; `bot_token_sealed` is the vault's envelope by CHECK, required while active and in no view — read paths select `chat_connections_public`; status `active\|revoked\|error` with `status_detail` null exactly when active; `chat_connections_one_active_slack` allows one active Slack connection per workspace; cascades with the workspace; `ouroboros_app` may select, insert and update — never delete |
| `chat_channels` | `V130` | A connection's channels ([#531](https://github.com/NobuData/ouroboros/issues/531), BY.1) — `channel_id`, `channel_name`, `is_private`, `joined`, `joined_at`, `member_count`, `purpose_tag`, `archived` | unique per `(connection_id, channel_id)`; the name is stored without `#` and nothing is keyed on it; `joined` requires `joined_at` and is independent of `archived`; `organization_id` and `platform` are the connection's by composite foreign key; cascades with the connection, unless a route targets it; before a row is deleted its console commands are released — `chat_commands.channel_id` set null, the rows kept (`chat_channels_release_console_commands`, `V137`); `ouroboros_app` may select, insert and update |
| `chat_messages` | `V131` | What was published to a chat channel ([#532](https://github.com/NobuData/ouroboros/issues/532), BY.2) — `platform_ts`, `platform_message_id`, `kind`, `card_kind`, `decision_item_id`, `refs`, `facts`, `state`, `outcome`, `resolved_by`, `resolved_at`, `payload_digest`, `dedupe_bucket`, `thread_ts`, `escalated_at`, `posted_at`, `edited_at` | kind `decision_card\|event_card\|command_reply\|system_line`; an event card's `card_kind` is `loop_finished\|build_green\|build_failed\|digest`, a decision card's is its item's kind by foreign key; `refs` is BM.1's typed list and resolves in the workspace; only a decision card has a `state` (`open\|resolved`, resolved carrying outcome and time); `platform_ts` unique per channel once set; unique `(channel_id, payload_digest, dedupe_bucket)` — the hourly dedupe; one open decision card per `(channel_id, decision_item_id)`; retention class `custom:chat-messages`; `ouroboros_app` may select, insert and update — never delete |
| `chat_commands` | `V131`, `V132`, `V136`, `V137` | Every `/ouro` command invoked ([#532](https://github.com/NobuData/ouroboros/issues/532), BY.2) — `connection_id` (nullable since `V136`), `channel_id`, `invoker_link_id`, `invoker_user_id`, `platform_user_id`, `surface`, `command`, `args`, `raw_text`, `outcome`, `result_ref`, `reply`, `settled_reply`, `error_detail`, `audit_event_id`, `invoked_at`, `completed_at` | surface `slack\|console` — since `V136` ([#539](https://github.com/NobuData/ouroboros/issues/539), BZ.5) a Slack command has its connection and platform user, and a console command has no connection, platform user or identity link (`chat_commands_surface_shape`); since `V137` ([#542](https://github.com/NobuData/ouroboros/issues/542), CA.2) a console command may name the `channel_id` it was typed under in the channel mirror, any command's channel is one of its own workspace's (`chat_commands_channel_organization_fk`), and a channel's console commands are released (`channel_id` set null, row kept) before the channel is deleted (`chat_channels_release_console_commands`); `reply` (`V137`) is what a command said at once, `{text, link?: {label, url}}` with a non-empty string `text` (`chat_commands_reply_shape`), null when nothing is recorded; `organization_id` references the workspace and cascades (`chat_commands_organization_fk`, `V136`), so a console command goes with its workspace while a Slack one also goes with its connection; `invoker_user_id` (`V136`) is the person the command acted as — the session's person in the console, the link's person in Slack, null for an unlinked attempt — set null when the person is deleted and indexed per `(organization_id, invoker_user_id, invoked_at desc)`; `settled_reply` (`V136`) is what an asynchronous command finally said, `{text, link?: {label, url}}` with a non-empty string `text` (`chat_commands_settled_reply_shape`), only on a completed command (`chat_commands_settled_reply_when_complete`); outcome `ok\|error\|denied\|unlinked\|async_pending`, `completed_at` null exactly while pending, `error_detail` required for `error`; `unlinked` has no `invoker_link_id` and keeps `platform_user_id`; `invoker_link_id` is a link of the command's own connection (`V132`, deferred); a Slack command's channel is one of its connection's; `audit_event_id` set null on purge; retention class `custom:chat-commands`, never cut before messages; `ouroboros_app` may select, insert and update — never delete |
| `chat_identity_links` | `V132` | A platform user is a member ([#533](https://github.com/NobuData/ouroboros/issues/533), BY.3) — `connection_id`, `platform_user_id`, `member_id`, `user_id`, `state`, `verified_via`, `display_name_cache`, `link_token_hash`, `expires_at`, `linked_at`, `revoked_at`, `revoked_by` | state `linked\|pending\|revoked`; verified_via `oauth_session\|email_match_confirmed\|admin_assigned`, never null when linked; unique `(connection_id, platform_user_id)` and `(connection_id, member_id)` among non-revoked rows; pending holds a SHA-256 token hash and an expiry, cleared on leaving pending; revoked is final and kept; the member is the link's own workspace's and `user_id` is copied from it; a removed member's links are revoked by trigger; `ouroboros_app` may select, insert and update — never delete |
| `on_call_assignments` | `V132` | The human escalations DM ([#533](https://github.com/NobuData/ouroboros/issues/533), BY.3) — `member_id`, `scope`, `active`, `assigned_by`, `assigned_at` | one active row per `(organization_id, scope)`; scope an open slug, default `decisions`; activation requires a linked identity on the workspace's active Slack connection; stood down when that link is revoked or the member leaves; cascades with the workspace; `ouroboros_app` may select, insert and update — never delete |
| `chat_outbox` | `V134` | What is about to be published to a chat channel or DM ([#536](https://github.com/NobuData/ouroboros/issues/536), BZ.2) — `connection_id`, `channel_id` \| `dm_platform_user_id`, `operation`, `message_kind`, `card_kind`, `decision_item_id`, `subject`, `route_kind`, `dedupe_key`, `status`, `attempts`, `next_attempt_at`, `last_error`, `message_id`, `settled_at` | exactly one target; operation `post\|update` (an update is a decision card's and names its message); message kind `decision_card\|event_card\|system_line`, an event card one of the four families; `dedupe_key` a SHA-256, unique per channel and per (connection, DM user); status `pending\|sent\|absorbed\|skipped\|dead_lettered` with `next_attempt_at` set exactly while pending and `settled_at` exactly when not; a dead letter carries `last_error`; cascades with its connection, channel, decision and message; `ouroboros_app` may select, insert, update and delete |
| `decision_escalation_timers` | `V135` | The escalation timer of a decision item ([#538](https://github.com/NobuData/ouroboros/issues/538), BZ.4) — `decision_item_id`, `kind_id`, `escalation_window`, `started_at`, `due_at`, `fired_at`, `cancelled_at`, `cancel_reason` | one per item (`decision_escalation_timers_decision_item_key`), of the item's workspace and kind; `started_at` the item's filing instant, `due_at` that plus the window it copied (`> 0`, `due_at > started_at`); ends at most one way (`decision_escalation_timers_one_ending`), a cancellation carrying its reason `resolved\|snoozed\|withdrawn` (`decision_escalation_timers_cancel_explained`); a settled timer never changes and a pending one keeps its item, window and instants (`decision_escalation_timers_settled_fixed`); started by `decision_escalation_timer_start`, fired by `decision_escalation_fire`, cancelled by its item leaving `open`; pending rows indexed by `(due_at, id)`; goes with its decision item, and so with the workspace; `ouroboros_app` may select, insert and update — never delete |
| `decision_escalation_overrides` | `V135` | A workspace's own escalation window for a decision kind ([#538](https://github.com/NobuData/ouroboros/issues/538), BZ.4) — `kind_id`, `escalation_window`, `updated_by` | one row per `(organization_id, kind_id)`; window `> 0` and at most 7 days, a kind's own bounds; `kind_id` names a declared kind, every version of it (`decision_escalation_overrides_kind_known`); read by `decision_escalation_window` when a timer starts, so it moves no running timer; `updated_by` nulled when the person leaves; cascades with the workspace; `ouroboros_app` may select, insert, update and delete |
| `notification_route_sends` | `V103` | Every mail an org-level notification route sent ([#488](https://github.com/NobuData/ouroboros/issues/488), BR.4) — `kind`, `slot_at`, `recipient`, `attempt`, `message_id`, `status`, `error` | Unique `(organization_id, kind, slot_at, recipient, attempt)` so replicas never mail one address twice for a slot; kind `daily_digest\|weekly_insights`; status `claimed\|sent\|failed`, settled once (`sent` without an error, `failed` with one); no foreign key to the route, so re-binding a route does not rewrite what it sent |
| `service_tokens` | `V091` | Service account bearer tokens, **hash-only** ([#485](https://github.com/NobuData/ouroboros/issues/485)) — `token_hash`, `hint_sealed`, `last_used_at`, `revoked_at` | `token_hash` 64 hex and unique; `hint_sealed` an AD.1 envelope; one live token per account (`service_tokens_one_live_idx`); no column holds the token |
| `analysis_suggestions` | `V081` | A card or ticket draft ([#507](https://github.com/NobuData/ouroboros/issues/507), decision **A4**) — `repo_ref`, `kind`, `identity_key`, `last_run_id`, `title`, `evidence_line`, `confidence`, `impact`, `needs_spike`, `action_binding`, `status`, `resolved_by`, `resolved_at`, `resolution_reason`, `applied_event_id`, `draft_batch_id` | unique on `(organization_id, repo_ref, identity_key)`, the identity derived from the cited findings and checked at commit; `kind` `build_process\|workflow\|ticket_draft`; `impact` required except on ticket drafts, its `basis` mandatory, an `unquantified` basis needs `needs_spike`; planning is the plane of ticket drafts and spikes only, a workflow suggestion binds the workflow plane; born `open`; `applied` needs its `analysis_suggestion.applied` audit event (not a ticket draft or spike), `dismissed` an actor and a reason, `drafted` a same-workspace batch (ticket draft or spike); resolutions are terminal and frozen; `last_run_id` sets null; cascades with the workspace |
| `analysis_suggestion_findings` | `V081` | Which findings a suggestion cites ([#507](https://github.com/NobuData/ouroboros/issues/507)) — `suggestion_id`, `finding_id`, `organization_id`, `repo_ref` | many-to-many; both sides share one `(organization_id, repo_ref)` by composite keys; cascades with either side; `ouroboros_app` may select and insert only |
| `suggestion_measurements` | `V085` | What an applied suggestion predicted and what was measured ([#508](https://github.com/NobuData/ouroboros/issues/508), BU.3, decision **A6**) — `suggestion_id`, `repo_ref`, `applied_at`, `applied_by`, `target_metric`, `baseline`, `predicted`, `window_days`, `verdict_under_below`, `verdict_over_above`, `applied_on` and `window_ends_on` (generated), `measured`, `verdict`, `confounds`, `note`, `closed_at` | one per suggestion, which must be `applied`; `target_metric` is a `metric_definitions` id; `baseline` and `predicted` are write-once (`suggestion_measurements_prediction_frozen`) and the apply, metric, window and bands frozen with them; `window_days` and the bands default from the workspace's `analyzer_measurement_policy()` at insert; born `pending`; closes only after `window_ends_on`, with `measured.delta = measured.value − baseline.value` and the verdict `suggestion_measurement_verdict()` computes (`pending\|delivered\|under\|over\|confounded`); `confounds` entries are dated inside the window and resolve when recorded, and any entry forces `confounded`; `note` only on a closed row; a closed row is frozen; `applied_by` sets null; cascades with the suggestion; `ouroboros_app` may not delete |
| `analyzer_measurement_policies` | `V085` | How a workspace's applied suggestions are measured ([#508](https://github.com/NobuData/ouroboros/issues/508)) — `window_days`, `verdict_under_below`, `verdict_over_above`, `updated_by` | one row per workspace as a primary key, **absent while at the defaults** (14 days, 0.80 / 1.20) — read through `analyzer_measurement_policy()`, which answers either way; `window_days` 1–90; `0 < verdict_under_below ≤ 1 ≤ verdict_over_above`; copied onto each measurement at apply, so a change never reaches an open one; `updated_by` sets null; cascades with the workspace; `ouroboros_app` may not delete |
| `analyzer_calibration` | `V085` | The current calibration factor ([#508](https://github.com/NobuData/ouroboros/issues/508)) — `repo_ref`, `analyzer`, `impact_class`, `factor`, `sample_count` | primary key `(organization_id, repo_ref, analyzer, impact_class)`; no row means a factor of 1; `factor` and `sample_count` must equal the latest history row's at commit (`analyzer_calibration_traces`); written by `recalibrate_analyzer()`; cascades with the workspace; `ouroboros_app` may not delete |
| `analyzer_calibration_history` | `V085` | One row per factor update ([#508](https://github.com/NobuData/ouroboros/issues/508)) — `from_factor`, `to_factor`, `sample_count`, `measured_sum`, `predicted_sum`, `measurement_ids`, `added_measurement_ids` | `to_factor = round(measured_sum / predicted_sum, 4)`; the inputs are exactly the cell's measurements that closed `delivered`, `under` or `over` and their sums (`analyzer_calibration_history_inputs`); `from_factor` is the previous `to_factor` (1 for the first); at least one newly closed measurement; append-only; cascades with its cell; `ouroboros_app` may select and insert only |
| `intervention_overrides` | `V079` | The re-categorization audit ([#434](https://github.com/NobuData/ouroboros/issues/434)) — `event_id`, `actor_id`, `from_cause`, `to_cause`, `reason`, `created_at` | append-only; names its actor at insert (set null if the person is removed); starts from the event's current cause; changes it; requires a reason; cascades with the event |
| `insights_digest_subscriptions` | `V084` | Who asked for the weekly Insights email ([#440](https://github.com/NobuData/ouroboros/issues/440), decision **I9**) — `organization_id`, `user_id`, `created_at` | one row per (workspace, person) — the row is the consent; the app role may insert and delete, never update; cascades with the workspace and with the person |
| `insights_digest_schedules` | `V084` | A workspace's weekly digest slot — `weekly_day`, `weekly_time` (UTC), `updated_by` | one per workspace; `weekly_day` 1–7; whole minutes; `updated_by` set null if the person is removed |
| `insights_digest_runs` | `V084` | One digest run per (workspace, slot) — `slot_at`, `window_from`, `window_to`, `content_version`, `content`, `completed_at` | one run per slot; content, window and version arrive together and are set once; a run's slot never moves and a completion is never undone (`insights_digest_runs_guard`) |
| `insights_digest_sends` | `V084` | The digest's send audit — `run_id`, `user_id`, `recipient`, `attempt`, `status`, `message_id`, `unsubscribe_token_hash`, `error` | one row per (run, person, attempt); `claimed` → `sent` \| `failed` once, and nothing else changes but the person's set-null (`insights_digest_sends_guard`); a send's run is its workspace's; a token hash names one send; a failure says why |
| `fact_anchors` | `V071` | Why a fact can expire ([#406](https://github.com/NobuData/ouroboros/issues/406), **K4**) — `kind`, `value`, `last_checked_at` | `kind` is `path_glob\|dependency\|platform_version`; `(fact_id, kind, value)` unique; a `path_glob` is relative with no `..`; indexed `(kind, value)` for the staleness sweep, with `path_glob_matches(glob, path)` for a changed path set; a fact with none is never flagged |
| `context_injections` | `V071` | What context assembly actually injected ([#406](https://github.com/NobuData/ouroboros/issues/406)) — `consumer`, `estimate_id`, `run_stage_id`, `run_id`, `skill_version_ids`, `fact_ids`, `manifest_hash`, `injected_at` | `consumer` is `estimator` (estimate) \| `run_stage` (stage + its run) \| `playbook` (the launched run); arrays are sets; every fact is a confirmed fact and every skill version a published version of a non-draft skill of the workspace (`context_injections_resolves`); GIN-indexed arrays; append-only by trigger and grant — the sole source of every usage number |
| `playbooks` | `V072` | Mockup 14's playbooks card ([#407](https://github.com/NobuData/ouroboros/issues/407), BE.3, decision **K6**) — `name`, `description`, `workflow_id`, `workflow_version`, `skill_overrides`, `context_preset`, `source_run_id`, `issue_filter` | `name` unique per organization; `(workflow_id, workflow_version)` is a published version of a workflow of the same workspace (`playbooks_workflow_version_fk`, `playbooks_workflow_fk` cascading) — `not null`, so never head; `skill_overrides` `{enable?, disable?}` (disjoint uuid sets ≤ 64), `context_preset` `{steer_notes?, fact_ids?}` and `issue_filter` `{labels?, repos?}` are typed by `playbook_*_typed`; `playbooks_refs_resolve` holds skill and fact ids to the workspace and refuses disabling a required skill; `source_run_id` is a run of the workspace, `on delete set null (source_run_id)`; launches are `runs.playbook_id` / `queue_items.playbook_id` (same-workspace, set null) — **no count column**; `ouroboros_app` has full DML |
| `env_recipes` | `V073` | Mockup 14's Repo Profile **Environment** block ([#408](https://github.com/NobuData/ouroboros/issues/408), BE.4, decision **K7**) — `repo_ref`, `version`, `commands`, `source`, `updated_by`, `updated_at` | `commands` is an ordered array of 1–64 `{command, comment?}` single lines (`env_recipes_commands_typed`); `(organization_id, repo_ref, version)` unique and dense from 1 (`env_recipes_next_version`); every version immutable (`env_recipes_no_update`, the `updated_by` set-null excepted); `source` is `detected\|edited`, a detected version names no person and cannot follow an edited one (`env_recipes_provenance`); `env_recipes_current` is the newest version per repository — no row is a valid "no recipe" state; consumers (farm pool setup, BD.4 prebuild input, AR.1 workspace prep) are documented in the migration header; **no snapshot, boot-time or schedule column**; `ouroboros_app` may select and insert only |
| `model_prices` | `V012` | What a model costs — the pricing catalog behind mockup 21's `$ per 1M in·out` column, and the shared price table [#92](https://github.com/NobuData/ouroboros/issues/92), [#198](https://github.com/NobuData/ouroboros/issues/198) and [#210](https://github.com/NobuData/ouroboros/issues/210) read rather than re-invent | `billing_mode` is one of `token\|seat\|usage\|free`, and the amounts follow it structurally — `token` requires both, `free` requires zero or none, `seat` and `usage` may carry none, and a `token` row that costs nothing in both directions is refused as a mislabelled `free`; `organization_id` null means a bundled catalog row and set means a workspace's override, with `source` required to agree and `catalog_version` required on bundled rows; the match key is unique **`nulls not distinct`**, without which every re-import would duplicate the whole catalog; the only wildcard is a whole `*` |
| `research_tools` | `V106` | The research-tool slugs this installation answers to ([#608](https://github.com/NobuData/ouroboros/issues/608), CK.1) — `web`, `competitor`, `code`, `tickets`, `telemetry`, `docs`, mockup 22's tools card. The adapters are code (CL.1, [#614](https://github.com/NobuData/ouroboros/issues/614)); a row is what lets the database refuse a slug no adapter has | installation-wide, not per workspace; `slug` is lower-case; a slug an investigation or kind playbook still names cannot be deleted or renamed (`research_tools_in_use`) |
| `investigation_kinds` | `V106` | The kind registry per workspace ([#608](https://github.com/NobuData/ouroboros/issues/608), decision **V10**) — `slug`, `display_name` (the composer's label), `tint_key` (the chip hue) and `playbook` `{version, default_tools, synthesis_template, deliverables}` | kinds differ by playbook, never by code path; `investigation_kinds_seed()` gives every new workspace the four built-ins (an `after insert` trigger on `organization`); `slug` unique per workspace; `playbook` is exactly that shape, `deliverables` a distinct subset of `brief\|matrix\|roadmap_doc\|fix_draft` that includes `brief`, and `default_tools` are registered slugs; a playbook change must raise its `version` (`investigation_kinds_playbook_version`); a kind with investigations cannot be deleted |
| `investigation_seq_counters` | `V106` | The per-workspace counter `investigations.seq` is drawn from ([#608](https://github.com/NobuData/ouroboros/issues/608)) | one row per workspace; bumped inside the creating transaction, so concurrent creates serialise on it, a rollback returns its number and the counter only rises; written only by `investigations_allocate_seq()`, which is `security definer` — `ouroboros_app` has no grant on it |
| `investigations` | `V106` | One investigation — `RS-###` ([#608](https://github.com/NobuData/ouroboros/issues/608), CK.1, decision **V1**): `seq`/`display_id`, `kind_id`, `question`, `depth`, `tools_enabled`, `status`, `estimate`, `actuals`, `provenance`, `origin`, `engine_task_ref`, `created_by` | `seq` unique per workspace and immutable; the kind is of the same workspace (composite key); `depth` `quick\|standard\|deep_dive`; `tools_enabled` a non-empty set of registered slugs, checked at write; `status` transitions constrained by `investigations_status_transition` (terminal: `issues_filed`, `failed`, `cancelled`); `estimate` `{sources, cost_cents \| null}` and `actuals` `{sources_used, spend_cents \| null, duration_ms}` independently nullable; `provenance` `{researcher, alias, resolution_ref}` required from `running`, `actuals` from `brief_ready`; `origin` `user\|regression_watch\|scheduled`; *brief_ready requires a brief* lands with CK.2 ([#609](https://github.com/NobuData/ouroboros/issues/609)); `ouroboros_app` may select, insert and update, never delete |
| `investigation_estimate_outcomes` | `V109` | Estimate vs actuals per investigation ([#622](https://github.com/NobuData/ouroboros/issues/622), CM.3, decision **V5**) — the calibration version, depth, tools and alias the estimate was made under, its source and cost ranges, the actual sources and spend, and generated `sources_within_estimate` / `cost_within_estimate` verdicts | one row per investigation, keyed to it by a composite `(organization_id, investigation_id)` foreign key that cascades; a cost range is whole or null; `cost_within_estimate` is null when either cost side is unknown; written by `record_investigation_estimate_outcome()` (idempotent upsert, runs as the caller); `ouroboros_app` may select, insert and update, never delete. `V109` also adds `investigations.estimate_calibration_version`, present exactly when `estimate` is |
| `draft_operations` | `V110`, `V129` | Per-operation provenance on a workflow's shared draft ([#556](https://github.com/NobuData/ouroboros/issues/556), CC.2, decision **W2**) — each typed operation (`{kind, params}` over DSL v1 objects), its batch and position, the `draft_rev` its batch produced, the `base_version` it was applied over, and its actor `canvas\|code\|copilot\|suggestion` with user, copilot session and suggestion references | written only by `apply_draft_batch()`, which applies the batch to the stored draft in the same transaction; append-only (`draft_operations_no_update`, a foreign key's set-null excepted); the envelope is CHECKed (`draft_operations_op_shape`) and the DSL validity of its objects is ci/db's parity check (`scripts/draft-ops-parity.mjs`); a session only on copilot/suggestion operations, a suggestion id only on suggestion ones (its foreign key arrives with CC.4, #558); one batch per `(workflow, base, rev)`; composite `(workflow_id, organization_id)` key cascades, the session is set null when swept; `ouroboros_app` may only select, and applies batches through the function. `V110` also adds `workflows.draft_rev` and `workflows.provenance_summary` (reset when `current_version` moves), the `workflow_draft_node_provenance` view (the pill's source) and the `workflow_draft_replay_mismatches` probe. Since `V129` ([#565](https://github.com/NobuData/ouroboros/issues/565), CE.1) `discard_workflow_draft()` is the one other writer: **Discard draft** deletes the draft row and the current base's operations, returns `draft_rev` to 0 and the summary to zeros, and closes the workflow's active copilot session as `discarded` — earlier bases' operations and the transcript are kept |
| `dry_runs` | `V111`, `cancelled` since `V126` | One deep dry run ([#557](https://github.com/NobuData/ouroboros/issues/557), CC.3, decision **W4**) — workflow and draft revision (`base_version`, `draft_rev`), copilot `session_id`, canonical `ticket_id`, `pinned_sha`, `mode`, `status`, `duration_ms`/`cost_cents`/`tokens`, `guard_audit` (+ generated `guards_clean`), `precheck_findings`, `failure_reason`, `started_at`/`finished_at` | `status` `precheck → running \| failed`, `running → complete \| failed \| budget_stopped \| cancelled` (`dry_runs_transition`; `cancelled` — a run a person stopped — since [#562](https://github.com/NobuData/ouroboros/issues/562)); a finished run is final; `finished_at` and `duration_ms` exactly when terminal; `failure_reason` exactly for `failed`/`budget_stopped`, so never on a cancelled run; `cost_cents` null when unpriced; `pinned_sha` a full sha; ticket of the same workspace and session about the same workflow (`dry_runs_references_check`); the session is set null when swept; no foreign key into the run plane (`dry_run_isolation_violations`); history index `(workflow_id, started_at desc)`; `ouroboros_app` may select, insert and update, never delete — `dry_runs_sweep()` is the one delete |
| `dry_run_stages` | `V111`, `V128` | A dry run's result rows in card order ([#557](https://github.com/NobuData/ouroboros/issues/557)) — `seq`, `stage_key`, `display_name`, `verdict`, `how`, `note`, `metrics`, `skip_reason`, and since `V128` `skip_kind` (`branch_not_taken\|unreached\|unresolved_reference\|nothing_to_do`, only on a skipped row) with `skip_input` (a label slug, only on `nothing_to_do`), timings | `verdict` `ok\|skipped\|failed\|not_reached`; `how` `llm\|replayed\|deterministic\|skipped`, skipped in both or neither, with a `skip_reason` exactly then; `metrics` known keys only, and a replayed row carries `sample_count` and `similarity_class` with either `estimate_ms` + `spread_ms` (`sample_count` ≥ 1) or `insufficient_history: true` and no number, optionally `window_days` (`V121`; no other row may); a reached row has a note; unique `(dry_run_id, seq)`; written only while the dry run is open (`dry_run_stages_open`); cascades with the dry run |
| `dry_run_artifacts` | `V111` | A dry run's overlay diff and plan/review excerpts ([#557](https://github.com/NobuData/ouroboros/issues/557)) — `kind`, `content`, `truncated`, `original_bytes`, `path_summary` | `kind` `overlay_diff\|plan_excerpt\|review_excerpt`; `content` at most 64 KiB, `truncated` exactly when `original_bytes` exceeds it; `path_summary` `[{path, added, removed}]` on the diff and null on an excerpt; one overlay diff per dry run; written only while the dry run is open; retention `custom:dry-run-artifacts`, cut no later than the record |
| `competitors` | `V112` | A workspace's rivals ([#610](https://github.com/NobuData/ouroboros/issues/610), CK.3, decision **V9**) — `name`, `meta` `{site, aliases, notes}` | `name` non-blank and unique per workspace case-insensitively (`competitors_organization_name_key`); `meta` shape checked (`competitor_meta_valid`); cascades with the workspace; a rival a matrix cell names cannot be deleted (deferred `matrix_cells_competitor_fk`); `ouroboros_app` may select, insert, update and delete |
| `competitor_watches` | `V112` | A rival's watched source ([#610](https://github.com/NobuData/ouroboros/issues/610), CK.3) — `source_kind`, `url`, `selector`, `cadence`, `last_snapshot_at`, `enabled`, `render_required` | `source_kind` `release_notes\|changelog\|github_releases\|rss\|filings\|page`; `url` an `http(s)` URL; `cadence` `hourly\|daily\|weekly`; one watch per `(rival, kind, url, selector)`, nulls not distinct; `last_snapshot_at` moved forward by each snapshot; `render_required` marks a JS-rendered page (#637) and is not counted as watched; due index for the scheduler; V117 adds `next_check_at`, `last_checked_at`, `last_success_at`, `last_outcome` and `last_note` (#616); `ouroboros_app` may select, insert, update and delete |
| `competitor_snapshots` | `V112` | The archive of a watched source ([#610](https://github.com/NobuData/ouroboros/issues/610), CK.3) — `previous_id`, `content_hash`, `content_ref`, `diff`, `taken_at` | one linear chain per watch (one first snapshot, one successor each, the predecessor of the same watch); taken after its predecessor; `diff` (≤ 64 KiB) present exactly when the hash changed (`competitor_snapshots_chain`); never updated; a cited snapshot cannot be deleted (deferred `source_records_snapshot_fk`); `ouroboros_app` may select and insert |
| `capability_matrices` | `V112` | An investigation's capability matrix ([#610](https://github.com/NobuData/ouroboros/issues/610), CK.3, decision **V7**) — `title`, `us_label`, `rivals` (columns in order) | one per investigation; `rivals` 1–12 distinct competitors of the investigation's workspace (`capability_matrices_rivals_valid`); cascades with the investigation; `ouroboros_app` may select, insert and update |
| `matrix_rows` | `V112` | A matrix row ([#610](https://github.com/NobuData/ouroboros/issues/610), CK.3) — `capability`, `sort_order`, `gap_severity`, `severity_derivation` | `gap_severity` `high\|med\|low\|wip\|lead` stored with a non-blank derivation, which must change when it does (`matrix_rows_severity_rederived`); unique sort order and capability per matrix; a cell per subject by commit (`matrix_rows_complete`); `ouroboros_app` may select, insert and update |
| `matrix_cells` | `V112` | A matrix cell ([#610](https://github.com/NobuData/ouroboros/issues/610), CK.3) — `row_id`, `competitor_id` (null = us), `status`, `note` | `status` `shipping\|partial\|none\|unknown\|wip`; one per row and subject; a rival cell names one of the matrix's columns; anything but `unknown` cited by commit (`matrix_cells_cited`); `ouroboros_app` may select, insert and update, never delete |
| `matrix_cell_sources` | `V112` | A cell's citations ([#610](https://github.com/NobuData/ouroboros/issues/610), CK.3) — `cell_id`, `source_id` | composite keys keep a cell and its sources in one investigation; removing a stated cell's last link fails at commit; `ouroboros_app` may select, insert and delete |
| `roadmap_docs` | `V113` | A roadmap document ([#612](https://github.com/NobuData/ouroboros/issues/612), CK.5, decision **V8**) — `investigation_id`, `title`, `current_version` | investigation of the same workspace, nullable and set null when deleted, one doc per investigation; `current_version` follows each new version (deferred FK to it); cascades with the workspace; `ouroboros_app` may select, insert and update |
| `roadmap_doc_versions` | `V113` | A roadmap version ([#612](https://github.com/NobuData/ouroboros/issues/612), CK.5) — `version`, `structure`, `markdown`, `generated_by`, `repo_projection` | dense from 1 (`roadmap_doc_versions_version_next`); `structure` shape-checked, item draft/ticket refs of the doc's workspace with `ticket_key` the ticket's own (`roadmap_doc_versions_refs_valid`); immutable but for `repo_projection` (`roadmap_doc_versions_no_update`), whose state moves only along `roadmap_doc_versions_projection_transition`; `ouroboros_app` may select, insert and update `repo_projection` only |
| `doc_suggestions` | `V113` | A suggested change ([#612](https://github.com/NobuData/ouroboros/issues/612), CK.5) — `author_kind`, `author_user_id`/`author_agent`, `text`, `hint`, `status`, `applied_version`/`applied_at`/`applied_by`, `dismissed_at`/`dismissed_by` | `author_kind` `user\|ai` with the matching author; `status` `open → applied \| dismissed`, written open, terminal, recorded with actor and time, the applied version written after the suggestion; never edited (a person's deletion may clear an actor); `(doc_id, status)` index; `ouroboros_app` may select, insert and update |
| `dry_run_suggestions` | `V114`, `V128` | A dry run's suggestion ([#558](https://github.com/NobuData/ouroboros/issues/558), CC.4, decision **W5**) — `source`, `rule_id`/`rule_version`, `title`, `body`, `evidence`, `proposed_ops`, `confidence`, `confidence_basis`, `status`, `applied_op_batch_id`, `resolved_by`/`resolved_at` | `source` `rule\|llm` (a rule names itself, an LLM suggestion names none); `proposed_ops` 1–50 V110 operations; `confidence` 0–100 with a `{method, inputs}` basis; `status` `open → applied \| ignored`, written open, settled once, the applied batch a suggestion-actor Apply of it; never edited; cascades with the dry run; `ouroboros_app` may select, insert and update; since `V128` ([#563](https://github.com/NobuData/ouroboros/issues/563)) `proposed_ops` may be empty (an advisory suggestion, which cannot be applied) and `confidence` is null exactly when `source` is `llm` (`dry_run_suggestions_confidence_scored`) |
| `review_replay_pairs` | `V114` | A reviewer-pair replay over a historical change ([#558](https://github.com/NobuData/ouroboros/issues/558), CC.4; CF.5 #574) — `replay_set`, `sample_ref`, `reviewer_stages`, `agreed`, `disagreement_class`, `replayed_at` | two different reviewer stages; `disagreement_class` `style\|substance` exactly when they disagreed; one sample per replay set; cascades with the workflow; `ouroboros_app` may select and insert |
| `regression_baselines` | `V115` | A per-release metric baseline ([#611](https://github.com/NobuData/ouroboros/issues/611), CK.4, decision **V6**) — `repo_ref`, `release_tag`, `metric_source`, `metric_key`, `metric_class`, `window`, `captured_at`, `captured_via`, `captured_by` | one per workspace, repository, release and metric; `metric_key` shaped by its source, a BI metric held to `metric_definitions`; `window` `{n ≥ 1, median, spread ≥ 0, spread_kind, unit, from ≤ to}`; a release capture names no person; never updated; cascades with the workspace; `ouroboros_app` may select and insert |
| `regression_watch_items` | `V115` | A baseline's drift and its lifecycle ([#611](https://github.com/NobuData/ouroboros/issues/611), CK.4) — `current`, `drift_value`, `drift_unit`, `drift_display`, `severity`, `status`, `bisect_result`, `investigation_id`, `fix_ticket_ref`, `pr_ref`, `note`, `dismissed_by`/`dismissed_at`/`dismiss_reason` | opened `detected`; transitions held by `regression_watch_items_transition`; `bisected` needs a bisect result, `investigation_open` a `regression_watch` investigation, the fix states a ticket or draft ref, `fixed_merged` a PR ref, `dismissed` who/when/why; refs resolve in the workspace; one open item per baseline; indexed `(organization_id, severity, status)`; `ouroboros_app` may select, insert and update |
| `source_skips` | `V116` | A page a research tool would not read ([#615](https://github.com/NobuData/ouroboros/issues/615), CL.2, decision **V3**) — `investigation_id`, `tool_slug`, `locator`, `reason`, `note`, `meta`, `skipped_at` | `reason` `robots_denied\|unsupported_type`; `locator` non-blank, ≤ 2048, no whitespace; `note` non-blank ≤ 500; `meta` an object ≤ 8 KiB; unique per investigation, tool, locator and reason; never updated; cascades with the investigation; `ouroboros_app` may select and insert |
| `competitor_snapshot_contents` | `V117` | A competitor snapshot's archived, selector-scoped text ([#616](https://github.com/NobuData/ouroboros/issues/616), CL.3, decision **V9**) — `snapshot_id`, `content`, `created_at` | one per snapshot; at most 1 MiB; its sha256 must be the snapshot's `content_hash`; never updated; cascades with the snapshot; `ouroboros_app` may select and insert |
| `code_bisects` | `V118` | One bisect between a good and a bad commit ([#617](https://github.com/NobuData/ouroboros/issues/617), CL.4) — `organization_id`, `investigation_id`, `github_repo_id`, `repository`, `pool`, `test_ref`, `command`, `good_ref`, `bad_ref`, `good_sha`, `bad_sha`, `build_ref`, `commits`, `lo`, `hi`, `max_steps`, `status`, `culprit_sha`, `note`, `created_by`, timestamps | `commits` an array of 1–10 000; `lo`..`hi` a non-empty window inside it; `max_steps` 1–32; `status` `running\|converged\|inconclusive\|failed\|canceled`; `culprit_sha` exactly when converged; `finished_at` exactly when not running; cascades with the workspace and the repository; `ouroboros_app` may select, insert and update |
| `code_bisect_steps` | `V118` | One farm job per bisect step ([#617](https://github.com/NobuData/ouroboros/issues/617)) — `bisect_id`, `step`, `candidate`, `commit_sha`, `build_job_id`, `organization_id`, `verdict`, `created_at`, `decided_at` | at most the bisect's `max_steps`; `commit_sha` is `commits[candidate]`; the job is the same workspace's; `verdict` `good\|bad` with `decided_at`; `ouroboros_app` may select, insert and update |
| `document_imports` | `V119` | One imported document set ([#618](https://github.com/NobuData/ouroboros/issues/618), CL.5) — `organization_id`, `collection`, `name`, `title`, `description`, `format`, `content_hash`, `imported_by`, `created_at` | `(organization_id, collection, name)` unique — the set's `issue-index://` locator; `collection` and `name` are locator segments; `format` is `csv` or `markdown`; never updated (`document_imports_immutable`); cascades with the workspace |
| `document_import_items` | `V119` | One document of an imported set ([#618](https://github.com/NobuData/ouroboros/issues/618)) — `import_id`, `organization_id`, `position`, `item_key`, `title`, `body`, `labels`, `occurred_at`, `meta`, `created_at` | in its set's workspace (composite foreign key); `item_key` and `position` unique per set, `position` ≤ 2 000; `body` non-blank and ≤ 64 KiB; `labels` a string list; `meta` an object ≤ 8 KiB; never updated (`document_import_items_immutable`); cascades with the set |
| `history_index_entries` | `V119` | The history index's corpus ([#618](https://github.com/NobuData/ouroboros/issues/618)) — `organization_id`, `kind`, `entry_id`, `set_key`, `locator`, `ref`, `title`, `body`, `state`, `labels`, `author`, `repo`, `url`, `occurred_at`, `changed_at`, `meta`, `document` | A view, so it enforces nothing; every locator passes `source_locator_valid('ticket', …)`, and it never reads `ticket_sources.kind` (`tests/constraints.sql` asserts both) |
| `investigation_loops` | `V120` | The investigation loop's durable state ([#620](https://github.com/NobuData/ouroboros/issues/620), CM.1) — `investigation_id`, `loop_version`, `attempt`, `checkpoint`, `checkpoint_seq`, `checkpointed_at`, `duration_ms`, `cancel_requested_at`, `cancel_requested_by`, `failure_reason`, `failure_detail`, `started_at`, `updated_at` | one per investigation; attempt, sequence and duration only rise; checkpoint an object ≤ 2 MiB; a failure reason only on a `failed` investigation; `ouroboros_app` may select, insert and update |
| `investigation_usage` | `V120` | One model call an investigation made ([#620](https://github.com/NobuData/ouroboros/issues/620)) — `investigation_id`, `seq`, `stage`, `alias`, `hop`, `connection`, `model`, `input_tokens`, `output_tokens`, `cost_cents`, `recorded_at` | one per investigation and `seq`; `stage` `plan \| select \| digest \| synthesize`; `cost_cents` null when unpriced; never updated; `ouroboros_app` may select and insert |
| `investigation_deliverable_inputs` | `V120` | What a playbook produced besides the brief ([#620](https://github.com/NobuData/ouroboros/issues/620)) — `investigation_id`, `brief_id`, `deliverable`, `payload`, `created_at` | one per brief and deliverable (`matrix \| roadmap_doc \| fix_draft`); payload an object ≤ 512 KiB; the brief is the investigation's own; never updated; `ouroboros_app` may select and insert |
| `research_tool_settings` | `V127` | A workspace's configuration of one research tool ([#629](https://github.com/NobuData/ouroboros/issues/629), CN.3) — `(organization_id, tool_slug)` → `config` (an object, in the adapter's `configSchema()` vocabulary) and `credentials_encrypted` (the vault's envelope by CHECK, nullable). A row is what *enabled* means; read paths select `research_tool_settings_public`, which carries `has_credential` instead of the credential. No `delete` grant. |
| `regression_watch_settings` | `V115` | A workspace's regression thresholds ([#611](https://github.com/NobuData/ouroboros/issues/611), CK.4) — `thresholds` `{classes, metrics}` | rules of `{direction, warn_pct + err_pct, min_spread_multiple, min_samples}` over `regression_threshold_defaults()`; one row per workspace; `ouroboros_app` may select, insert and update |
| `roadmap_pipeline_settings` | `V125` | A workspace's roadmap-pipeline policy ([#624](https://github.com/NobuData/ouroboros/issues/624), CM.5) — `direct_commit`, `updated_by` | one row per workspace, absent = the defaults; `direct_commit` default false — a `ROADMAP.md` projection goes through a pull request unless the workspace opts in; cascades with the workspace; `ouroboros_app` may select, insert and update |

Two **functions**, both `V012`'s and both documented in
[The bundled price catalog](#the-bundled-price-catalog).
**`ouroboros.model_price(organization, provider kind, model)`** is the read: the one row
that prices that pair — override over bundled, exact model over family row — or no row at
all, which is what the registry renders as `—` rather than as `$0`. It is `language sql`
and `stable` so PostgreSQL inlines it, which is what keeps a price lookup a single indexed
query instead of an opaque function scan.
**`ouroboros.import_model_price_catalog(version, effective_at, rows)`** is the write, and
the whole of what `R__model_price_catalog.sql` does: idempotent, sweeping the previous
snapshot, and structurally unable to touch a workspace's override.

Two more **functions**, `V017`'s, and one row trigger over them.
**`ouroboros.provider_model_discovered(connection, model)`** answers *has discovery
reported this model on this connection* — the predicate behind the alias warning, exposed
on its own so a service, mockup 21's discovery-mismatch state and `tests/constraints.sql`
all read one definition. **`ouroboros.warn_undiscovered_alias_model()`** is the trigger
function on `model_aliases` that consults it and **raises a `WARNING` without refusing the
write** (decision **P6**): discovery is not yet universal — a connection exists before
anything has discovered it, and an operator may create an alias ahead of a key — so a hard
foreign key would refuse configurations that are valid during that gap. It tells a *gap*
(nothing discovered on this connection yet) from a *mismatch* (its catalog lists other
models), and becomes enforcement the day discovery covers every adapter, by raising instead
of warning. `ci/db` greps the `constraints.sql` transcript for both branches, because
nothing in SQL can catch a warning and a suite that had lost the trigger would be exactly
as green. `V019` amends it in one place: an **unbound** alias returns before either branch,
because there is no connection to have discovered anything and the gap message would
otherwise name one that does not exist.

Two more **functions**, `V019`'s, and they are the vocabularies themselves rather than
anything a caller has to remember.
**`ouroboros.model_alias_params_valid(params)`** and
**`ouroboros.model_alias_restrictions_valid(restrictions)`** answer whether a document is
inside the registry's closed key set with every value in range. `immutable`, table-free and
**total** — a document that is not an object is answered `false` rather than raised on — so
each is callable from a CHECK, and so `ouroboros-rest` can validate a payload against the
same definition the database will enforce instead of restating it. They are *shape* only,
which is the split decision **R3** draws: whether `{"thinking": "max"}` means anything for
the model an alias is bound to needs the adapter's schema and `provider_models`, and is
CH.2's ([#585](https://github.com/NobuData/ouroboros/issues/585)).

One **constraint trigger function**, `V016`'s. **`ouroboros.route_chain_intact()`** holds
the two rules that are properties of a *chain* rather than of a row — a route's hop
positions are dense from 1 and never empty, and its `floor_hop_index` points at a hop that
exists — for both `routes` and `route_hops`. Neither can be a `CHECK`, because both look at
rows other than the one being written, and both are **deferred to `commit`** so that a
reorder, a whole-chain rewrite, and an `insert route; insert hops` sequence may each be
momentarily inconsistent inside their transaction and correct when it ends. It raises class
23 naming the trigger, so each table reports its own constraint name.

Three more **functions** and a second constraint trigger function, `V018`'s.
**`ouroboros.escalation_rule_when_valid(when)`** and
**`ouroboros.escalation_rule_then_valid(then)`** are the grammar behind the two **domains**
`escalation_rule_when` and `escalation_rule_then` — a domain rather than a table `CHECK`
because a stored generated column is computed *before* any `CHECK` on the row, so the
derivation would otherwise have to defend itself against shapes its own table was about to
reject. **`ouroboros.escalation_rule_display(when, then)`** is that derivation: the card's
sentence, produced from the structure and from nothing else, `immutable` and table-free,
which is what lets `escalation_rules.display` be `generated always … stored`. Changing the
*wording* is therefore a migration that rewrites the column
(`alter table … alter column display set expression as (…)`), which is the price of a
sentence that cannot drift. **`ouroboros.escalation_rule_targets_exist()`** is the reference
this schema cannot declare: the task kind and alias a rule names live inside a jsonb
document, so a **deferred** constraint trigger on `escalation_rules`, `task_kinds` and
`model_aliases` holds all three sides — writing a rule that names neither, and retiring the
kind or alias a rule already names, are both refused.

Four more **functions**, `V026`'s, and two of them are deliberately general.
**`ouroboros.issue_estimate_breakdown_valid(breakdown)`** and
**`ouroboros.issue_estimate_trace_valid(trace)`** are the two closed grammars
`issue_estimates` stores its documents under — exactly five keys and exactly four, every
count whole and non-negative, a cycle range that runs forwards, and a `sized_at` that
carries an offset. Underneath them,
**`ouroboros.jsonb_string_list_valid(value, max_items, max_length)`** and
**`ouroboros.jsonb_whole_number_valid(value, ceiling)`** are the two shapes both documents
share — `files[]` and `signals[]`, and the four counts between them — written once because
six inline copies of the same three clauses drift one at a time. All four are `immutable`
and table-free, which is what lets them sit in a `CHECK`: a `CHECK` may not contain the
subquery `jsonb_array_elements` needs, and inside a function body that subquery is ordinary
SQL. `V014`'s `labels` predates them and answers the same problem with `jsonb_path_exists`;
it is not rewritten to use them, because a versioned migration that has been applied is
never edited.

Five **views**. **`token_usage_daily`** (`V010`) rolls `token_usage` up per organization,
UTC day and provider — the read behind mockup 02's *Token spend · today*. It is a plain
view rather than a materialized one on purpose: a stored total drifts the moment an event
is corrected or back-filled. Its `cost_cents` propagates null rather than coalescing to
zero, and `unpriced_events` is how a caller knows the total is a lower bound.

**`workspace_settings_effective`** (`V011`) is `organization LEFT JOIN
workspace_settings` with the defaults coalesced in — one row per organization whether or
not it has ever set anything. It exists because `workspace_settings` creates its rows
**lazily**: there is no creation trigger, and a workspace with no row is at every default.
This view is what keeps that decision out of every caller, so a newly created workspace
reads `auto_merge_on_checks = false` from the database rather than from an application's
memory of the default. Read settings here; write the table, with an `on conflict
(organization_id) do update` upsert. `is_explicit` is the one column that still tells a
written default from no row, for onboarding and audit lines.

**`org_policies_effective`** (`V075`) is the same shape over `org_policies`: one row per
organization, `dry_run` coalesced to `false` for a workspace that never answered — the dry-run
promise is the Get Started wizard's, and its completion is what writes `true` (#382). Since V092
(#480) a handle row a policy publish created (`dry_run` null) also reads as never answered:
`is_explicit` is `dry_run is not null`, and its stamps are null.

**`alias_references`** (`V023`) is what references a model alias, across every storage shape
one can be referenced from — `(organization_id, alias_id, alias, kind, ref_id, ref_label,
blocking)`, one row per reference. `route` rows come from `route_hops` and are labelled with
the route's tag; `escalation` rows come from an `escalation_rules."then"` target, joined by
**name** within the workspace because that is what the rule stores, and labelled
`escalation:effort≥L` — mockup 21's chip, derived from the rule's `"when"` rather than cut
out of `display`, because a rule's `label` condition carries a GitHub label name and the
sentence therefore has no separator a substring is safe to cut at. `workflow` and `chat_pin`
are in the vocabulary and contribute no rows until their storage exists. Nothing stores a
count: the `USED BY` column is `count(*)` over this view and the `0 routes` row is a left
join from `model_aliases`. Read it through **`alias_reference_guard(organization_id,
alias_id)`** from inside the transaction that deletes or renames — selecting from the view
directly takes no lock and its answer can go stale before the next statement runs.

**`run_stage_current`** and **`runs_with_stage`** (`V045`) are the derivation behind the stage
meter. The first answers *where is this run* for every run that has stage history: the active
stage if there is one — `run_stages_one_active_idx` says there is at most one — else the stage
it got furthest into, else the one it is about to enter, with `stage_index` (distinct stages
entered) and `stage_total` (distinct stages materialised) computed beside it. The second is
every column of `runs` with those three coalesced over `V008`'s columns, so a dashboard read
moves onto the derivation by changing one word and answers identically for a run with no
history. That is the amendment filed on [#64](https://github.com/NobuData/ouroboros/issues/64),
and it is why `runs.stage_label`, `stage_index` and `stage_total` are still there: removing
them in the same migration that replaced them would have left mockup 02 in mid-air.

**`v_run_guardrails_latest`** (`V048`) is the Guardrails card's four rows: `distinct on
(run_id, check)` over `guardrail_evaluations`, ordered by `evaluated_at desc` with the
change-set number and the row id behind it so *latest* is deterministic rather than merely
usually stable. A run reports its change-set many times and each report re-runs the four
checks, so the table grows and this stays four rows — and the rows it passes over are still
there, which is what makes *fail → fixed → pass* a sequence somebody can recover rather than a
verdict that was overwritten. It is read-only for a reason worth stating: a write through it
would be an attempt to *replace* a verdict, which is the one thing that table is shaped to
prevent.

`V001`'s `tenants`, `V002`'s `users`, `user_identities` and `tenant_members` are **gone**:
`V006` ([#708](https://github.com/NobuData/ouroboros/issues/708)) moved their rows into
`organization`, `"user"`/`account` and `member`, re-parented the two extension tables
above onto a snake_case `organization_id`, and dropped them. `tests/constraints.sql`
asserts they *stay* gone, so a migration that recreated one fails `ci/db`.

`V005` also adds one column to an existing table: **`session."activeOrganizationId"`**, the
tenant pointer. It is a nullable foreign key to `organization` with `on delete set null`,
and both halves of that are deliberate — see
[The tenant pointer](#the-tenant-pointer) below.

### Test results and the dashboard's check counts

Mockup 02's `checks_passed/checks_total` (`V008`, [#64](https://github.com/NobuData/ouroboros/issues/64))
and mockup 11's `61/63 passed` (`V051`, [#324](https://github.com/NobuData/ouroboros/issues/324))
report the same fact on two surfaces. `ouroboros.run_check_reconciliation` maps one onto the
other so they cannot disagree unnoticed. It compares each run with its **latest complete
attempt**: `passed` maps to `checks_passed` and `total` maps to `checks_total`. A running or
errored attempt is not a finished count, so it is skipped. A run with no complete attempt does
not appear.

```sql
-- Runs whose dashboard check counts disagree with their test results.
select run_id, checks_passed, checks_total, attempt_seq, test_passed, test_total
  from ouroboros.run_check_reconciliation
 where organization_id = $1
   and not agrees;
```

`failed` on `test_runs` counts `failed` **and** `error` cases, so `total = passed + failed +
flaky + skipped` always holds. A flaky case is not counted as passed, and that is why mockup 11
reads `61/63` with one failure and one flake.

The stored totals are a cache of the cases. Whatever writes cases calls
`ouroboros.test_run_recount(test_run_id)` afterwards, and `ouroboros.test_results_count_drift`
must stay empty:

```sql
select * from ouroboros.test_results_count_drift;  -- no rows
```

The Build Analyzer's unique-failure attribution
([#512](https://github.com/NobuData/ouroboros/issues/512)) reads per-build, per-platform
failure sets from the same rows. `case_key` does not include the platform, so the same case run
on two platforms shares a key:

```sql
-- Failures in one attempt that only one platform caught.
select s.platform, c.case_key, c.name
  from ouroboros.test_cases c
  join ouroboros.test_suites s on s.id = c.test_suite_id
 where s.test_run_id = $1
   and c.status in ('failed', 'error')
   and not exists (
         select 1
           from ouroboros.test_cases o
           join ouroboros.test_suites os on os.id = o.test_suite_id
          where os.test_run_id = s.test_run_id
            and os.platform <> s.platform
            and o.case_key = c.case_key
            and o.status in ('failed', 'error'));
```

### The two generations of user table

A closed chapter, kept because its reasoning still governs the shape of what remains.
`V004` ([#706](https://github.com/NobuData/ouroboros/issues/706)) landed BetterAuth's four
core tables beside the tenancy ones, which left the schema briefly holding **two tables
that described the same people**: `users` from `V002`, and `"user"` from `V004` — a
difference of one letter. `V004`'s back-fill kept them agreeing — `users` → `"user"` and
`user_identities` → `account`, **preserving ids**, so every foreign key written against
`users.id` named the same person on both sides. That id preservation is what made the
transitional state end cleanly: `V006`
([#708](https://github.com/NobuData/ouroboros/issues/708)) re-ran the back-fill one last
time (a database whose seed landed after `V004` needed it), refused to proceed past
anyone the back-fill had had to skip, moved the memberships, and dropped `users`,
`user_identities` and the back-fill function itself. There is one user table now, and it
is the quoted one.

> **`user` is a reserved word — quote it, always.** `ouroboros."user"` in every statement,
> in every migration, in every hand-typed `psql` query. Unquoted, `ouroboros.user` parses
> as the `user` keyword rather than as this table. `scripts/verify-dev-env.sh` greps every
> migration for an unquoted `user` in a table position and fails `ci/db` before PostgreSQL
> sees it.

BetterAuth's own naming is kept exactly as its CLI emits it — singular table names, quoted
camelCase columns like `"emailVerified"` and `"createdAt"` — which is roadmap decision
**A4**. These are vendor-shaped tables, and renaming their columns would put this schema at
war with every library upgrade and every plugin that reads them. The house snake_case style
still governs `V001`–`V003`. Flyway remains the only thing that issues DDL (decision
**A3**): BetterAuth ships a `migrate` command that would create these tables itself, it is
never run, and `scripts/verify-dev-env.sh` asserts that nothing in the repository wires it
up. The SQL in `V004` is a hand-port of `@better-auth/cli generate` — see
`ouroboros-rest/README.md` § Generating the auth schema for the command. `V005`
([#707](https://github.com/NobuData/ouroboros/issues/707)) is the same hand-port for the
organization plugin, and re-running `generate` against a database carrying it prints
*"Your schema is already up to date"* — which is how the port was checked rather than
trusted.

### The tenant pointer

`V005` adds `session."activeOrganizationId"`, and it is the column that changes how the
service behaves rather than merely what it stores. Before it, the tenant a request acted in
was a **header the client asserted** — `X-Ouro-Tenant`, which
[#32](https://github.com/NobuData/ouroboros/issues/32) shipped and
[#713](https://github.com/NobuData/ouroboros/issues/713) demotes to an override. After it,
the tenant is a column on the session row, which only the server writes: the plugin's
`setActiveOrganization` is the one way it changes. That is roadmap decision **A5**.

Three properties, all asserted in `tests/constraints.sql`:

- **Nullable**, because a session exists from the moment somebody signs in — which is
  before they have chosen anything in mockup 01 Step 2. Null means *signed in, acting
  nowhere*.
- **A foreign key**, which the library does not emit: it clears the pointer in application
  code instead. Written into the schema, no session can point at an organization that does
  not exist — including after a delete issued by a migration, a support script or `psql`
  rather than by the plugin.
- **`on delete set null`, never `cascade`.** This is the one worth getting right: a cascade
  here would delete the *session rows*, so deleting an organization would sign out everybody
  who happened to be acting in it. Nulling the pointer leaves them signed in with a choice
  to make.

Four conventions run through the tenancy tables, and are worth knowing before adding
another:

1. **Case-folded on the way in, not at read time.** Domains, org logins and repo names
   are stored lower-cased and held there by a check constraint. That is what lets one
   plain unique btree be both the uniqueness rule and the case-insensitive lookup index —
   query with `where domain = lower($1)` and it is an index scan. It needs no `citext`
   extension, which a managed PostgreSQL may not grant the migration role rights to
   create. All three get the folding free, because their format patterns admit no upper
   case. (`"user".email` is folded too, but by the library rather than by a constraint —
   it is BetterAuth's column.)
2. **Enablement fails closed.** Both `enabled` flags default to `false`, and they are
   independent: a repo is in scope only when its own flag *and* its org's are true, so
   suspending an org preserves the per-repo choices underneath. These two tables bound
   where Ouroboros may operate, so anything arriving by an undesigned path arrives off.
3. **`updated_at` is one shared trigger.** `ouroboros.touch_updated_at()`, defined in
   `V001` and attached by every table since, stamps from the server clock and overwrites
   whatever the statement supplied. One function means the behaviour cannot drift between
   tables.
4. **No credential is stored in the tables this module designed.** The extension tables
   record enablement and domains, never a token, refresh token or secret; a credential
   there would make every `select *` over the tenancy schema a secret-bearing query.
   `tests/constraints.sql` asserts the absence by reading `information_schema`, so a
   column added later is caught rather than merely discouraged.

   `V004`'s `account` is the deliberate exception, and the assertion is scoped to name it
   as one. It is the library's table, its `accessToken`/`refreshToken`/`password` columns
   are part of BetterAuth's contract, and the library encrypts the tokens with
   `BETTER_AUTH_SECRET` before they are written. The rule above still governs every table
   this module designed.

Deleting an organization cascades the whole way down — domains, memberships, invitations,
orgs, and the orgs' repos — so nothing is left naming a workspace that is gone. It stops
at the people: deleting an organization removes the *memberships*, not the `"user"` rows,
since a person may hold roles in organizations that remain, and it does not delete their
sessions either — the tenant pointer is nulled instead (see above). Deleting a `"user"`
is the cascade in the other direction, and takes their sessions, accounts and memberships
with them.

## Related issues

Scaffold [#19](https://github.com/NobuData/ouroboros/issues/19) ·
tenants & domains [#20](https://github.com/NobuData/ouroboros/issues/20) *(done)* ·
users & membership [#21](https://github.com/NobuData/ouroboros/issues/21) *(done)* ·
GitHub enablement [#22](https://github.com/NobuData/ouroboros/issues/22) *(done)* ·
dev seed [#23](https://github.com/NobuData/ouroboros/issues/23) *(done)* ·
migration CI [#24](https://github.com/NobuData/ouroboros/issues/24) *(done)* ·
BetterAuth core schema [#706](https://github.com/NobuData/ouroboros/issues/706) *(done)* ·
organization schema [#707](https://github.com/NobuData/ouroboros/issues/707) *(done)* ·
tenancy cut-over [#708](https://github.com/NobuData/ouroboros/issues/708) *(done)* ·
model pricing catalog [#580](https://github.com/NobuData/ouroboros/issues/580) *(done)* ·
provider connections & aliases [#189](https://github.com/NobuData/ouroboros/issues/189) *(done)* ·
provider schema extensions, discovered models & seeds [#221](https://github.com/NobuData/ouroboros/issues/221) *(done)* ·
GitHub issue cache schema [#99](https://github.com/NobuData/ouroboros/issues/99) *(done)* ·
issue estimates schema [#100](https://github.com/NobuData/ouroboros/issues/100) *(done)* ·
workflow & version schema [#132](https://github.com/NobuData/ouroboros/issues/132) *(done)* ·
studio dev seeds [#136](https://github.com/NobuData/ouroboros/issues/136) *(done)* ·
test runs, suites & cases schema [#324](https://github.com/NobuData/ouroboros/issues/324) *(done)* ·
pull requests & revisions schema [#352](https://github.com/NobuData/ouroboros/issues/352) *(done)* ·
HIL measurements schema [#325](https://github.com/NobuData/ouroboros/issues/325) *(done)* ·
case history, flake scores & quarantine [#326](https://github.com/NobuData/ouroboros/issues/326) *(done)* ·
classifications, PR intents & artifacts meta [#327](https://github.com/NobuData/ouroboros/issues/327) *(done)* ·
gate definitions & revision snapshots [#353](https://github.com/NobuData/ouroboros/issues/353) *(done)* ·
criteria, evidence links & review thread [#354](https://github.com/NobuData/ouroboros/issues/354) *(done)* ·
merge plans & auto-merge intents [#355](https://github.com/NobuData/ouroboros/issues/355) *(done)* ·
full epic [#3](https://github.com/NobuData/ouroboros/issues/3) ·
model registry epic [#575](https://github.com/NobuData/ouroboros/issues/575) ·
auth database epic [#696](https://github.com/NobuData/ouroboros/issues/696) ·
analysis runs & corpus snapshots [#506](https://github.com/NobuData/ouroboros/issues/506) *(done)* ·
findings & suggestions schema [#507](https://github.com/NobuData/ouroboros/issues/507) *(done)* ·
application measurements & calibration [#508](https://github.com/NobuData/ouroboros/issues/508) *(done)*.

See [`../docs/CONVENTIONS.md`](../docs/CONVENTIONS.md) for the conventions every module
follows and [`../README.md`](../README.md) for the module map.
