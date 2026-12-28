# Screens for the React Native app

A Cloudflare Worker at `updates.usual.dev` that gives the iPhone trial (`Mobile/`) its new screens
without an install. The app asks it when it opens and each time it comes to the front, over the
open [Expo Updates protocol](https://docs.expo.dev/technical-specs/expo-updates-1/). Expo's own
service isn't involved.

`GET /manifest` answers with the newest screens for the native build that asks, or 204 when it has
them already or there are none for it. `/files/…` holds the code and pictures, named by their
contents, so a phone downloads only what changed. The app sends a random install ID, as Expo's
client does; the Worker doesn't read, keep or log it. What it keeps is which versions were stopped, and
daily totals (below).

## Publish

From `Mobile/`, with Wrangler signed in to the account that holds the Worker (set
`CLOUDFLARE_ACCOUNT_ID` if your login sees several):

```sh
pnpm publish-update            # --dry-run builds and signs, and publishes nothing
pnpm publish-update --words="Faster chat list"   # what's new, in place of the last commit's words
```

- **The signing key** is at `~/.config/usual-bot/app-updates-key.pem`, or where
  `USUALBOT_UPDATES_KEY` says, and never in the repository. The app holds its certificate
  (`Mobile/certs/app-updates.pem`) and refuses anything else, so a break-in here can't put code on a
  phone. Without the key, only a new install can change the app.
- **`public/` is what's live**, made by the script and not committed. Publish from the Mac that has
  it: from another, older native builds stop being offered anything (they keep the screens they have).
- **To go back**, stop the version (below), or publish the older commit again. The app only ever moves
  to a newer publish.
- **New screens that fail before anything shows** are dropped by Expo, which starts the older ones and
  doesn't try them again. The app says so in its log (`problem.update_failed`, with the update's first
  eight characters) and in Settings. A failure after that is an ordinary crash: publish a fix.

## Stop a version

`updates.usual.dev/versions` shows what's published, how many apps are on what, and has a Stop for each
install's newest version.
From then on nobody else gets it, and a phone that has it goes back to the version before by itself: the
next time the app is open on its list of chats and nobody has touched it for a moment, or when it next
starts. To offer a stopped version again, publish it again.

- **The way back is signed when a version is published**, not when it's stopped: the version phones
  have at that moment, over again, dated a second after the new one (`Mobile/scripts/back.mjs`). The page
  has no key and only chooses between the two, so a break-in there can't put code on a phone either.
- **The first version for an install has no way back.** Stopping it keeps it from other phones; those
  that have it wait for a fix.
- **Only iPhone screens.** An installed app can't be pulled back, and the Mac app doesn't fetch its own
  updates yet.
- **Who gets in** is Cloudflare Access's to say, and the Worker checks its signature again
  (`src/access.js`), so the page is shut when Access is missing. It's for the members of the Cloudflare
  account.

## Who's on what

An update check says which version is running, as this service has to know what's newer. The first
check of a day also says it's the first, and a new version that didn't start is said once
(`Mobile/src/versionCount.ts`). That adds one to a total in D1: a row per day and version, and
nothing about the phone. It isn't part of the switch below, because nothing leaves the phone for it
that a check doesn't need, and nothing is kept that's the phone's. Settings › Privacy says so.

Only iPhones: the Mac app doesn't look for updates yet.

## Which features are used

Settings › Privacy › Share anonymous usage is off until someone turns it on, on iPhone and Mac. The
self-hosted web client has no such setting and sends nothing. While it's on, an app says once a day which
features were used on days that are over, to `POST /count`. `Web/shared/usage.ts` is everything it can say.

- **Only totals are kept** ("27 December, iPhone, Dictation: 14 apps"). A count has no ID, not even a
  random one, and the address it came from is used only to refuse a flood. So nobody can be followed from one
  day to the next, and there are no funnels and no retention to look at.
- **They go on to PostHog** every six hours: `app_used` and `feature_used`, one event per total, with
  the number in `apps`. Sum that; the number of events says nothing. Apps never talk to PostHog. Until
  there's a `POSTHOG_KEY`, totals wait in D1.

**Anyone can send made-up counts** of both kinds, as with any open counter: it's a guide, not an audit. The
limit, 10 a minute for one address, is loose: Cloudflare refused 49 of 60 sent over one connection, and none
of 80 sent over a new one each.

Tests: `node --test Services/app-updates/test/*.test.mjs`, from the top of the repository.

## Set it up

A fork changes the route in `wrangler.toml`, `updates.url` in `Mobile/app.json` and `countsAddress` in
`Web/shared/usage.ts`, and makes its own key: `npx expo-updates codesigning:generate`. For stopping and
counting, from this folder:

```sh
npx wrangler@4 d1 create usual-bot-app-updates     # put its database_id in wrangler.toml
npx wrangler@4 d1 execute usual-bot-app-updates --remote --file schema.sql
```

Then, in Zero Trust, make a self-hosted application for `<your address>/versions` with a policy for
whoever may stop a version, and put its team domain and audience tag in `wrangler.toml`.

For features in PostHog, put its address in `POSTHOG_HOST` and its project's key in a secret: `npx
wrangler@4 secret put POSTHOG_KEY`. Turn on *Discard client IP data* in that project.
