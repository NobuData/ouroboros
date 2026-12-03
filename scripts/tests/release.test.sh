#!/usr/bin/env sh
#
# release.test.sh — tests for scripts/release.sh (EQ.1, #1610).
#
# It builds a throwaway repository shaped like this one — the four module workflows with their
# push filters, each module's version manifest, Flyway migrations, a runner release tag — and
# moves its main line by merge commits, the way pull requests do. Against it, it checks that:
#
#   * resolve names, per image, the newest main-line (merge) commit its workflow's push filter
#     matches — never a commit inside a merged branch, and never one the filter ignores;
#   * gate passes only when the newest e2e run on the same image set succeeded, and refuses a
#     red one or a missing one;
#   * check-version refuses a malformed version, one not above the previous release, and one
#     that keeps the minor although a migration was added;
#   * manifest writes a document schemas/release/v1.json accepts, with the module versions, the
#     schema version, the runner release and the previous release filled in;
#   * notes takes a release's section of the Releases page and refuses one without operator notes.
#
# Usage:
#   scripts/tests/release.test.sh   # or scripts/run-tests.sh for the suite
#
# Exit status: 0 all assertions passed / 1 at least one failed.

set -u

unset CDPATH
TEST_DIR=$(cd -- "$(dirname -- "$0")" && pwd)
SCRIPTS_DIR=$(dirname -- "$TEST_DIR")
ROOT=$(dirname -- "$SCRIPTS_DIR")
RELEASE="$SCRIPTS_DIR/release.sh"

. "$SCRIPTS_DIR/lib/checks.sh"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT HUP INT TERM
repo="$work/repo"

# The schema check needs ajv; the root workspace's install has it.
NODE_PATH="$ROOT/node_modules${NODE_PATH:+:$NODE_PATH}"
export NODE_PATH

export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.com
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.com

# workflow NAME GLOB... — a module workflow whose push filter is the globs, written the way this
# repository writes them (scripts/lib/parse-workflow-paths.awk's grammar).
workflow() {
  name=$1
  shift
  {
    printf 'name: %s\n\non:\n  push:\n    branches: [main]\n    paths:\n' "$name"
    for glob in "$@"; do printf '      - "%s"\n' "$glob"; done
    printf '  pull_request:\n    branches: [main]\n  workflow_dispatch:\n\njobs: {}\n'
  } > "$repo/.github/workflows/$name.yml"
}

# merge BRANCH MESSAGE — change files on a branch with one commit (the caller's edits, staged
# first), then merge it into main with a merge commit, as a pull request does. Prints the merge.
merge() {
  git -C "$repo" add -A
  git -C "$repo" commit -qm "$2 (branch)"
  git -C "$repo" checkout -q main
  git -C "$repo" merge -q --no-ff -m "Merge $1" "$1"
  git -C "$repo" rev-parse HEAD
}

# branch NAME — start a branch off main.
branch() {
  git -C "$repo" checkout -q -b "$1" main
}

# run_release ARG... — run release.sh inside the repository; output in $out, status in $status.
run_release() {
  out=$(cd "$repo" && "$RELEASE" "$@" 2>&1)
  status=$?
}

mkdir -p "$repo/.github/workflows" "$repo/ouroboros-db/migrations" "$repo/ouroboros-rest" \
  "$repo/ouroboros-engine" "$repo/ouroboros-ui" "$repo/ouroboros-runner" "$repo/shared"
git -C "$repo" init -q -b main
workflow db 'ouroboros-db/**'
workflow rest 'ouroboros-rest/**' 'ouroboros-db/migrations/**' 'shared/**'
workflow engine 'ouroboros-engine/**'
workflow ui 'ouroboros-ui/**' 'shared/**'
for m in db rest ui; do printf '{ "name": "ouroboros-%s", "version": "0.1.0" }\n' "$m" > "$repo/ouroboros-$m/package.json"; done
printf '[project]\nname = "ouroboros-engine"\nversion = "0.5.0"\n' > "$repo/ouroboros-engine/pyproject.toml"
printf 'create table a ();\n' > "$repo/ouroboros-db/migrations/V1__a.sql"
printf 'create table b ();\n' > "$repo/ouroboros-db/migrations/V2__b.sql"
printf -- '-- seed\n' > "$repo/ouroboros-db/migrations/R__seed.sql"
printf '0.9.0\n' > "$repo/ouroboros-runner/VERSION"
printf 'readme\n' > "$repo/README.md"
git -C "$repo" add -A
git -C "$repo" commit -qm initial
initial=$(git -C "$repo" rev-parse HEAD)
git -C "$repo" tag ouroboros-runner-v0.9.0

