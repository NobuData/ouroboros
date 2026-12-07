#!/usr/bin/env sh
#
# skill-chain-acceptance.sh — the three skill workflows, run once as a chain and recorded.
#
# FQ.6 (#2119). The skill workflow pack (#2118) is `implement` → `code-review` → `fix-code`: a
# person queues one issue, `implement` opens the pull request, and the other two follow on their
# own. This script is that one run on a real deployment, against this repository, kept as a dated
# report. It queues the issue, follows the chain run by run until nothing more is queued, waits for
# a person to merge the pull request, and writes docs/acceptance/skill-workflows-<date>.md: the
# stack that ran, the self-build pool, every run with its link, cost and duration, the pull
# request, and every point where a person had to act. It is not run in CI — it spends money and
# opens a pull request on a public repository.
#
# It talks to the REST service the way the UI does, with the person's own session. The session is
# read from the environment, handed to curl through a file only this user can read, and never
# printed, logged or written to the report.
#
# Before running it:
#   1. The deployment allows live execution (OURO_LIVE_EXECUTION_ENABLED=true).
#   2. The workspace mirrors the repository, with a GitHub token that can push a branch and open a
#      pull request, and `implement`, `code-review` and `fix-code` instantiated and published.
#   3. The workspace's default pool is the self-build pool: at least one runner online that can
#      build and unit-test every module (scripts/self-build.Dockerfile), and the workflows' build
#      and test nodes run `scripts/self-build.sh build` and `scripts/self-build.sh test`.
#   4. That workspace is the active one in the browser the session cookie is copied from
#      (the `better-auth.session_token` cookie of the UI's origin).
#
# Environment:
#   OURO_ACCEPT_SESSION        required  the session cookie's value
#   OURO_ACCEPT_ISSUE_ID       required  the mirrored issue's id (the Issues page's row)
#   OURO_ACCEPT_ISSUE_NUMBER   required  its number in the repository
#   OURO_ACCEPT_URL            optional  the REST service, default http://localhost:4000
#   OURO_ACCEPT_ORIGIN         optional  the UI's origin: sent on writes, and the base of the
#                                        report's run links; default http://localhost:3000
#   OURO_ACCEPT_REPO           optional  the repository, for the record; default NobuData/ouroboros
#   OURO_ACCEPT_WORKFLOW       optional  the workflow the issue is queued with; default implement
#   OURO_ACCEPT_TTY            optional  where the operator's answers are read; default /dev/tty
#
# Usage:
#   scripts/skill-chain-acceptance.sh                  # run, write the report
#   ... --release-manifest release.json                # the deployed stack release: refuse another,
#                                                      # and record its commit and image tags
#   ... --out DIR                                      # write the report elsewhere
#   ... --timeout SECS                                 # wait for implement's pull request
#                                                      # (default 3600)
#   ... --chain-timeout SECS                           # then for the chain to settle (default 3600)
#   ... --merge-timeout SECS                           # then for the merge (default 3600; 0 does
#                                                      # not wait)
#   ... --poll SECS                                    # read the deployment every SECS (default 15)
#   ... --no-prompt                                    # ask nothing at the end: actions the script
#                                                      # cannot class stay unclassed
#
# At the end it lists the actions of a person it found and asks, for each it cannot class itself,
# whether policy required it or it was friction, and which issue was filed for friction. Then it
# asks for any action it could not see (marking the draft ready, a restart on the host).
#
# Exit status:
#   0  all three workflows ran in order, the chain queued the second and third, the builds passed
#      on the self-build pool, the pull request was merged, and every friction action names its
#      issue; the report is written
#   1  something was not shown; the report is written and its "Not shown" list says what
#   2  a missing input, a refused request, a deployment that does not allow live runs or (with
#      --release-manifest) runs another release, or no default pool with a runner online

set -eu

unset CDPATH
SCRIPT_DIR=$(cd -- "$(dirname -- "$0")" && pwd)
ROOT=$(dirname -- "$SCRIPT_DIR")

