# Contributing to Usual Bot

Thanks for helping. Bugs, polish, accessibility, translations and Hermes protocol support are all
welcome, and so are good bug reports.

Usual Bot aims to be easy to start: a messenger for your Hermes Bots that also gets Hermes
working. It has screens for the setup most people need (connecting, models and keys, messaging
apps, its plugin, updates, routines, MCP servers and Bots) and asks the main Bot to do the rest in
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

1. Install **Xcode 27 or newer**. CI builds with the version in `.xcode-version`, and
   `scripts/check.sh` warns when yours differs.
2. Clone the repository and `open UsualBot.xcodeproj`.
3. Pick the **UsualBot** scheme and a Mac or iPhone simulator, and Run.
4. No gateway? Set `USUALBOT_DEMO=1` in the scheme's environment for a made-up team of agents
   ([how](docs/guides/getting-started.md#look-around-first-with-the-demo)).

To run on your own device or sign Mac builds, copy `Config/Local.xcconfig.example` to
`Config/Local.xcconfig` and set your team ID and a bundle prefix you own. The file is gitignored.

Before changing code, read the [architecture guide](docs/guides/architecture.md), then the
`AGENTS.md` and `docs/agents/` notes of the package you're touching:

| Package | What it owns |
| --- | --- |
| `Packages/HermesKit` | Sign-in, the WebSocket and JSON-RPC, and the app's state (`AppModel`, chats, rooms, routines). Apple frameworks only, no UI. |
| `Packages/UsualUI` | The SwiftUI screens, shared by Mac and iPhone. |
| `Packages/Tailnet` | Built-in Tailscale on iPhone (a wrapper around TailscaleKit). |
| `App/` | The app target: sign-in presenters, the ⌥Space panel, the menu bar item, notifications. |

Those notes describe how each part works, its conventions and its known issues. Platform quirks
that have caught us before (the macOS 26 sidebar, the window toolbar, lazy scroll views, text
selection) are in `Packages/UsualUI/docs/agents/07-known-issues.md`. When you hit something
non-obvious, or a recorded decision changes, update the notes in the same pull
request. Most changes don't need that: the notes hold what the code can't show.

To lint Swift files before each commit, turn on the repository's hook once:

```sh
git config core.hooksPath .githooks
```

## Making a change

- **Work on a branch** from `main`, named for the change, for example `fix-reconnect-loop`.
- **Agree on scope first.** A feature or a change in behaviour needs a maintainer's agreement on
  an issue before you build it. A small fix for an obvious bug doesn't; say why in the pull request.
- **Solve one problem per pull request.** Include the code, tests and docs that problem needs.
  Unrelated clean-ups and second fixes go in their own.
- **Test the logic.** HermesKit's tests drive a scripted fake socket and HTTP transport
  (`Tests/HermesKitTests/Fakes.swift`), so most gateway flows can be tested without a gateway.
  - Logic, data and protocol bugs get a test that failed before the fix. Purely visual bugs get
    before and after screenshots instead.
  - Test behaviour that can break. Leave out what types guarantee, copy text and trivial wiring.
  - Extend an existing test before adding one, and test at one layer: the lowest that fails.
  - Wait for the event with `waitUntil`, not a fixed sleep. A sleep with a real reason needs a
    `// sleep-ok: <why>` comment on the line above; CI rejects one without it.
  - Don't assert on elapsed wall-clock time: on a loaded runner a test waits seconds for the main
    thread, so check the order things happened in and test a time rule with an injected clock. A
    test that hosts a window says what it costs (windows, rows laid out, real waits) and shares one
    window or a small fixture where the behaviour allows. To reproduce a slow runner, hold the main
    thread with `USUALUI_TEST_MAIN_LOAD` (asleep, so it costs no CPU): the developer's gateway
    shares the Mac.
  - A wait has no count of tries and no deadline of its own (a number of tries around a sleep is
    a deadline too): it waits for its condition (UsualUI's `poll`), and the suite's `.timeLimit` ends a
    hang. A wait that never sleeps, such as a continuation, ends when the test is cancelled.
- **Show it in the demo.** New features should appear in `AppModel.demo()` so reviewers can see
  them without a gateway.
- **Match the surrounding code.** `swift format` settles layout. Comments explain why, in plain
  sentences. Keep files focused; split one that grows past about 500 lines.
- **Write UI text plainly.** Say what happened and what to do next, in short sentences, without
  jargon. "Can't reach the gateway. Check that Tailscale is on." beats "Connection error (-1004)".
  [Writing text in Usual Bot](docs/guides/writing.md) has the rules and examples.
- **Mind accessibility.** Icon buttons need accessibility labels, and colours come from `Theme` so
  dark mode and contrast stay right.

### Commit messages

Write the subject as what the change does, in the imperative and in plain words: "Keep background
results after a reconnect", not "fix bug". Add a body when the reason isn't obvious from the diff.

## Before you open a pull request

Run the same checks as CI, including both app builds:

```sh
scripts/check.sh
```

`scripts/check.sh --fast` skips the builds while you work, and the trackpad event tests unless the
swipe's sources differ from `origin/main` (the list is in the script). `scripts/check.sh events`
runs only those tests, one process each, as a step of CI does. On your Mac it and
`scripts/testflight.sh` run at Utility priority, so a Hermes gateway on the same Mac keeps up with
the app while they build. `USUALBOT_FULL_SPEED=1 scripts/check.sh` runs at the usual priority.

In the pull request, explain the problem, the change, and what you ran and saw. "Tests pass" alone
doesn't show that the change works. Say what you couldn't check, such as a device or a real gateway.
For UI changes, add before and after screenshots of the Mac and the iPhone (the demo is fine), in
light and dark mode if colours changed. Attach them to the pull request rather than committing them.

If people using the app would notice the change, write its changelog entry in the pull request's
**Changelog** section, and update the matching guide. Don't edit `CHANGELOG.md`: the entries are
gathered into it at each release, so that open pull requests never conflict over it.

Changes to workflows, signing, scripts, sign-in and tokens get a maintainer's review
(`.github/CODEOWNERS`). CI runs on a pull request from a fork once a maintainer approves the run.
A pull request shows only the Linux checks (what changed, and the web client and its image): the
macOS lint, tests and builds run only after it merges, on main, so run `scripts/check.sh` yourself
first; it is the only macOS check before the merge. If we close a pull request, we'll name the
reason, point to what supports it, and say how to address it. Meeting this guide makes a pull
request ready for review; it doesn't guarantee a merge.

## Releases

Maintainers ship builds of the Mac and iPhone apps through TestFlight. See
[Releasing](docs/guides/releasing.md).

## Debug switches

Debug builds read these environment variables:

| Variable | What it does |
| --- | --- |
| `USUALBOT_DEMO=1` or the `--demo` launch argument | Shows made-up agents instead of signing in. Never connects; a message gets a scripted reply. |
| `USUALBOT_DEMO_SHARE=1` or `--demo-share`, with the demo | Lets what you share from other apps go into the demo's chats. Without it the demo leaves the shared folder to your real sign-in. Needs a build with the App Group: the Simulator, or one signed for a team. |
| `--demo-link-down` or `--demo-no-network`, with the demo | Shows the demo as a bad network would: the link down for a minute, with or without a network. The chat's name says so, the strip above the message box shows, and the iPhone chat list has its pill. Nothing else changes, as nothing connects. |
| `--demo-tailnet`, with the demo | Opens Find your Hermes, as Add Gateway does, listing two made-up machines (mac-mini, home-server) on iPhone, or a made-up Hermes on this Mac. Connect says the demo doesn't connect; Cancel goes back. With `--demo-first-run`, choose I use Hermes to see them, and Connect enters the demo. |
| `--demo-update`, with the demo | Below the chat list, offers a made-up Usual Bot 0.7.0. Update opens a made-up TestFlight page; Later hides it, and Settings › About still offers it. Asks nothing. |
| `--demo-updated`, with the demo | Shows the one-time tip after an update ("Updated to 0.6.0."). Show Me opens TestFlight; the close button hides it. With `--demo-update` too, the newer build's banner wins until Later. Asks nothing. |
| `--demo-long-chat` | Runs the demo with long, uneven chats (tool lines, lists, tables and code included) and a room to check scrolling, app switching and reflow. Never connects. |
| `-demo-times YES` | Runs the demo with every Mac chat showing each message's time, as a two-finger swipe to the left does, for screenshots. Give it a value, or put it last: like any `-name`, it takes the argument after it as its value. |
| `--demo-quotes`, with the demo | Leaves two quotes waiting in the open chat's message box (`-selectedContact`, or Forge), one with a reply to it. |
| `--demo-first-run` | Runs the demo signed out, on the Welcome screen. On the Mac a made-up "Hermes is on this Mac" card shows, and Get Hermes keeps looking. Any sign-in enters the demo. Never connects. |
| `--demo-youre-in`, with the demo | Opens on "You're in", as after a gateway's first sign-in. It asks for Simple or Advanced only while neither is stored. |
| `USUALBOT_DEMO_PLUGIN_UPDATE=1`, with the demo | The gateway has an older Usual Bot plugin: the Mac sidebar's Needs You list offers Update and the Plugins sheet does too. |
| `--demo-needs-none`, `--demo-needs-one` or `--demo-needs-several`, with the demo | What the Mac sidebar's Needs You lists, on both demo gateways: nothing ("Nothing needs you.", no count), Hermes 0.23.7 alone, or everything the demo's checkup has (the plugin missing in Atlas and Ops, Hermes 0.23.7, a config problem and a plugin update), as without a switch. |
| `--demo-plugin=missing`, `missing-one`, `missing-five`, `main`, `broken`, `restart`, `update` or `healthy`, with the demo | One Usual Bot plugin state for stills: missing in Atlas and Ops, in Ops alone, in five Bots, in the main Bot, broken, a restart owed, a quiet update, or none. |
| `--demo-home`, with the demo | Opens on the Home gateway, whose main Bot is Hermes, so Needs You's messages go into a chat rather than Ask Hermes's sheet. |
| `USUALBOT_OPEN_FOOTER=menu`, `needs-you` or `draft` | Shortly after sign-in, opens the Mac sidebar capsule's menu or the Needs You list, or presses the list's first row, for stills taken with `screencapture -l` (Mac, Debug builds). |
| `USUALBOT_SHOW_TOOLTIP=<words>` | Shows the tooltip with those words (`Library`, `Attach`) once a control with them is on screen, without the pointer, so `screencapture -l` can take it from outside the app (Mac). The first match wins; it stays until the pointer brings another. |
| `USUALBOT_SHOW_DROP_NOTICE=1` | Shows the notice under the message box for a dropped screen recording too big to attach, with **Show in Finder** (Mac). |
| `USUALBOT_SHOW_DICTATION=1`, with the demo | Opens the open chat's message box already listening, as Gateway dictation does, with made-up levels and live words, and the words half a second after Stop. The mic dictates the same way. No microphone and no permission prompt, so the Simulator shows it too. `USUALBOT_SHOW_DICTATION=empty` hears no live words, as a gateway that can't stream; `starting` stays starting until Stop or Cancel; `denied` is refused the microphone; `fail` can't transcribe the first time, and Try Again works; `slow` takes 4 seconds to transcribe after Stop or Send (Debug builds). |
| `USUALBOT_SHOW_LONG_DRAFT=1`, with the demo | The open chat's box starts with a made-up 14-line draft about search, focused. `files` adds two demo images; `editor` opens the larger editor on that draft (Debug builds). |
| `USUALBOT_SHOW_QUICK_PANEL=1` | Opens the ⌥Space panel shortly after launch (Mac). |
| `--demo-picture` or `--demo-picture-first` | Shortly after launch, opens the picture viewer on the open chat's newest or oldest picture (`-selectedContact forge` has four), for stills taken from outside the app; the viewer logs where the picture sits (`log stream --predicate 'subsystem == "UsualBot" AND category == "picture"'`) (Mac, Debug builds). |
| `-demo-table YES`, with the demo | Opens the expanded view of the first table with seven columns or more in the open chat once it shows (Ops has one), for stills taken from outside the app. `-demo-table-zoom <steps>` opens it that many zoom steps in, and `-demo-table-end YES` scrolled to its last row (Mac, Debug builds). |
| `USUALBOT_OPEN_PLUGINS=1` | Opens the Plugins sheet shortly after sign-in (Mac, Debug builds). |
| `USUALBOT_WINDOW_WIDTH=560` | Opens the main window at that width (Mac). |
| `USUALBOT_OPEN_ROUTINE=health` | Opens that routine's sheet in the profile once routines load. `new` opens New Routine and `new/<template key>` a template's form; add `/edit`, `/run` (its latest run) or `/start` (Run Now). Use with `-showsProfile YES`. |
| `USUALBOT_SCROLL_BENCH=<file>` | Scrolls the open chat up through its history and back down as a mouse wheel would, with events sent to the app itself, then writes how many frames the main thread missed to `<file>` (Mac). That's what the main thread did, not what the screen showed: AppKit scrolls from a thread of its own, so record the window to judge a scroll. Pair it with `--demo-long-chat` and `-selectedContact <id>`, which opens the chat it scrolls. |
| `USUALBOT_SWITCH_BENCH=<file>` | Opens each chat and room in turn, four times round, writes how long each switch held the window (choosing it to the next frame drawn), then how long the main thread overran its frames in the second after, then how long the main thread was busy before that frame (`busy`, finer than the whole frames the first number counts in), to `<file>`. Then it goes back and forth between the first three, the chats the Mac keeps built, in lines marked `recent`, and quits (Mac). The first round opens chats for the first time. It saves the open chat as a click would, so run it with the demo. |
| `USUALBOT_PANEL_BENCH=<file>` | Opens up to seven other chats and comes back, so the Mac keeps as many built as it does after a while, then opens and closes the profile panel twenty times, as a click on the Bot's name does, and writes each toggle's first and second frame, longest gap between frames in the slide and after it, main-thread CPU time in the second after, when the slide's time started (the toggle's own update done) and the first frame that has moved, to `<file>`, with the median and worst of each, then quits (Mac). The first frame shows where the slide starts, so the second is the first that has moved. `USUALBOT_PANEL_BENCH_WIDTH=<points>` sets the window's width first; a narrow one also folds the sidebar. `USUALBOT_PANEL_BENCH_TOGGLES=<count>` toggles fewer times, and `USUALBOT_PANEL_SLOW=<times>` slows the slide, for stills taken from outside the app (`screencapture -l`). Run it with `--demo-long-chat`. |
| `USUALBOT_LOOK_BENCH=<file>` | Opens up to seven other chats and comes back, as the panel bench does, then leaves the app and comes back twenty times (`USUALBOT_LOOK_BENCH_FLIPS=<count>`) without coming to the front: it stands in for the window's active look and for whether you're at it. Writes each flip's time to the frame after, main-thread CPU time in the second after and how many message rows ran their body, with the median and worst for leaving and coming back, then quits (Mac). AppKit's own part of the switch isn't in it. Run it with `--demo-long-chat`. |
| `USUALBOT_REPLY_BENCH=<file>`, with the demo | Opens two other chats and comes back, waits as long as a reply takes, then plays real-paced replies into the open chat, the two kept behind it, all three, and two that aren't kept, and writes each one's main-thread CPU time, frame overrun and longest gap between frames to `<file>`, then quits (Mac). |
| `USUALBOT_ZOOM_BENCH=<file>` | Opens up to seven other chats and comes back (`USUALBOT_ZOOM_BENCH_KEPT=<count>` for fewer), scrolls the chat up 24 turns of the wheel (`USUALBOT_ZOOM_BENCH_TURNS=<count>`) so more of it is loaded, then zooms in and out ten times as ⌘+ and ⌘− do, and three times in quick taps (`USUALBOT_ZOOM_BENCH_TAP=<ms>` apart, 100 by default). Writes each step's time to the first frame after it, main-thread CPU time to then, the message rows, styled texts and text layouts that ran before that frame and in the four seconds after (those in kept chats apart), and the longest gap between frames after it, with the median and worst, puts the zoom back and quits (Mac). It writes the zoom and the open chat to the app's settings, which every other copy of the app on this Mac follows, `CFFIXED_USER_HOME` or not: run it with no other copy open. It never floats its window. Run it with `--demo-long-chat`. The same costs without an app: `USUALBOT_ZOOM_BENCH_ROWS=100,300,800 swift test --filter StagedZoomBench` in `Packages/UsualUI`. |
| `USUALBOT_BENCH_FRONT=1`, with a bench | Floats the window above the others for the run, without making the app active. A covered window is drawn rarely, or not at all, and its work put off, so a bench there measures little: each bench's first line says whether its window could be seen. |
| `USUALBOT_CALL_FEED=<sound file>` | Starts a voice call in the first chat that opens, hearing the file over and over at real-time pace instead of the microphone. It enters where the microphone's tap hands over its buffers (`CallAudio.heard`), so it goes through loudness, mute, turns and the recognizer or the gateway, but not voice processing, gain control or the input device: it can't reproduce a microphone's own level. It never asks for the microphone. Choose the engine and language with launch arguments, which don't change the stored settings: `-callEngine gateway` (or `apple`, `gpt-live`) and `-callLanguage en_GB`. With the demo, Gateway calls use its made-up speech-to-text and voice. On-device needs Speech Recognition already allowed for the build: the feed doesn't ask, and says so instead. Start the file with a second of room sound. The call's `call.*` lines are in `log stream --predicate 'subsystem == "UsualBot" AND category == "perf"'`. |
| `USUALBOT_SHOW_CALL=<state>`, with the demo | Starts a call in the first chat that opens, held in one state on a made-up engine: `connecting`, `listening`, `speaking`, `muted`, `notice` (Can't tell your voice from the room), `failed` or `card` (Thinking, while a card waits). No microphone, no permission prompt, no gateway (Debug builds). |
| `USUALBOT_SHOW_CALL_ENGINE=gateway\|gpt-live\|apple`, or `-callEngine`, with `USUALBOT_SHOW_CALL` | The held call's settings show that engine's rows. GPT-Live's voice row is the made-up pair Marin · gpt-realtime. Neither changes the stored engine (Debug builds). |
| `USUALBOT_SHOW_CALL_SETTINGS=1`, with a call | Opens the call settings at launch, for stills (Debug builds). |
| `USUALBOT_CALL_OUT=<file.caf>`, with the feed | Writes what the call plays to the file; the speakers stay silent either way. |
| `USUALBOT_RECORD_FRAMES=1` | Appends every socket frame to `usualbot-frames.jsonl` in the app's temporary directory, with answers to masked prompts and vault secrets blanked. |

Launch arguments set the stored UI choices for one run, which helps for screenshots:
`-selectedContact forge -showsProfile YES -sidebarWidth 300`, and `-advancedView YES` or `NO` for
the Advanced or Simple view. Leave them off a bench: a launch
argument outranks what the bench stores, so `-selectedContact` keeps every switch on one chat. Leave
it off when you test switching chats too: clicking another chat leaves the launch argument's open.

## Timings

Every build logs how long its slow steps take under `subsystem:UsualBot category:perf`:
connecting, each reconnect, gateway calls over half a second, uploads, opening a chat, a turn from
send to first words to end, read state, media, voice, and a push from the gateway to the banner.
Read them on the Mac with `/usr/bin/log stream --style compact --predicate 'subsystem == "UsualBot"
AND category == "perf"'`, or in Console.app, for the Mac or a paired iPhone. Instruments' Logging
template shows the same steps as intervals.

The lines name no chat, file or person. A chat is a short tag that's the same on every device and in
the gateway's log (the plugin's `push` lines), and a message sent here is its submission ID, which
the other devices see too: search each device's lines for one to follow it across them.

## Keep private things out

- **Recorded frames hold real conversations.** Never commit a recording. To turn one into a test
  fixture, cut it down to the frames the test needs and replace names, messages, IDs and paths
  with made-up ones, as in `Tests/HermesKitTests/Fixtures`.
- Never commit tokens, real gateway addresses, or screenshots of real chats. Examples use
  `100.101.102.103` and `hermes.example.com`.
- Avatar design sources stay out of git except the files `.gitignore` allows; the app ships
  smaller copies in `Packages/UsualUI/Sources/UsualUI/Resources`.

## Reporting a security issue

Please don't open a public issue for anything that could expose someone's gateway, tokens or
conversations. Follow [SECURITY.md](SECURITY.md) instead.

## License

By contributing, you agree that your contributions are licensed under the
[Apache License 2.0](LICENSE).
