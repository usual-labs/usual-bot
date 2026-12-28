# Usual Bot: the web client

`Web/` is Usual Bot in a browser: the same product and features as the Mac and iPhone apps, for
people on other devices, self-hosted by whoever runs it. Conventions for working in it are in
[Web/AGENTS.md](../../Web/AGENTS.md).

## Why a server sits in the middle

A browser can't talk to a Hermes gateway directly, and no setting on the gateway changes that:

- The Webapp answers CORS only for loopback origins, and its socket refuses an `Origin` that isn't
  the host it's bound to or the one host in `webapp.public_url` (close code 4403).
- Its sign-in for apps (`/auth/native/*`) redirects only to `http://127.0.0.1:<port>/callback`.

So the browser talks to our server (Hono on Node), and the server talks to the gateway. The server
signs in with the same PKCE flow the Mac uses, but headless for password providers: it starts
`/auth/native/authorize`, keeps the `hermes_session_pkce_*` cookie, posts the password to
`/auth/password-login` (its JSON `next` holds the code) and redeems the code at `/auth/native/token`.
For OIDC and Nous sign-in, the person signs in on the gateway's own page and pastes the
`127.0.0.1` address the browser lands on; the server takes the code from it. The gateway allows ten
password attempts a minute from one address, and it sees every attempt as coming from our server.

The server relays the JSON-RPC socket (`/api/ws?ticket=`), the plugin's sockets (terminal with a
ticket, screen with a display ticket from RPC) and the gateway's `/api/*` HTTP calls, adding the
bearer token; it never relays `/api/auth/*`. A server on a VPS can reach a tailnet gateway because
the container joins the tailnet (the Tailscale sidecar in `Web/compose.yaml`).

## Chat logic runs in the page

The page runs the chat logic, as the Mac app does, on Hermes's own TypeScript client (MIT, copied
into `Web/vendor/hermes/` from a tagged Hermes release by `Web/scripts/vendor-hermes.sh`), with
Usual's behaviour ported from HermesKit on top. The server stays a thin relay, so one deployment
holds no conversation state beyond the sign-ins. Update the vendored copy when the Apple apps move
to a new Hermes version, not before: both surfaces support the same Hermes versions. The web client
speaks the Webapp (canonical) protocol only; the legacy dashboard socket isn't ported.

## Decisions

- **Stack:** Vite, React, TypeScript, shadcn/ui (Radix, Tailwind 4, Lucide), and the chat libraries
  Hermes's own web app uses (streamdown, shiki, cmdk, xterm, noVNC, dnd-kit). Looking like the official app is fine; the tokens come from UsualUI's
  `Theme.swift`. Not Next.js: its route handlers can't take WebSocket upgrades. Not Cloudflare
  Workers for now: a Worker can't reach a tailnet or home-network gateway.
- **One account per deployment.** No login of our own: whoever deploys it decides who can open it
  (tailnet only, a proxy with OIDC…). Up to two gateways, added in the page, like the Mac.
- **The server checks every request:** the `Host` header must be an IP address, `localhost`, a
  `*.ts.net` name or one listed in `USUALBOT_HOSTS` (against DNS rebinding), and the browser's
  `Sec-Fetch-Site` and `Origin` must say the request came from our own page.
  `USUALBOT_ALLOWED_GATEWAYS` limits which gateway addresses can be added.
- **Storage:** the server keeps one JSON file on its volume (gateways, sign-ins, and what Hermes
  has no place for: the list and order of sidebar sections, the order of pinned chats, a room's
  section and pin), written atomically with mode 0600 and no extra encryption: the volume is the
  deployer's. A Bot's own section and pin stay on the Bot (`ui_meta['hermes-bots']`), as on the Mac,
  so the official app sees them. Everything else is per browser: the gateway in use and the chat
  open on each, folded sections, appearance, sidebar width, dictation choice, drafts, the offline
  copy of chats (IndexedDB), notification and mute choices.
- **Signing out** signs the deployment out and takes the gateway off the list, as Sign Out on the Mac
  does. A sign-in that ended (the relay closes with 4401) keeps the gateway listed, signed out, so
  signing in again is one step. Each browser deletes what it kept for a gateway that isn't signed
  in any more, also when another browser signed it out. A refused socket ticket (`gateway answered
  401` on the upgrade) is retried, not taken for a sign-in that ended.
