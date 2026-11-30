#!/usr/bin/env sh
#
# refresh-releases.test.sh — tests for ouroboros-runner's refresh-releases.sh.
#
# The script is run for real against stubs that list and "download" fixture releases from
# a directory, so what is asserted is what it leaves in the releases directory: the newest
# stable release, verified, readable, and nothing at all when a download does not verify.
#
# The same assertions run twice: with a signed-in `gh`, and anonymously — `curl` only, on
# a PATH that holds no `gh` at all. Nothing here reaches the network or needs a token.
#
# Usage:
#   ouroboros-runner/tests/refresh-releases.test.sh
#   make test                                       # from ouroboros-runner/
#
# Exit status: 0 all assertions passed / 1 at least one failed.

# The stubs' bodies are single-quoted on purpose: their variables are their own to expand.
# shellcheck disable=SC2016

set -u

unset CDPATH
TEST_DIR=$(cd -- "$(dirname -- "$0")" && pwd)
MODULE_DIR=$(dirname -- "$TEST_DIR")
REPO_ROOT=$(dirname -- "$MODULE_DIR")

# shellcheck source-path=SCRIPTDIR/../..
# shellcheck source=scripts/lib/checks.sh
. "$REPO_ROOT/scripts/lib/checks.sh"

SCRIPT="$MODULE_DIR/refresh-releases.sh"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT HUP INT TERM

FIXTURES="$work/github"
STUB_LOG="$work/stub.log"
export FIXTURES STUB_LOG
mkdir -p "$work/bin" "$work/tools" "$FIXTURES"

# gh: `auth token` succeeds unless $STUB_SIGNED_OUT is set; `release list` prints one tag per fixture directory, plus $STUB_EXTRA_TAGS;
# `release download TAG --dir DIR` copies that fixture's files, and fails when there is none.
cat >"$work/bin/gh" <<'GH'
#!/bin/sh
printf 'gh %s\n' "$*" >>"$STUB_LOG"
case "$1 $2" in
  "auth token")
    [ -z "${STUB_SIGNED_OUT:-}" ] || exit 1
    echo stub-token
    ;;
  "release list")
    ls "$FIXTURES"
    [ -z "${STUB_EXTRA_TAGS:-}" ] || printf '%s\n' $STUB_EXTRA_TAGS
    ;;
  "release download")
    tag=$3 dir=''
    while [ $# -gt 0 ]; do
      [ "$1" = --dir ] && dir=$2
      shift
    done
    [ -d "$FIXTURES/$tag" ] || { echo "release not found" >&2; exit 1; }
    cp "$FIXTURES/$tag"/* "$dir"/
    ;;
esac
GH
chmod +x "$work/bin/gh"

# curl: GitHub's releases API and its download addresses, answered from the fixtures.
#   releases?per_page=N&page=P  one page: $STUB_EXTRA_TAGS first, then a tag per fixture.
#                               A tag in $STUB_PRERELEASES is marked a pre-release.
#   releases/tags/TAG           the release's assets, plus $STUB_EXTRA_ASSET if set.
#   releases/download/TAG/FILE  the fixture file, written to --output.
# $STUB_COMPACT answers the API without whitespace. A missing thing exits 22, as
# `curl --fail` does on a 404.
cat >"$work/anonymous-curl" <<'CURL'
#!/bin/sh
printf 'curl %s\n' "$*" >>"$STUB_LOG"
output=''
while [ $# -gt 1 ]; do
  [ "$1" = --output ] && output=$2
  shift
done
url=$1

json() {
  if [ -n "${STUB_COMPACT:-}" ]; then tr -d ' \n'; else cat; fi
}

release() {
  prerelease=false
  case " ${STUB_PRERELEASES:-} " in *" $1 "*) prerelease=true ;; esac
  # The notes quote the fields the script reads, as escaped text it must not be fooled by.
  printf '  {\n    "tag_name": "%s",\n    "draft": false,\n    "prerelease": %s,\n' "$1" "$prerelease"
  printf '    "body": "\\"tag_name\\": \\"ouroboros-runner-v99.0.0\\""\n  },\n'
}

case $url in
  */releases\?*)
    per_page=${url#*per_page=} per_page=${per_page%%&*}
    page=${url##*page=}
    first=$(((page - 1) * per_page + 1))
    {
      echo '['
      { [ -z "${STUB_EXTRA_TAGS:-}" ] || printf '%s\n' $STUB_EXTRA_TAGS; ls "$FIXTURES"; } |
        sed -n "$first,$((first + per_page - 1))p" |
        while read -r tag; do release "$tag"; done
      echo ']'
    } | json
    ;;
  */releases/tags/*)
    tag=${url##*/}
    [ -d "$FIXTURES/$tag" ] || { echo '404' >&2; exit 22; }
    {
      echo '{ "assets": ['
      for file in "$FIXTURES/$tag"/* ${STUB_EXTRA_ASSET:-}; do
        printf '  { "browser_download_url": "https://github.com/o/r/releases/download/%s/%s" },\n' \
          "$tag" "${file##*/}"
      done
      echo '] }'
    } | json
    ;;
  */releases/download/*)
    path=${url#*/releases/download/}
    [ -f "$FIXTURES/$path" ] || { echo '404' >&2; exit 22; }
    cp "$FIXTURES/$path" "$output"
    ;;
  *) exit 22 ;;
