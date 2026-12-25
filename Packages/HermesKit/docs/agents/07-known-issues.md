# HermesKit: known issues

## Implemented today: source-supported limitations

Implemented mitigation: gateway approval requests can fail immediately if client capabilities are missing → GatewayConnector explicitly calls client.capabilities with server_requests true after ready → retain this handshake → keep protocol tests around approval flows. This is source-backed mitigation, not a fresh live-gateway check.

## A compaction drops a user row's `display_kind` (seen 2026-12-16 on Hermes 1.0.2)

When the gateway builds its agent fresh from the stored chat, `_build_replay_entry`
(`gateway/run.py`) rebuilds each plain user row without `display_kind`, and of
`display_metadata` keeps only the replay's own stamps (`replay_metadata_fields`), so a card's
words (`display_text`) go too. A compaction then writes the rows it keeps from that list, so
their new copies lack them (the older, inactive copy keeps them). Seen on `steer`,
`process_complete` and `async_delegation_complete` rows in a real store. Only 1.0.2 is
installed here; `_build_replay_entry` and `replay_metadata_fields` read the same on the v1.0.4
tag and `main` on GitHub (read 2026-12-16), not run. History unwraps a message you sent mid-reply
only for kind `steer`, so it came back in Hermes's `[OUT-OF-BAND USER MESSAGE …]` wrapper.

Don't trust the kind alone, and don't trust wording loosely: a row with no kind is also what
you type or paste. `GatewayTurn.content` reads the steer wrapper whatever the kind, and other
Hermes rows with no kind only by the whole shape Hermes writes, where it writes it. A real kind
always wins. What wording can't tell stays a message of yours: a widget's prompt (`hidden`), and
a steer row whose content holds the turn's prompt (its words only in `api_content`, #132165).

The offline cache keeps no kind, so a cached message is read again by wording alone. Only rows
that read as yours are, so only a row with an unknown kind whose text has one of those whole
shapes could read differently until the chat loads again; Hermes writes none (model switch
markers, skill messages).

## The offline cache can't be written while the Mac is locked (seen 2026-10-24)

`OfflineCache.save` writes with `.completeFileProtection`. On macOS 27 that write fails with
NSCocoaError 513 ("Creating a temporary file via mktemp failed … errno 1") while the screen is
locked (`IOConsoleLocked` true), so `OfflineCacheTests.roundTripsAndDeletes` fails then and passes
once unlocked. The iPhone refuses it the same way about 10 s after locking, and the app kept saving
for 20 s after you left, while the link stayed up (seen 2026-11-29). So the iPhone saves as it
leaves the screen (`saveCacheNow`), and a refused save logs a notice and waits: `lastSaved` stays,
so the next save after unlock writes it. The protection stays, as the cache holds conversations.
Run the HermesKit tests with the Mac unlocked.

## An @Observable property's mutating call redraws even when it changes nothing (seen 2026-12-04)

With Swift 6.4's `@Observable`, a plain set of an Equatable value equal to the old one tells no
view. A mutating call on the property (`state.apply(events)`, `pending.removeAll { … }`,
`dict[key] = …`) goes through `_modify` and always tells every view that read it. An open room's
2-second sync redrew it each time that way, so `RoomThread.sync` skips them when nothing came.
And one observed dictionary means one reader per key still hears every key's change: `Drafts`
keeps an observed entry per chat, so typing redraws only that chat's message box.

## Side-agent answers can go to a torn-down session (source finding, 2026-10-24)

The gateway reaps a session 20 s after its last WebSocket client leaves (`ws_orphan_reap_grace_s`,
`HERMES_TUI_WS_ORPHAN_REAP_GRACE_S`) and frees its replay ring. `btw.complete` and
`background.complete` emitted to it afterwards reach no one, and the app reattaches to a new live
session. Background answers are recovered from the task's stored session (`ChatThread+Recovery`);
side answers can't be (Hermes doesn't store them) and show as lost. iPhone apps close the socket in
the background, so this is the common case there.

## Declining a masked prompt hands the agent a JSON error (confirmed live, 2026-10-31)

- Symptom: with Usual Bot the only client attached, a 4404 on `secret`, `sudo` or a `vault.*` request
  doesn't end as "skipped". The agent's request gets an error string as the answer.
