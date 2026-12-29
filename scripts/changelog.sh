#!/bin/sh
# Prints the changelog entries of the pull requests merged since the last release, grouped under
# Added, Changed and Fixed and wrapped for CHANGELOG.md. Entries live in each pull request's
# "## Changelog" section, not in the file: when every pull request added to the same list, each
# merge left the other open ones in conflict.
#
# Usage: scripts/changelog.sh [--since <commit>] [--until <commit>] [--what-to-test | --added | --file]
#   It needs `gh`, signed in. Pull requests without an entry or "None", text it didn't use, and
#   commits without a pull request are listed on stderr to check by hand.
#   --since         start after this commit instead of the last release's (scripts/version.sh --last)
#   --until         end at this commit instead of HEAD
#   --what-to-test  print TestFlight's What to Test instead: each entry's bold headline, in the
#                   order the pull requests merged
#   --added         print only the pull requests with an Added entry, one "#<number>" a line
#   --file          add a section to CHANGELOG.md for each vX.Y.Z tag newer than its top one, with
#                   the entries merged since the tag before it. A release never runs this; run it in
#                   a pull request when you want the file current.
set -eu
cd "$(dirname "$0")/.."

usage() {
    echo "Usage: scripts/changelog.sh [--since <commit>] [--until <commit>] [--what-to-test | --added | --file]" >&2
    exit 2
}
since=""
until=HEAD
what_to_test=""
added=""
file=""
while [ $# -gt 0 ]; do
    case "$1" in
    --since)
        [ $# -ge 2 ] || usage
        since=$2
        shift 2
        ;;
    --until)
        [ $# -ge 2 ] || usage
        until=$2
        shift 2
        ;;
    --what-to-test)
        what_to_test=1
        shift
        ;;
    --added)
        added=1
        shift
        ;;
    --file)
        file=1
        shift
        ;;
    *) usage ;;
    esac
done

if [ -n "$file" ]; then
    # Versions in order, oldest first: "X Y Z tag". Tags that aren't X.Y.Z are left out.
    prefix=$(scripts/version.sh --prefix)
    # Listed on their own first, so a git failure stops this instead of reading as no tags.
    tags=$(git tag --list "$prefix*")
    tags=$(printf '%s\n' "$tags" | while IFS= read -r tag; do
        printf '%s\n' "${tag#"$prefix"}" |
            sed -nE "s/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/\1 \2 \3 $prefix&/p"
    done | sort -k1,1n -k2,2n -k3,3n)
    top=$(sed -nE 's/^## ([0-9]+)\.([0-9]+)\.([0-9]+).*/\1 \2 \3/p' CHANGELOG.md | head -n 1)
    [ -n "$top" ] || { echo "CHANGELOG.md has no version heading to add above." >&2; exit 1; }
    key() { echo $(($1 * 1000000 + $2 * 1000 + $3)); }
    # shellcheck disable=SC2086 # three numbers
    top=$(key $top)
    sections=$(mktemp)
    trap 'rm -f "$sections"' EXIT
    previous=""
    # Each version's section goes above the one before it.
    printf '%s\n' "$tags" | while read -r major minor patch tag; do
        if [ -n "$previous" ] && [ "$(key "$major" "$minor" "$patch")" -gt "$top" ]; then
            body=$(scripts/changelog.sh --since "$previous" --until "$tag")
            date=$(git for-each-ref --format='%(creatordate:short)' "refs/tags/$tag")
            { printf '## %s - %s\n\n%s\n\n' "${tag#"$prefix"}" "$date" "${body:-Nothing users would notice.}"; cat "$sections"; } > "$sections.new"
            mv "$sections.new" "$sections"
        fi
        previous=$tag
    done
    if [ ! -s "$sections" ]; then
        echo "CHANGELOG.md already has every version." >&2
        exit 0
    fi
    # Above the first version heading, below the introduction.
    awk -v sections="$sections" '
        !done && /^## / { while ((getline line < sections) > 0) print line; done = 1 }
        { print }
    ' CHANGELOG.md > CHANGELOG.md.new
    mv CHANGELOG.md.new CHANGELOG.md
    exit 0
fi

[ -n "$since" ] || since=$(scripts/version.sh --last)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

