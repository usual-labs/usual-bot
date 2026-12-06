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
  Hermes's own web app uses (streamdown, shiki, use-stick-to-bottom, TanStack Virtual, cmdk, xterm,
  noVNC, dnd-kit). Looking like the official app is fine; the tokens come from UsualUI's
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
  notification can't be withdrawn when the chat is read elsewhere; `sw.js` closes it when that
  chat's page is focused. iPhone and iPad get Web Push only from a Home Screen app.
- **Updates:** official images (`USUALBOT_UPDATES=1`, set in the image) ask bot.usual.dev's
  `/v1/latest` for `web` every six hours; the page shows a banner with how to update. A tab older
  than the server it talks to says "Reload to use the new version" and never reloads by itself.
- **Releases:** the image `ghcr.io/usual-labs/usual-bot-web` is built by GitHub Actions on each
  `testflight/<build>` tag (`:<build>`, `:latest`) and `v*` tag (`:<version>`), so web and
  TestFlight builds stay in step.

## Traps

- **A page on plain HTTP isn't a secure context**, which is how most self-hosted deployments are
  opened (a LAN or tailnet IP): `crypto.subtle` and `crypto.randomUUID` don't exist there. A room
  message's log ID is `user:` + SHA-256 of its client ID, so rooms hash with their own SHA-256
  (`src/model/rooms/sha256.ts`) and `uuid()` falls back to `getRandomValues`. Anything new that
  reaches for `crypto.subtle` needs the same.

## Not on the web

The ⌥Space panel, the menu bar item, sharing from other apps, Built-in Tailscale and launch at login
have no web form. Dictation is the gateway's only (no on-device speech); Read Aloud uses the
browser's voices. Shortcuts the browser keeps for itself (⌘N, ⌘W, ⌘T, ⌘L…) get other keys; the
shortcut sheet lists the web's.

## Not verified

- The page's app model (roster, rooms list, read times, sections, pins) against a live gateway: so
  far only the recorded roster fixture, fakes and demo mode.
- Chats and rooms ran live only against a throwaway Hermes 0.23.6 gateway through the relay, in
  Node rather than a browser: send and stream, Stop holding a queued message, steer, an approval
  (also one left waiting from an earlier attach), a clarify question, undo, and a room post both
  Bots answered. Not yet live: secrets and vault prompts, app connections, `/btw` and `/bg`,
  goals, widgets, attachments, reconnecting mid-reply.
- The Tailscale sidecar end to end on a real tailnet (`Web/compose.yaml`).
- Web Push on Safari for iOS (needs a Home Screen app on a device).
- The plugin's Web Push against a real push service (FCM, Mozilla's, Apple's). Its encryption
  matches RFC 8291's example byte for byte, and a fake service on 127.0.0.1 opened what a Hermes
  0.23.6 gateway sent; no real browser has received one yet. Apple's service is the strictest about
  the VAPID `sub`, which is the repository's https URL so it names no one.
