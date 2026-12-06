# Reference deployment — evidence log

This is the log of one real Ouroboros installation, run by the project's owner at
`ouroboros.build` and pointed at `NobuData/ouroboros` as its workspace. **It is not a customer
deployment, not a Kubernetes deployment, and not a high-availability deployment**: it is a single
self-hosted machine running the published images with Docker Compose. Every "run" counted
here is of whatever kind the installed release can execute — a live run, or one from the run
simulator — and each entry says which.

The ticket is [#1612](https://github.com/NobuData/ouroboros/issues/1612) (EQ.3). The runbook it
follows is [`docs/DEPLOYMENT.md`](../DEPLOYMENT.md) (#58). The operator summary is the
documentation site's *Reference deployment* page
(`ouroboros-docs/docs/administration/reference-deployment.mdx`).

## How this log is kept

- **Append-only.** New entries go at the end. An earlier entry is never edited or removed; a
  correction is a new entry that names the entry it corrects.
- **Dated.** Each entry is headed `## YYYY-MM-DD — <kind>: <title>`. Dates are UTC.
- **Nothing is estimated.** A figure that was not measured is written `not yet recorded`.
- **No secrets.** Preflight output is pasted as printed (it redacts secrets itself); nothing else
  from `.env` is copied here.

| Kind | Written when | Must record |
| --- | --- | --- |
| `install` | An install step is done | Each step that differed from the runbook, or "none" |
| `preflight` | Every preflight run | The command, the exit status, and the full `--json` output |
| `incident` | Anything failed or was unavailable | Start, end, cause, fix, and a linked issue or the reason there is none |
| `upgrade` | Every release upgrade (at least two, #1614) | From and to release, duration, downtime |
| `restore` | The restore drill (#1613) | Backup used, duration, how the result was checked |
| `resources` | Once a week at steady state | CPU, memory, database size, artifact size |
| `size` | With each `resources` entry | Members, repositories, runs (and their kind), audit rows |
| `correction` | An earlier entry was wrong | The entry corrected and the right fact |

The 30 consecutive days are counted from the `install` entry that records the first passing
preflight and the first GitHub sign-in. Any downtime inside the window is an `incident` entry.

---

## 2026-12-06 — install: preparation started

The installation is in preparation. The 30-day window has **not** started: no preflight has been
recorded yet.

**Host** (self-hosted by the owner):

| | |
| --- | --- |
| CPU | Intel, 8 cores / 8 threads |
| Memory | 16 GB |
| Disk | 512 GB |
| Operating system | Linux (distribution and kernel not yet recorded) |
| Docker | 29.10.1 |

**Topology as built:**

| | |
| --- | --- |
| Domain | `ouroboros.build`; every hostname of the deployment is under it |
| Reverse proxy | nginx |
| TLS certificates | Issued with certbot |
| Sign-in | GitHub OAuth |
| SMTP | SendGrid |
| Database | PostgreSQL in the stack |
| Backups | `pg_dump`, copied to an external system |
| Runner | One, on the same machine as the stack |
| Custody | Environment key (KMS custody is off for this release) |
| SSO | Off for this release |

**Deviations from the runbook (`docs/DEPLOYMENT.md`):** none reported.

**Open at this entry:**

- **Release installed — not yet recorded.** The owner reported "0.10.1". No stack release
  (`vX.Y.Z`) has been tagged at this date; `0.10.1` is the latest `ouroboros-runner` release
  (`ouroboros-runner-v0.10.1`). The image tags the stack runs are to be read from the host and
  recorded in a later entry.
- **Preflight — not yet run.** Its JSON output goes in the next `preflight` entry.
- **Runner on a separate machine — not met.** The ticket asks for at least one enrolled runner
  on a machine other than the stack's. The only runner is on the stack's own host.

## 2026-12-06 — size: at preparation

| | |
| --- | --- |
| Members | 1 |
| Repositories | 3 |
| Runs | 0 |
| Audit rows | 0 |

## 2026-12-06 — incident: none

No incidents to this date.

## 2026-12-06 — preflight: first attempt, did not run

**Command** (on the host, outside the stack network, no `--app-url`):

```text
docker run --rm --env-file ./ouroboros-rest-prod.env registry.apiome.dev/ouroboros-rest:latest preflight --json
```

**Result:** the preflight did not run; no JSON was produced. Exit status not captured.

```text
Error: Cannot find module '/app/preflight'
  code: 'MODULE_NOT_FOUND'
Node.js v24.23.0
```

**Cause:** the image has no `preflight` command. The command was added to the `ouroboros-rest`
image by #1611, merged on 2026-12-06; the image on the host was built before that. With no
`preflight` on `PATH`, the base image's entrypoint passed the word to `node` as a script name.

**Fix:** pull an `ouroboros-rest` image built from `main` at or after #1611, then run again.
Not yet done.

**Issue:** none — the image is older than the feature; nothing is defective.

## 2026-12-06 — correction: deviations from the runbook

Corrects "Deviations from the runbook: none reported" in *2026-12-06 — install: preparation
started*. The preflight attempt above shows two:

- **Registry.** The runbook pulls the published images from `ghcr.io/nobudata`. The host ran
  `ouroboros-rest` from `registry.apiome.dev`.
- **Tag.** The image tag is `latest`, not a stack release. No stack release has been tagged, so
  the ticket's "published release" cannot be met until one is; with `latest` the preflight skips
  its `schema-version` check.

This also settles the open item "Release installed": the stack runs `latest`.

## 2026-12-06 — preflight: second attempt, did not run

**Command:** the same as the first attempt, after pulling `registry.apiome.dev/ouroboros-rest:latest`
again.

**Result:** the same `Cannot find module '/app/preflight'`; no JSON was produced.

**Cause, confirmed on the host:** the registry's `latest` is an old build.

```text
$ docker image inspect registry.apiome.dev/ouroboros-rest:latest --format '{{.Created}}  {{index .RepoDigests 0}}'
2026-12-03T19:51:44.386316076Z  registry.apiome.dev/ouroboros-rest@sha256:77c846817ac74b5422dcb7f2122f08520f48a32450ca6d053a771cc454853b76
$ docker run --rm --entrypoint sh registry.apiome.dev/ouroboros-rest:latest -c 'ls -l /usr/local/bin/preflight /app/ouroboros-rest/dist/preflight/preflight.js'
ls: /usr/local/bin/preflight: No such file or directory
ls: /app/ouroboros-rest/dist/preflight/preflight.js: No such file or directory
```

The image was built on 2026-12-03, three days before #1611 added the preflight. Neither the
command nor its compiled code is in it. `registry.apiome.dev` did not receive the image that
`main` published to `ghcr.io/nobudata` on 2026-12-06.

**Fix:** run the stack from an image built at or after commit `c116503`. Not yet done.

**Issue:** none — nothing in the product is defective; the host's registry is behind.

## 2026-12-06 — incident: the host's registry stopped receiving images

**Start:** 2026-12-03 20:23 UTC. **End:** open.

**Cause:** #57 (merged 2026-12-03 20:23 UTC) moved every publish workflow from
`registry.apiome.dev` to `ghcr.io/nobudata`. Nothing pushes to `registry.apiome.dev` any more, so
its `latest` is the last build before the move (2026-12-03 19:51 UTC). The host pulls from
`registry.apiome.dev`, so it has received no change merged since, including the preflight.

**Effect:** no downtime. The stack runs, on images three days behind `main`; the preflight
cannot be run.

**Fix:** not yet decided — pull from `ghcr.io/nobudata`, or get current images into
`registry.apiome.dev`.

**Issue:** not yet filed.

## 2026-12-06 — preflight: first run that completed — passed

**Command:** not captured. Run inside the stack network without `--app-url` (the database check
passed and the network checks were skipped). The image it was run from, and the exit status, were
not captured; `ok: true` corresponds to exit `0`.

**Result:** 7 passed, 0 failed, 5 skipped.

```json
{
  "reportVersion": 1,
  "generatedAt": "2026-12-06T19:40:02.938Z",
  "release": "unreleased",
  "ok": true,
  "counts": {
    "pass": 7,
    "fail": 0,
    "skip": 5
  },
  "checks": [
    {
      "id": "node-env",
      "status": "pass",
      "message": "NODE_ENV is production",
      "docs": "cli/preflight#node-env"
    },
    {
      "id": "auth-origin",
      "status": "pass",
      "message": "BETTER_AUTH_URL is the UI origin (https://app.ouroboros.build)",
      "docs": "cli/preflight#auth-origin"
    },
    {
      "id": "published-secrets",
      "status": "pass",
      "message": "no secret is a development example value",
      "docs": "cli/preflight#published-secrets"
    },
    {
      "id": "custody",
      "status": "skip",
      "message": "custody wrapper configuration is not checked until EN.4 (#1596) adds custody operations",
      "docs": "cli/preflight#custody"
    },
    {
      "id": "artifact-replicas",
      "status": "pass",
      "message": "artifact store s3 suits 1 replica",
      "docs": "cli/preflight#artifact-replicas"
    },
    {
      "id": "smtp",
      "status": "skip",
      "message": "SMTP is not configured (OURO_SMTP_URL is unset)",
      "docs": "cli/preflight#smtp"
    },
    {
      "id": "artifact-store",
      "status": "pass",
      "message": "artifact store s3 (ouroboros-artifacts) reachable and writable",
      "docs": "cli/preflight#artifact-store"
    },
    {
      "id": "database",
      "status": "pass",
      "message": "database reachable",
      "docs": "cli/preflight#database"
    },
    {
      "id": "schema-version",
      "status": "skip",
      "message": "schema V159; no release to compare with (OURO_VERSION is unset or latest)",
      "docs": "cli/preflight#schema-version"
    },
    {
      "id": "development-seed",
      "status": "pass",
      "message": "no development seed",
      "docs": "cli/preflight#development-seed"
    },
    {
      "id": "internal-paths",
      "status": "skip",
      "message": "/internal/* not checked: pass --app-url (and --farm-url) from outside the network to check",
      "docs": "cli/preflight#internal-paths"
    },
    {
      "id": "closed-ports",
      "status": "skip",
      "message": "engine and database ports not checked: pass --app-url (and --farm-url) from outside the network to check",
      "docs": "cli/preflight#closed-ports"
    }
  ]
}
```

**What the skips mean:**

- `smtp` — `OURO_SMTP_URL` is unset in the REST service's environment. The install entry lists
  SendGrid as the SMTP provider; it is not configured in the stack yet, so invitations and Needs
  You email are not being sent.
- `schema-version` — the stack runs no stack release (`release` is `unreleased`), so the schema
  (V159) was compared with nothing.
- `internal-paths`, `closed-ports` — the network checks need a run from outside the network with
  `--app-url https://app.ouroboros.build` (and `--farm-url`). Not yet done.
- `custody` — not checked by this release of the preflight.

**Also learned:** the artifact store is S3-compatible (bucket `ouroboros-artifacts`), with one
REST replica; the schema is V159; the application's origin is `https://app.ouroboros.build`.

**30-day window:** not started by this entry. It starts when a GitHub sign-in is recorded
alongside a passing preflight; the sign-in has not been recorded.

## 2026-12-06 — preflight: with the network checks — failed

**Command:** not captured in full; run with `--app-url https://app.ouroboros.build
--farm-url https://farm.ouroboros.build --json`. **Exit status:** `1`.

**Result:** 10 passed, 2 failed, 4 skipped (`generatedAt` 2026-12-06T19:41:26.956Z, `release`
`unreleased`). The nine checks of the previous entry gave the same results. The network checks:

| Check | Status | Message |
| --- | --- | --- |
| `internal-paths` | pass | `/internal/* unreachable from outside on app.ouroboros.build` |
| `internal-paths` | **fail** | `farm host farm.ouroboros.build unreachable: fetch failed: Hostname/IP does not match certificate's altnames: Host: farm.ouroboros.build. is not in the cert's altnames: DNS:www.api-db.dev` |
| `closed-ports` | pass | `engine port 8000 closed on app.ouroboros.build, farm.ouroboros.build` |
| `closed-ports` | pass | `database port 5432 closed on app.ouroboros.build, farm.ouroboros.build` |
| `farm-certificate` | **fail** | `farm gateway farm.ouroboros.build TLS failed: Hostname/IP does not match certificate's altnames: Host: farm.ouroboros.build. is not in the cert's altnames: DNS:www.api-db.dev` |
| `farm-client-certificate` | skip | `client certificate not checked: TLS failed` |

**Cause:** both failures are one fault. A TLS connection to `farm.ouroboros.build` is answered
with the certificate of another site on the same proxy (`www.api-db.dev`). The proxy has no HTTPS
server for `farm.ouroboros.build` with a certificate of its own, so it answers with its default
one. The farm gateway is therefore not serving, and a runner cannot enrol through it.

**Fix:** issue a certificate for `farm.ouroboros.build`, add the farm gateway's server block to
nginx (`administration/deploy/farm-gateway.mdx`), reload, and run the preflight again. Not yet
done.

**Issue:** none — the deployment's proxy is not finished; nothing in the product is defective.

**Confirmed for the application host:** `/internal/*` is unreachable from outside, and the engine
and database ports are closed on both hostnames.

## 2026-12-06 — preflight: with the network checks — passed

**Command:** not captured in full; run with `--app-url https://app.ouroboros.build
--farm-url https://farm.ouroboros.build --json`. **Exit status:** `0`.

**Result:** 13 passed, 0 failed, 3 skipped. The farm gateway's certificate fault of the previous
entry is fixed: `farm.ouroboros.build` has a certificate of its own and the gateway's server
block is in place.

```json
{
  "reportVersion": 1,
  "generatedAt": "2026-12-06T19:53:35.961Z",
  "release": "unreleased",
  "ok": true,
  "counts": {
    "pass": 13,
    "fail": 0,
    "skip": 3
  },
  "checks": [
    {
      "id": "node-env",
      "status": "pass",
      "message": "NODE_ENV is production",
      "docs": "cli/preflight#node-env"
    },
    {
      "id": "auth-origin",
      "status": "pass",
      "message": "BETTER_AUTH_URL is the UI origin (https://app.ouroboros.build)",
      "docs": "cli/preflight#auth-origin"
    },
    {
      "id": "published-secrets",
      "status": "pass",
      "message": "no secret is a development example value",
      "docs": "cli/preflight#published-secrets"
    },
    {
      "id": "custody",
      "status": "skip",
      "message": "custody wrapper configuration is not checked until EN.4 (#1596) adds custody operations",
      "docs": "cli/preflight#custody"
    },
    {
      "id": "artifact-replicas",
      "status": "pass",
      "message": "artifact store s3 suits 1 replica",
      "docs": "cli/preflight#artifact-replicas"
    },
    {
      "id": "smtp",
      "status": "skip",
      "message": "SMTP is not configured (OURO_SMTP_URL is unset)",
      "docs": "cli/preflight#smtp"
    },
    {
      "id": "artifact-store",
      "status": "pass",
      "message": "artifact store s3 (ouroboros-artifacts) reachable and writable",
      "docs": "cli/preflight#artifact-store"
    },
    {
      "id": "database",
      "status": "pass",
      "message": "database reachable",
      "docs": "cli/preflight#database"
    },
    {
      "id": "schema-version",
      "status": "skip",
      "message": "schema V159; no release to compare with (OURO_VERSION is unset or latest)",
      "docs": "cli/preflight#schema-version"
    },
    {
      "id": "development-seed",
      "status": "pass",
      "message": "no development seed",
      "docs": "cli/preflight#development-seed"
    },
    {
      "id": "internal-paths",
      "status": "pass",
      "message": "/internal/* unreachable from outside on app.ouroboros.build",
      "docs": "cli/preflight#internal-paths"
    },
    {
      "id": "internal-paths",
      "status": "pass",
      "message": "/internal/* unreachable from outside on farm.ouroboros.build",
      "docs": "cli/preflight#internal-paths"
    },
    {
      "id": "closed-ports",
      "status": "pass",
      "message": "engine port 8000 closed on app.ouroboros.build, farm.ouroboros.build",
      "docs": "cli/preflight#closed-ports"
    },
    {
      "id": "closed-ports",
      "status": "pass",
      "message": "database port 5432 closed on app.ouroboros.build, farm.ouroboros.build",
      "docs": "cli/preflight#closed-ports"
    },
    {
      "id": "farm-certificate",
      "status": "pass",
      "message": "farm gateway farm.ouroboros.build presents a trusted certificate (valid until Mar  6 18:48:34 2027 GMT)",
      "docs": "cli/preflight#farm-certificate"
    },
    {
      "id": "farm-client-certificate",
      "status": "pass",
      "message": "farm gateway refuses an agent with no client certificate",
      "docs": "cli/preflight#farm-client-certificate"
    }
  ]
}
```

**Still skipped:** `smtp` (`OURO_SMTP_URL` is unset — email is not configured), `schema-version`
(no stack release to compare schema V159 with), `custody` (not checked by this preflight).

**Note:** the farm gateway's certificate is valid until 2027-03-06, past the end of a 30-day
window started this month.

**30-day window:** the preflight condition is met. The window starts when the first GitHub
sign-in is recorded; that is not yet recorded.

## 2026-12-06 — correction: the registry incident is closed

Closes *2026-12-06 — incident: the host's registry stopped receiving images* and corrects the
"Registry" deviation in *2026-12-06 — correction: deviations from the runbook*.

**End:** 2026-12-06 19:16 UTC, when
[#2135](https://github.com/NobuData/ouroboros/pull/2135) merged. It reverted #57: every publish
workflow pushes to `registry.apiome.dev` again. The first preflight that ran on the host followed
at 19:40 UTC.

**Duration:** 2 days 22 hours 53 minutes without a new image on the host's registry
(2026-12-03 20:23 UTC to 2026-12-06 19:16 UTC). **Downtime:** none.

**Issue:** #2135 is the fix; no separate issue was filed.

**Deviation:** with #2135 the runbook names `registry.apiome.dev` again, so pulling from it is no
longer a deviation. The "Tag" deviation stands: the stack runs `latest`, not a stack release.

## 2026-12-06 — install: first sign-in — the 30-day window starts

The owner confirmed that a GitHub sign-in at `https://app.ouroboros.build` works. With the
passing preflight of *2026-12-06 — preflight: with the network checks — passed*, both conditions
are met.

**Day 0 is 2026-12-06.** Thirty consecutive days are complete on 2027-01-05 at the earliest; any
downtime inside the window is an `incident` entry.

**Not in place at day 0:**

- **Runner on a separate machine.** Still one runner, on the stack's host. It is the roadmap's
  owner step *Deploy the first workers for testing* (`docs/ROADMAP_OOE_RELEASE_1.md`: two
  machines other than the host, before #1850), not yet done.
- **Email.** `OURO_SMTP_URL` is unset; the owner sets it up later.
- **A stack release.** The stack runs `latest`.
