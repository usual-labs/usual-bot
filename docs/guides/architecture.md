# Architecture

How Usual Bot is put together, for anyone about to change it. For one part's details, traps and reasons, read
its `AGENTS.md` and the [notes in docs/agents](../agents/overview.md).

## The big picture

```
Mac app (Electron)                          iPhone app (React Native)
  Desktop/        windows, menus, panel       Mobile/   screens
  Web/src/features  screens (React)             │
        │                                       │
        └────────────►  Web/src/model  ◄────────┘
                   the brain: chats, rooms, the list,
                   routines, notifications, calls…
                                │
                         Web/src/gateway
                   the connection and its protocol
                                │  HTTPS: sign-in, routines, files
                                │  WebSocket /api/ws: everything said in chats
                                ▼
                 Hermes gateway's Webapp (:9120)
```

- **`Web/src/model` is the brain.** What Usual Bot knows and does is written there once, in TypeScript, and both apps
  run it. It draws nothing.
- **The screens are separate.** The Mac's are React pages (`Web/src/features`), the iPhone's are React Native
  (`Mobile/src`). They read the brain's state and call its methods, and never talk to the gateway themselves.
- **`Desktop/` is the app around the Mac's page:** windows, menus, notifications, the menu bar item, the ⌥Space panel, the
  lock and updates.
- **Swift does what Electron and React Native can't:** the share sheet, widgets, Shortcuts and Siri, an iPhone call with
  the screen locked, Touch ID, dictation on the device. Each piece is small and decides nothing.

**Why the Mac app has a server inside.** A gateway refuses web pages from elsewhere, and a page can't keep a
secret. So the app runs a small server (`Web/server`) for its own windows only: it signs in, holds the tokens, and
passes the page's calls and sockets on. The iPhone app isn't a page, so it runs the same sign-in code itself.

## Talking to Hermes

Usual Bot speaks the same protocol as the official Hermes desktop app, to the gateway's own web
listener, the **Webapp** (default port 9120). It doesn't use the OpenAI-compatible API server, which has
no profile list, no per-profile chat and no rooms, nor the older dashboard's socket.

**Sign-in** (`Web/server`). The app runs Hermes's sign-in for apps: a PKCE challenge, the gateway's
`/auth/native/authorize`, and a code. With a password the server does all of it. Other providers need the gateway's
own page, which ends on a `127.0.0.1` address where nothing listens: the iPhone's web view catches that address,
and on the Mac you paste it. The code becomes an access token
and a refresh token, which changes each time it's used: the new one is saved before the new access token is used.

**Connection** (`Web/src/gateway`). `GatewayLink` opens `/api/ws` with a single-use ticket, waits for `gateway.ready`
and declares what the app can do. It matches answers to calls and splits what comes into events and
questions from the gateway (approvals, secrets, sudo passwords). When it drops, it reconnects by itself, waiting
longer each time, and re-attaches the open chats.

**One protocol, translated.** The Webapp speaks Hermes's **canonical** session protocol. The brain was written for the
older dashboard's shapes, so `canonical.ts` and `channel.ts` translate between the two. Canonical fences each session:
calls carry the session's profile, its `revision` and `execution_generation`, which move on every turn and edit. It's
also what lets routines and other Bots post into an open Bot Chat.
[canonical-protocol.md](../agents/canonical-protocol.md) has all of it.

**Chats** (`model/chat`). Each contact is a Hermes profile; its chat is the profile's hidden
"Bot Chat" session, found or created exactly like the official app does (and never duplicated:
if the lookup fails, the app stops rather than creating a second one). `ChatThread` resumes that
session, sends with `prompt.submit`, and applies events (`message.*`, `tool.*`,
`reasoning.*`) to the transcript. A reply shows once it's fully written. After a short drop, missed events are replayed
with `session.events.since`.

**Rooms** (`model/rooms`). `RoomThread` reads `groups.log` after the last event it has, then
`groups.state`. Where the gateway pushes `groups.changed`, that starts the read and the open room asks only every 30
seconds as a backstop; otherwise it asks every 2 seconds while on screen.

**Voice** (`model/voice`). A call uses the device's own speech, the gateway's speech services, or Hermes's GPT-Live, which
runs in a small hidden page (`Web/artwork/live-call.html`) with the key staying on the gateway. When the voice hands
a request to Hermes, it becomes an ordinary turn in the chat.

**The plugin** (`Integrations/usual-bot`) runs on the gateway for what has to happen there: push, a Bot's browser and
terminal, and settings every device shares. The apps install and update it.

## Notifications

On the iPhone, the gateway's plugin seals each notification with a key only that phone and the gateway have.
[Usual's relay](../../Services/push-relay/README.md) passes it to Apple without being able to read it, and the
notification extension opens it on the phone. The Mac shows its own while the app runs, window or no window.

## Where things are kept

| | Mac | iPhone |
| --- | --- | --- |
| Sign-ins | One file, sealed with a key in the Keychain | The Keychain |
| Recent chats, to open at once and read offline | The page's own database, in the app's folder | A file for each gateway, in Caches |
| Drafts and messages not sent yet | The page's storage, in the app's folder | One file, left out of backups |

The Mac's folder is `~/Library/Application Support/Usual Bot`. Conversations themselves live on the gateway. Signing
out deletes what the app keeps of that gateway.

## Updates

Both apps ask [our update service](../../Services/updates/README.md) at `bot.usual.dev`. The Mac app downloads its next version from
GitHub Releases. The iPhone app takes new screens and logic by itself, signed, and needs TestFlight only when something
native changed. Whoever turns on **Get beta versions** gets some versions before everyone else. A bad version of either can be stopped, and the apps on it go back.

## Demo mode

`USUALBOT_DEMO=1` on the Mac, or **Look at the Demo** on the iPhone, fills the brain with made-up Bots,
chats, a room, routines, skills and models (`Web/src/demo`). It never connects. Pictures and UI checks use it. When you add a
feature, add it to the demo so others can see it without a gateway.

## Tests

- **The brain** (`Web/tests`) runs against a scripted gateway: tests answer the app's calls and push
  events, so whole flows (sign-in, attach, reply, approve, reconnect) run without a real one. The recordings in
  `Web/tests/fixtures/gateway` are trimmed and anonymised.
- **The iPhone's screens** (`Mobile/test`) are drawn and pressed without a phone, over the same scripted gateway.
- **The Mac app's own process** (`Desktop/test`), the Swift helper, the plugin, the services and the release scripts have
  their own.
- `scripts/check.sh` runs all of it. On GitHub each part is a job of its own, and a pull request runs those its files could
  break (`scripts/ci-jobs.mjs`).

## Where to make a change

| You want to… | Change it in |
| --- | --- |
| Support a new gateway method or event | `Web/src/gateway` and `Web/src/model`, with a test |
| Change what the app does or knows | `Web/src/model`: both apps get it |
| Change how the Mac app looks | `Web/src/features` |
| Change how the iPhone app looks | `Mobile/src` |
| Change sign-in or tokens | `Web/server`, which both apps run |
| Add something only a Mac can do | `Desktop/src`, and a line in the bridge (`Web/shared/desktop.ts`) |
| Add something only an iPhone can do | `Mobile/modules` |

[known-issues.md](../agents/known-issues.md) is worth a look before you touch the screens.
