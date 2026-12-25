#!/bin/sh
# Xcode writes PRODUCT_NAME ("UsualBot") into CFBundleName, even when Config/Info.plist
# and INFOPLIST_KEY_CFBundleName set "Usual Bot". The Mac menu bar and Force Quit read
# CFBundleName. The iPhone Home Screen uses CFBundleDisplayName, so leave that plist alone.
# The bundle, the executable and the identifier stay UsualBot.
set -eu
if [ "${PLATFORM_NAME}" != "macosx" ]; then
    mkdir -p "${DERIVED_FILE_DIR}"
    touch "${DERIVED_FILE_DIR}/set-mac-bundle-name.stamp"
    exit 0
fi
plist="${TARGET_BUILD_DIR}/${INFOPLIST_PATH}"
/usr/libexec/PlistBuddy -c "Set :CFBundleName 'Usual Bot'" "$plist"
mkdir -p "${DERIVED_FILE_DIR}"
touch "${DERIVED_FILE_DIR}/set-mac-bundle-name.stamp"
