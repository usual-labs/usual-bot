# Usual Bot's gateway plugin

A Hermes plugin with what Usual Bot needs from your gateway:

- **Push.** Tells your iPhones, through Usual's push relay, when a Bot replies, messages you or needs
  you, even when Usual Bot is closed. A Mac isn't sent any: its app shows alerts itself while it's open,
  also with its window closed.
- **Phone access.** Wakes your iPhone when a Bot uses one of Hermes Mobile's phone tools, so
  Usual Bot answers it even when it's closed.
- **A Bot's browser.** Lets you watch a Bot's browser live, while it runs headless on your gateway.
- **A shell.** Opens a shell on your gateway's computer in a Bot's terminal drawer on the Mac.
- **Where the Bot is.** Tells a Bot, in the chats Usual Bot opened, that it's talking through
  Usual Bot and what shows there.
- **Secrets.** Lets a Bot ask you for an API key or a token in a masked field, in the chats Usual
  Bot opened, instead of in a message.

It does nothing for chats you have in a terminal, the Hermes app or anywhere else.

## Install

In Usual Bot, open **Settings › Plugins** on a Mac, or your gateway's page in Settings and then
**Plugins** on an iPhone, and choose **Install**. Your
main Bot gets a message asking for it, which you see first. It installs one copy, in the main Bot (the default profile's `plugins/usual-bot`), and every other Bot's
`plugins/usual-bot` becomes a link to it, turned on there. Update changes that one copy, and a Bot
you make in the app afterwards gets a link. Hermes 1.0.3 and later load an update into the running
gateway, but the app still asks you to restart Hermes afterwards, and the plugin's row says so until
it has restarted: a live reload once left the plugin's routes calling code the gateway didn't have. A folder by that name that isn't this plugin is left
alone.

Each release of the apps installs the exact plugin it was made with. Where the plugin was installed or
updated that way, a newer app also updates it by itself, with that restart, when no Bot is working.
Nobody types the plugin's number: a release writes it into `plugin.yaml`, `__init__.py` and
`dashboard/manifest.json` (`scripts/release-numbers.mjs`).

Or, where your gateway runs:

```sh
git clone https://github.com/usual-labs/usual-bot
sh usual-bot/Integrations/install-usual-bot.sh
```

Then restart your gateway (`hermes gateway restart`), and its dashboard if you run one. The script
copies the plugin into the default profile and links every other profile to it; running it again
after adding a profile links that one too, and turns older copies into links.
It also removes `usual-push` and `usual-browser`, the two plugins this one replaces; your devices and
settings stay.

The app links profiles with `POST /api/plugins/usual-bot/links`, answered only in the default
profile. It answers `{"ok", "profiles": [{"name", "result"}]}`, each `result` one of `linked`,
`kept` (already a link to the main copy), `relinked` (a dangling or wrong link), `replaced` (an
older copy), `foreign` (a folder by that name that isn't this plugin, left alone) or `failed`. Only the
code is shared: what the plugin writes stays where it was, in each profile's home, and your devices
in the Hermes root's `usual-push/`.

## Push

Each notification is sealed on your gateway for one device, with a key only that device and your
gateway have. Usual's push relay ([`Services/push-relay`](../../Services/push-relay/README.md)) and
Apple pass it on without being able to read it. The relay knows only where to reach each device.

Sign in to your gateway in Usual Bot. Each iPhone adds itself, so there's nothing to fill in. Under
**Settings › Notifications** on the iPhone you'll see **This iPhone: Gets notifications** and a
**Send Test** button. Both apps set each Bot's and room's level there.

What it sends:

- A reply or message from a Bot, and a room member's reply. What a Bot says on the way to its
  reply ("On it, looking now") notifies too, but only on the device you're using, or the one you
  used last; while that's the Mac, no iPhone hears it.
- When a Bot asks for approval, asks a question or wants the sudo password, and on Hermes 0.23.4
  or later when it asks to unlock your password manager, for a one-time code or to save a login.
  Passwords and your answers never reach the plugin. On Hermes 0.23.4 or later, once you've
  answered, or the question times out or is withdrawn, the notification goes away on every device
  that showed it, and devices still waiting their turn don't get it. From 0.18.0, an approval's
  notification says whether it can be allowed once, and a question's carries its choices when
  there are four or fewer (none with previews off), so you can answer from the notification.

Helpers, routines and other platforms stay quiet, and so does the reply to a prompt Hermes sends
itself (a goal's next step), a Bot's reply to another Bot's message (it goes back to that Bot,
whose own report to you notifies you; an approval or question in it still does), and a Bot you've
hidden, in Usual Bot or the Hermes app, except in rooms. The reply to a widget's button notifies
like any other. A chat you're reading on any device, a Mac included, is quiet on all of them. Everything
else goes first to the iPhone you're using, or the one you used last, and 20 seconds later to every other
one, unless you've read that chat by then. While you use the Mac app they all wait
those 20 seconds, as the Mac tells you itself. Opening a
chat on one device takes down what your other devices show about it, with a silent push that names
nothing outside its seal. With previews off on a device, its notifications say only who needs you.

To hear from a routine, set its **Send results to** to **This chat**. Its output then lands in the
Bot's chat, the Bot replies there, and that reply notifies you. Don't have a Bot load this plugin's
files to send its own notifications: they're private and change between versions.

Each Bot and room has a level, the same on every device: **All**, **Only When It Needs Me** (the
"needs you" pushes above, and a run that failed) or **Nothing**, and can be muted for a while or
until it's turned back on. The plugin skips what they leave out for every device, and checks again
before your other devices hear 20 seconds later. Usual Bot sets them with
`PUT /api/plugins/usual-bot/alerts/<chat>` (`{"level": "all" | "needs_you" | "none", "muted",
"until"}`, `until` in seconds since 1970, the chat a profile's name or `room:<id>`), and reads them in
`GET /api/plugins/usual-bot/settings` under `alerts`. A test notification always goes.

Settings are in `~/.hermes/usual-push/`, readable only by your user: each device's choices and the
two keys it gave your gateway, and each chat's level and mute. Signing out of Usual Bot removes that
device.

A device signed in to two gateways gives each one its own ID, which the plugin seals into every
notification, so the app can tell your gateways' `default` Bots apart and switch to the right
gateway when you tap.

## Phone access

Hermes Mobile, Nous's phone connector, gives Bots tools that read your iPhone's Calendar,
Reminders, Contacts and location. It wakes Nous's own app through Nous's relay, which can't reach
Usual Bot. So from 0.20.0, when a Bot calls one of those tools (`mobile_*`, except `mobile_devices`
and `mobile_request_result`), this plugin sends a silent push through Usual's relay to each device
that gave that Bot Phone access. Usual Bot opens and answers the Bot's request. The push is sealed
like the others and names only that Bot. Each device is woken at most once every 10 seconds per Bot.

Usual Bot turns it on per Bot with `PUT /api/plugins/usual-bot/devices/<id>?profile=<Bot>` and
`{"phone": true | false}`, and reads it back as that device's `phone`. A device that never sent it
has no Phone access.

## Push to a browser

The plugin (0.21.0 and later) can also notify a browser, for a web page that signs it up. Neither
Usual Bot app does. Each browser signs up as a device beside your iPhones, and the plugin sends it Web
Push itself, straight to that browser's push service (Google's, Mozilla's, Apple's…). Usual's relay isn't involved. Each
notification is encrypted for that one browser (`aes128gcm`, RFC 8291) and signed with your
gateway's own key (VAPID, RFC 8292), so the push service can't read it and no one else can push to
that browser.

Who hears it:

- A browser you're using (its tab open and in front) is like any device you're using: it hears
  first, and your other devices 20 seconds later unless you've read the chat by then.
- A browser you aren't using hears only when no iPhone is signed up to this gateway, unless
  you chose **Always** for that browser. Then it waits its turn like your other devices.
- A chat open in a browser quiets every device, as on a Mac.

Browsers don't allow silent pushes, so reading a chat elsewhere can't take a browser's notification
down. The page does that itself: its service worker closes a chat's notifications when that chat is
on screen. A browser's push service answering that the subscription is gone (404 or 410) makes the
plugin forget that browser; one asking it to slow down (429) gets nothing for as long as it says
(`Retry-After`, a minute if it doesn't, an hour at most).

The key browsers subscribe with is made once, in `~/.hermes/usual-push/vapid.json`, readable only
by your user. Deleting it makes a new one, and every browser has to subscribe again.

### Routes for a web page

Under `/api/plugins/usual-bot`, behind the gateway's sign-in, like the app's:

- `GET /web-push` answers `{"key": "<base64url>"}`: the gateway's public key (65 bytes, P-256), to
  pass as `applicationServerKey` to `pushManager.subscribe({userVisibleOnly: true, …})`. A 404 means
  a plugin older than 0.21.0. The key doesn't change; a subscription made with another key
  (`subscription.options.applicationServerKey`) has to be dropped and made again.
- `PUT /devices/<id>` signs a browser up, or changes it. The page makes `<id>` once (a random UUID)
  and keeps it for that browser and gateway. The body:

  ```json
  {
    "platform": "web",
    "name": "Firefox on Linux",
    "subscription": {"endpoint": "https://…", "keys": {"p256dh": "…", "auth": "…"}},
    "gateway": "<the page's own ID for this gateway>",
    "always": false,
    "message": true, "needs_you": true, "previews": true, "sound": true,
    "muted": ["forge", "room:abc"]
  }
  ```

  `subscription` is `PushSubscription.toJSON()` as is (its `expirationTime` is ignored) and is
  needed the first time; every other field is optional, and a field left out stays as it was, so a
  later PUT can carry one choice alone. `always` starts off. Send the subscription again on every
  load: browsers renew it, and the plugin forgets a browser whose subscription ended. Answers `200`
  with the device as `/settings` lists it, or `400 {"detail": "…"}` for an endpoint that isn't
  `https://`, keys that aren't a P-256 point and a 16-byte secret, or relay keys in the same body.
- `GET /settings` answers `{"version": "0.23.0", "devices": [...], "restart_owed": false, "process":
  "…"}`; find yours by `id`. `restart_owed` is true after the plugin's code changed under the running
  Hermes, until it restarts; `process` changes with each restart (0.22.0 and later). Any route can
  answer `409 {"detail": "Restart Hermes to finish the update."}` if it calls plugin code whose file
  changed after it loaded; any other failure is a `500`, with the traceback in Hermes's log. A browser's
  entry has `platform`, `name`, `gateway`, `always`, `message`, `needs_you`, `previews`, `sound` and
  `muted`, never its subscription.
- `DELETE /devices/<id>` answers `{"ok": true}`. Send it when the browser signs out of that gateway
  or turns notifications off.
- `PUT /presence` with `{"device": "<id>", "chat": "<chat>" | null, "active": true | false,
  "names": {"forge": "Forge", "room:abc": "Design"}}`, as the apps send it. `chat` is the
  chat on screen while the tab is in front, else `null`; `active` is true while the tab is in front
  and you've used it in the last minute. A chat sent with `active: false` isn't read: it holds no
  push and takes down no notification on other devices (0.21.1 and later). Send it every few seconds while either holds (the plugin
  forgets after 15 seconds), and once when both stop. `names` is how notifications title each chat;
  send it when it changes, or leave it out.
- `POST /test` with `{"device": "<id>"}` sends this browser a test notification. Answers
  `{"ok": true}`, `404` when the gateway no longer knows the browser, or `502` when its push
  service didn't take it.

### What a browser is sent

The service worker's `push` event gets JSON (`event.data.json()`):

| Field | |
|---|---|
| `title` | The chat's name (`names`), "<name> needs you", or "Usual Bot" for the test. |
| `body` | A reply's first line, up to 140 characters, a room member's prefixed with their name. A question or approval keeps up to 240 characters. With previews off, "New message. Open Usual Bot to read it." or "Open Usual Bot to answer." |
| `kind` | `message`, `needs_you` or `test`. |
| `chat` | The chat to open: a Bot's profile name (`default`, `forge`) for its Bot Chat, or `room:<room ID>`. Not in the test. |
| `tag` | `<gateway>/<chat>`, or `<chat>` without a `gateway`. Use it as the notification's `tag` (with `renotify: true`), so a chat's new notification replaces its last. Not in the test. |
| `gateway` | The ID the page gave when it signed up, when it gave one. |
| `sound` | The browser's sound choice: `silent: !sound`. |
| `sent_at` | When the gateway sent it, in seconds since 1970. Not in the test. |
| `interim` | `true` for what a Bot says before its reply. |
| `prompt` | The prompt a "needs you" is about. |
| `ask` | What the notification can answer without opening the page, as for the apps: `{"kind": "approval", "allows_once": true}`, or `{"kind": "question", "choices": [...]}` (no choices: answer in the page). |

It's at most 4 KB encrypted, as every push service takes: a name too long for that is cut, and the
preview is dropped.

## A Bot's browser

For Bots that browse with your real browser profile (`browser.use_real_profile`), so they're
signed in where you are. Watch only for now: nothing you do in the view reaches the browser.

Before such a Bot uses its browser, the plugin keeps these Chrome flags in its
`browser.chromium_args`:

- **`--window-size`**: a desktop-size window whose page is 1440 pixels wide. The browser copies your
  tab layout from your profile, and vertical tabs take a strip beside the page, so the window is
  widened by that strip: none for tabs along the top, the width you dragged them to when expanded
  (240 by default), 56 when collapsed.
- **`--user-agent`**: your browser's own user agent without the "HeadlessChrome" that sites such as
  Cloudflare block. Its version follows the browser you have installed, so an update never leaves
  it behind.
- **`--disable-blink-features=AutomationControlled`**: `navigator.webdriver` stays false, as in a
  browser you run yourself.
- **`--screen-info`**: a 1920×1080 screen instead of headless 800×600.

A flag you set yourself wins: if `chromium_args` already has your own `--user-agent`, say, the plugin
leaves it and adds only the others. The flags it wrote are listed in `<profile>/usual-browser/flags.json`,
so it can tell them from yours. It takes them back out when real-profile browsing or headless mode is
turned off, and leaves the flags of a Bot that doesn't browse with your real profile alone.

Changes apply the next time the Bot's browser starts. A browser that's already running keeps the
flags it started with.

The dashboard serves:

- `GET /api/plugins/usual-bot/status?bot=<profile>` returns `available` (the Bot browses with your
  real profile, headless) and `browser` (its browser is open now).
- `WS /api/plugins/usual-bot/feed?bot=<profile>&ticket=<from POST /api/auth/ws-ticket>` streams
  the page. It takes optional `format=jpeg|png` (default jpeg), `quality=1..100` (default 90) and
  `density=1|2` (default 1).
  Binary messages are frames at the page's full size. Text messages are
  `{"type":"state","state":"waiting"|"live"}` and `{"type":"tab","url","title"}`. The view follows
  the tab the Bot opens, and waits when the Bot's browser isn't running.

  The Bot often works in a tab it opened in the background, which Chrome doesn't paint. While you
  watch one, the plugin takes a throwaway screenshot of it twice a second so it paints, without
  bringing it to the front. The page sees itself become visible for that moment.

  Chrome's screencast sends the page at its size in CSS pixels whatever the density, so at
  `density=2` the plugin uses it only to see that the page changed, and then sends a screenshot
  drawn at twice the pixels, at most four a second. The page's `devicePixelRatio`, and the
  screenshots the Bot takes, stay at 1.

There's a test page in the dashboard at `/usual-bot`.

On macOS, a gateway running as a background service can't read your browser's own folder unless it
has Full Disk Access. Hermes then reuses the copy it made last time, and the plugin reads the tab
layout from that copy. The feed checks sign-in with the dashboard's own WebSocket check, the same
one Hermes' bundled Kanban plugin uses. It isn't a public Hermes API, so a Hermes update could
change it.

## A shell

Usual Bot's terminal drawer on the Mac (⌘J) opens a shell here, on the gateway's computer:

- It runs as the gateway's user, as a login shell (`$SHELL -l`), in the folder the Bot runs its
  commands in (`terminal.cwd`, or the gateway's own folder when that's `.`), with `HERMES_HOME` set
  to the Bot's profile. The gateway's environment stays out of it, its API keys included: only
  `PATH`, the locale and the time zone carry over, and your login profile sets up the rest.
- Only for a Bot whose commands run on this computer (`terminal.backend: local`, Hermes's default). A
  Bot sandboxed in Docker, SSH, Modal or anywhere else runs its commands where a shell here can't
  reach, so it gets none.
- Closing the drawer's connection hangs up the shell (SIGHUP to its process group), as closing a
  Terminal window does.

Anyone signed in to your gateway can open one. They could already have a Bot run any command, so it
adds no access, but it's a direct way in: keep your gateway on Tailscale or behind HTTPS.

Routes, behind the dashboard's sign-in:

- `GET /api/plugins/usual-bot/terminal/status?bot=<profile>` answers
  `{"available", "backend", "user", "host", "cwd"}`.
- `WS /api/plugins/usual-bot/terminal?bot=<profile>&ticket=<from POST /api/auth/ws-ticket>`, with
  optional `cols` and `rows`. Every message is binary and starts with a tag byte: `0` and bytes are
  the shell's output, or what you typed; `1` and JSON is `{"type":"ready","user","host","cwd"}` and
  `{"type":"exit","code"}` from the plugin, or `{"type":"resize","cols","rows"}` from the app. Close
  codes: 4401 not signed in, 4404 no such Bot, 4409 the Bot is sandboxed.

## Where the Bot is

Usual Bot's chats reach Hermes the way its terminal UI's do, so a Bot is told it's in a terminal,
where files it sends print as text. In a chat Usual Bot opened, the plugin adds a note to the first
message: that the Bot is talking through Usual Bot, which isn't Hermes's official app; how to write
in a messenger (a few short sentences with the answer first, a short line before long work, no
report sections, unless the Bot's own instructions set another voice); and what shows there
(Markdown, files with `MEDIA:` lines, and widgets). Every later message you send gets one line
repeating the voice, and that the short line before long work holds whatever voice the Bot's own
instructions set. The text is in [`context.py`](context.py). It says nothing about you or your
device.

Every later turn you start gets one line at its end, reminding the Bot to reply like a text: in a
long chat, a note far back counts for less than the replies written since. Room turns get that
line too.

Hermes keeps the note with that message, so the plugin adds it once per chat, and again only when
the chat no longer has it, as after compressing the chat. Routines' results and other Bots'
messages posted in the chat get it too, because they're turns in it. Rooms don't get the note.

A turn another Bot started also gets a short note, every time: the message is from that Bot, not
you, and the final reply goes back to it, so the Bot writes it to that Bot and keeps it short. For a
message that wants no reply, the note says to finish quietly. Usual Bot folds these exchanges away.

The app tells the plugin which chats it opened with `PUT /api/plugins/usual-bot/chats/<session ID>`.
The list is in `~/.hermes/usual-push/chats.json`; a chat nobody has used in 30 days drops off it. A
Bot Chat you also open in the Hermes app is the same chat, so its Bot hears about Usual Bot there
too.

## Secrets

The plugin gives Bots a `request_secret` tool. A Bot calls it with the variable's name (such as
`TRADINGHUB_BOT_TOKEN`), a short heading and an optional line on where to get it. Usual Bot shows a
masked card; what you type goes to Hermes, which saves it in the profile's `.env` the way it saves a
key a skill asks for. The Bot hears only whether it was saved or skipped, never the value. Saving
to a name that's already set replaces it.

Hermes lists a plugin's tools in every app, so other apps' Bots see the tool too. It works only in
the chats Usual Bot opened, and anywhere else tells the Bot to have you add the key yourself.
While it waits, a closed Usual Bot gets a "needs you" notification, which says only that the Bot
asks for a secret.

The tool hands the request to the prompt Hermes's skills use. That isn't a public Hermes API, so a
Hermes update could change it; the tool then tells the Bot it can't ask, rather than failing.
