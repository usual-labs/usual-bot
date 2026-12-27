# Usual Bot Desktop (an experiment)

`Desktop/` is the web client ([web.md](web.md)) in an Electron window on the Mac: the same page
and the same server, both from `Web/` as built, with the Mac's menus, keys, Dock and notifications
around them. It's an experiment for using the web client as a Mac app, because Chromium brings a
lot the SwiftUI Mac app does by hand. The SwiftUI apps stay the product; nothing here ships to
users, and nothing in `App/` or `Packages/` depends on it.

## Shape

- **The server runs inside the app**, unchanged, in an Electron utility process (`src/server.ts`),
  on `127.0.0.1` with `PORT=0`. It tells the app its port over `parentPort`.
- **The page is the web's**, loaded from that server. What differs is behind `isDesktop`
  (`Web/src/lib/desktop.ts`), true only when the preload script's bridge is there.
- **A front door before the server** (`src/frontDoor.ts`), the only address the window knows. It sends
  `/api` to the app's own server and the page's files either there or to a server the developer
  picks (`pnpm live`, View › Load Screens From), so the screens can change without a build.
- **One bridge** (`src/preload.cts` ↔ `Web/shared/desktop.ts`): menu commands in; the Dock count,
  appearance and notifications out. Context isolation and the sandbox are on, Node is off.

## Decisions

- **Only the app's own window reaches the server.** Each launch makes a 32-byte secret, sends it to
  the server over `parentPort` (not the environment: `ps -E` shows another process's environment to
  the same user) and sets it as an `httpOnly` session cookie for the server's origin. The server
  (`Web/server/desktop.ts`) refuses every request and socket upgrade without it, the page's own
  files included, and reports its port only once it holds the secret, so the first load can't race
  it. All of it is off unless `USUALBOT_DESKTOP=1` and an Electron parent exist: the Docker image is
  unchanged.
- **A chosen screens server gets the page's requests, never the secret.** The front door drops the
  cookie, `Origin` and `Referer` on the way to it, and takes only an address on this Mac, the local
  network or Tailscale (`src/pageAddress.ts`). Its page still runs in the app's window, so it can do
  what the person can do on their gateways. Before this ships to anyone, the choice has to be
  limited to developer builds.
- **The front door keeps its port between launches**, because the page's storage belongs to its
  address, port included. When another app holds the port, a new one is taken and the page starts
  with empty storage.
- **Sign-ins are sealed with the Keychain.** `safeStorage` exists only in Electron's main process,
  so `StateStore` takes an async codec and the server asks the app over `parentPort`. The file holds
  `{"sealed": …}`; a plain file is read and sealed on the next save. A sealed file read without the
  codec throws instead of starting empty, which would save over the sign-ins. Demo runs and the
  smoke test don't seal, so they never meet a Keychain prompt.
- **Only `safeStorage`'s async calls.** The blocking ones hold the main process while macOS shows
  its "wants to use your confidential information" prompt: a blank window, no resizing, no Quit.
  The async ones read the Keychain on a Chromium worker thread and never fall back to the blocking
  path (`KeychainKeyProvider`, `os_crypt_async`). They use the same item and key, so sign-ins sealed
  by either open with the other (checked with a throwaway app name). Chromium asks once per launch
  and keeps a Deny, so asking again is relaunching (Ask Again). Chromium's shutdown waits for a
  Keychain read still out, so Quit while the prompt is up kills the app after the server.
- **A sign-in that won't open is never overwritten.** `StateStore` locks: no more opens or writes
  until the person chooses. Without a key (Deny), signing in again lasts until Quit and writes
  nothing, so a later Allow still opens the old file. A damaged value is renamed
  `state.unreadable-….json` before the fresh one is saved. "No key" is told from "damaged" by
  whether encrypting anything works.
- **Where things are kept:** `~/Library/Application Support/Usual Bot Desktop/` holds the page's
  storage (Chromium's), `Server/state.json` and `desktop.json` (the window's place and the zoom).
  `USUALBOT_DEMO=1` uses `Usual Bot Desktop Demo/` instead, and `USUALBOT_DESKTOP_DATA` any folder:
  each also has its own single-instance lock, so a demo can run beside the real one. The bundle ID
  is `labs.usual.UsualBot.desktop`, apart from the Mac app's and its Debug build's.
- **Keys:** the page hears every key; the menu bar shows the same keys with
  `registerAccelerator: false` and sends the shortcut's ID when an item is clicked, so one press is
  one action. The keys are the Mac app's (`desktopShortcuts` in `keyboard.ts`), including ⇧⌘R,
  ⌥⌘O and ⌘1–9 (hold ⌘ for the numbers). `Web/tests/shell/desktopMenu.test.ts` fails when the
  menu (`src/commands.ts`) and the page disagree. Zoom, Back and Forward, and the Edit menu's roles
  are the app's own, registered with the menu.
