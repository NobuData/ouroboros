#!/usr/bin/env sh
#
# e2e-run.test.sh — unit tests for tests/e2e/scripts/run.sh's handling of a kept stack (#2092).
#
# With --keep the script settles the stack for the next leg instead of tearing it down: it
# waits out any `docker compose` call the suite left running, brings the stack back to the
# configuration it came up in, and recreates `ui` into `rest`'s current namespace. Everything
# runs against stubs first on PATH — `docker`, `yarn`, `pgrep` and `sleep` — which log what they
# were asked, in order, to one file, so the tests can say what happened and when.
#
# Usage:
#   scripts/tests/e2e-run.test.sh   # or scripts/run-tests.sh for the whole suite
#
# Exit status: 0 all assertions passed / 1 at least one failed.

set -u

unset CDPATH
TEST_DIR=$(cd -- "$(dirname -- "$0")" && pwd)
SCRIPTS_DIR=$(dirname -- "$TEST_DIR")
ROOT=$(dirname -- "$SCRIPTS_DIR")
RUN="$ROOT/tests/e2e/scripts/run.sh"

. "$SCRIPTS_DIR/lib/checks.sh"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT HUP INT TERM
mkdir -p "$work/bin"

# The stub docker: every call is logged. The settling `up` (the one with --no-build) fails
# when $STUB_DIR/settle-fails exists; every other call succeeds.
cat > "$work/bin/docker" << 'STUB'
#!/usr/bin/env sh
printf 'docker %s\n' "$*" >> "$STUB_DIR/calls"
case " $* " in
  *' up '*'--no-build'*) [ ! -e "$STUB_DIR/settle-fails" ] || exit 1 ;;
esac
exit 0
STUB

# The stub yarn: the suite exits with the status in $STUB_DIR/suite.
cat > "$work/bin/yarn" << 'STUB'
#!/usr/bin/env sh
printf 'yarn %s\n' "$*" >> "$STUB_DIR/calls"
exit "$(cat "$STUB_DIR/suite")"
STUB

# The stub pgrep: a compose call is in flight while $STUB_DIR/in-flight counts down above zero.
cat > "$work/bin/pgrep" << 'STUB'
#!/usr/bin/env sh
printf 'pgrep %s\n' "$*" >> "$STUB_DIR/calls"
left=$(cat "$STUB_DIR/in-flight")
[ "$left" -gt 0 ] || exit 1
printf '%s' "$((left - 1))" > "$STUB_DIR/in-flight"
exit 0
STUB

# The stub sleep: logged, and instant.
cat > "$work/bin/sleep" << 'STUB'
#!/usr/bin/env sh
printf 'sleep %s\n' "$*" >> "$STUB_DIR/calls"
STUB

chmod +x "$work/bin/docker" "$work/bin/yarn" "$work/bin/pgrep" "$work/bin/sleep"

# run_e2e SUITE IN_FLIGHT [ARG...] — one run of run.sh: the suite exits SUITE, and a compose call
# is in flight for the first IN_FLIGHT looks. Combined output in $out, status in $status, the
# ordered call log in $calls.
run_e2e() {
  rm -rf "$work/stub"
  mkdir -p "$work/stub"
  printf '%s' "$1" > "$work/stub/suite"
  printf '%s' "$2" > "$work/stub/in-flight"
  : > "$work/stub/calls"
  shift 2
  out=$(PATH="$work/bin:$PATH" STUB_DIR="$work/stub" "$RUN" "$@" 2>&1)
  status=$?
  calls=$(cat "$work/stub/calls")
}

# line_of PATTERN — the line number of the first call matching PATTERN, or 0.
line_of() {
  printf '%s\n' "$calls" | grep -n -e "$1" | head -n 1 | cut -d: -f1 | grep . || printf '0'
}

printf '\ntests/e2e/scripts/run.sh — a kept stack (#2092)\n\n'

printf 'A kept stack is settled after the suite\n'

run_e2e 1 3 --keep
check_equals 1 "$status" "the suite's own status is what the script exits with"
check_matches "$out" 'settling the stack for the next leg' 'it says it is settling'
check_matches "$calls" 'pgrep -f docker-compose\\\.e2e\\\.yml' 'it looks for a compose call on the e2e files'
check_equals 3 "$(printf '%s\n' "$calls" | grep -c '^sleep 1$')" 'it waits while one is in flight, and no longer'
check_matches "$calls" 'up --no-build --wait --wait-timeout 300 -d$' 'it brings the stack back up as it came up, without building'
check_matches "$calls" 'up --no-build --wait --wait-timeout 300 -d --force-recreate --no-deps ui$' \
  'it recreates ui into the namespace rest owns now'
check_not_matches "$calls" ' down ' 'and it leaves the stack up'

last_wait=$(printf '%s\n' "$calls" | grep -n '^pgrep' | tail -n 1 | cut -d: -f1)
suite=$(line_of '^yarn playwright test')
settle_up=$(line_of 'up --no-build --wait --wait-timeout 300 -d$')
ui=$(line_of '--force-recreate --no-deps ui')
check_equals 1 "$([ "$suite" -lt "$last_wait" ] && echo 1 || echo 0)" 'the settle starts after the suite'
check_equals 1 "$([ "$last_wait" -lt "$settle_up" ] && echo 1 || echo 0)" \
  'the stack is brought up only once nothing is in flight'
check_equals 1 "$([ "$settle_up" -lt "$ui" ] && echo 1 || echo 0)" 'ui is recreated after rest is back'

run_e2e 0 0 --keep
check_equals 0 "$status" 'a passing suite on a stack that settles exits zero'
check_not_matches "$calls" '^sleep' 'nothing in flight is nothing waited for'

printf '\nA call that never finishes does not hold the script forever\n'

run_e2e 0 1000 --keep
check_equals 0 "$status" 'it settles anyway'
check_equals 120 "$(printf '%s\n' "$calls" | grep -c '^sleep 1$')" 'after two minutes of waiting'
check_matches "$out" 'still running after 120s; settling anyway' 'and says so'

printf '\nA stack that does not settle is a stack failure\n'

run_e2e_failing_settle() {
  rm -rf "$work/stub"
  mkdir -p "$work/stub"
  printf '0' > "$work/stub/suite"
  printf '0' > "$work/stub/in-flight"
  : > "$work/stub/settle-fails"
  : > "$work/stub/calls"
  out=$(PATH="$work/bin:$PATH" STUB_DIR="$work/stub" "$RUN" --keep 2>&1)
  status=$?
  calls=$(cat "$work/stub/calls")
}
run_e2e_failing_settle
check_equals 2 "$status" 'it exits two'
check_matches "$out" 'did not become healthy again' 'naming what went wrong'
check_matches "$calls" 'profile full ps$' 'and printing what each service reported'
check_not_matches "$calls" '--force-recreate --no-deps ui' 'ui is not recreated against a rest that is not back'

printf '\nA stack that is not kept is not settled\n'

run_e2e 1 3
check_equals 1 "$status" "the suite's status is the exit status"
check_not_matches "$calls" '^pgrep' 'nothing is waited for'
check_not_matches "$calls" '--no-build' 'nothing is brought back up'
check_matches "$calls" 'profile full down --remove-orphans' 'the stack is torn down'

printf '\nUsage\n'

out=$("$RUN" --help 2>&1)
status=$?
check_equals 0 "$status" '--help exits zero'
check_matches "$out" 'Exit status:' '--help prints the whole header, through the exit statuses'

check_summary
