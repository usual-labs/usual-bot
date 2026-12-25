# Troubleshooting

Each heading is a message the app shows or a problem people run into, with what causes it and
what to do. Errors also show a short code such as `UB-CONN-401`: [Error codes](error-codes.md)
lists them all. To tell us about a problem, use Report a Problem
([user guide](user-guide.md#reporting-a-problem)); it shows everything it includes before you send
it.

## Connecting and signing in

### "Can't reach the gateway" / "Can't reach … Check that Tailscale is on and signed in."

The device can't open a connection to the address you entered.

- Check the address and port, for example `100.101.102.103:9120` for the gateway's Webapp or
  `100.101.102.103:9119` for the dashboard.
- For a Tailscale address (`100.x.y.z` or a `.ts.net` name), make sure Tailscale is on and signed
  in **on this device**. On iPhone this is the most common cause; there you can also turn on
  **Built-in Tailscale** (connect screen, or Settings › your gateway) instead of the VPN.
- Make sure the Webapp (or the dashboard) listens on that address, not only on `127.0.0.1`
  ([Getting started](getting-started.md#it-must-be-reachable-from-your-device)).
  `hermes webapp --status` on the gateway says whether the Webapp is serving and, if not, why.
- From the same device or network, `curl http://<address>/api/status` should answer.

### "… is on the public internet, so use https:// to keep your sign-in private."

You entered `http://` with a public address. Usual Bot only sends a sign-in over plain `http` to
private and Tailscale addresses. Put the gateway behind `https`, or reach it over Tailscale.

### "This gateway has no browser sign-in. Update Hermes."

The gateway's `/api/status` doesn't list `native_pkce` in `auth_flows`. Either Hermes on the
gateway is too old, or it has no interactive sign-in set up (a username and password, or OAuth). Update Hermes and set up a sign-in; see
[Get your gateway ready](getting-started.md#2-get-your-gateway-ready).

### "Sign-in didn't finish" or "Sign-in was cancelled"

The browser didn't hand the sign-in back. Try again, and finish signing in on the gateway's page.
On the Mac, the page opens in your default browser; when it says you can close the tab, switch back
to Usual Bot. Security software that blocks apps from listening on `127.0.0.1` can also stop it.

### "Your sign-in expired. Sign in again."

The gateway ended the session: you signed out elsewhere, the refresh token expired after a long
time offline, or the gateway's sign-in settings changed. Sign in again.

### "Connected to the dashboard, so routines and other Bots can't post in chats"

You're signed in to the Hermes dashboard (`hermes dashboard`). Chats work, but the dashboard holds
your Bot Chats itself, so the gateway can't deliver into them: a routine whose results go to the
chat, or a message from another Bot, never arrives while Usual Bot is connected. Turn on the
gateway's Webapp and sign in with its address instead
([Get your gateway ready](getting-started.md#2-get-your-gateway-ready)).

## On the Mac

### The Mac asks for my Keychain password after every build

Without an Apple team, each build is signed "to run locally" with a signature that changes every
time, and the Keychain treats each build as a new app. Choose **Always Allow**, or set
`DEVELOPMENT_TEAM` in `Config/Local.xcconfig` (see
[Run it on your iPhone](getting-started.md#run-it-on-your-iphone)) so builds keep one signature.
After the first signed build, macOS asks once more; then it stops.

### The Dock shows a blank icon

macOS caches an app's icon from the first time it saw that copy. Quit Usual Bot, then:

```sh
touch path/to/UsualBot.app
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f path/to/UsualBot.app
killall Dock
```

### ⌥Space doesn't open the quick message panel

If another app holds ⌥Space (some launchers and input-source switchers do), Usual Bot uses ⌃⌥Space;
the menu bar shows which one it got. Pick your own combination in Settings › Quick Message, or open
Quick Message from the menu bar. Usual Bot has to be running; it stays in the menu bar after you close its window.

## Chats

### "/retry didn't run: retry does not support media …"

Hermes can't retry a message that had an image or file attached. Send the message again with the
attachment instead.

### "The answer was lost while Usual Bot was offline. Ask again."

When the connection drops, the app catches up on what it missed when it reconnects. If the gateway
restarted or dropped the chat's live session in between, a side answer or reply can't be
recovered, and the chat says so rather than waiting forever. Ask again. A background task that was
only starting gets a similar note: if no result comes, start it again.

### An image in a reply shows as a file tile

The app couldn't load the file the Bot named; hover the tile to see why. Common causes are a
relative path or a file the gateway doesn't let apps read. Ask the Bot for the full path, or to
save the image again.

## Voice

### "The microphone is off for Usual Bot"

Allow the microphone in **System Settings › Privacy & Security › Microphone** on the Mac, or
**Settings › Usual Bot** on iPhone. Dictation also needs **Speech Recognition**.

### GPT-Live isn't offered, or "GPT-Live can't start"

GPT-Live runs through your gateway with an OpenAI key, a ChatGPT sign-in (`hermes auth add
openai-codex`) or a paid Nous account. The call shows the gateway's reason when it has none of them;
set one up there, then try again. On-device calls work without it.

### A GPT-Live call connects but nothing answers

If no words come back within about 12 seconds of the greeting or of you first speaking, the call
ends and says so. A sign-in error or a limit error before GPT-Live has said anything also ends
the call; a refused request does not. Until GPT-Live shows the call is live, you hear nothing
from it, not even background hiss. Sign in again, try later, or choose another engine in call
settings. "A voice protocol Usual Bot doesn't know" means the gateway's Hermes is newer than
this app: update Usual Bot.

### A call doesn't hear you

The dots move but nothing happens. After a few seconds the bar says what's wrong. For a Gateway call: speak up or move closer to the microphone (a headset's
microphone hears you best), or tap **Use On-device**. For an On-device call: check the language
in call settings is the one you speak, and that Dictation is on in **System Settings › Keyboard**
(**Settings › General › Keyboard** on iPhone), or tap **Use Gateway**.

### A Gateway call can't hear you or doesn't speak

Gateway calls use the Bot's speech-to-text and text-to-speech settings in Hermes. The call says
which one is missing or off: set it up on the gateway, or tap **Use On-device** to carry on with
your device's speech. "Update Hermes" means the gateway is too old for Gateway calls.
If the call says the gateway's voice came back as noise, it stopped before playing it. Try again,
and if it keeps happening, check the text-to-speech provider set up in Hermes.

## Still stuck?

If you use a coding agent, it can investigate with you. Paste this into a new session:

```text
Help me with a problem in Usual Bot. Follow this playbook:
https://raw.githubusercontent.com/usual-labs/usual-bot/main/.github/triage/PLAYBOOK.md
```

It looks at the app's logs and source, keeps your tokens and conversations out of it, and shows you
any issue before it posts one.

Search the existing issues, or open a new one with the bug report form. Include the app version,
your Hermes version, Mac or iPhone, and the exact message. Never paste tokens, real gateway
addresses or private conversations into an issue.
