# User guide

A tour of what Usual Bot does, in the order you'll meet it. Everything works the same on Mac and
iPhone unless a section says otherwise.

- [Simple and Advanced](#simple-and-advanced)
- [Contacts and the sidebar](#contacts-and-the-sidebar)
- [Making and changing Bots](#making-and-changing-bots)
- [Chatting with a Bot](#chatting-with-a-bot)
- [Approvals and questions](#approvals-and-questions)
- [Skills and commands](#skills-and-commands)
- [Side questions and background tasks](#side-questions-and-background-tasks)
- [Model, thinking and context](#model-thinking-and-context)
- [Dictation and voice calls](#dictation-and-voice-calls)
- [The Usual Bot plugin](#the-usual-bot-plugin)
- [A Bot's computer](#a-bots-computer)
- [A Bot's browser](#a-bots-browser)
- [A Bot's terminal (Mac)](#a-bots-terminal-mac)
- [Rooms](#rooms)
- [A Bot's profile: routines, skills, apps, vault, allowed and machine](#a-bots-profile-routines-skills-apps-vault-allowed-and-machine)
- [Quick message (Mac)](#quick-message-mac)
- [Sharing from other apps](#sharing-from-other-apps)
- [Offline and reconnecting](#offline-and-reconnecting)
- [Settings](#settings)
- [Reporting a problem](#reporting-a-problem)
- [Keyboard shortcuts](#keyboard-shortcuts)

## Simple and Advanced

Usual Bot has two views. **Simple**, the one it starts with, shows what your Bots say and what they
need from you. **Advanced** also shows how they work: each tool step and how long a reply took, the
commands a Bot runs or asks to run, branches, the terminal on the Mac, token counts, and the kinds of
tokens in Usage. You pick one when you first sign in, and can change it in **Settings › General ›
View**. Bots work the same either way.

In the Simple view:

- A Bot asking to run a command says what the command does, such as "Deletes files", with **Show
  Command** for the command itself. It offers **Don't Allow** and **Allow Once**; **More** has
  **Allow in This Chat** and **Always Allow**, each saying what it covers.
- Something a Bot left running says "Working" under the chat's name (on the Mac with how long).
  Tap the name: the Bot's profile starts with **Running**, how long, and **Stop**, which stops all
  of it. The Bot's row in the chat list says "Working in the background" between replies. If one fails
  and the Bot says nothing about it, the chat says "A background task failed".
- A Bot's profile keeps **Skills**, **Allowed** and **Machine** under **Advanced**, and calls the
  context **Chat memory**: how full the chat is, with **Make Room** once it's nearly full.
- Waiting on you says what a command does instead of showing it.
- Usage leads with what you spent, with one bar a day.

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
  **Mark All as Read**. On the Mac they're in the View menu and in ⌘K. The filter keeps chats with
  something unread or waiting on you, and the chat you have open; **Show All** at the top of the
  list turns it off. Mark All as Read covers every chat and room, snoozed ones too.
- On the Mac, ⌘K or the Search button at the top of the sidebar (in the narrow rail, ⌘K or
  **Go › Search**) finds a chat or room, and opens New
  Bot, New Room, Settings or a theme. Esc closes it. On iPhone, search filters the list.
- Search also finds messages once you type two letters or more: under the chats, Messages lists
  the newest that hold every word you typed, from all your chats and rooms, ignoring case and
  accents, with when each was said. Choose one to open its chat at that message, highlighted for a
  moment. The app searches what it has loaded first: everything once a chat is connected, and your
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
  items aren't here.
- On the Mac, ⌘1 to ⌘9 open the first nine chats in the sidebar, counting from the pinned chats
  and skipping folded sections. Hold ⌘ for a moment and each of them shows its number. The Go menu
  lists them too.
- On the Mac, **Go › Back** (⌘[) and **Forward** (⌘]) step through the chats and rooms you opened,
  as a browser steps through pages, skipping any you've deleted or hidden since.
- The capsule at the bottom of the Mac sidebar shows the connection. Click it for a menu: the
  gateway and its state, **Gateways** (Settings › Gateway, to switch to your other gateway, add one
  or sign out), **Routines** and **Settings**. A blue count at its right end is the Routines Inbox's
  unread results. Beside it, the round **Needs You** button lists what needs doing on your gateway,
  with a yellow count; see [Needs You](#needs-you-mac). On iPhone the connection dot sits on the settings gear at the top
  left, with a yellow count of the same things when any are waiting; tap it to open Settings, where your gateways come first, and tap the one in use for its details, Built-in Tailscale and
  Sign Out.

### A chat in its own window (Mac)

Choose **Open in New Window** in a chat's or room's menu in the sidebar, by right-clicking the name
at the top of the chat, or in the **File** menu (⌥⌘O); or ⌘-double-click it in the sidebar. The
chat opens in a window of its own, titled with the Bot's or room's name: just the conversation and
the message box. Click the Bot's name there for its menu: a call, Find, its computer and the rest. The main window keeps working beside it.

It's the same chat in both windows: what you type shows in both, a message read in one is read in
the other, and each window keeps its own place in the conversation. A chat open in its own window
counts as read while you're in the app, and this Mac doesn't show its notifications. Close it as any window; the main
window stays. macOS reopens these windows when you open Usual Bot again, if it reopens windows.
A chat on the gateway that isn't in use offers to switch to it.

### Two gateways

Usual Bot signs in to two gateways and uses one at a time: the sidebar, search, Quick Message and
sharing show only the one in use. Switch from the top of Settings (on the Mac, its Gateway tab, which
**Gateways** in the sidebar capsule's menu opens). The gateway you leave disconnects; a
reply still running there carries on. Each gateway reopens the chat you left open in it.

The other gateway still notifies you, with its name under the Bot's, and tapping a notification
switches to it. A dot by the gateway's name says it has notifications waiting. In Settings ›
Gateway, give a gateway a name of your own (it's for this device only) or turn its notifications
off. Notifications from a gateway whose push plugin is older than 0.5.0 can't say which gateway they
came from: tapping one opens the app, and that gateway's settings ask you to update the plugin.
On iPhone, Built-in Tailscale is one device in one tailnet, so a second gateway must be on the same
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

Looking at the list never wakes a machine, and on iPhone the app doesn't check in on a Cloud
machine in the background. While the app is connected to one, it keeps it awake, as any open
connection does.

A Cloud machine counts as one of the two gateways. At two, **Add** turns off and the list says to
sign out of one first. When Hermes isn't signed in to Nous, the section is one line with **Ask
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
chats. Pinning a Bot needs the gateway: offline,
the pin is undone and the app says why.

### Sections

Sections group the sidebar however you like. Until you make one, the list has no headings.

- **Make one:** right-click a chat on the Mac, or touch and hold it on iPhone, and choose **Move to
  New Section**. Type a name and press Return.
- **Move a chat:** use **Move to Section** in the same menu, or on the Mac drag it to a section.
  **Remove from Section** puts it back under Other, which holds everything not in a section.
- **Fold a section:** click its heading. A folded section still shows how many chats it holds and
  the needs-you dot or an unread count, so nothing waiting for you goes out of sight.
- **Rename, reorder or delete one:** right-click its heading on the Mac, or touch and hold it on
  iPhone (with VoiceOver, they're the heading's actions). While renaming, Esc on the Mac or
  **Cancel** on iPhone keeps the old name.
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

Swipe a row right to mark it read or unread. Swipe it left for **Pin** or **Unpin**, **Snooze**
(or **Bring Back**), and for a Bot, **Hide**. They're the same choices as the row's menu.

## Making and changing Bots

- **New Bot:** **+** › **New Bot** at the top of the sidebar (or ⌘N on the Mac). Give it
  a name, and if you like a picture and a line on what it's for. It starts with Hermes's own model,
  skills and tools, and the gateway's sign-ins; change those in the Hermes app. Its chat opens once
  it's made. If Hermes has no model it can use, the app says so before opening it.
- **Quick starts:** the chips at the top of New Bot (Inbox & calendar, Research, Writing, Coding,
  Home & errands, Just chat) fill in a name, a drawn picture and a one-line role, such as Pip, "Finds
  things out and sums them up." Change any of them before you make it. The role becomes the Bot's
  description. If you're new to Hermes, the same choice makes your first Bot after you sign in.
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
  doesn't notify you (with the push plugin 0.3.0 or later on the gateway). To bring it back, use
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
  the Mac asks where to save it, and iPhone opens Files. It needs Hermes 1.0, and doesn't show on
  older versions.
- **What's in it:** the Bot's settings, SOUL.md, memory, skills, routines and chats. Hermes leaves
  out its keys and sign-ins, and blanks secrets it finds in text files. The main Bot's backup has no
  chats either. It still holds what your Bot knows about you, so keep it private.
- **Restore from a Backup** at the bottom of New Bot makes a new Bot from a backup file, `.tar.gz`
  or `.tgz`, including one made with `hermes profile export`. It's named from the file; change the
  name before you restore. A name a Bot already has is refused, so restoring never changes a Bot
  that's there. Add the restored Bot's keys again in the Hermes app if it needs its own.
- Restore sends the file to Hermes (up to 100 MB) through its Files route, has Hermes import it, then
  deletes the copy it sent. It works on Hermes 0.23.6 and 1.0.

### Pausing a Bot

Pause a Bot when it's doing the wrong thing, or while you're away: right-click it in the sidebar
(touch and hold on iPhone) and choose **Pause**, or use **Pause** in its profile.

- Pausing stops what it's doing: the reply it's writing, a goal it's working on, its helpers and
  the commands it left running in the background, and a routine's run. Then it turns off its
  routines, so none runs until you resume it.
- A paused Bot says **Paused** in the sidebar, under its name at the top of the chat, above the
  message box and in its profile, each with **Resume** close by.
- **Resume** turns back on exactly the routines the pause turned off. A routine you had turned off
  before stays off. Usual Bot remembers which ones, on this device and on the gateway, so a
  relaunch, or resuming from your other device, puts back the same ones.
- You can still message a paused Bot, and it answers. Messaging doesn't resume it: its routines
  stay off until you choose Resume.
- What a pause doesn't hold: messages from Telegram and other messaging apps still reach the Bot,
  and it answers them. To hold everything on the gateway, send `/pause` in any chat (and
  `/pause off` to lift it); that holds your messages from this app too.
- **Pause every Bot** at once from Settings › General › Pause, the chat list's filter menu on
  iPhone, or on the Mac from the Usual Bot menu and the menu bar item. While any Bot is paused,
  **Resume All** sits beside it, with how many. Once every Bot has paused cleanly, it also stops
  new helpers from starting anywhere on the gateway, until you resume a Bot or the gateway
  restarts.
- Rooms have no Pause of their own: a paused Bot still answers in a room when you write there.

### Bringing Bots over from another bot

Moving from OpenClaw, Grok Bot, OpenBot, Claude Code, Codex or Cursor? Hermes's own importer
(`hermes migrate`) brings over your Bots, what they know about you, their skills and their
routines. Your main Bot (Hermes, the `default` profile) runs it in its chat, so you see each
command and approve it as usual. Open it from Settings › Gateway › **Bring Over from Another Bot**,
or on the Mac from **File › Bring Over from Another Bot**.

- **Grok Bot** keeps everything in its cloud account and has no export button, so each Bot packs
  itself up. **Copy** Hermes's message, paste it into each Grok Bot's chat, and add the file each
  one writes (or drop the files on the Mac's window). The app reads them and shows what comes
  over before anything is sent: the Bots, how many notes they have about you, their skills and
  their routines. **Bring Over** sends the files to your main Bot, which makes a Bot for each one
  with the same name and runs the importer into it. Routines arrive **paused**, so nothing runs
  twice while Grok Bot still has them.
- An export with keys or passwords in it is refused, as Hermes would refuse it. Ask that Bot to
  export again without them.
- When the Bots are here, the app says so. **Turn On** starts their routines once you've turned
  Grok Bot's off. Routines that start on an event (Slack, GitHub, email…) and app sign-ins can't
  come over; **Ask Hermes** asks your main Bot to help rebuild them.
- **OpenClaw, OpenBot, Claude Code, Codex and Cursor** keep their files on a computer, and Hermes
  reads them there, so both need to be on the same one. **Show What Comes Over** asks your main
  Bot to run the importer's preview and tell you what would come over. Nothing is written until you
  tell it to go in the chat. For OpenClaw it asks first whether your keys and bot tokens come too.
- **Something else:** copy a message for your old bot, which asks it to write down what it knows
  about you, its role, its routines and its skills. Paste its answer, or add it as a file, and
  your main Bot sets it up here, with routines paused.
- If your main Bot is hidden or paused, the app says so, with **Show** or **Resume**.

## Chatting with a Bot

Type in the message box and press Return to send (Shift-Return for a new line). On the Mac you
can change the send shortcut to ⌘Return in Settings, leaving Return for new lines. With an input
method, such as Japanese or Chinese, Return first confirms what you're composing: press your send
shortcut when you've finished composing. After you click a Bot in the Mac sidebar or somewhere in
the chat, typing goes straight into the message box.

When a draft grows past four lines, an expand button appears in the box. It opens the same draft
in a larger editor: a sheet on iPhone, a panel over the chat on the Mac. On the Mac you can also
open it with ⌥⌘E while the box has focus, or from File › Open in Editor. The draft stays in the
box if you close the editor. Send in the editor sends as the box does, and queues while a reply
runs. Past eight lines the box scrolls, with a thin indicator so you can see where you are.

A reply shows whole once the Bot has written it, with "Typing…" under the last message meanwhile, and has
Markdown, code blocks you can copy, tables, diagrams and maths (below). In the Advanced view, while
the Bot uses tools, one line such as "Forge edited a file and ran a command" sums them up; click it
to see each step. The Simple view leaves out those lines, to-do lists, helpers and the approvals you
answered: messages, Bots talking to each other and routines' results stay. While a Bot works, the line under the last message says
what kind of tool it's using ("Reading…", "Running a command…") or, between steps, the face and
word Hermes picked, such as "(¬‿¬) pondering…". A wait on the provider or the Bot's own reasoning
shows first.

Once a reply has run a few seconds, that line also says how long it has been going, such as
"Running a command… · 25s". It moves on every few seconds rather than ticking. In a room, each
Bot's "is replying…" line says the same, where the gateway says when its turn began. When the reply
is done, a quiet line under it says how many steps (tool calls) it took and how long, such as
"6 steps · 46s". Click it to see each step with its own time, and each stretch of thinking. Replies
that took under 5 seconds don't get one. Finished times come from what this device saw the reply do,
so a reply that was already running when you opened the chat, or that ran while the app was away
from the gateway, has none; its working line still says how long it has been going. The times are kept with the chat on this device; your other devices only have
the ones they saw. Only the Advanced view shows these lines.

A date such as "Yesterday 12:27 PM" sits above the first message and again after a new day starts
or an hour passes; older messages show their date, such as "Fri, Dec 18, 6:51 PM". Hover a message
on the Mac to see its time, or swipe left with two fingers on the trackpad to see every message's
time at the right while your fingers are down. On iPhone, drag the conversation to the left to see
every message's time beside it, or long-press a message.

### Bars above the message box

The goal, the queue, background work and notices sit in bars above the message box. On iPhone they
share one strip: the most important bar shows, and **+N** beside it shows the rest. Each keeps its
own buttons and ✕. First comes something waiting on you (the Bot asking you to its computer, an
answered side question), then the connection note, a paused Bot, running work (the queue, `/bg`
tasks, the goal, and in the Advanced view background commands) and last the notices (a plan limit, what you allowed in this
chat). The Mac shows them stacked. Opening a fold near the bottom of a chat scrolls it into sight.

A plan limit's notice says when the subscription a chat runs on is at 90% of a limit or past it.
In a chat it has **Switch Model**, and a click or tap on its words does the same: both open the
chat's models, as a failed reply's **Switch Model** does. It's left out while the chat isn't
connected. While a used-up limit's Bot is replying on a fallback model, the notice says so in place
of when it can reply again. A room's notice has none, since its Bots don't share one model.

On the Mac, a chat with messages you haven't read opens at the first of them, with the **NEW** line
near the top, so a long reply reads from its start. When everything new fits on the screen, or
there's nothing new, it opens at its newest message, as it always does on iPhone. It follows new
replies while you’re at the end.
Scroll up to read older messages without being pulled back down. A long chat opens on its latest
page; **Load earlier messages** at the top of what's built brings about 70 more. The round arrow button above the
message box takes you back to the newest message and follows replies again; it has a dot when something new
came in while you were away. When a Bot or someone in a room sent messages meanwhile, a blue pill
says how many instead: click it to go down to them, or click its × to keep reading where you are. Scrolling to the end, or sending a message, does the same; on the Mac, so does a message that waits to send until the chat is connected. On iPhone,
sending also puts the keyboard away; tap the message box to write again.

- **Drafts.** What you type and don't send stays in that chat's message box, with the messages
  you're replying to and what you said to them. Switch to another chat or a room, or quit the app,
  and it's there when you come back. Rooms keep theirs the same way. Drafts are kept on this device
  only, so your other devices don't show them, and signing out deletes them. Attached files aren't
  kept: they go when you leave the chat.
- **Attachments.** Use **+** or drag and drop, or on the Mac paste a copied image or file with ⌘V.
  On iPhone, pick from Photos, the camera or Files. Images up to 25 MB and other files up to
  50 MB. On the Mac you can drop a screenshot or screen recording straight from its thumbnail in
  the corner of the screen. A dropped or pasted file that can't be read or is too big says so under
  the box; if it was a thumbnail's, the app keeps a copy for a week, and **Show in Finder** shows
  it.
- **Long pastes.** Paste more than 3,000 characters or 40 lines and it goes in as a **Pasted
  text** attachment showing its first line and size, so the box stays yours to write in. The Bot
  still gets all of it. Click or tap the attachment to read or change the text, or **Put Back in
  Message** to have it inline; ⌘Z right after the paste does the same. Hermes's own desktop app
  sends long pastes the same way, so either app shows the other's as pasted text. Offline, or
  while a reply runs, pasted text alone goes as text instead, so it can wait to send or steer the
  reply. A paste into a message you're editing stays in it.
- **Scanning a document (iPhone).** **+ › Scan Document** opens the camera's document scanner.
  The pages go as one PDF, with **Scan text.txt** beside it: the words on them, read on your
  iPhone, so the Bot can read them without its own OCR. Remove either before sending if you don't
  want it. The camera asks for permission the first time. The Mac doesn't offer scanning.
- **Voice notes.** **+ › Record Voice Note** records you; tap Stop when you're done (or press
  Return), or ✕ to throw it away. A note stops by itself after 5 minutes. It waits in the box with
  its length while the Bot's own speech-to-text on Hermes writes down what you said, then goes,
  with anything you typed, when you send. The recording goes to the Bot as a file and the
  transcript as part of your message, since Hermes doesn't transcribe an audio file on its own. In
  the chat your note plays back with its length, and its transcript shows under it. If the gateway
  can't transcribe it, the note says why and goes as audio only. Your voice goes to your gateway,
  which may send it on to a paid service, as with gateway dictation. The microphone asks for
  permission the first time. This is separate from dictation, which turns what you say into text
  in the box. One note goes with a message, and only in a chat with one Bot.
- **Images from the Bot.** When a reply names an image (a screenshot, a chart, a generated
  picture), it shows inline. Two or more pictures that come together show as a pile: the first
  in front, the others behind it, and a count. Tap or click the pile to open those pictures. A
  reply that is only a pile has no bubble.
- **Mark up a picture before it goes.** A picture waiting in the message box has a pencil: draw
  on it, or pick **Pin** and tap to drop numbered pins, each with a short note. **Undo** takes back
  the last line or pin and **Clear** starts again; **Cancel** leaves the picture as it was. When you
  send, the marked-up picture goes with its notes as text ("Notes on screen.png: 1: this button is
  cut off; 2: …"), so the Bot reads what each pin means. This works in chats and rooms; the ⌥Space
  panel doesn't send files, so it has no mark-up.
- **Widgets.** A Bot can write a small web page, such as a chart or a calculator, that runs inside
  its message, as in Hermes's desktop app. Use it right there; it takes the chat's colours, light or
  dark. Links in it open in your browser. Bots in rooms know how to make them; Bot Chats show them
  too, but Bots there aren't told about them yet. In the ⌥Space panel a widget shows as a card:
  open the chat to use it. If its file can't be read, the card says why.
- **Widgets that answer back.** A button in a widget can ask the Bot to do something, such as clear
  old logs. That goes to the Bot without showing as your message, and the widget changes when the
  Bot has done it. If the Bot is still replying, it waits in the queue as "From a widget", where you
  can remove it. Offline, or on the dashboard while the Bot is replying, the widget is told it
  wasn't sent. Widgets in rooms can't send. A widget sends only when you tap it or press a key in
  it, so a page can't ask the Bot for things on its own.
- **Diagrams and maths.** A Mermaid code block shows as its diagram, with **Copy** and **Show
  Code** above it. Maths between `$…$` or `$$…$$` (or `\(…\)` and `\[…\]`) is typeset. The app
  fetches the drawing code (Mermaid or KaTeX) from the web the first time a reply needs it, then
  keeps it; until it has, or if the Bot's diagram or formula has a mistake, you see the block as
  the Bot wrote it. Maths in a list or a heading stays as written.
- **JSON.** A JSON code block has **Show Tree**: the same data as a tree whose objects and lists
  open and close with a click or tap. **Show Code** goes back.
- **Tables.** A table in a reply sits on a card of its own, between the words before and after it,
  on the Mac as wide as the message around it: a wider table scrolls sideways in its card, and
  **Expand** shows it all. On iPhone a wider table scrolls sideways as one piece, first column
  included. Long cells wrap; on the Mac a word is never broken: if a table's words don't fit, it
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
  your address). Tap it to open the post. Turn them off in Settings › General with **Show posts
  from X**. Other links show only in the reply's words.
- **Pull requests and issues.** On the Mac a GitHub pull request reads as its number with an icon
  coloured by its state, such as **#128** in purple once merged or green while open, and a Linear
  issue as **ENG-42**. Hold the pointer over it for its state, title and repository. Hermes 1.0
  looks it up with the Bot's own GitHub or Linear access, so the app needs no sign-in. In a room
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
- **Viewing files.** Click a PDF or a Markdown file (`.md`) in a chat or room, whether a Bot sent
  it, named it in its reply or you attached it, to read it beside the conversation. On the Mac it
  opens on the right, where the profile opens, and you can drag its edge to make it wider; on
  iPhone it opens as its own page. Share it, or on the Mac save it, from the buttons at the top.
  Opening the profile closes the file, and opening a file closes the profile. Other kinds of file
  can be shared but not viewed.
- **Audio and video.** Voice replies (Hermes's text to speech), audio files and videos play in the
  chat or room, one at a time; leaving the chat stops them. A voice memo has its waveform, a speed
  button and, when Hermes sent the words it spoke, **Show Transcript**. A video plays in place;
  use its full-screen button for more room. **…** shares the file, or saves it on the Mac. The
  app downloads each file before it plays and deletes the copies when you sign out or quit; a file
  that isn't downloaded yet while you're offline says so. Types this device can't play (such as
  WebM) can still be shared.
- **While the Bot works.** It says what it's doing: reading, running a command, waiting on its
  provider or summarising the chat, with how long it has been at it. On the Mac that's the line
  under the Bot's name at the top of the chat, and anything the Bot says as it thinks shows in the
  conversation as part of its reply; on iPhone it's the line under your message. In the Advanced view, if it
  keeps a to-do list or hands work to helpers, a line such as "2 of 5 done" or "2 helpers working" shows that; click it to
  see each one. A helper left working in the background stays listed after the reply until it
  finishes, and the Bot's row in the list says how many helpers are working.
- **Watch, steer or stop a helper.** Each working helper shows what it was asked, how long it has
  run, the model it runs on and its latest step. Click it to see what it has written lately, tell
  it something ("only look at the last hour"), or **Stop** it: the other helpers and the reply go
  on. It reads your message once its current step is done. Helpers a reply left finished stay in
  its line, each with how it ended and how long it took. A gateway on an older Hermes shows the
  helpers without these controls, and rooms don't show members' helpers.
- **See the branches a chat works in.** In the Advanced view, when a Bot and its helpers work in
  separate git checkouts, "2 branches" shows above the message box (Hermes 1.0 and later). Click it for each
  branch, its repo and who works there: the chat itself or a helper, by what it was asked.
  **Copy Branch Name** copies it, to check it out elsewhere. The folders are on the Hermes
  machine, so they can't be opened from the app. A detached checkout says "Detached". Rooms
  don't show branches.
- **Stop and steer.** While a reply runs, the send button becomes Stop, and ⌘. stops it even once
  you've started typing (on the Mac it's also View ▸ Stop Reply). On the Mac, Stop stays in the
  box's corner while you type, with the mic, Queue and Send beside it. Or just send another
  message: it steers the running turn instead of waiting for it.
- **Queue a message for later.** To have a message wait instead, type it while a reply runs and
  choose **Queue** beside Send (on the Mac, ⌥Return). It's sent as a message of its own when the
  reply ends, and several go one after another, in order. Queued messages wait above the message
  box, each with **Edit** (back into the box, to change and queue or send again), **Send Now**
  (steers the reply that's running) and **Remove**. Your gateway keeps the queue, so it goes out
  with the app closed or offline, and the official Hermes app shows the same one. An approval or a
  question holds the reply, and the queue behind it, until you answer.
  **Stop** stops the reply and holds what's queued, so the next message doesn't start by itself.
  On Hermes 1.0 Hermes holds them itself: they show under "Queued. These go with your next message." until you choose
  **Resume** or send a new message, which lets them go first and waits behind them. You can still
  edit or remove one. On older Hermes, held messages stay on this device, through a relaunch too,
  until you choose **Resume** (they go in order again), send one now or remove it. A message your
  gateway couldn't take is held the same way. Stop ends the reply only: helpers working in the
  background and commands the Bot left running carry on, each with its own Stop. If Stop can't
  reach Hermes, a line over the message box says so, with **Retry**. Commands run when you send them. A message with files can't steer a reply, so while
  one runs it can only be queued: its files upload, then wait with it. **Send Now** works for it
  once nothing runs, and **Edit** puts the files back in the box until you quit the app. The queue
  needs the gateway's Webapp; on the older dashboard there's no Queue button, a message steers, and
  files wait for the reply to end. Rooms and the ⌥Space panel don't queue.
- **Give a Bot a goal.** Send `/goal` and what you want, such as `/goal Free 20 GB on db-1 without
  touching the backups`, and the Bot keeps working on it by itself: after each reply Hermes checks
  whether the goal is done, and if not sends the Bot on to the next step. The goal shows in one
  line above the message box with how many turns it has used of those it's allowed (20 unless
  your gateway says otherwise). Tap the line for the whole goal, what Hermes made of the last
  reply, and anything added with `/subgoal`. Your gateway keeps the goal, so it carries on with the
  app closed, and shows the same on your other devices and in the official app.
  **Stop Goal** on that line stops the goal and the reply that's running. It's a different button
  from the message box's Stop (⌘.), which ends one reply: Hermes then judges what the reply got to
  and sends the Bot on, and a line in the chat says so. A goal also stops by itself when it runs
  out of turns or when Hermes finds it can't go on, and the line says which and why; you get a
  notification when a goal ends without you, if the app is connected. **Continue** carries on with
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
  **More Reactions** on the Mac) has the full set. Reply quotes the message above the box; on iPhone you can
  also swipe a message to the right to reply to it. On the Mac, a two-finger
  swipe to the right on a message does the same. To copy part of a
  message, drag across its text on the Mac, across paragraphs, headings and list items alike; on
  iPhone, long-press it, choose **Select Text**, and select what you want in the sheet that opens.
  With VoiceOver, each message starts with who wrote it, and these are in its actions.
  A Bot can react too, when it's allowed to (the official app's Appearance settings). Its reaction
  shows as soon as it's made, beside yours under the message; yours is outlined. Hovering it on the
  Mac says whose it is, and VoiceOver reads "Atlas reacted 👍" or "You reacted 👍". A reaction
  never sends a notification.
- **Cards from plugins.** On Hermes 0.23.6 or later, a plugin on your gateway can post a card into
  a chat, such as a pull request's checks finishing. It shows as a quiet card with the plugin's
  name over its words, and nothing on it does anything: it's a note, and the Bot doesn't reply to
  it. A card doesn't notify you or mark the chat unread. In the official app a plugin can draw its
  own card; here you see its words. Rooms have no cards or reactions.
- **Read aloud.** A Bot's message has **Read Aloud** in the same places: **…** beside it or a
  right-click on the Mac, a long-press on iPhone, and its VoiceOver actions. The app reads the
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
  or is copied; a phone number is called, messaged or copied on iPhone, and called with FaceTime
  or copied on the Mac; a file path is copied as written. Paths usually name files on your
  gateway's machine; Show in Finder appears only for a file the Mac app is allowed to read, which
  in practice means system folders, not your own. Nothing in code is underlined. With VoiceOver they're in the message's actions.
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

  What's removed can't be brought back, so the app asks first when more than the last exchange
  would go, or when the Bot ran commands or changed files in what would go. Going back changes
  the conversation only: files the Bot changed, commands it ran and messages it sent stay as they
  are, and the Bot may do them again. All three wait for a reply to end and need the gateway, and
  are greyed out with the reason otherwise. Rooms don't have them: there, **Try Again** on a reply
  that stopped partway is the way to ask again.
- **When a reply fails.** A card takes the place of the error and says what happened, with one
  button for what to do next:
  - **Sign In Again** when the Bot's sign-in to its provider has ended, or **Update Key** when the
    provider turned down its key. These open the Model page ([Settings › Gateway](#settings--gateway)) over the chat (Update
    Key only for your main Bot, since other Bots keep their own copy of a key). Where the app
    can't, such as in the quick message panel or on an older Hermes, they open Hermes's settings
    on your gateway in the browser; on a gateway without the Webapp the card says where instead
    and offers Try Again.
  - **Set Up Model** when Hermes has no provider it can use. It opens the Model page too.
  - **Add Credit** when the provider is out of credit and Hermes knows its billing page, or
    **Switch Model** when it doesn't, when the model is gone, or when the chat has grown too long
    for it.
  - **Continue When the Limit Resets**, when a usage limit is used up and the provider said when
    it lifts. Your message goes again by itself then, from this device while the app is running
    (a phone that's asleep sends it once it wakes); the card shows the time, with **Cancel**.
  - **Carry On** when a reply stopped partway: it sends "continue", which is how Hermes picks up
    where it left off. It's also under **Stopped** when you stop a reply that had said something.
  - **Try Again** for the rest: it sends your message again, taking the failed one back first
    when Hermes kept it, so it isn't in the chat twice.

  ✕ hides the card and leaves the error line. Sending anything else moves on too. A Bot you aren't
  looking at alerts you when its reply fails. An older gateway gives no reason, so the card shows
  Hermes's words with Try Again.
- **Lost in a gateway restart.** If the gateway stopped while the Bot was working on a message,
  Hermes can't tell whether it finished and won't run it again, and messages queued behind it wait.
  A card shows the message with **Discard**, which lets it go so the queue moves on. Send it again
  yourself if you still want an answer. Gateways on the dashboard don't report these.
- If Hermes closes a chat's live session on the gateway (to free it up, say), the chat says so
  and reconnects by itself. Nothing you sent is lost, though a reply that was running may have
  stopped.

### Exporting a chat

**Export Chat** saves a Bot's chat as a file: on iPhone it's in the chat's **…** menu, and on the
Mac in **File › Export Chat** (⇧⌘E). Choose **Markdown**, a **Web Page (HTML)** or **JSON**. Hermes
writes the file, so it looks as Hermes's own `/save` makes it. **Hide secrets**, on for each export, has
Hermes mask the keys, tokens and passwords it recognises; read the file before you share it, since it
can miss some. The Mac then asks where to save; iPhone opens the share sheet, with **Save to Files**.

Exporting needs the gateway connected, and its own listener (the Webapp): a gateway still on the
dashboard can't export, so the item isn't there. A reply still being written isn't in the file yet.
Rooms can't be exported.

### One chat with each Bot

Each Bot has one chat, and it carries on: there's no way to start it over in Usual Bot. The Bot's
memory, skills and routines keep what it learns between conversations. If the Bot's chat is archived
in Hermes's own app, Usual Bot doesn't follow it; you'll need to sort that out in Hermes.

### Finding your way through a long chat

These work the same in a chat and a room.

- **Find.** ⌘F on the Mac, or **Find in Chat** in the **…** menu at the top right on iPhone (**Find
  in Room** in a room), opens a find bar under the name. Type two letters or more: Find looks for
  what you typed as one phrase, as Safari does, ignoring case and accents, and it can start or end
  inside a word. Each message holding it gets a yellow mark in the margin, and the bar counts those
  messages ("1 of 12"). The phrase itself is marked too: in bright yellow everywhere it appears in
  the message shown, and in a paler yellow in the others. It finds the words as they show in the
  message, so what you typed in your own message is found as you typed it, and a phrase runs over
  a line break but not from one paragraph, list item or table cell into the next. It starts at the
  newest, and shows it once you pause typing if it's on screen or near; one further up waits for
  Return. Return or ⌘G goes further back, Shift-Return or ⇧⌘G forward, and the arrows in the bar do
  the same; the message shown is outlined for a moment. Escape or **Done** closes it and clears the
  marks. It looks in what you and the Bots wrote, as search does, including a routine's result
  while routine results are shown and the words around maths (not the formulas), and not in tool
  lines, command output or a reply's quote. In a long chat the bar says "Searching…" for a moment
  the first time. To search all your chats at once, use ⌘K (or
  search on iPhone).
- **Days and your messages.** On the Mac, with **Show an outline beside long chats** on in Settings ›
  General › Labs (it's off at first: in a long chat its marks crowd together), and when the window
  leaves room beside the messages, a slim rail at the conversation's right marks where each day starts (a line) and each message of yours
  (a dot). Point at one to see the day or your words, and click to go there. On iPhone, **Go To**
  in the **…** menu lists the days and your messages in each; tap one to go there.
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
  find bar says so, the Mac's rail (when it's on) shows **⋮** at its top, and Go To says so too. A quote or pin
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
Atlas". Click the line to see Atlas's message, each step and the reply. You can still stop it, and
anything you type waits until it's done. If it needs your OK or has a question, the card shows and
notifies you as usual.

With the Usual Bot plugin installed, a Bot answering another Bot is also told that its reply goes
back to that Bot, so it writes to it rather than to you.

## Approvals and questions

When a Bot wants to do something that needs your OK, such as running a command, a card appears
in the chat with what it wants to run and why:

| Button | What it does |
| --- | --- |
| **Allow Once** | Runs it this time only. |
| **Allow in This Chat** | Allows commands like this one in this chat. |
| **Always Allow** | Adds it to the Bot's permanent allow list. |
| **Don't Allow** | Skips it; the Bot is told and carries on. |

Allow Once is filled in, as the choice to make when in doubt. Don't Allow sits beside it. In the
Advanced view the card shows the command, and the wider allows sit apart, with what they cover
under the buttons; on the Mac pointing at Allow Once or Don't Allow says what it does. The Simple view says what the
command does instead, keeps the command behind **Show Command**, and puts the wider allows in
**More** (see [Simple and Advanced](#simple-and-advanced)).

On the Mac, while a card waits and the message box is empty, **Return** or **1** allows once and
**2** denies. The wider allows have no key, so a slip never allows more than this once. The buttons
show their keys, and the message box says **Answer the card above** while a card waits (on iPhone
too). With anything typed in the box, or while you're composing text with an input method, Return
and the numbers go to your message as usual. When several cards wait, the keys answer the oldest.

After **Allow in This Chat**, a line above the message box says what you allowed (Advanced view), such as
**Allowed in this chat: “docker system df” and commands like it**. Click or tap it for **What
You've Allowed**, which is also in the chat's **…** menu on iPhone, under **View › What You've
Allowed** on the Mac, and on the Bot's profile as **Allowed**. It lists:

- **In this chat:** what you allowed for this chat. Hermes keeps these until the chat is summarised
  or the gateway restarts, and can't take one back sooner, so there's no Turn off. **✕** on the line
  only hides it; **Show Above the Message Box** brings it back. The list is gone after the app
  quits, though Hermes may still allow those commands until then.
- **Always allowed:** the Bot's Always Allow rules, which hold in every chat, room and routine, each
  with what it covers. **Remove** asks first, then takes the rule out of the Bot's settings on the
  gateway, so the Bot asks again. Removing never allows anything new. If the gateway can't show
  them, they're in `command_allowlist` in the Bot's `config.yaml`.

Answered cards don't stay in the chat. In the Advanced view each turn's answers fold into one quiet line, such as
**Allowed 2 commands · Denied 1**, which opens to show each command and what you chose.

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
the menu bar on the Mac, and in the widgets, so you can answer without opening the chat. A card stays where it appeared: a message you send while it waits, and
the reply, come after it.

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
  <img src="../screenshots/iphone-vault.png" width="240" alt="A Bot's Vault tab on iPhone, with saved logins, a card, an address and password managers">
  <img src="../screenshots/iphone-secret.png" width="240" alt="A card in a chat on iPhone asking for a secret in a masked field">
</p>

![Cards on the Mac asking for a one-time code and a sudo password, with a warning about plain http](../screenshots/mac-masked-prompts.png)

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
chat shows "You asked Hermes to restart." rather than your message, since nothing goes to the Bot. Your chats reconnect when Hermes is back, and the chat says so. If the same Hermes is
still running afterwards, it says Hermes didn't restart; if Hermes isn't back within two minutes,
it says so. Sent any other way, such as from a Shortcut, Hermes doesn't run it. When your main Bot installs or updates a plugin for you, it asks you to send `/restart`
at the end: a Bot can't restart the Hermes it runs on.

## Side questions and background tasks

- **`/btw <question>`** asks about the conversation without interrupting the Bot. The answer
  appears in a card above the message box; close it when you're done. It isn't added to the chat.
- **`/bg <task>`** (or `/background`) has the Bot do the task separately, in the background, while
  you keep chatting. A bar above the message box shows what's running; when a task finishes, its
  result joins the chat and you get a notification if the app isn't in front. If you quit the app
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
- **Context** shows how full the conversation's context window is, with the chat's totals. After
  the gateway restarts, Hermes doesn't know it again until the Bot's next reply, so it shows the
  last figure this device saw. The Simple view calls it **Chat memory** and says only how full it
  is, with **Make Room** (Compress) once it's nearly full.
  **Compress** summarises older messages to free space; it stands out once the context is 70%
  full, and waits while the Bot is replying. A note in the chat says what it did. On iPhone, tap
  **Context** to see the numbers and **Compress Chat**.

## Dictation and voice calls

- **Dictation.** Tap the mic beside Send and speak; your words go after anything already in the
  box. On the Mac the mic stays in the box when there's a draft; **Dictate** is also in the **+**
  menu, and ⌘D starts it too. On iPhone the keyboard goes down, and your words appear as you talk, recognised on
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
- **Hold to talk (iPhone).** Hold the mic instead of tapping it: it listens while you hold, and
  sends what it heard when you let go, in chats and rooms alike. The bar says **Let go to send.
  Slide away to cancel.** Slide your finger away and it says **Let go to cancel**; slide back to
  send. During the hold the bar shows your voice and the held button, not ✕ and Send. The keyboard
  stays as it was: up if you were typing, down if it was down, and the mic stays under your finger.
  With VoiceOver, the mic's **Talk, then send** action starts it, and activating the button again
  sends.
- **Push to talk (Mac).** In **Settings › General › Push to Talk**, choose a key to hold: Right ⌥,
  Right ⌘, Right ⌃ or Fn. Hold it in any app and talk; a pill near the bottom of the screen shows
  who's listening and your words so far, with a red dot while the microphone is on. Let go to send.
  Esc, another key or a click while it's held cancels, so the key still works in shortcuts, and a
  quick tap does nothing (Right ⌥ waits a little longer, since it's often held before a letter).
  It doesn't start while a password field has the keyboard, during a call, or while you dictate
  in a message box. It sends to the Bot or room you last used in the ⌥Space panel, or the one you
  pick under **Send to**; if that one is gone, it says so instead of sending to another. Each
  gateway keeps its own pick. The first hold asks for the microphone and sends nothing. The reply arrives as usual, in the chat, the ⌥Space panel and a
  notification; turn on **Read Bot replies aloud** to hear it. Choosing a key asks for **Input
  Monitoring**, which lets Usual Bot notice the key while you're in other apps; if it's off,
  Settings says so with a button to open it in System Settings. Push to talk hears you the way
  dictation does, on the device or through the gateway.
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
- **Voice calls.** On iPhone, tap the waveform button to call the Bot. On the Mac, click
  the Bot's name and choose **Call**, or right-click the name and choose **Voice Call**. It hears you, answers aloud as it writes, and stops when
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

  The gear in the call opens its settings. Speed is a slider you can drag while the Bot talks, in steps of 0.25× from 0.75× to 2×. Engine is last. A GPT-Live voice sets its own pace, so that call shows **This voice sets its own pace** instead of the slider.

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

Usual Bot's plugin runs on your gateway. It sends notifications to your devices, lets you watch a
Bot's browser, opens a shell for a Bot's terminal, and tells your Bots, in the chats you open in Usual Bot, that you're talking through
Usual Bot, how to write in a chat (short messages with the answer first, unless a Bot's own
instructions say otherwise) and what shows there: Markdown, files and widgets. It tells them
nothing about you or your device, and does nothing for chats in your other apps. Rooms get only
the reminder to write like a chat.

### The Plugins sheet (Mac)

**Plugins**, in the Usual Bot menu, is one card with three rows: the Usual Bot plugin, Bot's
Browser and Bot's Computer. Each says where it stands and has at most one button. **Check Again**
looks again; **Done** closes it. When a Usual Bot plugin update is waiting, **Needs You** in the sidebar lists
it quietly, below the counted rows.

- **Usual Bot plugin** shows Installed, Update available, Older version, Not installed, or the
  error Hermes gave. **Install** or **Update** asks once, then has Hermes install one copy, in
  your main Bot, from Usual Bot's GitHub, and links each other Bot, hidden ones included, to it,
  so an update changes that one copy. A Bot with a different plugin of the same name keeps it. An
  older plugin can't link yet, so the first install gives each Bot its own copy, and the next
  update turns those into links; when that happens, the row says each Bot has its own copy. Hermes checks plugins first and marks this one "caution",
  because it reads your browser's version and its notifications mention sudo; agreeing accepts
  that. A Bot you make in Usual Bot is linked to it too. Afterwards the row says **Updated.
  Restart Hermes to finish.** (or Installed), with **Restart**, until Hermes has restarted, even
  when Hermes says it loaded the plugin already. Restart asks first, saying how many replies still
  running it stops.
  A Hermes that can't be restarted from the app says to restart it where it runs. If the install fails, the row shows Hermes's error and **Ask Hermes**,
  which asks your main Bot to install the plugin and check it loaded.
- **Bot's Browser** shows which Bots browse signed in as you. See [A Bot's browser](#a-bots-browser).
- **Bot's Computer** shows whether your Hermes can give a Bot a computer. See
  [A Bot's computer](#a-bots-computer).

The plugin replaces the two older ones, `usual-push` and `usual-browser`, and keeps your devices.
[Settings › Gateway](#settings--gateway) offers **Fix** or **Update** on Mac and iPhone: each puts a
message in your main Bot's box, for you to send. The Plugins sheet is what installs.

## Needs You (Mac)

The round button beside the gateway's capsule, at the bottom of the sidebar, lists what needs you
on the gateway in use, with a yellow count of the rows: a Hermes update, the Usual Bot plugin
missing or off in one or more Bots, the plugin broken in the main Bot, a restart owed, config
problems, other plugins' updates, and, when Hermes answers only this Mac, **iPhone can't connect**.
A row whose update or install is already running from Settings › Gateway leaves the list until
it's done. Below a line, in grey and not counted, it offers **Usual Bot plugin** with
**Update** when the main Bot's copy is older than this app's, and **Set up** for Bot's Browser when
no Bot browses signed in as you. With nothing there it says "Nothing needs you."; offline it can't
check, and says so.

**No plugin in Ops** (or **No plugin in 2 Bots**) means those Bots lack the plugin or have it off.
**No Usual Bot plugin** means the main Bot lacks it. **Plugin broken** means the plugin is
on in the main Bot but its settings page answers with an error. Hover a missing or broken row to
see the Bots' names; hover **Usual Bot plugin** to see which version is installed. **Restart to finish** asks first, then Usual Bot restarts Hermes.

**Update**, **Fix** and **Set up** don't change anything themselves. Each puts a message in your
main Bot's message box, after anything you'd typed, and opens its chat, for you to read, change and
send. An update or install asks the Bot to finish, then ask you to send `/restart`. Pressing it
again doesn't add the message twice. The row stays until what it says changes. With no main Bot in
the sidebar, Ask Hermes opens on the message instead. **iPhone can't connect** links to
[how to reach Hermes from your iPhone](#reach-hermes-from-your-iphone). On iPhone the same rows
are in Settings › Gateway › Worth doing, and **Fix** drafts the same way.

## Ask Hermes

For setup Usual Bot has no screen for, **Ask Hermes** writes a message to your main Bot (the
gateway's own Bot, `default`), which does the work in its chat. It's in Settings › Gateway, and on
the Mac in the Usual Bot menu too.

Pick what you want from the list: connect email or a calendar, add a skill, set up voice replies,
back up Hermes, connect Discord, Slack or Signal, or "Something isn't working". The message shows
before it goes, and you can change it. Every message asks the Bot to explain its plan and ask before
changing anything. Commands it runs still ask for your approval. With the Usual Bot plugin, a Bot
asks for keys and passwords in a private card, never in the chat; without it, the message tells the
Bot not to ask for them there, and the sheet offers to install the plugin. **Send** puts the message in your main Bot's chat and opens it.

Your main Bot can change Hermes only when its commands run on the gateway's computer. If they run
in a sandbox (Docker, SSH, Modal and others), Ask Hermes says so and gives the `hermes` command to
run on the gateway's computer instead, with **Copy**. If your main Bot is hidden, **Show** puts it
back; if it's paused, messages still reach it, and **Resume** is there.

## A Bot's computer

Some Bots have a computer of their own: a Linux desktop Hermes runs for the Bot's profile,
where it browses and uses apps. When a Bot has one, a **Computer** button (a
display) opens it: on the Mac, click the Bot's name and it's at the top of the profile; on iPhone
it's at the top right of the chat, beside **…**. A green dot on it means the Bot is using the
computer right now.

- **Watch.** The Mac opens the screen in a window of its own, so you can keep chatting; iPhone shows
  it full screen, and you pinch to zoom. The bar at the top says who's in control.
- **Take Over** gives you the mouse and keyboard; the Bot waits until you hand it back. On the
  Mac, ⌘ works as Control on the Bot's computer (⌘C copies there), while ⌘Q and ⌘W stay with
  Usual Bot. On iPhone, tap to click, touch and hold to right-click, drag to drag, use two fingers
  to scroll, and the keyboard button to type.
- **Hand Back** returns control. Closing the window hands it back too. If the connection drops while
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
or when the Bot's terminal runs in a Docker or SSH sandbox whose image has them. Set that up in
Hermes; Usual Bot only shows it. On the Mac, **Plugins** sums it up across your Bots: On or
Ready (naming the Bots when it's one or two), Not installed, or Not on this gateway. When your
Hermes could run one but hasn't the desktop installed, **Set Up** asks your main Bot to install
it and check it works. Rooms have no Computer button: open the Bot's own chat.

## A Bot's browser

A Bot can browse with a copy of your own browser profile, signed in where you are, in a browser
that runs out of sight on your gateway (Hermes' `browser.use_real_profile`). With the
[Usual Bot plugin](../../Integrations/usual-bot/README.md) on your gateway, there's
a **Browser** button (a globe) beside **Computer**, with a green dot while the Bot is browsing.

On the Mac, **Plugins** in the Usual Bot menu helps set it up. Its Bot's
Browser row says Off, the Bots that browse signed in as you (by name for one or two), or "Needs
the plugin". **Set Up** asks "Who can browse signed in as you?" and lists every Bot, with the ones
that do now checked and marked On. They get your browser's sign-ins, so check only Bots you trust
with them. **Ask Hermes** writes your main Bot a message to turn it on for the Bots you added and
off for the ones you cleared; you read it before it goes. The message gives the goal, not
commands: the main Bot works out what your Hermes needs (Hermes's `browser.use_real_profile`,
for each Bot's profile, with the browser running headless), does it, checks it works, and asks
you first if it needs you, such as closing your browser. It restarts Hermes last, which drops
the chat for a moment. If its terminal runs in a sandbox that can't reach Hermes, it stops and
says so.

- **Watch.** The Mac opens the page in a window of its own; iPhone shows it full screen, and you
  pinch to zoom. The bar shows the open tab's title and address, and the view follows the tab the
  Bot is on.
- Watching is all you can do for now: the page doesn't take clicks or typing.
- When the Bot's browser isn't open, the view says so and picks the page up as soon as the Bot
  browses again.
- **Picture.** Settings › General › Watching a Bot's browser sets how the page reaches this device, for every
  Bot: **Picture quality** (Data Saver, Standard or Best, which is lossless) and **Pixel density**
  (2× is sharper on Retina screens and uses about four times the data). Neither changes the Bot's
  browser or the screenshots it takes.

## A Bot's terminal (Mac)

In the Advanced view, every Bot's profile on the Mac has a **Terminal** button (a terminal window)
beside **Browser** and **Computer**, with a green dot while the Bot is running a command. It and ⌘J
(**View › Show Terminal**) open a drawer along the bottom of the chat, under the message box, so
you can keep chatting. ⌘J, the button or **Hide** puts it away. Drag its top edge to make it
taller. It stays open as you move between Bots, and remembers its height and tab.

- **Shell** opens a shell on your gateway's computer, as the gateway's user, in the folder the Bot
  runs its commands in, with `HERMES_HOME` set to the Bot's profile. Click it and type: Control
  keys, arrows and Tab work as in Terminal, ⌘V pastes, and ⌘ shortcuts stay Usual Bot's.
  Right-click to copy everything shown. It's a shell for typing commands; full-screen programs such
  as `vim`, `top` and `less` don't draw properly in it. Hiding the drawer or opening another chat
  leaves the shell running. Typing `exit` ends it, and **New Shell** starts another. If the
  connection drops, the gateway stops what ran in it. Commands you type here don't go to the Bot
  and cost nothing.
- **The Bot's Commands** lists the commands the Bot ran in this chat, with what they printed and how
  they ended. A chat opened again later shows the commands without their output, because Hermes
  doesn't keep it.

The shell needs the [Usual Bot plugin](../../Integrations/usual-bot/README.md) 0.10.0 or later on
your gateway. A Bot whose commands run in a Docker, SSH or other sandbox has no shell here, because
its commands run somewhere else; its Commands tab still works. Rooms have no terminal: open the
Bot's own chat.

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
  answers with; on iPhone, so does flicking the room to the left. Click a member there (tap it on
  iPhone) to open its own chat.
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

- **Files.** Attach files and pictures as in a chat: the paperclip, paste or drop them. Up to 8
  go with a message, each up to 15 MB and 25 MB in all. Every Bot in the room gets them. Pictures
  show in the conversation; click one, or a file, to open it, share it or save it on the Mac. This
  needs Hermes 0.22.7 or later on the gateway; on an older one rooms are text only. A long paste
  goes as a file and a document scan as a PDF, as in a chat. Voice notes are for chats with one
  Bot: a room has no one Bot to transcribe them. The ⌥Space panel sends text, long pastes and
  pictures from the screen only.

On a gateway with Hermes 0.23.3 or later a room updates as soon as something happens in it. On an
older one the app checks for news every few seconds while you have the room open.

A room's links, the files sent in it and the files its Bots name in their replies are in the
Library. Rooms can't be exported: Hermes keeps a room as a log, not a chat it can render.

## A Bot's profile: routines, skills, apps, vault, allowed, phone and machine

Click the Bot's name at the top of the chat (⌘I) to open its profile beside the chat. On iPhone,
tap the name, **…** › **View Profile**, or flick the chat to the left. On the Mac it starts with
buttons for a **Call**, **Find**, and the Bot's **Computer**, **Browser** and **Terminal** where it
has them; right-click the name for the same in a menu. The profile shows this
chat's settings, a row for each part below showing at a glance how many are on, and **Next Up**,
the Bot's two soonest routines with their switches. A row opens its page; on the Mac, the back
button (or Esc, or ⌘[) returns to the profile.

- **Routines** are the Bot's scheduled jobs. Each shows when it runs, whether it's on, and why the
  last run failed or didn't start if it did. The switch pauses or resumes one. Times are this
  device's; a routine set up elsewhere may keep the gateway's clock, and then its times name that
  clock, like "8:00 AM UTC".
  - **New Routine** (the **+** beside Scheduled) asks for a name, what to do, when, and where results go. **When** offers every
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
    uses a turn. The result shows in the chat as a message under "From the routine" and its name,
    with Show All under a long one; your notification comes from the Bot's reply. Turn off
    **Show routine results in full** in Settings › General to fold each one into a line you click
    to read. What opens sits where a reply from that Bot sits, and takes the same width. If the Bot
    chooses not to reply, the result itself counts as unread. **Past runs only** posts nothing.
    The messaging apps Hermes has connected, such as Telegram, are listed too, when each has a home
    channel to post in. A routine set up in Hermes to send somewhere else keeps going there unless
    you change it. Rooms aren't offered: Hermes doesn't list them as a place for results.
  - Open a routine to **Edit** it, **Run Now**, **Delete** it, or read its **Runs**. On the Mac it
    opens in the profile in place of the list, and the back button returns to the list; on iPhone
    it opens as a sheet. Run Now can take a few minutes; you can close it and keep going, and the
    routine shows when it's done, or that Hermes stopped it before it started and why. Running a
    paused routine turns it back on.
  - **Stop** shows while a run is going, whether you started it or its time came, on a gateway
    with Hermes 0.22.6 or later. It ends that run only: the routine runs again at its next time.
  - **Runs** starts with the next run, then each past one: how it went in a sentence, when, and
    how long it took. A run that failed or didn't start is red. A run opens to what the Bot said;
    one that only ran a script shows the start of what it printed.
  - You can still ask the Bot in the chat, for example "every Monday at 9, check our dependencies".
- **Every Bot's routines** are in one place on the Mac: **Routines** in the Mac sidebar capsule's menu (or
  Go › Routines, ⇧⌘R) opens a Routines window. They aren't on iPhone. **List** groups them by Bot, the soonest to run first, and says at the top when any went
  wrong last time. **Week** shows the next seven days, each with the routines that run on it and
  when; one that runs often shows how many times. A routine opens in a panel beside the
  list, and **+** beside a Bot's name starts a new one for it.
- **The Inbox** sits beside List and Week, on a gateway with Hermes 0.23.6 or later. It holds the
  results of routines set to send to the Inbox, every Bot's, newest first: the routine, its Bot,
  when it ran and how it went in a line, unread in bold. The Routines window's Inbox shows how many are
  unread. Opening a result marks it read on every device; **Mark as Unread** is in its menu. **Reply** under a result carries that run on as a chat with its Bot, as
  Hermes's own app does: the reply and the Bot's answer show there, not in the Bot's chat. A result
  still running can't be replied to until it ends. While the app is open, a new result notifies
  you. On the Mac the notification opens the Inbox; on iPhone it opens that Bot's chat. With the app closed, results don't notify yet.
- **Skills** lists what the Bot can do, with switches to turn skills on and off.
- **Apps** are the Bot's MCP servers, which give it tools from other services. See
  [Apps](#apps) below.
- **Vault** lists what the Bot can sign in with; see
  [Approvals and questions](#approvals-and-questions).
- **Allowed** is what the Bot may do without asking: what you allowed in this chat, and its
  Always-allow rules, each with **Remove**. See [Approvals and questions](#approvals-and-questions).
- **Phone** (iPhone only) lets the Bot use this iPhone. See [Phone access](#phone-access) below.
- **Machine** shows the Bot's model and provider, and the gateway's address, Hermes version,
  connection status and who you're signed in as. On the Mac, when the official Hermes app is
  installed, **Open Hermes for More Settings** opens it.

### Phone access

A Bot can read your calendar, add events, read and complete reminders, look up a contact or ask
where you are, through this iPhone. Each Bot has its own switches on its profile's **Phone** page:

- **Calendar:** **Read Events** and **Add Events**, and **Calendars**, which of the iPhone's
  calendars it sees and adds to (all of them to start with).
- **Reminders:** **Read Reminders**, and **Add and Complete**, which also lets it edit one or move
  it to another list.
- **Contacts:** **Look Up Contacts** searches by name, email address or phone number and gives the
  Bot that person's phone numbers, email addresses, birthday and address. There's no way for it to
  list your whole address book.
- **Location:** **Current Location**, only while Usual Bot is open on the iPhone.

Switching one on asks you first; the first time for each kind, iOS asks too. If you said no to
iOS, the switch stays off and **Open Settings** takes you to Usual Bot's page in the iPhone's
Settings. Switching off takes effect at once: anything the Bot asked for that hadn't been answered
is cancelled. What the Bot reads goes into the chat and to its model provider, like anything else
it reads. Settings › Privacy lists the Bots that use the iPhone, with **Turn Off for All**.

How it works: your Bots ask through Hermes Mobile, the phone connector Hermes installs on every
Bot from 0.23.6. Usual Bot is the phone that answers. When a Bot asks, Hermes wakes the iPhone with
a silent notification (with the Usual Bot plugin 0.20.0 or later), and Usual Bot answers in the
background. It also answers whenever you open the app, and at once while you watch the chat. If
iOS doesn't wake the app in time, the Bot hears its answer is pending and gets it a little later.
A gateway without Hermes Mobile says **Needs Hermes 0.23.6 or later**, with **Ask Hermes** to have
the main Bot turn it on.

- Hermes's own text for these tools tells the Bot to send you to "Hermes Agent Settings → Device
  Access". In Usual Bot that's the Bot's **Phone** page.
- Not yet: Health, alarms and timers, and the Mac. The Mac has no Phone page; set it up on the
  iPhone.

### Apps

The Apps tab lists the Bot's MCP servers with where each runs: a web address or a program on the
gateway's machine. The switch turns one on or off. One marked Plugin comes with a Hermes plugin and
can't be changed here.

- **See its tools.** Click an app. Usual Bot connects to it from the gateway and lists its tools.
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
  in your browser; sign in there and come back. The sheet updates on its own. The provider sends your
  browser back to the gateway, so the gateway's address must open in this device's browser.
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
there even if you disable its shortcut. Quit the app from the menu bar item.

While anything waits on you, the menu bar item shows how many, and its menu lists them at the top.
An approval opens to its command (in the Simple view, what it does), **Allow Once** and **Don't
Allow**; a room's reply that stopped, to
**Try Again**; each can open its chat, and the rest open it when you choose them. Offline, only
opening works.

## Widgets

Add the **Waiting on you** widget to the Home Screen or Lock Screen on iPhone, or to the desktop
or Notification Center on the Mac. It lists which Bots and rooms wait on you, then which are
working, each with its avatar; tap one to open its chat. The small and Lock Screen widgets open **Waiting on you**. It names the Bot and what it waits for, never a message or a
command. On a locked iPhone, iOS can hide the names until you unlock it.

The widget shows what Usual Bot last saw, and says when that was. It changes only while the app
runs: on iPhone, while it's open and for a short while after you leave it. Open the app to bring
it up to date. Before you've signed in it says so.

## Sharing from other apps

Send a link, a photo, a file or selected text to a Bot from the app you're in: choose **Usual Bot**
in the share sheet on iPhone, or in the **Share** menu on the Mac. If it isn't listed on iPhone,
scroll the row of apps to **More** and turn it on; on the Mac, turn it on in System Settings ›
General › Login Items & Extensions › Sharing.

- Pick a Bot or room from the list, add a message if you like, and tap **Send**. The Bots and
  rooms you message most are at the top. On iPhone, the Bots you message also show in the share
  sheet's top row: picking one there opens Usual Bot's sheet with that Bot already picked.
- On iPhone it sends from the share sheet, and the reply comes in Usual Bot as usual. If a reply is
  running, your message waits behind it.
- Sometimes Usual Bot opens to send it instead, and opens that chat: when Usual Bot reaches your
  gateway through its built-in Tailscale, when the files are over 10 MB in all or a photo is a
  large HEIC (most from recent iPhones), when the gateway doesn't answer, when your sign-in needs
  renewing, or when the Bot is waiting for an answer from you.
  Offline, text waits in the chat and goes once Usual Bot reconnects; files that can't be sent
  after a few seconds go in the chat's message box for you to send.
- On the Mac, Usual Bot sends it in the background, even with its window closed. If it can't, the
  window opens on that chat with it in the message box.
- If the gateway stopped answering while it went, the share sheet says it may not have arrived.
  Check the chat before you send it again: Usual Bot keeps a copy under **Send to**.
- Before you've signed in, Usual Bot opens on **Send to**, with what you shared at the top. Pick a
  Bot or room: its chat opens with the text in the message box, after anything you'd already typed
  there, and the files attached. **Don't Send** deletes it. Closing **Send to** keeps it, and Usual
  Bot asks again the next time you come back to it. If Usual Bot doesn't open, the share sheet says
  so.
- Text, web links, images up to 25 MB and other files up to 50 MB, ten at a time. Anything larger,
  or a kind Usual Bot can't take, is left out, and the share sheet says so.
- Rooms take text and links only, so a room is greyed out when you're sharing a file.
- The share sheet's list of Bots and rooms, and anything waiting to be sent, stay on this device
  only. Signing out deletes them, and the suggestions in the top row.

## Siri, Shortcuts and the app icon

Usual Bot's actions are in the Shortcuts app, in Spotlight and in Siri on iPhone and Mac, with no
setup. They use the gateway you're signed in to, and connect to it if the app isn't running.

- **Message a Bot** sends text to a Bot or room, as if you'd typed it. **Ask a Bot** sends a
  question and hands the answer back as text, for the next step of a shortcut or for Siri to read
  out. Both say what they'll send and wait for you to confirm. While a Bot is replying, your
  message waits in its queue, as in the chat. If the answer takes longer than about 25 seconds on
  iPhone (90 on the Mac), the action says so and the answer is in the chat. An action made while
  using your other gateway asks you to switch to it first.
- **Open a Chat** and **Start a Voice Chat** open the app on that chat; a voice chat starts once
  the Bot has finished any reply it's writing.
- **Run a Routine Now** runs one of a Bot's routines, as Run Now does, after you confirm. Its
  result goes wherever the routine sends it.
- Say things like "Message Forge in Usual Bot", "Ask a Bot in Usual Bot" or "Talk to Forge in
  Usual Bot". To run one from the Action button, make a shortcut with the action, then choose
  **Shortcut** for the Action button in the iPhone's Settings.
- If Usual Bot isn't signed in, or can't reach your gateway, the action says so and sends nothing.

On iPhone, touch and hold the app icon for **Waiting on You** (when a chat needs an answer; it
opens the list),
**New Message**, and the Bots you talked to last.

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
**…** menu at the top on iPhone, in a message's menu, and in the Mac's **File** menu.

Opening the link opens that chat, on the Mac or on iPhone, and a message link scrolls to the
message and outlines it for a moment. A message no longer in the chat says "That message is no
longer here." With two gateways, a link opens on the gateway it came from, switching to it, or says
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

The app caches your recent chats, so they open instantly and stay readable without a connection.
When the connection drops, it reconnects by itself and catches up on what it missed: replies that
arrived meanwhile, background results and side answers. It fetches only what's new, so coming back
on a slow network is quick. On iPhone, the connection stays up for a few seconds after you leave
the app, so a quick look elsewhere doesn't drop it.

While the connection is down, the chat stays as it was. Under the chat's name it says
**Connecting…** or **No network**, and after a few seconds a note above the message box says
you're seeing the chat as it last loaded, with **Retry** to try again now. On iPhone, the chat list
shows the same between its two buttons; tap it to see the connection in Settings.

### Writing while offline

You can still write to a Bot while the connection is down or its chat is reconnecting. What you
send shows at the end of the chat, paler, with **Queued until you're connected** under it, and goes once the chat
is back, in the order you wrote it. If a reply is running by then, it waits in the queue behind it.
Waiting messages are kept on this device with your drafts, so they're still there after you quit
the app; signing out deletes them.

- **Edit** and **Delete** are in a waiting message's menu (right-click, or touch and hold).
- If your gateway turns one down, it says **Not sent** and why, with **Retry**, **Edit** and
  **Delete**. Messages written after it wait for it, so they still go in order.
- A message written while others are still waiting goes after them, even once you're connected.
  Files wait until those have gone.
- **Stop** holds waiting messages, as it holds the queue: they go with your next message, or when
  you choose **Send** under them.
- Commands (anything starting with `/`) and files can't wait: they need the gateway when you send
  them, so they stay in the message box until you're connected.
- Rooms don't hold messages: their message box waits for the connection, as before. Neither do
  widgets: offline, a widget is told the app isn't connected.

If an answer couldn't be recovered (for example, the gateway restarted meanwhile), the chat says
so instead of leaving you waiting.

If the app can't reach your gateway and has no chats saved yet, the list says so: check your
connection or Tailscale, then choose **Try Again** to reconnect without waiting for the next retry.

## Settings

Open **Settings** from the Usual Bot menu (⌘, on Mac), the menu bar item, or **Settings** in the menu of
the capsule at the foot of the sidebar. On iPhone the gear sits at the top of the list, with a dot for the connection,
and Settings opens with your gateway at the top. Preferences stay on this device.

- **General:** follow the system appearance or choose light or dark. On iPhone, change chat text
  size; the whole app also follows the text size in the system's Display & Brightness or
  Accessibility settings, with chat text size on top of it. On the Mac, **Zoom** makes everything in
  the window bigger or smaller, from 80% to 150%: text, pictures, the sidebar, the message column
  and the side panels. **View › Zoom In** (⌘+), **Zoom Out** (⌘−) and **Actual Size** (⌘0) do the
  same, and the quick message panel and sheets follow it. Switches, pop-up menus and the toolbar's
  buttons, which the Mac draws itself, keep their size. **Show posts from X** turns the cards for
  posts on X in replies on or off. **Hidden Bots** lists the Bots
  you've hidden, with **Show** to put each back in the sidebar. On Mac, choose Return or ⌘Return to send messages, and whether to launch at login.
  **Labs** holds features being tried out, each off until you turn it on, with a line saying what
  it does. For now it's the Mac's **Show an outline beside long chats**.
- **Quick Message (Mac):** in General, click the keyboard shortcut and press a new combination
  including Control, Option or Command. Esc cancels. A shortcut macOS refuses leaves your previous
  choice in place. **Disable Shortcut** keeps Quick Message available from the menu bar;
  **Restore Default** tries ⌥Space, then ⌃⌥Space if needed, such as when macOS uses ⌥Space to switch
  input sources. The menu bar and Help ▸ Keyboard Shortcuts show the active shortcut.
  Quick Message itself always uses Return to send and ⌘Return to open the full chat.
- **Push to Talk (Mac):** in General, off until you choose a key. See
  [Dictation and voice calls](#dictation-and-voice-calls).
- **Notifications:** choose what alerts you: messages and replies, a Bot needing you, and
  background tasks finishing, plus sounds and previews. A preview shows a reply's words without its
  Markdown marks, and a reply's preview is its first line (pushed ones need the push plugin 0.23.0
  or later). With previews off, new alerts say only who it's from. System notification settings and Focus also apply. A chat you're reading doesn't alert;
  any other does, even while you're in the app. A message's notification shows the Bot's picture
  in the appearance of Settings › Theme, or the device when Theme is System. Tapping one opens
  that chat. You can also answer from the notification itself, without opening the app:
  **Allow Once** or **Don't Allow** an approval,
  pick one of a question's choices (when it has four or fewer) or type an answer, and **Reply** to
  a message, in a chat or a room. The answer shows in the chat as if you'd given it there. If the
  question was already answered on another device, timed out or was withdrawn, a notification says
  so and nothing is sent; if Usual Bot can't reach your gateway in time, one says that, and a reply
  waits in the chat to send once you're connected (or, if the chat can't hold it, in its message
  box). Answering needs your iPhone unlocked, except Don't Allow. An approval's
  notification is time-sensitive, so it can come through a Focus that allows that. On a push,
  answering an approval or question needs the push plugin 0.18.0 or later; Reply works with any.
  Questions asking several things at once, secrets and passwords, and a room's approvals still
  open the app. The app's icon, in
  the Dock and on the Home Screen, shows how many replies you haven't read, leaving out chats you
  muted. If you'd allowed notifications before this came in, turn on **Badges** for Usual Bot in
  the system's notification settings.
- **Push** (in Notifications): with the [Usual Bot plugin](../../Integrations/usual-bot/README.md) on your gateway, every device you sign in on is reached, even with Usual Bot closed. The device you're
  using hears first, or the one you used last if you're using none; your other devices hear 20
  seconds later, unless you've read that chat by then (plugin 0.13.0 or later). What a Bot says
  on the way to its reply reaches only the device that hears first; the others hear just the reply
  (plugin 0.15.0 or later). A Mac you've left
  alone for a minute doesn't count as in use, even with Usual Bot in front. After two minutes, or
  as soon as it's locked, its display sleeps or the screen saver starts, it isn't reading the chat
  on its screen either. Replies then count as unread there too, and your other devices hear about
  them. When you come back, your first touch of the keyboard or pointer reads the chat, with the
  **New** line above what came while you were away. Your
  gateway seals each notification for that device, and Usual's relay and Apple pass it on without
  reading it. Reading a chat on one device keeps it quiet on the others, and takes down the
  notifications they already show about it (push plugin 0.4.0 or later). If you swiped Usual Bot
  away in the iPhone's app switcher, they go when you next open it. On iPhone, a notification also
  lets the app load that chat in the background when iOS allows it, so tapping it soon opens the
  chat already there and connected; iOS doesn't do this for an app swiped away, or always in Low
  Power Mode. Under **Bots on this
  device**, turn a Bot off to keep it quiet here only; **Send Test** checks the whole way. Signing
  out stops pushes to that device. Without the plugin, the Mac alerts while the app runs (the menu
  bar is enough), and the iPhone only while connected or when iOS lets it check in. Push works in
  the TestFlight app; a copy you build yourself alerts only the same way as without the plugin.
- **A Bot's or a room's notifications:** in a Bot's profile, a room's details, the Notifications
  menu on its sidebar row (right-click on a Mac, touch and hold on iPhone), the chat's **…** menu on
  iPhone, or View ▸ Notifications on a Mac, choose **All**, **Only When It Needs Me** (approvals,
  questions, sign-ins and secrets it asks for, and a run that failed) or **Nothing**. **Mute** silences
  it for an hour, until tomorrow morning (8:00) or until you turn it back on; the profile shows the
  time left, and **Unmute** ends it early. A muted or turned-down chat has a bell with a line
  through it on its sidebar row, stays where it is, and leaves the icon's count. Muting isn't
  snoozing: snooze hides a chat from the list for a while, mute only silences it. With the plugin
  0.17.0 or later your gateway keeps this, so it's the same on all your devices. With an older plugin
  or none, it applies to the device you set it on, and says so: that device's own alerts follow it,
  and what the gateway still pushes there arrives quietly in Notification Center, without a sound,
  banner or badge.
- **Voice:** choose the gateway voice and dictation every Bot uses, speed, the call engine and
  language, and **Device voice** for Read Aloud and on-device calls. Choosing a voice or a Gateway
  dictation provider writes it to every Bot. If some Bots differ, a line names them, with **Use for
  All**. Speed includes 1.75×. These preferences are shared with the controls inside a call, and
  Read Aloud uses the language, Device voice and speed too. GPT-Live's voice stays on the gateway.
  A GPT-Live call's settings say that voice sets its own pace. To change the speech provider, use
  **Set up voice replies**.
- **Privacy:** on iPhone, **Phone Access** lists the Bots that use this iPhone and what each may
  use, with **Turn Off for All** (see [Phone access](#phone-access)). **Require Face ID** (Touch
  ID, Optic ID, the passcode or your Mac's password,
  whichever the device has) locks Usual Bot behind a plain cover with its icon and **Unlock**. It's
  off until you turn it on. **Lock** chooses when: immediately, or after 1 minute, 15 minutes or an
  hour away, even if a Mac window stays in view behind another app; it always locks when the app
  opens. Face ID or Touch ID falls back to the passcode, and cancelling leaves the cover up with
  **Unlock**. If the device no longer has a passcode, **Unlock** opens without asking and the cover
  says so. Turning the lock off asks first. While locked,
  replies still arrive, notifications still come and messages waiting to send still go: only the
  screen is covered, and a link you open waits until you unlock. On the Mac, Quick Message and the
  push-to-talk key ask to unlock first, windows, sheets and popovers are covered, the menu bar's
  commands are off, and its menu shows how many things wait but not what they are. On iPhone, once
  you've left the app, the app switcher shows the cover instead of your chats, whether or not the
  lock is on; with the lock on it's covered as soon as you swipe up. The lock doesn't
  hide notifications: to keep what Bots say off the Lock Screen, set Show Previews to When Unlocked
  in the system's notification settings for Usual Bot, or turn off **Show previews** in
  Notifications. Widgets never show message text. Siri and Shortcuts can still
  send a message or run a routine while the app is locked, but **Ask a Bot** won't give an answer
  until you unlock; **Start a Voice Chat** waits behind the cover until you do.
- **Gateway:** see [Settings › Gateway](#settings--gateway) below.
- **Usage:** see where your Bots' tokens went over the last 7, 30 or 90 days: a chart per day,
  the total, the cost when Hermes knows it, and the share each Bot used. On iPhone it's the row
  under your gateway. **Where the tokens went** splits them into what the model wrote, what was
  sent to it new, and what was sent again (the chat so far and the Bot's instructions, resent with
  every step, which providers charge less for), then the background work Hermes does beside your
  chats, such as shortening long chats or naming them. Choose a Bot for its own numbers. A Bot's
  usage includes its routines and any other apps it talks in; room replies count toward the Bot that
  wrote them. Hermes files a conversation under the day it began, so a long chat's tokens show on
  its first day, and one that began before the period isn't counted. Costs are Hermes's estimate
  from its price list unless your provider reports them, and models without a price count as
  nothing. An older Hermes doesn't report usage; updating it on the gateway adds it.

The About section has the app version, guide, source and license links, and
[Report a Problem](#reporting-a-problem). Most Bot settings and provider keys stay in Hermes.

### Settings › Gateway

The top names your gateway, with its Hermes version, how many Bots it has and how you reach it:
Tailscale, your network, the internet or, for an address like `localhost`, this Mac only. On the
Mac, **Check Hermes** in the Usual Bot menu opens this page.

- **Working** lists what works: the model your main Bot uses, and on the Mac, whether your iPhone
  can connect.
- **Worth doing** lists only what's missing, each with one button. A yellow dot on the Gateway tab
  (Mac), the yellow count on **Needs You** in the sidebar (Mac), the same count on the chat list's
  gear (iPhone) and a dot by your gateway at the top of Settings (iPhone) says something's there.
  - The Usual Bot plugin rows use the same titles as **Needs You**: **No plugin in 2 Bots**,
    **No Usual Bot plugin**, **Plugin broken**, **Restart to finish**, or the quiet
    **Usual Bot plugin**. **Fix** and **Update** put a message in your main Bot's box, for
    you to send; they don't install. **Restart** asks first, then Usual Bot restarts Hermes and
    waits for it to come back; a Hermes that can't be restarted from the app says to restart it
    yourself. If this device can't tell the plugin you're here, the row says **Notifications think
    you're away**. On the Mac, **Needs You** lists the same rows.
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
  - **iPhone can't connect** shows on the Mac when Hermes answers only this Mac. **How** opens
    [Reach Hermes from your iPhone](#reach-hermes-from-your-iphone).
- **Model** shows what powers Hermes: the provider and model your main Bot uses, or **Not
  working** when Hermes says it can't reply. It replaces Working's Model line where Hermes has
  these settings. Its page (in place on the Mac, with **Gateway** to go back) has:
  - **Free Model:** on Hermes 1.0, Nous's free model (`nous/welcome`), which needs no account or
    key. It shows only when Hermes offers it, and Hermes offers it only once its own Desktop app
    or `hermes setup` on that computer has claimed it; Usual Bot can't claim it. **Use Free
    Model** asks first, then makes it the default like **Make Default**. It's free with limits;
    signing in to Nous Portal gives a bigger allowance. While Hermes is on the free trial, Accounts
    shows Nous Portal as **Free trial** with **Sign In**, and signing in ends the trial. When Nous
    wants a quick check in the browser, **Open Check** opens it.
  - **Default:** choose a provider Hermes can use now and one of its models, then **Make Default**.
    It asks first, as it's a real change on your gateway: your main Bot and Bots made from now on
    use it, while Bots with a model of their own keep it. To change one chat's model, use the
    Bot's profile ([Model, thinking and context](#model-thinking-and-context)).
  - **Accounts:** providers you sign in to rather than paste a key for, such as Nous Portal or a
    ChatGPT subscription. **Sign In** opens the provider's page in the browser; most show a code
    to enter there, which the app shows with **Copy**. Some send the browser back to the Hermes
    machine: on another device, paste the code or the page's address the provider shows into the
    field. Hermes keeps the sign-in; **Sign Out** asks first. Providers Hermes signs in to only
    from its own terminal (Anthropic, Claude Code) show once they're signed in.
  - **API Keys:** the providers with a key saved, with **Remove**, and **Add a key for** with a
    masked field. **Check and Save** asks the provider through Hermes whether it takes the key and
    saves it only then. A saved key is never shown or read back; to change one, remove it and add
    the new one.
  - **Your Servers:** OpenAI-compatible servers Hermes lists (`providers` in its config), and the
    one in use. Their models are in the Default list. Add one in Hermes for now.
  Keys and sign-ins are the main Bot's. Bots made in Usual Bot share its sign-ins but got a copy
  of its keys when they were made. Offline, the page shows what it last read and changes wait. On
  a Hermes without these settings the row doesn't show.
- **Messaging apps** says what's connected, or how many people wait for your OK. Its page (in
  place on the Mac, with **Gateway** to go back) is described in [Messaging apps](#messaging-apps).
- Install and Update each ask first, in one sentence. Offline, the page says it checks again when
  you're back. Parts an older Hermes can't do don't show.
- Below the checkup: on the Mac, the gateways to switch between and **Add Gateway**; then the
  gateway's name (for this device only), its notifications on this device, its address, **Add
  iPhone** (Mac, also in the **Usual Bot** menu: the code your iPhone scans, and whether it can
  connect), its status, who you're signed in as, and **Sign Out**. Signing out
  removes the saved sign-in and cached chats for that gateway from this device, so the app asks
  first; with two gateways, the app goes on to the other one.

After you sign in to a gateway for the first time on a device, having chosen **I use Hermes** on the
Welcome (or with a setup code), **You're in** shows its Bots and up
to three of the same things worth doing. **Start Chatting** closes it; Settings › Gateway keeps the
list.

#### Reach Hermes from your iPhone

Hermes at `localhost` or `127.0.0.1` answers only the Mac it runs on. To use it from your iPhone,
reach it over Tailscale (turn on Web Access in Hermes, or serve it with `tailscale serve`) and sign
in on the iPhone with that address. On the Mac, **Usual Bot › Add iPhone** (or **Add iPhone** in Settings › Gateway)
gives the iPhone the address to scan.

### Messaging apps

Your Bots can also be reached from Telegram, WhatsApp, Discord, Slack, Signal and other apps,
through Hermes. Settings › Gateway › **Messaging apps** lists the ones set up on your gateway,
each **Connected**, **Off**, or not working with Hermes's reason in one line. It keeps up as
they change.

- **Test** asks Hermes whether the app works and whether anyone can reach your Bots there. It
  sends no message.
- **Telegram › Connect** gives a link, and a code to scan with your phone. Open it and tap
  Start in Telegram: Telegram makes a new bot for Hermes, and Hermes receives its token itself.
  Then enter the Telegram user IDs that may message it (yours is filled in) and **Connect**.
  Hermes restarts to start it, so the app asks first. If you already have a bot from
  @BotFather, choose **Bot token** instead: the token goes to Hermes in a hidden field and isn't
  kept in Usual Bot. On a gateway without encryption (plain `http://` and not Tailscale), the app
  asks before sending it. A Hermes that starts the bot without a restart (Hermes 1.0, and 0.23.6)
  shows **Connecting…** until it's up, or says why it didn't connect, with **Try Again**. An older
  Hermes saves it, and it starts the next time Hermes restarts.
- **WhatsApp › Connect** asks which number answers: a separate one, or your own (you then message
  yourself). Scan the code in WhatsApp › Settings › Linked Devices › Link a Device, then
  **Connect**; Hermes restarts. The first time, Hermes may take a few minutes to fetch what it
  needs.
- **Other apps** (under **More apps**) need details only you have, so **Set Up with Hermes**
  opens [Ask Hermes](#ask-hermes) on a message asking your main Bot to walk you through
  it. You can change it before **Send**.
- **Apps from Hermes's catalog**, such as Feishu / Lark, show under **More apps** on Hermes 1.0.
  **Install** asks first, then Hermes adds the app from its plugin catalog and turns it on. It
  moves to **Your apps** as "Setup isn't finished", with **Set Up with Hermes** to have your main
  Bot finish it. When Hermes has catalog installs turned off, **Set Up with Hermes** asks your
  main Bot instead.
- **Waiting for your OK:** when someone messages one of your Bots on an app and isn't allowed
  yet, Hermes gives them a code and the request shows here, and in **Waiting on you** (sidebar,
  iPhone list, ⌥Space panel and menu bar) under your main Bot. **Approve** lets them message
  your Bots on that app. Hermes has no way to turn one person down, so **Deny** hides the request
  on this device; Hermes drops it after an hour. Requests don't send notifications.
- **Allowed people** lists who you let in. **Remove** takes their access away.

Offline, the page shows what it last knew and its buttons wait for the gateway. A gateway whose
Hermes predates these routes doesn't show Messaging apps.

### Updates

When TestFlight has a newer build, a note below the chat list says so (at the bottom of the list on
iPhone). An app can't install itself from TestFlight, so updating takes two taps: **Update** opens
Usual Bot's page in TestFlight, where you tap **Update** again. **Later** hides that build until the
next one comes out, and Settings › About still offers **Update**. The app checks every few hours and
sends nothing about you.

The first time the app opens after an update, the same place says **Updated to** the new version and
offers TestFlight's Automatic Updates, which install the next one without any taps. **Show Me** opens
Usual Bot's page in TestFlight, where the Automatic Updates switch is; the close button hides the
tip. It shows once, and never on a first install.

## Reporting a problem

**Help › Report a Problem** on the Mac (also in the menu bar item's menu and Settings › About), or
**Settings › About › Report a Problem** on iPhone, opens a short form:

- **What happened**, in your words. They go as you write them.
- **Screenshot**: the app's window as it was. It's off until you turn on **Include this
  screenshot**, and goes as it is, chats included.
- **What's included** lists, in full, everything else that goes: the app's version and build, the
  system and kind of device (such as `Mac15,6`), the gateway's Hermes version, protocol and the
  optional calls it offers, whether the app is online, the error's code if you came from one, and
  the last five minutes of the app's own timings.
- **What's left out**: messages, Bot and chat names, file names, sign-in tokens, and anything that
  identifies a chat, a reply or a device. Your gateway's address shows only as what kind it is: a
  Tailscale address, a local network address, or a public one shown as `hermes.example.com`.

Nothing leaves your device until you send it yourself: **Share** (Save to Files, Mail, AirDrop and
the rest), **Save Report** on the Mac, **Copy Report**, or **Open a GitHub Issue**, which opens a
new issue in your browser, filled in, for you to read and submit. The report travels in the
link, so GitHub receives it and your browser's history keeps it as soon as the issue opens; once
submitted, anyone can read it. If it's too long for a link, the app copies it and the issue asks
you to paste it. The link can't carry the screenshot: attach it there yourself if you want it in. Usual Bot has no server
that collects reports.

Where the app shows an error (signing in, the gateway being offline, a reply that failed) it also
shows a short code such as `UB-CONN-401`, with **Copy** and **Report a Problem**, which opens the
form with the code filled in. On the Mac the gateway menu in the sidebar has them while offline;
on iPhone, Settings › Gateway does. [Error codes](error-codes.md) lists every code, what it
means and what to do.

In the demo (`USUALBOT_DEMO=1`) the form shows made-up details, with the private parts already taken
out.

### Recording diagnostics

When the app feels slow now and then, turn on **Settings › General › Diagnostics › Record
diagnostics**. It's off until you turn it on. While it's on, the app keeps timings and counts in a
file on this device: how long each step took, moments the app stopped responding and what it was
doing then, how the previous run ended, frames that came late while something moved, keyboard and
message-box motion, how much you scrolled, typed and tapped or clicked (counts, never which keys,
what or where), CPU and memory once a minute, which screen and sheet were open, what a call,
dictation, Load earlier messages, the draft editor and a picture pile did,
and one health line a session. The export also holds `summary.json`, those health lines.
Each file starts with the app's version, this device's model code (such as `Mac15,6`) and its
system version and build, zoom or text size, and theme. It never keeps messages, Bot or chat names, file names, addresses or keys. A chat shows only as a short
code, made with a key that stays on this device and isn't in an export, so the export alone can't
be turned back into a name. A message you send is kept by the ID it carries to your gateway,
unchanged, so a recording can be lined up with the gateway's own log. On iPhone it records only while
the app is in front. Turning it off stops it at once. If the app ever fails to finish starting
while it records, it opens next time with recording off, and the section says so.

When something feels slow, mark the moment: **Help › Mark a Slow Moment** (⇧⌘M) on the Mac. On
iPhone, use the **Mark a Slow Moment** shortcut, and set it on Back Tap (Settings › Accessibility ›
Touch › Back Tap) or the Action button, so it's one move away while you use the app. If Back Tap
doesn't list it, add it in the Shortcuts app first. A small **Slow moment marked** note confirms it.

The section shows the space used and the days kept: 7 days and 200 MB at most, oldest first out.
**Export** makes a zip, shown in the Finder on the Mac and in the share sheet on iPhone, for you to
send to whoever's looking into it; nothing goes anywhere on its own. **Delete** removes it all. Apple's
own performance reports for the app (MetricKit) are kept beside it when the system delivers them,
with any text they hold taken out.

**Keep crash reports** is on until you turn it off. When Usual Bot quits unexpectedly, it saves a
report on this device: the kind of crash and the call stack, never messages, names or keys. The next
time the chat list is on screen, it offers the report once: **Not Now** or **Share Report**. Share
Report opens the share sheet on iPhone, or the share menu on the Mac; nothing is sent unless you
share it. After Not Now, Settings › Diagnostics lists each crash, with Share. Crash reports are kept
30 days, 5 at most. Turning Keep crash reports off stops new ones; those already kept stay until
Delete or their 30 days.

## Keyboard shortcuts

On the Mac these are also in the menu bar (File, View, Go and Window), and **Help › Keyboard Shortcuts**
(⌘/) lists them in the app.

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
| ⇧⌘R | Mac | Open the Routines window: every Bot's routines and when they run |
| ⌘, | Mac | Open Settings |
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
| The key chosen in Settings (hold) | Anywhere (Mac) | Push to talk: let go to send, Esc to cancel |
| Return | Message box | Send by default, or pick from the open `/` or `@` menu |
| ⌘Return | Mac message box | Send when chosen in Settings |
| ⌥Return | Mac message box, while a reply runs | Queue the message for when the reply ends |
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
