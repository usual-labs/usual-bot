# Usual Bot: cross-project known issues

Record a new issue as symptom → source-supported cause → verified fix or explicitly unverified
recommendation → prevention and status. Once fixed, keep only the trap and how to avoid it.

How the apps are built, and the traps that come with that, are in [mac.md](mac.md) and
[iphone.md](iphone.md). This page has what goes wrong around them: gateways, Apple, GitHub.

## CI and releases

- **iPhone releases ship from the Xcode in `.xcode-version`.** `scripts/xcode.sh` selects it on
  GitHub's runner (`/Applications/Xcode_<version>.app`), fails there if it's missing, and warns on a
  Mac with another one. With Xcode 26.6 on CI and 27 on the Mac, code that built locally failed on CI
  three times in twelve days. When the pinned Xcode moves to another runner image, change `runs-on` in
  `native.yml`.
- **GitHub's macOS runners sometimes never start.** A job waits about 15 minutes and ends cancelled
  with "The job was not acquired by Runner of type hosted", though nothing is wrong with the change.
  Re-run it; it isn't a failure to investigate. On 24 and 25 December 2026 it hit about every other
  run. So nothing a merge waits for should need a Mac: the Swift has its own workflow, Native, after the
  merge, and `scripts/check.sh mac` run locally is the only check of it before.
- The required status check `build` is CI's last job, which passes only when every job the change needs
  passed. Add a new CI job to its `needs` and to `scripts/ci-jobs.mjs`, not to the ruleset, and keep its
  name: renaming it also needs the repository's branch rule updated. Filtering that workflow itself by
  path (`paths:`) would leave the required check pending forever on a skipped pull request; skip jobs
  instead. A check that reads a new folder needs that folder in `scripts/ci-jobs.mjs`.
- **A run on main is never cancelled:** when main cancelled its older run, merges every 10 to 30 minutes meant
  none ever finished.
- **A browser test that finds things by a key's name has to say it for a Mac and for the rest.** The tests run
  as Chrome on Linux, where ⌘ is Ctrl.
- Workflow actions are pinned to full commit SHAs. When adding an action, check both the pin and the
  repository's Actions allow-list.
- `CODEOWNERS` applies from the base branch, so a pull request that adds an owner isn't gated by it.
- Release setup and troubleshooting live in [the release guide](../guides/releasing.md). Maintainer
  credentials, account administration and release-session diaries don't belong in the public KB.

## Tests

- **The browser test "answers a question with one of its choices" is flaky on CI** (`Web/e2e/chat.spec.ts`;
  13, 21, 24 and 25 December 2026): Scribe's question card wasn't found within 10 s. In the 21 December
  trace the first look ran before the card was drawn; the screencast then shows the card from about 2 s
  into the wait, yet no later look found it, with no request in flight; right after the wait gave up the
  page drew Scribe's long history in a burst. So the page was most likely busy rendering that history
  (`pnpm dev`, React's development build) for the rest of the wait. About 60 local runs didn't repeat
  it. Read the run's `screen-test-traces-…` before changing the test.

## Mac

- **A letter shortcut goes through `keyOf`, not `event.key`** (`Web/src/features/shell/keyboard.ts`). On a
  non-Latin layout (Persian, Russian) `event.key` is the layout's own letter (ی on D's key), and with ⌥
  held it's another character on any layout. A key code alone is wrong too: on AZERTY the key where a US
  keyboard has Z is W. `keyOf` takes a Latin character as it is, and the key's place otherwise.
- **A screenshot's floating thumbnail takes its file away once dropped.** macOS keeps no copy, so a file
  read when the message goes would be gone. `takeIn` (`Web/src/features/composer/attachments.ts`) reads a
  drop or a paste at once and whole. Any new place that takes files should go through it.
- **The plugin hears one chat on screen.** Its presence names a single chat, and only the window in front
  reports (`otherPages.anotherIsFront` in `Web/src/model/notifications/center.ts`), so with a chat's own
  window and the main one both showing chats, your iPhone can be notified about the one behind. This
  Mac's own notifications know them all. Not checked on a real gateway.
- **The Dock can keep a blank icon** after an icon is added, because the Dock and LaunchServices cache
  it per registration. Quit the app, `touch` the bundle, `lsregister -f <app>`, `killall Dock`, reopen.
- **The ⌥Space panel closes when it loses the keyboard,** so nothing in it may open a window or a macOS
  prompt by itself. `QuickPanel` (`Desktop/src/mac/quickPanel.ts`) keeps it open while macOS asks
  something (`holding`), and hides and brings it back around Pick an Area (`aside`).
