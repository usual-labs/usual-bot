#if DEBUG
    import Foundation

    extension AppModel {
        /// Atlas was started over once, twelve days ago, so its profile lists one earlier chat to
        /// read and its chat opens under a "New chat" line. Atlas is idle with nothing waiting, so
        /// New Chat works there too.
        func addDemoEarlierChat(now: Date) {
            let ended = now.addingTimeInterval(-12 * 86_400)
            let started = ended.addingTimeInterval(-3 * 86_400)
            let earlier = EarlierChat(
                id: DemoEarlierChats.atlasID, endedAt: ended, startedAt: started,
                preview: "Postgres full-text search is enough until about a million pages.")
            let lines: [(String, String)] = [
                ("user", "What should we use for docs search? We have about 40,000 pages."),
                (
                    "assistant",
                    "At 40,000 pages, **Postgres full-text search** is enough. You already run Postgres, it needs no new service, and it stays fast well past your size."
                ),
                ("user", "When would we outgrow it?"),
                (
                    "assistant",
                    "Postgres full-text search is enough until about a million pages, or once you want search by meaning rather than by words. Then a vector store is worth a look."
                ),
            ]
            let step = ended.timeIntervalSince(started) / Double(lines.count)
            let history = lines.enumerated().map { index, line in
                HistoryMessage(
                    role: line.0, text: line.1,
                    timestamp: started.addingTimeInterval(step * Double(index)).timeIntervalSince1970)
            }
            DemoEarlierChats.keep(ThreadState(history: history, running: false).items, as: earlier.id)
            drafts[earlier: "atlas"] = [earlier]
            threads["atlas"]?.earlierChats = [earlier]
        }
    }

    extension DemoEarlierChats {
        static let atlasID = "demo-earlier-atlas"
    }
#endif
