#if DEBUG
    import Foundation

    /// Real Bot Chats, anonymized, as the gateway sends a chat's history: the demo's long
    /// conversations, so scrolling, switching and search meet what a working Bot accumulates.
    /// `scripts/demo-chats.py` writes them; the anonymized sources live outside this repository.
    enum DemoChats {
        /// `json`'s rows, moved in time so the last one lands at `end` and the gaps between them stay.
        static func history(_ json: String, endingAt end: Date) -> [HistoryMessage] {
            guard let rows = try? JSONDecoder.gateway.decode([HistoryMessage].self, from: Data(json.utf8)),
                let last = rows.last(where: { $0.timestamp != nil })?.timestamp
            else { return [] }
            let shift = end.timeIntervalSince1970 - last
            return rows.map { row in
                HistoryMessage(
                    role: row.role, text: row.text, name: row.name, context: row.context,
                    toolCallId: row.toolCallId, timestamp: row.timestamp.map { $0 + shift }, rowId: row.rowId,
                    reactions: row.reactions, displayKind: row.displayKind, displayText: row.displayText,
                    args: row.args)
            }
        }
    }
#endif
