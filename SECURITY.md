# Security policy

Usual Bot holds the keys to someone's Hermes agents: a sign-in that can read their conversations
and approve commands on their machines. We take reports about it seriously.

## Reporting a vulnerability

**Please don't open a public issue.** Report it privately through this repository's
**Security › Report a vulnerability** page (GitHub's private vulnerability reporting).

Include what you found, how to reproduce it, which version or commit you tested, and what an
attacker could do with it. Please leave real tokens, gateway addresses and conversations out of
the report; made-up ones are fine.

We aim to acknowledge a report within a week and to keep you updated while we fix it. Once a fix
is released, we're glad to credit you in the advisory and the release notes, unless you'd rather stay
anonymous.

## What's in scope

Problems in this repository's code, for example:

- how the apps sign in, store and refresh tokens (`Web/server`, `Desktop/src/keychain.ts`, `Mobile/src/phone/signIns.ts`);
- a sign-in finishing with an address or code that isn't its own (the `state` and PKCE checks);
- sending a sign-in or token over plain `http`, or to the wrong host;
- another program or website reaching the server inside the Mac app, or a page in the app reaching more than it should;
- the offline copy, notifications or logs exposing conversations;
- the push relay (`Services/push-relay`) or the gateway plugin (`Integrations/usual-bot`)
  letting anyone read a notification, or push to a device that didn't give them its send key;
- the update service (`Services/updates`) giving an app something we didn't sign, or letting anyone but a maintainer
  stop a version;
- a secret or sudo password reaching anything but the gateway that asked for it;
- an approval being granted without the person choosing it.

Problems in **Hermes Agent** itself (the gateway, its sign-in pages, its permissions) belong to the
Hermes project; please report those to
[NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent/security). If you're not
sure which side a problem is on, report it here and we'll help route it.

## Supported versions

Usual Bot is young. Fixes land on `main` and in the next release; older
releases don't get separate patches.

## How the apps and their releases protect you

- **Sign-ins stay on the device.** On the iPhone they're in the Keychain, readable only on this device and only after
  it has been unlocked once since it started. On the Mac they're in one file, sealed with a key in the Keychain.
- **Plain `http` is refused** to public addresses; it's allowed only for private and Tailscale addresses.
- **The Mac app's own server answers only its own windows:** it listens on this Mac alone and wants a secret made
  fresh at each start.
- **Recent chats and unsent drafts are kept on the device**, so they open at once and offline. On the iPhone, iOS encrypts
  them, and they're in no backup. On the Mac they're in your account's own folder, as in other chat apps: FileVault protects them
  when the Mac is off, but a program running as you could read them. Signing out deletes them. The app's lock
  hides them from people at your Mac, not from such programs.
- **Push notifications are sealed** on your gateway with a key only that iPhone and the gateway hold;
  Usual's relay and Apple carry them without being able to read them. The relay stores only each
  device's push token, whether it uses Apple's sandbox and wants background wakes, when it signed
  up, and hashes of its two secrets.
- **Checking for an update sends the app's version**, whether you get betas, and once a day a mark that lets us count how many use each
  version. No ID, no account and nothing about your chats goes with it, and no address is stored.
- **The Mac app is signed and notarized.** It takes an update only from the same Apple team. The iPhone app comes through
  Apple's TestFlight, and takes new screens only when they're signed with a key that isn't on our servers.
- **Every version is tagged** in this repository, and the plugin the apps install is named by its exact commit.
- **Reply shading is off until you turn it on** (Settings › Labs, on each device). It sends long replies, each with your message
  before it, to the service you choose there, with your own key, and asks that nothing be kept. The key is stored
  with your sign-ins on that device. If you choose to sync this setting, the key is also kept on your gateway, in a file only
  its user can read, and anyone who can sign in to that gateway could get it.
- **Diagnostics are off until you turn them on,** stay on the device, and hold no message text, names or addresses.
