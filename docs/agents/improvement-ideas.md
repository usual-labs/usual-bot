# Usual Bot: cross-project improvement ideas

## Planned/aspirational

- **Remove an optional vault field.** `vault.update` drops `otp_secret`, `address_line2` and the like
  when sent empty; the edit form leaves empty fields out, so a "Remove authenticator key" switch
  would be the way in.

- **Notifications that open at the message.** The push plugin could seal the message's row into
  each notification; the app's link jump (`MessageRequest`, `AppModel.locate`) would then show it.
- **Tell the push plugin about every chat on screen** (known-issues.md › Mac), if its presence
  grows a list of chats; today it hears the one in the window in front.

- **Control Center controls** (iOS 18's `ControlWidget`) for the Shortcut actions, Quick Message
  or a Bot's chat would live in the widget extension (`Widgets/`). Left out of the first widget batch.
- **Bot pictures in the widgets.** They show a coloured initial: the pictures live in the app's
  own cache, not the App Group. Copying small ones into the group beside `glance.json` would do it.
- **Fresher widgets on iPhone.** The glance changes only while the app runs. The notification
  extension could rewrite it when a sealed push arrives, once it has the App Group (new profiles)
  and the push says who waits, not only which chat has news.
- **A Live Activity for voice calls,** once calls go on with the app in the background (the
  `audio` background mode, and a decision about a microphone left open). The reply's was removed
  for going stale (`decisions.md`, Waiting on you and widgets); a call's would be fed while it runs.

- **Keep the plugin check's answers across starts on the iPhone.** `refreshSlowParts` is hourly only while the
  app lives, so each start asks every Bot again: about 2 s each, 15 Bots, December 2026. Other requests
  were answered meanwhile, so it costs the gateway work, not the user time.
- **Reconnect when the route changes or the Mac wakes.** Nothing restarts the gateway link then, so
  a socket that died with Wi-Fi or sleep is found only by the 45 s heartbeat. `Trace` logs
  `network.path` and `mac.wake` beside `socket.closed`'s `quiet_ms`; measure how long that wait
  really is before choosing between reconnecting at once and pinging first.

- **Split `RootView.swift` (about 930 lines).** `ContactsSplitView` and its Mac layout, search jumps and
  sidebar footer share the file with `RootView`; moving `ContactsSplitView` to its own file is the
  obvious first cut.
- **Library: older items and bare paths.** The Library lists only what the device holds, so a chat
  attached without its history misses its older files; the REST pages that would open search at an
  older message would fill it too. Bare-path file lines aren't picked up (decisions.md › Library and
  export). Export isn't in the Mac sidebar's row menu, only the File menu.
- **Keep read-state revisions across launches.** Seeing another device's Mark as Unread means
  reading every Bot Chat's whole record (about 90 KB each) once per launch, as `ReadSync` keeps
  revisions only in memory. Saving them with the offline cache would make a launch cost snapshots.
- **Gateways on two tailnets.** The iPhone's built-in Tailscale is one device in one tailnet, so two
  gateways must share it or one must be reachable without it. A second tailnet needs its own
  Tailscale login and state on disk, and a way to pick the device per gateway.
