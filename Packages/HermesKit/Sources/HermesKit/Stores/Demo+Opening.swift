#if DEBUG
    import Foundation

    /// Temporary, Debug only: launch arguments that open Scribe's demo chat on a saved copy, not
    /// attached, and load the gateway's copy a moment after it's on screen, through the real attach
    /// or catch-up, to see where a chat opening at its NEW line lands. Revert with its commit.
    ///
    /// - `--demo-load-after <ms>`: the gateway's copy comes that long after the chat is on screen.
    /// - `--demo-stale-cache`: the saved copy lacks the unread reply, read up to just before it.
    /// - `--demo-catch-up`: the reply comes as events caught up after a drop, not a full load.
    enum DemoOpening {
        @MainActor static func apply(
            to thread: ChatThread?, history: [HistoryMessage], arguments: [String] = ProcessInfo.processInfo.arguments
        ) {
            guard let thread, let index = arguments.firstIndex(of: "--demo-load-after"),
                index + 1 < arguments.count, let ms = Int(arguments[index + 1]), let reply = history.last
            else { return }
            let stale = arguments.contains("--demo-stale-cache")
            thread.showDemoSavedCopy(
                stale ? Array(history.dropLast()) : history,
                readUpTo: stale ? reply.date?.addingTimeInterval(-30) : nil, then: history,
                after: .milliseconds(ms), catchUp: arguments.contains("--demo-catch-up"))
        }
    }
#endif