OUT="$ROOT/docs/acceptance"
TEMPLATE="$ROOT/docs/acceptance/skill-workflows-report.template.md"
REPORTER="$SCRIPT_DIR/lib/skill-chain-report.js"
TIMEOUT=3600
CHAIN_TIMEOUT=3600
MERGE_TIMEOUT=3600
POLL=15
PROMPT=1
RELEASE_MANIFEST=''

LL_NAME=skill-chain-acceptance
# shellcheck source=lib/live-loop.sh
. "$SCRIPT_DIR/lib/live-loop.sh"
# shellcheck source=lib/rc1-gate.sh
. "$SCRIPT_DIR/lib/rc1-gate.sh"

while [ $# -gt 0 ]; do
  case $1 in
    --release-manifest)
      [ $# -ge 2 ] || die '--release-manifest needs a file'
      RELEASE_MANIFEST=$2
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
    --chain-timeout)
      [ $# -ge 2 ] || die '--chain-timeout needs a number of seconds'
      CHAIN_TIMEOUT=$2
      shift 2
      ;;
    --merge-timeout)
      [ $# -ge 2 ] || die '--merge-timeout needs a number of seconds'
      MERGE_TIMEOUT=$2
      shift 2
      ;;
    --poll)
      [ $# -ge 2 ] || die '--poll needs a number of seconds'
      POLL=$2
      shift 2
      ;;
    --no-prompt)
      PROMPT=0
      shift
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

for seconds in "$TIMEOUT" "$CHAIN_TIMEOUT" "$MERGE_TIMEOUT"; do
  case $seconds in ''|*[!0-9]*) die 'a timeout must be a whole number of seconds' ;; esac
done
case $POLL in ''|*[!0-9]*|0) die '--poll must be a positive whole number of seconds' ;; esac

: "${OURO_ACCEPT_SESSION:?set OURO_ACCEPT_SESSION to the session cookie value}"
: "${OURO_ACCEPT_ISSUE_ID:?set OURO_ACCEPT_ISSUE_ID to the mirrored issue id}"
: "${OURO_ACCEPT_ISSUE_NUMBER:?set OURO_ACCEPT_ISSUE_NUMBER to the issue number}"
URL=${OURO_ACCEPT_URL:-http://localhost:4000}
ISSUE_ID=$OURO_ACCEPT_ISSUE_ID
ISSUE_NUMBER=$OURO_ACCEPT_ISSUE_NUMBER
WORKFLOW=${OURO_ACCEPT_WORKFLOW:-implement}
SC_TTY=${OURO_ACCEPT_TTY:-/dev/tty}

case $ISSUE_NUMBER in ''|*[!0-9]*) die 'OURO_ACCEPT_ISSUE_NUMBER must be a number' ;; esac
case $WORKFLOW in ''|*[!a-z0-9-]*) die 'OURO_ACCEPT_WORKFLOW must be a workflow slug' ;; esac
command -v curl > /dev/null 2>&1 || die 'curl is required'
command -v node > /dev/null 2>&1 || die 'node is required (it reads the JSON answers)'
[ -f "$TEMPLATE" ] || die "the report template is missing: $TEMPLATE"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT HUP INT TERM
LL_URL=$URL
LL_WORK=$work
LL_ORIGIN=${OURO_ACCEPT_ORIGIN:-http://localhost:3000}
chain="$work/chain"
mkdir "$chain"
: > "$chain/runs.list"

# What the reporter reads from the environment; the rest is set as it becomes known.
SC_ISSUE_NUMBER=$ISSUE_NUMBER SC_WORKFLOW=$WORKFLOW SC_ORIGIN=$LL_ORIGIN
SC_REPO=${OURO_ACCEPT_REPO:-NobuData/ouroboros}
SC_PR_ID='' SC_TIMED_OUT='' SC_SETTLED='' SC_CONFIRMED=0
export SC_ISSUE_NUMBER SC_WORKFLOW SC_ORIGIN SC_REPO SC_PR_ID SC_TIMED_OUT SC_SETTLED SC_CONFIRMED

# reporter COMMAND [ARG...] — run one command of lib/skill-chain-report.js on the chain's files.
reporter() {
  reporter_command=$1
  shift
  node "$REPORTER" "$reporter_command" "$chain" "$@"
}

# sc_page RUN FILE — the run's whole transcript, every page of it, as one JSON array in FILE.
sc_page() {
  printf '[]\n' > "$2"
  after=0
  while :; do
    api GET "/api/v1/runs/$1/events?after=$after&limit=500"
    expect_ok "reading the run's transcript"
    js 'f[0].concat(f[1].entries)' "$2" "$LL_WORK/body" > "$2.next"
    mv "$2.next" "$2"
    [ "$(js 'd.hasMore' "$LL_WORK/body")" = true ] || break
    after=$(js 'd.nextAfter' "$LL_WORK/body")
  done
}

# sc_keep RUN — add RUN to the chain. Sets $sc_n to its place in it.
sc_keep() {
  printf '%s\n' "$1" >> "$chain/runs.list"
  sc_n=$(wc -l < "$chain/runs.list" | tr -d ' ')
}

# sc_read N RUN — read the run, its transcript and its controls into the chain's files. A person
# who may not read the controls is not an error: the report then shows none.
sc_read() {
  api GET "/api/v1/runs/$2"
  expect_ok 'reading the run'
  cp "$LL_WORK/body" "$chain/$1.run.json"
  sc_page "$2" "$chain/$1.events.json"
  api GET "/api/v1/runs/$2/controls"
  case $code in
    2??) cp "$LL_WORK/body" "$chain/$1.controls.json" ;;
    *) printf '{"controls":[]}\n' > "$chain/$1.controls.json" ;;
  esac
}

