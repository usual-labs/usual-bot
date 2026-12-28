# Usual Bot: cross-project known issues

Record a new issue as symptom → source-supported cause → verified fix or explicitly unverified
recommendation → prevention and status. Once fixed, keep only the trap and how to avoid it.

## CI and releases

- **CI builds with the Xcode in `.xcode-version`, the one releases ship from.** `scripts/xcode.sh`
  selects it on the runner (`/Applications/Xcode_<version>.app`), fails CI if it's missing, and
  warns on a Mac with another one. With Xcode 26.6 on CI and 27 on the Mac, code that built locally
  failed on CI three times in twelve days (a private initializer, an iOS 26.5 SDK API, a tuple
  conversion). The `xcode-27` runner image has it; when the pinned Xcode moves to another image,
  change `runs-on` in `ci.yml`, `codeql.yml` and `testflight.yml` together.
- **GitHub's macOS runners sometimes never start.** A job waits about 15 minutes, ends cancelled
  with "The job was not acquired by Runner of type hosted", and the `build` check fails though
  nothing is wrong with the change. Re-run the failed jobs; it isn't a failure to investigate. On
  24 December 2026 eight pull requests pushed within an hour, each pushed twice, hit it again and
  again, and on 25 December the merge queue lost about every other run to it. So the macOS job runs
  only after the merge, on pushes to main (docs/guides/releasing.md, "Merging"): a red main is found
  after the fact and fixed or reverted then. A pull request is not tested on macOS by CI before it
  merges; `scripts/check.sh` run locally is the only check there.
- The required status check `build` is CI's last job, which passes only when every other job passed
  or was skipped for what changed (the `changes` job's paths). Add a new CI job to its `needs`, not to the ruleset,
  and keep its name: renaming it also needs the repository's branch rule updated. Filtering the
  workflow itself by path (`paths:`) would leave the required check pending forever on a skipped
  pull request; the `changes` job skips the macOS and web jobs instead. The web job's paths list
  what Web/ reads outside it: a new such read needs its path added there, or a change to it skips
  the web job.
- **GitHub runs at most five macOS jobs at once for the repository**, and pull requests queued
  behind each other and main when CI took three of them a run. CI is one macOS job (lint, tests,
  both builds in turn, about 13 minutes), and CodeQL's Swift scan (about half an hour of traced
  build) runs only weekly and by hand, so a pull request's code scanning results cover the
  workflows only. A run on main is never cancelled: when main cancelled its older run, merges every
  10 to 30 minutes meant no run on main ever finished. Now the next push waits and a newer one
  replaces it, and the run that starts diffs from the last commit whose run finished (the
  `changes` job reads the run list, hence `actions: read`), so a replaced commit's code is tested
  even when the newest push is documentation alone.
- **CI signs with certificates and profiles made beforehand, not Xcode's cloud signing.** Cloud
  signing from an App Store Connect API key needs a team key with the Admin role: an App Manager
  key failed with "Cloud signing permission error" and "No profiles for … were found". Team keys
  reach every app on the team, so the workflow uploads with an individual key limited to Usual Bot
  instead. Individual keys can't use the provisioning API, so CI never makes or fetches
  certificates or profiles. altool takes a key as individual when its file is named
  `ApiKey_<id>.p8`, and still wants an `--api-issuer`, which it ignores. Not yet verified on a real
  upload.
- **Don't `security import` the signing `.p12` whole.** Certificates made from one signing request
  share a private key, which Keychain Access writes into the `.p12` once per certificate. Importing
  it stops at the second copy, still exits 0, and leaves out the certificates after it: CI found no
  Apple Distribution certificate in a `.p12` that held it. The TestFlight workflow splits the `.p12`
  with `/usr/bin/openssl` and imports each certificate and each distinct key. Homebrew's OpenSSL 3
  reads Keychain Access's `.p12` only with `-legacy`.
- Workflow actions are pinned to full commit SHAs. When adding an action, check both the pin and the
  repository's Actions allow-list. CodeQL builds the app with Xcode; a package-only SwiftPM scan
  doesn't cover `App/`.
- `CODEOWNERS` applies from the base branch, so a pull request that adds an owner isn't gated by it.
- **Pass `Binding(get:set:)` a closure, not a method reference.** Xcode 26.6 crashed in IR
  generation on `set: setLaunchAtLogin` (a reabstraction thunk for an `@isolated(any)` setter);
  `set: { setLaunchAtLogin($0) }` builds. Xcode 27 compiles both.
- Public build and release setup, signing-secret names, environment protection, immutable-release
  behavior and troubleshooting live in [the release guide](../guides/releasing.md). Maintainer
  credentials, account administration and release-session diaries don't belong in the public KB.

## Tests

- **Test windows are at 1x, and a length between pixels rounds either way there.** An offscreen
  `FocusWindow` has a backing scale of 1. The transcript's insets came from bar heights between
  pixels, so the conversation's end was too (1933.5), and the ways to it rounded it up or down by
  which way the scroll got there: `ChatEndTests` saw the chat rest 1 pt apart, only in a long
  run or under load, which looked like a CI-only fault. The insets are now on whole pixels
  (`TranscriptScrollView.setInsets`); a non-Retina display had the same point.
- **GitHub's macOS runners have Reduce Motion and Reduce Transparency on** (runner-images
  `configure-system.sh`). A UsualUI test that expects an animation fails there every time and
  passes on a Mac with them off, which looks like a race: `RoutineOutputToggleTests` was red four
  runs in a row (26 December 2026). Read `NSWorkspace.shared.accessibilityDisplayShouldReduceMotion`
  and expect what the view does under it, or set SwiftUI's `_accessibilityReduceMotion` and
  `_accessibilityReduceTransparency` on the view under test (the plain keys are read-only). The
  runner is also on an older macOS than a developer's Mac (27.0.1 against 27.3, image
  `xcode-27-arm64`, December 2026).
  A hook for tests must reach every place that reads the setting: `TimeSwipe.reduceMotionForTests`
  missed `RevealSlide`, so locally the times closed and on CI they stayed open. Don't end a state
  in a `withAnimation` completion where Reduce Motion strips the animation: it never came there.
- **In a parallel run, a UsualUI time limit counts the whole run.** Every suite starts in the
  first second and waits for the one main actor, so a test of a few seconds reported 365 s and ran
  out of its 6 minutes once the run passed 6 minutes (478 s on CI, 26 December 2026). Run one at a
  time it took the same 477.5 s, so `scripts/check.sh` runs UsualUI with `--no-parallel`, and
  `.hostedTimeLimit` is set from each test's own time. A run-loop turn inside a test also runs other
  suites' work, so a test can't time an animation by spinning the run loop in a parallel run.
- **A test that replaces a shared class reference races every other test that reads it.**
  `Diagnostics.recorder` is read by every `Trace` line on any thread, and the tests swap it while
  the rest of the package runs. A freed one killed HermesKit's test process with signal 10, 56 s in,
  and never reproduced in ten local runs. So replaced recorders are kept for the process's life.
  Do the same for any other global a test swaps.
- **A Bot made in the demo doesn't open while `-selectedContact` is passed.** That launch argument
  pins the stored selection for the run, so the app's write to it is ignored. New Room behaves the
  same. Launch without it, or pick the Bot from the sidebar.
- **Recovery starts after the chat takes input again.** `attach` opens the chat, then the recovery
  task runs. What can be lost is decided when the chat attaches; otherwise a question sent just
  after a reconnect shows as lost, which failed `SideQuestionTests` on CI.
- **Wait for the event, not a fixed time.** Fixed sleeps failed on slow runners.
  `scripts/check-test-waits.sh` rejects a `Task.sleep` without a `// sleep-ok:` reason. Don't retry a
  flaky test; find the race.
- **A short time limit in the code under test races a busy runner too.** A test that asserts what
  happened *within* a limit fails when the machine is slow to start: the heartbeat's silence limit
  passed before its first ping, and a 100 ms check-in or warm-up ran out before it dialled
  (`JSONRPCChannelTests`, `LifecycleTests`). Give the limit something no test outlasts and end the
  work on the event (cancel it once it dialled), or test the limit on its own.