- **Notifications:** each browser registers with the usual-bot plugin as a device and joins the
  staggered notifications (the device in use hears first, the others 20 s later unless read). The
  plugin sends Web Push itself (VAPID and `aes128gcm` with `cryptography`, already a Hermes
  dependency); push.usual.dev isn't involved. A closed tab is notified only when no Mac or iPhone is
  signed up, unless that browser's switch says always. Browsers forbid silent pushes, so a
  notification can't be withdrawn when the chat is read elsewhere; the page closes a chat's
  notifications when that chat is on screen. iPhone and iPad get Web Push only from a Home Screen
  app.
- **One service worker registration per gateway** (`/push/<gateway>/<device>/`), besides the app's
  at `/`: each gateway signs with its own VAPID key and a registration holds one subscription.
  Dropping a registration ends its subscription, so a gateway signed out of, or a device ID
  replaced, stops getting pushes even when its `DELETE /devices/<id>` never arrived. Signing out
  sends that DELETE before our server signs out (`GatewayStore.onWipe`), waiting at most 4 s.
- **Presence goes two ways from the same inputs** (the chat on screen, the tab in front, input in
  the last minute): `client.activity` to Hermes, which its own notifications read, and the plugin's
  `PUT /presence`, which is all the plugin reads. On `pagehide` it's a `keepalive` fetch, since
  `sendBeacon` can't PUT.
- **The page's own alerts** follow the Mac's: while the gateway pushes to this browser, they cover
  only background tasks and goals; without push, a toast while the tab shows and the browser's
  notification while it's hidden. With a Mac or iPhone signed up and Always off, the plugin pushes
  to a browser only while it's in use, so an open tab you aren't using alerts by itself
  (`PushDevice.pushesNow`). Muting is per browser and covers rooms too. The tab's title
  carries the unread count and a Bot that needs you; an installed app also gets the icon badge.
- **Starting offline:** `sw.js` keeps the page and its build files, and the page keeps the
  server's last list of gateways, so a page opened while the server is down shows the offline copy.
- **Updates:** official images (`USUALBOT_UPDATES=1`, set in the image) ask bot.usual.dev's
  `/v1/latest` for `web` every six hours; the page shows a banner with how to update. A tab older
  than the server it talks to says "Reload to use the new version" and never reloads by itself.
- **Releases:** the image `ghcr.io/usual-labs/usual-bot-web` is built by GitHub Actions on each
  upload's `vX.Y.Z` tag (`:<version>`, `:<build>` from the tag's message, `:latest`), so web and
  TestFlight builds stay in step. It also carries that release's plugin (`--plugin-for`), once there is one.

## Where the page differs from the apps

Features follow [decisions.md](decisions.md) as the apps do, including Hermes 1.0's (shown when
their route or method answers, as there). These differ because a browser or our server is in the
way:

- **Hermes Cloud machines** are our server's to sign in to, like any gateway. It keeps each
  machine's pass (`provider: hermes-cloud-pass`, no refresh token) and renews it through the home
  gateway, naming the refused pass as `rejectedToken`; 401, 403, 404 or 409 there signs the machine
  out. It reads the machine's address from the home's own `/api/cloud/machines`, never the page, and
  keeps to `USUALBOT_ALLOWED_GATEWAYS`. The web doesn't offer the Nous sign-in Cloud needs: the home
  Hermes must have one already.
- **Answering from a notification** goes through a tab: the service worker hands the answer to an
  open one (on the same gateway first), or keeps it and opens one, and the tab answers only a
  request still waiting, saying why when it can't. Buttons are capped by `Notification.maxActions`
  (two on Chromium; Safari and Firefox show none), so a question with more choices opens the chat.
  No typed replies, and no answers for rooms or another gateway's requests.
- **Sharing into Usual Bot** is the installed app's Web Share Target, mainly Chromium on Android:
  `POST /share` reaches the service worker, which keeps it for the page's Send to sheet, and nothing
  is sent until you send it. Without the service worker, our server answers `/share` with
  `/?share=1`, which says nothing came through.
