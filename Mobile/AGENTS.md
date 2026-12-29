# Mobile: the iPhone app

React Native and Expo over `Web/`'s brain. Decisions, traps and what nobody has checked:
[docs/agents/iphone.md](../docs/agents/iphone.md). Read its traps before you touch anything native, the network or how
the app starts.

## Where things go

| Path | What |
|---|---|
| `src/<area>/` | The screens. `kit/` has what settings-like pages are built from: `Group`, `Row`, `Toggle`, opened with `openSheet`, `openPage` or `usePages().push` |
| `src/phone/` | What a page has and a phone doesn't, one file for each of `Web/`'s it replaces (`standIns.js` lists them) |
| `src/outside/`, `src/push/`, `answers.ts` | Siri, the share sheet, notifications, and answering one with the app closed |
| `src/moving/` | Bringing over what the Swift app before 0.24.0 kept |
| `modules/` | Our Swift, one folder for each thing React Native can't do |
| `native/`, `plugins/native.js` | Siri's actions, the share sheet, the notification extension and the widgets, and what puts them in the Xcode project |
| `ios/` | Made by Expo, not committed. Never edit it |

Rules, words for a state, anything a chat knows: in `Web/src/model`, where the Mac gets it too.

## Working here

- `pnpm install`, then `pnpm ios` once to build and open it in the Simulator (again only when something native changes),
  then `pnpm start`: a saved file shows without a build. **An agent runs `pnpm ios` only when the developer asks.**
- `pnpm check` runs the types and the tests, which draw the screens without a phone. Run it after a change in
  `Web/src/model` or `Web/src/demo` too.
- `usualbot://look/<chat>?at=<place>&item=<n>&down=<points>&theme=<light|dark>&words=<draft>` opens the demo at a place as the
  app starts (`src/demo/look.ts`), to photograph a screen without a tap. Only in a developer's build, or one made with
  `EXPO_PUBLIC_LOOK=1`. An app that's open already must be closed first.
- A new package: ask first whether it has native code. That, a file in `modules/`, `native/` or `plugins/`, and `app.json`
  each need a new install, and phones without it get no more screens. Say so in the pull request, and run `pnpm licences`.
- `pnpm publish-update` sends the screens to every iPhone. Only when the developer asks for it.
