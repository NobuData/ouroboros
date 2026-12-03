#!/usr/bin/env sh
#
# verify-ci.sh — assert the per-module CI contract established by issue #11.
#
# Checks that every application module has a workflow; that each one reports under the
# agreed status-check name (`ci/ui`, `ci/rest`, `ci/engine`, `ci/db`, `ci/runner`,
# `ci/docs`); that the path filters route a change to exactly the workflows that can be
# affected by it and to no others; that the Node and Python versions are pinned in one
# place rather than per workflow; that a module whose scaffold has not landed yet is skipped deliberately
# instead of failing; that each pipeline runs the verbs docs/CONVENTIONS.md § 3 promises
# for its toolchain; that `ci/db` still carries the live migration pass (#24) against
# the PostgreSQL the development stack pins; that `ci/runner` still builds the Go agent for
# all three architectures the farm supports (#243) and still publishes it as a checksummed
# release from main alone, with the repository-contents write permission scoped to that
# job (#248); and that each module which ships an image still publishes it to GHCR from
# its own workflow, behind its own green `ci/` job (#57).
#
# It reads files and starts nothing: no runner, no network, no GitHub. Whether a
# workflow passes is what a pull request answers; what this answers is whether the right
# workflow would run at all — which is the half that is invisible until it is wrong,
# because a filter that matches nothing looks exactly like a suite with no failures.
#
# Deliberately dependency-free POSIX shell, matching the repo's other verify-* scripts.
#
# Usage:
#   scripts/verify-ci.sh              # run from anywhere; resolves the repo root
#   scripts/verify-ci.sh --root DIR   # check DIR instead (used by the tests)
#
# Exit status:
#   0  every check passed
#   1  at least one check failed (each failure is printed with its reason)

set -eu

unset CDPATH
SCRIPT_DIR=$(cd -- "$(dirname -- "$0")" && pwd)
ROOT=$(dirname -- "$SCRIPT_DIR")

while [ $# -gt 0 ]; do
  case $1 in
    --root)
      [ $# -ge 2 ] || { printf 'verify-ci: --root needs a directory\n' >&2; exit 2; }
      ROOT=$(cd -- "$2" && pwd)
      shift 2
      ;;
    -h | --help)
      sed -n '2,28p' "$0" | cut -c 3-
      exit 0
      ;;
    *)
      printf 'verify-ci: unknown argument: %s\n' "$1" >&2
      exit 2
      ;;
  esac
done

cd "$ROOT"

# The assertion harness, shared with the repo's other verify-* scripts.
. "$SCRIPT_DIR/lib/checks.sh"

WORKFLOWS=.github/workflows
ACTIONS=.github/actions
NODE_ACTION="$ACTIONS/node-module/action.yml"
GATE_ACTION="$ACTIONS/scaffold-gate/action.yml"
PARSER="$SCRIPT_DIR/lib/parse-workflow-paths.awk"

# Every module with a `ci/<module>` workflow, and the name each one reports under.
# ouroboros-web is not among them: it is the marketing site, and docker-publish.yml is its
# own pipeline. ouroboros-docs is (#1168): the documentation site is not part of the
# application stack, but its pages can break on any change that feeds them, so it is
# checked like a module.
MODULES="ui rest engine db runner docs"

# The subset that ships a CONTAINER IMAGE, and therefore carries a `publish/<module>` job
# (§ 9). ouroboros-runner is the one module outside it: it ships a BINARY to machines
# nobody here administers, so what it carries instead is `cross/runner` and a checksummed
# GitHub release (`package/runner`, `release/runner`, #248), asserted below.
IMAGE_MODULES="ui rest engine db"

# The repo-root files the Yarn workspace and its Turborepo task graph are made of (#13).
# A change to any of them can change what a TypeScript module builds without touching
# that module's directory, so both TypeScript workflows have to watch all four.
WORKSPACE_FILES="package.json yarn.lock turbo.json .yarnrc.yml"

TAB=$(printf '\t')

printf '\nCI workflows — %s\n\n' "$ROOT"

# ---------------------------------------------------------------------------
# Workflow files
# ---------------------------------------------------------------------------

printf 'Workflow files\n'
for module in $MODULES; do
  check_exists "$WORKFLOWS/$module.yml" "$WORKFLOWS/$module.yml exists"
done
check_exists "$GATE_ACTION" "$GATE_ACTION exists"
check_exists "$NODE_ACTION" "$NODE_ACTION exists"

# Every workflow in the directory is parsed, not only the four: the routing checks below
# are only as honest as the set of workflows they consider, and a workflow left out
# could be the one that also runs.
check_run 'every workflow declares a parseable `on:` block' \
  sh -c "awk -f '$PARSER' $WORKFLOWS/*.yml"

# The path filters, one `<file><TAB><event><TAB><glob>` record per line. Empty if the
# parse failed, in which case every routing check below reports what that costs.
ROUTES=$(awk -f "$PARSER" "$WORKFLOWS"/*.yml 2>/dev/null || true)

# ---------------------------------------------------------------------------
# Status checks
# ---------------------------------------------------------------------------

printf '\nStatus checks\n'
for module in $MODULES; do
  workflow="$WORKFLOWS/$module.yml"
  # The job name is what GitHub names the check run, and therefore what a branch
  # protection rule is configured against. Renaming it silently un-requires the check.
  check_contains "$workflow" "^    name: ci/$module\$" "$module.yml reports as ci/$module"
  check_contains "$workflow" '^permissions:$' "$module.yml declares its token permissions"
  check_contains "$workflow" '^  contents: read$' "$module.yml asks for no more than read access"
  # …for the whole workflow. A job that needs more is granted it by name, which is what the
  # runner release section below asserts of the one job that does.
  check_absent "$workflow" '^  contents: write$' "$module.yml grants no write to every job at once"
  check_contains "$workflow" '^concurrency:$' "$module.yml groups its runs"
  check_contains "$workflow" '^  cancel-in-progress: true$' "$module.yml cancels superseded runs"
  check_contains "$workflow" '^      - uses: actions/checkout@v[0-9]' "$module.yml checks the repository out"
  # A floating branch reference is a third party's next commit running in this repo.
  check_absent "$workflow" 'uses: [a-z].*@(main|master)$' "$module.yml pins every action to a release"
done

# ---------------------------------------------------------------------------
# Path routing
# ---------------------------------------------------------------------------

# workflows_for EVENT PATH — the workflow filenames whose EVENT filter matches PATH,
# space-separated and alphabetical.
#
# GitHub's `**` matches across directory separators, and so does POSIX `case`'s `*`, so
# the translation between the two is a single substitution.
workflows_for() {
  wf_event=$1
  wf_path=$2
  printf '%s\n' "$ROUTES" | while IFS="$TAB" read -r wf_file wf_evt wf_glob; do
    [ "$wf_evt" = "$wf_event" ] || continue
    wf_pattern=$(printf '%s' "$wf_glob" | sed 's/\*\*/*/g')
    case $wf_path in
      $wf_pattern) printf '%s\n' "${wf_file##*/}" ;;
    esac
  done | sort -u | tr '\n' ' ' | sed 's/ *$//'
}

