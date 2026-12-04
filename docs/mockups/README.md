# Ouroboros — UI Mockups

Static HTML mockups for the Ouroboros application: an AI system that picks up GitHub
issues, performs the work through user-designed workflows, routes each kind of task to a
configured LLM, builds on a remote build farm, and checks the result in automatically.

Every screen with the app shell carries a **Marketplace** entry in the left sidebar (screen 23) —
the catalogue of user-contributed workflow snippets that can be dropped into a workflow.

Screens 13–17 and the expanded navigation (Knowledge, Insights, the Needs-you pill,
settings gear) come from a competitive gap analysis — see `MARKET-ANALYSIS.md` for the
research and the gap → screen mapping.

**Open `index.html` in a browser and click through** — every screen links to its
neighbors via the top-bar navigation and the footer, so the set works as a guided tour.
The pages are pure HTML/CSS (no build step, no JavaScript libraries); fonts load from
Google Fonts when online and fall back to system faces offline.

## Screens

| # | File | Screen | Shows |
|---|------|--------|-------|
| — | `index.html` | Cover / gallery | Entry point linking every screen |
| 01 | `01-login.html` | Sign in & tenancy | GitHub OAuth, enterprise SSO domains, org/repo enablement |
| 02 | `02-dashboard.html` | Mission control | Live loops, queue, merge rate, token spend |
| 03 | `03-issues.html` | Issue intake & sizing | Backlog with AI effort estimates (XS–XL), suggested workflow + model, queueing |
| 04 | `04-workflow-builder.html` | Visual workflow builder | Node canvas: trigger → analyze → plan → implement → build → test → review → gate → PR, with the fail-gate looping back (the ouroboros) |
| 05 | `05-workflow-code.html` | Workflow as code | Monaco-style IDE over a typed loop DSL, kept in lossless sync with the canvas |
| 06 | `06-model-routing.html` | Model routing | Task-kind → primary/fallback model matrix, escalation rules, provider health, spend |
| 07 | `07-providers.html` | Providers & keys | Key vault for Anthropic, Cursor, GitHub Copilot, OpenAI-compatible (vLLM), Ollama |
| 08 | `08-build-farm.html` | Build farm | Remote runner pools, enrollment via outbound-only agent, live build log |
| 09 | `09-planning.html` | Roadmaps & ticket generation | Prose → drafted tickets for GitHub/Jira/Linear, backlog health, epic roadmap |
| 10 | `10-run-detail.html` | Run console | One loop up close: stage timeline, agent transcript with diffs, guardrails, take-over controls |
| 11 | `11-test-results.html` | Test results | Per-build results incl. physical HIL bench tests (measured vs. expected), failure triage, correction rounds sent back to the loop |
| 12 | `12-pr-verification.html` | PR verification | Verification gates + acceptance-criteria evidence matrix ("does the PR do what the ticket says"), revision cycle to auto-merge |
| 13 | `13-onboarding.html` | Get started | First-run wizard: repo auto-detection, workflow templates, safe first issue, dry-run defaults, trial keys |
| 14 | `14-knowledge.html` | Knowledge | Skills, playbooks, learned facts with confirm/reject + expiry, repo profile & env snapshots |
| 15 | `15-insights.html` | Insights | Merge rate, cost per PR, cycle by stage, model scoreboard, flaky-test intelligence, DORA panel |
| 16 | `16-inbox.html` | Needs-you inbox | Human-in-the-loop decisions as answerable questions; Slack/email/mobile routes; approval policy |
| 17 | `17-settings.html` | Workspace settings | Members/roles, versioned autonomy policies, audit log, integrations, notifications, danger zone |
| 18 | `18-build-analyzer.html` | Build Analyzer | AI mines full build history: change-point attribution, suggested build processes & workflow revisions, drafted tickets, predicted-vs-measured outcomes |
| 19 | `19-chatops.html` | Chat Ops | Completions published to Slack/Teams, blocking build questions answered in-channel, `/ouro` command set, conversational AI control of the system |
| 20 | `20-workflow-copilot.html` | Workflow Copilot & dry run | Create/manage workflows through conversation; dry-run any workflow against a real issue with zero side effects; AI suggests improvements from the run |
| 21 | `21-model-registry.html` | Model registry | Allowed models as uniquely named aliases (provider + model + params); routing references aliases only — swap keys/providers behind an alias with zero downstream edits (BYOK) |
| 22 | `22-research.html` | Research | Investigations with full research tools (web search, competitor tracker, codebase/git mining, issue history, telemetry): bug root-cause briefs, regression forensics with auto-bisect, roadmap & improvement proposals, project + competitive gap analysis with capability matrix and cited sources — each ending in drafted tickets. Roadmaps run through a skill pipeline: `create-roadmap` emits a browser-rendered ROADMAP.md open to suggested changes; `create-issues` files the items as issues on milestones with dates, estimates, effort, and complexity, writing issue numbers and MVP flags back into the file |
| 23 | `23-marketplace.html` | Snippet marketplace | Community-contributed workflow snippets (one or more stages) droppable into any workflow: name, description, contributor, thumbs-up/down ranking with vote counts, installs, categories, declared requirements (runner tags, skills, model routes, grants), stage-chain preview, reviews, version history, contributor leaderboard, and a publish-from-canvas-selection path |