- **Screen Recording often needs Usual Bot reopened** after it's turned on in System Settings; macOS
  offers Quit & Reopen, and says no to the app until then (`Desktop/src/mac/grabs.ts`).

## Gateway

- **Plugin updates and config problems are read from Hermes 1.0's source only** (`pluginUpdates.ts` and
  `configProblems.ts` in `Web/src/model/checkup`). Not yet seen on a real 1.0 gateway: whether `check`'s
  `name` is always what `update` takes (both use the plugin's folder name in the source), whether
  `/api/config/issues?profile=default` scopes like other profile routes, how long `check` takes with
  many git plugins, and whether a linked plugin in another profile always answers `update_available:
  null` (it reads as self-cloned), so it isn't listed twice. `min_hermes` isn't judged by the app; an
  update held for a newer Hermes fails with Hermes's own error.
- **Back Up and Restore hold the whole file in memory,** up and down
  (`Web/src/model/bots/botBackups.ts`), so there's only a spinner, no progress. Fine for the 100 MB Hermes
  takes; a larger Bot's backup is refused before it's sent. A 1.4 MB one went both ways on Hermes 1.0.3; a
  large one hasn't been tried.
- **A Restore cut off mid-upload can leave `usual-bot-restore-<id>.tar.gz`** in the Files page's
  folder (home, or `/opt/data` on hosted), as the delete runs only once the import answers.
- **A chat attaching mid-reply learns its session ID only after a second call.** The snapshot
  (`session.resume`) is followed by `session.events.since` for the reply so far, and events that come in
  between name a session no chat has yet. Dropped, a turn that ended then left the chat on "Writing…"
  until it was opened again, most often after tapping a notification, as the plugin pushes just before
  the turn ends. `EarlyEvents` (`Web/src/model/gateway/routing.ts`) keeps them, and the opening applies the
  ones numbered after the snapshot's `last_sequence`; the reply so far is read only up to it, so nothing
  shows twice.
- **The reply so far overlaps the snapshot's rows.** Hermes stores a stretch of text that ends in
  tool calls ("On it…") before the tools run (`agent/turn_tool_round.py`), so a mid-reply snapshot
  holds it as an assistant row while the replayed events hold its deltas too. `replyText`
  (`Web/src/gateway/canonical.ts`) splits the deltas at each text-less one and drops the stretches the
  running turn's rows already show, matched by trimmed text; otherwise the line showed twice until the
  reply ended and history was read again.
- **The gateway answers one socket's requests one at a time.** Each chat open (`session.resume`)
  builds an agent: about 1 s on an idle host, several on a busy one. Opening 11 chats at once on connect
  left the last ones, and the roster read behind them, past the 30 s call timeout; that dropped the link
  and the reconnect opened them all again, every 40 s (16 November 2026). So `attachChats`
  (`Web/src/model/gateway/chats.ts`) opens the chat you're waiting on first and the rest `backgroundOpens`
  at a time once it's open, and Bot pictures wait for it too. A roster read that times out on a link still
  open is skipped, not a reason to reconnect; the heartbeat closes a silent one. Don't add calls that fan
  out over every Bot on connect.
- **A gateway on the Mac you build on is slow while you build.** The launchd job Hermes writes
  (`hermes_cli/gateway_launchd.py`) has no `ProcessType`, so macOS clamps the gateway to Utility
  QoS (`sudo taskinfo <pid>`). With every core busy the same work ran 5–7 times slower than
  unclamped, pings took up to 11 s and a chat open over a minute; idle, no difference
  (29 November 2026). The scripts that build run at Utility for this (`scripts/low-priority.sh`): under
  the same load the gateway's work then ran at idle speed. Adding `ProcessType` `Interactive` to the
  plist by hand is reverted when Hermes rewrites it on its next restart or update; not verified live.
- **Bot-to-Bot messages are recognised by Hermes's wording.** The incoming message is an
  `internal_notification` starting `Message from 🤖 <name> (@<handle>): `, a note's body starts
  `[no reply needed]`, and the answer is a background process running `bot_mode_dm.py
  --run-delivery` (or `--fan-out`) whose last `{` line is JSON. If Hermes changes any of it, those
  turns fall back to how other notices look: nothing breaks, the fold and the push skip just stop.
  The apps (`Web/src/model/chat/botTalk.ts`) and the plugin (`turns.bot_sender`) each parse it; change
  both.
- **A Bot's live reaction can wait for the turn's end, or the next load.** The app places it only when
  the target is certain (decisions.md › Messages). A message you add while the Bot works waits for the
  turn's end; one whose turn also shows your answer to its question, or a card or routine's result
  after yours, can wait for the next load. "The newest user row" counts every row Hermes stores as
  `user` (`isUserRow` in `Web/src/model/chat/liveReaction.ts`); a hidden prompt (a widget's) is one too and can't be seen here, so
  a reaction by `newest_role` right after one lands on it. The model's line on a card, `[<plugin id>
  posted a card <ref>]`, also stands for its sidebar preview: if Hermes rewords it, the preview shows the
  line as it is.
- **A long Bot answer can arrive empty** (Hermes 0.23.x, NousResearch/hermes-agent#152075 and
  #156513, fixes open). Hermes keeps a process's last 2000 characters and cuts back to a newline,
  and the runner prints the reply as one line, so nothing is left. The asking Bot's chat says the
  reply didn't come through and offers the other Bot's chat, where it is.
- **A turn with an image stores what was added for the model in its text** (Hermes #71998,
  seen on 0.23.x). A text-only turn keeps `pre_llm_call` context and recalled memory in the row's
  `api_content`; an image turn carries it as a text part, and the row flattens it into `content`
  after the `[Image attached at: …]` line, so history shows our `<usual-bot-voice>` line and hides
  the image. `Web/src/model/chat/injectedContext.ts` cuts those blocks off user rows as history is read; a
  new tag the plugin adds needs adding there too. An image sent without words is stored as "What do you
  see in this image?"; `attachment.ts` hides that caption as Hermes's own history does.
- **History keeps no `message_agent` receipt,** only the call's arguments: the ack's `delivery_id`
  is gone after a reload. So an answer is matched to the earliest message waiting on that Bot (or on
  anyone). For the chat on screen the app also reads `bot_delivery.list` (Hermes 0.23.3 and later)
  and matches its rows to messages by target and preview, since the IDs are lost; a message to a
  Bot here then waits exactly while Hermes lists it. One to another gateway's Bot, or on a gateway
  without the method, stops "waiting" 32 minutes after it was sent, when Hermes stops waiting too
  (`answerWindowMs`). A call Hermes refused shows as sent after a reload.
- **MCP sign-in needs the gateway reachable from the browser** (source finding, unverified live).
  Hermes builds the OAuth redirect from the address the app used (`request.base_url`) unless
  `dashboard.public_url` is set, so the browser on the same device can usually reach it. A provider
  may still refuse a plain `http` redirect that isn't localhost, such as a Tailscale IP; the flow
  then ends in `error` with the provider's reason. The gateway's callback page says to return to
  Hermes, not Usual Bot.
- **A catalog install that fetches code reports nothing back.** `needs_install` entries run as a
  background `hermes mcp install` and answer `{background: true}`. The app reloads the list for about
  three minutes and says so if the server never appears; the install's log is on the gateway.
- **A secret is out of the chat, not out of the Bot's reach.** `request_secret` and skills save to
  the profile's `.env`, which Hermes publishes to its own environment. Hermes strips names that look
  like credentials from `execute_code` sandboxes (`is_secret_env_name`), but whether a terminal
  command can still print one hasn't been checked, so the app doesn't promise the Bot can't see it.
- **The plugin still imports private Hermes modules, so a Hermes update can quietly switch part of
  it off.** Hermes 0.23.6 publishes its plugin API (`hermes_cli/data/plugin_api.json`), and
  `hermes plugins validate` warns on the rest. With no public replacement: `request_secret`
  (`tools.skills_tool`'s capture callback, `human_input_request`, `human_wait_window`), the browser
  flags (`hermes_cli.browser_connect`, `config_backend.write_config_key`, `browser_section`), the
  dashboard routes' `hermes_cli.web_server_chat`, `session_surface`, the fallback for a gateway
  chat labelled `local`, which the public `session_source()` can't name, and for artifacts `bots.live_delivery` (waking a
  Bot) and `profiles._DEFAULT_EXPORT_INCLUDE_ROOT` (the main Bot's backup). A missing one turns that
  feature off rather than stopping a turn. 0.23.6 moved `human_wait_window` with no alias, which put
  typing a secret back on the tool's deadline until the plugin tried the new path first. Check the
  validator's import warnings after each Hermes release.
- **Hermes 1.0 Apps behaviour is read from source only** (v1.0.0): the empty catalog, the 410, the
  tools route's 404 for an unknown server, 0.23.6 answering that PUT with 405, and annotations on a
  test's tool rows. A gateway whose dashboard answers that PUT some other way shows no tool switches.
- **Removing an app keeps its secrets.** `_remove_mcp_server` deletes only the config entry: a key in
  the profile's `.env` and an OAuth token stay, and adding it again reuses them.
- **Run Now's request lasts as long as the run.** `POST /api/cron/jobs/{id}/trigger` runs the job
  inside the request, which can take minutes, so nothing on the way may give it a shorter limit. The app
  doesn't wait on it to show the run: it reads `live_execution`, and Stop (Hermes 0.22.6 on) ends the run
  while the request is still open. If the app loses the request (the iPhone suspends it, the network
  drops), the run goes on: the routine says to check its runs. A second press while it runs gets 409.
- **Stop is a request.** Hermes records it against the run and the run ends at its next check, well
  under a second for a script, an agent turn's next checkpoint otherwise; the detail says Stopping…
  until `live_execution` clears. A Run Now answered after a Stop keeps the Stop's words.
- **The week view's times are the app's reading of the schedule,** not the gateway's: it doesn't
  know Hermes's catch-up, quota holds or retries, and a natural-language schedule Hermes compiled
  ("every monday 9am") shows only its next run.
- **Script-only runs have no transcript.** Their rows in `/runs` have `cron_output:` IDs and only a
  180-character `preview`, so that's all a past run shows for them.
- **A run Hermes refused never ends its session.** The session is made before the pre-run check,
  which returns before the code that ends it, and `is_active` is only five minutes of activity: it
  read "Running" next to Run Now's "Finished". `parseRun` (`Web/src/model/routines/run.ts`) trusts
  `scheduler_owned` when it's there and calls an unowned, unended session with no messages "Didn't
  run". Only the newest run gets a reason (from the job); an older refused one says "Didn't run" alone.
- **An unpinned routine's clock is an offset, not a zone.** Read from `next_run_at`, it names
  "GMT+1" rather than Berlin, and its DST is right only for that run's date.
- **A reply to an Inbox result can't answer an approval here** (Mac; the iPhone has no Inbox). The run's
  session isn't a chat the app routes requests to, so an approval or question asked in it waits
  unanswered. The reply also stops showing if the link drops; reopening the result reads what was said.
- **Deleting a Bot can take several seconds.** Hermes stops its gateway first (up to 10 s) before
  removing the folder; the sheet shows Deleting… until the request ends.
- **The `/` menu offers `/undo` and `/retry`, which Hermes refuses in a Bot's chat** (`unsupported_command`, seen with
  its version of 18 December 2026). The chat says so. **Undo** on the message itself works. A Hermes that runs `/retry` answers
  "retry does not support media or unknown content parts" to one on a message with a photo: send it again with the image.
- **A real sign-in needs a gated gateway, which loopback isn't.** On `127.0.0.1` Hermes reports no
  `native_pkce`, so the app refuses it. To test sign-in without a real login, set `webapp.enabled`, a
  loopback `webapp.host`, a `webapp.public_url` on an `.invalid` name and
  `HERMES_DASHBOARD_BASIC_AUTH_USERNAME`, `_PASSWORD` and `_SECRET`, then `hermes gateway run` with
  `HOME` and `HERMES_HOME` in a scratch folder, so it isn't the machine's running gateway. One started
  on the machine's own Hermes home lists every profile in it, and the running gateway picks up a new
  profile by itself.
- **A gateway that restarts on a very busy Mac can sign everybody out.** Hermes gives each plugin 10 seconds to load,
  and its own password sign-in is one: past that it's skipped (`Failed to load plugin 'basic': load timed out`), so the
  gateway refuses every saved sign-in, and the apps drop theirs. Seen on a throwaway gateway with the load at 37,
  31 December 2026. Restart Hermes, then sign in again. Not fixed: `GET /api/auth/providers` is then without the provider
  the sign-in came from, so an app could keep it and say the gateway can't sign anybody in.
- **Connect on Welcome saves the gateway as `http://127.0.0.1:<port>`,** the address it found
  (`Desktop/src/thisMac.ts`). Not verified against a real Hermes: whether Nous sign-in finishes there when
  Web Access registered its callback for the LAN address (`webapp_access.sign_in_address`). An iPhone
  can't reach that address: it needs the gateway's Tailscale or LAN one.
- **A message still on its way to the queue when you Stop lets the hold go (Hermes 1.0).** The
  gateway holds only rows queued at that moment, and a new `prompt.submit` after it releases the
  hold, so the queued messages then run. Not seen; read in `gateway/session_queue_hold.py`.
- **In a chat this device never showed before, the NEW line follows the newest reply** until you leave it. With no time you
  last read it, the line counts back from the end (`newLineItem` in `Web/src/model/chat/readState.ts`). The demo's Atlas
  starts that way.
- **A message that waited beside a background result can show with Hermes's labels** (`[User message]`,
  `[Internal notification, not user input]`), and the result with it: Hermes may run the two as one turn and keep them
  as one row (`gateway/session_queue_batch.py`, since 17 December 2026). Not seen: tried with a background command, each had a
  turn of its own.

