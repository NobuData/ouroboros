# rc1-gate.sh — the RC1 gate's extra checks, for scripts/live-slice-acceptance.sh --rc1 (FI.1, #1850).
#
# Sourced after lib/live-loop.sh, never run. The live slice proves an issue becomes a draft pull
# request. The RC1 gate also proves where that happened and what the run survived:
#
#   rc1_stack MANIFEST      the deployment runs the stack release the manifest (release.json) names
#   rc1_fleet CONTAINER     two runners are online in one pool, and CONTAINER is one of them
#   rc1_on_poll             (LL_ON_POLL) asks the operator to stop the runner of a running build
#   rc1_evidence            reads the transcript: a build failed, the gate returned, a build passed
#   rc1_export DIR          writes the run's export, which scripts/reference-bundle.sh publishes
#
# Each check sets rc1_* variables the report is filled from, and adds a line to $rc1_missing for
# anything the run did not show. The gate passes only when $rc1_missing is empty.
#
# Before sourcing, set what lib/live-loop.sh needs, and:
#   RC1_TTY           where the operator's answer is read from (normally /dev/tty)
#   RC1_KILL_TIMEOUT  seconds to wait for the stopped runner to show offline

rc1_missing=''
rc1_killed=''
rc1_killed_job=''
rc1_killed_at=''
rc1_offline_at=''

# rc1_miss WHAT — record a step of the gate the run did not show.
rc1_miss() {
  say "not shown: $1"
  rc1_missing="$rc1_missing- $1
"
}

# rc1_stack MANIFEST — refuse a deployment that is not running the manifest's release. Sets
# rc1_release and rc1_rest_version.
rc1_stack() {
  [ -f "$1" ] || die "no release manifest at $1 (gh release download <version> -p release.json)"
  rc1_manifest_version=$(js 'd.version' "$1" 2> /dev/null) || die "$1 is not a release manifest"
  [ -n "$rc1_manifest_version" ] || die "$1 names no version"
  api GET /api/v1
  expect_ok 'reading the stack release'
  rc1_release=$(js 'd.release' "$LL_WORK/body")
  rc1_rest_version=$(js 'd.version' "$LL_WORK/body")
  [ "$rc1_release" = "$rc1_manifest_version" ] ||
    die "the deployment reports release ${rc1_release:-none}, the manifest is $rc1_manifest_version — start the stack from the manifest's images (OURO_VERSION)"
  say "the deployment runs stack release $rc1_release"
}

# rc1_fleet CONTAINER — refuse a fleet without two runners online in one pool, one of them the
# container runner CONTAINER. Keeps the fleet in $LL_WORK/fleet.json and sets rc1_pool.
rc1_fleet() {
  api GET /api/v1/farm
  expect_ok 'reading the build farm'
  cp "$LL_WORK/body" "$LL_WORK/fleet.json"
  # Names reach the expressions through the environment, never pasted into the JavaScript.
  RC1_NAME=$1
  export RC1_NAME
  up='(r) => r.status === "online" || r.status === "building"'
  [ "$(js "d.runners.some((r) => r.name === process.env.RC1_NAME && ($up)(r))" "$LL_WORK/fleet.json")" = true ] ||
    die "the container runner $1 is not online on the Build Farm page"
  rc1_pool=$(js 'd.runners.find((r) => r.name === process.env.RC1_NAME).pool' "$LL_WORK/fleet.json")
  peers=$(js "((me) => d.runners.filter((r) => r.pool === me.pool && r.name !== me.name && ($up)(r)).length)(d.runners.find((r) => r.name === process.env.RC1_NAME))" \
    "$LL_WORK/fleet.json")
  [ "$peers" -ge 1 ] || die "no second runner is online in pool $rc1_pool beside $1"
  say "$((peers + 1)) runners are online in pool $rc1_pool, $1 among them"
}

