#!/bin/sh
# Tests scripts/version.sh, and changelog.sh's --file, in throwaway repositories. A fake `gh` answers
# `gh pr view <n>` with the description written for pull request n, so nothing reaches GitHub.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# The developer's own git settings, such as signed commits and tags, stay out.
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=Test GIT_AUTHOR_EMAIL=test@example.com
export GIT_COMMITTER_NAME=Test GIT_COMMITTER_EMAIL=test@example.com
unset VERSION_BUMP

mkdir "$work/bin"
cat > "$work/bin/gh" <<'EOF'
#!/bin/sh
# gh pr view <n> --json body --jq .body
cat "$PULLS/$3"
EOF
chmod +x "$work/bin/gh"
PATH="$work/bin:$PATH"
export PATH

failures=0
repo=""
pr=0

fresh() {
    repo="$work/repo-$1"
    pr=0
    export PULLS="$repo.pulls"
    mkdir -p "$repo/scripts" "$repo/Config" "$PULLS"
    cp "$here/version.sh" "$here/changelog.sh" "$repo/scripts/"
    git -C "$repo" init -q -b main
    printf '# Changelog\n\nIntro.\n\n## 0.7.0 - 2026-12-12\n\n- Old.\n' > "$repo/CHANGELOG.md"
    git -C "$repo" commit -q --allow-empty -m "Start"
}

# Merges a pull request with the given changelog section: added, changed, fixed or none (no section,
# as Dependabot's have).
merge() {
    pr=$((pr + 1))
    case "$1" in
        none) printf 'Bumps a dependency.\n' > "$PULLS/$pr" ;;
        *)
            section=$(printf '%s' "$1" | awk '{ print toupper(substr($0, 1, 1)) substr($0, 2) }')
            printf '## Changelog\n\n### %s\n\n- **Thing %s.** It works.\n' "$section" "$pr" > "$PULLS/$pr"
            ;;
    esac
    git -C "$repo" commit -q --allow-empty -m "Change $pr (#$pr)"
}

# Sets MARKETING_VERSION, as main did until uploads were versioned by tag.
marketing() {
    printf 'MARKETING_VERSION = %s\n' "$1" > "$repo/Config/Shared.xcconfig"
    git -C "$repo" add Config/Shared.xcconfig
    git -C "$repo" commit -q -m "Start $1"
}

# Tags HEAD as an upload, as the testflight-upload skill does.
upload() { (cd "$repo" && scripts/version.sh --tag "$1" "${2:-202612180000}" > /dev/null); }

expect() {
    name=$1 want=$2
    shift 2
    if got=$("$@" 2> "$work/stderr"); then :; else got="exit $? $(cat "$work/stderr")"; fi
    if [ "$got" = "$want" ]; then
        echo "ok   $name"
    else
        echo "FAIL $name: wanted $want, got $got"
        failures=$((failures + 1))
    fi
}

next() { (cd "$repo" && scripts/version.sh); }

# Today's tags: v0.7.0, then uploads of 0.8.0 tagged only testflight/<build>.
legacy() {
    fresh "$1"
    marketing 0.7.0
    git -C "$repo" tag v0.7.0
    merge added
    marketing 0.8.0
    git -C "$repo" tag testflight/202612121413
    merge added
    git -C "$repo" tag testflight/202612172230
}

legacy first-fixed
merge fixed
expect "first run after the 0.8.0 uploads, a fix: 0.8.1" 0.8.1 next
expect "the last upload is the newest testflight tag" "$(git -C "$repo" rev-parse testflight/202612172230)" \
    sh -c "cd '$repo' && scripts/version.sh --last"

legacy first-added
merge added
expect "first run after the 0.8.0 uploads, a feature: 0.9.0" 0.9.0 next

legacy first-nothing
expect "first run with nothing new since the last 0.8.0 upload: still above 0.8.0" 0.8.1 next

fresh added
upload 0.8.3
merge fixed
merge added
merge changed
expect "an Added entry: next minor" 0.9.0 next
expect "says which pull request made it a minor" "Usual Bot 0.9.0 is the next minor version: Added entries in #2." \
    sh -c "cd '$repo' && scripts/version.sh 2>&1 >/dev/null | tail -n 1"

fresh fixed
upload 0.8.3
merge fixed
merge changed
expect "Changed and Fixed only: next patch" 0.8.4 next
expect "says it's fixes only" "Usual Bot 0.8.4 is the next patch version: fixes only, no Added entry." \
    sh -c "cd '$repo' && scripts/version.sh 2>&1 >/dev/null | tail -n 1"

fresh none
upload 0.8.3
merge none
expect "no entries, as Dependabot's: next patch" 0.8.4 next

fresh override
upload 0.8.3
merge fixed
expect "VERSION_BUMP=minor over a fix" 0.9.0 env VERSION_BUMP=minor sh -c "cd '$repo' && scripts/version.sh"
expect "VERSION_BUMP=major" 1.0.0 env VERSION_BUMP=major sh -c "cd '$repo' && scripts/version.sh"
expect "VERSION_BUMP=patch is refused" "exit 2 VERSION_BUMP is minor or major, not patch." \
    env VERSION_BUMP=patch sh -c "cd '$repo' && scripts/version.sh"

fresh same-day
upload 0.8.3 202612180130
merge fixed
upload 0.8.4 202612180915
merge fixed
expect "two uploads on one day: the second's tag counts" 0.8.5 next
expect "--tag puts the build in the tag's message" "Usual Bot 0.8.4 (202612180915)" \
    git -C "$repo" tag -l --format='%(contents:subject)' v0.8.4
expect "--tag refuses a version that isn't X.Y.Z" "exit 2 0.9 isn't X.Y.Z." \
    sh -c "cd '$repo' && scripts/version.sh --tag 0.9 202612181000"

fresh odd-tags
upload 0.8.3
merge fixed
git -C "$repo" tag v0.9
git -C "$repo" tag v1.0.0-beta
git -C "$repo" tag v01.2.3
git -C "$repo" tag vnext
expect "tags that aren't X.Y.Z are ignored" 0.8.4 next

fresh taken
upload 0.8.3
git -C "$repo" branch other
merge fixed
git -C "$repo" checkout -q other
merge fixed
upload 0.8.4
git -C "$repo" checkout -q main
expect "a version tagged on another line is refused" \
    "exit 1 v0.8.4 is already a tag, on a commit HEAD doesn't reach. Upload from that line, or set VERSION_BUMP." next

fresh empty
merge fixed
expect "no version tag at all" "exit 1 No vX.Y.Z tag is reachable from HEAD, so there's no version to start from." next

legacy file
merge fixed
upload 0.8.1
merge added
upload 0.9.0
(cd "$repo" && scripts/changelog.sh --file 2> /dev/null)
expect "--file adds the new versions, newest first, each since the tag before it" \
    "## 0.9.0|### Added|- **Thing 4.** It works.|## 0.8.1|### Added|- **Thing 1.** It works.|- **Thing 2.** It works.|### Fixed|- **Thing 3.** It works.|## 0.7.0" \
    sh -c "grep -E '^(## |### |- )' '$repo/CHANGELOG.md' | grep -v '^- Old' | paste -sd '|' - | sed -E 's/ - [0-9]{4}-[0-9]{2}-[0-9]{2}//g'"
expect "--file a second time changes nothing" "CHANGELOG.md already has every version." \
    sh -c "cd '$repo' && scripts/changelog.sh --file 2>&1"

if [ "$failures" -gt 0 ]; then
    echo "$failures version test(s) failed." >&2
    exit 1
fi
