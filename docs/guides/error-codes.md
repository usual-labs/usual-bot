# Error codes

Where Usual Bot shows an error, it also shows a short code such as `UB-CONN-401`, with **Copy**
beside it and a **Report a Problem** link that opens the report with the code filled in. A code
says only which kind of thing went wrong: no address, name or words from your gateway. Codes don't
change meaning between versions.

The [user guide](user-guide.md#reporting-a-problem) says what a report includes and how to send
one; [Troubleshooting](troubleshooting.md) has more on most of these.

## Connection: `UB-CONN-…`

Shown while the app can't keep its link to the gateway: in the gateway menu (the Mac sidebar's
footer, the iPhone's gateway button) and in Settings › Gateway. The app keeps retrying by
itself; the code is the last reason it got.

| Code | What it means | What to do |
|---|---|---|
| `UB-CONN-UNREACHABLE` | Nothing answered at the gateway's address. | Check the address, that the gateway is running, and, for a Tailscale address, that Tailscale is on and signed in on this device. |
| `UB-CONN-TIMEOUT` | The gateway, or the network on the way, took too long to answer. | Usually passes. If it doesn't, check the network and that the gateway isn't overloaded. |
| `UB-CONN-CLOSED` | The connection was open and then closed, often as the gateway restarted. | Wait a moment; the app reconnects by itself. |
| `UB-CONN-NETWORK` | This device has no network, or lost it. | Check Wi-Fi or mobile data. |
| `UB-CONN-DNS` | The gateway's name couldn't be looked up. | Check the address. For a `.ts.net` name, check Tailscale is on. |
| `UB-CONN-TLS` | The secure connection failed, often over the gateway's certificate. | Check the gateway's `https` certificate is valid and not expired. |
| `UB-CONN-URL` | Another network error on the device. | Try again; report it if it keeps happening. |
| `UB-CONN-RESPONSE` | The gateway sent something the app doesn't understand. | Check the address points at the Webapp (or the dashboard), not another service, and that Hermes is up to date. |
| `UB-CONN-RPC` | The gateway refused a call the app needs to connect. | Update Hermes on the gateway; report it if it's current. |
| `UB-CONN-REFUSED` | The gateway's Webapp turned the connection down. | Update Hermes on the gateway; report it if it's current. |
| `UB-CONN-SIGNIN` | The gateway wants you to sign in again. | Sign in again from the connect screen. |
| `UB-CONN-CANCELLED` | The connection was stopped on this device, as when switching gateways. | Nothing, unless it stays offline. |
| `UB-CONN-OTHER` | Anything else. | Report it, with the code. |
| `UB-CONN-<number>` | The gateway answered with that HTTP status, such as `UB-CONN-401` or `UB-CONN-502`. | `401` and `403`: sign in again. `404`: the address isn't the Webapp or the dashboard. `5xx`: the gateway, or a proxy in front of it, has a problem; check its logs. |
| `UB-CONN-HTTP` | An HTTP status outside 100–599. | Check what's in front of the gateway, such as a proxy. |

## Signing in: `UB-SIGNIN-…`

Shown on the connect screen, under the gateway's address.

| Code | What it means | What to do |
|---|---|---|
| `UB-SIGNIN-ADDRESS` | The address is empty or doesn't look like one. | Enter the gateway's address, such as `100.101.102.103:9120` or `https://hermes.example.com`. |
| `UB-SIGNIN-INSECURE` | Plain `http://` to a public address. | Use `https://`, or reach the gateway over Tailscale. |
| `UB-SIGNIN-ALREADY` | This device is already signed in to that gateway. | Switch to it instead. |
| `UB-SIGNIN-LIMIT` | The app is already signed in to two gateways. | Sign out of one first. |
| `UB-SIGNIN-UNSUPPORTED` | The gateway doesn't offer browser sign-in for apps. | Update Hermes and set up a sign-in on it. |
| `UB-SIGNIN-ENDED` | The saved sign-in expired or was turned down. | Sign in again. |
| `UB-SIGNIN-FAILED` | The browser sign-in didn't finish. | Try again; check the gateway's sign-in works in a browser. |
| `UB-SIGNIN-UNREACHABLE`, `UB-SIGNIN-TIMEOUT`, `UB-SIGNIN-CLOSED`, `UB-SIGNIN-NETWORK`, `UB-SIGNIN-DNS`, `UB-SIGNIN-TLS`, `UB-SIGNIN-URL`, `UB-SIGNIN-RESPONSE`, `UB-SIGNIN-RPC`, `UB-SIGNIN-REFUSED`, `UB-SIGNIN-CANCELLED`, `UB-SIGNIN-OTHER`, `UB-SIGNIN-HTTP`, `UB-SIGNIN-<number>` | As the `UB-CONN-…` code of the same name, while signing in. | As there. |

## A reply that failed: `UB-REPLY-…`

Shown on the card in a chat where a Bot's reply failed. Hermes's own words for it are on the card
too; the code is only the kind.

| Code | What it means | What to do |
|---|---|---|
| `UB-REPLY-SIGNIN` | The Bot's sign-in to its model provider ended. | **Sign In Again**, in Hermes on your gateway. |
| `UB-REPLY-KEY` | The provider turned down the Bot's API key. | **Update Key**, in Hermes on your gateway. |
| `UB-REPLY-CREDIT` | The provider says the account is out of credit, or refused the message. | **Add Credit** with the provider, or switch model. |
| `UB-REPLY-LIMIT` | A rate or usage limit is used up. | Wait for it to reset (the card can try again then), or switch model. |
| `UB-REPLY-MODEL` | The model can't take this: it's gone, the chat is too long for it, or it refused. | **Switch Model**, or summarise the chat. |
| `UB-REPLY-NOMODEL` | Hermes has no model it can use: none is set up, or the one named is unknown. | **Set Up Model**: sign in or add a key in Settings › Gateway › Model. |
| `UB-REPLY-CUTOFF` | The reply stopped partway. | **Carry On**. |
| `UB-REPLY-OTHER` | Anything else, or a gateway too old to say. | **Try Again**; report it if it keeps happening. |
