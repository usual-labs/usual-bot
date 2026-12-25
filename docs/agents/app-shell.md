# Usual Bot: app shell

## Implemented today

UsualBotApp uses `WindowGroup(id: "main")` and async model.restore(). macOS has a hidden title bar, background dragging, a 1100x720 default window, the ⌥Space quick panel and a menu bar item (`MenuBarItem`, an AppKit status item: see the known issues). Window tabbing is off (`NSWindow.allowsAutomaticWindowTabbing = false` in `UsualBotApp.init`): the tab bar doesn't fit the hidden title bar, so View and Window have no tab items. `UsualBotCommands` replaces File › New Window with New Bot and New Room: a second main window would share the first one's selection, which lives in `@AppStorage`. A chat or room opens in a window of its own instead (`WindowGroup(for: ChatWindowID.self)`, `ChatWindow`, File › Open in New Window, ⌘-double-click a row; see decisions.md › Chats in windows of their own). The Computer window group is `.commandsRemoved()`, since it opens only for a chat's agent. iOS uses the same RootView with `WebAuthSignInPresenter` (an in-app `ASWebAuthenticationSession`; the gateway redirects to the app's 127.0.0.1 listener and the app closes the sheet) and hands `scenePhase` to `BackgroundLink` (`App/BackgroundCheckIn.swift`): the socket closes 20 s after the app leaves the screen (so a quick trip to another app comes back without reconnecting), or after up to 25 s while a reply runs, and reconnects on return, opening the chat on screen before the roster and push settings are read again, iOS's app-refresh check-ins connect briefly, and a notification that wakes the app (see decisions.md › Notifications) loads its chat and keeps the link up 15 s for the tap. With Built-in Tailscale on, sign-in uses `TailnetSignInPresenter`, and the app's Tailscale device stops each time `BackgroundLink` lets go of the gateway; the next request starts it.

