#if DEBUG
    import Foundation

    /// Temporary, Debug only: launch arguments that open Scribe's demo chat on a saved copy and show
    /// the gateway's copy a moment after it's on screen, to see where a chat opening at its NEW line
    /// lands. Take this out with `NewLineLog`.
    ///
    /// - `--demo-reload-after <ms>`: the gateway's copy comes that long after the chat is on screen.
    ///   The same rows.
    /// - `--demo-stale-cache`: the saved copy lacks the unread reply, and the reload brings it.
    /// - `--demo-reload-taller`: your message just above the line is longer in the gateway's copy.
    enum DemoReload {
        @MainActor static func apply(
            to thread: ChatThread?, history: [HistoryMessage], arguments: [String] = ProcessInfo.processInfo.arguments
        ) {
            guard let thread, let index = arguments.firstIndex(of: "--demo-reload-after"),
                index + 1 < arguments.count, let ms = Int(arguments[index + 1]), let reply = history.last
            else { return }
            var saved = history
            if arguments.contains("--demo-stale-cache") {
                saved.removeLast()
                // Read up to just before the reply, so the line has no message in the saved copy.
                thread.lastViewed = reply.date?.addingTimeInterval(-60)
            }
            var reloaded = history
            // The message of yours the reply answers: a plain row just above the line's.
            if arguments.contains("--demo-reload-taller"),
                let above = reloaded.dropLast().lastIndex(where: {
                    $0.role == "user" && $0.displayKind == nil && $0.text != nil
                })
            {
                reloaded[above] = longer(reloaded[above])
            }
            thread.showDemoSavedCopy(saved, then: reloaded, after: .milliseconds(ms))
        }

        private static func longer(_ message: HistoryMessage) -> HistoryMessage {
            let more = (1...6).map { "Line \($0) the saved copy didn't have, to make this message taller." }
            return HistoryMessage(
                role: message.role, text: ([message.text ?? ""] + more).joined(separator: "\n\n"), name: message.name,
                context: message.context, toolCallId: message.toolCallId, timestamp: message.timestamp,
                rowId: message.rowId, reactions: message.reactions, displayKind: message.displayKind,
                displayText: message.displayText, args: message.args)
        }
    }
#endif
