#!/usr/bin/env sh
#
# release.sh — the stack release's decisions, one subcommand each (EQ.1, #1610).
#
# A stack release is a git tag `vX.Y.Z` on main that names one tested set of the four images
# (ouroboros-db, ouroboros-rest, ouroboros-engine, ouroboros-ui) and the runner binary.
# .github/workflows/release.yml runs these steps in order; each one is here, rather than in the
# workflow's YAML, so that scripts/tests/release.test.sh can hold it to its rule against a
# throwaway repository.
#
# Which image is "the image for this tag"? Each module's workflow builds and pushes its image,
# tagged with the full commit hash, on every push to main that matches its `push: paths:`
# filter. So the image a tag names for a module is the one built from the newest commit at or
# before the tag that matched that filter — the filter is read from the workflow itself
# (scripts/lib/parse-workflow-paths.awk), never copied here, so the two cannot drift.
#
# Usage:
#   scripts/release.sh resolve REF
#       Print, for each of the four images, `<image><TAB><commit>` — the commit whose image REF
#       names. A module no commit has touched is refused.
#
#   scripts/release.sh gate REF < RUNS
#       Decide the e2e gate. RUNS is one completed e2e.yml run per line, newest first:
#       `<head sha><TAB><conclusion><TAB><run id><TAB><url>`. The newest run whose commit
#       resolves to the same four commits as REF decides: `success` passes and prints
#       `<run id><TAB><url><TAB><head sha>`; anything else, or no such run, refuses.
#
#   scripts/release.sh check-version VERSION REF
#       Refuse a VERSION that is not `vMAJOR.MINOR.PATCH`, that is already tagged on another
#       commit, that is not above the previous
#       release, or that keeps the previous release's minor although a migration was added
#       since it (the versioning rule: the stack minor increments when any migration is added).
#       Prints the previous release's tag, or nothing for the first release.
#
#   scripts/release.sh manifest VERSION REF DIGESTS E2E_RUN E2E_URL [PREVIOUS]
#       Print release.json (schemas/release/v1.json). DIGESTS holds `<image><TAB><digest>` per
#       image. PREVIOUS is the tag check-version printed: the release this one upgrades from.
#
#   scripts/release.sh notes VERSION PAGE
#       Print the release notes for VERSION: the section of PAGE (the documentation site's
#       Releases page) under the heading `## VERSION`, up to the next `## ` heading. Refused
#       when there is no such section, or when it has no `### Operator notes` subsection — every
#       release says what an operator must do, even if that is "nothing".
#
# Environment:
#   OURO_RELEASE_REGISTRY  the registry the images are published to (manifest only), e.g.
#                          registry.apiome.dev — the workflow passes its DOCKER_HOSTNAME.
#   OURO_RELEASE_DATE      the release's date (manifest only); default: now, UTC.
#
# Exit status:
#   0  done; the answer is on stdout
#   1  refused; the reason is on stderr
#   2  a usage error

set -eu

unset CDPATH
SCRIPT_DIR=$(cd -- "$(dirname -- "$0")" && pwd)

# The four images of a stack release, in the order every output lists them, and the workflow
# that builds each. The runner binary is released on its own tags and recorded, not re-tagged.
IMAGES='ouroboros-db ouroboros-rest ouroboros-engine ouroboros-ui'

say() { printf 'release: %s\n' "$*" >&2; }
refuse() {
  say "$*"
  exit 1
}
usage() {
  say "$*"
  exit 2
}

# workflow_of IMAGE — the workflow file that builds and pushes IMAGE.
workflow_of() {
  case $1 in
    ouroboros-db) echo .github/workflows/db.yml ;;
    ouroboros-rest) echo .github/workflows/rest.yml ;;
    ouroboros-engine) echo .github/workflows/engine.yml ;;
    ouroboros-ui) echo .github/workflows/ui.yml ;;
    *) usage "unknown image: $1" ;;
  esac
}

# commit_of REF — REF's full commit hash, or a refusal.
commit_of() {
  git rev-parse --verify --quiet "$1^{commit}" || refuse "no such commit: $1"
}

# image_commit IMAGE REF — the newest commit at or before REF matching IMAGE's push filter.
#
# The filter is read from the workflow as it stands at REF, so a release of an old commit uses
# the filter that decided what was built then.
image_commit() {
  image=$1 at=$2
  workflow=$(workflow_of "$image")
  filters=$(git show "$at:$workflow" 2> /dev/null |
    awk -f "$SCRIPT_DIR/lib/parse-workflow-paths.awk" /dev/stdin |
    awk -F '\t' '$2 == "push" { print $3 }')
  [ -n "$filters" ] || refuse "cannot read a push filter from $workflow at $at"

  # Each glob becomes a `:(glob)` pathspec, which is what gives `**` the meaning GitHub's
  # filter gives it. Built as positional parameters so a glob is never word-split.
  # `set -f` so the shell never expands a glob against the working directory first.
  set -f
  set --
  for glob in $filters; do
    set -- "$@" ":(glob)$glob"
  done
  set +f
  # --first-parent: main moves by merge commits, a push's workflow run is tagged with the merge
  # commit's hash, and the path filter is matched against that push's diff — the merge against
  # its first parent. A commit inside a merged branch never had an image of its own.
  found=$(git log -1 --first-parent --format=%H "$at" -- "$@")
  [ -n "$found" ] || refuse "no commit at or before $at touches $image"
  printf '%s\n' "$found"
}

