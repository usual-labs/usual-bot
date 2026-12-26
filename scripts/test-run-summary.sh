#!/bin/sh
# Tests scripts/run-summary.sh with captured `swift test` output, with and without the summary.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
. "$here/run-summary.sh"

# The start of a UsualUI run that quit halfway (26 December 2026), as `swift test` printed it.
cat > "$work/halfway" <<'OUT'
Build complete! (62.69 sec)
􀟈  Test run started.
􀄵  Testing Library Version: 2503
􀟈  Suite MacMoreMenuTests started.
􀟈  Test thePlusMenuOffersDictateAndChoosingItStartsDictation() started.
􀟈  Test aNarrowRoutinesViewerKeepsItsButtonsAndNameInside() started.
􁁛  Test aNarrowRoutinesViewerKeepsItsButtonsAndNameInside() passed after 5.156 seconds.
􀟈  Test aNarrowMainWindowViewerKeepsItsButtonsAndNameInside() started.
􀟈  Test case passing 1 argument size → .large to twelveLinesShowEightWholeLines(size:) started.
OUT
{ cat "$work/halfway"; echo '􁁛  Test run with 1749 tests in 226 suites passed after 51.098 seconds.'; } > "$work/whole"
{ cat "$work/halfway"; echo '􁁛  Test run with 1 test in 1 suite passed after 2.142 seconds.'; } > "$work/one"

failures=0
check() {
    if [ "$1" = "$2" ]; then echo "ok   $3"; else echo "FAIL $3: got $1, wanted $2"; failures=$((failures + 1)); fi
}

status=0; run_summary UsualUI "$work/whole" 2> "$work/said" || status=$?
check "$status" 0 "a run with its summary passes"
check "$(wc -c < "$work/said" | tr -d ' ')" 0 "and says nothing"

status=0; run_summary UsualUI "$work/one" 2> "$work/said" || status=$?
check "$status" 0 "one test in one suite passes"

status=0; run_summary UsualUI "$work/halfway" 2> "$work/said" || status=$?
check "$status" 1 "a run without its summary fails"
check "$(cat "$work/said")" "UsualUI: the test run ended without its summary: a test process quit halfway. The last test that started: aNarrowMainWindowViewerKeepsItsButtonsAndNameInside()." \
    "and names the package and the last test that started, not a test case"

: > "$work/empty"
status=0; run_summary HermesKit "$work/empty" 2> "$work/said" || status=$?
check "$status" 1 "no output at all fails"
check "$(cat "$work/said")" "HermesKit: the test run ended without its summary: a test process quit halfway. The last test that started: none." \
    "and says no test started"

# A failed run's summary isn't a pass: `swift test` fails that run itself.
{ cat "$work/halfway"; echo '􀢄  Test run with 3 tests in 1 suite failed after 9.821 seconds with 3 issues.'; } > "$work/failed"
status=0; run_summary UsualUI "$work/failed" 2> /dev/null || status=$?
check "$status" 1 "a failed summary isn't taken for a passed one"

[ "$failures" -eq 0 ]