# check_route PATH EXPECTED — assert a pull request touching PATH runs exactly the
# EXPECTED workflows, given as a space-separated alphabetical list.
check_route() {
  route_actual=$(workflows_for pull_request "$1")
  check_equals "$2" "$route_actual" "a pull request touching $1 runs ${2:-no workflow}"
}

# check_glob FILE EVENT GLOB DESCRIPTION — assert FILE's EVENT filter lists GLOB.
check_glob() {
  if printf '%s\n' "$ROUTES" | grep -Fqx "$1$TAB$2$TAB$3"; then
    pass "$4"
  else
    fail "$4 ($1 does not filter $2 on $3)"
  fi
}

# check_filtered FILE EVENT DESCRIPTION — assert FILE's EVENT carries a path filter at
# all. The parser emits `**` for an event that declares none.
check_filtered() {
  if printf '%s\n' "$ROUTES" | grep -Fqx "$1$TAB$2$TAB**"; then
    fail "$3 ($2 in $1 has no paths: filter, so it runs for every change)"
  else
    pass "$3"
  fi
}

printf '\nPath filters\n'
for module in $MODULES; do
  workflow="$WORKFLOWS/$module.yml"
  for event in pull_request push; do
    check_filtered "$workflow" "$event" "$module.yml filters $event by path"
    check_glob "$workflow" "$event" "ouroboros-$module/**" \
      "$module.yml watches ouroboros-$module/ on $event"
    # A workflow that does not watch itself is one whose own edit goes untested.
    check_glob "$workflow" "$event" "$workflow" "$module.yml watches itself on $event"
  done
done

# Both events, not only pull_request: a filter that is right on one and wrong on the
# other passes review and then lets a broken main through.
for module in ui rest; do
  for event in pull_request push; do
    for workspace_file in $WORKSPACE_FILES; do
      check_glob "$WORKFLOWS/$module.yml" "$event" "$workspace_file" \
        "$module.yml watches $workspace_file on $event"
    done
  done
done

printf '\nRouting\n'
# The acceptance criterion: a change confined to one module runs that module's workflow
# and nothing else — including nothing belonging to ouroboros-web.
check_route ouroboros-ui/app/dashboard/table.tsx 'ui.yml'
check_route ouroboros-ui/README.md 'ui.yml'
check_route ouroboros-rest/src/main.ts 'rest.yml'
check_route ouroboros-engine/src/ouroboros_engine/api/health.py 'engine.yml'
check_route ouroboros-web/app/page.tsx 'docker-publish.yml'

# The third deliberate exception, and the newest (#37). A migration is not confined to
# ouroboros-db: ci/rest's integration harness starts a PostgreSQL, applies this Flyway
# project to it, and compares the `Database` interface in ouroboros-rest against the schema
# that comes out. A column that moves has to fail on the pull request that moves it rather
# than on the next one that happens to touch a controller.
check_route ouroboros-db/migrations/V001__tenants.sql 'db.yml rest.yml'
check_route ouroboros-db/flyway.toml 'db.yml rest.yml'

# One seed reaches ci/ui as well (#151): the studio's scripted docs-loop build reads the document
# R__dev_seed_workflows.sql stores, so an edit to that seed runs the suite that builds it. The file,
# not the directory — every other migration stays the data tier's and ci/rest's.
check_route ouroboros-db/migrations/R__dev_seed_workflows.sql 'db.yml rest.yml ui.yml'

# The fourth exception, and the mirror image of the third (#710). ci/db's drift check
# compares the applied schema against what BetterAuth expects, and the expectation is
# decided in ouroboros-rest: by the plugins `src/auth` enables, and by the version
# `package.json` pins. Either can move the expected schema without touching a file under
# ouroboros-db/, so both have to reach ci/db as well as ci/rest — otherwise the one check
# that would catch the change is the one the change does not run.
check_route ouroboros-rest/src/auth/auth.config.ts 'db.yml rest.yml'
check_route ouroboros-rest/package.json 'db.yml rest.yml'

# The fifth, and the first that belongs to no module at all (#133). The workflow DSL is one
# published JSON Schema with two validators over it — zod in ouroboros-rest, pydantic in
# ouroboros-engine — and a golden fixture set both suites assert against. It lives above both
# because neither owns it, so both have to run when it moves: an edit reaching only one of them
# would let the two validators stop agreeing without any check saying so, which is the single
# failure mode that whole design exists to prevent.
#
# The schema itself reaches ci/db as well (#137), whose drift check validates every seeded
# workflow definition against it: a schema edit that leaves the seeds behind touches nothing
# under ouroboros-db/, and it is exactly the change that check exists to catch. The fixtures do
# not — the seeds are validated against the schema, not against the golden cases.
#
# Both reach ci/ui since #151. The canvas refuses an illegal edit by the DSL's structural rules,
# and its suite replays those rules against the expected-verdict file and the documents it names,
# then holds a scripted build of the seeded docs-loop to the published schema.
check_route schemas/workflow-dsl/v1.json 'db.yml engine.yml rest.yml ui.yml'

# #556 (CC.2): the draft-operation schema and its fixtures are ci/db's parity check — every stored
# operation is held to them — and reach engine and rest through their schemas/workflow-dsl/** filters.
check_route schemas/workflow-dsl/operations-v1.json 'db.yml engine.yml rest.yml'
check_route schemas/workflow-dsl/operations/fixtures/valid/add-stage.json 'db.yml engine.yml rest.yml'

# #480 (BQ.1): the org-policy document's schema and fixtures are ci/db's alone until BQ.2 (#481)
# gives ouroboros-rest a writer that validates against them.
check_route schemas/org-policy/v1.json 'db.yml'
check_route schemas/org-policy/fixtures/valid/policy-v7.json 'db.yml'

# The seventh (#509), and the first from the engine into the data tier. ci/db proves the Build
# Analyzer seed by running the engine's change-point analyzer over the seeded corpus, so the
# analysis package and the lock that pins numpy and ruptures under it reach ci/db as well as
# ci/engine. The rest of the engine does not: an API handler cannot change what the seed means.
check_route ouroboros-engine/src/ouroboros_engine/analysis/changepoint.py 'db.yml engine.yml rest.yml'
check_route ouroboros-engine/uv.lock 'db.yml engine.yml'
check_route schemas/workflow-dsl/fixtures/expected.json 'engine.yml rest.yml ui.yml'
check_route schemas/workflow-dsl/fixtures/invalid/two-triggers.json 'engine.yml rest.yml ui.yml'

# The sixth (#177), and the first that reaches ci/ui. The code editor's completion and hover
# suites run against two of these golden files: the symbol table ouroboros-rest serves, and the
# printer's standard-fix.loop.ts. A change to either has to run the UI suite that reads it as well
# as the REST suite that writes it. The rest of the fixture set stays the validators' alone.
check_route schemas/workflow-dsl/fixtures/code-symbols/table.json 'engine.yml rest.yml ui.yml'
check_route schemas/workflow-dsl/fixtures/code/standard-fix.loop.ts 'engine.yml rest.yml ui.yml'

# …and the valid documents since #148: the canvas suites open the committed standard-fix v14 and
# assert the seeded graph renders at the mockup's positions, and since #151 the parity replay
# reads every valid document too. The code-invalid and YAML sets stay the validators' alone.
check_route schemas/workflow-dsl/fixtures/valid/standard-fix.json 'engine.yml rest.yml ui.yml'
check_route schemas/workflow-dsl/fixtures/valid/minimal.json 'engine.yml rest.yml ui.yml'
check_route schemas/workflow-dsl/fixtures/code-invalid/expected.json 'engine.yml rest.yml'

