# Releasing

For maintainers. Usual Bot ships through **TestFlight**, on the Mac and the iPhone alike.
[`scripts/testflight.sh`](../../scripts/testflight.sh) archives both apps with push and uploads
them; Xcode signs them for the App Store and makes the certificates and profiles it needs itself.

Until version 0.3.0, the Mac app was also a notarized download on GitHub and a Homebrew cask. Both
are retired: they couldn't carry push without hand-made Developer ID profiles.

## One-time setup

1. A **paid Apple Developer Program membership**, with Push Notifications and Time Sensitive
   Notifications on for the App ID `labs.usual.UsualBot` (an approval's notification is
   time-sensitive).
2. For sharing from other apps and for the widgets, in the
   [developer portal](https://developer.apple.com/account/resources/identifiers/list): the App
   Group `group.labs.usual.UsualBot`, the App IDs `labs.usual.UsualBot.Share` and
   `labs.usual.UsualBot.Widgets` (iOS and macOS), and **App Groups** turned on with that group for
   `labs.usual.UsualBot`, `labs.usual.UsualBot.Share` and `labs.usual.UsualBot.Widgets`. Xcode makes
   these itself when you upload from your Mac; the workflow's profiles need them made first.
3. In [App Store Connect](https://appstoreconnect.apple.com), the app `labs.usual.UsualBot` with
   both platforms. If it has only one, open it and add the other with **Add Platform**.
4. In Xcode › Settings › Accounts, an Apple Account that's an **Admin** or the **Account Holder**
   on the team, so Xcode may make distribution certificates.
5. In TestFlight, a test group. For people outside the team, an external group with a public link;
   its **Beta App Description** should say that Usual Bot isn't made by, affiliated with or
   endorsed by Nous Research, the makers of Hermes Agent.
6. The **update check** at `bot.usual.dev`, which tells TestFlight builds that a newer one is out:
   deploy [`Services/updates`](../../Services/updates/README.md) with an App Store Connect key. Its
   `BETA_GROUP` names the external group, so the app offers only builds that passed beta review.
7. **Usual Bot for the web's image.** The [Web image workflow](../../.github/workflows/web-image.yml)
   publishes `ghcr.io/usual-labs/usual-bot-web` with the workflow's own token; nothing to set up
   before the first run. After it, open the package on the organization's Packages page and set its
   visibility to **Public** (Package settings › Danger Zone), or nobody can pull it and the update
   check can't see it.

## Versions and builds

- **The version** (`MARKETING_VERSION` in `Config/Shared.xcconfig`, such as 0.7.0) is the one `main`
  is working towards. A release tags it (`v0.6.0`), and main moves on to the next minor version
  straight after, so a released number names only what shipped. `scripts/testflight.sh` warns when
  it uploads a later commit under a released number.
- **Every release is a minor one.** Release the version `main` already has, even when a cycle held
  only fixes. There are no patch releases: a fix goes on `main` and reaches testers in the next
  nightly. A patch would have to come from a branch off the release tag, and since the update check
  compares builds, not versions, testers on a newer nightly would be offered it and lose what came
  after. Patches wait for an App Store release.
- **The build number** is the upload time in UTC, such as 202612032330. Apple wants it higher on
  every upload, and on the Mac higher across versions too. The time does both, and the app's update
  check compares builds as numbers.
- **Each upload** from the `testflight-upload` skill tags its commit `testflight/<build>`. A build
  number a tester reports finds its commit by that tag, and the next upload's What to Test starts
  after it. The tag also publishes the web image of that commit as `:<build>` and `:latest`, so the
  web and the apps carry the same build numbers; self-hosted images that check for updates see it
  within six hours.

## Making a release

1. **Check CI is green** on the commit you want to ship.
2. **Write the changelog and set the version.** Pull requests carry their changelog entries in
   their descriptions, so `CHANGELOG.md` changes only here. On that commit, run:

   ```sh
   scripts/changelog.sh
   ```

   It prints the entries of every pull request merged since the last release tag, and names the pull
   requests that have none; it needs `gh`, signed in. Put what it prints at the top of
   `CHANGELOG.md` under a heading with the version and date, for example `## 0.4.0 - 2026-11-05`,
   and read it through: order the entries by what matters most to users and write any that are
   missing. Set `MARKETING_VERSION` in `Config/Shared.xcconfig` to match. Commit, tag (`v0.4.0`)
   and push. The release tag publishes the web image as `:0.4.0` once that commit also has its
   `testflight/<build>` tag, which step 3 makes: if the Web image run for the release tag failed
   for want of it, run it again from its page after the upload.
3. **Upload** from that commit: run the **TestFlight** workflow from the Actions tab (see
   [From GitHub Actions](#from-github-actions)), or from your Mac, with a clean working tree:

   ```sh
   DEVELOPMENT_TEAM=<team ID> scripts/testflight.sh
   ```

   It archives the Mac and iPhone apps, with the current time as the build number, and uploads
   them. `--check` signs and exports into `build/TestFlight` without uploading; `mac` or `iphone`
   does one. An agent can run the `testflight-upload` skill instead (`.agents/skills`), which
   uploads the newest commit on `main`, tags it and does step 4 with the external group.

   The workflow and the script don't tag the commit. After either, tag it with the build number
   they uploaded and push the tag, which publishes the web image of that build; then run the release
   tag's Web image run again:

   ```sh
   git tag testflight/<build> && git push origin refs/tags/testflight/<build>
   ```
4. **Hand it to testers.** Apple processes each build in a few minutes and sends an email. Answer
   the export compliance question if App Store Connect asks, paste the version's changelog section
   into **What to Test**, and add the builds to the test groups. An external group's first build of
   each version waits for Apple's beta review, usually about a day.

   The **Beta Review** workflow does the external part: it sets What to Test, adds the newest
   processed build (or the one you name) to the external group and submits it for review. With
   **Submit** off it only says what it would do. A named build that's still processing is waited
   for, up to an hour, so it can run straight after an upload. From a terminal:

   ```sh
   gh workflow run beta-review.yml -f submit=true -f what_to_test="…"
   ```

   `node scripts/beta-review.mjs` does the same from a Mac, with the key in
   `APP_STORE_CONNECT_KEY_ID` and `APP_STORE_CONNECT_KEY_PATH`. For a build between releases,
   `scripts/changelog.sh --what-to-test --since <commit>` prints What to Test from the pull requests
   merged after that commit.
5. **Start the next version.** In a pull request of its own, set `MARKETING_VERSION` to the next
   minor version, such as 0.7.0 after 0.6.0. Nightly builds from then on are builds of 0.7.0.

Once a build has passed beta review for the external group, the app offers it at its next update
check, at launch and then every 6 hours (`Services/updates` caches Apple's answer for an hour); there
is nothing to publish. TestFlight builds expire after 90 days, so testers need a newer one before then. They use Apple's
production push service; the app works that out from how it was signed (`PushRelay`).

## From GitHub Actions

The [TestFlight workflow](../../.github/workflows/testflight.yml) runs `scripts/testflight.sh` on a
GitHub macOS runner. It signs with certificates and profiles a maintainer made beforehand, and
uploads with an individual App Store Connect API key that can reach only Usual Bot, so nothing it
runs can make, change or revoke anything in the Apple account.

- **By hand:** Actions › TestFlight › Run workflow, on `main`. Pick both apps or one, and turn off
  **Upload** to sign and export without uploading, which is the way to check new certificates or
  profiles.
- **Each night:** set the repository variable `TESTFLIGHT_NIGHTLY` to `true` (Settings › Secrets and
  variables › Actions › Variables) once a run by hand has worked. A night with nothing new on `main`
  since the last nightly does nothing. Nightly builds keep the version in `Config/Shared.xcconfig`,
  so they reach internal testers right away; external testers still wait for beta review of each
  new version. From a Mac, the `testflight-upload` skill does the same and also hands the build to
  the external group.

### Signing material

An Admin or the Account Holder makes these on a Mac, in the
[developer portal](https://developer.apple.com/account/resources/certificates/list):

1. **Two certificates**, the ordinary kind, not cloud-managed: **Apple Distribution**, which signs
   both apps, and **Mac Installer Distribution**, which signs the Mac package. Make each from a
   certificate signing request (Keychain Access › Certificate Assistant), so its private key stays
   in your keychain, then download and open it. One request can serve both.
2. **One `.p12`** holding both, with their private keys: in Keychain Access › login › My
   Certificates, select the two certificates, not the keys under them, choose File › Export Items,
   and give it a password. `/usr/bin/openssl pkcs12 -in Usual.p12 -nokeys | grep subject` should
   print both names.
3. **Eight App Store profiles**, each using that Apple Distribution certificate:

   | Type | Bundle ID | Secret |
   | --- | --- | --- |
   | App Store Connect (iOS) | `labs.usual.UsualBot` | `PROFILE_IOS_APP` |
   | App Store Connect (iOS) | `labs.usual.UsualBot.NotificationService` | `PROFILE_IOS_NOTIFICATIONS` |
   | Mac App Store Connect | `labs.usual.UsualBot` | `PROFILE_MAC_APP` |
   | Mac App Store Connect | `labs.usual.UsualBot.NotificationService` | `PROFILE_MAC_NOTIFICATIONS` |
   | App Store Connect (iOS) | `labs.usual.UsualBot.Share` | `PROFILE_IOS_SHARE` |
   | Mac App Store Connect | `labs.usual.UsualBot.Share` | `PROFILE_MAC_SHARE` |
   | App Store Connect (iOS) | `labs.usual.UsualBot.Widgets` | `PROFILE_IOS_WIDGETS` |
   | Mac App Store Connect | `labs.usual.UsualBot.Widgets` | `PROFILE_MAC_WIDGETS` |

   The app's App ID needs Push Notifications and Time Sensitive Notifications on, and it, the share extension's and the widgets' need App Groups
   with `group.labs.usual.UsualBot` (setup step 2). A profile made before a capability was turned on
   doesn't carry it: make the app's two profiles again after adding the group or Time Sensitive Notifications. The workflow reads
   each profile's name from the file, so name them as you like.

   **Before the next TestFlight run** after the widgets were added, the workflow needs the App ID
   `labs.usual.UsualBot.Widgets` (iOS and macOS) with App Groups on for `group.labs.usual.UsualBot`,
   and its two App Store profiles as `PROFILE_IOS_WIDGETS` and `PROFILE_MAC_WIDGETS`. Without them
   it stops at "Check the secrets". An upload from your Mac makes these itself.

### The upload key

The key belongs to a user whose App Store Connect access is limited to Usual Bot (App Manager is
enough), so it can't touch the team's other apps. Individual keys can't make or download
certificates and profiles, which is why those are made beforehand.

1. An Admin lets that user generate an individual key, under Users and Access › People.
2. Signed in as that user, generate one under Users and Access › Integrations › Individual Keys,
   and download the `.p8`. Apple offers the download once.

### Secrets

They live in the `testflight` environment, which only `main` may use. Set each with
`gh secret set <name> --env testflight -R usual-labs/usual-bot`, which reads the value from
standard input; the files are base64 first, as in `base64 -i Usual.p12 | gh secret set SIGNING_P12 …`.

| Secret | Value |
| --- | --- |
| `APPLE_TEAM_ID` | The team ID, from Membership details in the developer account |
| `SIGNING_P12` | The `.p12`, base64 |
| `SIGNING_P12_PASSWORD` | Its password |
| `PROFILE_IOS_APP`, `PROFILE_IOS_NOTIFICATIONS`, `PROFILE_IOS_SHARE`, `PROFILE_IOS_WIDGETS`, `PROFILE_MAC_APP`, `PROFILE_MAC_NOTIFICATIONS`, `PROFILE_MAC_SHARE`, `PROFILE_MAC_WIDGETS` | The eight profiles, base64 |
| `APPSTORE_API_KEY_ID` | The individual key's ID |
| `APPSTORE_API_KEY_P8` | The contents of its `.p8` file |

### Once a year

The certificates last a year, and a profile stops working when its certificate does. The workflow
fails 30 days before either expires and says which. Make new certificates and profiles as above,
replace `SIGNING_P12`, `SIGNING_P12_PASSWORD` and the eight profile secrets, run the workflow by hand
with **Upload** off, then revoke the old certificates.

## When it fails

- **Signing errors in the archive or export**: Xcode isn't signed in to the team, or the account
  can't make distribution certificates. See setup step 4.
- **The Mac or iPhone upload is refused for an unknown app**: App Store Connect doesn't have that
  platform for the app yet. See setup step 3.
- **The build number is already used**: run the script again a minute later; it takes a new number
  each minute.
- **The workflow says a profile is for another app, lists devices, or expires soon**: replace that
  profile's secret with an App Store profile for the bundle ID it names.
- **The workflow says a profile doesn't have the App Group**: turn App Groups on for that App ID
  with `group.labs.usual.UsualBot`, then make the profile again and replace its secret.
- **The workflow says the `.p12` has no Apple Distribution or Installer certificate**: export it
  again with both certificates selected, as in step 2 of the signing material, and replace
  `SIGNING_P12` and `SIGNING_P12_PASSWORD`.
- **The workflow's export can't find a certificate or profile**: a profile was made with another
  Apple Distribution certificate.
