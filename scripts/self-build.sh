#!/usr/bin/env sh
#
# self-build.sh — build and unit-test this repository on a build-farm runner (FQ.6, #2119).
#
# The command the self-build pool runs: the `build` and `test` nodes of the `implement` and
# `fix-code` workflows name it, so a run on this repository is checked the way a person following
# the `implement` skill checks it — the same per-module commands, one at a time, and every test
# run capped at half the machine's CPU threads and half its RAM. The cap is the skill's own
# .claude/skills/implement/budget.sh, sourced here, so the two cannot drift apart.
#
# Usage:
#   scripts/self-build.sh build [MODULE...]   # install, lint, typecheck and build
#   scripts/self-build.sh test [MODULE...]    # unit tests, under the half-machine budget
#   scripts/self-build.sh --changed REF build|test
#                                             # only the modules that differ from REF (a branch,
#                                             # tag or commit, e.g. origin/main)
#   scripts/self-build.sh --dry-run ...       # print the commands instead of running them
#
# MODULE is one of: rest ui engine db runner docs. With none named, all six are run, in that
# order. With --changed, a change outside every module's directory runs all six.
#
# What each phase runs, from the module's directory:
#
#   module   build                                          test
#   rest     yarn lint · yarn typecheck · yarn build        npx jest --maxWorkers=$HALF
#                                                             --workerIdleMemoryLimit=${HEAP_MB}M
#   ui       yarn lint · yarn typecheck                     yarn test --maxWorkers=$HALF
#   engine   uv run ruff check . · ruff format --check .    uv run pytest
#   db       —                                              tests/constraints.sql on a throwaway,
#                                                             freshly migrated PostgreSQL 17, then
#                                                             scripts/run-tests.sh ouroboros-db/tests
#   runner   make lint · make typecheck                     GOFLAGS=-p=$HALF make test
#   docs     yarn lint · yarn typecheck                     yarn test --maxWorkers=$HALF
#
# Dependencies are installed first, in either phase: `yarn install --immutable` at the root (and
# in ouroboros-docs, which has its own lockfile) and `uv sync --frozen` in the engine.
#
# The machine needs Node 24 with corepack, Python 3.12 with uv, Go 1.24 with golangci-lint and
# shellcheck, and — for `test db` — PostgreSQL 17's own programs (initdb, pg_ctl, psql) and
# Flyway, or Docker in their place. scripts/self-build.Dockerfile is an image with all of them.
#
# A red run ends with a summary block: an excerpt of each failed step — the lines around its first
# error and its last lines — and then the list of failures. The farm hands the agent only a log's
# last lines, so the block is sized to fit them for one or two failed steps (lib/self-build-excerpt.awk).
#
# Exit status:
#   0  every command passed
#   1  a command failed; the modules after it still ran, and the summary block names each failure
#   2  bad usage, or a tool the phase needs is missing

set -eu

unset CDPATH
SCRIPT_DIR=$(cd -- "$(dirname -- "$0")" && pwd)
ROOT=$(dirname -- "$SCRIPT_DIR")
MODULES='rest ui engine db runner docs'

say() { printf 'self-build: %s\n' "$*" >&2; }
die() { say "$*"; exit 2; }

dry=0
changed=''
while [ $# -gt 0 ]; do
  case $1 in
    --dry-run)
      dry=1
      shift
      ;;
    --changed)
      [ $# -ge 2 ] || die '--changed needs a branch, tag or commit to compare with'
      changed=$2
      shift 2
      ;;
    -h|--help)
      sed -n '2,/^$/s/^# \{0,1\}//p' "$0"
      exit 0
      ;;
    -*)
      die "unknown option: $1 (see --help)"
      ;;
    *)
      break
      ;;
  esac
done

[ $# -ge 1 ] || die 'name a phase: build or test (see --help)'
phase=$1
shift
case $phase in
  build|test) ;;
  *) die "unknown phase: $phase (expected build or test)" ;;
esac

# module_dir MODULE — the module's directory under the repository root.
module_dir() { printf 'ouroboros-%s' "$1"; }

