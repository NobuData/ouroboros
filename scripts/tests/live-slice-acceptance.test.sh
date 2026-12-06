#!/usr/bin/env sh
#
# live-slice-acceptance.test.sh — integration tests for scripts/live-slice-acceptance.sh.
#
# The script drives a deployment through its REST API and turns what it read into a report. These
# tests put a stub `curl` first on PATH — a shell script that answers each route from canned JSON
# and logs what it was asked — so they cover the script's own decisions without a deployment: the
# order of the calls, that the session and the key never reach argv or the output, that a refused
# deployment stops before anything is queued, which outcome each run status means, and that the
# report carries the run's numbers.
#
# Usage:
#   scripts/tests/live-slice-acceptance.test.sh   # or scripts/run-tests.sh for the suite
#
# Exit status: 0 all assertions passed / 1 at least one failed.

set -u

unset CDPATH
TEST_DIR=$(cd -- "$(dirname -- "$0")" && pwd)
SCRIPTS_DIR=$(dirname -- "$TEST_DIR")
ACCEPT="$SCRIPTS_DIR/live-slice-acceptance.sh"

. "$SCRIPTS_DIR/lib/checks.sh"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT HUP INT TERM
mkdir -p "$work/bin"

SESSION='session-value-that-must-not-leak'
KEY='sk-ant-api03-key-that-must-not-leak'
RUN='11111111-2222-4333-8444-555555555555'

# The stub curl. It records each call as "METHOD PATH" in $STUB_DIR/calls, every argument in
# $STUB_DIR/argv, the config file it was handed in $STUB_DIR/config, and answers from the files
# the test leaves in $STUB_DIR: deployment (true/false), status (the run's status), pr (the PR
# number or null). The terminal-runs listing shows the run from its second read on, so the
# script's "before" snapshot does not hold it.
cat > "$work/bin/curl" << 'STUB'
#!/usr/bin/env sh
method=GET out='' url='' data=''
while [ $# -gt 0 ]; do
  printf '%s\n' "$1" >> "$STUB_DIR/argv"
  case $1 in
    -X) method=$2; shift ;;
    -o) out=$2; shift ;;
    -K) cat "$2" >> "$STUB_DIR/config"; shift ;;
    --data-binary) data=${2#@}; shift ;;
    -H|-w) shift ;;
    http*) url=$1 ;;
  esac
  shift
