#!/bin/sh
# Fails on a string in the apps' sources that ends in "…" or "...". In Usual Bot an ellipsis only
# means something is still going on ("Connecting…") or text was cut short; nothing you press and
# no field hint ends in one (docs/guides/writing.md). Allowed without a word: a gerund anywhere in
# the string ("Sending to \(name)…"), a bare "…" glued on by code, and comments. Anything else
# that is still going on, or isn't app text, says so with `// ellipsis: <why>` on its line or the
# line above.
# Blind to: multi-line string literals, text built from parts, and the demo's recorded chats.
cd "$(dirname "$0")/.." || exit 1

git ls-files -- App Packages/UsualUI/Sources Packages/HermesKit/Sources Packages/Tailnet/Sources \
    NotificationService ShareExtension Widgets |
    grep '\.swift$' | grep -v '/Demo' | grep -v 'DemoChats' |
    xargs awk '
    FNR == 1 { marked = 0 }
    {
        code = $0
        trimmed = code; sub(/^[ \t]+/, "", trimmed)
        if (trimmed ~ /^\/\//) { marked = (code ~ /\/\/ ellipsis: /); next }
        if (marked || code ~ /\/\/ ellipsis: /) { marked = 0; next }
        marked = 0
        s = code
        while (match(s, /"([^"\\]|\\.)*"/)) {
            lit = substr(s, RSTART + 1, RLENGTH - 2)
            s = substr(s, RSTART + RLENGTH)
            if (lit !~ /(…|\.\.\.)$/) continue
            body = lit; sub(/(…|\.\.\.)+$/, "", body)
            if (body !~ /[A-Za-z]/) continue
            if (body ~ /(^|[^A-Za-z])[A-Za-z][A-Za-z][A-Za-z]+ing([^A-Za-z]|$)/) continue
            printf "%s:%d: \"%s\" ends in an ellipsis\n", FILENAME, FNR, lit
            failed = 1
        }
    }
    END { exit failed }
    ' || {
    echo "Drop the trailing ellipsis, or mark a state still going on with // ellipsis: <why>." >&2
    exit 1
}
