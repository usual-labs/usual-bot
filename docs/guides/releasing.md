# Releasing

For developers with write access. One command, on your own Mac, releases Usual Bot for the Mac and the iPhone, under one
number, and the gateway's plugin with them when it changed:

```sh
node scripts/release.mjs
```

- **The Mac app** becomes a download on GitHub Releases, signed and checked by Apple. Every Mac that has the app then offers
  it, and [usual.dev/bot](https://usual.dev/bot) goes to the newest one.
- **The iPhone app** gets a **quick update** when nothing native changed: everyone has it within minutes, without TestFlight.
  Otherwise it goes to TestFlight: the internal group at once, everyone else once Apple has looked at it.
- **The plugin** is updated by the apps themselves.

It takes everything merged to `main` since the last release, not your checkout, so many pull requests make one version and
nothing unfinished goes out. It runs on any Mac that has the [one-time setup](#one-time-setup). GitHub makes no releases: its
Macs are scarce, and the keys that sign the apps stay on the developers' own.

Release as often as there's something worth having. Say so to the others first: two releases at once would both build. Apple
takes six builds a day for the review that people outside the team wait for.

## Make a release

1. **Check that `main` is green** on GitHub. After a change to Swift or another native part, that includes the **Native**
   workflow, which waits for one of GitHub's Macs. When none came, run `scripts/check.sh mac` and
   `scripts/check.sh apps` here instead.
2. **See what it would do.** This makes and sends nothing, and lists what's missing on this Mac:

   ```sh
   node scripts/release.mjs --check
   ```
3. **Release it:** `node scripts/release.mjs`, with the Mac awake and unlocked throughout, as signing can't reach the
   keychain otherwise.

What people read before they update comes from the pull requests' changelog entries. `--words="Faster chat list"` says it
your way. The Mac app's release on GitHub has every entry in full, and is where people look up what changed.

**Only one app:** `node scripts/release.mjs iphone`, or `mac`.

**Give it to beta people first:** [a beta](#a-beta), then promote it.

**When it stops halfway,** or one app fails, run the line it ends with, such as
`node scripts/release.mjs 0.24.0 mac`. It does only what's missing, under the same number, on this Mac or another: what's done is
kept on GitHub.

## A beta

A beta is a release that only some get at first: those who turned on **Get beta versions** in Settings › General. Once it's good,
everyone gets the same one, with nothing built again.

```sh
node scripts/release.mjs beta                 # the newest main, for them only; iphone or mac for one app
node scripts/release.mjs 0.27.1 --promote     # that beta, for everyone
```

`--check` works with both. A beta that stops halfway is finished with the line it ends with, which has `beta` in it.

- **It has a number like any other,** so the ones everyone gets can skip some.
- **Something native changed?** Then the iPhone's beta is a TestFlight build, which the internal group gets whether their switch
  is on or not. People outside it with the switch on get no more betas until that one is promoted, which sends the
  build to Apple's review.
- **On GitHub** the Mac's beta is a pre-release, so the download page stays on the version before. Promoting it makes it the latest,
  with everything new since the last version everyone got.
- **Only the newest beta can be promoted.** Did `main` move on? Promote the beta you tried, or make a new release: that
  takes the beta's place for its testers too.
- **A plugin that changed goes with it:** the app of whoever gets betas updates the plugin on their gateway, and Hermes restarts. Their other
  devices, and anybody else on that gateway, then use the newer plugin. Nothing takes it back.
- **Turning the switch off** keeps the beta until a newer version is out for everyone. Stop (below) takes a bad one back at once,
  to the last version everyone got.
- **The update service has to know betas:** the first quick update made with this version of the code deploys it. Until then a Mac's beta
  reaches nobody, and the script says so.

## Quick update or TestFlight

The release decides, and `--check` says which and why. An iPhone gets a quick update as long as its TestFlight build has the same native
parts: Swift, packages with native code, and `app.json`. It asks for TestFlight when one of those changed, and when the last build
is 60 days old, because a build stops opening after 90. `--testflight` asks for one anyway.

GitHub keeps which build people have, in the note on each release's `release/iphone` status.

To send iPhones something without a release, `pnpm publish-update` in `Mobile/` makes a quick update of the checkout you're in,
under the last release's number. `--dry-run` sends nothing, and `--beta` sends it only to those who get betas.

## When a version is bad

**A Mac version, or a quick update to iPhones:** open **[bot.usual.dev/versions](https://bot.usual.dev/versions)**, sign in with your
Cloudflare login, and press Stop. The apps on it go back to the version before by themselves, the Mac after asking.
[Services/updates](../../Services/updates/README.md#stop-a-version) says how. For a Mac version, take it off the download page too, which goes to
the latest release: `gh release edit v<the one before> --latest`.

**An iPhone build from TestFlight:** that page can't stop it. In App Store Connect, open TestFlight, choose the build and
press Expire Build, so nobody else installs it. Those who have it need the next one.

Then fix it and release again: a stopped version is never replaced under the same number.

## Who can do it

There's no list of releasers, and nobody approves a release: each step asks for its own sign-in.

| To | You need |
|---|---|
| Stop a version | To be a member of the Cloudflare account with the update service. Rights on GitHub don't count |
| Release anything | To be an admin of this repository: only they can make a `v` tag |
| Send a quick update to iPhones | Also that Cloudflare account, and the key that signs them |
| Release the iPhone app on TestFlight | Also Admin or Account Holder in the Apple team |
| Release the Mac app | Also a Developer ID certificate with its key, Apple's sign-in for its check, and that Cloudflare account |
| Expire a TestFlight build | Account Holder, Admin or App Manager in the Apple team |

Turn on two-factor sign-in for all three accounts: whoever gets into one can do what its row says.

## The number

- **Nobody types it.** The release works it out from what merged since the last one: the next minor version
  (0.24.1 → 0.25.0) when a pull request has an entry under `### Added`, otherwise the next patch. `VERSION_BUMP=minor` or
  `major` overrides that for one release. 1.0.0 waits for the maintainer's word.
- **It's settled before anything is built,** as a tag on the commit, `v0.24.0`, with the build (the time in UTC) in its
  message. A tag that's out is never moved.
- **The plugin takes the same number, only when it changed,** tagged `plugin-v0.24.0`: each new plugin restarts
  everybody's Hermes. Each release's apps install exactly the plugin that was made with them.
- **The first shared one is 0.24.0**, above the plugin's own 0.23.0.
- **`main` never changes for a release.** In the code every version is `0.0.0`.
- **No releases off a branch.** Every version comes from `main`.

## One-time setup

On each Mac that releases:

1. **Tools:** Xcode (the version in `.xcode-version`), Node 24 or newer, pnpm, and `gh` signed in as somebody who may push
   `v` tags (the "Release tags" ruleset lets only admins).
2. **For the iPhone:** in Xcode › Settings › Accounts, an Apple Account that's an Admin or the Account Holder of the team.
   Xcode makes the certificates and profiles it needs.
3. **For the Mac:**
   - A **Developer ID Application** certificate, with its private key, in the login keychain. Only the Account Holder can
     make one, at [developer.apple.com](https://developer.apple.com/account/resources/certificates/add), with **G2 Sub-CA** if it
     asks: the older authority ends on 1 February 2027. It lasts a year. An app signed with it keeps opening after that, but the next
     release needs a new one, of the same team, or Macs turn the update down. Keep a copy of it and its key somewhere safe.
     Anybody else makes the request in Keychain Access, and the Account Holder uploads it and sends back the `.cer`, which isn't
     secret. The first time it signs, macOS asks whether `codesign` may use the key: choose **Always Allow**.
   - Apple's sign-in for its check, saved once under a name:
     `xcrun notarytool store-credentials usual-bot`, with a team App Store Connect key or an app password.
   - Cloudflare: `npx wrangler@4 login`, with the account that has the update service.
4. **For quick updates to iPhones:** the key that signs them, at `~/.config/usual-bot/app-updates-key.pem`, from a developer who has it. Share it
   only through a password manager, which is also its backup: every installed iPhone app trusts only this key, so losing it means a
   new install for everyone. Cloudflare too, as above. Any Mac with both can send one: it starts from what's live.
5. **The settings,** in `~/.config/usual-bot/release.env`:

   ```sh
   DEVELOPMENT_TEAM=<the Apple team's ID>
   CLOUDFLARE_ACCOUNT_ID=<the account with the update service>
   USUALBOT_DESKTOP_NOTARY=usual-bot
   # Only when there's more than one Developer ID certificate in the keychain:
   # USUALBOT_DESKTOP_SIGN=<part of its name>
   ```

Once for the project, and done:

- **The App IDs** `labs.usual.UsualBot` and its `Share`, `Widgets` and `NotificationService`, all with the App Group
  `group.labs.usual.UsualBot`. The app's own has Push, Time Sensitive and Communication Notifications, and HealthKit.
- **The app in App Store Connect,** with a TestFlight group for people outside the team. Its description says that
  Usual Bot isn't made by, affiliated with or endorsed by Nous Research.
- **The Beta Review workflow** on GitHub hands an iPhone build to that group. The release starts it.
- **The services** ([updates](../../Services/updates/README.md), [push relay](../../Services/push-relay/README.md)) are deployed
  by hand, apart from releases.

## When it fails

- **"Missing on this machine":** the list says what, and nothing was made. One app can still go: name it.
- **Signing errors:** Xcode isn't signed in to the team, the account can't make certificates, or the Mac was
  locked or asleep (`errSecInteractionNotAllowed`).
- **App Store Connect is busy:** the script tries again for 15 minutes by itself.
- **Apple refuses the Mac app:** the release prints Apple's reasons. Nothing was offered to anyone.
- **"Outside testers don't have it yet":** the iPhone app is up, but its review wasn't asked for. Run the Beta Review workflow
  for the build it names, with **Submit** on.
