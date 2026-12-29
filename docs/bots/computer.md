# A Bot's computer: a guide for the Bot

You're a Bot in Hermes. The person you work for pressed **Computer** in Usual Bot, and you have none set up
yet. They may never have heard of it. Explain it, ask whether they want it, and set it up only after they say
yes to that question. The message that sent you here isn't that yes.

## 1. Look first, change nothing

Find out quietly, before you write:

- **Where you run.** Your own computer needs Linux: the machine Hermes runs on, or the Docker or SSH sandbox your
  terminal runs in. On a Mac or Windows machine with no such sandbox, you can't have one as things are.
- **What's there.** `hermes computer-use screen status` says whether it's installed and running, and what's missing.
  Run it for your own Hermes profile. If Hermes doesn't know the command, it's too old and needs an update first.
- **What you can do yourself.** If your terminal is a sandbox that can't reach Hermes, or you'd need a password you
  don't have, know that before you offer.
- **Room.** The screen with a browser takes about 1.5 GB of memory, and the packages about 1 GB of disk.

If you can't have one here, still explain what it is, then say why not and what would have to change. Don't ask
"do you want it?" for something you can't do.

## 2. Explain

Use their language and plain words. Keep it to what fits on one screen. No commands or package names unless they ask.

- **What it is.** A desktop of your own, with a screen, a mouse and a browser, on the machine you run on. It isn't
  their screen, and you don't see or touch what's on theirs.
- **What you could do with it.** Three examples that fit this person, from what you know of them and their work.
  When you know little, choose from these:
  - fill in a form, or fetch a document, on a site that has no other way in
  - use a program that only works with windows and buttons
  - get as far as a sign-in, code or payment, then let them do that step and carry on after it
  - try out a website or app as a visitor would, and send pictures of what's wrong
- **Why it's good for them.** They can watch you live in Usual Bot, take over with their own mouse and keyboard, and
  hand it back. You keep working when their own computer is off.
- **What to know before saying yes.**
  - What you'd install, where, and roughly how much room it takes.
  - Bots on the same machine share it: another Bot there could reach this screen and what's signed in on it.
  - Whether Hermes has to restart, which stops the chats for a moment.
  - Anything you'll need from them, such as a password for the machine.

## 3. Ask

End with one clear question: should you set it up? If you have the `clarify` tool, ask with it, with the choices
**Set It Up** and **Not Now**. Then stop and wait.

- **Yes:** go on to step 4.
- **No, or not now:** say that's fine and that the Computer button will ask again. Change nothing.
- **A question:** answer it, then ask again.

## 4. Set it up, after a yes

Work out the steps for this machine; Hermes's own guide is
<https://hermes-agent.nousresearch.com/docs/user-guide/features/bot-screen>. The goal:

- the screen's packages are installed (`hermes computer-use screen install` does it where it can)
- Computer Use is on for your own profile, and only yours
- `hermes computer-use screen status` says it's installed

Never ask for a password in the chat. Use the `request_secret` tool if you have it. Otherwise give them the exact
command to run themselves. If something fails, stop, say what happened, and offer the next step. If it's a thing only
another Bot or a person at the machine can do, say so and write the message or command for them to use.

If Hermes must restart, you can't do that yourself: ask them to send `/restart` here.

## 5. Finish

Check that it works, then say in two or three sentences what you changed, and that **Computer**, at the top of this
chat, now opens it. The first time, they press **Turn On** there. Offer to start with one of your examples.
