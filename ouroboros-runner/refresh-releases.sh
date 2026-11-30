#!/usr/bin/env sh
#
# refresh-releases.sh — keep a deployment's runner releases directory current.
#
# ouroboros-rest serves the runner installer and the agent's binaries from a directory
# (OURO_FARM_RELEASES_DIR): one subdirectory per version, each exactly as a GitHub release
# `ouroboros-runner-v<version>` carries it. This script, run on the deployment's host,
# finds the newest stable release, downloads it, verifies it, and puts it in place. The
# service picks a new version up at once, without a restart.
#
#   1. asks GitHub for the releases named ouroboros-runner-v<X.Y.Z> and takes the newest;
#   2. stops there if the directory already holds it — so it is safe to run from cron;
#   3. downloads the release into a hidden directory beside its destination;
#   4. verifies every file against the release's SHA256SUMS, and that the installer is
#      among them — a release that does not verify is removed and nothing changes;
#   5. makes it readable by the service, which does not run as root;
#   6. renames it into place in one step, so the service never serves half a release;
#   7. with --keep N, removes all but the newest N versions.
#
# It talks to GitHub one of two ways:
#
#   * with the GitHub CLI, `gh`, when it is installed and signed in (`gh auth login`, or
#     GH_TOKEN in the environment for cron);
#   * otherwise anonymously, with `curl` against GitHub's releases API. That reads public
#     repositories only, and GitHub allows an address 60 anonymous API requests an hour —
#     a run makes one to three.
#
# Usage:
#   refresh-releases.sh [--dir DIR] [--version X.Y.Z] [--keep N] [--repo OWNER/NAME]
#
# Exit status: 0 the directory is current / 1 anything else, with the reason on stderr.
#
# POSIX sh, and checked by shellcheck in `make lint`.

set -eu

TAG_PREFIX=ouroboros-runner-v
SEMVER='^[0-9]+\.[0-9]+\.[0-9]+$'
API=https://api.github.com
# The releases API answers at most 100 releases a page; two pages are read, the same 200
# releases `gh release list` is asked for.
PAGE_SIZE=100
PAGES=2

# The options, before parsing.
dir=${OURO_FARM_RELEASES_DIR:-/srv/ouroboros/runner-releases}
repo=NobuData/ouroboros
version=''
keep=''

# Set by the steps below.
incoming=''
client='' # gh or curl: how GitHub is reached

# say MESSAGE — one line of progress.
say() {
  printf '%s\n' "$*"
}

# die MESSAGE — stop with a message on stderr. Every refusal ends here, and exits 1.
die() {
  printf 'refresh-releases.sh: %s\n' "$*" >&2
  exit 1
}

usage() {
  cat <<'USAGE'
Download the newest ouroboros-runner release into a deployment's releases directory.

  refresh-releases.sh [--dir DIR] [--version X.Y.Z] [--keep N] [--repo OWNER/NAME]

Options:
  --dir DIR         the releases directory, as ouroboros-rest mounts it; default
                    $OURO_FARM_RELEASES_DIR, else /srv/ouroboros/runner-releases
  --version X.Y.Z   fetch this release rather than the newest
  --keep N          afterwards, remove all but the newest N versions; default keeps all
  --repo OWNER/NAME the GitHub repository the releases are in; default NobuData/ouroboros
  -h, --help        this text

Uses `gh` when it is signed in (`gh auth login`, or GH_TOKEN set), and otherwise `curl`,
anonymously, which is enough for a public repository.
USAGE
}

# matches TEXT PATTERN — whether all of TEXT matches the extended regular expression.
matches() {
  printf '%s\n' "$1" | grep -Eq "$2"
}

