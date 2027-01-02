# Usual Bot: the Mac app

`Desktop/` is an Electron app around the page in `Web/`: the page draws every screen, and the app adds
what a page can't do on a Mac. How to work in it: [Desktop/AGENTS.md](../../Desktop/AGENTS.md) and
[Web/AGENTS.md](../../Web/AGENTS.md).

## Shape

- **The page's server runs inside the app**, in an Electron utility process (`src/server.ts`), on
  `127.0.0.1` with `PORT=0`. It tells the app its port over `parentPort`. Why there is one:
  [canonical-protocol.md](canonical-protocol.md).
- **A front door before the server** (`src/frontDoor.ts`) is the only address the window knows. It sends
  `/api` to the server and the page's files either there or, in a checkout, to Vite (`pnpm live`,
  View › Load Screens From), so the screens can change without a build.
- **One bridge** (`src/preload.cts` ↔ `Web/shared/desktop.ts`, `desktopMac.ts`, `desktopSpeech.ts`). Context
  isolation and the sandbox are on, Node is off. The app checks every value the page sends
  (`src/fromPage.ts`), and takes them only from its own pages.
- **The page knows, the app shows.** Which menu items apply, what the menu bar item lists, the widget's rows
  and the Share menu's Bots all come from the main window's page, which is hidden, never closed. The
  app keeps no copy of a chat.

## Decisions

### Who can reach what

- **Only the app's own window reaches the server.** Each launch makes a 32-byte secret, sends it to the
  server over `parentPort` (not the environment: `ps -E` shows another process's environment to the same
  user) and sets it as an `httpOnly` session cookie for the server's origin. The server
  (`Web/server/desktop.ts`) refuses every request and socket without it, the page's own files included,
  and reports its port only once it holds the secret, so the first load can't race it.
- **The packaged app can't be started as someone else's tool.** Electron ships able to run as plain Node,
  load another program's code or open a debugger, all with the app's Keychain items and its microphone
  and screen permissions. `scripts/fuses.mjs` closes those in the program before it's signed, and
  `main.ts` ends a launch that brings Chromium options (`--remote-debugging-port`, `--gpu-launcher`). A
  checkout keeps both, as `pnpm smoke` needs a debugger. Cookie encryption stays off: it would ask the
  Keychain at every start to protect one launch's secret. The code in the app is checked only by macOS
  (its signature, and App Management), since Electron's own check needs an asar.
- **Another server's screens never get the secret.** The front door drops the cookie, `Origin` and `Referer`
  on the way to it, and takes only an address on this Mac, the local network or Tailscale
  (`src/pageAddress.ts`). Its page still runs in the app's window, so it can do what the person can do
  on their gateways: only a checkout has the menu for it.
- **Navigation:** windows show only the server's origin (`src/policy.ts`). Other `http`, `https` and
  `mailto` links go to the default browser; anything else is refused, `about:blank` included.
- **Posts on X go through our server** (`Web/server/xPosts.ts`): the page loads nothing from other sites (its
  CSP). A picture on any other site stays a link. So does scoring a long reply (`Web/server/scoring.ts`),
  whose key is sealed with the sign-ins: the page can save or remove it, and never reads it back.

### Sign-ins and files

- **Sign-ins are sealed with the Keychain.** `safeStorage` exists only in Electron's main process, so
  `StateStore` takes an async codec and the server asks the app over `parentPort`. The file holds
  `{"sealed": …}`; a plain file is read and sealed on the next save. A sealed file read without the
  codec throws instead of starting empty, which would save over the sign-ins. Demo runs and the smoke
  test don't seal, so they never meet a Keychain prompt.
- **Only `safeStorage`'s async calls.** The blocking ones hold the main process while macOS shows its
  "wants to use your confidential information" prompt: a blank window, no resizing, no Quit. Chromium
  asks once per launch and keeps a Deny, so asking again is relaunching (Ask Again). Its shutdown waits
  for a Keychain read still out, so Quit while the prompt is up kills the app after the server.