# The plan contract (#277) is the second of these, and the reason it is asserted here is the
# narrowing that #243 forced: both filters used to be a blanket `schemas/**`, so this route was
# a side effect rather than a decision. Now it is named, and this is what says so.
check_route schemas/plan/v0.json 'engine.yml rest.yml'
check_route schemas/plan/fixtures/expected.json 'engine.yml rest.yml'

# The seventh (#146). ci/rest's engine stub holds every request it receives and every answer it
# serves to ouroboros-engine's committed contract, read from this one document at test time. A
# contract change that ran only ci/engine would leave the stub green against a document nobody
# re-checked it against — the drift the stub exists to surface. The rest of the engine stays
# ci/engine's alone.
check_route ouroboros-engine/openapi.yaml 'engine.yml rest.yml'

# The eighth (#178), and the first document. ci/rest's Loop Checks suite reads mockup 05's rows at
# test time and holds a clean seed's rows to its first two, so an edit to that mockup has to run the
# suite that would notice. The file, not the directory: every other mockup stays documentation.
check_route docs/mockups/05-workflow-code.html 'rest.yml'
check_route docs/mockups/04-workflow-builder.html ''

# The ninth (#329). The HIL results contract has one reader today — ci/rest's result parser, which
# embeds the schema and holds its copy to v1.json and to expected.json's verdicts. The runner
# that uploads it (#330) validates nothing, so ci/runner is not routed here until it does.
check_route schemas/hil-results/v1.json 'rest.yml'
check_route schemas/hil-results/fixtures/expected.json 'rest.yml'

# The tenth (#332). The triage contract is committed ahead of its model implementation (AV.1,
# #343); ci/rest's unit suite is its drift check — every field of v0.json pinned, every fixture
# classified as expected.json records. ci/engine is not routed here until AV.1 reads it.
check_route schemas/triage/v0.json 'rest.yml'
check_route schemas/triage/fixtures/expected.json 'rest.yml'

# The eleventh (#513). The synthesize-findings contract (the analyzer's v2 LLM pass) is committed
# ahead of BX.1 (#522); ci/rest's unit suite is its drift check, as for triage.
check_route schemas/synthesize-findings/v0.json 'rest.yml'
check_route schemas/synthesize-findings/fixtures/expected.json 'rest.yml'

# The twelfth (#521), and the first engine source file ci/rest reads. It holds the analyzer's corpus
# floor to the change-point analyzer's minimum segment, read from changepoint.py at test time, so a
# change to that minimum has to run the suite that would notice — which is why that file's route
# above names ci/rest beside ci/db and ci/engine. The file, not the directory: its neighbours stay
# out of ci/rest.
check_route ouroboros-engine/src/ouroboros_engine/analysis/harness.py 'db.yml engine.yml'

# …and no further. The rest of the module is ci/rest's business alone, which is what
# keeps the data tier out of every controller change.
check_route ouroboros-rest/src/modules/health/health.controller.ts 'rest.yml'

# The ninth (#243), and the first that belongs to a module in a fourth language. The runner
# protocol is one contract in three places — the prose in docs/RUNNER_PROTOCOL.md, the schema
# and golden fixtures in schemas/runner-protocol/, and the Go validator in the module — and
# none of the first two lives inside the module, because neither implementation owns the
# contract. So an edit to any of them runs ci/runner, or the Go half can stop agreeing with
# the document nobody re-checked it against.
#
# The schema and fixtures reach ci/rest too since AH.3 (#251): the TypeScript gateway's codec
# is the second implementation held to them, and its parity suite runs there — the same way
# #133 added the workflow DSL. The prose stays ci/runner's alone, because the check that holds
# the document to the fixtures is verify-runner-protocol.sh, which only that workflow runs.
check_route ouroboros-runner/cmd/ouroboros-runner/main.go 'docs.yml runner.yml'
check_route ouroboros-runner/internal/conn/protocol.go 'runner.yml'
check_route schemas/runner-protocol/v1.json 'rest.yml runner.yml'
check_route schemas/runner-protocol/fixtures/expected.json 'rest.yml runner.yml'
check_route schemas/runner-protocol/fixtures/sessions/resume.json 'rest.yml runner.yml'
check_route docs/RUNNER_PROTOCOL.md 'runner.yml'

# …and the check that would notice, which is the one exception to the rule below: a change
# to scripts/ queues nothing, except where the script IS one of a workflow's steps.
check_route scripts/verify-runner-protocol.sh 'runner.yml'

# Documentation and repo tooling affect no module's build, so they queue nothing.
check_route docs/CONVENTIONS.md ''
check_route README.md ''
check_route scripts/verify-ci.sh ''

# Shared pipeline code is the deliberate exception: it belongs to every module that
# runs it, so editing it has to run all of them — ci/docs included since #1168.
check_route "$NODE_ACTION" 'docs.yml rest.yml ui.yml'
check_route "$GATE_ACTION" 'docs.yml engine.yml rest.yml ui.yml'

# The workspace root is the other exception, and it exists for the same reason (#13).
# Both TypeScript modules are Yarn workspaces: they resolve from one lockfile, against
# one manifest, through one task graph. None of those files lives under a module
# directory, so without these a change that breaks both builds would queue neither.
#
# ouroboros-web is deliberately absent — it is not a workspace, it keeps its own
# lockfile, and docker-publish.yml is its own pipeline.
for workspace_file in $WORKSPACE_FILES; do
  check_route "$workspace_file" 'rest.yml ui.yml'
done

# The data tier is one contract across three files, and ci/db asserts all of it.
# docker-compose.yml reaches ci/rest as well, for the reason above: it is where the
# PostgreSQL and Flyway images are pinned, and ouroboros-rest's unit suite fails when the
# harness's copy of those pins stops matching (#37). .env.example does not — nothing in
# ouroboros-rest reads it. It reaches ci/docs instead (#1168), whose generated configuration
# reference (#1191) is built from it.
check_route docker-compose.yml 'db.yml rest.yml'
check_route .env.example 'db.yml docs.yml'

# The documentation site (#1168). Its own directory runs ci/docs and nothing else — not even
# docker-publish.yml, which is ouroboros-web's pipeline and must stay blind to the docs.
check_route ouroboros-docs/docs/index.md 'docs.yml'
check_route ouroboros-docs/docusaurus.config.ts 'docs.yml'
check_absent "$WORKFLOWS/docker-publish.yml" 'ouroboros-docs' \
  'docker-publish.yml does not watch the docs'