# sc_inbox — remember the Needs You items that name the chain. Called on every poll, so a decision
# raised and answered while the chain runs is matched to its answer afterwards.
sc_inbox() {
  api GET /api/v1/inbox
  case $code in
    2??) reporter inbox "$LL_WORK/body" ;;
  esac
}

# sc_on_poll — (LL_ON_POLL) keep the run in flight in the chain, so the inbox is matched
# against it from its first poll.
sc_on_poll() {
  [ -s "$chain/runs.list" ] || sc_keep "$ll_run"
  sc_inbox
}

# sc_pr — read the pull request's page into the chain's files.
sc_pr() {
  api GET "/api/v1/pull-requests/$SC_PR_ID"
  expect_ok 'reading the pull request'
  cp "$LL_WORK/body" "$chain/pr.json"
}

# sc_settle N RUN DEADLINE — wait for the run to finish, then for the line its terminal leaves when
# it queues the next workflow. Sets $sc_next to that workflow's slug, or to nothing when the run
# queued none (three reads after it finished show no such line, or the line says it was not
# queued). Sets SC_TIMED_OUT when the deadline passes first.
sc_settle() {
  sc_next=''
  quiet=0
  while :; do
    sc_read "$1" "$2"
    sc_inbox
    outcome=$(js '(f[0].filter((e) => e.payload && e.payload.chain).pop() || {payload: {chain: {}}}).payload.chain.outcome' \
      "$chain/$1.events.json")
    case $outcome in
      queued)
        sc_next=$(js 'f[0].filter((e) => e.payload && e.payload.chain).pop().payload.chain.workflow' \
          "$chain/$1.events.json")
        say "run $1 queued $sc_next on the pull request"
        return 0
        ;;
      skipped | limited)
        say "run $1 ended the chain: the next workflow was $outcome"
        return 0
        ;;
    esac
    if [ "$(js 'd.run.finishedAt !== null && d.run.finishedAt !== undefined' "$chain/$1.run.json")" = true ]; then
      quiet=$((quiet + 1))
      if [ "$quiet" -ge 3 ]; then
        say "run $1 queued nothing further"
        return 0
      fi
    fi
    if [ "$(date +%s)" -ge "$3" ]; then
      SC_TIMED_OUT="run $1 to finish"
      return 0
    fi
    sleep "$POLL"
  done
}

