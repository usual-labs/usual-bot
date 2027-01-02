# User guide

A tour of what Usual Bot does, in the order you'll meet it. Everything works the same on Mac and
iPhone unless a section says otherwise. The illustrations use made-up conversations with the demo Bots.

- [Contacts and the sidebar](#contacts-and-the-sidebar)
- [Making and changing Bots](#making-and-changing-bots)
- [Chatting with a Bot](#chatting-with-a-bot)
- [Approvals and questions](#approvals-and-questions)
- [Skills and commands](#skills-and-commands)
- [Side questions and background tasks](#side-questions-and-background-tasks)
- [Model, thinking and context](#model-thinking-and-context)
- [Dictation and voice calls](#dictation-and-voice-calls)
- [The Usual Bot plugin](#the-usual-bot-plugin)
- [Needs You (Mac)](#needs-you-mac)
- [Ask Hermes](#ask-hermes)
- [A Bot's computer](#a-bots-computer)
- [A Bot's browser](#a-bots-browser)
- [A Bot's terminal (Mac)](#a-bots-terminal-mac)
- [Artifacts](#artifacts)
- [Rooms](#rooms)
- [A Bot's profile: routines, skills, apps, vault, allowed, phone and machine](#a-bots-profile-routines-skills-apps-vault-allowed-phone-and-machine)
- [Quick message (Mac)](#quick-message-mac)
- [Widgets](#widgets)
- [Sharing from other apps](#sharing-from-other-apps)
- [Siri, Shortcuts and the app icon](#siri-shortcuts-and-the-app-icon)
- [Offline and reconnecting](#offline-and-reconnecting)
- [Settings](#settings)
- [Reporting a problem](#reporting-a-problem)
- [Keyboard shortcuts](#keyboard-shortcuts)

## Contacts and the sidebar

Usual Bot follows Hermes [Bot Mode](https://hermes-agent.nousresearch.com/docs/user-guide/bot-mode).
Each Bot (a Hermes profile) on your gateway is a contact, with one ongoing chat: the same "Bot
Chat" the Hermes desktop app keeps for it. Bot Mode's group chats are the rooms, in the same
list. Pinned chats come first, in the order you put them, then the rest by their newest message.

- A Bot shows the picture you gave it, here or in the Hermes app. Without one, it gets one of Usual Bot's
  characters, and your main Bot, Hermes, wears the app icon.
- Beside a Bot's name, a short role says what it's for, such as "Keeps the books". It comes from
  the Bot's description: the whole of it when it's short, or else its first phrase. A Bot whose
  description is one long sentence, or that has none, shows its name alone, and so does a row too
  narrow for both.
- A green dot on the avatar, which also gently moves, means the Bot is working: on a reply, or on
  something that goes on after it, such as a command it left running, a background task or a
  routine.
- An amber dot means it needs you: it's waiting for your approval or an answer. While anything
  waits, **Waiting on you** sits above the chats with how many things wait. It opens a list of
  them all, across Bots and rooms: Allow Once and Don't Allow answer an approval there, Try Again restarts
  a room reply that stopped, and Open goes to the chat for the rest. It's hidden while nothing
  waits, and during a search.
- A number counts the replies you haven't read. Reading a Bot's chat on one device clears its count
  and its notifications on your other devices once they're connected, with a recent Hermes on the
  gateway. Rooms count on each device.
- When unread chats are scrolled out of sight, a pill such as **↓ 2 unread** floats over the list.
  Tap it to scroll to the nearest one.
- **Unread only:** on iPhone, the filter button at the top of the list has **Unread Only** and
  **Mark All as Read**. On the Mac so does the filter button at the top of the sidebar, and they're in
  the View menu and in ⌘K too. The filter keeps chats with
  something unread or waiting on you, and the chat you have open; **Show All** at the top of the
  list turns it off. Mark All as Read covers every chat and room, snoozed ones too.
- On the Mac, ⌘K or the Search button at the top of the sidebar (in the narrow rail, ⌘K or
  **Go › Search**) finds a chat or room, and opens New
  Bot, New Room, Settings or a theme. Esc closes it. On iPhone, the search field is at the foot of
  the list and filters it.
- Search also finds messages once you type two letters or more: under the chats, Messages lists
  the newest that hold every word you typed, from all your chats and rooms, ignoring case and
  accents, with when each was said. Choose one to open its chat at that message, highlighted for a
  moment. Usual Bot searches what it has loaded first: everything once a chat is connected, and your
  recent messages until then or while offline (search says so). For a Bot whose chat isn't loaded
  yet, the gateway searches the rest and adds its best match, marked "Earlier"; opening it loads the
  chat and goes to the message. The gateway's search doesn't cover rooms, and a chat too long for
  the gateway to send can't be opened at an older message.
- The **Library** gathers the files, images and links from all your chats and rooms, newest
  first. On the Mac, open it with **Window › Library** (⇧⌘L). It isn't on iPhone. Pick
  Images, Files or Links, pick one chat, or search by name or address. Double-click an item on the
  Mac to open it in its app, or press Space to Quick Look it. Links open in your browser. **Show in Chat**, in each item's
  menu, opens the chat at the message that holds it. The Library lists what this device has loaded:
  while you're offline, or while a chat is still loading or too long to load, it says that older
  items aren't here. On the Mac, one chat's files, pictures and links are also in its
  [side pane](#the-side-pane-mac), under **Space**.
- On the Mac, ⌘1 to ⌘9 open the first nine chats in the sidebar, counting from the pinned chats
  and skipping folded sections. Hold ⌘ for a moment and each of them shows its number. The Go menu
  lists them too.
- On the Mac, **Go › Back** (⌘[) and **Forward** (⌘]) step through the chats and rooms you opened,
  as a browser steps through pages, skipping any you've deleted or hidden since.
- The capsule at the bottom of the Mac sidebar shows the connection. Click it for a menu: the
  gateway and its state, your other gateways (click one to switch to it), **Gateways** (Settings ›
  Gateway, to add one or sign out), **Routines** and **Settings**. A blue count at its right end is the Routines Inbox's
  unread results. Beside it, the round **Needs You** button lists what needs doing on your gateway,
  with a yellow count; see [Needs You](#needs-you-mac). On iPhone the connection dot sits on the
  settings gear at the top left, with a yellow count of the same things when any are waiting. Tap it
  to open Settings, where your gateways come first, and tap the one in use for its details and Sign
  Out.

### The side pane (Mac)

Every Bot has a pane of its own on the right of its chat, for what it made and what it's working on.
Open it with the button beside the call button, or ⌥⌘S. It works in tabs, as a browser does:

- **Space** is always the first tab: the Bot's [artifacts](#artifacts), then the files, pictures and links from this
  chat, and its side chats, newest first and each once. Click a file to open it as a tab, or a link to open it in your
  browser. Right-click an item, or use its **…**, for **Quick Look**, **Save As** and **Show in Chat**.
- **+** (⌘T) opens another: a **[Side Chat](#side-chats-mac)**, the Bot's **Browser** and **Computer**, a **Terminal**, the commands the Bot ran, and its **Profile**. Clicking the Bot's name opens the
  profile too.
- **Files** you click in the chat open as tabs, and so does a file's path in a Bot's reply.

Drag a tab to move it along, and the pane's edge to make it wider. A green dot on a tab, or on the pane's
button, means the Bot is using it now. ⇧⌘[ and ⇧⌘] step through the tabs, and ⌘W closes the one you're
working in. While you work in the chat, ⌘W closes the window as always.

Right-click a tab and choose **Open in New Window**, or drag it out of the pane, to give it a window of its
own. **Move Back to Pane** at the top of that window returns it; closing the window closes the tab.

A Bot can open a tab too: something it just made, a file, or its browser or computer to watch. The pane opens by
itself only when you're in that chat, just asked the Bot for something, and the window has room beside the chat. Your
typing stays in the message box. Otherwise the tab waits, with a blue dot on it and on the pane's button, which opens
the pane at that tab.

Each Bot keeps its own tabs, on this Mac, until you sign out of the gateway. In a narrow window the pane
covers the chat; the button at its top right puts it away.

A room's pane has its Space, **Room Details**, and the files and artifacts you open.

### Side chats (Mac)

A side chat is a second conversation with the same Bot, beside the main one. Use it to go into something
without filling the main chat, or while the Bot is busy there. It starts with everything the main chat
knows, so with a long chat it uses more than a short one would.

- **Start one** with **+** in the side pane, or right-click a message and choose **Take This Aside** to
  start with that message quoted.
- **Add to Main Chat** has the Bot sum the side chat up and sends that to the main chat as one message.
  Until you do, nothing from it goes there.
- **Close its tab** to put it away. It's in **Space**, under **Side Chats**, until you delete it there.

![Tutor practises a café order in the main chat and explains a Dutch phrase in a side chat with an Add to Main Chat button.](../media/mac-side-chat.webp)

Side chats are on your other Macs too. On iPhone they don't show yet: when one needs you, **Waiting on You**
says so, and you answer it on your Mac. A side chat's reply doesn't notify your iPhone.

### A chat in its own window (Mac)

Choose **Open in New Window** in a chat's or room's menu in the sidebar, by right-clicking the name
at the top of the chat, or in the **File** menu (⌥⌘O); or ⌘-double-click it in the sidebar. The
chat opens in a window of its own, titled with the Bot's or room's name: just the conversation and
the message box. Click the Bot's name there for its menu: a call, Find, its computer and the rest.
The main window keeps working beside it.

It's the same chat in both windows: what you type shows in both, a message read in one is read in
the other, and each window keeps its own place in the conversation. A chat open in its own window
counts as read while you're in the app, and this Mac doesn't show its notifications. Close it as any window; the main
window stays. macOS reopens these windows when you open Usual Bot again, if it reopens windows.
A chat on the gateway that isn't in use offers to switch to it.

### More than one gateway

Usual Bot signs in to as many gateways as you like and uses one at a time: the sidebar, search, Quick Message and
sharing show only the one in use. To switch on the Mac, click the
capsule at the bottom of the sidebar, then the gateway. On iPhone, tap it at the top of Settings. The gateway you leave disconnects; a
reply still running there carries on. Each gateway reopens the chat you left open in it.

The others still notify you, with the gateway's name under the Bot's, and tapping a notification
switches to it. A dot by the gateway's name says it has notifications waiting. In Settings ›
Gateway, give a gateway a name of your own (it's for this device only). Settings › Notifications ›
**Notify me from** has a switch for each gateway. On iPhone, Built-in Tailscale is one device in one tailnet, so a second gateway must be on the same
tailnet or reachable without Tailscale. A room's Bots are always from one gateway.

### Hermes Cloud machines

When the Hermes you're connected to is signed in to Nous (Hermes 1.0), Settings › Gateway lists
your Hermes Cloud machines under **Hermes Cloud**, each running or asleep, and **Add Gateway**
shows the same list for the Hermes you came from. **Add** signs in to a machine without typing its
address, and switches to it. A machine that's asleep asks first (**Start Night Shift? It runs on
your Hermes Cloud plan.**), starts, and is added once it's running.

The machine is signed in with a pass from the Hermes that listed it, and that Hermes hands out a
new one when a pass runs out or is refused. Settings › Gateway names it under **Signed in
through**. If you sign out of that Hermes on this device, or it signs out of Nous, the machine asks
you to sign in again the next time its pass runs out.

Looking at the list never wakes a machine, and on iPhone Usual Bot doesn't check in on a Cloud
machine in the background. While Usual Bot is connected to one, it keeps it awake, as any open
connection does.

When Hermes isn't signed in to Nous, the section is one line with **Ask
Hermes**, which asks your main Bot to sign in. Before Hermes 1.0 it doesn't show.

On the Mac, press the sidebar button or drag the sidebar narrower and it becomes a rail of avatars, with a line under
the pinned chats and between sections. Rest the pointer on an avatar and a card beside it shows the chat's name
and its last message; move down the rail to read the next.

### Pinned chats

Pin the chats you use most and they stay at the top of the sidebar as large avatars, above every
section.

- **Pin one:** right-click a chat on the Mac, or touch and hold it on iPhone, and choose **Pin**.
  On the Mac you can also drag a chat onto the pinned chats: dropped on one, it takes that one's
  place.
- **Unpin it:** choose **Unpin** from the same menu on its avatar. It goes back to the section it
  was in. On the Mac you can also drag it to a section, which unpins it and files it there.
- **Reorder them:** a new pin goes after the others, and pinned chats stay where you put them
  however recent their messages. On the Mac, drag an avatar onto another to take its place. On
  either, choose **Move Left** or **Move Right** from its menu.
- A pinned chat shows its name without a preview, in bold while it has something unread if the
  whole name fits in bold (a long name stays as it was rather than lose letters). A number beside
  the name counts unread replies, or a plain dot says it's marked unread; on its avatar, an amber
  dot means it needs you and a green dot that it's working. On the Mac the number beside the name
  is smaller than the chat list's, and if the name and the number cannot share the tile's line,
  the name stays whole and the number stays on the avatar.
- A search lists pinned chats first, marked with a pin. Quick Message lists them first too.

A Bot's pin is saved on the Bot, so it's pinned on your other devices and in the Hermes desktop
app. A room's pin stays on the device where you pinned it, and so does the order of your pinned
chats. Pinning a Bot needs the gateway: offline, the pin is undone and Usual Bot says why.

### Sections

Sections group the sidebar however you like. Until you make one, the list has no headings.

- **Make one:** right-click a chat on the Mac, or touch and hold it on iPhone, and choose **Move to
  New Section**. Type a name and press Return, or **Save** on iPhone.
- **Move a chat:** use **Move to Section** in the same menu, or on the Mac drag it to a section.
  **Remove from Section** puts it back under Other, which holds everything not in a section.
- **Fold a section:** click or tap its heading. A folded section still shows the needs-you dot or an
  unread count, so nothing waiting for you goes out of sight.
- **Rename, reorder or delete one:** right-click its heading on the Mac, or touch and hold it on
  iPhone (with VoiceOver, they're the heading's actions). While renaming, Esc on the Mac or
  **Cancel** on iPhone keeps the old name. On the Mac you can also drag a heading up or down: a line
  shows where the section will go. Other always stays last.
  Deleting a section keeps its chats: they move to Other.

A Bot's section is saved on the Bot, so it shows on your other devices and in the Hermes desktop
app. Each device keeps its own order of sections, what's folded, and which section a room is in.
Searching lists every match together, without headings. A pinned chat keeps its section but isn't
listed in it until you unpin it.

### Snoozing a chat

Snooze a chat to put it away until later: right-click it on the Mac, or touch and hold it on
iPhone, and choose **Snooze**, then **For 1 Hour**, **Until Tomorrow** (9 AM) or **Until Next
Week** (Monday, 9 AM). On iPhone you can also swipe the row left and tap **Snooze**.

- A snoozed chat leaves its section for **Snoozed**, folded at the end of the list, which says
  until when for each.
- It comes back at the top of its section when the time is up, or sooner if it needs you, such as
  an approval or a question.
- **Bring Back** in its menu brings it back early.
- Snoozes stay on this device: your other devices and the Hermes desktop app don't see them, and
  notifications for a snoozed chat still come. Search still finds a snoozed chat, and Quick
  Message still lists it. Pinned chats can't be snoozed, and the Mac's narrow rail leaves snoozed
  chats out.

### Swipe actions (iPhone)

Swipe a row right to mark it read or unread. Swipe it left for **Pin** or **Unpin**, and
**Snooze** (or **Bring Back**). The row's menu has these too, and the rest, such as **Hide Bot**.

## Making and changing Bots

- **New Bot:** **+** › **New Bot** at the top of the sidebar or the list (or ⌘N on the Mac). Give it
  a name, and if you like a picture and a line on what it's for, which becomes its description. It
  starts with Hermes's own model, skills and tools, and the gateway's sign-ins; change those in the
  Hermes app. Its chat opens once it's made. If Hermes has no model it can use, Usual Bot says so
  before opening it.
- **Your first Bot:** if you're new to Hermes, Usual Bot asks what it should help with after you sign
  in (Inbox & calendar, Research, Writing, Coding, Home & errands, Just chat). Pick one and the Bot
  is made with a name, a drawn picture and a one-line role, such as Pip, "Finds things out and sums
  them up." **Not Now** skips it.
- **An empty chat** shows the Bot's picture, name and role, and three things to try for its role.
  Tap one to send it. A Bot made elsewhere, or whose role you changed, offers Just chat's three.
- **Rename, change or remove its picture, hide or delete it:** right-click the Bot in the sidebar (touch
  and hold on iPhone), or use **…** in its profile. On iPhone, **Hide Bot** and **Delete Bot**
  are at the bottom of the profile instead. On the Mac you can also drop a picture on the
  profile's avatar. On iPhone a picture comes from Photos or Files. Pictures are cropped to the
  middle square.
- **Renaming** changes only the name you see, here and in the Hermes app. The Bot's chats, routines
  and settings stay as they are. If a Bot's profile is renamed elsewhere, such as with `hermes
  profile rename`, Usual Bot keeps its chat, picture and section.
- **Hiding** takes the Bot out of the sidebar, search and Quick Message on every device, and out
  of the Hermes app's list too. It keeps working: its routines run and it replies in rooms, but it
  doesn't notify you (with the Usual Bot plugin on the gateway). To bring it back, use
  **Show** beside it in Settings › General › Hidden Bots. Bots hidden in the Hermes app are listed
  there too.
- **Deleting** removes the Bot's Hermes profile from the gateway, with its chats, routines, skills,
  memory, vault, keys and apps, from every app. You type its name to confirm. Rooms it was in keep
  it listed, but it can't answer there; delete a room to be rid of it. The default Bot can't be
  deleted.
- After you hide or delete the Bot whose chat is open, the Mac opens the next chat in the sidebar
  (the one below, or above if it was last); iPhone goes back to the list.

These need the gateway: offline, they're greyed out and say why.

### Backing up and restoring a Bot

- **Back Up** near the end of a Bot's profile saves it to one file, such as "Scout backup
  2026-12-09.tar.gz". Hermes packs it first, which can take a while for a Bot with long chats; then
  the Mac asks where to save it, and iPhone opens the share sheet. It needs Hermes 1.0, and doesn't show on
  older versions.
- **What's in it:** the Bot's settings, SOUL.md, memory, skills, routines, [artifacts](#artifacts) with their data, and
  chats. Hermes leaves out its keys and sign-ins, and blanks secrets it finds in text files. The main Bot's backup has no
  chats either. It still holds what your Bot knows about you, so keep it private. The main Bot's artifacts are only in a
  backup made here: `hermes profile export default` leaves them out.
- **Restore from a Backup** at the bottom of New Bot makes a new Bot from a backup file, `.tar.gz`
  or `.tgz`, including one made with `hermes profile export`. It's named from the file; change the
  name before you restore. A name a Bot already has is refused, so restoring never changes a Bot
  that's there. Add the restored Bot's keys again in the Hermes app if it needs its own.
- Restore sends the file to Hermes (up to 100 MB) through its Files route, has Hermes import it, then
  deletes the copy it sent. It works on Hermes 0.23.6 and 1.0.

### Bringing Bots over from another bot

Moving from OpenClaw, Grok Bot, OpenBot, Claude Code, Codex or Cursor? Hermes's own importer
(`hermes migrate`) brings over your Bots, what they know about you, their skills and their
routines. Your main Bot (Hermes, the `default` profile) runs it in its chat, so you see each
command and approve it as usual. On the Mac, open it from **File › Bring Over
from Another Bot**; on iPhone, from Settings › your gateway › **Bring Over Another Bot**.

- **Grok Bot** keeps everything in its cloud account and has no export button, so each Bot packs
  itself up. **Copy** Hermes's message, paste it into each Grok Bot's chat, and add the file each
  one writes (or drop the files there on the Mac). Usual Bot reads them and shows what comes
  over before anything is sent: the Bots, how many notes they have about you, their skills and
  their routines. **Bring Over** sends the files to your main Bot, which makes a Bot for each one
  with the same name and runs the importer into it. Routines arrive **paused**, so nothing runs
  twice while Grok Bot still has them.
- An export with keys or passwords in it is refused, as Hermes would refuse it. Ask that Bot to
  export again without them.
- When the Bots are here, Usual Bot says so. **Turn On** starts their routines once you've turned
  Grok Bot's off. Routines that start on an event (Slack, GitHub, email…) and app sign-ins can't
  come over; **Ask Hermes** asks your main Bot to help rebuild them.
- **OpenClaw, OpenBot, Claude Code, Codex and Cursor** keep their files on a computer, and Hermes
  reads them there, so both need to be on the same one. **Preview** asks your main Bot to run
  the importer's preview and tell you what would come over. Nothing is written until you tell it to go in
  the chat. For OpenClaw it asks first whether your keys and bot tokens come too.
- **Something else:** copy a message for your old bot, which asks it to write down what it knows
  about you, its role, its routines and its skills. Paste its answer, or add it as a file, and
  your main Bot sets it up here, with routines paused.
- If your main Bot is hidden, Usual Bot says so, with **Show**.

## Chatting with a Bot

Type in the message box and press Return to send (Shift-Return for a new line). On the Mac you
can change the send shortcut to ⌘Return in Settings › General, leaving Return for new lines. With an input
method, such as Japanese or Chinese, Return first confirms what you're composing: press your send
shortcut when you've finished composing. After you click a Bot in the Mac sidebar or somewhere in
the chat, typing goes straight into the message box.

When a draft grows past four lines, an expand button appears in the box. It opens the same draft
in a larger editor: a sheet on iPhone, a panel over the chat on the Mac. On the Mac you can also
open it with ⌥⌘E while the box has focus, or from File › Open in Editor. The draft stays in the
box if you close the editor. Send in the editor sends as the box does, and queues while a reply
runs. Past eight lines the box scrolls, with a thin indicator so you can see where you are.

A reply shows whole once the Bot has written it, with "Typing" at the end of the chat meanwhile, and has
Markdown, code blocks you can copy, tables, diagrams and maths (below). The chat
holds messages, Bots talking to each other and routines' results; the steps a Bot takes on the way
stay out of it. While a Bot works, a row at the end of the chat says **Working**, and
**Typing** once its reply is coming in. Settings › Labs can show it under the Bot's name or above the
message box instead.

Once a reply has run a minute, it also says for how long, in whole minutes, such as
"Working · 2m" or "Working · 1h 5m". In a room, each
Bot's "is replying…" line says the same, where the gateway says when its turn began. When a reply
that did some work took half a minute or more, a quiet line under it says how long, such as
"Worked for 2m 10s". Click it to see what the Bot did, by kind, such as "Read 3 files" or
"Ran 6 commands · 1 failed", and click one of those for each step. A reply nobody asked for just then, because
something the Bot left running had finished, says "After a background task". The times come from what
this device saw the reply do, so a reply that was already running when you opened the chat, or that
ran while Usual Bot was away from the gateway, has none; its working line still says how long it has
been going. They're kept with the chat on this device; your other devices only have the ones they saw.

A date such as "Yesterday 12:27 PM" sits above the first message and again after a new day starts
or an hour passes; older messages show their date, such as "Fri, Dec 18, 6:51 PM". Hover a message
on the Mac to see its time under it, beside its actions. On iPhone, drag the conversation to the left to see
every message's time beside it, or long-press a message.

### Bars above the message box

The goal, the queue, background work and notices sit in bars above the message box. On iPhone they
share one strip: the most important bar shows, and **+N** beside it shows the rest. Each keeps its
own buttons and ✕. First comes something waiting on you (the Bot asking you to its computer, an
answered side question), then the connection note, running work (the queue, `/bg`
tasks, the goal, and on iPhone what the Bot left running) and last the notices, such as a plan
limit. The Mac shows them stacked. Opening a fold near the bottom of a chat scrolls it into sight.

A plan limit's notice says when the subscription a chat runs on is at 90% of a limit or past it.
In a chat it has **Switch Model**, and a click or tap on its words does the same: both open the
chat's models, as a failed reply's **Switch Model** does. It's left out while the chat isn't
connected. While a used-up limit's Bot is replying on a fallback model, the notice says so in place
of when it can reply again. A room's notice has none, since its Bots don't share one model.

A chat with messages you haven't read opens at the first of them, with the **NEW** line near the
top, so a long reply reads from its start. When everything new fits on the screen, or there's nothing
new, it opens at its newest message. It follows new replies while you’re at the end.
Scroll up to read older messages without being pulled back down. A long chat opens on its latest
page; **Load earlier messages** at the top of what's built brings about 70 more. The round arrow button above the
message box takes you back to the newest message and follows replies again; it has a dot when something new
came in while you were away. When a Bot or someone in a room sent messages meanwhile, a blue pill
says how many instead: click it to go down to them, or click its × to keep reading where you are. Scrolling to the end, or sending a message, does the same; on the Mac, so does a message that waits to send until the chat is connected. On iPhone,
sending also puts the keyboard away, and so does a tap anywhere in the chat; tap the message box to write again.

- **Drafts.** What you type and don't send stays in that chat's message box, with the messages
  you're replying to and what you said to them. Switch to another chat or a room, or quit the app,
  and it's there when you come back. Rooms keep theirs the same way. Drafts are kept on this device
  only, so your other devices don't show them, and signing out deletes them. Attached files aren't
  kept: they go when you leave the chat.
- **Attachments.** Use **+**, or on the Mac drag and drop, or paste a copied image or file with ⌘V.
  On iPhone, **+** opens your photos: tick up to 10, and send them from there with your message, or close it
  and they wait in the box. The camera is at its top. **File** has **Choose from Files**, **Scan Document** and
  **Paste a Picture**. Usual Bot gets only the photos you tick, so iOS doesn't ask.
  On the Mac, **+** has **Choose Files**, **Choose Photos** (your photo library, up to 10 at a time; Usual Bot
  gets only the ones you pick), **Picture of an Area**, which you drag out anywhere on screen, and **Picture of a
  Window**. Pictures wait in the box until you send. An area needs Screen Recording, which Usual Bot asks for
  first; once it's on, your open windows are listed by name, with the whole screen after them. Images can be
  up to 25 MB and other files up to 50 MB; iPhone makes a longer video smaller first, to fit. A file
  that can't be read or is too big says so under the box. To send what's in a folder, add the files
  in it.
- **Long pastes.** Paste more than 3,000 characters or 40 lines and it goes in as a **Pasted
  text** attachment showing its first line and size, so the box stays yours to write in. The Bot
  still gets all of it. Click or tap the attachment to read or change the text, or **Put Back in
  Message** to have it inline; ⌘Z right after the paste does the same. Hermes's own desktop app
  sends long pastes the same way, so either app shows the other's as pasted text. Offline, or
  while a reply runs, pasted text alone goes as text instead, so it can wait to send or steer the
  reply. A paste into a message you're editing stays in it.
- **Scanning a document (iPhone).** **+ › File › Scan Document** opens the camera's document scanner.
  The pages go as one PDF, with **Scan text.txt** beside it: the words on them, read on your
  iPhone, so the Bot can read them without its own OCR. Remove either before sending if you don't
  want it. The camera asks for permission the first time. The Mac doesn't offer scanning.
- **Voice notes.** On iPhone, hold the mic and talk; let go and the note goes. Slide left and it says
  **Let go to cancel**; slide back to go on. Slide up to the lock and it records without your finger: **✕**
  throws it away, **Stop** puts it in the message box, to play it or add words, and **Send** sends it. A note
  goes on its own: what you were typing stays. While a reply runs it waits in the queue. With VoiceOver,
  **Record Voice Note** is in the mic's actions.
  On the Mac, right-click the mic, or hold it down, and choose **Record Voice Note**, or press ⇧⌘D. Return or
  **Send** sends it. Esc or **Pause** pauses, to listen to it or go on; the bin throws it away. On both, a note
  stops by itself after 5 minutes and waits in the box.
  The recording goes to the Bot as a file. If speech-to-text is set up in Hermes, what you said goes with
  it and shows under the note, in a room the gateway's own; without it the note goes as audio only. Your
  voice goes to your gateway, which may send it on to a paid service, as with gateway dictation. The
  microphone asks for permission the first time.
- **Images from the Bot.** When a reply names an image (a screenshot, a chart, a generated
  picture), it shows inline. Two or more pictures that come together show as a pile: the first
  in front, the others behind it, and a count. Tap or click the pile to open those pictures. A
  reply that is only a pile has no bubble.
- **Mark up a picture before it goes.** A picture waiting in the message box has a pencil: draw
  on it, or pick **Pin** and tap to drop numbered pins, each with a short note. **Undo** takes back
  the last line or pin and **Clear** starts again; **Cancel** leaves the picture as it was. When you
  send, the marked-up picture goes with its notes as text ("Notes on screen.png: 1: this button is
  cut off; 2: …"), so the Bot reads what each pin means. This works in chats and rooms, not in
  the ⌥Space panel.
- **Widgets.** A Bot can write a small web page, such as a chart or a calculator, that runs inside
  its message, as in Hermes's desktop app. Use it right there; it takes the chat's colours, light or
  dark. Links in it open in your browser. Bots in rooms know how to make them, and so do Bots in chats
  once the [Usual Bot plugin](#the-usual-bot-plugin) is on your gateway. In the ⌥Space panel a widget
  shows as a card: open the chat to use it. If its file can't be read, the card says why. On the Mac, **Open in Tab**
  opens it larger, in the [side pane](#the-side-pane-mac). For something with data to keep, ask for an
  [artifact](#artifacts).
- **Widgets that answer back.** A button in a widget can ask the Bot to do something, such as clear
  old logs. That goes to the Bot without showing as your message, and the widget changes when the Bot
  has done it. If the Bot is still replying, it waits in the queue as "From a widget", where you can
  remove it. Offline, the widget is told it wasn't sent. Widgets in rooms can't send. A widget sends
  only when you tap it or press a key in it, so a page can't ask the Bot for things on its own.
- **Diagrams and maths.** A Mermaid code block shows as its diagram, with **Copy** and **Show
  Code** beside it (on iPhone **Show Code** is under it). Maths between `$…$` or `$$…$$` (or `\(…\)`
  and `\[…\]`) is typeset. Usual Bot fetches the code that draws diagrams from the web the first
  time a reply needs it; until it has, or if the Bot's diagram has a mistake, you see the block as
  the Bot wrote it.
- **JSON.** A JSON code block has **Show Tree**: the same data as a tree whose objects and lists
  open and close with a click or tap. **Show Code** goes back.
- **Tables.** A table in a reply sits on a card of its own, between the words before and after it,
  on the Mac as wide as the message around it: a wider table scrolls sideways in its card, and
  **Expand** shows it all. On iPhone a wider table scrolls sideways as one piece, first column
  included. Long cells wrap, but a word is never broken: if a table's words don't fit, it
  scrolls sideways.
  Click or tap a column's name to sort by it; again to reverse, a third time for the Bot's order.
  **Copy Table** (the top-right button) copies it so it pastes as a table into a spreadsheet or
  Notes, and as Markdown into a text field, sorted as shown; on the Mac, right-click the card for
  **Copy as CSV** or **Copy as Markdown**, and the message's own Reply, Copy and the rest. On iPhone,
  touch and hold a table for **Copy Table** and **Expand** at the top of the message's menu. **Expand**
  opens the table over the window (full screen on iPhone), with Zoom In, Zoom Out and Copy at the
  bottom: ⌘+, ⌘− and ⌘0 on the Mac, or pinch on iPhone. The arrow keys, Page Up and Down, Space,
  Home and End scroll it. Esc, Close or a click beside it closes it.
- **Posts on X.** A post on X a reply links to shows as the post: who wrote it, its words, its
  first picture, and how many replies and likes it has, which your device reads from X (so X sees
  your address). Tap it to open the post. Turn them off in Settings › Labs with **Posts from
  X**. Other links show only in the reply's words.
- **Pull requests and issues.** On the Mac a GitHub pull request reads as its number with an icon
  coloured by its state, such as **#128** in purple once merged or green while open, and a Linear
  issue as **ENG-42**. Hold the pointer over it for its state, title and repository. Hermes 1.0
  looks it up with the Bot's own GitHub or Linear access, so Usual Bot needs no sign-in. In a room
  it's the Bot that wrote the reply. Without Hermes 1.0, or when the Bot can't see it, the icon
  stays grey. A GitHub issue's icon is always grey: Hermes can't look issues up yet. On iPhone a
  link reads the same way: tap it to open it, and touch and hold it for **Open Link** and **Copy
  Link**.
- **Pictures.** Click or tap a picture in a chat or room, yours or a Bot's, to see it full size,
  with every other picture in that chat or room before and after it, oldest first. A pile opens
  on its first picture, and swiping or **←** and **→** stay among that pile's pictures. On the Mac it
  opens over the window, in a chat's own window too, and so does a picture waiting in the message
  box, among the others waiting there. **←** and **→** move; a click beside the picture, the
  close button at the top right or **Esc** closes it. Zoom with the buttons at the top, pinch,
  a double-click on the picture, **⌘+** and **⌘−** (**⌘0** goes back) or a scroll with **⌘**
  held; zoomed in, drag or scroll to move around, and a click no longer closes it. Right-click the
  picture for **Copy**, **Save As**, **Share**, **Open in Preview** and **Show in Chat**. On
  iPhone it fills the screen: swipe across to move, pinch or double-tap to zoom, and swipe down to
  close. A pile of more than one sits a little in from each side, so the next picture's edge shows.
  **Share**, **Save As** on the Mac or **Save to Photos** on iPhone, **Copy**, and **Show
  in Chat**, which closes it and scrolls to the message the picture came with. It shows the
  pictures this device has loaded. A picture opened from the ⌥Space panel opens in the main
  window.
- **Viewing files.** Click or tap a file in a chat or room, whether a Bot sent it, named it in its
  reply or you attached it, to read it beside the conversation: a PDF, Markdown, plain text or code
  (its first 2 MB), a picture, audio or a video. On the Mac it opens as a tab of the
  [side pane](#the-side-pane-mac); on iPhone it opens as its own page. Share it, or
  on the Mac save it, from the buttons at the top. Other kinds of file can be shared but not viewed.
- **Audio and video.** Voice replies (Hermes's text to speech), audio files and videos play in the
  chat or room, one at a time; leaving the chat stops them. A voice memo has its waveform, a speed
  button and, when Hermes sent the words it spoke, **Show Transcript**. A video plays in place;
  use its full-screen button for more room. **…** shares the file, or saves it on the Mac. Usual
  Bot downloads each file before it plays and deletes the copies when you sign out or quit; a file
  that isn't downloaded yet while you're offline says so. Types this device can't play (such as
  WebM) can still be shared.
- **While the Bot works.** It says **Working**, or **Typing** once its reply is coming in, and after a
  minute for how long, such as "Working · 2m". That's at the end of the chat, on the Mac
  and iPhone.
- **What still runs.** A command or a helper a Bot left running says "Running in background" at the
  end of the chat, with **Show**, and after a minute for how long, such as "Running in background · 4m". The Bot's row in
  the chat list says so too, between replies. Tap the name: the Bot's profile starts with **Running**,
  with **Stop** or **Stop All**. Click it to see each command and helper, with its own **Stop**, and
  click one of those for what it wrote last. You can tell a helper something there ("only look at the
  last hour"): it reads your message once its current step is done. While a reply runs, the helpers it
  uses are listed there as well. On iPhone, with the status **Under its name** in Labs, a bar above the message box has **Stop** too. A gateway on
  an older Hermes shows helpers without these controls, and rooms don't show members' helpers. If a
  command fails and the Bot says nothing about it, the chat says "A background task failed".
- **Stop and steer.** While a reply runs, the send button becomes Stop, and ⌘. stops it even once
  you've started typing (on the Mac it's also View › Stop Reply). On the Mac, Stop stays in the
  box's corner while you type, with the mic, Queue and Send beside it. Or just send another
  message: it steers the running turn instead of waiting for it.
- **Queue a message for later.** To have a message wait instead, type it while a reply runs and choose
  **Queue** beside Send (on the Mac, ⌥Return). It's sent as a message of its own when the reply ends,
  and several go one after another, in order. Queued messages wait above the message box, each with
  **Edit** (back into the box, to change and queue or send again), **Send Now** (steers the reply
  that's running) and **Remove**. Your gateway keeps the queue, so it goes out with Usual Bot closed
  or offline, and the official Hermes app shows the same one. An approval or a question holds the
  reply, and the queue behind it, until you answer. **Stop** stops the reply and holds what's queued,
  so the next message doesn't start by itself. On Hermes 1.0 Hermes holds them itself: they stay above
  the box, under a line saying they go with your next message, until you choose **Resume** or send a
  new message, which lets them go first and waits behind them. You can still edit or remove one. On
  older Hermes, held messages stay on this device, through a relaunch too, until you choose **Resume**
  (they go in order again), send one now or remove it. A message your gateway couldn't take is held
  the same way. Stop ends the reply only: helpers working in the background and commands the Bot left
  running carry on, each with its own Stop. If Stop can't reach Hermes, a line over the message box
  says so, with **Retry**. Commands run when you send them. A message with files can't steer a reply,
  so while one runs it can only be queued: its files upload, then wait with it. **Send Now** works for
  it once nothing runs, and **Edit** puts the files back in the box until you quit Usual Bot. Rooms
  and the ⌥Space panel don't queue.
- **Give a Bot a goal.** Send `/goal` and what you want, such as `/goal Free 20 GB on db-1 without
  touching the backups`, and the Bot keeps working on it by itself: after each reply Hermes checks
  whether the goal is done, and if not sends the Bot on to the next step. The goal shows in one
  line above the message box with how many turns it has used of those it's allowed (20 unless
  your gateway says otherwise). Tap the line for the whole goal, what Hermes made of the last
  reply, and anything added with `/subgoal`. Your gateway keeps the goal, so it carries on with
  Usual Bot closed, and shows the same on your other devices and in the official app.
  **Stop Goal** on that line stops the goal and the reply that's running. It's a different button
  from the message box's Stop (⌘.), which ends one reply: Hermes then judges what the reply got to
  and sends the Bot on, and a line in the chat says so. A goal also stops by itself when it runs
  out of turns or when Hermes finds it can't go on, and the line says which and why; you get a
  notification when a goal ends without you, if Usual Bot is connected. **Continue** carries on with
  a stopped goal with a full set of turns, and **Clear** removes one that's stopped or done.
  "Not running" means the goal is still set but nothing will start by itself, after a reply that
  was stopped before it said anything or a gateway restart: Continue picks it up.
  While a goal runs, everything else works as usual. A message you send steers the reply, or
  queues behind it; either way it counts as one of the goal's turns, and the goal goes on after
  it. Approvals and questions still wait for you, and the goal waits with them. Undo, Edit and
  Try Again are off while a goal works, between its replies too; once it's stopped or done they
  change the conversation as usual, never the goal. Try Again isn't offered on a reply to one of
  the goal's own turns: there's no message of yours to ask again.
  A new goal can't be set while a reply runs: stop this one first. The goal line
  was checked with Hermes 0.23.1; on a gateway too old to report goals, nothing shows. Rooms have
  no goals.
- **React, reply, copy.** Hover or right-click a message on the Mac, or long-press it on iPhone,
  which opens a sheet with reactions above the message's actions and when it was sent. **+** (or
  **More Reactions** on the Mac) has the full set. On the Mac the icons are beside the bubble, with the time, **Copy**
  and **Read Aloud** in **…**; with **Reply bubbles** off in Labs, they're all under the message. Reply quotes the message above the box; on iPhone you can
  also swipe a message to the right to reply to it, from anywhere across its row; on a wide table
  or code block, once it's scrolled back to its start. On the Mac, a two-finger
  swipe to the right on a message does the same. To copy part of a
  message, drag across its text on the Mac, across paragraphs, headings and list items alike; on
  iPhone, long-press it, choose **Select Text**, and select what you want in the sheet that opens.
  With VoiceOver, each message starts with who wrote it, and these are in its actions.
  A Bot can react too, when it's allowed to (the official app's Appearance settings). Its reaction
  shows as soon as it's made, beside yours under the message; yours is outlined. Hovering it on the
  Mac says whose it is, and VoiceOver reads "Atlas reacted 👍" or "You reacted 👍". A reaction
  never sends a notification.
- **Notices from Hermes.** Plugin updates, a model that couldn't answer and errors show as one short
  line. **Show More** opens the details and, for some, a button that asks your main Bot to deal with it. You
  see the message before it goes.
- **Cards from plugins.** On Hermes 0.23.6 or later, a plugin on your gateway can post a card into
  a chat, such as a pull request's checks finishing. It shows as a quiet card with the plugin's
  name over its words, and nothing on it does anything: it's a note, and the Bot doesn't reply to
  it. A card doesn't notify you or mark the chat unread. In the official app a plugin can draw its
  own card; here you see its words. Rooms have no cards or reactions.
- **Read aloud.** A Bot's message has **Read Aloud** in the same places: **…** beside it or a
  right-click on the Mac, a long-press on iPhone, and its VoiceOver actions. Usual Bot reads the
  words and leaves out code blocks, Markdown marks, file lines and the folders in a file path; a
  message that's only code or a file has nothing to read, so it isn't offered. **Stop Reading**
  shows under the message while it's read, and in the same menu. It uses this device's voice, with
  the language, voice and speed from Settings › Voice, so it's free, works offline and sends
  nothing anywhere. One sound plays at a time: reading pauses a voice memo or video, playing one
  stops the reading, and so does leaving the chat or starting a voice call.
- **Mark as Unread.** To come back to a Bot Chat later, choose **Mark as Unread** on a message
  (**…** beside it or a right-click on the Mac, a long-press on iPhone, or its VoiceOver actions), or
  on the chat in the sidebar (right-click on the Mac, touch and hold on iPhone). The chat shows a
  dot until you open it again; it stays marked while it's on screen, and coming back to the window
  or the app doesn't count as opening it, but picking it again in the sidebar does. **Mark as
  Read** in the sidebar's menu clears it, and any unread count. Hermes keeps the mark, so it's
  unread on your other devices and in the Hermes desktop app too, and their Mark as Unread shows
  here. Opening the chat on the device where you marked it goes back to that message; the others
  open at the end, as Hermes keeps no message. Rooms have no read state in Hermes, so they don't
  offer it; a room with unread replies offers **Mark as Read**, which clears its count on this
  device.
- **The NEW line.** Open a chat or room with replies you haven't read and a blue **NEW** line
  sits above the first of them, or above the message you marked unread from, and the chat opens
  there, also from a notification; on iPhone, also when the replies arrive just after the chat
  opens. When everything new fits on the screen, the chat opens at the end. It stays put while you
  read. Leaving the chat (opening another, or closing its window) takes the line with it; coming
  back shows a line only if replies arrived while you were away, above the first of those. Coming
  back to the window or the app, hiding the app, locking the screen, or a sheet or panel over the
  chat is not leaving: the line stays, and moves only if more replies came meanwhile. Open the
  chat again with nothing new and it's gone. Mark as Unread's line stays until you open the chat
  again. A window of its own keeps the line it had.
- **Reply to part of a message.** Select some words and choose **Reply**: on the Mac from the
  button over the selection, by right-clicking it, or with ⌘L; on iPhone from the selection's menu
  in **Select Text**, which stays open so you can pick more. Type what you want to say to those
  words and press Return, or press Return straight away to quote them without a reply. Each quote
  waits above the message box with your reply under it; click or tap one to change what you said.
  Add as many as you like, from any messages, and Reply on a whole message adds to them too. They
  go as one message: each quote with your reply under it, then whatever you type in the box. The ✕
  beside each drops it, and on the Mac Escape drops the newest. In a room, quoting a Bot's words
  addresses that Bot, and quoting several Bots addresses each of them.
- **Links.** Web and email addresses in messages, yours included, are links. On the Mac a link
  is underlined in the words' own colour, with a small icon before it for a web address, and a long
  address is shortened to its site and path, such as **docs.example.com/write**; copying or finding
  it still uses the whole address. On iPhone a link reads the same way, in the words' own colour;
  tap it to open it, and touch and hold it for **Open Link** and **Copy Link**.
- **Dates, places, phone numbers and file paths.** These get a faint underline once a reply has
  finished. Tap one on iPhone, or click or right-click it on the Mac, for what it can do: a date
  goes to Calendar (you see the event before it's added) or is copied; an address opens in Maps
  or is copied; a phone number is called or copied; a file path names a file on your gateway's
  machine, which opens in the file viewer, or is copied as written. Nothing in code is underlined.
  With VoiceOver they're in the message's actions.
- **Edit, Try Again and Undo.** These take the chat back to an earlier point; there's still one
  chat per Bot, with no branches.
  - **Edit**, on any message of yours, puts it back in the box. Send it to replace that message and
    everything after it with a fresh answer. While you edit, what would be removed is faded and the
    box says how many messages go. Anything you had typed waits meanwhile, and is back in the box
    once you send the edit or stop editing. Text and file references come back; a picture doesn't,
    so send it again in a new message.
  - **Try Again**, on the Bot's last reply, asks your last message again for a different answer.
    It isn't offered on a reply to something Hermes delivered itself, such as a routine's result
    or another Bot's message or answer, or when your message had a picture.
  - **Undo**, on your last message, takes the last exchange back.

  What's removed can't be brought back, so Usual Bot asks first when more than the last exchange
  would go, or when the Bot ran commands or changed files in what would go. Going back changes
  the conversation only: files the Bot changed, commands it ran and messages it sent stay as they
  are, and the Bot may do them again. All three wait for a reply to end and need the gateway, and
  are greyed out with the reason otherwise. Rooms don't have them: there, **Try Again** on a reply
  that stopped partway is the way to ask again.
- **When a reply fails.** A card takes the place of the error and says what happened, with one
  button for what to do next:
  - **Sign In Again** when the Bot's sign-in to its provider has ended, or **Update Key** when the
    provider turned down its key. These open Hermes's settings on your gateway in the browser.
  - **Set Up Model** when Hermes has no provider it can use. Set one up in Hermes, or ask your main
    Bot to, then **Try Again**.
  - **Add Credit** when the provider is out of credit and Hermes knows its billing page, or
    **Switch Model** when it doesn't, when the model is gone, or when the chat has grown too long
    for it.
  - **Continue When the Limit Resets**, when a usage limit is used up and the provider said when
    it lifts. Your message goes again by itself then, from this device while Usual Bot is running
    (a phone that's asleep sends it once it wakes); the card shows the time, with **Cancel**.
  - **Carry On** when a reply stopped partway: it sends "continue", which is how Hermes picks up
    where it left off. It's also under **Stopped** when you stop a reply that had said something.
  - **Try Again** for the rest: it sends your message again, taking the failed one back first
    when Hermes kept it, so it isn't in the chat twice.

  The card also shows a [code](error-codes.md), with **Copy** and **Report a Problem**. ✕ hides the
  card and leaves the error line. Sending anything else moves on too. A Bot you aren't
  looking at alerts you when its reply fails. An older gateway gives no reason, so the card shows
  Hermes's words with Try Again.
- **Lost in a gateway restart.** If the gateway stopped while the Bot was working on a message,
  Hermes can't tell whether it finished and won't run it again, and messages queued behind it wait.
  A card shows the message with **Discard**, which lets it go so the queue moves on. Send it again
  yourself if you still want an answer.
- If Hermes closes a chat's live session on the gateway (to free it up, say), the chat says so
  and reconnects by itself. Nothing you sent is lost, though a reply that was running may have
  stopped.

### Exporting a chat

**Export Chat** saves a Bot's chat as a file: on iPhone it's in the **…** menu of the Bot's profile (tap
its name), and on the Mac in **File › Export Chat** (⇧⌘E). Choose **Markdown**, a **Web Page (HTML)** or **JSON**. Hermes
writes the file, so it looks as Hermes's own `/save` makes it. **Hide secrets**, on for each export, has
Hermes mask the keys, tokens and passwords it recognises; read the file before you share it, since it
can miss some. The Mac then asks where to save; iPhone opens the share sheet, with **Save to Files**.

Exporting needs the gateway connected, with Hermes 0.22.7 or later. A reply still being written isn't
all in the file yet. Rooms can't be exported.

### One chat with each Bot

Each Bot has one chat, and it carries on: there's no way to start it over in Usual Bot. The Bot's
memory, skills and routines keep what it learns between conversations. If the Bot's chat is archived
in Hermes's own app, Usual Bot doesn't follow it; you'll need to sort that out in Hermes.

### Finding your way through a long chat

These work the same in a chat and a room.

- **Find.** Hold down the name at the top of the chat, on the Mac or on iPhone, to open a find bar under
  it. ⌘F does the same on the Mac. Type two letters or more: Find looks for
  what you typed as one phrase, as Safari does, ignoring case and accents, and it can start or end
  inside a word. Each message holding it gets a yellow mark in the margin, and the bar counts those
  messages ("1 of 12"). The phrase itself is marked too: in bright yellow everywhere it appears in
  the message shown, and in a paler yellow in the others. It finds the words as they show in the
  message, so what you typed in your own message is found as you typed it, and a phrase runs over
  a line break but not from one paragraph, list item or table cell into the next. It starts at the
  newest, and shows it once you pause typing if it's on screen or near; one further up waits for
  Return. Return or ⌘G goes further back, Shift-Return or ⇧⌘G forward, and the arrows in the bar do
  the same. A bar beside each message that matches is solid for the one shown. Escape or **Done** closes it and clears the
  marks. It looks in what you and the Bots wrote, as search does, including a routine's result
  once it's opened and the words around maths (not the formulas), and not in tool
  lines, command output or a reply's quote. When a chat isn't all loaded, the bar says it finds only
  what's on this device. To search all your chats at once, use ⌘K (or search on iPhone).
- **Your previous and next message.** On the Mac, ⌥↑ and ⌥↓ (or **Go › Your Previous Message** and
  **Your Next Message**) step through what you wrote, starting from the newest. While there's text
  in the message box, those keys move through it as usual.
- **Quotes.** Click or tap a quote in one of your messages to go to the message it came from. A
  **Back to your message** button then waits under the name; ✕ dismisses it.
- **Pins.** Choose **Pin** in a message's menu (**…** beside it or a right-click on the Mac, a
  long-press on iPhone, or its VoiceOver actions). A pinned bar under the name shows the last one
  you pinned; click it to go there, and again for the next pin. The pin in the bar, or **Unpin** in
  the message's menu, takes it off. Pins are kept on this device only, as drafts are: Hermes has no
  pins, so your other devices don't see them.
- **What's loaded.** All of this reaches only the messages loaded on this device. A chat too long
  for the gateway to send, or one shown from the offline copy, holds its newest messages only: the
  find bar says so, the Mac's rail (when it's on) shows **⋮** at its top. A quote or pin
  from further back says it isn't loaded here.

### When Bots talk to each other

A Bot can message another Bot on your gateway, for example to hand it a task. In the asking Bot's
chat you see **Asked Forge · waiting**, and then **Forge answered** where the answer arrives, just
before the Bot tells you what came of it. Click either line to read the message or the answer. A
message that wants no answer says **Told Forge**. If the answer got lost on the way, which a long one
can with Hermes 0.23, the line says so and **Open Forge's Chat** shows it there.

In the other Bot's chat, everything it did for that request folds into one line, such as **Talked
with Atlas · 4 steps**, or **Working for Atlas…** while it runs. Its reply went back to Atlas, so it
isn't a message to you: it doesn't notify or count as unread, and the sidebar says "Talked with
Atlas". Click the line to see Atlas's message, each step and the reply. What the Bot writes to you later
by itself, such as a reminder, is a message of its own. You can still stop its work, and anything you type waits
until it's done. If it needs your OK or has a question, the card shows and
notifies you as usual.

With the Usual Bot plugin installed, a Bot answering another Bot is also told that its reply goes
back to that Bot, so it writes to it rather than to you.

## Approvals and questions

When a Bot wants to do something that needs your OK, such as running a command, a card appears
in the chat that says what it would do, such as "Deletes files":

| Button | What it does |
| --- | --- |
| **Allow Once** | Runs it this time only. |
| **Allow in This Chat** | Allows commands like this one in this chat. |
| **Always Allow** | Adds it to the Bot's permanent allow list. |
| **Don't Allow** | Skips it; the Bot is told and carries on. |

**Show Command** on the card shows the command itself. Allow Once is filled in, as the choice to make
when in doubt, with Don't Allow beside it. **More** has the two wider allows, each saying what it covers.

![Forge asks to run a database migration on the Mac. The same request arrives as an iPhone notification.](../media/mac-approval.webp)

On the Mac, while a card waits and the message box is empty, **Return** or **1** allows once and
**2** denies. The wider allows have no key, so a slip never allows more than this once. The buttons
show their keys, and the message box says **Answer the card above** while a card waits (on iPhone
too). With anything typed in the box, or while you're composing text with an input method, Return
and the numbers go to your message as usual. When several cards wait, the keys answer the oldest.

**What You've Allowed** is in the chat's **…** menu on iPhone, under **View › What You've
Allowed** on the Mac, and on the Bot's profile as **Allowed**. It lists:

- **In This Chat:** what you allowed for this chat. Hermes keeps these until the chat is summarised
  or the gateway restarts, and can't take one back sooner, so there's no **Remove**. The
  list is gone after Usual Bot quits, though Hermes may still allow those commands until then.
- **Always Allowed:** the Bot's Always Allow rules, which hold in every chat, room and routine, each
  with what it covers. **Remove** asks first, then takes the rule out of the Bot's settings on the
  gateway, so the Bot asks again. Removing never allows anything new. If the gateway can't show
  them, they're in `command_allowlist` in the Bot's `config.yaml`.

Answered cards don't stay in the chat.

In a sandbox, a Bot can also ask to read or change a folder, or to reach a site. There **Allow
Once** lasts until the sandbox is switched off. To tell the Bot why you denied something, write to
it in the chat: Hermes doesn't pass a reason on with a Don't Allow.

Room approvals look and work the same, with **Allow Once** and **Don't Allow**, and fold the same way once
answered, saying which Bot asked. A room has nothing wider to allow, so it has no What You've Allowed.

When a Bot asks you a question with choices, the same kind of card shows the options; pick one
or type your own answer. When it asks one thing with one answer, the card is lighter: tap a choice,
or type your answer in the message box, which says **Answer** while the question waits. **✕** skips
it. Once you answer several questions, your message shows each question above your answer.
Approvals also wait in **Waiting on you** at the top of the list of chats, in the ⌥Space panel and
the menu bar on the Mac, so you can answer without opening the chat; the widgets list them. A card
stays where it appeared: a message you send while it waits, and the reply, come after it.

When a Bot needs a secret, such as an API key or a bot token, or a command needs your sudo password,
a card asks for it in a masked field. **Send** gives it to your gateway, and **Skip** lets the Bot
carry on without it. A secret is saved in the Bot's `.env` on the gateway under the name the card
shows; the Bot never sees it, and Usual Bot keeps no copy. A skill asks when it needs a key you
haven't set. With [Usual Bot's plugin](../../Integrations/usual-bot/README.md) on your gateway, a
Bot can also ask whenever you tell it about a key, so you never paste one into the chat.
If your gateway uses plain `http` away from this device and outside Tailscale, others on your
network could read what you send, so the card warns you and the button says **Send Unencrypted**.

Bots can sign in to sites for you without seeing your passwords. Open a Bot's profile and pick
**Vault** to see what's saved for it (labels, usernames and sites, never the secrets), add a
login, card or address, change or remove one, or switch on, unlock or lock a password manager on the
gateway. Changing one needs Hermes 1.0, and never shows a saved password, card or address: leave a
field empty to keep what's saved. In a chat, cards ask for a master password, a login to save or a
one-time code, and you can skip any of them. On that same kind of plain `http` gateway, nothing
secret goes out until you tick **Send it anyway** for that send.

<p align="center">
  <img src="../media/iphone-vault.webp" width="297" alt="The iPhone Vault lists saved logins, a card and an address. Bitwarden is unlocked and 1Password isn’t installed on this gateway.">
  <img src="../media/iphone-secret.webp" width="324" alt="Ledger asks for a Stripe key in a masked field with Skip and Send buttons.">
</p>

![On the Mac, Ledger asks for a one-time code and a sudo password. Both cards warn that the gateway uses plain HTTP.](../media/mac-masked-prompts.webp)

### Connecting an app

When a Bot needs one of your accounts, such as Gmail or Notion, or an MCP server's sign-in, a card
asks to connect it. **Connect** opens the app's own sign-in page: in your browser on the Mac, in a
sign-in sheet on iPhone. Sign in there and the card updates by itself, then the Bot carries on.
The sheet on iPhone closes once Hermes says the app is connected.

- **Not Now** skips every app still waiting, and the Bot goes on without them.
- If a sign-in fails or its link expires, the row says why and offers **Try Again**.
- An app that needs a key typed in, or a plugin to review, says to set it up in the Hermes app.
- The Bot waits up to five minutes. After that, or if you stop the reply, the card goes and the
  chat says which apps didn't connect. Offline, the card stays and its buttons wait for the gateway.

Hosted apps like Gmail sign in through the Nous Portal account Hermes uses, so the gateway needs one.
An MCP server's sign-in sends your browser back to the gateway, so the gateway's address must open in
this device's browser; on iPhone with a tailnet gateway that means the Tailscale VPN is on. Rooms show
no card: there the Bot posts the sign-in link in its reply.

## Skills and commands

Type `/` anywhere in the message box to open a menu of the Bot's skills (✦) and Hermes's commands
(⌘). Keep typing to filter, use the arrow keys to move, and Return or Tab to pick.

- **Skills** are the Bot's installed skills, such as `/web-research`. Picking one adds it to your
  message; write the rest and send.
- **Commands** are Hermes's own, such as `/reasoning high`, `/status`, `/usage`, `/compress`,
  `/retry` or `/undo`. Their output shows in the chat as a small block.

Commands that only make sense in a terminal or the desktop app are left out of the menu.

**`/restart`** restarts Hermes, as Settings' **Restart** does. Hermes runs it only from a messaging
app's chat, so Usual Bot runs it itself when you type it alone in a chat's message box. If replies
are running, it says how many and waits for `/restart` again within two minutes, as a restart
stops them; a message you send in between ends that wait, so the next `/restart` counts again. The
chat shows "You asked Hermes to restart." rather than your message, since nothing goes to the Bot.
Your chats reconnect when Hermes is back, and the chat says so. If the same Hermes is still running
afterwards, it says Hermes didn't restart; if Hermes isn't back within two minutes, it says so. Sent
any other way, such as from a Shortcut, Hermes doesn't run it. When your main Bot installs or updates
a plugin for you, it asks you to send `/restart` at the end: a Bot can't restart the Hermes it runs
on.

## Side questions and background tasks

- **`/btw <question>`** asks about the conversation without interrupting the Bot. The answer
  appears in a card above the message box; close it when you're done. It isn't added to the chat.
  For more than one question, start a [side chat](#side-chats-mac).
- **`/bg <task>`** (or `/background`) has the Bot do the task separately, in the background, while
  you keep chatting. A bar above the message box shows what's running; when a task finishes, its
  result joins the chat and you get a notification if Usual Bot isn't in front. If you quit Usual Bot
  meanwhile, the result is picked up the next time you open it.

## Model, thinking and context

The model, thinking and context are under **This Chat** in the Bot's profile (tap or click the
Bot's name above the chat):

- **Model** opens a list of your gateway's models, this chat's provider first and the others
  folded; type to search all of them. A pick switches the model for this chat only. Expensive
  models ask first. If the Bot is mid-reply, the switch takes effect from your next message.
  **Make Default for <Bot>** at the bottom saves it as the Bot's default everywhere, including in
  the official Hermes app.
- **Thinking** sets how hard the model reasons, from Off to Ultra (for models that can). On the
  Mac it's a slider, and the pin beside the level makes it the Bot's default. On iPhone it's a
  menu, with **Make Default for <Bot>** under the levels. On Hermes 1.0 a model can list the
  levels it takes, and only those are offered. A level saved earlier that the model doesn't take
  shows as the one Hermes sends instead: the nearest lower level, or the lowest if none is lower.
- **Chat memory** shows how full the chat is: a Bot can take in only so much of it at once. After
  the gateway restarts, Hermes doesn't know it again until the Bot's next reply, so it shows the
  last figure this device saw. **Make Room** sums up older messages to free space, and waits while the
  Bot is replying; you still see the messages, and a note in the chat says what it did. On the Mac it
  shows once the chat is 70% full. On iPhone, tap **Chat memory** for it.

## Dictation and voice calls

- **Dictation.** Tap the mic beside Send and speak; your words go after anything already in the
  box. On the Mac the mic stays in the box when there's a draft, and ⌘D starts it too. On iPhone the keyboard goes down, and your words appear as you talk, recognised on
  the device when it can, above a row of ✕, the bars of your voice, Stop and Send. The first few
  times, the empty box says **Stop to edit. ✕ to discard.** The box grows a
  line at a time up to three, then shows the newest. **Preparing…** shows until the
  microphone starts. Tap Stop to edit your words: the keyboard comes up with the cursor after them.
  Tap Send to stop and send in one tap: **Sending…** shows until your last words are in, and the
  keyboard stays down. ✕ discards what you said. Taps on the words do nothing while you dictate. On
  the Mac the box stays on one line: ✕ takes the place of +, your words appear where you
  type, and beside Stop and Send are how long you've been talking and the bars of your voice
  (**Preparing…** there until the microphone starts). Stop, Send and ✕ do the same as on iPhone;
  words past one line grow the box as typing does.
  Return does the same as Send. If nothing was heard,
  nothing is sent; if the words can't be had, they stay in the box with the reason. On the Mac,
  typing while you dictate stops it, so your typing stays; tap the mic again to add more after it.
  On iPhone the keyboard is away while you dictate, until Stop brings it back. On the Mac,
  ⌘D starts it too: press it again to stop, or hold ⌘D while you talk and let go to stop.
- **Push to talk (Mac).** In **Settings › General › Push to Talk**, choose a key to hold: Right ⌥,
  Right ⌘, Right ⌃ or Fn. Hold it in any app and talk; a pill near the bottom of the screen shows
  who's listening and your words so far, with a red dot while the microphone is on. Let go to send.
  Esc, another key or a click while it's held cancels, so the key still works in shortcuts, and a
  quick tap does nothing (Right ⌥ waits a little longer, since it's often held before a letter). It
  doesn't start while a password field has the keyboard, during a call, or while you dictate in a
  message box. It sends to the Bot or room you last used in the ⌥Space panel, or the one you pick
  under **Send to**; if that one is gone, it says so instead of sending to another. Each gateway keeps
  its own pick. The first hold asks for the microphone and sends nothing. The reply arrives as usual,
  in the chat, the ⌥Space panel and a notification; turn on **Read Bot replies aloud** to hear it.
  Choosing a key asks for **Input Monitoring**, which lets Usual Bot notice the key while you're in
  other apps; if it's off, Settings says so with a button to open it in System Settings. Push to talk
  hears you the way dictation does, on the device or through the gateway.
- **Dictation through your gateway.** In **Settings › Voice › Dictation**, choose a Gateway
  provider to have every Bot's speech-to-text on Hermes hear you instead. Your voice goes to your gateway,
  which may send it on to a paid service, depending on how its speech-to-text is set up. Words
  appear as you talk if the gateway streams them; otherwise the box says **Listening. Your words
  appear when you stop.**, and they come all at once after you stop, while **Transcribing…** shows
  (on iPhone in the row, in place of the bars; on the Mac where the words will go) and a spinner
  shows in Stop's circle. Tap ✕ then to cancel, or Send to send them
  as soon as they arrive. Dictation stops by itself after 10 minutes, without sending; its ring
  counts down the last 15 seconds. In a room, the gateway's own profile hears you. If the gateway
  can't transcribe, the box says why, with **Try Again** to send the recording to your gateway once
  more when that could work; the words land in the box unsent. It never falls back to your device
  on its own. On iPhone, dictation stops when Usual Bot leaves the screen; the words stay in the
  box, and gateway dictation transcribes what it recorded.
- **Voice calls.** Press the call button at the top right of the chat (a phone on iPhone) to call the Bot. It hears you, answers aloud as it writes, and stops when
  you talk over it. The conversation is saved in the chat as usual. In an
  On-device or Gateway call the Bot answers briefly, for speaking (Hermes 1.0.3 or later), and the
  chat keeps your words as you said them.

  The call is a tray on the message box: the box grows upward and the chat moves up to make
  room. The tray shows the Bot's picture, its voice as bars, the call's time (it keeps counting
  if you switch engines), then settings, mute and end. Switching chats ends the call, and so does
  closing the window on the Mac (⇧⌘H there too). On iPhone a call keeps going when you lock the
  phone or switch to another app; the system's microphone indicator stays up, and there are no
  Lock Screen controls. Dictation still stops when Usual Bot leaves the screen, and the words
  stay in the box. When a call that connected ends, a line such as **Voice call · 1:12** stays in
  that call's chat. If the call fails, its time reads –:–– and the tray says why; End closes it.
  Your words show in the chat once your turn is sent, not while you speak. On iPhone the settings
  open as a sheet; the call goes on while it's open. A call you forget ends itself after 5 minutes
  of silence: nobody speaking, and the Bot not answering. The chat then says **The call ended after
  5 minutes of silence.**

  The gear in the call opens its settings. Speed goes from 0.75× to 2× in steps of 0.25×, and you can
  change it while the Bot talks: a slider on the Mac, a menu on iPhone. A GPT-Live voice sets its own
  pace, and its settings say so instead.

  Settings is where you pick the voice, speed and engine:
  - **On-device** speech uses Apple's speech recognition and voices. Free. Your words are
    recognised on the device when it has the language's speech model, otherwise by Apple's
    servers, as with dictation.
  - **Gateway** uses the Bot's own speech-to-text and text-to-speech on Hermes, so it hears you
    and answers in the voice set up there. Your voice goes to your gateway, which may send it on
    to paid services. A pause ends what you're saying, and the reply is spoken sentence by
    sentence as it's written. The voice is the one in **Settings › Voice**; Language and Speed
    there, and in call settings, change how it hears you and how fast that voice plays, and you
    hear a Speed change at once. If the gateway
    can't hear or speak, the call says why; **Use On-device** carries on with your device's speech.
  - **GPT-Live** uses OpenAI's realtime voice through your gateway, for a more natural
    conversation. It's offered when the gateway has an OpenAI key (OpenAI bills the minutes), a
    ChatGPT sign-in (your subscription's voice allowance) or a paid Nous account.
  - **Automatic** uses GPT-Live when the Bot's gateway is set to it, and On-device otherwise.
    Gateway is never picked for you.

  If the call hears sound but not you for a few seconds, or two turns running have no words, a
  line above the tray says so and what to try: speak up or move closer to the microphone, or check
  the call's language. **Use On-device** or **Use Gateway** there carries on with the other one,
  leaving the setting as it is. VoiceOver says what the call is doing (Listening, Hearing you,
  Didn't catch that, Thinking, Speaking or Muted) and reads the line when it comes. Muting partway
  through a sentence still sends what you said before you muted. Gateway calls
  learn how quiet the room is and hear a voice by how far it rises over that, so a quiet
  microphone works too; talking over the Bot still takes a clearly raised voice, and a turn ends
  after 30 seconds whatever the noise.

## The Usual Bot plugin

Usual Bot's plugin runs on your gateway. It sends notifications to your iPhone, lets you watch a Bot's
browser, opens a shell for a Bot's terminal, keeps your Bots' [artifacts](#artifacts), and tells your Bots, in the chats
you open in Usual Bot, that you're talking through Usual Bot, how to write in a chat (short messages with the answer first,
unless a Bot's own instructions say otherwise) and what shows there: Markdown, files, widgets and artifacts. It
tells them nothing about you or your device, and does nothing for chats in your other apps. Rooms get
only the reminder to write like a chat.

### Plugins

**Plugins** is in the Usual Bot menu and in Settings on the Mac, and in Settings › your gateway on
iPhone. It says where the Usual Bot plugin stands, with at most one button. **Check Again** looks again.

- **Usual Bot plugin** says whether it's up to date, waiting for an update, missing or too old, or
  gives the error Hermes gave. **Install** or **Update** opens your
  main Bot's chat with the message already in its box, for you to send. The Bot installs one copy from Usual Bot's
  GitHub and links your other Bots to it, so an update changes that one copy. Hermes scans plugins
  first, and this one passes. A Bot you make in Usual Bot is linked to it too.
- **It stays up to date by itself.** Once it's installed, Usual Bot updates it when a newer one comes
  with the app. It waits until no Bot is working, installs it and restarts Hermes: "Updating the
  plugin… Bots answer again in a moment." If that fails, the row says **Couldn't update by itself**,
  with **Update**. It never replaces a plugin that's newer than the app.
- If Hermes still has to restart, the row has **Restart**, which asks first, saying how many replies
  still running it stops. A Hermes that can't be restarted from Usual Bot says to restart it where it
  runs.

The plugin replaces the two older ones, `usual-push` and `usual-browser`, and keeps your devices.

## Needs You (Mac)

The round button beside the gateway's capsule, at the bottom of the sidebar, lists what needs you
on the gateway in use, with a yellow count of the rows: a Hermes update, the Usual Bot plugin
missing or off in one or more Bots, the plugin broken in the main Bot, a restart owed, config
problems and other plugins' updates. A row whose update or install is already running from Settings ›
Gateway leaves the list until it's done. Below a line, in grey and not counted, it offers
**Usual Bot plugin** with **Update** when Usual Bot can't update it by itself. With nothing there it says "Nothing needs you."; offline it
can't check, and says so.

**No plugin in Ops** (or **No plugin in 2 Bots**) means those Bots lack the plugin or have it off.
**No Usual Bot plugin** means the main Bot lacks it. **Plugin broken** means the plugin is
on in the main Bot but its settings page answers with an error. **Restart to finish** asks first,
then Usual Bot restarts Hermes; where it can't, **Show** opens Settings › Gateway, which says what to
do.

**Update**, **Fix** and **Set up** don't change anything themselves. Each puts a message in your
main Bot's message box, after anything you'd typed, and opens its chat, for you to read, change and
send. An update or install asks the Bot to finish, then ask you to send `/restart`. Pressing it
again doesn't add the message twice. The row stays until what it says changes. With no main Bot in
the sidebar, Ask Hermes opens on the message instead. On iPhone the same things are in Settings ›
your gateway › Worth doing.

## Ask Hermes

For setup Usual Bot has no screen for, **Ask Hermes** writes a message to your main Bot (the
gateway's own Bot, `default`), which does the work in its chat. It's in Settings › Gateway (on iPhone,
Settings › your gateway), and on the Mac in the Usual Bot menu too.

Pick what you want from the list: connect email or a calendar, add a skill, set up voice replies,
back up Hermes, connect Discord, Slack or Signal, or "Something isn't working". The message shows
before it goes, and you can change it. Every message asks the Bot to explain its plan and ask before
changing anything. Commands it runs still ask for your approval. With the Usual Bot plugin, a Bot
asks for keys and passwords in a private card, never in the chat; without it, the message tells the
Bot not to ask for them there, and the sheet offers to install the plugin. **Send** puts the message
in your main Bot's chat and opens it.

Your main Bot can change Hermes only when its commands run on the gateway's computer. If they run
in a sandbox (Docker, SSH, Modal and others), Ask Hermes says so and gives the `hermes` command to
run on the gateway's computer instead, with **Copy**. If your main Bot is hidden, **Show** puts it
back.

## A Bot's computer

A Bot can have a computer of its own: a Linux desktop Hermes runs for the Bot's profile, where it
browses and uses apps. **Computer** in the Bot's profile (a display), or in **+** in the Mac's side pane, opens
it. A green dot on it, or **In use** on iPhone, means the Bot is using the computer right now.

**Setting it up.** Press **Computer** on a Bot that doesn't have one, and a message appears in that Bot's
own message box, for you to read and send. The Bot reads our short guide, tells you what a computer
would let it do for you, and asks whether you want it. It changes nothing before you say yes. If your
Hermes can't run one, it says so and why.

- **Watch.** The Mac opens the screen as a tab of the [side pane](#the-side-pane-mac), so you can keep
  chatting, and the tab can have a window of its own; iPhone shows it full screen, and you pinch to zoom. The bar at the top says who's in control.
- **Take Over** gives you the mouse and keyboard; the Bot waits until you hand it back. On the
  Mac, ⌘ works as Control on the Bot's computer (⌘C copies there), while ⌘Q and ⌘W stay with
  Usual Bot. On iPhone, tap to click, touch and hold to right-click, drag to drag, use two fingers
  to scroll, and the keyboard button to type.
- **Hand Back** returns control. Closing the computer, hiding the side pane or going to another Bot hands it
  back too; looking at another of the Bot's tabs doesn't. If the connection drops while
  you're in control, you keep it until you hand it back, so the Bot can't carry on behind you, say
  in the middle of a sign-in.
- If someone else takes over from another app, you go back to watching, and the bar says so.
- A computer that's off shows **Turn On**. Hermes turns it off again after a while unused.
- On a gateway reached over plain `http` outside Tailscale, the bar warns that what you type could be
  read on your network.

**When the Bot needs you at its computer.** A Bot that reaches a step it shouldn't do itself (a
sign-in, a code, a CAPTCHA, a payment) says so in its reply and stops. When that reply came after
it used its computer, a card over the message box shows a picture of the screen and the Bot's
sentence, and the Bot shows under **Waiting on you**:

- **Open Screen** opens the computer. Take over, do the step, and hand back.
- **Tell <Bot> to Carry On** hands the computer back if you still have it, and sends the Bot "I'm
  done on your computer. Please carry on." That starts a reply.
- **Skip** puts the card away and sends nothing.

The card comes from the reply's words, as Hermes sends nothing else when a Bot asks for you. It
reads English, so a Bot that asks another way shows no card; its reply still says what it needs.
Its notification counts as the Bot needing you, so it reaches you even when the chat notifies only
then.

**Machine** in the Bot's profile shows a still of the computer's screen, updated every 15 seconds
while you're looking. Click or tap it to open the computer. Hermes sends no picture while a person
is in control, since it could show what they type.

The card and the still need a Hermes with screen pictures (`display.thumbnail`); on an older
gateway neither shows, and the **Computer** button works as before.

Hermes gives a Bot a computer when its gateway runs on Linux with the desktop packages installed,
or when the Bot's terminal runs in a Docker or SSH sandbox whose image has them. Rooms have no Computer
button: open the Bot's own chat.

## A Bot's browser

A Bot can browse with a copy of your own browser profile, signed in where you are, in a browser
that runs out of sight on your gateway (Hermes' `browser.use_real_profile`). With the
[Usual Bot plugin](../../Integrations/usual-bot/README.md) on your gateway,
**Browser** (a globe) beside **Computer** in its profile shows it, and says when the Bot is browsing.

**Setting it up.** Press **Browser** on a Bot that doesn't have it, and the same happens as with its
[computer](#a-bots-computer): the Bot explains what it is, then asks whether you want it. It gets your
browser's sign-ins, so say yes only to a Bot you trust with them. To turn it off again, ask the Bot.

- **Watch.** The Mac opens the page as a tab of the [side pane](#the-side-pane-mac); iPhone shows it full
  screen, and you pinch to zoom. The bar shows the open tab's title and address, and the view follows the tab the
  Bot is on.
- Watching is all you can do for now: the page doesn't take clicks or typing.
- When the Bot's browser isn't open, the view says so and picks the page up as soon as the Bot
  browses again.
- **Picture.** Settings › General › Watching a Bot's browser sets how the page reaches this device, for every
  Bot: **Picture quality** (Data Saver, Standard or Best, which is lossless) and **Pixel density**
  (2× is sharper on Retina screens and uses about four times the data). Neither changes the Bot's
  browser or the screenshots it takes.

## A Bot's terminal (Mac)

⌘J (**View › Show Terminal**), **Terminal** in the Bot's profile, or **+** in its
[side pane](#the-side-pane-mac) opens a shell beside the chat. ⌘J puts it away
again. Open as many as you like, each in its own tab.

- **Terminal** is a shell on your gateway's computer, as the gateway's user, in the folder the Bot
  runs its commands in, with `HERMES_HOME` set to the Bot's profile. Click it and type: Control
  keys, arrows and Tab work as in Terminal, ⌘V pastes, and ⌘ shortcuts stay Usual Bot's.
  Right-click to copy everything shown. Full-screen programs such as `vim`, `top` and `less` work too.
  Going to another tab or Bot, or moving the tab to a window of its own, leaves the shell running. Closing the tab
  or typing `exit` ends it, and **New Shell** starts another. Quitting Usual Bot ends them all; their tabs come
  back with a fresh shell. If the connection drops, the gateway stops what ran in it. Commands you type here don't go to the Bot
  and cost nothing.
- **Commands**, in **+** whether or not the terminal is on, lists the commands the Bot ran in this chat, with what they printed and how
  they ended. A chat opened again later shows the commands without their output, because Hermes
  doesn't keep it.

The shell needs the [Usual Bot plugin](../../Integrations/usual-bot/README.md) on your gateway. A Bot
whose commands run in a Docker, SSH or other sandbox has no shell here, because its commands run
somewhere else; its Commands tab still works. Rooms have no terminal: open the Bot's own chat.

## Artifacts

An artifact is a page a Bot makes for you, with data of its own: a launch board, a signup dashboard, a reading list, a
form. Ask for one, as in "Keep a board of what's left for the launch". What you tick, type or move is saved. The Bot and
its routines change the same data, and a page that's open updates by itself.

- **Open it** from its card in the chat. The Mac opens it as a tab of the [side pane](#the-side-pane-mac), beside the
  chat, and a new one can open by itself; iPhone shows it full screen.
- **Your changes are saved at once,** and the Bot isn't told. It sees them the next time it looks, so ask it about them.
- **Keeping it up to date.** Ask for that ("Update it every morning") and the Bot makes a
  [routine](#a-bots-profile-routines-skills-apps-vault-allowed-phone-and-machine) for it. When one has changed an artifact,
  a grey line in the chat says so. The bar above the page says when it last changed, and which routine did it.
- **A button can ask the Bot for something,** if the Bot put one there. What it sent is a grey line in the chat, such as
  **From Launch board: What should we do next?**, and the answer comes under it. While the Bot is still replying it waits
  in the queue, where you can remove it. Each one costs a turn.
- **To change the page,** choose **Ask Atlas to Change It** in its **…** menu and finish the message. If the page stops
  working, **Ask Atlas to Fix It** sends the Bot what went wrong. Your data stays as it is.
- **Space,** on the Mac, lists all of a Bot's artifacts, each with a picture of how it last looked here. **Pin** puts one
  first, and its tab next to Space. iPhone has no list yet: open one from its card.
- **Other sites.** A page may load scripts, styles and fonts from a few public libraries, and nothing else. One that
  needs another site asks, with **Allow** and **Don't Allow**, and works without it until you choose. Its menu lists the
  sites, so you can change your mind.
- **Delete Artifact** in its menu deletes the page and its data for good, and so does deleting its Bot. A Bot can't delete
  one itself. There are no earlier versions to go back to.
- **In a room,** a member's artifact has its card there too. Only the Bot that made it can change its page.
- **Offline,** it shows what this device last had, and can't be changed. One that needs a library from the web doesn't
  work until you're back.

To have a Bot react to your changes, turn on **Wake a Bot after you change its artifact** in Settings › Labs. Each
artifact's menu then has **Wake Atlas after my changes**. Five minutes after your last change the Bot gets one message with
all of them, also when Usual Bot is closed, and each time costs a turn.

Artifacts are on your gateway, in the folder of the Bot that made them, so every device shows the same ones. They need
the [Usual Bot plugin](#the-usual-bot-plugin).

## Rooms

Rooms are group chats with several Bots. Create one with **+** › **New Room** at the top of the sidebar
(⇧⌘N on the Mac) and pick two to six members. Leave the name blank and the room is named after them,
like "Forge, Atlas & Scribe".

- A message goes to every Bot in the room; `@name` talks to just one.
- **Who answers** a message without an `@name` is the room's choice, made in New Room and changed
  later under **Room Settings** in the room's panel:
  - **Everyone answers**, the default.
  - **A lead picks.** You choose one Bot as the lead. It reads the message first and picks who
    answers, itself included. A small line says what it chose, like "Forge, the lead, gave this to
    Scribe", and the panel marks it **Lead**.
  - **The room picks.** Hermes chooses with one short model call on the gateway, and a line says
    who. If it can't choose, everyone answers.

  An `@name` always goes straight to that Bot. This needs Hermes 0.23 or later on the gateway; on
  an older one every Bot answers and the choice isn't shown.
- Room Settings also holds the room's **purpose**, one line on what it's for, and its **notes**,
  facts every Bot should keep in mind. Each Bot gets both with every message, starting with the
  next one. The panel shows them.
- Each reply shows who wrote it, its name in that Bot's own colour, the one its picture has; the
  room's panel lists the members in the same colours. Bots can hand work to each other, shown as
  small lines in the conversation.
- When a reply answers a message further up, because others were said in between, a small line
  above it quotes the start of that message. Click it (tap it on iPhone) to go to it.
- Type `/` for the members' skills. ⌘I (or the room's name) shows its members and the model each
  answers with. Click a member there (tap it on iPhone) to open its own chat.
- **Change Members** in the room's panel adds or removes Bots, two to six as when you made it.
  The room keeps its messages and files, and a line says who joined or left; a Bot that joins
  reads the recent conversation when it first answers. It works while nothing runs or waits in
  the room, and the lead stays until you choose another in Room Settings. It needs a Hermes newer
  than 0.23.6 on the gateway; on an older one the button isn't there.
- To rename or delete a room, use **Rename Room** or **Delete Room** at the bottom of its panel,
  or right-click it in the sidebar (touch and hold on iPhone). Deleting stops any Bot still
  answering and removes the room and its messages for good; the Bots and their own chats stay. On
  the Mac the next chat in the sidebar opens in its place.
- A message that doesn't send goes back in the message box, ahead of anything you typed since, so
  you can send it again.
- If a reply stops partway, say because the gateway restarted, the room shows the needs-you dot and a
  card naming the Bot, when it can tell, with **Try Again** and **Dismiss**. The room waits until
  you choose. The Bot may have done part of the work already, so trying again can repeat it.
  Dismiss gives up on that reply, and also stops any other reply still running in the room. When
  the room's log says why the Bot couldn't answer (its sign-in or key was turned down, it ran out of
  credit, its model is gone), the card and the line in the room say so in plain words, and say
  when trying again won't help until it's fixed in Hermes.
- Hermes stops Bots that keep replying to each other after a few rounds, so they don't go round in
  circles. The room then shows **The Bots paused** with **Continue**, which gives them as many
  rounds again (as many times as Hermes allows for one message), and **Leave It**, which hides the card. Nothing
  went wrong and nothing waits on you; sending a new message moves on as well.

- **Files.** Attach files and pictures as in a chat: use **+**, or on the Mac paste or drop them. Up to 8
  go with a message, each up to 15 MB and 25 MB in all. Every Bot in the room gets them. Pictures
  show in the conversation; click one, or a file, to open it, share it or save it on the Mac. This
  needs Hermes 0.22.7 or later on the gateway; on an older one rooms are text only. A long paste
  goes as a file and a document scan as a PDF, as in a chat. Voice notes work here too. The ⌥Space panel sends text, long pastes and
  pictures from the screen only.

On a gateway with Hermes 0.23.3 or later a room updates as soon as something happens in it. On an
older one Usual Bot checks for news every few seconds while you have the room open.

A room's links, the files sent in it and the files its Bots name in their replies are in the Mac's
Library. Rooms can't be exported: Hermes keeps a room as a log, not a chat it can render.

## A Bot's profile: routines, skills, apps, vault, allowed, phone and machine

Click the Bot's name at the top of the chat (⌘I) to open its profile in the side pane. On iPhone,
tap the name. On the Mac it starts with buttons for a **Call**,
**Find**, and the Bot's **Computer**, **Browser** and, where it has one, **Terminal**; right-click the
name for the same and more in a menu. On iPhone it has rows for **Computer** and **Browser**, and its **…** menu has **Copy Link** and **Export Chat**. The profile shows this
chat's settings, a row for each part below showing at a glance how many are on, and **Next Up**,
the Bot's two soonest routines with their switches. A row opens its page (on the Mac, a routine's arrow does); there, the back
button (or Esc, or ⌘[) returns to the profile.

- **Routines** are the Bot's scheduled jobs. Each shows when it runs, whether it's on, and why the
  last run failed or didn't start if it did. The switch pauses or resumes one. Times are this
  device's; a routine set up elsewhere may keep the gateway's clock, and then its times name that
  clock, like "8:00 AM UTC".
  - **New Routine** asks for a name, what to do, when, and where results go. **When** offers every
    day, weekdays, every week, every month, every hour and every 15 minutes, **Interval** (every
    so many minutes, hours or days), **Once** (a single run after a delay), or **Custom** for
    text like "every monday 9am" or "0 9 * * 1-5". If the gateway can't read it, it says which
    forms it accepts. The routine keeps this device's clock, so 8:00 AM is your 8:00 AM wherever
    the gateway is.
  - **Options**, on a gateway with Hermes 0.22.6 or later: **Stop after a number of runs**,
    **Each run sees the last one's output** (so a watcher can skip what it already told you;
    0.22.7 or later), and **Missed runs**, for a run whose time passed while the gateway was off:
    Hermes's default, run once when it's back, or skip it. An older gateway doesn't show them.
  - **Templates:** New Routine also lists the gateway's templates, such as a morning briefing or a
    price watch, each with a line about it. Pick one, answer its few questions and choose where
    results go; it shows when it will run. Hermes writes the instructions from your answers, and
    the new routine opens so you can read them and **Edit** anything. If it uses a skill the Bot
    doesn't have, or one that's turned off, it says so: add the skill in Hermes or turn it on under
    **Skills**, or the routine runs without it. A skill that's there but not set up yet (missing a
    key, say) stops each run before it starts; the routine then says it didn't run, and why. An
    older gateway without templates goes straight to the blank form.
  - **Send results to:** **Inbox** files each result unread in the Inbox (see below), on Hermes
    0.23.6 or later. **This chat** sends each result to the Bot here, and it replies, which
    uses a turn. The result shows in the chat as a line under the routine's name; click or tap it to
    read it. Your notification comes from the Bot's reply. What opens sits where a reply from that Bot sits, and takes the same width. If the Bot
    chooses not to reply, the result itself counts as unread. **Past runs only** posts nothing.
    The messaging apps Hermes has connected, such as Telegram, are listed too, when each has a home
    channel to post in. A routine set up in Hermes to send somewhere else keeps going there unless
    you change it. Rooms aren't offered: Hermes doesn't list them as a place for results.
  - Open a routine (on the Mac, with the arrow beside its switch) to **Edit** it, **Run Now**, **Delete** it, or read its **Runs**. On the Mac it
    opens over the window; on iPhone, as its own page. Run Now can take a few minutes; you can close
    it and keep going, and the routine shows when it's done, or that Hermes stopped it before it
    started and why. Running a paused routine turns it back on.
  - **Stop** shows while a run is going, whether you started it or its time came, on a gateway
    with Hermes 0.22.6 or later. It ends that run only: the routine runs again at its next time.
  - **Runs** starts with the next run, then each past one: how it went in a sentence, when, and
    how long it took. A run that failed or didn't start is red. A run opens to what the Bot said;
    one that only ran a script shows the start of what it printed.
  - You can still ask the Bot in the chat, for example "every Monday at 9, check our dependencies".
- **Every Bot's routines** are in one place on the Mac: **Routines** in the sidebar capsule's menu (or
  Go › Routines, ⇧⌘R) opens them in the chat's place. They aren't on iPhone. **List** groups them by
  Bot, the soonest to run first, and says at the top when any went wrong last time. **Week** shows the
  next seven days, each with the routines that run on it and when; one that runs often shows how many
  times. A routine opens over the page, and a Bot's **New Routine** starts a new one for it.
- **The Inbox** sits beside List and Week, on a gateway with Hermes 0.23.6 or later. It holds the
  results of routines set to send to the Inbox, every Bot's, newest first: the routine, its Bot,
  when it ran and how it went in a line, unread in bold, with how many are unread beside its name.
  Opening a result marks it read on every device; **Mark as Unread** is in its menu. **Reply** under a
  result carries that run on as a chat with its Bot, as Hermes's own app does: the reply and the
  Bot's answer show there, not in the Bot's chat. A result still running can't be replied to until it
  ends. While Usual Bot is open, a new result notifies you. On the Mac the notification opens the
  Inbox; on iPhone, which has no Inbox, it opens that Bot's chat. With Usual Bot closed, results don't
  notify yet.
- **Skills** lists what the Bot can do, with switches to turn skills on and off.
- **Apps** are the Bot's MCP servers, which give it tools from other services. See
  [Apps](#apps) below.
- **Vault** lists what the Bot can sign in with; see
  [Approvals and questions](#approvals-and-questions).
- **Allowed** is what the Bot may do without asking: what you allowed in this chat, and its
  Always Allow rules, each with **Remove**. See [Approvals and questions](#approvals-and-questions).
- **Phone** (iPhone only) lets the Bot use this iPhone. See [Phone access](#phone-access) below.
- **Machine** shows the Bot's model and provider, and the gateway's address, Hermes version,
  connection status and who you're signed in as. On the Mac, when the official Hermes app is
  installed, **Open Hermes for More Settings** opens it.

### Phone access

A Bot can read your calendar, add events, read and complete reminders, look up a contact, ask where
you are, read and log Health data, and set alarms and timers, through this iPhone. Each Bot has its
own switches on its profile's **Phone** page:

- **Calendar:** **Read Events** and **Add Events**.
- **Reminders:** **Read Reminders**, and **Add and Complete**, which also lets it edit one or move
  it to another list.
- **Contacts:** **Look Up Contacts** searches by name, email address or phone number and gives the
  Bot that person's phone numbers, email addresses, birthday and address. There's no way for it to
  list your whole address book.
- **Location:** **Current Location**, only while Usual Bot is open on the iPhone.
- **Health:** **Read Health Data**, and **Log Health Data** for water, food, weight and mindful
  minutes. iOS asks which kinds of data to share. Health can't be read while the iPhone is locked.
- **Alarms:** **Set Alarms and Timers**. They ring in Silent mode and in a Focus. A Bot sees only the
  ones it set; **Set on This iPhone** lists them, each with **Cancel**.

Switching one on asks you first; the first time for each kind, iOS asks too. The Bot can use it from
your next message, and that reply costs more, because the whole conversation is sent again. Switching
off takes effect at once: anything the Bot asked for that hadn't been answered is cancelled. What the
Bot reads goes into the chat and to its model provider, like anything else it reads. Settings ›
Connect Apps › **What Bots Can Use** lists the Bots that use the iPhone, with **Turn Off for All**.

How it works: your Bots ask through Hermes Mobile, the phone connector Hermes installs on every
Bot from 0.23.6. Usual Bot is the phone that answers. When a Bot asks, Hermes wakes the iPhone with
a silent notification (with the Usual Bot plugin), and Usual Bot answers in the background. It also
answers whenever you open it, and at once while you watch the chat. If iOS doesn't wake Usual Bot in
time, the Bot hears its answer is pending and gets it a little later. Without Hermes Mobile on the
gateway, the page says it needs Hermes 0.23.6 or later with that plugin on.

- Hermes's own text for these tools tells the Bot to send you to "Hermes Agent Settings → Device
  Access". In Usual Bot that's the Bot's **Phone** page.
- The Mac has no Phone page; set it up on the iPhone.

### Apps

The Apps page lists the Bot's MCP servers with where each runs: a web address or a program on the
gateway's machine. The switch turns one on or off. One marked Plugin comes with a Hermes plugin and
can't be changed here.

- **See its tools.** On the Mac, click the arrow beside an app's switch; on iPhone, tap the app. Usual Bot connects to it from the gateway and lists its tools.
  Test Connection does that again. Where the server says so, a tool reads "Reads only" or "Can change
  things".
- **Switch single tools.** On Hermes 1.0 and later, each tool has its own switch. A tool that's off
  isn't offered to the Bot. An app that comes with a plugin and has "/" in its name can't be tested
  or switched tool by tool here.
- **Add an app.** On Hermes 0.23, New App opens Hermes's catalog. Pick one, fill in any key it asks
  for, and add it. Hermes 1.0 has no catalog, so New App opens straight on Custom there.
  Custom adds one by web address, with an optional token, or by a command and its arguments. Keys and
  tokens go to the gateway and are saved there, not on this device. On a plain http gateway away from
  this device and outside Tailscale, tick "Send it anyway" to send one.
- **Sign in.** An app that signs in with its provider's page shows Sign In. Usual Bot opens the page
  in your browser (on iPhone, in a sheet); sign in there and come back. It updates on its own. The
  provider sends your browser back to the gateway, so the gateway's address must open in this device's
  browser.
- **Remove** takes the app off the Bot. A key or sign-in saved for it stays on the gateway.

**Connected accounts**, under the MCP servers, lists the apps Hermes can reach through your Nous
Portal account, connected ones first. **Connect** opens the app's sign-in page and the row says
Connected once you're done; **Disconnect** removes the account from your Nous Portal, so every Bot
that uses it loses it. The section shows only when the gateway has a Nous Portal account.

A change reaches the Bot's next session. To use it in the chat that's open now, choose Apply to the
Open Chat. Hermes reloads the Bot's apps, and its next reply costs more, because the whole
conversation is sent again.

## Quick message (Mac)

Press **⌥Space**, or the shortcut you chose in Settings, to open a small panel over whatever
you’re doing.

- Pick the Bot along the top (Tab moves to the next), type, and press Return to send. The answer
  shows in the panel. If that chat is still opening, the message waits and sends once it's open;
  **Cancel** puts it back in the box. Offline, a message to a Bot waits in its chat and sends once
  Usual Bot reconnects, and the panel says so; a message to a room, or a command, stays in the box
  and the panel says why.
- A long paste goes in as **Pasted text**, as in a chat; ⌘Z right after puts it back in the box.
  When it can't go up as a file (offline, the chat opening, a reply running), it goes as text,
  as other messages do. To a room whose gateway takes no files it stays inline. Other files, scans and voice notes are for
  the main window.
- With an input method, Return and ⌘Return first confirm what you're composing.
- ⌘Return opens the full chat; Esc closes the panel. Clicking an image or a document in the
  answer opens it beside its chat in the main window.
- To ask about what's on screen, click the viewfinder at the start of the message box:
  - **<App> Window** (⌥⌘1) adds a picture of the window you were in when you opened the panel. The
    panel isn't in it. Opened from Usual Bot's own window, it means the app you used before.
  - **Pick an Area** (⌥⌘2) lets you drag a rectangle anywhere on screen. Esc, a click or switching
    apps cancels.
  - **Selected Text** (⌥⌘3) adds the text selected in that app, quoted above your question.

  Each shows as a chip above the box; click it to look at it or remove it. Nothing is taken until
  you choose one, and nothing is sent until you press Return. Pictures go to your gateway like any
  attachment and aren't saved anywhere else. The first picture asks for Screen Recording and the
  first text for Accessibility; the panel says why first, and if you said no, where to turn it on in
  System Settings › Privacy & Security. After turning on Screen Recording, macOS may ask you to
  reopen Usual Bot, and from macOS 15 it asks again about once a month whether Usual Bot may keep
  recording the screen. If the chat is still opening, the message waits and sends once it's open.
  A picture goes only when its Bot isn't replying, and to a
  room only on a gateway whose rooms take files; otherwise it stays in the box and the panel says
  why. On iPhone, share a screenshot or selected text to Usual Bot from the share sheet instead.
- If the answer fails, the panel shows the same card as the chat, with its one button.
- **Waiting on you** lists what every Bot and room is waiting for: approvals, with Allow Once and
  Don't Allow; room replies that stopped partway, with Try Again; and questions, passwords, sign-ins and
  apps to connect, with Open.

Usual Bot keeps running in the menu bar after you close its window. Quick Message stays available
there even if you disable its shortcut. Quit Usual Bot from the menu bar item.

While anything waits on you, the menu bar item shows how many, and its menu lists them at the top. An
approval opens to what it would do, **Allow Once** and **Don't Allow**;
a room's reply that stopped, to **Try Again**; each can open its chat, and the rest open it when you
choose them. Offline, only opening works.

## Widgets

Add the **Waiting on you** widget to the Home Screen or Lock Screen on iPhone, or to the desktop or
Notification Center on the Mac. It lists which Bots and rooms wait on you, then which are working,
each with its avatar; tap one to open its chat. The small and Lock Screen widgets open **Waiting on
you**. It names the Bot and what it waits for, never a message or a command. On a locked iPhone, iOS
can hide the names until you unlock it.

The widget shows what Usual Bot last saw, and says when that was. It changes only while Usual Bot
runs: on iPhone, while it's open and for a short while after you leave it. Open Usual Bot to bring
it up to date. Before you've signed in it says so.

## Sharing from other apps

Send a link, a photo, a file or selected text to a Bot from the app you're in: choose **Usual Bot**
in the share sheet on iPhone, or in the **Share** menu on the Mac. If it isn't listed on iPhone,
scroll the row of apps to **More** and turn it on; on the Mac, turn it on in System Settings ›
General › Login Items & Extensions › Sharing.

- Pick a Bot or room from the list, add a message if you like, and choose **Send**. On the Mac the
  Bots and rooms you message most are at the top. On iPhone, the Bots you message also show in the
  share sheet's top row: picking one there opens Usual Bot's sheet with that Bot already picked.
- On iPhone, Usual Bot opens on that chat and sends it from there. Offline, text waits in the chat and
  goes once Usual Bot reconnects; files that can't be sent wait in the chat's message box for you to
  send. If the Bot is on your other gateway, switch to that one and share it again.
- On the Mac, Usual Bot sends it in the background, even with its window closed. If it can't within
  two minutes, the window opens on that chat with it in the message box.
- If a reply is running, your message waits behind it.
- If the Mac doesn't know your Bots yet, or the one you picked isn't on the gateway in use, Usual Bot
  opens on **Send to**, with what you shared at the top. Pick a Bot or room: its chat opens with the
  text in the message box, after anything you'd already typed there, and the files attached.
- Text, web links, pictures and files, ten at a time, up to 50 MB each (25 MB for a picture on the
  Mac; iPhone makes pictures smaller to send). Anything larger, or a kind Usual Bot can't take, is left
  out, and the share sheet says so.
- On the Mac rooms take text and links only here, so a room is greyed out when you're sharing a file.
- The share sheet's list of Bots and rooms, and anything waiting to be sent, stay on this device
  only.

## Siri, Shortcuts and the app icon

Usual Bot's actions are in the Shortcuts app, in Spotlight and in Siri on iPhone and Mac, with no
setup. They use the gateway you're signed in to, and connect to it if Usual Bot isn't running.

- **Message a Bot** sends text to a Bot or room, as if you'd typed it. **Ask a Bot** sends a
  question and hands the answer back as text, for the next step of a shortcut or for Siri to read
  out. Both say what they'll send and wait for you to confirm. While a Bot is replying, your
  message waits in its queue, as in the chat. If the answer takes longer than about 25 seconds, the
  action says so and the answer is in the chat. An action made while using your other gateway asks you
  to switch to it first.
- **Open a Chat** and **Start a Voice Chat** open Usual Bot on that chat; a voice chat starts once
  the Bot has finished any reply it's writing.
- **Run a Routine Now** runs one of a Bot's routines, as Run Now does, after you confirm. Its
  result goes wherever the routine sends it.
- Say things like "Message Forge in Usual Bot", "Ask a Bot in Usual Bot" or "Talk to Forge in
  Usual Bot". To run one from the Action button, make a shortcut with the action, then choose
  **Shortcut** for the Action button in the iPhone's Settings.
- On iPhone, **Mark a Slow Moment** notes in your diagnostics that something felt slow; see
  [Recording diagnostics](#recording-diagnostics).
- If Usual Bot isn't signed in, or can't reach your gateway, the action says so and sends nothing.
  **Ask a Bot** also needs Usual Bot unlocked, if you lock it.

On iPhone, touch and hold the app icon for **Waiting on You** (when a chat needs an answer; it
opens the list), **New Message**, and the Bots you talked to last.

### Links

A `usualbot://` link opens Usual Bot at a chat. Links never send anything: text a link carries goes
into the message box, after anything you'd typed, for you to read and send.

| Link | Opens |
|---|---|
| `usualbot://chat/<id>` | The chat with a Bot, or a room |
| `usualbot://chat/<id>?text=<text>` | That chat, with the text in its message box |
| `usualbot://new` | New Message on iPhone; the ⌥Space panel on the Mac |
| `usualbot://waiting` | **Waiting on you**: everything that waits on you, across chats and rooms |
| `usualbot://setup?address=<url>&name=<name>` | Asks to add that gateway, then signs in as usual. What **Add iPhone** shows |

`<id>` is the Bot's profile name on the gateway, such as `forge` (`default` for Hermes), or a room's
ID, such as `room:abc-123`. Encode the text as in a web address: spaces as `%20`, line breaks as
`%0A`. Text longer than 10,000 characters is cut there.

#### Copy Link

**Copy Link** puts a link to a chat, a room or one message on the clipboard, to paste into a note,
a reminder or another chat. Find it in a chat's or room's menu in the sidebar (right-click on the
Mac, touch and hold on iPhone), by right-clicking the name at the top of a chat on the Mac, in the
**…** menu of a Bot's profile or a room's page on iPhone, in a message's menu, and in the Mac's **File** menu.

Opening the link opens that chat, on the Mac or on iPhone, and a message link scrolls to the
message and outlines it for a moment. A message no longer in the chat says "That message is no
longer here." With more than one gateway, a link opens on the gateway it came from, switching to it, or says
that gateway isn't added on this device. A link holds IDs, never a message's words, and works only
for someone signed in to the same gateway. It names the gateway by a code made from its address:
not the address itself, but someone determined could work an IP address out from it, so treat a
link like the address when you paste it somewhere public. Another device knows the gateway only if
it signed in at the same address; if not, the link opens on the gateway in use when that one has
the chat.
A link pasted into a message, yours or a Bot's, can be clicked or tapped to open it here.

| Link | Opens |
|---|---|
| `usualbot://chat/<id>?gateway=<tag>` | The chat or room, on that gateway |
| `usualbot://chat/<id>?gateway=<tag>&row=<row>` | That chat, at one message |
| `usualbot://chat/<id>?gateway=<tag>&at=<time>` | That chat, at the message from that moment (one not numbered by the gateway yet) |

## Offline and reconnecting

Usual Bot keeps your recent chats on this device, so they open instantly and stay readable without a
connection.
When the connection drops, it reconnects by itself and catches up on what it missed: replies that
arrived meanwhile, background results and side answers. It fetches only what's new, so coming back
on a slow network is quick. On iPhone, the connection stays up for a few seconds after you leave
Usual Bot, so a quick look elsewhere doesn't drop it.

While the connection is down, the chat stays as it was. Under the chat's name it says
**Connecting…** or **No network**, and after a few seconds a note above the message box says
you're seeing the chat as it last loaded, with **Retry** to try again now. On iPhone, the chat list
shows the same between its two buttons; tap it to see the connection in Settings.

### Writing while offline

You can still write to a Bot while the connection is down or its chat is reconnecting. What you
send shows at the end of the chat, paler, with **Queued until you're connected** under it, and goes
once the chat is back, in the order you wrote it. If a reply is running by then, it waits in the queue
behind it. Waiting messages are kept on this device with your drafts, so they're still there after you
quit Usual Bot; signing out deletes them.

- **Edit** and **Delete** are in a waiting message's menu (right-click, or touch and hold).
- If your gateway turns one down, it says **Not sent** and why, with **Retry**, **Edit** and
  **Delete**. Messages written after it wait for it, so they still go in order.
- A message written while others are still waiting goes after them, even once you're connected.
  Files wait until those have gone.
- **Stop** holds waiting messages, as it holds the queue: they go with your next message, or when
  you choose **Send** under them.
- Commands (anything starting with `/`) and files can't wait: they need the gateway when you send
  them, so they stay in the message box until you're connected.
- Rooms don't hold messages: their message box waits for the connection. Neither do widgets: offline,
  a widget is told Usual Bot isn't connected.

If an answer couldn't be recovered (for example, the gateway restarted meanwhile), the chat says
so instead of leaving you waiting.

If Usual Bot can't reach your gateway and has no chats saved yet, the list says so: check your
connection or Tailscale, then choose **Try Again** to reconnect without waiting for the next retry.

## Settings

Open **Settings** from the Usual Bot menu (⌘, on the Mac), the menu bar item, or **Settings** in the
menu of the capsule at the foot of the sidebar. Its pages are grouped by what a change reaches: **This
Mac** (on iPhone, this device) has General, Notifications, Voice, Privacy & Security and Labs; your gateway
has Gateway, Usage, Storage and Connect Apps; then Help & About. On the Mac the pages
run down a sidebar, with **Search** above them to find a setting by name and open its page there, and
**Ask Hermes** below them. On iPhone the gear sits at the top of the list, with a dot for the
connection, and Settings opens with your gateways at the top (the one in use opens Gateway), then the
same groups. Preferences stay on this device, except those you [sync](#the-same-settings-on-all-your-devices).

- **General:** choose a light or dark **Theme**, or follow the system. On the Mac, **Zoom** makes
  everything in the window bigger or smaller, from 67% to 200%; **View › Zoom In** (⌘+), **Zoom Out**
  (⌘−) and **Actual Size** (⌘0) do the same. On iPhone, Usual Bot follows the text size in the system's
  Display & Brightness or Accessibility settings. On the
  Mac, choose Return or ⌘Return to send messages, and turn **Check spelling while typing** off or on.
  **Hidden Bots** lists the Bots you've hidden, with **Show** to put each back in the sidebar. They keep
  working meanwhile, but don't notify you. **Synced settings** lists what can be
  [the same on all your devices](#the-same-settings-on-all-your-devices). Under **This Mac**, choose whether to open at login and to
  show Usual Bot in the menu bar (without it, a closed window opens again from the Dock). **Updates**
  shows the version and an update on its way; **Update automatically** puts a downloaded update in
  while you're away from your Mac for 15 minutes with no call or dictation on, and otherwise it goes
  in when you quit or choose **Restart to Update**.
- **Quick Message (Mac):** in General, click the keyboard shortcut and press a new combination
  including Control, Option or Command. Esc cancels. A shortcut macOS refuses leaves your previous
  choice in place. **Disable Shortcut** keeps Quick Message available from the menu bar;
  **Restore Default** tries ⌥Space, then ⌃⌥Space if needed, such as when macOS uses ⌥Space to switch
  input sources. The menu bar and Help › Keyboard Shortcuts show the active shortcut.
  Quick Message itself always uses Return to send and ⌘Return to open the full chat.
- **Push to Talk (Mac):** in Voice, off until you choose a key. See
  [Dictation and voice calls](#dictation-and-voice-calls).
- **Notifications:** choose what alerts you: messages and replies, a Bot needing you, and
  background tasks finishing, plus sounds and previews. **Notify me from** has a switch for each
  gateway you're signed in to. A preview shows a reply's words without its
  Markdown marks, and a reply's preview is its first line. With previews off, new alerts say only who
  it's from. System notification settings and Focus also apply. A chat you're reading doesn't alert;
  any other does, even while you're in Usual Bot. A message's notification shows the Bot's picture.
  Tapping one opens that chat. You can also answer from the notification itself, without opening
  Usual Bot: **Allow Once** or **Don't Allow** an approval, pick one of a question's choices (when it
  has four or fewer) or type an answer, and **Reply** to a message, in a chat or a room. The answer
  shows in the chat as if you'd given it there. If the question was already answered on another
  device, timed out or was withdrawn, a notification says so and nothing is sent; if Usual Bot can't
  reach your gateway in time, one says that, and a reply waits in the chat to send once you're
  connected (or, if the chat can't hold it, in its message box). Answering needs your iPhone
  unlocked. On iPhone an approval's notification is time-sensitive, so it can come
  through a Focus that allows that. Questions asking several things at once, secrets and passwords,
  and a room's approvals still open Usual Bot. The icon, in the Dock and on the Home Screen, shows how
  many replies you haven't read, leaving out chats you muted.
- **With Usual Bot closed:** your Mac is notified while Usual Bot is open, also with its window closed.
  Once you quit it, only your iPhone is. Your iPhone is reached even with Usual Bot closed, with the
  [Usual Bot plugin](../../Integrations/usual-bot/README.md) on your gateway: Settings › Notifications
  says **Gets notifications** under **While the App Is Closed**, and **Send Test** checks the whole
  way. Without the plugin, the iPhone alerts only while connected or when iOS lets it check in.

  The device you're using hears first. While you're at your Mac with Usual Bot open, in any app, that's
  the Mac: your iPhone hears 20 seconds later, unless you've read that chat by then. Once the Mac is
  locked or left alone for ten minutes, your iPhone hears first and the Mac 20 seconds later.
  What a Bot says on the way to its reply reaches only the device that hears first; the others hear
  just the reply. A chat left open on your Mac counts as read for two minutes after you last touched
  Usual Bot. Replies then count as unread there too, and your iPhone hears about them. When you come back, your first
  touch of the keyboard or pointer reads the chat, with the **NEW** line above what came while you
  were away. Your gateway seals each notification for that device, and Usual's relay and Apple pass it
  on without reading it. Reading a chat on one device keeps it quiet on the others, and takes down the
  notifications they already show about it. If you swiped Usual Bot away in the iPhone's app switcher,
  they go when you next open it. On iPhone, a notification also lets Usual Bot load that chat in the
  background when iOS allows it, so tapping it soon opens the chat already there and connected; iOS
  doesn't do this for an app swiped away, or always in Low Power Mode. Signing out stops
  notifications to that device.
- **A Bot's or a room's notifications:** in a Bot's profile, a room's details, the Notifications
  menu on its sidebar row (right-click on a Mac, touch and hold on iPhone), the chat's **…** menu on
  iPhone, or View › Notifications on a Mac, choose **All**, **Only When It Needs Me** (approvals,
  questions, sign-ins and secrets it asks for, and a run that failed) or **Nothing**. **Mute** silences
  it for an hour, until tomorrow morning (8:00) or until you turn it back on; the profile shows the
  time left, and **Unmute** ends it early. A muted or turned-down chat has a bell with a line
  through it on its sidebar row, stays where it is, and leaves the icon's count. Muting isn't
  snoozing: snooze hides a chat from the list for a while, mute only silences it. With the Usual Bot
  plugin your gateway keeps this, so it's the same on all your devices. Without it, it applies to the
  device you set it on, and says so. Settings › Notifications lists the ones you've changed.
- **Voice:** choose the gateway voice and dictation every Bot uses, speed, the call engine and
  language, and **Device voice** for Read Aloud and on-device calls. Choosing a voice or a Gateway
  dictation provider writes it to every Bot. If some Bots differ, a line names them, with **Use for
  All**. Speed includes 1.75×. These preferences are shared with the controls inside a call, and
  Read Aloud uses the language, Device voice and speed too. GPT-Live's voice stays on the gateway.
  On the Mac, **Microphone** chooses the one gateway dictation and calls record from; on-device
  dictation and calls use the one chosen in System Settings.
  To change the speech provider, use **Set up voice replies** in [Ask Hermes](#ask-hermes).
- **Privacy & Security:** **App Lock** has **Require Face ID** (or Touch ID, Optic ID, the passcode or your Mac's
  password, whichever the device has), which locks Usual Bot behind a plain cover with its icon and
  **Unlock**. It's off until you turn it on. **Lock** chooses when: immediately, or after 1 minute, 15
  minutes or an hour away; it always locks when Usual Bot opens. Face ID or Touch ID falls back to the
  passcode, and cancelling leaves the cover up with **Unlock**. If the iPhone no longer has a passcode,
  **Unlock** opens without asking and the cover says so. Turning the lock off asks first. While locked,
  replies still arrive, notifications still come and messages waiting to send still go: only the
  screen is covered, and a link you open waits until you unlock. On the Mac, Quick Message and the menu
  bar lock too, and its menu shows how many things wait but not what they are. On iPhone, the app
  switcher shows the cover instead of your chats. The lock doesn't hide notifications: to keep what
  Bots say off the Lock Screen, set Show Previews to When Unlocked in the system's notification
  settings for Usual Bot, or turn off **Show previews** in Notifications. Widgets never show message
  text. Siri and Shortcuts can still send a message or run a routine while Usual Bot is locked, but
  **Ask a Bot** won't give an answer until you unlock; **Start a Voice Chat** waits behind the cover
  until you do.

  On iPhone, **Tailscale** has **Built-in Tailscale**, which
  reaches Hermes on your tailnet with the Tailscale app off, **Connect Again** and **Sign Out of
  Tailscale**.
- **Labs:** things we're still trying out, which may change or go. **Bot status** chooses
  where a Bot's chat says it's working, typing, running in background or needing you: **At the end
  of the chat**, as usual, where its next message goes; **Under its name**, at the top; or **Above the message
  box**, in a capsule with **Stop** or **Show**, which also holds a goal while it's going (click or tap its
  words for the goal's own bar). Rooms stay as they are.
  **Reply bubbles** is on unless you turn it off, on each device. Without them a Bot's words run across the chat,
  in rooms and a routine's past runs too.
  **Bot’s screen in its chat** puts a picture of the Bot's [computer](#a-bots-computer) or
  [browser](#a-bots-browser) at the end of its chat while it uses it, new every 2 seconds; click or tap it for
  the live view. The browser's last page stays after the reply, until your next message or **Hide**. When the Bot needs you at its computer, the same card says **Action needed**, with **I’m
  Done** and **Open Screen** (**Take Over** on iPhone). It's off unless you turn it on, on each device, and
  uses more data. A Bot that browses in the cloud has no picture to show.
  **Nothing above the message box** moves the [bars](#bars-above-the-message-box) elsewhere, on each device. It's
  off unless you turn it on.
  - **In the chat, at its end:** messages waiting to send, as dashed bubbles under **Queued**, each with **Edit**,
    **Send Now** and **Remove**; side questions; the Bot asking for you at its computer; a **Stop** that failed;
    and a goal that stopped, with **Continue**, or is done.
  - **At the top of the chat:** a button such as **3 running**, or **Goal**, which lists the goal, `/bg` tasks and what the Bot left
    running.
  - **By your chats:** no connection to your gateway, and a plan limit that's nearly used, once for every Bot on
    it. A chat that hides the list shows a Wi-Fi mark at its top while there's no connection.

  When you've scrolled up and something below waits on you, the button that takes you down says **Needs you**.
  **Posts from X** shows a post a reply links to as a card. It's on unless you turn it off; your device asks X
  for the post, so X sees its address.
  **Wake a Bot after you change its artifact** adds a switch to each [artifact](#artifacts)'s menu. It's off unless you
  turn it on, and each time a Bot is woken costs a turn.
  On the Mac, **Popups** chooses how the app tells you something while you're in it, such as a Bot in another chat
  needing you: a **Card on the right**, as usual, or a **Pill at the top**, beside the chat's name.

  On iPhone, **Dictate with TinyASR** has Telegram's own speech-to-text write down what you dictate, in place of
  what's chosen in **Voice**. It runs on the iPhone, so what you say stays there. Turning it on downloads 30 to 40 MB from
  Hugging Face for your iPhone's language, which sees the iPhone's address; until that's done, dictation works as
  before. Turning it off deletes it. Calls and voice notes don't use it.

  On the Mac, **Routines calendar** makes the [Routines page](#a-bots-profile-routines-skills-apps-vault-allowed-phone-and-machine) a calendar instead of a list. It's
  off unless you turn it on. **Calendar** shows a week from today, with each run under **Morning**, **Afternoon** or
  **Evening** and its Bot's picture; the arrows go on to later weeks. One that runs more than four times a day is
  a bar under **All day** instead. Of today's earlier runs you see each routine's last one, in grey, or in red if
  it went wrong. Click a routine to open it, and switch it off there. Below the week are those that don't run in it
  and the paused ones, with their switches. **New Routine** asks which Bot it's for; click an empty place in the
  week to start one on that day. In the **Inbox**, a result opens beside the list, where **Open Routine** goes to
  the routine it's from, and a routine's earlier results of the same day are folded under its newest.

  **Shade long replies** fades a long reply except the lines that matter, such as what you need
  to answer or do. It's off unless you turn it on, on each device. To read a faded paragraph as usual, point at it on the
  Mac, or touch and hold the message and choose **Select Text** on iPhone. **Fade** is how far
  the rest fades: **Gentle**, **Medium** or **Strong**. On the Mac, **Shades** is how many
  to use: **2** sets what matters apart from the rest, and **3** or **4** tell more apart; iPhone has two. An example shows how it looks. It needs a key of
  your own for **Vercel AI Gateway** or **OpenRouter**: choose one under **Service**, press **Get a key**, then
  paste it and press **Save**. Usual Bot tries the key at once with one tiny question, and either says **Working** or
  what's wrong, such as an account without credit. **Test** (**Test Key** on iPhone) tries it again later. Vercel only promises not to
  keep replies on a paid plan or with credit you bought, so a free account's key doesn't work. Long replies in the chats and rooms you open then go to that service to be scored, each
  with your message before it, and it's asked not to keep them. It bills your account; 80 replies cost about
  one US cent when we tried it. A reply you read on two devices is scored on each. **Remove** (**Remove Key**) takes the key off that
  device, or off all your devices if you [sync](#the-same-settings-on-all-your-devices) this setting.
- **Gateway:** see [Settings › Gateway](#settings--gateway) below.
- **Usage:** see what your Bots spent over the last 7, 30 or 90 days, or how many tokens they used when
  Hermes doesn't know the cost: a bar a day, for which days were busy, and the share each Bot used. The
  total includes the background work Hermes does beside your chats, such as shortening long chats or
  naming them; the days don't. Choose a Bot for its own numbers. A Bot's
  usage includes its routines and any other apps it talks in; room replies count toward the Bot that
  wrote them. Hermes files a conversation under the day it began, so a long chat's tokens show on
  its first day, and one that began before the period isn't counted. Costs are Hermes's estimate
  from its price list unless your provider reports them, and models without a price count as
  nothing. An older Hermes doesn't report usage; updating it on the gateway adds it.
- **Storage:** how much space Hermes takes on your gateway's computer, how much is free there, and how
  much of it is each Bot's. Choose a Bot to see what its space goes to: chats and memory, files, skills,
  logs and temporary files. **Hermes itself** is what no one Bot owns: the program, its tools and
  its backups. Files a Bot keeps outside Hermes's folder aren't counted. A big gateway takes a minute or
  two to measure, and the page says when it last was; opening it measures again after 10 minutes.
  **Ask Hermes to Free Up Space** puts a request to your main Bot in front of you before it's sent; Usual Bot
  deletes nothing there itself. It needs the [Usual Bot plugin](#plugins). On iPhone, **On This iPhone** has the copies of files and pictures
  Usual Bot keeps, with **Clear**, and what diagnostics take.

- **Connect Apps:** the [Usual Bot plugin](#plugins), and how a Bot's browser is shown here (**Picture quality**, **Pixel density**). On iPhone, **What Bots Can
  Use** lists what each Bot may use on this iPhone, with **Turn Off for All** (see
  [Phone access](#phone-access)).
- **Help & About:** the version, the user guide, the source, **Report a Problem** and **Licenses and
  Credits**, which lists every part Usual Bot is made of with its license, then **Diagnostics**.

Usual Bot doesn't set up models or provider keys: those stay in Hermes, and your main Bot can change
them for you.

### The same settings on all your devices

Each setting is this device's own until you sync it. Then it's the same on every Mac and iPhone signed in to
the gateway, and a change on one shows on the others: within seconds while you use them, or when they next connect.

- **One setting:** on the Mac, point at it and click the devices icon after its name. On iPhone, touch and hold it, or open its
  menu. Choose **All My Devices**. The icon stays there while it's synced. **Only This Mac** or **Only This iPhone** lets
  this device have its own again; the others stay as they are.
- **All of them:** open **Synced settings** in Settings › General and choose **Sync All**.

You choose once: your other devices follow by themselves, and so does one you add later. The first device's value is the one they
all get. After that the newest change wins.

These can sync: the theme, how messages are sent and the routines calendar and popups (Mac only), the export format, the voice's speed and language, and in
Labs the Bot status, reply bubbles, nothing above the message box, posts from X and shading long replies.
What depends on the device doesn't, such as zoom, the microphone, notifications and the lock.

**Shade long replies** syncs with your API key, so you paste it once. The key is kept on your gateway, where anyone who can sign in to
that gateway, or use its computer as you, could read it. Removing the key on one device removes it from all of them.

Syncing goes through the [Usual Bot plugin](../../Integrations/usual-bot/README.md), and is chosen for each gateway.
Without the plugin, or offline, every setting still works on its own.

### Settings › Gateway

The top names your gateway, with its Hermes version, how many Bots it has and how you reach it:
Tailscale, your network, the internet or, for an address like `localhost`, this Mac only. On the
Mac, **Check Hermes** in the Usual Bot menu opens this page. On iPhone it's the page of the gateway in
use, the first row in Settings.

- **Worth doing** lists only what's missing, each with one button. The yellow count on **Needs You**
  in the sidebar (Mac), the same count on the chat list's gear (iPhone) and a dot by your gateway at
  the top of Settings (iPhone) says something's there.
  - The Usual Bot plugin rows use the same titles as **Needs You**: **No plugin in 2 Bots**,
    **No Usual Bot plugin**, **Plugin broken**, **Restart to finish**, or the quiet
    **Usual Bot plugin**. **Restart** asks first, then Usual Bot restarts Hermes and waits for it to
    come back; a Hermes that can't be restarted from Usual Bot says to restart it yourself. If this
    device can't tell the plugin you're here, the row says **Notifications think you're away**.
  - **Hermes 0.23.7 is out** updates Hermes, when Hermes can update itself (a git install; Docker
    and package installs update where they run). Before it starts, Usual Bot says what stops:
    replies that are running finish first, then Hermes restarts and Bots stop answering for about a
    minute. While it runs, the row shows where it's got to, with **Cancel** until Hermes starts
    changing files. Usual Bot reconnects by itself afterwards.
  - **Config problems** (Hermes 1.0) lists the parts of each Bot's `config.yaml` Hermes ignores,
    such as a custom provider with no address or a timezone it doesn't know, grouped by Bot. Each
    shows Hermes's message and hint, and **Ask Hermes to Fix** opens Ask Hermes with the problem
    and its Bot filled in. You read the message, and can change it, before it goes.
  - **Plugin updates** (Hermes 1.0) lists your other plugins with an update, in each Bot, with the
    version you have and the newest. **Update** asks first, then Hermes updates the plugin from
    where it came; **Update All** does each in turn. An update that asks for more access, or that
    Hermes's safety scan flags, changes nothing and offers **Ask Hermes**, as does a plugin whose
    update address changed. If an update needs a restart, the list offers **Restart**. The Usual
    Bot plugin isn't listed here: it has its own row.
- What changes Hermes from here asks first, in one sentence: an update to Hermes or to another plugin,
  and a restart. The Usual Bot plugin's **Install** and **Update** write a message to your main Bot
  instead. Offline, the page says it checks again when you're back. Parts an older Hermes can't do don't show.
- On iPhone, **Ask Hermes** and **Bring Over Another Bot** come next (on the Mac, Ask Hermes is at the
  foot of the Settings sidebar). Below them is the connection: the gateway's name (for this device only), its address, its status,
  who you're signed in as, and **Sign Out**. On the Mac, the gateways to switch between and **Add
  Gateway** are here too, and **Add iPhone** (also in the **Usual Bot** menu) shows the code your
  iPhone scans. On iPhone you switch and add gateways at the top of Settings. Signing out removes the
  saved sign-in and cached chats for that gateway from this device, so Usual Bot asks first; with
  another gateway saved, it goes on to that one.

After you sign in to a gateway for the first time on a device, having chosen **I use Hermes** on the
Welcome (or with a setup code), **You're in** shows its Bots and up
to three of the same things worth doing. **Start Chatting** closes it; Settings › Gateway keeps the
list.

#### Reach Hermes from your iPhone

Hermes at `localhost` or `127.0.0.1` answers only the Mac it runs on. To use it from your iPhone,
reach it over Tailscale (turn on Web Access in Hermes, or serve it with `tailscale serve`), and sign
in with that address on both. On the Mac, **Usual Bot › Add iPhone** (or **Add iPhone** in Settings ›
Gateway) then shows a code with it for the iPhone to scan. It says so when the address works only on
this Mac; otherwise it can't check that the iPhone reaches it.

### Updates

**On the Mac**, Usual Bot comes from [our download page](https://l.usual.dev/mac?utm_source=user-guide) and updates itself. It looks
for a new version soon after it opens and every hour, and downloads it in the background. Once you've left the window
alone for half a minute, with no call or dictation on, **Update Usual Bot** fills it: **Update** installs the version now, and
after **Not Now** it waits at the foot of the sidebar and goes in when you quit. **Check for Updates** in the Usual Bot
menu looks right away, and the sidebar shows the download.
Opened from its disk image, it can't update, so it offers to move itself to your Applications folder.

**On iPhone**, Usual Bot comes from TestFlight and gets most new versions by itself: it looks when you
open it or come back to it, and downloads what's new. **Update Usual Bot** then offers **Update**, which
opens it again. After **Not Now**, it's used the next time Usual Bot starts, and Settings has **Update
Usual Bot** until then. Some versions need a new install, which comes through TestFlight: the same screen then has
**Open TestFlight**, where you tap Update. After **Not Now** it asks again in a week, and Settings has it until then. Turn on
Automatic Updates for Usual Bot in TestFlight to get those without a tap.

If a version turns out to have a serious problem, Usual can stop it. The Mac then says so and offers
**Go Back** to the version before; the iPhone goes back by itself. Looking for a version tells Usual
only which one you have and whether you get betas, and it keeps only how many devices are on each.

**To get versions before everyone else,** turn on **Get beta versions** in Settings › General, on each device you want them on. They
may have problems, and may update the plugin on your gateway, which your other devices use too. On the iPhone, a beta
that needs a new install comes only once it's out for everyone. Turned off, you keep the version you have until a newer one is
out for everyone.

The [Usual Bot plugin](#the-usual-bot-plugin) on your gateway is updated by Usual Bot too, once no Bot
is working. If you tapped **Update** and the new version brings a newer plugin, that starts within seconds of
Usual Bot opening again, and the screen says what's happening: your gateway updates, Hermes restarts, and it's back.
**Go to Chats** leaves it to finish by itself.

## Reporting a problem

**Help › Report a Problem** on the Mac (also in the menu bar item's menu and Settings › General › About
Usual Bot), or **Report a Problem** at the end of Settings on iPhone, opens a short form:

- **What happened**, in your words. They go as you write them.
- **Screenshot** (Mac): the window as it was. It's off until you turn on **Include this screenshot**,
  and goes as it is, chats included.
- **What's included** lists, in full, everything else that goes: Usual Bot's version, the system (and
  on the Mac, which model, such as `Mac15,6`), the gateway's Hermes and plugin versions and the
  optional calls it offers, whether Usual Bot is online, the error's code if you came from one, and
  the last five minutes of Usual Bot's own timings.
- **What's left out**: messages, Bot and chat names, file names, sign-in tokens, and anything that
  identifies a chat, a reply or a device. Your gateway's address shows only as what kind it is: a
  Tailscale address, a local network address, or a public one shown as `hermes.example.com`.

Nothing leaves your device until you send it yourself: **Share** (Save to Files, Mail, AirDrop and
the rest; **Share Report** on iPhone), **Save Report** and **Save Screenshot** on the Mac, **Copy
Report**, or **Open a GitHub Issue**, which opens a
new issue in your browser, filled in, for you to read and submit. The report travels in the
link, so GitHub receives it and your browser's history keeps it as soon as the issue opens; once
submitted, anyone can read it. If it's too long for a link, Usual Bot copies it and the issue
asks you to paste it. The link can't carry the screenshot: attach it there yourself if you want it in.
Usual Bot has no server that collects reports.

Where Usual Bot shows an error (signing in, the gateway being offline, a reply that failed) it also
shows a short code such as `UB-CONN-401`, with **Report a Problem**, which opens the form with the code
filled in. While the gateway is offline, the code is in the menu at the foot of the sidebar and
Settings › Gateway on the Mac, and in Settings › your gateway on iPhone, where a tap on it opens the
form. [Error codes](error-codes.md) lists every code, what it
means and what to do.

In the demo the form shows made-up details, with the private parts already taken out.

### Recording diagnostics

When Usual Bot feels slow now and then, turn on **Settings › Help & About › Diagnostics › Record
diagnostics**. It's off until you turn it on. While it's on, Usual Bot keeps timings and counts in a
file on this device: how long each step took, moments it stopped responding, how the previous run
ended, frames that came late while something moved, which screen was open, and what the connection, a
call or dictation did. It never keeps messages, Bot or chat names, file names, addresses or keys.
Turning it off stops it at once.

When something feels slow, mark the moment: **Help › Mark a Slow Moment** (⇧⌘M) on the Mac. On
iPhone, use the **Mark a Slow Moment** shortcut, and set it on Back Tap (Settings › Accessibility ›
Touch › Back Tap) or the Action button, so it's one move away while you use Usual Bot. If Back Tap
doesn't list it, add it in the Shortcuts app first. A small **Slow moment marked** note confirms it.

The section shows the space used and the days kept: 7 days and 200 MB at most, oldest first out.
**Export** makes a zip for you to send to whoever's looking into it; nothing goes anywhere on its own.
**Delete** removes it all.

**Keep crash reports** is on until you turn it off. When Usual Bot quits unexpectedly, it saves a
report on this device: the kind of crash and where in the code it happened, never messages, names or
keys. The next time you open Usual Bot, it offers the report once: **Not Now** or **Share Report**.
Nothing is sent unless you share it. After that, Settings › Help & About › Diagnostics lists each crash,
with Share. Crash reports are kept
30 days, 5 at most. Turning Keep crash reports off stops new ones; those already kept stay until
Delete or their 30 days.

## Keyboard shortcuts

On the Mac these are also in the menu bar (File, View, Go and Window), and **Help › Keyboard Shortcuts**
(⌘/) lists them.

| Shortcut | Where | What it does |
| --- | --- | --- |
| ⌥Space (configurable in Settings) | Anywhere (Mac) | Opens the quick message panel |
| ⌘N / ⇧⌘N | Mac | New Bot / New Room |
| ⌘K | Anywhere in the window | Search chats, messages and actions (⌘F too, when no chat is open) |
| ⌘F | Mac chat or room | Find in this chat or room |
| ⌘G / ⇧⌘G, or Return / Shift-Return | Mac find bar | Earlier / later match |
| ⌥↑ / ⌥↓ | Mac chat or room, message box empty | Your previous / next message |
| ↑ / ↓ | Sidebar | Move between chats |
| ⌃Tab / ⌃⇧Tab | Mac | Next / previous chat, in sidebar order, skipping folded sections |
| ⌘1 to ⌘9 | Mac | Open one of the first nine chats, in sidebar order, skipping folded sections. Hold ⌘ to see the numbers |
| ⌃⌘S | Mac | Collapse or expand the sidebar |
| ⇧⌘R | Mac | Open Routines: every Bot's routines and when they run |
| ⌘, | Mac | Open Settings |
| ⌥⌘S | Mac | Show or hide the side pane |
| ⌘T | Mac | Open another tab in the side pane |
| ⌘W | Mac, while you work in the side pane | Close the tab (⇧⌘W closes the window) |
| ⇧⌘[ / ⇧⌘] | Mac, side pane open | Previous / next tab |
| ⌘I | Chat or room | Show the profile or room details |
| ⌘J | Mac chat | Show or hide the terminal |
| ⇧⌘E | Mac chat | Export the chat |
| ⌥⌘O, or ⌘-double-click in the sidebar | Mac chat or room | Open it in a window of its own |
| ⇧⌘L | Mac | Open the Library |
| ⌘[ / ⌘] | Mac | Back / forward through the chats you opened |
| ⌘+ / ⌘− / ⌘0 | Mac | Zoom the window in, out, or back to actual size |
| ⌃⌘F | Mac | Full screen |
| ⌘/ | Mac | Show the keyboard shortcuts |
| ⇧⌘M | Mac, while recording diagnostics | Mark a slow moment |
| ⌘D | Mac message box | Dictate: press to start and again to stop, or hold while you talk and let go |
| ⇧⌘D | Mac message box | Record a voice note: Return sends it, Esc pauses |
| The key chosen in Settings (hold) | Anywhere (Mac) | Push to talk: let go to send, Esc to cancel |
| Return | Message box | Send by default, or pick from the open `/` or `@` menu |
| ⌘Return | Mac message box | Send when chosen in Settings |
| ⌥Return | Mac message box, while a reply runs | Queue the message for when the reply ends |
| ⌥⌘E | Mac message box | Open the draft in a larger editor |
| Shift-Return | Message box | New line |
| ⌘Z, right after a long paste | Message box | Put the pasted text back in the box instead of attaching it |
| ⌘. | Chat or room, while a reply runs | Stop the reply |
| ⌘L | Mac, words selected in a message | Reply to them |
| ↑ / ↓, Tab | `/` or `@` menu | Move, pick |
| Esc | Search, `/` or `@` menu, reply, edit, find bar | Close Search, the menu, cancel or stop finding |
| ⇧⌘H | Voice call | End the call |
| Tab | Quick message | Next Bot or room |
| ⌘Return | Quick message | Open the full chat |
| ⌥⌘1 / ⌥⌘2 / ⌥⌘3 | Quick message | Add the front window, an area, or the selected text |
