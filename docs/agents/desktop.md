# Usual Bot Desktop (an experiment)

`Desktop/` is the web client ([web.md](web.md)) in an Electron window on the Mac: the same page
and the same server, both from `Web/` as built, with the Mac's menus, keys, Dock and notifications
around them. Chromium brings a lot the SwiftUI Mac app does by hand. It's built to do everything
that app does and take its place, once it has been tried for long enough. Until then it's an app of
its own beside it, with its own bundle ID, data and sign-ins: nothing here ships to users, and
nothing in `App/` or `Packages/` depends on it.

## Shape

- **The server runs inside the app**, unchanged, in an Electron utility process (`src/server.ts`),
  on `127.0.0.1` with `PORT=0`. It tells the app its port over `parentPort`.
- **The page is the web's**, loaded from that server. What differs is behind `isDesktop`
  (`Web/src/lib/desktop.ts`), true only when the preload script's bridge is there.
- **A front door before the server** (`src/frontDoor.ts`), the only address the window knows. It sends
  `/api` to the app's own server and the page's files either there or to a server the developer
  picks (`pnpm live`, View › Load Screens From), so the screens can change without a build.
- **One bridge** (`src/preload.cts` ↔ `Web/shared/desktop.ts` and `desktopTrials.ts`). Context
  isolation and the sandbox are on, Node is off. The app checks every value the page sends
  (`src/fromPage.ts`), and takes them only from its own pages.
- **The page knows, the app shows.** Which menu items apply, what the menu bar item lists, the
  widget's rows and the Share menu's Bots all come from the main window's page, which is hidden,
  never closed. The app keeps no copy of a chat.

## Decisions

- **Only the app's own window reaches the server.** Each launch makes a 32-byte secret, sends it to
  the server over `parentPort` (not the environment: `ps -E` shows another process's environment to
  the same user) and sets it as an `httpOnly` session cookie for the server's origin. The server
  (`Web/server/desktop.ts`) refuses every request and socket upgrade without it, the page's own
  files included, and reports its port only once it holds the secret, so the first load can't race
  it. All of it is off unless `USUALBOT_DESKTOP=1` and an Electron parent exist: the Docker image is
  unchanged.
- **The packaged app can't be started as someone else's tool.** Electron ships able to run as plain Node,
  load another program's code or open a debugger, all with the app's Keychain items and its microphone
  and screen permissions. `scripts/fuses.mjs` closes those in the program before it's signed, and
  `main.ts` ends a launch that brings Chromium options (`--remote-debugging-port`, `--gpu-launcher`). A
  checkout keeps both, as `pnpm smoke` needs a debugger. Cookie encryption stays off: it would ask the
  Keychain at every start to protect one launch's secret. Still open: the code in the app is checked
  only by macOS (its signature, and App Management), since Electron's own check needs an asar.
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
- **Quit holds the app until the server has ended.** Electron's `UtilityProcess.kill()` blocks the
  main process for up to two seconds, windows still on screen. The page's sockets run through that
  process (`frontDoor.ts`), so a server that says goodbye to them waits for an answer that can't
  come. In the app it ends at once, after any save under way (`Web/server/stopping.ts`). The log's
  `app.gone` says how long Quit took.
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
  ⌥⌘O and ⌘1–9 (hold ⌘ for the numbers); where the web had others, such as ⌥↑ for the chat before,
  the Mac app's win. `Web/tests/shell/desktopMenu.test.ts` fails when the
  menu (`src/commands.ts`) and the page disagree. Zoom, Back and Forward, and the Edit menu's roles
  are the app's own, registered with the menu.
- **No Web Push.** Electron has no push service, so the page alerts by itself, as a browser without
  push does, and the app shows its alerts as Mac notifications (`model/notifications/desktop.ts`).
  The page counts as "in front" only while its window has focus, as the Mac app does. No service
  worker. Settings › Notifications says what the app does instead of offering Web Push.
- **The window:** hidden inset title bar. The traffic lights sit in the sidebar's empty top left;
  `.desktop-app` in `Web/src/styles.css` makes the top rows drag the window. Closing the main window
  hides it, and the Dock icon brings it back; a window of its own closes for good.