parse_arguments() {
  while [ $# -gt 0 ]; do
    case $1 in
      --dir | --version | --keep | --repo)
        [ $# -ge 2 ] || die "$1 needs a value"
        case $1 in
          --dir) dir=$2 ;;
          --version) version=$2 ;;
          --keep) keep=$2 ;;
          --repo) repo=$2 ;;
        esac
        shift 2
        ;;
      -h | --help) usage; exit 0 ;;
      *) die "unknown option: $1 (see --help)" ;;
    esac
  done

  case $dir in
    /*) ;;
    *) die "--dir must be an absolute path (got $dir)" ;;
  esac
  [ -z "$version" ] || matches "$version" "$SEMVER" ||
    die "--version must be a semantic version such as 0.8.1 (got $version)"
  [ -z "$keep" ] || { matches "$keep" '^[0-9]+$' && [ "$keep" -ge 1 ]; } ||
    die "--keep must be a whole number of versions, 1 or more (got $keep)"
}

# choose_client — set $client to the way GitHub will be reached: gh if it is here and holds
# a token, else curl. A gh that is signed out cannot list or download anything, so it is
# passed over rather than allowed to fail.
choose_client() {
  if command -v gh >/dev/null 2>&1 && gh auth token >/dev/null 2>&1; then
    client=gh
  elif command -v curl >/dev/null 2>&1; then
    client=curl
    matches "$repo" '^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$' ||
      die "--repo must be OWNER/NAME (got $repo)"
  else
    die "this needs curl, or the GitHub CLI, gh, signed in (\`gh auth login\` or GH_TOKEN) — install one of them"
  fi
}

# get [CURL_ARG...] URL — an anonymous HTTPS GET that fails on an HTTP error, follows
# redirects only to HTTPS, and reports on stderr why it failed.
get() {
  curl --fail --silent --show-error --location --globoff \
    --proto '=https' --proto-redir '=https' "$@"
}

# api PATH — print what GitHub's API answers for PATH under the repository.
api() {
  get --header 'Accept: application/vnd.github+json' "$API/repos/$repo/$1"
}

# json_fields NAMES — read JSON on stdin and print "name value" for every field whose name
# matches the extended regular expression NAMES and whose value is a string or a boolean,
# one per line, in document order. Indented and compact JSON read the same. Text inside a
# string, such as a release's notes, never matches: its quotes are escaped.
json_fields() {
  grep -oE "\"($1)\": *(\"[^\"]*\"|true|false)" |
    sed -E 's/^"([a-z_]+)": *"?([^"]*)"?$/\1 \2/'
}

# anonymous_tags — print the tag of every published release that is not a pre-release. An
# anonymous caller is never shown drafts. Fails if the API cannot be read.
anonymous_tags() {
  page=1
  while [ "$page" -le "$PAGES" ]; do
    body=$(api "releases?per_page=$PAGE_SIZE&page=$page") || return 1
    fields=$(printf '%s\n' "$body" | json_fields 'tag_name|prerelease')
    # Each release names its tag before it says whether it is a pre-release.
    printf '%s\n' "$fields" |
      awk '$1 == "tag_name" { tag = $2 } $1 == "prerelease" && $2 == "false" { print tag }'
    # A page that is not full is the last one.
    [ "$(printf '%s\n' "$fields" | grep -c '^tag_name ')" -ge "$PAGE_SIZE" ] || return 0
    page=$((page + 1))
  done
}

# release_tags — print the tags of the repository's stable releases, one per line.
release_tags() {
  if [ "$client" = gh ]; then
    gh release list --repo "$repo" --limit "$((PAGE_SIZE * PAGES))" \
      --exclude-drafts --exclude-pre-releases --json tagName --jq '.[].tagName'
  else
    anonymous_tags
  fi
}

# newest_release — print the newest stable version GitHub holds for the runner. Drafts and
# pre-releases are left out, as is every release of anything else in the repository.
newest_release() {
  tags=$(release_tags) || return 1
  printf '%s\n' "$tags" |
    sed -n "s/^$TAG_PREFIX//p" | grep -E "$SEMVER" | sort -V | tail -n 1
}

# anonymous_download TAG DIR — download every file of the release TAG into DIR. A file
# whose name could leave DIR, or hide in it, is refused.
anonymous_download() {
  body=$(api "releases/tags/$1") || return 1
  urls=$(printf '%s\n' "$body" | json_fields browser_download_url | sed 's/^[^ ]* //')
  [ -n "$urls" ] || return 1
  printf '%s\n' "$urls" | while read -r url; do
    name=${url##*/}
    matches "$name" '^[A-Za-z0-9][A-Za-z0-9._-]*$' || exit 1
    get --output "$2/$name" "$url" || exit 1
  done
}

