# Contributing to Usual Bot

Thanks for helping. Bugs, polish, accessibility, translations and Hermes protocol support are all
welcome, and so are good bug reports.

Usual Bot aims to be easy to start: a messenger for your Hermes Bots that also gets Hermes
working. It has screens for the setup most people need (connecting, models and keys, its plugin,
updates, routines, MCP servers and Bots) and asks the main Bot to do the rest in
its chat, so a change that adds a screen for another Hermes setting is unlikely to be merged. If
you're unsure whether an idea fits, open a feature request first and we'll talk it through before
you write code.

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

Coding agents are welcome here. We judge a pull request by its problem, scope and evidence, not by
who or what wrote it. Agents start from `AGENTS.md`.

## Ways to help

- **Report a bug** with the bug report form. Include the app version, your Hermes version, Mac or
  iPhone, what you did and the exact message you saw.
- **Suggest a feature** with the feature request form. Say what you're trying to do, not only the
  solution.
- **Fix something.** Issues labelled `good first issue` are small and well described. Comment on
  one before you start so two people don't do the same work.
- **Improve the docs.** The guides in [docs/guides](docs/guides) should match what the app does;
  if they don't, that's a bug.

## Getting set up

You need a Mac with **Node 24 or newer**, **pnpm** and **Xcode 27 or newer** (`.xcode-version` has the exact one). Most work
is in TypeScript; Xcode builds the small parts in Swift.

```sh
git clone https://github.com/usual-labs/usual-bot.git
cd usual-bot
(cd Web && pnpm install)
(cd Desktop && pnpm install)
(cd Mobile && pnpm install)
```

**The Mac app**, in the demo, where nothing is sent anywhere:

```sh
cd Desktop
USUALBOT_DEMO=1 pnpm live
```

Its screens come from your checkout: save a file in `Web/src` and the open window shows it. Leave out `USUALBOT_DEMO=1` to
use your own gateway.

**The iPhone app**, in the Simulator:

```sh
cd Mobile
pnpm ios      # builds and opens it; again only after a change to something native
pnpm start    # after that: a saved file shows without a build
```

Choose **Look at the Demo** on its first screen, or sign in to your gateway. To run it on your own iPhone, it needs a bundle
ID of your own: change `labs.usual.UsualBot` in `Mobile/app.json` and `Mobile/native`, run
`pnpm exec expo prebuild --clean`, and pick your team in Xcode. Don't commit that. Such a copy gets no push:
Usual's relay serves only Usual's app.

Before changing code, read the [architecture guide](docs/guides/architecture.md), then the `AGENTS.md` of the folder you're
touching:

| Folder | What it owns |
| --- | --- |
| [`Web/`](Web/AGENTS.md) | The brain both apps run, and the Mac's screens |
| [`Desktop/`](Desktop/AGENTS.md) | The Mac app around them |
| [`Mobile/`](Mobile/AGENTS.md) | The iPhone app |
| [`Integrations/usual-bot`](Integrations/usual-bot/README.md) | The Hermes plugin, in Python |
| [`Services/`](Services/updates/README.md) | The updates and the push relay |

The [notes in docs/agents](docs/agents/overview.md) hold what the code can't show: reasons, traps and
[known issues](docs/agents/known-issues.md). When you hit something non-obvious, or a recorded decision changes, update them
in the same pull request. Most changes don't need that.

## Making a change

- **Work on a branch** from `main`, named for the change, for example `fix-reconnect-loop`.
- **Agree on scope first.** A feature or a change in behaviour needs a maintainer's agreement on
  an issue before you build it. A small fix for an obvious bug doesn't; say why in the pull request.
- **Solve one problem per pull request.** Include the code, tests and docs that problem needs.
  Unrelated clean-ups and second fixes go in their own.
- **Write it once.** A rule goes in `Web/src/model`, where both apps get it. A bug fixed in two places was fixed in the
  wrong place.
- **TypeScript first.** Swift only for what Electron or React Native can't do, or couldn't do well enough when tried, and
  as thin as it goes.
- **Test the logic.** The tests drive a scripted gateway, so most of what a gateway does can be tested without one.
  - Logic, data and protocol bugs get a test that failed before the fix. Purely visual bugs get
    before and after screenshots instead.
  - Test behaviour that can break. Leave out what types guarantee, copy text and trivial wiring.
  - Extend an existing test before adding one, and test at one layer: the lowest that fails.
  - Wait for the thing itself, not a fixed time, and don't assert on elapsed time: a loaded machine is slow.
    Fix a flaky test by finding the race.
- **Show it in the demo.** New features should appear in `Web/src/demo` so reviewers can see
  them without a gateway.
- **Match the surrounding code.** Comments explain why, in plain
  sentences. Keep files focused; split one that grows past about 500 lines.
- **Think before adding a package.** Pin it to an exact version, and say in the pull request what it saves. One with native
  code means every iPhone needs a new install. Its license is checked by itself, and one nobody has read yet
  stops the build (`scripts/licences.mjs`).
- **Write UI text plainly.** Say what happened and what to do next, in short sentences, without
  jargon. "Can't reach the gateway. Check that Tailscale is on." beats "Connection error (-1004)".
  [Writing text in Usual Bot](docs/guides/writing.md) has the rules and examples.
