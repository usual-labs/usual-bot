// swift-tools-version: 6.2
import PackageDescription

// TailscaleKit.xcframework comes from a usual-labs/tailscalekit-build release, built there from
// tailscale/libtailscale; Xcode downloads it and the checksum pins the exact file. The release
// notes give the next URL and checksum. It has iPhone and Simulator slices only, so the Mac build
// skips it.
let package = Package(
    name: "Tailnet",
    platforms: [.macOS(.v26), .iOS(.v26)],
    products: [
        .library(name: "Tailnet", targets: ["Tailnet"])
    ],
    targets: [
        .binaryTarget(
            name: "TailscaleKit",
            url:
                "https://github.com/usual-labs/tailscalekit-build/releases/download/libtailscale-6e39932/TailscaleKit.xcframework.zip",
            checksum: "5ae79d92ee2816fab665f62186dc07d7947d013cc85c109e4640eaaaf9db55af"),
        .target(name: "Tailnet", dependencies: [.target(name: "TailscaleKit", condition: .when(platforms: [.iOS]))]),
    ]
)