- **A full HermesKit run backs the main actor up for many seconds.** About 1,400 tests start at once
  and most are `@MainActor`: one hop to the main actor took 11 s and another 29 s in a local run
  (18 December 2026). A wait that counts the clock on another thread runs out before main-actor work
  it waits for has started, which failed `SecretPromptTests` and `RunningRoutinesTests` on CI.
  `waitUntil` therefore takes a main-actor turn in each poll, as `waitUntilOnMain` does; a wait of
  your own needs the same. What fills that queue is work every `AppModel` does, about a thousand
  times a run: the demo's pictures drawn for each `demo()` (26 December 2026), and the media
  store listing the whole temporary folder for each (27 December, 40% of the main thread here
  with 58,000 files in it). `NotificationActionTests`' 60 s answers then ran out on CI. Work an
  app does once a launch is done once a process, not once a model.
- **A cancelled sleep returns at once.** Past its time limit a test is cancelled, and
  `try? await Task.sleep` in a loop then turns as fast as the main actor lets it (95,000 times a
  second, not 60): each turn a full window layout, until the loop's own end. The rows-back tests'
  passes did that on CI (25 December 2026) and took the main actor from the rest of the run. Let a
  poll's sleep throw.
- **Walking a long chat to its top takes the app's time, not the test's.** With no hand on the
  scroll, earlier rows come as spare lots of two, a tenth of a second apart (`ScrollTracker`), so
  `RowsBackWiringTests` reaches the first of the demo's 880 rows in about 40 s here, whatever its
  steps, and in minutes on a busy CI runner, where a cap of 400 steps ran out first. Walk until
  the row is built (`walk`, in `Poll.swift`), not for a count.
- **A zoom step drops a selection in sight** (open, seen 25 December 2026, not looked into). With
  words selected in the newest reply of `MessageTextFrameTests`' chat, the zoom step cleared the
  selection with no row given back or built again. That test selects in a reply far above, held
  at the earlier zoom, so it doesn't see this.
- **A HermesKit run on CI once froze for good** (24 December 2026, run 51647750270): after the usual
  ~50 s stall and burst of results it printed nothing for 39 minutes, until the job's limit ended
  it. Pure nonisolated tests never finished either, and `VideoPreparingTests`' 5-minute time limit
  never reported, so the whole process stopped, not only the main actor. A run with one
  cooperative thread (`LIBDISPATCH_COOPERATIVE_POOL_STRICT=1`) passed, so no pool thread waits on
  another. Not explained. On CI, `scripts/quiet-watch.sh` now ends a `swift test` that prints
  nothing for 5 minutes (UsualUI: 15, as a passing run is quiet for up to 329 s) and prints `ps -M`,
  a `sample` of the test process and the tests still running first: read those if it recurs.
- **A real menu in a UsualUI test ends or freezes the whole run.** A click that opens a SwiftUI
  `Menu` starts AppKit's menu loop inside the test process, and every test after it runs nested in
  that loop. Closing the menu's window leaves the loop running, in event-tracking mode, so every
  wait on a timer or a commit in the default mode times out at 6 min (26 December 2026). Ending the
  loop also stops the process's own run loop, and Swift's test main then calls `exit(0)`: the run
  stops halfway and `swift test` still exits 0, as it does for a killed test process. The run
  prints no `Test run with` line, and `scripts/check.sh` fails such a run (`run-summary.sh`). Lay a menu's items out as a view instead
  (`ChatMoreItems`).
- **A message box with its editor open can update without end** (fixed, 26 December 2026, not
  seen in the app). `DraftEditorPortal.Host.show` set the open panel's frame on every SwiftUI
  update (`panel.setFrame`, menu-bar avoidance below it) and replaced the root view, and that
  layout ran the `MessageBox` body again. The portal now sets the frame only when the window's
  frame differs, from the window's move and resize notifications, and replaces the root view
  only when the editor's content changed. Don't set the panel's frame from `updateNSView`.
- **A scripted gateway answers off the main actor.** A canonical link closes its socket when a
  call's ping goes unanswered for 19 s (`JSONRPCChannel.probe`), and a `FakeSocket` handed out by
  `makeSocket: { _ in socket }` can't be dialled again. A responder started with `Task {}` in a
  `@MainActor` suite runs on the main actor, so a stall like the one above dropped the link for good
  and the chat never attached (`SecretPromptTests`, CI, 24 December 2026). Use `Task.detached`, as
  the `serve` helpers do.
- **A reply and the events after it reach a chat in either order.** A call's reply goes back
  through the channel actor before the caller resumes; an event goes straight to the chat's stream.
  So a scripted gateway must say the same thing in both, as Hermes does: `QueueTests` answered
  `prompt.submit` with one admission ID and listed the message under another, and failed on CI twice
  in a row (18 December 2026) when the list was read first and the receipt then overwrote it. A wait
  that gives up names its line and what it saw (`seen:`): pass the chat's `seenByWait` to yours.
- **A test window that puts a field in focus lives for the whole run** (`FocusWindow`). As a field
  takes focus, AppKit's AutoFill queues work for it on the main run loop, and whichever test runs the
  run loop next runs it. With the window freed by then, the UsualUI run aborted: "Cannot form weak
  reference to … NSWindow" (`SPSafariPlatformSupport`, 18 December 2026) or "this method is supposed
  to only be invoked on top level items" (`NSAutoFillHeuristicController` → `previousValidKeyView`,
  CI on 21 December, and 1 run in 30 locally). The backtrace names the test whose run loop it was
  (`ComposerRoomTests`, `TranscriptScrollerTests`, the top-level loop), never the field's. Make such a
  window with `FocusWindow.make`, never close it, and never swap its content view. AppKit has an
  undocumented `NSAutoFillHeuristicsEnabled` default; it isn't used, as nothing says what reads it.
- **SwiftUI's field editor is one for the process.** Two test windows' `TextField`s share it, so a
  test that holds `window.firstResponder` across an await can read another suite's field
  (`FarJumpTests.theEndKeysInTheMessageBoxStayTheBoxs` with `MessageBoxWrapTests`, December 2026).
  Read the editor before the wait. Plain `NSTextField`s keep a window's own editor.
- `GatewaySearchTests.anAnswerToAnOlderQueryIsDropped` failed while the shared wait was 1 s (last
  seen 14 November 2026). Since the wait became 5 s it hasn't, and 200 repeated runs passed on
  23 November. If it comes back, the race is still unknown.
- **A wait in a UsualUI test has no deadline on the clock when what it waits for needs the main
  actor.** A full run shares it with every suite: a 10 ms sleep in a wait came back 9 s late
  (21 December 2026), and `SidePanelSlideTests.aClosedKeptPanelIsInert`'s ten-second wait failed 10
  runs in 30 locally and once on CI with the panel right. Wait on the event (`PanelLog.until`).
- `SidePanelSlideTests.theFrameAfterTheTurnsHasAlreadyMoved` failed once in 30 local runs (21 December
  2026) with `frame → 0.0`: `NSScreen.main` reported a `minimumRefreshInterval` of 0 for a moment,
  and `SlideClock.frameInterval` takes it as it is. In the app that's at most one frame that doesn't
  move. Not fixed.
