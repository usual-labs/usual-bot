---
name: release
description: Release Usual Bot to people - the Mac app, the iPhone app and the gateway's plugin, under one number - from this Mac, or finish a release that stopped halfway, make or promote a beta, or stop a bad version. Use when asked to release, send a beta, ship, upload or publish Usual Bot, to push to TestFlight, or to send new iPhone screens. docs/guides/releasing.md has the rest.
---

# Release Usual Bot

`scripts/release.mjs` does it all: it takes the newest commit on GitHub's `main`, gives it the next number, and
puts the Mac app on GitHub Releases, where every Mac with the app then finds it. The iPhone gets a quick update when nothing native
changed, and a TestFlight build otherwise: the script decides and says why. It
reaches everyone who uses Usual Bot and can't be taken back, only stopped. **Run it only when a developer with write access asked
for this release,** on their own Mac. `--check` is always fine: it makes nothing.

## Rules

- Never work out or type a version. Report what the script says. `VERSION_BUMP=major` or `minor` only when asked for it.
- Don't build in, or release from, a checkout someone works in. The script makes a folder of its own.
- Don't run a failed step again by hand. Report it, then finish with the line the script gives.
- One release at a time: if `pgrep -fl 'scripts/release.mjs|testflight.sh|xcodebuild archive'` finds one, say so and stop.
- The Mac stays awake and unlocked throughout, or signing can't reach the keychain.
- Never print or copy a key, certificate or `~/.config/usual-bot/release.env`'s values.

## Steps

1. From an up-to-date checkout of `main`, run `node scripts/release.mjs --check`. It ends with what it would release, or
   lists what this Mac is missing, and says whether the iPhone gets a quick update or a TestFlight build ([releasing.md](../../../docs/guides/releasing.md#one-time-setup) has each). Something missing for one app only: ask
   whether the other goes first.
2. Check that the `build` check passed for that commit:
   `gh api repos/usual-labs/usual-bot/commits/<commit>/check-runs --jq '.check_runs[] | "\(.name) \(.conclusion)"'`.
   If it didn't, say so and stop.
3. Run `node scripts/release.mjs` in the background with its output in a file, and wait for it. Name `iphone` or `mac`
   when only one was asked for. Two builds and Apple's checks take a while, more when App Store Connect is busy.
4. It ends with a line for each app: `Usual Bot 0.24.0 (202612301130) is out.`, or `not released` and the command that finishes it.

## Afterwards, report

- The version and build, the short commit, and which apps are out.
- What's new, as the script printed it.
- For the iPhone: a quick update is with everyone the next time they open the app. After a TestFlight build, outside testers wait for
  the Beta Review workflow, which can take a day. The internal group has it already.
- For an app that isn't out: the lines from the log that say why, and the command that finishes it.

## A beta

`node scripts/release.mjs beta` for "send a beta", and `node scripts/release.mjs <version> --promote` for "give the beta to everyone". The same
rules and steps hold, `--check` first. **Asked for a beta, never run it without `beta`,** and promote only when asked for that: being told a
beta works isn't it. Report that only people with **Get beta versions** on have it, and whether the iPhone's came through TestFlight.
If the plugin changed (`plugin-v<version>` is a new tag), say that their gateways' Hermes restarts.

## A quick update without a release

`pnpm publish-update --dry-run` in `Mobile/`, then `pnpm publish-update`, from a clean, up-to-date `main`. It reaches every
iPhone whose build has the same native parts, within minutes, so the same rule holds: only when asked.

## A bad version

The developer stops it at https://bot.usual.dev/versions, with their Cloudflare login. The apps on it go back by themselves.
An iPhone build from TestFlight can't be stopped there ([releasing.md](../../../docs/guides/releasing.md#when-a-version-is-bad)). Then the fix is a new
release: a number that's out is never used again.
