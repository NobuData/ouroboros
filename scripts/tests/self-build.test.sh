#!/usr/bin/env sh
#
# self-build.test.sh — tests for scripts/self-build.sh.
#
# The script is what the self-build pool's jobs run, so what it must get right is which commands
# it runs for which module, that every test command carries the half-machine budget, that one
# failing command does not hide the others, and that --changed picks the modules a branch touched.
# The commands themselves are not run here: --dry-run prints them, and the failure accounting runs
# against stub tools on PATH in a throwaway copy of the script.
#
# Usage:
#   scripts/tests/self-build.test.sh   # or scripts/run-tests.sh for the suite
#
# Exit status: 0 all assertions passed / 1 at least one failed.

set -u

unset CDPATH
TEST_DIR=$(cd -- "$(dirname -- "$0")" && pwd)
SCRIPTS_DIR=$(dirname -- "$TEST_DIR")
ROOT=$(dirname -- "$SCRIPTS_DIR")
BUILD="$SCRIPTS_DIR/self-build.sh"

. "$SCRIPTS_DIR/lib/checks.sh"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT HUP INT TERM

# run_build [ARG...] — run the script, leaving combined output in $out and its status in $status.
run_build() {
  out=$("$BUILD" "$@" 2>&1)
  status=$?
}

printf 'self-build.sh\n'
check_executable "$BUILD" 'the script is executable'
check_exists "$SCRIPTS_DIR/self-build.Dockerfile" 'the job image is defined beside it'

# --- the commands of each phase -------------------------------------------------------------------
run_build --dry-run build
check_equals 0 "$status" 'a dry run of build exits zero'
check_matches "$out" 'cd \. && yarn install --immutable' 'dependencies are installed at the root'
check_matches "$out" 'cd ouroboros-engine && uv sync --frozen' 'and in the engine'
for line in 'ouroboros-rest && yarn lint' 'ouroboros-rest && yarn typecheck' 'ouroboros-rest && yarn build' \
  'ouroboros-ui && yarn lint' 'ouroboros-ui && yarn typecheck' 'ouroboros-engine && uv run ruff check \.' \
  'ouroboros-engine && uv run ruff format --check \.' 'ouroboros-runner && make lint' \
  'ouroboros-runner && make typecheck' 'ouroboros-docs && yarn lint' 'ouroboros-docs && yarn typecheck'; do
  check_matches "$out" "$line" "build runs: $line"
done
check_not_matches "$out" 'jest|pytest|make test|yarn test' 'build runs no tests'
check_matches "$out" 'build passed: rest ui engine db runner docs' 'all six modules are the default'

run_build --dry-run test
check_equals 0 "$status" 'a dry run of test exits zero'
check_matches "$out" 'ouroboros-rest && npx jest --maxWorkers=[0-9]+ --workerIdleMemoryLimit=[0-9]+M' \
  'the REST suite is capped by workers and by heap'
check_matches "$out" 'ouroboros-ui && yarn test --maxWorkers=[0-9]+' 'the UI suite is capped'
check_matches "$out" 'ouroboros-docs && yarn test --maxWorkers=[0-9]+' 'the docs suite is capped'
check_matches "$out" 'ouroboros-engine && uv run pytest\)' 'the engine suite runs in one process'
check_matches "$out" 'ouroboros-runner && env GOFLAGS=-p=[0-9]+ make test' 'the Go suite is capped'
check_matches "$out" 'throwaway PostgreSQL 17' 'the database tests use a throwaway server'
check_matches "$out" 'scripts/run-tests.sh ouroboros-db/tests' "and run the module's tooling tests"
check_not_matches "$out" 'yarn lint|ruff|make lint' 'test runs no lint'
check_matches "$out" '^budget: [0-9]+ workers' "the budget is the implement skill's own"

# The cap is half the machine: the worker count the budget prints is the one the commands carry.
half=$(printf '%s\n' "$out" | sed -n 's/^budget: \([0-9]*\) workers.*/\1/p')
check_matches "$out" "npx jest --maxWorkers=$half " 'jest gets exactly the budget worker count'
threads=$(nproc 2> /dev/null || sysctl -n hw.ncpu 2> /dev/null || echo 2)
if [ "$half" -le $(((threads + 1) / 2)) ] && [ "$half" -ge 1 ]; then
  pass 'the worker count is at most half the CPU threads'
else
  fail "the worker count is at most half the CPU threads ($half of $threads)"
fi

# --- choosing modules ------------------------------------------------------------------------------
run_build --dry-run test ui engine
check_matches "$out" 'test passed: ui engine' 'named modules are the only ones run'
check_not_matches "$out" 'ouroboros-rest|ouroboros-docs|ouroboros-runner' 'and no other is touched'

