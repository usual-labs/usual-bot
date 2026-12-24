#!/bin/sh
# Fails on a string in the apps' sources that ends in "…" or "...". In Usual Bot an ellipsis only
# means something is still going on ("Connecting…") or text was cut short; nothing you press and
# no field hint ends in one (docs/guides/writing.md). Allowed without a word: a gerund anywhere in
# the string ("Sending to \(name)…"), a bare "…" glued on by code, and comments. Anything else
# that is still going on, or isn't app text, says so with `// ellipsis: <why>` on its line or the
# line above.
# A multi-line literal (`"""`) is checked by its last line, and its marker goes on the line above
# it or on its opening or closing line. The apps' Info.plist strings are checked too.
# Blind to: text built from parts (a label joined from strings or interpolated), the demo's
# recorded chats, and the plugin (`Integrations/`): it has no labels you press, and its one "…"
# is glued on by code when it cuts a push preview short.
cd "$(dirname "$0")/.." || exit 1

# Whether a string's text breaks the rule: shared by both checks below.
rule='
    function bad(lit, body) {
        if (lit !~ /(…|\.\.\.)$/) return 0
        body = lit; sub(/(…|\.\.\.)+$/, "", body)
        if (body !~ /[A-Za-z]/) return 0
        return body !~ /(^|[^A-Za-z])[A-Za-z][A-Za-z][A-Za-z]+ing([^A-Za-z]|$)/
    }
'
failed=0

git ls-files -- App Packages/UsualUI/Sources Packages/HermesKit/Sources Packages/Tailnet/Sources \
    NotificationService ShareExtension Widgets |
    grep '\.swift$' | grep -v '/Demo' | grep -v 'DemoChats' |
    xargs awk "$rule"'
    FNR == 1 { marked = 0; block = 0 }
    # Inside a multi-line literal: keep its last line, and check it at the closing quotes.
    block {
        trimmed = $0; sub(/^[ \t]+/, "", trimmed)
        if (trimmed ~ /^"""/) {
            block = 0
            if (!blockMarked && $0 !~ /\/\/ ellipsis: / && bad(last, all)) {
                printf "%s:%d: \"%s\" ends a multi-line string in an ellipsis\n", FILENAME, lastLine, last
                failed = 1
            }
            next
        }
        sub(/[ \t\\]+$/, "", trimmed)
        if (trimmed != "") { last = trimmed; lastLine = FNR; all = all " " trimmed }
        next
    }
    {
        code = $0
        trimmed = code; sub(/^[ \t]+/, "", trimmed)
        # Opening quotes end the line (a comment may follow); `"""` that also closes there is not one.
        opens = code; n = gsub(/"""/, "", opens)
        if (n == 1 && code ~ /"""#*[ \t]*(\/\/.*)?$/) {
            block = 1; last = ""; all = ""; lastLine = FNR
            blockMarked = marked || code ~ /\/\/ ellipsis: /
            marked = 0
            next
        }
        if (trimmed ~ /^\/\//) { marked = (code ~ /\/\/ ellipsis: /); next }
        if (marked || code ~ /\/\/ ellipsis: /) { marked = 0; next }
        marked = 0
        s = code
        while (match(s, /"([^"\\]|\\.)*"/)) {
            lit = substr(s, RSTART + 1, RLENGTH - 2)
            s = substr(s, RSTART + RLENGTH)
            if (!bad(lit)) continue
            printf "%s:%d: \"%s\" ends in an ellipsis\n", FILENAME, FNR, lit
            failed = 1
        }
    }
    END { exit failed }
    ' || failed=1

# What the system shows from the apps' Info.plist files: permission prompts, the apps' names.
git ls-files -- Config App NotificationService ShareExtension Widgets |
    grep -E '(Info\.plist|InfoPlist\.strings)$' |
    xargs awk "$rule"'
    {
        s = $0
        while (match(s, /<string>[^<]*<\/string>|= *"([^"\\]|\\.)*"/)) {
            lit = substr(s, RSTART, RLENGTH)
            s = substr(s, RSTART + RLENGTH)
            sub(/^<string>/, "", lit); sub(/<\/string>$/, "", lit)
            sub(/^= *"/, "", lit); sub(/"$/, "", lit)
            if (!bad(lit)) continue
            printf "%s:%d: \"%s\" ends in an ellipsis\n", FILENAME, FNR, lit
            failed = 1
        }
    }
    END { exit failed }
    ' || failed=1

if [ "$failed" -ne 0 ]; then
    echo "Drop the trailing ellipsis, or mark a state still going on with // ellipsis: <why>." >&2
    exit 1
fi
