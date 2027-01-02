<p align="center">
  <img src="Web/artwork/app-icon/icon-256.png" width="128" height="128" alt="The Usual Bot icon: the Hermes doodle with headphones">
</p>

<h1 align="center">Usual Bot</h1>

<p align="center">
  <strong>A new home for your <a href="https://github.com/NousResearch/hermes-agent">Hermes</a> Bots.</strong><br>
  A messenger for Mac and iPhone.<br>
  Chat with your Bots, approve what they want to run, and group them in rooms.
</p>

<p align="center">
  <sub>Free and open source, and independent: not made by, affiliated with or endorsed by Nous Research.</sub>
</p>

<p align="center">
  <img alt="macOS" src="https://img.shields.io/badge/macOS-000000?logo=apple">
  <img alt="iOS 26+" src="https://img.shields.io/badge/iOS-26%2B-000000?logo=apple">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white">
  <img alt="Electron and React Native" src="https://img.shields.io/badge/UI-Electron%20%2B%20React%20Native-47848F?logo=electron&logoColor=white">
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/usual-labs/usual-bot"><img alt="OpenSSF Scorecard" src="https://api.scorecard.dev/projects/github.com/usual-labs/usual-bot/badge"></a>
</p>

<picture>
  <source media="(max-width: 600px) and (prefers-reduced-motion: reduce)" srcset="docs/media/tour-compact-poster.webp">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/tour-poster.webp">
  <source media="(max-width: 600px)" srcset="docs/media/tour-compact.webp">
  <img src="docs/media/tour.webp" width="960" alt="The Launch crew prepares for Thursday. Three Bots answer in a room, check the search index, ask for approval and report back in the same chat on Mac and iPhone.">
</picture>

<p align="center">
  <a href="docs/media/tour.mp4?raw=true">Watch the 40-second product tour (MP4)</a> · <a href="#see-it-in-action">Explore the features</a>
</p>