# --- resolve ------------------------------------------------------------------------------------
printf '\nresolve\n'

branch b1
printf '{ "name": "ouroboros-rest", "version": "0.1.1" }\n' > "$repo/ouroboros-rest/package.json"
m_rest=$(merge b1 'rest change')
branch_commit=$(git -C "$repo" rev-parse b1)

branch b2
printf 'docs\n' >> "$repo/README.md"
m_docs=$(merge b2 'docs only')

branch b3
printf 'shared\n' > "$repo/shared/x.txt"
m_shared=$(merge b3 'shared change')

branch b4
printf 'more docs\n' >> "$repo/README.md"
m_docs2=$(merge b4 'docs again')

run_release resolve "$m_rest"
check_equals 0 "$status" 'resolve answers for a commit every module has a history at'
check_equals "ouroboros-db	$initial
ouroboros-rest	$m_rest
ouroboros-engine	$initial
ouroboros-ui	$initial" "$out" 'each image is the newest main-line commit its push filter matches'
check_not_matches "$out" "$branch_commit" 'a commit inside a merged branch never names an image'

run_release resolve "$m_docs2"
check_equals "ouroboros-db	$initial
ouroboros-rest	$m_shared
ouroboros-engine	$initial
ouroboros-ui	$m_shared" "$out" 'a change outside every filter names no image; a shared glob names both'

run_release resolve "$m_docs"
check_equals "ouroboros-rest	$m_rest" "$(printf '%s\n' "$out" | grep ouroboros-rest)" \
  'a commit the filter ignores keeps the previous image'

run_release resolve no-such-ref
check_equals 1 "$status" 'an unknown ref is refused'
check_matches "$out" 'no such commit' 'the refusal names the reason'

run_release resolve
check_equals 2 "$status" 'resolve without a ref is a usage error'

# A workflow whose push filter cannot be read cannot vouch for an image.
branch b5
printf 'name: ui\non: [push]\njobs: {}\n' > "$repo/.github/workflows/ui.yml"
m_broken=$(merge b5 'break the ui filter')
run_release resolve "$m_broken"
check_equals 1 "$status" 'a push filter that cannot be read is refused'
check_matches "$out" 'cannot read a push filter from .github/workflows/ui.yml' 'and the workflow is named'
git -C "$repo" reset -q --hard "$m_docs2"

# --- gate ---------------------------------------------------------------------------------------
printf '\ngate\n'

gate() {
  out=$(cd "$repo" && printf '%b' "$1" | "$RELEASE" gate "$2" 2>&1)
  status=$?
}

# m_docs2 and m_shared are the same set; m_rest is another.
gate "$m_docs2\tsuccess\t300\thttps://github.com/o/r/actions/runs/300\n" "$m_docs2"
check_equals 0 "$status" 'a green run at the tagged commit passes'
check_equals "300	https://github.com/o/r/actions/runs/300	$m_docs2" "$out" 'and names the run'

gate "$m_shared\tsuccess\t200\thttps://github.com/o/r/actions/runs/200\n" "$m_docs2"
check_equals 0 "$status" 'a green run at another commit with the same image set passes'

gate "$m_docs2\tfailure\t301\thttps://github.com/o/r/actions/runs/301\n$m_shared\tsuccess\t200\thttps://github.com/o/r/actions/runs/200\n" "$m_docs2"
check_equals 1 "$status" 'a red newest run for the set refuses, even with an older green one'
check_matches "$out" 'runs/301\) concluded failure' 'the refusal names the red run'