# The sources of the brand copies the site holds itself to (#1166): an edit to one has to run
# the drift check, or the copy goes stale with every suite green. The tokens and the icon set
# keep reaching nothing else — ci/ui's suite does not read its own public/ icons.
check_route docs/design/tokens.css 'docs.yml'
check_route docs/brand/icon-light.png 'docs.yml'
check_route docs/mockups/assets/logo-mark.png 'docs.yml'
check_route ouroboros-ui/public/favicon-32-dark.png 'docs.yml ui.yml'
# …named file by file, so the rest of ouroboros-ui stays ci/ui's alone — the acceptance
# criterion that a UI-only change does not queue the docs.
check_route ouroboros-ui/public/manifest.webmanifest 'ui.yml'
# …except the route files: a page.tsx is a product route the docs coverage gate holds to
# docs-coverage.json (#1212), so adding one runs ci/docs on the change that added it.
check_route 'ouroboros-ui/app/(app)/dashboard/page.tsx' 'docs.yml ui.yml'
# The two runner files the CLI reference's flag drift check reads (#1203); main.go is routed
# above. The rest of the module stays ci/runner's.
check_route ouroboros-runner/install.sh 'docs.yml runner.yml'

# ---------------------------------------------------------------------------
# Toolchain pins
# ---------------------------------------------------------------------------

printf '\nToolchain pins\n'
# One Node version for both TypeScript modules, written where they share it.
check_contains "$NODE_ACTION" '^    default: "24"$' 'the TypeScript pipeline pins Node 24'
for module in ui rest docs; do
  check_absent "$WORKFLOWS/$module.yml" 'node-version' \
    "$module.yml takes the shared Node pin rather than one of its own"
done
check_contains "$WORKFLOWS/engine.yml" '^  PYTHON_VERSION: "3\.12"$' 'engine.yml pins Python 3.12'
# Go lives in runner.yml's GO_VERSION, and it is the FLOOR rather than the newest release:
# ouroboros-runner/go.mod declares `go 1.24`, and a job that built with whatever was newest
# would let a construct from a later language version land in a module that claims to compile
# with 1.24. Both files have to move together, which is what these two assert.
check_contains "$WORKFLOWS/runner.yml" '^  GO_VERSION: "1\.24"$' 'runner.yml pins Go 1.24'
check_contains ouroboros-runner/go.mod '^go 1\.24$' \
  'ouroboros-runner/go.mod declares the same floor'
# The linter is pinned to an exact release too, and installed through the Go module proxy
# rather than by piping a script from a branch.
check_contains "$WORKFLOWS/runner.yml" '^  GOLANGCI_LINT_VERSION: "v[0-9]+\.[0-9]+\.[0-9]+"$' \
  'runner.yml pins golangci-lint to a release'
# Anchored past any `#`, so the workflow may explain in a comment why it does not pipe a
# download into a shell while a step that did would still fail.
check_absent "$WORKFLOWS/runner.yml" '^[^#]*curl[^|]*\|[[:space:]]*(sh|bash)' \
  'runner.yml installs nothing by piping a download into a shell'
# The pins are only shared if they are the ones the conventions document promises.
check_contains docs/CONVENTIONS.md 'Node 24' 'docs/CONVENTIONS.md documents the Node pin'
check_contains docs/CONVENTIONS.md 'Python 3\.12' 'docs/CONVENTIONS.md documents the Python pin'
check_contains docs/CONVENTIONS.md 'Go 1\.24' 'docs/CONVENTIONS.md documents the Go pin'

# ---------------------------------------------------------------------------
# Scaffold gating
# ---------------------------------------------------------------------------

# check_gated TEXT INDENT UNGATED DESCRIPTION — assert every step in TEXT past the
# UNGATED leading ones carries the scaffold condition. Steps are counted rather than
# listed, so a step added later without the condition fails this instead of silently
# running against a module that does not exist.
#
# It takes the text rather than a file because the gate is a property of *one job*: the
# publish job below runs a Docker build that has nothing to do with a module's manifest,
# so counting its steps here would demand a condition that would be wrong on them. See
# {@link ci_job}, which is what the workflow caller narrows with.
check_gated() {
  gated_total=$(printf '%s\n' "$1" | grep -cE "^$2- (uses|name):" || true)
  gated_count=$(printf '%s\n' "$1" | grep -cF "if: steps.gate.outputs.scaffolded == 'true'" || true)
  check_equals "$((gated_total - $3))" "$gated_count" "$4"
}

