#!/usr/bin/env sh
#
# skill-chain-acceptance.test.sh — integration tests for scripts/skill-chain-acceptance.sh.
#
# The script follows `implement` → `code-review` → `fix-code` on a deployment through its REST API
# and writes what it read into a report. These tests put a stub `curl` first on PATH — a shell
# script that answers each route from canned JSON and logs what it was asked — so they cover the
# script's own decisions without a deployment: that a refused deployment stops before anything is
# queued, that the chain is followed run by run from each terminal's line, what counts as shown
# and what does not, how a person's actions are found, classed and counted, and that the session
# never reaches argv, the output or the report.
#
# Usage:
#   scripts/tests/skill-chain-acceptance.test.sh   # or scripts/run-tests.sh for the suite
#
# Exit status: 0 all assertions passed / 1 at least one failed.

set -u

unset CDPATH
TEST_DIR=$(cd -- "$(dirname -- "$0")" && pwd)
SCRIPTS_DIR=$(dirname -- "$TEST_DIR")
ACCEPT="$SCRIPTS_DIR/skill-chain-acceptance.sh"

. "$SCRIPTS_DIR/lib/checks.sh"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT HUP INT TERM
mkdir -p "$work/bin"

SESSION='session-value-that-must-not-leak'

# The stub curl. It records each call as "METHOD PATH" in $STUB_DIR/calls, every argument in
# $STUB_DIR/argv, the config file it was handed in $STUB_DIR/config and each request body in
# $STUB_DIR/bodies. The chain it plays is four runs on pull request #31: r1 `implement` (opens it),
# r2 `code-review` (two findings), r3 `fix-code` (pushes), r4 `code-review` (nothing left, so it
# queues nothing). A file the test leaves in $STUB_DIR changes the story:
#   disabled      live runs are off             no-pool     no pool is the default
#   offline       the pool's runner is offline  release     the release GET /api/v1 reports
#   failed        r1 fails, no pull request     no-chain    r1's terminal queues nothing
#   no-findings   r2 finds only nits            wrong-pool  r3's build ran on another pool
#   no-merge      nobody merges                 control     a person paused r3
#   decision      a decision on r3 was answered by a person
#   merged-later  the pull request reads open for as many reads as the file's number, then merged:
#                 a person merged it on the host and the pull-request sweep mirrored it (#2159)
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
has() { [ -e "$STUB_DIR/$1" ]; }
code=200
pr=aaaaaaaa-0000-4000-8000-000000000031

# summary N WORKFLOW STATUS PR_NUMBER — one run's summary.
summary() {
  printf '{"id":"r%s","issueNumber":7,"issueTitle":"Add a health line","workflowTag":"%s","status":"%s","prNumber":%s,"origin":"live","finishedAt":"2026-12-21T10:0%s:00.000Z"}' \
    "$1" "$2" "$3" "$4" "$1"
}
# run N WORKFLOW STATUS PR_NUMBER CENTS SECONDS POOL — one run's page, with a build and a test stage.
run() {
  printf '{"run":%s,"timeline":{"stages":[{"build":null},{"build":{"jobId":"j%s1","jobNumber":%s1,"phase":"succeeded","pool":"%s","runnerName":"sb-1"}},{"build":{"jobId":"j%s2","jobNumber":%s2,"phase":"succeeded","pool":"%s","runnerName":"sb-1"}}]},"resources":{"cost":{"costCents":"%s","unpricedEvents":0},"wallClock":{"elapsedSeconds":%s}}}' \
    "$(summary "$1" "$2" "$3" "$4")" "$1" "$1" "$7" "$1" "$1" "$7" "$5" "$6"
}
# chained WORKFLOW — a transcript whose terminal queued WORKFLOW.
chained() {
  printf '{"entries":[{"seq":1,"ts":"2026-12-21T10:00:30.000Z","actor":"model","body":"…"},{"seq":2,"ts":"2026-12-21T10:01:00.000Z","actor":"system","body":"Queued it.","payload":{"chain":{"terminal":"publish","workflow":"%s","outcome":"queued"}}}],"hasMore":false,"nextAfter":2}' "$1"
}
quiet='{"entries":[{"seq":1,"ts":"2026-12-21T10:00:30.000Z","actor":"model","body":"…"}],"hasMore":false,"nextAfter":1}'