## Calls

- **Talking over a reply could steer it.** Stopping a turn takes a moment, and a message sent to a running
  turn steers it, so words said right after cutting the Bot off joined the reply being stopped. Calls
  wait up to 3 s for the turn to end before sending (`send` in `Web/src/model/voice/gatewayCall.ts` and
  `Mobile/src/call/onDeviceCall.ts`).
- **`speak-stream` frames split samples.** Hermes forwards the provider's HTTP chunks as they come
  (`ws.send_bytes(chunk)`), and most are an odd number of bytes. Reading each frame as whole
  Int16 samples put every later sample a byte out: full-scale noise, heard on a real gateway.
  `PCMJoiner` (`Web/src/model/voice/pcm16.ts`) carries the half-sample over, and `gatewayCall.ts` holds a
  reply's first 0.2 s until `judgePCM16` hears a voice, ending the call if it hears loud noise instead.
- **iOS stops a call's audio engine without telling the tap.** On an iPhone, Gateway calls went
  deaf a few seconds in while the bar still said Listening. `MicWatch`
  (`Mobile/modules/call-sound/ios`) restarts the engine when it stops or no buffer comes for a second, and
  gives up after three restarts that bring nothing back. Unverified: what stopped it. The log's
  `sound.changed`, `sound.interrupted`, `sound.route` and `sound.restarted` lines say which, the next time.