# resolve REF — the four images' commits, `<image><TAB><commit>` per line.
resolve() {
  ref=$(commit_of "$1")
  for image in $IMAGES; do
    commit=$(image_commit "$image" "$ref")
    printf '%s\t%s\n' "$image" "$commit"
  done
}

# gate REF — the e2e gate; see the header.
gate() {
  want=$(resolve "$1")
  while IFS="$(printf '\t')" read -r sha conclusion id url; do
    [ -n "$sha" ] || continue
    # A run on a commit this clone does not have (a force-pushed branch, a shallow clone)
    # cannot be compared, so it cannot vouch for anything: skip it.
    git rev-parse --verify --quiet "$sha^{commit}" > /dev/null || continue
    got=$( (resolve "$sha") 2> /dev/null) || continue
    [ "$got" = "$want" ] || continue
    [ "$conclusion" = success ] ||
      refuse "the newest e2e run for this image set ($url) concluded $conclusion"
    printf '%s\t%s\t%s\n' "$id" "$url" "$sha"
    return 0
  done
  refuse 'no completed e2e run tested this image set — run e2e.yml on the tagged commit first'
}

# semver_parts VERSION — `MAJOR MINOR PATCH` of a `vX.Y.Z`, or a refusal.
semver_parts() {
  printf '%s\n' "$1" | grep -Eq '^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' ||
    refuse "not a stack release version (vMAJOR.MINOR.PATCH): $1"
  printf '%s\n' "${1#v}" | tr . ' '
}

# previous_release REF VERSION — the newest `vX.Y.Z` tag on REF's history other than VERSION.
previous_release() {
  git tag --merged "$1" --list 'v[0-9]*' --sort=-v:refname |
    grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | grep -vxF "$2" | head -n 1 || true
}

# check_version VERSION REF — the versioning rule; see the header.
check_version() {
  version=$1
  ref=$(commit_of "$2")
  parts=$(semver_parts "$version")
  # shellcheck disable=SC2086 # three numbers, split on purpose
  set -- $parts
  major=$1 minor=$2 patch=$3

  # The tag being released is VERSION itself; one that already names another commit is a
  # version spent on something else.
  tagged=$(git rev-parse --verify --quiet "refs/tags/$version^{commit}" || true)
  if [ -n "$tagged" ] && [ "$tagged" != "$ref" ]; then
    refuse "$version is already the release of another commit ($tagged)"
  fi

  previous=$(previous_release "$ref" "$version")
  if [ -z "$previous" ]; then
    return 0
  fi
  parts=$(semver_parts "$previous")
  # shellcheck disable=SC2086
  set -- $parts
  pmajor=$1 pminor=$2 ppatch=$3

  if [ "$major" -lt "$pmajor" ] ||
    { [ "$major" -eq "$pmajor" ] && [ "$minor" -lt "$pminor" ]; } ||
    { [ "$major" -eq "$pmajor" ] && [ "$minor" -eq "$pminor" ] && [ "$patch" -le "$ppatch" ]; }; then
    refuse "$version is not above the previous release $previous"
  fi

  added=$(git diff --name-only --diff-filter=A "$previous" "$ref" -- 'ouroboros-db/migrations/V*')
  if [ -n "$added" ] && [ "$major" -eq "$pmajor" ] && [ "$minor" -eq "$pminor" ]; then
    refuse "migrations were added since $previous, so the minor must increment: $(echo "$added" | tr '\n' ' ')"
  fi
  printf '%s\n' "$previous"
}

# module_version IMAGE COMMIT — the module's own semver at COMMIT, from its manifest.
module_version() {
  case $1 in
    ouroboros-engine)
      git show "$2:ouroboros-engine/pyproject.toml" |
        sed -n 's/^version = "\(.*\)"$/\1/p' | head -n 1
      ;;
    *)
      git show "$2:$1/package.json" | node -e '
        let s = ""; process.stdin.on("data", (c) => (s += c));
        process.stdin.on("end", () => process.stdout.write(JSON.parse(s).version));'
      ;;
  esac
}

# schema_version COMMIT — the newest Flyway versioned migration at COMMIT, e.g. `159`.
schema_version() {
  git ls-tree --name-only "$1" ouroboros-db/migrations/ |
    sed -n 's|^ouroboros-db/migrations/V\([0-9][0-9_.]*\)__.*|\1|p' |
    tr _ . | sort -t . -k1,1n -k2,2n | tail -n 1
}