gate "$m_rest\tsuccess\t100\thttps://github.com/o/r/actions/runs/100\n" "$m_docs2"
check_equals 1 "$status" 'a green run on a different image set does not count'
check_matches "$out" 'no completed e2e run tested this image set' 'the refusal says no run tested it'

gate "$m_docs2\tsuccess\t300\thttps://github.com/o/r/actions/runs/300\n" "$m_docs2"
gate "0123456789abcdef0123456789abcdef01234567\tsuccess\t400\thttps://github.com/o/r/actions/runs/400\n$m_docs2\tsuccess\t300\thttps://github.com/o/r/actions/runs/300\n" "$m_docs2"
check_equals 0 "$status" 'a run on a commit this clone lacks is skipped, not trusted'
check_matches "$out" '^300' 'the next run on the set decides'

gate '' "$m_docs2"
check_equals 1 "$status" 'no runs at all refuses'

# --- check-version ------------------------------------------------------------------------------
printf '\ncheck-version\n'

run_release check-version 0.1.0 "$m_docs2"
check_equals 1 "$status" 'a version without its v is refused'
run_release check-version v0.1 "$m_docs2"
check_equals 1 "$status" 'a version with two numbers is refused'
run_release check-version v01.0.0 "$m_docs2"
check_equals 1 "$status" 'a version with a leading zero is refused'

run_release check-version v0.1.0 "$m_docs2"
check_equals 0 "$status" 'the first release passes'
check_equals '' "$out" 'and has no previous release'

git -C "$repo" tag v0.1.0 "$m_docs2"
run_release check-version v0.1.0 "$m_docs2"
check_equals 0 "$status" 'the tag being released is not its own previous release'

branch b6
printf 'readme 3\n' >> "$repo/README.md"
m_after=$(merge b6 'no migrations')
run_release check-version v0.1.1 "$m_after"
check_equals 0 "$status" 'a patch without a migration passes'
check_equals v0.1.0 "$out" 'and names the previous release'

run_release check-version v0.1.0 "$m_after"
check_equals 1 "$status" 'a version already released from another commit is refused'
check_matches "$out" 'already the release of another commit' 'the refusal says it is spent'
run_release check-version v0.0.9 "$m_after"
check_equals 1 "$status" 'a version below the previous release is refused'
check_matches "$out" 'not above the previous release v0.1.0' 'the refusal names the previous release'

branch b7
printf 'create table c ();\n' > "$repo/ouroboros-db/migrations/V3__c.sql"
m_migration=$(merge b7 'a migration')
run_release check-version v0.1.1 "$m_migration"
check_equals 1 "$status" 'a patch that adds a migration is refused'
check_matches "$out" 'minor must increment.*V3__c.sql' 'the refusal names the migration'
run_release check-version v0.2.0 "$m_migration"
check_equals 0 "$status" 'a minor that adds a migration passes'
run_release check-version v1.0.0 "$m_migration"
check_equals 0 "$status" 'a major that adds a migration passes'

# --- manifest -----------------------------------------------------------------------------------
printf '\nmanifest\n'

branch b8
printf '0.10.0\n' > "$repo/ouroboros-runner/VERSION"
m_runner=$(merge b8 'runner 0.10.0')
git -C "$repo" tag ouroboros-runner-v0.10.0 "$m_runner"

digests="$work/digests.tsv"
{
  printf 'ouroboros-db\tsha256:%064d\n' 1
  printf 'ouroboros-rest\tsha256:%064d\n' 2
  printf 'ouroboros-engine\tsha256:%064d\n' 3
  printf 'ouroboros-ui\tsha256:%064d\n' 4
} > "$digests"

manifest() {
  out=$(cd "$repo" && OURO_RELEASE_REGISTRY=registry.example.com OURO_RELEASE_DATE=2026-12-03T17:00:00Z \
    "$RELEASE" manifest "$@" 2> "$work/manifest.err")
  status=$?
}

manifest v0.2.0 "$m_runner" "$digests" 555 https://github.com/o/r/actions/runs/555 v0.1.0
check_equals 0 "$status" 'manifest writes a document'
printf '%s\n' "$out" > "$work/release.json"
check_run 'the manifest validates against schemas/release/v1.json' \
  node "$SCRIPTS_DIR/lib/validate-json.cjs" "$ROOT/schemas/release/v1.json" "$work/release.json"