# download_release TAG DIR — download every file of the release TAG into DIR.
download_release() {
  if [ "$client" = gh ]; then
    gh release download "$1" --repo "$repo" --dir "$2"
  else
    anonymous_download "$1" "$2"
  fi
}

# verify DIR — check every file in DIR against its SHA256SUMS, with whichever tool this
# machine has.
verify() {
  (
    cd "$1"
    if command -v sha256sum >/dev/null 2>&1; then
      sha256sum -c SHA256SUMS >/dev/null
    else
      shasum -a 256 -c SHA256SUMS >/dev/null
    fi
  )
}

# discard — remove a download that was never put in place.
discard() {
  [ -z "$incoming" ] || rm -rf "$incoming"
}

# fetch_release — download $version beside its destination, verify it, and rename it in.
fetch_release() {
  mkdir -p "$dir"
  # Beside the destination, so the rename below is one step on one filesystem. The name is
  # not a version, so ouroboros-rest never lists it.
  incoming=$(mktemp -d "$dir/.incoming.XXXXXX")
  trap discard EXIT
  trap 'exit 1' HUP INT TERM

  say "downloading ouroboros-runner $version from $repo"
  download_release "$TAG_PREFIX$version" "$incoming" ||
    die "could not download the release $TAG_PREFIX$version from $repo"

  [ -f "$incoming/SHA256SUMS" ] || die "the release $version carries no SHA256SUMS; nothing was changed"
  [ -f "$incoming/install.sh" ] || die "the release $version carries no install.sh; nothing was changed"
  grep -q ' \*\{0,1\}install\.sh$' "$incoming/SHA256SUMS" ||
    die "the release $version does not list install.sh in SHA256SUMS; nothing was changed"
  verify "$incoming" ||
    die "the release $version does not match its SHA256SUMS — the download was altered or corrupted; nothing was changed"
  say "verified   every file against SHA256SUMS"

  # mktemp made it private; the service reads it as another account.
  chmod 0755 "$incoming"
  chmod 0644 "$incoming"/*

  # A directory of that name with no installer in it is a half-copied release from some
  # other tool: it is replaced, since renaming onto it would put this one inside it.
  [ ! -e "$dir/$version" ] || rm -rf "${dir:?}/$version"
  mv "$incoming" "$dir/$version"
  incoming=''
  say "installed  $dir/$version"
}

# prune — remove all but the newest $keep versions. Only directories named as versions are
# counted or touched.
prune() {
  versions=$(find "$dir" -mindepth 1 -maxdepth 1 -type d -exec basename {} \; | grep -E "$SEMVER" | sort -V)
  total=$(printf '%s\n' "$versions" | grep -c . || true)
  [ "$total" -gt "$keep" ] || return 0
  printf '%s\n' "$versions" | head -n "$((total - keep))" | while read -r old; do
    rm -rf "${dir:?}/$old"
    say "removed    $dir/$old"
  done
}

main() {
  parse_arguments "$@"
  choose_client

  if [ -z "$version" ]; then
    version=$(newest_release) || version=''
    if [ -z "$version" ]; then
      hint='is gh signed in to an account that can read it?'
      [ "$client" = gh ] ||
        hint='anonymously only a public repository can be read, 60 requests an hour; sign gh in or set GH_TOKEN otherwise'
      die "found no $TAG_PREFIX<version> release in $repo — $hint"
    fi
  fi

  if [ -f "$dir/$version/install.sh" ]; then
    say "current    $dir already holds ouroboros-runner $version"
  else
    fetch_release
  fi

  [ -z "$keep" ] || prune
}

main "$@"