# runner_release REF — `<tag><TAB><commit>` of the newest runner release on REF's history.
runner_release() {
  tag=$(git tag --merged "$1" --list 'ouroboros-runner-v*' --sort=-v:refname | head -n 1)
  [ -n "$tag" ] || return 0
  printf '%s\t%s\n' "$tag" "$(git rev-list -n 1 "$tag")"
}

# manifest VERSION REF DIGESTS E2E_RUN E2E_URL [PREVIOUS] — release.json on stdout.
manifest() {
  [ $# -ge 5 ] || usage 'manifest needs VERSION REF DIGESTS E2E_RUN E2E_URL [PREVIOUS]'
  version=$1 digests=$3 e2e_run=$4 e2e_url=$5 previous=${6:-}
  parts=$(semver_parts "$version")
  ref=$(commit_of "$2")
  [ -f "$digests" ] || usage "no such digests file: $digests"
  : "${OURO_RELEASE_REGISTRY:?set OURO_RELEASE_REGISTRY to the registry the images are in}"

  rows=''
  for image in $IMAGES; do
    commit=$(image_commit "$image" "$ref")
    digest=$(awk -F '\t' -v i="$image" '$1 == i { print $2 }' "$digests")
    [ -n "$digest" ] || refuse "no digest for $image in $digests"
    module=$(module_version "$image" "$commit")
    [ -n "$module" ] || refuse "no module version for $image at $commit"
    rows="$rows$image	$commit	$module	$digest
"
  done
  db_commit=$(printf '%s' "$rows" | awk -F '\t' '$1 == "ouroboros-db" { print $2 }')

  runner=$(runner_release "$ref")
  runner_version=''
  if [ -n "$runner" ]; then
    runner_version=$(git show "${runner%%	*}:ouroboros-runner/VERSION" | tr -d '[:space:]')
  fi

  ROWS=$rows VERSION=$version REF=$ref REGISTRY=$OURO_RELEASE_REGISTRY \
    DATE=${OURO_RELEASE_DATE:-$(date -u +%Y-%m-%dT%H:%M:%SZ)} \
    SCHEMA=$(schema_version "$db_commit") PREVIOUS=$previous \
    RUNNER=$runner RUNNER_VERSION=$runner_version E2E_RUN=$e2e_run E2E_URL=$e2e_url \
    node -e '
      const env = process.env;
      const images = {};
      for (const line of env.ROWS.split("\n").filter(Boolean)) {
        const [name, commit, moduleVersion, digest] = line.split("\t");
        images[name] = {
          image: env.REGISTRY + "/" + name,
          commit,
          moduleVersion,
          digest,
          tags: [env.VERSION, commit],
        };
      }
      const [runnerTag, runnerCommit] = env.RUNNER ? env.RUNNER.split("\t") : [];
      const manifest = {
        manifestVersion: 1,
        version: env.VERSION,
        date: env.DATE,
        commit: env.REF,
        images,
        runner: runnerTag
          ? { version: env.RUNNER_VERSION, tag: runnerTag, commit: runnerCommit }
          : null,
        schemaVersion: env.SCHEMA,
        upgradesFrom: env.PREVIOUS || null,
        e2e: { runId: Number(env.E2E_RUN), url: env.E2E_URL },
      };
      process.stdout.write(JSON.stringify(manifest, null, 2) + "\n");
    '
}

# notes VERSION PAGE — the release's section of the Releases page; see the header.
notes() {
  [ -f "$2" ] || usage "no such page: $2"
  section=$(awk -v heading="## $1" '
    $0 == heading { inside = 1; next }
    inside && /^## / { exit }
    inside { print }
  ' "$2")
  [ -n "$(printf '%s' "$section" | tr -d '[:space:]')" ] ||
    refuse "$2 has no section \`## $1\` — add the release's notes before tagging it"
  printf '%s\n' "$section" | grep -q '^### Operator notes$' ||
    refuse "the \`## $1\` section of $2 has no \`### Operator notes\` subsection"
  # Trim the blank lines around the section, keep everything inside it as written.
  printf '%s\n' "$section" | awk 'NF { started = 1 } started' |
    awk '{ lines[NR] = $0 } NF { last = NR } END { for (i = 1; i <= last; i++) print lines[i] }'
}

[ $# -ge 1 ] || usage 'usage: release.sh resolve|gate|check-version|manifest|notes ... (see the header)'
command=$1
shift
case $command in
  resolve)
    [ $# -eq 1 ] || usage 'resolve needs REF'
    resolve "$1"
    ;;
  gate)
    [ $# -eq 1 ] || usage 'gate needs REF, and the runs on stdin'
    gate "$1"
    ;;
  check-version)
    [ $# -eq 2 ] || usage 'check-version needs VERSION REF'
    check_version "$1" "$2"
    ;;
  manifest)
    manifest "$@"
    ;;
  notes)
    [ $# -eq 2 ] || usage 'notes needs VERSION PAGE'
    notes "$1" "$2"
    ;;
  -h | --help)
    sed -n '2,/^$/s/^# \{0,1\}//p' "$0"
    ;;
  *)
    usage "unknown subcommand: $command"
    ;;
esac