done
path=${url#http://rest.test}
printf '%s %s\n' "$method" "$path" >> "$STUB_DIR/calls"
[ -z "$data" ] || cat "$data" >> "$STUB_DIR/bodies"
code=200
run=11111111-2222-4333-8444-555555555555
summary="{\"id\":\"$run\",\"issueNumber\":7,\"issueTitle\":\"greet: punctuation\",\"model\":\"claude-sonnet-5-5\",\"status\":\"$(cat "$STUB_DIR/status")\",\"prNumber\":$(cat "$STUB_DIR/pr"),\"origin\":\"live\"}"
farm='{"jobNumber":4,"jobStatus":"succeeded","runnerName":"r1"}'
[ ! -f "$STUB_DIR/farm" ] || farm=$(cat "$STUB_DIR/farm")
case "$method $path" in
  'GET /api/v1') body="{\"service\":\"ouroboros-rest\",\"version\":\"0.300.0\",\"release\":\"$(cat "$STUB_DIR/release" 2> /dev/null || printf unreleased)\"}" ;;
  'GET /api/v1/farm')
    # The fleet: r1 (install.sh) and r2 (the container) online in pool-a. From the second read
    # on, r1 is offline — it was stopped — unless the test left "stays-online".
    r1=online
    [ ! -e "$STUB_DIR/farm-read" ] || [ -e "$STUB_DIR/stays-online" ] || r1=offline
    : > "$STUB_DIR/farm-read"
    r2pool=$(cat "$STUB_DIR/r2pool" 2> /dev/null || printf pool-a)
    body="{\"runners\":[{\"name\":\"r1\",\"hostname\":\"build-a\",\"arch\":\"linux/x86_64\",\"pool\":\"pool-a\",\"agentVersion\":\"1.4.0\",\"status\":\"$r1\"},{\"name\":\"r2\",\"hostname\":\"build-b\",\"arch\":\"linux/arm64\",\"pool\":\"$r2pool\",\"agentVersion\":\"1.4.0\",\"status\":\"online\"}]}"
    ;;
  "GET /api/v1/runs/$run/transcript.jsonl") body='{"seq":1,"simulated":false}' ;;
  'GET /api/v1/farm/jobs/job-9/log?after=0') body='{"bytes":"sh tests/check.sh\nok\n","nextOffset":20,"end":20}' ;;
  'GET /api/v1/loop/capabilities') body="{\"deploymentEnabled\":$(cat "$STUB_DIR/deployment")}" ;;
  'POST /api/v1/providers/'*'/rotate') body='{}' ;;
  'POST /api/v1/backlog/queue') code=201; body='{"items":[],"estMinutes":3}' ;;
  'GET /api/v1/queue?limit=100') body='{"items":[{"id":"q1","issueNumber":7,"confirmedAt":null,"waiting":null}]}' ;;
  'POST /api/v1/queue/q1/confirm') body='{}' ;;
  'GET /api/v1/runs?status=active&limit=100') body='{"items":[]}' ;;
  'GET /api/v1/runs?status=terminal&limit=100')
    if [ -e "$STUB_DIR/listed" ]; then body="{\"items\":[$summary]}"; else body='{"items":[]}'; fi
    : > "$STUB_DIR/listed"
    ;;
  "GET /api/v1/runs/$run")
    body="{\"run\":$summary,\"timeline\":{\"stages\":[{\"build\":{\"jobId\":\"job-9\"}}]},\"resources\":{\"tokens\":{\"used\":5200,\"tokensIn\":4000,\"tokensOut\":1200},\"cost\":{\"costCents\":\"3.25\",\"unpricedEvents\":0,\"routeTag\":\"live-slice\"},\"farm\":$farm,\"wallClock\":{\"elapsedSeconds\":212}}}"
    ;;
  "GET /api/v1/pull-requests?runId=$run")
    body='{"items":[{"url":"https://github.com/NobuData/ouroboros-sample/pull/12","draft":true,"headBranch":"ouro/run-1-1"}]}'
    ;;
  "GET /api/v1/runs/$run/events?after=0&limit=500")
    body='{"entries":[{"actor":"model","stageKey":"plan","modelId":"claude-sonnet-5-5"},{"actor":"tool","stageKey":"implement"},{"actor":"model","stageKey":"implement","modelId":"claude-sonnet-5-5"},{"actor":"model","stageKey":"implement","modelId":"claude-sonnet-5-5"}],"hasMore":true,"nextAfter":4}'
    ;;
  "GET /api/v1/runs/$run/events?after=4&limit=500")
    body='{"entries":[{"actor":"gate","stageKey":"gate"}],"hasMore":false,"nextAfter":5}'
    [ ! -f "$STUB_DIR/events" ] || body=$(cat "$STUB_DIR/events")
    ;;
  *) code=404; body='{"code":"not_found"}' ;;
esac
printf '%s' "$body" > "$out"
printf '%s' "$code"
STUB
chmod +x "$work/bin/curl"

# reset_stub DEPLOYMENT STATUS PR — fresh stub state for one run of the script.
reset_stub() {
  rm -rf "$work/stub" "$work/out"
  mkdir -p "$work/stub"
  printf '%s' "$1" > "$work/stub/deployment"
  printf '%s' "$2" > "$work/stub/status"
  printf '%s' "$3" > "$work/stub/pr"
}

# run_accept [ARG...] — run the script against the stub, leaving combined output in $out and the
# exit status in $status.
run_accept() {
  out=$(PATH="$work/bin:$PATH" STUB_DIR="$work/stub" OURO_ACCEPT_URL=http://rest.test \
    OURO_ACCEPT_SESSION=$SESSION OURO_ACCEPT_ISSUE_ID=issue-1 OURO_ACCEPT_ISSUE_NUMBER=7 \
    OURO_ACCEPT_CONNECTION=conn-1 OURO_ACCEPT_PROVIDER_KEY=$KEY \
    "$ACCEPT" --out "$work/out" --poll 1 --timeout 30 "$@" 2>&1)
  status=$?
}

printf 'live-slice-acceptance.sh\n'

# --- a run that opens its draft pull request ------------------------------------------------------
reset_stub true review 12
run_accept
check_equals 0 "$status" 'a run that opens its draft pull request exits zero'
report=$(ls "$work/out"/live-slice-*.md 2> /dev/null | head -n 1)
check_exists "${report:-$work/out/none}" 'the dated report is written'
check_matches "$(cat "$work/stub/calls")" 'POST /api/v1/providers/conn-1/rotate' \
  'the key is stored through rotate'
check_equals 'GET /api/v1/loop/capabilities' "$(head -n 1 "$work/stub/calls")" \
  'the deployment is asked first'
check_matches "$(tr '\n' ' ' < "$work/stub/calls")" \
  'rotate .*backlog/queue .*queue/q1/confirm .*runs/11111111' \
  'it rotates, queues, confirms, then reads the run'