esac
CURL
chmod +x "$work/anonymous-curl"

# A PATH for a machine without gh: only the tools the script and the stub need, each linked
# from wherever this machine keeps it.
for tool in sh awk basename cat chmod cp find grep head ls mkdir mktemp mv rm sed sha256sum \
  shasum sort tail tr; do
  found=$(command -v "$tool") && ln -s "$found" "$work/tools/$tool"
done
cp "$work/anonymous-curl" "$work/tools/curl"

# sums [ARG...] — sha256sum, or shasum -a 256 where there is none (macOS).
sums() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$@"
  else
    shasum -a 256 "$@"
  fi
}

# publish VERSION — a fixture release: the installer, one binary, and SHA256SUMS over both.
publish() {
  release="$FIXTURES/ouroboros-runner-v$1"
  mkdir -p "$release"
  printf 'installer %s\n' "$1" >"$release/install.sh"
  printf 'agent %s\n' "$1" >"$release/ouroboros-runner-linux-amd64"
  (cd "$release" && sums install.sh ouroboros-runner-linux-amd64 >SHA256SUMS)
}

# refresh [ARG...] — run the script on a releases directory of its own. Leaves its combined
# output in $out, its exit status in $status and the stub's record in $log.
refresh() {
  : >"$STUB_LOG"
  out=$(PATH="$RUN_PATH" sh "$SCRIPT" --dir "$DIR" "$@" 2>&1)
  status=$?
  log=$(cat "$STUB_LOG")
}

# leftovers — what the releases directory holds besides versions.
leftovers() {
  find "$DIR" -mindepth 1 -maxdepth 1 ! -name '[0-9]*' | wc -l | tr -d ' '
}

DIR="$work/releases"

printf '\nouroboros-runner — refresh-releases.sh\n'