- Cause: `server_requests._decline` doesn't check the method. When every answering client has
  declined, it settles the request with `{"value": <JSON error about Hermes Desktop>}`, `_ask` returns
  that, and callers skip only on an empty value.
- Seen on a real gateway (Hermes `bf0203a794`, legacy dialect, a throwaway profile): the JSON was
  saved in the profile's `.env`, so the skill treated the variable as set and never asked again; and
  `sudo` received it on stdin, with a stand-in `sudo` recording it. A real `sudo` would count a
  failed attempt. Read from source, not run: for an unlock it goes to `backend.unlock(master)`, a failed
  attempt on the real password manager, and a code is typed into the page's code field.
  `vault.save_login` is harmless only by luck (no `password`, so `None`).
- Fix: `AppModel.handle` never declines `secret`, `sudo` or the three vault methods. On the legacy
  dialect, without a chat or for a malformed request, it answers `{"value": ""}`, which is Hermes's
  skip, and `attach` does the same for an unreadable open request. On the canonical protocol it sends
  nothing, since any answer there settles the request for every app. That skip beats any other attached app, which only matters in
  the moment before a chat attaches, since a session this app joined has a chat.
- Prevention: `vaultRequestsWithNoCardAreSkippedAndNeverDeclined`,
  `aVaultRequestItCantReadIsSkippedInItsChat` and the secret prompt tests fail if a masked method
  reaches the 4404 fallback (checked by reverting the routing). The lasting fix is in Hermes: limit
  that settlement to window-owned requests.
- Cleaning up: releases up to 0.3.0 can have left that JSON in a profile's `.env`. Removing the
  line lets the skill ask again.

## A prompt answered in another app stays on screen (source finding, 2026-10-31)

The gateway sends `request.cancel` when a request times out or is cancelled, not when another client
answers it (`server_requests.resolve_response`). A secret, sudo or clarify card answered in the
official app stays here until the next reconnect. Answering it then does nothing: the gateway
drops the response, and the app's notice still says it was sent.

## Authority turns send no vault prompts (source finding, 2026-10-31)

Only the legacy turn path installs the vault callbacks; `gateway/` installs none, so an authority
turn reports `prompt_unavailable` or `unlock_unavailable` to the agent. The vault tab still applies
there through the legacy fallback, which hasn't been tried live.

## A test recording socket frames must not run in parallel (fixed 2026-10-31)

`FrameRecorder.observer` is a global test seam, so parallel tests saw each other's frames and
`secretsAndTheirRepliesAreNeverRecorded` failed at random. Those tests live in the `.serialized`
`VaultRecordingTests` suite.

## Usage is filed under the day a session began (source finding, 2026-11-02)

`/api/analytics/usage` selects sessions with `started_at` in the period and groups by that day;
`state.db` keeps no per-day token history. A Bot Chat is one long session, so its tokens all land on
the day it began (or the day compression rolled it onto a new session), and one that began before
the period is left out entirely. Settings › Usage says so under the chart. Don't try to fix it here
by spreading tokens over days: the data to do it doesn't exist on the gateway.

## Gateway search gives no message ID or time (source finding, 2026-11-02)

`GET /api/sessions/search` (`hermes_cli/web_routers/sessions.py`, `search_sessions`) returns
the conversation's IDs, `role` and an FTS5 snippet of the stored text (matches in `>>>`/`<<<`,
cuts as `...`), never the message's row ID or time. `AppModel.locate` finds the message once the
chat is loaded by the snippet's words (80% of them, same author), so an "Earlier" result shows no
date. Without `profile=` it searches the serving process's own profile, whatever the Bot. On a
gateway without the route, `GET /api/sessions/{id}` answers 404 "Session not found", which turns
gateway search off until sign-out; an unknown profile's 404 ("Profile '…' does not exist.")
doesn't. Not yet checked on a live gateway.
## The agent's computer: traps (source finding, 2026-11-02; not run against a real screen)

- **A viewer ID only counts on the socket that minted it.** `display.observe` mints it per JSON-RPC
  connection, and `display.lease.acquire`/`release` refuse one from another connection. After the
  app's socket reconnects, `BotScreen.linkChanged()` observes again and, if the lease still names the
  old viewer's hash, acquires with the new one. Hand Back falls back to `force` only when the lease
  is ours by hash.