# rc1_on_poll — called by ll_wait after each read of the run. The first time the run's build is
# running, it asks the operator to stop that build's runner, then waits for the fleet to show it
# offline. Sets rc1_killed, rc1_killed_job, rc1_killed_at and rc1_offline_at.
rc1_on_poll() {
  [ -z "$rc1_killed" ] || return 0
  [ "$(js 'd.resources && d.resources.farm && d.resources.farm.jobStatus' "$LL_WORK/run.json")" = running ] ||
    return 0
  rc1_killed=$(js 'd.resources.farm.runnerName' "$LL_WORK/run.json")
  rc1_killed_job=$(js 'd.resources.farm.jobNumber' "$LL_WORK/run.json")
  [ -n "$rc1_killed" ] || return 0
  say "build #$rc1_killed_job is running on $rc1_killed."
  say "stop $rc1_killed now (docker stop, or stop its service), then press Enter"
  read -r _ < "$RC1_TTY" || die "no answer could be read from $RC1_TTY"
  rc1_killed_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  deadline=$(($(date +%s) + RC1_KILL_TIMEOUT))
  RC1_NAME=$rc1_killed
  export RC1_NAME
  while :; do
    api GET /api/v1/farm
    expect_ok 'reading the build farm'
    if [ "$(js '(d.runners.find((r) => r.name === process.env.RC1_NAME) || {}).status' "$LL_WORK/body")" = offline ]; then
      rc1_offline_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
      say "$rc1_killed shows offline"
      return 0
    fi
    [ "$(date +%s)" -lt "$deadline" ] || return 0
    sleep "$POLL"
  done
}

# rc1_line ACTOR REGEX — the newest transcript line ($LL_WORK/events.json) by ACTOR whose body
# matches the JavaScript REGEX literal, or nothing.
rc1_line() {
  js "((l) => l.length ? l[l.length - 1] : '')(d.filter((e) => e.actor === '$1').map((e) => e.body || '').filter((b) => $2.test(b)))" \
    "$LL_WORK/events.json"
}

# rc1_evidence — read the transcript ($LL_WORK/events.json) for the gate's steps, in order: a
# failed build, the gate returning the run, and a build that passed on a runner other than the one
# stopped. Sets rc1_failed_build, rc1_return, rc1_passed_build and rc1_retried (each a transcript
# line, or empty).
rc1_evidence() {
  rc1_failed_build=$(rc1_line system '/^Build #\d+ failed on /')
  rc1_return=$(rc1_line gate '/did not pass: .*failed/')
  rc1_passed_build=$(rc1_line system '/^Build #\d+ passed on /')
  rc1_retried=$(rc1_line system '/^Build #\d+ was retried after an infrastructure failure/')

  [ -n "$rc1_failed_build" ] || rc1_miss 'a build that failed by design (the transcript has no failed build)'
  [ -n "$rc1_return" ] || rc1_miss 'the gate returning the run to implement'
  [ -n "$rc1_passed_build" ] || rc1_miss 'a build that passed after the return'
  if [ -n "$rc1_failed_build" ] && [ -n "$rc1_return" ] && [ -n "$rc1_passed_build" ]; then
    RC1_F=$rc1_failed_build RC1_R=$rc1_return RC1_P=$rc1_passed_build
    export RC1_F RC1_R RC1_P
    [ "$(js '((b) => b.indexOf(process.env.RC1_F) < b.lastIndexOf(process.env.RC1_R) && b.lastIndexOf(process.env.RC1_R) < b.lastIndexOf(process.env.RC1_P))(d.map((e) => e.body || ""))' \
      "$LL_WORK/events.json")" = true ] || rc1_miss 'failed build, return and passing build in that order'
  fi
  if [ -z "$rc1_killed" ]; then
    rc1_miss 'a runner stopped mid-job (no build was seen running)'
  else
    [ -n "$rc1_offline_at" ] || rc1_miss "$rc1_killed showing offline after it was stopped"
    case $rc1_passed_build in
      *" on $rc1_killed ("*) rc1_miss "the passing build ran on $rc1_killed, the runner that was stopped" ;;
    esac
  fi
}

