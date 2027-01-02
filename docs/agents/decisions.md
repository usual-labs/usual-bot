# Usual Bot: product and gateway decisions

Why the apps work the way they do, where the code can't say so. `git log` and
GitHub's releases hold the history.

Gateway facts come from a Hermes source checkout (`81a55437f3f`, 26 September 2026) and its contract
(`apps/shared/src/gateway-contract.openrpc.json`), or from the version a line names. Both apps speak
only the Webapp's protocol ([canonical](canonical-protocol.md)), not the older dashboard socket.
Confirm a call against a real gateway before building on it.

## Scope

- **The iPhone app needs iOS 26,** so it can use the system's own controls and Liquid Glass without a second
  look for older systems. **The Mac app needs Apple silicon, and what people read names no minimum macOS** (the
  maintainer's call, 29 December 2026): the 26 was the Swift app's. Electron runs from macOS 13 and the app's
  Swift parts from 14, but nobody has tried it on anything before 26.
- **Screens for the setup most people need, a message for the rest.** Connecting, models and
  keys, the plugin, updates, routines, MCP servers and making, renaming and
  deleting Bots have screens. Everything else goes to the main Bot as a message you read before it
  goes (Ask Hermes), so the app doesn't grow a screen for every Hermes setting. Device-local
  preferences belong in Usual Bot.
- **User-facing text calls them Bots,** never agents, to match New, Rename and Delete Bot, Hermes's
  own Bot Mode and Bot Chat, and the Grok-style naming of Create. "Agent" stays in code, logs,
  developer docs, Hermes's product name (Hermes Agent) and text sent to the model.
- **One view, for someone who isn't a developer** (the developer's call, December 2026; until then
  there was an Advanced view beside it). It shows what Bots say and what they need from you. How they
  worked is behind a tap, where it answers a question someone would ask: what a long reply did (Reply
  times), and what still runs. Gone with Advanced: live tool lines, to-do lists and helpers in the
  chat, answered approvals, branches, the prompt cache's countdown, and token counts by kind. The
  model still records what a chat did, so a screen can show it again.
  - An approval says what it does, from Hermes's label (`approvalWords.ts`), and keeps the command
    behind Show Command: the person answering may not read code. A label no rule knows
    shows as written, so a new Hermes rule is never hidden, only less plain.
  - What a Bot left running: the end of the chat says "Running in background" with the
    time, and a Running section comes first on the Bot's profile, with each command and helper, what it
    wrote last and its own Stop (`runningWork.ts`). The Mac has no bar for them (the developer's
    call, December 2026: it took room for something you rarely act on). The iPhone does, with a
    single Stop, when Labs has the status under the name.
  - The Mac's terminal is always there, with no switch (the developer's call, 30 December 2026). It opens only
    when asked.
- Only a message that starts with a command runs it; a `/skill` later in the text is sent as
  written, as in the official app. Hermes's fast mode has no control here.

## First run

- **Welcome asks how you're starting** (I use Hermes, I'm moving, I'm new) whenever nobody is signed
  in. A gateway that asked you to sign in again, a sign-in under way, and Add Gateway open on the
  address screen instead. The choice (`firstRun.ts`) is kept for what follows sign-in: moving opens
  Bring Over, new shows "What should it help with?", and only I use Hermes (or a setup code) gets
  "You're in". One screen after sign-in, not two.
- **"I'm moving" connects first.** It goes to the same address screen, which says that bringing the
  bot over comes next, so there is one address screen and one Get Hermes.
- **The Mac looks before asking.** The app (`Desktop/src/thisMac.ts`) reads `GET /api/status`
  (public) on `127.0.0.1`, port 9120 (the Webapp) then 9119 (the dashboard), with a 2-second
  timeout, and counts only a body with a `version`. `auth_flows` containing `native_pkce` gives
  Connect; otherwise the card says to turn on Web Access, or to update a Hermes that asks for a
  sign-in the app can't do. A signed-out Webapp hides `profiles`, so the card can't count Bots. The
  iPhone never probes.
- **Get Hermes opens the sign-in by itself only when Hermes becomes ready while it waits.** One ready at the
  first look waits for Connect, so Back from a sign-in you stopped doesn't start another.
- **The app doesn't install Hermes.** It links to Hermes's download, copies its installer command
  and links to its guide. The iPhone can't run Hermes, so it offers to send the Mac app's link to
  a Mac.

## Messages

### Files, pictures and recordings

- **PDFs go through `file.attach`**, as the official Bot Chat does. `pdf.attach` needs `pdftoppm` on
  the gateway and sends only page images. Limits are 25 MB per image (the gateway's) and 50 MB per file.
- **A video from Photos or the iPhone camera is re-encoded on the phone before it's attached**
  (`Mobile/src/composer/videoPlan.ts`, `preparing.ts`): H.264 `.mp4` at a fixed rate, 1280×720 at
  2.5 Mbit/s, else 960×540 at 1.2 Mbit/s, so its size follows from its length. The box says what
  fits, rounded down: "About 4 minutes" in a chat's 50 MB, "About 1 minute" in a room's 15 MB a
  file. A phone's video as shot is several times over either limit. Every video is re-encoded, a
  small one too: that is what drops its metadata, so its location stays on the phone; photos keep
  theirs (the picker's Location option decides). Choose Files, a file dropped on the Mac and the
  share sheet send a video as it is, up to 50 MB.
  - **SDR Rec. 709 at 30 frames a second at most.** Not seen on a phone: how a real HDR clip looks
    after it, and what Photos hands over for a slow-motion clip.
  - **An export always ends.** A check runs each second: a stopped writer or reader ends it, and so
    do 30 s of running time with nothing written. Time suspended doesn't count. Those endings are
    tried again, once the app is back if it was away. A clip that can't be opened or decoded isn't:
    the box says it can't be sent.
  - **One export at a time**; the others show "Waiting". A room's message holds 25 MB in all, so a
    video's budget is what's left when its turn comes, checked again when it's done.
- **A long paste goes as a text file** (`pastedText.ts`) over 3,000 characters (the threshold of
  Hermes's desktop app, `large-paste.ts`) or over 40 lines. Its name starts as that app's does,
  `pasted_content_<stamp>`, so each app shows the other's as pasted text. Hermes inlines a `.txt`
  `@file:` into the turn, or for a very long one tells the model where it is to read, so the Bot
  gets the whole text either way. The iPhone's box has no paste event, so it compares the text
  before and after; text the app puts there itself (a draft, dictation, an edit) isn't taken for a
  paste. Pastes alone that can't go as files now (offline, a reply running) go as their text, so
  they keep text's rules: wait in the outbox, or steer. A paste during an edit, or to a room that
  takes no files, stays inline.
- **A document scan is a PDF plus its text** (`Scan.pdf`, `Scan text.txt`), on iPhone. Hermes hands a
  PDF `@file:` to the model as a binary file to open with its tools, so the words read on the
  phone go beside it as text the Bot reads in the message. Pictures would reach the model
  directly but split one document into many images and hit the 25 MB image cap sooner. The Mac has
  no scan.
- **A voice note is the recording as a file plus the Bot's own transcript in the text.** Hermes's
  Webapp passes an audio `@file:` to the model as "binary file, use your tools" (no transcription;
  `agent/context_references.py`), so the app runs the recording through
  `/api/audio/transcribe` with the chat's profile as soon as it stops, and the message ends with a
  `Voice note transcript: “…”` line before the `@file:`. That's what Hermes does for voice
  messages on Telegram and the other platforms. Unlike gateway dictation this isn't opt-in: the
  audio goes to the gateway either way, and a note the Bot can't read would be no use. It isn't
  the device's own dictation either: without the gateway's words the note goes as audio only, and
  says so in the message box. A `Voice note.*` file shows as a voice note with that line as its transcript.
  Up to 5 minutes. In a room the gateway's own profile hears it, as it does dictation there.
- **On iPhone a voice note is the mic, held** (December 2026), as in Telegram, and a tap dictates. Holding used
  to send dictated words, and notes were in the + menu: two ways to talk that sent at once, with nothing to
  tell them apart. A note goes alone, so the draft, quotes and files stay. It records from the first touch, and a
  tap drops that and starts dictation.
- **On the Mac a voice note is in the mic's menu, and nothing is held** (December 2026). Messages, WhatsApp, Slack and
  Telegram's web app all start with a click and end with buttons; holding a mouse button while you talk is tiring.
  So a click dictates, and a right-click, a long press or ⇧⌘D records. Return sends, Esc only pauses, and the bin
  alone throws it away. Rooms have it too.
- **+ on the Mac is a menu, with no photo grid in it.** Choose Photos is Apple's picker, as it asks for no access to
  the library. Windows are listed by name only once macOS lets Usual Bot record the screen; until then Picture of
  a Window opens macOS's own chooser, which needs no permission, so + never asks by being opened.
- **+ on iPhone is Telegram's sheet with Apple's photo grid in it.** The picker runs outside the app, so it needs no
  permission; a grid of our own would look closer to Telegram's and have to ask for the whole library. So the
  camera is a button at the top, not the grid's first tile. A tick is a tile in the message box at once, which is
  why closing the sheet loses nothing.
- **Every file on the gateway loads whole through `/api/fs/download?profile=`,** pictures included.
  Hermes's other routes fall short: `/api/media` serves only the default profile's image folders,
  `/api/fs/read-data-url` caps at 16 MB and base64s everything, and the official app's
  `/api/files/stream` follows the file browser's rules, not a profile's. Range requests wouldn't
  save the whole-file path: profiles over SSH stream without them.
- **A voice memo's transcript is the speech call's `text`**: Hermes's `text_to_speech`, or
  `fish_speak` from Fish Audio's plugin. Live, `tool.complete` names the files the call made;
  `session.history` keeps only the arguments, so calls pair with a reply's audio in order and only
  when the counts match. Rooms carry no tool calls, so their voice replies have no transcript.
  Voice style also comes from `[[audio_as_voice]]` (hidden, as the gateway hides it) or a speech
  tool's default file name (`tts_<date>_<time>`, Fish's `fish-<12 hex>`), so a voice memo never
  shows a file name. The marker alone isn't enough: Fish's plugin drops it on surfaces it counts as
  local (`desktop`, `cli`, `tui`). Not checked which platform its hook sees for a Usual Bot chat,
  but a tester's Fish clip arrived without the marker.
- **Agents often name files in plain text.** `MEDIA:` lines appear only when Hermes tells an agent
  the surface renders them, and sessions the desktop app didn't create may get terminal
  instructions. So an absolute path ending in an image type also becomes an image, and one ending
  in `.pdf`, `.md` or `.markdown` a file under its paragraph.
- **Files open in a viewer:** a tab of the [side pane](#the-side-pane-mac) on the Mac, a page of its own on
  iPhone. It shows only files a conversation names; browsing a Bot's workspace would be a second Hermes
  app. The ⌥Space panel is too small for it: a file there opens beside its chat in the main window.

### Undo, Edit and Try Again

- **Undo is a rewind, then `session.history`.** The brain asks for `session.undo`, which `channel.ts`
  turns into a `rewind` to your last message ([canonical-protocol.md](canonical-protocol.md)). Editing
  your last message, and Try Again on the Bot's last reply, are undo plus an ordinary send, as the Ink
  TUI's `/retry` does. An edit keeps text and `@file:` references; images must be sent again, so Try
  Again is refused for a message that had one.
- **Editing an earlier message cuts the chat at its row, then sends.** The brain asks for it in one
  call (`truncate_before_row_id`), which `channel.ts` makes a `rewind` and a plain `prompt.submit`. A
  message sent since the chat opened has no row ID
  here, so `session.history` is read and the row found by its words, counted from the newest that
  say the same: this device's copy holds lines the gateway's doesn't (an answer to a question, a
  steer).
- **Going back is one chat, cut shorter:** no branches and no plain "rewind to here". Edit already
  reaches any point, and Undo covers the last exchange without retyping. Try Again is offered only
  where the reply answers a message of yours, not a routine's result or another Bot's message.
- **The app asks before a cut only when it's more than the last exchange, or the Bot acted in it**
  (`threadEdit.ts`), and says that the Bot's actions stay done. Hermes's checkpoints
  (`undo_hint`, `rollback.*`) could undo file changes; the app doesn't offer that.
- **Rooms have no edit or regenerate.** `groups.retry` reruns one member's stopped turn; Hermes has
  no call that cuts a room's transcript.

### Reactions and cards

- **Reactions are display-only in Hermes.** The agent's model never sees them, and rooms have no
  reaction call.
- **A Bot's reaction paints live from `message.reaction`** (which Hermes version added it is
  unverified: it's in `main`'s contract past 0.23.6; the Bot reacts with `react_to_message`, which
  the official app's Appearance switch turns on). The event carries the row's whole list, so it
  replaces what the message shows. A message sent since the chat opened has no row until its turn
  ends: `message.complete`'s `persisted_turn` names the rows of your messages in it, paired by place,
  never by words. Until then the Bot can aim at an earlier message (`messages_back`) or at a row
  Hermes stored as a user's (a card, a routine's result), so a message without a row takes the event's
  only when it's the newest of its role, counting those rows, and the only one below the last row
  shown. Anything else waits for the turn's end, or the next load.
  A wrong row would aim Edit's cut and later reactions at another message. The official app guesses
  the newest without a row instead. Your own reaction by `newest_role` follows the same newest rule,
  so React isn't offered on a message a card came after. A reaction never notifies and never counts
  as unread: it isn't news.
- **A plugin's card (`plugin.card`, Hermes 0.23.6) shows its words, as a quiet card named for the
  plugin.** Hermes's card has `text` and an optional directive, a component the plugin's own half
  of the official app draws; Usual Bot has no plugin halves, so it shows the words, which is the
  card's fallback everywhere. The contract gives a card no buttons, so there are none, and the
  words are plain text, not Markdown. Hermes stores it as a `user` row of kind `plugin_card` whose
  text is the model's line (`[<plugin id> posted a card <ref>]`), read for the plugin's name and the
  sidebar's preview; without that kind it would read as a message of yours. A card is a note, not
  news: no notification, no unread, and it ends another Bot's folded exchange rather than joining
  it. Rooms have neither cards nor reactions: both belong to one Bot's session.

### Sending, the queue and Stop

- **The box's corner belongs to what you'd press next.** The mic stays beside Send when there's a
  draft. While a reply runs in a chat, Stop has the corner on the Mac whether or not there's a
  draft, with the mic, Queue and Send left of it; on a line above the box, the developer found it
  the wrong place. Rooms keep a plain Stop for an empty box. A call starts from the button over
  the chat, not from the box, whose corner is the mic until there are words.
- **Send while a reply runs still steers; Queue is the second button.** The official app follows
  Hermes's `display.busy_input_mode`, whose default is `interrupt` (the terminal's is `queue`).
  Following either would change what Send has always done here without anyone asking, and
  interrupting on Send loses work. So Send steers, Queue (⌥Return) queues, and there's no setting.
- **The queue is the gateway's, not the app's.** Hermes keeps one FIFO per chat and runs it with
  no app attached, which is the point on an iPhone that gets locked. Files can be queued, and while
  a reply runs that's the only way they go: a steer can't carry them.
- **Stop holds the queue.** Hermes starts the next queued message the moment a reply is
  interrupted, which reads as Stop not working (the official app parks its queue for the same
  reason).
  - Hermes 1.0 holds it on the gateway (`hold_queue`), detected by `queue_held` in its lists, never
    by version. Resume is `prompt.resume_queue`, and your next message releases it too. Held rows
    stay editable and removable; Send Now is off for them, since alone it would run after the rest.
  - An older Hermes can't, so the app takes the queued messages back first and keeps them on the
    device until Resume.
  - A widget's prompt is dropped, not held (Inline widgets). A room's Stop (`groups.stop`, which
    takes only `room_id` and `cancel_id`) has no queue to hold; one that fails is a notice, without
    the chat's Retry bar.
- **Rooms and the ⌥Space panel don't queue.** A room message already runs as its own task per
  member beside the replies under way, so there's nothing to wait behind. The panel is for one
  message and its answer; what it sends to a busy Bot steers. Offline, though, the panel puts a
  message to a Bot in that chat's outbox and says so.
- **On iPhone the bars above a chat's message box are one strip:** the first by importance shows,
  "+N" shows the rest. Five stacked bars (the demo's Ops) left a few lines of chat. The Mac keeps
  the stack: at the default window the column is wide enough for one line a bar and more than half
  the chat stays in sight. A room has at most two (connection, plan limit), so it keeps its stack.

### Goals

- **A goal is Hermes's state, shown and never kept here.** `/goal` sets a standing goal on the
  chat's session; after each turn an auxiliary model judges it (done, blocked, wait, continue) and
  the gateway admits the next turn itself, with no app attached. The app reads it
  (`session.control.read`, `session.control.update`) and changes it only through
  `session.control`. It never calls `session.automation`: that marks the session as driven by its
  viewer, and the gateway then stops judging and continuing it.
- **Hermes's "paused" reads "stopped" here, with its reason.** Hermes has no stopped state: you,
  the turn budget and a "blocked" verdict all pause. The bar says which. Stop Goal is
  `goal.pause`, then taking back any continuation already queued, then interrupting the reply,
  in that order: an interrupted reply that said anything is judged like any other and the next
  turn starts at once. Pausing alone would let the reply run on, which isn't what Stop means.
  Continue is `goal.resume` (which resets the budget) and Clear is `goal.clear`.
- **The message box's Stop doesn't stop a goal.** It ends one reply and the goal carries on; the
  chat says so, and the button's label does while a goal works. Making it stop the goal too would
  leave no way to cut one reply short.
- **"Not running" is a state of its own.** A goal can be active with nothing running and nothing
  queued (a reply stopped before any text, a failed turn, a gateway restart: seen on a test
  gateway). Showing that as working would be a lie, so it has its own words and Continue.
- **A goal's own turns are a line in the chat, not a message.** Hermes stores its continuation
  prompt as a user row; the app shows "Carried on with the goal" there, by the prompt's wording,
  so it also holds for the one Continue sends from here. Undo therefore goes back past them.
- **`/goal` and `/subgoal` run while a reply does**, as Hermes allows; other commands still wait.
  What they print is left out when the goal bar already shows the change. A new goal typed
  mid-reply is refused here, in the app's words, instead of with Hermes's line about `/stop`.
- **No form for setting a goal, and no editing of added criteria.** `/goal <words>` from the
  message box is the way in; criteria added with `/subgoal` show in the bar.
- **A goal ending by itself notifies like a background task** (the same setting), only while the
  app is connected: Hermes has no hook the usual-bot plugin could send it from.
- **Rooms have no goals.** A goal belongs to one session and its queue; a room's turns are run by
  the room.
- **Loops and heartbeats aren't shown.** They share the goal's calls and snapshot
  (`session.control`'s `loop` and `heartbeat`) and would be the same kind of bar.

## Failed turns

- **The card reads Hermes's own reason** (`message.complete`'s `error_surface`, `failure_reason`,
  `billing`, `partial`, `persisted_turn`; Hermes 0.23.0 on; `turnFailure.ts`). A gateway that sends
  none gets Hermes's text with Try Again. The card stands in for the turn's notice, which stays in
  the transcript and the cache; the card itself isn't cached, as its actions need the live chat.
- **One action per card,** where Hermes's desktop card has a main action and a second. Sign-in →
  Sign In Again (or Update Key for a key), no provider set up → Set Up Model, out of credit → its
  billing page or Switch Model, a limit with a reset under a week away → Continue When the Limit
  Resets, a model that can't take it → Switch Model, cut off → Carry On, the rest → Try Again unless
  Hermes marks it not `retryable`: then Switch Model, or nothing for a problem on the gateway (a
  full disk, a certificate). A plan's used-up window arrives as `layer: "billing"` with a billing
  block, so `usage_window` and the rate limits are read before billing. `billing_unverified` (or the
  block's `unverified`) is hedged in the title: Hermes says it can be a content filter.
- **Sign In Again and Update Key open the gateway's Webapp in the browser,** at
  `#/settings?tab=providers` or `?tab=keys&key=<env>`; Set Up Model stands as Try Again. The app has no
  model setup of its own (What powers Hermes). A billing link opens only as `http(s)`: it
  comes from the gateway.
- **Try Again takes your message back only when Hermes says it kept it** (`persisted_turn.user_row_id`),
  then sends it the way Edit does. Otherwise it sends it again plainly: an undo there would take the
  exchange before it instead. It's offered only when the failed turn answered your last message.
- **Carry On is a plain `continue` turn,** as Hermes's desktop sends for a cut-off reply. The two
  calls that sound like it aren't: `prompt.resume_queue` releases a held queue, and
  `session.resume_progress` is about loading a chat. A reply with `partial` keeps its words; without
  it what streamed is a fragment and goes. A stopped reply that had said something offers Carry On
  too, unless the turn is `paused` (whoever stopped it goes on).
- **The wait for a limit runs in the app,** not as a notification: it sends five seconds after the
  reset, once, and only while the card's limit is still the newest failure. It doesn't survive a
  relaunch.
- **A lost turn is a `pending` row with status `unknown`,** let go with `prompt.resolve_unknown` and
  the row's `execution_generation`, where it has one. `/discard <admission_id>` is the terminal's
  command for the same thing; the app doesn't send it.
- **`session.reclaimed` lets go of the chat, and the next roster read attaches again.** Hermes
  broadcasts it, with the `session_id` it's about inside and a `reason` that is a word for logs, not for
  people. It's mostly an idle chat, so the chat says so only when a reply was running.
- **A failed reply alerts** like a reply when the chat isn't on screen; Stopped doesn't.
- **Rooms** read `turn.failed`'s `reason_code` (Hermes's `bots/failure_reasons.py`) into the room's
  line and the retry card, which says when trying again won't help until it's fixed in Hermes.
  Room events carry no `error_surface`, so rooms get no Sign In Again or Switch Model.

## Inline widgets

A `::preview{file="…"}` line runs that HTML file live in the message. Hermes's desktop renderer
(`apps/desktop/src/components/assistant-ui/inline-preview-directive.tsx`) is the reference, and the
"desktop" entry of `PLATFORM_HINTS` in `agent/prompt_builder.py` is what agents are promised; both
read at Hermes `2bd378ed1b`. Both apps draw it with the same page (`Web/shared/widgetFrame.ts`).

- **Matches the desktop app's promises:** the theme first (`--foreground`, `--muted-foreground`,
  `--accent`, `--border`, `--card`, the system font at the chat's text size, no margins, a
  transparent background) so the page's own styles win; height follows the page live, clamped to
  120–1200; width is taken once from the first report (following it shrinks pages whose parts
  are a share of the width); `height=` is only the start. A file that isn't HTML shows as a file. A
  change of appearance swaps the theme in the running page, so it keeps its state.
