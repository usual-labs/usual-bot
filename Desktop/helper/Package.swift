// swift-tools-version: 6.0
import PackageDescription

// What Electron can't do on the Mac: hear one modifier key held on its own, read the text selected
// in another app, and use Apple's speech recognition and voices. A command-line program the app
// starts and talks to in lines of JSON (docs/agents/desktop.md › Trials).
let package = Package(
    name: "usual-bot-helper",
    platforms: [.macOS(.v14)],
    targets: [
        .target(name: "HelperCore"),
        .executableTarget(name: "usual-bot-helper", dependencies: ["HelperCore"]),
        .testTarget(name: "HelperCoreTests", dependencies: ["HelperCore"]),
    ]
)
