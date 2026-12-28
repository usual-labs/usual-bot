#!/bin/sh
# The same checks as CI, which runs each part as its own step.
#
# Usage: scripts/check.sh [--fast | apple | plain | events | web | image | macos | ios]
#   (nothing)  everything: the Apple apps' checks, the web client's, its image and both app builds
#   --fast     everything but the two app builds and the image, and the trackpad event tests
#              when the swipe's sources are as on origin/main
#   apple      lint, the checks and both Swift test suites (CI's macOS job)
#   plain      the checks that need no Xcode or Swift (CI runs them on Linux for pull requests too)
#   events     the trackpad event tests, one process each (a step of CI's macOS job)
#   web        the release scripts' tests, and the web client's types, lint, tests, build and
#              browser tests, and Usual Bot Desktop's types, lint and tests (CI's web job)
#   image      the web client's Docker image
#   macos, ios only that app build
set -eu
. "$(dirname "$0")/low-priority.sh"
cd "$(dirname "$0")/.."
. scripts/run-summary.sh

# The web checks run on Linux too, so Xcode is picked only for the Apple parts.
xcode() {
    [ -n "${xcode_picked:-}" ] || { . scripts/xcode.sh; xcode_picked=1; }
}

checks() {
    xcode
    # Swift's own: formatting needs the toolchain's swift-format, and the shortcut check compiles
    # AppKit code.
    swift format lint --strict --recursive App NotificationService ShareExtension Widgets Packages scripts/fixtures
    scripts/check-shortcuts.sh
    plain_checks
    swift_test 300 --package-path Packages/HermesKit
    # One test at a time: UsualUI's tests share one main actor, so in parallel a test's time
    # limit counted the whole run's wait for it (`.hostedTimeLimit`). It takes no longer.
    swift_test 900 --package-path Packages/UsualUI --no-parallel
}

# Shell, awk, git and Python only, so they run on Linux too: CI's `checks` job runs them for every
# pull request, which skips the macOS job. Add a check here, not to the workflow.
plain_checks() {
    scripts/check-test-waits.sh
    scripts/check-text-tint.sh
    scripts/check-ellipsis.sh
    scripts/test-version.sh
    scripts/test-upload-retry.sh
    scripts/test-run-summary.sh
    python3 -m unittest discover -s Integrations/usual-bot/tests
    python3 -m unittest discover -s scripts/tests -p 'test_*.py'
}

# `swift test`, and on CI ended with where it's stuck once it prints nothing for <limit> seconds
# (`quiet-watch.sh`): a limit on silence, not on the run's length. The longest quiet in passing CI
# runs: under a minute for HermesKit. UsualUI in parallel: 253–329 s over nine runs, its results
# in a burst near the end. One test at a time (`1897c329`): 173 s, output coming in blocks, in a
# 723 s run whose job took 24 of its 45 minutes.
# Passing, the run must also end with its summary (`run_summary`): a test process that quits
# halfway leaves `swift test` exiting 0.
swift_test() {
    limit=$1
    shift
    log=$(mktemp)
    {
        status=0
        if [ "${CI:-}" = true ]; then
            scripts/quiet-watch.sh "$limit" swift test "$@" 2>&1 || status=$?
        else
            swift test "$@" 2>&1 || status=$?
        fi
        echo "$status" > "$log.status"
    } | tee "$log"
    status=$(cat "$log.status")
    if [ "$status" -eq 0 ]; then run_summary "$(basename "$2")" "$log" || status=1; fi
    rm -f "$log" "$log.status"
    return "$status"
}