- **A window of its own**, for a chat, a Bot's computer or a Bot's browser, is another page with its
  own connection ([web.md](web.md) › Several pages at once). Each has at most one: opening it again
  brings it forward. A browser tab shows the computer and the browser over the page instead, and so
  does this app's main window at their address. ⌘Q and ⌘W stay with the app while you control a
  computer: noVNC takes every other key. The windows come back after Quit only when macOS's "Close
  windows when quitting an application" is off, which Electron doesn't do by itself.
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
- **App lock** covers every window until Touch ID or the Mac's password, asked by the Swift helper.
  Its setting is a file sealed with the app's Keychain key, not a Keychain item: a file that doesn't
  open reads as locked. Off, only the delay is kept, unsealed, so a launch without a lock asks the
  Keychain for nothing. Deleting the file turns the lock off, as it hides the app from people at your
  Mac, not from programs running as you. While it's locked, links wait and
  Ask a Bot refuses, as Shortcuts would show the answer.
- **Files are handed to the Mac as copies** in a temporary folder gone at Quit (`handOff.ts`): the
  Share menu, Quick Look, Preview and the app that opens a file all need one on disk. A file opened
  in its app is marked as downloaded (`com.apple.quarantine`), so macOS checks a program a Bot sent.
- **Speech on this Mac: the page has the sound, the helper has Apple's part.** The microphone and the
  speakers stay the page's, as in a Gateway call, and only 16 kHz sound and words cross the bridge
  (`src/mac/speech.ts`, `Web/shared/desktopSpeech.ts`). So Chromium's echo cancelling hears both
  sides of a call and you can talk over the Bot, one microphone permission serves everything, and the
  calls' code is the web's. The helper turns sound into words (`SFSpeechRecognizer`) and sentences
  into sound (`AVSpeechSynthesizer`), and never opens either device. Read Aloud uses the same voice.
- **On this Mac is offered only in a packaged app.** macOS asks for Speech Recognition in the name of
  the app that started the helper and ends a program whose app doesn't say why it wants it. In a
  checkout that app is Electron's own, which doesn't, so there the page behaves as in a browser.
- **What On this Mac does is the Mac app's:** the default for dictation, in the Mac's own language;
  calls in the language set in Settings › Voice. A call whose language has no model on the Mac goes
  on with Apple's servers until it ends or its language changes, as there.
- **This Mac on the connect screen** is asked for by the main process (`src/thisMac.ts`), not the page
  or our server: it reads the public `GET /api/status` on `127.0.0.1` at the Webapp's default port and
  then the older dashboard's, follows no redirect and sends no sign-in.
- **`plugins: true`** is on for Chromium's PDF viewer only. Nothing else uses plugins there.
- **Diagnostics and crashes stay on the Mac.** A crash report has the log's newest lines, never
  Chromium's dump, which holds the memory and so the messages. A page that crashed opens again, up to
  three times a minute. An app crash is known at the next launch: the last run never said it quit,
  and left a dump.
- **What a slow moment was doing** is in the log, never what was on screen. A window that answers
  nothing says where its code was (`window.frozen_in`; none means it was drawing or waiting), and a
  slow frame names its code (`hang.in`). Both name spots in the built files: build that commit's
  `Web/` and look them up in its `.map`. Chromium gives a frozen page's code only with a switch and a
  header, which the front door adds.
- **Graphics that crash:** Chromium starts them again by itself, draws without the graphics chip
  after three crashes in a row, and after three more ends the app, having remembered nothing. So the
  app remembers: its next launch starts without the chip, until Help › Restart with Graphics
  Acceleration or a newer Electron. It never restarts by itself, which would cut a call. Not tried on
  a Mac whose graphics really crash.
- **The log and the trials** measure whether this can take the Mac app's place: [Trials](#trials).
- **Packages:** Electron, `@electron/packager` and `@electron/fuses`, plus the web server's `hono`,
  `@hono/node-server` and `ws` at `Web/`'s exact versions, and the same lint and type tools as
  `Web/`. The packaged app has no asar: the server runs from real files and finds those packages in
  the app's `node_modules`.

## Traps

- **Keep `Desktop/`'s `hono`, `@hono/node-server` and `ws` at `Web/`'s versions.** The packaged
  server resolves them from `Desktop/`'s dependencies, not `Web/`'s.
