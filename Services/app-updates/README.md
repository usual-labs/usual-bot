# Screens for the React Native app

A Cloudflare Worker at `updates.usual.dev` that gives the iPhone trial (`Mobile/`) its new screens
without an install. The app asks it when it opens and each time it comes to the front, over the
open [Expo Updates protocol](https://docs.expo.dev/technical-specs/expo-updates-1/). Expo's own
service isn't involved.

`GET /manifest` answers with the newest screens for the native build that asks, or 204 when it has
them already or there are none for it. `/files/…` holds the code and pictures, named by their
contents, so a phone downloads only what changed. The app sends a random install ID, as Expo's
client does; the Worker doesn't read, keep or log it.

## Publish

From `Mobile/`, with Wrangler signed in to the account that holds the Worker (set
`CLOUDFLARE_ACCOUNT_ID` if your login sees several):

```sh
pnpm publish-update            # --dry-run builds and signs, and publishes nothing
```

- **The signing key** is at `~/.config/usual-bot/app-updates-key.pem`, or where
  `USUALBOT_UPDATES_KEY` says, and never in the repository. The app holds its certificate
  (`Mobile/certs/app-updates.pem`) and refuses anything else, so a break-in here can't put code on a
  phone. Without the key, only a new install can change the app.
- **`public/` is what's live**, made by the script and not committed. Publish from the Mac that has
  it: from another, older native builds stop being offered anything (they keep the screens they have).
- **To go back**, publish the older commit again. The app only ever moves to a newer publish.
- **New screens that fail before anything shows** are dropped by Expo, which starts the older ones and
  doesn't try them again. The app says so in its log (`problem.update_failed`, with the update's first
  eight characters) and in Settings. A failure after that is an ordinary crash: publish a fix.

A fork changes the route in `wrangler.toml` and `updates.url` in `Mobile/app.json`, and makes its own
key: `npx expo-updates codesigning:generate`.
