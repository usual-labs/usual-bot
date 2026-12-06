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
- **Storage:** the server keeps one JSON file on its volume (gateways, sign-ins, sidebar sections,
  pinned chats), written atomically with mode 0600 and no extra encryption: the volume is the
  deployer's. Everything else is per browser: appearance, sidebar width, dictation choice, drafts,
  the offline copy of chats (IndexedDB, wiped when the gateway signs out), notification and mute
  choices.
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

## Not on the web

The ⌥Space panel, the menu bar item, sharing from other apps, Built-in Tailscale and launch at login
have no web form. Dictation is the gateway's only (no on-device speech); Read Aloud uses the
browser's voices. Shortcuts the browser keeps for itself (⌘N, ⌘W, ⌘T, ⌘L…) get other keys; the
shortcut sheet lists the web's.

## Not verified

- The Tailscale sidecar end to end on a real tailnet (`Web/compose.yaml`).
- Web Push on Safari for iOS (needs a Home Screen app on a device).
- The plugin's Web Push against a real push service (FCM, Mozilla's, Apple's). Its encryption
  matches RFC 8291's example byte for byte, and a fake service on 127.0.0.1 opened what a Hermes
  0.23.6 gateway sent; no real browser has received one yet. Apple's service is the strictest about
  the VAPID `sub`, which is the repository's https URL so it names no one.