# scenarios — the behaviour both ways of reaching GitHub must share, from empty fixtures
# and an empty releases directory.
scenarios() {
rm -rf "$DIR" "${FIXTURES:?}"/*
publish 0.8.0
publish 0.9.0
publish 0.10.0


printf '\nAn empty releases directory\n'
STUB_EXTRA_TAGS='ouroboros-ui-v9.9.9 ouroboros-runner-v1.0.0-rc.1 not-a-tag' refresh
check_equals 0 "$status" "the refresh succeeds (output: $out)"
check_exists "$DIR/0.10.0/install.sh" 'the newest version is fetched — 0.10.0 after 0.9.0, as a version and not as text'
check_exists "$DIR/0.10.0/SHA256SUMS" 'with its checksums'
check_missing "$DIR/0.9.0" 'and no older one'
check_missing "$DIR/1.0.0-rc.1" 'a pre-release name is not a release'
check_equals 0 "$(leftovers)" 'nothing else is left in the directory'
check_equals 755 "$(stat -c %a "$DIR/0.10.0" 2>/dev/null || stat -f %Lp "$DIR/0.10.0")" \
  'the service, which is not root, can enter it'
check_equals 644 "$(stat -c %a "$DIR/0.10.0/install.sh" 2>/dev/null || stat -f %Lp "$DIR/0.10.0/install.sh")" \
  'and read what is in it'

printf '\nRun again\n'
refresh
check_equals 0 "$status" 'it succeeds'
check_matches "$out" 'already holds ouroboros-runner 0.10.0' 'and says the directory is current'
check_not_matches "$log" 'release download|releases/download' 'without downloading anything'

printf '\nA named version, keeping one\n'
refresh --version 0.8.0
check_exists "$DIR/0.8.0/install.sh" 'the version asked for is fetched'
refresh --keep 1
check_missing "$DIR/0.8.0" '--keep 1 removes the older version'
check_exists "$DIR/0.10.0/install.sh" 'and keeps the newest'

printf '\nA release that does not verify\n'
publish 0.11.0
printf 'tampered\n' >"$FIXTURES/ouroboros-runner-v0.11.0/ouroboros-runner-linux-amd64"
refresh
check_equals 1 "$status" 'the refresh fails'
check_matches "$out" 'does not match its SHA256SUMS' 'and says why'
check_missing "$DIR/0.11.0" 'the release is not put in place'
check_equals 0 "$(leftovers)" 'and the download is removed'
check_exists "$DIR/0.10.0/install.sh" 'what was being served is untouched'

printf '\nA release with no installer\n'
rm -rf "$FIXTURES/ouroboros-runner-v0.11.0"
publish 0.12.0
rm "$FIXTURES/ouroboros-runner-v0.12.0/install.sh"
refresh
check_equals 1 "$status" 'the refresh fails'
check_matches "$out" 'carries no install.sh' 'and names what is missing'
check_missing "$DIR/0.12.0" 'nothing is put in place'
rm -rf "$FIXTURES/ouroboros-runner-v0.12.0"

printf '\nA half-copied version already there\n'
rm -rf "$DIR"
mkdir -p "$DIR/0.10.0"
printf 'partial\n' >"$DIR/0.10.0/SHA256SUMS"
refresh
check_equals 0 "$status" "the refresh succeeds (output: $out)"
check_exists "$DIR/0.10.0/install.sh" 'the version is replaced by the whole release'
check_missing "$DIR/0.10.0/.incoming" 'not nested inside what was there'

printf '\nRefusals\n'
refresh --keep 0
check_matches "$out" '--keep must be a whole number' 'a --keep of nothing is refused'
refresh --version latest
check_matches "$out" '--version must be a semantic version' 'so is a version that is not one'
out=$(PATH="$RUN_PATH" sh "$SCRIPT" --dir relative 2>&1)
check_matches "$out" '--dir must be an absolute path' 'and a relative directory'
rm -rf "${FIXTURES:?}"/*
refresh
check_equals 1 "$status" 'no release at all is a failure'
check_matches "$out" 'found no ouroboros-runner-v<version> release' 'that says what was looked for'
}

printf '\n== With a signed-in gh ==\n'
RUN_PATH="$work/bin:$PATH"
scenarios
check_matches "$log" '^gh release list' 'gh is what was asked'

printf '\n== Anonymously, with no gh ==\n'
RUN_PATH="$work/tools"
check_equals '' "$(PATH="$RUN_PATH" command -v gh)" 'gh really is absent from this PATH'
scenarios
check_matches "$log" '^curl .*https://api\.github\.com/repos/NobuData/ouroboros/releases' \
  'the public releases API is what was asked'
check_matches "$out" 'anonymously only a public repository can be read' \
  'and a failure says what anonymous access cannot do'
check_not_matches "$log" 'Authorization|--user' 'no credential is sent'

printf '\nWhat only the anonymous fetch has to get right\n'
rm -rf "$DIR" "${FIXTURES:?}"/*
publish 0.9.0
publish 0.10.0
STUB_PRERELEASES='ouroboros-runner-v0.10.0' refresh
check_exists "$DIR/0.9.0/install.sh" 'a release marked a pre-release is passed over'
check_missing "$DIR/0.10.0" 'and not fetched'
check_missing "$DIR/99.0.0" 'release notes are not read as releases'

rm -rf "$DIR"
STUB_COMPACT=1 refresh
check_exists "$DIR/0.10.0/install.sh" "compact JSON reads the same (output: $out)"

rm -rf "$DIR"
# A full first page of other releases, which puts the runner's on the second.
STUB_EXTRA_TAGS=$(awk 'BEGIN { for (i = 1; i <= 100; i++) print "ouroboros-ui-v0.0." i }') refresh
check_exists "$DIR/0.10.0/install.sh" "the second page is read (output: $out)"
check_matches "$log" 'page=2' 'because the first was full'

rm -rf "$DIR"
STUB_EXTRA_ASSET='.hidden' refresh
check_equals 1 "$status" 'an asset with an unsafe file name is refused'
check_matches "$out" 'could not download the release' 'as a failed download'
check_equals 0 "$(leftovers)" 'leaving nothing behind'

refresh --version 3.0.0
check_equals 1 "$status" 'a version that was never released fails'
check_matches "$out" 'could not download the release ouroboros-runner-v3\.0\.0' 'and names it'

refresh --repo 'o/r?x=1'
check_matches "$out" '--repo must be OWNER/NAME' 'a --repo that is not one is refused'

printf '\nA gh that is signed out\n'
rm -rf "$DIR"
cp "$work/anonymous-curl" "$work/bin/curl"
RUN_PATH="$work/bin:$work/tools"
STUB_SIGNED_OUT=1 refresh
check_equals 0 "$status" "the refresh succeeds (output: $out)"
check_exists "$DIR/0.10.0/install.sh" 'the release is fetched'
check_matches "$log" '^curl ' 'anonymously'
check_not_matches "$log" '^gh release' 'and gh is not asked for releases'
rm "$work/bin/curl"

printf '\nNeither gh nor curl\n'
rm "$work/tools/curl"
RUN_PATH="$work/tools"
refresh
check_equals 1 "$status" 'the refresh fails'
check_matches "$out" 'this needs curl' 'and says what to install'

check_summary