# The trackpad event tests (`TimeSwipeEventTests`) hand made scroll events to AppKit, whose state
# after a gesture it tracked stays for the process: one process a test. Each must run exactly one
# test and pass; a hang ends its process, failing.
events() {
    xcode
    swift build --package-path Packages/UsualUI --build-tests
    failed=
    ran=0
    # The suite's tests: each `func` after an `@Test`, up to the suite's end.
    for tests in Packages/UsualUI/Tests/UsualUITests/TimeSwipeEventTests.swift \
        Packages/UsualUI/Tests/UsualUITests/ReplySwipeEventTests.swift
    do
        suite=$(basename "$tests" .swift)
        names=$(awk '/^    struct EventTestRun/ { exit } /@Test/ { test = 1 }
            test && match($0, /func [A-Za-z0-9_]+\(/) { print substr($0, RSTART + 5, RLENGTH - 6); test = 0 }' "$tests")
        [ -n "$names" ] || { echo "No trackpad event tests in $tests." >&2; return 1; }
        for name in $names; do
            status=0
            log=$(USUALBOT_EVENT_TESTS=1 swift test --package-path Packages/UsualUI --skip-build \
                --filter "$suite/$name\\(" 2>&1) || status=$?
            ran=$((ran + 1))
            if [ "$status" -ne 0 ] || ! printf '%s\n' "$log" | grep -q 'Test run with 1 test in 1 suite passed'; then
                printf '%s\n' "$log" | grep -v '^\[' | tail -30 >&2
                failed="$failed $suite/$name"
            fi
        done
    done
    [ -z "$failed" ] || { echo "Trackpad event tests that failed or didn't run:$failed" >&2; return 1; }
    echo "$ran trackpad event tests passed."
}

# What the trackpad event tests cover: `--fast` runs them (a minute or two) only when one of
# these differs from where this branch left `origin/main`, or that can't be told.
swipe_paths="
    Packages/UsualUI/Sources/UsualUI/Thread/TimeSwipe.swift
    Packages/UsualUI/Sources/UsualUI/Thread/ReplySwipe.swift
    Packages/UsualUI/Sources/UsualUI/Thread/MessageSwipes.swift
    Packages/UsualUI/Sources/UsualUI/Thread/MessageActions.swift
    Packages/UsualUI/Sources/UsualUI/Thread/ConversationScroll.swift
    Packages/UsualUI/Sources/UsualUI/Thread/TranscriptScrollView.swift
    Packages/UsualUI/Sources/UsualUI/Thread/TranscriptScroller.swift
    Packages/UsualUI/Sources/UsualUI/Thread/TranscriptWheel.swift
    Packages/UsualUI/Tests/UsualUITests/TimeSwipeEventTests.swift
    Packages/UsualUI/Tests/UsualUITests/ReplySwipeEventTests.swift
    scripts/check.sh"

events_if_changed() {
    base=$(git merge-base origin/main HEAD 2>/dev/null) || { events; return; }
    # shellcheck disable=SC2086 # one path per word
    if git diff --quiet "$base" -- $swipe_paths; then
        echo "Trackpad event tests skipped: the swipe's sources and tests are as on origin/main (scripts/check.sh events runs them)."
    else
        events
    fi
}

# The release scripts' and the update service's tests need Node, which CI's web job has.
web() {
    node --test scripts/*.test.mjs Services/app-updates/test/*.test.mjs
    (cd Web && pnpm install --frozen-lockfile && pnpm check && pnpm build && pnpm e2e)
    # Electron's binary downloads on first use, not here: the check needs only its types. `pnpm smoke`
    # opens the app, so it stays out of CI.
    (cd Desktop && pnpm install --frozen-lockfile && pnpm check)
}

image() {
    if ! command -v docker >/dev/null 2>&1; then
        echo "Docker isn't installed, so the web image wasn't built." >&2
        return 1
    fi
    docker build -f Web/Dockerfile -t usual-bot-web:check .
}

build() {
    xcode
    xcodebuild build -quiet -project UsualBot.xcodeproj -scheme UsualBot \
        -destination "generic/platform=$1" CODE_SIGNING_ALLOWED=NO
}

case "${1:-}" in
    '') checks; events; web; image; build macOS; build 'iOS Simulator' ;;
    --fast) checks; events_if_changed; web ;;
    apple) checks ;;
    plain) plain_checks ;;
    events) events ;;
    web) web ;;
    image) image ;;
    macos) build macOS ;;
    ios) build 'iOS Simulator' ;;
    *) echo "Pick --fast, apple, plain, events, web, image, macos or ios, not $1." >&2; exit 64 ;;
esac