- **A Gateway call heard a quiet microphone and never took a turn.** A turn started only over a
  fixed −30 dB, so a MacBook's own microphone a little way off moved the dots and nothing
  happened (December 2026; a headset's microphone worked minutes later). Turns are now heard by how far
  they rise over the room (`TurnDetector`, `NoiseFloor`), and a call that hears sound but no turn, or no
  words twice, says so (`CallWatch`). Talking over the Bot still needs −30 dB, and a turn ends after
  30 s; after one that ran that long, no turn starts until a quiet moment and the call says it's too noisy,
  or wind sent 30 s chunks to speech-to-text back to back. Unverified: what level a MacBook's own
  microphone gives a call. The log's `call.turn.start`, `call.turn.end` and `call.notice` lines have the
  room's level, the bar and each turn's peak.
- **Gateway dictation that hears no words says nothing.** An upload that comes back empty leaves
  the box as it was and the mic idle (`GatewayJob.deliver` in `Web/src/model/voice/dictationGateway.ts`),
  where a voice note says "No words heard". Not changed yet.
- **Hermes's `/api/audio/speak` returns only the first part** when long text is split into several
  files, and leaves the rest on the gateway (read at v0.23.3). Gateway calls send one sentence at a
  time, so they don't hit it.

## Dictation

- **Apple's recognizer starts over after a pause.** A result marked with `speechRecognitionMetadata`
  closes an utterance, and the next results hold only the new one, so showing `bestTranscription`
  as is replaces what was said. `Utterances` (`Web/src/model/voice/utterances.ts`) keeps the closed ones.
  Seen on an iPhone with on-device recognition. The joining is tested with made-up results, not yet on a
  device.
- **A stopped recognizer still sends its final words, then its end.** It processes the audio already
  buffered, so the last result arrives after you tap Stop or Send. Written to the box as is, it put a
  sent message back (seen on an iPhone). `Dictation` (`Web/src/model/voice/dictation.ts`) numbers its
  recordings and lets only the latest write or end; after Stop the final words go only into a box still
  as dictation left it, and after Send or ✕ not at all.

## Failed turns

- **Continue When the Limit Resets waits in the app** (`Web/src/model/chat/threadFailures.ts`). Quit it, or
  let iOS end it, and the retry never goes; the card is gone after a relaunch too, as it isn't kept.
- **On a Hermes without the model routes, Sign In Again opens the gateway's address in the browser.** With
  Built-in Tailscale on iPhone the browser isn't on the tailnet, so a tailnet gateway's page doesn't
  load there. On a newer Hermes it opens the app's own Models page.
- **Reloading a chat from the gateway drops the card.** Its history doesn't have the failure; Hermes
  keeps it only in the running turn's resume payload, which the app doesn't read.

## Push notifications

- **`GlanceStore.keepPictures` must leave the gateway tag and the picture appearance**
  (`Mobile/modules/share-box/ios/SharedGlance.swift`). The notification extension reads `gateway` beside the
  pictures to know whose Bots the PNGs are, and `appearance` (`dark` or `light`) to pick one. Removing
  every file that isn't a picture would drop those, and a later push would show no picture, or the
  other appearance's.
- **After installing the plugin by hand, restart the gateway, and a separate `hermes dashboard` too if you run
  one:** it serves the plugin's routes from a process of its own. `hermes gateway restart` leaves the old
  gateway running until its turns end, still on the old code.
- **An install that names no commit puts a pinned plugin's old version back, and says it worked.** Hermes
  keeps a pin when the same source is installed again without `ref` (`plugins_cmd_install.py`; seen on
  1.0.6). The apps name their release's commit, so theirs is a pin: by hand, give one too
  (`hermes plugins install … --ref <commit> --force`). App versions before 0.24.0 name none, so their
  Update can't move a plugin a newer app installed; update it from the newer one.
- **Hermes 1.0.3+ imports an updated plugin's routes again without a restart, and forgets only its
  own module names** (`hermes_cli/web_server_plugin_remount.py`: `hermes_dashboard_plugin_<name>`
  and siblings in `dashboard/`). `plugin_api.py` loads the package as `usual_bot_plugin`, so up to
  0.21.1 the new `__init__` took its submodules from `sys.modules`: the old `push`, without
  `present`, and every presence report failed with a traceback until a restart (December 2026; nothing
  counted as read and every message buzzed the phone). 0.22.0's `plugin_api.py` drops the package's
  modules before loading it. The hooks' copy (`hermes_plugins.<key>`) Hermes purges itself. Keep
  every module the routes load under `usual_bot_plugin` or reloaded by path, never imported by a
  fixed name that survives a remount.
- **A launch before the first unlock can read nothing that's kept.** A notification can start the iPhone
  app then, and iOS gives its files to nobody until the phone is unlocked once; `UserDefaults` answers as
  if nothing were saved. What's written then can replace what's there. `Mobile/src/phone/keptText.ts` tells
  a locked file from a missing one and writes nothing over it: anything new that keeps something needs
  the same. Not verified on a device.
- **Don't use the `async` forms of `UNUserNotificationCenterDelegate`.** Their thunk calls the
  completion handler from Swift's thread pool; tapping a notification then aborts the iPhone app in
  `-[UIApplication _performBlockAfterCATransactionCommitSynchronizes:]`.
  `Mobile/modules/notification-answers` uses the completion-handler forms and calls them on the main actor.
- **Answering from a notification is only partly verified on a device.** Typed answers have gone from a
  closed iPhone app (7.8 s, then 1.6 s; the app stops at 22 s and tells iOS by 26). Not run yet: whether a
  question's category the extension registers just before showing the notification is there in time (it
  reads the categories back first, the usual workaround), and an answer after a restart or a long sleep.
  The time-sensitive entitlement has to be on the App ID; Xcode's automatic signing adds it, a hand-made
  profile doesn't.
