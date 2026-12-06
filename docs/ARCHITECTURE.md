# Ouroboros — architecture

**Infinity in Autonomy.** Ouroboros takes GitHub issues in and puts verified pull
requests out. This document describes the system that does that work: the modules it is
built from, the boundaries between them, how a request travels from a browser to the
database and back, and the configuration that wires the whole thing together.

It is the durable home for decisions that would otherwise live only in the roadmap.
[`CONVENTIONS.md`](CONVENTIONS.md) says how code in this repository is written, built and
shipped; this document says how the system is *shaped*. Where the two touch — the port
map, the `OURO_*` prefix, the architectural invariants — the conventions doc states the
rule and this one explains the structure the rule protects.

Filed as issue [#12](https://github.com/NobuData/ouroboros/issues/12). The plan being
executed is
[`ROADMAP_OUROBOROS_APPLICATION_SCAFFOLDING.md`](ROADMAP_OUROBOROS_APPLICATION_SCAFFOLDING.md);
the screens are [`docs/mockups/`](mockups/README.md) and the application shell they are
built into is [`DESIGN_SYSTEM_APP_SHELL.md`](DESIGN_SYSTEM_APP_SHELL.md).

## Status of this document

The system is being scaffolded, and this document is written against what is actually in
the checkout — not against a finished product. Every section says which of the two it is
describing:

- **Running** — the code exists and the description can be checked against it.
- **Specified** — the module is still a README, and what follows is the contract its
  scaffold must satisfy. The issue that lands it is named.

| Module | State | Landing in |
|---|---|---|
| [`ouroboros-db`](../ouroboros-db) | **Running** — migrations apply against a live PostgreSQL | Complete: the Flyway project landed with [#19](https://github.com/NobuData/ouroboros/issues/19) |
| [`ouroboros-rest`](../ouroboros-rest) | **Running** — the NestJS application serves a heartbeat on `/api/v1` | Scaffolded by [#27](https://github.com/NobuData/ouroboros/issues/27) → epic [#4](https://github.com/NobuData/ouroboros/issues/4) |
| [`ouroboros-ui`](../ouroboros-ui) | **Running** — the App Router skeleton builds and serves | Scaffolded by [#39](https://github.com/NobuData/ouroboros/issues/39) → epic [#5](https://github.com/NobuData/ouroboros/issues/5) |
| [`ouroboros-engine`](../ouroboros-engine) | **Running** — the FastAPI service serves liveness and a key-guarded `/v0` | Scaffolded by [#50](https://github.com/NobuData/ouroboros/issues/50), guarded by [#51](https://github.com/NobuData/ouroboros/issues/51) → epic [#6](https://github.com/NobuData/ouroboros/issues/6) |
| [`ouroboros-web`](../ouroboros-web) | **Running** — the marketing site, outside the application stack | — |
| [`ouroboros-docs`](../ouroboros-docs) | **Scaffolded** — a documentation site with its three sections and stub pages, outside the application stack | [#1164](https://github.com/NobuData/ouroboros/issues/1164) → epic [#1156](https://github.com/NobuData/ouroboros/issues/1156) |

Keeping the document true as those scaffolds land is a maintenance obligation, and part
of it is mechanical: [`scripts/verify-architecture.sh`](../scripts/verify-architecture.sh)
asserts the parts a script can check — see [§10](#10-keeping-this-document-true).

## 1. The system at a glance

Four modules, one direction of travel. The browser talks to the UI, the UI talks to the
communications layer, and the communications layer is the only thing that talks to the
database and to the engine.

A fifth module sits outside all of it, on hardware this deployment does not own — see
[§ 2.6](#26-ouroboros-runner--the-build-farm-agent). It is drawn separately because it is
the one component that **dials in**, and because nothing here can dial it.

```mermaid
flowchart LR
    subgraph browser["Browser"]
        UI["ouroboros-ui :3000<br/>Next.js · App Router<br/>light/dark themes"]
    end
    subgraph comms["Communications layer — the only public boundary"]
        REST["ouroboros-rest :4000<br/>NestJS · auth · tenancy · gateway"]
    end
    subgraph internal["Internal — never reachable from a browser"]
        ENGINE["ouroboros-engine :8000<br/>Python · FastAPI"]
        DB[("ouroboros-db :5432<br/>PostgreSQL 17 · Flyway")]
    end

    UI -- "HTTPS / JSON<br/>generated TS client<br/>session cookie · X-Ouro-Tenant" --> REST
    REST -- "internal HTTP<br/>X-Ouro-Internal-Key" --> ENGINE
    ENGINE -- "internal HTTP<br/>/internal/* · same key<br/>proxied invocation · local-provider lease" --> REST
    REST -- "Kysely over pg" --> DB
    GH["GitHub<br/>OAuth · issues · pull requests"] -.->|"OAuth code flow"| REST
    RUNNER["ouroboros-runner<br/>Go agent · the CUSTOMER'S hardware<br/>no listening port"] -- "outbound wss · mTLS<br/>runner protocol v1" --> REST
```

That single boundary is the load-bearing idea. Authentication, tenant resolution and
authorization all happen in one process, so there is one place to audit and one place to
change when the rules change. A UI that could query the database directly, or a browser
that could reach the engine, would mean the same rules re-implemented — and eventually
re-implemented differently.

### Port map (development defaults)

| Service | Port | Published in development | Reachable from the browser |
|---|:---:|:---:|:---:|
| `ouroboros-ui` | 3000 | yes | yes |
| `ouroboros-rest` | 4000 | yes | yes |
| `ouroboros-engine` | 8000 | no — compose-internal | **no** |
| `ouroboros-db` (PostgreSQL) | 5432 | `127.0.0.1` only | **no** |
| `ouroboros-runner` | — none | n/a — it listens on nothing | **no** |
| mailpit (development mail catcher) | 1025 · 8025 | `127.0.0.1` only | the inbox, at 8025 |
| `ouroboros-docs` (documentation site) | 3100 | n/a — `yarn dev:docs`, not a compose service | yes |

Every service reads its listen port from the unprefixed `PORT`, because that is what
container platforms set. `ouroboros-web` also defaults to 3000; it is the marketing site,
is not part of the application stack, and the two are never up at once.

The database is published on the loopback interface deliberately: a development password
is a real password to anything that can reach the port, and Docker's default is every
interface on the machine. The full-stack compose file
([#55](https://github.com/NobuData/ouroboros/issues/55)) publishes only `ui:3000` and
`rest:4000`; the engine and the database stay on the internal network, and a check that
the engine port is *unreachable* from the host is one of that issue's acceptance
criteria.

mailpit is not part of the product: it is where development mail goes
([#440](https://github.com/NobuData/ouroboros/issues/440)). It accepts SMTP on 1025, shows what
it caught at `http://localhost:8025`, and relays nothing. A deployment points
`OURO_SMTP_URL` at its own relay instead, or leaves it unset and sends no mail.

## 2. The modules

| Module | Responsibility | Talks to | Never talks to |
|---|---|---|---|
| `ouroboros-ui` | Renders the product; holds no business rules | `ouroboros-rest` | the database, the engine |
| `ouroboros-rest` | Auth, sessions, tenancy, the public API, the engine gateway | `ouroboros-db`, `ouroboros-engine`, GitHub | — |
| `ouroboros-engine` | Executes the work REST brokers | (nothing outbound yet) | the browser, the database |
| `ouroboros-db` | Owns the schema; stores tenancy data | — (it is spoken to) | — |
| `ouroboros-runner` | Runs build jobs on the customer's own machines | `ouroboros-rest` (outbound only) | the database, the engine, the browser |

### 2.1 `ouroboros-ui` — the product UI

**Running** ([#39](https://github.com/NobuData/ouroboros/issues/39)). Next.js 16 App
Router, TypeScript `strict`, Yarn 4, port 3000. What is up is the skeleton — route
groups, the three self-hosted faces, and the lint/typecheck/test/build pipeline `ci/ui`
runs; the screens below are what lands on it.

It renders the screens designed in [`mockups/`](mockups/README.md) inside the shell
specified in [`DESIGN_SYSTEM_APP_SHELL.md`](DESIGN_SYSTEM_APP_SHELL.md), with on-the-fly
light/dark switching driven by `data-theme` on `<html>` and CSS custom properties. It
reads exactly one service address, `OURO_REST_URL`, because there is exactly one service
it may call.

What it must not do is as important as what it does: **no business rules, no direct data
access, no second source of API types.** Its client is generated from the REST layer's
OpenAPI document ([§5.1](#51-ui--rest--the-public-contract)), so a contract change is a
compile error rather than a runtime surprise.

### 2.2 `ouroboros-rest` — the communications layer

**Running** ([#27](https://github.com/NobuData/ouroboros/issues/27)). NestJS 11,
TypeScript `strict`, port 4000, all routes under `/api/v1` — a global `/api` prefix and
URI versioning defaulting to v1, so a route is versioned by omission rather than by
remembering to be. What is up is the skeleton: `src/modules/app` answering a heartbeat
that names the service and the build, every variable in the registry below validated
before a socket is bound ([#28](https://github.com/NobuData/ouroboros/issues/28)),
`/health/live` and `/health/ready` answering for the process and for its dependencies
([#29](https://github.com/NobuData/ouroboros/issues/29)), a typed Kysely instance over a
`pg` pool whose `Database` interface mirrors V001–V003
([#30](https://github.com/NobuData/ouroboros/issues/30)), the tenancy API over it
([#31](https://github.com/NobuData/ouroboros/issues/31)), and shutdown hooks draining every
connection any of them holds. It also publishes the contract it is written against — Swagger UI at
`/api/docs` and the committed document at `/api/openapi.json`, served verbatim rather
than generated ([§5.1](#51-ui--rest--the-public-contract)).

**Nothing it serves is authenticated yet.** The session and the principal are
[#33](https://github.com/NobuData/ouroboros/issues/33) and the tenant context and role guard
are [#32](https://github.com/NobuData/ouroboros/issues/32); until both land the tenancy
routes are open, which is a statement about how far the epic has got rather than a design.

It is the only module that talks to the database and the only module that talks to the
engine, and it owns everything that follows from that:

- **Configuration** — every `OURO_*` variable validated by zod at boot, failing fast and
  naming the offending variable; a typed accessor is the only way to read one, and
  secrets are redacted from the summary it logs
  ([#28](https://github.com/NobuData/ouroboros/issues/28), running).
- **Health** — `/health/live` for the process, `/health/ready` for the process *and* its
  dependencies: `SELECT 1` and the engine's open `/healthz`, each bounded at two seconds and
  reported independently, degrading to a `503` that names the one that failed. Both sit at
  the origin root rather than under `/api/v1`, because a `HEALTHCHECK` and an orchestrator's
  probe are configured once and have no notion of an API version
  ([#29](https://github.com/NobuData/ouroboros/issues/29), running).
- **Data access** — a typed Kysely instance over a bounded `pg` pool, schema-qualified to
  the schema Flyway owns; repositories live with their feature module, and `DbModule`
  provides only the connection. The `Database` interface mirrors the migrations, and two
  checks keep it honest: the column list fails to compile if it drifts from the interfaces,
  and the integration suite fails if it drifts from a migrated database
  ([#30](https://github.com/NobuData/ouroboros/issues/30), running).
- **Tenancy** — tenants, domains, members and GitHub org/repo enablement
  ([#31](https://github.com/NobuData/ouroboros/issues/31), running), plus the per-request
  tenant context ([#32](https://github.com/NobuData/ouroboros/issues/32)). Three layers:
  controllers that name routes and request shapes, services that hold the rules and own the
  transactions, repositories that issue statements and hold no rules. One rule lives here
  rather than in the database because it spans rows and has to survive both a role change
  and a delete — a tenant always keeps at least one owner — and it is enforced with
  `select … for update` rather than a count, so two concurrent demotions cannot both pass.
  Constraint violations are mapped into the error envelope below by a table keyed on the
  migrations' own constraint names, and lists share one pagination convention
  (`?limit=&offset=` → `{items, total, limit, offset}`).
- **Auth** — the GitHub OAuth code flow and the session cookie
  ([#33](https://github.com/NobuData/ouroboros/issues/33)).
- **The engine gateway** — a typed internal client and the one route that exposes engine
  state to authenticated users ([#35](https://github.com/NobuData/ouroboros/issues/35)).
- **The contract** — an OpenAPI document served at `/api/docs` and exported for client
  generation ([#34](https://github.com/NobuData/ouroboros/issues/34)).

It writes no DDL. The schema belongs to Flyway; Kysely's `Database` interface mirrors the
migrations rather than defining them.

### 2.3 `ouroboros-engine` — the backend

**Running.** Python 3.12, FastAPI, uv, port 8000. The scaffold —
`src/ouroboros_engine/` with its application factory, `OURO_*` settings validated at
import, and `GET /` naming the service and version — landed with
[#50](https://github.com/NobuData/ouroboros/issues/50); the guarded surface with
[#51](https://github.com/NobuData/ouroboros/issues/51).

The engine executes the work the REST layer brokers, and in time the autonomous loops the
product is named for. It is **internal only**, and enforces that itself rather than
trusting the network to: `/healthz` is open so a container platform can probe liveness,
and **every other path** — `/v0/status`, `GET /`, the OpenAPI document, a path
that does not exist — requires the shared secret on `X-Ouro-Internal-Key`, compared in
constant time. The check is middleware, so it runs before routing and a request without
the key gets a 401 that reveals nothing about whether the path exists.

`OURO_ENGINE_SHARED_SECRET` is therefore **mandatory**: an engine without one could serve
nothing but liveness, so it names the missing variable and exits 2 rather than starting.
Records are emitted as one JSON object per line, uvicorn's included, and a rejected key
is never one of the fields.

It holds no database connection. Anything the engine needs to know arrives in the request
the REST layer makes, which keeps tenancy enforcement on the REST side of the boundary
rather than duplicated behind it.

### 2.4 `ouroboros-db` — the tenancy database

**Running.** PostgreSQL 17, Flyway 13, schema `ouroboros`, port 5432.

Flyway is the **sole owner of DDL** — no application module creates or alters schema.
Migrations live in [`ouroboros-db/migrations/`](../ouroboros-db/migrations) as plain SQL,
one concern per file, immutable once applied; the naming rule
(`V###__snake_case.sql` / `R__snake_case.sql`) is enforced by Flyway's own
`validateMigrationNaming` and asserted before the run by `scripts/verify-dev-env.sh`.

Two ways to apply them, both live today: the repo-root
[`docker-compose.yml`](../docker-compose.yml) migrates on the way up, and
[`ouroboros-db/run.sh`](../ouroboros-db/run.sh) migrates a database that is already
running — the compose one, a PostgreSQL installed on the machine, or a server across the
network.

The tenancy schema landed over
[#20](https://github.com/NobuData/ouroboros/issues/20)–[#23](https://github.com/NobuData/ouroboros/issues/23),
BetterAuth's tables over
[#706](https://github.com/NobuData/ouroboros/issues/706)/[#707](https://github.com/NobuData/ouroboros/issues/707),
and [#708](https://github.com/NobuData/ouroboros/issues/708)'s `V006` completed the
cut-over between the two generations. What is applied today:

```mermaid
erDiagram
    user ||--o{ session : "is signed in through"
    user ||--o{ account : "authenticates with"
    organization ||--o{ member : "grants membership through"
    user ||--o{ member : "belongs to organizations via"
    organization ||--o{ invitation : "asks people in via"
    organization ||--o{ tenant_domains : "resolves sign-in via"
    organization ||--o{ github_orgs : "enables"
    github_orgs ||--o{ github_repos : "scopes"
    session }o--|| organization : "acts in (activeOrganizationId)"
```

Every tenancy table hangs off `organization`, which is what makes a single tenant
predicate sufficient to isolate a customer — and what makes row-level security
([#25](https://github.com/NobuData/ouroboros/issues/25)) a later addition rather than a
redesign. The schema briefly held two tables for the same people — `V002`'s `users` and
BetterAuth's `"user"`, which differ by one letter — a transitional state `V004`'s
id-preserving back-fill kept coherent and `V006` ended: `tenants`, `tenant_members`,
`users` and `user_identities` are dropped, their rows moved into `organization`, `member`
and the BetterAuth pair, and `ci/db` both rehearses that migration against a populated
copy on every run and asserts the dropped tables stay gone. Two rules travel with these
tables and are asserted rather than remembered — `user` is a reserved word and is quoted
at every reference, and Flyway still issues every DDL statement, which means BetterAuth's
own `migrate` command is wired into nothing. `scripts/verify-dev-env.sh` checks both on
every `ci/db` run; `ouroboros-db/README.md` § The two generations of user table is the
longer account.

### 2.5 `ouroboros-web` — the marketing site

**Running**, and deliberately outside everything above. It is
[ouroboros.build](https://ouroboros.build): its own Next.js application, its own build,
its own image, its own deploy. It shares the brand and nothing else — no API, no
database, no session. It appears here only so that its absence from the diagrams is
understood as a decision rather than an omission.

### 2.6 `ouroboros-runner` — the build farm agent

**Enrolls and connects** ([#244](https://github.com/NobuData/ouroboros/issues/244)) — it does not
run jobs yet — and it is the first component of this system that does not run inside the
deployment. It is a Go binary on **the customer's** machines — a Mac that can notarise, a
rack of ARM boards, a workstation with a warm `ccache` — and it is how those machines join
the build farm (roadmap decision **B1**,
[#243](https://github.com/NobuData/ouroboros/issues/243), epic
[#239](https://github.com/NobuData/ouroboros/issues/239)).

Three properties make it different from every module above, and all three are consequences
of one decision: **the agent dials out.**

**Nothing listens on the customer's side.** No inbound port, no firewall exception, no
address anybody has to expose — which is what makes the farm deployable into a network
Ouroboros has no standing in. The direction of the arrow is the security model: this
deployment cannot reach a runner, so a compromise here cannot become a foothold there, and
an operator does not have to trust us with a route into their build machines.

**Identity is a certificate, not a secret in a header.** Every other internal hop in this
system is authenticated by `X-Ouro-Internal-Key` between processes an operator controls. A
runner is not: it authenticates with a **client certificate** issued by the farm CA during
enrollment ([#250](https://github.com/NobuData/ouroboros/issues/250)), and the connection is
mutual TLS. A bearer token would be a long-lived secret on a machine outside our control,
readable by anything else on it, and revocable only by rotating it everywhere.

**The protocol is a published contract, not an internal interface.** The agent is Go and
the gateway is `ouroboros-rest` in TypeScript
([#251](https://github.com/NobuData/ouroboros/issues/251)), written by different work
streams — so the wire format was specified *before* either half, in
[`RUNNER_PROTOCOL.md`](RUNNER_PROTOCOL.md), with golden fixtures in
`schemas/runner-protocol/` that every implementation asserts against. Two parts of it
could not have been retrofitted: the envelope carries a **version** from message one and the
gateway may refuse an agent below a floor (this binary runs where no upgrade can be forced),
and terminal messages carry **idempotency ids** so a `job.finish` written to a dying socket
is re-sent rather than lost, and deduplicated rather than counted twice.

Two commands carry that out. `ouroboros-runner enroll` spends a token once for a certificate
over a key the machine generated (the control plane never holds a runner's private key), and
`ouroboros-runner run` holds the one outbound `wss://…/api/v1/farm/agent` connection — reconnecting
with jittered backoff, re-sending unacknowledged terminal frames from a durable outbox, renewing
the certificate over mTLS before it expires, and saying `bye` on SIGTERM. Its configuration is
four environment fallbacks for its flags (§ 6.2), read from the process environment only.

**It installs from the deployment it will talk to**
([#248](https://github.com/NobuData/ouroboros/issues/248)). `ci/runner` publishes each version as
a GitHub release — three binaries, `install.sh`, and a `SHA256SUMS` over them — and an operator
copies a release into `OURO_FARM_RELEASES_DIR`, from which `ouroboros-rest` serves
`GET /install.sh` (its own address written into the script) and the release's files. So the build
farm's one-liner, `curl -fsSL 'https://<deployment>/install.sh?version=<v>' | sh -s -- …`, needs a
route to nothing but the control plane the agent is about to dial anyway, and trusts no public
host: mockup 08's `get.ouroboros.dev` is design shorthand. The script verifies the binary against
`SHA256SUMS` before running anything, enrols it, and leaves it under a systemd unit or a launchd
daemon that restarts it on failure and starts it at boot.

The other end of that connection is `ouroboros-rest`'s agent gateway
([#251](https://github.com/NobuData/ouroboros/issues/251), `src/modules/farm/gateway/`): it
authenticates the upgrade against the farm CA's revocation list before any socket exists,
records each runner's `hello` and heartbeats into the `runners` row the farm page reads, infers
`offline` from three missed heartbeats without ever moving `last_seen_at` off the last real one,
and applies each `job.finish` exactly once through a ledger keyed on its envelope id. Its
sessions live in the process that holds the socket; everything the farm page renders is in the
database.

What it means for the invariants in § 8 is nothing: the runner reaches
`ouroboros-rest` and only `ouroboros-rest`, so the boundary that keeps tenancy enforcement in
one place is unchanged. It is a **fourth trust boundary** rather than an exception to the
third — see § 9.

### 2.7 `ouroboros-docs` — the documentation site

**Scaffolded** ([#1164](https://github.com/NobuData/ouroboros/issues/1164), epic
[#1156](https://github.com/NobuData/ouroboros/issues/1156)), and outside everything above for
the same reason `ouroboros-web` is. It is a Docusaurus static site for the people who use,
administer and script Ouroboros — no API, no database, no session; it describes the system
and calls none of it. It is not a workspace, keeps its own lockfile, and runs on port 3100
through `yarn dev:docs`. Its pages are in three sections — User Guide (`/user-guide`),
Administration (`/administration`) and CLI (`/cli`), each with its own sidebar
([#1165](https://github.com/NobuData/ouroboros/issues/1165)). The plan for its content, screenshots and image is
[`ROADMAP_OUROBOROS_DOCUMENTATION_SITE.md`](ROADMAP_OUROBOROS_DOCUMENTATION_SITE.md).

## 3. Request paths

### 3.1 A browser request

**Specified.** The path every product screen takes, with the checkpoints that make it
safe:

```mermaid
sequenceDiagram
    participant B as Browser
    participant U as ouroboros-ui :3000
    participant R as ouroboros-rest :4000
    participant D as ouroboros-db :5432

    B->>U: navigate / interact
    U->>R: GET /api/v1/... (cookie: ouro_session, X-Ouro-Tenant)
    R->>R: session → principal
    R->>R: tenant context → membership + role
    R->>D: parameterised query, tenant-scoped
    D-->>R: rows
    R-->>U: JSON (typed by the generated client)
    U-->>B: rendered screen
```

Three things happen in the REST layer between the request arriving and the query being
made, and none of them are optional: the session is resolved to a principal, the tenant
is resolved and the principal's membership of it verified, and only then is a query
issued — already scoped to that tenant. A request that fails the second step never
reaches the third.

### 3.2 An engine call

**Running** ([#35](https://github.com/NobuData/ouroboros/issues/35)). The UI never calls the
engine; it calls REST, and REST calls the engine.

```mermaid
sequenceDiagram
    participant U as ouroboros-ui
    participant R as ouroboros-rest
    participant E as ouroboros-engine

    U->>R: GET /api/v1/engine/status (authenticated)
    R->>E: GET /v0/status (X-Ouro-Internal-Key)
    alt engine healthy
        E-->>R: { version, uptime }
        R-->>U: { engine: "up", version }
    else engine unreachable or key rejected
        E--xR: timeout · connection refused · 401
        R-->>U: 502 { code: "engine_unavailable", message }
    end
```

The failure branch is a design decision, not an accident. An engine that is down, an
engine that rejects the shared secret, and an engine at an address that no longer resolves
all surface to the client as the same 502 — never as a 401, and never carrying the
internal URL. The caller learns that the system cannot serve the request; it learns
nothing it could use to probe the inside of the network. The detail goes to the logs, and
the shared-secret mismatch is logged *by name* there, because from outside it is
indistinguishable from an engine that is merely unwell while the fix is entirely different.

The route is a named operation with its own contract rather than a proxy, and that is the
same decision seen from the other side: a route that forwarded a path, a method and a body
to an internal service would be [§8](#8-architectural-invariants)'s first invariant written
as a hole. Each engine capability arrives as another operation beside this one.

## 4. Authentication, sessions and tenant context

**Specified** ([#33](https://github.com/NobuData/ouroboros/issues/33),
[#32](https://github.com/NobuData/ouroboros/issues/32)).

### 4.1 Signing in

Sign-in is GitHub OAuth, performed by **BetterAuth**
([#702](https://github.com/NobuData/ouroboros/issues/702)) rather than by this service's own
code. The browser never handles a token; the code exchange happens server-side in the REST
layer, and what comes back to the browser is a cookie. The library serves these routes
itself, under `/api/auth` — beside the versioned API rather than inside it, because it
versions its own routes.

```mermaid
sequenceDiagram
    participant B as Browser
    participant R as ouroboros-rest
    participant G as GitHub

    B->>R: POST /api/auth/sign-in/social {provider: github}
    R-->>B: 200 { url } → github.com/login/oauth/authorize (state)
    B->>G: authorize the application (read:user, user:email)
    G-->>B: 302 → /api/auth/callback/github?code&state
    B->>R: callback(code, state)
    R->>R: verify state (CSRF)
    R->>G: exchange code → profile + verified primary email
    R->>R: upsert "user" / account · create session row
    R-->>B: Set-Cookie (httpOnly) · 302 → the app
    B->>R: GET /api/auth/get-session
    R-->>B: { session, user }  (null for nobody)
    B->>R: GET /api/auth/organization/list · get-active-member-role
    R-->>B: the workspaces, and the role held in one
```

A complete hand-rolled version of this flow shipped first, under #33 — state and PKCE over
a signed handshake cookie, a `GithubClient`, and a three-branch identity model writing
`users` and `user_identities`. #702 deleted it rather than leaving two sign-in paths in one
service, and V004's back-fill is what carries the people it created across: their
`user_identities` rows became `account` rows with their ids intact, so the pair BetterAuth
looks a sign-in up by — `(providerId, accountId)` — still finds them.

**Who is signed in is three calls against the auth family, and no route of this service's
own.** `GET /api/v1/auth/me` answered it as well until
[#711](https://github.com/NobuData/ouroboros/issues/711) deleted it — two routes answering
the same question are two answers that can disagree — and the same issue published the auth
surface in `openapi.yaml` so a client can read what replaced it. Those routes are called
through BetterAuth's own client rather than the generated one; `ouroboros-rest/README.md`
§ The two-client rule is the whole of the boundary.

The scopes are `read:user` and `user:email` and nothing else; account linking attaches an
arriving GitHub account to an existing person only on an address GitHub says is *verified*.
`ouroboros-rest/README.md` § Signing in carries the reasoning and the OAuth App
registration.

#### 4.1.1 The session

**The session is a row, not a claim** — decision **A6**, delivered by
[#703](https://github.com/NobuData/ouroboros/issues/703). BetterAuth writes one row per
sign-in to `ouroboros.session` (V004) and the browser carries a cookie naming it. Signing
out **deletes the row**, so revocation is immediate rather than an expiry a copied cookie
can outlive — which closes the revocation half of
[#38](https://github.com/NobuData/ouroboros/issues/38).

That replaced [#33](https://github.com/NobuData/ouroboros/issues/33)'s stateless signed
`ouro_session` cookie, which had no server-side record to delete and said so. **The rename
invalidated every session live at the cut-over**, and that is intended: there is no way to
migrate a stateless cookie into a session row, and inventing one would mean trusting the
signature the change exists to stop trusting. A browser still sending `ouro_session` is
answered `401` and told to drop it.

Session expiry and refresh — the values, and where they are argued
(`ouroboros-rest/src/auth/session.options.ts`):

| Property | Value | Why |
|---|---|---|
| Cookie | `better-auth.session_token` | BetterAuth's default. `__Secure-`-prefixed over HTTPS, which a browser will not accept over plain HTTP |
| Contents | The session's token — a reference to a row | No profile data and no claims in the browser |
| Lifetime (`expiresIn`) | 7 days | A week of work without re-authenticating; still the bound on a stolen cookie |
| Refresh (`updateAge`) | 1 day | Using a session older than this slides its expiry, so daily use never ends mid-task. Not every request, which would be a write per request |
| Cookie cache (`cookieCache.maxAge`) | 5 minutes | A signed snapshot in a second cookie, `better-auth.session_data`, so an authenticated request costs **no** database query while it is fresh. Also the window in which a revoked session can still be honoured by a browser that already held one |
| `httpOnly` | yes | Script on the page cannot read either cookie |
| `SameSite` | `Lax` | The OAuth redirect still works; cross-site posts do not |
| `Secure` | over HTTPS | Set by the library from `BETTER_AUTH_URL`'s scheme; a development stack has no TLS |
| Signing key | `BETTER_AUTH_SECRET` | Signs the token and the cached snapshot. Rotating it invalidates every open session |

**Local development has no bypass — it has a credential.** #33 shipped a variable naming
one address, and a branch in the guard that signed every request in as that person; #703
removed the guard that read it, because a bypass is a branch inside an authentication
decision this service no longer makes, and
[#705](https://github.com/NobuData/ouroboros/issues/705) removed the variable along with
delivering the replacement: BetterAuth's **email/password sign-in, enabled whenever
`NODE_ENV` is not `production` and by nothing else**
(`ouroboros-rest/src/auth/password.provider.ts`). It hashes, compares, refuses a wrong
answer and writes a session row, none of which a bypass did. In production both routes
answer `400` — the library leaves them mounted and makes the handlers refuse — so the
property that matters, *no password can be exchanged for a session there*, holds without a
second switch to keep in step.

The guard is the library's own `AuthGuard`, registered globally, so **every route requires
a session unless it opts out** with `@AllowAnonymous()`: the heartbeat, the two probes and
sign-out are the whole of the exception list — BetterAuth's own routes need no exemption,
because they are registered on the HTTP adapter ahead of Nest's router and never reach the
guard. That list is not maintained by inspection:
`ouroboros-rest/src/modules/auth/guard.surface.spec.ts` enumerates the guard's decision for
every route in the table and fails if one gains or loses an exemption. A request without a
session is a `401` with `code: "unauthenticated"` — one answer for every way a session can
fail, because a client cannot act differently on any of them and distinguishing them would
tell whoever is probing which part of their forgery was right.

### 4.2 Resolving the tenant

Authentication answers *who*; tenant context answers *on whose behalf*. Every request past
sign-in operates as a member of exactly one tenant, resolved centrally rather than
per-controller:

1. The active tenant comes from three sources, most specific first: the `{tenantId}` in the
   path, the `X-Ouro-Tenant` header (slug or uuid, an explicit per-request override), then
   the session's `activeOrganizationId` — server state written by the organization plugin's
   `setActiveOrganization` and by session creation, which a client cannot assert
   ([#713](https://github.com/NobuData/ouroboros/issues/713)). A path and a header naming
   *different* tenants are refused (`422 tenant_mismatch`) rather than resolved by
   precedence, so a client holding a stale workspace cannot quietly act on another one; a
   session that names no tenant, on a request that names none either, is a `400
   organization_required` asking the caller to choose one.
2. Membership and role are looked up and attached to a request-scoped context
   (`AsyncLocalStorage`), so services read the current tenant without it being threaded
   through every signature. The store is opened by middleware and filled in by a guard,
   because `run()` needs something to wrap the request and middleware runs before the
   principal exists.
3. A tenant the principal is not a member of returns **404, not 403** — a 403 would
   confirm that the tenant exists. The two answers are identical down to the message and
   the details. Listing tenants is scoped to the caller for the same reason.

Roles are `owner`, `admin`, `member`, `viewer`, checked by a guard at the route rather
than by hand in service code, with owner-protection rules (the last owner of a tenant
cannot be demoted or removed). `owner` and `admin` may change a workspace; `member` and
`viewer` may read it. A member whose role is too low is the **one** `403` this API answers,
and it is safe there: by then the caller has proved the workspace is no secret from them.
Creating a tenant makes the creator its owner in the same transaction, because the `404`
rule would otherwise put a memberless workspace out of reach of the person who made it.

Tenancy is enforced in the REST layer and, for the MVP, only there — which is exactly why
[§8](#8-architectural-invariants) states it as an invariant. The defence in depth is
PostgreSQL row-level security keyed on `current_setting('ouro.tenant_id')`
([#25](https://github.com/NobuData/ouroboros/issues/25)); the tenant-context guard is where
the setting will be applied, so adopting it is a change in one place — and the context being
`AsyncLocalStorage` rather than a property on the request is what makes that possible at all,
since a GUC has to be set on a connection nothing in the call chain is holding.

## 5. The API contracts

Two contracts, and **both are written first and served verbatim**. A document generated
from whichever service happened to be edited last is a report about code, not something
two sides agreed on; it changes when a docstring does, it carries the titles a generator
invents, and it cannot say anything the framework has no field for. So each service
commits its specification, serves those exact bytes, and lets its own test suite fail when
the code and the document disagree — which is the property that actually matters, not
which of the two was typed first. Generation stays where it belongs: at the *consuming*
end, where the UI's client is derived from the contract REST publishes.

### 5.1 UI ↔ REST — the public contract

**Running** ([#34](https://github.com/NobuData/ouroboros/issues/34) landed the
specification and the checks around it;
[#43](https://github.com/NobuData/ouroboros/issues/43) the generated client the UI calls
it through). Roadmap decision **D4** stands
where it counts — there is one source of truth for the API and the UI's client is
generated from it — with the source being
[`ouroboros-rest/openapi.yaml`](../ouroboros-rest/openapi.yaml) rather than the
decorators, so the contract is a thing to agree on before the code exists.

```mermaid
flowchart LR
    SPEC["ouroboros-rest/openapi.yaml<br/>authoritative · hand-written"] --> JSON["openapi.json<br/>rendered by yarn openapi · committed"]
    JSON --> HUMAN["/api/docs · /api/openapi.json<br/>served verbatim"]
    JSON --> GEN["yarn api:sync in ouroboros-ui<br/>openapi-typescript + openapi-fetch"]
    GEN --> CLIENT["Typed client<br/>cookie · X-Ouro-Tenant · ApiError"]
    CODE["NestJS controllers"] -. "ci/rest fails on disagreement" .-> JSON
```

Every link in that chain is checked. `yarn test` in `ouroboros-rest` fails when the two
files have drifted apart, when the application serves a route the document does not
describe *or* describes one it does not serve, when a response body carries a field the
schema does not list, when `info.version` stops matching `package.json`, or when the
document is not valid OpenAPI 3.1. The generated client is committed and a CI check fails
when it is stale. Renaming a field therefore means editing the specification, which breaks
the UI's typecheck after a sync — which is the entire point of generating it.

`@nestjs/swagger` is still a dependency, and does two jobs: it renders Swagger UI over the
committed document, and in the test suite it derives what the code serves so that answer
can be compared against what the document promises. It is never asked to *build* the
contract.

The client wrapper adds what every call needs and no call should repeat: the base URL from
`OURO_REST_URL`, credentials included so the session cookie travels, the `X-Ouro-Tenant`
header from the active-tenant store, and parsing of the error envelope into a typed
`ApiError` — with a 401 routing to the login screen. It lives in
[`ouroboros-ui/app/api/`](../ouroboros-ui/app/api) and it runs **on the server**: the
base URL carries no `NEXT_PUBLIC_` prefix and the session cookie is `HttpOnly`, so a
browser could neither address the service nor authenticate to it. Screens fetch in Server
Components; a Client Component that needs to write calls a Server Action. The active
workspace is kept in an `HttpOnly` `ouro_tenant` cookie for the same reason — the header
is composed while a Server Component renders, where `localStorage` does not exist.

### 5.2 REST ↔ engine — the internal contract

**Running** ([#51](https://github.com/NobuData/ouroboros/issues/51) landed liveness and
status, [#52](https://github.com/NobuData/ouroboros/issues/52) the versioned contract and
the error envelope, [#35](https://github.com/NobuData/ouroboros/issues/35) the typed client
that mirrors it, [#105](https://github.com/NobuData/ouroboros/issues/105) the first
capability beyond the exemplar). The engine publishes a versioned contract under `/v0/`, and
REST mirrors it in a typed client:

| Route | Auth | Purpose | State |
|---|---|---|---|
| `GET /healthz` | open | Liveness, for the container healthcheck and REST's readiness probe | **Running** (#51) |
| `GET /v0/status` | `X-Ouro-Internal-Key` | Version and uptime | **Running** (#51) |
| `POST /v0/tasks/echo` | `X-Ouro-Internal-Key` | The contract exemplar: `{task_kind, payload}` → `{accepted, echo, engine_version}` | **Running** (#52) |
| `POST /v0/estimate` | `X-Ouro-Internal-Key` | Size one issue: `{issue, context}` → one version of an `issue_estimates` row | **Running** (#105), answered by the `heuristic-v0` rule engine (#106) |
| `POST /v0/plan` | `X-Ouro-Internal-Key` | Draft a batch of tickets: `{narrative, outline?, context}` → drafts with dependencies, workflow suggestions and provenance | **Running** (#277), answered by the deterministic `outline-v0` parser; #289 answers the same contract with a real planner |

The version lives in the path (`/v0`), so a breaking change to the internal contract is a
new prefix served alongside the old one rather than a flag day. What that means in
practice is written into the contract itself: a field may be added to a response and a
route may be added to the prefix, and a field that disappears, changes type or changes
meaning is a `/v1`. `OURO_ENGINE_SHARED_SECRET` must carry the same value on both sides;
the engine compares it in constant time, and a mismatch is logged there and surfaced by
REST as a 502 as described in [§3.2](#32-an-engine-call).

`POST /v0/estimate` is where that rule stops being theoretical. The estimator behind it is
expected to be replaced — a rule engine today ([#106](https://github.com/NobuData/ouroboros/issues/106)),
then a model ([#123](https://github.com/NobuData/ouroboros/issues/123)) with the rule engine
retained as its fallback — so the response is written for the second of them and the caller
reads `trace.estimator` rather than branching on which build answered. The rule engine
demonstrates what that costs a caller: it returns an empty `breakdown.files` and
`trace.tokens_used: 0`, because a heuristic over labels and body length knows no files and
invokes nothing, and both are answers rather than omissions. Two consequences are worth reading as architecture rather than as
detail. The request carries the **workflow tags and model defaults that exist** because the
engine holds no such list and may not invent one, and an answer naming anything outside that
offer fails inside the engine rather than at the row. And the `202`-plus-poll escalation the
slower estimator will need is *specified* on the operation now (`x-async-escalation`) rather
than answered — adding a status and a route to `/v0` takes nothing away, which is what keeps
it inside the version rule above instead of forcing a `/v1` later.

REST's half of it is `src/modules/engine/`: the contract mirrored in one file, a client
that adds the shared secret, a five-second deadline and a single retry — taken only for a
failure that proves nothing was delivered, so a task the engine may already hold is never
sent twice — and responses *parsed* rather than asserted, so an engine answering outside its
own contract is a 502 at the boundary rather than an `undefined` inside a handler. A field
the engine adds is ignored, because the compatibility rule above allows one. Circuit
breaking is v2: with one retry and a bounded deadline a caller waits at most one timeout,
and a breaker's value is in shedding that load across many concurrent callers.

The echo route is what makes the contract a thing that runs rather than a thing that is
described. It settles, with one round trip, what every later operation would otherwise
settle again — a closed request body, a `422` in the envelope naming each field that was
refused, and the answering build named in the response — and it is the leg the end-to-end
smoke test drives through the gateway
([#56](https://github.com/NobuData/ouroboros/issues/56)).

**The engine is spec-first.**
[`ouroboros-engine/openapi.yaml`](../ouroboros-engine/openapi.yaml) is the document, not a
report about the code: FastAPI generates nothing, the application loads the committed file
and serves it verbatim at `/openapi.json`, and
[`openapi.json`](../ouroboros-engine/openapi.json) is rendered from the YAML by
`uv run openapi` for the process and for whatever catalogues the contract. That direction
suits a boundary between two services — the document is where the two agree, and it can
state things FastAPI has no field for, like the `X-Ouro-Internal-Key` scheme and the `401`
every guarded operation returns. The check that replaces generation is the engine's own
test suite, which fails when the served routes, the response models, the version or the
public-path set stop matching what the document claims.

### 5.3 The error envelope

**Running in both services** ([#31](https://github.com/NobuData/ouroboros/issues/31) in
the REST layer, [#52](https://github.com/NobuData/ouroboros/issues/52) in the engine).
Every error a client sees has the same shape, from both services:

```json
{ "code": "domain_taken", "message": "That domain belongs to another tenant.", "details": {} }
```

`code` is stable and machine-readable, `message` is for a human, `details` carries
per-field validation output. Database constraint violations are mapped into it rather than
leaking through — a duplicate domain is a `409` with `code: "domain_taken"`, not a
PostgreSQL error string. The engine mirrors the shape so that a failure crossing the
gateway does not change form on the way out: same three keys, same codes for the same
statuses, and `details` keyed by the field the caller wrote — `{"task_kind": [...]}` from
a refused `POST /v0/tasks/echo`.

Three things make it true of *every* answer rather than of the ones a handler produced. A
global filter catches what no handler threw — Nest's own `404` for a path nothing claims, a
body the parser refused, a connection the database would not give — so a client parses one
shape instead of one per layer; the engine registers three handlers of its own for the same
reason, because FastAPI's `{"detail": …}`, a validation error's `{"detail": [ … ]}` and
Starlette's plain-text `Internal Server Error` are otherwise three shapes behind one
gateway. `details` is always an object, empty rather than absent, so reading `details.slug`
never has to check `details` first. And a `5xx` never carries its own message: the diagnosis
names a query, a host or a role, so it goes to the service log and the client gets a
constant, exactly as a health probe's `down` message does.

A refusal also never echoes what was refused. FastAPI returns the rejected input inside its
own `422`, and a task payload is whatever a caller put in it — so the engine replaces that
body rather than reshaping it, and the value stays inside the process that rejected it.

The one exemption is enumerated: `/health/live` and `/health/ready` answer in Terminus's
report shape, because their reader is a container platform rather than a browser and that
body is what `openapi.yaml` describes. It is the same list that escapes the `/api` prefix.

### 5.4 The polling contract

**Running** ([#70](https://github.com/NobuData/ouroboros/issues/70) landed the
conditional endpoint, [#75](https://github.com/NobuData/ouroboros/issues/75) this
contract). The dashboard page, the topbar's live pill and its needs-you pill all want the
same freshness, and roadmap decision **F4** says how they get it: **MVP is polling one
cheap, conditional summary endpoint; v2 is server-sent events**. Without a stated
contract each of those surfaces would invent its own cadence, the server would pay for
all three, and two of them would disagree on one screen about how many loops are live.
So the contract is written here, once, and both sides are held to it — the server's half
in `ouroboros-rest/src/modules/dashboard/`, the client's in the shared polling hook
([#87](https://github.com/NobuData/ouroboros/issues/87)) that feeds every consumer from
one store, so however many components read the summary, one request leaves the browser
per interval.

**The exchange.** `GET /api/v1/dashboard` answers with a **strong `ETag`** derived from a
version source — four aggregate subqueries over the read-model's tables, plus the
calendar day — rather than from the payload, so computing it reads no rows. The client
echoes the tag in `If-None-Match` (compared weakly, per RFC 9110 § 8.8.3.2, so a tag a
proxy weakened still matches) and an unchanged dashboard is a **`304` with no body and no
row serialization** — the request costs the version probe and headers, nothing else. That
claim is instrumented rather than asserted: the controller logs a `debug` line, with the
measured cost, on exactly the branch that answers before the payload assembly is ever
called. `Cache-Control: private, no-cache` is on every answer — *private* because these
are one workspace's operational numbers and no shared cache may hold them, *no-cache*
because a browser may keep the body but must revalidate before reusing it, which is
precisely the loop above. No `Vary` is needed when switching workspaces: the tag is
derived from the workspace id as well as its rows, so a stored payload for one workspace
can never be revalidated into an answer for another.

**The cadence, and who owns it.** A visible tab polls every **15 seconds**; a hidden tab
polls **not at all** and refreshes immediately when it becomes visible again. A workspace
switch and the auto-merge write each trigger an immediate refetch rather than waiting out
the interval. But the documented 15 is only the default, because every answer — `200` and
`304` alike, since a backed-off server answers mostly `304`s — carries
**`X-Ouro-Poll-After`**: how many whole seconds the server currently wants a client to
wait before asking again. The client treats the latest value it heard as its effective
interval, which puts the cadence in the server's hands: a deployment under load raises
`OURO_DASHBOARD_POLL_SECONDS` and every open dashboard slows down within one poll cycle,
with nothing shipped to a client. The header is deliberately not `Retry-After` — that one
belongs to `503` and redirect answers and a proxy is entitled to act on it, while this is
advice to one first-party hook, prefixed `X-Ouro-` like the tenant header it travels
beside.

**The upgrade path is SSE, and the contract survives it.**
[#89](https://github.com/NobuData/ouroboros/issues/89) (v2) adds a NestJS-native `@Sse()`
endpoint streaming versioned dashboard deltas from the same services the aggregate reads,
once the engine drives real runs and a fifteen-second tick would make the stage meters
lie by omission. The client goes EventSource-first and **falls back to this polling
contract** — same payload, same tag discipline — so polling is not replaced by the
stream; it is the transport of last resort underneath it, and everything above the hook
is indifferent to which of the two is feeding it.

## 6. Configuration — the `OURO_*` registry

### 6.1 The rules

1. **`PORT` is unprefixed**, because that is what container platforms set. Other platform
   standards (`NODE_ENV`, `HOSTNAME`) likewise stay unprefixed.
2. **Everything Ouroboros-specific is prefixed `OURO_`**, so a container can inherit
   unrelated environment without collision and a developer can see at a glance which
   variables belong to this system.
3. **Configuration is validated at boot and fails fast** — zod in the REST layer,
   pydantic-settings in the engine. A missing or malformed variable exits non-zero naming
   the exact variable; it never surfaces as a stack trace on the first request.
4. **Real `.env` files are never committed.** [`.env.example`](../.env.example) is the
   complete list with development defaults, and is the file that is committed. A module
   may add its own template for what only its tooling reads — as
   [`ouroboros-db/.env.example`](../ouroboros-db/.env.example) does — but the root file
   stays the full registry and the module's is a subset of it.
5. **Secrets are redacted from configuration logging**, and no value in a committed
   template is a real credential.

### 6.2 The registry

Every variable in [`.env.example`](../.env.example) — plus the two unprefixed platform
standards the services also read — with what reads it and the development default a clean
checkout runs with:

| Variable | Read by | Purpose | Development default |
|---|---|---|---|
| `PORT` | every service | HTTP listen port — 3000 UI, 4000 REST, 8000 engine | per module |
| `NODE_ENV` | `ouroboros-ui`, `ouroboros-rest` | `development` \| `production` \| `test`; gates the dev auth bypass and cookie `Secure` | `development` |
| `OURO_DB_HOST` | `ouroboros-db/run.sh` | Host the database is reachable on | `localhost` |
| `OURO_DB_PORT` | compose, `run.sh` | Host port the database is published on; inside the compose network it is always 5432 | `5432` |
| `OURO_DB_NAME` | compose, `run.sh` | Database name, created on first boot | `ouroboros` |
| `OURO_DB_USER` | compose, `run.sh` | Role that owns the database | `ouroboros` |
| `OURO_DB_PASSWORD` | compose, `run.sh` | Password for that role — local development only | `ouroboros` |
| `OURO_DB_SCHEMA` | compose, `run.sh` | Schema Flyway owns and migrates | `ouroboros` |
| `OURO_DATABASE_URL` | `ouroboros-rest` | Connection string for the Kysely pool | `postgresql://ouroboros:ouroboros@localhost:5432/ouroboros` |
| `OURO_REST_URL` | `ouroboros-ui`, `ouroboros-rest`, `ouroboros-engine` | Base URL of the communications layer — the only service address the UI knows, the origin `ouroboros-rest` builds its OAuth `redirect_uri` from rather than trusting a `Host` header, and where the engine's development-only run simulator reports runs ([#307](https://github.com/NobuData/ouroboros/issues/307)) | `http://localhost:4000` |
| `OURO_UI_URL` | `ouroboros-rest` | Where a browser lands after signing in or out; the OAuth callback is a navigation, and this service serves no pages | `http://localhost:3000` |
| `OURO_APP_ADMIN_EMAILS` | `ouroboros-rest` | The application administrators' emails, comma-separated; they are always approved and approve held accounts at `/admin/accounts` | unset (no administrators) |
| `OURO_ENGINE_URL` | `ouroboros-rest` | Base URL of the engine; never exposed to a browser | `http://localhost:8000` |
| `OURO_ENGINE_SHARED_SECRET` | `ouroboros-rest`, `ouroboros-engine` | Value of `X-Ouro-Internal-Key`; compared in constant time. Both sides must match | `dev-engine-shared-secret-change-me` |
| `OURO_RUN_SIMULATOR_SECRET` | `ouroboros-rest`, `ouroboros-engine` | The **second** value `X-Ouro-Internal-Key` may carry, and the one that marks the runs it opens as simulated (AP.1, [#303](https://github.com/NobuData/ouroboros/issues/303), decision **R4**). A run's `simulated` watermark follows the *principal*, and the only thing a caller proves on this channel is which secret it holds — so a second principal needs a second secret. Optional: unset is a deployment that runs no simulator, and a value equal to `OURO_ENGINE_SHARED_SECRET` is refused at boot, because two principals presenting one proof are one principal | `dev-run-simulator-secret-change-me` |
| `BETTER_AUTH_SECRET` | `ouroboros-rest` | What BetterAuth signs sessions and encrypts stored OAuth tokens with. Unprefixed because the library and its CLI read this name ([#700](https://github.com/NobuData/ouroboros/issues/700), conventions § 4) | `dev-better-auth-secret-change-me` |
| `BETTER_AUTH_URL` | `ouroboros-rest` | The origin BetterAuth builds its own URLs from — the same address as `OURO_REST_URL`, in the library's vocabulary. Nothing derives one from the other | `http://localhost:4000` |
| `OURO_GITHUB_CLIENT_ID` | `ouroboros-rest` | GitHub OAuth application, client id | `dev-github-client-id` |
| `OURO_GITHUB_CLIENT_SECRET` | `ouroboros-rest` | GitHub OAuth application, client secret | `dev-github-client-secret` |
| `OURO_GITHUB_API_BASE_URL` | `ouroboros-rest` | Where GitHub's REST API is, when it is not `https://api.github.com` ([#288](https://github.com/NobuData/ouroboros/issues/288)). `github.octokit.ts` has carried the parameter for GitHub Enterprise Server since K.3; this is the setting that reaches it. It moves the address only — the workspace's token, the rate-limit rules and every failure classification are unchanged. The other thing that sets it is the e2e compose override, which points it at the suite's sandbox tracker | `https://api.github.com` |
| `OURO_GITHUB_CLONE_BASE_URL` | `ouroboros-rest` | Where a build job's repository is cloned from (AG.7, [#991](https://github.com/NobuData/ouroboros/issues/991)): a `job.offer` names `<base>/<owner>/<name>.git`, and the engine's clone cache fetches from the same base. An absolute http(s) URL with an optional path — no credentials, query or fragment; a trailing slash is dropped. Set it for GitHub Enterprise Server; the e2e compose override points it at the suite's git fixture. It moves the address only: a private repository is still cloned with the workspace's own GitHub token, handed to the runner for one checkout | `https://github.com` |
| `OURO_VAULT_MASTER_KEY` | `ouroboros-rest` | The credential vault's key-encryption key ([#222](https://github.com/NobuData/ouroboros/issues/222), decision **P2**): **exactly** 32 bytes of base64, boot-validated. It seals `ouroboros.tenant_keys` and nothing else, which is why moving custody to KMS or Vault ([#236](https://github.com/NobuData/ouroboros/issues/236)) re-wraps that table and leaves every credential ciphertext byte-identical. Losing it loses every stored credential; its custody is the operator's problem in the default deployment | `b3Vyb2Jvcm9zLWRldi12YXVsdC1tYXN0ZXIta2V5ISE=` |
| `OURO_CORS_ORIGINS` | `ouroboros-rest` | Comma-separated browser origins allowed to call the API with credentials — the origins the session cookie may travel to; never a wildcard | `http://localhost:3000` |
| `OURO_LISTEN_HOST` | `ouroboros-rest` | Which interface to bind, when a stack has to choose explicitly — exactly `127.0.0.1` or `0.0.0.0` ([#647](https://github.com/NobuData/ouroboros/issues/647)). Unset is the posture every deployment should inherit: `NODE_ENV` decides on its own, loopback outside production. The one stack that sets it is the e2e compose override | `127.0.0.1` |
| `OURO_FARM_CLIENT_CERT_HEADER` | `ouroboros-rest` | The request header a **trusted** reverse proxy forwards a build runner's TLS client certificate in ([#250](https://github.com/NobuData/ouroboros/issues/250), decision **B3**). Unset is the posture every deployment that terminates TLS in this process should stay in: the certificate is then read from the TLS socket and from nowhere else. A proxy that terminates TLS has already consumed it, and unless it forwards one **the handshake still succeeds and the identity check has nothing to check** — mTLS becomes decoration with nothing failing visibly. It is off by default because a certificate is *public*, so a header this service trusted unconditionally would be an impersonation of any runner whose certificate anybody has seen; naming one asserts that it cannot reach the process except through that proxy, and the proxy must strip it from inbound requests. [`SECURITY_MODEL.md` § 7.6](SECURITY_MODEL.md#76-the-deployment-requirement-that-silently-breaks-mtls) carries the nginx and Traefik directives | *(unset)* |
| `OURO_FARM_MIN_AGENT_VERSION` | `ouroboros-rest` | The oldest `ouroboros-runner` build the farm's agent gateway accepts, as a semantic version ([#251](https://github.com/NobuData/ouroboros/issues/251)) — the GitHub-runner pattern. The agent runs on customer machines and cannot be force-upgraded, so the right to refuse an old one exists from the first release: a `hello` reporting a lower version is answered `refuse {version.below_minimum}` with a sentence naming the floor, and the agent exits rather than reconnecting into it. Compared by SemVer precedence, so `0.10.0` is newer than `0.9.0` and a pre-release precedes its release; validated as SemVer at boot. The protocol-*line* floor is separate and belongs to the build ([`RUNNER_PROTOCOL.md` § 3](RUNNER_PROTOCOL.md#3-versioning-and-the-version-floor)) | `0.0.0-0` — the lowest SemVer version, so no effective floor; unset means the same |
| `OURO_FARM_PUBLIC_URL` | `ouroboros-rest` | The https origin runner machines reach this deployment at ([#248](https://github.com/NobuData/ouroboros/issues/248)). `GET /install.sh` writes it into the installer as its `--server`, so the build farm's one-liner downloads the agent from this deployment and enrols it into this deployment — no public host between a build machine and the binary it runs. An origin, https only, because the agent speaks TLS and nothing else; validated at boot | `OURO_REST_URL` when that is https; otherwise the installer declines, naming this variable |
| `OURO_FARM_RELEASES_DIR` | `ouroboros-rest` | The directory `ouroboros-rest` serves `ouroboros-runner` releases from ([#248](https://github.com/NobuData/ouroboros/issues/248)) — one subdirectory per version, as `make release` writes `dist/<version>/` and the GitHub release `ouroboros-runner-v<version>` carries it. Read on every request, so a release copied in is served without a restart; a relative path is resolved against the service's working directory | unset: no installer is served. The template's `../ouroboros-runner/dist` is `make release`'s output for `yarn dev` |
| `OURO_FARM_LOG_BUDGET_BYTES` | `ouroboros-rest` | The bytes of finished builds' logs one workspace keeps ([#253](https://github.com/NobuData/ouroboros/issues/253), decision **B8**). Build logs live in PostgreSQL, so the retention sweep holds each workspace under this budget by removing the oldest finished jobs' logs — whole, never in part — beside the thirty-day age rule; a running build's log is never swept. A whole number of bytes, 1 MiB to 1 TiB | `2147483648` (2 GiB) |
| `OURO_ARTIFACT_STORE` | `ouroboros-rest` | Which driver keeps build jobs' uploaded artifacts ([#330](https://github.com/NobuData/ouroboros/issues/330), option **3-A**): `local`, a volume this service mounts, or `s3`, any S3-compatible store — S3 or MinIO. A local volume does not scale horizontally, so a deployment that runs replicas switches to `s3`, by configuration alone; each `test_artifacts` row records the driver it was written with | `local` |
| `OURO_ARTIFACT_DIR` | `ouroboros-rest` | The local store's directory ([#330](https://github.com/NobuData/ouroboros/issues/330)); relative paths resolve against the working directory. Read only with the `local` driver | `.artifacts` — gitignored in a checkout; `/app/.artifacts` in the image, owned by its service user |
| `OURO_ARTIFACT_S3_ENDPOINT` | `ouroboros-rest` | The S3-compatible endpoint's http(s) origin ([#330](https://github.com/NobuData/ouroboros/issues/330)), addressed path-style. Required with the `s3` driver, like the next three; boot fails naming whichever is missing | *(unset)* — the template writes the compose `minio` profile's |
| `OURO_ARTIFACT_S3_BUCKET` | `ouroboros-rest` | The bucket artifacts are written to ([#330](https://github.com/NobuData/ouroboros/issues/330)). Must already exist — the driver never creates one | *(unset)* |
| `OURO_ARTIFACT_S3_REGION` | `ouroboros-rest` | The region S3 requests are signed for (SigV4, [#330](https://github.com/NobuData/ouroboros/issues/330)) | `us-east-1` |
| `OURO_ARTIFACT_S3_ACCESS_KEY_ID` | `ouroboros-rest` | The S3 access key id ([#330](https://github.com/NobuData/ouroboros/issues/330)) | *(unset)* |
| `OURO_ARTIFACT_S3_SECRET_ACCESS_KEY` | `ouroboros-rest` | The S3 secret access key ([#330](https://github.com/NobuData/ouroboros/issues/330)) — **a secret**, redacted from the boot log | *(unset)* |
| `OURO_ARTIFACT_QUOTA_BYTES` | `ouroboros-rest` | The bytes of live artifacts one workspace keeps ([#330](https://github.com/NobuData/ouroboros/issues/330)). A file that would cross it is not stored, and the job carries an `artifact_quota_exceeded` **warning** — never a failed build. 1 KiB to 1 PiB | `10737418240` (10 GiB) |
| `OURO_ARTIFACT_MAX_FILE_BYTES` | `ouroboros-rest` | The per-file cap every job offer carries ([#330](https://github.com/NobuData/ouroboros/issues/330)); a larger file is uploaded cut to it and listed as truncated. 1 KiB to 64 GiB | `67108864` (64 MiB) |
| `OURO_ARTIFACT_MAX_JOB_BYTES` | `ouroboros-rest` | The per-job cap every job offer carries ([#330](https://github.com/NobuData/ouroboros/issues/330)); files past it are listed as skipped. At least the per-file cap | `268435456` (256 MiB) |
| `OURO_ARTIFACT_RETENTION_DAYS` | `ouroboros-rest` | How many days an uploaded artifact is kept in a workspace that has not set its own `artifacts` retention tier ([#482](https://github.com/NobuData/ouroboros/issues/482)) — mockup 11's `retained 30d` ([#330](https://github.com/NobuData/ouroboros/issues/330)). 1 to 3650 | `30` |
| `OURO_FLAKE_RESCORE_HOUR_UTC` | `ouroboros-rest` | The UTC hour the nightly flake re-scorer is scheduled at ([#331](https://github.com/NobuData/ouroboros/issues/331)); each night's pass lands at a random minute in the hour after it, so installations do not converge. 0 to 23 | `3` |
| `OURO_FLAKE_RESCORE_CAP` | `ouroboros-rest` | The most cases one workspace's nightly flake re-score covers ([#331](https://github.com/NobuData/ouroboros/issues/331)), least recently scored first — the job's bound. 1 to 100000 | `2000` |
| `OURO_FACT_SWEEP_HOUR_UTC` | `ouroboros-rest` | The UTC hour the nightly fact staleness sweep is scheduled at ([#411](https://github.com/NobuData/ouroboros/issues/411)); matches merged PRs against confirmed facts' anchors and flags the facts they touch stale. Each pass lands at a random minute in the hour after it. 0 to 23 | `4` |
| `OURO_RUNNER_SERVER` | `ouroboros-runner` | The control plane the agent enrols with and connects to, `https://` only ([#244](https://github.com/NobuData/ouroboros/issues/244)). A fallback for `--server`: **the agent reads no `.env` file** — it runs on a customer's machine, configured by its service unit — so its six variables are here because this registry is the complete list, not because a checkout's `.env` configures it | `https://localhost:8443` |
| `OURO_RUNNER_TOKEN` | `ouroboros-runner` | The enrollment token for `ouroboros-runner enroll`, as a variable so it stays off the process list. Spent on first use by the control plane, never written anywhere by the agent; the template's value is a placeholder | `orb_enroll_placeholder-mint-one-per-machine` |
| `OURO_RUNNER_STATE_DIR` | `ouroboros-runner` | Where the agent keeps its identity — the client certificate and key in one `0600` file, the pinned farm CA, the session to resume, the durable outbox — in a `0700` directory | `/var/lib/ouroboros-runner` |
| `OURO_RUNNER_SERVER_CA` | `ouroboros-runner` | PEM roots to verify the control plane with in place of the system's, for a private deployment or a development TLS proxy. Not the farm CA, which signs runner certificates only | `/etc/ouroboros-runner/server-ca.pem` |
| `OURO_RUNNER_NO_SHELL` | `ouroboros-runner` | `true` runs no job directly on this machine (`--no-shell`, [#246](https://github.com/NobuData/ouroboros/issues/246)): the hello reports `shell: false` and shell offers are declined, while container jobs still run. Shell jobs run unsandboxed as the agent's user — the tenant's machine running the tenant's command — so a machine holding signing keys opts out here. Anything but a boolean stops the agent | `false` |
| `OURO_RUNNER_KEEP_WORKSPACE_ON_FAILURE` | `ouroboros-runner` | `true` leaves the workspace of a job that failed, timed out or errored under `<state-dir>/work/<job id>` for diagnosis (`--keep-workspace-on-failure`, [#246](https://github.com/NobuData/ouroboros/issues/246)); by default every workspace is removed when its job ends | `false` |
| `OURO_RUNNER_LOG_CAP_BYTES` | `ouroboros-runner` | The most of one job's output the agent ships (`--log-cap-bytes`, [#247](https://github.com/NobuData/ouroboros/issues/247)), 65536–268435456 — V040's own `build_jobs.log_cap_bytes` range. The head of the log is kept and the rest reported in `job.finish.log.dropped_bytes`, which the run console renders as one elision marker with the control plane's own cap. Outside the range, or not a number, stops the agent | `67108864` |
| `OURO_LOCAL_PROVIDER_URLS` | `ouroboros-rest` | Where this deployment's **local** model providers are, as `kind=url` pairs — what a worker is told by `POST /internal/credentials/lease` ([#224](https://github.com/NobuData/ouroboros/issues/224), decision **P3**). Only `ollama` and `openai_compatible` may appear; naming a cloud provider stops the process at boot, because their credentials never leave the control plane. Unset is the normal posture | *(unset)* |
| `OURO_ONBOARDING_UNLOCK_THRESHOLD` | `ouroboros-rest` | The merged-loop count that unlocks an advanced onboarding template tile (`GET /api/v1/onboarding/templates`, [#386](https://github.com/NobuData/ouroboros/issues/386)), replacing each template's own `merged_loops_gte` — V068's `workflow_template_unlocked` is handed it as the override. A whole number, 0–10000; `0` unlocks every tier. Unset, every template's shipped rule stands | *(unset)* |
| `OURO_MANAGED_KEY_POOL` | `ouroboros-rest` | Whether this deployment declares a **managed key pool** — model keys the operator runs for its workspaces. `true` or `false`. It selects the Smart Defaults card's models row (`GET /api/v1/onboarding/defaults`, [#388](https://github.com/NobuData/ouroboros/issues/388), decision O6): declared, *managed keys*; undeclared, *bring your own keys → Providers*. The pool itself is [#397](https://github.com/NobuData/ouroboros/issues/397) | `false` |
| `OURO_MANAGED_KEY_TRIAL_CENTS` | `ouroboros-rest` | The trial credit the managed key pool gives a new workspace, in whole cents (1–1000000) — `500` prints *$5 trial credit* on the managed row. Unset, the row names no figure; set without `OURO_MANAGED_KEY_POOL=true`, the service refuses to boot | *(unset)* |
| `OURO_HOSTED_RUNNER_POOL` | `ouroboros-rest` | Whether this deployment declares a **hosted runner pool** for a workspace's first loops. `true` or `false`. Declared, the Smart Defaults card's build row offers the hosted runner; undeclared, *enroll a runner → Build Farm* ([#388](https://github.com/NobuData/ouroboros/issues/388)) | `false` |
| `OURO_LIVE_EXECUTION_ENABLED` | `ouroboros-rest` | Whether this deployment may execute loops for real — call models, edit code, open pull requests ([#1300](https://github.com/NobuData/ouroboros/issues/1300), decision **L10**). `true` or `false`. Off, the loop capability report (`GET /api/v1/loop/capabilities`) says `execution` is unavailable with `deployment_disabled`, whatever else is ready, so an upgrade never starts executing on its own | `false` |
| `OURO_QUEUE_CLAIM_LEASE_SECONDS` | `ouroboros-rest` | How long an engine worker holds a queue item it claimed (`POST /internal/queue/claim`, [#91](https://github.com/NobuData/ouroboros/issues/91)) before the item is claimable again, in seconds. Between 30 and 3600. Opening the run from the item consumes the lease; a worker that died in between gives the item back when it runs out | `300` |
| `OURO_LIVE_RUN_CEILING_MAX` | `ouroboros-rest` | The most live runs any workspace may set its concurrency ceiling to ([#1312](https://github.com/NobuData/ouroboros/issues/1312)). Each workspace runs one at a time until an administrator raises its own ceiling (`PATCH /api/v1/settings/live-execution`). Between 1 and 100 | `4` |
| `OURO_LIVE_RUN_WALL_CLOCK_MINUTES` | `ouroboros-rest` | How long a live run may execute before it is aborted through the control queue, its branch kept ([#1312](https://github.com/NobuData/ouroboros/issues/1312)). Between 5 and 1440 | `120` |
| `OURO_LIVE_RUN_NO_PROGRESS_MINUTES` | `ouroboros-rest` | How long a live run may go without reporting an event before it is aborted as stalled, its branch kept ([#1312](https://github.com/NobuData/ouroboros/issues/1312)). Between 2 and 360 | `15` |
| `OURO_RUN_SUPERVISOR_TICK_SECONDS` | `ouroboros-rest` | How often the run supervisor resubmits executing live runs whose engine heartbeat went stale and, while live execution is enabled, asks the engine to claim for workspaces with claimable queue items ([#160](https://github.com/NobuData/ouroboros/issues/160)). Between 1 and 300 | `5` |
| `OURO_RUN_HEARTBEAT_STALE_SECONDS` | `ouroboros-rest` | How long an executing live run may go without an engine heartbeat (or, never started, since it opened) before the supervisor resubmits it ([#160](https://github.com/NobuData/ouroboros/issues/160)). Between 10 and 3600 | `30` |
| `OURO_DATA_REGION` | `ouroboros-rest` | Where this deployment keeps its data, as the Settings workspace card names it — `eu-central-1`. A label, not a choice: it renders read-only (`GET /api/v1/settings/workspace`, [#483](https://github.com/NobuData/ouroboros/issues/483), decision S6) and moves no data. Up to 64 characters of letters, digits and `. _ : / ( ) -`, no spaces. Unset, the card reads `self-hosted` | *(unset)* |
| `OURO_SMTP_URL` | `ouroboros-rest` | The SMTP server mail is sent through — `smtp://host:port`, or `smtps://user:password@host:port` ([#440](https://github.com/NobuData/ouroboros/issues/440)). Unset, the deployment sends **no mail**: the weekly Insights digest is off, `GET /api/v1/insights/digest` reports `mail.transport: "none"`, and subscribing is refused. Boot logs mask its password | `smtp://localhost:1025` (mailpit) |
| `OURO_MAIL_FROM` | `ouroboros-rest` | The bare address mail is sent from; it goes out as *Ouroboros*. Required with `OURO_SMTP_URL`, refused at boot without it | `no-reply@ouroboros.localhost` |
| `OURO_INSIGHTS_DIGEST_INTERVAL_SECONDS` | `ouroboros-rest` | Whole seconds between checks for a workspace whose weekly digest slot has come due — how late after its slot a digest may leave, not how often one is sent. Jittered ±25%. 5 to 3600 | `300` |
| `OURO_DASHBOARD_POLL_SECONDS` | `ouroboros-rest` | Whole seconds sent as `X-Ouro-Poll-After` on every dashboard answer — the poll interval the client honours ([§ 5.4](#54-the-polling-contract)); raising it slows every open dashboard within one poll cycle | `15` |
| `OURO_PROVIDER_HEALTH_INTERVAL_SECONDS` | `ouroboros-rest` | Whole seconds between provider health sweeps, and the age at which a *local* provider's last check counts as stale ([#196](https://github.com/NobuData/ouroboros/issues/196), decision **M8**). The delay is jittered ±25% around it, the first cycle included, so a fleet of self-hosted instances restarted together does not arrive at a vendor's endpoint in the same second. There is deliberately no value that turns the sweep off | `60` |
| `OURO_PROVIDER_HEALTH_KEY_CHECK_SECONDS` | `ouroboros-rest` | Whole seconds before a cloud provider's key validation is redone — much slower than the sweep, and separate from it, because it asks somebody else's rate-limited service rather than the operator's own machine. What it detects is a rotated or revoked key, which happens on a human timescale | `900` |
| `OURO_BACKLOG_SYNC_INTERVAL_SECONDS` | `ouroboros-rest` | Whole seconds between backlog sync cycles ([#102](https://github.com/NobuData/ouroboros/issues/102), decision **K2**) — what mockup 03's *"synced 40s ago"* tag counts from. An incremental cycle asks each enabled repository for the issues updated since its stored watermark, so it costs roughly one request per repository from one token's hourly GitHub budget. Jittered ±25% like the sweeps above, and with the same floor argument in the other direction: a minute rather than ten seconds, because this knocks on github.com rather than on the operator's own network. There is deliberately no value that turns polling off | `300` |
| `OURO_ESTIMATION_CONCURRENCY` | `ouroboros-rest` | How many issues the estimation pipeline sizes at once ([#107](https://github.com/NobuData/ouroboros/issues/107), decision **K7**) — the bound on outbound `POST /v0/estimate` calls, and on the pool connections their writes hold. It is what keeps a cold import of a large backlog from opening one engine connection per issue: the work queue admits this many at a time and the rest wait in memory. Raising it far past the database pool's ten connections buys nothing, because the extra work then queues on the pool instead | `4` |
| `OURO_ESTIMATION_CONFIDENCE_FLOOR` | `ouroboros-rest` | Below what confidence, as a percentage, an estimate sends its issue to `needs_human`. The transition is the control plane's policy rather than the estimator's: `ouroboros-engine` reports how sure it is and the L.1 contract has no `needs_human` field at all ([#105](https://github.com/NobuData/ouroboros/issues/105)). The default is the number the bundled heuristic's tables were calibrated against, restated here so an installation can disagree without a release — `0` accepts every estimate, `100` sends every issue to a person. An estimate below the floor is still stored in full, trace and all | `70` |
| `OURO_ESTIMATION_STALE_SECONDS` | `ouroboros-rest` | How long an issue may sit in `estimating` before the recovery sweep re-queues it. Not a timeout on an estimate — the engine gateway's own deadline is that — but how long a row may claim to be estimating with nothing estimating it, which is what a process killed mid-flight leaves behind. There is deliberately no value that turns the sweep off: a stranded row is invisible rather than wrong, and invisible is worse | `600` |
| `OURO_ESTIMATION_SWEEP_INTERVAL_SECONDS` | `ouroboros-rest` | Whole seconds between those recovery sweeps, jittered ±25% like every other loop in the service. Faster than the two above it because it knocks on a different door: one indexed query against this deployment's own database, which on a healthy service returns nothing. A row stranded by a restart comes back within this plus `OURO_ESTIMATION_STALE_SECONDS` | `120` |
| `OURO_RUN_CONTROL_TTL_SECONDS` | `ouroboros-rest` | Whole seconds a pause, resume or abort is worth delivering (AP.4, [#306](https://github.com/NobuData/ouroboros/issues/306), decision **R6**). A control the executor has not acknowledged by then is `expired`, which the console renders as *"no response — the run may be between stages"* rather than as success. 10–3600 | `120` |
| `OURO_RUN_STEER_TTL_SECONDS` | `ouroboros-rest` | The same for a steer, and longer, because a steer lands at the executor's next point of context injection and a nudge that arrives a little late is still the nudge. 10–3600 | `300` |
| `OURO_RUN_CONTROL_SWEEP_SECONDS` | `ouroboros-rest` | Whole seconds between control-expiry sweeps, jittered ±25%. The routes sweep their own run first, so this only decides how soon an expiry reaches the audit trail for a run nobody is watching. 5–3600 | `15` |
| `OURO_LIFECYCLE_PURGE_SWEEP_SECONDS` | `ouroboros-rest` | Whole seconds between workspace-purge sweeps, jittered ±25% (BR.5, [#489](https://github.com/NobuData/ouroboros/issues/489)). A deleted workspace is recoverable for 30 days; the next sweep after that destroys its data-encryption key, deletes its artifact objects and rows, and keeps a tombstone. 60–86400 | `3600` |
| `OURO_WEBHOOK_DISPATCH_SECONDS` | `ouroboros-rest` | Whole seconds between webhook dispatcher ticks, jittered ±25% (BR.3, [#487](https://github.com/NobuData/ouroboros/issues/487)). A tick queues deliveries for new events and sends every attempt that is due. 1–300 | `5` |
| `OURO_WEBHOOK_MAX_ATTEMPTS` | `ouroboros-rest` | Attempts a webhook delivery gets before it is dead-lettered (BR.3, [#487](https://github.com/NobuData/ouroboros/issues/487)); retries back off 30s → 1h. 1–20 | `5` |
| `OURO_WEBHOOK_INTERNAL_ALLOWLIST` | `ouroboros-rest` | Comma-separated hostnames, addresses or CIDR blocks a webhook may reach despite the SSRF policy, which otherwise denies loopback, link-local (metadata), RFC1918, CGNAT and unique-local targets at save and at delivery (BR.3, [#487](https://github.com/NobuData/ouroboros/issues/487)). Never relaxes https | empty |
| `OURO_LOG_LEVEL` | `ouroboros-engine` | Log verbosity: `debug`, `info`, `warning`, `error` | `info` |
| `OURO_TEST_DATABASE_DISPOSABLE` | `ouroboros-rest` tests | Whether `yarn test:integration` may empty the database between tests. The harness normally starts a throwaway PostgreSQL, which is disposable by definition; this is consulted only when `OURO_DATABASE_URL` points the suite at somebody else's, where truncation would take the development seed with it | `false` |
| `OURO_DOCS_CAPTURE_BASE_URL` | `ouroboros-docs` screenshot harness | The seeded `ouroboros-ui` that `yarn screenshots` signs in to (with the development seed's password credential, so never a production stack) and captures the documentation's screenshots from ([#1170](https://github.com/NobuData/ouroboros/issues/1170)). Nothing in the application reads it | `http://localhost:3000` |

The database variables appear twice on purpose: the six discrete parameters configure the
containers and the migration runner, while `OURO_DATABASE_URL` is what an application
connects with. Compose does not derive one from the other, so a change to the parameters
means a matching change to the URL.

A variable that no longer appears in the template is a variable a developer cannot
discover, so `scripts/verify-dev-env.sh` fails when the template falls behind the compose
stack or a module README, and `scripts/verify-architecture.sh` fails when it falls behind
*this table* in either direction.

## 7. Environments

### 7.1 Local development

**Running it.** [`docker-compose.yml`](../docker-compose.yml) at the repo root is the
whole stack, split by profile so the data tier can come up without the rest of it:

```bash
docker compose up                  # database on :5432, migrations applied
docker compose --profile full up   # …and engine, rest and ui behind them
docker compose down -v             # reset — stops everything and drops the volume
```

It needs no `.env` at all: every value is interpolated with a development default, so a
clean checkout works as-is, and every credential arrives by interpolation rather than
being written into the file. The migrator waits on the database's healthcheck rather than
on a sleep, which is what stops the first migration racing the restart PostgreSQL performs
at the end of its own initialisation.

The application services join **this same file** — not a second one
([#55](https://github.com/NobuData/ouroboros/issues/55)) — gated on healthchecks in
dependency order, `ouroboros-rest` additionally on the migration pass having *succeeded*:

```mermaid
flowchart LR
    DB[(db)] -->|healthy| FW["flyway migrate<br/>runs once, exits"]
    FW --> REST
    ENG["engine :8000<br/>internal"] -->|healthy| REST["rest :4000"]
    REST -->|healthy| UI["ui :3000"]
```

Only `ui:3000` and `rest:4000` are published — the engine is reachable at `engine:8000`
from inside the stack and at no address the host has, so § 8's boundary is a property of
the topology rather than a rule to keep. The database is published too, on loopback, for
the tooling on the host that migrates and inspects it.

Two consequences of running the *images* rather than a checkout are worth knowing before
the first sign-in. `ouroboros-rest` is a production build there, so § 4.1.1's development
email/password sign-in does not exist and sign-in is the real GitHub handshake — the README
says what to register. Overriding `NODE_ENV` in compose does not change that usefully: the
same variable moves the listen address back to loopback, and a container bound to loopback
publishes nothing. And `OURO_REST_URL` is one variable naming two views of one service
(§ 6.2): the address `ouroboros-ui` fetches through, and the address it renders into
"Continue with GitHub" for a browser to follow. A deployment gives both the same answer; a
laptop does not, so the UI container shares `ouroboros-rest`'s network namespace and
`localhost:4000` means the same thing on either side of the boundary.

### 7.2 Continuous integration

Every module has its own path-filtered workflow, so a pull request runs only the checks it
can affect: `ci/ui`, `ci/rest`, `ci/engine`, `ci/db`. A module's checks activate by
themselves when its manifest lands — the pull request that adds a `package.json` or a
`pyproject.toml` is the one that turns them on, and no workflow is edited. The detail is
[`CONVENTIONS.md` § 9](CONVENTIONS.md#9-ci); the routing is asserted from the checkout by
`scripts/verify-ci.sh`.

A change to `docs/` or `scripts/` queues no module workflow, which is why the repo-level
checks are dependency-free POSIX shell that anyone can run at any time.

### 7.3 Deployment

Out of MVP scope and deliberately undecided. Images publish to `registry.apiome.dev`
([#57](https://github.com/NobuData/ouroboros/issues/57)) and the single-host runbook —
TLS, real OAuth callback URLs, backups, upgrade procedure — is
[#58](https://github.com/NobuData/ouroboros/issues/58). What is already settled is the
shape it has to fit: five containers, only two of them published, all configuration by
environment, and no schema change outside Flyway.

## 8. Architectural invariants

These are properties of the system rather than preferences. Breaking one is an
architecture decision, not a code review comment — if a change needs one of these to be
false, the decision to make it false comes first, in this document.

1. **The UI never touches the database or the engine.** All browser traffic goes through
   `ouroboros-rest`. *Why:* one boundary means one implementation of authentication,
   tenancy and authorization — and one place to audit them. *Breaking it looks like:* a
   database driver or an engine URL appearing in `ouroboros-ui`.

2. **Flyway owns all DDL.** No application module creates or alters schema. *Why:* two
   things that both believe they own the schema will eventually disagree, and the
   disagreement surfaces in production. It is also why the data layer is Kysely — a query
   builder, not an ORM with migrations of its own (decision **D3**). *Breaking it looks
   like:* a `CREATE TABLE` or an auto-synchronising ORM in `ouroboros-rest`.

3. **The engine is internal.** It is reachable only from `ouroboros-rest`, authenticated
   by a shared secret on `X-Ouro-Internal-Key`. *Why:* the engine executes work; anything
   that can reach it directly bypasses every rule the REST layer enforces. *Breaking it
   looks like:* an engine port published to the host, or a browser call to `/v0/`.

4. **Tenancy is enforced in one place** — the REST layer's tenant-context resolution, with
   database row-level security as later defence in depth
   ([#25](https://github.com/NobuData/ouroboros/issues/25)). *Why:* a tenant check
   re-implemented per controller is a tenant check that will be forgotten in one of them.
   *Breaking it looks like:* a query filtered by a tenant id read straight from a request
   parameter.

## 9. Trust boundaries and secrets

The system has four trust boundaries, and each one has a rule:

| Boundary | Crossed by | Rule |
|---|---|---|
| Browser → REST | Session cookie | The cookie is `httpOnly` and signed; a request without a valid one is anonymous, and `/api/v1` is authenticated by default with explicit opt-outs (health, docs, auth routes) |
| REST → engine | `X-Ouro-Internal-Key` | Constant-time comparison; failure is a 502 to the client and a log line internally — never a 401, and never the engine's address |
| engine → REST | `X-Ouro-Internal-Key` | The same header and the same secret, the other way: `/internal/*` is refused with one constant `401` — a session cookie is never accepted there. A worker is given a **local provider's address** and never a credential; every cloud call is made by the control plane on its behalf ([#224](https://github.com/NobuData/ouroboros/issues/224), decision **P3**) |
| REST → database | Connection string | Parameterised queries only; the tenant predicate comes from the resolved context, never from request input |
| runner → REST | Client certificate (mutual TLS) | The one boundary crossed from **outside the deployment**, and the only one not authenticated by a shared secret: the agent presents a certificate the farm CA issued at enrollment ([#250](https://github.com/NobuData/ouroboros/issues/250)), and the enrollment token that obtained it is single-use and never appears in a protocol frame — so no session log can leak a credential. The connection is **outbound from the customer**, so nothing here can reach a runner, and a refused agent is told why in terms it can act on ([`RUNNER_PROTOCOL.md`](RUNNER_PROTOCOL.md) § 3) |

Secrets follow one rule each way: **in through the environment, out through nothing.**
They are validated at boot, redacted from any configuration logging, never written into a
committed file, and never sent to the browser. The values in `.env.example` are
placeholders that make a clean checkout run, chosen so that they are obviously not
credentials — `dev-session-secret-change-me` is a value nobody deploys by accident.

Two more properties belong here as they land: the security baseline pass
([#38](https://github.com/NobuData/ouroboros/issues/38) — headers, CORS allow-list, rate
limiting, session revocation) records its threat notes in this document, and row-level
security ([#25](https://github.com/NobuData/ouroboros/issues/25)) adds a further row to the
table above when the database stops trusting the application to filter by tenant.

## 10. Keeping this document true

A document that describes a system it no longer matches is worse than no document, so the
parts of this one that a script can check are checked:

```bash
scripts/verify-architecture.sh    # this document's contract
scripts/run-tests.sh              # the tests for that check, and the repo's other tooling
```

[`verify-architecture.sh`](../scripts/verify-architecture.sh) asserts that the required
sections exist, that the diagrams are fenced as `mermaid` so GitHub renders them, that the
port map names every service and port, that the invariants are all stated, that every
relative link resolves to a file in the checkout, and — the acceptance criterion of
[#12](https://github.com/NobuData/ouroboros/issues/12) — that the registry in
[§6.2](#62-the-registry) and [`.env.example`](../.env.example) name exactly the same set
of `OURO_*` variables, so neither can drift behind the other.

What no script can check is whether the prose is still true. That is a review obligation:
**a pull request that changes the shape of the system updates this document in the same
pull request.** Specifically, an issue that scaffolds a module flips its row in the status
table and its section from *specified* to *running*; an issue that adds or removes an
`OURO_*` variable updates the registry; and an issue that changes what may talk to what
amends [§8](#8-architectural-invariants), because that is the section that says it may
not.

| Document | What it covers |
|---|---|
| [`CONVENTIONS.md`](CONVENTIONS.md) | Toolchains, env-var rules, containers, code style, git workflow, CI |
| [`ROADMAP_OUROBOROS_APPLICATION_SCAFFOLDING.md`](ROADMAP_OUROBOROS_APPLICATION_SCAFFOLDING.md) | The plan this repository is executing, issue by issue |
| [`DESIGN_SYSTEM_APP_SHELL.md`](DESIGN_SYSTEM_APP_SHELL.md) | The application shell every screen is built into |
| [`mockups/README.md`](mockups/README.md) | The 22 designed screens and the design system they share |
| [`../README.md`](../README.md) | The repository entry point — module map and getting started |