# sc_follow KNOWN DEADLINE — wait for a run the pull request's page does not yet list among its
# first KNOWN. Sets $sc_run to its id, or SC_TIMED_OUT when the deadline passes first.
sc_follow() {
  sc_run=''
  while :; do
    sc_pr
    sc_run=$(js "(d.runs[$1] || {}).id" "$chain/pr.json")
    [ -z "$sc_run" ] || return 0
    sc_inbox
    if [ "$(date +%s)" -ge "$2" ]; then
      SC_TIMED_OUT="the queued $sc_next run to start"
      return 0
    fi
    sleep "$POLL"
  done
}

# ask QUESTION — print the question and read one line of the operator's answer into $answer.
ask() {
  say "$1"
  answer=''
  read -r answer <&3 || answer=''
}

# sc_ask_class INDEX WHAT — ask whether policy required an action, and for the issue filed when
# it was friction; an answer that is neither leaves the action as it was.
sc_ask_class() {
  ask "policy or friction? (p/f) — $2"
  case $answer in
    p | P | policy) reporter class "$1" policy ;;
    f | F | friction)
      ask 'the number of the issue filed for it (Enter if none is filed yet)'
      case $answer in
        '' | *[!0-9]*) reporter class "$1" friction ;;
        *) reporter class "$1" friction "$answer" ;;
      esac
      ;;
    *) say 'left as it was' ;;
  esac
}

# sc_prompt — class what the script could not, then take the actions it could not see.
sc_prompt() {
  exec 3< "$SC_TTY" || die "no answer could be read from $SC_TTY"
  reporter pending > "$work/pending"
  while IFS='	' read -r index _ what; do
    sc_ask_class "$index" "$what"
  done < "$work/pending"
  while :; do
    ask 'another action a person took (for example: marked the draft ready for review)? Describe it, or press Enter to finish'
    [ -n "$answer" ] || break
    SC_WHAT=$answer SC_NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ) reporter add friction
    last=$(($(js 'd.length' "$chain/actions.json") - 1))
    sc_ask_class "$last" "$answer"
  done
  exec 3<&-
}

# The session reaches curl through a config file only this user can read, never through argv.
ll_auth_cookie "$OURO_ACCEPT_SESSION"

# --- the deployment allows live runs, and which stack it is -------------------------------------
api GET /api/v1/loop/capabilities
expect_ok 'reading the loop capabilities'
[ "$(js 'd.deploymentEnabled' "$work/body")" = true ] ||
  die 'this deployment does not allow live runs (OURO_LIVE_EXECUTION_ENABLED is off)'

if [ -n "$RELEASE_MANIFEST" ]; then
  rc1_stack "$RELEASE_MANIFEST"
  cp "$RELEASE_MANIFEST" "$chain/release.json"
else
  api GET /api/v1
  expect_ok 'reading the stack release'
fi
cp "$work/body" "$chain/heartbeat.json"

# --- the self-build pool: the workspace's default, with a runner online --------------------------
api GET /api/v1/farm/pools
expect_ok 'reading the runner pools'
cp "$work/body" "$chain/pools.json"
SC_POOL=$(js '(d.find((p) => p.isDefault && p.enabled !== false) || {}).name' "$chain/pools.json")
[ -n "$SC_POOL" ] || die 'the workspace has no default pool (Build Farm → Make default)'
export SC_POOL
api GET /api/v1/farm
expect_ok 'reading the build farm'
cp "$work/body" "$chain/fleet.json"
online=$(js 'd.runners.filter((r) => r.pool === process.env.SC_POOL && (r.status === "online" || r.status === "building")).length' \
  "$chain/fleet.json")
[ "$online" -ge 1 ] || die "no runner is online in the default pool $SC_POOL"
say "$online runner(s) online in the default pool $SC_POOL"

# --- queue and confirm --------------------------------------------------------------------------
ll_runs_of "$ISSUE_NUMBER" "$work/before.json"
SC_STARTED=$(date -u +%Y-%m-%dT%H:%M:%SZ)
start_s=$(date +%s)
ll_queue_confirm "$ISSUE_ID" "$ISSUE_NUMBER" "$WORKFLOW"
SC_CONFIRMED=$ll_confirmed