- **Scanning a setup code** needs `BarcodeDetector` and a secure page; elsewhere it reads the code
  from a picture.
- **Report a Problem** keeps its trace in memory only (400 lines), so a reload loses it. Save
  downloads the report, with no screenshot; a GitHub issue link holds at most 7000 characters,
  dropping the trace's events first, else the report is copied.
- **Back Up** downloads the archive (no save panel), and **Restore** uploads through
  `/api/files/upload-stream`, up to 100 MB, deleting the upload even when Hermes refuses it.
- **Voice notes** are what the browser records (Opus in `.weba` or `.ogg`), not `.m4a`.
- **Scan** is a camera photo on a phone, with no page detection or cropping. **A picture of the
  screen** goes through `getDisplayMedia`, so the browser asks each time; not on phones.
- **Push to talk** hears the key only while the page has the keyboard: Right ⌥, ⌘ or ⌃ on a Mac,
  Right Alt or Ctrl elsewhere, never Fn, which a page can't see.
- **Clickable dates** download an `.ics` file, and addresses open Apple Maps on the web.
- **The picture viewer zooms** with +, − and 0 alone: ⌘+ is the browser's own zoom.
- **Posts on X go through our server** (`server/xPosts.ts`): the page loads nothing from other sites
  (its CSP), so X sees the server's address. A picture on any other site stays a link, and isn't in
  a pile of pictures.
- **Find's marks** use the CSS Custom Highlight API over the drawn text. A browser without it shows
  only the bar beside a match. The count is made from the messages' Markdown, without drawing them.
- **Voices:** Settings › Voice offers the shared provider's voices only, as the page can't ask each
  Bot's. A browser has no on-device speech engine, so Automatic means GPT-Live, then the gateway's.
  Usual Bot Desktop has one (`model/voice/macSpeech.ts`, `null` anywhere else).
- **Swipes on a trackpad** are wheel events, and a page isn't told when fingers lift: a swipe ends a
  moment after the last event (`sidewaysSwipe.ts`). They assume natural scrolling.
- **The phone layout keeps its own dictation row**, and the computer and browser buttons in its bar.
  It has Go To in the chat's menu in place of the outline rail, and a table stays inside its bubble.
- **Plugins is a tab of Settings**, not a sheet, and Routines beside the chat is a sheet, not a panel.

## Several pages at once

