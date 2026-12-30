# Writing text in Usual Bot

Every word in the app should help someone act. When in doubt, cut.

1. **One line where it fits; two short sentences at most.** Say what happened and what to do next.
   Cut a second sentence that says the first again.
2. **No how-it-works.** What Hermes or the gateway does inside, what a plugin or
   token is, why iOS behaves as it does: leave it out. If someone needs it to act, it's one clause;
   if it's background, it goes in the user guide.
3. **One name per thing:** chat (not conversation or thread), Bot (not agent or bot), gateway (not
   server). "Hermes" only for the software you install or update, and not both for one thing in one
   line: "Update Hermes", not "Update Hermes on your gateway". "Usual Bot", not "the app" or "we".
   Another product's bot (Telegram's, or the one you're moving from) stays lowercase.
4. **One word for a message that hasn't gone yet:** Queued.
5. **Buttons and menu items are Title Case** ("Allow Once", "Don't Allow"). Everything else,
   picker options included, is a sentence.
6. **A command keeps Hermes's spelling** (`/compress`); the sentence around it uses the plain word.
   Summarise the chat, not compress or compact it.
7. **Small places get few words.** In Settings, a line under a switch or a section is only for what it costs,
   who sees something, what's lost, or a step they couldn't guess. The rest is in the user guide. A footnote under a card, a tooltip or a line in the message box is
   a handful of words, not a sentence with clauses.
8. **Never drop a warning** that stops someone losing work or leaking something ("This can't be
   undone", "others on your network could read this"). Shorten it instead.
9. **Symbols as the Mac shows them** (⌘Z) in visible text. VoiceOver text spells them out.
10. **British spelling:** summarise, cancelled, colour, behaviour.
11. **An ellipsis means something is still going on, or text was cut short.** Nothing you press
    and no field hint ends in one: "Add iPhone" and "Search", not "Add iPhone…" and "Search…";
    "Connecting…" keeps it.

Tooltips, VoiceOver labels and hints use the same words as what's shown. When two lines on one card
say the same thing, keep one.

On the Mac, a tooltip is for what isn't on screen. An icon-only button has one: its name in one to
three words, and its shortcut; no file or Bot name. A button with its own words has none, unless
it's disabled (the tooltip says why) or what it does can't be seen, as with an approval's choices.
Text, rows and tiles have none, except text that's cut short and a time (the whole
date). An explanation that goes keeps its words as the VoiceOver hint.

## Before and after

| Before | After |
| --- | --- |
| The gateway restarted while the Bot was on this, so Hermes can't tell whether it finished, and won't run it again. Messages waiting behind it go once you discard it. | The gateway restarted mid-reply, so this may not have finished. Discard it to send what's waiting. |
| The chat goes back to this message, and Forge answers your new one. What's removed can't be brought back. Anything Forge already did stays done: files it changed, commands it ran, messages it sent. | The chat goes back to here. This can't be undone, and what Forge already did stays done. |
| Allows commands like this one in every chat with Forge, from now on. *and, under the buttons,* “Always allow” covers commands like this one in every chat with Forge. | Always Allow: every chat with Forge, from now on. |
| Held because you stopped the reply. It goes with your next message. | Queued. It goes with your next message. |