r1_status=review r1_pr=31
if has failed; then r1_status=failed r1_pr=null; fi
case "$method $path" in
  'GET /api/v1/loop/capabilities')
    if has disabled; then body='{"deploymentEnabled":false}'; else body='{"deploymentEnabled":true}'; fi ;;
  'GET /api/v1') body="{\"service\":\"ouroboros-rest\",\"version\":\"0.310.0\",\"release\":\"$(cat "$STUB_DIR/release" 2> /dev/null || printf unreleased)\"}" ;;
  'GET /api/v1/farm/pools')
    default=true
    ! has no-pool || default=false
    body="[{\"name\":\"other\",\"isDefault\":false,\"enabled\":true},{\"name\":\"self-build\",\"isDefault\":$default,\"enabled\":true,\"executor\":\"container\",\"image\":\"registry.example/ouroboros-self-build:1\",\"maxConcurrency\":1,\"defaultCommand\":null}]" ;;
  'GET /api/v1/farm')
    status=online
    ! has offline || status=offline
    body="{\"runners\":[{\"name\":\"sb-1\",\"hostname\":\"build-a\",\"arch\":\"linux/x86_64\",\"pool\":\"self-build\",\"agentVersion\":\"1.5.0\",\"status\":\"$status\",\"capabilities\":{\"cpus\":16,\"memory_mb\":32000}},{\"name\":\"x-1\",\"hostname\":\"build-x\",\"arch\":\"linux/arm64\",\"pool\":\"other\",\"agentVersion\":\"1.5.0\",\"status\":\"online\"}]}" ;;
  'POST /api/v1/backlog/queue') code=201; body='{"items":[],"estMinutes":3}' ;;
  'GET /api/v1/queue?limit=100') body='{"items":[{"id":"q1","issueNumber":7,"confirmedAt":null,"waiting":null}]}' ;;
  'POST /api/v1/queue/q1/confirm') body='{}' ;;
  'GET /api/v1/runs?status=active&limit=100') body='{"items":[]}' ;;
  'GET /api/v1/runs?status=terminal&limit=100')
    if has listed; then body="{\"items\":[$(summary 1 implement "$r1_status" "$r1_pr")]}"; else body='{"items":[]}'; fi
    : > "$STUB_DIR/listed" ;;
  'GET /api/v1/runs/r1') body=$(run 1 implement "$r1_status" "$r1_pr" 41.50 600 self-build) ;;
  'GET /api/v1/runs/r2') body=$(run 2 code-review review null 9.25 120 self-build | sed 's/"stages":\[.*\]},"res/"stages":[]},"res/') ;;
  'GET /api/v1/runs/r3')
    pool=self-build
    ! has wrong-pool || pool=other
    body=$(run 3 fix-code review null 20 300 "$pool") ;;
  'GET /api/v1/runs/r4') body=$(run 4 code-review review null 5.25 90 self-build | sed 's/"stages":\[.*\]},"res/"stages":[]},"res/') ;;
  'GET /api/v1/runs/r1/events?after=0&limit=500')
    if has no-chain || has failed; then body=$quiet; else body=$(chained code-review); fi ;;
  'GET /api/v1/runs/r2/events?after=0&limit=500')
    if has no-findings; then body=$quiet; else body=$(chained fix-code); fi ;;
  'GET /api/v1/runs/r3/events?after=0&limit=500') body=$(chained code-review) ;;
  'GET /api/v1/runs/r4/events?after=0&limit=500') body=$quiet ;;
  'GET /api/v1/runs/r3/controls')
    if has control; then body='{"controls":[{"id":"c1","runId":"r3","kind":"pause","requestedBy":"u-kay","requestedAt":"2026-12-21T10:02:30.000Z"}]}'; else body='{"controls":[]}'; fi ;;
  'GET /api/v1/runs/'*'/controls') body='{"controls":[]}' ;;
  'GET /api/v1/pull-requests?runId=r1')
    body="{\"items\":[{\"id\":\"$pr\",\"number\":31,\"url\":\"https://github.com/NobuData/ouroboros/pull/31\"}]}" ;;
  "GET /api/v1/pull-requests/$pr")
    merged='"2026-12-21T10:30:00.000Z"' state=merged by='"kay"'
    if has no-merge; then merged=null state=open by=null; fi
    if has merged-later; then
      left=$(cat "$STUB_DIR/merged-later")
      if [ "${left:-0}" -gt 0 ]; then
        printf '%s' $((left - 1)) > "$STUB_DIR/merged-later"
        merged=null state=open by=null
      fi
    fi
    review='{"id":"r2","workflowTag":"code-review","kind":"review","findings":{"critical":1,"suggestion":1,"nit":0},"fixes":null,"pushed":null,"finishedAt":"2026-12-21T10:02:00.000Z"}'
    rest=',{"id":"r3","workflowTag":"fix-code","kind":"fix","findings":null,"fixes":{"fixed":2,"declined":0,"needsPerson":0,"untrusted":0},"pushed":true,"finishedAt":"2026-12-21T10:03:00.000Z"},{"id":"r4","workflowTag":"code-review","kind":"review","findings":{"critical":0,"suggestion":0,"nit":0},"fixes":null,"pushed":null,"finishedAt":"2026-12-21T10:04:00.000Z"}'
    if has no-findings; then
      review='{"id":"r2","workflowTag":"code-review","kind":"review","findings":{"critical":0,"suggestion":0,"nit":2},"fixes":null,"pushed":null,"finishedAt":"2026-12-21T10:02:00.000Z"}'
      rest=''
    fi
    has no-chain && runs='' || runs="$review$rest"
    body="{\"pullRequest\":{\"id\":\"$pr\",\"number\":31,\"url\":\"https://github.com/NobuData/ouroboros/pull/31\",\"state\":\"$state\",\"draft\":false,\"headBranch\":\"ouro/run-7-1\",\"mergedAt\":$merged,\"mergedBy\":$by},\"runs\":[$runs]}" ;;
  'GET /api/v1/inbox')
    if has decision; then body='{"items":[{"id":"d1","shortId":"NY-12","kindId":"fix_needs_person","question":"Apply it?","createdAt":"2026-12-21T10:02:40.000Z","refs":[{"type":"run","id":"r3","label":"loop","href":"/runs/r3"}]},{"id":"d2","shortId":"NY-13","kindId":"other","refs":[{"type":"run","id":"zz","label":"loop","href":"/runs/zz"}]}],"snoozed":[]}'; else body='{"items":[],"snoozed":[]}'; fi ;;
  'GET /api/v1/inbox/resolved?day='*)
    if has decision; then body='{"rows":[{"itemId":"d1","kindId":"fix_needs_person","verdict":"Apply","actor":{"id":"u-kay","name":"Kay"},"resolvedAt":"2026-12-21T10:02:50.000Z"},{"itemId":"d2","verdict":"No","actor":{"id":"u-kay","name":"Kay"},"resolvedAt":"2026-12-21T10:02:55.000Z"}]}'; else body='{"rows":[]}'; fi ;;
  *) code=404; body='{"code":"not_found"}' ;;
