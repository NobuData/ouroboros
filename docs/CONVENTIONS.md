# Ouroboros — repository conventions

The rules every module in this monorepo follows. They exist so a developer moving
between `ouroboros-ui`, `ouroboros-rest`, `ouroboros-engine`, `ouroboros-db` and
`ouroboros-runner` finds the same shapes in the same places, and so five modules across
four toolchains do not each invent their own.

Filed as issue [#8](https://github.com/NobuData/ouroboros/issues/8). The system design
these conventions serve is described in
[`ARCHITECTURE.md`](ARCHITECTURE.md) ([#12](https://github.com/NobuData/ouroboros/issues/12));
the plan that produced them is
[`ROADMAP_OUROBOROS_APPLICATION_SCAFFOLDING.md`](ROADMAP_OUROBOROS_APPLICATION_SCAFFOLDING.md).

## 1. Repository shape

```
ouroboros/
├── docs/              # mockups, roadmaps, architecture, conventions, brand
├── ouroboros-web/     # marketing site — ouroboros.build (already live)
├── ouroboros-docs/    # Docusaurus documentation site · epic #1156
├── ouroboros-ui/      # Next.js product UI            · epic #5
├── ouroboros-rest/    # NestJS communications layer   · epic #4
├── ouroboros-engine/  # Python/FastAPI backend        · epic #6
├── ouroboros-db/      # Flyway migrations             · epic #3
├── ouroboros-runner/  # Go build farm agent           · epic #239
├── schemas/           # contracts more than one module reads · issue #133
├── scripts/           # repo-level tooling
├── tests/e2e/         # the end-to-end smoke suite       · issue #56
├── package.json       # the Yarn workspace and the repo-level verbs
├── turbo.json         # the task graph between the modules
└── yarn.lock          # one resolution for every workspace
```

**Each module still owns its work.** Its lint and test configuration, its `Dockerfile`,
its `.dockerignore`, and the commands its verbs actually run are all its own — the four
application modules are three toolchains, and nothing at the root knows how to run any of
them. What the root owns is the *graph*: which verb runs in which order, and where the
one Node resolution comes from.

**The workspace runner is Turborepo** ([#13](https://github.com/NobuData/ouroboros/issues/13)),
over Yarn 4 workspaces — [`DECISION_WORKSPACE_TOOLING.md`](DECISION_WORKSPACE_TOOLING.md)
is the evaluation behind that choice, what it was measured against, and what would reopen
it. It buys exactly one thing that per-module commands could not:

```bash
yarn install    # every workspace, from one lockfile
yarn dev        # the whole application stack, in order, in one terminal
```

`yarn dev` starts the database, waits for its healthcheck, applies the pending
migrations, and only then brings up `ouroboros-rest` and `ouroboros-engine` and
`ouroboros-ui` side by side — the ordering expressed in `turbo.json` rather than in a
paragraph of a README nobody re-reads. `yarn build`, `yarn lint`, `yarn typecheck` and
`yarn test` run their verb across every module that has one.

Six limits on it are deliberate:

1. **`ouroboros-web` is not a workspace.** It is the marketing site, it deploys on its
   own pipeline, and it wants the same port 3000 the product UI does, so it keeps its own
   lockfile and its own `.yarnrc.yml` and `yarn dev` never starts it. `yarn dev:web` does.
2. **`tests/e2e` is not a workspace either**, for a reason of the same kind: it also runs
   on its own pipeline — nightly and on demand, against the compose stack — so it keeps
   its own lockfile and `.yarnrc.yml` too. Listing it in the roster would put it in the
   task graph, and `yarn test` at the root would then need a Docker daemon and five
   running containers to pass. `yarn e2e` is how it is run
   ([#56](https://github.com/NobuData/ouroboros/issues/56)).
3. **CI does not go through turbo.** Each module's workflow runs that module's verbs from
   inside that module's directory, the way a developer does. A break in the task graph
   must not be the thing that makes a module's checks pass (§ 9).
4. **The non-JavaScript modules are adapters, not ports.** `ouroboros-engine` and
   `ouroboros-db` carry a `package.json` whose scripts are one line each — `uv run dev`,
   `scripts/dev` — so the graph can reach them. `pyproject.toml` and `flyway.toml` remain
   those modules' real manifests, and neither adapter carries a version, so § 8 still has
   one place per module where a version is written down.
5. **`ouroboros-runner` is not a workspace either**, and it is the one module that is not
   part of the application at all. It is a **binary distributed to the customer's own
   machines** (roadmap decision **B1**,
   [#243](https://github.com/NobuData/ouroboros/issues/243)), dialling out to the farm
   gateway: not a service in the stack, not a compose service, and with no port. Adding it
   to the roster would put Go in the task graph, and `yarn test` at the root would then
   need a Go toolchain to pass. `ouroboros-runner/Makefile` is how it is run, and it
   exposes the same verbs everything else does (§ 3).
6. **`ouroboros-docs` is not a workspace.** It is the documentation site — a static
   Docusaurus build with its own React and Docusaurus resolution, its own image and its
   own pipeline — so, like `ouroboros-web`, it keeps its own lockfile and `.yarnrc.yml`
   and `yarn dev` never starts it. `yarn dev:docs` does, on port 3100
   ([#1164](https://github.com/NobuData/ouroboros/issues/1164)).

**Directory names are kebab-case and prefixed `ouroboros-`.** A module directory is
never nested inside another module.

**`schemas/` is not a module and holds no code.** It exists for the one thing a module directory
cannot hold: a contract that more than one module reads. The workflow definition language
([#133](https://github.com/NobuData/ouroboros/issues/133)) is the case that opened it — one
published JSON Schema, a zod validator in `ouroboros-rest` and a pydantic one in
`ouroboros-engine`, and a golden fixture set both suites assert against. Putting it inside either
module would make the other reach across a boundary for it; putting it in `docs/` would make a
runtime contract documentation. The rule for what belongs here is narrow: **a versioned artifact,
with an `$id` or equivalent, that at least two modules read.** A shape one module owns stays in
that module. Both `ci/rest` and `ci/engine` watch it (§ 9), because an edit that ran only one
half is how two implementations of one contract stop agreeing.

The **runner protocol** ([#243](https://github.com/NobuData/ouroboros/issues/243)) is the second
such contract, and the clearest case for the rule: the agent is Go and the gateway is
TypeScript, written by different work streams, so whichever were written first would otherwise
have become the specification. `schemas/runner-protocol/` holds the schema and the golden
fixtures; [`RUNNER_PROTOCOL.md`](RUNNER_PROTOCOL.md) holds the prose and a worked example per
message; `ci/runner` runs
[`verify-runner-protocol.sh`](../scripts/verify-runner-protocol.sh), which fails when the three
stop describing the same protocol.

One consequence of the second contract is worth stating because it changed an existing rule.
`ci/rest` and `ci/engine` used to watch **`schemas/**`** wholesale; they now name
`schemas/workflow-dsl/**` and `schemas/plan/**`, because neither module reads the runner
protocol and a blanket filter queued both suites for a change they cannot be affected by. **A
new contract here does not reach any workflow until its readers name it**, and a contract with
an undeclared reader is the failure this directory exists to prevent — so declaring the reader
is the work, not an oversight to be papered over with a wildcard.

## 2. Every module directory contains

| File | Required | Why |
|---|:---:|---|
| `README.md` | yes | Purpose, stack, run instructions, configuration — the entry point |
| `Dockerfile` | yes, once scaffolded — see the exception below | Every module ships as a container |
| `.dockerignore` | yes, with the Dockerfile | Keeps build context small and secrets out |
| `.gitignore` | yes | Module-local artefacts, so the directory is portable |
| Lockfile | see below | `uv.lock` (Python), `ouroboros-web/yarn.lock` and `ouroboros-docs/yarn.lock` are module-local; the workspace modules share the root `yarn.lock`; `ouroboros-runner` has none, because it has no dependencies |

**`ouroboros-runner` ships no container**, and that is the one exception to the Dockerfile
row. Its artefact is a **binary** that runs on the customer's machine, so a container image
would be a thing nobody deploys. What it ships instead
([#248](https://github.com/NobuData/ouroboros/issues/248)) is a GitHub release per version —
the three binaries, an `install.sh` that verifies them before running anything, and a
`SHA256SUMS` over all four — which a deployment serves to its build machines from its own
origin. A containerised runner for the end-to-end suite
([#262](https://github.com/NobuData/ouroboros/issues/262)) is a test fixture and will say so.

There is exactly one `yarn.lock` per Yarn project, so making `ouroboros-ui` and
`ouroboros-rest` workspaces moved theirs to the root (§ 1). It is still committed and
installs are still immutable — `yarn install --immutable` from inside either module
resolves it, because Yarn finds the workspace root from anywhere inside it. The rule that
did not survive is that a module directory can be lifted out of the repo and still
install; for those two that now takes the root `package.json`, `yarn.lock` and
`.yarnrc.yml` with it. `ouroboros-web` and `ouroboros-docs` are untouched by this and
remain genuinely self-contained.

The repo-root [`.gitignore`](../.gitignore) covers artefacts any module can produce;
module-level `.gitignore` files add what only that toolchain emits. Both exist on
purpose — a module directory should still behave correctly if lifted out of the repo.

### README structure

Module READMEs follow the same five sections so they are skimmable side by side:
**Purpose** → **Stack** → **Run** → **Configuration** → **Layout**, closing with
**Related issues**. `scripts/verify-layout.sh` checks that the first three are present.

## 3. Toolchains

| Module | Language | Package manager | Runtime pin |
|---|---|---|---|
| `ouroboros-ui` | TypeScript | Yarn 4 via corepack | Node 24 |
| `ouroboros-rest` | TypeScript | Yarn 4 via corepack | Node 24 |
| `ouroboros-web` | TypeScript | Yarn 4 via corepack | Node 24 |
| `ouroboros-docs` | TypeScript | Yarn 4 via corepack | Node 24 |
| `ouroboros-engine` | Python 3.12 | [uv](https://docs.astral.sh/uv/) | Python 3.12 |
| `ouroboros-db` | SQL | — (Flyway container) | PostgreSQL 17 |
| `ouroboros-runner` | Go 1.24 | — (no dependencies) | Go 1.24 (a floor, not a pin) |

**TypeScript modules use Yarn 4**, enabled through corepack and pinned by the
`packageManager` field, with `nodeLinker: node-modules` in `.yarnrc.yml`. Both of those
now live in the repo-root `package.json` and `.yarnrc.yml`, once, for every workspace —
a module that carried its own copy could drift from the version the lockfile was written
by. `ouroboros-web` and `ouroboros-docs` are not workspaces and keep both files themselves. CI and Docker builds
run `yarn install --immutable`; a lockfile that does not match the manifests it resolves
fails the build rather than silently updating.

**Python uses uv** — `uv sync` for install, `uv run <cmd>` for everything else. `uv.lock`
is committed. Lint and format are ruff; tests are pytest.

**Go uses the toolchain and nothing else.** `ouroboros-runner` has **no dependencies** and is
meant to keep none: it is distributed to machines nobody here administers, so every dependency
is a supply-chain surface on somebody else's laptop, and the standard library covers what an
agent does — a socket, JSON, a subprocess, a file. There is therefore no lockfile, and
`go.mod`'s `go 1.24` is a **floor** rather than a pin: it is the oldest toolchain the module
compiles with, and `ci/runner` builds with exactly that so the claim stays true. Lint is
`golangci-lint` v2; format is `gofmt`, which has no options; tests are `go test` with the
**race detector**, because the agent runs an executor, a heartbeat ticker and a log shipper
against one connection. Its verbs are a
[`Makefile`](../ouroboros-runner/Makefile) rather than a `package.json` adapter, for the reason
§ 1 limit 5 gives.

**SQL uses Flyway from its container**, so no module requires a local Java install — a
Flyway on the developer's own PATH is used when there is one, and neither is needed to
work on anything else. `ouroboros-db` is a Flyway project in the ordinary sense:
[`flyway.toml`](../ouroboros-db/flyway.toml) holds every setting that is a rule rather
than a connection, [`migrations/`](../ouroboros-db/migrations) holds the SQL, and
[`scripts/`](../ouroboros-db/scripts) names the things anyone does to a database —
`migrate`, `info`, `validate`, a `clean-dev` that refuses anything but a development one,
and the `dev` that brings the compose stack up and migrates it in one step. Its tests are
POSIX shell, run by `scripts/run-tests.sh ouroboros-db/tests`.

### Standard task names

Each toolchain exposes the same verbs, so CI, the workspace runner and humans can all
rely on them:

| Task | TypeScript | Python | SQL | Go | From the repo root |
|---|---|---|---|---|---|
| install | `yarn install --immutable` | `uv sync` | — | `make install` | `yarn install` |
| dev | `yarn dev` | `uv run dev` | `scripts/dev` | `make dev` | `yarn dev` |
| lint | `yarn lint` | `uv run ruff check .` | — | `make lint` | `yarn lint` |
| typecheck | `yarn typecheck` | — (ruff only; a type checker is post-MVP) | — | `make typecheck` (`go vet`) | `yarn typecheck` |
| format | (Prettier, via `yarn lint`) | `uv run ruff format --check .` | — | `make format` (`gofmt`, checked) | (with `lint`) |
| test | `yarn test` | `uv run pytest` | `scripts/run-tests.sh` | `make test` | `yarn test` |
| build | `yarn build` | (container build) | — | `make build` · `make cross` | `yarn build` |

The last column is the same verb run across every module at once, through Turborepo
(§ 1). It is a fan-out, not a reimplementation: `yarn lint` at the root runs each
module's own `lint`, so there is no second definition of what linting means.

**The Go column is not reached from the root**, and deliberately: `ouroboros-runner` is not a
workspace (§ 1 limit 5), so `yarn test` at the repository root does not need a Go toolchain and
does not run the agent's suite. `ci/runner` runs those verbs, from that directory, through that
Makefile — which is the same bargain every other module's workflow makes.

The `dev` verb is the one with an ordering. `ouroboros-db`'s is not a process — it starts
PostgreSQL from the compose stack, waits for the healthcheck, migrates, and exits — which
is what lets the other three declare it as a dependency and start against a database that
is already current.

CI runs the locked form of each install — `yarn install --immutable` and
`uv sync --locked` — so a lockfile that has drifted from its manifest fails the run
instead of being silently refreshed.

## 4. Configuration & environment variables

Two rules, and one enumerated exception:

1. **`PORT` is unprefixed.** Every service reads its listen port from `PORT`, because
   that is what container platforms set. Standard platform variables (`NODE_ENV`,
   `HOSTNAME`) likewise stay unprefixed.
2. **Everything Ouroboros-specific is prefixed `OURO_`.** `OURO_DATABASE_URL`,
   `OURO_ENGINE_URL`, `OURO_ENGINE_SHARED_SECRET`, and so on. The prefix makes it obvious at a
   glance which variables belong to this system, and lets a container inherit unrelated
   environment without collision.
3. **A library's own canonical variable keeps its own name.** Today that is exactly two:
   `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`, which BetterAuth reads for itself, its CLI
   reads when it generates the auth schema, and its documentation names on every page
   ([#700](https://github.com/NobuData/ouroboros/issues/700), roadmap decision **A9**).
   Renaming them would buy consistency at the price of a setting nobody can look up, and
   of a library that quietly reads a *second*, unset variable of its own beside ours.

   This is an exception to rule 2, not a loosening of it: a variable qualifies only when
   the software that reads it is not ours and already names it. Anything Ouroboros itself
   reads is `OURO_`-prefixed, and the list above is the whole of the exception —
   `ouroboros-rest`'s configuration schema asserts it in `configuration.spec.ts`.

Configuration is **validated at boot and fails fast** — zod in the NestJS layer,
pydantic-settings in the engine. A missing or malformed variable exits non-zero naming
the exact variable; it never surfaces as a stack trace on the first request.

Configuration is read from **the process environment layered over `.env` files**, in this
order — later wins:

1. the repo-root `.env`,
2. the module's own `.env` (the more specific file wins, as below),
3. the real process environment.

The process environment coming last is what makes the rest safe. A container is
configured by exactly what it was started with, whatever files happen to be lying around
its image; a single run can still be overridden without editing anything
(`OURO_LOG_LEVEL=debug uv run dev`); and the files stay what they look like — defaults
for a checkout, not a second source of truth competing with the platform. Copy the
template, edit it, and `yarn dev` works with nothing exported.

All three services implement exactly that list, deliberately in step:
[`settings._ENV_FILES`](../ouroboros-engine/src/ouroboros_engine/settings.py) in the
engine, [`ENV_FILES`](../ouroboros-rest/src/modules/config/dotenv.ts) in the NestJS
layer, and [`envFiles`](../ouroboros-ui/env-files.ts) in the UI. None of them reads a file
a test hands it an environment — a suite whose result depends on what a developer has in
their `.env` fails on one machine and passes on another.

They are parallel implementations rather than one shared module because the first is
Python; what is shared is the ordering, and each names the other two. The UI's differs in
the two ways Next.js forces and no others: its list holds **only** the repo-root file,
because Next.js has already loaded the module's own from the project directory before any
of it runs; and it fills `process.env` in place rather than composing an environment,
because that is what an application reading `process.env` needs. It fills only names that
are still absent, which is the same precedence expressed against a global. The call site
is [`instrumentation.ts`](../ouroboros-ui/instrumentation.ts) rather than
`next.config.ts` — a standalone build serialises the config and never evaluates that file
again, so an environment assembled there would be the build machine's, frozen into the
image.

Note that `turbo` does **not** load `.env`. `globalDependencies` in `turbo.json` puts it
in the task hash and `globalEnv` decides which variables survive turbo's strict
environment filter; neither reads the file. That is precisely why the services read it
themselves.

Real `.env` files are never committed; the repo-root [`.env.example`](../.env.example)
documents every `OURO_*` variable — and the two exceptions above — with its development
default, and is the file that is.
A module may add its own `.env.example` for the variables only its tooling reads — as
[`ouroboros-db`](../ouroboros-db/.env.example) does for the database `run.sh` migrates —
but the root file stays the complete list, and the module's is a subset of it. The more
specific file wins where both declare a variable.
A variable that no longer appears there is a variable a developer cannot discover, so
[`verify-dev-env.sh`](../scripts/verify-dev-env.sh) fails the build when the template
falls behind either the compose stack or a module README. Secrets are redacted from any
configuration logging.

### Port map (development defaults)

| Service | Port |
|---|---|
| `ouroboros-ui` | 3000 |
| `ouroboros-rest` | 4000 |
| `ouroboros-engine` | 8000 |
| `ouroboros-db` (PostgreSQL) | 5432 |
| `ouroboros-docs` | 3100 |

`ouroboros-web` also defaults to 3000; it is the marketing site and is not part of the
application compose stack, so the two are never up at once. `ouroboros-docs` takes 3100
precisely so it can run beside either.

## 5. Containers

Every module ships a **multi-stage** `Dockerfile` following the pattern already proven
in [`../ouroboros-web/Dockerfile`](../ouroboros-web/Dockerfile):

- separate `deps` → `build` → `runtime` stages, so the runtime image carries no
  toolchain;
- installs are **immutable** from the committed lockfile;
- the process runs as a **non-root user**;
- a `HEALTHCHECK` hits the service's liveness endpoint;
- a `.dockerignore` keeps `.git`, `node_modules`, build output and `.env*` out of the
  build context.

**A workspace module builds from the repository root.** `ouroboros-ui` and
`ouroboros-rest` install from the lockfile at the root (§ 3), so their build context has
to contain it — a context of the module directory alone cannot run an immutable install
at all:

```bash
docker build -f ouroboros-ui/Dockerfile -t ouroboros-ui .    # from the repo root
```

Two consequences, both of which the first such image
([#47](https://github.com/NobuData/ouroboros/issues/47)) settles for the ones that
follow:

- **The ignore file is named for the Dockerfile**, as
  [`ouroboros-ui/Dockerfile.dockerignore`](../ouroboros-ui/Dockerfile.dockerignore).
  BuildKit reads `<dockerfile>.dockerignore` in preference to
  `<context>/.dockerignore`, which is what keeps the ignores in the module they belong
  to: a root `.dockerignore` would apply to every image in the repo, and a
  `<module>/.dockerignore` would apply to nothing while looking exactly like the file
  that governs the build.
- **It is an allow-list** — `*`, then the paths the build reads. With the whole
  repository as the context, a deny-list grows a hole every time a directory is added at
  the root, and what leaks past it is not only size.

This applies only to the modules that *install* through the root lockfile.
`ouroboros-engine`'s `package.json` is a workspace adapter over a `uv` project and
`ouroboros-db`'s is one over Flyway, so neither image needs anything at the root, and
`ouroboros-web` is not a workspace at all: all three build from their own directory with
a plain `.dockerignore` beside the Dockerfile.

**A runtime with no bundler ships two dependency trees out of one lockfile.** A Next.js
module has a standalone output to lean on; anything else — `ouroboros-rest`
([#36](https://github.com/NobuData/ouroboros/issues/36)) is the first — needs a real
`node_modules` in the runtime, and it must not be the tree the build compiled against. So
the `deps` stage runs `yarn workspaces focus --production <module>` **first**, copies the
result aside, and only then installs the full tree:

```dockerfile
RUN yarn workspaces focus --production ouroboros-rest \
    && cp -R node_modules /production \
    && yarn install --immutable
```

In that order both trees come from the same lockfile and the same cache — nothing is
resolved twice, and neither tree is a subset produced by deleting directories out of the
other. The `--immutable` on the second install is the guard that a focused install did not
rewrite `yarn.lock`. Trimming the production copy of files no running process reads —
`*.d.ts`, `*.map` — is worth about a third of the 300 MB budget, and belongs to that copy
alone: the build stage type-checks against the full tree, where a missing declaration is a
failed compile rather than a smaller image.

**A Python module installs its project rather than copying its sources.**
[`ouroboros-engine`](../ouroboros-engine/Dockerfile)
([#53](https://github.com/NobuData/ouroboros/issues/53)) is the first, and what its
stages hand along is one directory — the virtual environment. `deps` runs `uv sync
--locked --no-dev --no-install-project`, so the expensive layer is keyed on
`pyproject.toml` and `uv.lock` alone; `build` re-runs the same sync with the sources
present and `--no-editable`, which adds the project to that environment as a real
install. `--locked` is this toolchain's `--immutable`.

The `--no-editable` is the part worth writing down. An editable install is a link back to
`src/`, which the runtime stage does not copy — but more than that, three things a Python
service usually documents are only true of an *installed* one: a version read from
distribution metadata, a data file the wheel force-includes travelling beside its package,
and a settings module that finds no `.env` above itself and is therefore configured by the
process environment alone. Copying `src/` into an image leaves all three subtly untrue.
Every stage must also share one base image and one environment path: `uv` writes absolute
shebangs, so a venv copied to a different path, or onto a different interpreter, is a set
of entry points pointing at nothing.

**A task image answers to fewer of these rules, and says which.** Not every image is a
service. [`ouroboros-db/Dockerfile`](../ouroboros-db/Dockerfile) is the migrations, the
Flyway project configuration that applies them and the entrypoint that turns the module's
`OURO_*` variables into a connection, on the `flyway/flyway:13-alpine` the rest of the
repository already migrates with — it starts, applies what is pending, and exits. So it is a single stage (the
artefact is the committed `.sql` files; there is no build to keep out of a runtime),
installs nothing (its one dependency is the base image), and declares no `HEALTHCHECK`
(its exit status is the answer, which is what makes it usable as a Kubernetes Job or a
deploy step). It still drops root, still allow-lists its build context, and still carries
no credential. A task image that departs from a rule above states which one and why, in
the Dockerfile — and [`verify-dev-env.sh`](../scripts/verify-dev-env.sh) asserts the
parts it does keep, including that the overlay which re-enables `flyway clean` is not
inside it.

### The local development stack

The repo-root [`docker-compose.yml`](../docker-compose.yml) is the whole local stack:
PostgreSQL 17 plus the Flyway pass that migrates it
([#10](https://github.com/NobuData/ouroboros/issues/10)), and the three application
services on top ([#55](https://github.com/NobuData/ouroboros/issues/55)). One file rather
than two, so there is only ever one stack to bring up, split by profile:

```bash
docker compose up                  # database, migrated and listening on :5432
docker compose --profile full up   # …and engine, rest and ui, in that order
docker compose down -v             # reset — drops the named volume and all data
```

The data tier carries **no profile at all**, which is what keeps it in every run: the
application services name `full`, and a bare `up` is still the database and its
migrations. `--profile db` selects that same subset by name.

`yarn dev` (§ 1) drives this same file rather than a second one:
[`ouroboros-db/scripts/dev`](../ouroboros-db/scripts/dev) is `up --detach --wait db`
followed by the compose stack's own `flyway` service. Going through compose for both is
what guarantees the migration lands in the database that was just started: this file
interpolates one set of database credentials, and it reaches the server and the migrator
alike.
[`ouroboros-db/run.sh`](../ouroboros-db/run.sh) answers the other question, migrating a
database wherever it happens to be, and reads the module's own `.env` to do it.

Six rules keep it reproducible:

1. **Images are pinned** to a major version (`postgres:17-alpine`, `flyway/flyway:13`),
   never `latest`, so two developers a month apart get the same database.
2. **Dependencies wait on healthchecks, never on sleeps.** The migrator starts on
   `condition: service_healthy`, which is what stops the first migration racing the
   restart PostgreSQL performs at the end of its own initialisation; `ouroboros-rest`
   starts on `service_completed_successfully`, because a service that came up beside a
   *failed* migration would answer requests against a schema that is not this checkout's.
   The probe each condition reads belongs to the image (§ 5), never to this file — what
   the stack adds is `start_interval`, the rate a cold container is probed at before its
   first success, so a chain four deep comes up in seconds rather than in image intervals.
3. **Every credential is interpolated with a development default** —
   `${OURO_DB_USER:-ouroboros}`. A clean checkout runs with no `.env` at all, and a
   literal credential never enters the file.
4. **Addresses are the opposite: they are literals.** `db:5432` and `engine:8000` are
   what a container resolves and `localhost:4000` is what a browser does, and neither is
   the developer's to change — `OURO_DATABASE_URL` as `.env.example` documents it, at
   `localhost`, is the one value that cannot work inside the network. Interpolating an
   address would let a correct `.env` break the stack.
5. **Published ports name the loopback interface** — `127.0.0.1:5432:5432`. A
   development password is a real password to anything that can reach the port, and
   Docker's default is every interface on the machine.
6. **Only what a browser has to reach is published at all.** `ouroboros-ui` on 3000 and
   `ouroboros-rest` on 4000, plus the database for the tooling on the host that migrates
   and inspects it. `ouroboros-engine` publishes nothing: it is reachable at `engine:8000`
   from inside the stack and at no address the host has, which is
   [`ARCHITECTURE.md`](ARCHITECTURE.md) § 2's boundary made true by the topology instead
   of by a rule somebody has to keep.

## 6. Code style

[`.editorconfig`](../.editorconfig) at the repo root is authoritative for indentation,
encoding, line endings and final newlines. Language formatters must agree with it rather
than override it. **Line length is a linter's concern, not EditorConfig's** — it is
declared only where a formatter genuinely enforces it, so prose, tables and generated
markup are not flagged for being unwrappable.

- **TypeScript** — 2 spaces, double quotes (matching `ouroboros-web`), wrapped at ~100
  columns. ESLint flat config; Prettier in the NestJS layer.
- **Python** — 4 spaces, 88 columns, enforced by ruff, which both lints and formats.
- **Go** — **tabs**, and no maximum line length, because both are gofmt's and gofmt has no
  options. Every other language here has a formatter with an opinion that can be configured to
  match `.editorconfig`; Go has one that cannot, so `.editorconfig` matches *it*. Comments are
  the module's documentation and are written as such —
  [`ouroboros-runner`](../ouroboros-runner) has no separate API reference, and `go doc` is what
  a reader gets.
- **SQL** — 2 spaces, 100 columns, lower-case keywords, one concern per migration.
- **Markdown** — prose wrapped at ~90 columns by review convention; tables and link-heavy
  lines are exempt. Trailing whitespace is preserved because two trailing spaces are a
  hard line break, and indentation is left unset because list markers dictate it.
- **YAML** — 2 spaces, never tabs.
- **Lockfiles and `LICENSE`** — every rule unset; they are never reformatted.

CSS carries **no hard-coded colour or spacing values** — everything is a design token
from the shared token sheet [`design/tokens.css`](design/tokens.css)
([#16](https://github.com/NobuData/ouroboros/issues/16), documented in
[`DESIGN_TOKENS.md`](DESIGN_TOKENS.md)), so light and dark themes swap by redefining
variables. A colour literal belongs in that sheet's three palette blocks and nowhere else;
[`verify-tokens.sh`](../scripts/verify-tokens.sh) fails a build where one escapes, and
re-derives every published contrast ratio from the sheet so a palette edit cannot quietly
drop below WCAG AA. Font sizes are rem-based; px font sizes are lint-banned so the user
font-scale preference scales every surface.

## 7. Git & GitHub

- **Branches:** `ticket-<issue-number>`, cut from `main`.
- **Commits:** `Fix #<number> - <concise title>`.
- **Pull requests:** into `main`, body carries what/why, how to test, risks, and
  `Closes #<number>`.
- **Issue titles:** `<project>: [<epic>.<issue>] <title>`, e.g.
  `ouroboros-db: [3.2] Baseline tenancy schema — tenants & domains`.
- **Labels:** scope (`mvp`, `v2`), module (`ui`, `rest`, `db`, `engine`), cross-cutting
  (`infra`, `design`, `ci`, `documentation`), plus `epic` on parent issues.
- **Roadmap status:** the roadmap documents in `docs/` carry 🟡 Open / 🟢 Done markers
  per issue; closing an issue updates its marker in the same PR.

### Templates

The new-issue page offers two YAML issue forms
([`.github/ISSUE_TEMPLATE/`](../.github/ISSUE_TEMPLATE)) that collect the anatomy every
roadmap issue shares — release scope, effort, affected systems, problem statement,
solution, acceptance criteria, dependencies, stack. **Feature** files a Feature and
seeds the title convention; **Bug** files a Bug. Blank issues are disabled so nothing
arrives without that structure; re-type a Feature to **Task** for scaffolding,
infrastructure, CI or documentation work.

[`.github/pull_request_template.md`](../.github/pull_request_template.md) auto-populates
every pull request with what/why, changes, how to test, risk notes, `Closes #<number>`,
and the checklist for the conventions above.

### Labels are code

The label set lives in [`.github/labels.yml`](../.github/labels.yml) — name, colour and
description for every label this repository defines — so it is reviewable in a diff and
can be rebuilt from the checkout:

```bash
scripts/sync-labels.sh --dry-run   # report drift
scripts/sync-labels.sh             # create what is missing, update what has drifted
```

The sync is idempotent and **never deletes**: a label on GitHub that the file does not
define is reported and left alone, because deleting one silently strips it from every
issue carrying it. Colours are six hex digits with no leading `#`; `mvp` is the brand
accent cyan `#3dd6f5`.

## 8. Versioning

Each module is versioned **independently** with semver in its own manifest
(`package.json` / `pyproject.toml`). There is no repo-wide version. A change to
`ouroboros-rest` bumps only `ouroboros-rest`. Pre-1.0 modules use `0.x` and may break
between minors.

`ouroboros-runner`'s manifest for this purpose is
[`VERSION`](../ouroboros-runner/VERSION), a file holding the semver and nothing else. Go has no
version field in `go.mod` — that file names the module and its language floor — so rather than
invent a second place to write one, the module keeps one file and its
[`Makefile`](../ouroboros-runner/Makefile) stamps the value into the binary at link time. That
is what makes `ouroboros-runner version` and every `hello` frame report a real version instead
of a constant somebody forgot to bump.

**Where a version is shown.** A person reads the application's version at the foot of the
account menu: `ouroboros-ui/app/version.ts` imports the module's own `package.json`, so the
string is the manifest's and is written nowhere else. `ouroboros-rest` reports its own on
`GET /api/v1` and in `info.version`. The documentation site prints no module version: the end
of its navbar names the **release** its pages describe — `RC1` today — from `RELEASE` in
`ouroboros-docs/site.constants.ts`, which changes when a release is cut
([`ROADMAP_OOE_RC1.md`](ROADMAP_OOE_RC1.md)), not when a module is bumped.

## 9. CI

Workflows are **path-filtered** so a PR only runs the checks it can affect
([#11](https://github.com/NobuData/ouroboros/issues/11)):

```
ouroboros-ui/**     ─▶ ci/ui      lint · typecheck · test · build
                    ─▶ publish/ui     the product UI image, pushed from main
ouroboros-rest/**   ─▶ ci/rest    lint · typecheck · test · build
                    ─▶ publish/rest   the service image, pushed from main
ouroboros-engine/** ─▶ ci/engine  ruff · pytest
                    ─▶ publish/engine the engine image, pushed from main
ouroboros-db/**     ─▶ ci/db      flyway migrate · validate · constraints
                    ─▶ publish/db     the migration image, pushed from main
ouroboros-runner/** ─▶ ci/runner  make install · format · lint · typecheck · test · build
                    ─▶ cross/runner   linux/x86_64 · linux/arm64 · darwin/arm64, build only
                    ─▶ package/runner make release · sha256sum -c, every event
                    ─▶ release/runner ouroboros-runner-v<VERSION>, pushed from main
ouroboros-docs/**   ─▶ ci/docs    lint (eslint · stylelint · markdownlint) · typecheck · test · build
                    ─▶ publish/docs   ghcr.io/nobudata/ouroboros-docs, pushed from main

package.json        ─▶ ci/ui + ci/rest   the workspace both resolve through
yarn.lock
turbo.json
.yarnrc.yml

schemas/workflow-dsl/**  ─▶ ci/rest + ci/engine  the contracts both services validate against
schemas/plan/**

schemas/runner-protocol/**  ─▶ ci/runner   the wire contract the agent implements
docs/RUNNER_PROTOCOL.md

docs/design/tokens.css · docs/brand/**   ─▶ ci/docs   the brand copies the site checks for drift
mockup logos · ouroboros-ui's tab icons
.env.example                             ─▶ ci/docs   the sources its reference checks read
ouroboros-ui/app/**/page.tsx             ─▶ ci/docs   the routes its coverage gate holds to docs-coverage.json
ouroboros-runner/{cmd/…/main.go,install.sh}
```

Those four are the one filter that is not a directory. Since the TypeScript modules
became workspaces (§ 1) the lockfile they install from lives at the root, so a change to
it can break both builds without touching either module — and a filter that misses it
would report nothing at all. `ouroboros-web` is unaffected: it is not a workspace, and
`docker-publish.yml` watches only its own directory.

The shared contracts are the same argument for a different pair (§ 1,
[#133](https://github.com/NobuData/ouroboros/issues/133)). The workflow DSL is one published
schema with two validators over it and a golden fixture set both suites assert against, and it
lives in neither module because neither owns it — so an edit there has to run both, or the two
validators can stop agreeing with no check saying so.

They are named contract by contract rather than as `schemas/**`, which is what these filters
used to be. The runner protocol arrived in that directory with
[#243](https://github.com/NobuData/ouroboros/issues/243) and is read by neither TypeScript nor
Python, so a blanket filter queued two suites for a change they cannot be affected by — which
is the *opposite* of what path filtering is for. The cost is that a new contract reaches no
workflow until its readers name it, and § 1 argues that is the right cost.

The documentation site's filter is the widest of the non-directory ones, and for the same
reason ([#1168](https://github.com/NobuData/ouroboros/issues/1168)): `ci/docs` holds the site's
brand copies byte-identical to their sources, and its reference checks read `.env.example` and
the runner's usage text. An edit to any of those can break the site without touching
`ouroboros-docs/`. ouroboros-ui's tab and home-screen icons are named file by file, so a change
to the rest of the product UI never queues the docs.

Those inputs reach the site through `ci/docs` only, never through its image.
[`ouroboros-docs/Dockerfile`](../ouroboros-docs/Dockerfile)
([#1206](https://github.com/NobuData/ouroboros/issues/1206)) builds with the module directory as
its context, like `ouroboros-web`'s (§ 5), so the brand copies, the generated configuration
reference and the screenshots are committed rather than produced at image build — and `ci/docs`
is what holds each copy to its source. The image is `nginx-unprivileged` serving the static
build on 8080, as roadmap decision D8 specifies.

`publish/docs` ([#1207](https://github.com/NobuData/ouroboros/issues/1207), roadmap decision D9)
pushes it, and departs from the application images' publish jobs in two ways, each D9's. The
**whole job** is skipped on a pull request (`if: github.event_name != 'pull_request'`), so a pull
request runs `ci/docs` alone and builds no image — a fork's never reaches the login. And it
pushes one tag more than the applications do: `latest`, the short and full commit sha, and the
module's `package.json` version. It still `needs: ci`, so a red `ci/docs` publishes nothing. The
registry is the applications' own, `ghcr.io/nobudata`
([#57](https://github.com/NobuData/ouroboros/issues/57) moved it from D9's
`registry.apiome.dev`), reached with the workflow's token. `DOCS_SITE_URL` comes from the
repository variable of that name when it is set. `scripts/verify-ci.sh` asserts the job, its
gate, its guard, the registry, the image name and the tags.

Because `publish/docs` builds nothing on a pull request, the image is proven inside `ci/docs`
instead ([#1208](https://github.com/NobuData/ouroboros/issues/1208)): it is built with
`load: true` and no push — so no credential is involved and a fork's pull request runs it too —
and `ouroboros-docs/scripts/smoke-image.sh` runs it and probes `/healthz`, the section roots, a
deep page, a 404 and the footer's copyright line. A green build that serves nothing therefore
turns `ci/docs` red, and `needs: ci` keeps it unpublished. The build shares `publish/docs`'
cache scope, so the publish build replays it.

`docs/RUNNER_PROTOCOL.md` is the other unusual entry, and the second document in this table
after mockup 05: it is not documentation *about* the code, it is half of a contract, and
`ci/runner` asserts that it still agrees with the schema and the fixtures. An edit to it that
ran nothing would be an edit to the specification with no check that the specification is still
consistent.

One file per module — [`ui.yml`](../.github/workflows/ui.yml),
[`rest.yml`](../.github/workflows/rest.yml),
[`engine.yml`](../.github/workflows/engine.yml),
[`db.yml`](../.github/workflows/db.yml),
[`runner.yml`](../.github/workflows/runner.yml),
[`docs.yml`](../.github/workflows/docs.yml) — each watching its own directory and its own
definition. Four rules keep them interchangeable:

1. **The job name is the status check name.** `ci/ui`, `ci/rest`, `ci/engine`, `ci/db`,
   `ci/runner` and `ci/docs` are what GitHub names the check runs and therefore what branch protection is
   configured against; renaming a job silently un-requires the check.
2. **A version is pinned once.** Node lives in the `node-version` default of
   [`.github/actions/node-module`](../.github/actions/node-module/action.yml), the
   pipeline `ouroboros-ui`, `ouroboros-rest` and `ouroboros-docs` share; Python lives in `engine.yml`'s
   `PYTHON_VERSION`; **Go 1.24** lives in `runner.yml`'s `GO_VERSION`, beside the
   `GOLANGCI_LINT_VERSION` that pins the linter to an exact release. No workflow carries a pin
   of its own.
3. **A module's checks activate with its scaffold.** `ouroboros-rest` is still a README,
   so each workflow asks
   [`.github/actions/scaffold-gate`](../.github/actions/scaffold-gate/action.yml) for
   the module's manifest first and reports why it stopped when there is not one. The
   pull request that adds the `package.json` or `pyproject.toml` is the one that turns
   the checks on — no workflow is edited. `db.yml` and `runner.yml` carry no gate, because
   both modules were scaffolded by the pull request that added their workflow, and a
   condition that is true on every run is one nobody would notice becoming always false.
4. **Actions are pinned to a release**, never to `@main`, and every workflow asks for no
   more than `contents: read`. **One job is granted more, by name**: `release/runner`
   ([#248](https://github.com/NobuData/ouroboros/issues/248)) needs `contents: write` to create
   a GitHub release, and gets it on the job rather than the workflow — so no other job, and no
   pull request, ever holds it. `scripts/verify-ci.sh` asserts it is the only grant.

`ci/db` runs in two halves, and the order is deliberate — the cheap half first, so a
misnamed migration is reported before a database is waited on.

**What needs no database** — migration naming, the pinned images and healthcheck gate,
the Flyway project's own settings, credential hygiene, the environment template — then
the module's tooling tests ([`ouroboros-db/tests`](../ouroboros-db/tests)), which
exercise the migration runner and its `scripts/` wrappers against stubbed runners.
Seconds, no daemon, no network.

**The live pass** ([#24](https://github.com/NobuData/ouroboros/issues/24)): a
`postgres:17-alpine` service container — the same image
[`docker-compose.yml`](../docker-compose.yml) pins, so a pull request proves what a
developer gets — migrated from empty by `ouroboros-db/scripts/migrate`, validated by
`ouroboros-db/scripts/validate`, then asked what it actually enforces by
[`tests/constraints.sql`](../ouroboros-db/tests/constraints.sql). A second database is
migrated twice with the dev-seed overlay and asserted by
[`tests/seed.sql`](../ouroboros-db/tests/seed.sql), which is both the seed's content
check and its idempotency check — every assertion in it says *exactly one*.

**The published artefacts**: every one of the four application workflows carries a second
job — `publish/ui`, `publish/rest`, `publish/engine`, `publish/db` — which builds that
module's `Dockerfile` (§ 5) and pushes it to the GitHub Container Registry
([#57](https://github.com/NobuData/ouroboros/issues/57)) as `ghcr.io/nobudata/ouroboros-<module>`,
tagged `latest`, with the seven-character commit sha and with the full one. The push uses the
workflow's own token (`packages: write` on that job alone), so there is no registry secret, and
the packages are public. [`docker-compose.ghcr.yml`](../docker-compose.ghcr.yml) runs the
published `ui`, `rest` and `engine` in the development stack.

`runner.yml`'s jobs after `ci` are not among them. `cross/runner` **builds** the agent for all
three target architectures and publishes nothing, because this module's artefact is a binary
for somebody else's machine rather than an image for a deployment (§ 2) — and it builds rather
than tests them because an `arm64` binary cannot be run on the `x86_64` runner. It carries the
same `needs: ci` gate a publish job does, for the same reason: a cross build of a checkout
that has not been linted or tested is an artefact nothing has run.

The release is two more jobs ([#248](https://github.com/NobuData/ouroboros/issues/248)), split
by what each may do. `package/runner` runs `make release` and checks the result with
`sha256sum -c` on every event, read-only, so a release that stops assembling fails the pull
request that broke it. `release/runner` publishes exactly those bytes — it downloads the
artifact rather than rebuilding — as the GitHub release `ouroboros-runner-v<VERSION>`, only on a
push to `main`, behind `ci`, every `cross` target and the package, and it never replaces a
release that exists: the version is the identity, so the way to publish is to bump `VERSION`.

Each one `needs: ci`, and that is the reason a publish job lives in its module's workflow
rather than in one of its own: the image is exactly the checkout the job above proved. For
`ouroboros-db` that is SQL applied to a real PostgreSQL, validated and asserted against;
for `ouroboros-rest` it is a service that answered over a socket against a migrated
database; for the other two it is a linted, tested, building module. A red run publishes
nothing, and a second workflow watching the same directory would publish on a schedule
nothing orders against the checks.

The build itself runs on every event and needs no credential, so a Dockerfile that stops
building fails the pull request that broke it; only the login and the push are held back
to a push on `main`, which is also what makes the job safe on a fork's pull request, where
there are no secrets to push with. The two Yarn workspaces build from the **repository
root** and the other two from their **module directory**, for the reason § 5 gives — which
is also why `ouroboros-ui` and `ouroboros-rest` carry a `Dockerfile.dockerignore` and
`ouroboros-db` and `ouroboros-engine` a plain `.dockerignore`.

`ouroboros-web` is the one image published from elsewhere:
[`docker-publish.yml`](../.github/workflows/docker-publish.yml) is its whole pipeline,
because the marketing site is not a workspace and has no `ci/` check of its own to hang a
`needs:` on.

Two things about the live pass are worth stating, because they are what make it worth
running. It uses the module's own `scripts/` commands rather than a `flyway` invocation
written into the workflow, so CI and a laptop apply the same checkout under the same
rules — both read [`flyway.toml`](../ouroboros-db/flyway.toml). And `validate` compares
checksums, not behaviour: a `unique` on the wrong columns, a cascade left off or a check
that accepts what it should reject passes it untouched, which is why the `.sql` suites
exist and why **a migration that adds a rule adds its assertion in the same change.**

**One workflow is deliberately outside all of this.**
[`e2e.yml`](../.github/workflows/e2e.yml) runs the end-to-end smoke suite
([#56](https://github.com/NobuData/ouroboros/issues/56)) on a nightly `schedule` and on
`workflow_dispatch`, and on no pull request — so it declares no path filter and appears in
none of the routing above. Two reasons, and both are about honesty rather than
convenience. It is the one job that touches every module at once — three image builds, a
five-service compose stack, a migrated and seeded database, a browser — so a filter honest
enough to catch what could break it would match nearly every pull request in the
repository. And a `pull_request` trigger would falsify every `check_route` assertion in
`verify-ci.sh`, whose whole subject is that a change runs *exactly* the workflows it can
affect. It runs from [`tests/e2e/scripts/run.sh`](../tests/e2e/scripts/run.sh), the same
command a developer runs, for the reason rule 2 above gives.

One consequence of filtering by path is worth stating: **a check that does not run does
not report.** These four are advisory today. Marking one *required* in branch protection
would leave every pull request that does not touch its module waiting for a check that
will never arrive, so making them required means giving each one a companion job that
reports the skip — not simply ticking the box.

Repo-level checks are dependency-free POSIX shell and safe to run locally at any time:

| Script | What it asserts |
|---|---|
| [`verify-layout.sh`](../scripts/verify-layout.sh) | Module directories, README sections, root docs, `.editorconfig` coverage |
| [`verify-github-config.sh`](../scripts/verify-github-config.sh) | Label definitions parse and cover the taxonomy; issue forms and PR template carry their required sections |
| [`verify-dev-env.sh`](../scripts/verify-dev-env.sh) | Compose stack pins, healthchecks and interpolates its credentials; `.env.example` declares every variable read; migrations are named to the rule; the migration image pins the same Flyway, drops root, allow-lists its context and carries neither a credential nor the `clean` overlay |
| [`verify-ci.sh`](../scripts/verify-ci.sh) | Status-check names; path filters route each change to exactly the workflows it can affect; toolchain pins live in one place; every step waits for its scaffold; `ci/db` still starts a database, migrates it, validates it and runs both `.sql` suites, against the PostgreSQL the development stack pins; and that every module still carries a `publish/<module>` job which builds its image on every event, from the context § 5 gives it, and pushes it only behind a green `ci/<module>` |
| [`verify-workspace.sh`](../scripts/verify-workspace.sh) | The decisions in [`DECISION_WORKSPACE_TOOLING.md`](DECISION_WORKSPACE_TOOLING.md) still hold: the roster is these four modules with `ouroboros-web` outside it, one lockfile, both versions pinned exactly, every repo-level verb reaching a declared task and every task a verb, nothing Docker-facing cached, and every script that reads above its own package declaring it in that task's inputs |
| [`verify-brand.sh`](../scripts/verify-brand.sh) | [`BRAND.md`](BRAND.md) and [`brand/`](brand) agree: every asset is a PNG with an alpha channel, at the size the document publishes, named and linked by it |
| [`verify-tokens.sh`](../scripts/verify-tokens.sh) | [`design/tokens.css`](design/tokens.css) parses to exactly three palette blocks with no literal outside them, both dark blocks are identical, every colour is themed in both palettes, the dark palette still matches the mockups' sheet, the preview page carries no literal, and every contrast ratio [`DESIGN_TOKENS.md`](DESIGN_TOKENS.md) publishes is the recomputed one, at or above its minimum |
| [`verify-favicons.sh`](../scripts/verify-favicons.sh) | The favicon set in [`../ouroboros-ui/public`](../ouroboros-ui/public) is the size and colour type each file promises, `favicon.ico` carries every resolution it should, the manifest names only files that exist, and [`BRAND.md`](BRAND.md) and the module README still describe the set on disk |
| [`verify-architecture.sh`](../scripts/verify-architecture.sh) | [`ARCHITECTURE.md`](ARCHITECTURE.md) carries its required sections, renders its diagrams, states every invariant, resolves every link, and documents exactly the `OURO_*` variables `.env.example` declares |
| [`verify-runner-protocol.sh`](../scripts/verify-runner-protocol.sh) | The runner protocol's three halves still describe one protocol: every message type has a section in [`RUNNER_PROTOCOL.md`](RUNNER_PROTOCOL.md), a worked example in `schemas/runner-protocol/fixtures/valid/` and a case in `expected.json`; every example in the document is byte-identical to the fixture it names; every committed fixture is asserted against and every frame a transcript replays exists; every diagnostic code is documented and implemented; and the published limits agree across the schema, the document and the Go constants |
| [`run-tests.sh`](../scripts/run-tests.sh) | Runs every shell suite — `scripts/tests/*.test.sh` for the tooling above, and each module's own `tests/*.test.sh`, as [`ouroboros-db`](../ouroboros-db/tests) has. Name a directory to run one suite: `scripts/run-tests.sh ouroboros-db/tests` |

They share one assertion harness, [`scripts/lib/checks.sh`](../scripts/lib/checks.sh), so
every check reads and reports the same way.

## 10. Architectural invariants

These are properties of the system, not preferences, and a change that breaks one needs
an architecture decision rather than a code review:

1. **The UI never touches the database or the engine.** All browser traffic goes through
   `ouroboros-rest`.
2. **Flyway owns all DDL.** No application module creates or alters schema.
3. **The engine is internal.** It is reachable only from `ouroboros-rest`, authenticated
   by a shared secret.
4. **Tenancy is enforced in one place** — the REST layer's tenant-context resolution
   (with database row-level security as later defence in depth,
   [#25](https://github.com/NobuData/ouroboros/issues/25)).

## 11. Documentation

**A user-visible change updates `ouroboros-docs` in the same pull request**
([#1209](https://github.com/NobuData/ouroboros/issues/1209)). User-visible means anything a
person meets: a UI route, label, flow or setting; a CLI command or flag; an `OURO_*`
variable; an API behaviour. The site documents only what ships on `main` (roadmap decision
D12), so a change that ships without its page leaves the site describing a product that no
longer exists — and a page written from a mockup rather than the running build is worse than
none. Internal-only changes need no page, and the pull request says so.

Where a page goes is one question: **what is the reader doing when they need it?** Using the
product UI → `docs/user-guide/`; operating or configuring the deployment or a workspace →
`docs/administration/`; typing a command → `docs/cli/`. A topic with more than one side gets
a page in each, cross-linked. The authoring guide in
[`ouroboros-docs/README.md`](../ouroboros-docs/README.md) § Authoring has the front matter,
naming, admonitions, components and link rules a page follows.

What travels with the page:

- **Screenshots** are captured from the seeded stack by `yarn screenshots --only <id>`, in
  both themes, and committed; a change to a screen recaptures the ids that show it and no
  others. `yarn check:screenshots` holds the manifest, the files and the pages together.
- **Variables** are documented from `.env.example`: edit the template, then
  `yarn gen:config-reference`; `yarn check:config-reference` fails `ci/docs` when the
  reference is stale.
- **CLI flags** are listed in each command page's `flags:` front matter;
  `yarn check:cli-flags` fails `ci/docs` when a flag in a tool's usage text has no page.
- **Coverage** of UI routes by pages is `ouroboros-docs/docs-coverage.json`
  ([#1212](https://github.com/NobuData/ouroboros/issues/1212)): every `page.tsx` under the
  UI's `(app)`, `(auth)` and `(wizard)` route groups maps to the page id that documents it, or
  to `{"undocumented": "<reason>"}` — which every `/workshop/*` route is. `yarn check:coverage`
  fails `ci/docs` on a route with no entry, an entry naming a page that does not exist, or an
  entry for a route that no longer does, and runs the variable and flag checks beside it; the
  route files are in `ci/docs`' path filter, so the failure lands on the change that added the
  route.
- **Loop wording**: the loop runs for real, so no page calls it simulated
  ([#1322](https://github.com/NobuData/ouroboros/issues/1322)). `yarn check:loop-wording` fails
  `ci/docs` when "simulated" appears outside `ouroboros-docs/loop-wording.allow.json`. That file
  allows the run simulator, its **Simulated** data origin and a workflow dry run, each phrase
  with its pages and its reason, so an exception is a reviewed diff.

The module's version moves with the pages (§ 8): a **patch** for edits to existing pages or
screenshots, a **minor** for a new page. A pull request that touches the site runs the site's
own `lint`, `typecheck`, `test`, every `check:*` and `build` from `ouroboros-docs/`, which is
outside the turbo graph, and lists the pages and screenshot ids it changed under a
**Documentation** heading. The `/implement` skill
([`.claude/skills/implement/SKILL.md`](../.claude/skills/implement/SKILL.md)) carries each of
these steps, so a ticket implemented through it produces the page paths before any code is
written. The work is named earlier than that: the roadmap skills (`create-roadmap`,
`update-roadmap`) give every issue a **Documentation** line — the pages by section and path,
the screenshot ids, or "none — internal-only change" — and list `ouroboros-docs` among the
affected modules of anything user-visible, and `create-issues` carries that section into the
GitHub issue ([#1210](https://github.com/NobuData/ouroboros/issues/1210)). An implementer
reads what to document from the ticket rather than deciding it alone. Human contributors meet
the same rule in the same two places ([#1211](https://github.com/NobuData/ouroboros/issues/1211)):
the feature issue form's required **Documentation impact** field, and the pull-request
template's checkbox *User documentation in `ouroboros-docs` updated (or not user-visible)*.
`scripts/verify-github-config.sh` asserts both, and the `docs-site` label marks work on the
site itself.