# --- the first workflow: wait for its pull request -----------------------------------------------
LL_ON_POLL=sc_on_poll
ll_wait "$ISSUE_NUMBER" "$work/before.json" $((start_s + TIMEOUT)) "$POLL"
case $ll_outcome in
  pr_opened) ;;
  timed_out) SC_TIMED_OUT="$WORKFLOW to open its pull request" ;;
  *) say "$WORKFLOW stopped: $ll_outcome" ;;
esac
if [ -n "$ll_run" ]; then
  [ -s "$chain/runs.list" ] || sc_keep "$ll_run"
  sc_read 1 "$ll_run"
fi

# --- the chain: each run's terminal queues the next, until one queues nothing --------------------
if [ "$ll_outcome" = pr_opened ]; then
  api GET "/api/v1/pull-requests?runId=$ll_run"
  expect_ok "reading the run's pull request"
  SC_PR_ID=$(js '(d.items[0] || {}).id' "$work/body")
  [ -n "$SC_PR_ID" ] || die "run $ll_run says it opened a pull request, but none is listed for it"
  say "pull request: $(js 'd.items[0].url' "$work/body")"

  deadline=$(($(date +%s) + CHAIN_TIMEOUT))
  n=1
  run=$ll_run
  while :; do
    sc_settle "$n" "$run" "$deadline"
    [ -n "$sc_next" ] && [ -z "$SC_TIMED_OUT" ] || break
    # The page lists the runs started on the pull request: every run of the chain but the first.
    sc_follow $((n - 1)) "$deadline"
    [ -n "$sc_run" ] || break
    run=$sc_run
    sc_keep "$run"
    n=$sc_n
    say "run $n ($sc_next) opened: $run"
  done
  SC_SETTLED=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  sc_pr

  # --- a person merges ----------------------------------------------------------------------------
  if [ -z "$SC_TIMED_OUT" ] && [ "$MERGE_TIMEOUT" -gt 0 ]; then
    say "the chain has settled. Review and merge $(js 'd.pullRequest.url' "$chain/pr.json")"
    deadline=$(($(date +%s) + MERGE_TIMEOUT))
    while :; do
      sc_pr
      sc_inbox
      case $(js 'd.pullRequest.mergedAt !== null ? "merged" : d.pullRequest.state' "$chain/pr.json") in
        merged)
          say 'the pull request is merged'
          break
          ;;
        closed)
          say 'the pull request was closed without a merge'
          break
          ;;
      esac
      if [ "$(date +%s)" -ge "$deadline" ]; then
        SC_TIMED_OUT='the pull request to be merged'
        break
      fi
      sleep "$POLL"
    done
  fi
fi

# --- the decisions answered while it ran ----------------------------------------------------------
SC_FINISHED=$(date -u +%Y-%m-%dT%H:%M:%SZ)
SC_ELAPSED=$(($(date +%s) - start_s))
SC_DAY=$(date -u +%Y-%m-%d)
printf '[]\n' > "$chain/resolved.json"
for day in "${SC_STARTED%%T*}" "$SC_DAY"; do
  api GET "/api/v1/inbox/resolved?day=$day"
  case $code in
    2??)
      js 'f[0].concat(f[1].rows.filter((r) => !f[0].some((k) => k.itemId === r.itemId)))' \
        "$chain/resolved.json" "$work/body" > "$chain/resolved.next"
      mv "$chain/resolved.next" "$chain/resolved.json"
      ;;
  esac
done

# --- every action of a person ---------------------------------------------------------------------
export SC_STARTED SC_FINISHED SC_ELAPSED SC_DAY SC_PR_ID SC_TIMED_OUT SC_SETTLED SC_CONFIRMED
reporter detect
[ "$PROMPT" = 0 ] || sc_prompt

# --- the report -----------------------------------------------------------------------------------
mkdir -p "$OUT"
report="$OUT/skill-workflows-$SC_DAY.md"
n=2
while [ -e "$report" ]; do
  report="$OUT/skill-workflows-$SC_DAY-$n.md"
  n=$((n + 1))
done
reporter report "$TEMPLATE" > "$report"
say "wrote ${report#"$ROOT"/}"
if [ -s "$chain/missing" ]; then
  sed 's/^/not shown: /' "$chain/missing" | while IFS= read -r line; do say "$line"; done
  exit 1
fi