- **Hermes features the app doesn't surface yet.** From a Hermes source read (`bf0203a794`,
  22 October 2026); none confirmed against a live gateway. Check each call on the gateway's
  Webapp first.
  - **Find, the rail and pins past what's loaded:** they reach only the loaded transcript
    (`decisions.md`, Finding in a chat). With older pages loaded into the transcript (below), Find
    could ask the gateway's search for the rest and jump through `/messages/around`.
  - **Older messages in a chat over the resume limit:** search finds them through
    `GET /api/sessions/search`, but a chat the gateway attaches without history (over
    `sessions.max_resume_messages`, 20,000 by default) can't open at one. That needs REST pages
    (`/api/sessions/{id}/messages`, or `/timeline` and `/messages/around`) loaded into the
    transcript. Room logs aren't in the gateway's search at all (they live in the hosted-rooms store).
  - **Routines, what's left:** a run's ledger status (`latest_execution`) beside each run, failure
    incidents to acknowledge (`hermes cron incidents`), and a Stop on the overview's rows.
    The ⌥Space panel and notifications have no routine controls; a failed run is news through the
    chat only. Inbox results notify only while the app is connected: the plugin would need a hook
    on Hermes's Inbox filing to push them. Several targets at once (`inbox,telegram`) are kept but
    can't be chosen; a room target can't be chosen either.
  - **A template's prompt before saving:** `/api/cron/blueprints` leaves out each template's prompt
    and skills, so New Routine shows them only once Hermes has created the routine. Seeing and
    editing them first needs Hermes to send them in the catalog.
  - **Read Aloud in the Bot's own voice:** Read Aloud speaks with the device's voice only. Gateway
    calls already speak through the profile's voice (`GatewaySpeaker`), so Read Aloud could too.
    Left out because it can bill the gateway's owner. If added, it's a choice in Settings › Voice
    that says it may cost money, never the default, and the device's voice stays the fallback
    offline.
  - **Agent's computer, what's left:** the package install (`display.install`, with its masked sudo
    prompt), the sandbox image switch (`display.switchSandboxImage`), Stop, the clipboard (Hermes
    turns the server's off; sending ours isn't wired) and Tight encoding. The viewer is in. If
    Hermes adds a real "needs a person" signal, the chat's computer card should use it in place of
    reading the reply (`ComputerAsk`).

  - **Approvals, what's left:** taking back “Allow in this chat”, and listing what Hermes holds for
    it rather than what this app run chose, need Hermes calls that don't exist yet. Always-allow
    rules go through `/api/config` today; an advertised read and remove would be safer. Rooms
    could offer Allow in this chat and Always allow for local members on the dashboard
    (`GroupsApproveParams` takes them) once a peer member's prompt is seen to list only once and
    deny. `approval.received`, `approval.pending` and
    `approval.cancelled` (timeout clock, replay, dropped by Stop) are unused.

  - **Rooms, what's left:** the demo can't show a paused discussion (no gateway to pause one), so
    the Continue card is seen only with a temporary change to the demo's events. A room's routine
    target (`deliver: room:<id>@<profile>`) isn't shown, and a routine's post reads as yours.
    `auto` routing shows nothing while the gateway picks. A Bot-to-Bot exchange in a room can't
    be opened as its own read-only view. The ⌥Space panel sends rooms text and long pastes only,
    and shows no reply quotes or files. A room picture that didn't load (offline) shows by name until the room
    is opened again: thumbnails aren't retried on reconnect. Members on other gateways can't be
    added in Change Members, only kept.

Child-local ideas stay in their package KBs.

- **Replay switch.** A debug switch that plays sanitized frames through the real channel, so a
  change can be seen working without a gateway. `AppModel.demo()` skips the channel entirely.
- **Contributor vouching, size labels and triage or stale bots.** Worth adding once outside pull
  requests arrive in volume; the repository doesn't have that yet.
- **Keychain without prompts on unsigned Mac builds.** `TokenStore` could use the data-protection
  keychain (`kSecUseDataProtectionKeychain`), which has no per-app ACL prompts, but it needs a
  team-signed app with a keychain access group; ad-hoc builds get `errSecMissingEntitlement`.
  Only worth it together with a migration of the existing login-keychain items.
- **Notifications with the Bot's face.** Notifications show the app icon. A communication
  notification (an `INSendMessageIntent` in `NotificationService`) could show the Bot's picture,
  read from the avatars the app leaves for the widgets (`GlanceStore.picture`), as the share
  extension's list does.
- **Shared files in the outbox.** Shared text the app can't send yet waits in the chat's outbox,
  but files go in the message box (`AppModel.deliverShared`): the outbox holds text only.