- The web's browser test "answers a question with one of its choices" failed on CI (13, 21 and
  24 December 2026, and in a merge group on 25 December): Scribe's question card wasn't found within 10 s. The 21 December trace: the
  first look ran before the card was drawn; the screencast then shows the card from about 2 s into
  the wait, yet no later look found it, with no request in flight and no modal on screen; right after
  the wait gave up the page drew Scribe's long history in a burst. So the page's main thread was most
  likely busy rendering that history (`pnpm dev`, React's development build) for the rest of the
  wait. About 60 local runs didn't repeat it. Read `browser-test-traces` before changing the test.

## Mac

- **`NSApp` is nil in `UsualBotApp.init`, and in everything it makes.** SwiftUI makes the
  application after it. `GlanceWatcher` read it there (#379), so the Mac app of 26 December 2026
  (0.14.0, build 202612260839) crashed as it launched, in Debug and Release. Use
  `NSApplication.shared`, which makes the application if there's none yet. Nothing in
  `scripts/check.sh` or CI starts the app, so all of it passed: open a Release build before a
  Mac release.
- **A hand-rolled letter shortcut must read `NSEvent.shortcutCharacters`.** On a non-Latin layout
  (Persian, Russian) `charactersIgnoringModifiers` is the layout's own letter (ی on D's key), so a
  check against "d" never matches; `characters` holds the Latin letter only while ⌘ alone is held
  (the layout's Command map). A key-code fallback is wrong too: on AZERTY key code 6 is W.
  `shortcutCharacters` keeps the labelled key on Latin layouts and reads the user's Latin layout
  otherwise. Menu items and SwiftUI `.keyboardShortcut` do their own matching; a synthetic Persian
  ⌘D (characters "d") fires a SwiftUI shortcut, and a menu item matched it only through
  `charactersIgnoringModifiers` in that test, so menus on a non-Latin layout are seen only on a
  real key press.

- **A screenshot's floating thumbnail takes its file away once dropped.** Dragged onto the app, it
  hands over a file URL in `…/TemporaryItems/NSIRD_screencaptureui_*/` (as other apps' reports
  describe; not yet seen in this app's trace), and macOS keeps no copy. SwiftUI's `onDrop`
  providers load only after the drop ends, so the file could be gone. `DroppedItems.capture` reads
  the drag pasteboard inside the drop handler and clones a file that could vanish (temporary, on
  this disk) into `Application Support/<bundle ID>/Dropped Files`; lasting files are read in place.
  Only a copy a notice offers is kept, for a week (the launch sweep), out of backups. Any new drop
  target that takes files should go through it. The trace lines are `attach.drop*` and
  `attach.read*`.
- **The push plugin hears one chat on screen.** Its presence names a single chat, the one in the
  window in front (`reportFocus`), so with a chat window and the main window both showing chats,
  your iPhone can be notified about the one behind. This Mac's banners and Hermes's
  `client.activity` know them all (`windowChats`, at most 16 sessions). Not checked on a real gateway.
- **A chat window counts as read whenever the app is active**, even behind other windows of the
  app: `tracksLooking` follows the app, not the key window, as the main window's does.
- **A vertical `TextField` grows before its binding hears the text.** A paste, Paste and Match
  Style, a drop or `insertText` in one go reaches the field editor, the field is laid out taller,
  and only then does the binding change; text the app sets arrives the other way round. A decision
  read off the field's height alone, with the text at that instant, misses one of the two: the
  message box kept its one-line layout, stretched tall, after a paste into an empty box (December
  2026). Decide again on each change of either (`MessageBox.wrapIfTall`, `MessageBoxWrapTests`).

- **Carbon shares hot keys unless registration is exclusive.** A successful registration with
  options `0` can compete with another app for the same shortcut. Keep `kEventHotKeyExclusive` so
  conflicts are reported; `scripts/check-shortcuts.sh` reserves a key in a second process to check
  refusal, fallback and release without touching saved preferences.
- **SwiftUI buttons can leave the shortcut recorder as first responder.** Disable and Restore Default
  must end recording explicitly; waiting for `resignFirstResponder` leaves the next key able to
  replace the shortcut after the user disabled it. The shortcut check covers both actions.
- **The Keychain asks for the password after every rebuild without a team.** Ad-hoc builds' designated
  requirement is their `cdhash`, and `TokenStore`'s file-based keychain item trusts the exact app that
  saved it. Set your team in the gitignored `Config/Local.xcconfig`; the requirement is then the bundle
  ID plus the certificate. One more prompt follows the first signed build, and another after a renewed
  certificate. Builds without a team still prompt.
- **The Dock can keep a blank icon** after an icon is added, because the Dock and LaunchServices cache
  it per registration. Quit the app, `touch` the bundle, `lsregister -f <app>`, `killall Dock`, reopen.
- **A `WindowGroup` gets AppKit's automatic window tabbing** unless the app turns it off
  (`NSWindow.allowsAutomaticWindowTabbing = false` in `UsualBotApp.init`). Windows already tabbed when
  the app relaunches weren't tested.
- **The menu bar item is AppKit's, not a `MenuBarExtra`** (`MenuBarItem`). SwiftUI's drew itself
  again after every update anywhere in the app, 4–5% of a core while a chat scrolled, and each
  time inside the commit the scroll was waiting for. With the status item, none of about 12,000
  main-thread samples of a scroll was in it (December 2026). macOS remembers an item the user
  dragged out of the menu bar and brings the next one back hidden; the app has no setting that
  would show it again, so it sets the item visible at every launch. The menu bar takes items only
  once the app has launched, which is after the app's own `init`.
- **The menu bar's File, View and Go items follow the window in front** (`UsualBotCommands`, through
  `focusedSceneValue`). They're disabled while the app is in the background or has no main window,
  so a demo run in the background shows them all disabled; check what they do with the app active.
- **The Mac app menu's title is the localised `CFBundleName`, not `Config/Info.plist`'s.** With
  `GENERATE_INFOPLIST_FILE`, Xcode writes `CFBundleName` from `PRODUCT_NAME` (`UsualBot`) and that
  wins over the same key in `Config/Info.plist`. The menu reads `App/en.lproj/InfoPlist.strings`.
  Don't rename the product: releases, the updater and scripts depend on `UsualBot.app`.
- **A message's text keeps its I-beam under buttons drawn over it.** `SelectableTextView` sets the
  I-beam by cursor rectangle and on every mouse move, which beats SwiftUI's `pointerStyle`, so
  `.clickable` alone shows the hand only for a moment. A button that floats over the conversation
  also needs `.handOverText()`, which the text views leave alone.
- **A window being freed takes its views out of it.** An `NSView` that keeps `window` in a `weak`
  property from `viewWillMove(toWindow:)` then aborts the app ("Cannot form weak reference"), as
  `HandArea` did in 0.5.0 when a window closed. Keep only a window that `isVisible`.
- **iOS ends an app suspended with a file lock in the App Group** (`0xdead10cc`). `RefreshLock`
  is held across a renewal request, so it stays awake with `performExpiringActivity` and lets go
  when that expires; 0.5.0 didn't, and was killed going to the background. Any new lock or
  SQLite file in the group needs the same.
- **The widgets need the App Group, like sharing.** A build without a team (CI's, or one signed
  to run locally on the Mac) has no group, so `GlanceStore.appGroup()` is `nil`: the app writes
  nothing and every widget says to open Usual Bot. Check widgets in a build signed for a team.
- **Watching the sidebar's contacts fires on every streamed word.** `sidebarContacts` reads each
  chat's `sidebar`, whose preview line changes as a reply streams. Anything outside a view that
  watches it (`GlanceWatcher`) waits a moment and looks once, or it would work
  out the rows, write a file and reload the widgets many times a second.
- **Swiping the share sheet away while it sends ends the extension.** The sheet hides Cancel while
  it sends, but iOS still lets you dismiss it, and the extension saves nothing before it sends (so
  the app can't send it twice). The message then may or may not have reached the chat, and no copy
  is kept.
- **Never renew a sign-in in an extension.** iOS can end it between the gateway rotating the
  refresh token and the extension saving the new one; the app then replays the spent token and is
  signed out. `ShareSender` uses `AuthSession(renews: false)` and hands such shares to the app.
- **The share sheet's `NSExtensionContext.intent` is iOS only.** Code that reads it on the Mac
  doesn't compile, which is why suggestions are iPhone only (`App/ShareSuggestions.swift`).
- **AppKit fills menus when they open.** `NSApp.mainMenu` read at launch shows neither the tab items nor
  Enter Full Screen, so open the menu before checking its items.
- **The ⌥Space panel closes when it loses the keyboard,** so nothing in it may open a popover or a
  sheet: a screen chip's preview shows inline for that reason. Dragging out an area hides the panel
  and holds it open (`QuickPanelController.hold`) while the picker's windows have the keyboard.
- **Screen Recording often needs Usual Bot reopened** after it's turned on in System Settings;
  macOS offers Quit & Reopen. `CGPreflightScreenCaptureAccess` stays false until then.
- **Ask Hermes from the menu with no host window in front waits.** Only the main window, Settings
  and chat windows show the sheet (`asksHermes(model:)`), and only the key one. With the ⌥Space
  panel, Routines or Report a Problem in front, the request waits and shows once a host window
  becomes key. Unverified whether that reads as a delay; add the modifier to a window that needs it.
- **SwiftUI sizes a window whose content view is its own hosting view** (December 2026). The
  tooltip panel had its label's `NSHostingView` as its content view, with `sizingOptions = []`. In
  the app, never in tests (off screen or on, with a run loop, a SwiftUI parent window, an
  appearance change), SwiftUI set the panel's frame twice right after `place`, to a size a few
  points narrower than the label needs at any zoom but 100% ("Library ⇧⌘L" at 110%: 101 pt
  measured, 93 set), so a word broke across lines ("Librar / y"), and did it again after
  `settle` put the frame back. Seen by logging every `setFrame` with a Debug build and
  `USUALBOT_SHOW_TOOLTIP`. The label's view now sits inside a plain content view, and its text
  is never narrower than its longest word (`TooltipLabel.longestWord`). The tests can't show
  SwiftUI's resize, so they check the structure that stops it and the floor; `settle` still
  records any frame short of the label or more than a point too big:
  `/usr/bin/log show --last 1d --predicate 'subsystem == "UsualBot" AND category == "tooltip"'`
  (zsh's own `log` is a builtin), with sizes, the zoom, a character count and hover or new words;
  never the words. A line there now means something else moved the frame.
  The same resize also crashed the app: on macOS 27.2.1 (December 2026, six reports, never on
  27.3) `NSHostingView.updateConstraints` → `updateWindowContentSizeExtremaIfNecessary` threw from
  `_postWindowNeedsUpdateConstraints`. So a small window of ours never has a SwiftUI hosting view
  (or a hosting controller) as its content: the ⌥Space panel and push-to-talk's pill go through
  `NSWindow.holdHostingView`, the tooltip does the same by hand. That resize was also what gave
  both windows their real size: SwiftUI set the window's least and most from the content and
  AppKit clamped our `Self.size` into them, keeping the top-left corner (the panel 720 × 838 in
  the demo, not its 720 × 680; the pill 420 × 93, not 480 × 120). `FitsWindow` and `WindowFit` do
  that from our code now, on the next run-loop turn after a layout reports a change. Without them
  the card is cut off at the top and bottom.
- **Text lays out to whole pixels, so a label's width depends on the scale** (December 2026). The
  same tooltip is a point wider at 1x than at 2x ("Reply to the selected words ⌘L" at 110%:
  239.2 pt at 1x, 238.2 at 2x, so 240 and 239 rounded up). A hosting view outside a window and one
  in a window can lay out at different scales, so the size measured before showing and the one
  once drawn disagreed by a point; `settle` ignored a point either way, so a label could be drawn
  a point narrower than its words and wrap. On this Mac (one 1x display) the tooltip tests failed
  that way for a morning, with the off-screen test window apparently laid out at another scale
  than a windowless view; the display state that caused it wasn't caught. `TooltipLabel` now sets
  its `displayScale` (the control's window's, or the tests' own 2), and `settle` grows a frame
  that's any amount short. Any test measuring text should set the scale the same way. The same
  morning `NSScreen.minimumRefreshInterval` read 0 once; `SlideClock.frameInterval(screen:)` falls
  back to 1/60 for that.
- **Closing the Routines window left its picture open** (December 2026). `Window("Routines")` keeps
  its view while the window is closed. The Inbox result's `onDisappear` closed the result, and the
  picture viewer's `showing` stayed, so opening the window again showed the picture over the Inbox.
  The Routines window now clears the viewer on `NSWindow.willCloseNotification`. `isShown` is not
  that state: it tells the window the viewer is up, so keys stay with the viewer.

## Gateway

- **Plugin updates and config problems are read from 1.0's source only.** Not yet seen on a real
  1.0 gateway: whether `check`'s `name` is always what `update` takes (both use the plugin's folder
  name in the source), whether `/api/config/issues?profile=default` scopes like other profile
  routes, how long `check` takes with many git plugins, and whether a linked plugin in another
  profile always answers `update_available: null` (it reads as self-cloned), so it isn't listed
  twice. `min_hermes` isn't judged by the app; an update held for a newer Hermes fails with
  Hermes's own error.
- **Back Up and Restore hold the whole file in memory,** up and down: the transport returns a body,
  not a stream, so there's no byte progress either, only a spinner. Fine for the 100 MB Restore
  takes; a larger Bot's backup is refused before it's sent. Not run against a gateway yet.
- **A Restore cut off mid-upload can leave `usual-bot-restore-<id>.tar.gz`** in the Files page's
  folder (home, or `/opt/data` on hosted), as the delete runs only once the import answers.
- **The outbox can go twice on the dashboard if the app dies mid-send.** A message stays on disk
  as "sending" until `prompt.submit` answers, so a quit then doesn't lose it, and the next launch
  sends it again. On the Webapp the submission ID makes that harmless; the dashboard has none.
  Losing a message seemed worse than sending one twice. Not seen, only read from the code.
- **A chat attaching mid-reply learns its session ID only after a second call.** On the canonical
  protocol, the snapshot (`session.resume`) is followed by `session.events.since` for the reply so
  far, and `AppModel.route` used to drop the live events that came in between. A turn that ended
  then left the chat on "Writing…" until it was opened again. It happened most after tapping a
  notification, as the plugin pushes at `post_llm_call`, just before the turn ends. `route` now
  keeps those events (`earlyEvents`), and `attach` applies the ones numbered after the snapshot's
  `last_sequence`; the reply so far is read only up to it, so nothing shows twice. The legacy
  dialect has no snapshot number and still drops them.
- **The reply so far overlaps the snapshot's rows.** Hermes stores a stretch of text that ends in
  tool calls ("On it…") before the tools run (`agent/turn_tool_round.py`), so a mid-reply snapshot
  holds it as an assistant row while the replay frames hold its deltas too. `replyText` splits the
  deltas at each text-less one and drops the stretches the running turn's rows already show,
  matched by trimmed text; otherwise the line showed twice until the reply ended and history was
  read again.
- **The gateway answers one socket's requests one at a time.** Each chat open (`session.resume`)
  builds an agent: about 1 s on an idle host, several on a busy one. Opening all 11 of the
  developer's chats at once on connect left the last ones, and the roster read behind them, past
  the 30 s call timeout; the roster timeout dropped the link and the reconnect opened them all
  again, every 40 s (iPhone, 16 November 2026). So `attachChats` opens the chat on screen at once
  and the rest `backgroundOpens` at a time once it's open; Bot pictures wait for it too, as sent
  with it they came first (29 November 2026). Choosing a chat opens it (`visibleContactID`): the
  pane doesn't ask again when the app comes back from the notification shade. A roster read that times out on a link still open
  is skipped, not a reason to reconnect; the channel's heartbeat closes a silent one. Don't add
  calls that fan out over every Bot on connect.
- **The link says online for a while after its socket closed.** `link` turns offline only when the
  roster loop's next read fails, up to `rosterInterval` later. Every opening that ends calls
  `attachChats`, so a chat whose opening failed on the closed socket opened again at once:
  27,942 tries in four seconds for one chat (Mac, 24 December 2026). An opening that finds its
  socket closed waits for the next one (`lostChannel`). Work that a failure starts again must wait
  for a new channel or a backoff, not for `link` to change.
- **A gateway on the Mac you build on is slow while you build.** The launchd job Hermes writes
  (`hermes_cli/gateway_launchd.py`) has no `ProcessType`, so macOS clamps the gateway to Utility
  QoS (`sudo taskinfo <pid>`). With every core busy the same work ran 5–7 times slower than
  unclamped, pings took up to 11 s and a chat open over a minute; idle, no difference
  (29 November 2026). `scripts/check.sh` and `scripts/testflight.sh` run at Utility for this
  (`scripts/low-priority.sh`): under the same load the gateway's work then ran at idle speed. Adding `ProcessType` `Interactive` to the plist by hand is reverted when Hermes
  rewrites it on its next restart or update; not verified live.

- **Bot-to-Bot messages are recognised by Hermes's wording.** The incoming message is an
  `internal_notification` starting `Message from 🤖 <name> (@<handle>): `, a note's body starts
  `[no reply needed]`, and the answer is a background process running `bot_mode_dm.py
  --run-delivery` (or `--fan-out`) whose last `{` line is JSON. If Hermes changes any of it, those
  turns fall back to how other notices look: nothing breaks, the fold and the push skip just stop.
  The app and the plugin (`turns.bot_sender`) each parse it; change both.
- **A Bot's live reaction to a message without a row often waits for the next load.** The app
  places it only when the target is certain (decisions.md › Messages): two messages sent this
  session, or a card or routine's result after yours, leave it unshown until the chat loads
  again. "The newest user row" counts every row Hermes stores as `user` (`TranscriptItem.isUserRow`);
  a hidden prompt (a widget's) is one too and can't be seen here, so a reaction by
  `newest_role` right after one lands on it. The model's line on a card, `[<plugin id> posted a card <ref>]`, also stands for its
  sidebar preview: if Hermes rewords it, the preview shows the line as it is.
- **A long Bot answer can arrive empty** (Hermes 0.23.x, NousResearch/hermes-agent#152075 and
  #156513, fixes open). Hermes keeps a process's last 2000 characters and cuts back to a newline,
  and the runner prints the reply as one line, so nothing is left. The asking Bot's chat says the
  reply didn't come through and offers the other Bot's chat, where it is.
- **A turn with an image stores what was added for the model in its text** (Hermes #71998,
  seen on 0.23.x). A text-only turn keeps `pre_llm_call` context and recalled memory in the row's
  `api_content`; an image turn carries it as a text part, and the row flattens it into `content`
  after the `[Image attached at: …]` line, so history shows our `<usual-bot-voice>` line and hides
  the image. `InjectedContext` cuts those blocks off user rows as history is read; a new tag the
  plugin adds needs adding there too. An image sent without words is stored as "What do you see in
  this image?"; `AttachmentRef.split` hides that caption as Hermes's own history does.
- **History keeps no `message_agent` receipt,** only the call's arguments: the ack's `delivery_id`
  is gone after a reload. So an answer is matched to the earliest message waiting on that Bot (or on
  anyone). For the chat on screen the app also reads `bot_delivery.list` (Hermes 0.23.3 and later)
  and matches its rows to messages by target and preview, since the IDs are lost; a message to a
  Bot here then waits exactly while Hermes lists it. One to another gateway's Bot, or on a gateway
  without the method, still stops "waiting" 32 minutes after it was sent, when Hermes stops waiting
  too. A call Hermes refused shows as sent after a reload.

- **A Bot renamed outside the app refuses its chat for up to 5 minutes** ("This chat is open in
  another Hermes window/terminal"). A chat's lease is filed in the profile folder, and the session
  that took it releases it at the path it had, which the rename moved. The dashboard's 5-minute sweep
  then drops leases with no live session. So the app sends `session.close` for the old ID's session
  (`ChatThread.release`); a session left by an earlier run of the app holds the lease until the
  dashboard drops that session (seen holding for over 15 minutes). Hermes-side; seen on `bf0203a794`.

- **MCP sign-in needs the gateway reachable from the browser** (source finding, unverified live).
  Hermes builds the OAuth redirect from the address the app used (`request.base_url`) unless
  `dashboard.public_url` is set, so the browser on the same device can usually reach it. A provider
  may still refuse a plain `http` redirect that isn't localhost, such as a Tailscale IP; the flow
  then ends in `error` with the provider's reason. The gateway's callback page says to return to
  Hermes, not Usual Bot.
- **A catalog install that fetches code reports nothing back.** `needs_install` entries run as a
  background `hermes mcp install` and answer `{background: true}`. The app reloads the list for about
  three minutes and says so if the server never appears; the install's log is on the gateway.
- **A secret is out of the chat, not out of the Bot's reach.** `request_secret` and skills save to
  the profile's `.env`, which Hermes publishes to its own environment. Hermes strips names that look
  like credentials from `execute_code` sandboxes (`is_secret_env_name`), but whether a terminal
  command can still print one hasn't been checked, so the app doesn't promise the Bot can't see it.
- **The plugin still imports private Hermes modules, so a Hermes update can quietly switch part of
  it off.** Hermes 0.23.6 publishes its plugin API (`hermes_cli/data/plugin_api.json`), and
  `hermes plugins validate` warns on the rest. With no public replacement: `request_secret`
  (`tools.skills_tool`'s capture callback, `human_input_request`, `human_wait_window`), the browser
  flags (`hermes_cli.browser_connect`, `config_backend.write_config_key`, `browser_section`), the
  dashboard routes' `hermes_cli.web_server_chat`, and `session_surface`, the fallback for a gateway
  chat labelled `local`, which the public `session_source()` can't name. A missing one turns that
  feature off rather than stopping a turn. 0.23.6 moved `human_wait_window` with no alias, which put
  typing a secret back on the tool's deadline until the plugin tried the new path first. Check the
  validator's import warnings after each Hermes release.
- **Hermes 1.0 Apps behaviour is read from source only** (v1.0.0): the empty catalog, the 410, the
  tools route's 404 for an unknown server, 0.23.6 answering that PUT with 405, and annotations on a
  test's tool rows. A gateway whose dashboard answers that PUT some other way shows no tool switches.
- **Removing an app keeps its secrets.** `_remove_mcp_server` deletes only the config entry: a key in
  the profile's `.env` and an OAuth token stay, and adding it again reuses them.
- **Run Now's request lasts as long as the run.** `POST /api/cron/jobs/{id}/trigger` runs the job
  inside the request, which can take minutes, so it gets a 30-minute timeout. The app doesn't wait
  on it to show the run: it reads `live_execution`, and Stop (Hermes 0.22.6 on) ends the run while
  the request is still open. If the app loses the request (the iPhone suspends it, the network
  drops), the run goes on: the routine says to check its runs. A second press while it runs gets 409.
- **Stop is a request.** Hermes records it against the run and the run ends at its next check, well
  under a second for a script, an agent turn's next checkpoint otherwise; the detail says Stopping…
  until `live_execution` clears. A Run Now answered after a Stop keeps the Stop's words.
- **The week view's times are the app's reading of the schedule,** not the gateway's: it doesn't
  know Hermes's catch-up, quota holds or retries, and a natural-language schedule Hermes compiled
  ("every monday 9am") shows only its next run.
- **Script-only runs have no transcript.** Their rows in `/runs` have `cron_output:` IDs and only a
  180-character `preview`, so that's all a past run shows for them.
- **A run Hermes refused never ends its session.** The session is made before the pre-run check,
  which returns before the code that ends it, and `is_active` is only five minutes of activity: it
  read "Running" next to Run Now's "Finished". `RoutineRun` trusts `scheduler_owned` when it's
  there and calls an unowned, unended session with no messages "Didn't run". Only the newest run
  gets a reason (from the job); an older refused one says "Didn't run" alone.
- **An unpinned routine's clock is an offset, not a zone.** Read from `next_run_at`, it names
  "GMT+1" rather than Berlin, and its DST is right only for that run's date.
- **A reply to an Inbox result can't answer an approval here.** The run's session isn't a chat
  `AppModel.handle` knows, so an approval or question asked in it goes to Hermes's own app (legacy)
  or waits unanswered (canonical). The reply also stops showing if the link drops; reopening the
  result reads what was said.

- **Deleting a Bot can take several seconds.** Hermes stops its gateway first (up to 10 s) before
  removing the folder; the sheet shows Deleting… until the request ends.

- `/retry` on a message with a photo answers "retry does not support media or unknown content parts".
  That's the gateway's behaviour: send the message again with the image.
- **A real sign-in needs a gated gateway, which loopback isn't.** `dashboard --isolated` on `127.0.0.1`
  reports no `native_pkce`, so the app refuses it. To test sign-in without a real login, give a
  throwaway profile `dashboard.public_url: https://usualbot-test.invalid` and start the server with
  `HERMES_DASHBOARD_BASIC_AUTH_USERNAME`, `_PASSWORD` and `_SECRET`. That server still lists every
  profile in the Hermes home, and the machine's running gateway picks up a new profile by itself:
  open only the throwaway agent. A debug build keeps its settings under its own bundle ID, apart from
  the installed app's. `CFFIXED_USER_HOME` moves its cache but not `UserDefaults`, so afterwards
  delete `gatewayAddress` and `gateways` from that domain, and the Keychain item for the test address.
  The Webapp is the same: `webapp.enabled`, a loopback `webapp.host`, a `webapp.public_url` on an
  `.invalid` name and those variables, then `hermes gateway run` with `HOME` and `HERMES_HOME` in a
  scratch folder, so it isn't the machine's running gateway.
- **An unsigned Debug build can't read a sign-in it didn't save itself.** One saved by an earlier
  build, or added with `security add-generic-password -A`, makes macOS ask for the login password.
  After rebuilding, delete the test address's item and sign in again. A scratch `HOME` also hides
  the login Keychain from `security`; to let a test gateway borrow the Claude Code sign-in, link
  only `~/Library/Keychains` into it.
- **Connect on Welcome saves the gateway as `http://127.0.0.1:<port>`,** the address it found. Not
  verified against a real Hermes: whether Nous sign-in finishes there when Web Access registered its
  callback for the LAN address (`webapp_access.sign_in_address`). The setup code this Mac then shows
  an iPhone names the loopback address too, which the iPhone can't reach.
- **A message still on its way to the queue when you Stop lets the hold go (Hermes 1.0).** The
  gateway holds only rows queued at that moment, and a new `prompt.submit` after it releases the
  hold, so the queued messages then run. Not seen; read in `gateway/session_queue_hold.py`.

- **The iPhone sign-in screen's typing hold leans on the focus landing** (`TypingHold` in
  `ConnectLayout.swift`). A sign-in from Go or the bar's button keeps the short typing layout while
  the keys go down for it, and after a failure asks for the cursor back in the address. It ends when
  the keys are up again, when the attempt ends without a problem, at the next sign-in, or 1 s after
  the cursor was asked for if the keys still aren't up (a browser sheet still closing, a hardware
  keyboard, the app in the background). Go's `onSubmit` comes after the field let go and the keys
  started down, so the hold is read from the layout as on screen, which lets go a turn late.

## Calls

- **Talking over a reply could steer it.** `ChatThread.stop()` is asynchronous and `send` steers a
  running turn, so words said right after cutting the Bot off joined the reply being stopped.
  Both `VoiceCall` and `GatewayCall` now wait up to 3 s for `isRunning` to clear before sending.
- **`speak-stream` frames split samples.** Hermes forwards the provider's HTTP chunks as they come
  (`ws.send_bytes(chunk)`), and most are an odd number of bytes. Reading each frame as whole
  Int16 samples put every later sample a byte out: full-scale noise, heard on a real gateway.
  `SpeechStream` carries the half-sample over (`PCMJoiner`), and `GatewayCall` holds a reply's first
  0.2 s until `PCMCheck` hears a voice, ending the call if it hears loud noise instead.
- **iOS stops a call's audio engine without telling the tap.** On an iPhone, Gateway calls went
  deaf a few seconds in while the bar still said Listening. `MicWatch` restarts the engine when
  it stops or no buffer comes for a second, and ends the call after three restarts that bring
  nothing back. Unverified: what stopped it. `CallAudio` logs configuration changes,
  interruptions and route changes under the `call` category, so the next device log says which.
- **A Gateway call heard a quiet microphone and never took a turn.** A turn started only over a
  fixed −30 dB, so a MacBook's own microphone a little way off moved the dots and nothing
  happened, muted or not (December 2026; a headset's microphone worked minutes later). Turns are
  now heard by how far they rise over the room (`TurnDetector`, `NoiseFloor`), and a call that
  hears sound but no turn, or no words twice, says so on the bar (`CallWatch`). Talking over the
  Bot still needs −30 dB, and a turn ends after 30 s; after one that ran that long, no turn
  starts until a quiet moment and the bar says it's too noisy, or wind sent 30 s chunks to
  speech-to-text back to back. Unverified: what
  level a MacBook's own microphone gives through voice processing. `call.audio` (input
  kind, voice processing, format) and `call.turn.*` (the room's level, the bar, each turn's peak)
  trace lines say on the next call. The Debug call feed can't: it enters after voice processing.
- **Gateway dictation that hears no words says nothing.** An upload that comes back empty leaves
  the box as it was and the mic idle (`DictationGateway`), where a voice note says "No words
  heard". Not changed yet.
- **Hermes's `/api/audio/speak` returns only the first part** when long text is split into several
  files, and leaves the rest on the gateway (read at v0.23.3). Gateway calls send one sentence at a
  time, so they don't hit it.

## Dictation

- **Apple's recognizer starts over after a pause.** A result marked with `speechRecognitionMetadata`
  closes an utterance, and the next results hold only the new one, so showing `bestTranscription`
  as is replaces what was said. `Utterances` keeps the closed ones. Seen on an iPhone with on-device
  recognition. The joining is tested with made-up results, not yet on a device.
- **A stopped recognizer still sends its final words, then its end.** `task.finish()` processes
  the audio already buffered, so the last result arrives after you tap Stop or Send. Written to the
  box as is, it put a sent message back (seen on an iPhone). `Dictation` numbers its recordings and
  lets only the latest write or end; after Stop the final words go only into a box still as
  dictation left it, and after Send or ✕ not at all (`DictationRecordingTests`).

- **A voice note from the web shows on the Mac and iPhone as a plain audio file.** The apps
  recognize a voice note by `Voice note*.m4a`, and a browser records Opus in `.weba` or `.ogg`. It
  still plays, and the transcript line is in the message.

## Failed turns

- **Continue When the Limit Resets waits in the app.** Quit it, or let iOS end it, and the retry
  never goes; the card is gone after a relaunch too, as it isn't cached.
- **Sign In Again opens the gateway's address in the browser.** With Built-in Tailscale on iPhone
  the browser isn't on the tailnet, so a tailnet gateway's page doesn't load there.
- **Reloading a chat from the gateway drops the card.** Its history doesn't have the failure; Hermes
  keeps it only in the running turn's resume payload, which the app doesn't read.

## Push notifications

- **`GlanceStore.keepPictures` must leave the gateway tag, the share key and the picture
  appearance.** The notification extension reads `Glance/Pictures/gateway` to know whose Bots the
  PNGs are, `Glance/Pictures/share-key` so a push names the same conversation as the share sheet,
  and `Glance/Pictures/appearance` (`dark` or `light`) so a push uses the same picture as a local
  alert. Removing every file that isn't a picture would drop those, and a later push would show
  no avatar, a different conversation ID, or the other appearance.
- **A Mac notification extension must not open the App Group until the signature carries it.**
  `ShareContainer.hasGroup` is that check. Calling `containerURL` first can stall the extension,
  and the banner then shows the relay's generic text.
- **A Mac notification extension needs `NSExtension` › `Subsystems` = `NSExtensionService_Subsystem`.**
  Without it macOS starts the extension the iOS way, `usernoted` logs "Extension will be killed due
  to sluggish startup", and the banner shows the relay's generic text. The Mac build reads
  `Config/NotificationService-Info-macOS.plist` for this.
- **macOS opens the extension from the copy of the bundle ID in `/Applications`.** An older copy
  there without the extension gives "Failed to find extension inside /Applications/UsualBot.app".
  Replace it with the build you're testing.
- **After installing the plugin, restart the gateway, and the dashboard too if you run one.** A
  legacy dashboard's Bot Chats run the hooks in that process, and `hermes gateway restart` leaves the old gateway running until its
  turns end, still on the old code. The plugin's `presence.json` from 0.1 held one
  `{"focused", "at"}` entry, which 0.2's reader skips.
- **An install that names no commit puts a pinned plugin's old version back, and says it worked.** Hermes keeps a pin
  when the same source is installed again without `ref` (`plugins_cmd_install.py`; seen on 1.0.6). The Electron and React
  Native apps pin, and the Swift apps name no commit, so on a gateway with both, the Swift app's Update can't move the
  plugin: update it from the newer app, or `hermes plugins install … --ref <commit> --force`. Gone when the Swift apps are.
- **Hermes 1.0.3+ imports an updated plugin's routes again without a restart, and forgets only its
  own module names** (`hermes_cli/web_server_plugin_remount.py`: `hermes_dashboard_plugin_<name>`
  and siblings in `dashboard/`). `plugin_api.py` loads the package as `usual_bot_plugin`, so up to
  0.21.1 the new `__init__` took its submodules from `sys.modules`: the old `push`, without
  `present`, and every presence report failed with a traceback until a restart (December 2026; nothing
  counted as read and every message buzzed the phone). 0.22.0's `plugin_api.py` drops the package's
  modules before loading it. The hooks' copy (`hermes_plugins.<key>`) Hermes purges itself. Keep
  every module the routes load under `usual_bot_plugin` or reloaded by path, never imported by a
  fixed name that survives a remount.
- **A launch before the first unlock reads every preference as unset.** A notification can start
  the iPhone app then, and `UserDefaults` answers as if nothing were saved; a write made then can
  replace what's there. Diagnostics' restore waits for `protectedDataDidBecomeAvailable`
  (`ProtectedPreferences`). `UsualBotApp.init` runs before `UIApplication.shared` exists, so the
  check opens the preferences plist itself (`EPERM` while locked). Not verified on a device: that
  the same process's `UserDefaults` reads the saved switch once the notification arrives.
- **Don't use the `async` forms of `UNUserNotificationCenterDelegate`.** Their thunk calls the
  completion handler from Swift's thread pool; tapping a notification then aborts the iPhone app in
  `-[UIApplication _performBlockAfterCATransactionCommitSynchronizes:]`. `AgentNotifications` uses
  the completion-handler forms and calls them on the main actor.
- **Answering from a notification is unverified on a device.** Not run yet: whether a question's
  category the extension registers just before showing the notification is there in time (it reads
  the categories back first, the usual workaround), how long iOS lets a background action run
  before the app's 20 s limit, and whether macOS launches the app for an action when it isn't
  running. The time-sensitive entitlement has to be on the App ID; Xcode's automatic signing adds
  it, a hand-made profile doesn't.
- **`told.json` is written by two processes:** the gateway as it notifies and the dashboard or Webapp
  as you read. `store._shared` takes a file lock as well as the thread lock; on Windows, without
  `fcntl`, it holds only within one process.
- **`log` in zsh is a builtin.** Read the unified log with `/usr/bin/log show`.
- **APNs from `wrangler dev` fails:** workerd has no HTTP/2 client. Deployed Workers reach APNs
  through Cloudflare's proxy.
- **With a plugin older than 0.17.0, a muted chat's pushes still land, quietly.** The extension
  marks them `passive` with no sound or badge (`Silenced` in `NotificationService.swift`, kept in step
  with `ChatAlerts` by hand, as the extension doesn't link HermesKit); they still show in
  Notification Center and on the Lock Screen's list. Unverified on a device: how macOS shows a
  `passive` notification.
- **A chat on screen counts as read only while you're at the device.** A Mac app left in front of
  an idle Mac kept naming its chat in presence and writing read times, so the plugin held every
  push for it ("held: open on a device") and your other devices cleared it. Two times now
  (`UserIdle`): 60 s without input and the Mac no longer hears first (`active: false` with no
  chat on screen); 120 s and it isn't reading the chat on screen either, as you may watch a reply
  for a while without touching anything. A locked screen, a sleeping display or the screen saver
  count at once. Not reading takes the chat off screen in `AppModel.isShown`, for chats, chat
  windows and rooms alike, and presence then names no chat. Up to 120 s a chat on screen is
  reported with `active: true`, so the plugin keeps holding its pushes and this Mac keeps hearing
  first for the others too. macOS's screen notifications don't always pair, so any input after the
  screen went off asks the real lock state (`ScreenOff`) rather than waiting for the matching one.
  The app looks every 2 s, so the first input reads the chat up to 2 s later.
  The plugin (0.21.1) checks too: `is_open`, `read_since` and `read_on` skip a report with
  `active: false`. That fixes pushes for an older app, which sends its chat with `active: false`
  after a minute idle, but not reading: an older app still marks the chat read itself and writes
  the read time, so your other devices still lose its unread mark and New line until that Mac is
  updated. A report without `active` (apps before it) still counts as read. A browser tab in front
  but idle a minute (`active: false`) no longer holds pushes either. Not checked on a real gateway
  or a real idle Mac.
- **A mute's end is the device's clock and time zone.** "Until tomorrow morning" is 8:00 where you
  set it; another device in another time zone shows the same moment in its own time.

## Siri and Shortcuts

- **A Shortcut's message to a Bot has no receipt here when nothing was running.** `prompt.submit`
  for a direct send isn't tracked, so `AppModel.settle` keeps a link opened for the Shortcut up at
  least a second (up to 8 s for a queued message to be admitted, or a room's to sync) before an
  iPhone in the background lets it go. A slower gateway could lose the message with the link;
  unverified.
- **iOS's time limit for an intent running in the background is a guess.** Ask a Bot waits 25 s on
  iPhone so it ends before iOS would; not measured.
- **A check-in or notification wake mustn't close a Shortcut's link.** Both end by cancelling the
  link they connected; `BackgroundLink` skips a check-in while a Shortcut runs, a wake doesn't let
  go then, and `AppModel.checkIn` leaves the link up while `shortcutsRunning` counts one.
- **The quick actions need a scene delegate class** (`QuickActionSceneDelegate`, named in
  `AppDelegate.application(_:configurationForConnecting:options:)`), as SwiftUI doesn't hand them
  over. SwiftUI keeps running the scene; check `onOpenURL` and notification taps still open chats
  after changing it.

## Inline widgets

- **A view's first `@Environment(\.self)` can hold the system's appearance while `colorScheme`
  already holds the app's own** (Settings > Appearance set against the system). Resolving colours in
  it gave a light widget dark mode's near-white text. `WidgetPage.Theme` resolves in an environment
  with `colorScheme` set, and `WidgetFrame` swaps the theme in again once the page has loaded, as a
  change made while it loads finds no style to swap.

## Rich replies

- **A paragraph with a formula in it is a web page, not native text** (`MathBlock`). On the Mac a
  drag selects within it but not across it into the paragraphs around it, and its line spacing is
  close to the reply's but set by CSS. Formulas in list items, headings, quotes and tables show as
  their TeX for that reason (decisions.md › Rich replies).
- **Read Aloud and voice calls speak a formula's TeX** (`SpokenReply` drops code fences, not `$…$`).
  Mermaid source in a ```mermaid fence is skipped like any code.
- **A block that failed tries again only when the gateway connection comes back** (or the chat
  reopens): the app has no other signal that the web is reachable, so a diagram that failed on a
  network that reaches the gateway but not jsDelivr stays as written.
- **"Tomorrow" in an old message means tomorrow from now.** `NSDataDetector` takes no reference
  date, so a relative date in a reply from last week is read against today when you tap it. The
  event sheet shows the date before anything is saved.
- **A jump far up still costs one pass of about a dozen rows** (`TranscriptWindow.go`: six
  shown rows either side of the message, apart from the newest). Headless, Debug, on the demo's
  Scribe (882 items, December 2026): 70–160 ms of the main thread in one pass at a load of 9–17,
  shown in 0.13–0.28 s, against 2.6 s and 800-odd rows before. On screen it's unmeasured; before
  the change it took about four times the headless figure there. Fewer rows either side would
  leave the message off the middle. The transcript's own body walks every item on each update
  (about 10 ms in that chat), two or three times per jump. Opening a chat at a NEW line far up still builds
  every row from the line to the newest: the opening places the line with the rows below it
  (`RowAnchor.Hold`), and isn't windowed. `transcript.jump ms= rows=` in the log says how long a
  jump took to show its message on the Mac, and how many rows were built then.
  A jump from a window already built far down (about 550 rows, after scrolling down through many
  lots) took 555 ms by that log, 3.6 s on screen at a load of 34, against about 200 ms from a
  fresh jump: the rows it leaves are taken down in the same pass, which the way back (End, the
  button) pays too. Not fixed: it would take dropping rows in lots, as they're built. Once, at a
  load of 34, a wheel turned hard (600 lines an event) moved nothing for about 15 s after a jump;
  not seen at a load of 13. The source has no wait a fast wheel holds off for the lot under the
  reader: input holds off only spare lots, built when a screen or more is ready below
  (`ScrollTracker.spareWait`).
- **On iPhone a far jump still builds every row down to the newest** (3.5–4.5 s to a pinned
  message in the demo's Scribe on a Simulator). The window of its own (`TranscriptWindow.go`) is
  Mac-only (`jumpsApart`): on iPhone the landing, written for a window that runs to the newest,
  put a pinned message's start under the banner, or off screen. Doing it there needs the landing
  checked on a phone screen.
- **Item IDs don't rise down a chat.** A message placed earlier, as a turn sent from another
  device or the queue is (`insertPrompt`), or a notice (`insertNotice`), takes the next ID. So an
  ID says nothing about where its item is: find items by exact ID or work by position. The
  transcript's window once ended at the last item with an ID at most its own, which can be the
  newest, and so built the whole chat. `ItemView` still dims the messages after the one being
  edited by `item.id > editingFrom`, which also dims an earlier-placed one with a higher ID.
- **What a row keeps for itself isn't Find's:** a JSON block switched to its tree is counted
  with nothing marked (Find reads the block as written), and a routine's result opened with Show
  All is marked past its start but counted only by its start. Find would need the rows' state.
- **A maths paragraph holding Find's phrase loads its page again on each keystroke** (`MathBlock`
  gives the marks in the page's HTML, and `RenderedFrame` loads a changed page), so KaTeX draws
  it again: a flicker. Swapping the marks in with a script needs the page to map the phrase's
  places onto what KaTeX drew.
- **A detected item split by formatting isn't underlined** (`Thursday at **3 PM**`): it's found in
  the Markdown and marked by its words in the drawn text, which differ there. VoiceOver still
  offers its actions.

## Inline widgets talking back

- **A hidden prompt can still show once, as yours, after reattaching mid-turn.** The attach snapshot's
  running admission carries no display kind; `legacySnapshot` tells it's already stored by its
  `submission_id`, but one not stored yet shows its text as your message until the chat reloads.
- **The roster's preview can be a widget's prompt.** Hermes doesn't skip hidden rows there. The
  sidebar replaces it only when this run of the app has seen that prompt (sent it or loaded the chat);
  the list isn't cached, so straight after launch, offline, it can show.
- **A turn started elsewhere that wrote no reply put the previous prompt in twice** (`finishTurnElsewhere`
  takes the user row before the last assistant row). A widget's turn often writes no reply, so a
  hidden row after that reply now skips the insert; a typed turn with no reply still has the bug.

## Bot computer

- **The "needs you at its computer" card is a guess from the reply's words** (`ComputerAsk`). English
  only, whole words, and the sentence must ask you; a Bot that asks in other words or another
  language shows no card, and an odd report can still show one (Skip puts it away). A skipped card
  comes back after a relaunch: the skip isn't saved. Push notifications for it reach the device
  only as the reply, under that chat's level. Not yet seen against a real Bot Screen; built from Hermes's
  source and docs.

## Bot browser

- **On macOS, a gateway running as a launchd service can't read the browser's own profile folder.**
  Reading `~/Library/Application Support/Google/Chrome` fails with `EPERM` unless its Python has Full
  Disk Access. Hermes then logs "reusing the last snapshot" and never refreshes the Bot's copy, so its
  sign-ins are as old as that copy. The plugin reads the tab layout from the copy instead.
- **Plugin changes need both restarts.** The feed runs in the dashboard, and the flag hook in the
  Bot's agent. A cloned profile loads agent plugins only from its own `plugins/` folder, which is why
  every profile's `plugins/usual-bot` links to the default profile's copy.

## Built-in Tailscale (iPhone)

- **The Google hand-off is untested** (no Google-backed gateway to try it on): a gateway sign-in
  through Google leaves the in-app web view for the system sheet, which needs the Tailscale VPN.
- **An MCP server's OAuth sign-in on a tailnet gateway needs the Tailscale VPN.** It opens the
  provider in Safari, and the provider returns to the gateway's own callback, which Safari can reach
  only through the VPN. Untested.

- **Find your Hermes lists a tailnet machine by the first address that answers** (source finding,
  unverified live). It asks `http://<tailnet IP>` on 9120 then 9119, then `https://<MagicDNS name>`
  (Tailscale Serve). A Webapp that answers on its IP but whose `webapp.public_url` names another
  address may refuse that sign-in; type the public address instead. The rows can't show a Bot count
  as the design did: `/api/status` lists no profiles before sign-in.
- **A gateway named by an ordinary host name looks it up with the tailnet's DNS first** (Tailscale
  1.106.3, `tsnet/dns_lookup.go`; source finding, unverified live). A 100.x address or MagicDNS name
  is answered locally as before. If the tailnet sets DNS servers and they fail, the lookup fails:
  it doesn't fall back to the phone's DNS.

## Crash reports

- **MetricKit delivery for Debug and Simulator runs is unverified.** Apple documents that
  diagnostic reports arrive at the next launch on iOS 15 / macOS 12 and later, after the app
  subscribes. Whether a Debug build run from Xcode, or the Simulator, delivers a crash payload
  hasn't been seen here. `--demo-crash-report` uses a made-up report for that reason. The run
  marker and the offered list live in files beside the reports, not `UserDefaults`, because a
  launch before the first unlock reads every preference as unset.
- **The Go output file takes the whole app's standard error** (iPhone, Keep crash reports on), not
  only Go's. A check once a minute empties it past 256 KB, so it can pass that by a minute's
  writing, and a crash written in the same moment as an emptying could lose its start. A Go crash
  before `CrashReports.start` (a launch before the first unlock) isn't caught: the capture starts
  there.
- **The Go crash's match to its MetricKit report is by time span and SIGABRT** (unverified on a
  device: no tailnet crash reproduced). A Go crash whose report never comes waits 30 days.

## Phone access

- **Hermes Mobile's own text sends people to the wrong app.** When no device shares something,
  the connector's tools tell the Bot to "Ask the user to open Hermes Agent Settings → Device
  Access" (`setup_instruction` in `device/__init__.py`), and `mobile_devices`' description says
  the same. That's Nous's app; in Usual Bot it's the Bot's Phone page. The app can't change the
  connector's text. Its own `unavailable` answers name the Phone page instead; the guide says where
  to look. Status: open; a line in the usual-bot plugin's chat context could correct it.
- **Two iPhones sharing with one Bot** make the connector refuse a request that names no device
  ("More than one device is available"); the Bot has to pick one from `mobile_devices`. Both
  register as "iPhone". Unverified on a gateway.
- **Signing out without forgetting keeps the registration** on the gateway, so the Bot still sees
  the tools and its requests wait, unanswered, until they expire. Intended: signing back in
  answers them again. Forgetting the gateway turns every Bot's access off first.

## Hermes Cloud machines

- **A Cloud machine's renewal makes its own sign-in to the home gateway.** While the machine is in
  use the home isn't, so nothing else renews the home's tokens then; but a switch while the home's
  old session is mid-renewal could spend its refresh token twice on the Mac, which has no
  `refreshLock`. Add Gateway borrows one session for the home (`CloudMachines.borrowed`) for the
  same reason.
- **A connected Cloud machine stays awake.** The Mac app keeps its socket open while it runs, as
  Desktop does for the connection in use, so a Cloud gateway in use never scales to zero.