Usual Bot connects to the Hermes gateway you already run and works with Hermes
[Bot Mode](https://hermes-agent.nousresearch.com/docs/user-guide/bot-mode): each Bot is a contact
with its one ongoing Bot Chat, group chats are rooms, and routines sit in each Bot's profile.
These are the same conversations you see in the Hermes desktop app. The sidebar shows which
Bots are working and which need you. It also gets Hermes working: connecting, models and keys, updates,
routines, MCP servers and Bots. For anything else, it asks your main Bot to do it in
its chat, and you see the message before it goes.

> [!NOTE]
> Usual Bot is young. See [What you need](#what-you-need) for the Hermes it works with.

## Install

- **Mac:** **[download it](https://l.usual.dev/mac?utm_source=readme)**, open the disk image and drag Usual Bot into
  Applications. It's checked by Apple and updates itself. Needs Apple silicon. With
  [Homebrew](https://brew.sh): `brew install --cask usual-labs/tap/usual-bot`.
- **iPhone:** **[join the beta](https://l.usual.dev/bot-beta?utm_source=readme)** on TestFlight, with Apple's
  [TestFlight](https://apps.apple.com/app/testflight/id899247664) app installed first. Needs iOS 26 or later.

Then sign in to your gateway; [Getting started](docs/guides/getting-started.md#2-get-your-gateway-ready)
shows what it needs.

**Coming from an earlier Mac version?** The one from TestFlight, Homebrew or a GitHub download from before 0.24.0 gets no more
updates. Install the new one and sign in once: your chats are on your gateway, so they're all there.

## Try it from source

**In a couple of minutes, without a gateway.** You need a Mac with [Node](https://nodejs.org) 24 or newer,
[pnpm](https://pnpm.io) and Xcode 27 or newer, for the parts of the app in Swift.

```sh
git clone https://github.com/usual-labs/usual-bot.git
cd usual-bot
(cd Web && pnpm install)
cd Desktop && pnpm install
USUALBOT_DEMO=1 pnpm dev
```

That opens a made-up team of Bots, a room and some routines. Nothing is sent anywhere. Without `USUALBOT_DEMO=1` it's the
real app: enter your gateway's address, for example `https://hermes.example.com`, and sign in.
[Contributing](CONTRIBUTING.md#getting-set-up) has the rest, the iPhone app too.

## See it in action

### Approving a command

Forge needs your OK to run a database migration. Choose **Show Command** to check what will run,
then **Allow Once** to let Forge run it just this time.

<picture>
  <source media="(max-width: 600px) and (prefers-reduced-motion: reduce)" srcset="docs/media/poster-narrow.webp">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/poster.webp">
  <source media="(max-width: 600px)" srcset="docs/media/approval-compact.webp">
  <img src="docs/media/approval.webp" width="880" alt="The command opens in the chat. After a one-time approval, Forge reports that search is live on staging and shares the test results.">
</picture>

[Watch the 12-second walkthrough (MP4)](docs/media/approval.mp4?raw=true) · [Read about approvals](docs/guides/user-guide.md#approvals-and-questions)

### On Mac

Ask a [side question](docs/guides/user-guide.md#side-questions-and-background-tasks) with `/btw` while a Bot keeps working.
In a [room](docs/guides/user-guide.md#rooms), message everyone or use `@name` to ask one Bot.

<p align="center">
  <img src="docs/media/mac-side-question.webp" width="400" alt="Atlas answers a side question about the size of the search index while comparing two search engines.">
  <img src="docs/media/mac-room.webp" width="400" alt="Forge, Atlas and Scribe each report what’s ready for Thursday in the Launch crew room.">
</p>

Open a Bot’s [profile](docs/guides/user-guide.md#the-side-pane-mac) to see its model, thinking level and chat memory.
Press [⌥Space](docs/guides/user-guide.md#quick-message-mac) anywhere to send a message or answer an approval.

<p align="center">
  <img src="docs/media/mac-profile.webp" width="400" alt="The Ops profile shows a background task, the model, a thinking slider set to Medium and chat memory usage.">
  <img src="docs/media/mac-quick-message.webp" width="400" alt="The quick message panel shows two requests from Scribe and buttons to allow or deny Forge’s command.">
</p>

### On iPhone

**Waiting on you** lists requests across your chats. Open one to see what the Bot wants to do.
Type `/` in a chat to find [skills and commands](docs/guides/user-guide.md#skills-and-commands).

<p align="center">
  <img src="docs/media/iphone-list.webp" width="324" alt="The chat list shows three requests waiting on you, with Atlas and Scribe pinned.">
  <img src="docs/media/iphone-approval.webp" width="324" alt="Forge asks to run a command. You can inspect it, deny it or allow it once.">
</p>
<p align="center">
  <img src="docs/media/iphone-slash-menu.webp" width="324" alt="Typing a slash brings up skills for research and release notes, and commands such as /btw.">
  <img src="docs/media/iphone-approval-dark.webp" width="324" alt="In dark mode, Forge asks for permission to read and change the launch site folder.">
</p>

The illustrations and videos use made-up conversations with the demo Bots.

## Features

**Chatting**

- **One chat per Bot.** Each Bot's ongoing Bot Chat from Hermes Bot Mode, with
  Markdown and tool calls folded into one line you can open.
- **Images and files both ways.** Attach photos, PDFs and other files. Images a Bot makes or
  finds show inline, open full size, and can be shared or saved.
- **React, reply and copy.** Hover a message (long-press on iPhone) to react, quote it in a reply,
  or copy it.
- **Edit and undo.** Rewrite your last message for a fresh answer, or take it back.
- **Dictation.** Tap the mic and speak; your words appear as you talk.
- **Voice calls.** Talk with a Bot and it answers aloud, and stops when you speak over it. Uses
  on-device speech, the Bot's own speech providers on your gateway, or Hermes's GPT-Live voice
  when your gateway has an OpenAI key.

**Staying in control**

- **Approvals and questions inline.** When a Bot wants to run a command, allow it once, for this
  chat, always, or deny it, right in the conversation. Secrets and sudo passwords are asked for in a masked field.
- **Stop, steer and queue.** Stop a running reply, send a message while it runs to change course,
  or queue one for when it ends.
- **Goals.** Give a Bot a goal with `/goal` and it keeps working on it reply after reply. The goal
  shows above the message box with how far along it is, and one button stops it.
- **Model and thinking.** Pick each chat's model and how hard it thinks in the Bot's profile. A
  small meter there shows how full the context is, with a button to compress it.
- **Needs you.** The sidebar marks Bots that are working and Bots waiting on you.

**Getting more done**

- **Skills and commands.** Type `/` anywhere in a message for the Bot's skills and Hermes
  commands, such as `/reasoning` or `/status`.
- **Side questions.** `/btw` asks about the conversation without interrupting the Bot.
- **Background tasks.** `/bg` has the Bot do a task in the background while you keep chatting. You get a
  notification when it's done while the app runs; otherwise the result is there when you next open it.
- **Push on iPhone.** With the `usual-bot` plugin on your gateway, your iPhone hears from your Bots
  even when Usual Bot is closed, sealed so nothing in between can read it. The Mac tells you while Usual Bot is open,
  its window or only its menu bar item.
- **Rooms.** Group chats with several Bots.
- **Routines.** Each Bot's scheduled jobs, with a switch to pause and resume them.
- **Quick message (Mac).** ⌥Space opens a small panel to message any Bot from anywhere.
- **Works offline.** Recent chats are cached, and the app reconnects by itself and catches up on
  what it missed.

The [user guide](docs/guides/user-guide.md) walks through each of these.

## What you need

- **A Hermes gateway** with its Webapp on (`webapp.enabled`, port 9120), reachable from your
  device: on your tailnet, your home network, or the internet over `https`. Plain `http` is
  allowed only for private and Tailscale addresses.
- **Sign-in on the gateway.** It needs a sign-in method (username and password, or OAuth) and
  Hermes's sign-in for apps (`native_pkce` in `/api/status`).
- **Tested with** Hermes Agent 0.22.7 to 1.0.6.
- **A Mac** with Apple silicon, or **an iPhone** with iOS 26 or later.

## Documentation

| Guide | For |
| --- | --- |
| [Getting started](docs/guides/getting-started.md) | Installing the app, preparing your gateway and signing in |
| [User guide](docs/guides/user-guide.md) | Every feature, with keyboard shortcuts |
| [Troubleshooting](docs/guides/troubleshooting.md) | What error messages mean and how to fix them |
| [Architecture](docs/guides/architecture.md) | How the code is laid out and talks to the gateway |
| [Releasing](docs/guides/releasing.md) | For maintainers: sending a version to everyone |
| [Contributing](CONTRIBUTING.md) | Setting up, checks, and how to send a pull request |
| [Releases](https://github.com/usual-labs/usual-bot/releases) | What changed in each version |

## Project layout

| Path | What lives there |
| --- | --- |
| `Web/` | The brain both apps run (`src/model`, `src/gateway`), the Mac's screens, and signing in. React and TypeScript. |
| `Desktop/` | The Mac app around them: windows, menus, the ⌥Space panel, notifications, updates. Electron, with small Swift parts. |
| `Mobile/` | The iPhone app's screens. React Native, with small Swift parts for calls, Siri, widgets and notifications. |
| `Integrations/usual-bot` | The Hermes plugin for push, a Bot's browser and terminal. Runs on your gateway. |
| `Services/` | The push relay and the apps' updates (Cloudflare Workers). |
| `scripts/` | Checks, the release and what it needs. |
| `design/` | The avatar characters, including the one the app icon is drawn from. |

## Contributing

Bug reports, fixes, accessibility work and protocol support are very welcome. Start with
[CONTRIBUTING.md](CONTRIBUTING.md); everyone taking part follows the
[Code of Conduct](CODE_OF_CONDUCT.md). Found a security problem? Please follow
[SECURITY.md](SECURITY.md) instead of opening an issue.

## License

Usual Bot is licensed under the [Apache License 2.0](LICENSE). Hermes Agent is a separate project
by Nous Research under its own license. Each app lists every open-source part it's made of, with its license, in
Settings, under **Licenses and Credits**.

Hermes and Hermes Agent are names of Nous Research. Usual Bot's icon is a fan drawing of the
Hermes Agent character. Usual Bot is an independent project: it isn't made by, affiliated with or
endorsed by Nous Research.