- **On a Windows gateway the plugin's locks hold only within one process,** as there's no `fcntl`. Two
  processes write `told.json`: the gateway as it notifies and the dashboard or Webapp as you read
  (`store._shared`). Two also write what's known about an artifact, and its page: the Bot's tools and the app
  (`artifacts.locked`). So one of two changes at the same moment can be lost. An artifact's data isn't at risk: SQLite
  has locks of its own there. Not tried on Windows.
- **`log` in zsh is a builtin.** Read the unified log with `/usr/bin/log show`.
- **APNs from `wrangler dev` fails:** workerd has no HTTP/2 client. Deployed Workers reach APNs
  through Cloudflare's proxy.
- **With a plugin older than 0.17.0, Only When It Needs Me doesn't hold a chat's pushes.** That plugin
  knows no levels, only each device's list of muted chats, so the iPhone sends it the chats that are muted
  or set to Nothing (`silenced()` in `Web/src/model/notifications/alertRules.ts`). The rest still arrive
  until the plugin is updated.
- **A chat on screen counts as read only while you're at the device.** A Mac app left in front of
  an idle Mac kept naming its chat in presence and writing read times, so the plugin held every
  push for it ("held: open on a device") and your other devices cleared it. Two times now
  (`Web/src/model/notifications/presence.ts`): 60 s without input and the Mac no longer hears first
  (`active: false` with no chat on screen); 120 s and it isn't reading the chat on screen either, as you
  may watch a reply for a while without touching anything. Up to then a chat on screen is reported with
  `active: true`, so the plugin keeps holding its pushes. The page counts only input in its own windows
  (`Web/src/lib/idle.ts`), so a locked screen counts after the two minutes, not at once, unless the app
  lock covers it.
  The plugin (0.21.1) checks too: `is_open`, `read_since` and `read_on` skip a report with
  `active: false`. A report without `active`, from an older app, still counts as read. Not checked on a
  real gateway or a real idle Mac.
