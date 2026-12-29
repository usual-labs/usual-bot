#!/bin/sh
# Runs a command once nothing else of Usual Bot's is building on this Mac: `scripts/turn.sh xcodebuild …`.
# Threads work side by side in folders of their own, and two builds at once leave neither enough of the Mac.
# macOS holds the lock, so it's gone when the command ends, however it ends. check.sh, testflight.sh and
# `pnpm package` wait their turn by themselves, and what they start doesn't wait again.
set -eu
[ $# -gt 0 ] || { echo "Usage: scripts/turn.sh <command> [arguments]" >&2; exit 64; }
if [ -n "${CI:-}${USUALBOT_TURN:-}" ] || ! command -v lockf >/dev/null 2>&1; then exec "$@"; fi
lock="${USUALBOT_TURN_LOCK:-$HOME/Library/Caches/usual-bot-build.lock}"
mkdir -p "$(dirname "$lock")"
lockf -ks -t 0 "$lock" true || echo "Another build is running on this Mac. This one starts when it's done." >&2
USUALBOT_TURN=1 exec lockf -k "$lock" "$@"
