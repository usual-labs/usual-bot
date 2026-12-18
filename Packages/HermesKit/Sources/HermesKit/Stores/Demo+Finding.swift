#if DEBUG
    import Foundation

    extension AppModel {
        /// Three pins in Scribe's long chat, so the pinned bar shows: your first message and two
        /// replies from further on. Kept in memory, as the demo's drafts are.
        func addDemoPins() {
            guard let items = threads["scribe"]?.state.items, drafts[pins: "scribe"].isEmpty else { return }
            let yours = items.filter { if case .user = $0.content { true } else { false } }
            let replies = items.filter {
                if case .assistant(let text) = $0.content { text.count > 120 } else { false }
            }
            guard let first = yours.first, replies.count > 3 else { return }
            drafts[pins: "scribe"] = [
                PinnedMessage(first, author: String(localized: "You")),
                PinnedMessage(replies[replies.count / 3], author: "Scribe"),
                PinnedMessage(replies[replies.count * 2 / 3], author: "Scribe"),
            ].compactMap { $0 }
        }
    }

    enum DemoFinding {
        /// `history` with one of your messages replying to a Bot's reply from before it, quoted as
        /// the app sends a reply, so tapping the quote has a message to go to.
        static func quoting(_ history: [HistoryMessage], author: String) -> [HistoryMessage] {
            let replies = history.indices.filter {
                history[$0].role == "assistant" && (history[$0].text?.count ?? 0) > 120
            }
            guard replies.count > 2 else { return history }
            let quoted = replies[replies.count / 2]
            guard let reply = history[quoted].text,
                let answer = history[(quoted + 1)...].firstIndex(where: isYours),
                let words = history[answer].text
            else { return history }
            let plain = MessageSearch.plain(reply)
            let excerpt = plain.count > 120 ? String(plain.prefix(120)) + "…" : plain
            var result = history
            let row = history[answer]
            result[answer] = HistoryMessage(
                role: row.role, text: "> \(author): \(excerpt)\n\n\(words)", name: row.name, context: row.context,
                toolCallId: row.toolCallId, timestamp: row.timestamp, rowId: row.rowId, reactions: row.reactions,
                displayKind: row.displayKind, displayText: row.displayText, args: row.args)
            return result
        }

        /// A message you typed: no kind, and read as yours, not a notice Hermes stored as a user row.
        private static func isYours(_ row: HistoryMessage) -> Bool {
            guard row.role == "user", row.displayKind == nil, let text = row.text else { return false }
            if case .user = GatewayTurn.content(text: text, kind: nil, title: nil) { return true }
            return false
        }
    }
#endif
