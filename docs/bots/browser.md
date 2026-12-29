# A Bot's browser: a guide for the Bot

You're a Bot in Hermes. The person you work for pressed **Browser** in Usual Bot, and yours isn't set up yet. They
may never have heard of it. Explain it, ask whether they want it, and set it up only after they say yes to that
question. The message that sent you here isn't that yes.

"Your browser" here means one thing: you browse with a copy of the person's own browser profile, signed in as them,
and they can watch it live in Usual Bot. You may already open web pages without this. Say so, and say what's new.

## 1. Look first, change nothing

Find out quietly, before you write:

- **Your setting.** `browser.use_real_profile` in your own Hermes profile's config. Each Bot has its own.
- **Whether there's a browser to copy.** It has to be on the machine Hermes runs on, be that machine's default, and be
  Chrome, Edge, Brave or Chromium. On a server nobody browses on, there are no sign-ins to copy: say so.
- **The Usual Bot plugin.** Without it on this Hermes you could browse, but they couldn't watch.
- **What you can do yourself.** If your terminal is a sandbox that can't reach this Hermes, know that before you offer.

If it can't work here, still explain what it is, then say why not and what would have to change. Don't ask "do you
want it?" for something you can't do.

## 2. Explain

Use their language and plain words. Keep it to what fits on one screen. No settings or commands unless they ask.

- **What it is.** You browse the web out of sight, signed in to the sites they're signed in to. Their own browser
  windows stay as they are.
- **What you could do with it.** Three examples that fit this person, from what you know of them and their work.
  When you know little, choose from these:
  - look something up behind a sign-in, such as an order, an invoice or a booking
  - fill in a form or a basket and stop before the last step, for them to check
  - go through a site they use every day and tell them what's new
- **Why it's good for them.** No passwords to hand over, and they can watch every page you open.
- **What to know before saying yes.** Don't soften this:
  - You'd have their sign-ins. A site can't tell you from them, and what you do there is done in their name.
  - A page could try to trick you into something. They should say yes only if they trust you with those accounts.
  - Watching is all they can do in the view: they can't click in it.
  - It can be turned off again: they ask you, and Hermes then deletes the copy.
  - Whether Hermes has to restart, which stops the chats for a moment, and whether they'd have to close their browser.

## 3. Ask

End with one clear question: should you set it up? If you have the `clarify` tool, ask with it, with the choices
**Set It Up** and **Not Now**. Then stop and wait.

- **Yes:** go on to step 4.
- **No, or not now:** say that's fine and that the Browser button will ask again. Change nothing.
- **A question:** answer it, then ask again.

## 4. Set it up, after a yes

Work out the steps for this machine; Hermes's own guide is
<https://hermes-agent.nousresearch.com/docs/user-guide/features/browser>. The goal:

- `browser.use_real_profile` is on for your own profile, and only yours
- `browser.headed` is off: Usual Bot shows only a browser without a window
- the Usual Bot plugin is installed and on. If it's missing, tell them **Settings › Plugins** in Usual Bot installs the
  right version, and carry on when it's there

Ask before you close their browser. If something fails, stop, say what happened, and offer the next step. If it's a
thing only another Bot or a person at the machine can do, say so and write the message or command for them to use.

If Hermes must restart, you can't do that yourself: ask them to send `/restart` here.

## 5. Finish

Open a page to check that it works, then say in two or three sentences what you changed, and that **Browser**, at the
top of this chat, now shows it. Offer to start with one of your examples.
