#!/usr/bin/env sh
#
# live-slice-acceptance.sh — the live slice against a real provider, recorded as a dated report.
#
# The e2e leg (tests/e2e/specs/live-loop.spec.ts, DI.6 #1321) proves the path from an issue to a
# draft pull request against a recorded provider fixture. This is the same path with a real model:
# a person runs it with their own API key, against a deployment they run, on the sample repository
# (DL.1 #1320, NobuData/ouroboros-sample). It queues one issue, confirms it for a live run, waits
# for the run to open its draft pull request (or to stop), and writes what happened into
# docs/acceptance/live-slice-<date>.md: the duration, the model turns, the tokens, the cost and
# the pull request's URL. It is not run in CI — it spends money and pushes to a public repository.
#
# It talks to the REST service the way the UI does, with the person's own session. It never
# prints, logs or stores the session or the API key: both are read from the environment, handed
# to curl through a file only this user can read, and that file is removed on exit.
#
# Before running it:
#   1. The deployment allows live execution (OURO_LIVE_EXECUTION_ENABLED=true).
#   2. The workspace mirrors the sample repository, has a GitHub token that can push to it, a
#      published workflow on it, dry-run policy on, and a runner online in the workflow's pool.
#   3. That workspace is the active one in the browser the session cookie is copied from
#      (the `better-auth.session_token` cookie of the UI's origin).
#
# Environment:
#   OURO_ACCEPT_SESSION        required  the session cookie's value
#   OURO_ACCEPT_ISSUE_ID       required  the mirrored issue's id (the backlog's row)
#   OURO_ACCEPT_ISSUE_NUMBER   required  its number in the repository
#   OURO_ACCEPT_URL            optional  the REST service, default http://localhost:4000
#   OURO_ACCEPT_ORIGIN         optional  the UI's origin, sent on writes, default http://localhost:3000
#   OURO_ACCEPT_CONNECTION     optional  a provider connection id; with the key below, the key is
#   OURO_ACCEPT_PROVIDER_KEY   optional  stored on it through *rotate* before anything is queued
#
# The RC1 gate (--rc1, FI.1 #1850) is the same run on a real deployment, with more to prove: the
# stack runs the release named by a release manifest (release.json), two runners are online in
# one pool and one of them is the container image, the build fails once and the gate returns the
# run, and a runner is stopped mid-job — the script asks the operator to stop it, at the moment a
# build is running, and reads its answer from the terminal. It writes docs/acceptance/rc1-<date>.md
# and an export directory that scripts/reference-bundle.sh publishes. It also needs:
#   OURO_ACCEPT_CONTAINER_RUNNER  required  the name of the runner that runs as the container image
#   OURO_ACCEPT_REPO              optional  the repository, default NobuData/ouroboros-sample
#   OURO_ACCEPT_TTY               optional  where the operator's answer is read, default /dev/tty
#
# Usage:
#   scripts/live-slice-acceptance.sh                 # run, write docs/acceptance/live-slice-<date>.md
#   scripts/live-slice-acceptance.sh --out DIR       # write the report elsewhere
#   scripts/live-slice-acceptance.sh --timeout SECS  # give the run longer than 1800 s
#   scripts/live-slice-acceptance.sh --poll SECS     # read the run every SECS (default 10)
#   scripts/live-slice-acceptance.sh --rc1 --release-manifest release.json
#                                                    # the RC1 gate; writes rc1-<date>.md
#   ... --rc1 --export DIR                           # the export's directory (default
#                                                    # reference-run-<stamp> at the repository root)
#   ... --rc1 --kill-timeout SECS                    # wait for the stopped runner to show offline
#                                                    # (default 300)
#
# Exit status:
#   0  the run opened its draft pull request (and, with --rc1, showed every step of the gate);
#      the report is written
#   1  the run stopped, did not open one in time, or (with --rc1) left a step of the gate
#      unshown; the report is written and says so
#   2  a missing input, a refused request, or a deployment that does not allow live runs (or,
#      with --rc1, that does not run the manifest's release or lacks the two runners)

set -eu

unset CDPATH
SCRIPT_DIR=$(cd -- "$(dirname -- "$0")" && pwd)
ROOT=$(dirname -- "$SCRIPT_DIR")

OUT="$ROOT/docs/acceptance"
TEMPLATE="$ROOT/docs/acceptance/live-slice-report.template.md"
TIMEOUT=1800
POLL=10
RC1=0
RELEASE_MANIFEST=''
EXPORT=''
RC1_KILL_TIMEOUT=300

