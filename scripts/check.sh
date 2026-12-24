#!/bin/sh
# The same checks as CI, which runs each part as its own step.
#
# Usage: scripts/check.sh [--fast | apple | events | web | image | macos | ios]
#   (nothing)  everything: the Apple apps' checks, the web client's, its image and both app builds
#   --fast     everything but the two app builds and the image, and the trackpad event tests
#              when the swipe's sources are as on origin/main
#   apple      lint, the checks and both Swift test suites (CI's macOS job)
#   events     the trackpad event tests, one process each (a step of CI's macOS job)
#   web        the release scripts' tests, and the web client's types, lint, tests, build and
#              browser tests (CI's web job)
#   image      the web client's Docker image
#   macos, ios only that app build
set -eu
. "$(dirname "$0")/low-priority.sh"
cd "$(dirname "$0")/.."

# The web checks run on Linux too, so Xcode is picked only for the Apple parts.
xcode() {
    [ -n "${xcode_picked:-}" ] || { . scripts/xcode.sh; xcode_picked=1; }
}

checks() {
    xcode
    swift format lint --strict --recursive App NotificationService ShareExtension Widgets Packages scripts/fixtures
    scripts/check-test-waits.sh
    scripts/check-text-tint.sh
    scripts/check-ellipsis.sh
    scripts/check-shortcuts.sh
    scripts/test-version.sh
    scripts/test-upload-retry.sh
    python3 -m unittest discover -s Integrations/usual-bot/tests
    python3 -m unittest discover -s scripts/tests -p 'test_*.py'
    swift_test 300 --package-path Packages/HermesKit
    swift_test 660 --package-path Packages/UsualUI
}

# `swift test`, and on CI ended with where it's stuck once it prints nothing for <limit> seconds
# (`quiet-watch.sh`). The limits are about twice the longest quiet in a passing CI run: under a
# minute for HermesKit, and 317 s for UsualUI, whose results come in a burst near the end.
swift_test() {
    limit=$1
    shift
    if [ "${CI:-}" = true ]; then scripts/quiet-watch.sh "$limit" swift test "$@"; else swift test "$@"; fi
}

# The trackpad event tests (`TimeSwipeEventTests`) hand made scroll events to AppKit, whose state
# after a gesture it tracked stays for the process: one process a test. Each must run exactly one
# test and pass; a hang ends its process, failing.
events() {
    xcode
    tests=Packages/UsualUI/Tests/UsualUITests/TimeSwipeEventTests.swift
    swift build --package-path Packages/UsualUI --build-tests
    # The suite's tests: each `func` after an `@Test`, up to the suite's end.
    names=$(awk '/^    struct EventTestRun/ { exit } /@Test/ { test = 1 }
        test && match($0, /func [A-Za-z0-9_]+\(/) { print substr($0, RSTART + 5, RLENGTH - 6); test = 0 }' "$tests")
    [ -n "$names" ] || { echo "No trackpad event tests in $tests." >&2; return 1; }
    failed=
    for name in $names; do
        status=0
        log=$(USUALBOT_EVENT_TESTS=1 swift test --package-path Packages/UsualUI --skip-build \
            --filter "TimeSwipeEventTests/$name\\(" 2>&1) || status=$?
        if [ "$status" -ne 0 ] || ! printf '%s\n' "$log" | grep -q 'Test run with 1 test in 1 suite passed'; then
            printf '%s\n' "$log" | grep -v '^\[' | tail -30 >&2
            failed="$failed $name"
        fi
    done
    [ -z "$failed" ] || { echo "Trackpad event tests that failed or didn't run:$failed" >&2; return 1; }
    echo "$(printf '%s\n' "$names" | wc -l | tr -d ' ') trackpad event tests passed."
}

# What the trackpad event tests cover: `--fast` runs them (a minute or two) only when one of
# these differs from where this branch left `origin/main`, or that can't be told.
swipe_paths="
    Packages/UsualUI/Sources/UsualUI/Thread/TimeSwipe.swift
    Packages/UsualUI/Sources/UsualUI/Thread/MessageSwipes.swift
    Packages/UsualUI/Sources/UsualUI/Thread/TranscriptScrollView.swift
    Packages/UsualUI/Sources/UsualUI/Thread/TranscriptScroller.swift
    Packages/UsualUI/Sources/UsualUI/Thread/TranscriptWheel.swift
    Packages/UsualUI/Tests/UsualUITests/TimeSwipeEventTests.swift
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

# The release scripts' tests need Node, which CI's web job has.
web() {
    node --test scripts/*.test.mjs
    (cd Web && pnpm install --frozen-lockfile && pnpm check && pnpm build && pnpm e2e)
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
    events) events ;;
    web) web ;;
    image) image ;;
    macos) build macOS ;;
    ios) build 'iOS Simulator' ;;
    *) echo "Pick --fast, apple, events, web, image, macos or ios, not $1." >&2; exit 64 ;;
esac