esac
printf '%s' "$body" > "$out"
printf '%s' "$code"
STUB
chmod +x "$work/bin/curl"

# reset_stub [FLAG...] — fresh stub state for one run of the script, with the named story flags
# and no answers on the terminal.
reset_stub() {
  rm -rf "$work/stub" "$work/out"
  mkdir -p "$work/stub"
  : > "$work/tty"
  for flag in "$@"; do : > "$work/stub/$flag"; done
}

# run_chain [ARG...] — run the script against the stub, leaving combined output in $out, the exit
# status in $status and the report's path (or nothing) in $report.
run_chain() {
  out=$(PATH="$work/bin:$PATH" STUB_DIR="$work/stub" OURO_ACCEPT_URL=http://rest.test \
    OURO_ACCEPT_ORIGIN=https://app.test OURO_ACCEPT_SESSION=$SESSION OURO_ACCEPT_ISSUE_ID=issue-1 \
    OURO_ACCEPT_ISSUE_NUMBER=7 OURO_ACCEPT_TTY="$work/tty" \
    "$ACCEPT" --out "$work/out" --poll 1 --timeout 30 --chain-timeout 60 --merge-timeout 2 "$@" 2>&1)
  status=$?
  report=$(ls "$work/out"/skill-workflows-*.md 2> /dev/null | head -n 1)
}

printf 'skill-chain-acceptance.sh\n'
check_executable "$ACCEPT" 'the script is executable'

