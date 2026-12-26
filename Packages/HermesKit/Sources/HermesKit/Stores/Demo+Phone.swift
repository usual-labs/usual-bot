#if DEBUG
    import Foundation

    /// Scout's chat begins with it reading your iPhone's calendar (Phone access, `DemoPhone`) to find
    /// time for calls; `DemoHeldQueue` follows on. The reply's events are `DemoPhone.week`'s.
    enum DemoPhoneChat {
        /// More than 300 short made-up messages, so Scout's chat shows Load earlier messages
        /// and two loads. Generated in a loop; Scout has no demo state chosen by position.
        static func longHistory(endingAt end: Date) -> [HistoryMessage] {
            (1...320).map { index in
                HistoryMessage(
                    role: index.isMultiple(of: 2) ? "assistant" : "user",
                    text: "Scout note \(index).",
                    timestamp: end.addingTimeInterval(TimeInterval(index - 321) * 60).timeIntervalSince1970)
            }
        }

        static func history(endingAt end: Date) -> [HistoryMessage] {
            let turn: [(TimeInterval, HistoryMessage)] = [
                (-90, HistoryMessage(role: "user", text: "When am I free on Thursday to call some leads?")),
                (-40, HistoryMessage(role: "tool", name: "mobile_calendar_events", context: "Thursday")),
                (
                    0,
                    HistoryMessage(
                        role: "assistant",
                        text: """
                            Your iPhone's calendar has Thursday's design review at 9:00, lunch with Sam at \
                            12:30 and quarterly planning at 14:00, so you're free **10:00–12:30** and after \
                            **15:30**.
                            """)
                ),
            ]
            return turn.map { offset, message in
                HistoryMessage(
                    role: message.role, text: message.text, name: message.name, context: message.context,
                    timestamp: end.addingTimeInterval(offset).timeIntervalSince1970)
            }
        }
    }
#endif
