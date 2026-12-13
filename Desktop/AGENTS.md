# Usual Bot Desktop (an experiment)

The web client in an Electron window on the Mac. Why and how, and its traps:
[docs/agents/desktop.md](../docs/agents/desktop.md). The page and its server are `Web/`'s
([Web/AGENTS.md](../Web/AGENTS.md)): change them there, behind `isDesktop` when only the app needs it.

## Working here

- `pnpm install`, then `pnpm dev` (builds `Web/` and the app, then opens it). `USUALBOT_DEMO=1 pnpm dev`
  opens demo mode with its own data folder.
- `pnpm check` (types, lint, unit tests) runs in CI with the web client. `pnpm smoke` opens the
  app hidden, in demo mode, and stays out of CI. `pnpm package` makes
  `release/Usual Bot Desktop-darwin-arm64/Usual Bot Desktop.app`, signed ad hoc and verified.
- Don't open the app in a visible window, or with a real gateway, unless the developer asks: use
  `pnpm smoke` (`USUALBOT_DESKTOP_HIDDEN=1` keeps the window from showing or taking focus).
- New code that tests should reach goes in a module without `electron` imports.
- Pin every package to an exact version, and name new ones and why in the pull request.
