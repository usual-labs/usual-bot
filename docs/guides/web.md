# Usual Bot for the web

Usual Bot for the web is the same Usual Bot, in a browser: for Windows, Linux, Android, a computer
that isn't yours, or anyone who'd rather not install an app. It has the Mac app's features and
talks to the same Hermes gateway, so your chats, rooms and routines are the same everywhere.

There's no Usual Bot website to sign in to. You run it yourself, next to your gateway or anywhere
that can reach it, from a Docker image.

## How it works

```
your browser ──► Usual Bot for the web (your server) ──► your Hermes gateway
```

A browser can't talk to a Hermes gateway directly: the gateway refuses other websites, and its
sign-in for apps only returns to the device itself. So a small server sits in between. It signs in
to your gateway, keeps the sign-in, and passes the page's messages to the gateway and back. The
chats themselves run in your browser, as they do in the Mac app.

**There's no login of its own.** Whoever can open the page can use your gateways: chat with your
Bots, approve what they run and open their terminals. Keep it where only you can reach it. The
setup below puts it on your tailnet; if you put it anywhere else, put your own sign-in in front of
it (a proxy with single sign-on, for example).

## What's not on the web

The ⌥Space Quick Message panel, the menu bar, Built-in Tailscale and starting at login are Mac or
iPhone only. Sharing from other apps works only into the installed app, where the browser offers it
(Chrome on Android, mainly). Dictation uses your gateway's speech-to-text, since a browser has no
private on-device dictation. A few keyboard shortcuts the browser keeps for itself have other keys
on the web, such as ⌥⌘F for Find in Chat (⌘F stays the browser's); press ? (or ⌃⌘/, Ctrl+Alt+/ on
Windows and Linux) to see them. Report a Problem can't add a screenshot, and forgets what it
recorded when you reload the page.

Push to talk works only while Usual Bot's page is in front, with Right ⌥, ⌘ or ⌃ (Right Alt or Ctrl
on Windows and Linux); set it in Settings › General. Adding a picture of your screen asks the
browser each time. Scan, on a phone, takes a photo without finding the page's edges. A voice note
recorded on the web shows in the Mac and iPhone apps as an audio file, with its transcript.

## What you need

- **A computer that runs Docker** and stays on: a home server, a NAS, a small VPS, or the Mac or
  PC your gateway runs on.
