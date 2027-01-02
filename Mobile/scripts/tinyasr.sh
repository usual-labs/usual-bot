#!/bin/sh
# Makes modules/tiny-ears/ios/TinyASR.xcframework, which is committed, from Telegram's tinyasr at the commit
# below. Only for a newer one: it needs Rust (rustup), which nothing else here does. Then run a dictation on
# an iPhone, and check that the models `src/phone/tinyModels.ts` names still load (`tinyasr_version`).
set -eu
commit=c2e03f26442ab2e4b9e14c3919a85eede2f86d84
module="$(cd "$(dirname "$0")/../modules/tiny-ears/ios" && pwd)"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# The source alone: the repository also has 1.3 GB of models.
git init -q "$work/source"
cd "$work/source"
git remote add origin https://github.com/dkaraush/tinyasr
git config core.sparseCheckout true
printf '/src/\n/include/\n/Cargo.toml\n' > .git/info/sparse-checkout
git fetch -q --depth 1 --filter=blob:none origin "$commit"
git checkout -q FETCH_HEAD
rustup target add aarch64-apple-ios aarch64-apple-ios-sim

export IPHONEOS_DEPLOYMENT_TARGET=26.0 CARGO_PROFILE_RELEASE_LTO=fat CARGO_PROFILE_RELEASE_STRIP=debuginfo
grep -oE '\btinyasr_[a-z_]+\(' include/tinyasr.h | tr -d '(' | sort -u | sed 's/^/_/' > names
mkdir headers
cp include/tinyasr.h headers/
printf 'module TinyASR {\n  header "tinyasr.h"\n  export *\n}\n' > headers/module.modulemap

# One object with only tinyasr's own names showing, so Rust's never meet another library's.
slice() {
    cargo build --release --features c-api --target "$1"
    mkdir -p "$2"
    # shellcheck disable=SC2046
    xcrun ld -r -arch arm64 -platform_version "$2" 26.0 26.0 -exported_symbols_list names $(sed 's/^/-u /' names) \
        "target/$1/release/libtinyasr.a" -o "$2/tinyasr.o"
    strip -S -x "$2/tinyasr.o"
    xcrun libtool -static -D -o "$2/libtinyasr.a" "$2/tinyasr.o"
}
slice aarch64-apple-ios ios
slice aarch64-apple-ios-sim ios-simulator

rm -rf "$module/TinyASR.xcframework"
xcodebuild -create-xcframework -library ios/libtinyasr.a -headers headers \
    -library ios-simulator/libtinyasr.a -headers headers -output "$module/TinyASR.xcframework"
