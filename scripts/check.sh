#!/bin/sh
# The checks CI runs, each part as its own step, and the ones that need a Mac.
#
# Usage: scripts/check.sh [--fast | plain | web | phone | mac]
#   (nothing)  everything
#   --fast     everything but the browser tests and the Mac app's Swift
#   plain      the release scripts' and the plugin's tests: shell, git and Python only
#   web        the release scripts' and the update service's tests, and the brain's and the Mac app's
#              types, lint, tests, build and browser tests (CI's web job)
#   phone      the iPhone app's types and tests, and that its list of licenses is what's in it
#   mac        the Mac app's Swift: the helper's tests, and the share, widget and Shortcuts parts built
set -eu
. "$(dirname "$0")/low-priority.sh"
cd "$(dirname "$0")/.."

plain() {
    scripts/test-version.sh
    scripts/test-upload-retry.sh
    python3 -m unittest discover -s Integrations/usual-bot/tests
    python3 -m unittest discover -s scripts/tests -p 'test_*.py'
}

# The release scripts' and the update service's tests need Node, which CI's web job has.
web() {
    node --test scripts/*.test.mjs Services/updates/test/*.test.mjs
    (cd Web && pnpm install --frozen-lockfile && pnpm check && pnpm build)
    [ "${1:-}" = quick ] || (cd Web && pnpm e2e)
    # Electron's binary downloads on first use, not here: the check needs only its types. `pnpm smoke`
    # opens the app, so it stays out of CI.
    (cd Desktop && pnpm install --frozen-lockfile && pnpm check)
}

phone() {
    (cd Mobile && pnpm install --frozen-lockfile && pnpm check && pnpm licences --check)
}

mac() {
    swift test --package-path Desktop/helper
    node --input-type=module -e "
        import { buildExtensions } from './Desktop/scripts/native.mjs'
        const made = buildExtensions({ id: 'labs.usual.UsualBot.desktop', version: '0.0.0' })
        if (made.length !== 3) throw new Error('Share, the widget and Shortcuts should be three, not ' + made.length)
    "
}

case "${1:-}" in
    '') plain; web; phone; mac ;;
    --fast) plain; web quick; phone ;;
    plain) plain ;;
    web) web ;;
    phone) phone ;;
    mac) mac ;;
    # There's no web image any more; CI still asks for this until its workflow changes.
    image) ;;
    *) echo "Pick --fast, plain, web, phone or mac, not $1." >&2; exit 64 ;;
esac
