# Usual Bot Desktop (an experiment)

The web client in an Electron window on the Mac. Why and how, and its traps:
[docs/agents/desktop.md](../docs/agents/desktop.md). The page and its server are `Web/`'s
([Web/AGENTS.md](../Web/AGENTS.md)): change them there, behind `isDesktop` when only the app needs it.

## Working here

- `pnpm install`, then `pnpm dev` (builds `Web/` and the app, then opens it). `USUALBOT_DEMO=1 pnpm dev`
  opens demo mode with its own data folder.
- `pnpm live` opens the app with its screens from Vite: a saved file in `Web/src` shows in the window
  without a build. View › Load Screens From switches a running app between its own screens and a
  server's. A change to `Web/server` or `Desktop/src` still needs a restart.
- `pnpm check` (types, lint, unit tests) runs in CI with the web client. `pnpm smoke` opens the
  app hidden, in demo mode, and stays out of CI. `pnpm package` makes
  `release/Usual Bot-darwin-arm64/Usual Bot.app`, signed with the certificate
  `USUALBOT_DESKTOP_SIGN` names, else ad hoc, and verified.
- `helper/` (SwiftPM) and `extensions/` (an Xcode project) are the Swift that Electron can't replace.
  `pnpm helper:test` runs the helper's tests, which ask macOS for nothing.
- `pnpm publish-update --here` offers a packaged build to this Mac only, as an update ([Services/updates](../Services/updates/README.md)).
- Don't open the app in a visible window, or with a real gateway, unless the developer asks: use
  `pnpm smoke` (`USUALBOT_DESKTOP_HIDDEN=1` keeps the window from showing or taking focus).
- New code that tests should reach goes in a module without `electron` imports.
- The extensions build without signing or opening anything: `xcodebuild` as `scripts/native.mjs` runs
  it. The files they share with the app are in docs/agents/desktop.md; change both sides together.
- Pin every package to an exact version, and name new ones and why in the pull request.
