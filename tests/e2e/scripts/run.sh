#!/usr/bin/env sh
#
# run.sh — bring the compose stack up cold and run the smoke suite against it.
#
# The on-demand entry point, and the one CI uses. It exists so that "run the e2e suite"
# is one command with one definition rather than a paragraph of a README that a workflow
# then re-implements slightly differently.
#
# What it does, in order:
#
#   1. `docker compose -f docker-compose.yml -f docker-compose.e2e.yml --profile full up
#      --build --wait` — builds the three images from this checkout and blocks until every
#      service reports *healthy*. The second file is the e2e override (#647): it runs
#      `rest` non-production so the seeded password sign-in answers, and moves its bind
#      interface so the suite can reach it — its header says why that is safe here and
#      nowhere else. `--wait` is the load-bearing flag: it waits on the services' own
#      healthchecks, which is a stronger definition of ready than a port being open and an
#      incomparably better one than a sleep. Nothing in the suite retries, so this is
#      where the waiting belongs.
#   2. `playwright test` — the suite, under its own ten-minute budget.
#   3. `docker compose down` — unless --keep was passed. With --keep, the stack is *settled*
#      instead (#2092), because the next command may be another leg against it (`yarn farm`,
#      `yarn readability` in CI). A leg that recreates `rest` (`setDeploymentSwitch`,
#      support/live-loop.ts) does it through a `docker compose` child, and when the suite
#      runs out of budget Playwright stops the worker but not that child: it goes on
#      recreating `rest` after this script has returned, and the next leg's first requests
#      meet a socket closed under them. Settling waits for any such call to finish, puts the
#      stack back to the configuration it came up in (`up --wait`), and recreates `ui` so it
#      is in `rest`'s current network namespace rather than a stranded one
#      (docker-compose.yml, above `ui:`, says why a plain `up` cannot see that).
#
# The stack is torn down but the volume is not: `down` rather than `down -v`, so a
# developer who ran this against their own database still has it afterwards. CI runs on a
# fresh runner and does not care.
#
# Usage:
#   scripts/run.sh                 # cold build, run, tear down
#   scripts/run.sh --keep          # leave the stack up afterwards (for debugging)
#   scripts/run.sh --no-build      # reuse the images already built
#   scripts/run.sh --unseeded      # the stack WITHOUT the development seed, and the unseeded leg
#                                  # (playwright.unseeded.config.ts; DJ.3, #1316) — under its own
#                                  # compose project, so its volume is never the seeded one
#   scripts/run.sh --production    # the unseeded stack with rest in production mode and no run
#                                  # simulator, and the production leg (playwright.production.
#                                  # config.ts; DJ.4, #1317) — its own compose project too
#   scripts/run.sh -- --grep @foo  # everything after -- goes to playwright
#
# Exit status:
#   0  the suite passed
#   1  the suite failed
#   2  the stack did not come up (or, with --keep, did not settle), or the arguments were wrong

set -eu

unset CDPATH
SCRIPT_DIR=$(cd -- "$(dirname -- "$0")" && pwd)
E2E_DIR=$(dirname -- "$SCRIPT_DIR")
ROOT=$(cd -- "$E2E_DIR/../.." && pwd)

KEEP=0
BUILD=--build
UNSEEDED=0
PRODUCTION=0

while [ $# -gt 0 ]; do
  case $1 in
    --keep) KEEP=1; shift ;;
    --no-build) BUILD=''; shift ;;
    --unseeded) UNSEEDED=1; shift ;;
    --production) PRODUCTION=1; shift ;;
    --) shift; break ;;
    -h | --help) sed -n '2,/^$/p' "$0" | cut -c 3-; exit 0 ;;
    *) printf 'run.sh: unknown argument: %s\n' "$1" >&2; exit 2 ;;
  esac
done

cd "$ROOT"

# The stack this suite runs against is the developer's, plus one override: the e2e file
# turns on the seeded password sign-in and moves rest's bind interface so the suite can
# reach it (#647 — the file's own header says why that is safe). Spelled as a function so
# every invocation below composes the same pair of files and none can quietly drop one.
# The variants' compose project and extra overlays, exported so support/compose.ts drives the
# same stack the suite runs against.
if [ "$PRODUCTION" -eq 1 ]; then
  OURO_E2E_COMPOSE_PROJECT=ouroboros-production
  OURO_E2E_COMPOSE_OVERLAYS=docker-compose.e2e-unseeded.yml,docker-compose.e2e-production.yml