LL_NAME=live-slice-acceptance
# shellcheck source=lib/live-loop.sh
. "$SCRIPT_DIR/lib/live-loop.sh"
# shellcheck source=lib/rc1-gate.sh
. "$SCRIPT_DIR/lib/rc1-gate.sh"

while [ $# -gt 0 ]; do
  case $1 in
    --rc1)
      RC1=1
      shift
      ;;
    --release-manifest)
      [ $# -ge 2 ] || die '--release-manifest needs a file'
      RELEASE_MANIFEST=$2
      shift 2
      ;;
    --export)
      [ $# -ge 2 ] || die '--export needs a directory'
      EXPORT=$2
      shift 2
      ;;
    --kill-timeout)
      [ $# -ge 2 ] || die '--kill-timeout needs a number of seconds'
      RC1_KILL_TIMEOUT=$2
      shift 2
      ;;
    --out)
      [ $# -ge 2 ] || die '--out needs a directory'
      OUT=$2
      shift 2
      ;;
    --timeout)
      [ $# -ge 2 ] || die '--timeout needs a number of seconds'
      TIMEOUT=$2
      shift 2
      ;;
    --poll)
      [ $# -ge 2 ] || die '--poll needs a number of seconds'
      POLL=$2
      shift 2
      ;;
    -h|--help)
      sed -n '2,/^$/s/^# \{0,1\}//p' "$0"
      exit 0
      ;;
    *)
      die "unknown argument: $1 (see --help)"
      ;;
  esac
done

case $TIMEOUT in ''|*[!0-9]*) die '--timeout must be a whole number of seconds' ;; esac
case $POLL in ''|*[!0-9]*|0) die '--poll must be a positive whole number of seconds' ;; esac
case $RC1_KILL_TIMEOUT in ''|*[!0-9]*) die '--kill-timeout must be a whole number of seconds' ;; esac
if [ "$RC1" = 1 ]; then
  [ -n "$RELEASE_MANIFEST" ] || die '--rc1 needs --release-manifest (the release.json of the deployed release)'
  [ -n "${OURO_ACCEPT_CONTAINER_RUNNER:-}" ] ||
    die 'set OURO_ACCEPT_CONTAINER_RUNNER to the name of the runner that runs as the container image'
  REPO=${OURO_ACCEPT_REPO:-NobuData/ouroboros-sample}
  RC1_TTY=${OURO_ACCEPT_TTY:-/dev/tty}
  TEMPLATE="$ROOT/docs/acceptance/rc1-report.template.md"
  [ -n "$EXPORT" ] || EXPORT="$ROOT/reference-run-$(date -u +%Y%m%dT%H%M%SZ)"
  [ ! -e "$EXPORT" ] || die "the export directory $EXPORT already exists"
elif [ -n "$RELEASE_MANIFEST$EXPORT" ]; then
  die '--release-manifest and --export go with --rc1'
fi

