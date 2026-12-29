# Error codes

Where Usual Bot shows an error, it also shows a short code such as `UB-CONN-401`, and
**Report a Problem** opens the report with the code filled in. A code says only which kind of thing
went wrong: no address, name or words from your gateway. Codes don't change meaning between
versions.

The [user guide](user-guide.md#reporting-a-problem) says what a report includes and how to send
one; [Troubleshooting](troubleshooting.md) has more on most of these.

## Connection: `UB-CONN-…`

Shown while Usual Bot can't keep its link to the gateway: on the Mac in the menu at the foot of the
sidebar and in Settings › Gateway, on iPhone in Settings › your gateway. Usual Bot keeps retrying by
itself; the code is the last reason it got.

| Code | What it means | What to do |
|---|---|---|
| `UB-CONN-UNREACHABLE` | Nothing answered at the gateway's address. | Check the address, that the gateway is running, and, for a Tailscale address, that Tailscale is on and signed in on this device. |
| `UB-CONN-TIMEOUT` | The gateway, or the network on the way, took too long to answer. | Usually passes. If it doesn't, check the network and that the gateway isn't overloaded. |
| `UB-CONN-CLOSED` | The connection was open and then closed, often as the gateway restarted. | Wait a moment; Usual Bot reconnects by itself. |
| `UB-CONN-NETWORK` | This device has no network, or lost it. | Check Wi-Fi or mobile data. |
| `UB-CONN-REFUSED` | The gateway's Webapp turned the connection down. | Update Hermes on the gateway; report it if it's current. |
| `UB-CONN-SIGNIN` | The gateway wants you to sign in again. | Sign in again. |
| `UB-CONN-OTHER` | Anything else. | Report it, with the code. |
| `UB-CONN-<number>` | The gateway answered with that HTTP status, such as `UB-CONN-401` or `UB-CONN-502`. | `401` and `403`: sign in again. `404`: the address isn't the Webapp's. `5xx`: the gateway, or a proxy in front of it, has a problem; check its logs. |
| `UB-CONN-HTTP` | An HTTP status outside 100–599. | Check what's in front of the gateway, such as a proxy. |

## Signing in: `UB-SIGNIN-…`

Shown where you add a gateway or sign in to one, with **Copy** beside it.

| Code | What it means | What to do |
|---|---|---|
| `UB-SIGNIN-ADDRESS` | The address is empty or doesn't look like one. | Enter the gateway's address, such as `100.101.102.103:9120` or `https://hermes.example.com`. |
| `UB-SIGNIN-INSECURE` | Plain `http://` to a public address. | Use `https://`, or reach the gateway over Tailscale. |
| `UB-SIGNIN-LIMIT` | Usual Bot already keeps two gateways. | Sign out of one first. |
| `UB-SIGNIN-ENDED` | The saved sign-in expired or was turned down. | Sign in again. |
| `UB-SIGNIN-FAILED` | The username or password is wrong, or the sign-in in the browser didn't finish. | Try again. After signing in in a browser, copy the whole address it ended on. |
| `UB-SIGNIN-UNREACHABLE` | Nothing answered at the gateway's address. | As `UB-CONN-UNREACHABLE`. |
| `UB-SIGNIN-NETWORK` | On the Mac, the part of Usual Bot that talks to the gateway stopped. | Quit Usual Bot and open it again. |
| `UB-SIGNIN-REFUSED` | The gateway didn't accept the sign-in. | Start the sign-in again. It has to finish within two minutes. |
| `UB-SIGNIN-429` | Too many tries. | Wait a minute, then sign in again. |
| `UB-SIGNIN-OTHER` | Anything else. | Report it, with the code. |
| `UB-SIGNIN-<number>`, `UB-SIGNIN-HTTP` | The gateway answered with that HTTP status, or one outside 100–599. | As the `UB-CONN-…` code of the same name. |

## A reply that failed: `UB-REPLY-…`

Shown on the card in a chat where a Bot's reply failed, with **Copy** beside it. Hermes's own words
for it are on the card too; the code is only the kind.

| Code | What it means | What to do |
|---|---|---|
| `UB-REPLY-SIGNIN` | The Bot's sign-in to its model provider ended. | **Sign In Again** |
| `UB-REPLY-KEY` | The provider turned down the Bot's API key. | **Update Key** |
| `UB-REPLY-CREDIT` | The provider says the account is out of credit, or refused the message. | **Add Credit** with the provider, or switch model. |
| `UB-REPLY-LIMIT` | A rate or usage limit is used up. | Wait for it to reset (the card can try again then), or switch model. |
| `UB-REPLY-MODEL` | The model can't take this: it's gone, the chat is too long for it, or it refused. | **Switch Model**, or summarise the chat. |
| `UB-REPLY-NOMODEL` | Hermes has no model it can use: none is set up, or the one named is unknown. | **Set Up Model**: sign in or add a key in Settings › Gateway › Models and keys (on iPhone, Settings › your gateway › Models and Keys). |
| `UB-REPLY-CUTOFF` | The reply stopped partway. | **Carry On** |
| `UB-REPLY-OTHER` | Anything else, or a gateway too old to say. | **Try Again**; report it if it keeps happening. |
