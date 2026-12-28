# Usual Bot: the canonical protocol (the gateway's Webapp)

Why the app speaks the gateway's own listener, and what it has to do there that the dashboard
didn't need. Hermes facts come from a source checkout (`b200f5bc60`, v0.22.7) and a throwaway gateway
run from it with a stand-in model; the queue's from v0.23.1, the same way.

## Why

- **Routines and other Bots can only post into a canonical Bot Chat.** Cron's `deliver: bot-chat` and
  Bot-to-Bot messages find the chat's live owner with `find_canonical_live_owner`
  (`tools/bot_live_delivery.py`). The dashboard holds an open Bot Chat as an owner of its own, so
  while the app is connected there the delivery has nowhere to go. On the Webapp the same delivery
  runs as a live turn in the open chat.
- **One translator, not a second chat.** `CanonicalProtocol` and `JSONRPCChannel+Canonical` turn the
  canonical protocol into the legacy shapes, so `ChatThread`, `RoomThread` and the UI have one path.
  The legacy dialect is unchanged.

## Decisions

- **Every call about a session carries its `profile`** (`CanonicalProtocol.profileRouted`). Without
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
  every attached app: there's no 4404 vote as on the dashboard. So no decline, and no skip without
  a card; the official app still gets to answer.
- **A Bot Chat is made with `session.create` and its title,** which finds or creates under the
  gateway's lock, with `source: "tui"` so the usual-bot plugin's reply hook counts it.
- **A steer is sent again only on `delivered: false`.** A plain `rejected` can follow delivery
  (`CanonicalCorrectionAck` in Hermes's contract), so the app says it couldn't confirm instead.
  Stop is retried once on `stale_generation`: the gateway moves the generation when it takes a
  message, before the turn's first event.
- **Attaching mid-reply reads the replay frames** for the reply so far and for approvals and
  questions asked since the snapshot. What arrives between that read and the attach is still lost,
  the same window the dashboard has. Hermes keeps a session's last 512 frames (fewer when they're
  large), and asking from further back returns none, only `truncated`: so the read starts 511 frames
  back, then 127. The reply so far is what that window holds, less stretches the snapshot already
  stored: a window that starts after `message.start` is a tail, and that tail is a suffix of the
  reply. After a full load, a draft the chat already held is joined to the replayed tail only
  when the two overlap (at least 12 characters, or the tail is the held draft's ending and at
  least 12 characters); with no overlap the tail stands alone, because a gap cannot be bridged. When the turn finishes,
  `message.complete`'s text is the last stretch: a streamed suffix of it, trailing whitespace
  aside, is replaced with that text. A finished reply that is not a suffix of the payload is
  left as it streamed.
- **Coming back after a drop reads only what was missed,** then attaches without the transcript
  (`omit_messages`). The order matters: `session.events.since` sets the socket's replay cursor, and
  the resume writes the frames after it ahead of its answer. The frames from `since` are translated
  before the resume returns, or its `last_sequence` would mark them seen. Anything other than the
  same epoch, the same session and no `snapshot_required` loads in full (decisions.md › A bad
  network). Verified from v0.23.0 source only.
- **On Hermes 1.0 the link's first call is `client.hello`** when `gateway.ready` says
  `resumed_handshake`. It carries the capabilities and, for each chat that will catch up, its
  session, epoch, last `seq` and profile (at most 256). Each chat's window in the answer is that
  session's `session.events.since` answer, read by the same handler, so it also sets the replay
  cursor the resume writes from, and the order above holds. The channel keeps each window until
  its chat catches up, and uses it only while the chat stands where the hello said; otherwise, and
  for a refusal other than `not_found`, the chat asks for itself as before. `not_found` loads in
  full. The answer's `open_requests` aren't handed on: the resume after it lists the same requests.
  Any error falls back to `client.capabilities` on the same socket, as Hermes's own client does
  (`apps/shared/src/json-rpc-channel.ts`). Only the ready frame decides: `gateway.capabilities`
  says it too, but can't be asked before the first frame.
