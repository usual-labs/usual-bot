# Usual Bot: overview

Two apps over one TypeScript brain, a plugin that runs on the gateway, and two small services.

```
Mac app (Electron)                     iPhone app (React Native)
  Desktop/  window, menus, Dock,         Mobile/  screens, and the Swift that
  panel, lock, Swift helper              calls, Siri, widgets and push need
        │ shows                                │ runs
        ▼                                      ▼
  Web/src/features  the Mac's screens    Web/server's sign-in files
        │                                      │
        └──────────► Web/src/model ◄───────────┘
                 Web/src/gateway, Web/shared
                          │
                          ▼
     the person's own Hermes gateway, with Integrations/usual-bot on it
```

`Web/` keeps its name from when it was a website. It's the brain and the Mac's screens now, and
nothing in it is opened in a browser outside development and its tests.

## Where to change what

| Folder | What's there | Change it for |
|---|---|---|
| [Web/src/model](../../Web/AGENTS.md), `Web/src/gateway` | The brain: what Usual Bot knows and does, and how it talks to a gateway. Both apps run it | Any rule, any gateway method |
| `Web/src/features`, `Web/src/components` | The Mac's screens (React) | How the Mac app looks |
| `Web/server`, `Web/shared` | Signing in, keeping tokens, dialling gateways. On the Mac it's a small server inside the app; the iPhone runs its sign-in files as they are | Sign-in and tokens |
| `Web/src/demo` | Demo mode, for both apps | What the demo shows |
| [Desktop](../../Desktop/AGENTS.md) | The Mac app around the page: windows, menus, notifications, menu bar item, ⌥Space panel, app lock, updates. `helper/` and `extensions/` are its Swift | What a page can't do on a Mac. See [mac.md](mac.md) |
| [Mobile](../../Mobile/AGENTS.md) | The iPhone's screens (React Native). `modules/` and `native/` are its Swift | How the iPhone app looks, and what only iOS can do. See [iphone.md](iphone.md) |
| [Integrations/usual-bot](../../Integrations/usual-bot/README.md) | The Hermes plugin: push, a Bot's browser and terminal, chat context. Python, installed on the gateway | What has to run on the gateway |
| [Services/push-relay](../../Services/push-relay/README.md) | `push.usual.dev`: passes sealed notifications to Apple. A Cloudflare Worker, deployed by hand | How a push reaches Apple |
| [Services/updates](../../Services/updates/README.md) | `bot.usual.dev`: which version an app should be on, the iPhone's new screens, and the page that stops a version. A Cloudflare Worker, deployed by hand | How updates reach the apps |
| `scripts/` | Checks, release numbers, the release, licenses, the changelog | |
| `design/` | Artwork and where it came from | |

## Rules between the folders

- **`Web/src/model` draws nothing.** No React DOM, no Radix, no `window` without asking `@/lib/page` first:
  the iPhone runs it. What both need from a file that also draws moves to a file of its own.
- **`Web/server`'s sign-in files use nothing of Node's** (`gateway.ts`, `gateways.ts`, `cloud.ts`, `pkce.ts`,
  `address.ts`), for the same reason.
- **`Web/` doesn't know Electron.** What only the Mac app has is behind `isDesktop` and one bridge
  (`Web/shared/desktop.ts`, `desktopMac.ts`, `desktopSpeech.ts`).
- **`Mobile/` and `Desktop/` never import each other.**
- **A plugin change works with the release before it**, and an app with the plugin before its own.

## Conventions

- **Files under 500 lines**, comments that say why, exact package versions.
- **Changelog entries live in pull requests**, under `## Changelog`. When every pull request added to one
  list in `CHANGELOG.md`, each merge left the others in conflict. Don't bring that back, and don't reach
  for `merge=union`: GitHub ignores it when it merges.
- **The app's icon is our own drawing** of the Hermes character (`design/avatars/2026-10-24-hermes/`, with its
  prompt and source). Copies of Nous Research's official icon were never committed and must stay out.
- **The Swift apps that came before** are in every release before 0.24.0 (`git show v0.15.9:App/…`), for
  reading why something was done.
