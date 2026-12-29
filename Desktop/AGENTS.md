# Desktop: the Mac app

Electron around `Web/`'s page and server. Why it's built this way, and its traps:
[docs/agents/mac.md](../docs/agents/mac.md). The screens are `Web/`'s ([Web/AGENTS.md](../Web/AGENTS.md)): change them
there, behind `isDesktop` when only the app needs it.

## Where things go

| Path | What |
|---|---|
| `src/` | The app's own process: windows, menus, permissions, the lock, updates. `mac/` is the panel, menu bar item, notifications and the rest of macOS |
| `src/preload.cts` | The only door between a page and the app |
| `helper/` | A small Swift program for what Electron can't do: Touch ID, dictation, screen pictures, keys held down |
| `extensions/` | The share sheet, the widget and Shortcuts, which macOS takes only in Swift |
| `scripts/` | Running, packaging, signing, the disk image, publishing an update, pictures |

## Working here

- `pnpm install`, then `USUALBOT_DEMO=1 pnpm dev` builds and opens the app in demo mode, with a data folder of its own.
  `USUALBOT_DEMO=1 pnpm live` takes its screens from Vite: a saved file in `Web/src` shows without a build.
  A change to `Web/server` or `src/` needs a restart.
- **An agent opens no visible window, and no real gateway, unless the developer asks.** `pnpm smoke` runs the app hidden,
  in the demo, and `pnpm pictures` takes the guides' pictures of it the same way (`USUALBOT_DESKTOP_HIDDEN`).
- `pnpm check` (types, lint, unit tests). `pnpm helper:test` tests the Swift helper; they ask macOS for nothing.
  `scripts/check.sh mac` in the repository's root builds the extensions as well.
- `pnpm package` makes `release/Usual Bot-darwin-arm64/Usual Bot.app`, signed with the certificate `USUALBOT_DESKTOP_SIGN`
  names, else for this Mac only. `pnpm publish-update <app> --here` offers it to this Mac alone, as an update.
- Code that tests should reach goes in a file without `electron` imports.
- The files the extensions share with the app are listed in mac.md: change both sides together.
