# Usual Bot: the canonical protocol (the gateway's Webapp)

How the apps talk to a gateway: the gateway's own listener, and what it asks of a client that the older
dashboard didn't. Hermes facts come from a source checkout (`b200f5bc60`, v0.22.7) and a throwaway
gateway run from it with a stand-in model; the queue's from v0.23.1, the same way. `CanonicalProtocol` and
`CanonicalChannel` are in `Web/src/gateway`, the chat's files in `Web/src/model/chat`.

## Why

- **Routines and other Bots can only post into a canonical Bot Chat.** Cron's `deliver: bot-chat` and
  Bot-to-Bot messages find the chat's live owner with `find_canonical_live_owner`
  (`tools/bot_live_delivery.py`). The dashboard holds an open Bot Chat as an owner of its own, so
  while the app is connected there the delivery has nowhere to go. On the Webapp the same delivery
  runs as a live turn in the open chat.
- **One translator, not a second chat.** `CanonicalProtocol` and `CanonicalChannel` turn the
  canonical protocol into the older dashboard's shapes, so chats, rooms and the screens have one path.
  Only the shapes are left of the dashboard: the apps don't connect to its socket.

## Who dials

The chat logic runs in the app, on Hermes's own TypeScript client (MIT). It's copied into
`Web/vendor/hermes` from a tagged Hermes release by `Web/scripts/vendor-hermes.sh`, which writes the tag in
`SOURCE.md`. Don't edit the copy: `Web/src/gateway` wraps it.

**On the Mac a server in the app dials and signs in** (`Web/server`), because a page can't, and no
setting on the gateway changes that:

- The Webapp answers CORS only for loopback origins, and its socket refuses an `Origin` that isn't
  the host it's bound to or the one host in `webapp.public_url` (close code 4403).
- Its sign-in for apps (`/auth/native/*`) redirects only to `http://127.0.0.1:<port>/callback`.

The server is a thin relay: the JSON-RPC socket (`/api/ws?ticket=`), the plugin's sockets and the
gateway's `/api/*` calls go through as they are, with the sign-in added. It never relays `/api/auth/*`, and
holds nothing of a conversation.

**The iPhone app dials by itself** (`Mobile/src/phone/api.ts`, `GatewaySocket.ts`) and runs that server's
sign-in code as it is, so `gateway.ts`, `gateways.ts`, `cloud.ts`, `pkce.ts` and what they import must use
nothing of Node's. iOS sends an `Origin` with every socket, which changes how a plugin's is opened:
[iphone.md](iphone.md), The network.

**Signing in:**

- With a password there's no browser: the code starts `/auth/native/authorize`, keeps the
  `hermes_session_pkce_*` cookie, posts the password to `/auth/password-login` (its JSON `next` holds
  the code) and redeems the code at `/auth/native/token`. `public_host_hop=1` keeps the start on the
  address in use when the gateway has a public one.
- With Nous or another provider you sign in on the gateway's own page, which ends on a `127.0.0.1`
  address where nothing listens. On the Mac you paste that address; on the iPhone the web view catches it.
- The gateway allows ten password attempts a minute from one address.

## Decisions

- **Every call about a session carries its `profile`** (`profileRouted` in `canonical.ts`). Without
  it a Bot other than the gateway's launch profile answers `not_found` or `permission_denied`. Other
  methods have closed key sets and refuse a key they don't know, `client.capabilities` included.
- **Fences come from everywhere and only move forward.** `revision` and `execution_generation` change
  on every turn and edit; they're read from results, refusal `data`, every event's envelope,
  `session.info` and `session.updated`. An exact retry's receipt replays older numbers. A mutation
  is retried once on `revision_conflict` or `stale_generation`.
- **Approvals and questions are events** answered by `approval.respond` and `clarify.respond` with
  the turn's generation; `*.settled` withdraws them. The app asks one question per card. Hermes can
  batch them (`canonical_clarify_batch`), but that needs `clarify_batch` on `prompt.submit` and
  `clarify.lock`, and the per-question form works.