check_contains "$work/stub/config" "$SESSION" 'the session reaches curl through its config file'
check_not_matches "$(cat "$work/stub/argv")" "$SESSION" 'the session never reaches argv'
check_not_matches "$(cat "$work/stub/argv")" "$KEY" 'the key never reaches argv'
check_contains "$work/stub/bodies" "$KEY" 'the key is sent in the rotate body'
check_not_matches "$out" "$SESSION|$KEY" 'neither secret is printed'
check_not_matches "$(cat "$report")" "$SESSION|$KEY" 'neither secret is in the report'
check_contains "$report" 'draft pull request opened' 'the report states the outcome'
check_contains "$report" 'https://github.com/NobuData/ouroboros-sample/pull/12' \
  'the report carries the pull request URL'
check_contains "$report" '\| Model turns \| 3 \(plan 1 · implement 2\) \|' \
  'turns are the model entries of every transcript page, by stage'
check_contains "$report" '\| Tokens \| 5200 \(4000 in, 1200 out\) \|' 'the report carries the tokens'
check_contains "$report" '\$0\.0325 \(0 unpriced events\)' 'the report carries the cost in dollars'
check_contains "$report" '`claude-sonnet-5-5`' 'the report carries the model alias'
check_contains "$report" '#4 succeeded on r1' 'the report carries the build'
check_not_matches "$(cat "$report")" '\{\{' 'every placeholder is filled'

# --- a second report the same day does not overwrite the first -------------------------------------
mkdir -p "$work/keep"
cp "$report" "$work/keep/first.md"
reset_stub true review 12
mkdir -p "$work/out"
cp "$work/keep/first.md" "$work/out/$(basename "$report")"
run_accept
check_equals 2 "$(ls "$work/out"/live-slice-*.md | wc -l | tr -d ' ')" \
  'a second run the same day writes a second report'

# --- a run that stops -----------------------------------------------------------------------------
reset_stub true failed null
run_accept
check_equals 1 "$status" 'a failed run exits one'
check_contains "$(ls "$work/out"/live-slice-*.md)" 'the run stopped: failed' \
  'the report says the run stopped'

# --- a run that never opens a pull request in time ------------------------------------------------
reset_stub true review null
run_accept --timeout 2
check_equals 1 "$status" 'a run with no pull request by the deadline exits one'
check_contains "$(ls "$work/out"/live-slice-*.md)" 'timed out' 'the report says it timed out'

# --- a deployment that does not allow live runs ---------------------------------------------------
reset_stub false review 12
run_accept
check_equals 2 "$status" 'a deployment with live execution off exits two'
check_matches "$out" 'does not allow live runs' 'it says why'
check_not_matches "$(cat "$work/stub/calls")" 'backlog/queue|rotate' 'nothing is stored or queued'

# --- inputs ---------------------------------------------------------------------------------------
reset_stub true review 12
out=$(PATH="$work/bin:$PATH" STUB_DIR="$work/stub" OURO_ACCEPT_ISSUE_ID=issue-1 \
  OURO_ACCEPT_ISSUE_NUMBER=7 "$ACCEPT" --out "$work/out" 2>&1)
status=$?
check_equals 2 "$status" 'a missing session exits two'
check_matches "$out" 'OURO_ACCEPT_SESSION' 'it names the missing variable'
check_missing "$work/stub/calls" 'and calls nothing'