- **Only a clean close hands control back.** The gateway releases the lease on close code 1000/1001
  and keeps it on a dropped link, by design. An iPhone sent to the background drops the socket, so
  you stay in control until you come back and hand back.
- **`COMPRESSION_ZLIB` is raw deflate.** ZRLE's one zlib stream starts with a 2-byte header that
  `Inflater` skips; the stream never ends, so there's no checksum. Tests cover sync-flushed data from
  Python's zlib.
- **Unverified: custom close codes through `URLSessionWebSocketTask`.** `BotScreen` tells 4000
  (someone else took control), 4001 (screen stopped) and 4401 (ticket spent) apart by
  `closeCode`; that it reports codes outside the enum hasn't been seen on a real gateway.

## A voice reply often names its file instead of attaching it (seen on a real gateway, 2026-11-02)

Hermes's messaging platforms attach a `text_to_speech` file to the reply themselves
(`_collect_auto_append_media_tags` in `gateway/run.py`), but a dashboard chat leaves it to the
agent, which wrote "Voice memo saved to: /…/tts_….mp3" instead of a `MEDIA:` line.
`SpokenAudio.delivered` turns such a path into a player and gives the turn's last reply any file its
calls made. History keeps only the calls' arguments, so a reply that never names its file has no
player after a reload, except on the device that played it (see below).

## A reloaded chat can't get back what only the live events said (source finding, 2026-12-07)

Read from Hermes 0.23's source (`tui_gateway/session_history.py`, `tui_gateway/tool_progress.py`,
`agent/message_sanitization.py`):

- `session.resume` (and `session.transcript`, the same projection) sends a tool row's name, preview
  and arguments, never its result, except for `write_file`, `patch` and `skill_manage`. So a failed
  command reads as done, with no output or exit code.
- A call's duration is timed in memory (`tool_started_at`) and stored nowhere.
- A stopped turn marks its closing row `display_metadata.interrupted`. When the stop kept some of
  the reply's words, that row comes through and the chat says Stopped from history on any device.
  When it stopped after a call with no words, the closing row is a hidden placeholder, which the
  projection drops.
- `session.usage` knows the context only once Hermes has built the chat's agent again, which waits
  for the next message after a gateway restart or a reaped session. It answers without it until then.

So `ThreadState.keepLiveDetails(from:)` takes these from the transcript a load replaces, on screen or
from the offline cache (its last 60 items), matched by call ID or by the message the Stopped line
followed, and a usage answer without the context keeps the last known one, which the cache keeps
too. Another device, or a turn older than the cache, still shows the command as done with no time
and no Stopped line after a call, and no Context row until the Bot replies. The REST
`/api/sessions/{id}/messages` returns the stored rows with results and the hidden row; reading it on
every load would bring every tool's output, so it isn't used for this. Not checked against a live
gateway's frames.

## Replayed rows have no time of their own (source finding, 2026-12-25)

`session.events.since` frames carry a sequence number but no timestamp, so what a catch-up
replays is dated as it arrives (`ThreadState.append`, `.now`), while a full load's rows carry the
gateway's time (Hermes stamps an assistant row with its wall clock as it's written:
`stamp_message_timestamp`, read in the local Hermes source, not checked per version). Anything
comparing a replayed row's date with a read time from after the link dropped is guessing; the
iPhone opening loads in full instead (`opensOnReplayedDates`). A Bot's short line
(`message.interim`) is a reply in the transcript but never counts toward `unreadCount`, which only a
finished turn raises: a copy saved after one shows no NEW line until a load places it from the
read time.

## A finished reply stays short when completion cannot tell the missing start (2026-12-25)

After a re-attach the streamed reply is a suffix of what it will be, or the tail the replay held. `message.complete` replaces that suffix with the last stretch when the payload is longer and no earlier sealed line of the turn is inside it. Trailing whitespace and newlines are ignored in the suffix test; the finished message takes the payload's text. A tail is left as it streamed when completion has no text, when the streamed text is not a suffix of that payload, or when the payload also holds a line already sealed earlier in the turn. A drop that leaves a gap between the held draft and the replayed tail does not keep the held draft: the tail plus later deltas is the suffix completion repairs.