: "${OURO_ACCEPT_SESSION:?set OURO_ACCEPT_SESSION to the session cookie value}"
: "${OURO_ACCEPT_ISSUE_ID:?set OURO_ACCEPT_ISSUE_ID to the mirrored issue id}"
: "${OURO_ACCEPT_ISSUE_NUMBER:?set OURO_ACCEPT_ISSUE_NUMBER to the issue number}"
URL=${OURO_ACCEPT_URL:-http://localhost:4000}
CONNECTION=${OURO_ACCEPT_CONNECTION:-}
ISSUE_ID=$OURO_ACCEPT_ISSUE_ID
ISSUE_NUMBER=$OURO_ACCEPT_ISSUE_NUMBER

case $ISSUE_NUMBER in ''|*[!0-9]*) die 'OURO_ACCEPT_ISSUE_NUMBER must be a number' ;; esac
command -v curl > /dev/null 2>&1 || die 'curl is required'
command -v node > /dev/null 2>&1 || die 'node is required (it reads the JSON answers)'
[ -f "$TEMPLATE" ] || die "the report template is missing: $TEMPLATE"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT HUP INT TERM
LL_URL=$URL
LL_WORK=$work
LL_ORIGIN=${OURO_ACCEPT_ORIGIN:-http://localhost:3000}

# The session reaches curl through a config file only this user can read, never through argv.
ll_auth_cookie "$OURO_ACCEPT_SESSION"

# --- the deployment allows live runs ------------------------------------------------------------
api GET /api/v1/loop/capabilities
expect_ok 'reading the loop capabilities'
[ "$(js 'd.deploymentEnabled' "$work/body")" = true ] ||
  die 'this deployment does not allow live runs (OURO_LIVE_EXECUTION_ENABLED is off)'

# --- the RC1 gate: the release that is running, and the two runners -----------------------------
if [ "$RC1" = 1 ]; then
  rc1_stack "$RELEASE_MANIFEST"
  rc1_fleet "$OURO_ACCEPT_CONTAINER_RUNNER"
  LL_ON_POLL=rc1_on_poll
fi

# --- the provider key, through rotate -----------------------------------------------------------
if [ -n "$CONNECTION" ] && [ -n "${OURO_ACCEPT_PROVIDER_KEY:-}" ]; then
  json_body "$work/key.json" secret=OURO_ACCEPT_PROVIDER_KEY
  api POST "/api/v1/providers/$CONNECTION/rotate" "$work/key.json"
  rm -f "$work/key.json"
  expect_ok 'storing the provider key'
  say 'stored the provider key on the connection'
elif [ -n "$CONNECTION" ] || [ -n "${OURO_ACCEPT_PROVIDER_KEY:-}" ]; then
  die 'OURO_ACCEPT_CONNECTION and OURO_ACCEPT_PROVIDER_KEY go together'
fi

# --- queue and confirm --------------------------------------------------------------------------
ll_runs_of "$ISSUE_NUMBER" "$work/before.json"
started=$(date -u +%Y-%m-%dT%H:%M:%SZ)
start_s=$(date +%s)
ll_queue_confirm "$ISSUE_ID" "$ISSUE_NUMBER"

# --- wait for the run, then for its draft pull request ------------------------------------------
ll_wait "$ISSUE_NUMBER" "$work/before.json" $((start_s + TIMEOUT)) "$POLL"
run=$ll_run
outcome=$ll_outcome
finished=$(date -u +%Y-%m-%dT%H:%M:%SZ)
elapsed=$(($(date +%s) - start_s))

# --- what the run cost, said and opened ---------------------------------------------------------
ll_collect "$run"

# --- the RC1 gate: what the transcript shows, and the export --------------------------------------
prefix=live-slice
if [ "$RC1" = 1 ]; then
  prefix=rc1
  rc1_evidence
  OUTCOME=$outcome
  STARTED=$started
  FINISHED=$finished
  rc1_export "$EXPORT" "$run" "$RELEASE_MANIFEST"
  say "wrote the export ${EXPORT#"$ROOT"/}/ (add usage.csv from the host, then run scripts/reference-bundle.sh)"
else
  printf '{}\n' > "$work/fleet.json"
fi

mkdir -p "$OUT"
day=$(date -u +%Y-%m-%d)
report="$OUT/$prefix-$day.md"
n=2
while [ -e "$report" ]; do
  report="$OUT/$prefix-$day-$n.md"
  n=$((n + 1))
done

STARTED=$started FINISHED=$finished ELAPSED=$elapsed OUTCOME=$outcome RUN_ID=$run \
  ISSUE_NUMBER=$ISSUE_NUMBER DAY=$day RC1=$RC1 RC1_MISSING=$rc1_missing \
  RC1_RELEASE=${rc1_release:-} RC1_CONTAINER=${OURO_ACCEPT_CONTAINER_RUNNER:-} REPO=${REPO:-} \
  RC1_FAILED=${rc1_failed_build:-} RC1_RETURN=${rc1_return:-} RC1_PASSED=${rc1_passed_build:-} \
  RC1_RETRIED=${rc1_retried:-} RC1_KILLED=$rc1_killed RC1_KILLED_JOB=$rc1_killed_job \
  RC1_KILLED_AT=$rc1_killed_at RC1_OFFLINE_AT=$rc1_offline_at \
  RC1_EXPORT=${EXPORT#"$ROOT"/} node -e '
    const fs = require("fs");
    const [template, runPath, eventsPath, pullsPath, fleetPath, releasePath] = process.argv.slice(1);
    const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
    const env = process.env;
    const run = read(runPath);
    const events = read(eventsPath);
    const pull = (read(pullsPath).items || [])[0];
    const summary = run.run || {};
    const res = run.resources || {};
    const turns = events.filter((e) => e.actor === "model");
    const perStage = {};
    for (const t of turns) perStage[t.stageKey] = (perStage[t.stageKey] || 0) + 1;
    const models = [...new Set(turns.map((t) => t.modelId).filter(Boolean))];
    const cents = res.cost && res.cost.costCents !== null ? Number(res.cost.costCents) : null;
    const none = "—";
    const values = {
      date: env.DAY,
      outcome: {
        pr_opened: "✅ draft pull request opened",
        timed_out: "❌ timed out before a draft pull request",
      }[env.OUTCOME] || "❌ the run stopped: " + env.OUTCOME,
      started: env.STARTED,
      finished: env.FINISHED,
      duration: env.ELAPSED + " s",
      issue: "#" + env.ISSUE_NUMBER + (summary.issueTitle ? " — " + summary.issueTitle : ""),
      run_id: env.RUN_ID || none,
      run_status: summary.status || none,
      wall_clock: res.wallClock ? res.wallClock.elapsedSeconds + " s" : none,
      model_alias: summary.model || none,
      route: (res.cost && res.cost.routeTag) || none,
      models: models.length ? models.join(", ") : none,
      turns: String(turns.length),
      turns_by_stage: Object.keys(perStage).length
        ? Object.entries(perStage).map(([k, n]) => k + " " + n).join(" · ")
        : none,
      tokens_in: res.tokens ? String(res.tokens.tokensIn) : none,
      tokens_out: res.tokens ? String(res.tokens.tokensOut) : none,
      tokens: res.tokens ? String(res.tokens.used) : none,
      cost: cents === null ? "unpriced" : "$" + (cents / 100).toFixed(4),
      unpriced: res.cost ? String(res.cost.unpricedEvents) : none,
      build: res.farm && res.farm.jobNumber !== null
        ? "#" + res.farm.jobNumber + " " + res.farm.jobStatus + " on " + res.farm.runnerName
        : none,
      pr_url: pull ? pull.url : none,
      pr_draft: pull ? String(pull.draft) : none,
      pr_branch: pull ? pull.headBranch : none,
    };
    if (env.RC1 === "1") {
      // The RC1 gate: the release that ran, the runners, and the steps the transcript shows.
      const release = read(releasePath);
      const fleet = read(fleetPath);
      const code = (s) => (s ? "`" + s + "`" : none);
      const shown = env.OUTCOME === "pr_opened" && !env.RC1_MISSING;
      Object.assign(values, {
        gate_outcome: shown
          ? "✅ every step of the RC1 gate was shown"
          : "❌ the RC1 gate was not shown in full",
        missing: env.RC1_MISSING ? env.RC1_MISSING.trimEnd() : "Nothing — every step was shown.",
        release: env.RC1_RELEASE,
        release_commit: release.commit,
        schema_version: release.schemaVersion,
        e2e_url: release.e2e.url,
        images: Object.entries(release.images)
          .map(([k, i]) => "| `" + k + "` | `" + i.image + ":" + i.tags[0] + "` | " + i.moduleVersion + " | `" + i.digest + "` |")
          .join("\n"),
        runner_release: release.runner ? release.runner.version + " (`" + release.runner.tag + "`)" : none,
        runners: (fleet.runners || [])
          .map((r) => "| " + [r.name, r.hostname || none, r.arch, r.pool, r.agentVersion || none, r.status,
            r.name === env.RC1_CONTAINER ? "container image" : "install.sh"].join(" | ") + " |")
          .join("\n"),
        repo: env.REPO,
        failed_build: code(env.RC1_FAILED),
        gate_return: code(env.RC1_RETURN),
        passed_build: code(env.RC1_PASSED),
        retried: code(env.RC1_RETRIED),
        killed: env.RC1_KILLED || none,
        killed_job: env.RC1_KILLED_JOB ? "#" + env.RC1_KILLED_JOB : none,
        killed_at: env.RC1_KILLED_AT || none,
        offline_at: env.RC1_OFFLINE_AT || none,
        export: env.RC1_EXPORT,
      });
    }
    process.stdout.write(
      fs.readFileSync(template, "utf8").replace(/\{\{(\w+)\}\}/g, (m, k) => (k in values ? values[k] : m)),
    );
  ' "$TEMPLATE" "$work/run.json" "$work/events.json" "$work/pulls.json" "$work/fleet.json" \
  "${RELEASE_MANIFEST:-/dev/null}" > "$report"

say "wrote ${report#"$ROOT"/}"
[ "$outcome" = pr_opened ] && [ -z "$rc1_missing" ]