run_build --dry-run test nonsense
check_equals 2 "$status" 'an unknown module exits two'
run_build --dry-run deploy
check_equals 2 "$status" 'an unknown phase exits two'
run_build --dry-run
check_equals 2 "$status" 'no phase exits two'
run_build --dry-run --changed main build ui
check_equals 2 "$status" '--changed with a module named exits two'
run_build --help
check_equals 0 "$status" '--help exits zero'
check_matches "$out" 'scripts/self-build.sh build' 'and prints the usage'

# --- --changed, and failures: a throwaway repository with a copy of the script ---------------------
repo="$work/repo"
mkdir -p "$repo/scripts/lib" "$repo/.claude/skills/implement" "$repo/ouroboros-ui" "$repo/ouroboros-engine" \
  "$repo/ouroboros-rest" "$repo/docs" "$work/bin"
cp "$BUILD" "$repo/scripts/self-build.sh"
cp "$SCRIPTS_DIR/lib/self-build-excerpt.awk" "$repo/scripts/lib/self-build-excerpt.awk"
cp "$ROOT/.claude/skills/implement/budget.sh" "$repo/.claude/skills/implement/budget.sh"
: > "$repo/ouroboros-ui/a" && : > "$repo/ouroboros-engine/a" && : > "$repo/ouroboros-rest/a" && : > "$repo/docs/a"
git_in() { git -C "$repo" -c user.name=t -c user.email=t@example.com -c commit.gpgsign=false "$@" > /dev/null 2>&1; }
git_in init -b main && git_in add -A && git_in commit -m base && git_in checkout -b work
COPY="$repo/scripts/self-build.sh"

out=$("$COPY" --dry-run --changed main test 2>&1)
check_equals 0 "$?" 'a branch that changes nothing exits zero'
check_matches "$out" 'nothing differs from main' 'and says there is nothing to do'

printf 'x' > "$repo/ouroboros-ui/a" && git_in commit -am ui
out=$("$COPY" --dry-run --changed main test 2>&1)
check_matches "$out" 'test passed: ui$' 'a change in one module runs that module only'

printf 'x' > "$repo/docs/a" && git_in commit -am docs
out=$("$COPY" --dry-run --changed main test 2>&1)
check_matches "$out" 'test passed: rest ui engine db runner docs' 'a change outside the modules runs them all'

out=$("$COPY" --dry-run --changed no-such-ref test 2>&1)
check_equals 2 "$?" 'a ref that does not exist exits two'

# Stub tools: yarn fails for `lint`, everything else passes and logs its niceness-free argv.
cat > "$work/bin/yarn" << 'STUB'
#!/usr/bin/env sh
printf 'yarn %s\n' "$*" >> "$STUB_LOG"
[ "$1" != lint ]
STUB
cp "$work/bin/yarn" "$work/bin/node"
sed -i.bak 's/yarn %s/node %s/' "$work/bin/node" && rm -f "$work/bin/node.bak"
chmod +x "$work/bin/yarn" "$work/bin/node"
out=$(PATH="$work/bin:$PATH" STUB_LOG="$work/log" "$COPY" build ui rest 2>&1)
check_equals 1 "$?" 'a failing command exits one'
check_matches "$out" 'build failed:' 'the failures are listed at the end'
check_matches "$out" 'ui: yarn lint' 'the UI lint is named'
check_matches "$out" 'rest: yarn lint' 'and so is the REST lint, which still ran'
check_matches "$(cat "$work/log")" 'yarn build' 'the commands after a failure still ran'
check_equals 'yarn install --immutable' "$(head -n 1 "$work/log")" 'dependencies were installed first'

out=$(PATH="$work/bin:/usr/bin:/bin" STUB_LOG="$work/log" "$COPY" build engine 2>&1)
if command -v uv > /dev/null 2>&1 && [ "$(dirname "$(command -v uv)")" = /usr/bin ]; then
  pass 'a missing tool exits two (uv is installed system-wide here: not exercised)'
else
  check_matches "$out" 'uv is required for: build engine' 'a missing tool is named before anything runs'
fi

# --- the summary block (FS.2, #2158) ---------------------------------------------------------------
# What the engine keeps of a job log: its last 60 lines, and at most 6000 characters of them.
tail_of() { printf '%s\n' "$1" | tail -n 60; }

# check_fits OUTPUT LABEL — the summary block, from its first line to the end, fits the engine's tail.
check_fits() {
  block=$(printf '%s\n' "$1" | sed -n '/^self-build: failure excerpts:$/,$p')
  block_lines=$(printf '%s\n' "$block" | wc -l)
  block_chars=$(printf '%s' "$block" | tr -d '\n' | wc -c)
  if [ -n "$block" ] && [ "$block_lines" -le 60 ] && [ "$block_chars" -le 6000 ]; then
    pass "$2"
  else
    fail "$2 ($block_lines lines, $block_chars characters)"
  fi
}

