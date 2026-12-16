import Foundation

/// Temporary: `--log-new-line` (Debug) prints one line for each moment of an opening at the NEW
/// line (`ConversationOpening`), with the time: the moment, the row, its top, the end, and what
/// was done. Take this out, with `DemoReload`, once the openings are seen on screen.
enum NewLineLog {
    /// The load the last first moment waits for, to tell a touched one from one taken.
    @MainActor private static var awaited: Int?

    /// A moment that placed the chat. `top`: the row's from the content's top, if measured.
    @MainActor static func placed(
        _ moment: ConversationOpening.Moment, _ spot: ConversationOpening.Spot?, top: CGFloat?, byID: Bool = false,
        move: CGFloat?, in state: ConversationScrollState
    ) {
        if moment == .first { awaited = spot?.awaits } else if moment == .load { awaited = nil }
        guard enabled else { return }
        let end = state.viewport?.end
        let done: String
        if !state.followsEnd {
            done = "offset \(move ?? state.viewport?.offset ?? 0)" + (byID ? " (by id)" : "")
        } else if spot == nil {
            done = "end (touched)"
        } else if spot?.row == nil {
            done = "end (no row)"
        } else if byID {
            done = "end (by id)"
        } else if top == nil {
            done = "end (top unknown)"
        } else {
            done = "end (fits)"
        }
        let row = spot?.row.map(String.init) ?? "none"
        let measured = top.map { "\($0)" } ?? "unknown"
        print(line("\(name(moment)): row \(row), top \(measured), end \(end.map { "\($0)" } ?? "?"), \(done)"))
    }

    /// A moment with nothing to open at: the chat is left as it is.
    @MainActor static func left(_ moment: ConversationOpening.Moment) {
        if moment == .first { awaited = nil }
        guard enabled else { return }
        print(line(moment == .shownAgain ? "return: kept" : "\(name(moment)): end (no line)"))
    }

    /// iPhone: the opening's load asked the scroll view to put `row` at the top by its ID.
    @MainActor static func asked(row: Int) {
        guard enabled else { return }
        print(line("load: row \(row), scroll to it by id"))
    }

    /// A load came. The one the opening waited for, not taken as its moment: you touched the chat.
    @MainActor static func reloaded(_ load: Int, due: ConversationOpening.Moment?) {
        guard load == awaited else { return }
        awaited = nil
        guard enabled, due != .load else { return }
        print(line("load \(load): end (touched)"))
    }

    private static func name(_ moment: ConversationOpening.Moment) -> String {
        switch moment {
        case .first: "first"
        case .load: "load"
        case .shownAgain: "return"
        }
    }

    private static func line(_ text: String) -> String { "[new-line] \(Date.now.timeIntervalSince1970) \(text)" }

    #if DEBUG
        private static let enabled = ProcessInfo.processInfo.arguments.contains("--log-new-line")
    #else
        private static let enabled = false
    #endif
}
