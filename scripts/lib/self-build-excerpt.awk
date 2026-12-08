# self-build-excerpt.awk — a bounded excerpt of one failed step's output (FS.2, #2158).
#
# scripts/self-build.sh reprints these at the end of a red run, because the farm hands the agent
# only a job log's last lines (ouroboros-engine execution/checks.py: 60 lines, 6000 characters),
# and a step's error can be thousands of lines before them.
#
# Usage:
#   awk -v lines=N -v width=W -f self-build-excerpt.awk step.log
#
#   lines   the most lines to print (at least 3)
#   width   the most characters of each line
#
# Prints the whole log when it fits. Otherwise: the lines around the first error (two before it,
# then what follows), a "..." line, and the step's last lines. Terminal colour codes are removed.

{
  gsub(/\033\[[0-9;?]*[A-Za-z]/, "")
  sub(/\r+$/, "")
  text[NR] = substr($0, 1, width)

  # A line that reports a pass is never the error, whatever its test is called.
  if ($0 ~ /✓|✔|PASS|^[ \t]*ok[ \t]/) next

  # A line that reports a failure, as the tools self-build runs write one: eslint, tsc, jest,
  # vitest, pytest, ruff, go test, golangci-lint, psql and this repository's shell checks.
  if (!first && ($0 ~ /^[ \t]*error([ \t:[]|$)|[ \t]error  |error TS[0-9]|[Ee]rror:|error\[/ ||
                 $0 ~ /ERROR|FAIL|panic:|Traceback|✕|✗|●/ ||
                 $0 ~ /^E   |^[ \t]*--> |^[ \t]*not ok|^[^ \t:]+\.[a-z]+:[0-9]+:[0-9]+:/))
    first = NR
  # Failing that, any mention of one.
  if (!mention && tolower($0) ~ /error|fail/) mention = NR
}

# print_range FROM TO — the stored lines from FROM to TO.
function print_range(from, to,    i) {
  for (i = from; i <= to; i++) print text[i]
}

END {
  if (NR <= lines) {
    print_range(1, NR)
    exit
  }
  at = first ? first : mention
  if (!at) {
    print "..."
    print_range(NR - lines + 2, NR)
    exit
  }
  tail = int(lines / 3)
  head = lines - tail - 1
  from = at > 2 ? at - 2 : 1
  # So small a share still has to show the error itself.
  if (at - from >= head) from = at
  to = from + head - 1
  if (to >= NR - tail) {
    # The error is near the end: one run of last lines, long enough to reach it.
    print "..."
    start = NR - lines + 2
    print_range(start < from ? start : from, NR)
    exit
  }
  print_range(from, to)
  print "..."
  print_range(NR - tail + 1, NR)
}
