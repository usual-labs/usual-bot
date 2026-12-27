# Usual Bot Mobile (an experiment)

An iPhone app in React Native, to try two things: how fast a change shows on the phone, and
whether a chat scrolls and types as well as the SwiftUI app's. It signs in to real gateways and
chats with their Bots; "Look at the Demo" doesn't. The SwiftUI apps stay the product, and nothing in
`App/` or `Packages/` depends on this.

It has no rooms, attachments, calls, push notifications, browser sign-in or vault answers yet. A chat
that waits for one of those says to open Usual Bot. "Test a Notification" (•••) posts one from the phone
itself, to try answering with the app closed.

## Working here

- `pnpm install`, then `pnpm ios` once to build and install the app (only again when a package with
  native code changes), then `pnpm start`: a saved file shows on the phone without a build.
- `pnpm check` runs types and the tests, which draw the screens without a phone. CI doesn't run it
  yet, so run it after changing `Web/src/model`, `Web/src/demo` or `Web/src/features/thread`.
- `pnpm ios` opens the app. Don't run it unless the developer asks.
- `pnpm publish-update` sends the screens as they are to phones that have the app
  ([Services/app-updates](../Services/app-updates/README.md)). A new package with native code, or a
  change to `app.json`, needs an install first: the app takes only screens made for its own build
  (`fingerprint.config.js`).

## Decisions

- **The logic is `Web/`'s own files**, not copies: models, demo, dates, which rows a chat shows. Only
  what's drawn is written here. Something both need goes in a file in `Web/` without React DOM or
  Radix in it (`outboxWords.ts`).
- **The phone talks to the gateway itself.** The web needs a server in between, because a page can't
  reach a gateway; an app can. So the server's sign-in code (`Web/server/gateway.ts`, `gateways.ts`,
  `cloud.ts`, `pkce.ts`) runs here as it is, and must not use anything of Node's: what's Node-only
  lives in files the phone never loads (`state.ts`, `desktop.ts`).
- **What a browser has and a phone doesn't is in `src/phone/`**, one file for each of the web's that it
  replaces. `standIns.js` lists them.
- **Sign-ins are in the Keychain; the offline copy is in Caches**, so neither is backed up.
- **Updates come from our own Worker, signed**, not from Expo's service: no account, no price per
  user, and only the key's owner can change the app.
- **It has its own bundle ID** (`labs.usual.UsualBot.trial`), so it installs beside Usual Bot.
- **`ios/` isn't committed.** `expo prebuild` makes it from `app.json`.
- **An answer typed on a notification is kept on the phone before anything is sent** (`answers.ts`), in
  the chat's outbox, because iOS may stop the app at any moment. One that doesn't go then goes the next
  time the app is open, under the same ID, so never twice.
- **An answer goes to the gateway before the roster and the other Bots' chats** (`GatewayModel.answerFirst`):
  the gateway takes one request at a time. With many Bots, the first real answer took 7.8 s, 7.3 of them after it had connected.
  The first one sent this way took 1.6 s (to another Bot).
- **The answers have a small native module of their own** (`modules/notification-answers`), because the
  app's code has to start with no window open. The phone notes when each step happened, without what
  was typed: the test's screen lists them, and `Documents/answers.json` has them for a Mac.
- **Screens and answers share one running app** (`runningApp` in `brain.ts`). A second one would be a second
  connection, writing the same files.
- **A swipe to the right replies to a message, so going back is a swipe from the edge** in a chat
  (`fullScreenGestureEnabled`): iOS 26's swipe back from anywhere would take the same movement.

## Traps

- **Expo starts the code as a window opens**, and iOS can start the app with none, for an answer. Started
  the usual way then, `expo-updates` stops the app ("Cannot find the current window"). `CodeWithoutWindow.swift` starts
  the updates and the code itself, and passes the updates' callback on if a window opened meanwhile.
- **iOS sends an `Origin` with a socket**, the gateway's own address, which the gateway may not accept.
  `GatewaySocket` sends an app's instead.
- **iOS gives several cookies as one header**, and React Native can't part them (`globals.ts`).
- **Hermes, its engine, lacks parts of the language Node has** (`Intl.ListFormat`, `toSorted`), and one
  used as a file loads stops the app at a black screen, with nothing in the tests to say so. `test/setup.js`
  takes them away from the tests; `src/phone/intl.ts` gives the app the ones the shared files use.
- **React Native has `window` but not `document`, `navigator.onLine` or `crypto`.** A check for
  `window` passes and the next line fails: shared code asks `@/lib/page` instead.
- **Three files say where `@/` and the rest point**: `metro.config.js`, `jest.config.js` and
  `tsconfig.json`; the files the phone replaces are in `standIns.js` and, again, `tsconfig.json`. Expo's own reading of `tsconfig.json` paths is off (`experiments.tsconfigPaths`),
  because it sent `react` to its types.
- **A package asked for from `Web/` comes from `Mobile/node_modules`**, or the app would hold two
  Reacts. A new package in the shared files has to be added here too, or stubbed (`src/stubs`).
- **Metro needs a plain name in `import()`.** Vite takes a computed one; the phone's bundle fails.
- **A wide table keeps every sideways swipe**, also at its start, where the SwiftUI app replies: the
  gesture library can't ask a native scroll view where it is. The words around it swipe.
- **A list row redraws only when `sameRow` says so** (`Message.tsx`): a new field on a row that
  changes what's drawn has to be compared there.

## Not verified

It has run on an iPhone 16 Pro (iOS 27.3, December 2026): signing in, a message, an approval and its reply
against the tests' fake gateway, the demo's chats on screen, and a published update arriving and
running at the next launch. Not checked by us: a real gateway,
how scrolling and the keyboard feel, pictures from a gateway, light mode, VoiceOver (it has no way to
reply to a Bot's message yet, only to yours). The swipe to reply has been driven by the tests, not by a finger.

Answering a notification with the app closed was driven on that iPhone in the background, by a build that
pretended the answer had arrived: with a window first, a window late and none, each sent in 0.5 to 2 s
to the fake gateway. Two real notifications have been answered with the app closed, on a real gateway, and
both arrived. Not checked: after a restart, or after the app was asleep for a long time. Whether
the phone was locked isn't recorded.
