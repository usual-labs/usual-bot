#!/bin/sh
# Sourced by check.sh. A `swift test` whose test process quits halfway (a test that ends AppKit's
# menu loop stops the process's run loop, and Swift's test main then calls `exit(0)`) still exits
# 0, with half the suite never run. Swift Testing ends a whole run with "Test run with N tests in
# M suites passed"; without it the run didn't end.
#
# Usage: run_summary <package> <file holding the run's output>. Fails, saying so, without the line.
run_summary() {
    if grep -Eq 'Test run with [0-9]+ tests? in [0-9]+ suites? passed' "$2"; then return 0; fi
    last=$(awk '
        / Test .* started\.$/ && !/ Test (case|run) / {
            name = $0; sub(/.* Test /, "", name); sub(/ started\.$/, "", name); last = name
        }
        END { print last }' "$2")
    echo "$1: the test run ended without its summary: a test process quit halfway." \
        "The last test that started: ${last:-none}." >&2
    return 1
}