## Design system

> **Chrome and type follow the spec, not these pages.** The mockups are the design source of
> truth for page **content**. For the shell, the page head, typography, elevation and glow,
> the product follows [`../DESIGN_SYSTEM_APP_SHELL.md`](../DESIGN_SYSTEM_APP_SHELL.md), and
> where a mockup differs the spec wins. The mockups are deliberately not restyled
> (decision P8 of [`../ROADMAP_UIUX_APP_SHELL.md`](../ROADMAP_UIUX_APP_SHELL.md)); the
> approved dashboard design is in [`../design/polish/`](../design/polish/README.md).

What the mockup pages themselves are drawn with — everything shares `assets/ouroboros.css`,
derived from the brand logo (`logo-unsplit.png` in the repo root — electric-cyan circuit snake
on charcoal):

- **Committed dark identity** — ground `#12181d`, surfaces `#171f26`, ink `#e9f2f6`.
- **Accent** electric cyan `#3dd6f5`; the pages also glow on primary actions and the active
  nav item, which the product does not — there, glow means *live* only. Semantic
  green/amber/red and a violet hue for model/LLM chips stay distinct from the accent.
- **Type** — Chakra Petch (display/headings), IBM Plex Sans (UI), IBM Plex Mono (data,
  code, identifiers) as drawn here. The product keeps Chakra Petch for the wordmark and the
  page title alone.
- **The palette the product uses** — this stylesheet is dark-only and stays that way; it is
  the design source of truth for page anatomy, not for colour. Both palettes as tokens are
  [`../design/tokens.css`](../design/tokens.css), documented with their measured contrast in
  [`../DESIGN_TOKENS.md`](../DESIGN_TOKENS.md). The dark half of that sheet is these
  literals extracted, so a colour changed here has to be changed there too — and
  `scripts/verify-tokens.sh` fails the build if only one of them moves.
- **Logo assets** — `assets/logo-mark.png` (snake) and `assets/logo-lockup.png`
  (snake + wordmark), cropped from the dark half of the brand sheet; rendered with
  `mix-blend-mode: screen` so they sit on any dark surface. These two are the mockups'
  own ad-hoc crops and stay as they are; the product's brand assets — light and dark,
  genuinely transparent, no blend mode — are [`../brand/`](../brand), documented in
  [`../BRAND.md`](../BRAND.md).

All product data on the screens is fictional demo content (tenant `acme-robotics`,
repo `helios-firmware`, a Zephyr RTOS robotics firmware project) chosen to make the
screens read as a working system.

## Deliberately shown in the mockups

- Effort estimation as a first-class citizen (XS–XL chips + confidence, work breakdown).
- Workflows editable both visually and as code, with the *same* loop shown in both.
- Per-task-kind LLM routing with fallback chains, escalation rules, and cost caps.
- Build farm as customer-owned machines enrolled with an outbound-only agent.
- Physical verification: hardware-in-the-loop bench tests with measured-vs-expected
  readouts, per-build test results, and failure triage that feeds correction rounds
  back into the loop.
- PR verification as evidence: every claim in the ticket mapped to a concrete test or
  diff hunk before merge, across publish → verify → correct → re-publish revisions.
- Research as a first-class loop (screen 22): the website's promise — "create bug fixes,
  fix regressions, create product roadmaps and improvements, perform project and
  competitive gap analysis with full research tools, in addition to handling your
  build" — realized as cited investigations that end in drafted tickets.
- Workflows as something you assemble, not only author: the marketplace (screen 23) supplies
  ranked snippets from other users, the workflow builder can insert one mid-canvas and keeps
  the snippet's name and version as provenance on the stage, and the Copilot proposes a
  snippet when a dry run exposes a gap.
- Guardrails on autonomous runs (path confinement, secrets scan, merge policy).
- Tenancy: domain-based enterprise sign-in, per-tenant key vault, org/repo scoping.

## Not yet mocked (future passes)

Spend analytics detail, audit log, notification settings, multi-repo fleet views,
mobile layouts, and these screens in the light theme — the mockups stay dark-only. The
*product* no longer does: both palettes exist as tokens
([`../DESIGN_TOKENS.md`](../DESIGN_TOKENS.md), #16) and switch at runtime (#17). Mocking a
second theme by hand would be re-deciding colours the token sheet already decides, so the
light half of the product is reviewed from
[`../design/tokens-preview.html`](../design/tokens-preview.html) instead.
