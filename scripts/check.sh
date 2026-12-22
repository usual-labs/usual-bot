#!/bin/sh
# The same checks as CI, which runs each part as its own step.
#
# Usage: scripts/check.sh [--fast | apple | web | image | macos | ios]
#   (nothing)  everything: the Apple apps' checks, the web client's, its image and both app builds
#   --fast     everything but the two app builds and the image
#   apple      lint, the checks and both Swift test suites (CI's macOS job)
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
    scripts/check-shortcuts.sh
    scripts/test-version.sh
    scripts/test-upload-retry.sh
    python3 -m unittest discover -s Integrations/usual-bot/tests
    python3 -m unittest discover -s scripts/tests -p 'test_*.py'
    swift test --package-path Packages/HermesKit
    swift test --package-path Packages/UsualUI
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
    '') checks; web; image; build macOS; build 'iOS Simulator' ;;
    --fast) checks; web ;;
    apple) checks ;;
    web) web ;;
    image) image ;;
    macos) build macOS ;;
    ios) build 'iOS Simulator' ;;
    *) echo "Pick --fast, apple, web, image, macos or ios, not $1." >&2; exit 64 ;;
esac