- **The page is read fresh each time and never kept with the chat's files,** as the message's profile
  (a room reply's author): the agent updates a widget by rewriting its file. It's read only once the
  message is finished, because a page mid-write renders as garbage.
- **Offline and reconnecting.** With the gateway unreachable, a widget not yet read says it loads
  when the app is connected again, and does. A failure while connected (say the agent hasn't
  written the file yet) can't pass by itself, so its card says why and has Try Again. A page already
  running stays as it is when the connection drops.
- **Sandbox.** Each widget is a frame with an opaque origin, no base address (relative assets don't
  load, as in Hermes) and no camera, microphone or downloads. A link (http, https or mailto) opens
  in the browser, right after a tap and once for each, as a script can ask for one too; a frame that navigates away is made again. Size, theme and `send` go over a
  private channel set up before the page's own scripts run, so the page can't fake a size or a tap.
- **Network is allowed.** Hermes's own preview policy keeps "any http(s) library, image, fetch,
  worker or embed" and isolates by the opaque sandbox, not a source list; agents load chart
  libraries from CDNs. The page can't reach the app, its tokens or the gateway, and what it could
  send out is what its agent wrote into it.
- **Only a widget whose message is drawn runs.** One that leaves the drawn part of a long chat stops,
  and starts again, without its state, when it comes back.
- **Where a widget doesn't run:** the ⌥Space panel shows a card naming the file and saying to open
  the chat (it's small and closes as you leave it). Notifications (the app's and the usual-bot
  plugin's `plain.py`), sidebar previews, search, quotes, Read Aloud and Select Text leave the line
  out, and say "Sent a widget" when that's all a message was.
- **Chats and rooms both run widgets.** Room members already run as Hermes's `gui` surface, so
  they're told about widgets. Bot Chats are created with `source: "tui"`, so Hermes doesn't tell
  them; the usual-bot plugin's chat context does (`Integrations/usual-bot/context.py`). Switching to
  `gui` would also hand agents the desktop app's own tools (`desktop_ui`, `catalog`), which the app
  can't serve.
- **Talking back.** `window.hermes.send(prompt)`, and `data-hermes-send="…"` on any clickable
  element, send the prompt as a turn with `display_kind: "hidden"`, as the desktop app does: the
  agent runs and the row is stored, but no chat shows it. `Web/src/model/chat/widgetIntent.ts` checks
  each call. An [artifact](#artifacts)'s page passes the same checks, but sends a message the chat shows.
  - **The desktop app's gate and answers.** Trimmed; over 500 characters refused, never cut; one a
    second per widget. `send()` resolves with `{ok}` or `{ok:false, error}` using only the desktop
    app's four errors (`invalid`, `too_long`, `throttled`, `undelivered`), so widgets written for it
    work; why it didn't go is in `reason` (`offline`, `busy`, `room`, `refused`) and a sentence in
    `message`. `ok` only once the gateway has accepted the prompt, so a widget says "saved" only
    when it was. The page gives up after 20 s, not the desktop's 5: our answer waits on the network.
  - **Only right after a tap, stricter than the desktop app.** A send goes only within 3 s of a
    trusted pointer down, key press or click in that widget, and each tap sends at most once;
    otherwise it's `undelivered` with `reason: "needs_tap"`. The desktop app takes a send from the
    page's script at any time. Here an accepted prompt is a turn the agent runs, costs money and
    doesn't show in the chat, and widgets load scripts from any CDN: a page, or a script it pulled
    in, could otherwise send on a timer. A trusted click counts because VoiceOver presses with a
    click alone. 3 s leaves room for a handler that awaits something first, and is too short to save
    a tap for later.
  - **While a reply runs, queue, never steer.** The prompt joins the gateway's queue (still hidden)
    and runs as its own turn. The desktop app steers it into the running reply; that mixes a click
    into another answer, and a steer can't be marked hidden. It shows in the queue as "From a
    widget", with only Remove: nothing waits invisibly, and editing or sending it as yours makes no
    sense. Stop drops it rather than holding it, since sent after Resume it would answer a click from
    long before.
  - **Offline it's refused at once** (`offline`), not held for later, for the same reason.
  - **Not from rooms.** A room's message goes to members, and Hermes has no hidden room turn.
    `window.hermes.canSend` is false there (and anywhere but a Bot Chat's transcript) so a page can
    hide its buttons; a send is refused with `room`.
  - **The widget changing is the answer.** Agents are told to answer by rewriting the widget's file.
    The desktop app reads the file again only when its own message finishes, so here every running
    widget in a chat reads its file again when any turn in that chat ends, and swaps the page only if
    it changed, so an untouched widget keeps its state. A read that fails keeps the page that's
    showing.
  - **A file a later message shows again is the later message's** (`widgetSuccession`). Agents reuse
    one file for each new take, and the gateway keeps only the newest page, so reading it again
    turned every earlier widget into the newest. Once a later message by the same author shows the
    file, an earlier widget already showing keeps its page and stops reading; one not read yet shows
    a card saying a newer message uses its file.
  - **Its reply notifies like a typed one.** Replies often take 20 s, long enough to tap and
    leave, and an open chat already keeps every device quiet. The plugin tells a widget's prompt
    from Hermes's own hidden ones (a goal's next step, which stay quiet) by the app's `widget-`
    `submission_id` in the newest user message's `display_metadata`.
- **Hidden rows never show as yours.** That also covers Hermes's onboarding opening and the official
  app's goal controls, and keeps Undo and Edit off them. Hermes's older `session.undo` skips them itself
  (`split_user_originated_turn` counts no displayed kind but `/steer` as yours). Hermes's roster preview is the newest
  message, hidden or not (`_latest_message_preview`), so the sidebar shows the chat's own newest
  message instead when the preview is a hidden prompt it knows of.

## Rich replies

- **Diagrams load their renderer from a CDN, as widgets do; maths is drawn by what's in the app.**
  A `mermaid` code block draws in a sandboxed frame of the app's own page (`Web/shared/renderedFrame.ts`),
  which fetches a pinned Mermaid from jsDelivr only when a reply has one. **This is a fetch the app
  makes on its own**: opening a chat with such a reply tells jsDelivr the device's address, nothing
  else (the source stays in the page). The page holds the agent's words, so a swapped CDN file
  mustn't run there: the script carries an SRI hash computed from the pinned file (change both
  together), and a CSP lets the page load only that and connect nowhere.
- **The block as written is the fallback.** It shows until the page reports it drew, and stays when
  the script can't load, the source doesn't parse or 12 s pass. Mermaid runs `securityLevel: strict`.
  Off screen a diagram stops, leaving its height.
- **Which `$` is maths.** Pandoc's rule, so prices stay text: an opening `$` with no space after,
  a closing `$` with no space before and no digit after. Code spans and `\$` are skipped. An unclosed
  `$$` stays text.
- **JSON trees** keep the keys' written order, so the app reads them itself (`jsonTree.ts`); over
  200 KB a block stays code.
- **Tables** sit on a card of their own between a reply's bubbles (December 2026, the developer's
  call: a table read cramped inside a bubble). A click on a column's header sorts by it, again
  reverses, a third time goes back to the Bot's order; numbers sort as numbers (past "~", "$" and
  thousands commas) before words, empty cells last. Copy takes the order shown and puts HTML and
  Markdown on the pasteboard at once, so a spreadsheet or Notes gets a table and a text field gets
  Markdown; the menu also has Copy as CSV and as Markdown. The sort goes with the card. In both apps
  a column never narrows past its longest word: a table whose words don't fit scrolls sideways
  instead of breaking one mid-letter. iPhone's other widths are the owner's own pick (`tableLayout.ts`),
  and a table there scrolls as one piece: the owner tried a pinned first column and removed it on 25
  December 2026.
- **No Sources row under a reply** (removed December 2026, the owner's call: a row of page cards
  under every searched answer took too much attention). What the Bot searched and read shows only
  under a long reply's time.
- **No page card for a link** (removed with Sources, the owner's call: a reply's cards weighed more
  than its words). A link shows only in the reply's text, no page is fetched for it, and a bare
  address never gets its page's title. What leaves the device for a message's links: a post on X's
  lookup, which goes to X, and a pull request's or issue's state, which goes to the Bot's own Hermes
  (both below).
- **A picture on another website shows as a link to open,** in both apps: loading it would tell that
  site you read the reply. Pictures named by a gateway path load from the gateway.
- **A post on X gets a card with the post** (`xPost.ts`): its author, words, first picture, and reply
  and like counts, read from X's embed data (`cdn.syndication.twimg.com/tweet-result`, which X's
  embedded posts and react-tweet read), with no sign-in. At most three a reply, and X sees the
  device's address. Settings › Labs' **Posts from X**, on by default, turns them off. That data is
  undocumented, so anything else (a deleted or private post, an answer that changed shape) shows no
  card, only the link; offline the card waits and is asked again on reconnect. X answers some posts
  only with a `token`, whatever its value, so the app works it out as the embed script does. The data
  has no repost or view counts.
- **A link in a reply reads as an icon and a short label** (`inlineLink.ts`, the owner's pick of 23
  December 2026). A pull request or issue reads as "#128", a Linear issue as "DOC-42", a page as its
  site plus a path of words ("docs.example.com/write"), or the site alone when the path holds an id,
  a hash, a number, a file name or a query, cut in its middle past 28 characters. A Markdown link
  keeps its words. Mail, `usualbot://` and file links keep their words and get no icon. The label is
  in the words' own colour, underlined; the icon says the kind, and a pull request's state colours it.
  - **What's copied and found is what was written:** the whole address, never the label.
  - **A card says what the label hides,** on the Mac after half a second over a pull request, an
    issue, an address cut short or a link with words of its own. An address shown whole gets none. On
    iPhone, touch and hold shows the link's menu.
- **A pull request's state comes from the Bot's own Hermes** (`trackedLinkStore.ts`). Hermes 1.0's
  `GET /api/git/github-pr` and `/api/linear/issue` answer with the profile's `GH_TOKEN`/`gh` login or
  `LINEAR_API_KEY`, so the app holds no tokens; `profile` is the chat's Bot, or in a room the member
  that wrote the reply. Nothing leaves for a third party, so no switch turns it off. Asked only once
  the words are in sight, never in the background, at most six a text; answers kept 5 minutes per
  gateway and Bot, a failure 2 minutes. The route's 404 says "Not Found" (FastAPI's own) where a
  missing pull request says why; the first, or a page where JSON was expected, stops asking that
  gateway until sign-out. An answer changes only the icon, so nothing moves. Hermes has no route for a
  GitHub issue, so an issue's icon stays grey: green would say "open" without knowing it.
- **Dates, places, phone numbers and file paths act on a tap or click** (`detectedText.ts`), in
  replies and your own messages, chats and rooms, the ⌥Space panel too. The app finds them with its
  own patterns: English dates, and American, British, Dutch, German and French addresses. Not while a
  reply is still coming in, and not in code, links, `MEDIA:` or widget lines, one kind of path aside (below).
  A quiet underline in the
  words' own colour, not link blue, so a reply full of dates doesn't read as a page of links. Paths
  only under folders that hold files (`/Users/…`, `/home/…`, `~/…`, `file://…`), so routes and commands
  such as `/api/v1` or `/model` stay words.
- **Add to Calendar never saves on its own and asks no permission.** iPhone shows the system's
  new-event sheet; the Mac saves an `Event.ics`, which Calendar opens and asks where to add.
- **On the Mac, a code span that's nothing but a file's path opens it** (`pathInCode`), since that's how Bots
  write most of them. It needs a folder and an extension: `notes.md` alone could be anywhere. A relative one
  is taken to be in the Bot's workspace, so only its own chat opens those, not a room. Whether the file is
  there isn't checked first: the tab says when it isn't. Not on iPhone yet.
- **A path opens in the viewer or is copied.** It usually names a file on the gateway's machine, so
  Copy Path copies it as written (a `file://` address decoded), never expands `~` here, and there's
  no Show in Finder.

## Commands

- The `/` menu offers skills, quick and plugin commands, and the built-ins the official app offers
  (`commands[name].desktop` null). It leaves out what would switch, rename or split the one Bot
  Chat, and what only styles a terminal (`notInMessenger` in `slashCommand.ts`). Typed anyway, they
  (and their aliases) aren't sent: as a message the gateway's messaging pipeline would run them on
  the Bot Chat, and `/new` asks to confirm with an `/approve` that, from the Webapp, never reaches
  its prompt.
- Built-ins `command.dispatch` refuses go through `slash.exec`. `/reasoning` is handled by the app,
  because the command worker wouldn't reach the live chat.
- **`/restart` restarts Hermes from the app** (`threadRestart.ts`), only typed alone in a chat's box.
  With replies running it says so and waits for a second `/restart` within 2 minutes.

## One main chat per Bot