git log --first-parent --reverse --format=%s "$since..$until" | while IFS= read -r subject; do
    pr=$(printf '%s\n' "$subject" | sed -n \
        -e 's/.*(#\([0-9][0-9]*\))$/\1/p' \
        -e 's/^Merge pull request #\([0-9][0-9]*\) .*/\1/p')
    if [ -z "$pr" ]; then
        printf '  %s\n' "$subject" >> "$work/direct"
        continue
    fi
    if ! body=$(gh pr view "$pr" --json body --jq .body < /dev/null); then
        # A "(#N)" that names an issue, not a pull request, is a commit without one. Anything else,
        # such as gh signed out or rate limited, stops here: a missed Added entry would pick the
        # wrong version.
        if [ "$(gh api "repos/{owner}/{repo}/issues/$pr" --jq 'has("pull_request")' < /dev/null 2> /dev/null)" = false ]; then
            printf '  %s (#%s is an issue)\n' "$subject" "$pr" >> "$work/direct"
            continue
        fi
        echo "Couldn't read pull request #$pr's changelog entry with gh." >&2
        exit 1
    fi
    printf '%s\n' "$body" | tr -d '\r' | awk -v pr="$pr" -v dir="$work" '
        # Drops HTML comments, which may span lines: the template explains itself in one.
        function uncommented(s,    out, at) {
            out = ""
            while (1) {
                if (commented) {
                    at = index(s, "-->")
                    if (!at) return out
                    s = substr(s, at + 3)
                    commented = 0
                }
                at = index(s, "<!--")
                if (!at) return out s
                out = out substr(s, 1, at - 1)
                s = substr(s, at + 4)
                commented = 1
            }
        }
        function trimmed(s) {
            sub(/^[ \t]+/, "", s)
            sub(/[ \t]+$/, "", s)
            return s
        }
        # GitHub shows a line break in a description as one, so entries arrive as long lines.
        function wrapped(text, indent,    pad, count, words, i, line, out) {
            pad = substr("                    ", 1, indent)
            count = split(text, words, / +/)
            line = pad "- " words[1]
            for (i = 2; i <= count; i++) {
                if (length(line) + 1 + length(words[i]) > 100) {
                    out = out line "\n"
                    line = pad "  " words[i]
                } else {
                    line = line " " words[i]
                }
            }
            return out line "\n"
        }
        # The bold first words of "**Replies keep their line breaks.** A reply …", as plain text.
        function headline(s) {
            if (s ~ /^\*\*/ && index(substr(s, 3), "**")) s = substr(s, 3, index(substr(s, 3), "**") - 1)
            gsub(/\]\([^)]*\)/, "", s)
            gsub(/[`*[]/, "", s)
            return s
        }
        function finish_entry() {
            if (entry != "") {
                entries[section] = entries[section] wrapped(entry, indent)
                # Sub-entries are details of the one above.
                if (indent == 0) print "• " headline(entry) >> (dir "/headlines")
                kept = 1
            }
            entry = ""
        }
        {
            line = uncommented($0)
            if (line ~ /^## /) {
                finish_entry()
                inside = (tolower(trimmed(line)) ~ /^## +changelog$/)
                if (inside) found = 1
                section = ""
                next
            }
            if (!inside) next
            if (line ~ /^### /) {
                finish_entry()
                section = tolower(trimmed(substr(line, 5)))
                if (section != "added" && section != "changed" && section != "fixed") {
                    section = "unused"
                    odd = 1
                }
                next
            }
            if (line ~ /^[ \t]*$/) {
                after_blank = 1
                next
            }
            if (section == "") {
                if (tolower(trimmed(line)) ~ /^(none|n\/a)/) none = 1
                else odd = 1
            } else if (section != "unused" && line ~ /^ *[-*] /) {
                finish_entry()
                indent = match(line, /[-*]/) - 1
                entry = trimmed(substr(line, indent + 3))
            } else if (section != "unused" && entry != "" && (!after_blank || line ~ /^  /)) {
                entry = entry " " trimmed(line)
            } else {
                # Text after the entries, such as a footer below the last section.
                finish_entry()
                section = "unused"
            }
            after_blank = 0
        }
        END {
            finish_entry()
            for (section in entries) {
                if (section != "unused") printf "%s", entries[section] >> (dir "/" section)
            }
            if ("added" in entries) print "#" pr >> (dir "/added-prs")
            if (!kept && !none) print "#" pr >> (dir "/missing")
            if (odd) print "#" pr >> (dir "/odd")
        }
    '
done

if [ -n "$added" ]; then
    [ ! -s "$work/added-prs" ] || cat "$work/added-prs"
elif [ -n "$what_to_test" ]; then
    if [ -s "$work/headlines" ]; then
        echo "New in this build:"
        # TestFlight takes up to 4000 characters.
        awk '{ total += length($0) + 1; if (total > 3900) { print "• …and more"; exit } print }' \
            "$work/headlines"
    else
        echo "Bug fixes and improvements"
    fi
else
    for section in Added Changed Fixed; do
        file=$work/$(printf '%s' "$section" | tr '[:upper:]' '[:lower:]')
        if [ -s "$file" ]; then
            printf '### %s\n\n' "$section"
            cat "$file"
            echo
        fi
    done
fi

listed() { tr '\n' ' ' < "$1" | sed 's/ $//'; }
if [ -s "$work/missing" ]; then
    echo "No changelog entry or \"None\": $(listed "$work/missing"). Write one if users would notice." >&2
fi
if [ -s "$work/odd" ]; then
    echo "Changelog text outside ### Added, ### Changed and ### Fixed, left out: $(listed "$work/odd")." >&2
fi
if [ -s "$work/direct" ]; then
    echo "Commits without a pull request:" >&2
    cat "$work/direct" >&2
fi