# rc1_export DIR RUN MANIFEST — write the run's export into DIR in the shape scripts/reference-run.sh
# leaves (manifest.json, run.jsonl, farm-job.log, pr-url.txt, run.json), so scripts/reference-bundle.sh
# can publish it. usage.csv is not written: per-call usage is in the database only, so the operator
# writes it on the host (the report and docs/acceptance/README.md give the command).
# manifest.json is read from these variables: OUTCOME, REPO, ISSUE_NUMBER, STARTED, FINISHED.
rc1_export() {
  rc1_export_files "$1" "$2"
  OUTCOME=$OUTCOME REPO=$REPO ISSUE_NUMBER=$ISSUE_NUMBER STARTED=$STARTED FINISHED=$FINISHED \
    RUN_ID=$2 node -e '
      const fs = require("fs");
      const [runPath, eventsPath, releasePath, prPath] = process.argv.slice(1);
      const env = process.env;
      const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
      const run = read(runPath);
      const release = read(releasePath);
      const models = [...new Set(read(eventsPath).filter((e) => e.actor === "model").map((e) => e.modelId).filter(Boolean))];
      const alias = (run.run && run.run.model) || null;
      process.stdout.write(JSON.stringify({
        mode: "real",
        outcome: env.OUTCOME,
        repository: env.REPO,
        issue: Number(env.ISSUE_NUMBER),
        run: env.RUN_ID || null,
        runModel: alias,
        pullRequest: fs.readFileSync(prPath, "utf8").trim() || null,
        started: env.STARTED,
        finished: env.FINISHED,
        checkout: { commit: release.commit, tag: release.version, dirty: false },
        components: Object.fromEntries(Object.entries(release.images).map(([k, i]) => [k, i.moduleVersion])),
        images: Object.entries(release.images).map(([k, i]) => ({ service: k, repository: i.image, tag: i.tags[0], id: i.digest })),
        runner: release.runner,
        aliases: alias ? { [alias]: models.join(", ") || null } : {},
        note: "Recorded by scripts/live-slice-acceptance.sh --rc1 against a deployment started from the release named by checkout.tag. The model output differs from run to run, so the transcript, the diff and the pull request will not be identical.",
      }, null, 2) + "\n");
    ' "$LL_WORK/run.json" "$LL_WORK/events.json" "$3" "$1/pr-url.txt" > "$1/manifest.json"
}

# rc1_export_files DIR RUN — every export file but manifest.json, read through the API.
rc1_export_files() {
  mkdir -p "$1"
  : > "$1/run.jsonl"
  : > "$1/farm-job.log"
  if [ -n "$2" ]; then
    curl -sS -K "$LL_WORK/curl.cfg" -o "$1/run.jsonl" "$LL_URL/api/v1/runs/$2/transcript.jsonl" ||
      say 'the transcript could not be read'
    job=$(js '(d.timeline && d.timeline.stages || []).map((s) => s.build && s.build.jobId).filter(Boolean).pop()' \
      "$LL_WORK/run.json")
    if [ -n "$job" ]; then
      after=0
      while :; do
        api GET "/api/v1/farm/jobs/$job/log?after=$after"
        [ "$code" = 200 ] || break
        js 'd.bytes' "$LL_WORK/body" >> "$1/farm-job.log"
        next=$(js 'd.nextOffset' "$LL_WORK/body")
        [ "$next" != "$after" ] && [ "$(js 'd.nextOffset < d.end' "$LL_WORK/body")" = true ] || break
        after=$next
      done
    fi
  fi
  js '((d.items || [])[0] || {}).url || ""' "$LL_WORK/pulls.json" > "$1/pr-url.txt"
  cp "$LL_WORK/run.json" "$1/run.json"
}
