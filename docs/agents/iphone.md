# The iPhone app

React Native and Expo, in `Mobile/`, over the brain in `Web/src/model`. How to work in the folder:
[Mobile/AGENTS.md](../../Mobile/AGENTS.md). This page holds the decisions, the traps and what nobody has checked.

## Decisions

### What it's made of

- **The logic is `Web/`'s own files**, not copies: models, demo, dates, which rows a chat shows. Only
  what's drawn is written here. Something both apps need goes in a file in `Web/` without React DOM or
  Radix in it (`outboxWords.ts`).
- **The phone talks to the gateway itself.** A page can't reach a gateway, so the Mac has a small server
  in between; an app can. The server's sign-in code (`Web/server/gateway.ts`, `gateways.ts`,
  `cloud.ts`, `pkce.ts`) runs here as it is.
- **What a page has and a phone doesn't is in `src/phone/`**, one file for each of `Web/`'s that it
  replaces. `standIns.js` lists them.
- **A file in `Web/` that draws and also holds words, menus or hooks is used for those**: `standIns.js` says
  which (`webParts`), and gives its drawing libraries as empty stand-ins. One that is only drawing (`webOnly`)
  fails here on purpose; what's worth sharing in it moves to a file of its own.
- **Swift only where React Native has nothing**, or fell short when tried, and as thin as it goes. Each folder
  in `modules/` is one such thing: a call's sound, dictation on the phone (Apple's, and TinyASR in `tiny-ears`), the lock, pasting a picture, the
  photo grid, menus, the log, Tailscale, the calendar and the rest, answers with no window open.
- **Siri's actions and the three extensions belong to the app's own Xcode project** (`plugins/native.js`),
  not to a module: iOS looks for actions in the app's target.
- **`ios/` isn't committed.** `expo prebuild` makes it from `app.json` and `plugins/`.
- **It only works upright**, and only on the iPhone. An iPad version comes later, on its own terms.

### Kept on the phone

- **Nothing of yours goes into the phone's backups.** Sign-ins are in the Keychain for this device only, the
  offline copy is in Caches, and drafts, unsent messages, the log and crash reports are in folders Swift marks
  (`Backups.swift`). Something new in `Documents` belongs in one of those. Storage in Settings shows what's kept and
  clears it when asked. Nothing clears it by itself.
- **A new version of the kept settings and drafts is written beside the old one** (`keptText.ts`).
  `File.write` empties the file first, and it holds the only copy of a message waiting to send.
- **It takes over from the Swift app that had its bundle ID** (`src/moving`, `Web/src/model/moveOver.ts`): the first start
  brings sign-ins, drafts, unsent messages, pins, snoozes and settings over. Nothing is written unless
  everything could be read, and the old things go only after a later start has read the new ones. A gateway
  gives a new refresh token at each renewal, so going back to a build from before 0.24.0 means signing in again there.

### Sending and showing

- **A reply shows once it's written.** The model keeps the draft, for a call's voice, and no chat draws it.
- **A photo or file on its way has a row of its own in the chat** (`chat/going.ts`), from the share sheet
  or the message box, until the gateway has it. One that can't go lands in the message box, never nowhere.
- **A swipe to the right replies to a message, so going back is a swipe from the edge** in a chat
  (`fullScreenGestureEnabled`): iOS 26's swipe back from anywhere would take the same movement.
- **A video is made smaller by Swift, and which size is decided here** (`videoPlan.ts`, `VideoExport.swift`):
  one as shot is over every upload limit, and Expo's picker can only choose a quality, not a size to fit.
  The photo library is opened by our own few lines too, because Expo's says nothing until the last
  video has come from iCloud.
- **Sharing opens the app to send.** The share sheet has no brain, and a second sender in Swift would be a
  second set of rules. The two meet in the App Group's folder (`modules/share-box`).

### Notifications

- **An answer typed on a notification is kept on the phone before anything is sent** (`answers.ts`), in
  the chat's outbox, because iOS may stop the app at any moment. One that doesn't go then goes the next
  time the app is open, under the same ID, so never twice.
- **An answer goes to the gateway before the roster and the other Bots' chats** (`GatewayModel.answerFirst`):
  the gateway takes one request at a time. With many Bots the first real answer took 7.8 s, 7.3 of them after
  it had connected. The first one sent this way took 1.6 s.
