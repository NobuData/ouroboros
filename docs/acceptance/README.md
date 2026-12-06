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