- **No Web Push.** Electron has no push service, so the page alerts by itself, as a browser without
  push does, and the app shows its alerts as Mac notifications (`model/notifications/desktop.ts`).
  The page counts as "in front" only while its window has focus, as the Mac app does. No service
  worker. Settings › Notifications says what the app does instead of offering Web Push.
- **The window:** hidden inset title bar. The traffic lights sit in the sidebar's empty top left;
  `.desktop-app` in `Web/src/styles.css` makes the top rows drag the window. Closing the main window
  hides it, and the Dock icon brings it back; a chat opened in its own window closes for good.
- **The lights follow the zoom.** The page zooms and the lights don't, so the app moves them onto
  the top row's centre at each step and tells the page how much of its top left they cover
  (`src/titleBar.ts`, `onTitleBar`). The sidebar's list then stays wide enough for its buttons to
  clear them, and the phone's layout starts below them. Their width is measured from screenshots,
  not read from macOS.
- **Every view that reaches the top left clears the lights**, not only the main window. Wide, a bar
  along the window's top starts right of them (`.desktop-lights-row`: a Bot's Computer and
  Browser, a picture full size). On the phone's layout the page starts below them, and so must every full-window view
  over it (`.desktop-lights-below`): a `fixed` or portaled view doesn't get `#root`'s padding. The
  smoke test opens each such view, wide and at the phone's width, and fails on any control under
  the lights (`scripts/corner.mjs`); a new full-window view belongs in its list.
- **Nothing moves while nobody uses it.** Any running animation costs what Chromium's 60 frames a
  second cost on a Mac, however small: one working ring is about 7% of a core, and Ops's open chat
  about 10%. Stepping it (`steps(10)`) or moving it from script a few times a second still costs 3–5%,
  so held still is the only cheap state. A window you aren't using (`html.window-inactive`, in a
  browser too) holds its loops still, the working ring as a steady halo; a hidden one
  (`html.page-hidden`) pauses every animation, since Chromium runs them in a hidden Electron window,
  which a browser tab doesn't. `backgroundThrottling` is on, and a never-shown window doesn't paint.
  `pnpm smoke` measures hidden (under 1%) and, in a second launch that draws without being shown
  (`USUALBOT_DESKTOP_HIDDEN=painting`), behind other windows with Ops working (under 3%) and in
  front (reported only).
- **Words.** The app has no browser or server the person knows of, so where the web says "this
  browser" or "this server" the page says "this Mac" behind `isDesktop`, and the web keeps its own
  words (`Web/tests/shell/desktopWords.test.ts`). Links out say they open in your browser, as they
  do. The update notices (a new Docker image, a tab older than its server) and Install Usual Bot
  don't show: the page and server come from one build. Sign-in steps that happen in the default
  browser, the gateway's single sign-on included, keep their words.
- **Navigation:** windows show only the server's origin (`src/policy.ts`). Other `http`, `https`
  and `mailto` links go to the default browser; anything else is refused, `about:blank` included
  (the page opens a blank tab only to be allowed one, and copes without it).
- **The log and the trials** measure whether this can take the Mac app's place: [Trials](#trials).
- **Packages:** Electron and `@electron/packager`, plus the web server's `hono`,
  `@hono/node-server` and `ws` at `Web/`'s exact versions, and the same lint and type tools as
  `Web/`. The packaged app has no asar: the server runs from real files and finds those packages in
  the app's `node_modules`.

## Traps

- **Keep `Desktop/`'s `hono`, `@hono/node-server` and `ws` at `Web/`'s versions.** The packaged
  server resolves them from `Desktop/`'s dependencies, not `Web/`'s.
- **Modules the unit tests load never import `electron`** (`policy`, `zoom`, `bounds`, `env`,
  `commands`, `notificationData`, `titleBar`, `frontDoor`, `pageAddress`): `node --test` can't load Electron's API.
- **An ad hoc signature changes with every build**, so the Keychain asks again for the sealed
  sign-ins, and macOS asks again for the microphone, Accessibility, Input Monitoring and Screen
  Recording. The Keychain trusts an app by its designated requirement: an ad hoc one is the build's
  `cdhash`, a certificate's is the bundle ID plus the certificate. Package with
  `USUALBOT_DESKTOP_SIGN`: the first signed build asks once more for what an ad hoc one had.
- **In the hidden smoke test, `readyState` can be `complete` before the page's module has run**: wait
  for something React drew.
- **`@electron/packager` returns the folder it made, not the `.app`** inside it: sign and verify the
  `.app`.

## Trials

Help › Trials lists what to try (`Web/src/model/watch/macTrials.ts`), measures while you do, and keeps
how it felt. What stands behind it, and why:

- **Every launch has a log**, `~/Library/Logs/Usual Bot Desktop/` (`Demo/` for the demo), the last 30
  kept. It takes event names, times, counts and codes, never what was said, a Bot's name, an address
  or a window's title; a failure's words go through `safeWords`. The page watches itself from outside
  (`Web/src/model/watch/`: it wraps `WebSocket`, `getUserMedia` and the calls' `start`), so the chats'
  own code has no logging in it and a browser runs none of it.
- **The main window's page is the one that knows things.** The Trials window, the ⌥Space panel and the
  pill have no gateway: they ask it over a `BroadcastChannel` (`features/trials/desk.ts`). It's
  hidden, never closed, so this works with no window open. A hidden page's timers come once a second:
  wait there for the model to change, not for a clock (`quickSend.ts`), and count a held key in the
  main process (`holdTimer.ts`).
- **One Swift helper, only for what Electron can't do** (`helper/`): a modifier key held on its own,
  the front app's window number and selected text, and telling WidgetKit to draw again. Pictures of
  windows are Electron's `desktopCapturer`, which pictures all of them to give one. The helper stops
  when its standard input closes, so it can't outlive the app. It sits in `Contents/MacOS`, so macOS
  asks in the app's name.
- **Permissions are asked for when you first use the part**, after words that say why. macOS doesn't
  say whether it asked before, so `desktop.json` remembers; the second time System Settings opens.
- **⌥Space may be the Mac app's, and Electron can't tell.** The Mac app takes the key for itself
  alone; Electron's `globalShortcut.register` then still answers yes and never hears a press. The
  helper asks macOS for the key alone, which is refused while anyone has it, and the panel takes
  ⌃⌥Space instead. The app gives up its own first, or that would count as someone.
- **Extensions meet the app in one folder**, an app group named after the signing team
  (`<team>.usualbotdesktop`). On the Mac such a group needs no provisioning profile, but it needs a
  certificate: an ad hoc build has the extensions and no folder. The team is read from the signature
  while packaging (`scripts/sign.mjs`), never written here. The link type `usualbotdesktop:` says only
  "look" or names a chat, so a web page can't send anything with it.
- **Shared things land in the message box; only a Shortcut that names a Bot sends.**
- **Updates are Electron's own** (Squirrel.Mac) from a static `feed.json` and a zip
  (`scripts/make-update.mjs`), so any web server can host them. It takes only an app signed by the
  same certificate. `USUALBOT_DESKTOP_FEED` puts the address in a build; without it nothing looks.
- **Moving over from the Mac app is rehearsed on made-up files only** (`moveOver.ts`). Gateways come
  over signed out, as another app can't read the Mac app's Keychain items. A gateway with a path in
  its address can't come: the web client refuses one (`server/address.ts`).

Waits for an Apple Developer account's **Developer ID**: notarizing, so another Mac can open it.
`scripts/sign.mjs` then needs `--timestamp` in place of `--timestamp=none`.

## Not verified

**The trials' parts were built without opening the app**: types, lint, unit tests, the helper's own
tests, `codesign --verify`, and that the rehearsal's update satisfies the older build's requirement.
Nobody has seen the Trials window, the panel, the pill or the menu bar item drawn. Unknown until the
trials run: whether the panel keeps the other app in front over full-screen Spaces; whether the
hidden page goes quiet again after `setBackgroundThrottling` was off for push to talk (the log's
`page.hidden` tells); whether WidgetKit takes a reload from the helper (the widget also looks every
15 minutes); whether Shortcuts lists an action from an extension of an app without App Intents of its
own; whether the hardened runtime breaks anything in Chromium; and Squirrel's restart. The panel's
page loads the whole client's code though it shows little of it: its cost is in the log's
`memory_mb`, and splitting `main.tsx` is the fix if it matters.

`pnpm smoke` runs the app in demo mode with its window hidden: it lists the demo's Bots, opens a
chat, reaches its server and sockets with the secret, its server refuses requests, sockets and the
page without it, and the hidden app stays under 1% of a core, and under 3% behind other windows with a Bot working. One packaged demo run by hand showed
the window, lights, menus, ⌘K, ⇧⌘R, ⌘1, ⌘W, zoom and quit working. `pnpm live` was checked without a window: the front door, Vite and the demo's server together, a saved
file reaching the window's address in under a quarter of a second. Not seen yet: the app since the
front door went in, View › Load Screens From, the lights moved
for each zoom step, a covered or minimised window going quiet (Chromium's occlusion), notifications
and their clicks, the Dock badge, the microphone and screen pictures with macOS's permissions, light
mode, dragging, a second window, VoiceOver, macOS's Keychain prompt with the app waiting on it
(Always Allow, Deny, Quit while it's up), a real gateway
at all, or holding ⌘D to dictate (macOS may send no key-up while ⌘ is held).
