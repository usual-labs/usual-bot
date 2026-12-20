#!/bin/sh
# Tests scripts/upload-retry.sh with a fake upload command, so nothing reaches Apple, and a fake
# sleep that only writes down how long it was asked to wait.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
. "$here/upload-retry.sh"

# Apple's answer on 2026-12-19, as xcodebuild -exportArchive printed it.
busy() {
    echo 'error: exportArchive App Store Connect Error. The file "UsualBot.ipa" failed to upload.'
    echo 'error: exportArchive This resource is currently being updated. An update initiated by another request is still in progress. Please try again later.'
    echo '** EXPORT FAILED **'
}

# Answers in turn with the words in $work/answers: busy, other or ok. The last one repeats.
fake_upload() {
    n=$(($(cat "$work/calls") + 1))
    echo "$n" > "$work/calls"
    answer=$(awk -v n="$n" '{ a = $0 } NR == n { print; found = 1; exit } END { if (!found) print a }' "$work/answers")
    case "$answer" in
        ok) echo "Upload succeeded." ;;
        busy) busy; return 70 ;;
        other) echo 'error: exportArchive No signing certificate "Apple Distribution" found.'; return 70 ;;
    esac
}

fake_sleep() {
    printf '%s ' "$1" >> "$work/slept"
}
UPLOAD_RETRY_SLEEP=fake_sleep

failures=0
status=0
run() {
    printf '%s\n' "$@" > "$work/answers"
    echo 0 > "$work/calls"
    : > "$work/slept"
    status=0
    upload_retrying fake_upload > "$work/log" 2>&1 || status=$?
}
expect() {
    if [ "$2" != "$3" ]; then
        echo "FAIL: $1: expected [$2], got [$3]" >&2
        failures=$((failures + 1))
    fi
}

run ok
expect "a first upload that works is run once" "0 1 " "$status $(cat "$work/calls") $(cat "$work/slept")"
expect "its output reaches the log" "Upload succeeded." "$(cat "$work/log")"

run busy busy ok
expect "busy twice, then it works: three tries after waiting 1 and 2 minutes" "0 3 60 120 " \
    "$status $(cat "$work/calls") $(cat "$work/slept")"
expect "says what it waits for and how long" \
    "App Store Connect is busy updating the app, probably with the version the other platform's upload made. Trying this upload again in 1 minute (try 2 of 5)." \
    "$(grep -m 1 'Trying this upload again' "$work/log")"
expect "keeps Apple's answer in the log" 2 "$(grep -c 'This resource is currently being updated' "$work/log")"

run busy
expect "busy every time: five tries over 15 minutes, then the upload's exit code" "70 5 60 120 240 480 " \
    "$status $(cat "$work/calls") $(cat "$work/slept")"
expect "says it gave up" "App Store Connect was still busy after 5 tries over 15 minutes. Giving up on this upload." \
    "$(tail -n 1 "$work/log")"

run other
expect "any other failure stops at once" "70 1 " "$status $(cat "$work/calls") $(cat "$work/slept")"

run busy other
expect "busy, then another failure: stops at that one" "70 2 60 " "$status $(cat "$work/calls") $(cat "$work/slept")"

UPLOAD_RETRY_WAITS="5 90"
run busy
expect "the waits can be set" "70 3 5 90 " "$status $(cat "$work/calls") $(cat "$work/slept")"
expect "short waits read in seconds" 1 "$(grep -c 'again in 5 seconds (try 2 of 3)' "$work/log")"
UPLOAD_RETRY_WAITS=""
run busy
expect "no waits: one try" "70 1 " "$status $(cat "$work/calls") $(cat "$work/slept")"
unset UPLOAD_RETRY_WAITS

# "Try again later" alone, as some other failures say it, isn't this answer.
fake_upload() {
    echo 'error: The server encountered an error. Please try again later.'
    return 1
}
run
expect "a bare 'try again later' isn't retried" "1 " "$status $(cat "$work/slept")"

if [ "$failures" -gt 0 ]; then
    echo "$failures upload retry test(s) failed." >&2
    exit 1
fi