# job_block FILE JOB — print one of a workflow's jobs, without the jobs that follow it.
#
# ci_job below is this for `ci`; the runner's release section reads two more jobs the same
# way, because a check that grepped the whole file would pass on a line some other job
# carries.
job_block() {
  awk -v job="$2" '
    $0 == "  " job ":" { inside = 1; print; next }
    inside && /^  [^ #]/ { inside = 0 }
    inside { print }
  ' "$1" 2>/dev/null || true
}

# ci_job FILE — print a workflow's `ci:` job, without the jobs that follow it.
#
# The next line at the same indentation ends it, which is what a sibling job looks like.
# Anything deeper — a step, a `with:` block, a comment inside the job — is part of it.
ci_job() {
  awk '
    /^  ci:$/ { inside = 1; print; next }
    inside && /^  [^ #]/ { inside = 0 }
    inside { print }
  ' "$1" 2>/dev/null || true
}

# check_no_expression FILE DESCRIPTION — assert the shell script FILE ends with, opened
# by `run: |`, contains no ${{ }} expression.
#
# An expression on an `env:` line is an assignment the runner makes before the shell
# starts; the same expression inside the script is text spliced into the shell as code.
# Only the second is a way in, and only the second is what this refuses.
check_no_expression() {
  if sed -n '/run: |/,$p' "$1" 2>/dev/null | grep -q '\${{'; then
    fail "$2 (an expression is interpolated into the script in $1)"
  else
    pass "$2"
  fi
}

printf '\nScaffold gating\n'
check_contains "$GATE_ACTION" '^  scaffolded:$' 'the gate reports whether the module is scaffolded'
check_contains "$GATE_ACTION" '^      run: \|$' 'the gate detects the manifest in a script step'
check_contains "$GATE_ACTION" '^        MODULE: \$\{\{ inputs\.module \}\}$' \
  'the gate takes its module from the environment'
check_no_expression "$GATE_ACTION" 'the gate never splices an input into its script'

check_contains "$NODE_ACTION" '^        manifest: package\.json$' \
  'the TypeScript pipeline activates on a package.json'
check_gated "$(cat "$NODE_ACTION" 2>/dev/null || true)" '    ' 1 \
  'every TypeScript step waits for the scaffold'

check_contains "$WORKFLOWS/engine.yml" '^          manifest: pyproject\.toml$' \
  'engine.yml activates on a pyproject.toml'
check_gated "$(ci_job "$WORKFLOWS/engine.yml")" '      ' 2 \
  'every engine step waits for the scaffold'

# ouroboros-db is scaffolded already — its migrations run today — so ci/db is not gated.
check_absent "$WORKFLOWS/db.yml" 'scaffold-gate' 'db.yml is not gated: its migrations exist'

# Neither is ci/runner, and for a sharper version of the same reason. The gate exists so a
# workflow can be written BEFORE its module is; #243 lands the workflow and the module in one
# change, so a gate here would be a condition that is true on every run — and a condition
# that is always true is one nobody would notice becoming always false.
check_absent "$WORKFLOWS/runner.yml" 'scaffold-gate' 'runner.yml is not gated: its module exists'

# ---------------------------------------------------------------------------
# Module pipelines
# ---------------------------------------------------------------------------

printf '\nModule pipelines\n'
# The five verbs docs/CONVENTIONS.md § 3 asks of every TypeScript module, in the order
# the issue specifies: install → lint → typecheck → test → build.
for step in 'yarn install --immutable' 'yarn lint' 'yarn typecheck' 'yarn test' 'yarn build'; do
  check_contains "$NODE_ACTION" "^      run: $step\$" "the TypeScript pipeline runs $step"
done
for module in ui rest docs; do
  check_contains "$WORKFLOWS/$module.yml" '^      - uses: \./\.github/actions/node-module$' \
    "$module.yml runs the shared TypeScript pipeline"
  check_contains "$WORKFLOWS/$module.yml" "^          module: ouroboros-$module\$" \
    "$module.yml points that pipeline at ouroboros-$module"
done
# The docs' `yarn lint` is what makes the pipeline's lint step cover the pages: ESLint, then
# Stylelint over the stylesheets, then markdownlint over docs/** (#1168).
check_contains ouroboros-docs/package.json '"lint": "eslint \. && stylelint .* && markdownlint-cli2"' \
  'ouroboros-docs lints its code, stylesheets and pages'
# Screenshots are checked, never captured, in CI (#1172).
check_contains "$WORKFLOWS/docs.yml" '^        run: yarn check:screenshots$' \
  'docs.yml checks screenshot integrity'
# The configuration reference is generated from .env.example and fails when stale (#1191).
check_contains "$WORKFLOWS/docs.yml" '^        run: yarn check:config-reference$' \
  'docs.yml checks the configuration reference is current'
# The CLI reference pages document every flag main.go's and install.sh's usage texts name (#1203).
check_contains "$WORKFLOWS/docs.yml" '^        run: yarn check:cli-flags$' \
  'docs.yml checks the CLI flags are documented'
# The coverage gate (#1212): every UI route maps to a page in docs-coverage.json.
check_contains "$WORKFLOWS/docs.yml" '^        run: yarn check:coverage$' \
  'docs.yml runs the docs coverage gate'

# The image is built and probed inside ci/docs (#1208), so the gate publish/docs waits on covers
# an image that serves nothing. Loaded, never pushed: a pull request has no credential to use.
check_contains "$WORKFLOWS/docs.yml" '^          load: true$' 'ci/docs builds the docs image locally'
check_contains "$WORKFLOWS/docs.yml" '^        run: scripts/smoke-image\.sh ouroboros-docs:smoke$' \
  'and smoke-tests it before anything is published'

# publish/docs (#1207, roadmap decision D9) is not one of IMAGE_MODULES below, on purpose: D9
# names its registry in the workflow, skips the whole job on a pull request rather than its
# credentialed steps, and adds the module's version as a third tag. Each of those is checked
# here instead. The job is read alone — from `  publish:` to the next job or the end — so a
# guard written on another job cannot satisfy it.
DOCS_PUBLISH=$(sed -n '/^  publish:$/,/^  [a-z][a-z-]*:$/p' "$WORKFLOWS/docs.yml" 2>/dev/null |
  sed '1!{/^  [a-z][a-z-]*:$/d;}')
check_contains "$WORKFLOWS/docs.yml" '^  publish:$' 'docs.yml has a publish job'
check_matches "$DOCS_PUBLISH" '^    name: publish/docs$' 'it reports as publish/docs'
# The gate: without it a red ci/docs still ships a tag.
check_matches "$DOCS_PUBLISH" '^    needs: ci$' 'nothing is published until ci/docs has passed'
# The PR guard, on the job itself: a pull request runs ci/docs only, and a fork's never
# reaches the login.
check_matches "$DOCS_PUBLISH" "^    if: github\.event_name != 'pull_request'\$" \
  'publish/docs never runs on a pull request'
check_matches "$DOCS_PUBLISH" '^      REGISTRY: ghcr\.io/nobudata$' \
  'it publishes to GHCR (#57, which moved it from D9)'
check_matches "$DOCS_PUBLISH" '^      packages: write$' 'with the permission a push needs'
check_matches "$DOCS_PUBLISH" '^      IMAGE: ouroboros-docs$' 'as the image ouroboros-docs'
check_matches "$DOCS_PUBLISH" '^          registry: ghcr\.io$' 'and logs in to that registry'
check_matches "$DOCS_PUBLISH" '^          username: \$\{\{ github\.actor \}\}$' \
  'as the run actor'
check_matches "$DOCS_PUBLISH" '^          password: \$\{\{ github\.token \}\}$' \
  "with the workflow's own token"
check_not_matches "$DOCS_PUBLISH" '\$\{\{ secrets\.' 'and no repository secret'
check_matches "$DOCS_PUBLISH" '^          context: ouroboros-docs$' \
  'the image is built from the module alone (DD.1)'
for tag in latest '\$\{\{ steps\.meta\.outputs\.short \}\}' '\$\{\{ github\.sha \}\}' \
  '\$\{\{ steps\.meta\.outputs\.version \}\}'; do
  check_matches "$DOCS_PUBLISH" "^            \\\$\\{\\{ env\\.REGISTRY \\}\\}/\\\$\\{\\{ env\\.IMAGE \\}\\}:$tag\$" \
    "it is tagged $(printf '%s' "$tag" | tr -d '\\')"
done
# Not a workspace (§ 1, limit 6): it installs from its own lockfile, so the root workspace
# files are no input of ci/docs.
for workspace_file in $WORKSPACE_FILES; do
  check_absent "$WORKFLOWS/docs.yml" "^      - \"$workspace_file\"\$" \
    "docs.yml does not watch the workspace's $workspace_file"
done

for step in 'uv sync --locked' 'uv run ruff check \.' 'uv run ruff format --check \.' 'uv run pytest'; do
  check_contains "$WORKFLOWS/engine.yml" "^        run: $step\$" \
    "engine.yml runs $(printf '%s' "$step" | tr -d '\\')"
done

check_contains "$WORKFLOWS/db.yml" '^        run: scripts/verify-dev-env\.sh$' \
  'db.yml asserts the migration and data-tier contract'

# The Go module's verbs, and it runs them THROUGH ITS MAKEFILE rather than as `go`
# invocations of its own (docs/CONVENTIONS.md § 1, limit 3). That is the whole point of the
# Makefile: a `go test -race` written into this workflow would be a second definition of what
# testing this module means, and the one CI used would be the one nobody could run locally.
for step in 'make install' 'make format' 'make lint' 'make typecheck' 'make test' 'make build'; do
  check_contains "$WORKFLOWS/runner.yml" "^        run: $step\$" "runner.yml runs $step"
done
check_contains "$WORKFLOWS/runner.yml" '^        working-directory: ouroboros-runner$' \
  'runner.yml runs them from the module directory'
check_contains ouroboros-runner/Makefile '^test:$' \
  'ouroboros-runner/Makefile defines the verb CI calls'
check_contains ouroboros-runner/Makefile 'go test -race' \
  'and `make test` is the one that carries the race detector'

# The contract's own check, run from the repository root because its subject spans three
# directories — the document in docs/, the schema and fixtures in schemas/, and the Go
# constants in the module. Without this step the three can stop describing the same protocol
# with every suite still green.
check_contains "$WORKFLOWS/runner.yml" '^        run: scripts/verify-runner-protocol\.sh$' \
  'runner.yml verifies the protocol contract'
check_executable scripts/verify-runner-protocol.sh \
  'scripts/verify-runner-protocol.sh is executable'

# ---------------------------------------------------------------------------
# The runner's cross-compile matrix (#243)
# ---------------------------------------------------------------------------

# The agent is the one module whose artefact is a binary, and mockup 08's runners table names
# three architectures it has to exist for. A `linux/arm64` or `darwin/arm64` binary cannot be
# RUN on the x86_64 runner, so the matrix answers the question that can be answered on every
# pull request: does the change still compile for every machine the farm supports?
#
# It is not a formality. internal/telemetry carries a build-tagged file per platform — a
# /proc/meminfo reader for Linux and a sysctl one for macOS — and a platform nobody builds is
# a file that breaks on the release that first needs it.

printf '\nRunner cross-compile matrix\n'

RUNNER_WORKFLOW="$WORKFLOWS/runner.yml"

check_contains "$RUNNER_WORKFLOW" '^  cross:$' 'runner.yml carries a cross-compile job'
check_contains "$RUNNER_WORKFLOW" '^    name: cross/runner \(\$\{\{ matrix\.target \}\}\)$' \
  'each target reports as a check named for it'
# Behind the same gate a publish job would be: a cross build of a checkout that does not lint
# or test is an artefact nothing has run.
check_contains "$RUNNER_WORKFLOW" '^    needs: ci$' \
  'nothing is cross-compiled until ci/runner has passed'
# One target failing must not cancel the others — which of the three broke is the information.
check_contains "$RUNNER_WORKFLOW" '^      fail-fast: false$' \
  'a failing target does not cancel its siblings'

for target in linux/x86_64 linux/arm64 darwin/arm64; do
  check_contains "$RUNNER_WORKFLOW" "^          - $target\$" "the matrix builds $target"
  # …and the module's README says so too, since it is where somebody looks first.
  check_contains ouroboros-runner/README.md "$(printf '%s' "$target" | sed 's#/#/#')" \
    "ouroboros-runner/README.md names $target"
done

# The cross build goes through the module's own verb as well, narrowed to one target.
check_contains "$RUNNER_WORKFLOW" 'make cross TARGETS=' \
  'the matrix cross-compiles through the module Makefile'
check_contains ouroboros-runner/Makefile '^cross:$' \
  'ouroboros-runner/Makefile defines that verb'

# ---------------------------------------------------------------------------
# The runner's release (#248)
# ---------------------------------------------------------------------------

# The agent's published artefact is a GitHub release — three binaries, install.sh and a
# SHA256SUMS over them — rather than an image, and it reaches machines nobody here
# administers. So the checks are about what a release can be: assembled from a checkout
# ci/runner passed, published only from main, never a rebuild of what was checked, and the
# ONE place in this repository with write access, granted to that job alone. A write
# permission that drifted up to the workflow would hand it to every job, pull requests'
# included.

printf '\nRunner release\n'

package_job=$(job_block "$RUNNER_WORKFLOW" package)
release_job=$(job_block "$RUNNER_WORKFLOW" release)

check_matches "$package_job" '^    name: package/runner$' \
  'runner.yml assembles the release in a job reporting as package/runner'
check_matches "$package_job" '^    needs: ci$' 'nothing is packaged until ci/runner has passed'
check_matches "$package_job" '^        run: make release$' \
  'the release is assembled by the module Makefile'
check_matches "$package_job" 'sha256sum -c SHA256SUMS' \
  'and its checksums are verified before it is uploaded'
check_not_matches "$package_job" 'contents: write' 'packaging is read-only'

check_matches "$release_job" '^    name: release/runner$' \
  'runner.yml publishes the release in a job reporting as release/runner'
check_matches "$release_job" '^    needs: \[ci, cross, package\]$' \
  'nothing is published until ci/runner, every cross target and the package have passed'
check_matches "$release_job" "^    if: github.event_name == 'push' && github.ref == 'refs/heads/main'\$" \
  'a release is published from a push to main and nothing else'
check_matches "$release_job" '^      contents: write$' 'the release job is granted the write it needs'
check_equals 1 "$(grep -cE '^[[:space:]]*contents: write$' "$RUNNER_WORKFLOW" 2>/dev/null || true)" \
  'and it is the only grant of write in runner.yml'
check_matches "$release_job" 'uses: actions/download-artifact@v[0-9]' \
  'it publishes the packaged bytes rather than rebuilding them'
check_matches "$release_job" 'gh release view' 'and never replaces a release that exists'

# The installer is linted like any other code that runs on somebody else's machine, by a
# shellcheck pinned to a release and to that release's digest.
check_exists ouroboros-runner/install.sh 'ouroboros-runner ships an installer'
check_contains ouroboros-runner/Makefile '^release:$' 'ouroboros-runner/Makefile defines the release verb'
check_contains ouroboros-runner/Makefile 'shellcheck' 'ouroboros-runner/Makefile lints install.sh with shellcheck'
check_contains "$RUNNER_WORKFLOW" '^  SHELLCHECK_VERSION: "v[0-9]+\.[0-9]+\.[0-9]+"$' \
  'runner.yml pins shellcheck to a release'
check_contains "$RUNNER_WORKFLOW" '^  SHELLCHECK_SHA256: "[0-9a-f]{64}"$' \
  "and to that release's digest"

# The runner image (#1844) is built from the release directory and published by the release
# job beside the binaries, tagged v<VERSION>. Packaging builds it for both architectures
# without pushing, so a broken Dockerfile fails the pull request that broke it.
check_exists ouroboros-runner/Dockerfile 'ouroboros-runner ships a Dockerfile'
check_contains ouroboros-runner/Dockerfile '^COPY .*ouroboros-runner-linux-\$\{TARGETARCH\}' \
  'the image carries the released binary, not a source build'
check_contains ouroboros-runner/Dockerfile '^VOLUME /var/lib/ouroboros-runner$' \
  'the image keeps its state on a volume'
check_matches "$package_job" '--platform linux/amd64,linux/arm64' \
  'package/runner builds the image for both architectures without pushing it'
check_not_matches "$package_job" '--push' 'packaging pushes no image'
check_matches "$release_job" 'docker/login-action@v[0-9]' 'release/runner logs in to the registry'
check_matches "$release_job" '^          registry: ghcr\.io$' 'which is GHCR (#57)'
check_matches "$release_job" '^      packages: write$' 'with the permission a push needs'
check_matches "$release_job" '^          REGISTRY: ghcr\.io/nobudata$' \
  "under the organisation's namespace"
check_matches "$release_job" '--push' 'release/runner publishes the image'
check_matches "$release_job" 'ouroboros-runner:v\$version' \
  'the image is tagged v<VERSION> beside the binaries'
check_matches "$release_job" 'imagetools inspect' 'and a published tag is never replaced'

# ---------------------------------------------------------------------------
# The database's live pass (#24)
# ---------------------------------------------------------------------------

# Everything else `ci/db` runs is a file read, and a file read cannot tell whether a
# migration applies or whether the schema it leaves behind enforces what it claims. These
# assert that the half which needs a running PostgreSQL is still wired in: a database is
# started, the migrations are applied to it from empty, Flyway is asked to validate what
# it wrote, and both `.sql` assertion suites are run against the result.
#
# What each of those steps *proves* is the suites' business; what this proves is that
# they are still invoked, because a live pass silently dropped from the workflow looks
# exactly like a data tier with nothing wrong with it.

printf '\nDatabase live pass\n'

DB_WORKFLOW="$WORKFLOWS/db.yml"

check_contains "$DB_WORKFLOW" '^    services:$' 'db.yml starts a database to migrate'
# The same gate the compose file uses, and named the same way: pg_isready probing as the
# OS user reports ready while the database being created is still absent, so a run
# without -U/-d races initdb rather than waiting for it.
check_contains "$DB_WORKFLOW" 'pg_isready -U .* -d ' \
  'db.yml waits on a healthcheck that names the role and database'

# The commands a developer runs, so CI and a laptop apply the same checkout under the
# same rules — both read ouroboros-db/flyway.toml through -workingDirectory.
check_contains "$DB_WORKFLOW" '^        run: ouroboros-db/scripts/migrate$' \
  'db.yml migrates a clean database'
check_contains "$DB_WORKFLOW" '^        run: ouroboros-db/scripts/validate$' \
  'db.yml validates what it applied'

# `validate` compares checksums, so a unique index on the wrong columns or a cascade
# left off passes it untouched. constraints.sql is what asks the schema to refuse things.
check_contains "$DB_WORKFLOW" 'tests/constraints\.sql' \
  'db.yml asserts what the schema enforces'

# The seed's own leg. It needs the overlay, because ${ouro_dev_seed} is false in every
# configuration but that one — which is the guard, and is also why this cannot simply be
# asserted against the database above.
check_contains "$DB_WORKFLOW" 'flyway\.seed\.toml' \
  'db.yml migrates a second database with the dev-seed overlay'
check_contains "$DB_WORKFLOW" 'tests/seed\.sql' \
  'db.yml asserts what the seed put there'

# The drift check's two halves (#710). Neither is redundant: the first asks whether the
# applied schema still satisfies the library, the second whether the library still wants
# what the committed snapshot says. A repository that ran only the first would pass every
# day until an upgrade landed and then fail with no record of what changed.
check_contains "$DB_WORKFLOW" 'betterauth-schema\.mjs --applied' \
  'db.yml asserts the applied schema still satisfies BetterAuth'
check_contains "$DB_WORKFLOW" 'betterauth-schema\.mjs --check' \
  'db.yml asserts the committed snapshot still describes what BetterAuth expects'

# The workflow schema drift check (#137), both halves of it. The seeds are validated as stored
# rows, so the step has to read them out of the seeded database and hand them to the verb — a
# job running only the first half validates nothing, and one running only the second has no
# rows to give it.
check_contains "$DB_WORKFLOW" 'tests/lib/seeded-definitions\.sql' \
  'db.yml reads every seeded workflow definition out of the seeded database'
check_contains "$DB_WORKFLOW" 'workflow-dsl-drift\.mjs' \
  'db.yml validates every seeded workflow definition against the DSL schema'

# The planning invariants (#276), both halves. The suite is what says the seeded rows hold every
# invariant; the verifier is what says the suite would notice if they did not — a planted cycle
# is data, so no mutation of the schema can stand in for it.
check_contains "$DB_WORKFLOW" 'tests/planning-invariants\.sql' \
  'db.yml asserts the planning invariants against the seeded database'
check_contains "$DB_WORKFLOW" 'tests/verify-planning-invariants\.sh' \
  'db.yml plants bad planning rows and requires the invariants to go red'

# The Build Analyzer's (#509), the same two halves — and a third: the change-point analyzer run
# over the seeded corpus, which needs the engine's environment in the job before it.
check_contains "$DB_WORKFLOW" 'tests/analyzer-invariants\.sql' \
  'db.yml asserts the analyzer invariants against the seeded database'
check_contains "$DB_WORKFLOW" 'tests/verify-analyzer-invariants\.sh' \
  'db.yml plants bad analysis rows and requires the invariants to go red'
check_contains "$DB_WORKFLOW" '^        run: uv sync --locked$' \
  'db.yml prepares the engine environment the rediscovery runs in'
check_contains "$DB_WORKFLOW" 'tests/verify-analyzer-rediscovery\.sh' \
  'db.yml runs the change-point analyzer over the seeded corpus'

# The Settings page's (#484), the same two halves: the seeded rows hold every invariant, and each
# goes red when its rule is broken.
check_contains "$DB_WORKFLOW" 'tests/settings-invariants\.sql' \
  'db.yml asserts the settings invariants against the seeded database'
check_contains "$DB_WORKFLOW" 'tests/verify-settings-invariants\.sh' \
  'db.yml plants bad settings rows and requires the invariants to go red'

# The Needs-You inbox's (#460), the same two halves.
check_contains "$DB_WORKFLOW" 'tests/inbox-invariants\.sql' \
  'db.yml asserts the inbox invariants against the seeded database'
check_contains "$DB_WORKFLOW" 'tests/verify-inbox-invariants\.sh' \
  'db.yml plants bad inbox rows and requires the invariants to go red'

# Mockup 20's copilot seed (#558), the same two halves.
check_contains "$DB_WORKFLOW" 'tests/copilot-invariants\.sql' \
  'db.yml asserts the copilot invariants against the seeded database'
check_contains "$DB_WORKFLOW" 'tests/verify-copilot-invariants\.sh' \
  'db.yml plants bad copilot rows and requires the invariants to go red'

# Mockup 19's chat seed (#534), the same two halves.
check_contains "$DB_WORKFLOW" 'tests/chat-invariants\.sql' \
  'db.yml asserts the chat invariants against the seeded database'
check_contains "$DB_WORKFLOW" 'tests/verify-chat-invariants\.sh' \
  'db.yml plants bad chat rows and requires the invariants to go red'

# It reads the library out of the installed dependency, so the job has to install and
# build. Without the build the check cannot load the configuration that decides the
# schema, and would fail for a reason that has nothing to do with drift.
check_contains "$DB_WORKFLOW" '^        run: yarn install --immutable$' \
  'db.yml installs the workspace the drift check reads the library from'
check_contains "$DB_WORKFLOW" '^        run: yarn workspace ouroboros-rest build$' \
  'db.yml builds the auth configuration the drift check loads'

# The live pass's connection parameters must not be in job scope. OURO_DB_* present in
# the environment is the last word in run.sh's precedence, and the module's tooling suite
# — which db.yml runs before the live pass — is the suite that tests that precedence by
# writing .env files and asserting what Flyway would have been given. Declared job-wide
# they make it assert the workflow instead, and it fails. Six spaces is job scope; a step
# that sets them for itself and everything after it is indented deeper than this.
check_absent "$DB_WORKFLOW" '^      OURO_[A-Z0-9_]+:' \
  'db.yml keeps the live pass out of the tooling tests scope'

# PostgreSQL is pinned in three places that have to agree. The service container is one;
# POSTGRES_IMAGE — the image the psql steps run the `.sql` suites from — is the second,
# and it is a second place rather than the same one because the `env` context is not
# available to a service definition; the development stack is the third, and the point
# of the whole job is that a pull request proves what a developer will get.
#
# `head -n 1` throughout: the first match is the one that matters, and a file with none
# yields the empty string, which fails the comparison with the reason printed.
db_service_image=$(sed -n 's/^        image: \(postgres:[^ ]*\)$/\1/p' "$DB_WORKFLOW" 2>/dev/null | head -n 1)
db_client_image=$(sed -n 's/^ *echo "POSTGRES_IMAGE=\(postgres:[^"]*\)"$/\1/p' "$DB_WORKFLOW" 2>/dev/null | head -n 1)
compose_image=$(sed -n 's/^    image: \(postgres:[^ ]*\)$/\1/p' docker-compose.yml 2>/dev/null | head -n 1)

check_matches "$compose_image" '^postgres:[0-9]' 'the compose stack pins a PostgreSQL version'
check_equals "$compose_image" "$db_service_image" \
  'db.yml migrates the PostgreSQL the development stack pins'
check_equals "$compose_image" "$db_client_image" \
  'db.yml runs the assertion suites from that same image'

# ---------------------------------------------------------------------------
# The published images
# ---------------------------------------------------------------------------

# Every module that ships an image is published by its own `ci/<module>` workflow rather
# than by a pipeline of its own. That placement is the whole
# contract: `needs: ci` is what makes a tag mean *this passed*, and a second workflow
# watching the same directory would publish on a schedule nothing orders against the
# checks. `ci/db` proves the migrations apply, `ci/rest` runs the service against a
# migrated PostgreSQL, `ci/ui` and `ci/engine` lint, test and build — and in each case the
# job below turns exactly that checkout into the artefact a deployment runs.
#
# The other half is that a pull request still *builds* the image without needing a
# credential to do it, because a Dockerfile that stopped building is worth reporting on
# the change that broke it rather than on the merge that publishes it.
#
# What each image *is* — the pinned base, the dropped root, the ignore file that governs
# its context — is scripts/verify-dev-env.sh's half of this for `ouroboros-db`, and each
# module's own container test's for the rest.

printf '\nPublished images\n'

# Where each image is built from, which is the one thing that differs between them.
# `ouroboros-ui` and `ouroboros-rest` are Yarn workspaces: the lockfile they install from
# is at the repository root, so a context of the module alone could not run an immutable
# install, and BuildKit reads their `Dockerfile.dockerignore` in preference to the root's.
# The other two install nothing through the workspace, so their context is the module
# directory and their own `.dockerignore` is the allow-list. See docs/CONVENTIONS.md § 5.
image_context() {
  case $1 in
    ui | rest) printf '.\n' ;;
    *) printf 'ouroboros-%s\n' "$1" ;;
  esac
}