- **A mute's end is the device's clock and time zone.** "Until tomorrow morning" is 8:00 where you
  set it; another device in another time zone shows the same moment in its own time.

- **A side chat's reply notifies no iPhone,** as there are no side chats there to open. The plugin can't tell one from
  a main chat, so the app says which is which as it opens them (`PUT /chats/{session}?side=true`). With an app or a
  plugin before Artifacts, its reply still arrives as the Bot's own, and opens the main chat, where it isn't.

## Siri and Shortcuts

- **iOS's time limit for an intent running in the background is a guess.** On iPhone Ask a Bot gives up
  after 27 s and sending a message after 25 (`Mobile/native/app/ShortcutIntents.swift`), so they end before
  iOS would end them; not measured.

## Rich replies

- **Read Aloud and voice calls speak a formula's TeX** (`Web/src/model/voice/spokenReply.ts` drops code
  fences, not `$…$`). Mermaid source in a ```mermaid fence is skipped like any code.
- **A diagram that failed to draw stays as its code.** Mermaid comes from jsDelivr
  (`Web/shared/renderedFrame.ts`). On the Mac a failed one tries again only when the gateway connection
  comes back or the chat reopens, as the app has no other signal that the web is reachable; on iPhone only
  when it's drawn anew. So on a network that reaches the gateway but not jsDelivr it stays as written.
- **Item IDs don't rise down a chat.** A message placed earlier, as a turn sent from another
  device or the queue is (`insertPrompt` in `Web/src/model/chat/threadState.ts`), or a notice
  (`insertNotice`), takes the next ID. So an ID says nothing about where its item is: find items by exact
  ID or work by position. `Conversation.tsx` still dims the messages after the one being edited by
  `item.id > editing`, which also dims an earlier-placed one with a higher ID.
- **What a row keeps for itself isn't Find's.** It counts what a message says (`Web/src/model/search/drawnTexts.ts`)
  and marks what's drawn, so a JSON block shown as its tree, or a routine's result past what its row shows
  before Show All, is counted with nothing marked. Find would need the rows' state.
- **A date split by formatting is found in pieces** (from the source, `Web/src/model/chat/detectedText.ts`):
  `Thursday at **3 PM**` is a day, and a time today. It's looked for in the Markdown as written.
- **A date in a reply may not be underlined on iPhone,** so it can't be tapped. Seen once, in the Simulator (iOS 27.2, January
  2027), with "14 March 2027 at 3 PM" among links: `detectedText.ts` finds it in the tests, and the Markdown view was given
  it as `linkRecognition` and drew it plain. Not looked into, and not tried on an iPhone.

## Inline widgets talking back

- **A hidden prompt can still show once, as yours, after reattaching mid-turn.** The attach snapshot's
  running admission carries no display kind; `legacySnapshot` (`Web/src/gateway/canonical.ts`) tells it's
  already stored by its `submission_id`, but one not stored yet shows its text as your message until the
  chat reloads.
- **The roster's preview can be a widget's prompt.** Hermes doesn't skip hidden rows there. The
  sidebar replaces it only when this run of the app has seen that prompt (sent it or loaded the chat);
  the list isn't kept, so straight after launch, offline, it can show.
- **A turn started elsewhere that wrote no reply can put the previous prompt in twice**
  (`finishTurnElsewhere` in `Web/src/model/chat/threadSideWork.ts` takes the user row before the last
  assistant row). A widget's turn often writes no reply, and Hermes lists no hidden row, so it isn't looked up
  once the queue has named it. What an artifact's page sent after that reply counts instead. A typed turn with
  no reply still has the bug.

## Artifacts

- **A page set on it can still send data out, with WebRTC from a frame it makes itself** (`srcdoc`). No browser
  keeps a rule for WebRTC yet: Chrome ignores `webrtc 'block'`, and both engines sent packets.
  `Web/shared/artifactFrame.ts` takes WebRTC from the page, which stops a library that just uses it, but a frame made inside
  has its own. Accepted: the Bot that wrote the page has the same data, and the web.
  Everything else tried stays in, in both engines (31 December 2026): going to another address 8 ways, frames in frames,
  forms, pictures, scripts, `fetch`, beacons, sockets, workers, prefetch and `ping`. Before changing the frame, or
  `FrameView`'s `sites`, try them again. Asking for a site's address (`dns-prefetch`) wasn't tried.
- **Words in the data can still press the page's own button,** if the page shows rows as HTML: a planted `<label for>`
  spread over the page does, at your next tap (31 December 2026, both engines; of 20 kinds of markup the only one left). It
  sends what the page's script sends for that button, and you see it in the chat. Bots are told to use `textContent`.
- **An app from before artifacts shows the plain text of what it can't draw,** once a newer one brought them to the gateway:
  the `::artifact{id="…"}` line a room or a routine has, the message that wakes a Bot about your changes, and what a page
  sent, as a message of yours with its tag. It passes with the update; Hermes's own apps go on showing that last one so.
- **A backup can catch an artifact's data halfway through a write,** as Hermes copies the files as they are
  (`export_profile`), a Bot's own chats included. Not seen: it takes a write in the same few milliseconds.
- **What a page sent can turn up in search as yours,** when the gateway finds it in a chat this app hasn't loaded whole and
  its snippet holds nothing but the page's words (`isPagePromptPiece`). Opening it then finds nothing.
- **Each window keeps its own tabs in one place on this Mac,** so with two windows on the same chat the last one to change
  them wins. A tile's picture taken in another window shows after a relaunch.

## Bot computer

- **The "needs you at its computer" card is a guess from the reply's words**
  (`Web/src/model/screen/computerAsk.ts`). English only, whole words, and the sentence must ask you; a Bot
  that asks in other words or another language shows no card, and an odd report can still show one (Skip
  puts it away). A skipped card comes back after a relaunch: the skip isn't saved. Push notifications for
  it reach the device only as the reply, under that chat's level. Not yet seen against a real Bot Screen;
  built from Hermes's source and docs.

## Bot browser

- **On macOS, a gateway running as a launchd service can't read the browser's own profile folder.**
  Reading `~/Library/Application Support/Google/Chrome` fails with `EPERM` unless its Python has Full
  Disk Access. Hermes then logs "reusing the last snapshot" and never refreshes the Bot's copy, so its
  sign-ins are as old as that copy. The plugin reads the tab layout from the copy instead.
- **Plugin changes need both restarts.** The feed runs in the dashboard, and the flag hook in the
  Bot's agent. A cloned profile loads agent plugins only from its own `plugins/` folder, which is why
  every profile's `plugins/usual-bot` links to the default profile's copy.

## Built-in Tailscale (iPhone)

- **A gateway sign-in through Google needs the Tailscale app.** Google turns a web view away, so that
  sign-in moves to Safari (`Mobile/src/start/signInWeb.tsx`), which reaches a tailnet gateway only through
  the Tailscale VPN. Untested: no Google-backed gateway to try it on.
- **An MCP server's OAuth sign-in on a tailnet gateway needs the Tailscale VPN.** It opens the
  provider in Safari's view (`Mobile/src/profile/signInPage.ts`), and the provider returns to the gateway's
  own callback, which that can reach only through the VPN. Untested.
- **A gateway named by an ordinary host name looks it up with the tailnet's DNS first** (Tailscale
  1.106.3, `tsnet/dns_lookup.go`; source finding, unverified live). A 100.x address or MagicDNS name
  is answered locally. If the tailnet sets DNS servers and they fail, the lookup fails: it doesn't fall
  back to the phone's DNS.

## Crash reports

- **MetricKit delivery for Debug and Simulator runs is unverified** (iPhone). Apple documents that
  diagnostic reports arrive at the next launch, after the app subscribes. Whether a Debug build run from
  Xcode, or the Simulator, delivers a crash payload hasn't been seen here.
- **The Go output file takes the whole app's standard error** while diagnostics are recorded
  (`Mobile/modules/phone-log/ios/GoOutput.swift`), not only built-in Tailscale's. A check every 10 seconds
  empties it past 256 KB, so a crash written in the same moment as an emptying could lose its start.
  Unverified on a device: no Tailscale crash reproduced.

## Phone access

- **Hermes Mobile's own text sends people to the wrong app.** When no device shares something,
  the connector's tools tell the Bot to "Ask the user to open Hermes Agent Settings → Device
  Access" (`setup_instruction` in `device/__init__.py`), and `mobile_devices`' description says
  the same. That's Nous's app; in Usual Bot it's the Bot's Phone page. The app can't change the
  connector's text, only its own `unavailable` answers (`Mobile/src/phone/access.ts`). Status: open; a line
  in the usual-bot plugin's chat context could correct it.
- **Two iPhones sharing with one Bot** make the connector refuse a request that names no device
  ("More than one device is available"); the Bot has to pick one from `mobile_devices`. Both
  register as "iPhone". Unverified on a gateway.
- **Signing out without forgetting keeps the registration** on the gateway, so the Bot still sees
  the tools and its requests wait, unanswered, until they expire. Intended: signing back in
  answers them again. Forgetting the gateway turns every Bot's access off first.

## Hermes Cloud machines

- **A connected Cloud machine stays awake.** The Mac app keeps its socket open while it runs, as
  Hermes's own app does for the connection in use, so a Cloud gateway in use never scales to zero. The
  iPhone's check in the background leaves a Cloud machine alone (`checkIn` in
  `Mobile/src/outside/background.ts`).
