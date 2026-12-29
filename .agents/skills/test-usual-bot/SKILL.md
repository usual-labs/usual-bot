---
name: test-usual-bot
description: See a Usual Bot change working in the real app, on the Mac or in the iOS Simulator, using the made-up demo Bots. Use to verify UI or behaviour after a change, or to take screenshots.
---

# Test Usual Bot

Use the demo. It shows made-up Bots, chats, a room, an approval and routines, and never connects.
Use a real gateway only when the change depends on gateway behaviour and the developer agrees: its
Bots, models and skills are real, and a message costs money.

Never take the developer's screen, keyboard or pointer: nothing here shows a window on the Mac.

## Mac

From `Desktop/`, after `pnpm install` here and in `Web/`:

- **Pictures:** `pnpm pictures <folder>` takes the guides' pictures of the hidden app. For another screen, write a script in
  your own temporary folder with `scripts/launch.mjs`, as `scripts/pictures.mjs` does: `launch('painting')` starts the demo
  hidden, with its own data, and `connect` drives its page. Quit the app you started, and only that.
- **The whole app:** `pnpm smoke` starts it hidden and checks that it lists the demo's Bots, opens a chat and costs little when idle.
  Run it when the developer asks, or after a change to `Desktop/src`.
- **In front of the developer,** only when they ask: `USUALBOT_DEMO=1 pnpm live`.

The demo's own switches, such as a gateway that's gone or a missing plugin, are in `CONTRIBUTING.md` under Debug switches.

## iPhone

Use your harness's device tools if it has them, so the developer can watch, and the Simulator, not their phone.

1. Build for the Simulator with the look links on, from `Mobile/`:

   ```sh
   pnpm exec expo prebuild --platform ios
   cd ios
   LANG=en_US.UTF-8 CI=1 EXPO_PUBLIC_LOOK=1 ../../scripts/turn.sh taskpolicy -c utility xcodebuild build -quiet -workspace UsualBot.xcworkspace \
     -scheme UsualBot -configuration Release -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
     -derivedDataPath <your temporary folder> ARCHS=arm64 ONLY_ACTIVE_ARCH=NO CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO
   ```
2. Install it, then open a place in the demo with a link, with the app closed first:
   `usualbot://look/forge?at=profile&theme=dark`. `src/demo/look.ts` lists the places.
3. Take the screenshot with the device tool.

Stop only the simulator you started, and don't start one while another is on: threads share the Mac.

## On the developer's own Mac and iPhone

Only when they ask, such as "put the latest on my Mac and phone". It's their real gateway, so send nothing yourself. From a
checkout of your own at the newest `main` (or the branch they name), after `pnpm install` in `Web/`, `Desktop/` and `Mobile/`:

- **iPhone:** say so first, as it closes the app. It takes the TestFlight version's place and keeps its sign-in, until they
  install that again. The phone has to be unlocked, and near the Mac or on a cable (`xcrun devicectl list devices`).

  ```sh
  cd Mobile && CI=1 LANG=en_US.UTF-8 pnpm exec expo prebuild --platform ios --clean && cd ios
  LANG=en_US.UTF-8 ../../scripts/turn.sh taskpolicy -c utility xcodebuild build -quiet -workspace UsualBot.xcworkspace -scheme UsualBot \
    -configuration Release -destination 'generic/platform=iOS' -derivedDataPath <your temporary folder> \
    -allowProvisioningUpdates DEVELOPMENT_TEAM=<the team's ID> CODE_SIGN_STYLE=Automatic
  xcrun devicectl device install app --device <its ID> <your temporary folder>/Build/Products/Release-iphoneos/UsualBot.app
  ```
- **Mac:** they quit their own Usual Bot first, as both use the same data. Then `pnpm live` in `Desktop/`.
- **Then say what to look at,** from what merged since the last release:
  `scripts/changelog.sh --since "$(git describe --tags --abbrev=0 --match 'v[0-9]*')"`.

## What to look at

Walk the surfaces in `AGENTS.md` and say which applied. Screenshot the state that proves the change,
in light and dark if colours changed. Upload pull request evidence to GitHub; don't commit it.

## What this can't show

- Anything that needs a live chat: changing how hard a Bot thinks, a real reply's timing.
- Speech in the Simulator, which has no speech model, and calls with the phone locked.
- Notifications on the Mac: the hidden app shows none, and macOS refuses them from a build that isn't signed.
- Real push, Health, alarms and Siri: only on a phone with a signed build.