elif [ "$UNSEEDED" -eq 1 ]; then
  OURO_E2E_COMPOSE_PROJECT=ouroboros-unseeded
  OURO_E2E_COMPOSE_OVERLAYS=docker-compose.e2e-unseeded.yml
else
  OURO_E2E_COMPOSE_PROJECT=
  OURO_E2E_COMPOSE_OVERLAYS=
fi
export OURO_E2E_COMPOSE_PROJECT OURO_E2E_COMPOSE_OVERLAYS

compose() {
  # Base, e2e, then each overlay in order: a later file overrides an earlier one.
  files="-f docker-compose.yml -f docker-compose.e2e.yml"
  for overlay in $(printf '%s' "$OURO_E2E_COMPOSE_OVERLAYS" | tr ',' ' '); do
    files="$files -f $overlay"
  done
  # shellcheck disable=SC2086 # the file list is split on purpose; no file name has a space
  docker compose ${OURO_E2E_COMPOSE_PROJECT:+-p "$OURO_E2E_COMPOSE_PROJECT"} $files "$@"
}

teardown() {
  if [ "$KEEP" -eq 0 ]; then
    printf '\n--- tearing the stack down (the volume is kept; use `docker compose down -v` to drop it)\n'
    compose --profile full down --remove-orphans >/dev/null 2>&1 || true
  else
    printf '\n--- leaving the stack up (--keep)\n'
  fi
}
trap teardown EXIT INT TERM

# How long a `docker compose` call the suite left running may take to finish before settling
# goes ahead without it. Recreating `rest` and waiting on its healthcheck is well inside it.
SETTLE_TIMEOUT_S=120

# compose_in_flight — whether a `docker compose` call on this suite's files is still running.
#
# Matched on the e2e override's file name, which every call the suite or this script makes
# carries (support/compose.ts composes the same files) and which nothing else on the machine
# would name. Nothing of this script's own is running when it is asked.
compose_in_flight() {
  pgrep -f 'docker-compose\.e2e\.yml' > /dev/null 2>&1
}

# settle — leave a kept stack as it came up, and answering, for whatever runs next.
#
# Returns non-zero when the stack does not become healthy again.
settle() {
  printf '\n--- settling the stack for the next leg\n'

  waited=0
  while compose_in_flight; do
    if [ "$waited" -ge "$SETTLE_TIMEOUT_S" ]; then
      printf 'run.sh: a docker compose call is still running after %ss; settling anyway\n' \
        "$SETTLE_TIMEOUT_S" >&2
      break
    fi
    sleep 1
    waited=$((waited + 1))
  done

  # No --build: the images are the ones the suite ran against. A service a leg recreated
  # with other settings is recreated with these; one a leg stopped is started.
  compose --profile full up --no-build --wait --wait-timeout 300 -d || return 1
  compose --profile full up --no-build --wait --wait-timeout 300 -d --force-recreate --no-deps ui
}

printf -- '--- bringing the stack up\n'
# shellcheck disable=SC2086 # BUILD is deliberately unquoted: it is a flag or nothing.
if ! compose --profile full up $BUILD --wait --wait-timeout 300 -d; then
  printf '\nrun.sh: the stack did not become healthy. What each service reported:\n\n' >&2
  compose --profile full ps >&2
  exit 2
fi

printf -- '\n--- the stack is healthy; running the suite\n\n'

cd "$E2E_DIR"

# Not `exec`: that would replace this shell and take the EXIT trap with it, so a failing
# suite would leave the stack running and a passing one would too. The status is carried
# out by hand instead, which is what makes the teardown unconditional.
status=0
if [ "$PRODUCTION" -eq 1 ]; then
  yarn playwright test --config playwright.production.config.ts "$@" || status=$?
elif [ "$UNSEEDED" -eq 1 ]; then
  yarn playwright test --config playwright.unseeded.config.ts "$@" || status=$?
else
  yarn playwright test "$@" || status=$?
fi

if [ "$KEEP" -eq 1 ]; then
  cd "$ROOT"
  if ! settle; then
    printf '\nrun.sh: the kept stack did not become healthy again. What each service reported:\n\n' >&2
    compose --profile full ps >&2
    exit 2
  fi
fi

exit "$status"
