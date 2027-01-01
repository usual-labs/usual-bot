# Usual Bot's updates

One Cloudflare Worker for everything the apps ask about newer versions. It does three jobs:

- **Tells the Mac app which version it should be on,** and where to download it.
- **Gives the iPhone app its new screens** without an install.
- **Says which TestFlight build is the newest,** for the iPhone app, which asks. An app can't ask
  TestFlight that, so the Worker asks App Store Connect.

Each app can ask for **betas**: versions everyone else gets later, or never.

It also has a page that can stop a bad version of either app.

It answers at `bot.usual.dev`, which is built into every app, so that address has to stay.

## Addresses

| Address | Who asks | What for |
|---|---|---|
| `GET /v1/latest` | The iPhone app, and older TestFlight builds | The newest build of each app |
| `GET /mac?version=<its own>` | The Mac app | Which version it should have instead |
| `GET /mac/<version>` | The Mac app's updater | Where that version is |
| `GET /manifest` | The iPhone app | Whether there are newer screens |
| `GET /files/<name>` | The iPhone app | The code and pictures of those screens |
| `GET /published` | A Mac that's about to publish | Everything iPhones are offered now |
| `GET /versions` | A maintainer, signed in | What's published, and who's on what |
| `POST /versions/stop` | That page | Stops a version |
| `POST /versions/offer` | That page | Offers a stopped Mac version again |

Anything else answers 404, `Not found`.

### `GET /v1/latest`

Nothing is sent but the address. The iPhone app asks when it opens and when you come back to it, and offers to open TestFlight
when `ios.build` is newer than its own. Older TestFlight builds, also the Mac's, ask too.

```json
{
  "app": "1234567890",
  "macos": { "version": "0.5.0", "build": "202611090217" },
  "ios": { "version": "0.5.0", "build": "202611090217" }
}
```

- `app` is the app's Apple ID, which the app needs to open its page in TestFlight
  (`itms-beta://beta.itunes.apple.com/v1/app/<app>`).
- `macos` and `ios` are `null` when there's no build. With `BETA_GROUP` set to an external group's name
  in `wrangler.toml`, as it is, only builds given to that group that passed beta review are offered.
  Internal testers then hear about those builds only. With it empty, it's the newest processed, unexpired
  build.

The answer is cached for an hour. When App Store Connect can't be reached it's 502,
`{ "error": "Couldn't reach App Store Connect." }`, cached for five minutes, and the app keeps what it
knew. Anything but GET and HEAD is 405, `{ "error": "Use GET." }`.

### `GET /mac`

The app asks 5 seconds after it opens and then every hour. `count=1` comes with the first check of a day, and
`was=<version>` when it was counted under another version that day, and `channel=beta` from a Mac that gets betas. Nothing else is sent.

- **204, empty:** it has the version it should.
- **200:** it should have this one instead: a newer version, or the one before when its own was stopped.

  ```json
  {
    "url": "https://github.com/usual-labs/usual-bot/releases/download/v0.24.1/Usual-Bot-0.24.1.zip",
    "name": "0.24.1",
    "notes": "Faster chat list",
    "pub_date": "2026-12-28T16:53:19Z"
  }
  ```
- **400:** the version is missing or misshapen. **405:** not GET or HEAD.

`GET /mac/<version>` has the same answer for one version, for the updater inside the app (Squirrel), which
downloads it. 404 when that version was stopped or never published.

### `GET /manifest`

