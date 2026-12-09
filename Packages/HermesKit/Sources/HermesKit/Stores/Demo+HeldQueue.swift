#if DEBUG
    import Foundation

    /// Scout's chat: a reply you stopped on Hermes 1.0, which holds the two messages queued behind
    /// it until you resume them or send another.
    enum DemoHeldQueue {
        static let ask = "Find leads for next week: design studios in Lisbon that might need a CRM."
        static let held = [
            "Only studios with fewer than 50 people.",
            "Then draft a short intro email for the top three.",
        ]

        /// `earlier` is what the chat shows before it (`DemoPhoneChat`).
        @MainActor static func show(
            in threads: inout [Contact.ID: ChatThread], stoppedAt date: Date, after earlier: [HistoryMessage] = []
        ) {
            var state = ThreadState(
                history: earlier + [
                    HistoryMessage(
                        role: "user", text: ask, timestamp: date.addingTimeInterval(-70).timeIntervalSince1970),
                    HistoryMessage(
                        role: "assistant",
                        text: """
                            Three new leads for next week so far:

                            1. **Atelier Norte**, 24 people, still tracking clients in spreadsheets.
                            2. **Casa Mar Studio**, 61 people, hiring an operations lead.
                            """,
                        timestamp: date.timeIntervalSince1970),
                ], running: false)
            state.addNotice(ThreadState.stopped)
            let thread = ChatThread.sample("scout", state: state)
            thread.queue = held.enumerated().map { index, text in
                QueuedMessage(id: "demo-held-\(index + 1)", text: text, admissionID: "demo")
            }
            thread.ownerHoldsQueue = true
            thread.gatewayHoldsQueue = true
            threads["scout"] = thread
        }
    }
#endif
