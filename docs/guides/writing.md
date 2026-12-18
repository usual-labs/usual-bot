# Writing text in Usual Bot

Every word in the app should help someone act. When in doubt, cut.

1. **One line where it fits; two short sentences at most.** Say what happened and what to do next.
   Cut a second sentence that says the first again.
2. **No how-it-works in the Simple view.** What Hermes or the gateway does inside, what a plugin or
   token is, why iOS behaves as it does: leave it out. If someone needs it to act, it's one clause;
   if it's background, it goes in the user guide or stays in the Advanced view.
3. **One name per thing:** chat (not conversation), Bot (not agent or bot), gateway (not server).
   "Hermes" only for the software you install or update. "Usual Bot", not "the app" or "we".
4. **One word for a message that hasn't gone yet:** Queued.
5. **Buttons and menu items are Title Case** ("Allow Once", "Don't Allow"). Everything else is a
   sentence.
6. **Small places get few words.** A footnote under a card, a tooltip or a line in the message box is
   a handful of words, not a sentence with clauses.
7. **Never drop a warning** that stops someone losing work or leaking something ("This can't be
   undone", "others on your network could read this"). Shorten it instead.
8. **Symbols as the Mac shows them** (⌘Z) in visible text. VoiceOver text spells them out.

Tooltips, VoiceOver labels and hints use the same words as what's shown. When two lines on one card
say the same thing, keep one.

## Before and after

| Before | After |
| --- | --- |
| The gateway restarted while the Bot was on this, so Hermes can't tell whether it finished, and won't run it again. Messages waiting behind it go once you discard it. | The gateway restarted mid-reply, so this may not have finished. Discard it to send what's waiting. |
| The chat goes back to this message, and Forge answers your new one. What's removed can't be brought back. Anything Forge already did stays done: files it changed, commands it ran, messages it sent. | The chat goes back to here. This can't be undone, and what Forge already did stays done. |
| Allows commands like this one in every chat with Forge, from now on. *and, under the buttons,* “Always allow” covers commands like this one in every chat with Forge. | Always Allow: every chat with Forge, from now on. |
| Held because you stopped the reply. It goes with your next message. | Queued. It goes with your next message. |
