# Usual Bot Mobile (moving over)

The iPhone app in React Native, meant to take the SwiftUI app's place once it has everything that has
and has been used for real. Until then it's the trial: it installs beside Usual Bot, which stays the
product, and nothing in `App/` or `Packages/` depends on this. What each screen should do is what
today's app does (`Packages/UsualUI`, and what's inside its `#if os(iOS)`); when the two differ, that one is right.

The parts that could have stopped the move are each a trial (Settings › The trial, `src/trials/list.ts`):
calls with the phone locked, dictation, a Bot's computer, built-in Tailscale, Siri, the share sheet and
moving over from today's app.

## Working here

- `pnpm install`, then `pnpm ios` once to build and install the app (only again when a package with
  native code changes), then `pnpm start`: a saved file shows on the phone without a build.
- `pnpm check` runs types and the tests, which draw the screens without a phone. CI doesn't run it
  yet, so run it after changing `Web/src/model`, `Web/src/demo` or `Web/src/features/thread`.
- `pnpm install` also makes what isn't committed: the pages shown in a web view and this build's numbers (`scripts/pages.mjs`)
  and the Swift taken from the real apps (`scripts/swift.mjs`).
- `pnpm ios` opens the app. Don't run it unless the developer asks.
- `usualbottrial://look/<chat>?at=<place>&item=<n>&down=<points>&words=<draft>` opens the made-up demo there as the app starts
  (`src/trials/look.ts`), so a screen can be photographed without a tap and without reaching a real
  gateway. An app that's already open must be started again.
- `pnpm publish-update` sends the screens as they are to phones that have the app
  ([Services/app-updates](../Services/app-updates/README.md)). A new package with native code, or a
  change to `app.json`, needs an install first: the app takes only screens made for its own build
  (`fingerprint.config.js`).

## Decisions

- **The logic is `Web/`'s own files**, not copies: models, demo, dates, which rows a chat shows. Only
  what's drawn is written here. Something both need goes in a file in `Web/` without React DOM or
  Radix in it (`outboxWords.ts`).
- **The phone talks to the gateway itself.** The web needs a server in between, because a page can't
  reach a gateway; an app can. So the server's sign-in code (`Web/server/gateway.ts`, `gateways.ts`,
  `cloud.ts`, `pkce.ts`) runs here as it is, and must not use anything of Node's: what's Node-only
  lives in files the phone never loads (`state.ts`, `desktop.ts`).
- **What a browser has and a phone doesn't is in `src/phone/`**, one file for each of the web's that it
  replaces. `standIns.js` lists them.
- **A web file that draws and also holds words, menus or hooks is used for those**: `standIns.js` says
  which (`webParts`), and gives its drawing libraries as empty stand-ins. One that is only drawing (`webOnly`)
  fails here on purpose; what's worth sharing in it moves to a file of its own.
- **Settings-like pages are built from `src/kit/`**: `Group`, `Row`, `Toggle` and the rest, opened with
  `openSheet`, `openPage` or `usePages().push`. A sheet is in another navigator, so what a chat
  provides (`Files`, `usePlace`) has to be provided again inside it.
- **Sign-ins are in the Keychain; the offline copy is in Caches**, so neither is backed up.
- **Updates come from our own Worker, signed**, not from Expo's service: no account, no price per
  user, and only the key's owner can change the app.
- **The app only works upright**, unlike today's, which turns with the iPhone: the maintainer's choice.
- **A stopped version goes away by itself**, without asking, in the first quiet moment on the list of chats:
  someone found it broken. What comes back was signed when the stopped one was published, so the page that
  stops it needs no key ([Services/app-updates](../Services/app-updates/README.md)).
- **It has its own bundle ID** (`labs.usual.UsualBot.trial`), so it installs beside Usual Bot.
- **`ios/` isn't committed.** `expo prebuild` makes it from `app.json`.
- **An answer typed on a notification is kept on the phone before anything is sent** (`answers.ts`), in
  the chat's outbox, because iOS may stop the app at any moment. One that doesn't go then goes the next
  time the app is open, under the same ID, so never twice.
- **An answer goes to the gateway before the roster and the other Bots' chats** (`GatewayModel.answerFirst`):
  the gateway takes one request at a time. With many Bots, the first real answer took 7.8 s, 7.3 of them after it had connected.
  The first one sent this way took 1.6 s (to another Bot).
