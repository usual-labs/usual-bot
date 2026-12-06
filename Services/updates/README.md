# Usual update check

A Cloudflare Worker at `bot.usual.dev` that tells TestFlight builds of Usual Bot which build is the
latest, so the app can offer it. An app can't ask TestFlight that, so the Worker asks App Store
Connect. It also tells official web images (`ghcr.io/usual-labs/usual-bot-web`) which image is the
newest, from the container registry.

Only TestFlight builds (`USUAL_UPDATES = YES`, which `scripts/testflight.sh` sets) and official web
images (`USUALBOT_UPDATES=1`, which the image workflow sets) ask. The request
is a plain `GET` with nothing about the device or the person; the Worker stores nothing and logs
only its own failures.

## API

`GET /v1/latest` answers:

```json
{
  "app": "1234567890",
  "macos": { "version": "0.5.0", "build": "202611090217" },
  "ios": { "version": "0.5.0", "build": "202611090217" },
  "web": { "version": "0.5.0", "build": "202611090217" }
}
```

`app` is the app's Apple ID, which the app needs to open its page in TestFlight
(`itms-beta://beta.itunes.apple.com/v1/app/<app>`). A platform with no build is `null`. Apple's
answer is cached for an hour; when App Store Connect can't be reached it answers 502, cached for five
minutes, and the app keeps what it knew.

`web` is the newest image tagged with a build number, and its version is the image's
`org.opencontainers.image.version` label. It's `null` before the first image, or when the registry
can't be reached; the apps' answer doesn't wait on it failing.

## Which builds

With `BETA_GROUP` empty, it's the newest processed, unexpired build: what internal testers can
install. With `BETA_GROUP` set to an external group's name in `wrangler.toml`, as it is, only builds
given to that group that passed beta review are offered. Internal testers then hear about those
builds only.

## Set it up

1. **A key.** An App Store Connect API key. It only reads apps and builds here, but holds whatever
   its role allows, so give it the least you can: a team key with the **Developer** role, or an
   individual key from a user limited to Usual Bot, as in
   [Releasing](../../docs/guides/releasing.md#the-upload-key).
2. **Secrets and deploy**, from this folder, with Wrangler signed in to the account that holds the
   Worker. `wrangler.toml` names no account, so if your login sees several, set
   `CLOUDFLARE_ACCOUNT_ID` to that account's ID in your shell first. A team key also needs
   `ASC_ISSUER_ID`, the issuer ID at the top of App Store Connect's Team Keys page; an individual
   key leaves it unset.

   ```sh
   npx wrangler@4 secret put ASC_KEY < ApiKey_XXXXXXXXXX.p8
   npx wrangler@4 secret put ASC_KEY_ID
   npx wrangler@4 secret put ASC_ISSUER_ID
   npx wrangler@4 deploy
   ```

3. **Check it:** `curl -s https://bot.usual.dev/v1/latest` shows the latest build numbers, which
   should match TestFlight.

A fork with its own bundle ID sets `BUNDLE_ID` and the route, and its own address in
`USUAL_UPDATES_URL_YES` (`Config/Shared.xcconfig`).
