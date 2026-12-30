`docs/agents/` holds what the code can't show; code is the source of truth.

Usual Bot is a Mac app (Electron) and an iPhone app (React Native) over one TypeScript brain.

## What Usual Bot won't compromise on

- **Easy to start.** A messenger for your Hermes Bots that also gets Hermes working: connecting, the plugin and updates. Models and keys are the main Bot's to set up. What it has no screen for, it asks the main Bot to do in its chat, and you see the message before it goes.
- **One brain.** What Usual Bot knows and does is written once, in TypeScript (`Web/src/model`), and both apps run it. Screens may differ between them; rules may not. A bug fixed in two places was fixed in the wrong place.
- **Electron and React Native first, Swift where they fall short.** Swift is for what they can't do, or couldn't do well enough when tried: a call with the iPhone locked, widgets, Siri, a notification's picture. Keep it thin, keep decisions out of it, and write down what fell short.
- **Steady.** Nothing on screen jumps. Typing and scrolling never wait for the gateway. A message someone wrote is never lost. A reply shows once it's fully written.
- **Private.** Tokens and conversations stay on the device and the user's own gateway. Reply shading in Labs sends replies elsewhere, so it's off until they turn it on, and says where they go. Push passes through Usual's relay sealed for each device, so the relay never reads it. The only thing counted is which versions are in use.
- **Plain.** Text in the app says what happened and what to do next.
- **Independent.** Usual Bot isn't affiliated with Nous Research, and says so.

## Ways to hurt yourself

1. **Writing to a real gateway.** Its agents, models and skills are the developer's real ones: a test message costs money, and Make Default changes an agent everywhere. Use the demo (`USUALBOT_DEMO=1`, or a `usualbot://look/…` link on the iPhone) or the fakes, and a real gateway only when the change depends on it and the developer agrees.
2. **Publishing without being asked.** `scripts/release.mjs` reaches every tester and every Mac, `pnpm publish-update` in `Mobile/` and a deploy of `Services/updates` every iPhone the next time it checks. Do one only when the developer asks for that one. A beta (`scripts/release.mjs beta`) reaches everybody who turned betas on and may update their gateway's plugin, and `--promote` everyone: each needs its own ask. `--check` and `--dry-run` send nothing.
3. **Cutting iPhones off from updates.** A change to a native file, a package with native code or `app.json` needs a new install, and iPhones on the build before it get no more screens until they have it. Say so in the pull request,
   which CI labels **new iPhone install**.
4. **Touching real credentials and chats.** Never print, commit or clear the saved sign-in. What a gateway sends and the offline copy hold real conversations. Signing keys stay outside the repository. Examples use `100.101.102.103` and `hermes.example.com`.
5. **Stopping the wrong process.** Stop only a PID you captured when you started it. The developer may be running the app.
6. **Renaming the CI job.** `name: build` is the required status check on `main`.

## Hit every surface

The likely defect is a change that works where you tested and is missing elsewhere. Before calling UI work done, walk this list and say which entries applied:

- **Both apps:** a change in `Web/src/model` reaches the Mac and the iPhone at once, so run both apps' checks. A new screen in one needs a decision about the other, even if it's "not here".
- **Places:** Mac window, iPhone, ⌥Space panel, menu bar, notifications, widgets.
- **Chats and rooms:** a feature in one usually has a decision to make in the other.
- **States:** light and dark, VoiceOver, offline and reconnecting, a reply running.
- **Demo:** new behaviour shows in `Web/src/demo` where it makes sense.
- **Reverse states:** a way in needs a way out and a way to see it.
- **Docs:** the matching guide and a changelog entry in the pull request's description, when users would notice. There's no changelog file: a release puts the entries in its notes on GitHub.

## How a change reaches people

| What changed | iPhone | Mac |
|---|---|---|
| Screens or the brain | A quick update to the installed app, without TestFlight | The next Mac version |
| Swift, a native package, `app.json` | A new TestFlight build | The next Mac version |
| The gateway plugin | The app updates it and restarts Hermes once no Bot is working | The same |

The Mac app is a download from GitHub Releases, signed and checked by Apple, and updates itself. The iPhone app is on TestFlight. A bad version of either can be stopped at `bot.usual.dev/versions`, and the apps on it go back.

**Releases are made from a laptop, by a developer with write access, or by their agent when they ask.** GitHub makes none, and nothing releases on a schedule. `scripts/release.mjs` takes everything merged since the last one, and sends the iPhone a quick update or a TestFlight build, whichever it needs: [Releasing](docs/guides/releasing.md). `beta` gives a version only to those who turned on **Get beta versions**, until it's promoted.