# changed_modules REF — the modules whose directory differs from REF, in the usual order; all of
# them when a file outside every module's directory differs.
changed_modules() {
  files=$(git -C "$ROOT" diff --name-only "$1...HEAD") ||
    die "could not compare with $1 (is it fetched?)"
  picked=''
  for module in $MODULES; do
    if printf '%s\n' "$files" | grep -q "^$(module_dir "$module")/"; then
      picked="$picked $module"
    fi
  done
  outside=$(printf '%s\n' "$files" | grep -v -E '^ouroboros-(rest|ui|engine|db|runner|docs)/' || true)
  if [ -n "$outside" ]; then
    printf '%s' "$MODULES"
  else
    printf '%s' "${picked# }"
  fi
}

if [ -n "$changed" ]; then
  [ $# -eq 0 ] || die '--changed chooses the modules itself: name none'
  selected=$(changed_modules "$changed")
  [ -n "$selected" ] || { say "nothing differs from $changed: nothing to $phase"; exit 0; }
elif [ $# -gt 0 ]; then
  selected=$*
else
  selected=$MODULES
fi
for module in $selected; do
  case " $MODULES " in
    *" $module "*) ;;
    *) die "unknown module: $module (expected one of: $MODULES)" ;;
  esac
done

# The half-machine budget: HALF, HALF_MEM_MB, HEAP_MB, NODE_OPTIONS, GOMAXPROCS, GOMEMLIMIT.
# shellcheck source=../.claude/skills/implement/budget.sh
. "$ROOT/.claude/skills/implement/budget.sh"

failed=''

# Where each step's output is kept until the run ends, for the summary block.
logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT
trap 'exit 130' HUP INT TERM
excerpts=0

# The summary block's size. The engine keeps a job log's last 60 lines and 6000 characters
# (ouroboros-engine execution/checks.py), so the block stays under both with room for the list of
# failures: SUMMARY_LINES and SUMMARY_CHARS are shared between the failed steps, and one step takes
# at most SUMMARY_STEP_LINES.
SUMMARY_LINES=46
SUMMARY_CHARS=5000
SUMMARY_STEP_LINES=30

# keep_excerpt LABEL FILE — remember a failed step's output for the summary block.
keep_excerpt() {
  excerpts=$((excerpts + 1))
  printf '%s\n' "$1" > "$logs/$excerpts.label"
  cp "$2" "$logs/$excerpts.log"
}

# print_summary — an excerpt of every failed step that left output. Each gets an equal share, one
# line of which is its heading.
print_summary() {
  [ "$excerpts" -gt 0 ] || return 0
  share=$((SUMMARY_LINES / excerpts))
  [ "$share" -le "$SUMMARY_STEP_LINES" ] || share=$SUMMARY_STEP_LINES
  [ "$share" -ge 4 ] || share=4
  width=$((SUMMARY_CHARS / (excerpts * share)))
  [ "$width" -le 200 ] || width=200
  [ "$width" -ge 80 ] || width=80
  say 'failure excerpts:'
  n=1
  while [ "$n" -le "$excerpts" ]; do
    printf -- '--- %s ---\n' "$(cat "$logs/$n.label")" >&2
    awk -v lines=$((share - 1)) -v width="$width" -f "$SCRIPT_DIR/lib/self-build-excerpt.awk" \
      "$logs/$n.log" >&2
    n=$((n + 1))
  done
}

# step MODULE DIR COMMAND... — run one command from DIR (relative to the root), niced, and record
# a failure under MODULE without stopping: one run reports every module, not only the first.
step() {
  step_module=$1
  step_dir=$2
  shift 2
  say "[$step_module] (cd $step_dir && $*)"
  [ "$dry" = 0 ] || return 0
  # The output is shown as it arrives and kept as well; a pipe hides the command's status, so
  # the status goes to a file.
  { step_status=0
    (cd "$ROOT/$step_dir" && nice -n 10 "$@") 2>&1 || step_status=$?
    echo "$step_status" > "$logs/status"
  } | tee "$logs/step.log"
  if [ "$(cat "$logs/status")" != 0 ]; then
    say "[$step_module] FAILED: $*"
    keep_excerpt "$step_module: $*" "$logs/step.log"
    failed="$failed
  $step_module: $*"
    return 1
  fi
}

# need TOOL... — stop before anything runs when a tool the selected work uses is missing.
need() {
  [ "$dry" = 0 ] || return 0
  for tool in "$@"; do
    command -v "$tool" > /dev/null 2>&1 || die "$tool is required for: $phase $selected"
  done
}