- **The answers have a small native module of their own** (`modules/notification-answers`), because the
  app's code has to start with no window open. The phone notes when each step happened, without what
  was typed: the test's screen lists them, and `Documents/answers.json` has them for a Mac.
- **Screens and answers share one running app** (`runningApp` in `brain.ts`). A second one would be a second
  connection, writing the same files.
- **A swipe to the right replies to a message, so going back is a swipe from the edge** in a chat
  (`fullScreenGestureEnabled`): iOS 26's swipe back from anywhere would take the same movement.

- **Swift only where React Native has nothing**, as thin as it goes, in `modules/`: a call's sound,
  dictation on the phone, pasting a picture, the phone's log, Tailscale, the calendar and the rest, and
  starting the code with no window. Where the real app has the Swift already, that file is copied at
  install (`scripts/swift.mjs`) or by the plugin, never edited here: Tailscale, the phone's data, and
  the whole notification extension.
- **Siri's actions and the two extensions belong to the app's own Xcode project** (`plugins/native.js`),
  not to a module: iOS looks for actions in the app's target.
- **The app and the share sheet meet in a Keychain group**, not an App Group, so a build without rights of
  its own at Apple can share too. The team's prefix is read from the signature, never written here. A
  picture in the Keychain is odd, but it's gone as soon as the app takes it.
- **Sharing opens the app to send.** The extension has no brain, and a second sender in Swift is what
  this trial is meant to avoid.
- **A new version of the kept settings and drafts is written beside the old one** (`keptText.ts`).
  `File.write` empties the file first, and it holds the only copy of a message waiting to send.
- **A video is made smaller by Swift, and which size is decided here** (`videoPlan.ts`, `VideoExport.swift`):
  one as shot is over every upload limit, and Expo's picker can only choose a quality, not a size to fit.
  The photo library is opened by our own few lines too, because Expo's says nothing until the last
  video has come from iCloud.
- **A reply shows once it's written**, as in today's app: the model still keeps the draft, for a call's
  voice, and no chat draws it.
- **A photo or file on its way has a row of its own in the chat** (`chat/going.ts`), from the share sheet
  or the message box, until the gateway has it. One that can't go lands in the message box, never nowhere.
- **Health and alarms are ours in Swift** (`PhoneHealth.swift`, `PhoneAlarms.swift`), answering what Hermes's own
  phone tools ask. Its connector has nothing for Home, so that would need a tool of our own.
- **Turning on the first thing a Bot may use tells its chat** (`access.ts`, `reload.mcp`): Hermes fixes a
  chat's tools when it starts, so the Bot would go looking on its own computer instead. The next reply
  costs more, because the whole conversation is read again, and the page says so.
- **Everything is logged** (`Web/src/model/watch`, `modules/trial-watch`): names of events, times,
  counts and codes, in `Documents/Log`, never what was said, a name or an address. Swift notes by posting
  `UsualWatch`. A trial (`Documents/trials.json`) sums up what was measured while it ran.
- **The move is rehearsed with data today's own code wrote** (`src/moving/madeUp.json`), in the places
  today's app keeps it, and lands beside the trial's own under other names. An app that takes the real
  one's bundle ID can read its sign-ins, so nobody signs in again; but a gateway changes the refresh token at each
  renewal, so after that, going back to the old app means signing in there.
- **Real push is for one Bot at a time** (`src/push/push.ts`), so no message notifies twice on a phone with
  both apps. The gateway keeps each device's quiet chats: this phone's has every chat but that Bot's, and
  the other devices' get that Bot until it's turned off or deleted. Muting it in Usual Bot would silence
  it here too.
- **The trial has a push relay of its own** (`push/wrangler.toml`), the real one's code with the trial's
  bundle ID. The real one can't serve it: Apple refuses its pushes for another bundle ID, and it then
  forgets the device. A build signed without push says so on the screen.
- **The Bot's picture reaches the notification through the Keychain** (`native/push/PictureFolder.swift`).
  The real app uses an App Group, which `xcodebuild` can't assign: it registers the App ID and push, then
  fails on the empty group.

## Traps

- **Expo starts the code as a window opens**, and iOS can start the app with none, for an answer. Started
  the usual way then, `expo-updates` stops the app ("Cannot find the current window"). `CodeWithoutWindow.swift` starts
  the updates and the code itself, and passes the updates' callback on if a window opened meanwhile.