- **Modules the unit tests load never import `electron`**: `node --test` can't load Electron's API. The
  part that needs it is passed in.
- **`Desktop/src` can't import a `Web/src` file that uses `@/`**: Node doesn't know the alias. What both
  need goes in `Web/shared/` or a file without such imports (`model/watch/watch.ts`).
- **An ad hoc signature changes with every build**, so the Keychain asks again for the sealed
  sign-ins, and macOS asks again for the microphone, Accessibility, Input Monitoring and Screen
  Recording. The Keychain trusts an app by its designated requirement: an ad hoc one is the build's
  `cdhash`, a certificate's is the bundle ID plus the certificate. Package with
  `USUALBOT_DESKTOP_SIGN`: the first signed build asks once more for what an ad hoc one had.
- **In the hidden smoke test, `readyState` can be `complete` before the page's module has run**: wait
  for something React drew.
- **`@electron/packager` returns the folder it made, not the `.app`** inside it: sign and verify the
  `.app`.

## Around the window

- **The panel, the pill and the Trials window have no gateway.** They ask the main window's page over
  a `BroadcastChannel` (`features/trials/desk.ts`), so all of it works with no window open. A hidden
  page's timers come once a second: wait there for the model to change, not for a clock
  (`quickSend.ts`), and count a held key in the main process (`holdTimer.ts`).
- **Quick Message answers what it has room for**: approvals and one-line questions. Secrets, sign-ins
  and apps to connect open their chat. **Pick an Area** runs macOS's `screencapture`, which writes a
  file: it's read and deleted at once.
- **The panel and the pill get the main window's zoom**, as Chromium keeps one for each address. The
  page's pixels then outgrow the window's and the card is cut off, so the panel's window is its card
  times the zoom (`panelBounds.ts`). The pill opts out (`setZoomMode('isolated')`), as the Mac app's
  doesn't zoom.
- **⌥Space may be the Mac app's, and Electron can't tell.** The Mac app takes the key for itself
  alone; Electron's `globalShortcut.register` then still answers yes and never hears a press. The
  helper asks macOS for the key alone, which is refused while anyone has it, and the panel takes
  ⌃⌥Space instead. The app gives up its own first, or that would count as someone.
- **Push to talk has two listeners for one key**: the page while a window of the app is in front, the
  helper otherwise, and always for Fn, which a page never sees.
- **One Swift helper, only for what Electron can't do** (`helper/`): a modifier key held on its own,
  the front app's window number and selected text, the app lock's prompt, Apple's speech recognition
  and voices, and telling WidgetKit to draw again. Pictures of windows are Electron's
  `desktopCapturer`, which pictures all of them to give one. The helper stops when its standard input
  closes, so it can't outlive the app. It sits in `Contents/MacOS`, so macOS asks in the app's name.
- **`AVSpeechSynthesizer.write` doesn't say when it's done** with an empty buffer on macOS 27.3, as it
  did, and several `write` calls waiting on one synthesizer cut each other short. The helper makes one
  sentence at a time and goes by `didFinish`, and so does the phone. Nor does a voice's `rate` scale: twice
  the default is four times as fast, so the shared code asks for less (`appleSpeed`).
- **Permissions are asked for when you first use the part**, after words that say why. macOS doesn't
  say whether it asked before, so `desktop.json` remembers; the second time System Settings opens.
- **A notification** can answer an approval, a choice of up to a few buttons, or take a typed reply.
  A room's names its speaker in the title. Electron always titles the typed field "Reply".
- **`usualbotdesktop:` is registered with macOS, `usualbot:` isn't**: today's Mac app has it, and
  macOS would pick one of the two. The page and the app understand both forms, and Copy Link gives
  `usualbot://`, which opens the Mac app for now. When this takes over, add `usualbot` to the
  protocols in `scripts/app.mjs`. A link never sends anything.

### The Share menu, Shortcuts and the widget

They're Swift extensions (`extensions/`): Electron has none of the three. They meet the app in one
folder, an app group named after the signing team (`<team>.usualbotdesktop`). On the Mac such a
group needs no provisioning profile, but it needs a certificate: an ad hoc build has the extensions
and no folder. The team is read from the signature while packaging (`scripts/sign.mjs`), never
written here.