- **`sessions.changed` names what changed from Hermes 1.0** (`changes`: profile name, changed and
  deleted session IDs, `tree_changed`). A Bot Chat named reads its read time and the roster;
  another chat of a Bot (a routine's) only the Inbox; chats made or deleted, or a Bot the app
  doesn't know, all three. `{}` (before 1.0) and `full_refresh` read everything, as before.
- **Images ride with the message.** `image.attach_bytes` only stages a file; the paths go as
  `prompt.submit`'s `attachments`. Taking one back is local. A queued message names its own
  `attachments` (empty for none), uploaded while the reply ran, so it never takes images staged for
  another and a held one can be sent again later with the same paths. `session.steer` takes text
  only, so files never steer. A message queued with images wasn't run against a real gateway.
- **A file you send is named relative to the chat's workspace.** `file.attach` returns
  `@file:attachments/<name>` when the session's cwd holds it (the profile home, by default). The
  `/api/fs/*` routes resolve a relative path against a session only when given `session_id` (the
  stored one); without it they look in the gateway's own folder and answer 404.
- **Undo rewinds to your last message.** There's no `session.undo`: the app reads `session.history`
  and rewinds to the newest row `GatewayTurn` reads as yours, skipping routine results and other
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
  set (`gateway/session_display.py`; the dashboard takes the same key). The stored row and each
  `pending` admission carry that kind; `message.start` for a hidden turn does not. The app still
  knows its own widgets by `submission_id`, and sends them as `widget-…` so another device knows
  they aren't a typed message.
- **Another device's message shows from `pending` as its turn starts**, since `message.start`
  carries no words. The row has the text only, not the images, so the stored row replaces it
  once the turn ends (`finishTurnElsewhere`), matched by its words. A started row whose
  `display_kind` is `hidden` is not shown. Rows Hermes admits itself (`["producer",…]`, `bot:…`)
  and an empty text (an image sent alone) wait for the stored row.
  The ID shapes are read from Hermes's source (`gateway/session_automation.py`, `session_bot.py`),
  not from a recording.
- **The app names itself on every connection** (`client.capabilities {client: {name: "usual-bot",
  kind}}`, `desktop` on the Mac and `mobile` on iPhone), so Hermes stamps each turn with it. It
  doesn't label `session.create`: that needs a `runtime.describe` read first and only adds stored
  attribution. The Mac also sends `client.activity` for the chat on screen with every roster read,
  from the system idle clock; an unfocused window reports none. The push plugin has its own presence
  and doesn't read Hermes's.
- **A chat too long for `session.resume` reads its newest 200 rows with `session.transcript`**
  (`order: "latest"`), which doesn't attach, instead of opening empty.
- **An attach can leave out most of a chat without saying so.** Hermes keeps the messages it has
  summed up in the store, folded. A chat it reads from the store resumes with all of them; one it
  still holds in memory resumes with only what isn't folded (103 of 5,940 rows in one real chat), and
  nothing in the answer says there's more. `session.transcript` pages through all of it. The web
  and the React Native app read the first row once for a chat on screen, and page back from the
  newest, skipping what they hold (`threadEarlier.ts`). A row's `row_id` changes when a compaction
  carries it over and its `timestamp` doesn't, so either says it's the same message. The Mac and
  iPhone apps don't page: they start where the attach does.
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
  rather than shown as sent, since they run first. Read in the 1.0 source
  (`gateway/session_queue_hold.py`), not run against a real 1.0 gateway.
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
  sees the raw reply. The app (`Silence`) and the plugin's push (`turns.said`) drop it themselves;
  keep their marker lists in step with `gateway/response_filters.py`.

## Not verified

- Verified in the Mac app against a throwaway gateway with Claude, over plain `http` on a tailnet
  (`tailscale serve --tcp`): sign-in, a reply, an approval, a question, a routine's result arriving
  in the open chat, Bot-to-Bot messages both ways, steering, stopping, undo, reopening mid-turn and
  a two-Bot room. Not against the developer's gateway.
- The queue was run by a script on a throwaway 0.23.1 gateway's local socket (`hermes gateway
  attach`), not by the app: queueing, the next message starting by itself, cancel, cancel then
  steer, interrupt with and without a queue, cancel on a started message, a retried ID, a
  disconnect with one queued, and a mid-turn snapshot. `canonical-queue*.jsonl` are from that run.
- Goals were run the same way on a throwaway 0.23.1 gateway, with a stand-in judge: a goal set
  with `command.dispatch`, continuing by itself to done; a pause, a resume and a clear; the turn
  budget and a blocked verdict; `session.interrupt` mid-turn; a message queued and one steered
  mid-turn; pause then interrupt; `prompt.cancel` on a queued continuation; the socket closed and
  reattached mid-goal; and a gateway restart mid-goal. `canonical-goal.jsonl` is from that run.
- iPhone, Tailscale Serve over `https`, and Built-in Tailscale with a `.ts.net` name.
- Room retry and discard (they need a member's turn to fail), and room approvals.
- Rewinding past the last exchange, on either dialect: read from Hermes v0.23.1's source and run
  against fakes and the demo only. Undo's `rewind` to the last row is the same call and did run.
- Room settings and routing (Hermes v0.23.1). Run in-process against a copy of the source with its
  own Hermes home and no model, on the dashboard's handlers (`tui_gateway/methods_groups.py`):
  `groups.capabilities`, `groups.state`'s `context` with `routing_modes` and `max_continues`,
  `groups.context` and its refusals, the `room.context_set` event, `groups.continue` refusing a
  discussion that isn't paused, and a lead room running the lead's turn alone first. From source
  only: the same calls on the canonical listener (`gateway/session_group_controls.py`), and the
  `room.assignment`, `room.routed` and `room.continued` events and a real pause, which need a model.
  None of it in the app against a gateway.
- `clarify.settled` gives no reason, so a question that timed out shows no notice.
- `client.hello` and the named `sessions.changed`: read from the v1.0.0 source
  (`gateway/session_hello.py`, `tui_gateway/change_watcher.py`, `change_notice_log.py`) and run
  against fakes only. That the IDs `sessions.changed` names are the Bot Chat's stored ID, as the
  roster gives it, is read, not seen.
- Hidden turns (widgets) against fakes and the demo only: a hidden `prompt.submit` on either
  dialect, queued behind a reply, a hidden row in `pending` and `display_messages`, and the push
  plugin's hook seeing `display_kind` in `conversation_history` are read from Hermes `2bd378ed1b`.