- **Screens and answers share one running app** (`runningApp` in `brain.ts`). A second one would be a second
  connection, writing the same files.
- **The notification extension is Swift** (`native/push`): iOS starts it without the app, with little memory and
  a few seconds. It reads the seal key and the Bots' pictures under the names the Swift app used,
  so a phone that moved over keeps its place at the relay.

### What Bots may use

- **The calendar, reminders, contacts, location, Health and alarms answer Hermes's own phone tools**
  (`phone/access.ts`, `modules/phone-data`). Its connector has nothing for Home, so that would need a tool of our own.
- **Turning on the first thing a Bot may use tells its chat** (`reload.mcp`): Hermes fixes a
  chat's tools when it starts, so the Bot would go looking on its own computer instead. The next reply
  costs more, because the whole conversation is read again, and the page says so.

### Updates

- **New screens come from our own Worker, signed**, not from Expo's service: no account, no price per
  user, and only somebody with the key can change the app. A release sends them when nothing native changed.
- **Screens go only to the native build they were made for** (`runtimeVersion` is a fingerprint of what's
  native, `fingerprint.config.js`). The release's number doesn't count, or every release would need an install.
  `node scripts/new-install.mjs origin/main` says whether a branch needs one, and CI labels its pull request.
- **A newer build in TestFlight is asked about on the same screen** (`testFlight.ts`), once Apple has approved it for everyone.
  New screens that are also waiting go first. The app's own build number comes from `Constants.platform.ios`:
  `expoConfig` has the number of the screens instead. One built on a Mac between releases says `1`, and never asks.
- **A stopped version goes away by itself**, without asking, in the first quiet moment on the list of chats:
  someone found it broken. What comes back was signed when the stopped one was published, so the page that
  stops it needs no key ([Services/updates](../../Services/updates/README.md)).

- **The face on the update screen is a web page** (`Her.tsx`), because React Native draws no SVG without a package that
  needs a new install. As the app starts again iOS shows only a still picture, so `changeOver` gives it the pose she has
  by then (`updateTimes.caughtMs`), in the middle of the screen, where the update screen draws her too. The app
  that starts again keeps that pose over its list (`HerMeanwhile`) until the screen is up, or the list flashes first. Expo loads
  the still a frame late, so she's gone for 1/30 s; only a native change would fix that. The pictures in
  `Web/artwork/updating` are that drawing at 0 s of `waiting` and 2.9 s of `parcel`: change the drawing, and make them again.

### The log

- **Everything that could explain a problem is noted** (`Web/src/model/watch`, `modules/phone-log`): names of events, times,
  counts and codes, never what was said, a name or an address. It's written to a file only while the person records
  diagnostics. Swift notes by posting `UsualWatch`.

## Traps

### Starting

- **Expo starts the code as a window opens**, and iOS can start the app with none, for an answer. Started
  the usual way then, `expo-updates` stops the app ("Cannot find the current window"). `CodeWithoutWindow.swift` starts
  the updates and the code itself, and passes the updates' callback on if a window opened meanwhile.
- **Nothing that reads what's kept may load before the move** (`moving/begin.ts`): it would find nothing and
  write that down.

### The language and the packages

- **Hermes, React Native's engine, lacks parts of the language Node has** (`Intl.ListFormat`, `toSorted`), and one
  used as a file loads stops the app at a black screen, with nothing in the tests to say so. `test/setup.js`
  takes them away from the tests; `src/phone/intl.ts` gives the app the ones the shared files use.
  A match has no named `groups` either: number them.
- **React Native has `window` but not `document`, `navigator.onLine` or `crypto`.** A check for
  `window` passes and the next line fails: shared code asks `@/lib/page` instead.
- **Three files say where `@/` and the rest point**: `metro.config.js`, `jest.config.js` and
  `tsconfig.json`; the files the phone replaces are in `standIns.js` and, again, `tsconfig.json`. Expo's own
  reading of `tsconfig.json` paths is off (`experiments.tsconfigPaths`), because it sent `react` to its types.
- **A package asked for from `Web/` comes from `Mobile/node_modules`**, or the app would hold two
  Reacts. A new package in the shared files has to be added here too, or stubbed (`src/stubs`).