**Only macOS can make that folder.** The app isn't sandboxed, so its own `mkdir` in
`~/Library/Group Containers` is refused (EPERM) and the Share menu, the widget and Shortcuts all
stay empty. The helper, signed for the same group, asks for it with
`containerURL(forSecurityApplicationGroupIdentifier:)`, and then the app may write there.

| In the folder | Written by | What |
|---|---|---|
| `roster.json`, `Pictures/` | the app | The Bots and rooms to pick from, who you message most, and each Bot's picture |
| `glance.json` | the app | The widget's rows |
| `Incoming/<id>/` | Share | Its files, then `item.json`, last |
| `Asks/<id>.json`, `Answers/<id>.json` | Shortcuts, the app | One action, and how it went |

- **The app does the work, not the extension.** An extension has no sign-in, so it leaves a file, opens
  `usualbotdesktop://look` and, for Shortcuts, waits for the answer. The link says only "look", so a
  web page can't ask for anything with it: only programs signed by the same team can write there.
- **The extension confirms, the page sends.** Shortcuts asks "Send “…” to Forge?" before the file is
  written. A share goes to the Bot you picked in the background, and lands in its message box, with the
  window in front, when the chat can't take it within two minutes or waits for an answer.
- **An ask that times out is taken back**: the extension deletes its file, and if it was still there
  the app never saw it, so the action can say nothing was done. An ask names its last moment too, and
  the app drops one that comes later.
- **Ask a Bot waits about 25 s**, where the Mac app has 90: Shortcuts gives an action in an extension
  no longer. A slow answer stays in the chat.
- **Signing out empties the list**, and the pictures of Bots that are gone are deleted.

## Trials

Help › Trials lists what to try (`Web/src/model/watch/macTrials.ts`), measures while you do, and keeps
how it felt. What stands behind it, and why:

- **Every launch has a log** while Settings › General › Record diagnostics is on, which it is from the
  start here, unlike the Mac app: `~/Library/Logs/Usual Bot/` (`Demo/` for the demo), kept 7
  days and up to 200 MB. It takes event names, times, counts and codes, never what was said, a Bot's
  name, an address or a window's title; a failure's words go through `safeWords`. The page watches
  itself from outside (`Web/src/model/watch/`: it wraps `WebSocket`, `getUserMedia` and the calls'
  `start`), so the chats' own code has little logging in it and a browser runs none of it.
- **Updates are Electron's own** (Squirrel.Mac), told by our service which version to get
  ([Services/updates](../../Services/updates/README.md)). It takes only an app signed by the same certificate.
  Squirrel's `serverType: 'json'` refuses to go to an older version, so going back from a stopped one needs
  its other mode. A downloaded update can't be called off: the version that's running is downloaded over it.
- **Moving over from the Mac app is rehearsed on made-up files only** (`moveOver.ts`). Gateways come
  over signed out, as another app can't read the Mac app's Keychain items. A gateway with a path in
  its address can't come: the web client refuses one (`server/address.ts`).

**A download for other Macs waits for a Developer ID certificate**, which only the Apple team's Account
Holder can make; Xcode's signing in the cloud is refused to anyone else. Then package with it in `USUALBOT_DESKTOP_SIGN` and run
`pnpm disk-image` (`scripts/disk-image.mjs`), which has Apple check the app and the disk image. Tried so far only with
`--local`, without Apple. `syspolicy_check notary-submission` has one warning, about Squirrel's `ShipIt`,
which every Electron app has. An app that updates itself has to keep one certificate: the first Developer ID build is a new install.

## Not verified

**Most of what's around the window was built without opening the app**: types, lint, unit tests, the
helper's own tests, the extensions' build, `codesign --verify`, and that an update
satisfies the older build's requirement. Seen working on a real gateway: chats and sending, a GPT-Live
call, dictation on this Mac, Read Aloud, swipe to reply, dropping a file, the PDF viewer, the Quick Message
panel, push to talk and unlocking with Touch ID. Its menu bar item works too. Nobody has seen the Trials
window, the Share sheet or the widget drawn. Unknown until someone uses it:

- **The shared folder:** the app writes to it, by its log. The extensions reading it hasn't been seen.
- **Quick Message and push to talk:** whether the panel keeps the other app in front over full-screen
  Spaces, whether the hidden page goes quiet again after `setBackgroundThrottling` was off for push to
  talk (the log's `page.hidden` tells), and recording a shortcut a menu item also has.
- **The lock:** the prompt and the name macOS shows in it, and asking at launch.
- **Extensions:** whether Shortcuts and Siri list actions and phrases from an extension of an app with
  no App Intents of its own, whether an extension may start the app in the background, how a cold
  launch fits in its 25 s, and whether WidgetKit takes a reload from the helper (the widget also looks
  every 15 minutes).
- **Speech on this Mac:** the helper's lists, voices and sound were checked by running it alone.
  Dictation has been used for real. Unknown: whether macOS keeps the answer to its Speech Recognition
  question for the next launch, how well Chromium's echo cancelling keeps the Bot's voice out of a
  call on this Mac, and what the helper costs while it listens.
- **The This Mac card** with a real Hermes: it has met only made-up servers.
- **Files:** Quick Look, opening one in its app and macOS's question about it, PDFs in the window, and
  where the Share menu opens.
- **Crashes:** a report from a real dump, and the page coming back.
- **Links** handed over at a cold launch, chat windows coming back after Quit, and two windows' drafts
  and alerts.
- **The hardened runtime** in Chromium, and Squirrel's restart.
- **A packaged launch with Chromium options** ending: the rule has a test, and the closed switches are
  read back from each build, but nobody has started the app that way.

**Memory goes over its limit while scrolling far back.** The trial allows 700 MB. Over two days on a
5K screen half the time in front it took under 620 MB, and behind about 510; eight hours open overnight added nothing.
Scrolling back through chats with many pictures took it to 2.0 GB. What it was, by `footprint` and `vmmap` on the running app:

- **Pictures drawn from their whole size.** Chromium unpacks all of one to draw it small. Chats show small copies now
  (`chatPicture.ts`, in `Web/`), and scrolling back through the same two chats stays between 1.0 and 1.4 GB.
- **Making a copy on a canvas.** Chromium keeps what it unpacks to draw for five minutes, up to 512 MB in all.
  `createImageBitmap`'s own resizing isn't kept: eight 5K pictures left a page at 60 MB in place of 535.
- **A window-sized dialog that grows as it opens.** The picture viewer went from 95% to 100%, and each step drew
  the whole window anew at 54 MB: 700 MB more for a few seconds. Those dialogs only fade now (`fillsWindow` in
  `dialog.tsx`), and opening a picture or a table adds 170 to 290 MB.

**Never run `vmmap` on an app someone is using**: it pauses the process for a second or two, and clicks wait that long.
`footprint` doesn't.

`--force-gpu-mem-available-mb` isn't the way: at 256 MB a page the peaks stayed as high, and at 162 most of the window stayed
blank. The log's `memory_mb` is Activity Monitor's Memory, which the helper reads, because Electron's own `workingSetSize`
leaves graphics out. What else it goes to, untried:

- **The window's own two buffers, about 110 MB** at that size.
- **The panel's page and the pill's, 85 to 105 MB together**, always there: each loads the whole client's code
  though it shows little of it (split `main.tsx`, or give both one light page).
- **The main window's page, about 150 MB, and about 130 MB of processes around it.**

`pnpm smoke` runs the app in demo mode with its window hidden: it lists the demo's Bots, opens a
chat, reaches its server and sockets with the secret, its server refuses requests, sockets and the
page without it, and the hidden app stays under 1% of a core, and under 3% behind other windows with a Bot working. One packaged demo run by hand showed
the window, lights, menus, ⌘K, ⇧⌘R, ⌘1, ⌘W, zoom and quit working. `pnpm live` was checked without a window: the front door, Vite and the demo's server together, a saved
file reaching the window's address in under a quarter of a second. Not seen yet: the app since the
front door went in, View › Load Screens From, the lights moved
for each zoom step, a covered or minimised window going quiet (Chromium's occlusion), notifications
and their clicks, the Dock badge, the microphone and screen pictures with macOS's permissions, light
mode, dragging, a second window, VoiceOver, macOS's Keychain prompt with the app waiting on it
(Always Allow, Deny, Quit while it's up), or holding ⌘D to dictate (macOS may send no key-up while ⌘
is held).
