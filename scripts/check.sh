#!/bin/sh
# The checks. CI runs each part as a job of its own (.github/workflows/ci.yml), all at once; here they run
# one after another.
#
# Usage: scripts/check.sh [quick | --fast | <part> [more]]
#   quick      the types, and only the tests that what you changed since main could break. CI runs the rest
#   (nothing)  every part but `apps`
#   --fast     without the browser tests and the Swift
#   types      the brain's and both apps' types and lint
#   tests      the brain's and the Mac's screens' tests. What follows goes to Vitest: --shard=1/2
#   phone      the iPhone app's tests. What follows goes to Jest: --shard=1/2
#   screens    the Mac's screens clicked through in a browser, in the demo. What follows goes to Playwright
#   rest       the page built, the Mac app's own tests, the plugin's, the services' and the scripts', and that
#              the iPhone app's list of licenses is what's in it
#   mac        the Mac app's Swift: the helper's tests, and the share, widget and Shortcuts parts built
#   apps       both apps built, unsigned: after a change to anything native. Makes Mobile/ios afresh
# `mac` and `apps` wait for another build on this Mac (scripts/turn.sh).
set -eu
. "$(dirname "$0")/low-priority.sh"
cd "$(dirname "$0")/.."

packages() {
    for folder in "$@"; do (cd "$folder" && pnpm install --frozen-lockfile); done
}

types() {
    packages Web Desktop Mobile
    # At once, each with its own words together: they only read.
    Web/node_modules/.bin/concurrently --group --names brain,lint,mac,iphone \
        "cd Web && pnpm typecheck" "cd Web && pnpm lint" \
        "cd Desktop && pnpm typecheck && pnpm lint" "cd Mobile && pnpm typecheck"
}

tests() {
    packages Web
    (cd Web && pnpm exec vitest run "$@")
}

phone() {
    packages Web Mobile
    # Without React's warnings about the tests themselves, which are most of the output: `pnpm test` shows them.
    (cd Mobile && pnpm exec jest --forceExit --silent "$@")
}

screens() {
    packages Web
    (cd Web && pnpm exec playwright test "$@")
}

rest() {
    packages Web Desktop Mobile
    # Electron's own program downloads on first use, not here: nothing here opens it.
    (cd Web && pnpm build)
    (cd Desktop && pnpm test)
    node --test scripts/*.test.mjs Services/updates/test/*.test.mjs
    scripts/test-version.sh
    scripts/test-upload-retry.sh
    python3 -m unittest discover -s Integrations/usual-bot/tests
    python3 -m unittest discover -s scripts/tests -p 'test_*.py'
    (cd Mobile && pnpm licences --check)
}

mac() {
    . scripts/xcode.sh
    swift test --package-path Desktop/helper
    node --input-type=module -e "
        import { buildExtensions } from './Desktop/scripts/native.mjs'
        const made = buildExtensions({ id: 'labs.usual.UsualBot.desktop', version: '0.0.0' })
        if (made.length !== 3) throw new Error('Share, the widget and Shortcuts should be three, not ' + made.length)
    "
}

apps() {
    . scripts/xcode.sh
    packages Web Desktop Mobile
    built=$(mktemp -d)
    trap 'rm -rf "$built"' EXIT
    node Desktop/scripts/package.mjs --out="$built"
    # CocoaPods stops without a UTF-8 locale; CI keeps Expo from asking anything.
    export LANG=en_US.UTF-8 CI=1 EXPO_NO_TELEMETRY=1
    (cd Mobile && pnpm exec expo prebuild --platform ios --clean)
    xcodebuild build -quiet -workspace Mobile/ios/UsualBot.xcworkspace -scheme UsualBot -configuration Release \
        -destination 'generic/platform=iOS' -derivedDataPath "$built/iphone" CODE_SIGNING_ALLOWED=NO
}

quick() {
    types
    since=$(git merge-base origin/main HEAD)
    (cd Web && pnpm exec vitest run --changed "$since")
    # Jest can't tell which of its tests read a file of the brain's, so those wait for CI.
    [ -z "$(git status --porcelain Mobile; git diff --name-only "$since" -- Mobile)" ] || phone
}

# Again from the start, once it's this build's turn.
in_turn() { [ -n "${USUALBOT_TURN:-}" ] || exec scripts/turn.sh scripts/check.sh "$@"; }

part=${1:-}
[ $# -eq 0 ] || shift
case "$part" in
    '') types; tests; phone; screens; rest; scripts/turn.sh scripts/check.sh mac ;;
    --fast) types; tests; phone; rest ;;
    mac | apps) in_turn "$part"; "$part" ;;
    quick | types | tests | phone | screens | rest) "$part" "$@" ;;
    *) echo "Pick quick, --fast, types, tests, phone, screens, rest, mac or apps, not $part." >&2; exit 64 ;;
esac