- **A sign-in that won't open is never overwritten.** `StateStore` locks: no more opens or writes until
  the person chooses. Without a key (Deny), signing in again lasts until Quit and writes nothing, so a
  later Allow still opens the old file. A damaged value is set aside under another name before the
  fresh one is saved. "No key" is told from "damaged" by whether encrypting anything works.
- **Where things are kept:** `~/Library/Application Support/Usual Bot/` holds the page's storage
  (Chromium's), `Server/state.json` (gateways, sign-ins, the order of sidebar sections and pins) and
  `desktop.json` (the window's place, the zoom and other choices). `USUALBOT_DEMO=1` uses
  `Usual Bot Demo/` instead, and `USUALBOT_DESKTOP_DATA` any folder: each has its own one-instance
  lock, so a demo can run beside the real one.
- **The front door keeps its port between launches**, because the page's storage belongs to its address,
  port included. When another app holds the port, a new one is taken and the page starts with empty
  storage.
- **Files are handed to the Mac as copies** in a temporary folder gone at Quit (`handOff.ts`): the Share
  menu, Quick Look, Preview and the app that opens a file all need one on disk. A file opened in its app
  is marked as downloaded (`com.apple.quarantine`), so macOS checks a program a Bot sent.
- **App lock** covers every window until Touch ID or the Mac's password, asked by the Swift helper. Its
  setting is a file sealed with the app's Keychain key: a file that doesn't open reads as locked. Off,
  only the delay is kept, unsealed, so a launch without a lock asks the Keychain for nothing. Deleting
  the file turns the lock off, as it hides the app from people at your Mac, not from programs running
  as you. While it's locked, links wait and Ask a Bot refuses, as Shortcuts would show the answer.

### Windows and keys

- **Keys:** the page hears every key; the menu bar shows the same keys with `registerAccelerator: false` and
  sends the shortcut's ID when an item is clicked, so one press is one action. The page's table is
  `desktopShortcuts` (`Web/src/features/shell/keyboard.ts`), the menu's `src/commands.ts`, and
  `Web/tests/shell/desktopMenu.test.ts` fails when they disagree. Zoom, Back and Forward, and the Edit
  menu's roles are the app's own, registered with the menu.
- **The window** has no title bar. The traffic lights sit in the sidebar's empty top left; `.desktop-app` in
  `Web/src/styles.css` makes the top rows drag the window. Closing the main window hides it, and the Dock
  icon brings it back; a window of its own closes for good.
- **A window of its own**, for a chat or a tab of its side pane, is another page with its own
  model and connection. Each has at most one: opening it again brings it forward. What pages have to
  agree on goes over a `BroadcastChannel` (`Web/src/model/gateway/otherPages.ts`): which is in front, the
  chat each shows, when you last used one, and who each is to the Bots' computers. So a chat read in one
  isn't unread in another, and a chat's own window never notifies while the main page is open.
  ⌘Q and ⌘W stay with the app while you control a computer: noVNC takes every other key. The windows
  come back after Quit only when macOS's "Close windows when quitting an application" is off, which
  Electron doesn't do by itself.
- **A chat's own window** (`isOwn`) is the wide layout at any width, without the sidebar: style it with the
  `phone:` and `wide:` variants, never a plain `md:`, which would give it the narrow one. **Two pages have
  one draft for a chat**: each writes only the chats it changed and takes in what the other wrote.
- **The lights follow the zoom.** The page zooms and the lights don't, so the app moves them onto the top
  row's centre at each step and tells the page how much of its top left they cover (`src/titleBar.ts`).
  Their width is measured from screenshots, not read from macOS.
- **Every view that reaches the top left clears the lights.** Wide, a bar along the window's top starts
  right of them (`.desktop-lights-row`); narrow, the page starts below them, and so must every
  full-window view over it (`.desktop-lights-below`), as a `fixed` or portaled view doesn't get `#root`'s
  padding. The smoke test opens each such view, wide and narrow, and fails on any control under the
  lights (`scripts/corner.mjs`): a new full-window view belongs in its list.
- **Quit holds the app until the server has ended.** `UtilityProcess.kill()` blocks the main process for up
  to two seconds, windows still on screen. The page's sockets run through that process, so a server
  that says goodbye to them waits for an answer that can't come. It ends at once instead, after any
  save under way (`Web/server/stopping.ts`). The log's `app.gone` says how long Quit took.

### Speed and memory

- **Nothing moves while nobody uses it.** Any running animation costs what Chromium's 60 frames a second
  cost on a Mac, however small: one working ring is about 7% of a core. Stepping it still costs 3–5%, so
  held still is the only cheap state. A window you aren't using (`window-inactive` on `<html>`) holds its
  loops still, the working ring as a steady halo; a hidden one (`page-hidden`) pauses every animation,
  since Chromium runs them in a hidden Electron window, which a browser tab doesn't. `pnpm smoke`
  measures hidden (under 1%) and behind other windows with a Bot working (under 3%).
- **Pictures are drawn from small copies** (`Web/src/features/thread/chatPicture.ts`). Chromium unpacks all of a picture to
  draw it small, and keeps what a canvas unpacks for five minutes, up to 512 MB; `createImageBitmap`'s own
  resizing isn't kept. Scrolling back through two chats full of pictures went from 2.0 GB to between 1.0
  and 1.4.
- **A dialog that fills the window only fades** (`fillsWindow` in `dialog.tsx`). One that grew as it opened
  drew the whole window anew at each step: 700 MB more for a few seconds on a 5K screen.
- **`--force-gpu-mem-available-mb` isn't the way:** at 256 MB a page the peaks stayed as high, and at 162
  most of the window stayed blank.
- **The log's `memory_mb` is Activity Monitor's Memory**, which the helper reads: Electron's own
  `workingSetSize` leaves graphics out.
- **Never run `vmmap` on an app someone is using**: it pauses the process for a second or two, and clicks
  wait that long. `footprint` doesn't.

### Speech

- **The page has the sound, the helper has Apple's part.** The microphone and the speakers stay the page's,
  and only 16 kHz sound and words cross the bridge (`src/mac/speech.ts`). So Chromium's echo cancelling
  hears both sides of a call and you can talk over the Bot, and one microphone permission serves
  everything. The helper turns sound into words (`SFSpeechRecognizer`) and sentences into sound
  (`AVSpeechSynthesizer`), and never opens either device.
- **On this Mac is offered only in a packaged app.** macOS asks for Speech Recognition in the name of the
  app that started the helper and ends a program whose app doesn't say why it wants it. In a checkout
  that app is Electron's own, which doesn't.
- **A call whose language has no model on the Mac** goes on with Apple's servers until it ends or its
  language changes.

### Notifications, diagnostics and crashes

- **No push on the Mac.** Electron has no push service, so notifications stop when the app is quit, as
  Slack's and Telegram's do. The page alerts by itself, and the app shows its alerts as Mac
  notifications (`Web/src/model/notifications/desktop.ts`). It counts as "in front" only while its window
  has focus.
- **The app before 0.24.0 did have push,** and deleting it leaves its place on the gateway's list, so macOS keeps
  showing its notifications. The first connection from the same Mac takes it off, by the Mac's name
  (`forgetOldMac`). A Mac renamed since keeps the old place.
- **A notification** can answer an approval, a choice of up to a few buttons, or take a typed reply. A
  room's names its speaker in the title. Electron always titles the typed field "Reply".
- **The log is off until you turn it on** (Settings › Help & About › Diagnostics), crash reports are on until you
  turn them off, and both stay on the Mac. The log is `~/Library/Logs/Usual Bot/` (`Demo/` for the demo):
  event names, times, counts and codes, never what was said, a Bot's name, an address or a window's
  title; a failure's words go through `safeWords`. A crash report has the log's newest lines, never
  Chromium's dump, which holds the memory and so the messages.
- **What a slow moment was doing** is in the log. A window that answers nothing says where its code was
  (`window.frozen_in`; none means it was drawing or waiting), and a slow frame names its code
  (`hang.in`). Both name spots in the built files: build that commit's `Web/` and look them up in its
  `.map`. Chromium gives a frozen page's code only with a switch and a header, which the front door adds.
- **A page that crashed opens again**, up to three times a minute. An app crash is known at the next launch:
  the last run never said it quit, and left a dump.
- **Graphics that crash:** Chromium starts them again by itself, draws without the graphics chip after three
  crashes in a row, and after three more ends the app, having remembered nothing. So the app remembers:
  its next launch starts without the chip, until Help › Restart with Graphics Acceleration or a newer
  Electron. It never restarts by itself, which would cut a call.

### Updates

- **Updates are Electron's own** (Squirrel.Mac), told by our service which version to get
  ([Services/updates](../../Services/updates/README.md)). It takes only an app signed by the same
  certificate, so the certificate can't change without a new install. Squirrel's `serverType: 'json'`
  refuses to go to an older version, so going back from a stopped one needs its other mode. A downloaded
  update can't be called off: the version that's running is downloaded over it.
- **Squirrel can't replace an app on a read-only volume:** opened from the disk image, or run by macOS from a place of its
  own because nobody moved the download. The app then offers to move to Applications, at the start and at Check for
  Updates (`place.ts`).
- **Update automatically restarts the app only while you're away** (`installWhileAway`): 15 minutes with no
  key or pointer (`powerMonitor`), no Usual Bot window in front, and no call or dictation on, which each window
  reports (`desktop:busy`, `lib/macBusy.ts`), since a call goes on without a key being pressed. Off, an update
  goes in when you quit or choose Restart to Update, as before.
- **A ready update asks over the whole window** (`features/updating/UpdateScreen.tsx`), as on the iPhone; the maintainer chose
  that over a card. So it waits for 30 quiet seconds, which Check for Updates skips. The app is closed as Squirrel
  replaces it, and nothing can be drawn then.
- **A build from a checkout says 0.0.0 and doesn't update itself.**
- **A download needs a Developer ID certificate**, which only the Apple team's Account Holder can make.
  `scripts/disk-image.mjs` has Apple check the app and the disk image. `syspolicy_check
  notary-submission` has one warning, about Squirrel's `ShipIt`, which every Electron app has.

## The Swift

**One helper, only for what Electron can't do** (`helper/`): a modifier key held on its own, the front
app's window number and selected text, the app lock's prompt, Apple's speech recognition and voices, the
app's memory, telling WidgetKit to draw again, and Apple's photo picker. It stops when its standard input closes, so it can't
outlive the app. It sits in `Contents/MacOS`, so macOS asks in the app's name.

- **`AVSpeechSynthesizer.write` doesn't say when it's done** on macOS 27.3, and several `write` calls
  waiting on one synthesizer cut each other short. The helper makes one sentence at a time and goes by
  `didFinish`, and so does the iPhone. Nor does a voice's `rate` scale: twice the default is four times
  as fast, so the shared code asks for less (`appleSpeed`).

- **Apple's photo picker is the helper started again** (`Photos.swift`), a process for each time it's open: it
  needs AppKit, which the one that's always running does without. Its window floats and takes the keyboard without
  making the app inactive, and isn't the app's own, so it doesn't move with it. Not seen on a real library by
  an agent: whoever changes it has to pick a photo.

**Share, Shortcuts and the widget are extensions** (`extensions/`): Electron has none of the three. They
meet the app in one folder, an app group named after the signing team (`<team>.usualbotdesktop`). On the
Mac such a group needs no provisioning profile, but it needs a certificate: an ad hoc build has the
extensions and no folder. The team is read from the signature while packaging (`scripts/sign.mjs`), never
written here. **Only macOS can make that folder**: the app isn't sandboxed, so its own `mkdir` in
`~/Library/Group Containers` is refused, and the helper, signed for the same group, asks for it with
`containerURL(forSecurityApplicationGroupIdentifier:)`.

| In the folder | Written by | What |
|---|---|---|
| `roster.json`, `Pictures/` | the app | The Bots and rooms to pick from, who you message most, and each Bot's picture |
| `glance.json` | the app | The widget's rows |
| `Incoming/<id>/` | Share | Its files, then `item.json`, last |
| `Asks/<id>.json`, `Answers/<id>.json` | Shortcuts, the app | One action, and how it went |

- **The app does the work, not the extension.** An extension has no sign-in, so it leaves a file, opens
  `usualbotdesktop://look` and, for Shortcuts, waits for the answer. The link says only "look", so a web
  page can't ask for anything with it: only programs signed by the same team can write there.
- **The extension confirms, the page sends.** Shortcuts asks "Send “…” to Forge?" before the file is
  written. A share goes to the Bot you picked in the background, and lands in its message box, with the
  window in front, when the chat can't take it within two minutes or waits for an answer.
- **An ask that times out is taken back**: the extension deletes its file, and if it was still there the
  app never saw it, so the action can say nothing was done. An ask names its last moment too, and the
  app drops one that comes later.
- **Ask a Bot waits about 25 s**: Shortcuts gives an action in an extension no longer. A slow answer stays
  in the chat.
- **Signing out empties the list**, and the pictures of Bots that are gone are deleted.

## The ⌥Space panel and push to talk

- **The panel and the pill have no gateway.** They ask the main window's page over a `BroadcastChannel`
  (`Web/src/features/desk/desk.ts`), so all of it works with no window open. A hidden page's timers come
  once a second: wait there for the model to change, not for a clock, and count a held key in the main
  process (`holdTimer.ts`).
- **The panel answers what it has room for**: approvals and one-line questions. Secrets, sign-ins and apps
  to connect open their chat. **Pick an Area** runs macOS's `screencapture`, which writes a file: it's
  read and deleted at once. Pictures of windows are Electron's `desktopCapturer`, which pictures all of
  them to give one.
- **The panel gets the main window's zoom**, as Chromium keeps one for each address, so its window is its
  card times the zoom (`panelBounds.ts`). The pill opts out (`setZoomMode('isolated')`).
- **⌥Space may be another app's, and Electron can't tell**: `globalShortcut.register` then still answers yes
  and never hears a press. The helper asks macOS for the key alone, which is refused while anyone has
  it, and the panel takes ⌃⌥Space instead. The app gives up its own first, or that would count as someone.
- **Push to talk has two listeners for one key**: the page while a window of the app is in front, the helper
  otherwise, and always for Fn, which a page never sees.
- **Permissions are asked for when you first use the part**, after words that say why. macOS doesn't say
  whether it asked before, so `desktop.json` remembers; the second time System Settings opens.

## The page

- **Stack:** Vite, React, TypeScript, shadcn/ui (Radix, Tailwind 4, Lucide), and the chat libraries Hermes's
  own app uses (streamdown, shiki, cmdk, xterm, noVNC, dnd-kit).
- **Only part of a long chat is in the page** (`transcriptWindow.ts`): its newest 24 messages, or from the
  first new one, and earlier ones only from Load earlier messages, never by scrolling. So a test goes to
  an old message before looking for it, and anything that needs the whole chat (Find)
  reads the model, not the page. The page keeps its own place while text grows (`conversationScroll.ts`,
  with Chromium's scroll anchoring off): a second thing correcting the scroll moves the text under your
  eyes. A `scroll` event comes before that frame's layout, so whatever answers it must allow for rows
  above having grown since. What it holds on to changes only when you scroll: after Load earlier
  messages the end of the row above shows at the top, and holding that row instead lets its pictures push
  you down. None of this shows in jsdom.
- **streamdown keeps a message's processor by its plugins' function names and their options as JSON.** A
  plugin that closes over one message's data (its links, its sources) gets another message's: pass the
  data as `[plugin, options]`.
- **Waiting on you has to watch each listed chat and room**, not only the gateway: an approval changes a
  thread without changing the sidebar `GatewayModel` memoizes (`useWaitingRows`).
- **Every bar above the message box gives `shows`.** The narrow layout folds the bars into a strip led by the
  first one that shows; a bar that draws nothing still leads it without `shows`. Work that must run while
  its bar is hidden goes in `watch`.
- **The + menu puts focus back on + when it closes**, after the item's own action. An item that moves focus
  somewhere else, even later, has to stop that.
- **`SheetForm` wraps a `<form>`**: a sheet opened inside one can't hold another.
- **Settings' sub-pages** (`?page=models`) replace the address, as its tabs do: closing Settings goes back
  one entry. A tab switch drops the query.
- **A dropped file is read at once.** macOS deletes a screenshot dragged from its thumbnail as soon as the
  drop ends.
- **Swipes on a trackpad** are wheel events, and a page isn't told when fingers lift: a swipe ends a moment
  after the last event (`sidewaysSwipe.ts`). They assume natural scrolling.
- **Find's marks** use the CSS Custom Highlight API over the drawn text; the count is made from the messages'
  Markdown, without drawing them.
- **Page tests run in jsdom, with no layout**: every size is 0 and nothing scrolls by itself. They check
  what's drawn and pressed (`tests/page/openPage.tsx`), not where it lands. jsdom isn't an Apple keyboard,
  so a shortcut there is Ctrl.

## Traps

- **Keep `Desktop/`'s `hono`, `@hono/node-server` and `ws` at `Web/`'s versions.** The packaged server
  resolves them from `Desktop/`'s dependencies. The packaged app has no asar: the server runs from real
  files.
- **Modules the unit tests load never import `electron`**: `node --test` can't load it. The part that needs
  it is passed in.
- **`Desktop/src` can't import a `Web/src` file that uses `@/`**: Node doesn't know the alias. What both
  need goes in `Web/shared/` or a file without such imports (`model/watch/watch.ts`).
- **An ad hoc signature changes with every build**, so the Keychain asks again for the sealed sign-ins, and
  macOS asks again for the microphone, Accessibility, Input Monitoring and Screen Recording. Package with
  `USUALBOT_DESKTOP_SIGN`.
- **In the hidden smoke test, `readyState` can be `complete` before the page's module has run**: wait for
  something React drew.
- **`@electron/packager` returns the folder it made, not the `.app`** inside it.
- **`plugins: true`** is on for Chromium's PDF viewer only. Nothing else uses plugins there.

## Not verified

Seen working on a real gateway (December 2026): chats and rooms, a GPT-Live call, dictation on this Mac,
Read Aloud, swipe to reply, dropping a file, the PDF viewer, a Bot's computer and browser, notifications,
the ⌥Space panel, push to talk, the menu bar item, switching gateways, unlocking with Touch ID, and an update
in the running app and going back from it, both signed with a development certificate. Downloads checked by Apple are
out since 0.24.0.

Not yet, or only in tests:

- **Moving to Applications** from a real disk image or a download macOS put aside.
- **The Share sheet and the widget drawn**, and the extensions reading the shared folder. Whether Shortcuts
  and Siri list actions from an extension of an app with no App Intents of its own, and how a cold launch
  fits in its 25 s.
- **The panel** over full-screen Spaces.
- **Speech on this Mac:** how well echo cancelling keeps the Bot's voice out of a call on this Mac.
- **The This Mac card** with a real Hermes.
- **Graphics that really crash**, and a report from a real dump.
- **Links** handed over at a cold launch, chat windows coming back after Quit, two windows' drafts.
- **A packaged launch with Chromium options** ending: the rule has a test, and the closed switches are read
  back from each build.
- **Light mode and VoiceOver** in the running app, and holding ⌘D to dictate (macOS may send no key-up while
  ⌘ is held).