for module in $IMAGE_MODULES; do
  workflow="$WORKFLOWS/$module.yml"
  image="ouroboros-$module"
  context=$(image_context "$module")

  check_exists "$image/Dockerfile" "$image has an image to publish"
  check_contains "$workflow" '^  publish:$' "$module.yml publishes it"
  check_contains "$workflow" "^    name: publish/$module\$" \
    "the publish job reports as publish/$module"
  # The gate. Without it a red ci/<module> still ships a tag, which is an artefact that
  # nothing has run.
  check_contains "$workflow" '^    needs: ci$' \
    "nothing is published until ci/$module has passed"
  check_contains "$workflow" "^          file: $image/Dockerfile\$" \
    "$module.yml builds that Dockerfile"
  # The `.` is escaped for the match: an unescaped one is an extended-regex wildcard, and
  # a check that passed on any single-character context would not be checking anything.
  check_contains "$workflow" "^          context: $(printf '%s' "$context" | sed 's/\./\\./g')\$" \
    "$module.yml builds it from $context"

  publish_job=$(job_block "$workflow" publish)

  # A push on a pull request is a tag moved by a change nobody has merged. The two steps
  # that reach the registry, the login and the push, each carry the condition.
  publish_guarded=$(printf '%s\n' "$publish_job" |
    grep -cF "if: github.event_name != 'pull_request'" || true)
  check_equals 2 "$publish_guarded" \
    "both of $module.yml's registry steps stop on a pull request"
  # The build itself is not among them: it runs on every event, which is what makes a
  # broken Dockerfile a pull request failure rather than a merge failure.
  check_contains "$workflow" '^          push: false$' \
    "$module.yml builds the image on a pull request too"

  # GHCR (#57), reached with the workflow's own token: there is no registry secret to
  # hold, and `packages: write` is what lets that token push.
  check_matches "$publish_job" '^      REGISTRY: ghcr\.io/nobudata$' \
    "$module.yml publishes to GHCR"
  check_matches "$publish_job" '^      packages: write$' "$module.yml's publish job may push packages"
  check_matches "$publish_job" '^          registry: ghcr\.io$' "$module.yml logs in to GHCR"
  check_matches "$publish_job" '^          password: \$\{\{ github\.token \}\}$' \
    "$module.yml logs in with the workflow's own token"
  check_not_matches "$publish_job" '\$\{\{ secrets\.' \
    "$module.yml's publish job holds no repository secret"

  # `latest` is what a deployment tracking main pulls; the commit is what a rollback
  # names, short for a person to type and full for the stack release to resolve
  # (scripts/release.sh). These modules are versioned independently and none of them tags
  # a release, so the commit is the only identifier that says exactly what is inside.
  check_matches "$publish_job" '^        run: echo "short=\$\{GITHUB_SHA::7\}" >> "\$GITHUB_OUTPUT"$' \
    "$module.yml names the short commit"
  check_contains "$workflow" "/$image:latest\$" "the published image is tagged latest"
  check_contains "$workflow" "/$image:\\\$\\{\\{ steps\\.commit\\.outputs\\.short \\}\\}\$" \
    'and with the short commit'
  check_contains "$workflow" "/$image:\\\$\\{\\{ github\\.sha \\}\\}\$" \
    'and with the commit that built it, which is the tag that cannot move'