- **Your Hermes gateway**, with its Webapp on and a sign-in set up, as in
  [Getting started](getting-started.md#2-get-your-gateway-ready). The server, not your browser,
  must be able to reach it.
- **For the setup below, a [Tailscale](https://tailscale.com) account**, with MagicDNS and HTTPS
  certificates turned on in the admin console (DNS page). The free plan is enough.

## Run it on your tailnet

This is the recommended setup. The container joins your tailnet as its own device, `usual-bot`,
and is reachable only there, over `https`. It can also reach a gateway on your tailnet.

1. Make an auth key in Tailscale's admin console (Settings › Keys). A one-off key is enough; tag
   it if your access rules use tags.
2. Get the two files the setup needs: `Web/compose.yaml` and `Web/tailscale/serve.json` from this
   repository, in the same layout:

   ```sh
   mkdir -p usual-bot/tailscale && cd usual-bot
   curl -fsSLO https://raw.githubusercontent.com/usual-labs/usual-bot/main/Web/compose.yaml
   curl -fsSL -o tailscale/serve.json https://raw.githubusercontent.com/usual-labs/usual-bot/main/Web/tailscale/serve.json
   ```

3. Start it:

   ```sh
   TS_AUTHKEY=tskey-auth-… docker compose up -d
   ```

4. Open `https://usual-bot.<your-tailnet>.ts.net` on any device on your tailnet. The first visit
   can take a minute while Tailscale gets the certificate.

## Sign in to your gateway

1. Enter your gateway's address as the server reaches it, with its port: for example
   `http://100.101.102.103:9120` for a gateway on your tailnet, or `https://hermes.example.com`.
   Plain `http` works only for private and tailnet addresses. Without `http://` or `https://`, a
   private or tailnet IP address, a one-word machine name or a `.local` name gets `http`, and
   other names `https`, as in the apps.
   A gateway behind a proxy at a path (`https://example.com/hermes`) can't be added here, though
   the apps take one: give it a name or a port of its own.
2. **Username and password:** sign in right there.
   **Single sign-on (OIDC) or Nous:** open the gateway's sign-in page from the link the page shows
   and sign in. Your browser then lands on a `http://127.0.0.1…` address that doesn't load. Copy
   that address and paste it into Usual Bot within two minutes.

The sign-in stays on the server, shared by every browser you open the page in, and renews itself.
You can add a second gateway in Settings, as on the Mac.

## Notifications

1. Install the Usual Bot plugin on your gateway: notifications need version 0.21.0 or later.
   Settings › Plugins installs or updates it for every Bot. From the release that says so when you install it, Usual Bot
   then keeps the plugin up to date by itself and restarts Hermes when no Bot is working.
2. In each browser you want them in, open Settings › Notifications, click **Turn On
   Notifications** and allow them. **Send Test** checks the whole way. On an iPhone or iPad, first
   add the page to your Home Screen (Share › Add to Home Screen) and open it from there: Safari only
   sends notifications to Home Screen apps.

Each browser joins the same notifications as your Mac and iPhone: the device you're using hears
first, the others 20 seconds later unless you've read the chat. A browser with no Usual Bot tab
open is notified only when you have no Mac or iPhone signed up, so you don't hear everything twice.
To be notified in a browser anyway, turn on **Always notify this browser** in Settings ›
Notifications.

While a Usual Bot tab is in front, what a Bot says in another chat shows inside the page. To choose
what a Bot or a room alerts you about, pick **All**, **Only When It Needs Me** or **Nothing** under
**Bots and rooms** in Settings › Notifications, or mute it for a while. With plugin 0.17.0 or later
the choice is the same on all your devices; with an older one it's this browser's.

In Chrome and Edge, a notification that asks for your OK has **Allow once** and **Don't allow**, and
a question with one or two choices shows them as buttons. Usual Bot opens a tab to give your answer
if none is open. Other browsers show no buttons: click the notification to answer in the chat.

Browsers need `https` (or `localhost`) for notifications and the microphone, which the tailnet
setup gives you. On plain `http`, alerts show only while the tab is open.

To use Usual Bot as an app of its own, with the unread count on its icon, choose **Install Usual
Bot** in Settings › General (Chrome and Edge), or add it to your Home Screen on an iPhone or iPad.

## Updates

The page tells you when a newer version is out. To update:

```sh
docker compose pull && docker compose up -d
```

Your gateways and sign-ins are kept in the `usual-bot-data` volume. A browser tab still open from
before the update says **Reload to use the new version**.

Images are published with each TestFlight build as `ghcr.io/usual-labs/usual-bot-web`: `:latest`
and the build number (`:202612060217`), and each release as its version (`:0.7.0`). Pin a version
if you'd rather update by hand.

## Other ways to run it

Without Tailscale, run the image on its own and put your own `https` and sign-in in front:

```sh
docker run -d --name usual-bot -p 127.0.0.1:8080:8080 -v usual-bot-data:/data \
  -e USUALBOT_HOSTS=bot.example.com ghcr.io/usual-labs/usual-bot-web:latest
```

The server answers only at IP addresses, `localhost`, `*.ts.net` names and the names in
`USUALBOT_HOSTS`, which stops other websites from reaching it through your browser.

| Setting | What it does |
| --- | --- |
| `PORT` | The port the server listens on. Default `8080`. |
| `HOST` | The address it listens on. The image listens on all of them; the tailnet setup uses `127.0.0.1`, inside the container's own network. |
| `USUALBOT_HOSTS` | Extra host names the page may be opened at, comma-separated. |
| `USUALBOT_ALLOWED_GATEWAYS` | Only these gateway addresses can be added, Hermes Cloud machines included, comma-separated. Empty allows any. |
| `USUALBOT_UPDATES` | `1` in official images: check for a newer image every six hours. `0` turns it off. |
| `USUALBOT_DATA` | Where the server keeps its file. `/data` in the image. |

## Your data

The server keeps one file in its volume, `/data/state.json`: your gateways, their sign-ins, and the
sidebar sections and pinned chats shared by your browsers. It's readable only by the server's
user, but not encrypted: treat the volume like a password store. Removing a gateway in the page
deletes its sign-in. Passwords you add to a Bot's Vault pass through the server on their way to the
gateway; it doesn't keep them.

When a reply links to a post on X, your server asks X for the post and its pictures, so X sees the
server's address, not your browser's. To stop it, turn off **Show posts from X** in Settings.

Each browser keeps its own appearance, drafts, notification choices, pinned messages, snoozed chats
and an offline copy of your chats, so you can read them while the gateway is away. Signing out of a
gateway removes them. Each chat's notifications are kept on your gateway, so every device sees them.

## Build it yourself

```sh
git clone https://github.com/usual-labs/usual-bot.git
cd usual-bot
docker build -f Web/Dockerfile -t usual-bot-web .
```

Images you build don't check for updates. To work on it, see [Web/AGENTS.md](../../Web/AGENTS.md):
`cd Web && pnpm install && USUALBOT_DEMO=1 pnpm dev` opens a made-up team of Bots at
`http://localhost:5173` without a gateway.

## When something's wrong

- **"This server isn't set up to be opened at …"**: add that host name to `USUALBOT_HOSTS`.
- **Can't reach the gateway:** the address must work from the server. With the tailnet setup,
  check the `usual-bot` device can reach the gateway's device in your access rules.
- **Too many sign-in attempts:** the gateway allows ten password attempts a minute, and sees all of
  them coming from your server. Wait a minute.
- **No notifications:** check the plugin is 0.21.0 or later (Settings › Notifications), that the
  browser allows them, and on iPhone that you opened the Home Screen app, not Safari.

The [troubleshooting guide](troubleshooting.md) covers gateway messages, which are the same as in
the apps.