The app asks when it opens and each time it comes to the front, over the open
[Expo Updates protocol](https://docs.expo.dev/technical-specs/expo-updates-1/). Expo's own service isn't
involved. It's all in the request's headers:

| Header | What it says |
|---|---|
| `expo-platform` | `ios` |
| `expo-runtime-version` | The native build, a fingerprint of everything native in it |
| `expo-current-update-id` | The version that's running |
| `expo-extra-params` | `channel="beta"` from a phone that gets betas. On the first check of a day, or after a version didn't start, also `count="<version>"`, `was="<version>"` when it was counted under another today, `failed="<version>"` |

Expo's client sends more, such as a random install ID and, after a launch that failed, the first 1,024
characters of the error. The Worker doesn't read, keep or log them.

- **204, empty:** the app has the newest, or there's nothing for its native build.
- **200:** the newest screens, or the way back when they were stopped. `expo-signature` holds the
  signature, which the app checks against the certificate it was built with.

  ```json
  {
    "id": "912da6d1-…",
    "createdAt": "2026-12-28T16:53:19.462Z",
    "runtimeVersion": "152ac3ea…",
    "launchAsset": { "hash": "dqGW0t…", "key": "7e2230…", "contentType": "application/javascript", "url": "https://bot.usual.dev/files/76a196….js" },
    "assets": [
      { "hash": "LN_rjl…", "key": "7d4054…", "contentType": "image/png", "fileExtension": ".png", "url": "https://bot.usual.dev/files/2cdfeb….png" }
    ],
    "metadata": {},
    "extra": {
      "expoClient": { "name": "…" },
      "made": { "commit": "69970fd7", "words": "Faster chat list" }
    }
  }
  ```

  `extra.expoClient` is `Mobile/app.json`. A way back also has `extra.returnsTo`, the IDs of the version it
  goes back to and when that was made.
- **400:** the platform or native build is missing or misshapen. **405:** not GET or HEAD.

### `GET /files/<name>`

The code and pictures, named by their contents (SHA-256), so a phone downloads only what changed. Kept
for good by whoever downloads them. Cloudflare serves them without running the Worker.

### `GET /published`

What `/manifest` can answer, for every native build at once: each one's newest screens, the way back, and what came
before, betas too. All of it is signed, and phones are given the same. `live.mjs` reads it.

### `GET /versions`

A web page: what's published, how many apps are on what for the last 14 days (`?days=30` for 30), and Stop.
The iPhone's first, and the Mac's at `?app=mac`. 404 for anyone Cloudflare Access didn't sign in.

### `POST /versions/stop`

Sends the form fields `app` (`mac` or `iphone`) and `id`, the version to stop. 303 back to `/versions` when it's stopped, 409 with the page
when that version isn't the newest any more, 403 when another site sent it, 404 when nobody is signed in.

## Publish a Mac version

`node scripts/release.mjs mac` does it, or `node scripts/release.mjs` for both apps
([Releasing](../../docs/guides/releasing.md)). The version's number comes from its tag, `v<version>`
(`scripts/release-numbers.mjs`). Once the app is packaged and Apple has checked it, the script runs this in
`Desktop/`, with `gh` and Wrangler signed in:

```sh
pnpm publish-update --words="Faster chat list"
```

It makes the GitHub release if it isn't there, puts the app and its disk image on it, then adds a row to
the database. It doesn't deploy the Worker.

- **What's published is never replaced.** Macs tell versions apart by their number, so a fix is a new version.
- **Every version stays on GitHub:** an older one is what a stopped one goes back to.
- **A Mac takes only an app signed with the same certificate,** so whoever changes the database can send it to
  an older version of ours, and to nothing else.
- **To try it on one Mac,** add `--here` to an app packaged with a number below the ones that are out
  (`USUALBOT_VERSION=0.0.2 pnpm package`): the download stays in `/Users/Shared`. The next real version
  takes these out of the list.

## Publish new iPhone screens

`node scripts/release.mjs` does it when a release changed nothing native ([Releasing](../../docs/guides/releasing.md#quick-update-or-testflight)). By hand:

From `Mobile/`, with Wrangler signed in to the account that holds the Worker (set
`CLOUDFLARE_ACCOUNT_ID` if your login sees several):

```sh
pnpm publish-update            # --dry-run builds and signs, and publishes nothing
pnpm publish-update --words="Faster chat list"   # what's new, in place of the last commit's words
```

**It deploys the whole Worker,** `/v1/latest` with it, as this checkout has it.

- **The signing key** is at `~/.config/usual-bot/app-updates-key.pem`, or where
  `USUALBOT_UPDATES_KEY` says, and never in the repository. The app holds its certificate
  (`Mobile/certs/app-updates.pem`) and refuses anything else, so a break-in here can't put code on a
  phone. Without the key, only a new install can change the app.
- **Any Mac with the key can publish.** A deploy replaces everything in `public/`, so the script first fills it with
  what's live (`live.mjs`), and checks each part against the app's certificate. **Before a deploy by hand, run
  `node live.mjs`**: with an older copy, native builds missing from it would stop being offered anything.
- **To go back**, stop the version (below), or publish the older commit again. The app only ever moves
  to a newer publish.
- **New screens that fail before anything shows** are dropped by Expo, which starts the older ones and
  doesn't try them again. The app says so in its log (`problem.update_failed`, with the update's first
  eight characters) and in Settings. A failure after that is an ordinary crash: publish a fix.

## Betas

`node scripts/release.mjs beta` makes one and `--promote` gives it to everyone ([Releasing](../../docs/guides/releasing.md#a-beta)).

- **An iPhone's** sits beside what everyone gets, in the same signed file (`Mobile/scripts/offers.mjs`). Promoting it moves
  it over, byte for byte, and deploys: that needs no key.
- **A Mac's** is in a table of its own, `mac_betas`, and promoting it moves the row to `mac`. So a Worker from before betas
  can't give one to everybody.
- **Its way back is what everyone gets,** not the beta before it: that one was never out for everyone, and a promoted beta keeps its
  way back.
- **An app that stops asking isn't sent back.** It would have to open what a newer version saved.
- A script that publishes makes the tables that are missing. **Before a deploy by hand, run the `d1 execute` line under
  [Set it up](#set-it-up)**: it leaves the tables that are there alone. Without `mac_betas` there are no betas for the Mac, and all else works.

## Stop a version

Press Stop at `bot.usual.dev/versions`. From then on nobody else gets it, and those who have it go back to the
version before.

**A Mac** downloads the version before within the hour, or when you choose Check for Updates, and asks to
restart. It also comes back when the app is next quit. Offer Again undoes a stop.

- **It opens what the newer one saved,** so a version has to leave its files readable for the one before it.
- **A version that can't start** still offers to look for an update, before it needs anything else to work.
- **GitHub still gives it to new people:** its release is the newest there, and the download page links to
  that. Make the one before the latest release again, or publish a fix.

**An iPhone** goes back by itself: the next time the app is open on its list of chats and nobody has touched it
for a moment, or when it next starts. To offer a stopped version again, publish it again.

- **The way back is signed when a version is published**, not when it's stopped: the version phones
  have at that moment, over again, dated a second after the new one (`Mobile/scripts/back.mjs`). The page
  has no key and only chooses between the two, so a break-in there can't put code on a phone either.
- **The first version for an install goes back to what the app came with,** made again from the commit of its TestFlight build. A
  release does that; `pnpm publish-update` needs `--installed=<commit>` for it. Without it, stopping the first one
  only keeps it from other phones.
- **Only the screens.** The app itself comes from Apple, and an installed one can't be pulled back.
- **Who gets in** is Cloudflare Access's to say, and the Worker checks its signature again
  (`src/access.js`), so the page is shut when Access is missing. It's for the members of the Cloudflare
  account.

## What it keeps

The Mac's versions and betas, which versions were stopped, and how many iPhones and Macs were on each version each day: a
row per day and version in D1 (`schema.sql`), and nothing about the phone or the Mac. Settings says so in
both. Nothing at all is kept about a `/v1/latest`.

**Anyone can send made-up counts,** as with any open counter: it's a guide, not an audit. The limit, 10 a
minute for one address, is loose: Cloudflare refused 49 of 60 sent over one connection, and none of 80
sent over a new one each.

## Set it up

1. **A key.** An App Store Connect API key. It only reads apps and builds here, but holds whatever
   its role allows, so give it the least you can: a team key with the **Developer** role, or an
   individual key from a user limited to Usual Bot. A team key also needs `ASC_ISSUER_ID`, the
   issuer ID at the top of App Store Connect's Team Keys page; an individual key leaves it unset.
2. **Secrets and the database**, from this folder, with Wrangler signed in to the account that holds the
   Worker. `wrangler.toml` names no account, so if your login sees several, set
   `CLOUDFLARE_ACCOUNT_ID` to that account's ID in your shell first.

   ```sh
   npx wrangler@4 secret put ASC_KEY < ApiKey_XXXXXXXXXX.p8
   npx wrangler@4 secret put ASC_KEY_ID
   npx wrangler@4 secret put ASC_ISSUER_ID
   npx wrangler@4 d1 create usual-bot-updates     # put its database_id in wrangler.toml
   npx wrangler@4 d1 execute usual-bot-updates --remote --file schema.sql
   ```

3. **The page:** in Zero Trust, make a self-hosted application for `<your address>/versions` with a policy
   for whoever may stop a version, and put its team domain and audience tag in `wrangler.toml`.
4. **Deploy:** make an empty `public/` here, then `npx wrangler@4 deploy`. After this first time, `node live.mjs`
   comes before a deploy, or `pnpm publish-update` in `Mobile/` does both.
5. **Check it:** `curl -s https://bot.usual.dev/v1/latest` shows the latest build numbers, which
   should match TestFlight.

A fork with its own bundle ID sets `BUNDLE_ID` and the routes, its own address in
`USUALBOT_DESKTOP_FEED` when it packages the Mac app and in `updates.url` in `Mobile/app.json`, and makes its
own signing key: `npx expo-updates codesigning:generate`.

Tests: `node --test Services/updates/test/*.test.mjs`, from the top of the repository.