- **Mind accessibility.** Icon buttons need labels, and colours come from the theme (`Web/src/styles.css`,
  `Mobile/src/theme.ts`) so dark mode and contrast stay right.

### Commit messages

Write the subject as what the change does, in the imperative and in plain words: "Keep background
results after a reconnect", not "fix bug". Add a body when the reason isn't obvious from the diff.

## Before you open a pull request

Run the checks:

```sh
scripts/check.sh
```

`scripts/check.sh quick` is for while you work: the types, and the tests your change could break. `--fast` leaves out only the
browser tests and the Mac's Swift. `types`, `tests`,
`phone`, `screens`, `rest` and `mac` run one part, one at a time, and `apps` builds both apps, for after a change to anything
native. Builds wait for each other (`scripts/turn.sh`), so several checkouts can work at once. On your Mac it runs at a low priority, so a Hermes gateway on the same Mac keeps
up. `USUALBOT_FULL_SPEED=1 scripts/check.sh` doesn't hold back.

In the pull request, explain the problem, the change, and what you ran and saw. "Tests pass" alone
doesn't show that the change works. Say what you couldn't check, such as a device or a real gateway.
For UI changes, add before and after screenshots of the Mac and the iPhone (the demo is fine), in
light and dark mode if colours changed. Attach them to the pull request rather than committing them.

If people using the app would notice the change, write its changelog entry in the pull request's
**Changelog** section, and update the matching guide. The next release puts the entry in its notes on
[GitHub](https://github.com/usual-labs/usual-bot/releases).

Changes to workflows, signing, scripts, sign-in and tokens get a maintainer's review
(`.github/CODEOWNERS`). CI runs on a pull request from a fork once a maintainer approves the run. A pull request is
checked on Linux only, and only by the checks its files could break, so anything in Swift is checked by you, with
`scripts/check.sh mac`, until it's on `main`. A change to the iPhone app's native parts gets the label **new iPhone install**. If we close
a pull request, we'll name the reason, point to what supports it, and say how to address it. Meeting this guide makes a pull
request ready for review; it doesn't guarantee a merge.

## Releases

Developers with write access release both apps with one command, on their own Mac. See [Releasing](docs/guides/releasing.md).

## Debug switches

**The Mac app** reads these when it starts:

| Variable | What it does |
| --- | --- |
| `USUALBOT_DEMO=1` | The demo: made-up Bots, its own data, never connects. A message gets a scripted reply. |
| `USUALBOT_DESKTOP_DATA=<folder>` | Another data folder altogether, so it can run beside the real one. |
| `USUALBOT_DESKTOP_HIDDEN=1` | The window never shows or takes focus, and nothing notifies. `painting` still draws, for pictures and measuring. |
| `USUALBOT_GUIDES=<branch>` | With `pnpm live`: Bots are sent to the guides in `docs/bots` on that pushed branch, to try a change to one. |
| `USUALBOT_DESKTOP_PAGE=<address>` | Takes its screens from another server on this Mac. `pnpm live` sets it. |

**The demo's page**, with `USUALBOT_DEMO=1 pnpm dev` in `Web/` and the address it prints, takes these after the address, such as
`/?demo-link-down`:

| Switch | What it shows |
| --- | --- |
| `demo-link-down`, `demo-no-network` | The gateway gone for a minute, with or without a network |
| `demo-welcome`, `demo-youre-in`, `demo-first-bot` | The first screen, the one after signing in, and a first Bot |
| `demo-no-model` | A Hermes that can't reply yet |
| `demo-plugin-update` | An older Usual Bot plugin on the gateway |
| `demo-plugin=<state>` | One state of the plugin: `missing`, `broken`, `restart`… (`DemoPluginState`) |
| `demo-alert`, `demo-alert=message`, `demo-alert=result` | A notification |
| `demo-sandbox` | A Bot that works in Docker |

**The iPhone app**, in a build you made, opens the demo at a place as it starts, from a link:
`usualbot://look/forge?at=profile&theme=dark` (`Mobile/src/demo/look.ts` has the rest).

## Pictures

The README and user guide use [Stageshow](https://benji.org/stageshow) illustrations of the demo Bots in
[docs/media](docs/media). For reference screenshots of the Mac app, run `pnpm pictures <folder>` in
`Desktop/`. It runs the demo without showing a window.

## The log

Both apps note what happens and how long it takes: starting, connecting, opening a chat, sending, a reply, freezes. It's
written to disk only while **Record diagnostics** is on in Settings, and says no chat, file or person by name.

## Keep private things out

- **What a gateway sends holds real conversations.** Never commit a recording. To turn one into a test
  fixture, cut it down to what the test needs and replace names, messages, IDs and paths
  with made-up ones, as in `Web/tests/fixtures/gateway`.
- Never commit tokens, real gateway addresses, or screenshots of real chats. Examples use
  `100.101.102.103` and `hermes.example.com`.
- Avatar design sources stay out of git except the files `.gitignore` allows; the app ships
  smaller copies in `Web/artwork/Avatars`.

## Reporting a security issue

Please don't open a public issue for anything that could expose someone's gateway, tokens or
conversations. Follow [SECURITY.md](SECURITY.md) instead.

## License

By contributing, you agree that your contributions are licensed under the
[Apache License 2.0](LICENSE).