field() {
  node -e 'const d = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const v = new Function("d", "return (" + process.argv[2] + ");")(d);
    process.stdout.write(v === null ? "null" : String(v));' "$work/release.json" "$1"
}
check_equals v0.2.0 "$(field d.version)" 'the version'
check_equals "$m_runner" "$(field d.commit)" 'the release commit'
check_equals "$m_migration" "$(field 'd.images["ouroboros-db"].commit')" 'the database image is the migration commit'
check_equals "$m_migration" "$(field 'd.images["ouroboros-rest"].commit')" 'REST is rebuilt by a migration too'
check_equals 0.1.1 "$(field 'd.images["ouroboros-rest"].moduleVersion')" 'a package.json module version'
check_equals 0.5.0 "$(field 'd.images["ouroboros-engine"].moduleVersion')" 'the engine version from pyproject.toml'
check_equals "sha256:$(printf '%064d' 3)" "$(field 'd.images["ouroboros-engine"].digest')" 'the digest from the digests file'
check_equals "registry.example.com/ouroboros-ui" "$(field 'd.images["ouroboros-ui"].image')" 'the image repository'
check_equals "v0.2.0,$m_shared" "$(field 'd.images["ouroboros-ui"].tags')" 'the image tags: the release, then the commit'
check_equals 3 "$(field d.schemaVersion)" 'the schema version is the newest V migration, not the repeatable one'
check_equals ouroboros-runner-v0.10.0 "$(field d.runner.tag)" 'the newest runner release on the history'
check_equals 0.10.0 "$(field d.runner.version)" 'its VERSION'
check_equals v0.1.0 "$(field d.upgradesFrom)" 'the previous release it upgrades from'
check_equals 555 "$(field d.e2e.runId)" 'the e2e run'

manifest v0.1.0 "$initial" "$digests" 1 https://github.com/o/r/actions/runs/1
printf '%s\n' "$out" > "$work/release.json"
check_equals null "$(field d.upgradesFrom)" 'the first release upgrades from nothing'
check_equals ouroboros-runner-v0.9.0 "$(field d.runner.tag)" 'a release before a runner tag names the older runner'

head -n 3 "$digests" > "$work/three.tsv"
manifest v0.2.0 "$m_runner" "$work/three.tsv" 555 https://github.com/o/r/actions/runs/555
check_equals 1 "$status" 'a missing digest is refused'
check_contains "$work/manifest.err" 'no digest for ouroboros-ui' 'the refusal names the image'

out=$(cd "$repo" && "$RELEASE" manifest v0.2.0 "$m_runner" "$digests" 555 u 2>&1)
check_matches "$out" 'OURO_RELEASE_REGISTRY' 'the registry is required'

# --- notes --------------------------------------------------------------------------------------
printf '\nnotes\n'

cat > "$work/releases.mdx" << 'MDX'
---
title: Releases
---

Intro.

## v0.2.0

Adds things.

### Operator notes

- New migration V3.

## v0.1.0

First.

## Later heading

Not a release.
MDX

run_release notes v0.2.0 "$work/releases.mdx"
check_equals 0 "$status" 'a section with operator notes passes'
check_equals 'Adds things.

### Operator notes

- New migration V3.' "$out" 'the notes are the section, trimmed, up to the next heading'

run_release notes v0.1.0 "$work/releases.mdx"
check_equals 1 "$status" 'a section without operator notes is refused'
check_matches "$out" 'no `### Operator notes` subsection' 'the refusal says what is missing'

run_release notes v0.3.0 "$work/releases.mdx"
check_equals 1 "$status" 'a release with no section is refused'
check_matches "$out" 'has no section `## v0.3.0`' 'the refusal names the heading to add'

run_release notes v0.2.0 "$work/missing.mdx"
check_equals 2 "$status" 'a missing page is a usage error'

run_release frobnicate
check_equals 2 "$status" 'an unknown subcommand is a usage error'

check_summary
