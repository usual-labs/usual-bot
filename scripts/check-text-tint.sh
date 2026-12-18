#!/bin/sh
# Fails on a text field or editor without `.textInputTint()` in its modifiers. On the Mac a field
# draws its selection and cursor in the tint, and the app's windows are tinted ink: in dark mode a
# grey selection behind white words, and a white cursor. An alert's field takes the tint too.
cd "$(dirname "$0")/.." || exit 1

find Packages/UsualUI/Sources ShareExtension -type f -name '*.swift' -exec awk '
    function report() {
        printf "%s:%d: text field without .textInputTint()\n", FILENAME, start
        failed = 1
        open = 0
    }
    FNR == 1 { if (open) report(); open = 0 }
    {
        line = $0
        trimmed = line
        sub(/^[ \t]+/, "", trimmed)
        if (trimmed ~ /^\/\//) next
        if (open) {
            if (line ~ /textInputTint\(|vaultFieldStyle\(\)/) {
                open = 0
            } else if (parens == 0 && braces == 0 && trimmed !~ /^($|[.)}\]#])/) {
                report()
            }
        }
        if (!open && line ~ /(^|[^[:alnum:]_])(TextField|SecureField|TextEditor)\(/) {
            open = 1
            start = FNR
            parens = 0
            braces = 0
            if (line ~ /textInputTint\(/) open = 0
        }
        if (open) {
            parens += gsub(/\(/, "(", line) - gsub(/\)/, ")", line)
            braces += gsub(/\{/, "{", line) - gsub(/\}/, "}", line)
            if (braces < 0 || parens < 0) report()
        }
    }
    END { if (open) report(); exit failed }
' {} + || {
    echo "Add .textInputTint() to the field." >&2
    exit 1
}
