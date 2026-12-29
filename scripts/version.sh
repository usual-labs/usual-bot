#!/bin/sh
# Works out the version of the next release from what merged since the last one. Each release tags
# its commit vX.Y.Z (scripts/release-numbers.mjs), and the newest such tag reachable from HEAD is the
# last version: no file on main changes per release.
#
# - Any "### Added" changelog entry since then: the next minor version (0.8.3 → 0.9.0).
# - Otherwise, entries under Changed or Fixed only, or none at all: the next patch (0.8.3 → 0.8.4).
# - VERSION_BUMP=minor or VERSION_BUMP=major raises it by at least that much, for one release. A
#   major version only ever comes this way.
#
# Usage: scripts/version.sh [--last | --prefix]
#   (nothing)  prints the next version, such as 0.8.4, and on stderr which rule picked it
#   --last     prints the commit of the last release
#   --prefix   prints the release tags' prefix
# It reads the pull requests' entries with scripts/changelog.sh, so it needs `gh`, signed in.
set -eu
cd "$(dirname "$0")/.."

prefix=v

usage() {
    echo "Usage: scripts/version.sh [--last | --prefix]" >&2
    exit 2
}
[ $# -le 1 ] || usage
mode=${1:-}
case "$mode" in
    '' | --last) ;;
    --prefix) echo "$prefix"; exit 0 ;;
    *) usage ;;
esac
case "${VERSION_BUMP:-}" in
    '' | minor | major) ;;
    *) echo "VERSION_BUMP is minor or major, not ${VERSION_BUMP}." >&2; exit 2 ;;
esac

# X.Y.Z without leading zeros; tags such as v0.9 or v1.0.0-beta aren't versions here.
is_version() { printf '%s\n' "$1" | grep -Eqx '(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)'; }

# One line per release reachable from HEAD: major minor patch tag. The tags are listed on their own
# first, so a git failure stops this script instead of reading as no tags.
tagged=$(git tag --merged HEAD --list "$prefix*")
releases() {
    printf '%s\n' "$tagged" | while IFS= read -r tag; do
        version=${tag#"$prefix"}
        is_version "$version" || continue
        printf '%s %s\n' "$(printf '%s' "$version" | tr . ' ')" "$tag"
    done
}

last=$(releases | sort -k1,1n -k2,2n -k3,3n | tail -n 1)
if [ -z "$last" ]; then
    echo "No ${prefix}X.Y.Z tag is reachable from HEAD, so there's no version to start from." >&2
    exit 1
fi
# shellcheck disable=SC2086 # the line is four words
set -- $last
major=$1 minor=$2 patch=$3 tag=$4
since=$(git rev-parse "$tag^{commit}")

if [ "$mode" = --last ]; then
    echo "$since"
    exit 0
fi

# The pull requests with an Added entry since the last release, such as "#201 #203". changelog.sh
# names on stderr those without any entry.
# Its own command, not part of a pipeline, so that its failure stops this one.
if ! added=$(scripts/changelog.sh --since "$since" --added); then
    echo "Couldn't read the pull requests' changelog entries, so no version was worked out and nothing was released." >&2
    exit 1
fi
added=$(printf '%s' "$added" | tr '\n' ' ')
if [ -n "$added" ]; then
    bump=minor reason="Added entries in $added"
else
    bump=patch reason="fixes only, no Added entry"
fi
case "${VERSION_BUMP:-}" in
    major) bump=major reason="VERSION_BUMP=major" ;;
    minor) [ "$bump" = minor ] || reason="VERSION_BUMP=minor"; bump=minor ;;
esac
case "$bump" in
    major) next="$((major + 1)).0.0" ;;
    minor) next="$major.$((minor + 1)).0" ;;
    *) next="$major.$minor.$((patch + 1))" ;;
esac
# A tag of that name on another branch would make two releases claim one version.
if git rev-parse -q --verify "refs/tags/$prefix$next" > /dev/null; then
    echo "$prefix$next is already a tag, on a commit HEAD doesn't reach. Release from that line, or set VERSION_BUMP." >&2
    exit 1
fi

echo "Usual Bot $next is the next $bump version: $reason." >&2
echo "$next"