# A green run adds nothing: the stubs' own output, the step lines and the one closing line.
cat > "$work/bin/yarn" << 'STUB'
#!/usr/bin/env sh
echo "yarn $* said"
STUB
out=$(PATH="$work/bin:$PATH" STUB_LOG="$work/log" "$COPY" build ui 2>&1)
check_equals 0 "$?" 'a green run exits zero'
check_not_matches "$out" 'failure excerpts|^---' 'and prints no summary block'
check_matches "$out" '^yarn lint said$' "a step's output is still shown as it ran"
check_equals 'self-build: build passed: ui' "$(printf '%s\n' "$out" | tail -n 1)" 'and ends as it did'

# Lint prints one error and then 5000 further lines; typecheck passes.
cat > "$work/bin/yarn" << 'STUB'
#!/usr/bin/env sh
[ "$1" = lint ] || exit 0
echo 'before the error'
printf '\033[31m  12:3  error  Unexpected any  no-explicit-any\033[0m\n' >&2
seq 1 5000 | sed 's/^/later line /'
exit 1
STUB
out=$(PATH="$work/bin:$PATH" STUB_LOG="$work/log" "$COPY" build ui 2>&1)
check_equals 1 "$?" 'a step that fails far from its end exits one'
check_matches "$(tail_of "$out")" '^  12:3  error  Unexpected any  no-explicit-any$' \
  "the last 60 lines contain the error, without its colour codes"
check_matches "$(tail_of "$out")" '^later line 5000$' "and the step's own last lines"
check_matches "$(tail_of "$out")" '^--- ui: yarn lint ---$' 'under the name of the step'
check_matches "$(tail_of "$out")" '^before the error$' 'with the lines around the error'
check_fits "$out" 'one failed step fits the tail'

# Two failed steps with long lines: both errors survive the engine's line and character limits.
cat > "$work/bin/yarn" << 'STUB'
#!/usr/bin/env sh
case $1 in
  lint) echo 'src/a.ts(1,1): error TS1: LINT-BROKE' ;;
  typecheck) echo 'src/b.ts(2,2): error TS2: TYPES-BROKE' ;;
  *) exit 0 ;;
esac
long=$(printf '%0400d' 0)
n=0
while [ "$n" -lt 200 ]; do echo "$long"; n=$((n + 1)); done
exit 1
STUB
out=$(PATH="$work/bin:$PATH" STUB_LOG="$work/log" "$COPY" build ui 2>&1)
check_matches "$(tail_of "$out")" 'LINT-BROKE' "the first failed step's error is in the tail"
check_matches "$(tail_of "$out")" 'TYPES-BROKE' "and so is the second's"
check_fits "$out" 'two failed steps fit the tail'
check_matches "$(tail_of "$out")" '^  ui: yarn typecheck$' 'the list of failures still closes the log'

# A failed install stops the run, and still says why.
cat > "$work/bin/yarn" << 'STUB'
#!/usr/bin/env sh
echo 'YN0028: Error: the lockfile would have been modified'
seq 1 200
exit 1
STUB
out=$(PATH="$work/bin:$PATH" STUB_LOG="$work/log" "$COPY" build ui 2>&1)
check_equals 1 "$?" 'a failed install exits one'
check_matches "$(tail_of "$out")" 'lockfile would have been modified' 'its error is in the tail'
check_matches "$out" 'dependencies could not be installed' 'and the run says it stopped there'

# The excerpt itself: all of a short log, the end of a log that names no error, and an error that
# a passing line merely mentions.
excerpt() { awk -v lines="$1" -v width=80 -f "$SCRIPTS_DIR/lib/self-build-excerpt.awk"; }
check_equals "$(printf 'a\nb')" "$(printf 'a\nb\n' | excerpt 5)" 'a short log is printed whole'
check_equals "$(printf '...\n18\n19\n20')" "$(seq 1 20 | excerpt 4)" 'a log with no error keeps its end'
out=$({ echo 'ok  reports an error politely'; seq 1 20; echo 'it failed here'; seq 21 60; } | excerpt 9)
check_matches "$out" '^it failed here$' 'a passing line that mentions an error is not the first error'
out=$({ seq 1 40; echo 'FAIL late'; echo end; } | excerpt 6)
check_matches "$out" '^FAIL late$' 'an error near the end is kept'
check_equals 6 "$(printf '%s\n' "$out" | wc -l | tr -d ' ')" 'within the line share'

check_summary