- **Metro needs a plain name in `import()`.** Vite takes a computed one; the phone's bundle fails.
- **No `expo-dev-client`, though Expo's guides suggest it.** It puts a second link name (`exp+usual-bot`) and a local
  network entry (`_expo._tcp`) in every build, released ones too. A developer's build finds Metro without it.
- **Tests end with `--forceExit`**: the models keep timers and sockets, as an open app does.

### The network

- **iOS sends an `Origin` with a socket**, the gateway's own address, which the gateway may not accept.
  `GatewaySocket` sends an app's instead. With any `Origin` Hermes takes a plugin's socket (a Bot's
  browser) only with a ticket of that plugin's own, handed over as a sub-protocol; the plain
  `?ticket=` the Mac uses is refused (4401).
- **iOS gives several cookies as one header**, and React Native can't part them (`globals.ts`).
- **Built-in Tailscale only carries what asks it to**: `fetch` (`network.ts`), the gateway's socket and downloads.
  A picture view or a web view has the phone's own network, so pictures arrive as files and the computer's page through a proxy.
- **With the app off screen, Built-in Tailscale runs only for what holds it** (`tailscale.hold`, a call):
  the link tries again by itself, which would start a node for iOS to freeze. New work in the background
  goes through `staying` or `work.ts`, which hold it.
- **Tailscale answers a request before it knows the other machines**, and that first one then waits about
  5 s to be tried again. `TailnetModule.swift` waits for a neighbour, once each start.

### Drawing

- **An error while drawing ends the app**, where a page would go blank. `kit/Boundary.tsx` is around
  each message, page and call; a new list of messages needs it around its rows too.
- **A list row redraws only when `sameRow` says so** (`chat/Row.tsx`): a new field on a row that
  changes what's drawn has to be compared there.
- **A sheet is in another navigator**, so what a chat provides (`Files`, `usePlace`) has to be provided again inside it.
- **React Native loses a page's place when iOS takes the app's picture for the switcher**, and only on pages whose insets
  iOS sets. `PagePlaces.swift` puts it back on return.
- **A wide table keeps every sideways swipe**, also at its start: the gesture library can't ask a native
  scroll view where it is. The words around it swipe. What scrolls sideways in a message has to be a `Sideways`, which
  the message's swipe waits for: with a plain `ScrollView`, a quick swipe goes to the message.
  Code that isn't JSON or a diagram is the Markdown package's own view, which can't be one, so there a quick swipe may
  still go to the message.
- **iOS stops a web view's page when it needs the memory**, and leaves it blank. `FrameView` then starts it again, so a page
  mustn't count on what it only kept in itself.
- **A page in a frame can go to another address**, which carries out what's in it: the frame's own rules don't cover that. An
  artifact's `FrameView` has `sites` for it; a widget's hasn't, as those may use the web.

### The Xcode project

- **`expo prebuild` leaves an `ios/` that already has the share sheet as it is.** After changing
  `plugins/native.js`, `native/` or the rights in `app.json`, run it with `--clean`.
- **A second file of the same name breaks the project** the plugin writes ("a member of more than
  one group"), and the error is only that the scheme is missing: a source is copied under its target's
  name, and the extensions' `Info.plist`s aren't in a group.
- **Swift in the app's target imports modules as `internal import`**, or it won't compile beside Expo's.
- **An extension's version and build number must be the app's**, or App Store Connect refuses the upload:
  `plugins/native.js` gives them what `app.config.js` works out.

## Not verified

Used on an iPhone 16 Pro (iOS 27.3, December 2026) with a real gateway: signing in, messages, rooms, an approval,
pictures, a published update, replying with a swipe, answering a notification with the app closed (not
after a restart or a long sleep), the calendar, Health, alarms, a call, a Bot's computer by touch, switching gateways,
the network gone in the middle of a reply, and a page put back after switching apps.

Built and tested without a phone, and not yet used on one:

- moving over from the Swift app with its own data, and real push through `push.usual.dev` under the app's own bundle ID;
- the share sheet with a large video (it has 120 MB) and the widgets, which the maintainer chose not to test;
- a call with the phone locked or with AirPods, Siri after a restart, the camera and code scanner, making a video smaller;
- a hardware keyboard, light mode, VoiceOver, large text, logging to Health;
- artifacts: the keyboard over a field in one, its page's own scrolling beside the swipe back, and iOS stopping it.