- **A Bot has one main chat, the only one in the list of chats, and the app offers no way to start it over.**
  Usual Bot is one ongoing conversation with each Bot. Anything beside it is a [side chat](#side-chats-mac),
  in the pane and in Space. New Chat (0.7.0) archived the Bot Chat and kept earlier chats on the
  device; the developer removed it as a mistake against that, with the earlier chats and their
  reading.
- **Nothing special happens when a chat is started over from Hermes's own app.** Archiving the Bot
  Chat there is the user's own business: the app opens the Bot's chat the ordinary way
  (`openBotChat`) and doesn't watch for `session.updated` with `archived`. The old sessions stay
  archived on the gateway; the app lists none of them.
- **Rooms never had it.** A member's room session is per room, and the room's log is the room's.

## Model and thinking

- A pick changes one chat: `config.set` with `--session` leaves config.yaml alone. On a Bot Chat the
  gateway still records the pick, so it survives resume.
- There's no way back to the provider's default thinking level, so the menu shows "Default" with
  nothing ticked.
- **A model's own levels (Hermes 1.0).** `model.options` capabilities carry `reasoning_efforts`
  (the levels a model declares; absent means all) and `can_disable_reasoning: false` (no Off). The
  control offers only those, and every level the app sends or shows goes through `nearestLevel`
  (`chatModel.ts`), which copies Hermes's `clamp_effort`: the nearest weaker level, else the
  weakest, never Off. Read in source, not run against a 1.0 gateway; 0.23 sends neither field, so it
  gets every level.
- **`context_window` isn't used.** 1.0 sends it only for a Codex `-900k` variant's budget, and its
  desktop app shows it only as a chip in the picker. The context bar needs the session's own
  `context_used`, which always comes with `context_max`.
- **Agent defaults use `profiles.configure` and `config.set … scope: global`.** `config.set` is scoped
  by `profile`, not by session: without `profile` it changes the gateway's main profile.
- A chat's usage meter shows tokens, never cost: Hermes keeps no cost for a chat, and working one
  out from price lists would guess at cache reads and model switches.
- **Settings › Usage shows only what Hermes reports,** from `GET /api/analytics/usage?days&profile`,
  one call per Bot, since each profile keeps its own store. Cost appears when Hermes has one: the
  provider's `actual_cost`, else Hermes's `estimated_cost`, labelled as an estimate. Background work
  (`by_task`) adds to the sessions' counts (Hermes never writes it into them) but has no days, so
  the chart leaves it out. Periods are the official app's 7, 30 and 90 days.
- **Not used for usage:** `usage.bars` is the Nous subscription's dollar meter (`agent.billing_usage`),
  and `insights.get` counts sessions and messages only.
- **Settings › Storage is measured by our plugin** (`dashboard/storage_api.py`), as Hermes reports only the
  disk's free space (`/api/system/stats`), not what a Bot takes. The main Bot's home is Hermes's own folder, so
  only the kinds of entry a Bot has count as its, and the rest is **Hermes itself**: on the developer's
  gateway that's three quarters of the 38 GB. Hard links count once, or the versions in `installs/` would add
  up to more than the disk has.
  - The walk took 100 seconds there at Utility priority, so it runs on a thread that rests between folders, the
    answer is always the last one, and the first shows the Bots before the total.
  - The app deletes nothing: tidying is a message to the main Bot.
- **Subscription limits come from `model.options`** (`providers[].usage.windows`; `planLimit.ts`).
  - Hermes asks the provider (for a Claude sign-in, Anthropic's `api/oauth/usage`, which Anthropic
    doesn't document) and caches the answer for 15 minutes, refreshing in the background. The first
    ask after a restart can come back without numbers, so the app asks once more ten seconds later.
    API keys have none. Multi-login pools (`usage.accounts`) aren't shown.
  - A chat warns from its own catalog, since it can run on another model than its Bot; rooms and
    Settings ask once per Bot's profile. Hermes doesn't say which login a profile uses, so Bots on
    one provider whose limits reset within ten minutes of each other are shown as one login, with
    the higher reading of each limit. Matching numbers exactly split one login in two: each
    profile's cached reading is taken at its own moment, so 10.2% and 10.4% can be the same week.
  - The warning starts at 90%, comes back at 95% and when used up, and never blocks the message box:
    the numbers can be minutes old and a fallback model may still answer. The notice says when one
    is. A chat's notice opens the same model list as a failed reply's Switch Model, under the same
    rule; where it can't, it says to switch. A room's has no button: its Bots have no one model to
    switch.
- **Rooms have no row of their own.** A member's room turns run in a `bot_room` session in that
  member's profile, so they're in its Bot's numbers and can't be told apart in the report.
- **No per-chat split.** The report has none; `/api/sessions` rows carry lifetime totals per session
  but not by day, so a "by chat" list would disagree with the period. The chat keeps its own meter.

## What powers Hermes

- **The app doesn't set up models, accounts or keys.** Models and Keys, the free model and the first-run
  "How should Hermes reply?" step were removed in the Settings redesign: the developer wants to rethink it,
  and the main Bot (or Hermes's own Webapp) does it meanwhile. What's left is choosing among the models a
  gateway already has: the message box's picker, Switch Model on a failed reply, and a Bot's profile.
  A first run with no model reaches the first Bot's chat, where the reply fails with Set Up Model.

## Side questions and background tasks

- The gateway tears a session down 20 s after its last client leaves (`ws_orphan_reap_grace_s`),
  with its event buffer. Side answers aren't stored anywhere. Background tasks store their
  conversation as a session whose ID is the task ID.
- So recovery replays with `session.events.since` when it's the same live session and gateway
  process. Otherwise waiting side questions are marked lost, and each waiting task is looked up
  every 20 s in its stored session (`threadSideWork.ts`).
- Answers can beat the reply carrying their task ID: side answers match by question, background
  results by the oldest task still waiting.
- Turns Hermes starts itself (a process or subagent finishing, an internal notification) are stored
  as user rows so the model reads them. The app shows them by `display_kind`, and by wording
  for untyped rows (`gatewayTurn.ts`). An unknown kind stays a message, so nothing you wrote can
  disappear. A live card on `message.start` is handled but hasn't been seen on a real gateway.
- **A Bot's work for another Bot folds into one line in its chat** (`botTalk.ts`). Hermes runs another
  Bot's message (`message_agent`, `tools/bot_mode_dm.py`) as a turn in the recipient's one Bot Chat,
  and that turn's final reply goes back to the sender. Shown as messages, it read as the recipient
  writing to you. So the message and everything up to the next turn fold into
  "Talked with CMO · 14 steps", collapsed even while it runs ("Working for CMO…"). Its reply
  doesn't count as unread or alert, and the sidebar says "Talked with CMO". Cards it raises
  still show after it, and still notify. In the asking Bot's chat, a `message_agent` call is its own
  line ("Asked Forge · waiting", "Told Scribe" for a note) and the background process that brings
  the answer is "Forge answered", read from the runner's JSON line. Hermes has no hidden channel
  for Bots and gives the message no author field, so both sides go by its wording. The developer
  chose folding over upstream changes (November 2026). Rooms are untouched: Hermes delivers these
  only into Bot Chats.
  - **Time ends one that nothing shown ends** (`ExchangeEnd`). A turn Hermes starts with a hidden prompt, such as a
    reminder's, reaches the app as the reply alone, and the history has no turn IDs. So a second reply more than a
    minute after the first, with no tool between, or anything more than half an hour after a reply or the other Bot's
    message, is for you. A longer pause while tools run ends nothing. Left folded: a reminder that used a tool within
    that half hour, and one after an exchange that ended in a tool and silence.
- **A message sent on another device shows as its turn starts.** `message.start` doesn't carry the
  prompt, but the gateway's list of what runs and waits does, without its pictures; the stored row
  replaces it when the turn ends (Hermes stores the turn before `message.complete`, and its Desktop
  reads it back too, `owner_forward.py`). Turns Hermes starts itself and a widget's prompt wait for
  the stored row. A failed or stopped turn may not be stored, so its row is taken only when it's the
  message already shown. A steer from another device isn't shown.
- Background results aren't in the gateway's history, so the app keeps them apart and puts them back
  by time whenever the transcript is rebuilt. There's no cancel, because the gateway has no call for it.

## Voice

How each app gets at the microphone and the speakers is in [mac.md](mac.md) (Speech) and
[iphone.md](iphone.md). What a call and dictation do is `Web/src/model/voice`, in both.

### Calls

- **On iPhone a call carries on while the phone is locked, another app is in front or another chat is
  open;** a pill goes back to it. On the Mac it carries on with the window behind others or hidden,
  and ends when you open another chat. There are no Lock Screen controls, Live Activity, Now Playing
  entry or CallKit: the system's microphone indicator is the visible sign.
- **A forgotten call ends itself after 5 minutes of silence** (`CallSession`): no words the call took
  in, the Bot not speaking, and no reply being worked on or played. Sound with no words does not
  restart the count. After a phone call or Siri the iPhone starts its microphone again; a call that
  can't carry on ends with a sentence that says why.
- **Automatic is On-device, or GPT-Live when the Bot's `voice.voice_chat_mode` says so and the gateway
  can run it. Never Gateway:** that sends your voice off the device, and both providers may bill, so
  it's chosen. Hermes's `chained` mode stays On-device for that reason.
- Choosing GPT-Live where the gateway can't run it shows the gateway's reason rather than falling back.
  Readiness comes from the status route's `engines["gpt-live"]` (the top level describes only the
  Bot's mode), so a Bot in `chained` mode still runs GPT-Live when you choose it.
- **A call is a tray on the message box** (December 2026, the owner's mockups), in both apps. It has no
  transcript: your words show once your turn is sent, not while they're recognised. Its settings are
  a pop-up on the Mac and a sheet on iPhone, where a pop-up would cover the chat. The call's time
  belongs to the call, from when it first comes up, without the time it spent failed, so switching
  engines doesn't restart it. Every engine change and the hang-up raise one generation: whatever
  comes back from a wait on the gateway to find it raised ends the engine it made, so only the newest
  is ever on, and none after a hang-up.
- **A call that came up leaves a local `Voice call · m:ss` row in its own chat,** however it ends. It's
  in at once, after your words even during a reply (waiting for the reply's end lost it behind a long
  one). It isn't news (no New messages, unread or notification), and is put back on a reload after the
  nearest row the gateway's history has. It isn't the gateway's, so another device doesn't see it.
- **Rooms have no calls,** with any engine. If they get them, they use the gateway's own profile,
  as dictation does.

### GPT-Live

- **It runs in a web page** (the app's own on the Mac, a hidden one on iPhone), which has WebRTC. The
  app, not the page's media, exchanges the SDP offer, so neither the sign-in nor the OpenAI key
  reaches that code.
- **The call speaks the dialect the session answer names** (`protocol`). A ChatGPT subscription's call
  speaks openai/codex's `frameless_bidi` and refuses every `session.*.append`; `liveWire.ts` is a port
  of Hermes's `voice-live-wire.ts`, kept as one file so a Hermes change is easy to follow. Unlike
  Hermes's app, an unknown value ends the call with "update Usual Bot" rather than opening it as the
  Live API.
- **The greeting waits for `session.started`**, as Hermes does. Not verified: whether a frameless
  call sends it, so there the open data channel counts as the start 2 s after it opens.
- **A call never sits silent.** An error before words have come back ends the call only when it is a
  sign-in error or a limit error; any other is traced and the call goes on. Hermes's own client ends a
  call on none of them. After words, errors are only traced, as Hermes and the Live API carry on (a
  finished hand-off's late append is refused on calls that work). With no words and no voice back 12 s
  after the later of the greeting and your first speech (five 100 ms frames above about -30 dBFS RMS,
  so room noise doesn't count), the call ends with "isn't answering". Half a second of the Bot's voice
  counts, so one whose transcripts don't decode isn't cut.
- **The voice is muted until the session shows it's live:** `session.started`, or words or a
  hand-off from the call, and again at hang-up. A frameless channel opening isn't enough: the
  owner's subscription call opened and played only steady static. The cost is possibly the first
  word of a frameless greeting, since its transcript arrives with the speech, not before. This
  hides static on the voice's track; it can't hide static from the output route itself (a
  Bluetooth headset in its hands-free profile).
- **A call traces its connection, never its words** (`live.session`, `live.state`, `live.event`,
  `live.stats`, `live.error`). Only the first frame of each type is a `live.event` line, with counts of
  all of them on `live.stats`: a line per frame would fill the log.

### On-device and Gateway calls

- **They mark each new turn `voice_turn: true`,** as Hermes's own app does for its chained voice chat
  (GPT-Live hand-offs stay `surface: voice-live`, which Hermes says isn't a voice turn). From Hermes
  1.0.3 the model's copy of the message gets Hermes's note asking for one to three short, plain
  sentences, plus the profile's `voice.instructions`; `voice.concise_responses: false` turns it off.
  The turn also runs on `auxiliary.voice_chat`, which by default keeps the Bot's model with reasoning
  off. Nothing is stored: the note rides the message's `api_content`, so the chat keeps your words
  (source finding, not run). Before 1.0.3 only the route changes. Words that land mid-reply steer it
  as typed: Hermes's spoken steer (`voice_aside`) isn't sent. The note asks the model to say details
  are in the chat, which a spoken reply may not hold; Hermes's app does the same.
- **The device decides when your turn ends,** after 1.1 s of quiet on the microphone
  (`turnDetector.ts`). A gateway that can't stream sends no words until the end, so its words only
  keep a turn open. Each turn streams to `transcribe-stream` and, without final words, is uploaded.
- **The reply is spoken over `/api/audio/speak-stream`,** one socket per reply, fed sentences as the
  reply streams, so speech starts with the first one. Its `fallback` frame, or a socket that won't
  open, sends each sentence to `POST /api/audio/speak` instead, as Hermes's own app does. Talking over
  the Bot for 0.4 s cuts it off, only with echo cancellation; without it the call takes turns. A
  gateway failure ends the call with the reason and **Use On-device**, which carries on this call
  without changing the setting.
- **Settings › Voice holds one gateway voice for every Bot** and writes `tts.provider` with that
  provider's voice; changing the provider stays `hermes setup tts`. Neither speech route takes voice
  or language. Speed is applied on the device. The app never writes `voice.voice_chat_mode` or
  `voice.gpt_live.voice`.

### Dictation

- **On-device recognition is `SFSpeechRecognizer`,** not `SpeechAnalyzer`, which needs its language
  assets downloaded first. Open to revisit.
- **Settings › Voice's Microphone reaches only what the page records** (gateway dictation, Gateway and GPT-Live
  calls), as a `deviceId` that falls back to the system's when it's gone. On-device dictation and calls on the
  Mac go through the Swift helper, which hears the system's input; choosing one there isn't done.
- **Gateway dictation is opt-in.** Settings › Voice holds one dictation choice for every Bot, and
  choosing a Gateway provider writes `stt.provider` to each. On-device stays the default, because
  Gateway sends your voice off the device and may cost money. Choosing On-device or Automatic
  writes nothing: a key can't be unset, so Automatic is offered only while every Bot's
  `stt.provider` is absent. Each chat uses its Bot's profile; a room uses the `default` profile,
  which is one of the Bots written.
- **The app never calls `/api/audio/voice-config`.** Off the Webapp it returns the STT provider's
  API key, and on the Webapp it names neither the provider nor whether STT is on. So the app
  always tries `/api/audio/transcribe-stream` first (a gateway that can't stream answers an `error`
  frame at once) and uploads the recording to `/api/audio/transcribe` when the stream gives no
  final words, as Hermes's own app does. The recording is always made on the device, compressed
  (faster-whisper and the cloud providers take it; a `local_command` provider needs ffmpeg on the
  gateway).
- **A gateway failure never falls back to the device:** you chose where your voice goes. The box says
  why and keeps the recording, with **Try Again** where a second try can work (not a recording too
  long, which would fail the same way). "STT is disabled" and "No STT provider" are reworded; FastAPI's
  bare `Not Found` means a Hermes without the route.
- **Leaving the app ends iPhone dictation, and keeps the words.** The app may use the microphone off
  screen, for calls, so iOS wouldn't stop it.
- A gateway that can't stream shows no words until Stop, so the iPhone says so after 3 s. A recording
  stops by itself after 10 minutes. Leaving the conversation lets its words finish into that
  conversation's draft; a failure then is dropped.
- The stream opens with the ordinary `/api/auth/ws-ticket` ticket, not the Webapp's named
  `/api/webapp/socket-ticket` one: Hermes accepts an unnamed ticket for every socket but the host
  terminal (source finding). If it's refused, the recording is uploaded.
- **Send while dictating, and the Mac's push to talk, are dictation that sends:** stop, wait for the last words
  (the recognizer's final result, or 2 s; the gateway's transcript), then send once. ✕ still cancels
  while it waits. Send is on while dictating even with an empty box, since the words are coming;
  nothing heard sends nothing, and on failure the reason shows and nothing is sent. This replaced two
  taps, Stop then Send, which read as a disabled Stop beside a Send that looked on. Rooms are allowed:
  a room takes speech as it takes typing, heard by the gateway's own profile.
- **Dictation in the box follows Grok's** (December 2026): ✕ stands alone where `+` was and Stop where
  the mic was, so no button moves and the control that loses your words isn't next to Stop. ✕ takes
  the words back out. On the Mac the words land in the field where you type, the box stays one row
  with the time and bars, and typing stops a take. On iPhone the keys go away so the words have the
  screen, and Stop brings them back to edit; Send and ✕ leave them down. The first three takes there
  say what Stop and ✕ do.
- **TinyASR (Labs, iPhone) takes the place of whatever Settings › Voice says,** once its model is there. It's
  Telegram's recognizer (`dkaraush/tinyasr`, Rust, Apache-2.0), built by `Mobile/scripts/tinyasr.sh` and committed, 2 MB a
  platform, as nobody publishes one for iOS. The models stay on Hugging Face, pinned to a revision and checked by
  hash, one for the phone's language: it takes exactly one language and never guesses. A model is loaded for each
  take (about 120 MB of memory) and let go after. The Mac isn't done: upstream's WebAssembly build could serve it.
- **The Mac's push-to-talk key is a modifier held alone** (Right ⌥, ⌘ or ⌃, or Fn), as a system-wide
  hot key needs another key with it. Watching one needs Input Monitoring, not Accessibility, asked for
  only when a key is chosen. It never alters or swallows a key, so Esc, another key or a click while
  it's down cancels, keeping the key usable in shortcuts; holding under 0.2 s (0.4 s for Right ⌥,
  held before letters on many layouts) is a tap, and the microphone stays off. It never arms under
  Secure Event Input: a password field may keep the cancelling key from it. A call or message-box
  dictation refuses it, and a Settings pick that's gone is a problem, not a fallback to another Bot.
  Right-hand keys only, so Left ⌥/⌘/⌃ keep working as before.
- **Read-aloud for push to talk is opt-in,** per Mac, for chats; a room's several replies aren't
  read.

## Rooms

- A room message is text to its members, so `/` offers members' skills and no commands: commands run
  on one agent's own chat.
- Room members follow their agent's default model (`follow_profile_config`). A profile with no
  model of its own (a Bot made with the gateway's default) runs on the one Hermes falls back to
  (`_resolve_model`), and the roster's `model` is null, so the room's panel shows what
  `model.options` resolves for that profile, read for the plan-limit warning anyway. Source
  finding; not run against a gateway.
- **Members go by their Bot's sidebar name.** Hermes seats a member under its profile, often with
  no `display_name`, so the room's own name for it was the profile ID title-cased ("Ux Test Bot"
  beside messages headed "UX Bot Renamed"). A Bot's own words keep the `@handle` it wrote: that's what
  you type to reach it.
- **Files go up first, then the message names them** (`roomFiles.ts`). `groups.attachment.upload`
  (Hermes 0.22.7) stores one file and returns its manifest entry; `groups.send`'s payload lists the
  entries under `attachments`, exactly the five fields (`attachment_id`, `kind`, `name`, `size`,
  `mime`), or the gateway refuses it. Source finding; not run against a gateway.
  - Files come back by message event and attachment ID (`groups.attachment.download`), not by path:
    members are other profiles, maybe on other machines. Both show only where
    `groups.capabilities.methods` lists both.
  - The gateway checks the bytes (an `image` must sniff as its MIME, a `pdf` as a PDF, a `text/*` as
    UTF-8), so the app sniffs the same way and sends anything that doesn't match as
    `application/octet-stream`.
  - Limits are Hermes's: 8 files, 15 MB each, 25 MB a message, said before anything goes up. A
    download comes back as base64 in one WebSocket frame, about 20 MB for a 15 MB file. Those of 4 MB
    or less are kept in memory for the run; files you sent are kept from the moment they're sent.
  - Each file keeps its `upload_id` until its message goes, so sending again files over the first try:
    every new ID is a copy the gateway keeps, unattached, for an hour against the room's 100 MB.
  - The ⌥Space panel sends files only as pictures from the screen (below) and long pastes.
- **What a reply answers is inferred** (`RoomReplies`). Hermes logs no reply-to: a member's message
  carries its `discussion_event_id` and `round_index`. A first-round reply answers the discussion's
  message; a later round answers the newest reply of the round before that @mentioned the member (what
  put it in the round), else the discussion's message. The quote shows only when something other than
  another answer to the same message came between, so a run of replies to your question carries none.
- **A member's colour is its Bot's avatar colour,** made readable in light and dark (`memberColor.ts`),
  so the name over a reply, the quote and the member list match the face beside it. Two Bots can share
  a colour (the palette has six); the name still tells them apart.
- **Members change only through `groups.members.update`** (Hermes `main` after 0.23.6;
  `roomMembers.ts`), offered only where `groups.capabilities.methods` lists it.
  - Hermes takes it only while the room is idle and at the `expected_revision` read from
    `groups.state`, so Change Members is off while anything runs or waits, and says why.
  - The rows sent are the ones `groups.state` listed, cut to the fields the gateway takes back: a
    member on another gateway has a peer target this app can't make, and stays. A Bot coming back
    reuses its old member ID and handle, from the log's `room.members_changed` `previous_members`,
    which also name the Bots that left on their old messages.
  - The lead can't be removed there: Hermes refuses it, and the official app asks to change the lead
    first. The list is the Bots in `groups.capabilities.seatable_profiles` (every Bot where it isn't
    given), plus the members; a member it doesn't list, such as one whose Bot is gone from this
    device, stays and the sheet says so.
  - A change of members ends the discussion before it for good, so Continue goes with it (not in the
    Hermes source this was read from, which predates the call).
  - The capabilities are cached per link; only method-not-found is cached as "none", so
    `runtime_draining` is asked again.
- **`groups.changed` replaces polling where the room says it's pushed** (`change_events` in
  `groups.state`, Hermes 0.23.3). A forwarding backend strips that key, because the owner's pushes
  don't reach its clients, so its rooms keep the 2 s poll. With it, the event syncs the rooms it
  names (all at work or on screen when it names none), the open room polls every 30 s as a
  backstop, and the roster stops reading fast for those rooms. Source finding; not run against a
  gateway.
- **No live activity in rooms.** Members run on hidden sessions, so no tool or helper events reach a
  client; rooms keep "X is replying…" from `driver_status.member_activity`. Members' helpers can't
  be listed, stopped or steered either: `subagent.*` calls need the session that owns them, and the
  room's driver owns members' sessions, not this app.
- **Dismiss drops one stopped turn** (`groups.discard`), because a retryable task blocks the room
  (`driver_status.blocked`). It needs the member and `execution_generation` the gateway reported.
  Without them the app uses `groups.stop`, which cancels every stoppable task in the room, retryable
  ones included (`_STOPPABLE_STATUSES` in Hermes's `hosted_room_service.py`): a real dismissal, not a
  local hide, but it also stops other members' turns, and the retry card says so while any are
  running, waiting or stopped. Source finding; not run against a gateway.
- **Whose retry it is is a guess** where a `retry` action carries only `task_id`. The card names the
  member who left `member_activity` as the retry appeared, and only when exactly one did; otherwise it
  says "A reply". The guess isn't cached, so after a relaunch the card is unnamed.
- **A room's lead, routing, purpose and notes are one record,** Hermes's room "context", read from
  `groups.state` and saved whole by `groups.context` (`gateway/hosted_room_context.py`, v0.23.1).
  So Room Settings is one sheet, and a change of lead sends the purpose and notes as they are.
  `groups.create` takes none of it: New Room creates, then sets the routing, and a refusal there is
  said in the room, which exists by then. A lead exists only while routing is `lead`.
- **What the gateway takes is read, not assumed.** No `context` in `groups.state` means no room
  settings (the panel says they need Hermes 0.23); a context without `routing` means purpose and
  notes only, and routing keys aren't sent, as the canonical listener refuses keys it doesn't know;
  `driver_status.routing_modes` lists the choices, and without it they're everyone and a lead.
  New Room has no room to read, so it takes the modes from a room already read, else from
  `groups.capabilities.methods`: `groups.context` for a lead, and `groups.continue` for `auto`,
  which came in the same Hermes change. That last step is an inference.
- **Routing applies to every message the app sends,** because each goes out as a new thread:
  Hermes skips the lead and the router for an `@name`, `@all`, a routine's post and a message in a
  thread already going (`routes_through_lead`).
- **"X is picking who answers…" is worked out from the log** (`whoAnswers.ts`). The lead's routing turn
  shows in `member_activity` as an ordinary running turn, so the app applies Hermes's rule to the
  newest message until its `room.assignment` lands. `auto` shows nothing while it picks: the room isn't
  `working` during the router's call.
- **Continue is for the newest message only.** `groups.continue` reopens a discussion paused at
  its cap (`room.activity` `bounded`), up to `max_continues` times. Hermes would take one past a
  later message in another thread; the app shows one conversation, so a later message or a stop
  ends the offer. The card isn't shown beside a retry or an approval, and isn't a needs-you state.
  **Leave It** hides it on this device until the app restarts: Hermes has no call to decline one.
- **"Delete" is `groups.disband`,** which stops the room and then tombstones it. A room list read
  before an edit landed is thrown away (`roomEditing.ts`), or it would bring the room or its old name
  back.

## Live activity

- **Nothing here is cached** (`liveActivity.ts`).
- **A to-do list lasts as long as its turn.** Resume sends `todo_state` for a finished chat too, and an
  unfinished list from a turn that's over is stale, so it's only restored while running. The revision
  survives the turn: snapshots can arrive out of order.
- **Helpers can outlive a turn.** `delegate_task` may run in the background: the turn completes while
  `subagent.*` keeps coming, and Hermes starts a follow-up turn when it ends. So helpers are followed
  with no turn running. A turn that's stopped or fails takes its helpers with it, or a helper whose
  `subagent.complete` never comes would stay listed; they stay in the fold as Stopped, as Hermes stops
  them with it.
- **A chat reads `subagent.list` when it attaches, and that call decides the helper controls**
  (`threadHelpers.ts`). Events only tell what happens after the attach, so helpers already running
  would show only once they next did something. A gateway that answers it gets Stop
  (`subagent.interrupt`), a message to one helper (`subagent.steer`) and its recent output
  (`subagent.tail`, read every 4 s only while the helper is open); one that refuses it (a gateway older
  than the call) shows the lines alone. A helper with no `subagent_id` has no controls either. All
  four take `profile`. The list drops a running helper it doesn't name only when this app heard of it
  before asking, so one that started meanwhile isn't lost. Contract from v0.22.7 source; not run
  against a gateway.
- **`delegation.status` and `subagent.roster` aren't used.** The first spans every chat of the
  profile; `subagent.list` already gives one chat's helpers. The second counts without attaching, but
  every Bot Chat is attached, so the sidebar's "2 helpers working" comes from each chat's own list,
  and Hermes answers the roster from an older handler, not the canonical owner.
- **A Stop that finds nothing reads the list again.** `subagent.list` reaches more helpers than
  Stop, Steer and the output can: it follows the chat's lineage, and lists helpers of an evicted
  agent or a compressed chat (`gateway/session_ancillary.py`), while the controls need the exact live
  session, which a compression changes. So `found: false` keeps the helper and asks again: one still
  listed stays, with a notice that it can't be stopped from this chat; one gone has ended unseen and
  goes. Steer and the output fail the same way for such a helper, as "may be finishing" and "Nothing
  written yet".
- **A steer shows as "You told it: …" until the helper ends.** `queued` isn't delivered: a helper
  past its last tool batch misses it, and Hermes says so only to the Bot. `rejected` adds a notice.
- **`reasoning.available` is ignored.** With no reasoning, Hermes sends the reply's own text through
  it. Only `reasoning.delta` counts, and that needs `show_reasoning` on.
- **A step fails the way the gateway counts it, and only live** (`toolSteps.ts`). `tool.complete` counts
  as failed on Hermes's own rule (`_tool_result_needs_user`): an error string, `success` or `ok` false,
  or a non-zero `exit_code`, which is how `terminal` reports a failed command. History can't say: its
  tool rows carry no output except for `write_file`, `patch` and `skill_manage`
  (`tui_gateway/session_history.py`), so a reopened chat shows every step done. Fixing that needs
  Hermes to send a failed flag in history.
- **A running line shows its newest three steps.** It opens by itself while its turn runs and folds
  to its summary when the turn moves on, unless you opened it. Three, so it grows by a few rows and
  stops: a line that came and went with each tool made the chat jump.
- **Helpers' and background processes' results are read from Hermes's wording** (`resultReports.ts`).
  Hermes sends them as text for the model (`tools/process_registry_notifications.py`), not as data, so
  the app reads its lines (`Command:`, `--- ✓ TASK n/m: …`). Text in another shape shows as it came, as
  Markdown. A new Hermes that rewords them falls back the same way; check these after a Hermes update.
- **`thinking.delta` is Hermes's mood line, one per model call.** Hermes sends `"{face} {verb}..."`
  with both picked at random (`agent/turn_iteration_prep.py`), in the gateway's language, or a skin's
  lists; an explained wait instead; or `""` to clear. Nothing shows it. `tool.generating` and
  `tool.output_risk` are ignored.
- **A running reply says "Working" or "Typing", everywhere** (`nameLine.ts`: the line under a chat's
  name, the ⌥Space panel). The owner, on a line of the model's reasoning that stood there before: it
  "doesn't feel like it's providing any value"; "some indicator that work is actually happening is
  good" (December 2026). So no text the model, a tool or the gateway wrote reaches it: not the
  reasoning, not Hermes's wait line (in the provider's or the error's words), not a tool's kind, not
  the mood. "Waiting on you" isn't there either: a card waiting is the sidebar's Needs You.
  - The line under a Bot's name, where Labs has it, is always there (Online at rest), so the name doesn't move, and its
    words start after one fixed slot (a still dot for Online and Typing, a pulsing one for Working, the
    spinner while reconnecting, nothing for No network), so they don't move sideways either (the
    owner's call, December 2026). A room at rest says how many Bots it has on the Mac, nothing on
    iPhone.
  - A Bot's chat ends with a row that says it too (below). Rooms keep their "X is replying…" rows, which never read the reasoning, and the ⌥Space panel its
    own.
  - **The status is a last row in the chat** (`labs.ts`, `chatStatus.ts`), as the owner found the line under
    the name too subtle, and chose the row as the default on 30 December 2026. **Settings › Labs** keeps the
    line alone, which was the default before, and a capsule floating above the message box. The old default
    was never written down on a device, so whoever had it gets the row.
    - The row and the capsule say one state at a time: the link, what waits on you, the reply, making room, the goal, then
      background work. `/bg` tasks aren't in it, as their bar names them.
    - The capsule floats and moves nothing. The row comes and goes as a message does (the owner's call, 31 December 2026):
      kept at rest, its room looked like a mistake at the end of every chat. A reply takes its place in the same step, so
      the chat moves once. On the Mac it slides when it comes or goes by itself; on iPhone it doesn't, as a room's
      "X is replying…" doesn't.
    - **With either, the Mac's header is one line** (the owner's call, December 2026): the picture and the name,
      36 px tall, on the middle of the traffic lights. A room's too, so the header is one size. iPhone's
      keeps its 44 px, to be easy to touch, and a room there its line. The capsule also
      takes the place of a going goal's bar, which a press on its words opens. The row leaves the bar.
    - With the row or the capsule, iPhone has no bar for what a Bot left running: **Show** opens the Bot's page, which has
      its Stop. A room's messages, the ⌥Space panel and notifications are as before.

## Nothing above the message box (Labs)

The owner's idea (30 December 2026): the bars there are easy one by one, and hard together, as each pair is another
case for order and room. So each thing goes where it belongs. It isn't about space. It's a trial, off until turned on, and
the bars stay as they were without it.

- **What's about the gateway goes by the chat list, not in a chat:** the connection and plan limits, one card a
  limit whatever the number of Bots or rooms on it. A used-up limit can't be hidden. There's no Switch Model there, as it's no one chat's.
- **What's going goes behind one button in the chat's top; what ended or waits goes in the chat** (`chatPlaces.ts`,
  `useChatEnd.ts`). A done goal's line goes once the chat goes on, and the mark kept for that is a hash, not its words.
- **Queued messages are dashed bubbles.** Faded ones didn't read as waiting. With this on, so are those waiting for a connection.
- **"Needs you" is the button back down, not a second one.** One spot says the most pressing thing below: Needs you,
  then how many new messages, then the arrow. It shows only while the card is out of sight.
- The message box keeps what's part of writing: its suggestions, attachments and the reply being answered.

## Reply bubbles (Labs)

- **Replies are in bubbles on both apps, and Labs can turn them off** (the owner's call, 30 December 2026). The Mac had
  dropped them for plain words across the column (#360) while iPhone kept them. The choice is each device's own.
- **Off, only what's around the words goes.** On iPhone they keep a bubble's space above and below, or messages in a row
  would read as one.
- On the Mac a reply's files sit between its bubbles, on iPhone inside them.
- **Messages in a row from one side sit close and share a corner, yours too** (the owner's call, 2 January 2027;
  `messageRuns.ts`, for both apps). A run ends where something stands between two bubbles, such as a table or a card, and
  after 15 minutes without a word, as in Telegram's desktop app: the next message gets the usual gap and no label. The date
  line still waits an hour. Rooms have no runs: each Bot's message has its name over it, and yours would move as the
  room takes it.
- **On the Mac a message's actions are beside its bubble, and under it with bubbles off** (the owner's call, 31 December
  2026). Beside, there's room for React, Reply and ⋯, which takes the time, Copy and Read Aloud. Your own messages follow
  the same choice, so a chat has one place for them. A command's output and pictures alone have no bubble and take the
  row, so theirs stay under.

## Routines calendar (Labs)

- **The Mac's Routines page as a calendar, off unless it's turned on** (the owner's call, 30 December 2026). The list,
  week and Inbox stay as they were without it. When one is chosen, delete the other: `RoutineCalendarPage` or
  `AllRoutinesPage`, each with its own Inbox list.
- **It has parts of the day, not hours:** a run is a moment with no known length, so an hour grid is mostly empty. A
  page too narrow for seven columns lists the days. A routine that runs more than four times in a day is one bar over
  its days, or an hourly one would fill the week. Those with nothing in the week shown are listed under it, so each
  routine is somewhere on the page.
- **Of the past it shows only today's last run of each routine.** Earlier runs take a call per routine
  (`/api/cron/jobs/{id}/runs`), and a past time from the schedule isn't proof it ran.

## Popups (Labs)

- **Two looks for what the Mac app says in passing, a card or a pill,** to choose between by using them (the owner's call, 2 January
  2027). When one is chosen, delete the other. Neither is Sonner's own box, which looked like another app's.
- **The pill sits in the chat's bar, between the name and the buttons,** where it covers none of the chat, and under the bar when
  they leave too little room (`popupPlace.ts`). It cuts a long message to one line, but never what went wrong.
- iPhone has none: what happens in another chat is a notification there.

## Synced settings

Settings stay each device's own, and the person picks which are the same everywhere (January 2027). The plugin keeps those
(`Integrations/usual-bot/synced.py`), `Web/src/model/settings/Synced.ts` brings the two together, and `syncedList.ts` has which can.

- **The device's copy is the one the app reads.** So nothing waits for the gateway, and without the plugin it's as it was.
- **Picked per setting, once.** Other devices follow by themselves, until one is told not to. That's remembered with when the
  entry began (`since`), so syncing it anew later includes that device again.
- **The newest change wins, by a time that only goes up.** A change is stamped later than the one it replaces, so a slow clock can't undo it.
  A device that begins to follow takes the gateway's value whatever the times say: a new iPhone mustn't
  reset the rest, nor a Mac without a key erase it.
- **Shading syncs with its key, as one,** as pasting the key again on each device was the reason for all this (the owner's call).
  The key goes between the sign-ins and the gateway in `syncKeys`, never through the page, and the relay refuses the page that route. On
  the gateway it's plain text in a file only its user can read: the plugin has nothing to seal it with that isn't beside it.
- **Chosen for each gateway,** so a key isn't put on someone else's gateway by switching to it.
- **The plugin knows no setting by name,** so adding one needs no new plugin. IDs and keys in `syncedList.ts` must stay, and mean the same in both apps.
- **Changes arrive with presence,** whose answer has the revision, so nothing else polls.
- **Not synced:** what depends on the device (zoom, widths, microphone, voice), its notifications, lock, betas and
  sign-ins. Snoozes and pinned messages aren't settings.

## Reply shading (Labs)

The owner's idea (December 2026): have a decision model weigh a long reply's sentences, and show what matters
in ink and the rest in lighter greys. `Web/src/model/chat/shades/` has the rules, `shadeMarks.ts` draws them.

- **It sends replies outside the gateway, so it's off until turned on,** and Settings says where they go
  before that. The person brings their own key, for Vercel AI Gateway or OpenRouter. Both are asked for
  endpoints that keep nothing.
- **Both services run the same model** (TypeSafe's Jev 1.16) with the same questions and answers, so there's one
  way to ask and two addresses (`Web/server/scoring.ts`). The version is pinned: the weights were fitted to it.
- **The sentences compete, then each is asked about.** Two questions have every sentence as an option ("which
  one should they read?", "which needs them?"), and three yes-or-no ones go with each sentence. The two found
  the lines that matter far better than any yes or no. Asked in one go: about 0.3 s and a hundredth of a cent.
- **Lists, paragraphs and titles are weighed as groups.** Sentence by sentence, titles stood out over grey items
  and paragraphs looked torn. So a title goes with its items, a short list's items go together, and a
  paragraph steps back whole or not at all.
- **Two, three or four shades, and three strengths of fade,** as how much to fade is a matter of taste. Every
  reply is kept at four levels and fewer are merged from them (`fewerLevels`), so a choice asks the service nothing. The
  fourth is for paragraphs whose best line nearly stood out: they hold 14 of the 25 lines the reader marked
  and `key` missed. The settings show an example, as no chat is in sight there.
- **Colour only, once the reply is written.** Nothing moves or waits for it, and a reply that can't be scored shows
  as it always did. The paragraph under the pointer is back in ink, as the lightest grey is too light to
  read comfortably (about 2.4 to 1 at Medium, 1.7 at Strong). Increase Contrast darkens them all, whatever the fade.
- **A key is tried with a real question before it's kept.** Asking a service about the key isn't enough: a good one
  can belong to an account without credit, or one that may not ask for nothing to be kept. Vercel allows that
  only on a paid plan or with bought credit, and answers 403 otherwise.
- **What fails is asked again.** After 2, 10 and then every 60 seconds when a service is busy, down or can't be reached,
  and every 10 minutes when only the person can fix it, such as credit. A key that works again starts
  over at once. A reply the service won't take, or that failed five times by itself, is left until then.
- **A reply is shaded whole or not at all.** The marks are matched to the drawn words by letters and digits. A
  reply with maths can't be matched, and stays plain.
- **Two shades on iPhone, and why** (the owner's call, 2 January 2027). Its Markdown view
  (`react-native-enriched-markdown` 1.2.0) lets us colour words in one way, the highlight `==words==`, and that has one
  colour. So what matters is in ink and all else is the Mac's `plain` grey (`Mobile/src/chat/shade.ts`), and Settings has no
  **Shades** there. All four levels are still kept, so more greys would ask the service nothing again. What's in the way is
  only the drawing. The ways on, if two turn out too few:
  - **Colours from a patch to the package:** a highlight that names one of several colours, in its parser's marks and
    `HighlightRenderer.m`. About the smallest change, but a new install for every iPhone, and ours to carry
    through each of its updates unless they take it.
  - **Links as colours:** `linkVariants` gives each address a colour of its own, without a new install. Turned down: every
    sentence would be a link to VoiceOver and to a finger.
  - **Another view for replies,** in which a run of words has any colour. It would have to match this one's tables, code,
    formulas, link labels and selection first, so only for more reasons than this.
- **Other limits that come with it on iPhone:** Find has the same highlight, so a message it matches has no shades while
  Find is open. Nothing is under a pointer, so the sheet where you select a message's words is where they're in ink.
  A list's bullets stay as they are. A link around two sentences stays in ink when only one of them steps back.
- **Each device asks for itself,** with a key pasted there or synced (below), and keeps its own levels: read on both, a reply is paid for twice.
- **The iPhone's engine has no `Intl.Segmenter`,** so `segmentsByMarks` cuts up sentences there. The two must agree, or the
  demo's levels don't fit and the weights were fitted to other sentences.
- **Not in the ⌥Space panel, the Inbox or what Bots say to each other,** where little is long or none of it is to you.
- **How good it is isn't settled.** On 26 replies from the demo it found 76% of the lines a careful reader marked,
  and 72% of what it marked was right. That reader was another model, not a person. Long reports with several
  findings are its weak spot. OpenRouter was built from its documentation and never tried with a key.

## Reply times

- **Finished times are what this device saw** (`replyTime.ts`). `session.info` carries `turn_started_at`
  (epoch seconds; the canonical attach snapshot doesn't), but nothing says how long a finished turn or
  its steps took: events carry no time, and history's row `timestamp`s say when a row was stored. So a
  reply's time runs from `message.start` to `message.complete` as they arrived here, a call's time
  is the gateway's `duration_s`, and thinking runs from `thinking.delta`/`reasoning.delta` to
  whatever followed, or to the empty `thinking.delta` Hermes sends as a model call returns. A call with
  no `duration_s` shows no time rather than one this device measured.
- **Only a turn watched whole gets a line.** Joined halfway (running when the chat attached) its
  steps weren't seen; in a catch-up after a drop, or the events buffered while attaching, events
  arrive late and at once, so their steps would read as instant and the start late. The working line
  still counts in these cases: from `turn_started_at` when `session.info` says it, otherwise from when
  this device saw the start. Not derived from history, so another device's replies have none.
- **Only a reply worth asking about gets a line** (`isWorthALine`): 30 s or more, with at least one tool
  call. It says "Worked for 2m 10s", or "After a background task · 46s" when a command or helper
  finishing started the turn, since nobody wrote just then. Opened, the steps are in groups by kind
  ("Ran 6 commands", with how many failed), and each group opens onto its steps: a long turn's list
  of them was too long to read. Thinking isn't a step. A step under 1 s shows no time.
- **It goes under the turn's last reply, as its own folded row.** A turn that ended with no reply (stopped
  before saying anything, failed) has nothing to put it under, and the failure card says enough.
- **Cached, and carried over a reload by the reply's words and time**, as the Stopped line is. A
  running turn's clock isn't cached: a relaunch can't follow it.
- **A running reply's time is whole minutes** ("Working · 1m" … "59m", "1h", "1h 5m"), and nothing
  for its first minute (the owner's call, December 2026): one redraw a minute.
- **Rooms count each member's running turn from `member_activity.started_at`,** Unix seconds, read
  with the status. A finished room reply gets no line: a room's transcript holds members' replies,
  not their steps, and nothing pairs a reply with its start. A `started_at` more than a minute ahead
  or a day back is ignored.
- **⌥Space, notifications and the menu bar don't show times:** the panel shows the answer, and its
  time is the chat's detail. Helpers' own times are the helpers view's, not this line's.

## Working

- **A Bot works for as long as anything of its runs, not only a reply.** Its chat counts a goal
  between replies, `/bg` tasks, waiting `/btw` questions, a compress, helpers that outlive their
  turn, and background processes the agent started (a command watching a pull request). A routine
  counts too, for the Bot it belongs to. The ⌥Space panel still waits only on the reply.
- **Processes come from `process.list`,** which Hermes answers for a live session's own
  (`backgroundProcess.ts`). Nothing announces a process starting or ending, so the chat reads the list
  when it attaches, after each reply, and every 20 s while one runs. A process ending makes Hermes
  start a turn, which reads it again.
- **A running process shows, and only a failure nobody answered shows in the chat.** With only the
  sidebar's dot, a watcher that ran for hours came and went unseen; where it shows is under Scope.
  Each has its own Stop (`process.kill`, which accepts `profile` like `process.list`).
  - The chat hides a process's notices, whatever the outcome, as it does helpers finishing: the line
    holds the command and raw output. That includes a heartbeat and the watch notices, which the
    Webapp stores as `internal_notification` with their brackets on. Hermes starts a turn with a
    notice, and the Bot's reply usually says what happened. It can end that turn with no reply, or a
    `[SILENT]` one the app drops: then a failed command's notice stays as "A background task
    failed" (`unansweredFailures`). Another Bot's lost or failed answer is also a process notice, but
    it reads as that Bot's answer and stays. The lines Stop writes itself name no command or goal.
  - If the chat list's preview is that notice, the list shows the chat's newest message instead, or,
    before the chat has been opened or cached on this device, the Bot's description or nothing.
    Between replies it says "Running in background", but not over a reply you haven't read.
  - Not run against a real gateway: Stop, and the Webapp's `started_epoch` and `output_tail` fields
    (read from its source).
- **Routines come from `live_execution` in `/api/cron/jobs?profile=all`,** one call for every Bot,
  filled while a run holds its claim (Hermes 0.23.0 on). A run's session has no live owner, so no
  event reaches the app. `cron.changed` only follows the launch profile's `jobs.json`
  (`tui_gateway/change_watcher.py`), so the list is also read with the roster: every 60 s, and every
  15 s while a run is live, to see it end.
- **One dot on the Bot's picture:** green working, with a ring going out from it, amber needing you. A
  Bot is only ever one of the two.

## Notifications

What each app does with its own system's notifications is in [mac.md](mac.md) and
[iphone.md](iphone.md). When something is worth an alert is `Web/src/model/notifications`.

### Push (iPhone)

- **Push goes through Usual's own relay, sealed for each device.** ntfy and Pushover arrived late or
  under another app's icon, so the developer chose Apple's push under Usual Bot's own name. Apple's
  key belongs to the app's signer, so a relay we run (`Services/push-relay`, a Cloudflare Worker and
  D1 at `push.usual.dev`) holds it. The gateway plugin (`Integrations/usual-bot`) seals each
  notification with a key that only that device and its gateway have, and the app's notification
  extension opens it. The relay and Apple see a generic "New message" and which device it's for,
  never the text, the Bot or the gateway.
- **The Mac has no push** (Electron has no push service): it says its alerts itself while it runs, and
  nothing once quit.
- **The gateway keeps the choices; the relay keeps only addresses.** Each device's choices, muted
  chats and keys live in `~/.hermes/usual-push/settings.json` (named for the plugin push came from),
  shared by all profiles. The relay's D1 holds the APNs token, its environment and hashes of two
  secrets: the device's own, to update or remove its row, and the send key that lets its gateway push
  to it. There are no accounts. A gateway can push only to devices that handed it a send key.
- **No Firebase.** Its messaging is free, but it adds Google's SDK to the app and Google as another
  party that sees every push. A deployed Worker reaches APNs over HTTP/2 itself. Local `wrangler dev`
  can't, so test on a deployed Worker.
- **Only a build signed for push has it.** It needs a paid team with Push Notifications on for the
  bundle ID, so unsigned and forked builds go without, and say so in Settings. Our key reaches only
  `labs.usual.UsualBot`; a fork runs its own relay. The app reads which of Apple's services it's on
  from its own profile, instead of a build setting that could disagree.
- **Once the gateway pushes to a phone, its own alerts cover only background tasks, goals and
  routines,** or each message would arrive twice. Without push it alerts for everything while it runs.
- **The relay's rate limits are a ceiling, not a guard.** Cloudflare's rate-limit binding counts per
  location and per instance, so bursts get through: on 2026-11-05, 40 sign-ups in a row from one
  address all passed, and 4 of 80 sent at once were turned away. They stop a sustained flood of
  sign-ups (by address, IPv6 by /64) or of pushes to one device. A strict limit would need a
  Durable Object or a Cloudflare WAF rule on the zone.
- **Signing out takes the device off the gateway** before the sign-in is revoked, or it would keep
  showing a gateway's messages after leaving it. A device whose relay address changed sends it
  again on the next refresh.

### What notifies

- **`post_llm_call` is the reply signal.** `platform` tells a person's chat (`tui`) from helpers
  (`subagent`) and rooms (`bot_room`). It doesn't name the room, and the member session's title
  doesn't either: Hermes retitles it after the first message. So the plugin takes the room from that
  member's `on_room_member_activity`, which can land just after the reply, hence a short wait.
- **A Bot's reply to another Bot's message doesn't notify.** It goes back to that Bot, whose own
  report to you does. The plugin skips `post_llm_call` when the turn's newest user row is an
  `internal_notification` starting `Message from 🤖`; approvals and questions in that turn come
  through `on_human_input_request` and still notify.
- **What a Bot says before its reply notifies too, on the first device only.** The developer chose
  this over a setting (November 2026): a Bot's "On it, looking now" is a message you'd want where
  you're working. Your other devices hear only the reply, so a long turn doesn't buzz a phone in your
  pocket for every step. Hermes hands it to `on_interim_message` without the turn's history, so the
  plugin notes at `pre_llm_call` which turn IDs may notify (the same rules as the reply) and stays
  quiet for any other, such as a side question's fork. It goes as `message` with `interim` sealed in,
  which doesn't add to the badge: the app counts each turn once. The app's own alerts come once per
  turn.
- **A hidden Bot is quiet on every device, except in rooms.** Hiding is the official app's
  `ui_meta['hermes-bots'].hidden`, which Hermes keeps in the profile's `profile.yaml`; the plugin
  reads it there before each push from that Bot's own chat, rather than each app muting it, so a Bot
  hidden in the official app is quiet too and showing it again doesn't undo a mute you chose. Rooms
  aren't hidden, so a hidden member's room replies still notify. The official app shows a Bot again
  by writing `hidden: false`, and so does this one.
- **"Needs you" for an iPhone-only user may be short-lived.** With no client attached the gateway
  doesn't wait on a prompt, so answering often means having the app, on any device, connected.
- A catch-up alert is the rise in the unread count on attach, so no new state is cached. A running turn
  waits for `message.complete`.

### Which device hears

- **Nothing notifies for a chat that's open on any device.** An open chat means a window in front
  with that chat selected, or the quick panel. It quiets every device, so reading on the Mac keeps
  the iPhone still. Another chat's message still notifies, even inside the app.
- **The device you're using hears first; the others 20 s later, unless you've read it by then.**
  Every device hearing every message at once was too much, so the developer chose Telegram's way
  (November 2026). With none in use, the one in use last goes first. "Read" is that chat open on any
  device since the message (`seen.json`); reading another chat doesn't stop the rest. The wait is a
  sleeping thread in the gateway, so restarting the gateway loses the late pushes. A device muting the
  chat isn't first even in use. With no device ever in use, all hear at once.
- **The Mac app counts too, though the plugin can't push to it.** It says each thing itself, so who hears first
  is settled from its side. While you're at the Mac, in any app, it reports itself in use (`atMac.ts`): every
  iPhone waits the 20 s and hears no interim messages. Counting only Usual Bot's own window, as the first Electron
  build did, rang both at once whenever another app was in front. Once the Mac is locked, asleep or ten minutes
  without input, it's the other way round: the iPhone hears at once, and the Mac says it 20 s later unless it was
  read or answered by then (`later.ts`). With its notifications off for that gateway, the Mac makes nobody wait.
  Using the iPhone within ten minutes of the Mac still rings both: only the plugin knows, and it can't tell the Mac.
- **The app reports what you're reading every few seconds while a chat is open or you're using it,
  and leaving once** (`presence.ts`). On the Mac, a window left in front isn't in use after a minute
  with no input (two with a chat open, which you may be reading), or it would hold the phone back for
  good. The plugin forgets an entry after 15 s, so a crash can't silence pushes or keep a device first.
- **Reading a chat takes its notifications down on your other devices.** The app can't clear what it
  doesn't hear about while iOS has it suspended, and Hermes's read time covers only Bot Chats, so the
  plugin does it: it remembers which chats each device was notified about (`told.json`), and when
  another device reports that chat open it sends each of those devices one silent push through the
  relay's `/v1/clear`. Presence, not Hermes's read time, is the trigger, so rooms clear too, and only
  the first report after a notification sends anything.
  - iOS rations silent pushes and drops them for an app swiped away in the app switcher, so the plugin
    also remembers each clear it sent (`cleared.json`) and seals the chats into that device's next
    notification (`read`), whose extension removes theirs before showing it. So a missed clear lasts
    at most until the next notification, or until the app next runs there. A clear isn't owed for a
    chat once the device is notified about it again, or the new notification would go too.
  - Apple has no reliable way to remove a delivered notification from the server; a push the extension
    hides would need Apple's filtering entitlement. Unverified: Apple doesn't document
    `removeDeliveredNotifications` from a notification service extension.

### Levels and mutes

- **Turning a Bot off on one device is per device; a chat's level and mute are the same on every
  device, and everything starts on.** Settings › Notifications lists Bots; the plugin skips a device
  whose `muted` holds the chat. Messages, "needs you", previews and sound are per device too. Each Bot
  Chat and room also has a level (All, Only When It Needs Me, Nothing) and a mute (an hour, until 8:00
  the next morning, or until turned off), kept in `settings.json` under `alerts` by plugin 0.17.0 and
  skipped in `deliver` for every device, checked again before the late devices hear.
- "Only When It Needs Me" lets through `needs_you`, and a `failed` kind the plugin doesn't send yet; a
  run that failed counts as needing you in the app's own alerts. A mute silences "needs you" too: the
  chat still shows what waits. The device works out when a mute ends and sends the time, so the
  gateway's time zone doesn't matter. Levels can't change until the gateway has answered in this
  session, so a change made offline isn't lost when the gateway's copy arrives.
- **Mute is not snooze:** snooze (sidebar) hides a chat for a while, mute silences its notifications;
  the wording keeps them apart.
- **With an older plugin, or none, the level and mute are this device's own, and the app says so**
  (`alertRules.ts`). The app's own alerts follow them. A phone with such a plugin hands it the silenced
  chats as `muted`, so a mute and Nothing hold for pushes too, but Only When It Needs Me still pushes
  messages. Rules kept on one device aren't moved to the gateway when the plugin is updated. The app
  also caches the gateway's rules, so a device offline still shows the muted marks.

### On the phone

- **The icon's badge is unread replies plus what waits on you,** in the chats and rooms of the gateway
  in use, less those that don't notify. While the app is closed the extension adds one for each pushed
  message, less interim ones, since the relay can't count what it can't read. The app puts its own
  number back when it's in front, so a push for a reply it already counted, a chat read elsewhere, or
  the other gateway's message is corrected only then.
- **A notification wakes the app to load its chat before you tap** (`Mobile/src/outside/background.ts`).
  The app asks the relay for `wake` when it registers, and the relay then adds `content-available` to
  its message and "needs you" pushes. The app connects, opens that chat ahead of the others and saves
  its copy. Only the gateway in use warms up. It's opt-in per device because iOS wakes an app less often
  when it does nothing with its wakes, and less often the longer each wake runs. iOS never wakes an app
  swiped away in the app switcher, and rations wakes in Low Power Mode, so this is best effort. A reply
  loaded for a wake isn't marked read. Unverified on a device: how often iOS grants these wakes.
- **A message notification shows the Bot's own picture, drawn on the device.** The push stays
  sealed: no image, URL or new readable field goes to the relay or Apple. A push reads the picture the
  app saved for its widgets, and only when the gateway noted beside it is the one that sent it; light
  or dark follows the app. Messages only: "needs you", tasks, goals and routines have none. A room's
  title is the speaking Bot and the subtitle the room, once plugin 0.23.0 and later seals `speaker`.
  These notifications break through the scheduled summary and Focus by default.

### Answering

- **Notifications can be answered without opening the app,** on both apps (`answers.ts`). Allow Once and
  Don't Allow on an approval, a question's choices (four at most, one question, not multi-select) and a
  typed answer, and Reply on a message, in chats and rooms.
  - The plugin (0.18.0) seals `ask` beside the prompt ID: `approval` with `allows_once`, or `question`
    with its choices, left out with previews off, since the buttons would say what was asked. A push
    without `ask` offers no answers; Reply needs only the chat.
  - The app connects, waits for the chat to load, and answers as if in the chat, so the chat shows it
    as if given there. It answers only a request the chat shows, after a 2 s grace for one still
    arriving; anything else is "already answered", which Hermes's `already_resolved` and
    `stale_generation` also mean (see [canonical-protocol.md](canonical-protocol.md)). A command typed as
    a reply goes to the chat's message box instead.
  - On iPhone every action needs the phone unlocked: an answer is something the Bot acts on.
  - A notification from the gateway that isn't open isn't answered, as that would switch the app; it
    says to open it. Room approvals aren't answerable: the plugin's room push carries no request.
  - Approvals are time-sensitive.

### Releases and updates

- **The iPhone app ships through TestFlight, and its new screens also through our own Worker; the Mac app
  is a signed download from GitHub that updates itself.** How is in [mac.md](mac.md) (Updates),
  [iphone.md](iphone.md) (Updates) and [Releasing](../guides/releasing.md). The Mac app's updates come
  from `bot.usual.dev/mac`.
- **The iPhone says when a newer TestFlight build is out, and opens TestFlight** (decided 2027-01-01), as only TestFlight
  installs one and an iPhone without it gets no more screens in silence. Not Now lasts a week for a build, not until the
  next start as for new screens: iOS starts the app again many times a day.
- **An iPhone release is a quick update whenever nothing native changed,** new features too: the maintainer wants
  TestFlight only when it's needed (decided 2026-12-29), and knows Apple asks for significant changes to a beta to go through its
  review. A build stops opening after 90 days, so a release after 60 makes a new one.
- **Every release has its own SemVer version, worked out from the merged pull requests; build numbers are
  the upload time.** The developer wanted the version to move and mean something, not one number for
  weeks (decided 2026-12-17). `scripts/version.sh`: an `### Added` entry since the last release makes
  the next minor, anything else the next patch, a major or a forced minor only through `VERSION_BUMP`.
  How the apps and the plugin share it is under "One number for every app and the plugin".
  - The last version is the newest `vX.Y.Z` tag the commit reaches, not a file on `main`, so nothing
    commits or pushes to `main` per release, and the code says `0.0.0`. One annotated tag per release
    carries the build in its message. `v*` tags sit under the "Release tags" ruleset, so each push needs
    a maintainer's bypass.
  - Apple beta-reviews the first build of each version, so external testers may wait on every release
    (accepted). Apple wants builds to rise on every upload, and the UTC time does.
  - No patch releases off a branch: a later build of an older line would be offered as an update and
    take features away.
  - The notes are the pull requests' changelog entries, not someone's summary, so they're the same
    whoever releases. GitHub's releases are the only changelog. A version sent only to the iPhone has
    none, nor do most before 0.24.0: `scripts/changelog.sh --since <the tag before> --until <its tag>`
    prints what's in one, and `git show v0.24.2:CHANGELOG.md` has those up to 0.7.0.
- **`/v1/latest` says which TestFlight build is the newest**, to the iPhone app and to older builds. It asks App Store Connect with an API key
  held as Worker secrets (a team key with `ASC_ISSUER_ID`, or an individual key without it) and caches
  the answer for an hour. With `BETA_GROUP` naming the external group, it reports the newest build in
  that group whose external state is approved: group membership alone isn't enough, because a build
  joins the group when it's submitted, before review. Unverified: that `filter[betaGroups]` narrows
  `/v1/builds` as expected.
- **One Worker for everything about newer versions** (`Services/updates`): the maintainer didn't want two
  services to look after. The price: publishing one part deploys the others too. Any developer's Mac can,
  because it first gets what's live from the service itself. The push relay stays apart: it holds other
  people's push tokens, and nothing here needs them.

## Read state

- **A Bot Chat's read time is Hermes's `sessions.last_read_at`,** the official app's Mark as Read, so
  reading on one device clears the count on the others (`readSync.ts`). The count stays the app's own:
  replies after the later of this device's last look and that time. Hermes's own `unread` is a
  yes/no that your messages set too, as does `last_activity_at` moving mid-turn. The official app
  never reads it for Bots (a Bot Chat is hidden, so its dot is per window), so the two apps don't
  agree there.
- **Mark as Unread is the same field set to 0** (`PATCH … unread: true`); Hermes can't take a time
  or a message. A 0 from anywhere marks the chat here: a dot without a number (Hermes gives no
  count), next to any count this device already had. Opening the chat clears it and writes
  `unread: false`, even with no new reply. The mark holds while the chat stays on screen, also as the
  app loses and regains focus: otherwise marking on iPhone and locking it would read the chat on
  unlock. A newer read time from elsewhere clears a mark made before it; an older one means this
  device's write didn't land, so it's sent again.
- **The message it was marked from is per device,** found again by text and time, as a reload renumbers
  items and re-dates live ones, and kept in the offline copy with the mark.
- **Rooms don't offer it:** `hosted_rooms` has no read position and no field to keep one in, and a
  mark only this device sees misses the point (read on the phone, come back on the Mac).
- **A write needs a `request_id` and the chat's `expected_revision`** (`GET …/mutation-snapshot`)
  and moves that revision, which the chat's other edits share. A write that lost a race (409
  `revision_conflict`) is tried once more. A write after another finishes is how a mark or an
  open made meanwhile reaches the gateway.
- **Reading it back costs the whole record.** `GET /api/sessions/{id}` sends the system prompt too
  (about 90 KB on the developer's gateway), and lists leave hidden chats out. `sessions.changed`
  comes at most every 2 s, on any session change, and names which only from Hermes 1.0, so the app
  reads the snapshot first and the record only when the revision moved. Chats unread or marked here
  are looked at on every change; the rest only every 30 s, as only a Mark as Unread elsewhere changes
  them. Revisions are kept across reconnects, so a reconnect costs snapshots, not records; a launch
  reads each Bot Chat's record once.
- **Only while you're looking.** The chat has to be on screen, and on the Mac there has to have been
  input within 2 minutes with the app unlocked, so a Mac left on a chat doesn't mark replies read
  (`Web/src/model/gateway/away.ts`). An iPhone locks itself, so it needs no such rule: a reply that
  ends while it's locked is saved unread.
- A gateway answering 400, 404, 405 or 422, or a record without `last_read_at`, turns sharing off
  until the next connection. Marks then stay on this device.
- **The NEW line marks what was new when you arrived** (`readState.ts`). It stays while you're in the
  chat or room. Leaving (another chat or room taking this one's place, or this window closing) clears
  it while the chat is hidden; coming back shows a line only if replies arrived meanwhile, above the
  first of those. The Mac window going to the back and coming to the front, the app hiding, the screen
  locking, and a sheet or panel over the chat are not leaving. Mark as Unread's line stays until the
  chat is opened again.
- **A chat or room with new messages opens at the first one**, from the list or a notification, with
  the NEW line in the middle of the screen: what came before it shows what it answers (the owner,
  30 December 2026; it was near the top before). When the end comes first, it opens at the end, with
  the line lower. Never blank space under the last message to center it. After each moment it rests at the line or at the end, never in
  between and never one then the other: as it opens, and again when the load it opened with lands.
  Anything you do before that load (a scroll, a send, Jump to latest) ends the opening.
- **A line can also come from the read time, as in Telegram and Matrix** (`placeLineAfterLoad`,
  `placeLineAfterSync` for rooms). It's for a chat opened before its new messages are here (a
  notification tapped before the app woke, a stale copy): the read time from before the load says
  what's new in it. `lineLoads` then has the list open again at the line, on the iPhone as a new list
  (`Frame.tsx`), as a scroll would race the list's own hold on the end. Not when you've gone up,
  unless you opened the chat again, as its notification does on iPhone.
  - An iPhone app wakes from a freeze with its chats still looking attached. Replies from meanwhile
    are told only then, or come with the next link if the socket had died, so until the gateway
    answers a ping none counts as watched (`comeBack.ts`).
  - A catch-up that leaves the turn running though the gateway says it ended is undone and loaded in
    full, without spending the read time (the owner's iPhone, 25 December 2026: left mid-reply, tapped
    the notification, opened at the end). Nor does a load that fails.
  - Replayed rows carry no time and are dated as they arrive, so they're always newer than a read time
    from before the drop: right, as they came after it. A read time from after the drop (another
    device's) can't be compared with them, so that catch-up loads in full and decides on the gateway's
    own row times.

## Bot pictures

- `has_avatar` is true for nearly every Bot, because Hermes's desktop app stores a 160 × 160 PNG of its
  drawn face. That size counts as a picture only when `imageKind` is `photo`. Uploads are 256 px.
- The roster is read often, so a picture is read again only when its revision changes, and once per
  connection (`Web/src/model/roster/botPictures.ts`). `profiles.set_asset` alone doesn't bump the revision,
  so a picture change also writes `imageKind` (`photo`, or `shape` when removed) through
  `profiles.configure`, as Hermes's desktop app does. That write is what makes other clients read the new
  picture.

## Managing Bots

- **Create asks only for a name, a picture and what it's for,** like Grok's Create New Bot. It sends what
  Hermes's desktop app sends: `profiles.create` with the slugged name as the profile ID, `share_auth:
  true`, a composed `SOUL.md` and the description, then the title in `ui_meta['hermes-bots']`. No
  `clone_from`, so the Bot gets Hermes's bundled skills and the launch profile's provider keys and model
  (`mirror_credentials`). `setup.runtime_check` on the new profile says whether it can reply; if not, the
  app says so instead of opening a chat that fails. No introduction turn: it would spend a model call.
- **Quick starts fill in Create, they don't replace it** (`Web/src/model/bots/botStarters.ts`). One gives a
  name from the drawn characters (the next one, then "Pip 2", when a Bot has the name as an ID or a title),
  that character as an uploaded picture, so it shows in every app, and a role that is sent as the
  description. "What should it help with?" is the same thing as one screen for "I'm new", shown after
  sign-in with Not Now.
- **An empty chat's things to try are fixed text,** three per role: a welcome from the model would spend a
  call. The role is found by matching the Bot's description to a starter's, so a Bot whose role was
  edited, or one made elsewhere, gets "Just chat"'s three. Rooms keep their "Say hello" line: their Bots
  have different roles.
- **Names follow Hermes's `slugifyProfileName`** (`botSlug`), so a Bot made here gets the same ID it would
  there. Validation checks the ID against Hermes's rule, its reserved names and the roster.
- **Rename changes the title, never the profile ID,** as Hermes's Edit Bot does. Changing the ID
  (`PATCH /api/profiles/{name}`) stops the Bot's gateway and moves its folder, and everything an app keeps
  is under the ID. An ID renamed elsewhere shows up in the roster's `previous_names`, and
  `followProfileChanges` (`Web/src/model/gateway/roster.ts`) moves the chat, cache, picture, section, lists
  and open selection to the new one. Hermes never forgets an old ID and lets a new profile take one, so
  several rows can list the same old ID: the chat goes to the row holding its Bot Chat, else the one with
  its name, else nowhere.
- **Delete is REST only** (`DELETE /api/profiles/{name}`; no socket method). It takes the whole profile
  folder, so the app lists what goes and asks for the name typed, as `hermes profile delete` does. The
  default profile can't be deleted. Rooms keep a deleted member: Hermes freezes a room's roster, so the
  app says the Bot stays listed but can't answer, and leaves the room alone.
- **A change is held over the next three roster reads** (`Web/src/model/roster/rosterHolds.ts`), or a read
  from before it would undo it on screen. A Bot that leaves the roster without a hold is forgotten here:
  chat, cache entry, picture and section.
- **Back Up and Restore are Hermes's profile export and import** (`Web/src/model/bots/botBackups.ts`). Back
  Up is `POST /api/profiles/{name}/export/download` (1.0 only). Import takes a path on the gateway's disk,
  so Restore first writes the file into the Files page's own folder with `/api/files/upload-stream`
  (`overwrite: false`, 100 MB cap), imports it, then deletes it either way. `/api/chat/file-upload` would
  pick the path itself, but it caps at 16 MB. Each action shows only after its route answers a probe Hermes
  refuses with a 400 before doing anything (the reserved name `sudo`, an empty archive path); 404 or 405
  hides it. Asked again after ten minutes.
- **Restore always names the new Bot,** from the file name ("Scout backup …" → Scout, then "Scout 2" when
  taken), so it never lands on an existing Bot: the app refuses a taken name, and Hermes's import refuses
  one too. No separate confirmation: the page's one line says a new Bot is made and nothing that's there
  changes.
- **The backup line says what Hermes leaves out,** keys and sign-ins (`.env`, `auth.json`, credential
  folders) with secrets in text files scrubbed; the main Bot's export is an allow-list without `state.db`,
  so its chats aren't in it. Read in 1.0 source only, not checked on a file.

## Bringing Bots over

- **Imports run through the main Bot.** Hermes's importer (`hermes migrate <agent>`, from the
  `agent-importers` plugin) has no Webapp route and no preview a program can read: `--dry-run` prints text
  and `--yes` applies. So the app sends the `default` profile a prepared message naming the commands, and
  the Bot runs them in its chat, where each asks for approval as usual (`Web/src/model/bringOver/`).
- **Grok Bot's preview is read on the device.** `grokBotExport.ts` follows the importer's `parse_export`
  (fenced blocks, curly quotes, trailing commas, a split export merged per Bot) and refuses what it refuses
  (`_secret_keys`), so the preview can say so before anything is sent. It only counts: the importer does
  the import. The Copy text (`grokBotExportMessage`) is the importer's `EXPORT_PROMPT`, word for word; if
  Hermes changes it, change ours.
- **One Bot per exported Bot, made by the main Bot** with `hermes profile create <slug> --clone --no-alias`,
  then `hermes -p <slug> migrate grok-bot --source <file> --bot "<name>" --yes`, never
  `--activate-routines`. The slug is the importer's (`importedProfile`), and the arrival screen finds the
  Bots by it or by name. A profile made just now loses the SOUL.md the clone copied, as the importer's own
  `_create_bot_profile` does: a Bot's role only replaces Hermes's default SOUL.md, and otherwise becomes a
  memory (Hermes issue #265).
- **Imported Bots get the plugin when they arrive,** as a Bot made in the app does.
- **"<Names> are here" waits for the roster and the main Bot.** The pending import is kept on the device
  until every exported name is in the roster and the main Bot's reply has ended, then shown once. Turn On
  resumes the routines that are off through the routines API. Ask Hermes opens with what couldn't come over
  as its request.
- **Not here:** the ⌥Space panel, the menu bar item, notifications and rooms: an import is about Bots, and
  the main Bot's chat is where it runs. The Mac doesn't look for OpenClaw and the others on disk either:
  Hermes's own preview says what it finds.

## Sidebar sections

- **Hermes's own model, so both clients see the same groups.** A Bot's section is `sectionId` and
  `sectionName` in `ui_meta['hermes-bots']`, and the name rides along so a client that never saw the
  section can rebuild it. The list of sections, their order, empty sections and folding stay on each
  device, and so does a room's section, which Hermes doesn't sync either.
- **A write replaces all of `hermes-bots`,** so `Web/src/model/roster/botMetaWrite.ts` reads it raw, changes
  its fields and sends it back with its revision. The parsed roster row drops fields it doesn't know, so it
  can't be the source of a write.
- **The gateway's word settles everything.** A move holds until the roster shows it, or for two reads after
  the write. A write that fails drops the move, and the next read puts the Bot, and if need be its
  section, back where the gateway says.
- **A rename of a section with Bots in it is several writes.** While the Bots disagree, the local name
  stays, as in Hermes's app.
- **Sections come from a chat's menu, not from New Room's `+`:** a section starts with something in it.
- **Reordering is a drag of the heading on the Mac, and Move Up and Move Down in its menu everywhere.** The
  iPhone has no drag: touch and hold opens the menu there. A line shows where the section would go rather
  than the list opening up, so nothing under the pointer moves. Other isn't a section and stays last.
- **Search and the ⌥Space panel stay flat,** and the Mac's narrow rail shows lines instead of headings and
  folds nothing, because it has no heading to unfold with.

## Pinned chats

- **A Bot's pin is Hermes's own `pinned` in `ui_meta['hermes-bots']`,** so a Bot pinned in either app is
  pinned in both. A room's pin stays on the device, as in Hermes's app, which keeps it with its own list of
  rooms. A pin is saved through the same queue and holds as a section move
  (`Web/src/model/sidebar/SidebarSections.ts`), so the two can't overwrite each other's write.
- **Pinned chats are tiles above the sections, as in Grok,** not rows with a pin as in Hermes's app. A tile
  has no preview, so its badge carries what's waiting, and its name is bold while it has anything unread,
  but only when the whole name fits in bold: a message arriving must never cost a name letters.
- **On iPhone the count sits beside the name and the picture's rim keeps only the status** (needs you,
  working): on an 88 pt picture a count read as part of the line art, and needs you hid it. The Mac's 56 pt
  tile does the same when the whole name and the count fit on its line; a longer name stays whole and the
  count stays on the rim. The rail always puts one badge on the rim.
- **A pinned chat keeps its section but isn't listed in it,** so folding a section can't hide a chat you
  pinned, and unpinning puts it back. Its menu leaves out the section items. On the Mac, dragging it to a
  section unpins it and files it there, and dragging a chat onto the pinned chats pins it, in the place of
  the one it's dropped on. Deleting a section still asks when only pinned chats are filed under it.
- **Search and the rail have no tiles.** They list pinned chats first as rows; a search marks them with a
  pin, and the rail draws a line under them.
- **Pinned chats stay where you put them; everything else follows its newest message.** The order is kept
  on the device like the order of sections: Hermes's app saves none, and writing one to each Bot would mean
  a write per Bot for every move. A new pin goes last, and a Bot first seen pinned joins the end by
  recency. Every list that puts pinned chats first (⌘1 to ⌘9, Quick Message, search) reads the same order.
  Reordering is a drag on the Mac, in the rail too, and Move Left and Move Right in the tile's menu
  everywhere; search doesn't take drags.

## Roles, unread and snooze in the sidebar

- **A role is read from the description, not stored.** Hermes has no short role field (checked in `main`
  five days past 0.23.6: profiles carry only `description`), so `Web/src/model/sidebar/botRole.ts` uses the
  description when it's 32 characters or less, else its first phrase when that's 24 or less, else nothing.
  Cutting a sentence mid-way read worse than no chip. Rooms get none: the roster has no purpose for them.
  The chip goes before the name is shortened.
- **No role while the preview is the description**, as for a Bot with no chat yet, so it isn't shown and
  spoken twice.
- **Snoozes stay on the device,** per gateway (`Web/src/model/sidebar/snoozes.ts`). Hermes has nowhere to
  keep one and its app wouldn't read it. They hide nothing but the row: notifications still come, and
  search and Quick Message still list the chat.
- **Coming back puts the chat at the top** by a `returnedAt` of its own that the order sorts by, rather than
  by moving `lastActive`, so the time shown stays true. It lasts until something newer comes, or a week.
  Any turn to needs-you wakes the chat, not only an alert: none comes for a chat on screen or a computer
  ask.
- **Pinned chats can't be snoozed**: a pin says keep it in view. A snoozed chat's menu offers only Bring
  Back (and read state, and the Bot's items), not Pin or sections, and it can't be dragged.
- **The Unread filter keeps the open chat**, so reading it doesn't pull it from under you, and chats that
  need you. It's per device, and ⌘1 to ⌘9 count only what it shows.
- **Mark All as Read includes rooms and snoozed chats.** A room's Mark as Read is this device's count only,
  as rooms' counts already are; it's offered on a room's row only while it has unread.
- **The unread pill counts chats, not messages,** in rows only: tiles are always in sight, and a folded
  section shows its own count.

## Search

- **The device first, the gateway for chats it doesn't hold whole.** What's loaded, each Bot Chat and each
  room's log, is searched at once. The gateway (`GET /api/sessions/search`, one call per profile, at most
  four at once, 350 ms after typing stops) is asked only for Bot Chats the device holds part of
  (`Web/src/model/search/MessageSearcher.ts`). It returns one hit per conversation, so it adds at most one
  "Earlier" result per Bot, after the device's dated ones. Hits from other sessions (Telegram, CLI, cron,
  room plumbing) are dropped: the app can't show those chats. Hermes gives a snippet and no message ID, so
  opening one attaches the chat and finds the message by the snippet's words, loading older pages with
  `session.transcript` until it's there. Offline, only what the device holds is searched, and search says so.
- **Only your and the Bots' text,** not tool steps, command output, background results or the turns Hermes
  starts itself, and a reply's quote is left out because the quoted message has its own hit.
- **Newest first across every chat, up to 50.** Messages carry the gateway's time (or when they arrived).
  Those without one come last, chats in order of last activity.

## Library and export

- **The Library is the Mac's** (Window › Library, ⇧⌘L, and the sidebar footer's menu); the maintainer took
  it off the iPhone. It isn't in the ⌥Space panel, which is for a quick message.
- **It's built on the device, from what it holds** (`Web/src/model/library/library.ts`): each Bot Chat's
  loaded messages and each room's log; nothing is fetched for it. A chat's Space in the side pane is the same
  list for one chat, each file and link once (`spaceContents`). Chats not held whole are named, and
  offline it says only this device's copy is shown. A chat is read again only from where it grew.
- **What counts:** your `@image:`/`@file:` lines, a reply's `MEDIA:` lines and the non-page files a
  `::preview` names, Markdown images, `http(s)` links outside code, and files sent in a room. A line that is
  only a bare path (which the chat draws as a file) isn't picked up. One item per address per message.
- **Show in Chat is search's jump:** the item's message is always loaded, so there's no "Earlier" case.
- **In the Library, a click chooses an item, a double click opens it** in its app, from a copy fetched first; the
  space bar is Quick Look. In a chat's Space a click opens the file as a tab. Links open in the browser.
- **Export is Hermes's `session.export`** (0.22.7 or later), in both apps: File › Export Chat (⇧⌘E), and
  the ⋯ of the iPhone's profile. It returns the rendered text and writes nothing on the gateway; `session.save`
  writes on the gateway host, and REST `/api/sessions/{id}/export` is JSON only with no `redact`, so neither
  is used. It needs the live session (`_live_ref`), so it's off offline, with the reason. A gateway that
  answers "method not found" is told to update.
- **Hide secrets is on for every export** (`redact: true`, Hermes's force redaction over the whole file);
  turning it off lasts for that export only. The file is named for the Bot and the day, not Hermes's
  `filename`.
- **Rooms get the Library but no Export.** A room is a hosted-room log, not a session, and Hermes has no
  export for one. Writing our own would be a second renderer to keep in step with Hermes's.

## Finding in a chat

- **Find in the open chat is the app's, over what's loaded,** newest first. Hermes's
  `/api/sessions/{id}/messages/around` and `/messages/{id}` could reach older messages, but the chat can't
  hold a page apart from the rest (`improvement-ideas.md`). So Find and the rail say when the chat
  isn't all loaded. A pin does load older messages to reach its own. Rooms read their whole log, so they
  never say it.
- **⌘F finds in the open chat or room;** ⌘K stays the search across chats, and ⌘F falls back to it when no
  chat is open. ⌘G and ⇧⌘G go further back and forward, as Return and Shift-Return do in the bar.
- **Find matches the query as one phrase; ⌘K matches every word in any order.** Find is for "where did it
  say this", and readers expect Safari's Find: the characters as typed, ignoring case, accents and width,
  any white space for any white space, starting or ending inside a word. Every word anywhere marked a short
  word inside every longer one, and counted a message holding the words apart. Search across chats is for
  "which chat was that", where words in any order help. Two readers keep them apart
  (`Web/src/model/search/findPhrase.ts`, `messageSearch.ts`) over one folding.
- **Find counts in the text it marks.** `Web/src/model/search/drawnTexts.ts` gives the texts a message draws
  on their own: a paragraph, a list item, a table cell, a block of code, your words. Counting in search's
  plain text counted messages with nothing marked in them (backticks, a file line between two lines) and
  missed phrases on screen (`*italics*`, escapes). A phrase stays within one of those texts. The marks are
  made in two other places, `Web/src/features/thread/findMarks.ts` on the Mac and `Mobile/src/chat/found.tsx`
  on the iPhone, so a new kind of text Find marks needs adding to all three.
- **The count follows each keystroke; the chat moves to the newest match once typing pauses** (300 ms).
  Return straight after typing shows that one rather than going past it.
- **Matches are marked in the words and in the margin:** a bar beside the message shows which ones match
  while scrolling past. On iPhone a code block gets only the bar. The match Find shows isn't outlined as
  other jumps' messages are (`ChatFinder.outlines`): the outline ran into the bar and said the same twice.
- **No outline beside a chat.** The Mac's rail was tried in Labs and removed: in a long chat its marks run
  together into a dark smudge. The iPhone's Go To sheet and the narrow window's went too, as one row too many:
  Find reaches the same places.
- **⌥↑ and ⌥↓ step through your messages from the last place a jump went,** or from the end. With a draft
  in the message box they stay the box's keys.
- **A quote finds its original by its words:** the newest earlier message whose letters and digits hold the
  quote's, as a quote carries no message ID (`> Name: words`, cut at 200 characters).
- **Pins stay on the device, with the drafts,** since Hermes has no message pins (its pins are sessions). A
  pin is found again by the gateway's row, or by its words and a time within five minutes: item IDs restart
  with each load, and a message that arrived live has no row until a reload. They go with a Bot that's
  deleted or renamed as its draft does.

## Masked prompts

- **The app never declines a `secret`, `sudo` or `vault.*` request for you.** Any answer settles it for
  every app on the gateway ([canonical-protocol.md](canonical-protocol.md)). Rooms show no cards, so there
  such a request gets no answer at all.
- A typed value lives only in the card's state and leaves it on send, skip or when the card goes. It isn't
  cached, and notices name what was asked for. JavaScript strings can't be wiped, so the characters stay in
  memory until they're overwritten.
- **Unencrypted means plain http off this device and outside Tailscale** (`isUnencrypted` in
  `Web/src/model/gateway/unencrypted.ts`). A `100.64.0.0/10` address doesn't prove Tailscale, but a warning on
  every send to a normal tailnet gateway teaches people to click through it. Secrets warn and the button
  says Send Unencrypted; sending stays possible, as such a gateway already carries the sign-in and chats
  that way. Vault secrets need a tick for each send, and the model enforces that, not only the card. One rule for every
  place that takes a secret: the cards, a Computer you type in, the Vault and Apps pages, a setup code.

## Approvals

- **Allow once is the default, and looks it:** it's the filled button. Don't allow stays bordered beside it,
  and the wider allows apart (in a More menu that says what each covers). Don't allow says what
  happens in plainer words than Deny.
- **On the Mac, Return, 1 and 2 answer only while the message box is empty**
  (`Web/src/features/composer/approvalKeys.ts`), so text in the box is never taken for an allow. Only the
  safe answers have keys (Return and 1 once, 2 deny): a bare 4 for Always allow was one slip from widening
  what a Bot may do. The oldest card waiting takes them. The ⌥Space panel's cards take no keys, since its
  Return sends.
- **"Allowed in this chat" has no Turn off.** Hermes (`main` past 0.23.6) has no call that takes a session
  grant back. Grants live in the gateway's memory, keyed by the session key: a restart drops them, and so
  does compression, which moves the key to the continuation and carries only YOLO over
  (`tui_gateway/session_compression.py`). `approval.gate.clear_session` also drops them when Hermes ends a
  live session, perhaps when this app's connection to it closes (from source, not run). The app can't see
  any of these, and its texts name only the restart and compression. The list (the line in the chat, and
  What You've Allowed's In This Chat) is what you chose in this app run, not read from the gateway, and is
  emptied when the chat opens on another session. ✕ only hides the line. A `session.approvals` read and
  revoke in Hermes would allow both.
- **Always-allow rules are read and removed through `/api/config`,** the route Hermes's own app uses for its
  settings (`GET ?profile=…&include_defaults=false`, then `PUT` with `config: {command_allowlist}`). No
  advertised RPC exposes them: the canonical `config.get full` projects only `display`, `approvals` and a
  few other keys (`gateway/session_config.py::_client_config`), and no `config.set` key writes the list.
  They're per profile, so per Bot, with no gateway-wide list and no Settings entry. Hermes re-reads the file
  on every approval check (`_sync_permanent_from_disk`), so a removal holds at once.
  - A removal reads the list again and sends it back without the one rule
    (`Web/src/model/chat/alwaysAllowList.ts`); one already gone writes nothing. It isn't atomic: Hermes's
    `PUT` takes the whole list (`ConfigUpdate.unset` takes only `personalities` entries) and returns no
    revision or ETag, so a change made elsewhere in that one round trip is lost: a rule removed there comes
    back, which widens, and one saved there is dropped.
  - A list saved as one string by an older `config set` is still honoured by Hermes, which parses it as YAML
    (`_read_permanent_allowlist`). The app doesn't: it says the rules are in an older form, points to
    `config.yaml`, and never writes over it. The GET returns the whole config file; only
    `command_allowlist` is kept.
  - Only taking an allow away is here, by decision; adding rules stays out.
- **A notice is one short line; the rest is behind Show More** (`noticeWords.ts`). Hermes writes its notices
  for a terminal and sends only their text, so the ones people meet are told by their wording. When Hermes
  changes it, they fold whole as "Message from Hermes" until the app catches up: check the patterns
  against the files they name when you raise the Hermes version. Plugin updates in a row join into one line, and one Hermes means to leave
  (`kind: "ttl"`) goes once its time has passed with the chat on screen, as you could be away for all of it.
- **Answered approvals fold into one line per turn,** not a notice each: a new answer joins the approvals
  line since the turn began, even with steps between. A turn started on another device may have no item here
  that starts it yet, so while a reply runs only a line from this turn counts. Each answer keeps whether it
  was a command, folder or site; with any of the last two the line gives bare counts.
- **No Deny with a reason.** The contract documents `ApprovalResult.reason` for folder and site cards, but
  Hermes drops it: `on_result` (`tui_gateway/server.py`) and `approval.respond` (`methods_prompt.py`)
  resolve with the choice alone, the canonical `approval.respond` has no field for it, and `groups.approve`
  takes none. Offer it once Hermes passes it to the Bot.
- **Rooms stay once or deny:** the canonical `groups.approve` takes only those. So a room has nothing wider
  to list and no What You've Allowed; member Bots' Always-allow rules still apply there.

## Routines

- **Usual Bot creates and edits routines:** a routine is something you ask an agent for, so it belongs in the
  messenger. The name, prompt, schedule and delivery are editable, and three options: Stop after N runs
  (`repeat`), continuity (`self` in `context_from`) and the missed-run policy (`catch_up`). Scripts, skills,
  models, thinking and other fields stay in Hermes.
- **The options and Stop follow the gateway's Hermes version** (`Web/src/model/routines/features.ts`, from
  `/api/status`): Stop, `repeat` and `catch_up` from 0.22.6, continuity from 0.22.7. No route lists what the
  cron routes take, and an older gateway drops an unknown field on create or stores it on edit, so a choice
  it can't honour isn't shown. A gateway that names no version gets none. A Stop answered 405, or 404 for a
  routine the list still holds, turns Stop off for that list and says why; a 404 for one that's gone says it
  was deleted. A failed version read hides the options until a later refresh reads it.
- **Edits send only what changed.** `PUT /api/cron/jobs/{id}` re-parses any `schedule` it gets, which resets
  the next run, so an unchanged schedule isn't sent, and schedules are compared by meaning: Hermes stores
  "every 120m" where the form writes "every 2h". A `deliver` Usual Bot didn't set (Telegram, `origin`,
  several targets) is kept unless you pick another. `repeat` goes in its stored shape, `{"times",
  "completed"}` with the count so far, so a gateway that stores updates as they come keeps it readable.
  Continuity is sent as the whole `context_from` list, so other routines it reads from stay.
- **Where they are.** Each Bot's profile has its routines in both apps. The Mac also has one page for every
  Bot's (Go › Routines, ⇧⌘R, and the footer's menu) with List, Week and Inbox, in the chat's place rather
  than as a sidebar row, so the sidebar's roles stay chats only. The iPhone has no such page, no week and no
  Inbox, by the maintainer's decision. The week is a day-by-day list rather than a seven-column grid: it
  fits a narrow page and VoiceOver. Its times are worked out on the device
  (`Web/src/model/routines/week.ts`), as Hermes would from each schedule; a schedule it can't read shows
  only its next run.
- **Run Now doesn't hold the routine.** The trigger route answers when the run ends, but the list reads
  `live_execution` (every 5 s while a run goes, 30 s otherwise), so a run started by its schedule or another
  device shows as running and can be stopped like one started here.
- **Run Now on a paused routine turns it back on.** The trigger route passes `force`, which resumes the job
  as it claims the run. The detail says so before you press it.
- **"Post in this chat" is `bot-chat:<profile>`.** In `cron/scheduler_delivery.py` the output becomes an
  inbound turn in that profile's Bot Chat, the chat Usual Bot shows, so the agent replies to it and that
  costs a turn. If the profile's gateway isn't running, it's queued. Verified in the source only.
- **A posted result shows in full, as a message from the Bot under the routine's name,** with the first lines
  and Show All when it's long. It was a folded line like a background command's, and a user missed days of
  briefs behind it: for many Bots the routine's output is the main thing they send. It had a switch to fold
  them; the developer chose one way for everyone, so a result is now always a folded line that opens in full.
- **A result the Bot answered with silence counts as unread, with no alert.** Otherwise it arrives with no
  sign at all. A result the Bot did answer is news only through that reply, which notifies as any reply
  does; the plugin stays quiet for routines, so one run never notifies twice.
- **The Inbox** is Hermes 0.23.6's `deliver: inbox`, with `inbox.list` and `inbox.read` on the socket. It
  shows when any Bot's `inbox.list` answers; -32601 hides it and the editor's Inbox choice. Read state is
  Hermes's (the run session's unread watermark), so a result read in Hermes's app is read here. Opening a
  result reads its messages from `/api/sessions/{id}/messages` without attaching, and marks it read.
- **Reply carries the run on in its own session, as Hermes's Desktop does**
  (`Web/src/model/routines/inboxChat.ts`): the first reply attaches with `session.resume` and sends
  `prompt.submit` there, and Hermes turns the finished run into an ordinary chat. It shows with the result
  only; the Bot's one chat isn't touched. A result still running can't be replied to, as Hermes keeps it
  read-only.
- **A new Inbox result notifies from the app, while it's connected.** The plugin skips cron sessions, so
  nothing would say it otherwise. Only results that finish after the first read of the Inbox are news, so
  nothing replays on launch or reconnect. On the Mac the notification opens the Inbox, not the Bot's chat,
  which doesn't hold it. On iPhone, which has no Inbox, it opens that Bot's chat.
- **"Send results to" lists only what Hermes offers.** `/api/cron/delivery-targets` lists "local", each
  profile's Bot Chat and the connected messaging apps; the editor shows its own Inbox (where the Bot has
  one), This chat and Past runs only, then the apps with a home channel (`home_target_set`). A room isn't
  offered because the route doesn't list rooms, though cron takes `room:<id>@<profile>`; a routine already
  sending to one keeps it. A room has no Inbox of its own: its Bots' results show in the one Inbox.
- **Presets write cron expressions** ("0 9 * * 1-5"), and the list reads them back in plain words. Custom
  text goes to the gateway as typed, and its 400 message is shown as is: it lists the forms it accepts.
- **Templates create through `POST /api/cron/blueprints/instantiate`, not `/api/cron/jobs`.**
  `GET /api/cron/blueprints` sends each template's fields and schedule template but not its prompt or skills
  (`blueprint_catalog_entry` in `cron/blueprint_catalog.py`), so only Hermes can fill the prompt. The form
  asks the fields, shows the schedule they make (worked out as `_resolve_schedule` does) and the Results
  choice in place of the `deliver` field; the created routine then opens with Edit for everything else.
- **Skills a template can't load are named after it's created.** The job it returns lists them, and
  `/api/skills` says which are missing or off. Hermes skips a skill it can't load and runs anyway
  (`_load_cron_skill_parts`), so the routine stays, with a note saying how to fix it. Templates declare no
  tools or connected apps; their prompts tell the agent what to do without them.
- **A skill that's installed but not set up stops the run, and the app says so only after one.** Hermes's
  pre-run check (`_preflight_check_skills`) refuses a job whose skill `skill_view` calls `setup_needed`,
  stores `last_status: blocked_config` with the reason behind a `[blocked_config]` marker, and posts one
  notice. `/api/skills` has no readiness, so New Routine can't warn. The list and the detail read the job's
  status ("didn't run", the reason without its marker); past runs take it for the newest run, since run rows
  carry no outcome.
- **Routines keep the device's clock.** A cron's hour is the clock of the job's `timezone` (Hermes 0.22.6
  on), else the profile's (`hermes_time`). New routines send the device's IANA zone; a template's, which
  instantiate can't take, gets it in a `PUT` right after. Pinning beats converting the hour into the
  gateway's zone: daylight saving and days that cross midnight stay right. Edits keep a routine's clock. No
  route names the gateway's zone, so an unpinned job's clock is read from the offset of its `next_run_at`;
  times on a clock that isn't the device's are named ("8:00 AM UTC").

## Vault

- **Remote clients may use it.** `tui_gateway/methods_vault.py` has no peer or loopback check; its docstring's
  "localhost" is descriptive. With a session authority, `AuthorityConnection.dispatch` answers -32601 for
  `vault.*` and `ws_legacy_fallback.py` lets the interactive grant run the same handlers.
- **Every call names `profile`.** Otherwise `_profile_scoped` uses the launch or ticket profile, so a call
  would reach the wrong Bot's vault.
- **An item never holds a secret:** `vault.list` is metadata, and it stays that way here, in memory only.
- **Edit is found by calling `vault.update` with an empty id.** Hermes 1.0 answers 5095 "id is required"
  before it opens the vault; 0.23 answers -32601. Nothing in `vault.list` or a capability flag says which.
  The probe repeats on each visit until it works, so updating Hermes brings Edit. Read in 1.0 source
  (`methods_vault.py`, `vault_store.update_item`), not yet seen on a real 1.0.
- **An edit sends only what changed.** A secret field left empty is left out, so Hermes keeps it; the app
  can't tell an untouched secret from a cleared one, so it never sends an empty value, and can't remove an
  optional field (an authenticator key, address line 2). Kind is fixed.

## Apps (MCP servers)

- **REST, not RPC.** `/api/mcp/servers`, `/catalog`, `/catalog/install`, `/oauth/flows`, each with
  `?profile=`. Read from Hermes `bf0203a794` (`hermes_cli/web_routers/mcp.py`).
- **Changes apply to the next session unless you apply them.** The routes write config; a running chat keeps
  its tools. Apply to the Open Chat sends `reload.mcp` `{session_id, confirm: true}` on the Bot's attached
  chat, offered only while one is attached. It never sends `always`, which would turn off Hermes's cost
  warning for good. The cost: the prompt cache is dropped, so the next reply sends the whole conversation
  again. The gateway reconciles only that profile's servers and refreshes every chat of the profile
  (`gateway/session_ancillary.py`). A sign-in doesn't ask to apply: Hermes reconnects the server itself when
  the flow's profile is the gateway's own (`reconnect_live`).
- **Sign-in opens the default browser on the Mac and a Safari page inside the app on iPhone,** and the list
  asks `/oauth/flows/{id}` every 2 s until `approved` or `error` (or 16 minutes; Hermes drops a flow after
  15). Cancel sends `DELETE`. Not iOS's sign-in session: the provider redirects to the gateway's own
  `/api/mcp/oauth/callback/<name>`, not to an app scheme, so that session would never complete.
- **The list doesn't probe servers.** Testing starts each server on the gateway, so tool counts come from a
  test, run when you open an app or press Test Connection, and last for the app session.
- **Secrets.** Bearer tokens and catalog keys go only in the request body and aren't kept or logged. Errors
  are scrubbed of the values just sent. The gateway masks env values in the list, and the app keeps only the
  names. At an `http:` address the model refuses to send a token or key without that send's consent, as the
  vault does. Every catalog key shows in a masked field, since the catalog doesn't say which are secret.
- **Hermes 1.0 has no catalog.** `GET /api/mcp/catalog` answers an empty list and `/catalog/install` 410.
  Either one leaves New App with Custom alone. No preset list: 1.0's REST add (`MCPServerCreate`) has no
  `preset` field. Only the socket's `mcp.servers.add` takes one, no route lists them, and `_MCP_PRESETS`
  holds just `codex`, so a list of our own would go stale.
- **Per-tool switches** use 1.0's `PUT /api/mcp/servers/{name}/tools` `{include?, exclude}`, keeping the
  server's kind of filter (an `include` list stays one, even empty). Entries can be globs, matched with
  `fnmatch`'s rules as Hermes does (`Web/src/model/apps/mcpTools.ts`). Like the app's switch, a change asks
  to apply. To find the route without a write, the app sends that PUT once for a server named
  `usual-bot-route-check-0`: 1.0 answers 404 naming it before it saves anything; 0.23's catch-all page
  answers 405, a listener without it 404 "Not Found". Tool labels come from the test's `annotations`:
  `readOnlyHint` true reads "Reads only"; `readOnlyHint` false or `destructiveHint` true reads "Can change
  things"; nothing else gets a label.
- **Names with "/".** Hermes decodes `%2F` before routing, so escaping can't help: such a name reaches only
  the `{name:path}` routes (`/auth`, the OAuth callback). `{name}` routes (test, enabled, tools, delete)
  never match it. For a slashed name the app skips the test and the tool switches with a line that says so.
- **Out of scope:** toolsets, the plugin catalog, editing a server, env values for a custom program,
  `refresh` on the test (live tools aren't filtered, so a test lists switched-off tools too), and the
  whole-map `PUT /api/mcp/servers`. Rooms have no apps view; apps belong to a Bot.

## Connected apps (connectors)

- **Connectors aren't MCP servers.** They're accounts at the Nous Portal's tool gateway (Gmail, Slack,
  Notion…), used through Hermes's own tools, and need a Nous Portal identity on the gateway
  (`connectors_available`). One `manage_connections` call can also ask for MCP servers (`kind: "mcp"`), so
  the chat card covers both. Read from Hermes `bf0203a794`:
  `tools/connectors/{operation,run,managed,mcp,contract}.py`, `tui_gateway/methods_connectors*.py`,
  `tui_gateway/contracts/connectors*.py`, and the desktop's `connector-tool.tsx`.
- **The card is an event, not a server request.** `connection.request` opens it and every
  `connection.update` carries all rows with a `seq`; older frames are dropped. The turn waits on the
  operation (5 minutes, `OPERATION_DEADLINE_SECONDS`), not on an answer to us. Answers:
  `connection.respond` with a session owner (`skipped` for Not now, `approved` for an MCP install/enable and
  for running a failed MCP row again, `settled_by: continue` for a list's Done); Try Again on a hosted row is
  `connectors.connect` `{reconnect: true}`, which mints a fresh link. The card never claims an app connected;
  Hermes's watcher does.
- **One card per chat, kept offline.** Hermes allows one open operation per session. The card stays through a
  drop with its buttons off, since a sign-in may be under way; on reattach `pending_connection` restores it,
  and its absence ends it with a notice (the outcome isn't known).
- **When it ends, it becomes notices,** like approvals: connected, Not now, and what didn't connect and why.
  History has no card to rebuild: Hermes keeps only the tool row, without its result, so an earlier request
  shows as a `manage_connections` step.
- **iPhone uses the system sign-in sheet,** not the Safari page the Apps page uses: no page ever returns to
  the app, so the card closes the sheet once Hermes reports the app connected. Hosted connectors sign in on
  the internet, so a tailnet gateway needs no VPN for them; an MCP row's provider still returns to the
  gateway's own callback.
- **No reason line.** The payload carries no "why"; the card shows MCP setup notes (`instructions`) when
  there are any, and the agent's reply above says why.
- **Not here:** rows Hermes wants credentials typed for (`required_env`) and catalog plugin or skill rows say
  to finish in the Hermes app; a list card (`display`, desktop sessions only) has only Done, and apps are
  connected from the Apps page. Named accounts (aliases) and renaming aren't offered.
- **Rooms show no card.** Room members run without `connection_callback` (only `agent_factory._agent_cbs`
  sets it), so Hermes puts the link in the member's reply instead.
- **The Apps page** uses account-owned `connectors.list`, `connectors.catalog`, `connectors.accounts`,
  `connectors.connect` and `connectors.accounts.remove`, each with `profile`, and polls
  `connectors.operation.status` every 2 s: account frames are broadcast without links. Disconnect removes
  every live account of that app from the Nous Portal, so it says it affects every Bot. Hidden when
  `available` is false or the gate says 4031.

## The gateway plugin

- **One plugin, `usual-bot`, in every profile** (`Integrations/usual-bot`): push, the browser and terminal
  views, artifacts, waking the iPhone, and telling Bots about the app. Its agent tools are `request_secret` (below) and
  the three for [artifacts](#artifacts): Hermes shows a plugin's tools in every app, not just ours, so any other needs its case made. The
  browser part acts only for Bots with `browser.use_real_profile`, so being in every profile changes nothing
  for the rest. Data stays in the folders of the two plugins it replaced (`~/.hermes/usual-push/`,
  `<profile>/usual-browser/flags.json`), so devices and written flags survived the move.
- **`request_secret` lets a Bot ask for a credential whenever it needs one.** Hermes sends `secret` only while
  a skill loads with a missing variable (`_skill_readiness`), and has no tool for it: asked in chat, a Bot can
  only have the key pasted in a message. The tool calls the callback skills use
  (`tools.skills_tool._turn_secret_capture`, then `_secret_capture_callback`), so Hermes still shows the
  prompt, saves to `.env` and answers only saved or skipped. It's listed in every app but works only in the
  app's chats: a `check_fn` can't narrow it, since Hermes caches those per profile, not per chat. It wraps
  the wait in `human_input_request("secret")`, which skills' prompts don't fire, so push reaches a closed
  app, and in `human_wait_window` so typing doesn't eat the tool's deadline. MCP elicitation was ruled out:
  Hermes takes only a consent answer and returns empty content.
- **Bots are told where they are with a `pre_llm_call` hook, in the app's chats only.** The app's chats use
  `source: "tui"`, so Hermes tells the agent it's in the terminal UI, where `MEDIA:` prints as text.
  `source: "gui"` would give the desktop hint, but also the desktop app's own toolsets (`desktop_ui`,
  `catalog`), which the app can't serve, and clients can't set any other context (`session_surface.py` takes
  only `hud` and `voice-live`). Hermes appends a hook's context to the user message and keeps it in
  `api_content`, which later turns replay and the hook's `conversation_history` carries, so the plugin adds
  it when no user message has its marker: once per chat, and again after compression drops it. The text
  (`context.py`) says who the app is (not official, not Nous), how to write in a messenger, and what renders;
  nothing about the user or their device, no feature list, no off switch.
- **The app names its chats; the plugin can't tell otherwise.** No client identity reaches a hook
  (`client.capabilities` takes only `server_requests` and `desktop_local`). The app sends each Bot Chat's
  stored session ID (`PUT /chats/<id>`) when it attaches; the plugin keeps it while it's used within 30 days,
  and follows compression to a child session through `parent_session_id`, for chat platforms only, so helpers
  (`subagent`) never get it. The accepted catch: Hermes's own app's turns in the same Bot Chat get the
  context too. Routines' results and other Bots' messages are turns in the chat, so they get it. Rooms don't
  (they get only the voice line, below): a member's room session is nothing the app knows, and
  `on_room_member_activity`, which says the room, runs on a queue of its own with no order against the turn.
- **A turn another Bot started is told who its reply goes to, every time.** The same hook adds a short
  `<usual-bot-turn>` note to that turn alone: the message is from that Bot, the final reply goes back to it,
  so write to it, lead with the result and don't address the user (for a note: finish quietly). It's per
  turn, not in the chat context, so existing chats' context and its prompt cache stay as they were. Its own
  tag keeps it from being taken for the context after compression.
- **Bots write like texting, set by the plugin.** Bots in the app replied like reports (headings, bold,
  tables, "What I did") where Grok Bot's read like texts, at the same length per turn. Three causes: the
  `tui` source makes Hermes say "terminal UI" and nothing about register; our context listed "headings, …
  lists, … tables" as a bulleted list, which models take as an invitation (they copy a prompt's shape); and
  rules that only ban things lose to habit. So the context leads with how to write, in prose with two example
  replies: a few short sentences, the answer first, one short line before long work, what happened rather
  than how, no report sections, and a Bot's own SOUL voice wins.
  - One note far back in a long chat loses to the replies written since, so every other turn in the app's
    chats gets a one-line `<usual-bot-voice>` reminder (a turn another Bot started gets its own line
    instead). It repeats the short line before long work and says it holds whatever voice the Bot's own
    instructions set: with "unless your own instructions set another voice", Bots with a SOUL voice never
    sent it in long chats. Replaying 11 real turns from four Bots (Opus 5.5, first step only, twice each), the
    line came before the first tool call in 0 of 16 runs for those Bots before and 15 of 16 after; sending
    the whole context again reached 9 of 16. It stays in the history, so it costs about 70 tokens a turn
    until compression. Rooms get the line every turn, without the context: push already treats every room on
    the gateway as the app's.
  - Splitting one reply into several bubbles was left out; a prompt can't time messages, and Hermes already
    shows text sent before a tool call as its own message.
  - Checked offline only (Opus 5.5, a made-up SOUL with the `tui` hint and a report-style earlier reply, 3
    prompts twice each): the median reply fell from 220 to 145 words, headings and report sections went from
    most replies to none, and bullets nearly so; a cost breakdown can still come as a table.
- **What the app installs itself is our plugin, and only ours, with Hermes's installer** (`plugins.manage install` of
  `usual-labs/usual-bot#Integrations/usual-bot`). A release's build passes its own plugin's full commit as
  `ref`; any other build passes none and gets the newest ([below](#one-number-for-every-app-and-the-plugin)).
  Hermes scans what it installs: `install.sh` inside the plugin's folder made the verdict "dangerous" (its
  `rm -rf "$home/plugins/…"`), which `force` can't override, so the installer lives outside it
  (`Integrations/install-usual-bot.sh`). **The verdict has to be "safe",** since a Bot that installs it stops
  at "caution" and asks about findings nobody can judge. One "high" finding is enough for "caution", and up to
  0.24.0 it was "sudo" in a notification's text; "medium" ones, like the `subprocess` in `flags.py`, don't
  count. Fix what's flagged rather than have the message accept it. `force`, which replaces the copy
  that's there, would accept a "caution" too, so a Bot told only to update stopped there and asked, also with a
  "safe" plugin. Hermes scans before it looks for that copy: the message has the Bot install without `--force`
  first, and use it once "already exists" is all that's left. Run with the scanners of Hermes 0.23.0, 0.23.6, 1.0.0 and 1.0.6
  (29 December 2026); 1.1.0's rules for it are the same. Keep `links.py` off the scan's patterns: no `shutil.rmtree` of a literal path, no link
  inside the plugin's folder. A running gateway loads it at once (`activate_plugin_now`); `restart_required`
  comes back when none answered. New plugin routes mount on the first request to them
  (`_try_hot_mount_plugin_api`).
- **One copy, in the main Bot, and every other Bot links to it**
  (`Web/src/model/checkup/usualPluginInstall.ts`). Install and Update run `plugins.manage install` (force,
  enable) into `default` only, then `POST …/links`, then `toggle` enable in every other profile; Update
  touches one copy, a new Bot needs only a link.
  - Hermes refuses to install, update or remove a slot that's a link ("already installed outside the
    catalog"), so a linked profile is only ever toggled; the app also toggles one whose install was refused
    that way.
  - The route answers only in the default profile (`get_hermes_home()` is the root), since from a sibling it
    would relink the others; it replaces an older copy (a folder whose manifest names usual-bot), relinks
    dangling or wrong links, and leaves a foreign folder alone, which the app then neither copies over nor
    toggles.
  - Where the route doesn't answer (a plugin from before 0.19.0, or a Webapp serving another profile) each
    profile gets its own copy, and a later Install or Update turns copies into links. The row then says each
    Bot has its own copy, so you don't take them for one.
  - A new or imported Bot's toggle can be refused with "Plugin configuration changed since this selection was
    read; retry" while Hermes still sets the profile up: that error alone is tried three more times (0.5, 1,
    2 s), then the error names the Bot.
  - Read in Hermes's source: discovery follows a linked folder (`scan_directory`'s `is_dir()`); an update
    publishes with `os.replace` at the same path (`pm/publication.py`), so relative links resolve again once
    it's done; a secondary profile's dashboard also scans the root's `plugins/`. A replaced copy's row in
    that profile's `.install-metadata.json` stays, so `hermes -p <profile> plugins update` there probably
    says it's a link.
- **The app finds the plugin under its new name or the old ones.** `/api/plugins/usual-bot/…` first, then
  `usual-push` or `usual-browser` on a 404, so an old gateway keeps working until Update.
- **Phone access wakes the iPhone through our plugin and relay, not Hermes Mobile's** (plugin 0.20.0). Hermes
  Mobile wakes Nous's app through Nous's relay, which can't reach Usual Bot. Pairing Hermes Mobile with our
  relay instead would route its own notifications through us too, doubling ours, and break Nous's app for
  anyone who uses both. So `phone.py` watches `pre_tool_call` (0.23.6 has no `on_tool_start`) for Hermes
  Mobile's device tools (`mobile_*` but `mobile_devices` and `mobile_request_result`) and sends a silent push
  on the relay's `clear` route, sealed as `{"kind": "phone", "profile": <Bot>}` plus the gateway tag, to each
  device that gave that Bot Phone access. The app then claims the Bot's requests; the plugin never touches
  Hermes Mobile's queue. At most one wake per device and Bot every 10 s, in memory: iOS budgets silent
  pushes, and per Bot because the app claims only the Bot its push names. Device records are shared by every
  profile, so `PUT /devices/{id}` with `phone` changes only the Bot the request runs as (its `?profile=`
  scope), kept as `phone_bots`; `public()` answers `phone` for the asking Bot. A record without it has no
  Phone access. Read in source only: both 0.23.6 and 1.0 run a plugin route in the `?profile=` profile's home
  and run `pre_tool_call` in the calling profile's home.

## Phone access

- **iPhone only.** The Mac answers nothing and has no page for it, as a line there would only point to the
  iPhone; the guide says so.
- **Bots use the iPhone through Hermes Mobile, Nous's connector, not tools of our own.** Hermes installs
  `hermes-mobile-app-connector` on every profile from 0.23.6, so every Bot already has the `mobile_*` tools
  once a device shares something with its profile. The app registers as that device through the connector's
  dashboard routes (`openapi.yaml` is the contract) and answers its queue (`Mobile/src/phone/access.ts`).
  Detected by `GET …/setup` answering `protocol_version` 2, never by Hermes's version.
- **Its own ID and token per gateway,** in the Keychain, not the push relay's: phone access works without
  push, and the token goes only to that gateway.
- **The switches live on this iPhone, per gateway.** The connector treats the phone's registration as the
  truth but has no route to read it back, so the app registers every Bot with access again once a
  connection, which also picks up calendars and iOS permissions changed since.
- **What a Bot can be given:** reading and adding to the calendar, reading and changing reminders, contacts,
  location with the app open, reading and logging Health, and alarms and timers. iOS asks once per kind.
- **Switching on asks; switching off doesn't.** Device access is an admin change on the gateway; turning one
  off only withdraws, and the connector cancels what's queued.
- **The first thing you turn on is told to the Bot's open chat** with `reload.mcp`, once its running reply
  ends, because Hermes fixes a chat's tools when it starts. The next reply sends the whole conversation
  again and costs more; the page says so.
- **Contacts is one switch** that shares all four details (`CONTACT_FIELDS`); a Bot narrows each search with
  `fields`. The calendar switch shares every calendar.
- **The app checks each request against its own switches and iOS's permission again** before running it,
  whatever the gateway thought, and answers what isn't shared `unavailable` with a sentence for the Bot.
- **It advertises `reminders.query` and `reminders.update`,** so it answers filtered, paged reminders, lists,
  priorities and edits.
- **Location in the background is answered `unavailable`,** not left to wait out its lease: the Bot hears to
  ask you to open the app.
- **When it answers:** a wake-up push, the app coming to the front, a chat showing a `mobile_*` tool start
  (the Bot's chat only: rooms don't show tool steps), and each new connection.
- **Waking the phone is the usual-bot plugin's** (0.20.0 and later). While push is on, the app sends
  `PUT /api/plugins/usual-bot/devices/{push device}?profile=<Bot>` with `{"phone": true|false}` after each
  registration, only to a plugin that new; the app then answers the Bot a wake-up names within the
  background time iOS gives. Only the gateway in use answers.

## Ask Hermes

- **Setup the app has no screen for goes to the main Bot as a message you see first**
  (`Web/src/features/askHermes/askHermes.ts`). It's the one way in for Settings, the menus and other screens'
  "Ask Hermes" buttons. It appends one line asking for the plan first, approval before changes and keys
  through `request_secret` (or, with no plugin or an older one, never in the chat), so a caller writes only
  what to set up. The line stays in the editable text: nothing is added out of sight.
- **Only a `local` terminal can change Hermes.** `session.info`'s `terminal_backend` (Hermes's
  `_effective_terminal_backend`) names where the main Bot's commands run; anything else (Docker, SSH, Modal,
  a plugin's) is a sandbox without Hermes's files, so the sheet says so and offers the `hermes` command to run
  on the gateway's computer instead. Send stays on: the Bot can still explain. Older gateways don't send the
  field, and are taken as local. Not verified: that it reads `local` for the default profile of a gateway
  with a sandboxed named profile, since Hermes reads it from the process environment first.
- **It sends like a Shortcut:** queued behind a running reply, waiting for the chat to open, with the same
  error text. A hidden main Bot's chat can't open in the sidebar, so the sheet offers Show instead of Send.
- **One sheet at a time;** the next request waits for it.

## A Bot's browser

- **The browser view comes from the `usual-bot` plugin, not Hermes.** Hermes has no way to watch a headless
  real-profile browser (`browser.use_real_profile`). Its Bot Screen is a Linux desktop only. The plugin's
  route attaches to that browser's DevTools port, or to the one of the Chromium Hermes opens for a chat
  without a real profile, and streams CDP screencast frames. A plugin route keeps it
  working without changes to Hermes; the cost is that it checks sign-in with a private Hermes function
  (`_ws_auth_ok`), which an update could change.
- **A chat's own Chromium is found by its folder's name, never guessed.** Hermes names it with a hash of the
  Bot's home and the chat's session (`_default_user_data_dir`), so `browsers.py` makes the same one. A
  browser the Bot named itself is noted by the plugin's hook. Nothing matches: nothing shows, rather than
  another chat's page. If Hermes changes the name, these pictures stop and nothing else does.
- **Only the picture in the chat shows that Chromium,** and the full view opened from it. **Browser** in the
  profile still offers to set up your real profile.
- **Watch only.** The feed ignores what the app sends.
- **Text and frames are told apart by their first byte:** the feed's text is always a JSON object (`{`), and
  JPEG and PNG never start with one.
- **Settings › Connect Apps holds only our plugin,** with its status and at most one button. It restarts
  Hermes on request (hidden once a Hermes answers that it has no restart route). Installing and updating the
  plugin goes to the main Bot, as a message in its box.
- **No button runs the installer:** Install, Fix and Update put a message in the main Bot's box, in Settings ›
  Connect Apps, Needs You and Worth Doing. No sheet in between: you read, change and send it there. The developer: "I don't want to run any command from the app, but I want
  the agent to run those commands", and "have it through bots as much as we can". When a Bot gets stuck, fix
  the message or the cause. What the app still installs itself: later updates once someone said yes
  (`keepPlugin.ts`, no click and no Bot's turn), and the link for a Bot made or brought over in the app.
- **What counts as missing or broken.** Per Bot, the checkup reads `plugins.manage` `list` (no network). No
  row, or a status other than `"enabled"`, is missing. The plugin's own status route can't say it per Bot: it
  answers for any profile. Broken is the main Bot's row `"enabled"` while `/settings` answers HTTP 5xx or
  404; a restart owed wins, so a just installed plugin isn't called broken. Broken in another Bot isn't
  detectable without a change to the plugin.

## The side pane (Mac)

- **One place for what a Bot made and what it's doing,** beside its chat: it took the place of the profile
  panel, the file viewer, the computer's and browser's windows and the terminal drawer. Not an editor.
- **Tabs, as Chrome's:** several of a kind where that makes sense (files, shells), one where it doesn't, and
  opening one that's there goes to it. Space is first and can't be closed, so an empty pane still says what
  it's for. They shrink to fit. No split.
- **Each chat has its own** (`Web/src/model/pane/panes.ts`): its tabs, the one in view and whether it's open,
  kept on this device until you sign out of the gateway. Not synced: what's open beside a chat is about the
  screen you're at. One width for every chat, so the chat keeps its size as you go from Bot to Bot.
- **The store is what's open, not the address.** An address naming a tab (`…/profile`, `…/tab/<tab>`) opens
  it and becomes the chat's own, so Back steps through chats and never through tabs.
- **The right, not the left:** the left is the chat list, and a third column there would squeeze the chat. Too
  narrow for all three, the list folds to its rail; narrower still, the pane covers the chat, and a link to
  a message puts it away.
- **A tab moves to a window of its own, it isn't copied.** Move Back to Pane returns it; closing the window
  closes the tab. A chat's own window has no pane, and opens these as windows.
- **Taking over the computer outlasts a look at another tab.** The gateway hands control back when the picture
  closes, so the tab stays loaded while you're in control: otherwise the Bot would carry on in the middle of
  your sign-in. Hiding the pane or going to another Bot does hand it back, as closing the window did.
- **⌘W closes a tab only while you work in the pane,** and the window otherwise. The menu bar has the key as well
  as the page: a PDF is a page of its own and keeps keys from ours.
- **Rooms have a smaller one:** Space, Room Details and files. A Browser, Computer or shell belongs to one Bot.
- **Space, not Library,** is the name for one chat's files, pictures and links: the Library is every chat's.
- **A dot says the Bot is using it now,** on its tab and, with the pane away, on the pane's button.
- **A Bot can open a tab** (`Web/src/model/pane/openedTabs.ts`), with `open: true` as it makes or changes an artifact, or
  with `open_in_side_pane`. The call alone says so: the app and the plugin both read it, and a default that each worked out
  for itself let a Bot say "it's open" when it wasn't. It comes into view only while that chat is on screen, the turn
  answers something you just asked, the window has room beside the chat and you aren't working in the pane. Otherwise it's
  added behind, with a blue dot: nothing may open itself over what you're doing. The keyboard stays where it was. The app
  tells the plugin which of the two it did, and the tool waits up to 3 s for that. With no app there, the tab is kept for a
  week and added on the next look.

## Side chats (Mac)

- **For going into something without filling the main chat,** also while the Bot is busy there. It starts from
  **+** or **Take This Aside** on a message, as a copy of the main chat (`session.branch`), so the Bot knows all
  of it. That costs more than a fresh start with a long history. `/btw` stays, for a single question.
- **Only what's said since is shown.** The copy's messages would be the main chat all over again, so the thread
  drops what's older than the copy (`saidSince`) and a line on top says what the Bot knows.
- **The session's title marks one:** `Side chat <8 hex>: <name>`. Hermes has no field for it, and a title reaches
  your other Macs and outlives this device's storage. The hex is there because two chats can't share a title.
  The copy is also hidden, so Hermes's own apps don't list it.
- **Nothing reaches the main chat by itself.** Add to Main Chat asks the Bot for a short summary, in the side chat
  and with the question hidden, and sends that to the main chat as one message of yours.
- **Closing the tab puts it away in Space,** and one never used is deleted. Deleting is only in Space, and asks.
- **An ID of its own, `side:<session>`,** stands where a Bot's does, so drafts, the outbox and the thread work as
  they are. Whatever is about the Bot itself (picture, notification rules, profile) asks for its owner.
- **Two message boxes on one page:** keys, Find and dropped files go to the chat you're working in
  (`data-chat-area`).
- **Not in rooms, and not on iPhone yet.** One that needs you shows under Waiting on You there and says to answer
  on the Mac, and its replies don't notify it: the app says which chats are side chats (`PUT /chats/<id>?side=true`). The
  rules are in `Web/src/model/sideChats` already.

## Artifacts

A page a Bot writes, with a database of its own, that opens as a tab on the Mac and full screen on the iPhone. The
[plugin's README](../../Integrations/usual-bot/README.md#artifacts) has the tools, the limits and the routes; what Bots are
told is the skill in `Integrations/usual-bot/skills/artifacts`.

- **A page and a SQLite file, no server.** The spec's word was "mini applications a Bot hosts". A process for each would have to be
  started, kept alive, given a port and reached from an iPhone, on a machine that isn't ours. Here the app shows the
  page, and its reads and writes go through the plugin. A routine at 8:00 writes the same file with no app open.
- **The page sends SQL, not calls to an API the Bot would have to design.** The Bot writes both sides, and a database needs no
  second program. So SQLite's own authorizer decides what a statement may do, never a look at its text.
- **Never open and close `data.db` beside SQLite** in the plugin, not even to read a few bytes. Its locks belong to the
  process, and closing any descriptor of the file drops them all: the feed read the change counter that way each second,
  so another write could get in halfway through one, and in a test that broke the database. `_counter` in
  `artifact_data.py` keeps one descriptor open for each file.
- **A change is made once, or the page hears that nobody can tell.** One whose answer got lost goes again under the same ID,
  and the plugin answers it without making it twice. It has those IDs in memory only, so after a restart it says the change
  may be saved already, and the page looks again. Told "not saved" of one that was, you'd make it twice.
- **In the Bot's Hermes folder, not where its commands run:** that folder can be a sandbox or shared by several Bots. So a Bot
  makes one with tools rather than files, and hears from the result whether you see it and which hosts are blocked.
  Hermes lists a plugin's tools in every app but defers them (`tool_search`), so they cost a chat nothing until used.
- **What you change doesn't wake the Bot.** Each wake-up is a paid turn, and ticking a list is ten changes. The Labs switch
  offers it per artifact, five minutes after the last change and as one message, through `bots.live_delivery`, which isn't a
  public Hermes API: without it `can_wake` is false and there's no switch.
- **Its frame is stricter than a widget's** (`Web/shared/artifactFrame.ts`). A widget holds only what its Bot wrote into it;
  this holds what you typed since. So it loads code from the listed libraries and nothing else, and each other site is your
  choice, kept on the gateway. The policy also has to stop the page from *going* somewhere, as an address can carry data:
  the server's `frame-src` does it on the Mac, and on the iPhone, where the frame is the web view's own, `FrameView`'s `sites`
  and a policy on the page around it.
- **Only a page's scripts act, never its HTML.** A routine fills an artifact with words from emails and the web, and a page
  that shows a row as HTML would let them write to the Bot at your next tap. So no `onclick="…"` runs (`script-src-attr`),
  a widget's `data-hermes-send` isn't read, and the plugin refuses a page with either and tells the Bot what to write instead.
- **What a page sends is a line in the chat** (`Web/src/model/artifacts/pagePrompt.ts`), where a widget's shows nowhere: its words
  can come from the data, so you see what your Bot was asked, and the Bot is told the page wrote them. It's an ordinary message
  whose own words say so, not a hidden one: Hermes never lists those again, so the line was gone once the chat was
  reopened. The cost is that an app from before this shows it as yours, with its tag. The words show as plain text: a
  picture in Markdown would load from anywhere.
- **The plugin is every device's, and their apps can differ:** a Mac on a beta brings it to an iPhone that isn't. So each app
  says what it shows, with the chat you're reading (`shownHere` in `presence.ts`), and a Bot is told about artifacts only where
  you'd see one. Each artifact also says which `window.artifact` its page needs (`needs`), and an app with an older one says
  to update instead of running it. When pages can use something new, raise `artifactVersion` in `Web/shared/artifactFrame.ts`
  and have the plugin write that number for the pages that use it. Those already there keep theirs.
- **Offline it's the last copy, and can't be changed.** Changes kept for later would meet a routine's on the gateway, and
  nobody could say which is right. A page asks the same questions each time it opens, so the answers are kept by question.
  Its libraries aren't: a frame without an origin of its own doesn't share the browser's cache. The guide tells Bots to need none.
- **Broken means it failed and shows nothing.** An error with something on screen is a line in the bar, or a page that
  works but for one button would hide itself. No earlier versions are kept (the user's choice): the Bot is sent the error and mends it.
- **Its card comes from the tool's call in the chat,** as the history has a call's arguments and never its result. A room gets no
  tool events, so there the Bot writes `::artifact{id="…"}`. A routine's change is one grey line, not another card.
- **A Bot can't delete one, and is told when you did,** by name, or its routine would go on writing to it.
- **The Mac's Space shows a picture of each,** taken once its page has settled and after its data changes, one for light and one
  for dark. It stays on this Mac with the offline copies and goes with them.
- **On iPhone there's no list yet:** it opens from its card. A card opens it full screen, as half a sheet would share its swipe with
  the page's own scrolling.
- **⌥Space, notifications and sidebar previews name it** and don't run it.
- **Backups:** Hermes exports a Bot's whole folder, but of the main Bot's, which is all of Hermes's, only the names in
  `_DEFAULT_EXPORT_INCLUDE_ROOT`. The plugin adds its own there as its routes load, so the app's Back Up has them and
  `hermes profile export default` in a terminal doesn't.

## Setting up a Bot's computer or browser

- **Each Bot sets up its own, from its own chat** (the developer's call, December 2026). Before, Settings and
  Needs You asked the main Bot to do it for the others.
- **Over a chat on the Mac: the picture and the name with nothing around them,** then a round button each for a call
  and the side pane. A press still opens the profile; a look on hover was turned down. The iPhone and a narrow
  window keep the name in a pill. The computer and the browser are in the profile, and in the pane's +: beside the call they
  were tried and taken out. One pill around it all was built and
  tried too, and lost.
- **On the Mac, words blur and fade away behind what floats over them** (`ScrollEdge`): a chat behind the pills over
  it and its message box, the chat list behind the buttons above it and what's below. Cut at a line they looked
  broken, a fade that ended before the box wasted the space above it, and one that stayed solid behind the pills
  read as a bar. The list or chat goes on a set distance under each (`--chat-under-box`, `--list-above`,
  `--list-below`), so nothing is measured as the box grows. The iPhone has iOS's own edge at the top of a chat.
  Behind the Mac's bare name they blur more instead of being covered (`--chat-blur`, `--chat-dim`): sharper, a line
  at its height read as part of it, and covered it looked too dark. Without blur (Reduce Transparency, Increase
  Contrast) they are covered.
  Only an edge with something under it blurs (`scrollEdges.ts`): a live blur has the window drawn again with every
  frame of a working Bot's spinner, and four of them at once cost 16% of a core, in front and doing nothing. A
  headless browser doesn't show that; the app in `painting` mode (`Desktop/scripts/launch.mjs`) does.
- **The iPhone's chat has no ⋯.** Copy Link and Export Chat are in the ⋯ of the page the name opens. The
  empty box has no call button beside the one over the chat. Holding the name opens Find on both apps.
- **Computer and Browser always show, and look the same set up or not.** Paler ones were turned down: nobody
  could work out what they meant. A press on one that isn't set up puts a message in that Bot's box
  (`setUpAsk.ts`), for someone who has never heard of it: the Bot explains first.
- **Two yeses.** Sending the message only asks what it is. The Bot changes nothing until you answer its question.
- **The message is short and the guide is in `docs/bots/`,** read from `main` by every version of the app. So a
  guide must suit older apps too, and moving or renaming one breaks the message in apps people already have.
- **Nothing in the app turns a Bot's browser off again:** a button for it was dropped. You ask the Bot.

## A Bot's computer

- **"Needs you at its computer" is read from the reply, not from Hermes.** Hermes has no signal for it: no
  `display.*` event, server request or clarify kind, and `display.lease`'s `reason` is set only by the client
  that takes over. Its Bot Screen guide says a Bot at a sign-in, code, CAPTCHA or payment says so in its reply
  and ends its turn, and nothing waits. So `Web/src/model/screen/computerAsk.ts` takes a finished newest turn
  that used the screen (`computer_use` or a `browser*` tool) and has an English sentence naming such a step
  in whole words and asking you for it (a question, "please", "wants you to"…), and the chat shows a card over
  the message box (it can go if the guess misleads). Skip only puts it away; Tell <Bot> to Carry On hands back
  if you hold control, then sends a plain "carry on" message, as the guide tells you to. The button says it
  sends, since that starts a paid reply.
- **The card and the still need `display.thumbnail`** and a screen that's on. A gateway answering -32601 shows
  neither; the Computer button stays. Opening a chat asks for no still: the computer's page and a new ask do.
- **A still, not a stream:** one `display.thumbnail` every 15 s while any still of that Bot is in sight,
  shared by the card and the page. Hermes's own app reads one per state change; ours has no screen events for
  Bots whose chat isn't open, so it reads on a timer.
- **Where it shows:** the Bot's chat in both apps, its computer's page, and Waiting on you (whose row opens
  the chat). Not in rooms (no Computer button there), nor in the ⌥Space panel's answer. The reply's local
  notification is raised as "needs you", so a chat set to notify only when it needs you still tells you, and a
  snoozed one comes back. Push can't follow from the app: the gateway pushes the reply as a message, which
  that level holds back, so with push on the app posts this one alert itself.
- **Settings › Labs tries the screen in the chat itself** (`liveScreen.ts`, December 2026, off by default), as
  going to watch the computer is a detour. While a reply uses `computer_use` or a `browser*` tool, the chat ends
  with a picture of it; after a reply that asks for you, the same card says Action needed, in place of the card
  over the message box. If it stays, remove that card and the switch.
  - The card stays from the first use to the reply's end, at one size: coming and going with each tool would
    move the chat. The reply takes its place, and the line with how long it took, which only replies over 30 s get, says it used its computer.
  - Which picture: `browser*` is the plugin's feed for a Bot with your real profile, as Hermes tries that first,
    else the computer when it's on, where Hermes opens its own browser, else the chat's own Chromium. That one
    opens some time into the step and nothing says so, so it's looked for every 2 s, and the card comes once
    it's there: a browser in the cloud never gets an empty card. A Bot with a cloud browser and a computer that's on
    shows the computer, though the page isn't there: nothing the app gets says which browser was used.
  - The browser's last page stays after the reply, marked Last page, until your next message or Hide. Hermes
    closes its own Chromium as the reply ends, often within 10 s, and the only setting against it opens a real
    window (`browser.headed`). The computer has no such picture: it's still there to open. A blank tab is never
    the picture: the page before it stays, and a reply that opened no page leaves no card.
  - One still every 2 s, not the live stream. The browser's feed comes as fast as the page changes, at Data
    Saver, and is drawn every 2 s: slowing the feed itself needs the plugin. It has its own connection
    (`MediaHub.glimpse`), as the full view closes the shared one when you leave it.
  - Take Over takes control as the screen opens on iPhone. The Mac's button is Open Screen: that's a side pane tab
    which opens again with the app, and a restart mustn't take control.
  - Nothing of the picture is kept in the chat or its offline copy: it can show anything. The last page is in
    memory only, and gone with the app.

## A Bot's terminal

- **Tabs of the side pane, Mac only, for Bots only.** As many shells as you like, and the
  commands the Bot ran. iPhone, the ⌥Space panel and rooms have
  none: a room would have to pick a member.
- **A shell belongs to its tab, and lives in the main window.** It goes on while another tab, Bot or window
  shows, and ends with its tab or the app; a tab that comes back after Quit has a fresh one. In a window of
  its own it's still the main window's, drawn over a `BroadcastChannel` (`terminalRelay.ts`): a window is
  another page, and a second connection would be a second shell. Closing the main window only hides it, so its
  shells go on.
- **The commands the Bot ran** come from the chat's own `terminal` tool
  steps, which keep the full command (`args.command`), output (the last 8,000 characters) and exit code live.
  History rows carry no result, so a reloaded chat lists commands alone.
- **The shell is the plugin's, not Hermes's.** Hermes has no shell route. `terminal_api.py` forks a login
  shell on a pty (`pty.fork`: the child must get the pty as its controlling terminal for ⌃C and job control,
  which `subprocess` doesn't do). It's accepted that anyone signed in to the gateway gets a shell: they could
  already have a Bot run any command.
- **Only where the Bot's commands run.** A Bot with any `terminal.backend` but `local` gets no shell
  (`sandboxed`), rather than a host shell that looks like its terminal and isn't.
- **A clean environment, not the gateway's.** The gateway process holds provider keys from `.env`; only `PATH`,
  locale and time zone carry over, plus `HERMES_HOME` for the Bot.
- **Every message is tagged by its first byte** (0 bytes, 1 JSON) both ways. A shell prints `{` freely, so the
  browser feed's rule can't work here.
- **xterm.js draws it,** so full-screen programs work.

## Waiting on you and widgets

- **One list, every surface.** `Web/src/model/sidebar/waiting.ts` is the only source: the sidebar and the
  iPhone's list, the ⌥Space panel, the menu bar's count and menu, and the widgets all read it, so a new kind
  of row shows everywhere at once. `usualbot://waiting` opens it. Approvals answer in place everywhere except
  the widgets, whose rows only open the chat; offline, only Open works. Rooms' rows (approvals, replies to
  try again) are in all of them.
- **The widgets read a snapshot the app writes, never the gateway** (`Mobile/src/outside/widgets.ts`;
  `Desktop/src/mac/glance.ts`). It holds each chat's name, colour and its first row's title ("Forge wants to
  run a command"), and who is working: what a notification already shows, no message text and no command. The
  widget never refreshes by itself; the app reloads it after a write, and writes only when something changed.
  So on iPhone it's as current as the app's last moment running, and says when that was.
- **The notification extension doesn't update the snapshot:** a push says only that one chat has news, not
  who waits. The widget catches up when the app runs.
- **Bots' pictures are drawn by the app for the widgets,** light and dark, for every Bot, not only those
  waiting, so a picture is there when a Bot joins the list. The extensions have none of the app's art. The
  iPhone's notifications use the same files.
- **No Live Activity for a reply or a call** (the only one is a Bot's alarm or timer). One for replies was
  built and removed: only the app's own link to the gateway fed it, and iOS lets that go about 25 seconds
  after you leave, so the card ended saying to open the app and sat on the Lock Screen behind the reply's
  notification, which already brings the text and the approve buttons. One driven by the gateway would need
  ActivityKit push updates, whose payload goes to APNs in the clear, so the Bot's status would pass through
  Usual's relay readable, and it still couldn't show the reply. A call has none: there are no Lock Screen
  controls, and iOS doesn't show an app's own Live Activity while it's in front.
- **The menu bar shows a count only while something waits,** like the sidebar, and lists eight rows at most.

## Sharing from other apps

- **You pick the chat in the share sheet,** which shows the Bots and rooms the app left for it, a message field
  and Send. Neither extension sends: it has no brain and no connection, and a second sender in Swift would be
  a second set of rules. It leaves the item in a folder shared with the app, and the app sends it.
- **On iPhone the app opens to send** (`Mobile/src/shared.ts`); **on the Mac it sends without coming forward**
  (`Web/src/features/desk/sharedDelivery.ts`).
- **The app sends as the message box would:** text waits in the queue during a reply rather than steering it,
  and in the chat's outbox while the link is down. Files that can't go in time (25 s on iPhone, two minutes on
  the Mac) land in the chat's message box with a notice, and on the Mac the window comes forward.
- **The list holds only what the picker needs:** each chat's name, colour, picture and gateway. No previews and
  no messages. Signing out empties it on the Mac; on iPhone a gateway you left goes from it when the next one's
  Bots are written.
- **Order:** the iPhone uses the sidebar's, for every signed-in gateway. The Mac puts the ones you message most
  first: every message you send adds one to that chat, and the total halves every 14 days
  (`Web/src/model/share/shareRanking.ts`), as in a share sheet, where you send is a better guess than what you
  pin.
- **An item for the gateway not in use isn't sent there behind your back:** the iPhone says so, and the Mac asks
  which chat.
- **Files are copied, never read whole,** as an extension gets about 120 MB of memory. 50 MB at most.
- **Rooms:** the iPhone sends files to a room that takes them; the Mac's share sheet sends rooms text only.
- **Suggestions in the sheet's top row are iPhone only** (`Mobile/src/outside/suggestions.ts`). Each message you
  send donates an intent with the chat's name and picture, grouped by gateway so sign-out deletes them, never
  in the demo, whose made-up Bots would stay in the system's suggestions. Without a picture the sheet shows a
  grey silhouette. macOS doesn't tell a share extension which suggestion was picked, so the Mac donates
  nothing.
- **Opening the app from the iPhone's extension uses the responder chain.** iOS gives a share extension no
  supported way, so `ShareViewController.swift` walks to the application and asks it to open the link. Other
  apps ship the same and pass review.

## The screen in the ⌥Space panel (Mac)

- **Only when you ask, and shown before it goes.** The viewfinder button at the start of the panel's box
  (⌥⌘1–3) adds a picture of the window that was in front when the panel opened, a picture of an area you drag
  out, or the text selected in the front app. Each lands as a chip above the box, which shows it and can
  remove it. Nothing is taken on its own, and nothing goes until Send, to your own gateway only.
- **The front app is never Usual Bot.** Opened over Usual Bot's own window, the panel means the last other app
  to come forward.
- **macOS asks again.** From macOS 15, the system re-confirms Screen Recording for apps that capture outside its
  own picker, about once a month. That's macOS's prompt, not ours; the app only says it may happen.
- **Permissions are asked on first use, after words that say why,** and the panel says how to turn one on after
  a refusal. Whether macOS has asked is ours to remember: it only says yes or no.
- **Selected text is read through Accessibility** (the helper). Nothing is typed into the other app and its
  clipboard is left alone, so an app that doesn't expose its selection gets the "nothing is selected" line
  rather than a ⌘C.
- **The window, not the screen,** at most 2560 px on the longest side. An area's picture is read from the file
  macOS's `screencapture` writes, which is deleted at once.
- **Selected text goes in the message,** quoted under "Selected in <app>:" above what you wrote, so the Bot
  reads it with the question and it shows in the chat as text. Cut at 20,000 characters.
- **Pictures wait only for the chat to open.** Offline or behind a running reply they don't: they go only
  between replies, or stay in the box with why. Rooms take them where the room takes files.
- **Not in the main window's + menu.** There the front window is Usual Bot itself, and a picture of an area
  already comes in by paste or drop after macOS's own ⇧⌘4.
- **Not on iPhone:** iOS doesn't let an app see other apps. The share sheet already takes a screenshot or
  selected text.

## Chats in windows of their own (Mac)

- **Each window is another page with its own model and connection** ([mac.md](mac.md)). What must be one across
  them (what's in front, what's read) is shared between the pages (`Web/src/model/gateway/otherPages.ts`).
  Rooms open the same way.
- **Keyed by gateway and chat:** every gateway has a `default`, so a bare chat ID would show another gateway's
  Bot after a switch. At most one window for each.
- **What's on screen is more than one chat.** Each window counts as reading its chat only while you're at it, so
  closing one doesn't speak for another. The push plugin's presence names one chat, so it hears the one in
  front.
- **Links, settings and profiles open in the main window.**

## Siri, Shortcuts and links

- **One set of rules for both apps** (`Web/src/model/shortcuts/shortcuts.ts`). On iPhone the actions are in the
  app itself, which iOS starts in the background for one; on the Mac an extension passes them to the running
  app ([mac.md](mac.md)). Neither has a sign-in, socket or cache of its own.
- **Anything that sends asks first.** Message a Bot, Ask a Bot and Run a Routine Now confirm what they'll do
  before connecting. Open a Chat and Start a Voice Chat only open the app.
- **Same rules as the message box.** A message sent while a Bot replies is queued, or steers the reply where the
  gateway keeps no queue; slash commands run as typed. Rooms take Message a Bot but not Ask a Bot or a voice
  chat, which need one Bot's answer. A voice chat starts only when the call button would work.
- **Offline, a Shortcut says why and sends nothing,** rather than leaving the message in the chat's outbox: on an
  iPhone in the background it would wait, unseen, until you next opened the app. A message to a chat whose
  outbox still holds earlier ones joins the outbox behind them, as typing would.
- **Ask a Bot has about 27 s on iPhone and 25 s on the Mac in all:** connecting, opening the chat and the reply
  share it, as the system gives an action no longer. A reply that takes longer stays in the chat.
- **Siri's phrases name chats and Bots, not routines:** naming routines would read every Bot's from the gateway
  each time the phrases refresh. Siri asks which routine instead.
- **Hidden Bots aren't offered** to Shortcuts or the quick actions, as in Quick Message.
- **A chosen chat carries its gateway,** as every gateway has a `default` profile. One chosen on the gateway not
  in use is refused, naming it, and sends nothing; with more than one gateway the confirmation names the gateway too.
- **A voice chat asked for by Siri lapses after two minutes:** a chat that couldn't open then mustn't start the
  microphone when you next open it.
- **Links never send.** `usualbot://chat/<id>?text=` puts the text in the message box after any draft, as sharing
  does, and ignores text already there; anyone can make such a link, so it stops at the box. Text over 10,000
  characters is cut. The link formats are in the user guide; `Web/src/model/links/appLink.ts` reads them.
- **Copied links hold IDs only** (`Web/src/model/links/messageRef.ts`): the chat ID, the gateway's tag (12 hex
  digits of an unsalted SHA-256 of its normalised address) and the message's gateway row, or for a message that
  arrived live and has no row here yet, its time (matched to the nearest message within 90 s). No words, so a
  pasted link can't leak a conversation.
  - The tag doesn't hide the address: an IP address (a tailnet's has about four million) is found from it by
    trying each, which is accepted, as an address isn't a credential; the user guide says so. A random tag
    would need every device to share it, and the gateway keeps nothing for one.
  - A tag naming another gateway signed in here switches to it. One naming none opens the chat on the gateway in
    use when there's one gateway or this one lists the chat, as it may be the same gateway reached at another
    address (`localhost` on its own Mac), and otherwise says it isn't added.
  - A message that isn't there says "That message is no longer here."
- **No preview of a pasted link** in your message: the Bot receives the bare `usualbot://` text, which means
  nothing to it, and a preview would have to put words from this device's copy into a message going to the
  gateway. The link stays tappable in the chat.
- **Notifications open the chat, not the message**: the push plugin's payload carries no row, so there's nothing
  to jump to.
- **⌥Space doesn't follow links.** The panel is for writing; a link opens the main window, where the jump and its
  notice show.
- **`usualbot://new` is the ⌥Space panel on the Mac** and New Message on iPhone.
- **Quick actions show Bot names, never message text,** as they're seen on the Home Screen.
- **No Control Center controls yet.**

## A bad network

- **What's on screen stays.** A dropped link leaves every chat as it was. A strip above the message box says it's
  the copy from before once the link has been down 10 s, and the name's second line and the iPhone list's pill
  say "Connecting…" or "No network" after 1.5 s, so a quick reconnect shows nothing. A chat whose own open times
  out keeps its saved copy and tries again with backoff, rather than showing an error page.
- **A chat comes back with only what it missed:** `session.events.since` from the last numbered frame, or the
  snapshot's `last_sequence` when none came since (0 for a chat nothing happened in, which the gateway replays
  from without asking for a snapshot), then `session.resume` with `omit_messages`, so a reconnect costs a few
  frames, not the transcript. Hermes 1.0 takes each chat's place in `client.hello` and answers all of it at once.
  The gateway keeps 512 frames per session and answers `snapshot_required` past them, after a restart
  (`replay_epoch` differs) or when the session was reaped; then the chat loads in full. The missed frames are
  taken before the resume, or its snapshot's `last_sequence` would mark them seen. If the snapshot says no turn
  runs while the chat thinks one does, it reloads in full.
- **A silent socket is found in seconds.** The link pings every 5 s and closes after 15 s without an answer
  (`Web/src/gateway/link.ts`). The ping isn't answered apart from the work: the gateway takes a socket's frames
  in order and its replies share one send lock, so a ping waits behind a big reply. On a busy gateway (29
  November 2026) pings took up to 11 s and 3% passed 4 s; a 4 s limit closed healthy sockets, and each reconnect
  resent everything. So coming back to the app, or a push waking it, waits the same 15 s: with 4 s, an iPhone
  dropped a slow but healthy link six times in four minutes (30 December 2026). The cost: a link that died
  silently while the app slept takes up to 15 s to be found. Two probes keep 4 s: after the network moved, as
  the old route's socket is the likely dead one, and for what's sent from outside the app (a notification's
  answer), which iOS gives about 20 s.
- **The device's network starts things.** A network back or a move to another one reconnects at once; a move while
  online probes the socket, which may have died with the old route. iOS often tells the same network again, which
  a link that's up ignores (`networkKind` in `Web/src/lib/page.ts`). Backoff is jittered, so many devices don't
  retry in step.
- **A restarting Hermes is found within 2 s, without a storm.** Tries are at most 2 s apart for the first two
  minutes, as a restart takes about one, then at most 15 s. Only a connection that held 5 s starts that over:
  the Mac's relay opens the page's socket before it knows whether the gateway answers, and counting that as
  success had each Mac try over 330 times in one restart (2 January 2027).
- **The roster is read every 30 s,** and every 5 s while a room is on screen or at work where the gateway doesn't
  push `groups.changed`: those rooms learn of new messages only from it. `sessions.changed`, a `groups.changed`
  naming a room not listed yet, and coming back to the app bring the next read forward, never closer than 5 s to
  the last.
- **Messages written offline wait in the chat: the outbox** (`Web/src/model/chat/threadOutbox.ts`). A Bot's message
  box takes messages while the link is down or the chat is reconnecting. They're entries in the same queue as the
  gateway's, so there's one line of messages, not two: once back, each goes under the submission ID it was
  written with, starting a turn or joining the gateway's queue behind the reply. That ID is what makes resending
  safe: the gateway answers a second submit of an ID it took with the first one's receipt, so a send whose answer
  was lost, or one under way when the app quit, can be tried again.
  - **Shown at the end of the transcript, not in the queue above the box.** They haven't reached the gateway, and
    they're your next messages in order; once on the gateway's queue they move up there.
  - **Kept with the drafts, not the offline copy,** which may be cleared: a sent message is gone from the box, so
    this is its only copy. Sign-out deletes it. iOS can start the app before the phone's first unlock, when nothing
    kept can be read: that's never taken for empty and saved over.
  - **In order, always.** A message written while others wait goes behind them even online, and one the gateway
    turns down ("Not sent", with Retry, Edit and Delete) holds the ones behind it until you retry or delete it. A
    dropped link, a timeout or `runtime_draining` isn't a refusal: that message retries by itself under the same
    ID. Files sent while messages wait are refused rather than going ahead of them.
  - **Stop holds the outbox too.** A stopped reply's end would otherwise send the next waiting message at once.
    They wait, saying so, until you send something or choose Send.
  - **Commands and files don't wait.** A command does its work when sent (`/model` an hour late is a surprise), and
    files upload before their message, which needs the gateway. Both stay in the box, and the chat says why.
  - **Rooms don't hold.** A room message fans out to every member at once and starts several turns; held for an
    hour, it lands in a conversation among Bots that moved on. A failed send goes back into the box.
  - **Widgets in a chat don't either.** Offline a widget's prompt is refused at once: sent later it would answer a
    click from long before.
- **Compression is the gateway's:** Hermes turns on permessage-deflate for connections that aren't loopback, and the
  Mac's server asks for it on both its sockets.
- **iPhone off screen:** the link stays 20 s, or up to 25 s more for a reply that's running
  (`Mobile/src/outside/background.ts`).

## Gateways

- **As many as you like, one in use.** Switching was chosen over a merged list: a messenger with one live
  connection stays small, and battery and connections stay in check on iPhone. There was a cap of two; the
  developer lifted it, as only the one in use is connected. The one you leave disconnects fully; its
  sign-in, cache, drafts and sidebar stay on the device, so switching back shows it at once. Chat IDs stay bare
  (every gateway has `default`), so anything that outlives a switch is kept per gateway.
- **Notifications say which gateway sent them by an ID the device made.** Each saved gateway has a random ID that
  the device gives the usual-bot plugin with its registration; the plugin seals it into each notification and
  clear, and mixes it into the thread HMAC. A gateway often doesn't know the address you reach it by, and the ID
  reveals nothing. The relay registration, its seal key included, stays one per device. A plugin older than 0.5.0
  can't tag them, so with more than one gateway tapping one only opens the app and Settings › Notifications asks
  for the update.
- **The gateway's name is in a notification's subtitle only while more than one is saved.**
- **Leaving a gateway tells its plugin no chat is open,** or it would keep treating the last chat as being read and
  never notify about it.
- **A notification's switch is per gateway, on the device's own list:** off removes the device from that gateway's
  plugin and also silences the app's own alerts from it.
- **A setup code is the address and a name, never a sign-in** (`Web/src/model/setup/gatewaySetup.ts`, a
  `usualbot://setup` link, so the iPhone Camera opens it too). Whoever scans it signs in as usual, and the app
  asks "Add …?" first: a link anyone can make never connects on its own. The question names the host as the link
  encodes it; the link's name is anyone's choice, so it shows only below, as one plain line, and one that looks
  like an address is dropped. The address must spell out `http://` or `https://`; a public `http` one is refused
  with the typed field's words, and a home-network `http` one is warned about in the question. Hermes has nothing
  better to build on: its `pairing.*` and `/api/pairing` approve users of messaging platforms (Telegram and the
  like), not devices, and the contract has no device-code sign-in.
- **The plugin's dashboard page shows no code.** It's a hidden 4 KB tab, a QR encoder in it isn't small, and the
  Webapp setup runs with the dashboard off. The Mac's Settings › Gateway shows it.
- **The Mac reads a code from a picture, not the screen,** which would need Screen Recording.
- **Hermes Cloud machines come through a Hermes the app is already signed in to** (Hermes 1.0's `/api/cloud/*`,
  under that Hermes's default-profile Nous sign-in). The app holds no Nous sign-in of its own. A machine is saved
  as an ordinary gateway whose tokens are a machine pass with no refresh token, and which names its home gateway,
  machine and Nous account (`Web/server/cloud.ts`). The machine's Webapp takes the pass as a bearer on every
  route, `ws-ticket` included (`dashboard_auth/middleware.py`'s native bearer path), so only renewal differs: it
  asks the home for `/api/cloud/agents/{id}/token` with the current pass as `rejectedToken`, so the answer is
  always a new one. 403, 404 and 409 there, or a home no longer saved, end the machine's sign-in; anything else
  is retried like a network failure.
- **Only Add starts a machine, after a confirmation.** Listing reads Hermes's cache (which re-lists Nous, not the
  machines), and the iPhone's background check-in skips a Cloud gateway. A notification's warm-up still connects:
  the machine that sent it is awake.
- **A machine is a gateway like any other** in the list of gateways.

## Settings › Gateway (the checkup)

- **The plugin installs with `plugins.manage` per profile, not `POST /api/dashboard/agent-plugins/install`.** Both
  run Hermes's `dashboard_install_plugin` and take the same source (`_resolve_git_url` reads `owner/repo#subdir`
  and `owner/repo/subdir` alike), but the REST route installs only into the dashboard's own profile
  (`_plugin_mutation` → `_config_profile_scope(None)`), and the plugin belongs in every profile (The gateway
  plugin, above). For the same reason Update installs again rather than calling `/agent-plugins/{name}/update`.
- **The gateway restarts at once only when Hermes says so** (`restart_required`), but an install or update of the
  plugin is owed a restart anyway: Hermes 1.0.3+'s live reload of an updated plugin answered `false` and left its
  routes calling code the process didn't have (known-issues › Push notifications). The plugin's row says so, with
  a confirmed Restart, until `/settings` answers from another `process` than the install's; the plugin's own
  `restart_owed` covers an update made any other way (read from Hermes 1.0.6's `plugins_activation._go_live`). Not
  dropped for 1.0.3+ even with the plugin's fix: unproven on every Hermes the app supports (before 1.0.3 the
  update doesn't run until a restart at all).
- **A restart counts only when the gateway went down and came back, or another process answers.**
  `POST /api/gateway/restart` runs `hermes gateway restart --interrupt` in a child, which stops running replies,
  and answers 200 whatever the child then does: Hermes folds a request into a restart from the last 10 seconds,
  the child can refuse, and a container whose main process the gateway was may not come back. The app polls the
  public `/api/status` every 2 s for at most two minutes: down is no answer, or `gateway_running: false` from a
  separate dashboard. Came back after going down: restarted. Answered throughout (eight times running): restarted
  only if the plugin's `process` changed, else it says Hermes didn't restart. Nothing by the limit: it says
  Hermes hasn't come back yet; a later answer from a new process still clears the plugin's row.
- **The plugin's own restart row goes only when its `process` changed** (for a plugin older than 0.22.0, when the
  gateway went down and came back). The process is the one serving the plugin's routes: the gateway itself with
  its Webapp, but a separate `hermes dashboard` (Hermes Cloud's, the Docker image's s6 service) isn't restarted by
  this route. There `/restart` and other plugins' Restart say Hermes restarted, and the plugin's row stays until
  the dashboard restarts (read from Hermes 1.0.6's source, not run). A Hermes without the route is told to be
  restarted where it runs.
- **Failing presence reports name an update only when one waits.** A 409 from the plugin, or an owed restart, says
  to restart Hermes to finish the plugin update; three 5xx in a row (a proxy's 502 is enough) only say the plugin
  keeps failing and that a restart may fix it.
- **`/restart` runs only typed alone in a chat's message box** (`Web/src/model/chat/threadRestart.ts`), also while
  the chat is still opening or offline: the restart doesn't use its session. With replies running it says so
  first, and a second `/restart` within two minutes does it. Everything else (shared text, Shortcuts, push to
  talk, calls, the ⌥Space panel, a widget's page, notification replies) sends it as a message, and Hermes refuses
  `/restart` from there (`slash.exec`, `gateway/session_commands.py` `refusal_hint`), so nothing restarts.
- **A Hermes update is offered only when `can_apply`** (git installs) and isn't a step back (`rollback_to`). Before
  it starts, `active-work`'s count says what stops. Progress is the newest receipt, counted only when its
  `action_id` is this run's, plus the `active-work` count while Hermes waits for idle; a poll that fails reads as
  the restart. Cancel shows until then: Hermes answers 409 once files change, and the row keeps following the
  update. Once done, the check runs again with `force=true`, past Hermes's day-long cache.
- **The model row is the main Bot's** (`/api/model/info?profile=default`), with providers under the name people know.
- **A route a Hermes doesn't have hides its row.** Offline, the page and You're In say they'll check when you're
  back.
- **You're In shows once per address on a device** (`Web/src/model/firstRun.ts`), when sign-in adds a gateway that
  wasn't saved. Signing in again to a saved one doesn't show it.
- **Plugin updates and config problems need Hermes 1.0, detected per feature.** `plugins.manage` `check` (read-only;
  0.23.x answers 4017 "unknown plugins action") and `GET /api/config/issues` (0.23.x has no route). Both are asked
  of the main Bot (`default`) first; if that fails, the rows stay hidden and no other Bot is asked. Both are read
  after the rest of the checkup, at most hourly, because `check` asks each plugin's source (git `ls-remote`,
  feeds; 10 s each) and every reconnect refreshes the checkup.
- **Update All updates each listed plugin with `plugins.manage update`, not `update_all`.** `update_all` would also
  move the Usual Bot plugin off the version this app goes with, and answers only at the end. The app's own plugin
  and the two it replaced are never listed. An update answering `consent_required` or `scan_blocked` changed
  nothing; the app doesn't send `accept_capabilities` or `force` itself but offers Ask Hermes, so someone reads
  the changes or findings first. `needs_fixing` is shown as "its update address changed" (the only two cases in
  1.0's `plugins_updates.py` are an `update_url` that changed or appeared), and Hermes's own words, which name a
  terminal command, go to the main Bot instead.
- **Config problems never send by themselves.** Ask Hermes to Fix opens Ask Hermes filled in with the message, the
  hint and the Bot's name and profile.

## Built-in Tailscale (iPhone)

- **iPhone only on purpose.** TailscaleKit (`swift/` in `tailscale/libtailscale`, BSD-3) runs a userspace node
  inside the app behind a SOCKS5 loopback proxy (`Mobile/modules/tailnet`). A Mac has the Tailscale app, and would
  carry a Go framework it doesn't need. It adds about 21 MB to the iPhone app, and tsnet uploads node logs to
  Tailscale (logtail) like Tailscale's own clients.
- **It carries only tailnet addresses, and only what asks it to** (`Mobile/src/phone/tailnet.ts`).
- **Gateway sign-in is a web view inside the app** (`Mobile/src/start/signInWeb.tsx`), through the proxy when the
  address is on the tailnet, since the system's sign-in sheet loads pages outside the app. Google refuses web
  views inside apps (`disallowed_useragent`), so the app offers Safari, where you copy the address it ends on and
  bring it back; with a tailnet gateway Safari needs the Tailscale app on for that sign-in, and tokens then renew
  through the built-in device. Posing as Safari would avoid it, and Google's policy forbids it.
- **The node stops once the app lets go of the gateway in the background,** and starts on the next request: iOS cut
  a suspended node's sockets, and its UDP receivers and link monitor never recovered (DERP-only, errors in a
  loop).
- **It closes before the app sleeps.** Every stop for the background holds the app's own background time until the
  node has closed or iOS's time is up, so iOS doesn't freeze a shutdown halfway. Tailscale 1.106.3 watches a
  shutdown, and every LocalAPI call and control update, for a lock held 30 s once it has run 5 s, and aborts the
  app ("ipnlocal: watchdog timeout"); a frozen shutdown resumed with dead sockets is the suspected way in, not
  proven.
- **The framework is downloaded, not committed or built.** `Mobile/scripts/tailscale.mjs` fetches it from a
  `usual-labs/tailscalekit-build` release by the address and checksum in
  `Mobile/modules/tailnet/tailscalekit.json`. That repository's manually run workflow builds a libtailscale
  commit, zips it with libtailscale's LICENSE, attests it and publishes an immutable release; to update Tailscale,
  run it (a test run first) and copy the new address and checksum. Tailscale publishes no prebuilt TailscaleKit;
  committing it (69 MB per version) or building it in every build (Go) were rejected.
- **Signing out of Tailscale goes through LocalAPI on the loopback port,** because TailscaleKit's `logout()` isn't
  public.

## App lock

- **Off by default, behind Face ID, Touch ID or the passcode or login password.** The system handles repeated
  failures; the app adds no lockout. Every launch starts locked while it's on. Time away counts from when the app
  left the screen (iPhone), or stopped being in front or the screen slept (Mac), on a clock that counts sleep and
  ignores the wall clock. A timer locks once the time is up, so a Mac window left in view behind another app is
  covered too. Turning it off asks first. It asks by itself once per lock: Face ID's own sheet takes the app off
  the screen and back, and asking again on that return would loop after a cancel.
- **The setting is kept where a file edit can't turn it off quietly:** the Keychain on iPhone, a sealed file on the
  Mac, where one that doesn't open reads as locked. Deleting the Mac's file does turn it off.
- **No passcode, no question.** With the lock on and the passcode later removed, the app opens without asking and
  the cover says why: otherwise it would stay locked with Settings under the cover, and removing the passcode took
  the passcode anyway.
- **Only the view locks.** The link, notifications, a voice chat, a running reply and the outbox carry on. The cover
  is above everything, sheets and alerts included. Links wait for the unlock rather than open something behind the
  cover, except a share, which only sends. The menu bar's commands are off while locked. Behind the cover nothing
  counts as seen, so the open chat still notifies and isn't marked read, and Siri's voice chat waits.
- **The app switcher cover is on even with the lock off** (iPhone), before iOS takes its picture. The cost is a
  glimpse of the cover on return. With the lock off, swiping up into the switcher from a chat still shows it live:
  covering whenever the app loses focus would also flash the cover for Control Center and every banner. With the
  lock on it does cover then.
- **Mac:** the ⌥Space panel and the push-to-talk key ask before they open or listen, and the panel doesn't count as
  being away; the menu bar keeps its count but swaps "Waiting on you" for an Unlock item, as the rows name
  commands.
- **Other processes are left as they are.** Widgets hold names and states, never message text; the share sheet lists
  only names, and a gateway's go when you sign out of it. The notification extension doesn't strip text while the lock is on: it can't tell whether the device
  is unlocked, and the system's Show Previews: When Unlocked does exactly that, so Settings › Privacy points there
  and to the app's own Show previews.
- **Siri and Shortcuts:** sending and running a routine still work while locked (they show nothing back). Ask a Bot
  refuses, as Shortcuts and Siri would show the answer with nobody unlocking anything.

## Reporting a problem

- **Nothing is uploaded.** The report goes only where you send it: Share, Save on the Mac, Copy, or a prefilled
  GitHub issue opened in the browser for you to read and submit. No endpoint, and never the push relay: an upload
  would be a service holding users' diagnostics, which "private" rules out. Share comes first; GitHub second, as an
  issue is public, which the form says, along with the link itself reaching GitHub and the browser's history before
  you submit. A report too long for a link (7,000 characters) even without its events is copied, and the issue
  opens asking for it to be pasted.
- **The report is an allowlist** (`Web/src/model/report/reportRedaction.ts`). Only fields and event names it lists,
  with plain values, go in; anything it doesn't know is left out. The gateway's address becomes its kind (a
  Tailscale, local network or public address, the last shown as `hermes.example.com`). The link's own error words,
  the gateway's messages and the signed-in account stay out: they can quote the gateway or name the user. The form
  shows every line that goes.
- **A screenshot is the Mac's, and off until you include it.** It's of the app's own window, shown in the form, and
  goes as it is, chats included: nothing is blurred out of it. It can't go in a GitHub link. The iPhone's report
  has none.
- **Error codes say only the kind:** `UB-CONN-…` for the link, `UB-SIGNIN-…` for signing in, `UB-REPLY-…` for a
  failed reply, with an HTTP status where there is one. They're listed in `docs/guides/error-codes.md`, and a
  shipped code keeps its meaning.
- **Crash reports:** kept by default on the device, offered once, an allowlist like the problem report, and never
  sent. The iPhone's card on the chat list shows only when an unoffered report exists. Share hands you a file.
- **A Go crash says why (iPhone).** Built-in Tailscale's Go runtime writes the reason it aborted the app only to the
  standard error, so while crash reports are kept that goes to a file. The next launch reduces it and deletes the
  file (`Mobile/modules/phone-log/ios/GoCrash.swift`). What's kept is the kind (`panic` or `fatal error`); the
  message only when it starts with a listed one, and then only the listed text; and the crashing goroutine's
  frames as function names with their `file.go:line`. Text from the dump is never kept as words: names that are
  plain words pass any rule that takes words out.

## Counting versions

- **Both apps are counted from their update check, without a switch.** The check has to say which version is
  running. We add one to that day's total for the version and keep nothing about the device
  (`Services/updates/src/counts.js`); a version that didn't start is counted as failed. The user guide says so. Anything
  more in the check, such as the iPhone's model, would need asking first.
- **Nothing else is counted.** Feature tracking was built and taken out again before a release. If it comes back,
  it's off until someone says yes: German law asks for that before an app stores or reads anything it doesn't
  strictly need, even when it isn't personal, and Apple asks for it too (guideline 5.1.1(ii)).

## One number for every app and the plugin

- **A release has one number,** for the Mac app, the iPhone app and the plugin. The maintainer wants nothing out of
  step, the plugin above all: an older one breaks what the app shows. T3 Code does the same, and has its app bring
  every server to the app's own version.
- **Nobody types it.** `scripts/version.sh` works it out from the changelog entries of the pull requests merged since
  the last one: something Added makes a minor, anything else a patch.
- **It's settled once per commit, on GitHub, before anything is built.** `scripts/release-numbers.mjs --settle` pushes two tags
  together: `v<version>` on the commit, with the build number in its message, and, when the plugin changed,
  `plugin-v<version>`. The builds read them from the commit's tag, so two laptops make the same numbers. A
  build of a commit without one says 0.0.0 and names no plugin commit.
- **The plugin goes in within seconds when someone tapped Update** (31 December 2026), rather than after minutes of
  quiet: they're looking at the update screen (`updateWait.ts`), so nobody is about to write. Two looks must still find nothing
  running, and one more before the restart. Going to the chats puts it back to its usual pace. The version before writes down which
  plugin the gateway had, so the new one knows from its first frame whether to show that screen.
- **Releases are made on a developer's own Mac, never by GitHub** (29 December 2026). Its Macs often don't start, and a
  button there needed the signing keys, a key past the tags' ruleset and a second setup to keep working. Many pull
  requests go in one release, as often as the developers like; there's no nightly.
- **A beta is a release that only those who ask are offered, promoted later as it is** (30 December 2026). Everyone gets the very build
  that was tried, and nothing is built twice. The price, which the maintainer accepted: public versions skip numbers.
  - **Never a number such as `0.27.0-beta.1`.** Macs already out refuse one, and the plugin's check reads `0.27.0-beta.1` as newer
    than `0.27.0`, so the final plugin would never go in.
  - **Everyone sees the switch,** with its risks beside it: the app may have problems, and the plugin on the gateway may be updated.
  - **Leaving doesn't go back,** as an older version would have to open what a newer one saved. Only Stop does.
  - A separate beta app was turned down: it needs its own App IDs, push and sign-in, and wouldn't try the real way updates come.
  - Not checked on a device yet: Expo sending `channel` with both of its questions, and a promoted beta on a real iPhone and Mac.
- **`scripts/release.mjs` makes a release, and another Mac can finish what one started.**
  What's done is kept on the commit: the number as its tag, each app as a GitHub status. Run again, it does what's
  still missing. It builds in a folder of its own, so nothing unfinished in a checkout goes out.
- **An app names the exact commit of its plugin.** Taking the newest from `main` could be ahead of the app or behind
  it. The plugin's tag holds a commit on no branch with the number written into the plugin's files, because `main`
  never changes for a release. A build that isn't a release installs the newest from `main` and updates nothing by
  itself, so a test build leaves a real gateway alone.
- **A release that doesn't change the plugin keeps the last one's number and commit.** Updating it restarts Hermes,
  and sixteen releases in a row had the same plugin (v0.13.0 to v0.15.8). Its docs and tests don't count. So the two
  numbers can differ, and the app says "Up to date" instead of showing them side by side.
- **The app updates an older plugin by itself** (`Web/src/model/checkup/keepPlugin.ts`), once Hermes says nothing is
  running (`/api/hermes/update/active-work`, every reply and routine on it) for a minute and a half or more, and
  this device isn't in a call. It looks again after the install, as a restart stops whatever began meanwhile. Each
  device waits a different while, and reads the plugin again first, so two don't both start. A try that fails isn't
  repeated for a day.
- **The yes is given once and lives on the gateway:** the message Install and Update write says what follows, and
  names the app's commit, so the Bot's install pins it. Hermes lists that pin (`pinned_sha`), so every device knows. A plugin put in by hand or by an older
  app has none, and keeps its Update button. Whoever pins it by hand (`--ref`) gets updates too.
- **Never backwards.** The number is compared, not the commit: a device that lags behind leaves a newer plugin alone
  and says "Newer than this app".
- **They met at 0.24.0,** where the apps went from 0.15: no app offers a plugin with a lower number than the last,
  so a release takes the next minor above the plugin's when its own number isn't above it. 1.0.0 comes only when the
  maintainer says so, and they said not yet (28 December 2026).
- **Not on every Hermes:** `ref` and the pin are in 0.23.0 and later, but only 1.0 says what's running, across every
  Bot and routine. Before it, `/api/status` counts one gateway's replies (`active_agents`), so a restart that went by
  it could cut off another Bot's. There Update stays a button.
- **Hermes updates plugins by itself too, but skips ours:** one installed from a folder of a repository has no `.git`
  there. Its catalog would, after a review of each version by its maintainers.
- **Run for real on 28 December 2026:** Hermes 1.0.6 in Docker, 0.22.0 pinned, then 0.23.0 put in by the app's own code
  with one restart (about 30 s there). Not yet run: two devices at once.

## Not verified

What each app hasn't shown on a real device is in [mac.md](mac.md#not-verified) and
[iphone.md](iphone.md#not-verified); light mode and VoiceOver are among it in both. This is what's unverified
between the apps and a gateway: most of it is read from Hermes's source and tried only with fakes and in the demo.

- **Hermes Cloud machines:** the shape of `/api/cloud/machines` against Nous, a machine's Webapp accepting the pass for
  the socket and `/api/fs`, how long a pass lasts (`expires_in`; 300 s assumed when absent), how long Start takes
  (the app waits about three minutes), and whether a scale-to-zero machine that's `isSleeping` but `RUNNING` needs
  Start or wakes on its own when opened.
- **Phone access:** the calendar, Health and alarms have answered a real gateway. Not checked: a wake-up push answered
  in the background, `?profile=` for a Bot other than the main one, and the connector on Hermes 1.0 still speaking
  protocol 2.
- **Bringing Bots over:** that a main Bot runs `hermes migrate grok-bot --source <uploaded file> --bot <name> --yes` as
  asked, that `hermes migrate` passes `--yes` and `--bot` on to the importer, and that the profiles it makes show up
  in the roster under the importer's slug.
- **Managing Bots:** create, rename, picture and delete ran on a real gateway (Hermes `bf0203a794`), and so did renames
  by `hermes profile rename` with the chat open. Unknown: delete while that Bot is replying, whether `share_auth`
  copies sign-ins the way Hermes's desktop app expects, a room turn addressed to a deleted member, and the picture in
  Hermes's own app. `profiles.configure` for sections and pins is from the source. Setting a Bot's default model is
  left out of test runs because it changes that Bot everywhere.
- **Approvals:** removing an Always-allow rule has never reached a real gateway: the route's auth on the Webapp, a
  managed config (409) and whether `save_config` keeps the file's comments. A folder or site card has never come from
  a real sandbox; the demo makes one up.
- **Routines:** templates (the catalog, creating from one, a bad time's message), Run Now and Delete ran on a real
  gateway. Create, edit, Stop, the version thresholds, the time zone pin, a run refused for its skill, the Inbox and
  its replies have not, because each costs money or changes a real Bot. Nor has when in a run `live_execution`
  appears, or `cron.changed` for a profile that isn't the launch one.
- **Apps and connected apps:** nothing has run against a real gateway, by design, since it changes real Bots. Unknown:
  whether the app's bearer passes `_require_token` on `/auth` and `/oauth/flows` (it should, as
  `native_http_principal`), how long a real test takes, and `reload.mcp`.
- **Vault:** adding a login ran on a real gateway, from the same computer. Not `vault.unlock_prompt`, `vault.code`, a real
  password manager, a client on a remote address, or Edit on 1.0.
- **The plugin:** a profile loading it through the link (hooks, tool and routes), `toggle` with `profile` turning it on
  there, Update keeping the links, compression moving a Bot Chat to a new session, and the writing rules with models
  other than Opus 5.5.
- **Notifications:** sealed replies, muting one device and an open chat keeping others quiet ran on a real gateway
  (November 2026). Not yet: a room approval, a `/bg` task, a routine's message, Apple rotating a token, and two real
  gateways with a tagged notification opening on the other one.
- **Settings › Gateway:** the update routes, whether the Webapp takes the app's bearer on them, the receipt's `outcome`
  values and `active-work`'s shape during an update.
- **A bad network:** how often a real catch-up gets `snapshot_required`, and an iPhone moving between Wi-Fi and cellular.
- **Export:** that an older Webapp without `session.export` answers -32601 (any other refusal is shown as an error and
  Export stays), and how long a big chat takes to render.
- **Turns that fail:** failed turns, lost turns and `session.reclaimed` are read from Hermes `main` past 0.23.6
  (`tui_gateway/prompt_turn.py`, `agent/error_surface.py`). Not seen: a real provider failure, a gateway restarted
  mid-turn, and a room's `turn.failed` with `reason_code`.
- **Live activity seen only from fakes:** provider waits, compression status, `tool.progress` (MCP tools only),
  `notification.show`, `reasoning.delta`, and a helper still running when its turn ends. `process.list` on the Webapp
  for a process started in a turn this app didn't send, and that `member_activity.started_at` is Unix seconds (the
  contract says only "number").
- **Plugin cards and a Bot's live reaction:** a real plugin's card on the Webapp, and whether the Webapp sends
  `message.reaction` at all (`desktop_ui.emit` needs an emitter, which Hermes's own app's gateway installs).
- **Bot to Bot:** a live `message_agent` with the app watching both chats (that `tool.start` carries `args`, and the
  answer arriving live), a fan-out's answer, a peer gateway's Bot and how its approvals list their choices, and
  whether Bots follow the plugin's reply note.
- **Goals and the message queue** ran against a throwaway Hermes 0.23.1 with a stand-in model, from a script
  ([canonical-protocol.md](canonical-protocol.md)). Not run: the app itself, an approval or question during a goal's
  turn, a goal parked on a background process, a queued message behind an approval, Hermes's own app showing the same
  goal or queue, and `queue_full`. Quality gates and contracts (`/goal gate`, `/goal draft`) aren't shown.
- **Read state:** the routes ran on a real gateway from a script (the snapshot, a PATCH on a hidden Bot Chat, a stale
  revision's 409 and `sessions.changed`). Untested: a Mac and an iPhone clearing each other's counts, Mark as Unread
  (`unread: true`, and reading a 0 back), and whether Hermes's own app shows a hidden Bot Chat's 0 as unread.
- **A Bot's terminal:** the shell route under Hermes (`_ws_auth_ok`, the router mounting), whether live `tool.start`
  carries `args.command`, and a gateway on Linux.
- **Gateway dictation and calls:** the upload, live stream, `stt-lease`, `speak-stream`, `/speak`, `tts-lease` and their
  error texts, the unnamed ticket opening both streams, Edge through ffmpeg, a 10-minute recording, how long the first
  sentence takes, the turn thresholds on real rooms and microphones, and barge-in against echo on a device. A real
  gateway transcribing a voice note's `audio/m4a`.
- **Links to pull requests and issues** (`hermes_cli/web_routers/git.py`, `linear.py`, `github_pr_preview.py`,
  `linear_issue_preview.py`): a real gateway's answers and 404 bodies, and that a 0.23 gateway's 404 for the routes is
  recognised.
- **Posts on X:** a video, a reply, a quoted post, and X refusing or limiting the requests.
