# Releasing

For maintainers. Usual Bot ships through **TestFlight**, on the Mac and the iPhone alike.
[`scripts/testflight.sh`](../../scripts/testflight.sh) archives both apps with push and uploads
them; Xcode signs them for the App Store and makes the certificates and profiles it needs itself.

Until version 0.3.0, the Mac app was also a notarized download on GitHub and a Homebrew cask. Both
are retired: they couldn't carry push without hand-made Developer ID profiles.

## One-time setup

1. A **paid Apple Developer Program membership**, with Push Notifications, Time Sensitive
   Notifications and Communication Notifications on for the App ID `labs.usual.UsualBot` (an
   approval's notification is time-sensitive; a message shows the Bot's picture). Communication
   Notifications goes on the app's App ID only, not the notification extension's.
2. For sharing from other apps, the widgets and a push's Bot picture, in the
   [developer portal](https://developer.apple.com/account/resources/identifiers/list): the App
   Group `group.labs.usual.UsualBot`, the App IDs `labs.usual.UsualBot.Share`,
   `labs.usual.UsualBot.Widgets` and `labs.usual.UsualBot.NotificationService` (iOS and macOS),
   and **App Groups** turned on with that group for `labs.usual.UsualBot`,
   `labs.usual.UsualBot.Share`, `labs.usual.UsualBot.Widgets` and
   `labs.usual.UsualBot.NotificationService`. Xcode makes these itself when you upload from your
   Mac; the workflow's profiles need them made first.
3. In [App Store Connect](https://appstoreconnect.apple.com), the app `labs.usual.UsualBot` with
   both platforms. If it has only one, open it and add the other with **Add Platform**.
4. In Xcode › Settings › Accounts, an Apple Account that's an **Admin** or the **Account Holder**
   on the team, so Xcode may make distribution certificates.
5. In TestFlight, a test group. For people outside the team, an external group with a public link;
   its **Beta App Description** should say that Usual Bot isn't made by, affiliated with or
   endorsed by Nous Research, the makers of Hermes Agent.
6. The **update check** at `bot.usual.dev`, which tells TestFlight builds that a newer one is out:
   deploy [`Services/updates`](../../Services/updates/README.md) with an App Store Connect key. It also
   gives the React Native app its screens, so deploy it only from the Mac that publishes those. Its
   `BETA_GROUP` names the external group, so the app offers only builds that passed beta review.
7. **Usual Bot for the web's image.** The [Web image workflow](../../.github/workflows/web-image.yml)
   publishes `ghcr.io/usual-labs/usual-bot-web` with the workflow's own token; nothing to set up
   before the first run. After it, open the package on the organization's Packages page and set its
   visibility to **Public** (Package settings › Danger Zone), or nobody can pull it and the update
   check can't see it.

## Merging

We merge fast and fix after. A pull request runs only the Linux jobs (what changed, the checks
that need no Xcode when the app changed, and the web client and its image when something it reads
changed), so it is **not** linted for formatting, tested or built on macOS by CI before it merges:
run `scripts/check.sh` locally first, the only check on macOS before the merge.
CI's macOS job runs after the merge, on the push to main. A run on main is never cancelled: it
finishes, the next push waits behind it, and a newer push replaces the one waiting, so a burst of
merges costs at most two macOS runs and the second covers every commit since the first. When main
goes red, fix it or revert the pull request that broke it.

```sh
gh pr merge <n> --squash --match-head-commit <sha>
```

merges pull request `<n>` once `build` passes, and refuses if its head is no longer `<sha>`, so
what merges is what you reviewed.

## Versions and builds

- **Every upload is a release with its own version.** `scripts/version.sh` works it out from what
  merged since the last upload: the next minor version (0.8.3 → 0.9.0) when any pull request has an
  entry under `### Added`, otherwise the next patch (0.8.3 → 0.8.4), including when the pull
  requests have no entry at all, as Dependabot's don't. A major version, or a minor one without an
  `Added` entry, only by hand: set `VERSION_BUMP=major` or `VERSION_BUMP=minor` for that one upload
  (the TestFlight workflow's **Version bump** input does the same). `scripts/version.sh --dry-run`
  prints what the next upload would get without building anything.
- **The last version comes from tags.** Each upload tags the commit it built `vX.Y.Z`, with the
  build in the tag's message (`Usual Bot 0.8.4 (202612180130)`), and the next upload starts from the
  newest such tag its commit reaches. `scripts/version.sh --tag` makes the tag. The repository's
  "Release tags" ruleset protects `v*` tags, so pushing one takes a maintainer with its bypass. The
  prefix is named once in `scripts/version.sh` and once in the Web image workflow. Nothing on `main` changes per upload. `MARKETING_VERSION` in
  `Config/Shared.xcconfig` is `0.0.0`: it's only what a local build shows. Uploads up to 0.8.0
  were tagged `testflight/<build>` only; `version.sh` reads their version from the xcconfig on that
  commit, so the first tagged version comes after 0.8.0.
- **The cost:** Apple gives the first build of each version a full beta review, so external testers
  may wait up to a day for every build submitted, which is why only the nightly one is. The internal group still gets each build as soon as Apple
  has processed it.
- **No patch releases off a branch.** Every version comes from `main`. A patch built from an older
  tag would get a later build number than newer versions, and the update check, which compares
  builds, would offer it to testers on those and take features away.
- **The build number** is the upload time in UTC, such as 202612032330. Apple wants it higher on
  every upload, and on the Mac higher across versions too. The time does both, and the app's update
  check compares builds as numbers. Settings shows only the version; a problem report and the launch
  log carry the build.
- **The tag publishes the web image** of that commit as `:<version>`, `:<build>` and `:latest`, so
  the web and the apps carry the same versions and builds; self-hosted images that check for updates
  see it within six hours.
- **`CHANGELOG.md`** isn't written by uploads. To bring it up to date, run `scripts/changelog.sh
  --file` in an ordinary pull request: it adds a section for each `v` tag newer than the file's top
  heading, with the entries merged since the tag before it, which you can then reorder and edit.

## The Electron and React Native apps

They're still being tested, so nothing here is released yet, and the steps for signing and uploading them come when they
take over. Their numbers are ready:

1. On the commit you're releasing, with everything committed:

   ```sh
   node scripts/release-numbers.mjs --dry-run   # what it would be
   node scripts/release-numbers.mjs             # makes it, and pushes the plugin's tag when the plugin changed
   ```

   It takes the version from `scripts/version.sh`, so `VERSION_BUMP` works here too, and writes `release-numbers.json`,
   which every build from that commit reads. Running it again for the same commit changes nothing.
2. Build: `pnpm package` in `Desktop/`, `pnpm publish-update` in `Mobile/`. Each carries the number and the plugin's
   exact commit. The iPhone's store build isn't connected yet: `expo.version` in `Mobile/app.json` is `0.0.1`.
3. Tag the release with `scripts/version.sh --tag`, as above, once it's out, with the version in `release-numbers.json`. The web image takes its plugin from the
   plugin's tag.

**The first one will be 0.24.0,** whatever `scripts/version.sh` says: the plugin is at 0.23.0 already, and the number they
share has to be above it. The script does that by itself. Don't use `VERSION_BUMP=major` for it: 1.0.0 waits for the
maintainer's word.

## Uploading

1. **Check CI is green** on the commit you want to ship.
2. **Upload.** An agent runs the `testflight-upload` skill (`.agents/skills`), which uploads the
   newest commit on `main` and tags it. Uploads asked for by hand, at any time, reach the internal
   group only. The one scheduled upload, each night at 23:30, also does step 3 with the external
   group for the newest build, even when nothing merged since the last upload, with What to Test
   covering everything since the last build submitted for review. So outside testers get one build,
   and Apple reviews one version, a day. By hand, run the
   **TestFlight** workflow from the Actions tab (see [From GitHub Actions](#from-github-actions)), or
   from your Mac, with a clean working tree:

   ```sh
   DEVELOPMENT_TEAM=<team ID> scripts/testflight.sh
   ```

   It works out the version, archives the Mac and iPhone apps with the current time as the build
   number, and uploads them. It needs `gh`, signed in, to read the pull requests. `--check` signs and
   exports into `build/TestFlight` without uploading; `mac` or `iphone` does one.

   The first upload of a new version makes App Store Connect create it, and the other platform's
   upload a few minutes later can be turned away with "This resource is currently being updated.
   An update initiated by another request is still in progress." The script waits that out,
   trying again after 1, 2, 4 and 8 minutes. Any other failed upload doesn't stop the other
   platform's, and the script ends with `Not uploaded: <platform>`. To upload only that platform
   under the version and build the other already has, from the same commit:

   ```sh
   TESTFLIGHT_VERSION=<version> TESTFLIGHT_BUILD=<build> DEVELOPMENT_TEAM=<team ID> scripts/testflight.sh iphone
   ```

   The workflow and the script don't tag the commit. After either, tag it with the version and build
   the log's `Usual Bot <version> (<build>)` line names, and push the tag, or the next upload takes
   the same version:

   ```sh
   git push origin "refs/tags/$(scripts/version.sh --tag <version> <build>)"
   ```
3. **Hand it to testers.** Apple processes each build in a few minutes and sends an email. Answer
   the export compliance question if App Store Connect asks, and add the builds to the test groups.

   The **Beta Review** workflow does the external part: it sets What to Test, adds the newest
   processed build (or the one you name) to the external group and submits it for review. With
   **Submit** off it only says what it would do. A named build is waited for until App Store
   Connect lists it as processed and ready for review, up to an hour, so it can run straight after
   an upload. Both apps are handled at once; when either isn't submitted, the run fails with a line
   saying which build and why. From a terminal:

   ```sh
   gh workflow run beta-review.yml -f submit=true -f what_to_test="$(scripts/changelog.sh --what-to-test --since <last upload's commit>)"
   ```

   `node scripts/beta-review.mjs` does the same from a Mac, with the key in
   `APP_STORE_CONNECT_KEY_ID` and `APP_STORE_CONNECT_KEY_PATH`. `scripts/version.sh --last` prints
   the last upload's commit.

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
  since the last nightly does nothing. Each build gets its own version, as above; tag its commit
  afterwards. From a Mac, the `testflight-upload` skill does the same and tags it; its nightly run
  also hands the newest build to the external group.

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

   The app's App ID needs Push Notifications, Time Sensitive Notifications and Communication
   Notifications on, and the app, the share extension, the widgets and the notification extension
   need App Groups with `group.labs.usual.UsualBot` (setup steps 1–2). A profile made before a
   capability was turned on doesn't carry it: make the app's and the notification extension's
   profiles again after adding the group, Time Sensitive Notifications or Communication
   Notifications. The workflow reads each profile's name from the file, so name them as you like.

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