Without a title bar, AppKit performs a title bar's double-click only on the toolbar's own items (the sidebar's part of the top strip), not on our views under it. `TitleBarDoubleClick` (UsualUI) watches the app's clicks and, for a double-click in the strip on a `TitleBarBackground` (the conversation's scroll view, or the strip behind each pane from `paneChrome()`), reads `AppleActionOnDoubleClick` and zooms or minimizes: AppKit takes such a click to drag the window before the view hears of it. Fill is zoomed, as AppKit has no public call for it: the same frame unless tiled windows have margins, and on macOS 27 AppKit's own Fill didn't go back on a second double-click where the zoom does. Checked 2026-12-18 with double-clicks sent inside the demo app, not with a real pointer.

The Mac entitlements include `files.user-selected.read-write`, to read the files you pick, drop or paste and to save files agents send; iPhone declares `NSCameraUsageDescription` (Shared.xcconfig). Config/Info.plist declares `NSMicrophoneUsageDescription` and `NSSpeechRecognitionUsageDescription` for dictation on both platforms (Xcode doesn't generate the speech key for macOS from a build setting), and the Mac has the `device.audio-input` entitlement. Photos come through the out-of-process picker, so no photo-library permission is needed.

The Mac app menu's title is the localised `CFBundleName` in `App/en.lproj/InfoPlist.strings` (`Usual Bot`). The built `Info.plist` still has `CFBundleName` = `UsualBot` from `PRODUCT_NAME`; see the known issues.

Config/Info.plist allows plain http (gateways on a tailnet or home network); GatewayAddress refuses http to public hosts. `NSLocalNetworkUsageDescription` (Shared.xcconfig) covers gateways on a home network; tailnet addresses need no prompt.

Verified 2026-10-23 in the iPhone 17 Pro simulator against the user's gateway: sign-in, chat list, chats, rooms, profile sheet, keyboard, dark mode and reconnect after backgrounding. On a physical iPhone 15 Pro Max (iOS 27.0.1), verified 2026-10-23: browser sign-in completes, because the in-app `ASWebAuthenticationSession` reaches the app's 127.0.0.1 listener on the device. Afterwards the agents load. The app was signed with the team's wildcard development profile. The first attempt failed with "could not connect to the server" because the phone wasn't on the tailnet. A tailnet gateway is reachable only while Tailscale is on in that device (or, on iPhone, Built-in Tailscale), and an unreachable one now says so (`AppModel.describe(_:for:)`, `GatewayAddress.isTailnet`). Package builds are separate from signing/device acceptance; a device build needs a team, from `Config/Local.xcconfig` (see `Local.xcconfig.example`) or `DEVELOPMENT_TEAM=… -allowProvisioningUpdates` on the xcodebuild command line.

Debug builds started with `USUALBOT_DEMO=1` use `AppModel.demo()` (two made-up gateways, Work and Home, with agents, a room, an approval and routines; never connects) instead of signing in; README screenshots come from it. Launch arguments such as `-selectedContact forge` pick the open chat without overwriting stored settings.

Shipped builds (`scripts/testflight.sh`, Mac and iPhone) use bundle ID `labs.usual.UsualBot`
(`BUNDLE_ID_PREFIX=labs.usual`), the version `scripts/version.sh` works out from the `v` tags and merged pull requests, and the
upload time as `CURRENT_PROJECT_VERSION`, with push on, signed with App Store profiles made beforehand (`SIGNING_PROFILES`, as CI does) or
by Xcode's automatic signing locally. Debug/dev
builds keep `dev.usualbot.local` (or the `Local.xcconfig` prefix), so they don't
share settings or the Keychain item's trust with the released app.

Device preferences live in UsualUI’s Settings view. The native shell supplies the Mac-only launch
at login and Quick Message shortcut controls. Shortcut recording suspends this app’s registration;
cancelling or leaving the window restores it, and a refused replacement keeps the previous choice.
The menu bar labels the shortcut macOS accepted, which may be ⌃⌥Space rather than ⌥Space.

Push-to-talk's key (`App/macOS/HoldKey.swift`, `PushToTalkKey.swift`) is a listen-only event tap,
which works in the sandbox once Input Monitoring is on and needs no entitlement or usage string.
macOS asks for it once (`CGRequestListenEventAccess`); after a refusal only System Settings can turn
it on. The app checks again each time it becomes active, but a tap may still be refused until the
app is relaunched, which Settings says. Not verified on a Mac yet. `scripts/check-shortcuts.sh`
checks the key's left/right flag handling.

Settings › Privacy's lock (`AppLock` in HermesKit) is covered by the shell: iPhone's
`App/LockCover.swift` (a window above the app's, also the app switcher cover) and, on the Mac,
`coveredWhileLocked` on each scene's root plus `App/macOS/LockedSheets.swift`; see decisions.md ›
App lock. `NSFaceIDUsageDescription` is in `Config/Shared.xcconfig`.

Siri, Shortcuts and the iPhone's quick actions live in the app target (`App/Shortcuts`,
`App/QuickActions.swift`); see decisions.md › Siri, Shortcuts and links.

Source anchors: `App/UsualBotApp.swift`, `App/SignInPresenters.swift`.

Icon and launch: `App/Assets.xcassets` holds `AppIcon` (the Hermes doodle on white, framed like the
official Hermes icon since 25 October 2026: 104% of the tile wide, the bust running 6% off the
bottom, 3% right of centre; 1024 px
for iPhone and every Mac size; the system rounds it on macOS 26+ and iOS; `ASSETCATALOG_COMPILER_APPICON_NAME
= AppIcon` in `Config/Shared.xcconfig`). Debug builds use `AppIconDev` instead (`Config/Debug.xcconfig`): the
same PNGs with an orange DEV band, so a local build is easy to tell from the installed release;
the script that made the band was never committed, so redo it by hand when `AppIcon` changes.
Release, which `scripts/testflight.sh` archives, ships only `AppIcon`. The catalog also holds the iPhone launch screen's `LaunchMark` (120 pt) and
`LaunchBackground` (the window colour, light and dark), named by `UILaunchScreen` in `Config/Info.plist`
(the generated launch screen setting is gone). While `AppModel.isRestoring` (a saved gateway at
launch, until `restore()` finishes, including any Keychain prompt), `RootView` shows `SplashView`
(the same mark, centred, ignoring safe areas), so the launch screen runs on into the app instead of
the connect screen flashing. Checked: the built Mac icon (rendered by `NSWorkspace`), the iPhone
launch screen and the sign-in page in the Simulator; the iPhone Home Screen icon wasn't seen (the
Simulator drew every icon blank after a reinstall).

Independence copy is defined in `ConnectView.swift` for sign-in and in
`INFOPLIST_KEY_NSHumanReadableCopyright` (`Config/Shared.xcconfig`) for the Mac About box.
The README and TestFlight's Beta App Description (`docs/guides/releasing.md`) also include it.
These locations were checked in source on 26 October 2026; no runtime check was performed.

