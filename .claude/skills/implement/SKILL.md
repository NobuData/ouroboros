---
name: implement
description: Fetches the GitHub Issue for the current repo, implements the work to be done.
---

# Implement (`/implement <number>`)

When user invokes **implement** with issue number, treat number as **GitHub issue** in **current repository**. Follow workflow end to end unless user terminates or environment blocks (auth, permissions, missing `gh`, etc.).

## Guidelines

- Apply **AGENTS.md**
- Only change what ticket requires: avoid unnecessary refactors.
- Never commit credentials or tokens.
- If blocked, stop, explain.

## Phase 1: Fetch issue

- Identify current repository from workspace context.
- Fetch full issue **title, body, labels, and any linked/previous discussion**:

```
gh issue view <number> --repo <owner>/<repo>
```

- Summarize issue clearly in conversation so full intent in context.
- **Read narrowly.** Search first, then read only the ranges needed; do not read a large file end to end to find one fact. Ask every open question in one round, as soon as the gaps are known.
- **NEVER invent requirements.**  If issue **ambiguous, underspecified, or contradicts the codebase**, SWITCH TO PLAN MODE, clarify, and stop.

## Phase 2: Branch setup

- Fetch and checkout latest default branch:

```bash
git checkout main
git pull origin main
```

- Create and switch to `ticket-<number>`:

```bash
git checkout -b ticket-<number>
```

- If branch already exists, report it and ask whether to reset or reuse.
- All implementation commits for ticket belong on this branch.

## Phase 3: Implementation

- Implement behavior **as specified in issue**, do not deviate.
- If description is **large or risky**, SWITCH TO PLAN MODE, outline a short plan in chat.
- Split code into separate modules, helper functions, or utility classes if context too large.
- Keep implementation **simple** - keep code easy to read and understand, fully document methods, inputs, and return variables.
- Create **comprehensive test cases** for all new and changed functionality.
- UI: Create integration UI tests when working on UI/UX features.
- **Documentation** (`ouroboros-docs` — see `docs/CONVENTIONS.md` § 11 and `ouroboros-docs/README.md` § Authoring):
  - For **every user-visible change** — a UI route, label, flow or setting; a CLI flag; an `OURO_*` variable; an API behaviour — create or update the page in `ouroboros-docs/docs/`, in the section the reader needs it from: uses the product UI → `user-guide/`; operates or configures the deployment or a workspace → `administration/`; types a command → `cli/`. A topic with more than one side gets a page in each, cross-linked.
  - Name the **concrete page paths** before editing (e.g. `ouroboros-docs/docs/user-guide/finding-your-way.mdx`), and keep every label, route, flag and variable on the page exactly as implemented.
  - **Screenshots:** add or refresh the entry in `ouroboros-docs/screenshots/screenshots.manifest.json` and recapture **only the affected ids** with `yarn screenshots --only <id>` from `ouroboros-docs/`, against the seeded stack already running for the UI checks. Never recapture unrelated ids; Read both theme PNGs afterwards.
  - A new or changed `OURO_*` variable: edit `.env.example` (and the top-level one), then `yarn gen:config-reference`. A new CLI flag: add it to the command page's `flags:` front matter (`yarn check:cli-flags`).
  - A new or moved UI route (`page.tsx`): add its entry to `ouroboros-docs/docs-coverage.json` — the page id that documents it, or `{"undocumented": "<reason>"}` — and run `yarn check:coverage`, which `ci/docs` runs too.
  - An **internal-only change** needs no docs — say so in the PR's Documentation section.
- Lint the code. Run each touched module's **whole** lint (`yarn lint` in the module, `uv run ruff check .` in the engine) once as soon as the first new files compile, not only on the files changed — a whole-module failure found at the end costs several reruns.
- While iterating, run only the specs for the files being changed — still with `budget.sh` sourced and the Phase 5 commands, one run at a time.
- DO NOT RUN END TO END TESTS

## Phase 4: Internal Audit

- Ensure potential misuses of new code are safeguarded, covered, noted.
- UI: Use **CSS classes** - no hard-coded values.
- Documentation must be complete and simple.
- Check for code reuse; extract repeated logic into separate reusable modules.
- **Docs match the implemented behaviour:** every page touched names labels, routes, flags and variables as built, and its screenshots are current (recaptured in this ticket, or unaffected).
- DO NOT RUN END TO END TESTS
- Only run unit tests.  End-to-end and integration are not necessary to run.  Every test run is capped at **half the CPU threads and half the RAM** — use the commands in Phase 5, never a bare `yarn test` / `vitest` / `jest` / `go test`.

## Phase 5: Verify and Test

Verify **each module the ticket touched**, from that module's directory — never the root `yarn test` or `yarn build` (the root run exhausts the machine).

**Resource budget (mandatory).** A test run may use at most **half the CPU threads and half the RAM**. Runners default to every core and an unbounded heap per worker, which has crashed the host and bogged it down. `budget.sh` (beside this file) computes the budget and exports `HALF` (worker count — half the threads, lowered further so the workers fit in half the RAM), `HEAP_MB`, `NODE_OPTIONS=--max-old-space-size=$HEAP_MB` (inherited by every Jest/Vitest worker), `GOMAXPROCS` and `GOMEMLIMIT`. Source it **in the same shell command as each test run** (shell state does not persist between calls), and run the suite under `nice -n 10` so the desktop stays responsive:

```bash
. "$(git rev-parse --show-toplevel)/.claude/skills/implement/budget.sh" && nice -n 10 <test command below>
```

Use exactly these test commands — never a bare `yarn test`, `vitest`, `jest` or `go test`, and never raise `NODE_OPTIONS` for a test run:

| Module | Checks |
| --- | --- |
| `ouroboros-rest` | `yarn lint`, `yarn typecheck`, `yarn build`, `npx jest --maxWorkers=$HALF --workerIdleMemoryLimit=${HEAP_MB}M` |
| `ouroboros-ui` | `yarn lint`, `yarn typecheck`, `yarn test --maxWorkers=$HALF`; `yarn api:sync` after a REST OpenAPI change |
| `ouroboros-engine` | `uv run ruff check .`, `uv run ruff format --check .`, `uv run pytest` (single process; never add `-n auto`, use `-n $HALF` if xdist is ever needed) |
| `ouroboros-db` | `tests/constraints.sql` on a freshly migrated throwaway `postgres:17-alpine` started with `--cpus=$HALF --memory=${HALF_MEM_MB}m`, `scripts/run-tests.sh ouroboros-db/tests` |
| `ouroboros-runner` | `make lint`, `GOFLAGS=-p=$HALF make test` (`GOMAXPROCS`/`GOMEMLIMIT` come from the budget) |
| `ouroboros-docs` | `yarn test --maxWorkers=$HALF` (other checks below) |

- **One heavy command at a time — nothing runs alongside a test suite.** The budget is per run, so a test suite next to another suite, a lint (`ouroboros-rest`'s lint alone takes a 6 GB heap), a typecheck or a build uses the whole machine again. Run tests, lint, typecheck and builds strictly one after another; never background one while starting another.
- If a run dies with `JavaScript heap out of memory` or a worker is killed, rerun it with **fewer** workers (`--maxWorkers=$(( (HALF + 1) / 2 ))`) — never a larger heap or more workers.

Keep it to one pass:

- Run each module's full suite **once**, when the work is done. A slow one (the REST unit suite, the docs build) may run in the background only while you do **non-command** work (editing docs, CHANGELOG, ROADMAP) — start no other lint, typecheck, build or test until it exits.
- After a small late edit, rerun the specs it touches plus lint and typecheck — not the whole suite again.
- Run `scripts/run-tests.sh scripts/tests` only when the ticket changes CI workflows, `.env.example` or `scripts/`. It takes over ten minutes.
- A failure in a module the ticket did not touch: check it against `main` once, note it in the PR, move on.
- Check that a command really ran: a wrong flag can print usage and still exit 0.

- When `ouroboros-docs/**` changed, run from `ouroboros-docs/` (it is outside the turbo graph): `yarn lint`, `yarn typecheck`, `yarn test --maxWorkers=$HALF`, every `yarn check:*` (`check:brand`, `check:screenshots`, `check:config-reference`, `check:cli-flags`, `check:coverage`) and `yarn build` — a broken link or anchor fails the build.
- DO NOT RUN END TO END TESTS
- Test the whole of each touched module, not just the changed files, so regressions are checked — always with `budget.sh` sourced and the commands above.
- Fix **any failures introduced that block ticket** and **any tests or build issues** before proceeding.

## Phase 6: Note Work

- Mark ticket complete in **ROADMAP** and REMOVE ITS ENTRY FROM THE ISSUES TABLE matching the issue number if applicable.
- Update the **CHANGELOG** with a single line summary of what was done - it must be short and succinct, less than 80 characters.
- Bump semver versions in modified projects.
- Bump `ouroboros-docs/package.json`: **patch** for edits to existing pages or screenshots, **minor** for a new page.

## Phase 7: Commit, Push, Pull Request

### Commit

```bash
git add -A
git commit -m "Fix #<number> - <concise title>"
```

### Push

```bash
git push origin ticket-<number>
```

### Open the PR

Use `gh` to create Pull Request from `ticket-<number>` into default branch:

```bash
gh pr create \
  --title "Fix #<number> - <concise title>" \
  --body "<descriptive body>" \
  --base main \
  --head ticket-<number>
```

#### PR body must include:

- What was done and why
- How to test
- Risk/notes
- **Documentation**: the `ouroboros-docs` pages and screenshot ids created or changed, or "none — internal-only change" and why
- Issue link: `Closes #<number>` (or `Fixes #<number>`)
- **Audit footer** — the body must **end** with exactly these two lines, after everything else (including any attribution your tool adds), so every pull request records how it was made:
```
Work orchestrated using **Ouroboros**
Work performed via <CLI tool> with <model name>
```
  - `<CLI tool>` is the tool you are running in (e.g. `Claude CLI`, `Cursor CLI`, `Codex CLI`); `<model name>` is the model you are actually running as, by its display name (e.g. `Opus 5.5`). Example: `Work performed via Claude CLI with Opus 5.5`.
  - Never guess either value or leave a placeholder; if you cannot tell, ask before creating the PR.
  - Pass the body with real newlines (e.g. `--body-file` or a heredoc), so the two lines stay two lines.

## Phase 8: Explain How to Test

- Note how to test what was done.
- Include steps with each important piece boldfaced (e.g. "**click button X**" or "**browse to Y**")
- Note example data to put into forms to test.

## Phase 9: Switch to Main

Switch back to `main`:

```bash
git checkout main
```

- Report the link back to the output so it can be used with other skills.