# selects MODULE... — whether any of the named modules is selected.
selects() {
  for wanted in "$@"; do
    case " $selected " in *" $wanted "*) return 0 ;; esac
  done
  return 1
}

# --- what the selected work needs ---------------------------------------------------------------
! selects rest ui db docs || need node yarn
! selects engine || need uv
! selects runner || need go make
if selects runner && [ "$phase" = build ]; then need golangci-lint shellcheck; fi
db_runner=''
if selects db && [ "$phase" = test ]; then
  if command -v initdb > /dev/null 2>&1 && command -v pg_ctl > /dev/null 2>&1 &&
    command -v psql > /dev/null 2>&1; then
    db_runner=local
  elif command -v docker > /dev/null 2>&1; then
    db_runner=docker
  elif [ "$dry" = 1 ]; then
    db_runner=local
  else
    die 'test db needs PostgreSQL 17 (initdb, pg_ctl, psql) or docker'
  fi
fi

# --- dependencies -------------------------------------------------------------------------------
installed=1
if selects rest ui db; then step install . yarn install --immutable || installed=0; fi
if selects docs; then step install ouroboros-docs yarn install --immutable || installed=0; fi
if selects engine; then step install ouroboros-engine uv sync --frozen || installed=0; fi
if [ "$installed" = 0 ]; then
  print_summary
  say "dependencies could not be installed:$failed"
  exit 1
fi

# --- the database tests: a throwaway PostgreSQL 17, migrated, then asserted ----------------------

# free_port — a TCP port nothing listens on, so a database another job started is never reused.
free_port() {
  node -e '
    const s = require("net").createServer();
    s.listen(0, "127.0.0.1", () => { process.stdout.write(String(s.address().port)); s.close(); });
  '
}