- **Goals: more than the bar.** Not built: a plainer way to set one than `/goal`; adding and
  removing criteria (`subgoal.add`, `subgoal.remove`); showing a contract and quality gates;
  pausing without stopping the reply; a push when a goal ends with the app closed (Hermes fires no
  hook at the judge's verdict, so the plugin has nothing to send it from); and bars for `/loop`
  and `/heartbeat`, which come in the same `session.control` snapshot.
- **Paths in a reply that open.** Bots name files in the text (`ops/outreach/notes.md`) that the user
  can't open; the plugin's chat context only asks them to send such files on a `MEDIA:` line too.
  The app could make a path in a code span tappable, load it the way `MEDIA:` files load, and
  resolve a relative one against the Bot's workspace as widgets do. A folder would need a file list.
- **Widgets in rooms that talk back.** Hermes has no hidden room turn, and a room's message goes to
  members, so `window.hermes.canSend` is false in rooms. It would need a hidden `groups` send and a
  rule for which member answers.
- **Outbox: files and the sidebar.** Files written offline could be held too, by keeping the
  picked files on disk until they upload; today they stay in the box. A chat with a message not
  sent could say so in the sidebar and the iPhone list, not only at the end of the chat.
- **More to answer from a notification.** A room's approval (the plugin's room push would need the
  member, task and request IDs), questions asking several things (one notification per question),
  and a notification from the gateway that isn't open (answering would switch the app to it).
- **Simple view in pushed notifications.** The plugin writes an approval push's text on the gateway
  ("Wants to run “…”"), so in the Simple view a pushed approval still names its command, where the
  app's own alerts and Waiting on you don't. The notification extension could reword it from the
  sealed `ask` once the view is in the App Group's settings, or the plugin could send the kind
  and Hermes's label beside the command.
- **Queue: a choice of what Send does.** Someone who always queues has to press Queue each time; a
  setting would follow Hermes's `busy_input_mode`.
- **Notify when a Bot's run fails.** "Only when it needs me" lets a `failed` push through, but the
  plugin sends none yet: Hermes has no plain hook for a chat turn that errored (a room's
  `turn.error` activity is one way in). Pinned tiles don't show the muted mark either; their menu
  does.
- **Silence a snoozed chat's notifications.** Snoozes are on the device only; the notification
  extension would need to read them (app group defaults) to hold a push back until the snooze ends.
- **Snoozed chats in the Mac's rail.** The rail has no heading to unfold, so it leaves them out.
- **Rendered blocks as pictures.** A diagram or formula keeps a `WKWebView` while on screen. Taking a
  snapshot once it has drawn, kept per appearance and width, would let a long chat of maths scroll
  with no web views at all, at the cost of VoiceOver reading KaTeX's MathML.
- **Links inline in a reply's text.** Replaces the removed Sources row (decisions.md › Rich
  replies), after a mockup. On the Mac it means changing the text view per answer.
- **Failed turns: Hermes's second action and one-click fixes.** Hermes's desktop card adds a second
  action (Try Again after Sign In Again, Compress for a long chat) and switches straight to a plan's
  suggested model (`usage_limit.suggestions`). The sidebar line could say a reply failed, and the
  limit's retry could survive a relaunch as a scheduled notification.
- **Reply times on every device.** A reply's time is only what the device that watched it saw
  (`decisions.md`, Reply times). Hermes sending a turn's start and end, and each call's duration, in
  history would give every device the line, and a reply joined halfway its time. A room reply's
  line would need the room log to pair it with its task's start.
- **One way back from the web's phone Models and keys page.** It shows "‹ Settings" in the header
  and "‹ Gateway" above the page; the header's could go back to the Gateway page and the second go.
- **The Mac's swipe to reply on a Bot's reports.** On iPhone a routine's report and a background
  task's result swipe to reply (`swipesToReplyOnPhone`); the Mac's two-finger swipe still skips them
  (`swipesToReply`), though Reply in their menu works on both.
- **Quotes left waiting.** Quotes stay with the chat's draft, so a swipe days later lands under old
  ones and all of them are sent. iPhone outlines the chip the swipe went to; whether old quotes
  should go after a while, or on leaving the chat, is the owner's call.
- **`Web/src/features/trials` has outgrown its name.** Usual Bot Desktop's panel, push to talk, menu
  bar item, Share and Shortcuts live there beside the trials themselves. Once the trials are over,
  they go in a `desktop` folder.
