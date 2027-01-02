# Usual Bot: cross-project improvement ideas

## Planned/aspirational

- **Remove an optional vault field.** `vault.update` drops `otp_secret`, `address_line2` and the like
  when sent empty; the edit form leaves empty fields out (`Web/src/model/vault/vaultEdit.ts`), so a "Remove
  authenticator key" switch would be the way in.

- **More than two shades in a reply on iPhone** (Settings › Labs). Only the Markdown view is in the way; the choices and
  what each costs are in `decisions.md`, Reply shading. Worth deciding once the two have been used for a while: a patch
  for more greys, or something other than greys on both apps.

- **Notifications that open at the message.** The plugin could seal the message's row into
  each notification; the jump a search result makes (`Web/src/model/search/MessageFinder.ts`) would then
  show it.
- **Tell the plugin about every chat on screen** (known-issues.md › Mac), if its presence
  grows a list of chats; today it hears the one in the window in front.

- **Control Center controls** (iOS 18's `ControlWidget`) for the Shortcut actions or a Bot's chat would
  live in the iPhone's widget extension (`Mobile/native/widgets`).
- **Fresher widgets on iPhone.** The glance changes only while the app runs. The notification
  extension could rewrite it when a sealed push arrives, once the push says who waits, not only which
  chat has news.
- **A Live Activity for voice calls,** which go on with the iPhone locked. The reply's was removed
  for going stale (`decisions.md`, Waiting on you and widgets); a call's would be fed while it runs.

- **Keep the plugin check's answers across starts on the iPhone.** `refreshSlowParts`
  (`Web/src/model/checkup/GatewayCheckup.ts`) is hourly only while the app lives, so each start asks every
  Bot again: about 2 s each, 15 Bots, December 2026. Other requests were answered meanwhile, so it costs
  the gateway work, not the user time.

- **A new message without a late frame (Mac).** Sending a message, and a reply's end, change the list of
  chats, and `GatewayModel.sidebarChanged` tells everything that follows the gateway: the whole window is
  drawn again at once. That took 15–40 ms on the developer's Mac, so one to three late frames at 120 Hz
  (31 December 2026, the demo's chats). The header, the composer and the shell could follow only what they show.

- **Library: older items and bare paths.** The Library (Mac only) lists only what the device holds, so a
  chat attached without its history misses its older files; reading older pages with `session.transcript`,
  as Load earlier messages does, would fill it too. Bare-path file lines aren't picked up (decisions.md ›
  Library and export).
- **Keep read-state revisions across launches.** Seeing another device's Mark as Unread means
  reading every Bot Chat's whole record (about 90 KB each) once per launch, as
  `Web/src/model/readSync.ts` keeps revisions only in memory. Saving them with the offline copy would make a
  launch cost snapshots.
- **Gateways on two tailnets.** The iPhone's built-in Tailscale is one device in one tailnet, so two
  gateways must share it or one must be reachable without it. A second tailnet needs its own
  Tailscale login and state on disk, and a way to pick the device per gateway.
- **Hermes features the app doesn't surface yet.** From a Hermes source read (`bf0203a794`,
  22 October 2026); none confirmed against a live gateway. Check each call on the gateway's
  Webapp first.
  - **Find and the rail past what's loaded:** they reach only the loaded transcript (`decisions.md`,
    Finding in a chat). Find could ask the gateway's search for the rest and load up to it, as a pin's
    jump does.
  - **Room logs in search:** they aren't in the gateway's search at all (they live in the hosted-rooms
    store).
  - **Routines, what's left:** a run's ledger status (`latest_execution`) beside each run, failure
    incidents to acknowledge (`hermes cron incidents`), and a Stop on the overview's rows.
    The ⌥Space panel and notifications have no routine controls; a failed run is news through the
    chat only. Inbox results notify only while the app is connected: the plugin would need a hook
    on Hermes's Inbox filing to push them. Several targets at once (`inbox,telegram`) are kept but
    can't be chosen; a room target can't be chosen either. The iPhone has no Inbox, so a result's
    notification opens its Bot's chat.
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
    turns the server's off; sending ours isn't wired) and Tight encoding. A real "needs a
    person" signal is the next idea.
  - **A Bot asks for your hands: a tool in the plugin, in place of guessing.** "Action needed" is read from
    the reply's words (`Web/src/model/screen/computerAsk.ts`): English only, wrong now and then, and the
    turn has ended, so I'm Done has to start another. The `usual-bot` plugin could give Bots a tool, say
    `ask_for_hands`, with one sentence in the person's language ("Sign in to Pathé with your Google
    account") and whether it's the computer or the browser. Not built, December 2026: the screen in the chat
    (Settings › Labs) is being tried first, and a new plugin restarts everybody's Hermes.
    - **The app** shows that sentence on the same card and in Waiting on you, whatever the language. The
      guess stays, for a Bot that doesn't call the tool and for gateways with an older plugin.
    - **The Bot can wait instead of ending its turn.** `request_secret` (`secret_prompt.py`) does so already:
      `human_input_request` tells push that a person is needed, and `human_wait_window` keeps the wait off the
      tool's deadline, up to a ceiling. I'm Done answers the tool and the same turn goes on; so could handing
      the computer back. When the wait runs out, the tool should say so and the Bot end its turn as now.
    - **To find out first:** how a plugin's tool gets its question to the app and the answer back
      (`request_secret` borrows Hermes's own secret prompt, and there's none for this); how long Hermes really
      lets it wait; what a restart or a closed app does to a waiting tool; and whether Bots call it unasked, or
      need a line in the plugin's chat context (`context.py`).
    - **If Hermes adds a signal of its own,** use that instead.

  - **Approvals, what's left:** taking back “Allow in this chat”, and listing what Hermes holds for
    it rather than what this app run chose, need Hermes calls that don't exist yet. Always-allow
    rules go through `/api/config` today; an advertised read and remove would be safer.
    `approval.received`, `approval.pending` and `approval.cancelled` (timeout clock, replay, dropped by
    Stop) are unused.

  - **Rooms, what's left:** the demo can't show a paused discussion (no gateway to pause one), so
    the Continue card is seen only with a temporary change to the demo's events. A room's routine
    target (`deliver: room:<id>@<profile>`) isn't shown, and a routine's post reads as yours.
    `auto` routing shows nothing while the gateway picks. A Bot-to-Bot exchange in a room can't
    be opened as its own read-only view. Members on other gateways can't be added in Change Members,
    only kept.