out=$(PATH="$work/bin:$PATH" STUB_DIR="$work/stub" OURO_ACCEPT_SESSION=$SESSION \
  OURO_ACCEPT_ISSUE_ID=issue-1 OURO_ACCEPT_ISSUE_NUMBER=7 OURO_ACCEPT_CONNECTION=conn-1 \
  OURO_ACCEPT_URL=http://rest.test "$ACCEPT" --out "$work/out" 2>&1)
status=$?
check_equals 2 "$status" 'a connection without a key exits two'

out=$("$ACCEPT" --help 2>&1)
status=$?
check_equals 0 "$status" '--help exits zero'
check_matches "$out" 'Usage:' '--help prints the usage'
check_not_matches "$out" '^#' '--help strips the comment markers'

# --- the RC1 gate (FI.1, #1850) -------------------------------------------------------------------
SHA=0123456789abcdef0123456789abcdef01234567
DIGEST=sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
image() { printf '"%s":{"image":"ghcr.io/nobudata/%s","commit":"%s","moduleVersion":"1.2.3","digest":"%s","tags":["v0.1.0","%s"]}' "$1" "$1" "$SHA" "$DIGEST" "$SHA"; }
printf '{"manifestVersion":1,"version":"v0.1.0","date":"2026-12-10","commit":"%s","images":{%s,%s,%s,%s},"runner":{"version":"1.4.0","tag":"ouroboros-runner-v1.4.0","commit":"%s"},"schemaVersion":"212","upgradesFrom":null,"e2e":{"runId":99,"url":"https://github.com/NobuData/ouroboros/actions/runs/99"}}\n' \
  "$SHA" "$(image ouroboros-db)" "$(image ouroboros-rest)" "$(image ouroboros-engine)" "$(image ouroboros-ui)" "$SHA" \
  > "$work/release.json"
printf '\n' > "$work/tty"
GATE_EVENTS='{"entries":[{"actor":"system","body":"Build #5 is running on r1."},{"actor":"system","body":"Build #5 was retried after an infrastructure failure."},{"actor":"system","body":"Build #6 failed on r2 (exit 1 · ccache not measured)."},{"actor":"gate","body":"Gate `gate` did not pass: `build` failed."},{"actor":"system","body":"Build #7 passed on r2 (exit 0 · ccache not measured)."}],"hasMore":false,"nextAfter":10}'

# reset_gate [EVENTS] — fresh stub state for an RC1 run: release v0.1.0, a build running on r1
# when the run is first read, and the transcript EVENTS (default: every step of the gate).
reset_gate() {
  reset_stub true review 12
  rm -rf "$work/export"
  printf 'v0.1.0' > "$work/stub/release"
  printf '{"jobNumber":5,"jobStatus":"running","runnerName":"r1"}' > "$work/stub/farm"
  printf '%s' "${1:-$GATE_EVENTS}" > "$work/stub/events"
}

# run_gate [ARG...] — run the script with --rc1 against the stub.
run_gate() {
  run_accept --rc1 --release-manifest "$work/release.json" --export "$work/export" \
    --kill-timeout 2 "$@"
}
export OURO_ACCEPT_CONTAINER_RUNNER=r2 OURO_ACCEPT_TTY="$work/tty"

reset_gate
run_gate
check_equals 0 "$status" 'a run that shows every step of the gate exits zero'
report=$(ls "$work/out"/rc1-*.md 2> /dev/null | head -n 1)
check_exists "${report:-$work/out/none}" 'the dated rc1 report is written'
check_missing "$work/out/live-slice-$(date -u +%Y-%m-%d).md" 'no live-slice report is written beside it'
check_matches "$(tr '\n' ' ' < "$work/stub/calls")" \
  '^GET /api/v1/loop/capabilities GET /api/v1 GET /api/v1/farm .*backlog/queue' \
  'the release and the fleet are read before anything is queued'
check_matches "$out" 'stop r1 now' 'the operator is asked to stop the runner of the running build'
check_matches "$out" 'r1 shows offline' 'it waits for the stopped runner to show offline'
check_contains "$report" 'every step of the RC1 gate was shown' 'the report states the gate passed'
check_contains "$report" 'Nothing — every step was shown\.' 'nothing is listed as not shown'
check_contains "$report" "\| Release commit \| \`$SHA\` \|" 'the report carries the commit'
check_contains "$report" '`ghcr.io/nobudata/ouroboros-rest:v0.1.0` \| 1.2.3' 'the report carries each image tag'
check_contains "$report" 'ouroboros-runner-v1.4.0' 'the report carries the runner release'
check_contains "$report" '\| r1 \| build-a \| linux/x86_64 \| pool-a \| 1.4.0 \| online \| install.sh \|' \
  'the report carries each runner and its version'
check_contains "$report" '\| r2 \| build-b .* \| container image \|' 'the container runner is marked'
check_contains "$report" 'Build #6 failed on r2' 'the report carries the failed build'
check_contains "$report" 'did not pass: `build` failed' 'the report carries the gate return'
check_contains "$report" 'Build #7 passed on r2' 'the report carries the passing build'
check_contains "$report" '\| Runner stopped \| r1, while it ran build #5 \|' 'the report names the stopped runner'
check_contains "$report" 'https://github.com/NobuData/ouroboros-sample/pull/12' 'the report carries the PR URL'
check_contains "$report" '\$0\.0325' 'the report carries the cost'
check_not_matches "$(cat "$report")" '\{\{' 'every placeholder of the rc1 report is filled'
check_not_matches "$(cat "$report")" "$SESSION|$KEY" 'neither secret is in the rc1 report'
for f in manifest.json run.jsonl farm-job.log pr-url.txt run.json; do
  check_exists "$work/export/$f" "the export holds $f"
done
check_missing "$work/export/usage.csv" 'usage.csv is left to the host'
check_equals 'real pr_opened v0.1.0 NobuData/ouroboros-sample 7' \
  "$(node -e 'const m=require(process.argv[1]);console.log(m.mode,m.outcome,m.checkout.tag,m.repository,m.issue)' "$work/export/manifest.json")" \
  'the export manifest is a real run of the release, in the shape reference-bundle.sh reads'
check_contains "$work/export/farm-job.log" 'sh tests/check.sh' 'the export holds the build log'
check_contains "$work/export/pr-url.txt" 'pull/12' 'the export holds the pull request URL'

# Once usage.csv is added from the host, reference-bundle.sh publishes the export.
printf 'occurred_at,stage,attempt,alias,model,tokens_in,tokens_out,cost_cents\n' > "$work/export/usage.csv"
printf 'not a real recording\n' > "$work/recording.mp4"
: > "$work/cuts.txt"
: > "$work/manual.txt"
"$SCRIPTS_DIR/reference-bundle.sh" --export "$work/export" --recording "$work/recording.mp4" \
  --recording-url https://example.test/recording.mp4 --cuts "$work/cuts.txt" \
  --manual-steps "$work/manual.txt" --operator 'A. Operator' --out "$work/bundles" > /dev/null 2>&1
check_equals 0 "$?" 'reference-bundle.sh publishes the export'

# --- a deployment not running the manifest's release ----------------------------------------------
reset_gate
printf 'unreleased' > "$work/stub/release"
run_gate
check_equals 2 "$status" 'a deployment not on the manifest release exits two'
check_matches "$out" 'reports release unreleased, the manifest is v0.1.0' 'it says which releases differ'
check_not_matches "$(cat "$work/stub/calls")" 'backlog/queue' 'nothing is queued'

# --- a fleet without two runners in one pool -------------------------------------------------------
reset_gate
printf 'pool-b' > "$work/stub/r2pool"
run_gate
check_equals 2 "$status" 'a container runner alone in its pool exits two'
check_matches "$out" 'no second runner is online in pool pool-b' 'it names the pool'

reset_gate
OURO_ACCEPT_CONTAINER_RUNNER=r9
run_gate
OURO_ACCEPT_CONTAINER_RUNNER=r2
check_equals 2 "$status" 'a container runner that is not online exits two'
check_matches "$out" 'container runner r9 is not online' 'it names the runner'

# --- a first build that passed: the planned failure is not shown -----------------------------------
reset_gate '{"entries":[{"actor":"system","body":"Build #5 passed on r2 (exit 0 · ccache not measured)."}],"hasMore":false,"nextAfter":10}'
run_gate
check_equals 1 "$status" 'a run whose first build passed exits one'
check_contains "$(ls "$work/out"/rc1-*.md)" 'a build that failed by design' 'the report lists the missing failure'
check_contains "$(ls "$work/out"/rc1-*.md)" 'RC1 gate was not shown in full' 'the report states the gate failed'

# --- the stopped runner never shows offline ---------------------------------------------------------
reset_gate
: > "$work/stub/stays-online"
run_gate
check_equals 1 "$status" 'a runner that never shows offline exits one'
check_contains "$(ls "$work/out"/rc1-*.md)" 'r1 showing offline after it was stopped' \
  'the report lists the runner that stayed online'

# --- the passing build ran on the stopped runner ---------------------------------------------------
reset_gate '{"entries":[{"actor":"system","body":"Build #6 failed on r2 (exit 1)."},{"actor":"gate","body":"Gate `gate` did not pass: `build` failed."},{"actor":"system","body":"Build #7 passed on r1 (exit 0)."}],"hasMore":false,"nextAfter":10}'
run_gate
check_equals 1 "$status" 'a passing build on the stopped runner exits one'
check_contains "$(ls "$work/out"/rc1-*.md)" 'the passing build ran on r1' 'the report says so'

# --- rc1 inputs -------------------------------------------------------------------------------------
reset_gate
run_accept --rc1
check_equals 2 "$status" '--rc1 without a release manifest exits two'
check_matches "$out" '--release-manifest' 'it names the missing option'
run_accept --export "$work/export"
check_equals 2 "$status" '--export without --rc1 exits two'
reset_gate
OURO_ACCEPT_CONTAINER_RUNNER=''
run_gate
OURO_ACCEPT_CONTAINER_RUNNER=r2
check_equals 2 "$status" '--rc1 without a container runner exits two'
check_missing "$work/stub/calls" 'and calls nothing'

check_summary
