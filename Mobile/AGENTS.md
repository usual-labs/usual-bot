# Usual Bot Mobile (an experiment)

An iPhone app in React Native, to try two things: how fast a change shows on the phone, and
whether a chat scrolls and types as well as the SwiftUI app's. Demo data only: it has no gateway,
sign-in or notifications. The SwiftUI apps stay the product, and nothing in `App/` or `Packages/`
depends on this.

## Working here

- `pnpm install`, then `pnpm ios` once to build and install the app (only again when a package with
  native code changes), then `pnpm start`: a saved file shows on the phone without a build.
- `pnpm check` runs types and the tests, which draw the screens without a phone. CI doesn't run it
  yet, so run it after changing `Web/src/model`, `Web/src/demo` or `Web/src/features/thread`.
- `pnpm ios` opens the app. Don't run it unless the developer asks.

## Decisions

- **The logic is `Web/`'s own files**, not copies: models, demo, dates, which rows a chat shows. Only
  what's drawn is written here. Something both need goes in a file in `Web/` without React DOM or
  Radix in it (`outboxWords.ts`).
- **It has its own bundle ID** (`labs.usual.UsualBot.trial`), so it installs beside Usual Bot.
- **`ios/` isn't committed.** `expo prebuild` makes it from `app.json`.

## Traps

- **Three files say where `@/` and the rest point**: `metro.config.js`, `jest.config.js` and
  `tsconfig.json`. Expo's own reading of `tsconfig.json` paths is off (`experiments.tsconfigPaths`),
  because it sent `react` to its types.
- **A package asked for from `Web/` comes from `Mobile/node_modules`**, or the app would hold two
  Reacts. A new package in the shared files has to be added here too, or stubbed (`src/stubs`).
- **Metro needs a plain name in `import()`.** Vite takes a computed one; the phone's bundle fails.
- **A list row redraws only when `sameRow` says so** (`Message.tsx`): a new field on a row that
  changes what's drawn has to be compared there.

## Not verified

Nothing here has run on a phone or in the Simulator yet: the app builds, its bundle builds, and the
tests draw it with the list, the Markdown and the keyboard replaced by stand-ins.