- **Never answer a request the app doesn't show.** The canonical owner
  (`gateway/session_server_requests.py`) settles a request on any response, an error included, for
  every attached app. So an approval or a question asked as an
  event has no decline, and a secret, sudo or vault prompt no chat here holds gets no answer (`handle` in
  `Web/src/model/gateway/routing.ts`); the official app still gets to answer. Any other kind of request is
  declined with 4404, and only to a gateway that counts that as one app standing aside
  (`declines_not_shown` in its answer to `client.capabilities`).
- **A Bot Chat is made with `session.create` and its title,** which finds or creates under the
  gateway's lock, with `source: "tui"` so the usual-bot plugin's reply hook counts it.
- **A steer is sent again only on `delivered: false`.** A plain `rejected` can follow delivery
  (`CanonicalCorrectionAck` in Hermes's contract), so the app says it couldn't confirm instead.
  Stop is retried once on `stale_generation`: the gateway moves the generation when it takes a
  message, before the turn's first event.
- **Attaching mid-reply reads the replay frames** for the reply so far and for approvals and
  questions asked since the snapshot. Live events that come in before the chat knows its session are kept
  (`EarlyEvents`) and applied after it, by their number. Hermes keeps a session's last 512 frames (fewer
  when they're large), and asking from further back returns none, only `truncated`: so the read starts 511
  frames back, then 127. The reply so far is what that window holds, less stretches the snapshot already
  stored: a window that starts after `message.start` is a tail, and that tail is a suffix of the
  reply. After a full load, a draft the chat already held is joined to the replayed tail only
  when the two overlap (at least 12 characters, or the tail is the held draft's ending and at
  least 12 characters; `replyRepair.ts`); with no overlap the tail stands alone, because a gap cannot be
  bridged. When the turn finishes, `message.complete`'s text is the last stretch: a streamed suffix of it,
  trailing whitespace aside, is replaced with that text. A finished reply that is not a suffix of the
  payload is left as it streamed.
- **Coming back after a drop reads only what was missed,** then attaches without the transcript
  (`omit_messages`). The order matters: `session.events.since` sets the socket's replay cursor, and
  the resume writes the frames after it ahead of its answer. The frames from `since` are translated
  before the resume returns, or its `last_sequence` would mark them seen. Anything other than the
  same epoch, the same session and no `snapshot_required` loads in full (decisions.md › A bad
  network). Read from v0.23.0's source.
- **On Hermes 1.0 a reconnect asks for every open chat at once with `client.hello`** when
  `gateway.ready` says `resumed_handshake` and a chat has a place to catch up from (`hello.ts`). For each
  such chat it carries the session, epoch, last `seq` and profile (at most 256). It comes on top of
  `client.capabilities`, which Hermes's own client sends as the ready frame arrives. Each chat's window in
  the answer is that session's `session.events.since` answer, read by the same handler, so it also sets the
  replay cursor the resume writes from, and the order above holds. The link keeps each window until its
  chat catches up, and uses it only while the chat stands where the hello said; otherwise, and for a refusal
  other than `not_found`, the chat asks for itself. `not_found` loads in full. The answer's `open_requests`
  aren't handed on: the resume after it lists the same requests. After any error, or 10 s, each chat asks
  for itself on the same socket. Whether to wait for the hello has to be known before the first frame, so
  the link goes by the last ready frame it had from that gateway.
- **`sessions.changed` names what changed from Hermes 1.0** (`changes`: profile name, changed and
  deleted session IDs, `tree_changed`). A Bot Chat named reads its read time and the roster;
  another chat of a Bot (a routine's) only the Inbox; chats made or deleted, or a Bot the app
  doesn't know, all three. `{}` (before 1.0) and `full_refresh` read everything, as before.
- **Images ride with the message.** `image.attach_bytes` only stages a file; the paths go as
  `prompt.submit`'s `attachments`. Taking one back is local. A queued message names its own
  `attachments` (empty for none), uploaded while the reply ran, so it never takes images staged for
  another and a held one can be sent again later with the same paths. `session.steer` takes text
  only, so files never steer.
- **A file you send is named relative to the chat's workspace.** `file.attach` returns
  `@file:attachments/<name>` when the session's cwd holds it (the profile home, by default). The
  `/api/fs/*` routes resolve a relative path against a session only when given `session_id` (the
  stored one); without it they look in the gateway's own folder and answer 404.
- **Undo rewinds to your last message.** There's no `session.undo`: the app reads `session.history`
  and rewinds to the newest row that's yours (`lastSentRow` in `gatewayTurn.ts`), skipping routine results and other
  rows Hermes starts itself.
- **Editing an earlier message is a `rewind` to its row, then a plain `prompt.submit`,** as Hermes's
  desktop app does (`splitRewindSubmit`): the owner's `prompt.submit` takes no truncation keys. Two
  calls, so a failed send can leave the chat cut; the app then shows the gateway's copy and gives
  the text back. `rewind` takes any active user row, needs the session idle, and refuses a row
  compression summarised (`invalid_params`, detail `compacted: …`).
- **Closing detaches this app's subscription only** (`session.detach`). A `session.replay_gap`
  detaches too; the next roster refresh attaches again with a fresh snapshot.
- **The queue is read from `pending`, and changed with `prompt.cancel`** (and released with
  `prompt.resume_queue`, below). Every message is an
  admission in the chat's FIFO: `prompt.submit` answers `queued` even on an idle chat, and the
  attach snapshot and each `session.info` about the queue list what's waiting and running, by the
  `submission_id` it was sent under (`input_id`). So the app sends its own `submission_id` with
  every message, to tell its sends from its queue, and shows another app's row only behind a
  running turn and only when it has `controls` (a typed message, not a routine's result). Edit,
  Send Now, Remove and Stop (where the gateway can't hold the queue) take the message back with
  `prompt.cancel` and act on the text here: Send Now then steers with `session.steer`. `prompt.steer_queued` and
  `prompt.replace_queued` aren't used. The first hands the message to the turn but returns it to
  the queue if the turn ends without reading it, so "now" isn't certain; the second re-admits at
  the back of the queue anyway and can lose a race with the turn starting.
- **A queued message is retried under its own ID.** The gateway answers a second `prompt.submit`
  with the same `submission_id` and text with the first one's receipt, so a message it couldn't
  confirm is held and sent again without doubling. One taken back with `prompt.cancel` gets a new
  ID, because the old one answers `cancelled` for good.
- **A goal is read with `session.control.read` on every attach**, because the attach snapshot
  doesn't carry it, and followed with `session.control.update`. The judge runs before
  `message.complete`, and the next turn is already in `pending` (its `input_id` starts
  `["goal-continuation"`, with no `controls`) when the judged one ends, so a goal between two
  replies is told from an idle one by that row. `goal.resume` answers with the prompt to send
  (`dispatch.message`); the gateway doesn't send it.
- **A widget's prompt is `prompt.submit` with `display_kind: "hidden"`**, the one kind a client may
  set (`gateway/session_display.py`). The stored row and each
  `pending` admission carry that kind; `message.start` for a hidden turn does not. Hermes leaves the row
  out of every list for showing (`display_messages`, `session.history`, `session.transcript`), so nothing
  hidden can be drawn once the chat is opened again. The app still
  knows its own widgets by `submission_id`, and sends them as `widget-…` so another device knows
  they aren't a typed message.
- **Hermes joins messages that wait together into one row,** a blank line between them, when the same person sent
  them from the same app (`gateway/session_queue_batch.py`). `turn_author` on `prompt.submit` keeps them apart: one from
  an artifact's page names the artifact there, so it never becomes part of a message of yours.
- **Another device's message shows from `pending` as its turn starts**, since `message.start`
  carries no words. The row has the text only, not the images, so the stored row replaces it
  once the turn ends (`finishTurnElsewhere`), matched by its words. A started row whose
  `display_kind` is `hidden` is not shown. Rows Hermes admits itself (`["producer",…]`, `bot:…`)
  and an empty text (an image sent alone) wait for the stored row.
  The ID shapes are read from Hermes's source (`gateway/session_automation.py`, `session_bot.py`),
  not from a recording.
- **The apps name themselves on every connection** (`client.capabilities {client: {name: "usual-bot",
  kind: "webapp", version}}`, the same on the Mac and the iPhone), so Hermes stamps each turn with it. It
  doesn't label `session.create`: that needs a `runtime.describe` read first and only adds stored
  attribution. `client.activity` goes with every roster read for the chat on screen, from the app's own
  input (`basis: "page"`); an unfocused window, or one nobody has used for two minutes, reports none. The
  plugin has its own presence and doesn't read Hermes's.
- **A chat too long for `session.resume` reads its newest 200 rows with `session.transcript`**
  (`order: "latest"`), which doesn't attach, instead of opening empty.
- **An attach can leave out most of a chat without saying so.** Hermes keeps the messages it has
  summed up in the store, folded. A chat it reads from the store resumes with all of them; one it
  still holds in memory resumes with only what isn't folded (103 of 5,940 rows in one real chat), and
  nothing in the answer says there's more. `session.transcript` pages through all of it. The apps read
  the first row once for a chat on screen, and page back from the newest, skipping what they hold
  (`threadEarlier.ts`). A row's `row_id` changes when a compaction carries it over. Your messages keep
  their `timestamp`, so either says it's the same message.
- **A compaction can stamp every reply it keeps with its own time.** Seen in a real store on 31 December
  2026: one reply from 19:22 was stored again at 22:02, 00:01 and 02:01, each time with that time, as were
  all the replies and tool calls kept with it. So replies read hours before were newer than the read time, and
  the NEW line went above them. `parseHistory` puts them back at the time of what they answer
  (`rewrittenTimes.ts`); when they were really said isn't sent.
- **Rooms dismiss with `groups.discard`** when the retry action offers only discard, which needs the
  turn's `member_id` and `execution_generation`. It leaves the room's other replies running.

## Traps

- **The usual-bot plugin's request hooks see `platform: "local"`** for every chat the gateway owns, a
  terminal's or an editor's included; the public `session_source()` says which app (`tui`, `gui`,
  `cli`, `acp`), and the private `session_surface()` covers a session handed over from another
  gateway. The session's stored `source` is `local` too. Reply hooks see the app. From Hermes 0.23.4
  the plugin notifies prompts from `on_session_prompt` instead, which carries the prompt's ID, so the
  notification goes once `on_session_prompt_settled` fires. A thread a hook starts sees the
  gateway's main Hermes home, not the profile's, so resolve the profile inside the hook.
- **`approval.settled` and `clarify.settled` don't say why.** The card goes either way; a question
  that timed out says so from the `clarify` tool's own result (`outcome: "timed_out"`). Hermes
  0.23.1 cut the default wait to 90 seconds (`agent.clarify_timeout`).
- `message.delta` with `text: null` ends one stretch of streamed text. A queued message taken back
  sends `message.complete` with `outcome: cancelled` and no `status`: no turn ended.
- A queued message steered into the turn (by the official app) sends the same frame with
  `outcome: steered`, and is listed `started` with `steering: true` meanwhile.
- **`session.interrupt` leaves the queue alone**, so the next queued message starts at once,
  unless it carries `hold_queue: true` (Hermes 1.0). Then the gateway holds every row queued at
  that moment until `prompt.resume_queue` or the next new `prompt.submit`, which runs after the
  held rows; the hold is in memory, so a gateway restart lets it go. An owner that can hold reports
  `queue_held` in the attach snapshot and in each `session.info` with `pending`, and one that
  can't refuses the parameter, so the app sends it only after seeing `queue_held`. With it, Stop
  doesn't take the queue back; a message you send while it's held is queued behind the held rows
  rather than shown as sent, since they run first (`gateway/session_queue_hold.py`). Stop holding a queue
  and Resume ran on Hermes 1.0.3.
- **Stop ends the turn, not background work.** The interrupt reaches the turn's own helpers, which
  end `interrupted`; background delegations and background commands run on (`/stop` and closing
  the session end them). After Stop the app re-reads `subagent.list` rather than marking every
  helper stopped. Same comment in 0.23.6's `session_authority.py`.
- **`prompt.cancel` on a message that has started interrupts its turn** and answers `started`, not
  `cancelled`. Taking a message back can lose that race; the app then shows it as sent and says
  its reply was stopped.
- The queue survives the last app detaching: a queued message ran with no socket open.
- **`session.interrupt` doesn't stop a goal.** The interrupted reply's text is judged and counted,
  and the continuation starts at once; with no text, nothing follows and the goal stays active
  with nothing running. A gateway restart leaves it the same way.
- **Continuations pile up behind a message of yours.** A message queued during a goal's turn runs
  next, and each of the two turns queues a continuation, so one can still run after the goal
  pauses. Stop Goal cancels the queued ones (`prompt.cancel` takes them).
- **`goal.pause` and `goal.resume` bring a cleared goal back**: Hermes keeps the cleared row. The
  app offers neither without a goal on screen.
- `tool.complete` sends its result as JSON text and failure as `is_error`.
- **A routine's turn starts with `message.start {}`**, without the delivered text or its kind. The
  app learns what it was from `session.history` once the turn ends (`finishTurnElsewhere`).
- **Attaching while Hermes runs a turn it started** (a routine's result, another Bot's message): the
  snapshot holds the text twice, as the stored row with its `display_kind` and as the running
  admission's `text`, with no submission id linking them. `legacySnapshot` matches the newest user
  row with a display kind by text; otherwise the message shows again as yours.
- **A Bot that chooses not to reply answers `[SILENT]` or `NO_REPLY`**, which Hermes asks for after
  a routine with nothing new, another Bot's note or a finished background process. Hermes drops it
  only from what it delivers live in a "Bot Chat" session (`tui_gateway/prompt_turn.py`): the
  history keeps it as written, routines' sessions aren't Bot Chats, and the usual-bot plugin's reply hook
  sees the raw reply. The apps (`silence.ts`) and the plugin's push (`turns.said`) drop it themselves;
  keep their marker lists in step with `gateway/response_filters.py`.

## Not verified

What ran on an iPhone is in [iphone.md](iphone.md). Hermes 1.0 behaviour is from its source unless it says
otherwise.

- Run against throwaway gateways (0.23.6, 0.23.1 and 1.0.3) from the page and its server: signing in with a
  password, sending and streaming, steering, Stop, a queue held and resumed, an approval, a question, undo,
  reconnecting after the server or the gateway stopped, a room's posts, create, rename, who answers and
  delete, and the Routines Inbox. Not yet: a secret, sudo or vault prompt, `/btw` and `/bg`, a goal, a
  widget's prompt, attachments, and reconnecting in the middle of a reply.
- The queue was run by a script on a throwaway 0.23.1 gateway's local socket (`hermes gateway
  attach`), not by an app: queueing, the next message starting by itself, cancel, cancel then
  steer, interrupt with and without a queue, cancel on a started message, a retried ID, a
  disconnect with one queued, and a mid-turn snapshot. `canonical-queue*.jsonl` in
  `Web/tests/fixtures/gateway` are from that run. A message queued with images wasn't run at all.
- Side chats were run by the app's own code on a throwaway 1.0.7 gateway: branching while the main chat replied,
  hiding the copy, replying, the summary reaching the main chat, a second device listing both, and deleting. A
  chat that's replying can't be deleted (`session_busy`). Not seen: Hermes's own apps with one there.
- Goals were run the same way on a throwaway 0.23.1 gateway, with a stand-in judge: a goal set
  with `command.dispatch`, continuing by itself to done; a pause, a resume and a clear; the turn
  budget and a blocked verdict; `session.interrupt` mid-turn; a message queued and one steered
  mid-turn; pause then interrupt; `prompt.cancel` on a queued continuation; the socket closed and
  reattached mid-goal; and a gateway restart mid-goal. `canonical-goal.jsonl` is from that run.
- Built-in Tailscale with a `.ts.net` name.
- Room retry and discard (they need a member's turn to fail), and room approvals.
- Rewinding past the last exchange: read from Hermes v0.23.1's source and run against fakes and the demo
  only. Undo's `rewind` to the last row is the same call and did run.
- A room's routing (Hermes v0.23.1): the `room.assignment`, `room.routed` and `room.continued` events and a
  real pause, which need a model, are read from source only (`gateway/session_group_controls.py`).
- `clarify.settled` gives no reason, so a question that timed out shows no notice.
- `client.hello` and the named `sessions.changed`: read from the v1.0.0 source
  (`gateway/session_hello.py`, `tui_gateway/change_watcher.py`, `change_notice_log.py`) and run
  against fakes only. That the IDs `sessions.changed` names are the Bot Chat's stored ID, as the
  roster gives it, is read, not seen.
- Hidden turns (widgets) against fakes and the demo only: a hidden `prompt.submit`, queued behind a reply,
  a hidden row in `pending`, and the push plugin's hook seeing `display_kind` in
  `conversation_history` are read from Hermes `2bd378ed1b`.