## Versions

- **Never type a version, anywhere.** A release works one out from what merged and gives it to the Mac app, the iPhone app and the plugin (`scripts/release-numbers.mjs`). In the code they stay `0.0.0`, and a build that needs its number asks `releaseNumbers()`. 1.0.0 comes only when the maintainer says so.
- **The plugin never drifts from the apps.** A release's apps install that release's exact plugin and update an older one by themselves. So a plugin change must also work with the release before it, as an iPhone and a Mac don't update at the same moment, and an app must work with the plugin before its own until the update is in.
- **Only a change that runs on the gateway may make a new plugin:** each one restarts everybody's Hermes. Its docs and tests don't count.

Why, and the traps: [decisions.md](docs/agents/decisions.md), "One number for every app and the plugin".

## Packages

Use a package when it saves real work, and one that's already here before a new one. Pin it to an exact version, and name each new one and why in the pull request. One with native code costs every iPhone a new install.

Both apps list every part they're made of with its license, by themselves on the Mac, and on the iPhone after `pnpm licences` in `Mobile/`. A license nobody has read yet stops the build: read it, then add it to `scripts/licences.mjs`.

## Verifying

- Many threads share one Mac, so check a little here and let GitHub do the rest. Run `scripts/check.sh quick` before you push: the types, and the tests your change could break. CI runs all of them, in about two minutes.
- **Build an app or start the Simulator only when the change needs it:** something native, or something you can't judge without seeing it. After native changes, run `scripts/check.sh mac` or `apps`: no pull request checks those.
- **One heavy build at a time.** The scripts wait for each other. Put `scripts/turn.sh` before any `xcodebuild`, `swift` or `expo run:ios --no-bundler` of your own, and start no Simulator while another is on.
- Run builds and tests under `taskpolicy -c utility`, as the scripts do: the developer's Hermes gateway shares this Mac, and a full-speed build stalls the app talking to it.
- To see a change in an app or take its picture, use the `test-usual-bot` skill.
- Fix a flaky test by finding the race; don't retry it. A logic bug gets a test that fails first, and a purely visual bug gets before and after screenshots instead of a test.

## Pull requests

- **Merge only when a developer asks for that pull request.** Open it, say when its checks pass, and leave it open. One request is one pull request, merged by squash.
- When you hand it over, say if it changes signing in or what a device keeps, how the apps update, or the gateway plugin. A mistake there locks people out, loses what they wrote, or keeps the fix from reaching them.
- Follow the template. State what you couldn't check, and end with the model and harness that did the work.
- Check each bot finding against the source. Fix the real ones, and dismiss the rest with a written reason.

## Knowledge index

- [overview.md](docs/agents/overview.md): the folders, who depends on whom, where to change what, shared conventions. Start here.
- [decisions.md](docs/agents/decisions.md): product and gateway decisions, and what isn't verified.
- [canonical-protocol.md](docs/agents/canonical-protocol.md): how the apps talk to a gateway.
- [mac.md](docs/agents/mac.md): the Electron app, its page and server, and its Swift parts.
- [iphone.md](docs/agents/iphone.md): the React Native app, its Swift parts and its traps.
- [known-issues.md](docs/agents/known-issues.md) and [improvement-ideas.md](docs/agents/improvement-ideas.md).

## Documentation

- **Where it goes:** solely about the Usual Bot software, here; anything else, the root Usual folder (private Usual Bot notes in its `docs/agents/usual-bot/`). This is a public repository: legal reviews, marketing, launch plans, private decisions and account records stay outside it. In a standalone clone, keep them outside the checkout.
- Most code changes need no change here. Before adding a paragraph, ask what a maintainer would get wrong without it. If the code answers that, leave it out.
- Keep decisions and their reasons, constraints across components, traps, and what hasn't been verified. Don't enumerate types, narrate control flow, catalog files or summarize pull requests.
- When a decision changes, rewrite or remove the text. Don't append. If code and docs disagree, fix the docs.
- A local reason the code can't show goes in a short comment beside it.
- Don't commit plans, research or scratch notes. A merged pull request is the record of the work.

## Operating protocol

- Start with `overview.md`, then read the `AGENTS.md` of the folder you're changing and that area's known issues.
- Record non-obvious bugs in `known-issues.md`, deferred improvements in `improvement-ideas.md`, and changed decisions in the file that holds them, in the same turn.
- Don't open an app or run browser tests unless asked. Keep changes focused, use YAGNI, and keep files below 500 lines where practical.
