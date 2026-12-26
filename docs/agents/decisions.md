# Usual Bot: product and gateway decisions

Why the app works the way it does, where the code can't say so. `git log` and the changelog
hold the history.

Gateway facts come from a Hermes source checkout (`81a55437f3f`, 26 September 2026) and its contract
(`apps/shared/src/gateway-contract.openrpc.json`). The app speaks the Webapp ([canonical](canonical-protocol.md))
and the dashboard socket (legacy). Confirm a call against a real gateway before building on it.

## Scope

- **The app needs iOS 26 and macOS 26,** so it can use the system's own controls and Liquid Glass
  everywhere without a second look for older systems. It also removes a launch failure on iOS 18:
  the iOS 26 SDK links WebKit's Swift library, which iOS 18 doesn't have.
- **Screens for the setup most people need, a message for the rest.** Connecting, models and
  keys, messaging apps, the plugin, updates, routines, MCP servers and making, renaming and
  deleting Bots have screens. Everything else goes to the main Bot as a message you read before it
  goes (Ask Hermes), so the app doesn't grow a screen for every Hermes setting. Device-local
  preferences belong in Usual Bot.
- **User-facing text calls them Bots,** never agents, to match New, Rename and Delete Bot, Hermes's
  own Bot Mode and Bot Chat, and the Grok-style naming of Create. "Agent" stays in code, logs,
  developer docs, Hermes's product name (Hermes Agent) and text sent to the model.