- **iOS sends an `Origin` with a socket**, the gateway's own address, which the gateway may not accept.
  `GatewaySocket` sends an app's instead. With any `Origin` Hermes takes a plugin's socket (a Bot's
  browser) only with a ticket of that plugin's own, handed over as a sub-protocol; the plain
  `?ticket=` the Mac uses is refused (4401).
- **iOS gives several cookies as one header**, and React Native can't part them (`globals.ts`).
- **Hermes, its engine, lacks parts of the language Node has** (`Intl.ListFormat`, `toSorted`), and one
  used as a file loads stops the app at a black screen, with nothing in the tests to say so. `test/setup.js`
  takes them away from the tests; `src/phone/intl.ts` gives the app the ones the shared files use.
  A match has no named `groups` either: number them.
- **An error while drawing ends the app**, where a web page would go blank. `kit/Boundary.tsx` is around
  each message, page and call; a new list of messages needs it around its rows too.
- **React Native has `window` but not `document`, `navigator.onLine` or `crypto`.** A check for
  `window` passes and the next line fails: shared code asks `@/lib/page` instead.
- **Three files say where `@/` and the rest point**: `metro.config.js`, `jest.config.js` and
  `tsconfig.json`; the files the phone replaces are in `standIns.js` and, again, `tsconfig.json`. Expo's own reading of `tsconfig.json` paths is off (`experiments.tsconfigPaths`),
  because it sent `react` to its types.
- **A package asked for from `Web/` comes from `Mobile/node_modules`**, or the app would hold two
  Reacts. A new package in the shared files has to be added here too, or stubbed (`src/stubs`).
- **A second file of the same name breaks the Xcode project** the plugin writes ("a member of more than
  one group"), and the error is only that the scheme is missing: the extensions' `Info.plist`s aren't in a group.
- **Swift in the app's target imports modules as `internal import`**, or it won't compile beside Expo's.
- **Built-in Tailscale only carries what asks it to**: `fetch` (`network.ts`), the gateway's socket and downloads.
  A picture view or a web view has the phone's own network, so pictures arrive as files and the computer's page through a proxy.
- **With the app off screen, Built-in Tailscale runs only for what holds it** (`tailscale.hold`, a call):
  the link tries again by itself, which would start a node for iOS to freeze. New work in the background
  goes through `staying` or `work.ts`, which hold it.
- **Metro needs a plain name in `import()`.** Vite takes a computed one; the phone's bundle fails.
- **Tailscale answers a request before it knows the other machines**, and that first one then waits about
  5 s to be tried again. `TailnetModule.swift` waits for a neighbour, once each start.
- **React Native loses a page's place when iOS takes the app's picture for the switcher**, and only on pages whose insets
  iOS sets. `PagePlaces.swift` puts it back on return.
- **`expo prebuild` leaves an `ios/` that already has the share sheet as it is.** After changing
  `plugins/native.js`, `native/` or the rights in `app.json`, run it with `--clean`.
- **A wide table keeps every sideways swipe**, also at its start, where the SwiftUI app replies: the
  gesture library can't ask a native scroll view where it is. The words around it swipe.
- **Tests end with `--forceExit`**: the models keep timers and sockets, as an open app does.
- **A list row redraws only when `sameRow` says so** (`chat/Row.tsx`): a new field on a row that
  changes what's drawn has to be compared there.

## Not verified

On an iPhone 16 Pro (iOS 27.3, December 2026) and a real gateway: signing in, messages, an approval,
pictures, a published update, replying with a swipe, answering two real notifications with the app
closed (7.8 s, then 1.6 s once an answer went first; not after a restart or a long sleep), opening
in half a second with ten Bots listed in one, a Bot reading the calendar and Health, a timer, the computer by
touch, the network gone in the middle of a reply, and a page put back after switching apps. The demo's main screens have been looked at in dark mode.

Built and tested without a phone, and not yet used on one: calls with the phone locked, Siri after a
restart, the share sheet with a large video (it has 120 MB), the camera and code scanner, making a video smaller, a hardware keyboard, light
mode, VoiceOver, large text, logging to Health, and real push: Apple answers `TopicDisallowed` for the
trial's bundle ID. The team's key covers every topic by Apple's own page, yet only today's app gets past it: the
team's other apps are refused like made-up names. The trial needs a key made for it: a topic-specific
one, which Apple offers only for a single environment (Sandbox, for a build signed here).