done

# The stack release reads and re-tags the images, so it has to look where they are pushed.
RELEASE_WORKFLOW="$WORKFLOWS/release.yml"
check_contains "$RELEASE_WORKFLOW" '^      REGISTRY: ghcr\.io/nobudata$' \
  'release.yml reads the images from GHCR'
check_contains "$RELEASE_WORKFLOW" '^      packages: write$' 'and may add the release tag'
check_contains "$RELEASE_WORKFLOW" '^          registry: ghcr\.io$' 'logging in to GHCR'

# The override that runs the published images in the development stack (#57).
GHCR_COMPOSE=docker-compose.ghcr.yml
check_exists "$GHCR_COMPOSE" "$GHCR_COMPOSE runs the published images"
for module in ui rest engine; do
  check_contains "$GHCR_COMPOSE" \
    "^    image: ghcr\\.io/nobudata/ouroboros-$module:\\\$\\{OURO_VERSION:-latest\\}\$" \
    "$GHCR_COMPOSE pulls ouroboros-$module"
done
check_equals 3 "$(grep -c '^    build: !reset null$' "$GHCR_COMPOSE" 2>/dev/null || true)" \
  "$GHCR_COMPOSE builds none of the three locally"

# ---------------------------------------------------------------------------
# Documentation
# ---------------------------------------------------------------------------

printf '\nDocumentation\n'
for module in $MODULES; do
  check_contains docs/CONVENTIONS.md "ci/$module" "docs/CONVENTIONS.md documents the ci/$module check"
done
check_contains README.md 'ci/ui' 'README.md names the status checks a pull request runs'

check_summary
