#!/bin/sh
# Archives Usual Bot for the iPhone and uploads it to TestFlight. scripts/release.mjs runs it, once the
# release has its number.
#
# Xcode signs, with the team's distribution certificate and profiles, which it makes itself: sign in to
# the team under Xcode › Settings › Accounts first. GitHub's Macs have no account there: they give it a
# team's App Store Connect key, in APP_STORE_CONNECT_KEY_PATH, _KEY_ID and _ISSUER_ID.
# docs/guides/releasing.md has the rest.
#
# Usage: DEVELOPMENT_TEAM=ABCDE12345 scripts/testflight.sh [--check]
#   --check  signs and exports into build/TestFlight without uploading, with or without a number
#
# An upload App Store Connect turns away because it's busy is tried again for 15 minutes
# (scripts/upload-retry.sh).
set -eu
. "$(dirname "$0")/low-priority.sh"
cd "$(dirname "$0")/.."
. scripts/xcode.sh
. scripts/upload-retry.sh

destination=upload
if [ "${1:-}" = --check ]; then
    destination=export
    shift
fi
[ $# -eq 0 ] || { echo "Usage: scripts/testflight.sh [--check]" >&2; exit 64; }
team="${DEVELOPMENT_TEAM:?Set DEVELOPMENT_TEAM to your team ID.}"
out="$PWD/build/TestFlight"
archive="$out/UsualBot.xcarchive"
options="$out/ExportOptions.plist"
rm -rf "$out"
mkdir -p "$out"

number=$(node --input-type=module -e 'import { releaseNumbers } from "./scripts/release-numbers.mjs"; console.log(releaseNumbers().build ?? "")')
if [ "$destination" = upload ] && [ -z "$number" ]; then
    echo "This commit has no number. scripts/release.mjs gives it one, and releases it." >&2
    exit 1
fi
set --
[ -z "${APP_STORE_CONNECT_KEY_PATH:-}" ] || set -- -authenticationKeyPath "$APP_STORE_CONNECT_KEY_PATH" \
    -authenticationKeyID "$APP_STORE_CONNECT_KEY_ID" -authenticationKeyIssuerID "$APP_STORE_CONNECT_ISSUER_ID"
# CocoaPods stops without a UTF-8 locale; CI keeps Expo from asking anything.
export LANG=en_US.UTF-8 CI=1 EXPO_NO_TELEMETRY=1
(cd Web && pnpm install --frozen-lockfile)
(cd Mobile && pnpm install --frozen-lockfile && pnpm exec expo prebuild --platform ios --clean)

cat > "$options" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>$destination</string>
  <key>teamID</key><string>$team</string>
  <key>signingStyle</key><string>automatic</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict>
</plist>
PLIST

xcodebuild archive -quiet -workspace Mobile/ios/UsualBot.xcworkspace -scheme UsualBot -configuration Release \
    -destination 'generic/platform=iOS' -archivePath "$archive" \
    -allowProvisioningUpdates "$@" DEVELOPMENT_TEAM="$team" CODE_SIGN_STYLE=Automatic
said() { plutil -extract "ApplicationProperties.$1" raw "$archive/Info.plist"; }
name="Usual Bot $(said CFBundleShortVersionString) ($(said CFBundleVersion))"

# Exports, and with destination upload, uploads. Starts afresh each time, so it can be tried again.
export_archive() {
    rm -rf "$out/export"
    xcodebuild -exportArchive -archivePath "$archive" -exportPath "$out/export" \
        -exportOptionsPlist "$options" -allowProvisioningUpdates "$@"
}
if [ "$destination" = export ]; then
    export_archive "$@"
    echo "$name is in $out/export. Nothing was uploaded."
else
    upload_retrying export_archive "$@" || { status=$?; echo "Not uploaded: $name." >&2; exit "$status"; }
    echo "Uploaded $name"
fi
