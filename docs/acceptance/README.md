# Acceptance reports

Dated evidence that a release's acceptance path was run by a person, outside CI.

## Live slice against a real provider (DI.6, [#1321](https://github.com/NobuData/ouroboros/issues/1321))

`scripts/live-slice-acceptance.sh` runs the path the e2e leg `tests/e2e/specs/live-loop.spec.ts`
proves against a recorded fixture — one mirrored issue to a draft pull request — with a real
model, and writes `live-slice-<date>.md` here from
[`live-slice-report.template.md`](live-slice-report.template.md): the outcome, the duration, the
model turns, the tokens, the cost and the pull request's URL.

It spends money on your API key and pushes a branch and a draft pull request to the repository,
so it is never run in CI. Run it against the sample repository
[`NobuData/ouroboros-sample`](https://github.com/NobuData/ouroboros-sample) (DL.1, #1320), and
reset that repository afterwards with its `scripts/reset.sh`.

**Before you run it**

1. The deployment allows live execution: `OURO_LIVE_EXECUTION_ENABLED=true`.
2. A workspace mirrors the sample repository, with a GitHub token that can push to it, a published
   workflow on it, dry-run policy on, and a runner online in the workflow's pool.
3. That workspace is the active one in your browser. Copy the `better-auth.session_token` cookie
   from the UI's origin.

**Run it**

```sh
read -r OURO_ACCEPT_SESSION          # paste the cookie value; it stays out of your shell history
read -r OURO_ACCEPT_PROVIDER_KEY     # optional: your API key, stored through Rotate
export OURO_ACCEPT_SESSION OURO_ACCEPT_PROVIDER_KEY
export OURO_ACCEPT_URL=http://localhost:4000
export OURO_ACCEPT_ISSUE_ID=<the issue's id from the backlog> OURO_ACCEPT_ISSUE_NUMBER=1
export OURO_ACCEPT_CONNECTION=<the provider connection id>   # only with the key
scripts/live-slice-acceptance.sh
```

It exits `0` when the run opened its draft pull request, `1` when it stopped or ran out of time
(`--timeout`, 1800 s by default) — the report is written either way — and `2` when an input is
missing, a request is refused, or the deployment does not allow live runs. The session and the
key are never printed, logged or written to the report.

Read the report, add who ran it and against which deployment and commit under **Notes**, and commit
it.

## RC1 gate on a real deployment (FI.1, [#1850](https://github.com/NobuData/ouroboros/issues/1850))

`scripts/live-slice-acceptance.sh --rc1` is the same run against a deployment started from a
published stack release, built by two runners on other machines. It writes `rc1-<date>.md` here
from [`rc1-report.template.md`](rc1-report.template.md), and an export directory for the evidence
bundle in [`docs/reference-run/`](../reference-run/README.md). On top of the live slice, it:

1. refuses a deployment that does not report the release the manifest (`release.json`) names;
2. refuses a fleet without two runners online in one pool, one of them the container runner;
3. when a build is running, names its runner and waits while you stop that runner — press
   **Enter** once it is stopped — then waits for the Build Farm to show it offline;
4. reads the transcript for a failed build, the gate returning the run, and a later build that
   passed on a runner other than the one you stopped.

It exits `0` only when the draft pull request opened **and** every step was shown; the report's
**Not shown** list says what was missing. The run's first build must fail: queue an issue of the
sample repository whose first attempt is expected to fail its check. If the model gets it right
the first time, the gate is not shown. Reset the sample repository, then run it again.

The whole procedure is on the documentation site, *Administration › Deploying › Your first live
run* (`ouroboros-docs/docs/administration/deploy/first-live-run.mdx`). In short:

```sh
gh release download v0.1.0 --repo NobuData/ouroboros -p release.json   # the deployed release
read -r OURO_ACCEPT_SESSION
read -r OURO_ACCEPT_PROVIDER_KEY
export OURO_ACCEPT_SESSION OURO_ACCEPT_PROVIDER_KEY
export OURO_ACCEPT_URL=https://app.example.com OURO_ACCEPT_ORIGIN=https://app.example.com
export OURO_ACCEPT_ISSUE_ID=<the issue's id> OURO_ACCEPT_ISSUE_NUMBER=<its number>
export OURO_ACCEPT_CONNECTION=<the provider connection id>
export OURO_ACCEPT_CONTAINER_RUNNER=<the runner that runs as the container image>
scripts/live-slice-acceptance.sh --rc1 --release-manifest release.json
```

**The bundle.** The export holds everything the API gives. Per-call model usage is only in the
database, so write `usage.csv` on the host, with the run id from the report:

```sh
docker compose exec -T db psql -v ON_ERROR_STOP=1 -qA -U "$OURO_DB_USER" -d ouroboros -c \
  "copy (select occurred_at, stage, attempt, alias, model, tokens_in, tokens_out, cost_cents
         from ouroboros.token_usage where run_id = '<run id>' order by occurred_at)
   to stdout with (format csv, header)" > usage.csv
```

Copy it into the export directory. Then publish the bundle with `scripts/reference-bundle.sh
--export <the export directory> …`, as
[`docs/DEMONSTRATION_LIVE_LOOP.md` § Publish the evidence](../DEMONSTRATION_LIVE_LOOP.md#publish-the-evidence)
describes. Commit the report and the bundle together.

## Skill workflows on the hosted deployment (FQ.6, [#2119](https://github.com/NobuData/ouroboros/issues/2119))

`scripts/skill-chain-acceptance.sh` runs the skill workflow pack once, in order, against this
repository: it queues one issue with `implement`, follows `code-review` and `fix-code` as each
run's terminal queues the next, waits for a person to merge the pull request, and writes
`skill-workflows-<date>.md` here from
[`skill-workflows-report.template.md`](skill-workflows-report.template.md). The report holds the
stack that ran, the self-build pool, every run with its link, cost and duration, the pull request,
and every point where a person had to act.

**The self-build pool.** The workspace's default pool must be able to build and unit-test every
module of this repository. `scripts/self-build.Dockerfile` is a job image with all of it (Node and
Yarn, Python and uv, Go, PostgreSQL 17 and Flyway), and `scripts/self-build.sh` is the command:
`scripts/self-build.sh build` on the workflows' build nodes, `scripts/self-build.sh test` on their
test nodes. It runs the per-module commands the `implement` skill lists and sources that skill's
`budget.sh`, so every test run is held to half the machine's CPU threads and half its RAM.

**Before you run it**

1. The deployment allows live execution, and the workspace has `implement`, `code-review` and
   `fix-code` instantiated and published, and a GitHub token that can push a branch and open a
   pull request on `NobuData/ouroboros`.
2. The self-build pool is the workspace's default, with a runner online, and a build of `main`
   submitted by hand passes on it.
3. Choose an issue the review is likely to have something to say about: a review that finds
   nothing to fix starts no `fix-code` run, and the acceptance needs all three.

**Run it**

```sh
read -r OURO_ACCEPT_SESSION          # paste the cookie value; it stays out of your shell history
export OURO_ACCEPT_SESSION
export OURO_ACCEPT_URL=https://app.ouroboros.build OURO_ACCEPT_ORIGIN=https://app.ouroboros.build
export OURO_ACCEPT_ISSUE_ID=<the issue's id from the Issues page> OURO_ACCEPT_ISSUE_NUMBER=<its number>
scripts/skill-chain-acceptance.sh             # add --release-manifest release.json on a stack release
```

When the chain has settled it names the pull request and waits (`--merge-timeout`, 3600 s by
default) while you review and merge it. Then it lists the actions of a person it found. Queueing,
confirming and merging are classed as *required by policy*. For any other — a run control, a
message written to a run, an answered decision — it asks whether policy required it or it was
*friction*, and for the number of the issue filed for friction. Last, it asks for actions it could
not see, such as marking the draft ready for review.

It exits `0` only when all three workflows ran, the chain queued the second and third, the builds
passed on the self-build pool, the pull request was merged, and every friction action names its
issue. Otherwise it exits `1` and the report's **Not shown** list says what was missing; `2` means
nothing was queued. The procedure is on the documentation site, *Administration › Deploying ›
Overview › Developing Ouroboros with Ouroboros*.

Read the report, add who ran it and the deployed commit under **Notes**, and commit it.
