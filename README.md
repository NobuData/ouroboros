# Ouroboros

**Infinity in Autonomy** — an autonomous software delivery loop: issues in, verified
pull requests out, continuously.

The loop runs for real: models write the change, your own runners build it, and the result opens
as a pull request. In this version it starts only once an administrator switches live execution
on (`OURO_LIVE_EXECUTION_ENABLED`, off by default), and it opens draft pull requests only — see
[Live execution](https://docs.ouroboros.build/administration/live-execution).

This repository is a monorepo of modules across four toolchains, each owning how it is
built, run and tested, with [Turborepo](https://turborepo.com) over them so that one
command starts the whole stack:

```bash
yarn install    # every workspace, from one lockfile
yarn dev        # PostgreSQL, migrated · engine · rest · UI — in order, in one terminal
```

See [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md) for the rules the modules share and
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the system design in depth — the
modules, the boundaries between them, the request paths, and the `OURO_*` registry.

## Module map

| Directory | Purpose | Stack | Port | Epic |
|---|---|---|:---:|:---:|
| [`ouroboros-ui/`](ouroboros-ui) | Product UI — the application users sign into | Next.js (App Router), TypeScript, Yarn | 3000 | [#5](https://github.com/NobuData/ouroboros/issues/5) |
| [`ouroboros-rest/`](ouroboros-rest) | Communications layer — auth, tenancy, gateway | NestJS 11, TypeScript, Kysely, Yarn | 4000 | [#4](https://github.com/NobuData/ouroboros/issues/4) |
| [`ouroboros-engine/`](ouroboros-engine) | Backend work execution | Python 3.12, FastAPI, uv | 8000 | [#6](https://github.com/NobuData/ouroboros/issues/6) |
| [`ouroboros-db/`](ouroboros-db) | Tenancy schema and migrations | PostgreSQL 17, Flyway 13, SQL | 5432 | [#3](https://github.com/NobuData/ouroboros/issues/3) |
| [`ouroboros-runner/`](ouroboros-runner) | Build farm agent — runs on the customer's own hardware | Go 1.24 | — | [#239](https://github.com/NobuData/ouroboros/issues/239) |
| [`ouroboros-web/`](ouroboros-web) | Marketing site — [ouroboros.build](https://ouroboros.build) | Next.js, TypeScript, Yarn | 3000 | — |
| [`ouroboros-docs/`](ouroboros-docs) | Documentation site — User Guide, Administration, CLI | Docusaurus 3.10, TypeScript, Yarn | 3100 | [#1156](https://github.com/NobuData/ouroboros/issues/1156) |
| [`docs/`](docs) | Mockups, design system, brand assets, roadmaps, architecture | Markdown, HTML | — | — |

`ouroboros-web` is the public marketing site and is **not** part of the application
stack — it ships and deploys on its own. `ouroboros-docs`, the documentation site, is the
same kind of thing: a static site with its own lockfile, started by `yarn dev:docs`.
`ouroboros-runner` is not part of it either, and
for a stronger reason: it is a binary that runs on **the customer's** machines, dialling out
to the farm gateway, so it is not a workspace, not a compose service, and has no port at all
([#243](https://github.com/NobuData/ouroboros/issues/243)).

All four application modules are scaffolded and run; each README states what its module
does today and what its epic still owes it.

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI["ouroboros-ui<br/>Next.js · light/dark themes"]
    end
    subgraph "Communications layer"
        REST["ouroboros-rest<br/>NestJS · auth · tenancy · gateway"]
    end
    subgraph Backend
        ENGINE["ouroboros-engine<br/>Python · FastAPI"]
    end
    subgraph Data
        DB[("ouroboros-db<br/>PostgreSQL 17 · Flyway")]
    end

    UI -- "HTTPS / JSON<br/>(generated TS client)" --> REST
    REST -- "internal HTTP<br/>(shared secret)" --> ENGINE
    REST -- "Kysely / pg" --> DB
```

Only `ouroboros-rest` talks to the database and to the engine. The UI reaches neither
directly — that single boundary is what keeps tenancy enforcement in one auditable
place. The full set of invariants is in
[`docs/CONVENTIONS.md`](docs/CONVENTIONS.md#10-architectural-invariants).

## Repository layout

```
ouroboros/
├── docs/              # mockups, design system, brand assets, roadmaps, conventions
├── ouroboros-web/     # marketing site (deployed at ouroboros.build)
├── ouroboros-docs/    # Docusaurus documentation site — not a workspace
├── ouroboros-ui/      # Next.js product UI
├── ouroboros-rest/    # NestJS communications layer
├── ouroboros-engine/  # Python/FastAPI backend
├── ouroboros-db/      # Flyway migrations
├── ouroboros-runner/  # Go build farm agent — runs on customer hardware
├── schemas/           # contracts more than one module reads — the workflow DSL, the runner protocol
├── scripts/           # repo-level tooling
├── tests/e2e/         # the end-to-end smoke suite — the MVP exit gate
├── .github/           # labels, issue forms, PR template, workflows
├── package.json       # the Yarn workspace and the repo-level verbs
├── turbo.json         # the task graph — what `yarn dev` starts, and in what order
├── yarn.lock          # one resolution for every workspace
├── docker-compose.yml # the local stack — PostgreSQL, Flyway and the three services
├── .env.example       # every OURO_* variable, with development defaults
├── .editorconfig      # repo-wide editor conventions
└── .gitignore         # repo-wide ignores
```

## Getting started

You need [Node 24](https://nodejs.org) with corepack, [uv](https://docs.astral.sh/uv/)
and Docker. [Go 1.24](https://go.dev/dl/) is needed only to work on `ouroboros-runner`,
which is not part of the stack below. From a clean checkout:

```bash
corepack enable      # Yarn 4, pinned by package.json
yarn install         # every workspace, from the committed lockfile
yarn setup           # the .env files, with a real secret in each
yarn dev             # the whole application stack
```

`yarn setup` ([`scripts/setup.sh`](scripts/setup.sh)) renders every module's committed
`.env.example` into the `.env` beside it, keeping the prose that explains each variable
and generating a strong value for every placeholder marked `…-change-me` — one value per
variable, so the secret `ouroboros-rest` and `ouroboros-engine` compare on every internal
call is identical on both sides. It never overwrites a `.env` you already have and adopts
the secrets in the ones it finds, so it is safe to re-run after a `git pull` that adds a
variable. `scripts/setup.sh --dry-run` reports what it would write without writing it, and
`--db-port 55433` publishes PostgreSQL somewhere other than 5432, moving
`OURO_DATABASE_URL` with it. The one thing it cannot do for you is register a GitHub OAuth
application — and since [#705](https://github.com/NobuData/ouroboros/issues/705) it does not
have to. Running outside production enables BetterAuth's email/password sign-in, so
`yarn dev` offers a local way in that is a real credential rather than a way around the
check. Register an OAuth application when you want to exercise the GitHub path itself;
`ouroboros-rest/README.md` § Signing in for real is the two-minute setup.

`yarn dev` starts PostgreSQL, waits for its healthcheck, applies every pending
migration, and then brings the services up side by side, streaming all of their logs
into one terminal:

| | |
|---|---|
| `ouroboros-ui` | http://localhost:3000 |
| `ouroboros-rest` | http://localhost:4000/api/v1 |
| `ouroboros-engine` | http://127.0.0.1:8000 |
| `ouroboros-db` | `postgresql://ouroboros:ouroboros@localhost:5432/ouroboros` |

`Ctrl-C` stops the services; the database is a container and keeps running, which is
usually what you want between restarts. `yarn dev:stop` stops it too, and
`yarn dev:reset` drops the volume with it. If something else on the machine already
holds 5432, publish this one somewhere else — `OURO_DB_PORT=45432 yarn dev`.

The marketing site is deliberately not part of that stack: it deploys on its own and
wants the same port 3000 the product UI does. `yarn dev:web` runs it by itself.

Repo-level verbs fan the same task out across every module — `yarn build`, `yarn lint`,
`yarn typecheck`, `yarn test`. Each one runs that module's own script, so there is no
second definition of what any of them means, and results are cached: a second
`yarn test` with nothing changed replays rather than re-runs.

### The whole stack in containers

`yarn dev` runs the services from this checkout, with their reloaders. The same
[`docker-compose.yml`](docker-compose.yml) runs them as the images they ship as, which is
what answers whether a change works the way it will be deployed
([#55](https://github.com/NobuData/ouroboros/issues/55)):

```bash
docker compose --profile full up             # the whole stack, in order
docker compose --profile full up --build     # …rebuilding the three images first
docker compose --profile full down           # stop it — the database keeps its data
docker compose down -v                       # reset — drops the volume with it
```

| | |
|---|---|
| `ouroboros-ui` | http://localhost:3000 |
| `ouroboros-rest` | http://localhost:4000/api/v1 |
| `ouroboros-engine` | not published — `engine:8000`, reachable only from inside the stack |
| `ouroboros-db` | `postgresql://ouroboros:ouroboros@localhost:5432/ouroboros` |

**Cold start.** The first run builds three images from this checkout and takes a few
minutes; after that the layer cache makes it about ten seconds. Nothing waits on a sleep:
the migrations start when PostgreSQL's healthcheck passes, `ouroboros-rest` starts when
they have *succeeded* and the engine is healthy, and `ouroboros-ui` starts behind that. A
clean checkout with no `.env` works as-is — every credential has a development default.

**Rebuilding.** `--build` is the flag that matters after a source change: compose builds
an image that is missing but never rebuilds one that is stale, so without it you are
looking at the commit you last built. `docker compose --profile full build ui` rebuilds
one of them. One thing to know if you restart a single service: `ouroboros-ui` reaches
the API through `ouroboros-rest`'s network namespace, so restarting `rest` on its own
strands it — run `docker compose --profile full restart ui` after, and see the comment
above the `ui` service for why.

**Published images.** To run `ouroboros-ui`, `ouroboros-rest` and `ouroboros-engine` as CI
published them rather than building them, add the override
[`docker-compose.ghcr.yml`](docker-compose.ghcr.yml)
([#57](https://github.com/NobuData/ouroboros/issues/57)):

```bash
docker compose -f docker-compose.yml -f docker-compose.ghcr.yml --profile full up
```

The images are public on `ghcr.io/nobudata`, so there is nothing to log in to.
`OURO_VERSION` picks their tag (`latest` by default, or a release such as `v0.1.0`). The
database is still migrated from this checkout, with the development seed.

**Signing in.** In *this* stack, sign-in is the real GitHub handshake performed by BetterAuth
([#702](https://github.com/NobuData/ouroboros/issues/702)), and it is the only way in: the
compose stack runs `ouroboros-rest`'s production image, and
[#705](https://github.com/NobuData/ouroboros/issues/705)'s email/password sign-in is off
wherever `NODE_ENV=production`. Under `yarn dev` you get the password route instead and need
none of what follows. Register a development OAuth
application whose authorization callback is
`http://localhost:4000/api/auth/callback/github`, put its client id and secret in `.env`,
and bring the stack up. The development seed
([#23](https://github.com/NobuData/ouroboros/issues/23)) provides the `acme-robotics`
workspace the tenancy step offers, and its three users at `acme-robotics.dev`.

**The service now remembers a completed sign-in**: #703 made the session a row, so signing
out revokes it and a copied cookie is worth nothing afterwards. Two caveats remain until the
next two issues land, and both are deliberate.
[#718](https://github.com/NobuData/ouroboros/issues/718) is what re-points the login page's
button at the library, and [#720](https://github.com/NobuData/ouroboros/issues/720) is what
re-points the UI's own gate — which still forwards #33's cookie name.
`ouroboros-rest/README.md` § Signing in has the `curl` that exercises the flow in the
meantime.

**The engine is not published**, which is the boundary
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) describes, made true by the topology
rather than by a rule to remember:

```bash
curl http://localhost:8000/healthz                                    # refused — nothing is listening
docker compose --profile full exec rest wget -qO- http://engine:8000/healthz   # {"status":"ok"}
```

### The database on its own

The data tier also comes up without the rest of the stack — it is what a plain
`docker compose up` means, and what `yarn dev` uses underneath:

```bash
docker compose up            # PostgreSQL 17 on :5432, Flyway migrations applied
docker compose down -v       # reset — stops everything and drops the volume
```

That is the whole setup: `up` starts PostgreSQL, waits for its healthcheck, applies
every migration in [`ouroboros-db/migrations/`](ouroboros-db/migrations), and leaves the
database listening. It needs no `.env` — every value has a development default — and
is safe to repeat, because Flyway applies only what is pending. `docker compose up db`
brings up the database alone, without a migration pass, and `--profile db` names this
subset explicitly for anybody who prefers to say which half they meant. See
[`ouroboros-db/README.md`](ouroboros-db/README.md) for how to connect and how to read
the applied versions.

To migrate a database that is already running — the compose one, a PostgreSQL installed
on your machine, or a server across the network — use the module's own commands, which
need nothing containerised:

```bash
ouroboros-db/scripts/migrate     # apply pending migrations
ouroboros-db/scripts/info        # applied and pending versions
ouroboros-db/scripts/validate    # checksums and naming rules
ouroboros-db/scripts/clean-dev   # drop everything — development databases only
```

They are named commands over [`ouroboros-db/run.sh`](ouroboros-db/run.sh), which is
still there for anything they do not cover. All of them read one configuration —
[`ouroboros-db/flyway.toml`](ouroboros-db/flyway.toml), the same file the compose stack
above applies its migrations with.

### A local model host

The Providers & keys page has an Ollama card, and its **Pull latest** button needs a real
daemon to pull from. There is one in the stack, behind a profile of its own:

```bash
docker compose --profile ollama up -d ollama          # http://localhost:11434
docker compose --profile ollama exec ollama ollama pull qwen3:0.6b   # ~500 MB, for a first pull
```

It is **not** part of `--profile full`: the image is over a gigabyte before it holds a
single model, which is a cost only somebody working on that card should pay. Nothing else
in the stack depends on it — point an Ollama connection's **Host** field at
`http://localhost:11434` (or `http://ollama:11434` from inside the network) and the card
does the rest. Models live in a named volume, so `down` keeps them and `down -v` reclaims
them.

### Mail

The weekly Insights email digest ([#440](https://github.com/NobuData/ouroboros/issues/440)) is
sent through SMTP, and in development the server is [mailpit](https://mailpit.axllent.org/): it
accepts every message, shows it in a browser, and relays nothing.

```bash
docker compose --profile mail up -d mailpit   # SMTP on localhost:1025 · inbox at http://localhost:8025
```

`--profile full` starts it too, and points `rest` at it. A `rest` running on the host reaches
it through `.env.example`'s `OURO_SMTP_URL=smtp://localhost:1025`. Unset that variable and the
service sends no mail and says so: the digest is off, and subscribing is refused. Nobody is
subscribed until they ask — `PUT /api/v1/insights/digest/subscription` — so a fresh stack mails
nothing.

### A build machine

The Build Farm page's **Copy command** is meant to be pasted into a machine, and the stack has
one, behind a profile of its own ([#262](https://github.com/NobuData/ouroboros/issues/262)):

```bash
docker compose --profile full --profile runner up --build   # …plus a gateway, a release and a machine
docker compose exec runner sh                               # a bare Debian shell — paste the command here
docker compose kill runner                                  # pull the plug: the row goes offline ~35 s later
```

Three services. `farm-gateway` terminates TLS in front of `rest` and forwards the runner's
client certificate — the agent speaks `https://` and `wss://` only, and
[`docs/SECURITY_MODEL.md`](docs/SECURITY_MODEL.md) § 7.6 says why a proxy that does not forward
one turns mTLS into decoration. `runner-release` builds this checkout's agent
(`ouroboros-runner`'s own `make release`) into the volume `rest` serves installers from.
`runner` is the machine: no agent on it until the pasted command installs one, a trust store
holding the gateway's CA, and a small `systemctl` shim standing in for the systemd a container
does not have. The command the page mints names `https://farm-gateway`, which resolves only
inside the compose network — it is honest about who it is for.

Enrol into a workspace **other than `acme-robotics`**: the seeded workspace's farm CA is a
placeholder on purpose (a real key in a migration would be a private key in every clone), so
the first real enrolment there fails in the vault. Any workspace you create, and your personal
one, gets a real CA the first time a machine enrols. A build submitted to a real runner waits
rather than runs until agent source checkout lands
([#991](https://github.com/NobuData/ouroboros/issues/991)).

It is **not** part of `--profile full`, for the Ollama profile's reason: the release build
pulls the Go toolchain image, which only somebody working on the farm should wait for.

Where there is no checkout to run those from — a deployment, a pipeline elsewhere —
there is the published migration image, which carries the same migrations and the same
configuration and takes the same `OURO_*` variables:

```bash
docker run --rm \
  -e OURO_DB_HOST=db.internal -e OURO_DB_USER=ouroboros -e OURO_DB_PASSWORD=… \
  ghcr.io/nobudata/ouroboros-db:latest
```

It is a task, not a service: it applies what is pending and exits. `ci/db` builds it on
every run and pushes it once the whole job is green on `main` — see
[`ouroboros-db/README.md`](ouroboros-db/README.md#the-image).

Every module also builds and runs on its own, which is how CI runs them and how you work
on one in isolation — see its README for the specifics:

```bash
# TypeScript modules (ouroboros-ui, ouroboros-rest, ouroboros-web)
yarn install --immutable && yarn dev

# Python module (ouroboros-engine)
uv sync && OURO_ENGINE_SHARED_SECRET=dev-engine-shared-secret-change-me uv run dev
```

Two modules will not start on defaults alone. `ouroboros-engine` is internal-only, every
path but `/healthz` requires the shared secret, and a process without one could serve
nothing. `ouroboros-rest` is the communications layer, and a boundary with no database, no
engine, no signing key and no GitHub application is the same story
([#28](https://github.com/NobuData/ouroboros/issues/28)) — so both name the missing
variables and exit `2` rather than starting into a wall of failed requests. `yarn setup`
writes the files that answer them, and `yarn dev` runs the whole stack:

```bash
yarn setup                    # every module's .env, from the committed templates
yarn dev
```

Both services read that file themselves — turbo does not load it — layering it under the
real process environment, so a container is configured by what it was started with and a
single run can be overridden with a plain `OURO_LOG_LEVEL=debug yarn dev`. See
[conventions § 4](docs/CONVENTIONS.md#4-configuration--environment-variables).

All four application modules are scaffolded — `ouroboros-ui`
([#39](https://github.com/NobuData/ouroboros/issues/39)), `ouroboros-rest`
([#27](https://github.com/NobuData/ouroboros/issues/27)), `ouroboros-engine`
([#50](https://github.com/NobuData/ouroboros/issues/50)) and `ouroboros-db`
([#19](https://github.com/NobuData/ouroboros/issues/19)) — alongside `ouroboros-web`, and
all four are in the compose stack above
([#55](https://github.com/NobuData/ouroboros/issues/55)).

Environment variables are prefixed `OURO_` (except `PORT` and platform standards), are
validated at boot, and are documented with their development defaults in
[`.env.example`](.env.example). [`scripts/setup.sh`](scripts/setup.sh) turns that template
and each module's into the `.env` files a checkout runs on; real `.env` files are never
committed.

Repository structure and GitHub configuration can be checked at any time, and the
repo-level tooling has its own tests:

```bash
yarn e2e                          # the end-to-end smoke suite, against a cold stack
scripts/verify-layout.sh          # module layout, READMEs, .editorconfig coverage
scripts/verify-github-config.sh   # label definitions, issue forms, PR template
scripts/verify-dev-env.sh         # compose stack, .env.example, migration naming
scripts/verify-ci.sh              # workflow status checks, path routing, toolchain pins
scripts/verify-workspace.sh       # the workspace roster, the task graph, the cache boundaries
scripts/verify-architecture.sh    # architecture doc sections, port map, env registry, links
scripts/verify-runner-protocol.sh # the runner protocol: document, schema and fixtures still agree
scripts/verify-brand.sh           # brand assets carry alpha, at the sizes BRAND.md publishes
scripts/verify-favicons.sh        # favicon set, manifest and the documents that describe them
scripts/run-tests.sh              # every shell suite: scripts/tests and each module's
```

`verify-dev-env.sh` reads files and starts nothing, so it runs with Docker stopped —
whether the stack really comes up is what `docker compose up` answers.

## Continuous integration

Every module has its own workflow, filtered to its own directory, so a pull request runs
only the checks it can affect:

| Change | Status check | What runs |
|---|---|---|
| `ouroboros-ui/**` | `ci/ui` → `publish/ui` | `yarn install --immutable` → lint → typecheck → test → build |
| `ouroboros-rest/**` | `ci/rest` → `publish/rest` | the same pipeline, against `ouroboros-rest`. The integration suite against a migrated PostgreSQL is `integration/rest`: on push to `main` (same paths), nightly, and by hand (`gh workflow run rest-integration.yml`). It gates nothing |
| `ouroboros-engine/**` | `ci/engine` → `publish/engine` | `uv sync --locked` → `ruff check` → `ruff format --check` → `pytest` |
| `ouroboros-db/**` | `ci/db` → `publish/db` | the migration and data-tier contract, then the module's tooling tests, then a live migration pass |
| `ouroboros-runner/**` | `ci/runner` → `cross/runner` → `package/runner` → `release/runner` | `make install` → format → lint (with shellcheck over `install.sh`) → typecheck → test → the protocol contract → build, then a cross-compile of all three target architectures; `make release` and its checksums on every event, published as the GitHub release `ouroboros-runner-v<VERSION>` from `main` only ([#248](https://github.com/NobuData/ouroboros/issues/248)) |
| `ouroboros-docs/**` | `ci/docs` → `publish/docs` | the same pipeline, against the documentation site's own lockfile — lint (ESLint, Stylelint, markdownlint over the pages) → typecheck → test → a build in which a broken link or anchor fails ([#1168](https://github.com/NobuData/ouroboros/issues/1168)) |
| `ouroboros-web/**` | `ouroboros-web · build & publish` | the marketing site's own build and image push |
| `package.json`, `yarn.lock`, `turbo.json`, `.yarnrc.yml` | `ci/ui` + `ci/rest` | the workspace both TypeScript modules resolve through |
| `schemas/runner-protocol/**`, `docs/RUNNER_PROTOCOL.md` | `ci/runner` | the wire contract the Go agent and the TypeScript gateway both implement |
| `docs/design/tokens.css`, `docs/brand/**`, the mockup logos, ouroboros-ui's tab icons, `.env.example`, the runner's `main.go` and `install.sh` | `ci/docs` | the sources of the site's brand copies and of its reference checks |

Each `publish/<module>` job builds that module's image on every run — so a Dockerfile that
stops building fails the pull request that broke it — and pushes it as
`ghcr.io/nobudata/ouroboros-<module>` — tagged `latest`, with the short commit sha and with the
full one — only once its `ci/` job is green on `main`. The images are public. `ouroboros-runner` has no such job: it ships a **binary** rather than an image,
and the tagged release with a checksum per architecture arrives with
[#248](https://github.com/NobuData/ouroboros/issues/248). `publish/docs` differs too
([#1207](https://github.com/NobuData/ouroboros/issues/1207)): it does not run on a pull
request at all, and pushes `ghcr.io/nobudata/ouroboros-docs` as `latest`, `<sha>` (short and full) and the
site's `package.json` version — see [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md) § 9.

A change to `docs/` or to `scripts/` queues none of them, save the brand sources above; a change to the pipeline the
TypeScript modules share queues both of the modules that run it, and so does a change to
the workspace root they install from.

One workflow is not in that table and is deliberately not path-filtered:
[`e2e.yml`](.github/workflows/e2e.yml) runs the end-to-end smoke suite
([#56](https://github.com/NobuData/ouroboros/issues/56)) **nightly and on demand**, never
on a pull request. It builds three images, brings the compose stack up cold, migrates and
seeds a database and drives a browser through it — minutes of runner time, for a job that
touches every module, so a filter honest enough to catch what could break it would match
almost every pull request there is. Run it against a branch with **Run workflow**, or
locally with `yarn e2e`.

Each module's checks run that module's own verbs from inside its own directory, not
through `turbo run`. That is deliberate: a break in the task graph must never be what
makes a module's checks pass.

Each workflow looks for its module's manifest first and reports why it stopped when there
is not one. Nothing has to be edited when a scaffold lands — the pull request that adds a
`package.json` or a `pyproject.toml` is the one that turns that module's checks on, as
[#27](https://github.com/NobuData/ouroboros/issues/27) did for `ci/rest`, the last of the
four to switch on.

`scripts/verify-ci.sh` asserts all of the above from the checkout: the check names, the
routing table, the Node and Python pins, and that every step waits for its scaffold.

## Documentation

| Document | What it covers |
|---|---|
| [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md) | Toolchains, env vars, containers, code style, git workflow |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System diagram, module contracts, request paths, auth flow, API contracts, port map, `OURO_*` registry, invariants |
| [`HOSTING.md`](HOSTING.md) | The hostnames a deployment needs, which services are public and which stay internal, the build-farm TLS gateway, and each container's configuration |
| [`docs/RUNNER_PROTOCOL.md`](docs/RUNNER_PROTOCOL.md) | The build farm wire contract: the frozen envelope, all sixteen messages with a schema and a worked example, version negotiation and the version floor, resume and idempotency, and the golden fixtures every implementation asserts against |
| [`docs/WEBHOOKS.md`](docs/WEBHOOKS.md) | The outbound webhook receiver contract: the payload and its event families, the HMAC-SHA256 verification recipe and five-minute replay window, at-least-once delivery with idempotency keys, retries and the dead-letter queue, and where a webhook may point |
| [`docs/SECURITY_MODEL.md`](docs/SECURITY_MODEL.md) | How credentials are encrypted and who holds the key, per deployment mode; what a worker is given; what is audited; the approved security copy and the badge policy |
| [`docs/MODEL_PROVIDERS.md`](docs/MODEL_PROVIDERS.md) | The `ModelProviderAdapter` SPI: the interface, the five-word error taxonomy and the pills it renders as, the config-schema dialect, the conformance kit, and a walkthrough for writing an adapter |
| [`docs/STAGE_EXECUTORS.md`](docs/STAGE_EXECUTORS.md) | The `StageExecutor` SPI: what runs inside one model stage, the five-kind event vocabulary and its AP.1 mapping, the one tool policy every executor asks before a tool runs, safe boundaries for pause and abort, the conformance kit, and what a harness adapter must configure |
| [`docs/DECISION_EXECUTION_ENGINE.md`](docs/DECISION_EXECUTION_ENGINE.md) | The execution-engine ADR on two axes, both decided: orchestration (a custom asyncio interpreter over durable state in `ouroboros-rest`, not Temporal or Hatchet) and stage execution (native versus agent harness) — what the restart-resume and Agent SDK prototypes measured, what failed, and what would reopen each |
| [`docs/INVOCATION_GATEWAY_REQUIREMENTS.md`](docs/INVOCATION_GATEWAY_REQUIREMENTS.md) | Routing's requirements for the invocation gateway: what an executor must do with a resolved chain, what it must not own, and the custom and LiteLLM candidates measured against both |
| [`docs/BRAND.md`](docs/BRAND.md) | The logo asset set, which treatment goes on which surface, clear space, minimum sizes |
| [`docs/DESIGN_TOKENS.md`](docs/DESIGN_TOKENS.md) | The light and dark palettes as CSS custom properties, the type, spacing and shape scales, and the measured WCAG contrast for both |
| [`docs/DESIGN_SYSTEM_APP_SHELL.md`](docs/DESIGN_SYSTEM_APP_SHELL.md) | The application shell specification |
| [`docs/DECISION_WORKSPACE_TOOLING.md`](docs/DECISION_WORKSPACE_TOOLING.md) | Why the workspace runner is Turborepo and not Nx or plain scripts — what was measured, what it does not buy, and what would reopen the question |
| [`docs/mockups/`](docs/mockups) | 22 designed screens plus the design-system stylesheet |
| [`docs/ROADMAP_OUROBOROS_APPLICATION_SCAFFOLDING.md`](docs/ROADMAP_OUROBOROS_APPLICATION_SCAFFOLDING.md) | The plan this repository is executing |

## Contributing

Work is tracked as GitHub issues grouped into epics. File one with the **Feature** or
**Bug** form on the new-issue page, branch `ticket-<number>` from `main`, commit as
`Fix #<number> - <title>`, and open a pull request that closes the issue — the pull
request template carries the checklist. The conventions doc has the details.

Labels are defined in [`.github/labels.yml`](.github/labels.yml) rather than only in
GitHub's settings, so the set is reviewable and can be rebuilt:

```bash
scripts/sync-labels.sh --dry-run   # what would change
scripts/sync-labels.sh             # create what is missing, update what has drifted
```

## License

[Apache License 2.0](LICENSE).