- **Two views, Simple and Advanced, and no finer switches** (the developer's call, December 2026).
  Simple, the default, is for someone who isn't a developer: what Bots say and what they need from
  you. Advanced adds how they work: tool steps and reply times, commands (in approvals, the
  background bar, the chat list, and the conversation's lines for a background command's notices),
  helpers finishing, branches, the terminal, token counts and tokens by kind. You're
  In asks once, while nothing is stored (`AppView.advancedKey`), and Settings › General changes it.
  It replaced the tool activity switch. The Vault stays a main profile row in both; Skills, Allowed
  and Machine fold under the profile's Advanced row in Simple, still reachable. Simple describes an
  approval from Hermes's label (`ApprovalPrompt.plainWords`); a label no rule knows shows as written,
  so a new Hermes rule is never hidden, only less plain. Simple has no bar for background commands
  (the developer's call, December 2026: it took room for something you rarely act on): the chat's
  name says "Working" under it (with the time on the Mac, dropped when the window is too narrow),
  and Stop is in a Running section first on the Bot's profile, shown in both views.
- Fast mode isn't built. Only a message that starts with a command runs it; a `/skill` later in the
  text is sent as written, as in the official app.

## First run

- **Welcome asks how you're starting** (I use Hermes, I'm moving, I'm new) whenever nobody is signed
  in. A gateway that asked you to sign in again, a sign-in under way, and Add Gateway open on the
  address screen instead. The choice stays in `AppModel.firstRunPath` for what follows sign-in
  (`startAfterSignIn`): moving reopens Bring Over, new shows "What should it help with?", and only
  I use Hermes (or a setup code, which leaves it `nil`) gets "You're in". One sheet after sign-in,
  not two.
- **"I'm moving" starts in Bring Over, before sign-in.** Its Hermes step's Connect and Get Hermes
  hand over to the Welcome's own screens (`requestedWelcomeStep`), so there is one address screen
  and one Get Hermes.
- **The Mac looks before asking.** `HermesProbe.thisMac` (shared by the Welcome and the connect screen's This Mac row) reads `GET /api/status` (public) on `127.0.0.1`,
  port 9120 (the Webapp) then 9119 (the dashboard), with a 2-second timeout, and counts only a body
  with a `version`. `auth_flows` containing `native_pkce` gives Connect; otherwise the card says to
  turn on Web Access, as a Hermes without a sign-in takes only its own web page. A signed-out
  Webapp hides `profiles`, so the card can't count Bots. The iPhone never probes.
- **Get Hermes signs in by itself only when Hermes becomes ready while it waits.** One ready at the
  first look waits for Connect, so Back from a sign-in you stopped doesn't start another.
- **The app can't install Hermes**: the Mac app is sandboxed and an iPhone can't run it. It links to
  Hermes's download, its installer command and its guide. "Send Me the Mac Link" shares the public
  TestFlight link, the only public Mac link the project has.

## Messages

- **PDFs go through `file.attach`**, as the official Bot Chat does. `pdf.attach` needs `pdftoppm` on
  the gateway and sends only page images. Limits are 25 MB per image (the gateway's) and 50 MB per file.
- **A video from Photos or the iPhone camera is re-encoded on the phone before it's attached**
  (`VideoPreparing`): H.264 `.mp4` at a fixed rate, 1280×720 at 2.5 Mbit/s, else 960×540 at
  1.2 Mbit/s, so its size follows from its length. The box says what fits, rounded down: "About 4
  minutes" in a chat's 50 MB, "About 1 minute" in a room's 15 MB a file. A phone's video as shot is
  several times over either limit. Every video is re-encoded, a small one too: that is what drops
  its metadata, so its location stays on the phone; photos keep theirs (the picker's Location
  option decides). Not done for Choose Files, a Mac drop or the share extension, which still send a
  video as it is, up to 50 MB.
  - **SDR Rec. 709 at 30 frames a second at most.** The reader's output settings ask for 709
    (`AVVideoColorPropertiesKey`), which makes AVFoundation convert an HDR source (HLG, PQ) itself,
    and the writer tags the file 709. A composition would do the same with more set-up and its
    own handling of rotation; the reader keeps the transform passed through to the writer. Frames
    past 30 a second are dropped, so a 60 fps clip keeps every other frame. Not seen on a phone:
    how a real HDR clip looks after it, and what Photos hands over for a slow-motion clip with
    `.current` (most likely the high-rate original, which then plays at normal speed).
  - **An export always ends, without relying on AVFoundation calling back.** A writer that fails,
    or stops asking for samples, while no track is being fed calls nothing (going to the
    background mid-encode can do this). So a check runs each second: a stopped writer or reader
    ends the export, and so do 30 s of running time with nothing appended. Running time is summed
    from the gaps between checks, each capped at 2 s, so time suspended can't end it. A real
    encoder failure is tried once more. Those endings are tried again, once the app is back if
    it was away. A clip the reader can't open or decode isn't: the box says it can't be sent.
  - **One export at a time**, the first to arrive from Photos first; the others show "Waiting".
    A room's message holds 25 MB in all, so a video's budget is what's left when its turn comes,
    and it's checked against what's attached again when it's done.
- **A long paste goes as a text file** over 3,000 characters (the threshold of Hermes's desktop
  app, `large-paste.ts`) or over 40 lines (the box shows 8). It's named as that app names one,
  `pasted_content_<stamp>.txt`, so each app shows the other's as pasted text. Hermes inlines a
  `.txt` `@file:` into the turn, or for a very long one tells the model where it is to read, so the
  Bot gets the whole text either way. The box has no paste hook on iPhone (before iOS 27), so the
  app watches the text for one change that adds a long stretch while the field has focus; text
  the app puts there itself (a draft, a prefill, dictation, an edit) is marked first so it isn't
  taken for a paste. Pastes alone that can't go as files now (offline, a reply running) go as
  their text, so they keep text's rules: wait in the outbox, or steer. A paste during an edit, or
  to a room that takes no files, stays inline.
- **A document scan is a PDF plus its text** (`Scan.pdf`, `Scan text.txt`). Hermes hands a PDF
  `@file:` to the model as a binary file to open with its tools, so the words Vision reads on the
  iPhone go beside it as text the Bot reads in the message. Pictures would reach the model
  directly but split one document into many images and hit the 25 MB image cap sooner. The Mac
  has no scan: Continuity Camera's Scan Documents is offered only to an AppKit view's own context
  menu, not to a SwiftUI menu.
- **A voice note is the recording as a file plus the Bot's own transcript in the text.** Hermes's
  Webapp passes an audio `@file:` to the model as "binary file, use your tools" (no transcription;
  `agent/context_references.py`), so the app runs the recording through
  `/api/audio/transcribe` with the chat's profile as soon as it stops, and the message ends with a
  `Voice note transcript: “…”` line before the `@file:`. That's what Hermes does for voice
  messages on Telegram and the other platforms. Unlike dictation this isn't opt-in: the audio goes
  to the gateway either way, and a note the Bot can't read would be no use. It isn't local
  dictation either: without the gateway's words the note goes as audio only, and says so. The
  app shows a `Voice note*.m4a` file as a voice note with that line as its transcript. Chats only:
  a room has no one Bot whose speech-to-text should hear it, and shows its files as tiles.
- **Gateway files load through `/api/fs/read-data-url?profile=`.** `/api/media` serves only the
  default profile's image folders.
- **Audio and video download whole through `/api/fs/download?profile=`, then play from a file.**
  `AVPlayer` can't send the bearer token, the data URL route caps at 16 MB and base64s everything,
  and the official app's `/api/files/stream` follows the file browser's rules, not a profile's.
  An `AVAssetResourceLoader` could stream with Range requests, but SSH-backed profiles stream
  without Range support, so it would need a whole-file fallback anyway. Copies live in a
  per-process temporary folder (a Mac's temporary folder is shared by every copy of the app
  running); sign-out and the next launch delete them.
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
- **Images, PDFs and Markdown files open in a viewer beside the chat or room:** a side panel on the
  Mac's right, in the profile's place (one panel at a time), and a pushed page on iPhone. The right,
  not the left: the left is the chat list, and a third column there would squeeze the chat. PDFs use
  PDFKit and Markdown the reply renderer, so nothing is added. It shows only files a conversation
  names; browsing a Bot's workspace would be a second Hermes app. PDFs download whole like audio
  and video (below), because the data URL route stops at 16 MB. The ⌥Space panel is too small for
  it: a file there opens beside its chat in the main window (`AppModel.requestedFile`).
- **Undo is `session.undo`, then `session.history`.** Editing your last message, and Try Again on
  the Bot's last reply, are undo plus an ordinary send, as the Ink TUI's `/retry` does. An edit
  keeps text and `@file:` references; images must be sent again, so Try Again is refused for a
  message that had one.
- **Editing an earlier message is `prompt.submit` with `truncate_before_row_id`** and the three
  confirm flags (`confirm_truncate`, `confirm_deep_truncate`, and `confirm_empty_truncate` for the
  chat's first message): the app has already asked. The Webapp has no such keys; see
  `canonical-protocol.md`. A message sent since the chat opened has no row ID here, so
  `session.history` is read and the row found by its words, counted from the newest that say the
  same: this device's copy holds lines the gateway's doesn't (an answer to a question, a steer).
- **Going back is one chat, cut shorter:** no branches and no plain "rewind to here". Edit already
  reaches any point, and Undo covers the last exchange without retyping. Try Again is offered only
  where the reply answers a message of yours, not a routine's result or another Bot's message.
- **The app asks before a cut only when it's more than the last exchange, or the Bot acted in it**
  (`ChatThread.RewindCost`), and says that the Bot's actions stay done. Hermes's checkpoints
  (`undo_hint`, `rollback.*`) could undo file changes; the app doesn't offer that.
- **Rooms have no edit or regenerate.** `groups.retry` reruns one member's stopped turn; Hermes has
  no call that cuts a room's transcript.
- **Reactions are display-only in Hermes.** The agent's model never sees them, and rooms have no
  reaction call.
- **A Bot's reaction paints live from `message.reaction`** (which Hermes version added it is
  unverified: it's in `main`'s contract past 0.23.6, and wasn't among what the research found new
  after 0.22.7; the Bot reacts with `react_to_message`, which the official app's Appearance switch
  turns on). The event carries the row's whole list, so it replaces what the message shows. A
  message sent since the chat opened has no row, and the Bot can aim at an earlier message
  (`messages_back`) or at a row Hermes stored as a user's (a card, a routine's result). So a
  message without a row takes the event's only when it's the newest of its role, counting those
  rows, and the only one without a row; anything else waits for the next load. A wrong row would
  aim Edit's cut and later reactions at another message. The official app guesses the newest
  without a row instead. Your own reaction by `newest_role` follows the same newest rule
  (`ThreadState.newestIndex`), so React isn't offered on a message a card came after. A reaction never
  notifies and never counts as unread: it isn't news.
- **A plugin's card (`plugin.card`, Hermes 0.23.6) shows its words, as a quiet card named for the
  plugin.** Hermes's card has `text` and an optional directive, a component the plugin's own half
  of the official app draws; the app has no plugin halves, so it shows the words, which is the
  card's fallback everywhere. The contract gives a card no buttons, so there are none, and the
  words are plain text, not Markdown. Hermes stores it as a `user` row of kind `plugin_card` whose
  text is the model's line (`[<plugin id> posted a card <ref>]`), read for the plugin's name and the
  sidebar's preview; without that kind it would read as a message of yours. A card is a note, not
  news: no notification, no unread, and it ends another Bot's folded exchange rather than joining
  it. Rooms have neither cards nor reactions: both belong to one Bot's session.
- **On the Mac the message box's mic stays beside Send when there's a draft** (December 2026). Empty, the corner is the mic alone; with text or files, Send takes the corner and the mic sits just left of it, as on iPhone. In a chat, while a reply runs, Stop has the corner whether or not there's a draft, with the mic, Queue and Send left of it; it was on a line above the box for a day, which the developer found the wrong place. Rooms keep a plain Stop for an empty box. A call starts from the Bot's profile or the menu of its name, not from the box.
- **Send while a reply runs still steers; Queue is the second button.** The official app follows
  Hermes's `display.busy_input_mode`, whose default is `interrupt` (the terminal's is `queue`).
  Following either would change what Send has always done here without anyone asking, and
  interrupting on Send loses work. So Send steers, Queue (⌥Return) queues, and there's no setting.
- **The queue is the gateway's, not the app's.** Hermes keeps one FIFO per chat and runs it with
  no app attached, which is the point on an iPhone that gets locked. So there's no queue on the
  dashboard, whose queue can't be listed or taken back: the button is hidden there, not faked.
  Attachments aren't queued (uploads are staged for the next message, not a later one).
- **Stop holds the queue.** Hermes starts the next queued message the moment a reply is
  interrupted, which reads as Stop not working (the official app parks its queue for the same
  reason). The app takes the queued messages back first and keeps them on the device, in the
  offline cache, until Resume.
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
- **The message box's Stop doesn't stop a goal.** It ends one reply, as it always has, and the
  goal carries on; the chat says so, and the button's label does while a goal works. Making it
  stop the goal too would leave no way to cut one reply short.
- **"Not running" is a state of its own.** A goal can be active with nothing running and nothing
  queued (a reply stopped before any text, a failed turn, a gateway restart: seen on the
  throwaway gateway). Showing that as working would be a lie, so it has its own words and
  Continue.
- **A goal's own turns are a line in the chat, not a message.** Hermes stores its continuation
  prompt as a user row; the app shows "Carried on with the goal" there, by the prompt's wording,
  so it also holds for the one Continue sends from here. Undo therefore goes back past them.
- **`/goal` and `/subgoal` run while a reply does**, as Hermes allows; other commands still wait.
  What they print is left out when the goal bar already shows the change. A new goal typed
  mid-reply is refused here, in the app's words, instead of with Hermes's line about `/stop`.
- **No form for setting a goal, and no editing of added criteria.** `/goal <words>` from the
  message box is the way in; criteria added with `/subgoal` show in the bar. A sheet for either
  wasn't small.
- **A goal ending by itself notifies like a background task** (the same setting), only while the
  app is connected: Hermes has no hook the usual-bot plugin could send it from.
- **Rooms have no goals.** A goal belongs to one session and its queue; a room's turns are run by
  the room.
- **Loops and heartbeats aren't shown.** They share the goal's calls and snapshot
  (`session.control`'s `loop` and `heartbeat`) and would be the same kind of bar.
- **Rooms and the ⌥Space panel don't queue.** A room message already runs as its own task per
  member beside the replies under way, so there's nothing to wait behind. The panel is for one
  message and its answer; what it sends to a busy Bot steers, as before. Offline, though, the panel
  puts a message to a Bot in that chat's outbox and says so (below).
- **Stop holds the queue on the gateway where Hermes can (1.0).** Detected by `queue_held` in its
  lists, never by version. Held rows stay editable and removable; Send Now is off for them, since
  alone it would run after the rest. A widget's prompt is taken back first, as before. A room's Stop
  (`groups.stop`) is unchanged: its params are fixed at `room_id` and `cancel_id`, and rooms have
  no queue to hold. A room's failed Stop is still a notice, without the chat's Retry bar.

- **On iPhone the bars above a chat's message box are one strip** (`ComposerBars`): the first by
  importance shows, "+N" shows the rest above it. Five stacked bars (the demo's Ops) left a few
  lines of chat. Each bar keeps its own view. The Mac keeps the stack: at the default window the
  column is wide enough for one line a bar and more than half the chat stays in sight. A room has
  at most two (connection, plan limit), so it keeps its stack. The note that files can't wait stays
  outside the strip: it's about what's in the box.
- **The iPhone conversation keeps its bottom line in place when its room changes** while you read
  above the end (the strip, the keyboard), and a fold you open under the bars scrolls into sight
  (`FoldReveal`). The Mac keeps what's at the top of its window.

## Failed turns

- **The card reads Hermes's own reason** (`message.complete`'s `error_surface`, `failure_reason`,
  `billing`, `partial`, `persisted_turn`; Hermes 0.23.0 on). A gateway that sends none gets Hermes's
  text with Try Again, as the notice was before. The card stands in for the turn's notice, which
  stays in the transcript and the cache; the card itself isn't cached, as its actions need the live
  chat.
- **One action per card,** where Hermes's desktop card has a main action and a second. Sign-in →
  Sign In Again (or Update Key for a key), out of credit → its billing page or Switch Model, a limit
  with a reset under a week away → Continue When the Limit Resets, a model that can't take it →
  Switch Model, cut off → Carry On, the rest → Try Again unless Hermes marks it not `retryable`:
  then Switch Model, or nothing for a problem on the gateway (a full disk, a certificate). A plan's
  used-up window arrives as `layer: "billing"` with a billing block, so `usage_window` and the rate
  limits are read before billing. `billing_unverified` (or the block's `unverified`) is hedged in
  the title: Hermes says it can be a content filter.
- **Sign-ins and keys stay in Hermes** (Scope). Sign In Again and Update Key open the gateway's
  Webapp at `#/settings?tab=providers` or `?tab=keys&key=<env>` in the browser. The dashboard has
  no such page, so off the Webapp the card says where and offers Try Again. A billing link opens
  only as `http(s)`: it comes from the gateway.
- **Try Again takes your message back only when Hermes says it kept it** (`persisted_turn.user_row_id`),
  then sends it the way Edit does. Otherwise it sends it again plainly: an undo there would take the
  exchange before it instead. It's offered only when the failed turn answered your last message.
- **Carry On is a plain `continue` turn,** as Hermes's desktop sends for a cut-off reply.
  `prompt.resume_queue` releases a queue a Stop held on the gateway (`hold_queue`), which the app
  never asks for, and `session.resume_progress` is about loading a chat. A reply with `partial`
  keeps its words; without it what streamed is a fragment and goes, as before. A stopped reply that
  had said something offers Carry On too, unless the turn is `paused` (whoever stopped it goes on).
- **The wait for a limit runs in the app,** not as a notification: it sends five seconds after the
  reset, once, and only while the card's limit is still the newest failure. It doesn't survive a
  relaunch.
- **A lost turn is a `pending` row with status `unknown`,** let go with `prompt.resolve_unknown` and
  the row's `execution_generation` (the session's newest when the row has none). `/discard
  <admission_id>` is the terminal's command for the same thing; the app doesn't send it. The
  dashboard has no admissions, so no card there.
- **`session.reclaimed` adds a notice and detaches;** the next roster refresh attaches again. Its
  `reason` is a word for logs and isn't shown. It's broadcast, so `AppModel.route` finds the chat by
  the payload's `session_id`.
- **A failed reply alerts** like a reply when the chat isn't on screen; Stopped doesn't.
- **Rooms** read `turn.failed`'s `reason_code` (Hermes's `bots/failure_reasons.py`) into the room's
  line and the retry card, which says when trying again won't help until it's fixed in Hermes.
  Room events carry no `error_surface`, so rooms get no Sign In Again or Switch Model.

## Inline widgets

A `::preview{file="…"}` line runs that HTML file live in the message. Hermes's desktop renderer
(`apps/desktop/src/components/assistant-ui/inline-preview-directive.tsx`) is the reference, and the
"desktop" entry of `PLATFORM_HINTS` in `agent/prompt_builder.py` is what agents are promised; both
read at Hermes `2bd378ed1b`.

- **Matches the desktop app's promises:** the theme first (`--foreground`, `--muted-foreground`,
  `--accent`, `--border`, `--card`, the system font at the chat's text size, no margins, a
  transparent background) so the page's own styles win; height follows the page live, clamped to
  120–1200 pt; width is taken once from the first report (following it shrinks pages whose parts
  are a share of the width); `height=` is only the start. A file that isn't HTML shows as a file.
- **The page is read through the same `read-data-url` route as `MEDIA:` files,** as the message's
  profile (a room reply's author), fresh each time and never kept in the media cache: the agent
  updates a widget by rewriting its file. It's read only once the message is finished, as the
  desktop app waits, because a page mid-write renders as garbage. It's read once per view: the
  transcript isn't lazy, so scrolling keeps the view and its page (one read per widget each time a
  chat opens, checked in the Simulator past the 20 s teardown), and again when a turn in its chat
  ends (Talking back, below).
- **Offline and reconnecting.** With the gateway unreachable, a widget not yet read says it loads
  when the app is connected again. The connection (`gatewayOnline`) is in its load task's key, so
  that card and a failed read both load again when it comes back. A failure while connected (say
  the agent hasn't written the file yet) can't pass by itself, so its card says why and has Try
  Again. A page already running stays as it is when the connection drops. The demo can't go
  offline, so this was checked in tests only.
- **Sandbox.** One `WKWebView` per widget, with its own non-persistent data store, loaded with no
  base URL (relative assets don't load, as in Hermes). The frame never navigates: a tapped http(s)
  or mailto link opens in the browser, as a link in a message does, and everything else is
  cancelled; no new windows, downloads, camera or microphone. The theme and size scripts run in
  their own `WKContentWorld`, and the size channel is registered only there, so the page can't see
  them or fake a size (or a tap). The page's one channel to the app is `send` (below).
- **Network is allowed.** Hermes's own preview policy keeps "any http(s) library, image, fetch,
  worker or embed" and isolates by the opaque sandbox, not a source list; agents load chart
  libraries from CDNs. The page can't reach the app, its tokens or the gateway, and what it could
  send out is what its agent wrote into it. The app already loads a reply's web images directly,
  which tells a server the same thing (the device's address).
- **Memory.** The transcript isn't lazy, so a long chat holds every widget. Only one on screen runs:
  `onScrollVisibilityChange` starts it, and 20 s after it scrolls away its web view is dismantled
  (its WebContent process goes with it) and a placeholder of the same size stands in. Scrolling back
  within 20 s keeps the page's state; after that it starts again. Not measured on a device.
- **Where a widget doesn't run:** the ⌥Space panel shows a card naming the file and saying to open
  the chat (it's small and closes as you leave it). Notifications (the app's and the usual-bot plugin's
  `plain.py`), sidebar previews, search, quotes, Read Aloud and Select Text leave the line out, and
  say "Sent a widget" when that's all a message was. The menu bar shows no messages.
- **Light and dark** come from the app's `Theme` colours, resolved for the current appearance. A
  change of appearance or text size swaps the theme's style in the running page, so it keeps its
  state. **VoiceOver** reads into the page (WebKit's own accessibility) inside an element named
  "Widget <file>".
- **Scrolling (iPhone).** The page scrolls inside its frame only when it's taller than 1200 pt or
  wider than the message; otherwise a swipe on it scrolls the chat.
- **Chats and rooms both run widgets.** Room members already run as Hermes's `gui` surface, so
  they're told about widgets. Bot Chats are created with `source: "tui"`, so Hermes doesn't tell them; the
  usual-bot plugin's chat context does (`Integrations/usual-bot/context.py`). Switching to `gui`
  would also hand agents the desktop app's own tools (`desktop_ui`, `catalog`), which the app can't
  serve.
- **Talking back.** `window.hermes.send(prompt)`, and `data-hermes-send="…"` on any clickable
  element, send the prompt as a turn with `display_kind: "hidden"`, as the desktop app does: the
  agent runs and the row is stored, but no chat shows it. The script and its channel are the only
  ones in the page's own world (it has to call them); `WidgetMessage.send` carries each call to
  `InlineWidget`, which checks it (`WidgetIntent`) and hands it to `ChatThread.sendFromWidget`.
  - **The desktop app's gate and answers.** Trimmed; over 500 characters refused, never cut; one a
    second per widget. `send()` resolves with `{ok}` or `{ok:false, error}` using only the desktop
    app's four errors (`invalid`, `too_long`, `throttled`, `undelivered`), so widgets written for it
    work; why it didn't go is in `reason` (`offline`, `busy`, `room`, `refused`) and a sentence in
    `message`. `ok` only once the gateway has accepted the prompt, so a widget says "saved" only
    when it was. The page gives up after 20 s, not the desktop's 5: our answer waits on the network.
  - **Only right after a tap, stricter than the desktop app.** A send goes only within 3 s of a
    trusted pointer down, key press or click in that widget's main frame, and each tap sends at
    most once; otherwise it's `undelivered` with `reason: "needs_tap"`. The desktop app takes a
    send from the page's script at any time. Here an accepted prompt is a turn the agent runs,
    costs money and doesn't show in the chat, and widgets load scripts from any CDN: a page, or a
    script it pulled in, could otherwise send on a timer. The tap is seen by a listener in the
    app's world (`WidgetPage.gestureScript`) that checks `isTrusted` and reports on a channel only
    that world has, so the page can neither fake nor hide it; `el.click()`, `dispatchEvent` and
    timers carry no tap. A trusted click counts because VoiceOver presses with a click alone. 3 s
    leaves room for a handler that awaits something first, and is too short to save a tap for
    later; a page that asks "Are you sure?" gets a new tap when you answer. A reloaded page starts
    with no tap. `data-hermes-send` passes, as its click follows your tap.
  - **While a reply runs, queue, never steer.** On the gateway's listener the prompt joins its queue
    (still hidden) and runs as its own turn. The desktop app steers it into the running reply; that
    mixes a click into another answer and a steer can't be marked hidden. It shows in the queue as
    "From a widget", with only Remove: nothing waits invisibly, and editing or sending it as yours
    makes no sense. Stop drops it rather than holding it, since sent after Resume it would answer a
    click from long before. The dashboard keeps no queue, so there it's refused (`busy`).
  - **Offline it's refused at once** (`offline`), not held for later, for the same reason.
  - **Not from rooms.** A room's message goes to members, and Hermes has no hidden room turn.
    `window.hermes.canSend` is false there (and anywhere but a Bot Chat's transcript) so a page can
    hide its buttons; a send is refused with `room`.
  - **The widget changing is the answer.** Agents are told to answer by rewriting the widget's file.
    The desktop app doesn't reload a widget after one (it reads the file again only when its own
    message finishes), so here every running widget in a chat reads its file again when any turn in
    that chat ends (`ChatThread.turnsEnded`), and swaps the page only if it changed, so an untouched
    widget keeps its state. One off screen or stopped is read when it runs again, so a long chat
    doesn't read every widget after every reply. A read that fails keeps the page that's showing.
  - **A file a later message shows again is the later message's.** Agents reuse one file for each
    new take, and the gateway keeps only the newest page, so reading it again turned every earlier
    widget into the newest. Once a later message (same author, so a room member's own profile)
    shows the file (`WidgetSuccession`), an earlier widget already showing keeps its page and stops
    reading; one not read yet, such as after the chat reopens, shows a card saying a newer message
    uses its file. The earlier take is gone from the gateway, so there's nothing truer to show.
  - **Its reply notifies like a typed one.** Replies often take 20 s, long enough to tap and
    leave, and an open chat already keeps every device quiet. The plugin tells a widget's prompt
    from Hermes's own hidden ones (a goal's next step, which stay quiet) by the app's `widget-`
    `submission_id` in the newest user message's `display_metadata`. This replaces the push
    plugin 0.5.1's rule that no hidden prompt's reply notified.
- **Hidden rows never show as yours.** `GatewayTurn.content` returns nothing for `hidden`, which also
  covers Hermes's onboarding opening and the official app's goal controls, which used to show as
  your messages and be what Undo and Edit took back. Legacy `session.undo` already skips them in
  Hermes (`split_user_originated_turn` counts no displayed kind but `/steer` as yours). Hermes's
  roster preview is the newest message, hidden or not (`_latest_message_preview`), so the sidebar
  shows the chat's own newest message instead when the preview is a hidden prompt it knows of.

## Rich replies

- **Diagrams and maths load their renderer from a CDN, as widgets do.** No package or bundled
  library (AGENTS.md: dependency-free). A ```mermaid block, a `$$…$$`/`\[…\]` formula, and a plain
  paragraph with `$…$`/`\(…\)` in it each draw in a `WKWebView` of the app's own page
  (`RenderedPage`), which fetches pinned Mermaid 11.4.1 or KaTeX 0.16.11 from jsDelivr only when a
  reply has one. **This is a fetch the app makes on its own**: opening a chat with such a reply tells
  jsDelivr the device's address, nothing else (the source stays in the page). The views share one
  persistent `WKWebsiteDataStore` of their own (not sign-in pages'), so WebKit's cache keeps the
  scripts and a block draws offline after the first time. The page holds the agent's words, so a
  swapped CDN file mustn't run there: the script and stylesheet carry SRI hashes computed from the
  pinned files (`RenderedPage.integrity`, changed with the versions), and a CSP lets the page load
  only those, KaTeX's fonts and `data:` images, and connect nowhere.
- **The block as written is the fallback.** It shows until the page reports it drew, and stays when
  the script can't load, the source doesn't parse (`throwOnError`, Mermaid's rejected promise), 12 s
  pass, or WebKit's page process dies. Mermaid runs `securityLevel: strict`, KaTeX `trust: false`;
  the frame never navigates and a tapped link opens in the browser.
- **Which `$` is maths.** Pandoc's rule, so prices stay text: an opening `$` with no space after,
  a closing `$` with no space before and no digit after. Code spans and `\$` are skipped. Only a
  plain paragraph is set in the page (its bold, italic, code and links carried into the HTML); a
  formula in a list item, heading, quote or table shows as written, because typesetting those
  would move them out of the native text the Mac selects across. An unclosed `$$` stays text.
- **Memory.** A block's page runs only on screen and stops 20 s after it scrolls away, leaving a
  placeholder of its height, as widgets do, in rooms and the ⌥Space panel too.
- **JSON trees** are native, parsed by the app's own reader so keys keep their written order
  (`JSONSerialization` doesn't); over 200 KB a block stays code.
- **Tables** sit on a card of their own between a reply's bubbles (December 2026, the developer's
  call: a table read cramped inside a bubble). A click on a column's header sorts by it, again
  reverses, a third time goes back to the Bot's order; numbers sort as numbers (past "~", "$" and
  thousands commas) before words, empty cells last. Copy takes the order shown and puts HTML,
  tab-separated text and Markdown on the pasteboard at once, so a spreadsheet or Notes gets a table
  and a text field gets Markdown. The sort isn't kept: it goes with the card, and the expanded view
  starts from the card's sort without handing its own back. On the Mac a card's table stretched
  to its reply's width shares the extra in proportion to its columns' widths (all of it in the
  last column read left-heavy), and a column never narrows past its longest word (nor under 90 pt):
  a table whose words don't fit scrolls sideways instead of breaking one mid-letter. iPhone's
  table widths are the owner's own pick and keep the old rules (`TableLayout.macRules`), as does
  the expanded view on both. On iPhone a table that scrolls does so as one piece; the owner tried
  a pinned first column and removed it on 25 December 2026. The widths rules are unchanged. Touch
  and hold on that card adds Copy Table and Expand to the message's menu.
- **No Sources row under a reply** (removed December 2026, the owner's call: a row of page cards
  under every searched answer took too much attention). Links are inline in the reply's text instead
  (below). What the Bot searched and read shows only as its tool rows in the Advanced view. An
  offline cache written before the removal still holds each search step's `sources`; `ToolStep`'s
  synthesized decoding ignores the key, and the next save drops it.
- **No page card for a link** (removed December 2026 with Sources, the owner's call: a reply's
  cards weighed more than its words). A link shows only in the reply's text, so a bare address
  never gets its page's title. No page is fetched for a link any
  more (the LinkPresentation lookup is gone). What still leaves the device for a message's links:
  a post on X's lookup, which goes to X, and a pull request's or issue's state, which goes to the
  Bot's own Hermes (both below). A reply's web images still load from their sites.
- **A post on X gets a card with the post** (`XPostCard`, `XPostStore`): its author, words, first
  picture, and reply and like counts. The device reads it from X's embed data
  (`cdn.syndication.twimg.com/tweet-result`, which X's embedded posts and react-tweet read), with
  no sign-in. At most three a reply, and X sees the device's address. Settings › General's **Show
  posts from X** turns them off (stored as `linkPreviews`, the old switch's key, so turning link
  previews off in an older build keeps posts off). That data is undocumented, so anything else (a
  deleted or private post, an answer that changed shape) shows no card, only the link; offline the
  card keeps waiting so it's asked again on reconnect. X answers some posts only with a
  `token`, whatever its value, so the app works it out as the embed script does. The data has no
  repost or view counts. The demo's post is made up and asks X nothing.
- **A link in a reply reads as an icon and a short label** (`InlineLink`, the owner's pick of 23
  December 2026). On the Mac a text view draws it; on iPhone the reply's `Text` does, with the
  same icon and label, and a touch and hold on a link shows that link's menu. A pull request or
  issue reads as "#128", a Linear issue as "DOC-42", a page
  as its site plus a path of words ("docs.example.com/write"), or the site alone when the path holds
  an id, a hash, a number, a file name or a query, cut in its middle past 28 characters. A Markdown
  link keeps its words. Mail, `usualbot://` and file links keep their words and get no icon. The
  label is in the words' own colour, underlined under the label only; the icon says the kind, and a
  pull request's state colours it. Nothing is fetched for a page, so a page has no title.
  - **What's copied and found is what was written.** The text view holds the icon (an attachment),
    a word joiner (so the icon never ends a line alone) and the label, with the written words on the
    whole range (`WrittenLink`). Copy, Reply's quote and Find read those (`WrittenText`), never the
    label: a selection touching a shortened link copies its address whole, and Find counts what
    `FindText` counts and marks a match inside an address on the whole link, once. A Markdown
    link's own words map one to one, so Find marks just the words it matched. ⌘C, drag and Services
    write each pasteboard type by itself (`writeSelection(to:type:)`), so every ⌘C's plain text
    is now `selectedWords` (list markers, no layout tabs), links or not. With a link in the
    selection the rich text is rebuilt as written (`writtenRichText`): each link in its own words or
    its address, linked, with the icon and the marks around a label gone, everything else as
    AppKit writes it. `attributedSubstring(forProposedRange:)` and the selection's accessibility
    text give the written words too, but which of Look Up, Translate, Share and Speech read them is
    AppKit's and not shown; Look Up's and Translate's menu titles are rewritten to the written
    words, and the icon is no attachment to Quick Look.
  - **A card says what the label hides.** After the tooltip's delay a pull request, an issue, an
    address cut short or a link with words of its own shows a card (state, title and repository;
    a page's site and full address). An address shown whole gets none. The system's link tooltip
    is off, since it said the address a second time. The card belongs to the text it came from and
    goes when that text leaves, its link changes, a key is pressed, or the window or app loses focus.
  - **Detected words are dotted, a link underlined**, at the same place and ink: dates, places,
    phone numbers and paths alike, so none beside a link reads as a stronger link.
- **A pull request's state comes from the Bot's own Hermes** (`TrackedLinkStore`). Hermes 1.0's `GET
  /api/git/github-pr` and `/api/linear/issue` answer with the profile's `GH_TOKEN`/`gh` login or
  `LINEAR_API_KEY`, so the app holds no tokens; `profile` is the chat's Bot, or in a room the member
  that wrote the reply. Nothing leaves for a third party, so no switch turns it off. Asked only once
  the words are in sight, never in the background, at most six a text; answers kept 5 minutes per
  gateway and Bot, a failure 2 minutes. Offline the icon shows without a state, and it's asked again
  on reconnect. The route's 404 says "Not Found" (FastAPI's own) where a missing pull request says
  why, so `isMissingRoute` tells them apart; that, or a page where JSON was expected, stops asking
  that gateway until sign-out. On the Mac an answer changes only the icon's symbol and colour in
  place (the icon keeps its size), so it never rebuilds the text or drops a selection; this is what
  kept the state in chips under the reply before. On iPhone the icon does the same, and the chips
  under the reply are gone. Hermes has no route for a GitHub issue, so an issue's icon stays grey: green
  would say "open" without knowing it.
- **Dates, places, phone numbers and file paths act on a tap or click** (`DetectedText`), in
  replies and your own messages, chats and rooms, the ⌥Space panel too. Found once per message
  and text, off the main actor (the data detector is slow next to drawing a row), and not while a
  reply is still coming in: the last row of a running turn waits until it's done
  (`ItemView.isWriting`). Code, links, `MEDIA:` and widget lines aren't looked in. A quiet
  underline in the words' own colour, not link blue, so a reply full of dates doesn't read as a
  page of links. On iPhone the words are a link to a private `usualbot-detected:` address, which
  the message's `openURL` catches, so the run sets its own `foregroundColor` against the reply's
  link tint (see Not verified). Longer spellings are marked first and a match must stand alone,
  so a folder doesn't take the start of a path inside it. Paths only under folders that hold files (`/Users/…`, `/home/…`, `~/…`,
  `file://…`), so routes and commands such as `/api/v1` or `/model` stay words.
- **Add to Calendar never saves on its own and asks no permission.** iPhone shows EventKitUI's
  new-event sheet, which runs outside the app since iOS 17 and needs no calendar access. macOS
  has no such sheet, and EventKit there would ask for access and add the event unseen, so the
  Mac writes an `.ics` to its temporary folder and opens it in Calendar, which asks which calendar
  to add it to. No usage string or entitlement either way.
- **Show in Finder only for a file this Mac has and the sandbox can read**; otherwise, and on
  iPhone, the path is only copied. A path in a reply usually names a file on the gateway's machine,
  so Copy Path copies it as written (a `file://` address decoded) and never expands `~` here. The
  sandbox can't read most of `/Users`, so in practice Show in Finder appears for system folders.

## Commands

- The `/` menu offers skills, quick and plugin commands, and the built-ins the official app offers
  (`commands[name].desktop` null). It leaves out what would switch, rename or split the one Bot
  Chat, and what only styles a terminal (`notInMessenger`); a Bot has one chat (One chat per Bot).
  Typed anyway, they (and their aliases) aren't sent: as a message the gateway's messaging pipeline would run them on the Bot Chat, and
  `/new` asks to confirm with an `/approve` that, from the Webapp, never reaches its prompt.
- Built-ins `command.dispatch` refuses go through `slash.exec`. `/reasoning` is handled by the app,
  because the command worker wouldn't reach the live chat.

## One chat per Bot

- **A Bot has one chat, and the app offers no way to start it over.** Usual Bot is one ongoing
  conversation with each Bot. New Chat (0.7.0) archived the Bot Chat and kept earlier chats on the
  device; the developer removed it as a mistake against that, with the earlier chats and their
  reading. The web client (`Web/`) still has it, pending a decision there.
- **Nothing special happens when a chat is started over from Hermes's own app.** Archiving the Bot
  Chat there is the user's own business: the app opens the Bot's chat the ordinary way
  (`BotChat.open`) and doesn't watch for `session.updated` with `archived`. The old sessions stay
  archived on the gateway; the app lists none of them. Files from 0.7.0 still holding the earlier
  chats' list (`Drafts`, key `earlier`) lose it at the next save, without reading it.
- **Rooms never had it.** A member's room session is per room, and the room's log is the room's.

## Model and thinking

- A pick changes one chat: `config.set` with `--session` leaves config.yaml alone. On a Bot Chat the
  gateway still records the pick, so it survives resume.
- There's no way back to the provider's default thinking level, so the menu shows "Default" with
  nothing ticked.
- **A model's own levels (Hermes 1.0).** `model.options` capabilities carry `reasoning_efforts`
  (the levels a model declares; absent means all) and `can_disable_reasoning: false` (no Off). The
  control offers only those, and every level the app sends or shows goes through
  `ReasoningLevel.nearest(in:)`, which copies Hermes's `clamp_effort`: the nearest weaker level,
  else the weakest, never Off. Read in source, not run against a 1.0 gateway; 0.23 sends neither
  field, so it gets every level as before.
- **`context_window` isn't used.** 1.0 sends it only for a Codex `-900k` variant's budget, and its
  desktop app shows it only as a chip in the picker. The context bar needs the session's own
  `context_used`, which always comes with `context_max`, so there's no gap for it to fill.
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
- **Subscription limits come from `model.options`** (`providers[].usage.windows`): Hermes asks the
  provider (for a Claude sign-in, Anthropic's `api/oauth/usage`, which Anthropic doesn't document)
  and caches the answer for 15 minutes, refreshing in the background. The first ask after a restart
  can come back without numbers, so the app asks once more ten seconds later. API keys have none.
  A chat warns from its own catalog, since it can run on another model than its Bot; rooms and
  Settings ask once per Bot's profile. Hermes doesn't say which login a profile uses, so Bots on
  one provider whose limits reset within ten minutes of each other are shown as one login, with the
  higher reading of each limit. Matching numbers exactly split one login in two: each profile's
  cached reading is taken at its own moment, so 10.2% and 10.4% can be the same week. Multi-login pools (`usage.accounts`) aren't
  shown. The warning starts at 90%, comes back at 95% and when used up, and never blocks the
  message box: the numbers can be minutes old and a fallback model may still answer.
  A chat's notice opens the same model list as a failed reply's Switch Model, under the same rule
  (`ChatThread.modelSwitchUnavailable`); where it can't, it keeps the sentence that says to
  switch. A room's has no button: its Bots have no one model to switch.
- **Rooms have no row of their own.** A member's room turns run in a `bot_room` session in that
  member's profile, so they're in its Bot's numbers and can't be told apart in the report.
- **No per-chat split.** The report has none; `/api/sessions` rows carry lifetime totals per session
  but not by day, so a "by chat" list would disagree with the period. The chat keeps its own meter.

## What powers Hermes (Settings › Model)

- **It's the main profile's,** through the Webapp's own routes with no `profile`: `/api/model/info`
  and `/options`, `POST /api/model/set {scope: main}`, `/api/providers/oauth*`, `/api/env`,
  `/api/providers/validate` and `/api/providers/custom-endpoints`. Hermes copies the model and keys
  into a profile when it's made (`profile_provision.py`, `mirror_credentials`) and never follows
  the main one later, so the confirmation says "your main Bot and new Bots". Sign-ins are shared
  with Bots made here (`share_auth`), keys aren't: the failure card opens the page for Sign In Again
  from any chat, but for Update Key only from the main Bot's.
- **A key is checked before it's saved, and never read back.** Validate's "couldn't reach the
  provider" (`reachable: false`) refuses too, though Hermes would let a client save with a warning.
  `/api/env`'s `redacted_value` and a custom endpoint's `api_key_preview` aren't decoded;
  `/api/env/reveal` isn't used. To change a key you remove it and add the new one.
- **Only what the app can finish is listed.** Accounts whose flow is `external` (Anthropic, Claude
  Code: Hermes refuses an in-app sign-in for them) show only once signed in. A `pkce` sign-in
  returns to a loopback listener on the Hermes machine, so on another device the page takes the
  pasted code or address (`/submit`).
- **Each part hides on its own** when its route answers 404; a 404 from `/api/model/info` hides the
  row. Adding your own server is left for later (`POST /api/providers/custom-endpoints` and its
  validate exist).
- **Not verified against a gateway:** all of it was read from Hermes `main` and run against fakes
  and the demo only, including the device-code and PKCE sign-ins and Sign Out's
  `_require_token` with the app's native bearer.
- **The free model (Hermes 1.0) is offered, never claimed.** Hermes claims Nous's free trial
  only for its own Desktop app on that computer or a person at `hermes setup`
  (`welcome_trial._CLAIM_SURFACES`, `on_local_desktop_backend`), so from Usual Bot
  `free_tier.status` reads `enabled: false` until it's claimed there, and `free_tier.provision`
  would do nothing: it isn't called. The app shows the free model when `available` is true, sets
  it as Desktop does (`POST /api/model/set {provider: "nous", model: "nous/welcome"}`), and reads
  "in use" from `setup.runtime_check.free_tier_route` or the default matching it. A required
  browser check (`challenge.required`) opens in the device's browser; the app doesn't report
  `free_tier.challenge_result` because it can't see the page's outcome (Hermes polls the service
  itself). An optional check is never opened, as in Desktop. The limits line has no number:
  Hermes gives none. Read in the v1.0.0 source only; not run against a 1.0 gateway.

## Side questions and background tasks

- The gateway tears a session down 20 s after its last client leaves (`ws_orphan_reap_grace_s`),
  with its event buffer. Side answers aren't stored anywhere. Background tasks store their
  conversation as a session whose ID is the task ID.
- So recovery replays with `session.events.since` when it's the same live session and gateway
  process. Otherwise waiting side questions are marked lost, and each waiting task is looked up
  every 20 s in its stored session.
- Answers can beat the reply carrying their task ID: side answers match by question, background
  results by the oldest task still waiting.
- Turns Hermes starts itself (a process or subagent finishing, an internal notification) are stored
  as user rows so the model reads them. `GatewayTurn` shows them by `display_kind`, and by wording
  for untyped rows. An unknown kind stays a message, so nothing you wrote can disappear. A live card
  on `message.start` is handled but hasn't been seen on a real gateway.
- **A Bot's work for another Bot folds into one line in its chat.** Hermes runs another Bot's
  message (`message_agent`, `tools/bot_mode_dm.py`) as a turn in the recipient's one Bot Chat, and
  that turn's final reply goes back to the sender. Shown as messages, it read as the recipient
  writing to you. So `BotExchange` folds the message and everything up to the next turn into
  "Talked with CMO · 14 steps", collapsed even while it runs ("Working for CMO…"). Its reply
  doesn't count as unread or alert, and the sidebar says "Talked with CMO". Cards it raises
  still show after it, and still notify. In the asking Bot's chat, a `message_agent` call is its own
  line ("Asked Forge · waiting", "Told Scribe" for a note) and the background process that brings
  the answer is "Forge answered", read from the runner's JSON line. Hermes has no hidden channel
  for Bots and gives the message no author field, so both sides go by its wording. The developer
  chose folding over upstream changes (November 2026). Rooms are untouched: Hermes delivers these
  only into Bot Chats.
- **A turn started on another device gets its message when it ends.** `message.start` doesn't carry
  the prompt, so a watching device has only the reply until then. Hermes's Desktop also reads it back
  (`owner_forward.py`), and the turn is stored before `message.complete`. Only the message is put in,
  as a reload would scroll you to the end. A turn that failed or stopped isn't looked up, and a steer
  from another device still isn't shown.
- Background results aren't in the gateway's history, so the app keeps them apart and puts them back
  by time whenever the transcript is rebuilt. There's no cancel, because the gateway has no call for it.

## Voice

- **On iPhone a voice call carries on while the phone is locked or another app is in front**
  (`UIBackgroundModes` `audio`). The Mac still ends a call when the app goes to the background.
  Dictation, including gateway dictation, still stops when Usual Bot leaves the screen and keeps
  the words (gateway dictation transcribes what it recorded). Media playback and read aloud stop
  then too, as they did when iOS silenced them. There are no Lock Screen controls, Live Activity,
  Now Playing entry or CallKit: the system's microphone indicator is the visible sign. A forgotten
  call ends itself after 5 minutes of silence (`CallSession`): no words the call took in, the Bot
  not speaking, and no reply being worked on or played. Sound with no words does not restart it.
  The count lives on the session so it still fires with the tray gone. GPT-Live is kept going the same way; if the
  page reports its microphone muted or the session closed, the call ends with a sentence. A call
  that can't carry on (the microphone giving up, recognition failing while away) ends with "The
  call ended: the microphone stopped while the phone was locked." Interruptions (a phone call,
  Siri) still only log and let the existing watch restart the engine or end the call.
- **Dictation uses `SFSpeechRecognizer`,** not `SpeechAnalyzer`, which needs its language assets
  downloaded first. The original reason, a second code path for macOS 15 / iOS 18, went with the
  move to macOS 26 and iOS 26, so this is open to revisit.
- **GPT-Live runs in WebKit** (a hidden web view, `live-call.html`), so the app keeps no third-party
  dependency. The app, not the page, exchanges the SDP offer, so neither the sign-in nor the OpenAI
  key reaches the page.
- Choosing GPT-Live where the gateway can't run it shows the gateway's reason rather than falling back.
  Readiness comes from the status route's `engines["gpt-live"]` (the top level describes only the
  Bot's mode), so a Bot in `chained` mode still runs GPT-Live when you choose it.
- **The call page speaks the dialect the session answer names** (`protocol`). A ChatGPT
  subscription's call speaks openai/codex's `frameless_bidi` and refuses every `session.*.append`;
  `live-wire.js` is a port of Hermes's `voice-live-wire.ts`, kept as one file so a Hermes change
  is easy to follow. Unlike Hermes's app, an unknown value ends the call with "update Usual Bot"
  rather than opening it as the Live API.
- **The greeting waits for `session.started`**, as Hermes does. Not verified: whether a frameless
  call sends it, so there the open data channel counts as the start 2 s after it opens.
- **A GPT-Live call never sits silent.** An error before words have come back ends the call only
  when it is a sign-in error or a limit error; a refused request, and any other error, is traced
  and the call goes on. Hermes's own client ends a call on none of them. After words, errors are
  only traced, as Hermes and the Live API carry on (a finished hand-off's late append is refused
  on calls that work). With no words and no voice back 12 s after the later of the greeting and
  your first speech (five 100 ms frames above about -30 dBFS RMS, so room noise doesn't count),
  the call ends with "isn't answering". The Bot's voice counts once the track plays: half a
  second over the floor the dots use for it speaking, so a voice whose transcripts don't decode
  isn't cut. It stops only the watchdog; a refused request or another error that isn't sign-in
  or a limit no longer ends the call before words.
- **The voice is muted until the session shows it's live:** `session.started`, or words or a
  hand-off from the call, and again at hang-up. A frameless channel opening isn't enough: the
  owner's subscription call opened and played only steady static. The cost is possibly the first
  word of a frameless greeting, since its transcript arrives with the speech, not before. This
  hides static on the voice's track; it can't hide static from the output route itself (a
  Bluetooth headset in its hands-free profile).
- **A call traces its connection, never its words** (`live.session`, `live.state`, `live.event`,
  `live.stats`, `live.error`): nobody has run the page against a real call, so the first one's
  codec, packet and level numbers are the evidence for what the voice's track carried. Only the
  first frame of each type is a `live.event` line, with counts of all of them on `live.stats`: a
  line per frame filled `Trace`'s 400-line ring during a call.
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
  final words, as Hermes's own app does. The recording is always made on the device, as 16 kHz
  AAC (`.m4a`, about 8 times smaller than WAV; faster-whisper and the cloud providers take it,
  and a `local_command` provider needs ffmpeg on the gateway).
- **A gateway failure never falls back to the device.** The box says why and keeps the
  recording, with **Try Again** on both platforms where a second try can work (`canTryAgain`: not
  a recording too long or unreadable, which would fail the same way): it sends the recording to
  the gateway once more (`transcribeAgain`; the second `transcript()` finds the stream already
  over and uploads the file, which only `close` deletes). The box's Use On-device went in
  December 2026: you chose where your voice goes, and Try Again is the way on. Calls keep theirs. "STT is disabled" and "No STT provider" are reworded; FastAPI's
  bare `Not Found` means a Hermes without the route.
- **A gateway that can't stream says so before any words** (`TranscriptionStream`'s
  `cantStream`: its `error` frame, or a socket that won't open), so the iPhone box can say the
  words come after Stop rather than sit empty. A recording stops by itself after 10 minutes.
  Leaving the conversation lets its words finish into that conversation's draft; a failure then
  is dropped.
- The stream opens with the ordinary `/api/auth/ws-ticket` ticket, not the Webapp's named
  `/api/webapp/socket-ticket` one: Hermes accepts an unnamed ticket for every socket but the host
  terminal (source finding). If it's refused, the recording is uploaded.
- **Gateway calls are chosen, never automatic.** Automatic follows `voice.voice_chat_mode` only
  to GPT-Live. Hermes's `chained` mode stays On-device, for the reason dictation is opt-in: Gateway
  sends your voice off the device and both providers may bill. Settings › Voice holds one gateway
  voice for every Bot and writes `tts.provider` with that provider's voice; changing the provider
  stays `hermes setup tts`. Neither speech route takes voice or language. Speed is applied on the
  device, with a time-pitch node on the gateway voice. The Apple voice stays on the device, as
  Device voice. The app never writes `voice.voice_chat_mode` or `voice.gpt_live.voice`.
- **On-device and Gateway calls mark each new turn `voice_turn: true`,** as Hermes's own app does
  for its chained voice chat (GPT-Live hand-offs stay `surface: voice-live`, which Hermes says
  isn't a voice turn). From Hermes 1.0.3 the model's copy of the message gets Hermes's note
  asking for one to three short, plain sentences, plus the profile's `voice.instructions`;
  `voice.concise_responses: false` turns it off. The turn also runs on `auxiliary.voice_chat`,
  which by default keeps the Bot's model with reasoning off. Nothing is stored: the note rides the
  message's `api_content`, so the chat keeps your words (source finding, not run). Before 1.0.3
  only the route changes. Words that land mid-reply steer it as typed: Hermes's spoken steer
  (`voice_aside`) isn't sent. The note asks the model to say details are in the chat, which a
  spoken reply may not hold; Hermes's app does the same.
- **A call is a tray on the message box** (December 2026, the owner's mockups), on the Mac and
  iPhone alike; iPhone's bar over the chat is gone. The box's own glass grows a band as tall as
  its one-line row (44 pt on the Mac, 46 on iPhone, following the box's buttons) and a hairline
  above its row. The tray has no transcript: your words show once your turn is sent, not while
  they're recognised. Its row never asks for more than the box's width (`CallBarRow`); squeezed,
  the bars give way to three, then the picture, then the time to its digits, and the three
  buttons stay whole.
  - Mac: the chat's bottom room follows the growth on every frame (`Reveal` is an animatable
    `Layout`, so the measured composer height changes per frame, not once), so the newest message
    keeps its gap to the tray. What grows is clipped to the box and fades in place; it stays in
    the layout while its content comes and goes (`RevealSlot`), because a removed child has no
    height to shrink from. Its settings are an opaque panel over the box, 444 pt wide, right edge
    on the tray's, with an arrow on the gear: glass let the chat show through, and a system
    popover centres on its arrow and ran past the window's edge. The footer keeps its glass
    pop-ups. A narrow window's box is narrower than the settings, so while they show the chat
    lies over the sidebar, which is otherwise over it (`TrayPopUpShown`). Speed is a slider;
    Engine is last.
  - iPhone: the tray's room comes and goes in one step, and a chat at its end moves up with it
    in the same frame, once the scroll view has the inset (`TrayAbove`, `grows: false`; UsualUI's
    known issues): grown a frame at a time, as the old bar's room was
    once, the chat at its end jumped on single frames (#256). The tray fades in where it will
    stay and goes at once with its room, so it never shows outside the box. Its settings are a
    sheet sized to the content ("Call Settings", ✕): a pop-up over the box would cover the chat
    on a phone, and the call goes on under the sheet.
  Its buttons' tooltips go over the box's top, as the box's others do, each over its own button.
  When the tray comes or goes, the box and the bars over it slide under a pointer left still: for
  the slide and one double-click's time, one plain left press at that point is dropped with its
  mouse-up, and the control's tooltip waits (`PointerHold`); a drag from it past 3 pt gets the press
  back (AppKit calls a click's slight movement a drag, which stays dropped), and anything else goes through and ends the hold. The call's time belongs to the call
  (`CallSession`'s `CallClock`), from when it first comes up, without the time it spent failed,
  so switching engines doesn't restart it. Every engine change and the hang-up raise one
  generation: whatever comes back from a wait on the gateway to find it raised ends the engine it
  made, so only the newest is ever on, and none after a hang-up.
- **A call that came up leaves a local `Voice call · m:ss` row in its own chat,** however it ends,
  written through the call's own thread, since a chat switch ends it after the pane has moved
  on. It's in at once: during a reply, before the turn's rows, after your words, so it can't cut
  the reply in two (waiting for the reply's end lost it behind a long one). Just in, it grows as
  the tray goes, which gives up as much room, so the chat above stays put; its gap in the
  transcript stack grows with it (`growsIn`), or the gap alone moved the chat 12 pt at once. It isn't news (no New
  messages, unread or notification), and is put back on a reload after the nearest row the
  gateway's history has, past Stopped lines, notices and the app's other rows. It isn't the
  gateway's, so another device doesn't see it. On iPhone it comes whole, in the step the tray's
  room goes in, so the chat glides once.
- **The device decides when your turn ends,** after 1.1 s of quiet on the microphone
  (`TurnDetector`). A gateway that can't stream sends no words until the end, so its words only
  keep a turn open. Each turn streams to `transcribe-stream` and, without final words, uploads as
  16 kHz WAV (a turn is short, so it skips the AAC encoder).
- **The reply is spoken over `/api/audio/speak-stream`,** one socket per reply, fed the sentences
  `SpokenReply` picks as the reply streams, so speech starts with the first sentence. Its
  `fallback` frame, or a socket that won't open, sends each sentence to `POST /api/audio/speak`
  instead, as Hermes's own app does. Talking over the Bot for 0.4 s cuts it off, only with echo
  cancellation; without it the call takes turns. A gateway failure ends the call with the reason
  and **Use On-device**, which carries on this call without changing the setting.
- **Push-to-talk is dictation that sends, and so is Send while dictating.** Both go through
  `Dictation.sendOnceHeard` (On-device or Gateway, as Settings › Voice says): stop, wait for the
  last words (`stop(then:)`: the recognizer's final result, or 2 s; the gateway's transcript),
  then send once. Meanwhile it's `transcribing` with a spinner in the mic's place, Send is held
  down and ✕ still cancels. Send is on while dictating even with an empty box, since the words
  are coming; nothing heard sends nothing. Nothing falls back on failure; the reason shows and
  nothing is sent. Return and Queue follow Send. One exception, decided December 2026: On-device
  Send with words already shown sends the box at once, as before, and drops the recognizer's
  late words, because their wait is unmeasured and can reach 2 s. This replaced two taps, Stop
  then Send, which read as a disabled Stop beside a Send that looked on. Rooms are allowed, on both iPhone and
  Mac: a room takes speech as it takes typing, heard by the gateway's own profile.
- **Dictation in the box follows Grok's** (December 2026). On the Mac it stays on the box's one
  row (`dictationBar` false, `DictationStatus`): ✕ in `+`'s place, the words in ink in the field
  where you type, and the time · 60 pt of bars · Stop · Send at the right; words past one line grow the box as typing does (`hasWrapped`), the bars
  still beside Stop, as the Mac has no wide waveform any more. After a take that did not start
  wrapped, the draft's own lines decide the layout. Pressing ✕ then gives back the one-line box.
  The field keeps 120 pt
  (`ComposerLayout.minTextWidth`): short of it the bars go, then the time. The Mac keeps the
  field's focus and caret, so typing still stops a take. ✕ and Stop are on `Theme.takeButton`
  there (#666666 dark, 5.0:1 for ink), as the idle fill read as off (2.9:1). On iPhone (`DictationBar`,
  `MessageBox.dictationBar`) a tap on the mic puts the keys away, so the words and
  the row have the screen, and Stop brings them back once the words are in, to edit. Send and ✕
  leave them down. ✕ stands alone at the left, where `+` was, and Stop sits where the mic was:
  no button moves, and the control that loses your words isn't next to Stop. The box keeps the
  field's one line from the tap, empty until words come, so neither the keys going down nor the
  first words change its height: as a bare row it grew mid-way through the keys' move, and its
  top jumped up against them. While you dictate the iPhone draws the words over the field, ink
  with only the newest chunk grey for 0.4 s, because the field is untouchable then; the Mac
  keeps the field's own text in ink, as two runs would fight typing, the caret and IME. The first
  three tap takes say Stop edits and ✕ discards. No control in the row fades: each
  changes at once, whatever animation the box, the keys and the words are in, and the row stays
  on the box's bottom edge. The keys going down and Stop with the keys up animate, with the keys.
  Send, ✕ and the start of Try Again are instant, in one frame: their height
  couldn't animate without steps or the row moving, and instant is fine where half animated
  isn't. After ✕ and Send the conversation above lands with the box, in the same frame
  (`boxResizesAtOnce`, `afterSend`). Try Again's words landing animate in one move, with the
  limit banner above the box. Measuring it, a detector of the box's top read the banner's for
  two or three frames, as the gap between them narrows mid-move, and showed it as a 49 pt
  overshoot that the frames don't have (iOS 27.2 Simulator, December 2026). Outside
  a take the row's controls come and go as on `main` (`TakeSwap`). ✕ and Stop are on the idle buttons' circle, so `+` turning into ✕ changes only
  the glyph. Live words are upright, not italic: SF Arabic has no italic, and
  italic measures differently, so lines would re-wrap as they turn editable. No swipes to send or
  cancel. Push-to-talk leaves the keys as they are, as their move would take the mic from under
  the finger: up stays up, down stays down, and after the hold they are as they were. While the
  finger is down the bar says what letting go does, and ✕ and Send keep their places unseen.
- **The Mac's push-to-talk key is a modifier held alone,** watched with a listen-only
  `CGEventTap` (`HoldKey`), because Carbon hot keys need a non-modifier key. That needs Input
  Monitoring, not Accessibility (which a sandboxed app can't use for this), asked for only when a
  key is chosen. The tap never alters or swallows events, so Esc, another key or a click while the
  key is down cancels while it listens (not once a message is on its way), keeping the key usable
  in shortcuts; holding under 0.2 s (0.4 s for Right ⌥, held before letters on many layouts) is a
  tap, and the microphone stays off. It never arms under Secure Event Input: a password field may
  keep the cancelling key from the tap. A call or message-box dictation refuses it, and a
  Settings pick that's gone is a problem, not a fallback to another Bot. Right-hand keys only, so Left ⌥/⌘/⌃ keep working as before.
- **Read-aloud for push-to-talk is opt-in,** per Mac, for chats; a room's several replies aren't
  read.
- **Rooms have no calls,** with any engine. If they get them, they use the gateway's own profile,
  as dictation does.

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
  beside messages headed "UX Bot Renamed"). `AppModel` hands rooms the sidebar's names
  (`RoomState.useNames`), and a room builds what it shows again from its log when one changes,
  since its notices are text. A Bot's own words keep the `@handle` it wrote: that's what you type to
  reach it.
- **Files go up first, then the message names them.** `groups.attachment.upload` (Hermes 0.22.7)
  stores one file and returns its manifest entry; `groups.send`'s payload lists the entries under
  `attachments`, exactly the five fields (`attachment_id`, `kind`, `name`, `size`, `mime`), or the
  gateway refuses it. Files come back by message event and attachment ID
  (`groups.attachment.download`), not by path: members are other profiles, maybe on other machines.
  Both show only where `groups.capabilities.methods` lists both. The gateway checks the bytes (an
  `image` must sniff as its MIME, a `pdf` as a PDF, a `text/*` as UTF-8), so `RoomUpload` sniffs
  the same way and sends anything that doesn't match as `application/octet-stream`. Limits are
  Hermes's: 8 files, 15 MB each, 25 MB a message, said before anything goes up. Downloads of 4 MB
  or less are kept in memory for the run (a larger one is fetched each time it's opened); files you
  sent are kept from the moment they're sent. A download comes back as base64 in one WebSocket
  frame, about 20 MB for a 15 MB file, so the socket takes frames up to 32 MiB: a frame over the
  limit fails the receive and drops the link. Uploads and downloads get a chat upload's time
  (30 s plus 1 s per 100 KB). Each file keeps its `upload_id` until its message goes, so sending
  again files over the first try: every new ID is a copy the gateway keeps, unattached, for an
  hour against the room's 100 MB. Source finding; not run against a gateway. The ⌥Space panel sends
  files only as pictures from the screen (below) and long pastes.
- **What a reply answers is inferred.** Hermes logs no reply-to: a member's message carries its
  `discussion_event_id` and `round_index`. A first-round reply answers the discussion's message; a
  later round answers the newest reply of the round before that @mentioned the member (what put it
  in the round), else the discussion's message (`RoomReplies`). The quote shows only when something
  other than another answer to the same message came between, so a run of replies to your question
  carries none. The jump reuses search's (`ConversationScroll`'s `jump`).
- **A member's colour is its Bot's avatar colour,** made readable on each pane (darkened for light,
  lightened for dark; `MemberColor`), so the name over a reply, the quote and the member list match
  the face beside it. Two Bots can share a colour (the palette has six); the name still tells them
  apart.
- **Members change only through `groups.members.update`** (Hermes `main` after 0.23.6), offered
  only where `groups.capabilities.methods` lists it. Hermes takes it only while the room is idle and
  at the `expected_revision` read from `groups.state`, so Change Members is off while anything runs
  or waits, and says why. The rows sent are the ones `groups.state` listed, cut to the fields the
  gateway takes back: a member on another gateway has a peer target this app can't make, and stays.
  A Bot coming back reuses its old member ID and handle, from the log's `room.members_changed`
  `previous_members`, which also name the Bots that left on their old messages. The lead can't be
  removed in the sheet: Hermes refuses it, and the official app asks to change the lead first.
  The sheet lists the Bots in `groups.capabilities.seatable_profiles` (every Bot where it isn't
  given), plus the members; a member it doesn't list, such as one whose Bot is gone from this
  device, stays and the sheet says so. A change of members ends the discussion before it for good,
  so Continue goes with it (from the review; not in the Hermes source on this Mac, which predates
  the call). The capabilities are cached per link (a weak reference, as a new channel can take an
  old one's address); only method-not-found is cached as "none", so `runtime_draining` is asked
  again.
- **`groups.changed` replaces polling where the room says it's pushed** (`change_events` in
  `groups.state`, Hermes 0.23.3). A forwarding backend strips that key, because the owner's pushes
  don't reach its clients, so its rooms keep the 2 s poll. With it, the event syncs the rooms it
  names (all at work or on screen when it names none), the open room polls every 30 s as a
  backstop, and the roster stops reading fast for those rooms. A sync asked for while one runs
  reads once more when it ends, so a change told mid-read isn't missed. Source finding; not run
  against a gateway.
- **No live activity in rooms.** Members run on hidden sessions, so no tool or helper events reach a
  client; rooms keep "X is replying…" from `driver_status.member_activity`. Members' helpers can't
  be listed, stopped or steered either: `subagent.*` calls need the session that owns them, and the
  room's driver owns members' sessions, not this app.
- **On the dashboard, Dismiss is `groups.stop`.** `groups.discard` isn't on its method table, and a
  retryable task blocks the room (`driver_status.blocked`). `groups.stop` cancels every stoppable task
  in the room, retryable ones included (`_STOPPABLE_STATUSES` in Hermes's `hosted_room_service.py`),
  so it's a real dismissal, not a local hide. It also stops other members' turns, and the retry card
  says so while any are running, waiting or stopped. Source finding; not run against a gateway.
- **Whose retry it is is a guess.** A `retry` action carries only `task_id`. The card names the member
  who left `member_activity` as the retry appeared, and only when exactly one did; otherwise it says
  "A reply". The guess isn't cached, so after a relaunch the card is unnamed.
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
- **"X is picking who answers…" is worked out from the log.** The lead's routing turn shows in
  `member_activity` as an ordinary running turn, so `RoomState.choosingLead` applies Hermes's rule
  to the newest message until its `room.assignment` lands. `auto` shows nothing while it picks:
  the room isn't `working` during the router's call.
- **Continue is for the newest message only.** `groups.continue` reopens a discussion paused at
  its cap (`room.activity` `bounded`), up to `max_continues` times. Hermes would take one past a
  later message in another thread; the app shows one conversation, so a later message or a stop
  ends the offer. The card isn't shown beside a retry or an approval, and isn't a needs-you state.
  **Leave It** hides it on this device until the app restarts: Hermes has no call to decline one.
- **"Delete" is `groups.disband`,** which stops the room and then tombstones it. A room list read
  before an edit landed is thrown away (`roomEdits`), or it would bring the room or its old name back.

## Live activity

- **Nothing here is cached.** `ThreadState` leaves `live` and its keyed notices out of `CodingKeys`.
- **A to-do list lasts as long as its turn.** Resume sends `todo_state` for a finished chat too, and an
  unfinished list from a turn that's over is stale, so it's only restored while running. The revision
  survives the turn: snapshots can arrive out of order.
- **Helpers can outlive a turn.** `delegate_task` may run in the background: the turn completes while
  `subagent.*` keeps coming, and Hermes starts a follow-up turn when it ends. So helpers are followed
  with no turn running. A turn that's stopped or fails takes its helpers with it, or a helper whose
  `subagent.complete` never comes would stay listed.
- **A chat reads `subagent.list` when it attaches, and that call decides the helper controls.**
  Events only tell what happens after the attach, so helpers already running would show only once
  they next did something. A gateway that answers it gets Stop (`subagent.interrupt`), a message to
  one helper (`subagent.steer`) and its recent output (`subagent.tail`, read every 4 s only while
  the helper is open); one that refuses it (a gateway older than the call) shows the lines alone.
  The dashboard answers it too (`tui_gateway/methods_subagents.py`).
  A helper with no `subagent_id` has no controls either. All four take `profile`. The list drops a
  running helper it doesn't name only when this app heard of it before asking, so one that started
  meanwhile isn't lost. Contract from v0.22.7 source; not run against a gateway.
- **`delegation.status` and `subagent.roster` aren't used.** The first spans every chat of the
  profile and carries the pause flag that Pause a Bot owns; `subagent.list` already gives one
  chat's helpers. The second counts without attaching, but every Bot Chat is attached
  (`attachChats`), so the sidebar's "2 helpers working" comes from each chat's own list, and
  Hermes answers the roster from an older handler, not the canonical owner.
- **A Stop that finds nothing reads the list again.** `subagent.list` reaches more helpers than
  Stop, Steer and the output can: it follows the chat's lineage, and lists helpers of an evicted
  agent or a compressed chat (`gateway/session_ancillary.py`), while the controls need the exact live
  session, which a reattach (a new live ID on the dashboard) or a compression changes. So
  `found: false` keeps the helper and asks again: one still listed stays, with a notice that it
  can't be stopped from this chat; one gone has ended unseen and goes. Steer and the output fail
  the same way for such a helper, as "may be finishing" and "Nothing written yet".
- **Stopping the reply keeps its running helpers as Stopped** in the fold: Hermes stops them with it.
- **Branches come from `session.worktrees` (Hermes 1.0), read on attach, on `subagent.start` and
  `subagent.complete`, and on `message.complete`.** Hermes has no event for a lane entering a
  checkout, and the desktop app's 10 s poll would cost a call per chat every 10 s. Reads 400 ms
  apart fold into one, so a fan-out costs one. `-32601` (0.23.x) stops the reads until the next
  attach, and the bar never shows. One row per folder, with every lane that worked there; the bar
  shows from two folders on, as the desktop's chip does, since one is just where the chat runs.
  Desktop's PR state and its "a subagent lists under the last folder it reached" folding are left
  out. Rooms don't show branches: a room's turns run in each member's own session, and the room
  has no composer bar for one member's work. Contract from v1.0.0 source; not run against a gateway.
- **A steer shows as "You told it: …" until the helper ends.** `queued` isn't delivered: a helper
  past its last tool batch misses it, and Hermes says so only to the Bot. `rejected` adds a notice.
- **`reasoning.available` is ignored.** With no reasoning, Hermes sends the reply's own text through
  it. Only `reasoning.delta` counts, and that needs `show_reasoning` on.
- **A step fails the way the gateway counts it, and only live.** `tool.complete` counts as failed on
  Hermes's own rule (`_tool_result_needs_user`): an error string, `success` or `ok` false, or a
  non-zero `exit_code`, which is how `terminal` reports a failed command. History can't say: its tool
  rows carry no output except for `write_file`, `patch` and `skill_manage`
  (`tui_gateway/session_history.py`), so a reopened chat shows every step done. Fixing that needs
  Hermes to send a failed flag in history.
- **A running line shows its newest three steps.** It opens by itself while its turn runs and folds
  to its summary when the turn moves on, unless you opened it. Three, so it grows by a few rows and
  stops: a line that came and went with each tool made the chat jump (UsualUI known issues).
- **Helpers' and background processes' results are read from Hermes's wording.** Hermes sends them
  as text for the model (`tools/process_registry_notifications.py`), not as data, so
  `ProcessReport` and `HelperReport` read its lines (`Command:`, `--- ✓ TASK n/m: …`). Text in
  another shape shows as it came, as Markdown. A new Hermes that rewords them falls back the same
  way; check these after a Hermes update.
- **`thinking.delta` is Hermes's mood line, one per model call.** Hermes sends `"{face} {verb}..."`
  with both picked at random (`agent/turn_iteration_prep.py`), in the gateway's language, or a skin's
  lists; an explained wait instead; or `""` to clear. The working row shows the mood after a wait,
  reasoning and the running tool's kind, so it never hides what's happening; VoiceOver hears only the
  verb. Only that shape counts as a mood (`LiveActivity.Mood`), so other text on the event isn't
  shown. Rooms keep "X is replying…": their events don't carry a member's mood.
  `tool.generating` and `tool.output_risk` are ignored.
- **Mac chat: the header says a plain state, and the reasoning shows nowhere.** The owner, on the
  reasoning line that wrapped above the box: it "doesn't feel like it's providing any value";
  something that says work is happening is enough (December 2026). While a reply runs, the line
  under the Bot's name is a `ReplyState` and the time: a closed set of at most three words, so no
  text the model or a tool wrote can reach it. Not `live.thought`, and not `live.status` either:
  that's ours while Hermes summarises, otherwise Hermes's wait line (`thinking.delta`), which is
  matched only by its start and goes on in the provider's or the error's words, so it reads
  "Waiting". Whether tools read as their verbs or all as "Working" is one flag
  (`ReplyState.namesTools`), still to be settled. The bar's line is always there, so the name
  doesn't move; a long one stops at the bar's edge. Stop is the box's corner button for the
  whole reply, draft or not. Rooms keep their plain Stop and "X is replying…"; iPhone and the
  ⌥Space panel keep the working row, which shows the reasoning's newest line.

## Reply times

- **Finished times are what this device saw.** `session.info` carries `turn_started_at` (epoch
  seconds; the canonical attach snapshot doesn't), but nothing says how long a finished turn or its
  steps took: events carry no time, and history's row `timestamp`s say when a row was stored. So a
  reply's time runs from `message.start` to `message.complete` as they arrived here, a call's time
  is the gateway's `duration_s`, and thinking runs from `thinking.delta`/`reasoning.delta` to
  whatever followed, or to the empty `thinking.delta` Hermes sends as a model call returns
  (`ReplyClock`). A call with no `duration_s` shows no time rather than one this device measured.
- **Only a turn watched whole gets a line.** Joined halfway (running when the chat attached) its
  steps weren't seen; in a catch-up after a drop, or the events buffered while attaching, events
  arrive late and at once, so their steps would read as instant and the start late
  (`beginReplay(missed:)`, which also covers a turn that *starts* in the catch-up). The working line
  still counts in these cases: from `turn_started_at` when `session.info` says it
  (`adoptTurnStart`, with the sanity check rooms use), otherwise from when this device saw the
  start. Not derived from history, so another device's replies have none.
- **"Steps" are tool calls,** as in the tool lines ("N earlier steps") and Bot-to-Bot talk: the
  folded line counts calls only, and opened it lists thinking too.
- **What's too short to matter is left out:** a reply under 5 s gets no line, thinking under 1 s
  isn't a step, and a step under 1 s shows no time (`ReplyTime.shortestReply`/`shortestStep`).
- **It goes under the turn's last reply, as its own folded row,** not in a tool line: a reply can
  have several tool lines between its messages, or none. A turn that ended with no reply (stopped
  before saying anything, failed) has nothing to put it under, and the failure card says enough.
  Only the Advanced view shows it, as what the Bot did on the way.
- **Cached, and carried over a reload by the reply's words and time** (`ReturnPoint`), as the
  Stopped line is. A running turn's clock isn't cached: a relaunch can't follow it.
- **The working line moves every 5 s** (`ReplyElapsed`, a `TimelineView` round the time alone), and
  stands still with the pulse in a window nobody can see. It says nothing for the first 5 s.
- **Rooms count each member's running turn from `member_activity.started_at`,** Unix seconds, read
  with the status. A finished room reply gets no line: a room's transcript holds members' replies,
  not their steps, and nothing pairs a reply with its start. A `started_at` more than a minute ahead
  or a day back is ignored.
- **⌥Space shows the running time** (its working row is the chat's), **not the finished line**: the
  panel shows the answer, and a time under it is the chat's detail. Notifications and the menu bar
  don't show times. Helpers' own times are the helpers view's, not this line's.

## Working

- **A Bot works for as long as anything of its runs, not only a reply.** Its chat counts a goal
  between replies, `/bg` tasks, waiting `/btw` questions, a compress, helpers that outlive their
  turn, and background processes the agent started (a command watching a pull request). A routine
  counts too, for the Bot it belongs to. The ⌥Space panel still waits only on the reply.
- **Processes come from `process.list`,** which Hermes answers for a live session's own. Nothing
  announces a process starting or ending, so the chat reads the list when it attaches, after each
  reply, and every 20 s while one runs. A process ending makes Hermes start a turn, which reads it
  again.
- **A running process shows above the message box, and its end shows in the chat in Advanced.**
  Only the sidebar's dot said one was running, and the old tool activity switch hid the line for
  its end, so a watcher that ran for hours came and went unseen. In the Advanced view the bar names the
  command, its run time and its output's last lines, with a Stop per process (`process.kill`, which
  accepts `profile` like `process.list`). The Simple view's bar says "Working in the background",
  for how long since the first started, with one Stop for all. Simple hides a process's notices,
  whatever the outcome, as it does helpers finishing: the line holds the command and raw output.
  That includes a heartbeat and the watch notices, which the Webapp stores as
  `internal_notification` with their brackets on. Hermes starts a turn with a notice, and the Bot's
  reply usually says what happened. It can end that turn with no reply, or a `[SILENT]` one the app
  drops: then Simple keeps a failed command's notice as "A background task failed"
  (`unansweredFailures`), decided as it's drawn, so a turn still running waits for its reply.
  The lines Stop writes itself (the demo's "You stopped …", "Couldn't stop …", and a helper's) are
  `.viewNotice`, with a form that names no command or goal; lines written before it stay as they
  were in both views. Another Bot's lost or failed answer is also a process notice, but it reads as `.botAnswer` and stays. If the chat list's preview is
  that notice, Simple shows the chat's newest message instead. Advanced says how the command
  ended, read from what the gateway's 80-character cut leaves of the first line, half of it the
  process id; when the cut falls before the outcome it says "Background command update", not a guess.
  Before the chat has been opened or cached on this device there is none, so the row shows what a
  silent reply does: the Bot's description, or nothing. The row keeps the roster's time. Between replies the sidebar names the command (Advanced)
  or says "Working in the background" (Simple), but not over a reply you haven't read. Not run against a real
  gateway: Stop, and the Webapp's `started_epoch` and `output_tail` fields (read from its source).
- **Routines come from `live_execution` in `/api/cron/jobs?profile=all`,** one call for every Bot,
  filled while a run holds its claim (Hermes 0.23.0 on). A run's session has no live owner, so no
  event reaches the app. `cron.changed` only follows the launch profile's `jobs.json`
  (`tui_gateway/change_watcher.py`), so the list is also read with the roster: every 60 s, and every
  15 s while a run is live, to see it end.
- **One dot, top right:** green working, amber needing you. A Bot is only ever one of the two, so
  the needs-you dot's place took both. A working dot sends out a ring (`WorkingPulse`); the avatar
  no longer breathes, which cost a quarter of a core while idle (December 2026).

## Notifications

- **Push goes through Usual's own relay, sealed for each device.** ntfy and Pushover arrived late or
  under another app's icon, so the developer chose Apple's push under Usual Bot's own name. Apple's
  key belongs to the app's signer, so a relay we run (`Services/push-relay`, a Cloudflare Worker and
  D1 at `push.usual.dev`) holds it. The gateway plugin (`Integrations/usual-bot`) seals each
  notification with a key that only that device and its gateway have, and the app's notification
  extension opens it. The relay and Apple see a generic "New message" and which device it's for,
  never the text, the Bot or the gateway. This replaces the earlier rule that a relay of ours would
  break "Private".
- **The gateway keeps the choices; the relay keeps only addresses.** Each device's choices, muted
  chats and keys live in `~/.hermes/usual-push/settings.json` (named for the plugin push came from,
  so devices survive the merge), shared by all profiles. The relay's D1
  holds the APNs token, its environment and hashes of two secrets: the device's own, to update or
  remove its row, and the send key that lets its gateway push to it. There are no accounts. A
  gateway can push only to devices that handed it a send key.
- **No Firebase.** Its messaging is free, but it needs Google's SDK in the app, which breaks
  "no third-party packages", and it adds Google as another party that sees every push. A deployed
  Worker reaches APNs over HTTP/2 itself. Local `wrangler dev` can't, so test on a deployed Worker.
- **A Bot's reply to another Bot's message doesn't notify.** It goes back to that Bot, whose own
  report to you does. The plugin skips `post_llm_call` when the turn's newest user row is an
  `internal_notification` starting `Message from 🤖`; approvals and questions in that turn come
  through `on_human_input_request` and still notify.
- **What a Bot says before its reply notifies too, on the first device only.** The developer chose
  this over a setting (November 2026): a Bot's "On it, looking now" is a message you'd want where
  you're working. Your other devices hear only the reply, after the wait below, so a long turn
  doesn't buzz a phone in your pocket for every step (developer's call, November 2026). Hermes hands
  it to `on_interim_message` without the turn's history, so the plugin notes at
  `pre_llm_call` which turn IDs may notify (the same rules as the reply) and stays quiet for any
  other, such as a side question's fork. It goes as `message` with `interim` sealed in, which the
  extension doesn't add to the badge: the app counts each turn once. The app's own alerts, in a
  build without push, still come once per turn.
- **Nothing notifies for a chat that's open on any device.** An open chat means a window in front
  with that chat selected, or the quick panel. It quiets every device, so reading on the Mac keeps
  the iPhone still. Another chat's message still notifies, even inside the app. On the device
  itself, `willPresent` also hides a push for the chat on screen, as the gateway may not know yet.
- **The device you're using hears first; the others 20 s later, unless you've read it by then.**
  Every device hearing every message at once was too much, so the developer chose Telegram's way
  (November 2026). "In use" is a window in front or the quick panel open, less a Mac with no input
  for a minute (`UserIdle`), or the window left in front would hold the phone back for good. With
  none in use, the one in use last goes first. "Read" is that chat open on any device since the
  message (`seen.json`); reading another chat doesn't stop the rest. The in-use device gets a push
  too, not an in-app alert: once the gateway pushes, the app's own alerts cover only background
  tasks, and `willPresent` shows it. The wait is a sleeping thread in the gateway, so restarting
  the gateway loses the late pushes. A device muting the chat isn't first even in use. An app from
  before this counts as in use only with a chat open; with no device ever in use, all hear at once.
- **Reading a chat takes its notifications down on your other devices.** The app can't clear what it
  doesn't hear about while iOS has it suspended, and `ReadSync` covers only Bot Chats, so the plugin
  does it: it remembers which chats each device was notified about (`told.json`), and when another
  device reports that chat open it sends each of those devices one silent push through the relay's
  `/v1/clear`. Presence, not Hermes's read time, is the trigger, so rooms clear too, and only the
  first report after a notification sends anything. iOS rations silent pushes and drops them for an
  app swiped away in the app switcher, so the plugin also remembers each clear it sent
  (`cleared.json`) and seals the chats into that device's next notification (`read`), whose
  extension removes theirs before showing it. That extension always runs, so a missed clear lasts
  at most until the next notification, or until the app next runs there. A clear isn't owed for a
  chat once the device is notified about it again, or the new notification would go too. Apple has
  no reliable way to remove a delivered notification from the server; a push the extension hides
  would need Apple's filtering entitlement. Unverified: Apple doesn't document
  `removeDeliveredNotifications` from a notification service extension.
- **The icon's badge is the app's own unread count, kept going by the extension.** The app sets it
  from the chats and rooms of the gateway in use, less muted ones, and saves it in the push keychain
  group (`AppBadge`); the extension adds one for each pushed `message`, less `interim` ones, while the app is closed,
  since the relay can't count what it can't read. The app puts its own number back when it's in
  front, so a push for a reply it already counted, a chat read elsewhere, or the other gateway's
  message is corrected only then. A build without push has the badge only while the app runs.
- **A notification wakes the iPhone app to load its chat before you tap.** The app asks the relay
  for `wake` when it registers (and again each launch until a relay answers that it stored it, so
  an app released before its relay still gets there), and the relay then adds `content-available` to its message and
  "needs you" pushes. The app opens the sealed text itself, since a wake gets the push as Apple sent
  it and not as the extension changed it. It connects, opens that chat ahead of the others, saves the
  cache and keeps the link up 15 s from the wake. A tap within that window keeps the link
  (`setForeground` doesn't redial during `warmUp`); a later tap finds the message in memory or the
  cache and reconnects as before. Only the gateway in use warms up. It's opt-in per device because
  iOS wakes an app less often when it does nothing with its wakes, which an older build would do,
  and less often the longer each wake runs, hence the short hold. iOS never wakes an app swiped
  away in the app switcher, and rations wakes in Low Power Mode, so this is best effort. A chat
  loaded while the app is away isn't on screen (`AppModel.isShown`), so a reply loaded for a wake
  isn't marked read here or on your other devices just because that chat was open when you left.
  Unverified on a device: how often iOS grants these wakes.
- **The app reports every roster tick while a chat is open or you're using it, and leaving once,**
  and the plugin forgets an entry after 15 s, so a crash can't silence pushes or keep a device
  first.
- **Turning a Bot off on one device is per device; a chat's level and mute are the same on every
  device, and everything starts on.** Settings › Notifications lists Bots; the plugin skips a device
  whose `muted` holds the chat. Messages, "needs you", previews and sound are per device too, taken
  from that device's Alerts switches. Each Bot Chat and room also has a level (All, Only When It
  Needs Me, Nothing) and a mute (an hour, until 8:00 the next morning, or until turned off), kept in
  `settings.json` under `alerts` by plugin 0.17.0 and skipped in `deliver` for every device, checked
  again before the late devices hear. "Only when it needs me" lets through `needs_you`, and a
  `failed` kind the plugin doesn't send yet; on the device, an `AgentAlert` marked `urgent` (a run
  that failed) counts as needing you. Levels can't change until the gateway has answered in this
  session, so a change made offline isn't lost when the gateway's copy arrives. `willPresent` filters
  only by rules this device keeps itself. A mute silences "needs you" too: the chat still shows
  what waits. The device works out when a mute ends and sends the time, so the gateway's time zone
  doesn't matter. Mute is not snooze: snooze (sidebar) hides a chat for a while, mute silences its
  notifications; the wording keeps them apart. The badge leaves out chats whose messages don't
  notify, as it does muted ones.
- **With an older plugin, or none, the level and mute are this device's own, and the app says so.**
  The app keeps them per gateway in its defaults and mirrors them into the push keychain group
  (`AlertRules`) for the notification extension, which can't drop a push without Apple's filtering
  entitlement (never asked for), so it delivers it `passive`, without sound or badge. The app's own
  alerts and `willPresent` drop them outright. The mirror holds only rules the gateway doesn't keep:
  a copy of the gateway's could go stale when another device changes them. The app also caches the
  gateway's rules, so a device offline still shows the muted marks, and saving needs the gateway
  then. Rules kept on one device aren't moved to the gateway when the plugin is updated.
- **A hidden Bot is quiet on every device, except in rooms.** Hiding is the official app's
  `ui_meta['hermes-bots'].hidden`, which Hermes keeps in the profile's `profile.yaml`; the plugin
  reads it there before each push from that Bot's own chat, rather than each app muting it, so a Bot
  hidden in the official app is quiet too and showing it again doesn't undo a mute you chose. Rooms
  aren't hidden, so a hidden member's room replies still notify. A gateway with plugin 0.2.0 still
  pushes for hidden Bots until it's reinstalled. The official app shows a Bot again by writing
  `hidden: false`, and so does this one.
- **Notifications can be answered without opening the app.** Allow Once and Don't Allow on an approval,
  a question's choices (four at most, one question, not multi-select) and a typed answer, and
  Reply on a message, in chats and rooms. The plugin (0.18.0) seals `ask` beside the prompt ID:
  `approval` with `allows_once`, or `question` with its choices, left out with previews off, since
  the buttons would say what was asked. A push without `ask` offers no answers; Reply needs only
  the chat. The app registers the fixed categories each launch; the extension registers a
  question's own choices (`usualbot.question.<hash>`), as those can't be known ahead. The action
  runs in the app: it connects (from the background on iPhone, as a wake does), waits for the chat
  to load, and answers through the chat's own `answer`, so the chat shows it as if given there. It
  answers only a request the chat shows, after a 2 s grace for one still arriving; anything else
  is "already answered", which Hermes's `already_resolved` and `stale_generation` also mean (see
  canonical-protocol.md › Never answer a request the app doesn't show). Every action but Don't Allow needs
  the device unlocked: an answer is something the Bot acts on. A notification from the gateway
  that isn't open isn't answered, as that would switch the app; it says to open it. Approvals are
  time-sensitive (`com.apple.developer.usernotifications.time-sensitive`, push builds only). Room
  approvals aren't answerable from a notification: the plugin's room push carries no request.
- **Once the gateway pushes to a device, its own alerts cover only background tasks,** or each
  message would arrive twice. A build without push keeps local alerts for everything.
- **A message notification shows the Bot's own picture, drawn on the device.** The push stays
  sealed: no image, URL or new readable field goes to the relay or Apple. Local alerts draw the
  picture as the share sheet does; a push reads the PNG `GlanceWatcher` already writes, and only
  when the extension's App Group, the signature (on the Mac) and a gateway tag beside those
  pictures all match. Light or dark is one rule: Settings › Theme, else the device
  (`SuggestionPictures.isDark`; on the Mac the app reads `NSApp.effectiveAppearance` for the
  device). The app writes that answer as one word, `dark` or `light`, in `Glance/Pictures/appearance`
  beside the pictures; a push reads it, and only when it is missing falls back to the extension's
  own reading of the system. The conversation ID is the share sheet's (`ShareTargets.conversationID`);
  the app writes that key beside the pictures so a push can reuse it. Messages only: "needs
  you", tasks, goals and routines stay as they are. A room's title is the speaking Bot and the
  subtitle the room, once plugin 0.23.0 and later seals `speaker`.
  The Communication Notifications entitlement lands in a later signing change: a Mac build signed
  to run locally is killed at launch if it carries a restricted entitlement, and the extension
  needs the App Group in the same signing pass. Communication notifications break through the
  scheduled summary and Focus by default.
- **Push is off unless the build sets `USUAL_PUSH = YES`.** It needs a paid team with Push
  Notifications on for the bundle ID, so CI, unsigned and forked builds go without, and say so in
  Settings. Our key reaches only `labs.usual.UsualBot`; a fork runs its own relay.
- **Builds ship only through TestFlight, on the Mac and the iPhone.** Xcode makes the distribution
  profiles itself there, push included. The notarized GitHub download and its Homebrew cask would
  have needed two hand-made Developer ID profiles to carry push, so the developer retired both after
  0.3.0. The entitlements say "development" and exporting for
  TestFlight makes them production, so the app reads which service it's on from its own profile
  (`PushRelay.appleEnvironment`) instead of a build setting that could disagree.
- **Updating stays two taps, with a one-time tip for none.** Only TestFlight installs a TestFlight
  build, so the banner's Update opens the app's page there. The developer passed over a Mac updater
  outside TestFlight (a second channel and Developer ID signing again); instead, the first launch
  after an update offers TestFlight's Automatic Updates, once ever (`AppUpdate.showsUpdatedTip`).
- **Every TestFlight upload is a release with its own SemVer version, worked out from the merged
  pull requests; build numbers are the upload time.** The developer wanted the version to move and
  mean something, not one number for weeks (decided 2026-12-17, replacing hand-set versions of
  2026-12-04). `scripts/version.sh`: an `### Added` entry since the last upload makes the next
  minor, anything else the next patch, a major or a forced minor only through `VERSION_BUMP`. The
  last version is the newest `vX.Y.Z` tag the commit reaches, not a file on `main`, so nothing
  commits or pushes to `main` per upload; `MARKETING_VERSION` stays `0.0.0` for local builds. One
  annotated tag per upload, carrying the build in its message, replaced the `testflight/<build>`
  tags: the web image needs the build number, and one tag is one push and one trigger. The
  prefix is one variable in `version.sh` (and `TAG_PREFIX` plus the trigger glob in
  `web-image.yml`), because `v*` tags sit under the "Release tags" ruleset and each nightly push
  needs a maintainer's bypass; that may still move to its own prefix. Uploads to
  0.8.0 had only `testflight/<build>` tags, which `version.sh` still reads (version from the
  xcconfig at that commit) so the first tag lands above 0.8.0. The cost, accepted: Apple
  beta-reviews the first build of each version, so external testers may wait on every upload.
  Apple wants builds to rise on every upload, and on the Mac across versions too; the UTC time
  does both, and the update check compares builds. No patch releases off a branch: a later build
  of an older line would be offered as an update and take features away. What to Test is the pull
  requests' changelog headlines (`scripts/changelog.sh --what-to-test`), not someone's summary,
  so it's the same whoever uploads. `CHANGELOG.md` is regenerated from the tags by
  `scripts/changelog.sh --file` in an ordinary pull request; uploads never write it.
- **TestFlight builds learn about newer ones from App Store Connect, through `bot.usual.dev`.** An
  app can't ask TestFlight, and builds upload nightly, so a hand-published version file would lag or
  name builds still processing. The Worker (`Services/updates`) asks App Store Connect with an API
  key held as Worker secrets (a team key with `ASC_ISSUER_ID`, or an individual key without it),
  caches the answer for an hour, and the app checks every
  6 hours. With `BETA_GROUP` naming the external group, it reports the newest build in that group
  whose external state is approved: group membership alone isn't enough, because a build joins the
  group when it's submitted, before review. Only builds with `USUAL_UPDATES = YES` (`scripts/testflight.sh`) ask, so forks, CI
  and local builds never contact it. Build numbers are the upload time, so they compare as numbers.
  Deployed 2026-11-09 with an individual key; `GET /v1/latest` answered the processed 0.5.0 build
  for both platforms. A Debug build with `USUAL_UPDATES=YES` showed the banner from the live service
  on the Mac and in the iPhone Simulator, Later hid it, and the About Usual Bot section in Settings kept the link. Unverified: that `filter[betaGroups]` narrows `/v1/builds` as expected, and
  that `itms-beta://` opens the app's page in TestFlight on the Mac.
- **The relay's rate limits are a ceiling, not a guard.** Cloudflare's rate-limit binding counts per
  location and per instance, so bursts get through: on 2026-11-05, 40 sign-ups in a row from one
  address all passed, and 4 of 80 sent at once were turned away. They stop a sustained flood of
  sign-ups (by address, IPv6 by /64) or of pushes to one device. A strict limit would need a
  Durable Object or a Cloudflare WAF rule on the zone.
- **Signing out takes the device off the gateway** before the sign-in is revoked, or it would keep
  showing a gateway's messages after leaving it. A device whose relay address changed sends it
  again on the next refresh.
- **`post_llm_call` is the reply signal.** `platform` tells a person's chat (`tui`) from helpers
  (`subagent`) and rooms (`bot_room`). It doesn't name the room, and the member session's title
  doesn't either: Hermes retitles it after the first message. So the plugin takes the room from that
  member's `on_room_member_activity`, which can land just after the reply, hence a short wait.
- **"Needs you" for an iPhone-only user may be short-lived.** With no client attached the gateway
  doesn't wait on a prompt, so answering often means having the app, on any device, connected.
- A catch-up alert is the rise in `unreadCount` on attach, so no new state is cached. A running turn
  waits for `message.complete`.

## Read state

- **A Bot Chat's read time is Hermes's `sessions.last_read_at`,** the official app's Mark as Read, so
  reading on one device clears the count on the others (`ReadSync`). The count stays the app's own:
  replies after the later of this device's last look and that time. Hermes's own `unread` is a
  yes/no that your messages set too, as does `last_activity_at` moving mid-turn. The official app
  never reads it for Bots (a Bot Chat is hidden, so its dot is per window), so the two apps don't
  agree there.
- **Mark as Unread is the same field set to 0** (`PATCH … unread: true`); Hermes can't take a time
  or a message. A 0 from anywhere marks the chat here: a dot without a number (Hermes gives no
  count), next to any count this device already had. Opening the chat (`ChatThread.opened()`, from
  the transcript appearing) clears it and writes `unread: false`, even with no new reply. The mark
  holds while the chat stays on screen, including when `visibleContactID` drops and comes back as
  the window or app loses and regains focus: otherwise marking on iPhone and locking it would read
  the chat on unlock. A newer read time from elsewhere clears a mark made before it; an older one
  means this device's write didn't land, so it's sent again.
- **The message it was marked from is per device** (`ReturnPoint`, by text and time, as a reload
  renumbers items and re-dates live ones), kept in the offline cache with the mark.
- **Rooms don't offer it:** `hosted_rooms` has no read position and no field to keep one in, and a
  mark only this device sees misses the point (read on the phone, come back on the Mac).
- **A write needs a `request_id` and the chat's `expected_revision`** (`GET …/mutation-snapshot`)
  and moves that revision, which the chat's other edits share. A write that lost a race (409
  `revision_conflict`) is tried once more. A write after another finishes is how a mark or an
  open made meanwhile reaches the gateway.
- **Reading it back costs the whole record.** `GET /api/sessions/{id}` sends the system prompt too
  (about 90 KB on the developer's gateway), and lists leave hidden chats out. `sessions.changed`
  comes at most every 2 s, on any session change, naming none, so the app reads the snapshot first
  and the record only when the revision moved. Chats unread or marked here are looked at on every
  change; the rest only every 30 s, as only a Mark as Unread elsewhere changes them. Revisions are
  kept across reconnects (they still say whether a chat changed), so a reconnect costs snapshots,
  not records; a launch reads each Bot Chat's record once.
- **Only while you're looking.** `visibleContactID` is set only while a window has you, so a Mac left
  on a chat doesn't mark replies read. On iPhone the window stops looking when the scene goes
  inactive (`LooksAtWindow`), before `BackgroundLink`'s hold, which keeps the link and leaves
  `isForeground` true: a reply that ends while the phone is locked is saved unread. The model
  relies on the view for this; nothing in `AppModel` knows the scene left.
- A gateway answering 400, 404, 405 or 422, or a record without `last_read_at`, turns sharing off
  until the next connection. Marks then stay on this device.
- **The NEW line marks what was new when you arrived.** It stays while you're in the chat or room.
  Leaving (another chat or room taking this one's place, or this window closing) clears it while
  the chat is hidden; coming back shows a line only if replies arrived meanwhile, above the first
  of those. The Mac window going to the back and coming to the front, the app hiding, the screen
  locking, and a sheet or panel over the chat are not leaving: `visibleContactID` becomes `nil`
  (or stays this chat while you're away from the Mac), and the line stays. Mark as Unread's line
  stays until the chat is opened again. A window of its own (`again`) keeps the line it had.
- **A chat or room with new messages opens at the first one**, with the NEW line near the top: a
  Bot's reply is often taller than the screen and reads from its start. When all that's new fits
  with the end, it opens at the end, as before.
  - The rule: after each moment the chat rests at the NEW line or at the end, never in between and
    never one then the other. The moments: the first layout; the first layout of the load the chat
    was loading as it opened (its saved copy, then the gateway's); a kept chat shown again after
    replies came. Anything you do before that load (a scroll by any means, a send, even one kept
    for later, Jump to latest, an edit of the draft) sends it to the end, as any load.
  - Mac: decide in the layout that places the rows. Reports bring the size and the top separately:
    openings taken from them missed, came late, or said "held" with the line off screen.
  - Mac: the row stays pinned until you move the chat, the keys and VoiceOver included, so a message
    above it growing can't push the line down. When the content, with the space kept under it,
    ends too soon below the row, the chat goes to the end.
  - Mac: the label sits about 12 pt under what covers the top, the header's hairline or a bar pinned under
    it, worked out each time the row is placed, so a bar that comes or goes keeps the rule.
  - Not covered on the Mac: a chat that catches up instead of loading in full ends at the end, as
    before.
- **iPhone: where the line goes comes from the read time, as in Telegram and Matrix.** The read
  time a chat had as it came on screen unattached (`readBeforeLoad`) is kept for the load that
  settles its opening: an attach, a catch-up that stands, or the full load after one that doesn't.
  Replies newer than it get the line, so a notification tapped before the app woke, a cold launch,
  a stale copy or a copy saved while a reply ran still open at the first new message. Off on the
  Mac, which draws as before (`placesLineAfterLoad`).
  - A catch-up that leaves the turn running though the gateway says it ended is undone and loaded
    in full; it doesn't spend the read time (the owner's iPhone, 25 December 2026: left mid-reply,
    tapped the notification, opened at the end). Nor does a load that fails: the next one decides.
  - Only you end the opening sooner: a send, a reply you watched arrive live, leaving the chat
    (the model drops the read time), a touch or Jump to Latest (the conversation stops moving for
    loads). A visibility flip counts as leaving: the read time taken on the way back is the tap's,
    so nothing that loads after is new.
  - Replayed rows carry no time and are dated as they arrive (`ThreadState.append`), so they're
    always newer than a read time from before the drop: right, as they came after it. A read
    time from after the drop (another device's, `adoptRead`) can't be compared with them, so that
    catch-up loads in full too and decides on the gateway's own row times.
  - Diagnostics (events, so a problem report has them): `chat.shown` (unread count, line, read
    time kept, its age), `chat.line` (which load settled, news, placed), `chat.read_kept_dropped`
    and `chat.read_kept_moved` (why), `chat.reload_full` (why), `scroll.landing` (line, end or
    kept, and why), `app.hold` (the background hold, and which chat the model still shows). On
    the Mac the `chat.*` opening lines are recording-only.
- **iPhone moves by offset to where the NEW line says it's laid out** (`phoneOpening`), 4 pt under
  the bar, and holds it there until anything else moves the chat: a touch, a send, Jump to Latest,
  VoiceOver, the keys, the keyboard. Earlier messages wait meanwhile: loading them above moved the
  line 3,000 pt. A move not seen to land after 10 timed tries, one every 0.2 s, goes to the end,
  unless the line is on screen or the chat reached it since that load. A touch before the line is
  laid out ends the opening.
  - Traps: a move asked for in the first layout is dropped; a move by ID put the line 11–12 pt
    under the bar; reading the scroll state inside its own change crashed (overlapping access).
- iPhone: the kept read time stays through a load that fails, and takes a later read from
  another device.

## Bot pictures

- `has_avatar` is true for nearly every Bot, because the desktop stores a 160 × 160 PNG of its drawn
  face. That size counts as a picture only when `imageKind` is `photo`. Uploads are 256 px.
- The roster is read often (`AppModel.rosterInterval`), so a picture is read again only when its
  revision changes, and once per connection. `profiles.set_asset` alone doesn't bump the revision, so a picture change
  also writes `imageKind` (`photo`, or `shape` when removed) through `profiles.configure`, as the
  desktop's `saveBotMeta` does. That write is what makes other clients read the new picture.

## Managing Bots

- **Create asks only for a name, a picture and what it's for,** like Grok's Create New Bot. It sends
  what the desktop's Bot Mode sends: `profiles.create` with the slugged name as the profile ID,
  `share_auth: true`, a composed `SOUL.md` and the description, then the title in
  `ui_meta['hermes-bots']`. No `clone_from`, so the Bot gets Hermes's bundled skills and the launch
  profile's provider keys and model (`mirror_credentials`). `setup.runtime_check` on the new profile
  says whether it can reply; if not, the sheet says so instead of opening a chat that fails. No
  introduction turn: it would spend a model call.
- **Quick starts fill in Create, they don't replace it** (`BotStarter`). A chip gives a name from
  the drawn characters (the next one, then "Pip 2", when a Bot has the name as an ID or a title),
  that character drawn on its colour as an uploaded picture, so it shows in every app, and a role
  that is sent as the description. "What should it help with?" (`FirstBotView`) is the same thing as
  one screen for "I'm new", shown as a sheet after sign-in with Not Now.
- **An empty chat's things to try are fixed text,** three per role: a welcome from the model would
  spend a call. The role is found by matching the Bot's description to a starter's role, so a Bot
  whose role was edited, or one made elsewhere, gets "Just chat"'s three. Nothing is stored for it.
  Rooms keep their "Say hello" line: their Bots have different roles. The ⌥Space panel shows only
  the answer to what you send there, so it has no empty state.
- **Names follow the desktop's `slugifyProfileName`** (`BotName.slug`), so a Bot made here gets the
  same ID it would there. Validation checks the ID against Hermes's rule, its reserved names and the
  roster.
- **Rename changes the title, never the profile ID,** as the desktop's Edit Bot does. Changing the
  ID (`PATCH /api/profiles/{name}`) stops the Bot's gateway and moves its folder, and every piece of
  client state is keyed by it. An ID renamed elsewhere shows up in the roster's `previous_names`;
  `AppModel.followProfileChanges` moves the chat, cache, picture, section, lists and open selection
  to the new ID (`renamedAgents` maps old IDs for views still holding one). Hermes never forgets an
  old ID and lets a new profile take one, so several rows can list the same old ID: the chat goes to
  the row holding its Bot Chat, else the one with its name, else nowhere.
- **Delete is REST only** (`DELETE /api/profiles/{name}`; no socket method). It takes the whole
  profile folder, so the sheet lists what goes and asks for the name typed, as `hermes profile
  delete` does. The default profile can't be deleted. Rooms keep a deleted member: Hermes freezes a
  room's roster, so the sheet says the Bot stays listed but can't answer, and leaves the room alone.
- **Roster holds.** A Bot just made, renamed, re-pictured or deleted is held over the next three
  roster reads (`RosterHolds`), or a read from before the change would undo it on screen. A Bot
  that leaves the roster without a hold is forgotten locally: chat, cache entry, picture and
  section.
- **Back Up and Restore are Hermes's profile export and import** (`BotBackupRoutes`). Back Up is
  `POST /api/profiles/{name}/export/download` (1.0 only), the bytes handed to a save panel or Files.
  Import takes a path on the gateway's disk, so Restore first writes the file into the Files page's
  own folder with `/api/files/upload-stream` (`overwrite: false`, 100 MB cap), imports it, then
  deletes it either way. `/api/chat/file-upload` would pick the path itself, but it caps at 16 MB
  and exists only on the Webapp surface. Each action is shown only after its route answers a probe
  Hermes refuses with a 400 before doing anything (the reserved name `sudo`, an empty archive path);
  404 or 405 hides it. Asked from the profile and New Bot, again after ten minutes.
- **Restore always names the new Bot,** from the file name ("Scout backup …" → Scout, then "Scout 2"
  when taken), so it never lands on an existing Bot: the app refuses a taken name, and Hermes's import
  refuses one too. The title is set as Create sets it. No separate confirmation: the page's one line
  says a new Bot is made and nothing that's there changes.
- **The backup line says what Hermes's source leaves out,** keys and sign-ins (`.env`, `auth.json`,
  credential folders) with secrets in text files scrubbed; the main Bot's export is an allow-list
  without `state.db`, so its chats aren't in it. Read in 1.0 source only, not checked on a file.

## Bringing Bots over

- **Imports run through the main Bot.** Hermes's importer (`hermes migrate <agent>`, from the
  `agent-importers` plugin) has no Webapp route and no preview a program can read: `--dry-run`
  prints text and `--yes` applies. So the app sends the `default` profile a prepared message naming
  the commands, and the Bot runs them in its chat, where each asks for approval as usual. The
  messages live in `BringOverMessage`.
- **Grok Bot's preview is read on the device.** `GrokBotExport` follows the importer's
  `parse_export` (fenced blocks, curly quotes, trailing commas, a split export merged per Bot) and
  refuses what it refuses (`_secret_keys`), so the preview can say so before anything is sent. It
  only counts: the importer does the import. The Copy text is the importer's `EXPORT_PROMPT`, word
  for word; if Hermes changes it, change `BringOverMessage.grokBotExport`.
- **One Bot per exported Bot, made by the main Bot** with `hermes profile create <slug> --clone
  --no-alias`, then `hermes -p <slug> migrate grok-bot --source <file> --bot "<name>" --yes`,
  never `--activate-routines`. The slug is the importer's (`BringOverNames.profile`), and the
  arrival screen finds the Bots by it or by name. A profile made just now loses the SOUL.md the
  clone copied, as the importer's own `_create_bot_profile` does: a Bot's role only replaces
  Hermes's default SOUL.md, and otherwise becomes a memory (Hermes issue #265).
- **Imported Bots get the plugin when they arrive,** as a Bot made in the app does
  (`installPlugin(into:on:)`, only when the gateway's Bots have this build's).
- **"<Names> are here" waits for the roster and the main Bot.** The pending import
  (`BringingOver`) is kept on the device until every exported name is in the roster and the main
  Bot's reply has ended, then shown once. Turn On resumes the routines that are off through the
  routines API (`RoutineList.setOn`). Ask Hermes opens the Ask Hermes sheet, after this one has
  gone, with what couldn't come over as its request.
- **A paused main Bot is resumed first,** though it still answers: the import makes routines, and
  `MainBotState.bringOverProblem` gives hidden, paused and missing one thing to do each.
- **Not here:** the ⌥Space panel, the menu bar item and notifications have no Bring Over, and rooms
  have none: an import is about Bots, and the main Bot's chat is where it runs. The Mac doesn't look
  for OpenClaw and the others on disk: the app is sandboxed, and Hermes's preview says what it finds.

## Sidebar sections

- **The official app's model, so both clients see the same groups.** A Bot's section is
  `sectionId` and `sectionName` in `ui_meta['hermes-bots']`, and the name rides along so a client
  that never saw the section can rebuild it. The list of sections, their order, empty sections and
  folding stay on each device, and so does a room's section, which Hermes doesn't sync either.
- **A write replaces all of `hermes-bots`,** so `BotMetaWrite` reads it raw, changes the two fields
  and sends it back with its revision. `ProfileRow.BotMeta` drops fields it doesn't know, so it
  can't be the source of a write.
- **The gateway's word settles everything.** A move holds over the roster reads until the roster
  shows it, or for two reads after the write. A write that fails drops the move, and the next read
  puts the Bot, and if need be its section, back where the gateway says.
- **A rename of a section with Bots in it is several writes.** While the Bots disagree, the local
  name stays, as in the official app.
- **Sections come from a chat's menu, not from New Room's `+`:** a section starts with something in
  it. Heading actions are a `…` button on iPhone because list headers there have no context menu.
- **Search and the ⌥Space panel stay flat,** and the rail shows lines instead of headings and folds
  nothing, because it has no heading to unfold with.

## Pinned chats

- **A Bot's pin is the official app's `pinned` in `ui_meta['hermes-bots']`,** so a Bot pinned in
  either app is pinned in both. A room's pin stays on the device, as in the official app, which
  keeps it with its own list of rooms. `SidebarSections` saves a pin through the same queue and
  holds as a section move, so the two can't overwrite each other's write of `hermes-bots`.
- **Pinned chats are tiles above the sections, as in Grok,** not rows with a pin as in the official
  app. A tile has no preview, so its badge carries what's waiting, and its name is bold while it
  has anything unread, but only when the whole name fits in bold (`TileName`): a message arriving
  must never cost a name letters, as semibold did to "Bookkeeper" in a 76 pt Mac tile. On iPhone the count sits beside the name and the rim keeps only the status
  (needs you, working), larger: on an 88 pt picture an 18 pt count read as part of the line art,
  and needs you hid it. The Mac's 56 pt tile does the same when the whole name and the count fit
  on its line, as a 16 pt capsule with a 10 pt number so the count doesn't outweigh the picture;
  a longer name stays whole and the count stays on the rim, 20 pt with a 3 pt ring
  so it shows on a white picture (`UnreadMarks`). The rail still puts one badge on the rim.
- **A pinned chat keeps its section but isn't listed in it,** so folding a section can't hide a
  chat you pinned, and unpinning puts it back. Its menu leaves out the section items. On the Mac,
  dragging it to a section unpins it and files it there, and dragging a chat onto the pinned chats
  pins it, in the place of the one it's dropped on (`SidebarDropRules`). Deleting a section still
  asks when only pinned chats are filed under it.
- **Search and the rail have no tiles.** They list pinned chats first as rows; a search marks them
  with a pin, and the rail draws a line under them.
- **Pinned chats stay where you put them; everything else follows its newest message.** The order
  is `SidebarSections.pinOrder`, kept on the device like the order of sections: the official app
  saves no order, and writing one to each Bot would mean a write per Bot for every move. A new
  pin goes last, and a Bot first seen pinned (from another device, or from before the order was
  kept) joins the end by recency. Every list that puts pinned chats first (⌘1 to ⌘9, Quick
  Message, search) reads the same order; the share sheet puts the chats you message most first. Reordering is a drag on the Mac, in the
  rail too, and Move Left and Move Right in the tile's menu everywhere; search, which shows pinned
  chats as rows, doesn't take drags.

## Roles, unread and snooze in the sidebar

- **A role is read from the description, not stored.** Hermes has no short role field (checked in
  `main` five days past 0.23.6: profiles carry only `description`), so `BotRole` uses the
  description when it's 32 characters or less, else its first phrase when that's 24 or less, else
  nothing. Cutting a sentence mid-way read worse than no chip. Rooms get none: the roster has no
  purpose for them. The chip is dropped before the name is truncated (`ViewThatFits`).
- **No role while the preview is the description**, as for a Bot with no chat yet, so it isn't
  shown and spoken twice.
- **Snoozes stay on the device** (`ChatSnoozes`, per gateway, in the app's defaults). Hermes has
  nowhere to keep one and the official app wouldn't read it. They hide nothing but the row:
  notifications still come, and search and Quick Message still list the chat. Silencing a snoozed
  chat's push would need the extension to read the snoozes and is left for the notification-level
  work.
- **Coming back puts the chat at the top** by `Contact.returnedAt`, which `rosterOrder` sorts by
  with `lastActive`, rather than moving `lastActive`, so the iPhone's time stamp stays true. It
  lasts until something newer comes, or a week. Any turn to `needsYou` wakes the chat
  (`AppModel.watchSnoozes`, which follows the snoozed chats' activity), not only an alert: none
  comes for a chat on screen or a computer ask.
- **Pinned chats can't be snoozed**: a pin says keep it in view. A snoozed chat's menu offers only
  Bring Back (and read state, and the Bot's items), not Pin or sections, and it can't be dragged.
- **The Unread filter keeps the open chat**, so reading it doesn't pull it from under you, and chats
  that need you. It's per device (`@AppStorage`), and ⌘1 to ⌘9 count only what it shows.
- **Mark All as Read includes rooms and snoozed chats.** A room's Mark as Read is this device's
  count only, as rooms' counts already are; it's offered on a room's row only while it has unread.
- **The unread pill counts chats, not messages,** in rows only: tiles are always in sight, and a
  folded section shows its own count.
- Not yet run (written while builds were off, December 2026): whether `onScrollVisibilityChange`
  reports iPhone `List` rows reliably for the pill, and where the pill sits against the Mac
  sidebar's footer glass.

## Search

- **The device first, the gateway for chats it doesn't hold.** Online, every agent with a Bot Chat
  is attached at connect with its whole history (up to `sessions.max_resume_messages`), and each
  room's log is read in full, so the device's own search is nearly complete and instant. The
  gateway (`GET /api/sessions/search`, one call per profile, at most four at once, 350 ms after
  typing stops) is asked only for Bot Chats not yet loaded whole: before they attach, or attached
  without history (`historyOmitted`). It returns one hit per conversation, so it adds at most one
  "Earlier" result per Bot, after the device's dated ones. Hits from other sessions (Telegram,
  CLI, cron, room plumbing) are dropped: the app can't show those chats. Opening one attaches the
  chat and finds the message by the snippet's words; a chat attached without history can't open
  at it. Offline, it's the cache's last 60 items per chat and no rooms, and search says so.
- **Only your and the agents' text,** not tool steps, command output, background results or the
  turns Hermes starts itself, and a reply's quote is left out because the quoted message has its
  own hit.
- **Newest first across every chat, up to 50.** Messages carry the gateway's time (or when they
  arrived). Those without one, from a cache written before times were kept, come after, chats in
  order of last activity.

## Library and export

- **The Library is built on the device, from what it holds.** Each Bot Chat's transcript (whole once
  attached, the offline cache's last messages until then) and each room's log; nothing is fetched
  for it. Online that's nearly everything (every Bot Chat attaches with its history at connect), so
  a gateway listing isn't worth the calls. Chats not held whole are named ("Older messages in … aren't
  loaded"), and offline it says only this device's copy is shown.
- **It's rebuilt off `body`, when `libraryRevision` moves** (each chat's size and ends, room files,
  loaded whole or not), after a 0.4 s pause so a reply arriving doesn't rebuild it many times a
  second. A chat that grew is read only from its old last message on; anything else reads it again.
  Files sent in a room come from `RoomState.files` and open through `groups.attachment.download`.
- **What counts:** your `@image:`/`@file:` lines, a reply's `MEDIA:` lines and the non-page files a
  `::preview` names, Markdown images, and `http(s)` links, not in fenced or inline code. A line that
  is only a bare path (which the chat draws as a file) isn't picked up: telling those from prose
  needs the chat's own Markdown reading, which lives in UsualUI. One item per address per message.
- **Show in Chat is search's jump** (`MessageJump`): the item's message is always loaded, so there's
  no "Earlier" case.
- **Open fetches a copy first** (`MediaStore.localFile`): the Mac opens it in its app, iPhone in
  Quick Look, which has Share and Save to Files. Links open in the browser.
- **Export is `session.export`, on the Webapp only.** It returns the rendered text and writes nothing
  on the gateway. The dashboard's nearest call, `session.save`, writes on the gateway host, and REST
  `/api/sessions/{id}/export` is JSON only with no `redact`, so neither is used. Export is hidden
  until the chat has opened on the Webapp, and from then on for a gateway that answers "method not
  found" (until the chat opens again, as Hermes may have been updated). It needs the live session (`_live_ref`), so it's unavailable offline, with the reason.
- **Hide secrets is on for every export** (`redact: true`, Hermes's force redaction over the whole
  file); turning it off lasts for that export only. The file is named for the Bot and the day, not Hermes's `filename`.
- **Rooms get the Library but no Export.** A room is a hosted-room log, not a session, and Hermes
  has no export for one. Writing our own would be a second renderer to keep in step with Hermes's.
- **Mac: File › Export Chat (⇧⌘E) and Window › Library (⇧⌘L).** The sidebar footer's Library
  button left in December 2026, when the footer became two buttons (the developer's call). iPhone: Export in the chat's
  **…** menu. The Library was removed from iPhone on 25 December 2026 at the owner's word. Neither is in the ⌥Space panel: it's for a
  quick message.

## Finding in a chat

- **Find in the open chat is the app's, over what's loaded.** It searches what the messages draw
  (`FindText`), newest first, and every jump goes through the search
  jump (`MessageJump`), so it keeps its target built and outlines it. Hermes's
  `/api/sessions/{id}/messages/around` and `/messages/{id}` could reach older messages, but the
  transcript holds only what's loaded: it can show loaded messages apart from its newest
  (`TranscriptWindow.go`, on the Mac), not a page loaded apart from them (the older-messages idea in
  `improvement-ideas.md`), so they aren't used: the find bar, the Mac's rail and Go To say when
  the chat isn't all loaded (`hasFullHistory`). Rooms read their whole log, so they never say it.
- **⌘F finds in the open chat or room;** ⌘K stays the search across chats, and ⌘F falls back to
  it when no chat is open. ⌘G and ⇧⌘G go further back and forward, as Return and Shift-Return do
  in the bar.
- **Mac Find and ⌘K colour the field's own placeholder `Theme.macPlaceholderInk`** (light `#4E4E4E`, dark `#9E9E9E`), because `secondaryInk` drew under 4.5:1 on Search's light fill and this stays lighter than typed text; a drawn placeholder was dropped after it stayed under a half-typed accent that AppKit already hides the field's own placeholder for.
- **Find matches the query as one phrase; ⌘K matches every word in any order.** Find is for
  "where did it say this", and readers expect Safari's, Notes' and Telegram's Find: the characters
  as typed, ignoring case, accents and width, any white space for any white space, starting or
  ending inside a word. Every word anywhere marked a short word inside every longer one, and a
  message holding the words apart counted as a match (December 2026, from the developer's
  screenshot). Search across chats is for "which chat was that", where words in any order help.
  Two types keep them apart (`FindPhrase`, `MessageSearch`) over one folding (which drops Arabic
  and Hebrew vowel marks, as `range(of:)` does). The count and steps stay by message.
- **Find counts in the text it marks.** Each message gives the texts it draws on its own, with
  their characters as drawn (`FindText`): a reply's paragraphs, headings, list items and quotes
  each; each table cell; code as shown; a paragraph with maths by its words between the formulas
  (the formulas aren't findable, and a phrase through one is neither counted nor marked); your
  bubble's words as split for the bubble (`UserBubbleContent.split`); a background task's result;
  a routine's peek while routine results are shown. Counting in search's plain text instead
  counted messages with nothing marked in them (your backticks, code's underscores, a file line
  between two lines, a quote of two paragraphs) and missed phrases on screen (`*italics*`,
  escapes). A message counts only where a place folds back to the phrase: `range(of:)` alone
  matches "se" in "Straße" through its folding while the folded bytes don't line up, and takes
  "👍" for "👍🏽". The phrase stays within one of those texts and doesn't cross a blank line; the
  Mac's text view of a reply marks within each block (`RichText.findable`), not in a list's
  markers. `FindTextTests` checks the two agree over the demo's chats and rooms; a new kind of
  text Find marks needs adding to `FindText`.
- **Find never works on the main thread in proportion to the chat.** It parses each message once,
  off the main thread, into its own index (`FindIndex`, kept per message and its text until the
  chat changes), not through the view's 500-parse cache, which a long chat overflows: the first
  query once parsed every reply on the main thread. A newer query cancels the one running, and
  its read stops between messages, keeping what it read. The bar says "Searching…" only until a
  chat's first read answers. Each row observes only its own mark (`RowMark`), so a keystroke
  redraws the rows whose marks changed. Settings that change what a message draws
  (`FindText.Drawing`: "Show routine results") are part of what the index is read with; a row's
  own state (Show All, a JSON block's tree) isn't (`known-issues.md`). `os.Logger` category
  `find` logs `find.index` and `find.query` with milliseconds and counts only, never the query or
  text.
- **Typing never builds rows.** The count follows each keystroke; the chat moves by itself, once
  typing pauses, only to a match whose row is built (each row's `FindMark` tells the finder).
  A match further up waits for Return, ⌘G or the bar's arrows, which go to it rather than past
  it. Building every row down to a match far up takes seconds in a long chat
  (`known-issues.md`), and a phrase's newest match is often further up than every word's was.
- **Matches are marked in the words and in the margin.** The phrase is tinted where each kind of
  message draws it (`FindHighlight`: bubbles, the Mac's text views, tables, code, quotes), and a
  bar beside the message (`FindMark`) shows which messages match while scrolling past; the shown
  match also gets the search outline.
- **The Mac's rail is in Labs, off by default** (`FeatureFlag.chatOutline`, Settings › General ›
  Labs). The developer tried it on the demo's Scribe: in a long chat the marks run together into a
  dark smudge. Off, it isn't built and takes no room. Labs is where features being tried out go:
  a flag is a `static let` in `FeatureFlag` and an `@AppStorage` where it's read.
- **The rail is the Mac's; iPhone has Go To** (a sheet from the chat's menu). A date chip while
  scrolling would need the message under the scroll on every frame, which the conversation keeps
  out of SwiftUI's sight on purpose (UsualUI known issues, Conversation scrolling). The rail places
  its marks by how far through the loaded items each is, not by height, for the same reason.
- **⌥↑ and ⌥↓ step through your messages from the last place a jump went,** or from the end. The
  app doesn't know which message is under a hand scroll, so a scroll since doesn't move the start.
  The menu items take the keys before the message box would, so with a draft they hand the key back
  to the text (`TypedKeys`).
- **A quote finds its original by its words:** the newest earlier message whose letters and digits
  hold the quote's, as a quote carries no message ID (`> Name: words`, cut at 200 characters).
- **Pins stay on the device, with the drafts** (`Drafts`, `PinnedMessage`), since Hermes has no
  message pins (its pins are sessions). A pin is found again by the gateway's row, or by its words
  and a time within five minutes: item IDs restart with each load, and a message that arrived live
  has no row until a reload. They go with a Bot that's deleted or renamed as its draft does.

## Masked prompts

- **Never answer `secret`, `sudo` or `vault.*` with 4404.** With no other client attached, Hermes
  takes the error as the answer (HermesKit known issues). Without a card, answer `{"value": ""}`,
  which is Hermes's skip. Rooms show no cards, so their requests get the skip too. On the
  [Webapp](canonical-protocol.md) they get no answer at all: any answer settles them for every app.
- A typed value lives only in the card's state and leaves it on send, skip or disappearing. It isn't
  cached, notices name what was asked for, and the frame recorder blanks it. Swift strings can't be
  wiped, so the bytes stay in process memory until they're overwritten.
- **Plain http means off this device and outside Tailscale** (`GatewayAddress.isUnencrypted`). A
  `100.64.0.0/10` address doesn't prove Tailscale, but a warning on every send to a normal tailnet
  gateway teaches people to click through it. Secrets warn and the button says Send Unencrypted;
  sending stays possible, as such a gateway already carries the sign-in and chats that way. Vault
  secrets need Send it anyway ticked for each send, and the model enforces that, not only the view.

## Approvals

- **Allow once is the default, and looks it.** It's filled in ink on both platforms
  (`defaultAnswerButton`): on the Mac `.inkProminent`'s `Theme.prominent` grey looked like the
  bordered buttons beside it in dark mode. Don't allow stays bordered beside it, and the wider
  allows apart (in Simple, in a More menu that says what each covers). It said Deny; Don't allow says
  what happens in plainer words.
- **Return, 1 and 2 go through the message box, only while it's empty** (`ApprovalKeys`). A
  `.defaultAction` shortcut would fire with text in the box and allow a command instead of sending.
  Only the safe answers have keys (Return and 1 once, 2 deny): typing-to-focus drops stray digits
  into the empty box, and a bare 4 for Always allow was one slip from widening what a Bot may do.
  Keys `typingFocuses` moved into the box, and Return or digits while an input method composes,
  don't answer. The oldest card waiting takes them. The ⌥Space panel's cards take no keys, since
  its Return sends; its box says to answer the card.
- **“Allowed in this chat” has no Turn off.** Hermes (`main` past v0.23.6) has no call that takes a
  session grant back. Grants live in the gateway's memory, keyed by the session key: a restart drops
  them, and so does compression, which moves the key to the continuation and carries only YOLO over
  (`tui_gateway/session_compression.py`). `approval.gate.clear_session` also drops them when Hermes
  ends a live session, perhaps when this app's connection to it closes (from source, not run). The
  app can't see any of these. The app's texts name only the restart and compression. The list (the line, and What You've Allowed's In This Chat)
  is what you chose in this app run, not read from the gateway, and is emptied when the chat opens
  on another session. ✕ only hides the line. A `session.approvals` read and revoke in Hermes would
  allow both. Until then, nothing takes one back sooner.
- **Always-allow rules are read and removed through `/api/config`,** the dashboard route the
  official app's settings use (`GET ?profile=…&include_defaults=false`, then `PUT` with `config:
  {command_allowlist}`). No advertised RPC exposes them: the canonical `config.get full` projects
  only `display`, `approvals` and a few other keys (`gateway/session_config.py::_client_config`),
  and no `config.set` key writes the list. They're per profile, so per Bot, with no gateway-wide
  list and no Settings entry. Hermes re-reads the file on every approval check
  (`_sync_permanent_from_disk`), so a removal holds at once without a restart. A removal reads the
  list again and sends it back without the one rule, so it narrows relative to that read; one
  already gone writes nothing. It isn't atomic: Hermes's `PUT` takes the whole list
  (`ConfigUpdate.unset` takes only `personalities` entries) and returns no revision or ETag, so a
  change made elsewhere between the read and the write is lost. A rule removed there comes back,
  which widens; an Always allow saved there is dropped. The window is one round trip. A list
  saved as one string by an older `config set` is still honoured by Hermes, which parses it as
  YAML (`_read_permanent_allowlist`); the app doesn't, so it says the rules are in an older form,
  points to `config.yaml`, and never writes over it. The GET returns the whole config file, which
  can hold more than the list; only `command_allowlist` is kept. Only taking an allow away is here,
  as the developer asked; adding rules stays out. Not run against a real gateway: the route's auth on the Webapp, a managed config
  (409) and whether `save_config` keeps the file's comments are unverified.
- **Answered approvals fold into one line per turn** (`TranscriptItem.Content.approvals`, built by
  `addAnswered`), not a notice each: a new answer joins the approvals line since the turn began,
  even with steps between. While a reply runs, only a line at or after `turnStart` counts: a turn
  started on another device may have no item here that starts it yet. Each answer keeps whether
  it was a command, folder or site; with any of the last two the line gives bare counts. Rooms keep the answer in their rebuild log, so renames don't lose it.
- **No Deny with a reason.** The contract documents `ApprovalResult.reason` for folder and site
  cards, but Hermes drops it: the dashboard's `on_result` (`tui_gateway/server.py`) and
  `approval.respond` (`methods_prompt.py`) resolve with the choice alone, the canonical
  `approval.respond` has no field for it, and `groups.approve` takes none. Offer it once Hermes
  passes it to the Bot.
- **Rooms stay once or deny,** so a room has nothing wider to list and no What You've Allowed;
  member Bots' Always-allow rules still apply there. The canonical `groups.approve` takes only those. The dashboard's takes
  all four for local members, but how a peer member's prompt lists its choices isn't verified.

## Routines

- **Usual Bot creates and edits routines:** a routine is something you ask an agent for, so it
  belongs in the messenger. The name,
  prompt, schedule and delivery are editable, and three options: Stop after N runs (`repeat`),
  continuity (`self` in `context_from`) and the missed-run policy (`catch_up`). Scripts, skills,
  models, thinking and other fields stay in Hermes.
- **The options and Stop follow the gateway's Hermes version** (`RoutineFeatures`, from
  `/api/status`): Stop, `repeat` and `catch_up` from 0.22.6, continuity from 0.22.7. No route lists
  what the cron routes take, and an older gateway drops an unknown field on create or stores it on
  edit, so a choice it can't honour isn't shown. A gateway that names no version gets none. The
  thresholds come from the report on Hermes's history and its 0.22.7 contract; neither is tried
  against those versions. A Stop answered 405, or 404 for a routine the list still holds, turns Stop off for that list and says why; a 404 for one that's gone says it was deleted. A failed version read hides the options until a later refresh reads it, rather than for good.
  Edits compare schedules by meaning (`RoutineSchedule.same`): Hermes stores "every 120m", the form writes "every 2h", and sending it would move the next run.
- **Edits send `repeat` in its stored shape,** `{"times", "completed"}` with the count so far, so a
  gateway that stores updates as they come keeps it readable. Continuity is sent as the whole
  `context_from` list, so other routines it reads from stay.
- **One place for every Bot's routines.** The Mac gets a window (`RoutinesWindow`, the sidebar's
  clock button, Go › Routines) rather than a sidebar row, so the sidebar's roles stay chats only.
  Routines and the Library were removed from iPhone on 25 December 2026 at the owner's word. A routine opens in a side panel on the Mac, in the
  window and in place of a Bot's Routines page alike (`RoutinePanel`, `RoutineForm`), never as a
  sheet over the chat. The week view is a day-by-day list rather than a
  seven-column grid: it fits the panel's width and VoiceOver. Its times are worked out on
  the device (`RoutineWeek`), as Hermes would from each schedule; a schedule it can't read shows only
  its next run.
- **Run Now doesn't hold the routine.** The trigger route still answers when the run ends, but the
  list reads `live_execution` (every 5 s while a run goes, 30 s otherwise), so a run started by its
  schedule or another device shows as running and can be stopped like one started here.
- **Edits send only what changed.** `PUT /api/cron/jobs/{id}` re-parses any `schedule` it gets, which
  resets the next run, so an unchanged schedule isn't sent. A `deliver` Usual Bot didn't set (Telegram,
  `origin`, several targets) is kept unless you pick one of the two choices.
- **"Post in this chat" is `bot-chat:<profile>`.** In `cron/scheduler_delivery.py` the output becomes
  an inbound turn in that profile's Bot Chat, the chat Usual Bot shows, so the agent replies to it and
  that costs a turn. If the profile's gateway isn't running, the gateway queues it. Verified in the
  source only.
- **A posted result shows in full, as a message from the Bot under the routine's name**
  (`RoutineLine`), with the first lines and Show All when it's long. It was a folded line like a
  background command's, and a user missed days of briefs behind it: for many Bots the routine's
  output is the main thing they send. **Show routine results in full** in Settings › General
  (on by default) folds them back into that line, for Bots whose routines are noise. Opening
  that line shows the output as a reply, on the same edge and width, not on the rail other
  folded rows use.
- **A result the Bot answered with silence counts as unread, with no alert** (`GatewayTurn.news`).
  Otherwise it arrives with no sign at all. A result the Bot did answer is news only through that
  reply, which notifies as any reply does; the plugin stays quiet for routines, so one run never
  notifies twice.
- **The Inbox is a third mode of the Routines view, not a sidebar row** (Hermes 0.23.6's
  `deliver: inbox`, `inbox.list` and `inbox.read` on the socket). It shows when any Bot's
  `inbox.list` answers; -32601 hides it and the editor's Inbox choice. Read state is Hermes's
  (the run session's unread watermark), so a result read in Hermes's app is read here. Opening a
  result reads its messages from `/api/sessions/{id}/messages` without attaching, and marks it read.
- **Reply carries the run on in its own session, as Hermes's Desktop does** (`InboxChat`): the
  first reply attaches with `session.resume` and sends `prompt.submit` there, and Hermes turns the
  finished run into an ordinary chat. It streams in the result's panel or sheet only; the Bot's
  one chat (Bot Chat) isn't touched, so that decision holds. A result still running can't be
  replied to, as Hermes keeps it read-only. Not tried against a 0.23.6 gateway.
- **A new Inbox result notifies from the app, while it's connected.** The plugin skips cron
  sessions, so nothing would say it otherwise. Like Hermes's Desktop, only results that finish
  after the first read of the Inbox are news, so nothing replays on launch or reconnect. The
  On the Mac the notification opens the Inbox (`requestedInbox`), not the Bot's chat, which doesn't hold it.
  On iPhone it opens that Bot's chat, or the Chats list if the Bot isn't found: the Inbox isn't on iPhone.
- **"Send results to" lists only what Hermes offers.** `/api/cron/delivery-targets` lists "local",
  each profile's Bot Chat and the connected messaging apps; the editor shows its own Inbox (where
  the Bot has one), This chat and Past runs only, then the apps with a home channel
  (`home_target_set`). A room isn't offered because the route doesn't list rooms, though cron
  takes `room:<id>@<profile>`; a routine already sending to one keeps it. A room has no Inbox of
  its own: its Bots' results show in the one Inbox, under each Bot.
- **Presets write cron expressions** ("0 9 * * 1-5"), and the list reads them back in plain words.
  Custom text goes to the gateway as typed, and its 400 message is shown as is: it lists the forms
  it accepts.
- **Run Now on a paused routine turns it back on.** The trigger route passes `force`, which resumes
  the job as it claims the run. The detail says so before you press it.
- **Templates create through `POST /api/cron/blueprints/instantiate`, not `/api/cron/jobs`.**
  `GET /api/cron/blueprints` sends each template's fields and schedule template but not its prompt
  or skills (`blueprint_catalog_entry` in `cron/blueprint_catalog.py`), so only Hermes can fill the
  prompt. The form asks the fields, shows the schedule they make (worked out as `_resolve_schedule`
  does) and the Results choice in place of the `deliver` field; the created routine then opens with
  Edit for everything else. This is the official dashboard's and desktop app's path too.
- **Skills a template can't load are named after it's created.** The job it returns lists them, and
  `/api/skills` says which are missing or off. Hermes skips a skill it can't load and runs anyway
  (`_load_cron_skill_parts`), so the routine stays, with a note saying how to fix it. Templates
  declare no tools or connected apps; their prompts tell the agent what to do without them.
- **A skill that's installed but not set up stops the run, and the app says so only after one.**
  Hermes's pre-run check (`_preflight_check_skills`) refuses a job whose skill `skill_view` calls
  `setup_needed`, stores `last_status: blocked_config` with the reason behind a
  `[blocked_config]` marker, and posts one notice. `/api/skills` has no readiness, so New Routine
  can't warn. Run Now, the list and the detail read the job's status ("didn't run", the reason
  without its marker); Past Runs takes it for the newest run (`RoutineList.explain`), since run rows
  carry no outcome.
- **Routines keep the device's clock.** A cron's hour is the clock of the job's `timezone` (Hermes
  0.22.6 on), else the profile's (`hermes_time`). New routines send the device's IANA zone; a
  template's, which instantiate can't take, gets it in a `PUT` right after. Pinning beats
  converting the hour into the gateway's zone: DST and days that cross midnight stay right. Edits
  keep a routine's clock. No route names the gateway's zone, so an unpinned job's clock is read
  from the offset of its `next_run_at`; times on a clock that isn't the device's are named ("8:00
  AM UTC"). Both read from Hermes 0.23.6's source; the zone pin and a refused run aren't yet run
  against a gateway with the app.

## Pausing Bots

- **A pause is built from parts, not Hermes's `/pause`.** `/pause` (`agent/estop.py`) is one
  sentinel for the whole gateway, holds new turns from every surface (this app's messages too), lets
  in-flight work finish, and has no Webapp call, only `slash.exec`. A pause here turns the Bot's
  routines off (`/api/cron/jobs/{id}/pause`) and stops what it's doing: Stop Goal or Stop,
  `subagent.interrupt` for each running helper, `process.stop` for its background commands
  (`process.kill` each where refused, and always on the legacy dialect, where `process.stop` has no
  session to scope it and stops every Bot's), and Stop on a routine's run. The Bot Chat is the same
  session on every device and stays attached here (`attachChats`), so a reply started elsewhere
  stops too; a Bot whose chat isn't attached (a hidden one) gets `session.interrupt` by its chat
  ID, best effort. The UI says what it doesn't hold (messaging apps) and points at `/pause` for
  that.
- **Resume turns on exactly what the pause turned off.** `BotPauses` saves the routines that were on
  before anything changes on the gateway, so a relaunch mid-pause finishes it (`settlePauses`, with
  the roster, at most every 5 minutes) and never turns on a routine that was off. What was on comes
  from a read of its own (`RoutineList.reload`), never a list that may be old, and a failed read
  stops the pause. A held routine that's gone or finished is skipped; one you turned on by hand
  meanwhile stays on. Each step checks the app is still on the gateway it began on: after a switch
  it stops, as the next gateway's Bots can share names and its store is loaded.
- **The gateway keeps a copy in `ui_meta['usual-bot']`,** a namespace only Usual Bot writes. It
  rides `profiles.list`, so other devices show the Bot paused and can resume it. Two devices can
  pause the same Bot before either reads the other's, and the second finds the routines already
  off: so a pause reads the copy first and keeps its routines, and every write merges with the copy
  under `ui_meta_expected_revisions` (`BotPauseCopy.merge`), reading again on a conflict. Resume
  takes the copy first, the same way, and turns on what it held too, since one left behind would
  re-pause the Bot at the next read; a device whose copy was on the gateway and has gone drops its
  own. A gateway that won't take it leaves the pause on the
  device that made it. Hermes doesn't read it: what's held is the routines.
- **A message doesn't resume a paused Bot, and nothing asks first.** Pause holds what a Bot does on
  its own; a message is you asking now, usually "what were you doing?". Resuming on send would
  quietly turn routines back on; asking first adds a step to every message. The bar above the
  message box says it's paused and that messages still reach it, with Resume.
- **Pause Every Bot also sets `delegation.pause`,** Hermes's process-wide hold on new helpers, but
  only once every Bot paused cleanly. It covers every Bot, so it's lifted by the first Bot resumed
  (or `settlePauses` once not every Bot is paused): a resumed Bot refused helpers would get no
  reason. Only a hold this app set is lifted, never one on before (`delegation.status`). It's in
  memory on the gateway: a restart lifts it. Resume All (with the count) shows whenever any Bot is
  paused, beside Pause Every Bot while any isn't.
- **Rooms have no Pause.** A paused member still answers there when written to, as in its chat.
  Hermes's own hold directives ("stop" in a room) already hold a room's members.

## Vault

- **Remote clients may use it.** `tui_gateway/methods_vault.py` has no peer or loopback check; its
  docstring's "localhost" is descriptive. With a session authority, `AuthorityConnection.dispatch`
  answers -32601 for `vault.*` and `ws_legacy_fallback.py` lets the interactive grant run the same
  handlers.
- **Every call names `profile`.** Otherwise `_profile_scoped` uses the launch or ticket profile, so
  a call would reach the wrong Bot's vault.
- `VaultItem` has no field for a secret: `vault.list` is metadata, and it stays that way here.
- **Edit is found by calling `vault.update` with an empty id.** Hermes 1.0 answers 5095 "id is
  required" before it opens the vault; 0.23 answers -32601. Nothing in `vault.list` or a capability
  flag says which. The probe repeats on each visit until it works, so updating Hermes brings Edit.
  Read in 1.0 source (`methods_vault.py`, `vault_store.update_item`), not yet seen on a real 1.0.
- **An edit sends only what changed.** A secret field left empty is left out, so Hermes keeps it;
  the app can't tell an untouched secret from a cleared one, so it never sends an empty value, and
  can't remove an optional field (an authenticator key, address line 2). Kind is fixed.

## Apps (MCP servers)

- **Dashboard routes, not RPC.** `/api/mcp/servers`, `/catalog`, `/catalog/install`, `/oauth/flows`
  through `AuthSession.json`, each with `?profile=`. Read from Hermes `bf0203a794`
  (`hermes_cli/web_routers/mcp.py`).
- **Changes apply to the next session unless you apply them.** The routes write config; a running
  chat keeps its tools. Apply to the Open Chat sends `reload.mcp` `{session_id, confirm: true}` on the
  agent's attached chat, offered only while one is attached. It never sends `always`, which would turn
  off Hermes's cost warning for good. The cost: the prompt cache is dropped, so the next reply sends
  the whole conversation again. The two dialects differ: the authority reconciles only that profile's
  servers and refreshes every chat of the profile (`gateway/session_ancillary.py`); the legacy
  handler tears down and rediscovers every MCP server in the process, cutting other chats' running
  MCP calls. A sign-in doesn't ask to apply: Hermes reconnects the server itself when the flow's
  profile is the gateway's own (`reconnect_live`).
- **Sign-in opens the system browser** through `openURL`, on Mac and iPhone alike, and the list asks
  `/oauth/flows/{id}` every 2 s until `approved` or `error` (or 16 minutes; Hermes drops a flow after
  15). Cancel sends `DELETE`. Not `ASWebAuthenticationSession`: the provider redirects to the
  gateway's own `/api/mcp/oauth/callback/<name>`, not to an app scheme, so that session would never
  complete and would sit on the gateway's "Authorization received" page until cancelled.
- **The list doesn't probe servers.** Testing starts each server on the gateway, so tool counts come
  from a test, run when you open an app or press Test Connection, and last for the app session.
- **Secrets.** Bearer tokens and catalog keys go only in the request body and aren't kept or logged.
  Errors pass `VaultRedaction.scrub` with the values just sent. The gateway masks env values in the
  list; `MCPServer` keeps only the names. On an unencrypted address (`GatewayAddress.isUnencrypted`)
  the model refuses to send a token or key without that send's consent, as the vault does. Every
  catalog key shows in a secure field, since the catalog doesn't say which are secret.
- **Hermes 1.0 has no catalog.** `GET /api/mcp/catalog` answers an empty list and
  `/catalog/install` 410 (`hermes_cli/web_routers/mcp.py`, v1.0.0). Either one sets
  `catalogRemoved`, and New App is Custom alone. No preset list: 1.0's REST add
  (`MCPServerCreate`) has no `preset` field. Only the socket's `mcp.servers.add` takes one, no route
  lists them, and `_MCP_PRESETS` holds just `codex`, so a list of our own would go stale.
- **Per-tool switches** use 1.0's `PUT /api/mcp/servers/{name}/tools` `{include?, exclude}`, keeping
  the server's kind of filter (an `include` list stays one, even empty). Entries can be globs;
  `MCPToolFilter` matches them with `fnmatch`, as Hermes does. Like the app's switch, a change asks
  to apply. To find the route without a write, the app sends that PUT once for a server named
  `usual-bot-route-check-0`: 1.0 answers 404 naming it before it saves anything; 0.23's SPA catch-all
  answers 405, a listener without it 404 "Not Found". Tool labels come from the test's
  `annotations`: `readOnlyHint` true reads "Reads only"; `readOnlyHint` false or `destructiveHint`
  true reads "Can change things"; nothing else gets a label.
- **Names with "/".** Hermes decodes `%2F` before routing, so escaping can't help: such a name
  reaches only the `{name:path}` routes (`/auth`, the OAuth callback). `{name}` routes (test,
  enabled, tools, delete) never match it. The app escapes every name the same way, and for a
  slashed name skips the test and the tool switches with a line that says so.
- **Out of scope:** toolsets, the plugin catalog, editing a server, env values for a custom program,
  `refresh` on the test (live tools aren't filtered, so a test lists switched-off tools too), and the
  whole-map `PUT /api/mcp/servers`. Rooms have no apps view; apps belong to an agent, from its chat.

## Connected apps (connectors)

- **Connectors aren't MCP servers.** They're accounts at the Nous Portal's tool gateway (Gmail,
  Slack, Notion…), used through Hermes's own tools, and need a Nous Portal identity on the gateway
  (`connectors_available`). One `manage_connections` call can also ask for MCP servers
  (`kind: "mcp"`), so the chat card covers both. Read from Hermes `bf0203a794`:
  `tools/connectors/{operation,run,managed,mcp,contract}.py`, `tui_gateway/methods_connectors*.py`,
  `tui_gateway/contracts/connectors*.py`, and the desktop's `connector-tool.tsx`.
- **The card is an event, not a server request.** `connection.request` opens it and every
  `connection.update` carries all rows with a `seq`; older frames are dropped. The turn waits on the
  operation (5 minutes, `OPERATION_DEADLINE_SECONDS`), not on an answer to us, so there's no 4404 to
  worry about. Answers: `connection.respond` with a session owner (`skipped` for Not now, `approved`
  for an MCP install/enable and for running a failed MCP row again, `settled_by: continue` for a
  list's Done); Try Again on a hosted row is `connectors.connect` `{reconnect: true}`, which mints a
  fresh link. The card never claims an app connected; Hermes's watcher does.
- **One card per chat, kept offline.** Hermes allows one open operation per session. The card stays
  through a drop with its buttons off, since a sign-in may be under way; on reattach
  `pending_connection` restores it, and its absence ends it with a notice (the outcome isn't known).
- **When it ends, it becomes notices,** like approvals: connected, Not now, and what didn't connect
  and why (time, a stopped reply, going on without it). History has no card to rebuild: Hermes keeps
  only the tool row, without its result, so an earlier request shows as a `manage_connections` step.
- **iPhone uses the system sign-in sheet** (`WebAuthenticationSession`), not Safari as the MCP page
  does: no page ever returns to the app, so the card cancels the sheet once Hermes reports the app
  connected. Hosted connectors sign in on the internet, so a tailnet gateway needs no VPN for them;
  an MCP row's provider still returns to the gateway's own callback.
- **No reason line.** The payload carries no "why"; the card shows MCP setup notes (`instructions`)
  when there are any, and the agent's reply above says why.
- **Not here:** rows Hermes wants credentials typed for (`required_env`) and catalog plugin or skill
  rows say to finish in the Hermes app; a list card (`display`, desktop sessions only) has only Done,
  and apps are connected from the Apps page. Named accounts (aliases) and renaming aren't offered.
- **Rooms show no card.** Room members run without `connection_callback` (only
  `agent_factory._agent_cbs` sets it), so Hermes puts the link in the member's reply instead.
- **The Apps page** uses account-owned `connectors.list`, `connectors.catalog`, `connectors.accounts`,
  `connectors.connect` and `connectors.accounts.remove`, each with `profile`, and polls
  `connectors.operation.status` every 2 s: account frames are broadcast without links and the model
  needs no global-event routing. Disconnect removes every live account of that app from the Nous
  Portal, so it says it affects every agent. Hidden when `available` is false or the gate says 4031.

## Messaging apps

- **Dashboard routes, the gateway's own profile.** `/api/messaging/platforms`, `…/{id}/test`,
  `…/telegram/onboarding/*`, `…/whatsapp/onboarding/*`, `PUT /api/messaging/platforms/telegram` (a
  @BotFather token) and `/api/pairing*`, read from Hermes `main` (`hermes_cli/web_routers/messaging.py`,
  `ops.py`). None is told a profile, so each answers for the gateway's own, the main Bot's
  (`default`); other profiles' messaging apps aren't shown. A 404 or 405 on the list hides the
  Settings row and the pairing rows.
- **Telegram's token never reaches the app on the QR path.** Hermes's setup service makes the bot
  and hands Hermes the token; the app shows the link and its QR, polls every 2 s, then applies
  with the allowed user IDs (the maker's ID filled in). The @BotFather path sends a token in a
  `SecureField` to `PUT`, scrubbed from errors, never kept; an unencrypted address asks first,
  as Apps do.
- **Apply restarts Hermes** (`_restart_gateway_after`) for both Telegram and WhatsApp, on 0.23 and
  1.0 alike, so Connect asks first. A refused restart (`restart_busy`: Bots answering) reads as
  "saved, didn't restart" with Hermes's line; the sheet still turns to connected if Hermes's own
  config watcher starts it anyway.
- **The token path doesn't ask.** `PUT /api/messaging/platforms/{id}` never restarts: Hermes
  0.23.6 and 1.0 start the adapter live (`reconcile-platforms`) and answer `live.applied`/`state`
  (`hot_served` its twin). Decided from that answer, never the version: applied → Connecting…
  (`MessagingApps.startingLive`) until the list shows the platform settled (`hasSettled`: any
  state but none, `pending_restart`, `connecting` or a message-less `retrying`); `platforms.changed`
  rereads it. Right after a live save Hermes can still list it as `pending_restart`, which is why
  the override exists. No `live` at all, or `applied` false → "starts when Hermes restarts" with
  `detail`. The app never restarts Hermes itself.
- **Catalog platforms** (1.0's `available` rows: official and verified only, not installed here)
  show under More apps with Install, confirmed, to `POST /api/messaging/catalog/{name}/install`
  (600 s: it clones and fetches dependencies). A row with `blocked_reason` (lazy installs off)
  goes to Ask Hermes instead. Hermes's `warnings` show in the page's problem line. `available`
  decodes on its own, so a changed row shape hides the catalog, not the apps.
- **Deny is local.** Hermes has no per-request deny, only `clear-pending` for all, and drops a
  code after an hour. Deny hides that request ID on this device, per gateway, and forgets it once
  Hermes stops listing it. Requests from before Hermes gave them IDs (code only) aren't shown.
- **Pairing requests join Waiting on you,** under the main Bot (its messaging apps are the ones
  asked on), with Approve and Deny in place, in the sidebar, iPhone list, ⌥Space panel and menu
  bar. No main Bot in the roster, no rows; the page still lists them. They don't notify: the
  push plugin doesn't send them, and `pairing.changed` arrives only while the app is connected.
- **Kept current by events.** `pairing.changed` rereads pairing; `platforms.changed` rereads the
  platforms once Settings has loaded them. Pairing is read each time the link comes up.
- **Other platforms go through the main Bot.** Their setup needs credentials from elsewhere, so
  Set up with Hermes opens Ask Hermes on "Connect <app> so I can message my Bots there.", with
  `hermes gateway setup` for a main Bot that can't change Hermes. Turning a platform on
  or off, Team Gateway relay links and home channels aren't offered.
- **Rooms have none.** Messaging apps belong to the gateway's main profile, not to a room.

## The gateway plugin

- **One plugin, `usual-bot`, in every profile.** Push and the browser view were two plugins
  (`usual-push`, `usual-browser`); the developer merged them (November 2026) with a third part that
  tells Bots about the app. Its one agent tool is `request_secret` (below): Hermes shows a plugin's
  tools in every app, not just ours, so any other tool needs the same case made. The browser part acts only for Bots with `browser.use_real_profile`, so being in every
  profile changes nothing for the rest. Data stays in the old folders (`~/.hermes/usual-push/`,
  `<profile>/usual-browser/flags.json`) so devices and written flags survive the move.
- **`request_secret` lets a Bot ask for a credential whenever it needs one** (the developer,
  November 2026). Hermes sends `secret` only while a skill loads with a missing variable
  (`_skill_readiness`), and has no tool for it: asked in chat, a Bot can only have the key pasted
  in a message. The tool calls the callback skills use (`tools.skills_tool._turn_secret_capture`,
  then `_secret_capture_callback`), so Hermes still shows the prompt, saves to `.env` and answers
  only saved or skipped. It's listed in every app but works only in `store.is_app_chat` chats: a
  `check_fn` can't narrow it, since Hermes caches those per profile, not per chat. It wraps the
  wait in `human_input_request("secret")`, which skills' prompts don't fire, so push reaches a
  closed app, and in `human_wait_window` so typing doesn't eat the tool's deadline. MCP
  elicitation was ruled out: Hermes takes only a consent answer and returns empty content.
- **Bots are told where they are with a `pre_llm_call` hook, in the app's chats only.** The app's
  chats use `source: "tui"`, so Hermes tells the agent it's in the terminal UI, where `MEDIA:`
  prints as text. `source: "gui"` would give the desktop hint, but also the desktop app's own
  toolsets (`desktop_ui`, `catalog`), which the app can't serve, and clients can't set any other
  context (`session_surface.py` takes only `hud` and `voice-live`). Hermes appends a hook's context
  to the user message and keeps it in `api_content`, which later turns replay and the hook's
  `conversation_history` carries, so the plugin adds it when no user message has its marker: once
  per chat, and again after compression drops it. The text (`context.py`) says who the app is (not
  official, not Nous), how to write in a messenger, and what renders; nothing about the user or
  their device, no feature list, no off switch. Whether to add what doesn't render (math) was left
  open.
- **The app names its chats; the plugin can't tell otherwise.** No client identity reaches a hook
  (`client.capabilities` takes only `server_requests` and `desktop_local`). The app sends each Bot
  Chat's stored session ID (`PUT /chats/<id>`) when it attaches; the plugin keeps it while it's
  used within 30 days, and follows compression to a child session through `parent_session_id`, for
  chat platforms only, so helpers (`subagent`) never get it. The accepted catch: the official app's
  turns in the same Bot Chat get the context too. Routines' results and other Bots' messages are
  turns in the chat, so they get it. Rooms don't (they get only the voice line, below): a member's
  room session is nothing the app knows, and `on_room_member_activity`, which says the room, runs
  on a queue of its own with no order against the turn.
- **A turn another Bot started is told who its reply goes to, every time.** The same hook adds a
  short `<usual-bot-turn>` note to that turn alone: the message is from that Bot, the final reply goes
  back to it, so write to it, lead with the result and don't address the user (for a note: finish
  quietly). It's per turn, not in the chat context, so existing chats' context and its prompt cache
  stay as they were. Its own tag keeps `told` from mistaking it for the context after compression.
- **Bots write like texting, set by the plugin (November 2026).** Bots in the app replied like
  reports (headings, bold, tables, "What I did") where Grok Bot's read like texts, at the same
  length per turn. Three causes: the `tui` source makes Hermes say "terminal UI" and nothing about
  register; our context listed "headings, … lists, … tables" as a bulleted list, which models take
  as an invitation (they copy a prompt's shape); and rules that only ban things ("no bold headers"
  in a SOUL) lose to habit. So the context leads with how to write, in prose with two example
  replies: a few short sentences, the answer first, one short line before long work, what happened
  rather than how, no report sections, and a Bot's own SOUL voice wins. One note far back in a long
  chat loses to the replies written since, so every other turn in the app's chats gets a one-line
  `<usual-bot-voice>` reminder (a turn another Bot started gets its own line instead, since that
  reply goes to the Bot). The reminder also repeats the short line before long work and says it
  holds whatever voice the Bot's own instructions set: with only "unless your own instructions set
  another voice", Bots with a SOUL voice of their own never sent it, in long chats where the context
  was far back. Replaying 11 real turns from four Bots (Opus 5.5, first step only, twice each), the
  line came before the first tool call in 0 of 16 runs for those Bots before and 15 of 16 after;
  sending the whole context again reached 9 of 16. It stays in the history, so it costs about 70
  tokens a turn until compression. Rooms get the line every turn, without the context: push already treats every room
  on the gateway as the app's. Splitting one reply into several bubbles was left out; a prompt
  can't time messages, and Hermes already shows text sent before a tool call as its own message.
  Checked offline only (Opus 5.5, a made-up SOUL with the `tui` hint and a report-style earlier
  reply, 3 prompts twice each): the median reply fell from 220 to 145 words, headings and report
  sections went from most replies to none, and bullets nearly so; a cost breakdown can still come
  as a table. Not yet seen on a real gateway, or with other models.
- **The app installs our plugin, and only ours, with Hermes's installer.** The developer chose
  one-tap install (November 2026). `plugins.manage install` takes `usual-labs/usual-bot#Integrations/usual-bot`
  from the default branch: its `ref` has to be a full commit, which a build doesn't know.
  Hermes scans what it installs: `install.sh` inside the plugin's folder made the verdict
  "dangerous" (its `rm -rf "$home/plugins/…"`), which `force` can't override, so the installer
  lives outside it (`Integrations/install-usual-bot.sh`). Without it the verdict is "caution" (a
  `subprocess` in `flags.py`, "sudo" in push's text), which `force: true` accepts, so the app says
  what Hermes found and installs only after you agree. Keep `links.py` off the scan's patterns: no
  `shutil.rmtree` of a literal path, no link inside the plugin's folder. A running gateway loads it at
  once (`activate_plugin_now`); `restart_required` comes back when none answered. New plugin routes
  mount on the dashboard's first request to them (`_try_hot_mount_plugin_api`).
- **One copy, in the main Bot, and every other Bot links to it** (December 2026). Install and Update
  run `plugins.manage install` (force, enable) into `default` only, then `POST …/links`, then
  `toggle` enable in every other profile; Update touches one copy, a new Bot needs only a link.
  Hermes refuses to install, update or remove a slot that's a link ("already installed outside the
  catalog"), so a linked profile is only ever toggled; the app also toggles one whose install was
  refused that way. The route answers only in the default profile (`get_hermes_home()` is the root),
  since from a sibling it would relink the others; it replaces an older copy (a folder whose manifest
  names usual-bot), relinks dangling or wrong links, and leaves a foreign folder alone, which the app
  then neither copies over nor toggles. Where the route doesn't answer (a plugin from before 0.19.0,
  which is what GitHub's default branch serves until this ships, or a Webapp serving another profile)
  each profile gets its own copy as before, and a later Install or Update turns copies into links.
  The row then adds "Each Bot has its own copy, not a link to the main Bot's." (`installedCopies`),
  so the owner doesn't take them for one copy. A new or imported Bot's toggle can be refused with
  "Plugin configuration changed since this selection was read; retry" while Hermes still sets the
  profile up (seen in a 12-21 log): that error alone is tried three more times (0.5, 1, 2 s), then
  the error names the Bot.
  Read in Hermes's source, not seen on a gateway: discovery follows a linked folder
  (`scan_directory`'s `is_dir()`); an update publishes with `os.replace` at the same path
  (`pm/publication.py`), so relative links resolve again once it's done; a secondary profile's
  dashboard also scans the root's `plugins/`. **Not verified on a real gateway:** a profile loading
  the plugin through the link (hooks, tool and routes), `toggle` with `profile` turning it on there,
  and Update keeping the links. Also unchecked: a replaced copy's row in that profile's
  `.install-metadata.json` stays, so `hermes -p <profile> plugins update` there says it's a link.
- **The app finds the plugin under its new name or the old ones.** `/api/plugins/usual-bot/…`
  first, then `usual-push` or `usual-browser` on a 404, so an old gateway keeps working until
  Update. An older version, or one that doesn't say, shows Update available.
- **Phone access wakes the iPhone through our plugin and relay, not Hermes Mobile's** (December
  2026, plugin 0.20.0). Hermes Mobile wakes Nous's app through Nous's relay, which can't reach Usual
  Bot. Pairing Hermes Mobile with our relay instead would route its own notifications through us
  too, doubling ours, and break Nous's app for anyone who uses both. So `phone.py` watches
  `pre_tool_call` (0.23.6 has no `on_tool_start`) for Hermes Mobile's device tools (`mobile_*` but
  `mobile_devices` and `mobile_request_result`) and sends a silent push on the relay's `clear` route,
  sealed as `{"kind": "phone", "profile": <Bot>}` plus the gateway tag, to each device that gave that
  Bot Phone access. The app then claims the Bot's requests; the plugin never touches Hermes Mobile's
  queue. At most one wake per device and Bot every 10 s, in memory: iOS budgets silent pushes, and
  per Bot because the app claims only the Bot its push names. Device records are shared by every
  profile, so `PUT /devices/{id}` with `phone` changes only the Bot the request runs as (its
  `?profile=` scope), kept as `phone_bots`; `public()` answers `phone` for the asking Bot. A record
  without it has no Phone access. Read in source only: both 0.23.6 and 1.0 run a plugin route in the
  `?profile=` profile's home and run `pre_tool_call` in the calling profile's home.

## Phone access

- **Bots use the iPhone through Hermes Mobile, Nous's connector, not tools of our own.** Hermes
  installs `hermes-mobile-app-connector` on every profile from 0.23.6, so every Bot already has the
  `mobile_*` tools once a device shares something with its profile. The app registers as that
  device through the connector's dashboard routes (`openapi.yaml` is the contract) and answers its
  queue. Detected by `GET …/setup` answering `protocol_version` 2, never by Hermes's version.
- **Its own ID and token per gateway**, in the Keychain (`Usual Bot phone access`), not the push
  relay's: phone access works without push, and the token goes only to that gateway.
- **The switches live on this device, per gateway** (`phoneAccess-<gateway URL>`). The connector
  treats the phone's registration as the truth but has no route to read it back, so the app
  registers every Bot with access again once a connection, which also picks up calendars and iOS
  permissions changed since. Forgetting a gateway registers every Bot with no grants first.
- **Switching on asks; switching off doesn't.** Device access is an admin change on the gateway;
  turning one off only withdraws, and the connector cancels what's queued. iOS asks once per kind.
- **Contacts is one switch** that shares all four details (`CONTACT_FIELDS`); a Bot narrows each
  search with `fields`. Calendar sharing starts with every calendar and narrows on its page.
- **The app checks each request against its own switches again** before running it, whatever the
  gateway thought, and answers what isn't shared `unavailable` with a sentence for the Bot.
- **It advertises `reminders.query` and `reminders.update`**, so it answers filtered, paged
  reminders, lists, priorities and edits. Health, alarms and timers aren't granted and aren't
  answered (left for later, with the Mac).
- **Location in the background is answered `unavailable`**, not left to wait out its lease: the
  Bot hears to ask you to open the app.
- **When it answers:** a wake-up push (below), the app coming to the front, a chat showing a
  `mobile_*` tool start (the Bot's chat only: rooms don't show tool steps), and each new connection.
- **Waking the phone is the usual-bot plugin's** (0.20.0 and later). The app sends
  `PUT /api/plugins/usual-bot/devices/{push device}?profile=<Bot>` with `{"phone": true|false}`
  after each registration, only to a plugin that new; the plugin then sends a silent push through
  the relay's `clear` route, sealed `{"kind": "phone", "profile": …, "gateway": …}`, and the app
  answers that Bot within the background time iOS gives. Only the gateway in use answers.
- **The Mac has no Phone page** (and no Privacy section for it): it answers nothing, so a line
  there would only point to the iPhone. The guide says so.

## Ask Hermes

- **Setup the app has no screen for goes to the main Bot as a message you see first** (the
  developer, December 2026). `AppModel.askHermes(_:command:)` is the one way in, for Settings, the
  Mac's menu and other screens' "Ask Hermes" buttons. It appends one line asking for the plan first,
  approval before changes and keys through `request_secret` (or, with no plugin or an older one,
  never in the chat), so a caller writes only what to set up. The line stays in the editable text:
  nothing is added out of sight.
- **Only a `local` terminal can change Hermes.** `session.info`'s `terminal_backend` (Hermes's
  `_effective_terminal_backend`) names where the main Bot's commands run; anything else (Docker, SSH,
  Modal, a plugin's) is a sandbox without Hermes's files, so the sheet says so and offers the
  `hermes` command to run on the gateway's computer instead. Send stays on: the Bot can still
  explain. Older gateways don't send the field, and are taken as local.
- **It sends like a Shortcut** (`sendFromShortcut`): queued behind a running reply, waiting for the
  chat to open, with the same error text. A hidden main Bot can't open in the sidebar, so the sheet
  offers Show instead of Send; a paused one still gets messages, as its chat's bar says.
- **One sheet, in the window in front.** Every host (main window, Settings, chat windows) watches
  `askHermesRequest`; on the Mac only the key one (`appearsActive`) shows it, and on iPhone the main
  window leaves it to Settings while Settings is up. Send then brings the main window forward on the
  Mac, and closes Settings on iPhone once the sheet has gone.
- Not verified on a real gateway: that `terminal_backend` reads `local` for the default profile of
  a gateway with a sandboxed named profile, since Hermes reads it from the process environment first.

## A Bot's browser

- **The browser view comes from the `usual-bot` plugin, not Hermes.** Hermes has no way to watch
  a headless real-profile browser (`browser.use_real_profile`). Its Bot Screen is a Linux desktop
  only. The plugin's dashboard route attaches to that browser's DevTools port and streams CDP
  screencast frames. A plugin route keeps it working without changes to Hermes; the cost is that it
  checks sign-in with a private Hermes function (`_ws_auth_ok`), which an update could change.
- **Watch only.** Input is a later step; the feed ignores what the app sends.
- **Text and frames are told apart by their first byte.** `ScreenSocket` hands over text and binary
  messages alike, as bytes. The feed's text is always a JSON object (`{`), and JPEG and PNG never
  start with one.
- **The Plugins sheet: one card, and the main Bot does the setup.** **Plugins** in the Usual Bot menu
  (a puzzle-piece button in the sidebar's footer until December 2026, when the footer became two
  buttons; what it would update shows in the footer's Needs You list), not a Settings tab (tried,
  and turned down). Mac only. Three rows (the plugin, Bot's Browser, Bot's Computer),
  each with its status and at most one button (redesigned December 2026: the per-Bot rows, menus
  and copied commands read as too much). It reads the plugin's status (`PushSettings.phase`, and
  `BotBrowser.hasPlugin` per Bot; 404 means no plugin) and `display.status` per Bot. The sheet
  still installs and updates the Usual Bot plugin through Hermes's installer and restarts Hermes
  on request (`GatewayCheckup.restartHermes()`, hidden once a Hermes answers that it has no restart
  route). Needs You and Settings › Gateway's Worth Doing no longer run that installer: **Fix** and
  **Update** draft a message for the main Bot ("I don't want to run any command from the app, but I
  want the agent to run those commands"). Per Bot, the checkup reads `plugins.manage` `list` (no
  network; 15 s each, every reconnect). No row, or a status other than `"enabled"`, counts as
  missing. `BotBrowser.hasPlugin` is not per Bot: the dashboard answers `status?bot=` for any
  profile. Broken is the main Bot's `list` row `"enabled"` and `/settings` answering HTTP 5xx or
  404. A restart owed still wins, so a just installed plugin isn't called broken. Broken in another
  Bot isn't detectable without a change to the plugin. Coming to the front, or opening Needs You,
  reads the plugin again, at most once a minute; a reconnect already reads. An older Hermes whose
  `list` fails on the main Bot falls back to `push.phase`. Everything else goes to the main Bot
  through Ask Hermes (`PluginRequests`): a failed install, a Bot's computer, and the browser
  picker's choice. The developer asked for a goal rather than commands, so the browser
  request names each Bot's profile and gives only the facts a Bot can't guess
  (`browser.use_real_profile` per profile, headless, restart last, stop if sandboxed) and leaves
  the steps to the Bot. Not yet run with a real Bot. The sheet closes before Ask Hermes opens: the
  Mac shows one sheet at a time from the main window.
- **The Browser button shows only for a Bot whose status says `available`**: real profile on and
  headless. A gateway without the plugin answers 404, so the button stays hidden.

## A Bot's computer

- **"Needs you at its computer" is read from the reply, not from Hermes.** Hermes has no signal
  for it: no `display.*` event, server request or clarify kind, and `display.lease`'s `reason` is
  set only by the client that takes over. Its Bot Screen guide says a Bot at a sign-in, code,
  CAPTCHA or payment says so in its reply and ends its turn, and nothing waits. So `ComputerAsk`
  takes a finished newest turn that used the screen (`computer_use` or a `browser*` tool) and has
  an English sentence naming such a step in whole words and asking you for it (a question,
  "please", "wants you to"…), and the chat shows a card over the message box (the developer can
  drop it if the guess misleads). Skip only puts it away; Tell <Bot> to Carry On hands back if you
  hold control, then sends a plain "carry on" message, which is what the guide tells you to do. The
  button says it sends, since that starts a paid reply.
- **The card and the still need `display.thumbnail`** and a screen that's on (`offersHandoff`). A
  gateway answering -32601 shows neither; the Computer button stays as it was. `refresh()` doesn't
  ask for a still, so opening a chat costs no extra call: the Machine page and a new ask do.
- **A still, not a stream:** one `display.thumbnail` every 15 s while any still of that Bot is in
  sight, shared by the card and the Machine page (`BotScreen.stillShown`). While the live picture
  is open its newest frame is the still, and nothing is read. Hermes's own app reads one per state
  change; ours has no screen events for Bots whose chat isn't open, so it reads on a timer instead.
- **Where it shows:** the Bot's chat on Mac and iPhone, its Machine page, and Waiting on you (whose
  row opens the chat). Not in rooms (no Computer button there), not in the ⌥Space panel's answer
  (its Waiting row opens the chat). The reply's local notification is raised as "needs you", so a
  chat set to notify only when it needs you still tells you, and a snoozed one comes back. Push
  can't follow from the app: the gateway pushes the reply as a message, which that level holds
  back, so with push on the app posts this one alert itself.

## A Bot's terminal

- **A drawer under the chat, Mac only, for agents only (November 2026).** ⌘J, or Terminal
  beside Browser and Computer in the Bot's profile, opens it below the message box, so the chat stays usable. One
  `showsTerminal` for every Bot, and one height and tab. iPhone, the ⌥Space panel and rooms have
  none: a room would have to pick a member, and the developer chose the Bot's own chat for it.
- **Two tabs: a shell, and the commands the Bot ran.** The commands come from the chat's own
  `terminal` tool steps, which now keep the full command (`args.command`), output (the last 8,000
  characters) and exit code live. History rows carry no result, so a reloaded chat lists commands
  alone.
- **The shell is the plugin's, not Hermes's.** Hermes has no shell route. `terminal_api.py` forks a
  login shell on a pty (`pty.fork`: the child must get the pty as its controlling terminal for ⌃C
  and job control, which `subprocess` doesn't do). The developer accepted that anyone signed in to
  the gateway gets a shell: they could already have a Bot run any command.
- **Only where the Bot's commands run.** A Bot with any `terminal.backend` but `local` gets no shell
  (`sandboxed`), rather than a host shell that looks like its terminal and isn't.
- **A clean environment, not the gateway's.** The gateway process holds provider keys from `.env`;
  only `PATH`, locale and time zone carry over, plus `HERMES_HOME` for the Bot.
- **Every message is tagged by its first byte** (0 bytes, 1 JSON) both ways. A shell prints `{`
  freely, so the browser feed's "JSON starts with `{`" rule can't work here.
- **A line shell, not a full terminal emulator** (the developer's pick: no third-party package, so
  no SwiftTerm). `TerminalScreen` handles colours, cursor moves on the screen, erasing, wrapping and
  `clear`; it ignores the alternate screen and scroll regions, so `vim`, `top` and `less` don't draw.
  It's dark in light mode too, because shells colour for a dark background.

## Waiting on you and widgets

- **One list, every surface.** The ⌥Space panel's rows (`WaitingOnYou.rows`) are the only source:
  the sidebar's **Waiting on you** (above the chats on the Mac and in the iPhone list, opening
  `WaitingSheet`), the menu bar's count and menu, and the widgets' glance all read them, so a new
  kind of row shows everywhere at once. `usualbot://waiting` (the app icon's Waiting on You, and the
  small and Lock Screen widgets) opens the list. Approvals answer in place everywhere except the
  widgets, whose rows only open the chat; offline, only Open works. Rooms' rows (approvals, replies to try again)
  are in all of them.
- **The widgets read a snapshot, never the gateway** (`Glance`, written by `GlanceWatcher` to
  `Glance/glance.json` in the App Group). It holds each chat's name, colour and its first row's
  title ("Forge wants to run a command"), and who is working: what a notification already shows,
  no message text and no command. It's readable after first unlock (Lock Screen widgets draw while
  locked) and its rows are `privacySensitive`. The widget's timeline never refreshes by itself;
  the app reloads it after a write, at most once per 0.8 s, and only when the content changed. So
  on iPhone it's as current as the app's last moment running, and says when that was.
- **The notification extension doesn't update the snapshot.** Until the signing change that gives
  it the App Group for Bot pictures, it has no App Group (see Gateways), and adding one means new
  provisioning profiles for every build; a push also says only that one chat has news, not who
  waits. The widget catches up when the app runs.
- **Bots' avatars are drawn by the app for the widgets** (`AvatarSnapshot`,
  `GlanceStore.writePicture`). The extension doesn't link UsualUI's art. So `GlanceWatcher` draws
  each Bot's avatar as the app shows it (its picture, its character, or Hermes's mark) as a
  132-pixel PNG, light and dark, in `Glance/Pictures/`. It draws every Bot, not only the glance's,
  so a Bot's picture is there when it joins. A Bot is drawn again only when its picture, colour or
  main-Bot status changes, four a pass, so a launch with many Bots doesn't stall. Rooms keep their
  colour with two people. Without a file (no App Group, as in an unsigned build, or a Bot not drawn
  yet) the extension draws the colour and initial, as before. The share extension's list reads
  the same files (`ShareView`'s `glance`), so a Bot with an uploaded picture wears it there too;
  without a file it draws the character itself.
- **The demo writes the snapshot only when asked** (`USUALBOT_DEMO_WIDGETS=1` or `--demo-widgets`),
  as with sharing: a development build signed for the same team shares the App Group with the
  installed app, and its demo Bots would show in the real widgets until the real app wrote again.
- **No Live Activities.** The iPhone had one for a reply you sent (December 2026) and it was
  removed. Only the app's own link to the gateway fed it, and iOS lets that go about 25 seconds
  after you leave the app, so the card ended saying to open the app and sat on the Lock Screen
  behind the reply's notification, which already brings the text and the approve buttons: several
  cards stacked up, most saying only "Open Usual Bot to see the reply". One driven by the gateway
  would need ActivityKit push updates, whose payload goes to APNs in the clear, so the Bot's status
  would pass through Usual's relay readable (Notifications), and it still couldn't show the reply.
  A call has no Live Activity: there are no Lock Screen controls, and iOS doesn't show an app's
  own Live Activity while it's in front.
- **The menu bar shows a count only while something waits,** like the sidebar, and builds its rows
  when the menu opens. Its count comes from `GlanceWatcher`, which coalesces changes, so a reply
  streaming doesn't touch the status item (see the known issue on `MenuBarExtra`).

## Sharing from other apps

- **You pick the chat in the share sheet, and it sends from there** (the developer's 2026-12 call,
  reversing the open-the-app design of #106). The extension shows the Bots and rooms the app left
  in the App Group folder (`targets.json`, `ShareTargets`), a message field and Send. A suggestion
  from the share sheet's top row opens it with that chat picked.
- **The list holds only what the picker and the send need:** each chat's ID, name, colour, pin,
  room members, stored Bot Chat ID and profile, the gateway's address and hash, and whether the
  app reaches it only through built-in Tailscale. No previews, pictures or messages, so avatars in
  the sheet are the drawn characters. The app writes it after each roster read and each message
  you send (`AppModel.publishShareTargets`), switching gateways removes it until the next gateway's
  roster is read, and sign-out deletes the folder.
- **The ones you message most come first,** then the rest in the sidebar's order (pinned first).
  Every message you send from anywhere in the app (the window, Quick Message, a call, a queued
  message, a room) adds one to that chat, and the total halves every 14 days (`ShareRanking`,
  in the app's defaults, per gateway; sign-out deletes it). This is the one list that doesn't
  put pinned chats first: in a share sheet, where you send is a better guess than what you pin.
- **On iPhone the extension sends with the app's sign-in,** which has sat in the App Group's
  keychain access group since #46 (`KeychainTokenStore.forApp`, `RefreshLock` around renewals in
  either process). Nothing about the keychain changed for this: no new entitlement, no move,
  existing sign-ins work as they are. The extension never renews it (`AuthSession(renews: false)`):
  iOS can end it mid-request, and a renewal the gateway made but the extension never saved would
  leave the app replaying a spent refresh token, which signs you out. A sign-in expiring within
  5 minutes, or a 401, goes to the app. It connects, opens the Bot Chat (`BotChat.open`), uploads
  files one at a time (`ChatThread.upload`, as the message box does) and submits under the item's
  UUID as `submission_id`. While a reply runs, the gateway queues it behind the reply, as the
  app's own queue does. A room gets `groups.send`, text only.
- **It hands the item to the app instead** (`ShareSender.handOffReason`, `Outcome.handOff`), saved
  with the chat picked (`SharedItem.Target`) and the app opened, when:
  - the app reaches a tailnet address through its built-in Tailscale, which lives in the app;
  - the files are over 10 MB in all. An extension gets about 120 MB; a file goes as base64 in a
    JSON frame (three or four copies in memory), and a HEIC is decoded whole to become a JPEG.
    Files are read one at a time and never all at once;
  - a HEIC, HEIF or TIFF is over 12 MP, read from its header (`ShareSender.decodesTooLarge`):
    converting it to JPEG decodes it whole at 4 bytes a pixel, whatever the file's size, so a
    3 MB, 24 MP photo needs about 98 MB. Most photos from recent iPhones (24 or 48 MP) go this way;
  - the gateway is the dashboard socket, which can't tell a retry from a second message;
  - the gateway doesn't connect or open the chat within 15 s, wants a new sign-in, refuses an
    upload, or the Bot is waiting on an answer from you (a message would answer it);
  - a room's service isn't running.
- **The app sends an item that has a chat** (`AppModel.deliverShared`), on activation, after each
  roster read and every 5 s while one waits, once that chat can take it the way the message box
  would: text waits in the queue during a reply rather than steering it, and in the chat's outbox
  while the chat reconnects. It opens that chat when the app was opened for it. Files that can't
  go, offline or not within 20 s (2 minutes for the Mac's background sends), go in the chat's
  message box with a notice instead, and on the Mac the window comes forward (`sharedNeedsYou`).
  Not from a background check-in, which iOS cuts off.
- **Sent twice is ruled out where it can be.** The extension saves nothing before it sends, so a
  killed extension leaves nothing for the app to send again. When the gateway stops answering
  after `prompt.submit` or `groups.send` went out, the item is saved without a chat, saying it may
  be in the chat already, and the sheet says to check before sending again.
- **The Mac's extension never sends:** the sign-in is in the login keychain, whose item trusts
  only the app, so the extension would ask for the Mac's password. It saves the item with the
  chat picked and the app sends it without coming forward: a running app hears a Darwin
  notification named after the App Group (`ShareSignal`), and one that isn't running is launched
  with `activates = false` at the share link.
- **Suggestions in the top row are iPhone only.** Each message you send donates an outgoing
  `INSendMessageIntent` (`App/ShareSuggestions.swift`) with the chat's name, picture and a
  conversation ID of `<gateway hash>/<chat ID>`, grouped by gateway so sign-out deletes them.
  macOS doesn't give a share extension the suggestion picked (`NSExtensionContext.intent` is
  unavailable there), so the Mac donates nothing. Only builds with the App Group donate, and
  never the demo, whose made-up Bots would stay in the system's suggestions.
- **A suggestion's picture is drawn, never empty.** Without an image the sheet shows a grey
  silhouette, so each donation carries a PNG of what the chat list shows (`SuggestionPictures`):
  the uploaded picture (WebP turned into PNG on the way), the drawn character or Hermes's mark,
  or a room's two members shrunk to fit the circle the sheet crops to. 64 pt at 3× (the row shows
  about 60 pt). The system shows one image in light and dark, so it's drawn in the appearance the
  chat list has at the send (Settings › Theme, System following the phone): the Bot you just
  messaged, with its deep disc for someone who uses the app in dark. Samples of both renders on
  both sheets read clearly. After a change of appearance a suggestion keeps the old disc until
  the next message there. A picture of its own and Hermes's mark look the same in both and are
  drawn once. It goes on the recipient's `INPerson.image`, which the sheet uses when the intent
  has no image of its own; a Bot gets no `speakableGroupName`, so it doesn't read as a group.
  A room also sets it on `speakableGroupName`. Drawn after the send, kept per chat and appearance
  until its look changes. A changed picture reaches the suggestion with the next message there:
  donating without a send would count as one and move the chat up the row. Sends from the share
  extension donate nothing. Not checked on a phone which of the two images iOS 26 prefers for a
  room.
- **Before the app has written a list** (signed out, an older app, a build without a team), the
  extension does what it did before: saves the item and opens the app, which shows **Send to**
  (`SharedItemSheet`) and puts what you pick in the message box for you to send.
- **The extension allows plain http like the app** (`NSAppTransportSecurity` in
  `Config/ShareExtension-Info.plist`): ATS is read per bundle, and a tailnet gateway is often http.
- **Opening the app from the extension uses the responder chain.** iOS gives a share extension no
  supported way (`NSExtensionContext.open` answers no), so `ShareViewController` walks to the
  `UIApplication` and calls `openURL:options:completionHandler:` through the runtime, since the
  method is marked unavailable to extensions. T3 Code (through expo-sharing) ships the same and
  passes review. If iOS stops allowing it, the sheet says to open Usual Bot, and the item waits in
  the folder for the next time the app comes to the front. The Mac uses `NSWorkspace.open`.
- **The link uses the build's own scheme,** its bundle ID, so a development build's extension opens
  that build, whose App Group holds the item, and not the released app. `usualbot://` stays for
  notifications.
- **Rooms take shared text and links only,** like the room's message box: `groups.send` has no
  attachments here. The sheet greys a room out when files are shared.
- **The folder holds what was shared and the list above,** with complete protection and left out
  of backups, and sign-out deletes it. The app deletes the `roster.json` (with pictures) and `last`
  that versions before #106 wrote there.
- **The demo leaves the folder alone** unless started with `USUALBOT_DEMO_SHARE=1` or
  `--demo-share`. Then it writes the made-up Bots as the list (`isDemo`, Tutor and Ledger ranked
  first), and the extension never connects: on iPhone the item waits for the demo app, which
  sends it next time it's in front; over 10 MB it opens the app, as for real.
- **One App Group ID on both platforms,** `group.<prefix>.UsualBot`. On the Mac the folder is asked
  for only when the build has the entitlement and a team (`ShareContainer.appGroup`): a build
  signed to run locally would get macOS's "access data from other apps" question instead.
- **The extension copies files, never reads them into memory** while you pick, and the app converts
  photos to JPEG when it sends or puts them in the message box.

## The screen in the ⌥Space panel (Mac)

- **Only when you ask, and shown before it goes.** The viewfinder button at the start of the
  panel's box (⌥⌘1–3) adds a picture of the window that was in front when the panel opened, a
  picture of an area you drag out (Esc, a plain click or switching apps cancels), or the text
  selected in the front app. Each lands as a chip above the box; clicking it shows it in the panel
  with Remove. Nothing is taken on its own, and nothing goes until Send.
- **The front app is never Usual Bot.** Opened over Usual Bot's own window, or by a `usualbot://`
  link that brought it forward, the panel means the last other app to come forward
  (`didActivateApplicationNotification`). Its name lives on `ScreenContext`, set as the panel
  opens, so the menu redraws when it changes.
- **macOS asks again.** From macOS 15, the system re-confirms Screen Recording for apps that capture
  outside its own picker, about once a month ("… is requesting to bypass the system private window
  picker"). That's macOS's prompt, not ours; the app only says it may happen.
- **Pictures through ScreenCaptureKit, text through Accessibility.** Both work in the App Sandbox
  once the user allows them in System Settings; neither needs an entitlement, an `Info.plist` key or
  a capability in the developer portal. The panel says why before macOS first asks, and how to turn
  it on after a refusal. Whether macOS has asked is ours to remember (`screenContext.asked…` in
  `UserDefaults`): it only says yes or no. Selected text is read from the focused element
  (`kAXSelectedTextAttribute`); nothing is typed into the other app and its clipboard is left alone,
  so an app that doesn't expose its selection (some Electron and canvas apps) gets the "nothing is
  selected" line rather than a ⌘C. Each read times out after a second
  (`AXUIElementSetMessagingTimeout`), not macOS's six, since it runs on the main thread.
- **The window, not the screen.** The front window is captured on its own
  (`desktopIndependentWindow`), so the panel and anything over it aren't in it; an area leaves out
  all of Usual Bot's windows. Pictures are PNG, at most 2560 px on the longest side, held in memory
  and sent like any attachment, to the user's own gateway only. No file is written.
- **Selected text goes in the message,** quoted under "Selected in <app>:" above what you wrote, so
  the Bot reads it with the question and it shows in the chat as text. Cut at 20,000 characters.
- **Pictures wait only for the chat to open.** As text does, a message with pictures (or long
  pastes) waits for a chat still opening, the usual first send after launch, and stays in the box
  until it's up. Offline or behind a running reply they don't wait: they go only between replies
  (`canSendAttachments`; rooms need `takesFiles`), or stay in the box with why. The panel is for one
  message and its answer.
- **Not in the main window's + menu.** There the front window is Usual Bot itself, and a picture of
  an area already comes in by paste or drop after macOS's own ⇧⌘4.
- **Not on iPhone:** iOS doesn't let an app see other apps. The share extension already takes a
  screenshot or selected text from any app's share sheet (Sharing from other apps, above).
- **In the demo** the menu shows and a grab gives a made-up Safari window or selection
  (`DemoScreenGrabber`); no permission is asked.

## Chats in windows of their own (Mac)

- **One model, several views.** `ChatWindow` shows the same `ChatThread` or `RoomThread` as the
  main window, so the draft (`Drafts`), messages and read state are one; each window keeps its own
  scroll place, find bar, attachments and playback scope. Rooms open the same way.
- **Keyed by gateway and chat** (`ChatWindowID`): every gateway has a `default`, so a bare chat ID
  would show another gateway's Bot after a switch. A window on the gateway not in use offers to
  switch. The value is Codable, so macOS restores the windows; one restored without the main window
  opens it, since the main window is where `restore()` reads the sign-in.
- **What's on screen is more than one chat.** `visibleContactID` stays the main window's; windows
  add theirs to `windowChats` while you're at the app (`isShown`, `isReading`, `client.activity`).
  Focus is counted per window (`setWindowFocused(_:window:)`), so closing one doesn't speak for
  another. The push plugin's presence names one chat, so it hears the one in the window in front
  (`keyChatWindow`, from the chat window's `appearsActive`), else the main window's.
- **Edit and other box text go to the window in front.** `ChatThread.prefill` is the chat's, so
  every box showing it watches it; only one in the window you're at (`appearsActive`) takes it.
- **Links open in the main window** (`handlesExternalEvents(matching: [])` on the chat group).

## Siri, Shortcuts and links

- **One model for the window and every intent.** The App Intents live in the app target
  (`App/Shortcuts`), not an extension, and reach the model through `ShortcutHost`, set in
  `UsualBotApp.init`, which runs even when iOS launches the app in the background for one. An
  extension would need its own sign-in, socket and cache. On iPhone, `BackgroundLink.shortcut`
  holds the link it opens (`AppModel.connectForShortcut`, through the check-in path) and lets go
  when the last intent ends, unless you came to the app.
- **Anything that sends asks first.** Message a Bot, Ask a Bot and Run a Routine Now call
  `requestConfirmation` with what they'll do before connecting. Open a Chat and Start a Voice Chat
  only open the app.
- **Same rules as the message box.** A message sent while a Bot replies is queued
  (`ChatThread.enqueue`), or steers the reply where the gateway keeps no queue; slash commands run
  as typed. Rooms take Message a Bot but not Ask a Bot or a voice chat, which need one Bot's answer.
  A voice chat starts only when the call button would show (attached, no reply running).
- **Offline, a Shortcut says why and sends nothing,** rather than leaving the message in the
  chat's outbox: on an iPhone in the background it would wait, unseen, until you next opened the
  app. A message to a chat whose outbox still holds earlier ones joins the outbox behind them, as
  typing would.
- **Ask a Bot has 25 s on iPhone and 90 s on the Mac in all** (`AskBotIntent.answerLimit`):
  connecting, opening the chat and the reply share one deadline, as iOS gives a background run one
  budget. Then it says the answer is in the chat. The answer is the Bot's words after your message, without
  tool steps (`AppModel.answer`).
- **Siri's phrases name chats and Bots, not routines.** Learning routine names would read every
  Bot's routines from the gateway each time the phrases refresh; Siri asks which routine instead.
  Phrases and the iPhone quick actions refresh when the app leaves the screen, after a check-in or
  wake, and once at launch (`QuickActions.refresh`), not on every roster read.
- **Hidden Bots aren't offered** to Shortcuts or the quick actions, as in Quick Message.
- **Shortcut entities carry their gateway** (`<gateway>|<id>`, `ShortcutPlace`): every gateway has
  a `default` profile, so a bare ID would reach another gateway's Bot after a switch. One chosen on
  the gateway not in use is refused, naming it, and sends nothing; with two gateways the
  confirmation names the gateway too. Run a Routine Now connects first, so offline it says why.
- **A voice chat asked for by Siri lapses after two minutes** (`ChatThread.callAskLimit`): a chat
  that couldn't open then mustn't start the microphone when you next open it.
- **A text link opened before the sign-in is read waits for it** (`pendingPrefills`, applied in
  `begin`): reading the drafts replaces every box with what was saved.
- **Links never send.** `usualbot://chat/<id>?text=` puts the text in the message box after any
  draft, as sharing does (`AppModel.prefill`), and ignores text already there; anyone can make such
  a link, so it stops at the box. Text over 10,000 characters is cut. The link formats are in the
  user guide; `AppLink` reads them.
- **Copied links hold IDs only** (`ChatLink`): the chat ID, the gateway's `linkTag` (12 hex digits
  of an unsalted SHA-256 of its normalised address) and the message's gateway row, or
  for a message that arrived live and has no row here yet, its time (`MessageRef`, matched to the
  nearest message within 90 s). No words, so a pasted link can't leak a conversation. The tag
  doesn't hide the address: an IP address (a tailnet's has about four million) is found from it by
  trying each, which is accepted, as an address isn't a credential; the user guide says so. A
  random tag would need every device to share it, and the gateway keeps nothing for one. A tag
  naming another gateway signed in here switches to it. One naming none opens the chat on the
  gateway in use when there's one gateway or this one lists the chat, as it may be the same gateway
  reached at another address (`localhost` on its own Mac), and otherwise says it isn't added.
  The message is found the way search finds one (`MessageJump`, `loadFullHistory`), never a third
  jump; one that isn't there says "That message is no longer here."
- **No preview of a pasted link** in your message: the Bot receives the bare `usualbot://` text,
  which means nothing to it, and a preview would have to read the linked words from this device's
  cache into a message going to the gateway. The link stays tappable in the chat instead.
- **Notifications open the chat, not the message**: the push plugin's payload carries no row, so
  there's nothing for the message jump to find.
- **⌥Space doesn't follow links.** The panel is for writing; a link opens the main window, which
  is where the jump and its notice show.
- **New Message is the ⌥Space panel on the Mac** and a chat picker on iPhone (`NewMessageSheet`).
- **Waiting on you opens the first chat in the sidebar that needs an answer.** A Waiting on you
  list on iPhone would be the better target (improvement-ideas.md).
- **Quick actions show Bot names, never message text,** as they're seen on the Home Screen.
- **No Control Center controls yet:** they belong in the WidgetKit extension.

## A bad network

- **What's on screen stays.** A dropped link leaves every chat as it was, a strip above the message
  box says it's the copy from before once the link has been down 10 s, and the name's second line
  and the iPhone list's pill say "Connecting…" or "No network" after 1.5 s, so a quick reconnect
  shows nothing. A chat whose own open times out keeps its saved copy and tries again with backoff,
  rather than showing the error page.
- **A chat comes back with only what it missed** (`BotChat.catchUp`): `session.events.since` from
  the last numbered frame, or the snapshot's `last_sequence` when none came since (0 for a chat
  nothing happened in, which the gateway replays from without asking for a snapshot), then `session.resume` with `omit_messages`, so a reconnect costs a few
  frames, not the transcript. The gateway keeps 512 frames per session and answers
  `snapshot_required` past them, after a restart (`replay_epoch` differs) or when the session was
  reaped; then the chat loads in full. The missed frames are translated before the resume, or its
  snapshot's `last_sequence` would mark them seen. If the snapshot says no turn runs while the chat
  thinks one does, it reloads in full, as before.
- **A silent socket is found in seconds, not 45.** A canonical call that hears nothing for 4 s sends
  `gateway.ping`; if that hears nothing for 15 s either, the socket closes and the link
  reconnects. The ping isn't answered apart from the work: the gateway takes a socket's frames in
  order and its replies share one send lock, so a ping waits behind a big reply. With the
  developer's Mac building (29 November 2026) pings took up to 11 s and 3% passed 4 s; the 4 s
  limit this had closed healthy sockets, and each reconnect resent everything. A probe after the
  network moved keeps 4 s: the old route's socket is the likely dead one. The legacy dialect has
  no such ping and keeps the 15 s heartbeat.
- **The device's network starts things.** `NWPathMonitor`: a network back or a move to another one
  reconnects at once; a move while online probes the socket, which may have died with the old
  route. Backoff is jittered (0.5–1×), so many devices don't retry in step.
- **The roster is read every 30 s,** and every 5 s while a room is on screen or at work, or during a
  notification's check-in, where the gateway doesn't push `groups.changed`: those rooms learn of new
  messages only from it. `sessions.changed`, a `groups.changed` naming a room not listed yet, and
  coming back to the app bring the next read forward, never closer than 5 s to the last.
- **Messages written offline wait in the chat: the outbox** (`ChatThread+Outbox.swift`). A Bot's
  message box takes messages while the link is down or the chat is reconnecting (`canHold`: not
  attached, nothing wrong with the chat). They're entries in the same `queue` as the gateway's
  queue, marked `outbox`, so there's one line of messages, not two: once back, each goes through
  `admit` under the submission ID it was written with, starting a turn or joining the gateway's
  queue behind the reply. That ID is what makes resending safe: the Webapp answers a second
  submit of an ID it took with the first one's receipt, so a send whose answer was lost, or one
  under way when the app quit, can be tried again. The dashboard has no IDs and no queue, so there
  they go one at a time, between replies, as plain `prompt.submit`.
  - **Shown at the end of the transcript, not in the queue above the box.** They haven't reached
    the gateway, and they're your next messages in order; once on the gateway's queue they move
    up there like any queued message.
  - **Kept with the drafts, not the offline cache.** The cache is in Caches, which the system may
    empty, and a sent message is gone from the box, so this is its only copy. `Drafts` writes the
    outbox at once rather than half a second later, and sign-out deletes it. The file's protection
    is "until first unlock", not "complete": iOS starts the app locked for background refresh and
    pushes, and a file it couldn't read then was taken for empty and saved over. A file that's there
    but unreadable still isn't saved over; it's read again at the next save or on coming forward.
    On the dashboard a message stays in the file as "sending" until `prompt.submit` answers.
  - **In order, always.** A message written while others wait goes behind them even online, and
    one the gateway turns down ("Not sent", with Retry, Edit and Delete) holds the ones behind it
    until you retry or delete it. A dropped link isn't a refusal: that message waits again. On the
    Webapp neither is a timeout or `runtime_draining`, which retry by themselves shortly under the
    same ID; on the dashboard a timeout is "Not sent", as it may have gone. Files sent while
    messages wait are refused rather than going ahead of them.
  - **Stop holds the outbox too.** A stopped reply's end would otherwise send the next waiting
    message at once (the dashboard sends them between replies). They wait, saying so, until you
    send something or choose Send.
  - **Commands and files don't wait.** A command does its work when sent (`/model` an hour late
    is a surprise), and files upload before their message, which needs the gateway. Both stay in
    the box, and the chat says why.
  - **Rooms don't hold.** A room message fans out to every member at once and starts several
    turns; held for an hour, it lands in a conversation among Bots that moved on. The room's box
    stays disabled offline, as before, and a failed send goes back into the box (`unsent`).
  - **Widgets don't either.** Offline a widget's prompt is refused at once (Inline widgets, below):
    sent later it would answer a click from long before.
- **Compression is the gateway's.** Hermes turns on permessage-deflate for non-loopback
  connections, and `URLSessionWebSocketTask` takes it, so nothing is needed here.

## Gateways

- **Two at most, one in use.** The developer wanted their own gateways side by side, but chose
  switching over a merged list: a messenger with one live connection stays small, and the cap
  keeps battery and connections in check on iPhone. The one you leave disconnects fully; its sign-in,
  cache, drafts and sidebar stay on the device (`AppModel.leave(forgetting:)`), so
  switching back shows it at once. Chat IDs stay bare (every gateway has `default`), so anything
  that outlives a switch is per gateway: the cache, drafts and sections by address, and the open
  chat and Quick Message recipient, which `@AppStorage` keeps under one key each, are swapped in
  and out of each `SavedGateway.remembered`.
- **`gatewayAddress` still names the gateway in use,** beside the new `gateways` list, so an install
  from before migrates without signing in again and an older build still finds its sign-in.
- **Notifications say which gateway sent them by an ID the device made.** Each `SavedGateway` has a
  random ID that the device gives the usual-bot plugin (0.5.0) with its registration; the plugin seals it
  into each notification and clear, and mixes it into the thread HMAC. A gateway often doesn't know
  the address you reach it by, and the ID reveals nothing. The relay registration, its seal key
  included, stays one per device. The plugin reports its `version` in `GET /settings`; with two
  gateways, an older plugin's notifications can't be routed, so tapping one only opens the app and
  that gateway's settings ask for the update. With one gateway nothing changes.
- **The notification extension reads gateway names from the push keychain group** (`GatewayNames`),
  not an App Group: it has none, and adding one means new provisioning profiles. It names the
  gateway in the subtitle only while two are saved.
- **Leaving a gateway tells its plugin no chat is open,** or it would keep treating the last chat as
  being read and never notify about it.
- **A notification's switch is per gateway, on the device's own list:** off removes the device from
  that gateway's plugin and also silences the app's own alerts from it.
- **A setup code is the address and a name, never a sign-in** (`GatewaySetup`, a
  `usualbot://setup` link, so the iPhone Camera opens it too). Whoever scans it signs in in the
  browser as usual, and the app asks "Add …?" first: a link anyone can make never connects on its
  own. The question names the host as the link encodes it; the link's name is anyone's choice, so
  it shows only below, as one plain line, and one that looks like an address is dropped. The address must spell out `http://` or `https://`; a public `http` one is refused with the
  typed field's words, and a home-network `http` one is warned about in the question. Hermes has
  nothing better to build on: its `pairing.*` and `/api/pairing` approve users of messaging platforms
  (Telegram and the like), not devices, and the contract has no device-code sign-in.
- **The plugin's dashboard page shows no code.** It's a hidden 4 KB tab, a QR encoder in it isn't
  small, and the Webapp setup runs with the dashboard off. The Mac's Settings › Gateway shows it.
- **The Mac reads a code from a picture, not the screen,** which would need Screen Recording.
- **Hermes Cloud machines come through a Hermes the app is already signed in to** (Hermes 1.0's
  `/api/cloud/*`, under that Hermes's default-profile Nous sign-in). The app holds no Nous
  sign-in of its own. A machine is saved as an ordinary gateway whose `TokenSet` is a machine pass
  (`provider == CloudMachines.passProvider`, no refresh token) and whose `SavedGateway.cloud` names
  the home gateway, machine and Nous account. The machine's Webapp takes the pass as a bearer on
  every route, `ws-ticket` included (`dashboard_auth/middleware.py`'s native bearer path), so only
  renewal differs: `AuthSession`'s `renewal` asks the home for `/api/cloud/agents/{id}/token` with
  the current pass as `rejectedToken`, so the answer is always a new one. 403, 404 and 409 there, or
  a home no longer saved, end the machine's sign-in (`signInRequired`); anything else is retried
  like a network failure.
- **Only Add starts a machine, after a confirmation.** Listing reads Hermes's cache (which re-lists
  Nous, not the machines), and the iPhone's background check-in skips a Cloud gateway. A
  notification's warm-up still connects: the machine that sent it is awake.
- **The machine counts against the two-gateway limit.** The list stays, with Add off and one line
  saying to sign out of one; there's no exception for Cloud machines.

## Settings › Gateway (the checkup)

- **The plugin installs with `plugins.manage` per profile, not `POST /api/dashboard/agent-plugins/install`.**
  Both run Hermes's `dashboard_install_plugin` and take the same source (`_resolve_git_url` reads
  `owner/repo#subdir` and `owner/repo/subdir` alike), but the REST route installs only into the
  dashboard's own profile (`_plugin_mutation` → `_config_profile_scope(None)`), and the plugin
  belongs in every profile (The gateway plugin, above). For the same reason Update installs again
  rather than calling `/agent-plugins/{name}/update`.
- **The gateway restarts at once only when Hermes says so** (`restart_required`), but an install or
  update of the plugin is owed a restart anyway (December 2026): Hermes 1.0.3+'s live reload of an
  updated plugin answered `false` and left its routes calling code the process didn't have
  (known-issues › Push notifications). The plugin's row says so, with a confirmed Restart, until
  `/settings` answers from another `process` than the install's; the plugin's own `restart_owed`
  covers an update made any other way (read from Hermes 1.0.6's `plugins_activation._go_live`,
  never run on a live gateway). Not dropped for 1.0.3+ even with the plugin's fix: unproven on
  every Hermes the app supports (before 1.0.3 the update doesn't run until a restart at all).
- **A restart counts only when the gateway went down and came back, or another process answers.**
  `POST /api/gateway/restart` runs `hermes gateway restart --interrupt` in a child, which stops
  running replies, and answers 200 whatever the child then does: Hermes folds a request into a
  restart from the last 10 seconds, the child can refuse, and a container whose main process the
  gateway was may not come back. The app polls the public `/api/status` for at most two minutes from
  the request: down is no answer, or `gateway_running: false` from a separate dashboard. Came back
  after going down: restarted. Answered throughout (16 seconds): restarted only if the plugin's
  `process` changed, else "Hermes didn't restart". Nothing by the limit: "Hermes hasn't come back
  yet"; a later answer from a new process still clears the plugin's row. A second restart while
  one runs says "Already restarting."
- **The plugin's own restart row goes only when its `process` changed** (for a plugin older than
  0.22.0, when the gateway went down and came back). The process is the one serving the plugin's
  routes: the gateway itself with its Webapp, but a separate `hermes dashboard` (Hermes Cloud's,
  the Docker image's s6 service) isn't restarted by this route. There `/restart` and other plugins'
  Restart say Hermes restarted, as before, and the plugin's row stays until the dashboard restarts
  (read from Hermes 1.0.6's source, not run). A Hermes without the route gets "Restart Hermes where
  it runs to finish".
- **Failing presence reports name an update only when one waits.** A 409 from the plugin, or an
  owed restart, reads "Restart Hermes to finish the plugin update"; three 5xx in a row (a proxy's
  502 is enough) only say the plugin keeps failing and that a restart may fix it.
- **`/restart` runs only typed alone in a chat's message box** (`ChatThread.sendFromBox`; ⌥Return
  does the same), also while the chat's session is still opening or offline: the restart doesn't
  use it. Everything else goes through `send`: shared text, Shortcuts, push-to-talk, calls,
  the ⌥Space panel, a Bot's widget page (`window.hermes.send`) and notification replies. Hermes
  refuses `/restart` from there (`slash.exec`, `gateway/session_commands.py` `refusal_hint`), so the
  chat shows "/restart didn't run: /restart only runs in a messaging chat (Telegram, Discord,
  Slack, ...)." and nothing restarts (read from the source, not run).
- **A Hermes update is offered only when `can_apply`** (git installs) and isn't a step back
  (`rollback_to`). Before it starts, `active-work`'s count says what stops. Progress is the newest
  receipt, counted only when its `action_id` is this run's, plus the `active-work` count while
  Hermes waits for idle; a poll that fails reads as the restart. Cancel shows until then: Hermes
  answers 409 once files change, and the row keeps following the update. Once done, the check runs
  again with `force=true`, past Hermes's day-long cache.
- **The model row is the main Bot's** (`/api/model/info?profile=default`). Providers show by the
  name people know (`MainModelInfo.providerName`).
- **"iPhone can connect" is "the address isn't loopback"** until a check from another device
  exists. A loopback gateway is a Worth Doing row on the Mac instead.
- **A route a Hermes doesn't have hides its row**: a failed read leaves `mainModel` or `update`
  `nil`. Offline, the page and You're In say they'll check when you're back.
- **You're In shows once per address on a device** (`youreInShown` in defaults), when sign-in adds
  a gateway that wasn't saved. Signing in again to a saved one doesn't show it.
- **Plugin updates and config problems need Hermes 1.0, detected per feature.** `plugins.manage`
  `check` (read-only; 0.23.x answers 4017 "unknown plugins action") and `GET /api/config/issues`
  (0.23.x has no route). Both are asked of the main Bot (`default`) first; if that fails, the rows
  stay hidden and no other Bot is asked. Profiles come from `profiles.list`, not the roster, which
  may not have loaded at connect. Both are read after the rest of the checkup, at most hourly
  (`refreshSlowParts`), because `check` asks each plugin's source (git `ls-remote`, feeds; 10 s
  each) and every reconnect refreshes the checkup.
- **Update All updates each listed plugin with `plugins.manage update`, not `update_all`.**
  `update_all` would also move the Usual Bot plugin (it's a git install) off the version this build
  offers, and answers only at the end. The app's own plugin and the two it replaced are never listed.
  An update answering `consent_required` or `scan_blocked` changed nothing; the app doesn't send
  `accept_capabilities` or `force` itself but offers Ask Hermes, so someone reads the delta or
  findings first. `needs_fixing` is shown as "its update address changed" (the only two cases in
  1.0's `plugins_updates.py` are an `update_url` that changed or appeared), and Hermes's own words,
  which name a terminal command, go to the main Bot instead.
- **Config problems never send by themselves.** Ask Hermes to Fix opens Ask Hermes filled in with
  the message, the hint and the Bot's name and profile.
- **The demo's plugin is missing only in the checkup** (`GatewayCheckup.demoPluginMissing`, Atlas
  and Ops by default): the Plugins sheet and Notifications keep showing it installed, which other
  demo states rely on. `--demo-plugin=` picks one still.

## Built-in Tailscale (iPhone)

- **iPhone only on purpose.** TailscaleKit (`swift/` in `tailscale/libtailscale`, BSD-3) runs a
  userspace node inside the app behind a SOCKS5 loopback proxy (`Packages/Tailnet`,
  `App/BuiltInTailscale.swift`). On iPhone that costs one platform condition and an `#if os(iOS)`;
  a linked-but-off Mac build would need a universal macOS slice (Tailscale's `make macos` builds
  Apple silicon only), ship about 20 MB unused and put the Go framework in the Mac app. It adds
  about 21 MB to the iPhone app, and tsnet uploads node logs to Tailscale (logtail) like
  Tailscale's own clients.
- **Gateway sign-in goes through an in-app web view over the proxy** (`TailnetSignInPresenter`),
  since `ASWebAuthenticationSession` loads pages outside the app. Google refuses web views inside
  apps (`disallowed_useragent`), so a navigation to `accounts.google.com` ends that attempt with an
  alert and later sign-ins use the system sheet, which needs the Tailscale VPN for that sign-in;
  tokens then refresh through the built-in device. Posing as Safari would avoid it, and Google's
  policy forbids it.
- **The node stops once the app lets go of the gateway in the background** (after `BackgroundLink`'s
  grace period and after a background check-in) and starts on the next gateway request: iOS cut a
  suspended node's sockets, and its UDP receivers and link monitor never recovered (DERP-only,
  errors in a loop).
- **The framework is downloaded, not committed or built.** `Packages/Tailnet/Package.swift` fetches
  `TailscaleKit.xcframework.zip` from a `usual-labs/tailscalekit-build` release by URL and
  checksum. That repo's manually run workflow builds a libtailscale commit, zips it with
  libtailscale's LICENSE, attests it and publishes an immutable release; to update Tailscale, run it
  (trial first) and copy the new URL and checksum. Tailscale publishes no prebuilt TailscaleKit;
  committing it (69 MB per version) or building it in every build (Go) were rejected.
- **The credits are the README's License section,** which Settings › Licenses and Credits opens; it
  carries libtailscale's BSD-3 notice, copied from the LICENSE in the framework's zip. A new
  TailscaleKit release with a changed LICENSE needs it copied again.
- **Signing out of Tailscale goes through LocalAPI on the loopback port,** because TailscaleKit's `logout()`
  isn't public.

## App lock

- **Off by default, behind `LAContext`'s `.deviceOwnerAuthentication`,** so biometrics fall back to
  the passcode or login password and the system handles repeated failures; the app adds no lockout.
  `AppLock` (HermesKit) holds the policy: every launch starts locked while it's on; time away counts
  from the first time the app left the screen (iPhone), lost the focus beside another app (iPad),
  or stopped being active or the screen slept (Mac), on `ContinuousClock`, which counts sleep and
  ignores the wall clock; only using the ⌥Space panel starts it again. A timer locks once the time
  is up, so a Mac window left in view behind another app is covered too. Turning it off asks first.
  It asks by itself once per lock (`askIfDue`): Face ID's own sheet takes the app off the screen
  and back, and asking again on that return would loop after a cancel. Leaving while it asks
  doesn't count as away, for the same reason.
- **The setting is in the Keychain** (`KeychainAppLockStore`, an item of its own), not
  `UserDefaults`, where a launch argument (`-appLock NO`) or `defaults write` would turn it off
  without asking. It's readable after the first unlock; a launch that can't read it yet starts
  locked and reads it again on the next return. The demo and tests keep it in memory.
- **No passcode, no question.** With the lock on and the passcode later removed, `check` opens
  without asking and the cover says why: otherwise the app would stay locked with Settings under
  the cover, and removing the passcode took the passcode anyway.
- **Only the view locks.** The model, the link, notifications and the outbox keep running. iPhone
  covers with a window of its own above the app's (`App/LockCover.swift`), so sheets and alerts are
  covered without being closed; the Mac overlays each window's root (`coveredWhileLocked`), keeps it
  running so a voice chat or a reply carries on, disables it so it takes no typing, and covers
  sheets and popovers with AppKit (`LockedSheets`), since each is a window above its window's
  cover: those open when it locks and any that show while it's locked. Quick Look closes. Links
  (`AppModel.open`, so `usualbot://`, the app icon's quick actions and setup codes) wait for the
  unlock rather than open a sheet behind the cover, except a share, which only sends. The menu
  bar's commands are off while locked (`UsualBotCommands`). Behind
  the cover nothing counts as seen (`appIsLocked` in `LooksAtWindow`), so the open chat still
  notifies and isn't marked read, and Siri's voice chat waits (`ThreadPane.callAsked`).
- **The app switcher cover is on even with the lock off** (iPhone): the window is covered in
  `didEnterBackground`, before iOS takes its picture. The cost is a glimpse of the cover on return.
  With the lock off, swiping up into the switcher from a chat still shows it live: covering on
  resigning active would also flash the cover for Control Center and every banner, for everyone.
  With the lock on it does cover then, on iPhone only: on iPad another app beside this one takes
  the focus while this one is still on screen, so there the time away starts instead.
- **Mac:** the ⌥Space panel and the push-to-talk key ask before they open or listen, and the
  panel doesn't count as being away; the menu bar keeps
  its count but swaps "Waiting on you" for an Unlock item, as the rows name commands.
- **Other processes are left as they are.** Widgets hold names and states, never message text (`Glance`); the share extension lists only names. The notification
  extension doesn't strip text while the lock is on: it can't tell whether the device is unlocked,
  and the system's Show Previews: When Unlocked does exactly that, so Settings › Privacy points
  there and to the app's own Show previews.
- **Siri and Shortcuts:** sending and running a routine still work while locked (they show
  nothing back). Ask a Bot refuses while locked (`ShortcutHost.checkUnlocked`), as Shortcuts and
  Siri would show the answer with nobody unlocking anything.
- **Demo:** `--demo-locked` starts the demo locked without saving the setting. A fresh Simulator
  has no passcode, so Unlock opens without asking there.

## Reporting a problem

- **Nothing is uploaded.** The report goes only where the user sends it: Share (which offers Save to
  Files, Mail and AirDrop), Save on the Mac, Copy, or a prefilled GitHub issue opened in the browser
  for them to read and submit. No endpoint, and never the push relay: an upload would be a service
  holding users' diagnostics, which "private" rules out. Share comes first; GitHub second, as the
  repository is public and an issue is public too, which the form says, along with the link itself
  reaching GitHub and the browser's history before the user submits. A report too long for a link
  even without its events is copied, and the issue opens asking for it to be pasted.
- **The report is an allowlist.** Only fields and event names `ReportRedaction` lists, with plain
  values, go in; anything it doesn't know is left out. The gateway's address becomes its kind (a
  Tailscale, local network or public address, the last shown as `hermes.example.com`). The link's
  own error words, the gateway's messages and the signed-in account stay out: they can quote the
  gateway or name the user. The form shows every line that goes.
- **The screenshot is off until the user includes it.** It's of the app's own window, shown in the
  form, and goes as it is, chats included: nothing is blurred out of it. It can't go in a GitHub
  link. The Mac takes it from the main window; the iPhone takes it as the form opens, so from
  Settings it shows Settings.
- **Error codes say only the kind:** `UB-CONN-…` for the link, `UB-SIGNIN-…` for signing in,
  `UB-REPLY-…` for a failed reply, with an HTTP status where there is one. They're listed in
  `docs/guides/error-codes.md`, and a shipped code keeps its meaning.
- **Crash reports:** kept by default on the device, offered once on the chat list, an allowlist
  like the problem report, and never sent. A second MetricKit subscriber keeps crash diagnostics
  whether Record diagnostics is on or not. The card shows only when an unoffered report file
  exists, never from the run marker alone. Share hands the person a file; nothing is uploaded.

## The web client

Usual Bot for the web (`Web/`) has the apps' features in a browser, self-hosted. Its decisions (why
a server sits between the browser and the gateway, one account per deployment, Web Push from the
plugin, updates and releases) are in [web.md](web.md). Behaviour shared with the apps follows the
sections above; where the web can't, web.md › Not on the web says so.

## Not verified

- X post cards were seen in the iPhone Simulator with the demo's made-up post and with two public
  posts (text, photo, the author's picture, counts), in light and dark. Not seen: the Mac, a video,
  a reply, a quoted post, and X refusing or limiting the requests.

- Bots' avatars from the app were seen only in the Simulator, with a locally signed build of the
  demo (`--demo-widgets`), in a view since removed. Not seen: the Home Screen and Mac widgets, an
  uploaded picture, and a real iPhone.

- Hermes Cloud machines were written from the 1.0 source without building or running anything (the
  batch's rule); `CloudMachinesTests` were written but not run. Unchecked on a real gateway: the
  shape of `/api/cloud/machines` against Nous, a machine's Webapp accepting the pass for the socket
  and `/api/fs`, how long a pass lasts (`expires_in`; 300 s assumed when absent), how long Start
  takes (the app waits about three minutes), and whether a scale-to-zero machine that's
  `isSleeping` but `RUNNING` needs Start or wakes on its own when opened.

- Phone access was written from the connector's source (v2.0.2) and not built or run;
  `PhoneAccessTests` were written but not run. Unchecked: EventKit, Contacts and Core Location on a
  device (permission prompts, reminders fetched off the main thread, a location fix within 15
  seconds), the Webapp serving the connector's routes with `?profile=`, a wake-up push answered in
  the background, and the connector on Hermes 1.0 still speaking protocol 2.

- Bring Over was written from source and not built or run, and never against a gateway: that a
  main Bot runs `hermes migrate grok-bot --source <uploaded file> --bot <name> --yes` as asked,
  that `hermes migrate` passes `--yes` and `--bot` on to the importer, and that the profiles it
  makes show up in the roster under the importer's slug.
- Setup codes were written from source and not built or run: the iPhone's `DataScannerViewController`
  (only on devices that have it, so never in the Simulator), the Mac's Vision read of a picture, the
  Camera app opening `usualbot://setup`, and the "Add …?" alert over the connect screen.

- The iPhone strip of bars was written without building or running anything (the batch's rule);
  `ComposerBarTests` and the resize tests in `ConversationScrollTests` were written but not run.
  Unchecked: that `onGeometryChange` reports a newly attached reader's first frame (the fold
  reveal relies on it), the strip's look with the computer card first, and VoiceOver's order.

- Pausing Bots was written from Hermes `main` source and the contract, not built or run (the
  batch's rule); `BotPauseTests` were written but not run. Unchecked against a gateway: `process.stop`
  and `subagent.interrupt` on the shared owner, `delegation.pause` from a remote client
  (`session:control`), and a `ui_meta` namespace other than `hermes-bots` riding `profiles.list`.

- Reply times were written without building or running anything (the batch's rule);
  `ReplyTimeTests` and `ReplyTimeWordsTests` were written but not run. Unchecked: how
  `Duration.formatted`'s narrow units read in other languages, that `member_activity.started_at` is
  Unix seconds on a real gateway (the contract says only "number"), and the `TimelineView` staying
  still in a covered Mac window.

- The app lock was written without building or running anything (the batch's rule);
  `AppLockTests` were written but not run. Unchecked: the switcher picture with the cover, the
  cover window over sheets, the keyboard and VoiceOver on iPhone; whether the Mac's
  LocalAuthentication prompt shows while another app is in front (the ⌥Space panel asks then); an
  `NSHostingView` added over a SwiftUI sheet's or popover's content view on the Mac, and spotting
  popovers by their window's class name; whether `UsualBotCommands` redraws when the lock changes
  (an `@Observable` read in a `Commands` body); and the Keychain item on a Mac build whose signature
  changed, which may ask before it's read, as the sign-in's does.

- The ⌥Space panel's screen grabs were written without building or running anything (the batch's
  rule). Unchecked: the Accessibility read in the sandboxed, TestFlight-signed app (Mac App Store
  apps such as window managers do it, but App Review may ask why); that SwiftUI doesn't also fire a
  closed menu's ⌥⌘1–3 (the panel answers them first in `performKeyEquivalent`); the area picker's
  coordinates on a second screen above or left of the main one; and whether the panel survives
  macOS's Screen Recording alert taking the keyboard (it likely closes; the chips and the "turn it
  on" line wait for the next open).

- Report a Problem and error codes were written without building or running anything (the batch's
  rule); `ProblemReportTests` were written to fail first and not run. Unchecked: the Mac window
  snapshot of the main window (`cacheDisplay` of a SwiftUI window, Liquid Glass included), the
  iPhone's `drawHierarchy` with a sheet up, `ShareLink` with a text file and a PNG together, the
  Mac's `fileExporter` for a `DataRepresentation`, and how long a GitHub issue link may be before
  the browser or GitHub turns it away (the app keeps it under 7,000 characters).

- Long pastes, document scans and voice notes were written without building or running them
  (December 2026, a batch built and tested together afterwards). Not run: any of it. Unchecked in
  particular: that SwiftUI's `TextField` reports a paste as one text change on both platforms (a
  field that reports it in pieces would leave it inline), the Mac's ⌘Z monitor against the Edit
  menu, `VNDocumentCameraViewController` and Vision's `RecognizeTextRequest` on a device, a
  Core Graphics PDF of JPEG pages opening on the gateway, and a real gateway transcribing a note's
  `audio/m4a`.

- Approval cards (the Mac default, Return, 1 and 2, the “Allowed in this chat” line, folder and site
  cards), What You've Allowed and the answered-approvals line were written from source and the
  contract, not run. Removing an Always-allow rule has never reached a real gateway. A
  folder or site card has never come from a real sandbox; the demo makes one up.

- Export and the Library were written from Hermes source (`main` five days past v0.23.6:
  `gateway/session_tui_ops.py`, the contract's `session.export`) and not run at all, not even in the
  demo, when written. Unchecked: that an older Webapp without `session.export` answers -32601 (any
  other refusal is shown as an error and Export stays), how long a big chat takes to render, and
  Quick Look of a gateway file from inside the Library sheet on both platforms.

- Rich replies were written without building or running anything (the batch's rule). Not run: any
  of it. In particular unverified are Mermaid's `suppressErrorRendering` and SVG sizing in the
  frame, KaTeX's fonts loading under a `loadHTMLString` page with no base URL, WebKit's cache in
  `WKWebsiteDataStore(forIdentifier:)` keeping the CDN scripts offline.
- Failed turns, lost turns and `session.reclaimed` are read from Hermes `main` five days past
  v0.23.6 (`tui_gateway/prompt_turn.py`, `agent/error_surface.py`, the contract) and not built or
  run when written, not even in the demo; `TurnFailureTests` were written but not run. Unchecked: a
  real provider failure, a gateway restarted mid-turn, the Webapp's settings routes opening from the
  card, and a room's `turn.failed` with `reason_code`.

- Plugin cards and a Bot's live reaction were written from Hermes `main` past v0.23.6
  (`gateway/plugin_cards.py`, `gateway/session_completion_notes.py`,
  `tools/react_to_message_tool.py`, the contract) without building or running anything;
  `PluginCardTests` were written but not run. Unchecked: a real plugin's card on the Webapp, and
  whether the Webapp sends `message.reaction` at all (`desktop_ui.emit` needs an emitter, which the
  official app's gateway installs).

- Tappable dates, places, numbers and paths were written without building or running anything
  (the batch's rule); `DetectedTextTests` were written but not run. Unchecked: what
  `NSDataDetector` takes on real replies, whether SwiftUI `Text` on iPhone honours the run's own
  `foregroundColor` on a link (if not, the detected words show in the tint, link blue in a reply,
  and the tap needs another route), the
  confirmation dialog and the Calendar sheet presented after it, Calendar opening the Mac's `.ics`
  from the sandbox's temporary folder, and VoiceOver reading the custom actions.

- A bad network ran against fakes (a scripted gateway on the recorded chat turn) and in the demo
  (`--demo-link-down`, `--demo-no-network`). `session.events.since`, `omit_messages` and the ping
  in the read loop are from Hermes v0.23.0 source. Not run: a real gateway over a bad or changing
  network, an iPhone device moving between Wi-Fi and cellular, and how often a real catch-up gets
  `snapshot_required`.

- Working after a reply (background processes and running routines) ran against fakes and in the
  demo (Mac, iPhone Simulator). The fields and calls were read from Hermes v0.23.0–0.23.4 source.
  Not run against a real gateway: when in a run `live_execution` appears, `process.list` on the
  Webapp for a process started in a turn this app didn't send, and `cron.changed` for a
  non-launch profile.

- Bot-to-Bot folding ran against Hermes 0.23.0's stored rows and runner output, copied into tests,
  and in the demo. Not run: a live `message_agent` on a real gateway with the app watching both
  chats (that `tool.start` carries `args`, and the answer arriving live), a fan-out's answer, a peer
  gateway's Bot, and whether Bots follow the plugin's reply note.

- Two gateways ran only in the demo (two made-up gateways, Mac and iPhone Simulator) and against
  fakes: switching, Sign Out going on to the other gateway, Add Gateway and Cancel, renaming, and
  the push registration's gateway ID. Not run: two real gateways, plugin 0.5.0 on a gateway, a
  tagged notification reaching a device and opening on the other gateway, the subtitle naming the
  gateway, clears scoped to one gateway, and the new-notification dot from real notifications.

- Waiting on you everywhere and the widgets were written without building or running them
  (December 2026, a batch built and tested together afterwards). Not run: any of it, the widget
  extension on either platform, `privacySensitive` on a locked iPhone's Lock Screen, and
  Xcode-managed signing making the `.Widgets` App ID with the App Group.
- Sending from the share sheet (2026-12) was written without building or running anything: not
  run in the Simulator, on an iPhone or on the Mac, and never against a gateway. Unverified: the
  extension's memory with a 10 MB file or a large HEIC, the two processes renewing a sign-in at
  once, Local Network access from the extension, the Darwin notification reaching a sandboxed Mac
  app, a hidden launch from the Mac's Share menu, and suggestions showing in the top row.
- Sharing from other apps, as the extension opening the app, ran on 2026-11-22 in the iPhone 18 Pro
  Simulator (iOS 27.0) with `--demo --demo-share`: a page from Safari opened Usual Bot on Send to,
  in light and dark, picking a Bot put the link in its message box, and Don't Send deleted it. Not
  run: a signed build on an iPhone, the Mac's Share menu (the extension needs a build signed for a
  team with the App Group), files from Photos or Files, a room, and VoiceOver.
- Goals ran against a throwaway Hermes 0.23.1 gateway with a stand-in model and a stand-in judge,
  from a script on its socket (`canonical-protocol.md`), and in the app only in the demo. Not run:
  the app itself on a real gateway; anything on the dashboard, whose goal calls and events are
  from the source only (it ends a reply before judging it, which `isCheckingGoal` covers); an
  approval or question during a goal's turn; a goal parked on a background process; quality
  gates and contracts (`/goal gate`, `/goal draft`), which the bar doesn't show; and the official
  app showing the same goal.
- Siri, Shortcuts, quick actions and `usualbot://` text links were written without building or
  running them. Not run anywhere yet: the intents in Shortcuts and
  Siri, a background run on an iPhone (how long iOS lets one wait, and the link it holds), the
  quick actions' scene delegate beside SwiftUI's scene, and the Action button.
- The message queue ran against a throwaway Hermes 0.23.1 gateway with a stand-in model, from a
  script on its socket (`canonical-protocol.md`), and in the app only in the demo, on the Mac and
  in the iPhone Simulator. Not run: the app itself on a real gateway, an iPhone device, a queued
  message behind an approval, the official app showing the same queue, and `queue_full`.
- Read state: its routes were run on the developer's gateway on 2026-11-08 by a script signed in
  the app's way (native PKCE on the dashboard): the snapshot, a PATCH on a hidden Bot Chat, a stale
  revision's 409 and `sessions.changed` on the dashboard socket. The app itself hasn't: a Mac and an
  iPhone clearing each other's counts is untested. Mark as Unread (`unread: true`, and reading a 0
  back) is from the Hermes source and fakes only; whether the official app shows a hidden Bot
  Chat's 0 as unread is unchecked.
- The `usual-bot` plugin ran under Hermes's own code (`2bd378ed1b`) in a throwaway home: the
  installer over the old plugins, Hermes's plugin loader, `_collect_pre_llm_call_context` adding
  the context once and not again with its `api_content`, the dashboard routes in a FastAPI test
  client, and `dashboard_install_plugin` from a local git copy with a subfolder (blocked, then
  "caution", then installed with `force`). Not run: `plugins.manage` over the Webapp with the app's
  sign-in, a running gateway reloading it, a model's turn reading the context, compression moving
  a Bot Chat to a new session, and the app's Install button against a gateway.
- Settings › Gateway and You're In were written against Hermes's source and not built, run or
  tried: none of `/api/model/info`, `/api/hermes/update*`, `/api/gateway/restart` has been called by
  the app, and whether the Webapp takes the app's bearer on the update and restart routes is
  unchecked. The receipt's `outcome` values and `active-work`'s shape are from source only.
- The terminal drawer ran in the demo on the Mac (shell, commands, a running command's dot, light
  and dark), and the plugin's shell ran as a real `/bin/sh` on a pty in `test_terminal.py`. Not run:
  the shell route under Hermes's dashboard or Webapp (`_ws_auth_ok`, the router mounting), the app
  against a gateway, typing in the app (the demo was driven without taking the keyboard), whether
  live `tool.start` carries `args.command`, a Linux gateway, and VoiceOver reading the shell.
- The Browser view hasn't run in the app against a real gateway: the plugin's feed and `BotBrowser`
  were each tested on their own (`BotBrowserTests`, and a script client on the developer's gateway).

- These live activity cases have only run from fakes, never from a real turn: provider waits,
  compression status, `tool.progress` (MCP tools only), `notification.show`, `reasoning.delta`, and a
  helper still running when its turn ends (in live runs it finished first). To-do lists, helpers and
  all three room actions have run through `AppModel` on a live dashboard socket, but not in the real
  app window: its UI was checked in the demo.
- Sections against a live gateway: `profiles.configure` is confirmed from the Hermes source only,
  never run on the app's dashboard socket. Esc in the name field hasn't been run, because it
  needs the real keyboard on the Mac. Dragging between sections and the pinned chats was tried by
  hand in the demo (November 2026), not in the rail.
- Agent defaults against a live gateway; they're left out of shakedowns because they change an
  agent's default model everywhere.
- iPhone on a real device beyond sign-in: calls, dictation and GPT-Live audio routing.
- Gateway dictation has run only against fakes (`GatewayTranscriptionTests`) and in the demo, which
  fakes the upload. Not run: any real gateway (upload, live stream, `stt-lease`, the error texts),
  the unnamed ticket opening `transcribe-stream`, the legacy dashboard, a 10-minute recording, and
  **Try Again** on a real recording.
- Gateway calls have run only against fakes (`GatewaySpeechTests`, `GatewayCallTests`) and in the
  demo, which speaks with the device's voice through the same PCM path and fakes the upload. Not
  run: any real gateway (`speak-stream`, `/speak`, `tts-lease`, the error texts), the unnamed
  ticket opening `speak-stream`, Edge through ffmpeg, how long the first sentence takes, the
  turn thresholds on real rooms and microphones (the room-following bar has run on spoken clips
  through the Debug call feed, not a microphone), and barge-in against echo on a device.
- Notifications through the relay were run on the developer's gateway on 2026-11-05: sealed replies
  reached a Mac and an iPhone and opened in the extension, an open chat on either kept both quiet,
  and muting a Bot on one device left the other hearing it. Not yet run: a room approval, a `/bg`
  task, a routine's message and Apple rotating a token. TestFlight builds of 0.3.0 on the same Mac
  and iPhone moved themselves to Apple's production service and got their tests the same day. iOS
  background check-ins can't be forced in the Simulator, so `BackgroundLink` has only run through
  unit tests of `AppModel.checkIn`.
- Apps against a real gateway: nothing in the Apps tab has run against one, by design, since it
  changes real agents. The routes, bodies and flow states are read from source and run against fakes
  and the demo. Unknown: whether the native sign-in's bearer passes `_require_token` on `/auth` and
  `/oauth/flows` (it should, as `native_http_principal`), how long a real test or catalog install
  takes, and `reload.mcp` on either dialect.
- Routines against a real gateway: create, edit, delete, Run Now and past runs have run only against
  fakes shaped from the Hermes source and in the demo, never on a gateway, because each costs money
  or changes a real agent. The iPhone layout of the routine sheets hasn't been looked at. Templates
  (`/api/cron/blueprints` and `/instantiate`) were run on a real gateway on the Mac: the catalog,
  creating from one, a bad time's message, Run Now and Delete.
- Managing Bots ran on a real gateway (Hermes `bf0203a794`) on the Mac, with throwaway Bots: create
  (it chats at once), rename, picture, remove picture, delete (about 2 s) and renames by `hermes
  profile rename` with the chat open. Unknown: delete while that Bot is replying, whether
  `share_auth` copies sign-ins the way the desktop expects, a room turn addressed to a deleted
  member, the picture in the official app, and the iPhone sheets on a gateway.
- The vault beyond a loopback client on the legacy dialect: `vault.unlock_prompt` and `vault.code`, a
  real password manager, a client on a remote address, and the authority path. Sign-in, secret cards
  and the background bar were run against a real gateway on the Mac and in the iPhone Simulator,
  and sudo and adding a login on the Mac. Scrolling away from a chat's end was tried only on the Mac.
- Pull-request and issue chips were written from the Hermes 1.0 source (`hermes_cli/web_routers/git.py`,
  `linear.py`, `github_pr_preview.py`, `linear_issue_preview.py`) without building or running
  anything; `TrackedLinkTests` were written but not run. Unchecked: a real gateway's answers and
  404 bodies, that a 0.23 gateway's 404 for the routes is recognised, the chip's context menu
  winning over the message's touch-and-hold on iPhone, and `onInSight` in the ⌥Space panel.
