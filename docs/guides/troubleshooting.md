# Troubleshooting

Each heading is a message Usual Bot shows or a problem people run into, with what causes it and
what to do. Errors also show a short code such as `UB-CONN-401`: [Error codes](error-codes.md)
lists them all. To tell us about a problem, use Report a Problem
([user guide](user-guide.md#reporting-a-problem)); it shows everything it includes before you send
it.

## Connecting and signing in

### "Can't reach …" / "Couldn't reach the gateway at …"

The device can't open a connection to the address you entered.

- Check the address and port, for example `100.101.102.103:9120` for the gateway's Webapp.
- For a Tailscale address (`100.x.y.z` or a `.ts.net` name), make sure Tailscale is on and signed
  in **on this device**. On iPhone this is the most common cause; there you can also turn on
  **Built-in Tailscale** (where you sign in, or Settings › Privacy) instead of the VPN.
- Make sure the Webapp listens on that address, not only on `127.0.0.1`
  ([Getting started](getting-started.md#it-must-be-reachable-from-your-device)).
  `hermes webapp --status` on the gateway says whether the Webapp is serving and, if not, why.
- From the same device or network, `curl http://<address>/api/status` should answer.

### "A gateway on the internet needs https."

You entered `http://` with a public address. Usual Bot only sends a sign-in over plain `http` to
private and Tailscale addresses. Put the gateway behind `https`, or reach it over Tailscale.

### "The gateway didn't start a sign-in"

The address answers, but not with a sign-in Usual Bot can use. Check that it's the Webapp's address
and that the Webapp is on. If both are right, Hermes on the gateway is too old, or has no sign-in
set up (a username and password, or OAuth). Update Hermes and set one up; see
[Get your gateway ready](getting-started.md#2-get-your-gateway-ready).

### The browser ends on a page that doesn't load

That's expected when you sign in through a provider on the Mac, or with Google on iPhone: the
address starts with `http://127.0.0.1`, and nothing answers there. Copy the whole address from the
browser, paste it into Usual Bot within two minutes, and choose **Finish signing in**.

- "That sign-in has expired" or "The gateway didn't accept the sign-in": it took longer than two
  minutes. Start it again.
- "That address doesn't belong to this sign-in": it's from an earlier try. Start again, and paste
  the newest one.

### "Your sign-in expired. Sign in again."

The gateway ended the session: you signed out elsewhere, the sign-in ran out after a long time
offline, or the gateway's sign-in settings changed. Sign in again.

## On the Mac

### "macOS is asking about your Keychain" / "Your saved sign-in is locked"

Usual Bot keeps your saved sign-in encrypted with a key in your Keychain, and macOS can ask before
it hands the key over. Enter your Mac's password in that window and choose **Always Allow**. If you
chose **Deny**, nothing is lost: **Ask Again** brings the window back, or open Usual Bot again.
**Sign In Without Saving** signs you in until you quit.

### ⌥Space doesn't open the quick message panel

If another app holds ⌥Space (some launchers and input-source switchers do), Usual Bot uses ⌃⌥Space;
the menu bar shows which one it got. Pick your own combination in Settings › General › Quick
Message, or open Quick Message from the menu bar. Usual Bot has to be running; it stays in the menu
bar after you close its window.

## Chats

### "/retry didn't run: retry does not support media …"

Hermes can't retry a message that had an image or file attached. Send the message again with the
attachment instead.

### "The answer was lost while Usual Bot was offline. Ask again."

When the connection drops, Usual Bot catches up on what it missed when it reconnects. If the gateway
restarted or dropped the chat's live session in between, a side answer or reply can't be
recovered, and the chat says so rather than waiting forever. Ask again. A background task that was
only starting gets a similar note: if no result comes, start it again.

### An image in a reply doesn't show

Usual Bot couldn't load the file the Bot named. The reply has the file's name with the reason under
it, and **Try Again**. Common causes are a relative path or a file the gateway doesn't let apps
read. Ask the Bot for the full path, or to save the image again.

## Voice

### "The microphone is off for Usual Bot"

Allow the microphone in **System Settings › Privacy & Security › Microphone** on the Mac, or
**Settings › Apps › Usual Bot** on iPhone. Dictation and On-device calls also need **Speech
Recognition**, in the same places.

### GPT-Live isn't offered, or "GPT-Live can't start"

GPT-Live runs through your gateway with an OpenAI key, a ChatGPT sign-in (`hermes auth add
openai-codex`) or a paid Nous account. The call shows the gateway's reason when it has none of them;
set one up there, then try again. On-device calls work without it.

### A GPT-Live call connects but nothing answers

If no words come back within about 12 seconds of the greeting or of you first speaking, the call
ends and says so. A sign-in error or a limit error before GPT-Live has said anything also ends
the call; a refused request does not. Until GPT-Live shows the call is live, you hear nothing
from it, not even background hiss. Sign in again, try later, or choose another engine in call
settings. "A voice protocol Usual Bot doesn't know" means the gateway's Hermes is newer than Usual
Bot: update Usual Bot.

### A call doesn't hear you

You talk and nothing happens. After a few seconds the call says what's wrong. For a Gateway call:
speak up or move closer to the microphone (a headset's microphone hears you best), or choose **Use
On-device**. For an On-device call: check the language in call settings is the one you speak, and
that Dictation is on in **System Settings › Keyboard** (**Settings › General › Keyboard** on
iPhone), or choose **Use Gateway**.

### A Gateway call can't hear you or doesn't speak

Gateway calls use the Bot's speech-to-text and text-to-speech settings in Hermes. The call says
which one is missing or off: set it up on the gateway, or choose **Use On-device** to carry on with
your device's speech. "Update Hermes" means the gateway is too old for Gateway calls.
If the call says the gateway's voice came back as noise, it stopped before playing it. Try again,
and if it keeps happening, check the text-to-speech provider set up in Hermes.

## Still stuck?

If you use a coding agent, it can investigate with you. Paste this into a new session:

```text
Help me with a problem in Usual Bot. Follow this playbook:
https://raw.githubusercontent.com/usual-labs/usual-bot/main/.github/triage/PLAYBOOK.md
```

It looks at Usual Bot's logs and source, keeps your tokens and conversations out of it, and shows you
any issue before it posts one.

Search the existing issues, or open a new one with the bug report form. Include your Hermes
version, Mac or iPhone, which version of Usual Bot (in Settings, under About Usual Bot; on the Mac
that's in General), and the exact message. Never paste tokens, real gateway
addresses or private conversations into an issue.