# db_tests — start the throwaway server (local programs, or a container held to half the
# machine), migrate it, run tests/constraints.sql, stop it, then run the module's tooling tests.
db_tests() {
  if [ "$dry" = 1 ]; then
    say '[db] start a throwaway PostgreSQL 17, then ouroboros-db/scripts/migrate'
    say '[db] psql -v ON_ERROR_STOP=1 -f ouroboros-db/tests/constraints.sql'
    step db . scripts/run-tests.sh ouroboros-db/tests
    return 0
  fi
  need node
  db_port=$(free_port)
  db_work=$(mktemp -d)
  OURO_DB_HOST=127.0.0.1 OURO_DB_PORT=$db_port OURO_DB_NAME=ouroboros OURO_DB_USER=ouroboros
  OURO_DB_PASSWORD=ouroboros OURO_DB_SCHEMA=ouroboros PGPASSWORD=ouroboros
  export OURO_DB_HOST OURO_DB_PORT OURO_DB_NAME OURO_DB_USER OURO_DB_PASSWORD OURO_DB_SCHEMA PGPASSWORD
  db_ok=1
  if [ "$db_runner" = local ]; then
    [ "$(id -u)" != 0 ] || die 'PostgreSQL does not run as root: run the job as another user'
    printf '%s\n' "$PGPASSWORD" > "$db_work/pw"
    # UTF-8 whatever the job's locale is: the tests store characters outside ASCII.
    step db . initdb -D "$db_work/data" -U "$OURO_DB_USER" --auth=scram-sha-256 \
      --pwfile="$db_work/pw" --encoding=UTF8 --locale=C --locale-provider=builtin \
      --builtin-locale=C.UTF-8 || db_ok=0
    [ "$db_ok" = 0 ] || step db . pg_ctl -D "$db_work/data" -l "$db_work/log" -w \
      -o "-p $db_port -c listen_addresses=127.0.0.1 -c unix_socket_directories=$db_work" start || db_ok=0
    [ "$db_ok" = 0 ] || step db . createdb -h 127.0.0.1 -p "$db_port" -U "$OURO_DB_USER" "$OURO_DB_NAME" || db_ok=0
    db_stop() { pg_ctl -D "$db_work/data" -m immediate stop > /dev/null 2>&1 || true; }
    db_psql() { psql -h 127.0.0.1 -p "$db_port" -U "$OURO_DB_USER" -d "$OURO_DB_NAME" "$@"; }
    db_tests_dir="$ROOT/ouroboros-db/tests"
  else
    db_name="self-build-db-$$"
    step db . docker run -d --rm --name "$db_name" --cpus="$HALF" --memory="${HALF_MEM_MB}m" \
      -e POSTGRES_USER="$OURO_DB_USER" -e POSTGRES_PASSWORD="$PGPASSWORD" \
      -e POSTGRES_DB="$OURO_DB_NAME" -p "127.0.0.1:$db_port:5432" postgres:17-alpine || db_ok=0
    db_stop() { docker stop "$db_name" > /dev/null 2>&1 || true; }
    # A second container on the host's network, with the tests mounted: constraints.sql includes
    # its helpers by relative path, so it is read as a file, never from standard input.
    db_psql() {
      docker run --rm --network=host -e PGPASSWORD -v "$ROOT/ouroboros-db/tests:/tests:ro" \
        postgres:17-alpine psql -h 127.0.0.1 -p "$db_port" -U "$OURO_DB_USER" -d "$OURO_DB_NAME" "$@"
    }
    db_tests_dir=/tests
    tries=0
    while [ "$db_ok" = 1 ] && ! db_psql -c 'select 1' > /dev/null 2>&1; do
      tries=$((tries + 1))
      [ "$tries" -lt 60 ] || { say '[db] FAILED: the database never answered'; db_ok=0; }
      sleep 1
    done
  fi
  trap 'db_stop; rm -rf "$db_work" "$logs"' EXIT
  # Never migrate unless the throwaway server is the one that answered on this port.
  [ "$db_ok" = 0 ] || step db . ouroboros-db/scripts/migrate || db_ok=0
  if [ "$db_ok" = 1 ]; then
    say '[db] psql -v ON_ERROR_STOP=1 -f ouroboros-db/tests/constraints.sql'
    if ! db_psql -v ON_ERROR_STOP=1 -f "$db_tests_dir/constraints.sql" > "$db_work/constraints.log" 2>&1; then
      tail -n 40 "$db_work/constraints.log" >&2
      keep_excerpt 'db: tests/constraints.sql' "$db_work/constraints.log"
      db_ok=0
    fi
  fi
  db_stop
  rm -rf "$db_work"
  trap 'rm -rf "$logs"' EXIT
  # The tooling tests assert the module's own defaults, so the throwaway server's settings go.
  unset OURO_DB_HOST OURO_DB_PORT OURO_DB_NAME OURO_DB_USER OURO_DB_PASSWORD OURO_DB_SCHEMA PGPASSWORD
  if [ "$db_ok" = 0 ]; then
    say '[db] FAILED: tests/constraints.sql on a freshly migrated PostgreSQL 17'
    failed="$failed
  db: tests/constraints.sql on a freshly migrated PostgreSQL 17"
  fi
  step db . scripts/run-tests.sh ouroboros-db/tests || true
}

# --- the modules, one command at a time ----------------------------------------------------------
for module in $selected; do
  dir=$(module_dir "$module")
  case $phase:$module in
    build:rest)
      step rest "$dir" yarn lint || true
      step rest "$dir" yarn typecheck || true
      step rest "$dir" yarn build || true
      ;;
    build:ui | build:docs)
      step "$module" "$dir" yarn lint || true
      step "$module" "$dir" yarn typecheck || true
      ;;
    build:engine)
      step engine "$dir" uv run ruff check . || true
      step engine "$dir" uv run ruff format --check . || true
      ;;
    build:db)
      say '[db] nothing to build: the schema is checked by its tests'
      ;;
    build:runner)
      step runner "$dir" make lint || true
      step runner "$dir" make typecheck || true
      ;;
    test:rest)
      step rest "$dir" npx jest "--maxWorkers=$HALF" "--workerIdleMemoryLimit=${HEAP_MB}M" || true
      ;;
    test:ui | test:docs)
      step "$module" "$dir" yarn test "--maxWorkers=$HALF" || true
      ;;
    test:engine)
      step engine "$dir" uv run pytest || true
      ;;
    test:db)
      db_tests
      ;;
    test:runner)
      step runner "$dir" env "GOFLAGS=-p=$HALF" make test || true
      ;;
  esac
done

if [ -n "$failed" ]; then
  print_summary
  say "$phase failed:$failed"
  exit 1
fi
say "$phase passed: $selected"