- **Contributor vouching, size labels and triage or stale bots.** Worth adding once outside pull
  requests arrive in volume; the repository doesn't have that yet.
- **Goals: more than the bar.** Not built: a plainer way to set one than `/goal`; adding and
  removing criteria (`subgoal.add`, `subgoal.remove`); showing a contract and quality gates;
  pausing without stopping the reply; a push when a goal ends with the app closed (Hermes fires no
  hook at the judge's verdict, so the plugin has nothing to send it from); and bars for `/loop`
  and `/heartbeat`, which come in the same `session.control` snapshot.
- **Paths in a reply that open, on iPhone too.** On the Mac a file's path in a code span opens it
  (`pathInCode`); the iPhone's code spans don't act on a tap yet. A folder would need a file list, on both.
- **Artifacts, what's left:** Space on the iPhone; two side by side; earlier versions of a page; sharing one by a link; and
  acting in the Bot's browser from its tab, which is watch-only.
- **Widgets in rooms that talk back.** Hermes has no hidden room turn, and a room's message goes to
  members, so `window.hermes.canSend` is false in rooms. It would need a hidden `groups` send and a
  rule for which member answers.
- **Outbox: files and the list of chats.** Files written offline could be held too, by keeping the
  picked files on disk until they upload; today they stay in the box. A chat with a message not
  sent could say so in the list of chats, not only at its own end.
- **More to answer from a notification.** A room's approval (the plugin's room push would need the
  member, task and request IDs), questions asking several things (one notification per question),
  and a notification from the gateway that isn't open (answering would switch the app to it).
- **Queue: a choice of what Send does.** Someone who always queues has to press Queue each time; a
  setting would follow Hermes's `busy_input_mode`.
- **Notify when a Bot's run fails.** "Only when it needs me" lets a `failed` push through, but the
  plugin sends none yet: Hermes has no plain hook for a chat turn that errored (a room's
  `turn.error` activity is one way in).
- **Silence a snoozed chat's notifications.** Snoozes are on the device only; the iPhone's notification
  extension would need to read them (in the App Group) to hold a push back until the snooze ends.
- **Failed turns: Hermes's second action and one-click fixes.** Hermes's desktop card adds a second
  action (Try Again after Sign In Again, Compress for a long chat) and switches straight to a plan's
  suggested model (`usage_limit.suggestions`). The list of chats could say a reply failed, and the
  limit's retry could survive a relaunch as a scheduled notification.
- **Reply times on every device.** A reply's time is only what the device that watched it saw
  (`decisions.md`, Reply times). Hermes sending a turn's start and end, and each call's duration, in
  history would give every device the line, and a reply joined halfway its time. A room reply's
  line would need the room log to pair it with its task's start.
- **The Mac's swipe to reply on a Bot's reports.** On iPhone a routine's report and a background
  task's result swipe to reply; the Mac's two-finger swipe skips them (`swipesToReply` in
  `Web/src/features/thread/sidewaysSwipe.ts`), though Reply in their menu works on both.
- **Quotes left waiting.** Quotes stay with the chat's draft, so a swipe days later lands under old
  ones and all of them are sent. iPhone outlines the chip the swipe went to; whether old quotes
  should go after a while, or on leaving the chat, is the owner's call.
