# budget.sh — the resource budget for every test run the implement skill makes.
#
# Source it (do not execute it) in the same shell command as the test run, because shell
# state does not persist between tool calls:
#
#   . "$(git rev-parse --show-toplevel)/.claude/skills/implement/budget.sh" && nice -n 10 npx jest --maxWorkers=$HALF ...
#
# A test run may use at most half of the host: half the CPU threads and half the RAM.
# Test runners default to every core with an unbounded heap per worker, which has
# crashed the host. It exports:
#
#   HALF         worker count: half the CPU threads, reduced further so that HALF
#                workers plus the runner's main process fit in half the RAM at
#                MIN_HEAP_MB each (never below 1)
#   HALF_MEM_MB  half the host's RAM, in MiB, the memory ceiling for the whole run
#   HEAP_MB      heap ceiling per process: HALF_MEM_MB shared by HALF workers + 1 main
#   NODE_OPTIONS --max-old-space-size=$HEAP_MB, inherited by every Jest/Vitest worker
#   GOMEMLIMIT   the same ceiling for each Go test binary
#   GOMAXPROCS   HALF, so each Go test binary uses at most HALF threads

MIN_HEAP_MB=1536

_ncpu=$(sysctl -n hw.ncpu 2>/dev/null || nproc 2>/dev/null || echo 2)
_mem_bytes=$(sysctl -n hw.memsize 2>/dev/null || awk '/MemTotal/ { printf "%.0f", $2 * 1024 }' /proc/meminfo 2>/dev/null || echo 4294967296)

HALF_MEM_MB=$(( _mem_bytes / 1048576 / 2 ))
HALF=$(( _ncpu / 2 ))
_by_mem=$(( HALF_MEM_MB / MIN_HEAP_MB - 1 ))
[ "$_by_mem" -lt "$HALF" ] && HALF=$_by_mem
[ "$HALF" -ge 1 ] || HALF=1
HEAP_MB=$(( HALF_MEM_MB / (HALF + 1) ))

export HALF HALF_MEM_MB HEAP_MB
export NODE_OPTIONS="--max-old-space-size=$HEAP_MB"
export GOMEMLIMIT="${HEAP_MB}MiB"
export GOMAXPROCS="$HALF"

unset _ncpu _mem_bytes _by_mem

printf 'budget: %s workers, %s MiB heap each, %s MiB total\n' "$HALF" "$HEAP_MB" "$HALF_MEM_MB" >&2