# --- the whole chain, merged, with nothing but policy actions ------------------------------------
reset_stub
run_chain
check_equals 0 "$status" 'a chain that ran in order and was merged exits zero'
check_exists "${report:-$work/out/none}" 'the dated report is written'
check_equals 'GET /api/v1/loop/capabilities' "$(head -n 1 "$work/stub/calls")" \
  'the deployment is asked first'
check_matches "$(tr '\n' ' ' < "$work/stub/calls")" \
  'farm/pools .*backlog/queue .*queue/q1/confirm .*runs/r1 .*runs/r2 .*runs/r3 .*runs/r4 ' \
  'it checks the pool, queues, confirms, then follows the four runs in order'
check_contains "$work/stub/bodies" '"workflow":"implement"' 'the issue is queued with implement'
check_contains "$work/stub/config" "$SESSION" 'the session reaches curl through its config file'
check_not_matches "$(cat "$work/stub/argv")" "$SESSION" 'the session never reaches argv'
check_not_matches "$out" "$SESSION" 'the session is not printed'
check_not_matches "$(cat "$report")" "$SESSION" 'the session is not in the report'
check_contains "$report" '✅ the chain ran in order' 'the report says the chain was shown'
check_contains "$report" 'Nothing — every step was shown' 'and that nothing is missing'
check_contains "$report" '\[`r2`\]\(https://app.test/runs/r2\)' 'each run is linked on the app'
check_contains "$report" '\| 2 \| `code-review` .* the chain, from run 1 .* 1 critical · 1 suggestion · 0 nit' \
  'the review is shown as started by the chain, with its findings'
check_contains "$report" '\| 3 \| `fix-code` .* the chain, from run 2 .*#31 succeeded on sb-1 \(self-build\).* 2 fixed .* pushed' \
  'the fix round is shown with its builds and what it pushed'
check_contains "$report" '\| 1 \| `implement` .* a person, from the queue .* opened pull request #31' \
  'implement is shown as started by a person'
check_contains "$report" 'run 4 queued nothing further' 'the report says where the chain ended'
check_contains "$report" 'Cost, all runs \| \$0\.7600' 'the cost is the sum of the four runs'
check_contains "$report" 'Run time, all runs \| 1110 s' 'the run time is the sum of the four runs'
check_contains "$report" 'Merged \| 2026-12-21T10:30:00.000Z by kay' 'the merge is recorded'
check_contains "$report" '^3 actions: 3 required by policy, 0 friction' 'three policy actions are counted'
check_contains "$report" 'Queued issue #7 with `implement` \| Required by policy' 'queueing is one of them'
check_contains "$report" 'Confirmed the queue item for a live run' 'confirming is one of them'
check_contains "$report" 'Merged pull request #31 \| Required by policy' 'merging is one of them'
check_contains "$report" '\| sb-1 \| build-a \| linux/x86_64 \| 1.5.0 \| online \| 16 CPUs · 32000 MiB \|' \
  "the pool's runner is listed with its machine"
check_absent "$report" 'x-1' "a runner of another pool is not listed"
check_contains "$report" 'registry.example/ouroboros-self-build:1' "the pool's job image is recorded"
check_contains "$report" 'not recorded — the stack does not run a stack release' \
  'without a manifest the commit is left to the notes'
check_absent "$report" '\{\{' 'no placeholder is left unfilled'

# --- a release manifest ---------------------------------------------------------------------------
cat > "$work/release.json" << 'JSON'
{"version":"v0.2.0","commit":"4e574e92aaaa","images":{"rest":{"image":"registry.example/ouroboros-rest","tags":["0.310.0"],"moduleVersion":"0.310.0","digest":"sha256:abc"}}}
JSON
reset_stub
printf 'v0.2.0' > "$work/stub/release"
run_chain --release-manifest "$work/release.json"
check_equals 0 "$status" 'a deployment running the manifest release is accepted'
check_contains "$report" '`4e574e92aaaa`' "the manifest's commit is recorded"
check_contains "$report" 'registry.example/ouroboros-rest:0.310.0' "and each image's tag"

reset_stub
run_chain --release-manifest "$work/release.json"
check_equals 2 "$status" 'a deployment running another release is refused'
check_not_matches "$(cat "$work/stub/calls")" 'backlog/queue' 'before anything is queued'

