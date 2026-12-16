#if DEBUG
    /// Unread replies of different lengths, to see where a chat opens. A chat with new messages opens
    /// at the first one, unless all that's new fits on screen with the end: Scribe's and the room's
    /// are taller than an iPhone's screen, Atlas's short one fits.
    enum DemoUnread {
        /// What Scribe's last reply answers.
        static let scribeAsk = [
            HistoryMessage(
                role: "user", text: "Can you write two headline options for the launch post, and say which you'd pick?")
        ]

        /// Scribe's last reply. Its first line is the chat's preview.
        static let scribeReply = """
            Two headline options for the launch post.

            ## 1. Search that keeps up

            Docs search now finds what you meant, not just what you typed. We moved it to a new index \
            that holds all 40,000 pages and answers in under 300 ms, even on the busiest days.

            - Results rank exact titles first, then the pages that explain them.
            - A typo or a plural no longer hides the page you need.
            - The old search stays as a fallback, so nothing breaks while we watch the numbers.

            ## 2. Find anything in your docs

            Every page, every release note and every guide, searchable in one box. Type a question the \
            way you'd ask a teammate and get the page that answers it.

            - Built on the same docs you already have: nothing to move or tag.
            - Fast on a phone, a slow train or a hotel's Wi-Fi.
            - Two weeks of side-by-side numbers before it becomes the default.

            ## Which I'd pick

            The first. It says what changed and why it matters, and it leads with speed, which is what \
            people complained about most in last quarter's survey. The second reads better as a \
            subheading under it.

            Both fit under 600 words with the demo video at the top. Tell me which one, or answer the \
            question below, and I'll send the final draft to Forge for the release page.
            """

        /// The room's last message, from Forge. Its first line is the room's preview.
        static let roomReply = """
            The migration ran on staging, so search is ready for Thursday.

            Here's where everything stands:

            1. **Index.** All 40,000 pages are in, and the nightly job finished in 14 minutes.
            2. **Fallback.** The old search answers when the new one errors or takes over 300 ms. \
            I forced both on staging and the page never noticed.
            3. **Numbers.** The search dashboard compares the two side by side from tomorrow morning.
            4. **Flag.** Search ships behind `search_v2`, on for staff first, then everyone on Friday \
            if the numbers hold.

            Still open:

            - Scribe's post needs a headline before it goes on the release page.
            - Atlas wants a week of real queries before we drop the old index.
            - Someone should tell support what changed, so the first tickets don't surprise them.

            I'll watch staging tonight and post here if anything moves.
            """
    }
#endif