The Mac app has one model for all its windows; each tab, and each chat in a window of its own, has
its own `AppModel`, connection and memory. What has to agree goes over a `BroadcastChannel`
(`model/gateway/otherPages.ts`): which page is in front, the chat each one shows, when you last
used one, and who each is to the Bots' computers, so the chat can hand back what you took over in
another window (`BotScreen.isYours`; `control` stays this page's own). So a chat read in one page
isn't unread in another, and a chat's own window never notifies while a main page is open. Two
ordinary tabs can still both alert, as before.

- **A chat's own window** (`isOwn`) is the wide layout at any width, without the sidebar: style it
  with the `phone:` and `wide:` variants, never a plain `md:`, which would give it the phone's.
  Settings, the profile and What You've Allowed open in the main window from it.
- **Two pages have one draft for a chat**: each writes only the chats it changed and takes in what the
  other wrote. Saving the whole entry would undo the other page's typing.
- **Links to a chat** (`model/links/`) are the apps' `usualbot://` ones and the page's own `/g/…`
  addresses. Either opens in place when clicked in a message. A browser's Copy Link copies the web
  address, the desktop app's copies the apps'. One that comes while the app is locked or signed out
  waits (`linkInbox`).

## Traps

- **A page on plain HTTP isn't a secure context**, which is how most self-hosted deployments are
  opened (a LAN or tailnet IP): `crypto.subtle` and `crypto.randomUUID` don't exist there, and neither do service workers, Web Push or the
  browser's notifications (Settings says so; alerts stay in the tab). A room
  message's log ID is `user:` + SHA-256 of its client ID, so rooms hash with their own SHA-256
  (`src/model/rooms/sha256.ts`) and `uuid()` falls back to `getRandomValues`. Anything new that
  reaches for `crypto.subtle` needs the same.

- **Playwright's default headless Chromium** says `Notification.permission` is `denied` even with
  the permission granted. Launch with `channel: 'chromium'` (the new headless mode) to see the
  notification settings as a browser does.

- **Waiting on you has to watch each listed chat and room**, not only the gateway: an approval
  changes a thread without changing the sidebar `GatewayModel` memoizes, so a Bot asking twice
  would keep its first ask on screen (`useWaitingRows`).

- **Settings' sub-pages** (`?page=models`) replace the address, as its tabs do:
  closing Settings goes back one entry. A tab switch drops the query.

- **`SheetForm` wraps a `<form>`**: a sheet opened inside one can't hold another.

- **streamdown keeps a message's processor by its plugins' function names and their options as
  JSON.** A plugin that closes over one message's data (its links, its sources) gets another
  message's: pass the data as `[plugin, options]`.

- **Only part of a long chat is in the page** (`transcriptWindow.ts`): its newest 24 messages, or
  from the first new one, and earlier ones only from Load earlier messages, never by scrolling. So a
  test goes to an old message before looking for it, and anything that needs the whole chat (Find, Go
  To, the outline) reads the model, not the page. The page keeps its own place while text grows
  (`conversationScroll.ts`, with the browser's scroll anchoring off): a second thing correcting the
  scroll moves the text under your eyes. A `scroll` event comes before that frame's layout, so
  whatever answers it must allow for rows above having grown since. What it holds on to changes only
  when you scroll: after Load earlier messages the end of the row above shows at the top, and holding
  that row instead lets its pictures push you down. A picture has its place before it has loaded.
  None of this shows in jsdom; a page of the real `Transcript` with pictures that come late does.

- **Older messages are a list of their own** (`ThreadState.earlier`), with IDs below zero, so a page
  of them changes nothing the running chat goes by: where the turn started, what's new, how many
  you sent, what the offline copy keeps. Views, search, pins and the library read `state.all`;
  anything about now reads `state.items`. Those older ones offer no Edit: Hermes refuses to go back
  to a message it has summed up. Rooms have none, as they load their whole log.

- **Page tests run in jsdom, with no layout**: every size is 0 and nothing scrolls by itself. They
  check what's drawn and pressed (`tests/page/openPage.tsx`), not where it lands. jsdom isn't an
  Apple keyboard, so a shortcut there is Ctrl. There's no `@testing-library/react`.

- **A dropped file is read at once.** macOS deletes a screenshot dragged from its thumbnail as soon
  as the drop ends, so reading it later finds nothing.

- **A Bot's picture for a notification is drawn by the page and kept** for the service worker, which
  can't draw. With no page ever opened for that Bot, the notification has only the app's icon.

- **The + menu puts focus back on + when it closes**, after the item's own action. An item that
  moves focus somewhere else, even later (a sheet, the box), has to stop that.

- **Every bar above the message box gives `shows`.** A phone folds the bars into a strip led by the
  first one that shows; a bar that draws nothing still leads it without `shows`. Work that must run
  while its bar is hidden goes in `watch`.

## Not on the web

These need the Mac: Usual Bot Desktop has them, and a browser doesn't. The ⌥Space panel, the menu
bar item, the app lock, Shortcuts, the widget, opening a file in its app or in Quick Look, a picture
of a window without being asked, push to talk from another app or tab, launch at login, dictation
and calls with the Mac's own speech, the connect screen's This Mac card, and zoom of the app's own
(a browser has its own). [desktop.md](desktop.md) says how.

Neither has built-in Tailscale or the connect screen's tailnet picker (our server dials, not the
browser). In a browser, dictation is the gateway's and Read Aloud uses the browser's voices. Sharing
from other apps needs a browser with Web Share Target. The iPhone's document scanner has no web form.
Shortcuts the browser keeps for itself (⌘N, ⌘W, ⌘T, ⌘L, ⌘F, ⇧⌘R…) get other keys; the shortcut sheet
lists the web's. A `usualbot://` link outside the page opens the Mac or iPhone app, never the page.

## Not verified

- Sections and pins against a live gateway: so far only the recorded roster fixture, fakes and demo
  mode. Read times live only before the fix that leaves a chat first seen off screen unread on the
  gateway; since, only tests (web and HermesKit).
- A real gateway with many Bots and long chats (Hermes 0.23.6) only read-only, every write but a
  throwaway Bot's blocked: the roster, chats, profile pages, Settings and the phone layout loaded,
  and a throwaway Bot was made, answered a message and was deleted in the page.
- Chats and rooms ran live otherwise only against a throwaway Hermes 0.23.6 gateway. In Node through the
  relay: send and stream, Stop holding a queued message, steer, an approval (also one left waiting
  from an earlier attach), a clarify question, undo, and a room post both Bots answered. In the
  page, in headless Chromium: send and reply, Allow once, a question, queue with Stop and Resume, a
  room post, a message search hit, profile pages, the terminal, and reconnecting after our server
  stopped between replies. Not yet live: secrets and vault prompts, app connections, `/btw` and `/bg`,
  goals, widgets, attachments, reconnecting mid-reply.
- Message search's gateway half from the page: every chat on the throwaway gateway fits in its
  first window, so the page never asked. `/api/sessions/search` answered through the server's
  proxy and the ported parser read its page. A Bot using a vault item isn't verified either;
  adding and removing one, and rooms' create, rename, who answers and delete, ran live in the page.
- The Tailscale sidecar end to end on a real tailnet (`Web/compose.yaml`).
- Web Push on Safari for iOS (needs a Home Screen app on a device).
- The plugin's Web Push through Mozilla's and Apple's push services. Through Google's (FCM) it
  reached a headless Chromium from a Hermes 0.23.6 gateway: the test and a Bot's reply, encrypted,
  opened by the browser and handled by `sw.js` within a second. Headless Chromium keeps no shown
  notifications, so how one looks and what clicking it does were checked only in tests. Apple's
  service is the strictest about the VAPID `sub`, which is the repository's https URL so it names
  no one.
- The installable app and its offline start in a real browser's install flow, and the icon badge
  (`setAppBadge`), which only an installed app shows. Nor its shortcuts and Share Target.
- What the December 2026 port brought from the apps ran live in headless Chromium through the dev
  server, against throwaway gateways. On Hermes 0.23.1: the Welcome and You're In, the checkup's
  plugin row, Models and keys, the Plugins card, a reply's diagram and date, Find, pins,
  Export Chat, the profile with its Allowed page and thinking levels, Back Up hidden and Restore
  offered by their probes, Routines without an Inbox, the outbox across a cut socket, a voice note
  on a gateway without speech-to-text, and the phone layout. On Hermes 1.0.3 in Docker, added as a
  second gateway and switched to: its Hermes Cloud and API server rows, the checkup offering the
  plugin's Install, New Bot with first replies (also with a roster read landing mid-Create), a room
  both Bots answered, a helper's card, Back Up (1.4 MB through the relay) and Restore, the Routines
  Inbox, Delete Bot, Stop holding a queue and Resume, and reconnecting after the gateway restarted.
  Not yet against a gateway: the approval card (0.23.1 runs commands without asking, and 1.0.3 ran
  `chmod -R 777` without asking even with `approvals.mode: manual`), the plugin on Hermes 1.0, the
  checkup's actions, Hermes Cloud passes, scanning a setup code, the Grok Bot export prompt against
  Hermes's importer, answering from a real notification, pull request chips, the phone's swipes on a
  touch screen, and Sign In Again's links into Hermes's settings. Screen readers only through the
  browser tests' roles and names. Its replies and message box ran in headless Chromium only, with
  its stand-in microphone and screen: not Safari or Firefox (copying a picture in Safari), a real
  phone, or AltGr as Push to talk on Windows.
- What came from the Mac app after 13 December 2026 has only types, lint and tests behind it: jsdom
  has no layout, and no browser was opened. Not seen: a trackpad's real swipes, opening at the new
  line and following a reply with real sizes, the picture pile and viewer, the fanned table, the
  outline rail, the call's tray and calls with a real voice on GPT-Live's newer protocol, the Reply
  pill's place, a chat's own window at 620 px and whether a browser reuses it, video stills, and
  whether a browser takes the drawn picture as a notification's icon.