# --- refusals: nothing is queued ------------------------------------------------------------------
for flag in disabled no-pool offline; do
  reset_stub "$flag"
  run_chain
  check_equals 2 "$status" "a deployment that is $flag exits two"
  check_not_matches "$(cat "$work/stub/calls")" 'backlog/queue' "and nothing is queued ($flag)"
done
check_matches "$out" 'no runner is online in the default pool self-build' 'an empty pool is named'

out=$(PATH="$work/bin:$PATH" OURO_ACCEPT_ISSUE_ID=issue-1 OURO_ACCEPT_ISSUE_NUMBER=7 "$ACCEPT" 2>&1)
check_equals 2 "$?" 'a missing session exits two'
reset_stub
run_chain --bogus
check_equals 2 "$status" 'an unknown argument exits two'

# --- what is not shown ----------------------------------------------------------------------------
reset_stub failed
run_chain
check_equals 1 "$status" 'an implement run that fails exits one'
check_contains "${report:-$work/out/none}" '`implement` did not open a pull request' 'and the report says so'

reset_stub no-chain
run_chain
check_equals 1 "$status" 'a terminal that queues nothing exits one'
check_contains "$report" 'no `code-review` run finished with a review' 'the missing review is named'
check_not_matches "$(cat "$work/stub/calls")" 'runs/r2' 'and no later run is read'

reset_stub no-findings
run_chain
check_equals 1 "$status" 'a review with nothing to fix exits one'
check_contains "$report" 'no `fix-code` run finished on the pull request' 'the missing fix round is named'
check_contains "$report" 'run 2 queued nothing further' 'and the chain is shown to end at the review'

reset_stub wrong-pool
run_chain
check_equals 1 "$status" 'a fix build on another pool exits one'
check_contains "$report" "\`fix-code\`'s build and tests did not all pass on the self-build pool" \
  'and the report names it'

reset_stub no-merge
run_chain
check_equals 1 "$status" 'a pull request nobody merges exits one'
check_contains "$report" 'the script stopped waiting for the pull request to be merged' 'the wait is named'
check_contains "$report" 'the pull request was not merged' 'and so is the missing merge'
check_contains "$report" '^2 actions: 2 required by policy' 'only queueing and confirming are counted'

# --- a merge made on the host, mirrored by the pull-request sweep (#2159) -------------------------
# Three reads come before the merge wait; the fourth, the wait's first, still sees it open. The
# sweep then mirrors the host's merge, and the wait's next poll sees mergedAt.
reset_stub merged-later
printf '4' > "$work/stub/merged-later"
run_chain --merge-timeout 10
check_equals 0 "$status" 'a host-side merge mirrored while the script waits exits zero'
check_matches "$out" 'the pull request is merged' 'the wait ends on the merge'
check_equals 5 "$(grep -c "pull-requests/aaaaaaaa" "$work/stub/calls")" \
  'the wait polled again after the pull request still read open'
check_contains "$report" 'Merged \| 2026-12-21T10:30:00.000Z by kay' 'and the merge is recorded'

# --- a person's actions: found, classed, counted --------------------------------------------------
reset_stub control decision
printf '%s\n' f 2200 p 'marked the draft ready for review' p '' > "$work/tty"
run_chain
check_equals 0 "$status" 'friction with an issue, and policy actions, exit zero'
check_contains "$report" 'Run control `pause` on `fix-code` \(run 3\) \| Friction \| #2200' \
  'the run control is friction, with its issue'
check_contains "$report" 'Kay \| Answered decision NY-12 \(`fix_needs_person`\): Apply \| Required by policy' \
  'the answered decision is classed by the operator'
check_absent "$report" 'NY-13' 'a decision on another run is not listed'
check_contains "$report" 'marked the draft ready for review \| Required by policy' \
  'an action the script could not see is added'
check_contains "$report" '^6 actions: 5 required by policy, 1 friction' 'the count covers all six'

reset_stub control
printf '%s\n' f '' '' > "$work/tty"
run_chain
check_equals 1 "$status" 'friction with no issue filed exits one'
check_contains "$report" 'a friction action has no issue filed: Run control `pause`' 'and the report names it'

reset_stub control
run_chain --no-prompt
check_equals 1 "$status" 'an unclassed action exits one'
check_contains "$report" 'an action is not classed as policy or friction' 'and the report names it'
check_contains "$report" '1 not classed' 'and counts it'

check_summary
