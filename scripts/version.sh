#!/bin/sh
# Works out the version of the next TestFlight upload from what merged since the last one. Each
# upload tags the commit it built vX.Y.Z, and the newest such tag reachable from HEAD is the last
# version: no file on main changes per upload.
#
# - Any "### Added" changelog entry since then: the next minor version (0.8.3 → 0.9.0).
# - Otherwise, entries under Changed or Fixed only, or none at all: the next patch (0.8.3 → 0.8.4).
# - VERSION_BUMP=minor or VERSION_BUMP=major raises it by at least that much, for one upload. A
#   major version only ever comes this way.
#
# Usage: scripts/version.sh [--last | --dry-run]
#   (nothing)  prints the next version, such as 0.8.4
#   --last     prints the commit the last upload built
#   --dry-run  says what the last upload was, what merged since and which version comes next
# It reads the pull requests' entries with scripts/changelog.sh, so it needs `gh`, signed in.
set -eu
cd "$(dirname "$0")/.."

mode=${1:-}
case "$mode" in
    '' | --last | --dry-run) ;;
    *) echo "Usage: scripts/version.sh [--last | --dry-run]" >&2; exit 2 ;;
esac
case "${VERSION_BUMP:-}" in
    '' | minor | major) ;;
    *) echo "VERSION_BUMP is minor or major, not ${VERSION_BUMP}." >&2; exit 2 ;;
esac

# X.Y.Z without leading zeros; tags such as v0.9 or v1.0.0-beta aren't versions here.
is_version() { printf '%s\n' "$1" | grep -Eqx '(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)'; }

# One line per upload reachable from HEAD: major minor patch build tag. Uploads until 0.8.0 were
# tagged only testflight/<build>, with the version in Config/Shared.xcconfig on that commit; reading
# them keeps the first vX.Y.Z above the 0.8.0 builds already out. A v tag sorts above them.
uploads() {
    git tag --merged HEAD --list 'v*' | while IFS= read -r tag; do
        version=${tag#v}
        is_version "$version" || continue
        printf '%s 99999999999999 %s\n' "$(printf '%s' "$version" | tr . ' ')" "$tag"
    done
    git tag --merged HEAD --list 'testflight/*' | while IFS= read -r tag; do
        build=${tag#testflight/}
        case "$build" in '' | *[!0-9]*) continue ;; esac
        version=$(git show "$tag:Config/Shared.xcconfig" 2>/dev/null |
            sed -n 's/^MARKETING_VERSION *= *//p')
        is_version "$version" || continue
        printf '%s %s %s\n' "$(printf '%s' "$version" | tr . ' ')" "$build" "$tag"
    done
}

last=$(uploads | sort -k1,1n -k2,2n -k3,3n -k4,4n | tail -n 1)
if [ -z "$last" ]; then
    echo "No vX.Y.Z tag is reachable from HEAD, so there's no version to start from." >&2
    exit 1
fi
# shellcheck disable=SC2086 # the line is five words
set -- $last
major=$1 minor=$2 patch=$3 tag=$5
since=$(git rev-parse "$tag^{commit}")

if [ "$mode" = --last ]; then
    echo "$since"
    exit 0
fi

# The pull requests' entries since the last upload. changelog.sh names on stderr those without one.
entries=$(scripts/changelog.sh --since "$since")
if printf '%s\n' "$entries" | grep -qx '### Added'; then
    bump=minor reason="an Added entry merged since"
else
    bump=patch reason="no Added entry since"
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
# A tag of that name on another branch would make two uploads claim one version.
if git rev-parse -q --verify "refs/tags/v$next" > /dev/null; then
    echo "v$next is already a tag, on a commit HEAD doesn't reach. Upload from that line, or set VERSION_BUMP." >&2
    exit 1
fi

if [ "$mode" = --dry-run ]; then
    echo "Last upload: $tag ($major.$minor.$patch), commit $(git rev-parse --short "$since")"
    count=$(git rev-list --count --first-parent "$since..HEAD")
    if [ "$count" = 0 ]; then
        echo "Nothing new on $(git rev-parse --short HEAD) since then: the testflight-upload skill wouldn't upload."
        echo "Uploaded anyway, it would be $next ($bump: $reason)."
    else
        echo "Since then: $count commits on the first-parent line"
        printf '%s\n' "$entries" | grep -E '^### ' | sed 's/^### /  entries under /' || true
        echo "Next version: $next ($bump: $reason)"
    fi
    exit 0
fi
echo "$next"
