import Foundation

/// Temporary: `--log-new-line` (Debug) prints one line for each moment of an opening at the NEW
/// line (`ConversationOpening`), with the time: the moment, the row, its top and the end from the
/// content's top, and what was done. One per conversation, kept with its opening. Take this out,
/// with `DemoReload`, once the openings are seen on screen.
struct NewLineLog {
    /// The load this conversation's opening waits for, until its layout is reported or a load
    /// comes: one that comes while it's no longer awaited was touched.
    private var awaited: Int?
    /// iPhone: the moment that asked the scroll view to move by ID.
    private var asked: ConversationOpening.Moment?

    /// A moment found a line; the first may wait for a load.
    mutating func found(_ moment: ConversationOpening.Moment, awaiting: Int?) {
        if moment == .first { awaited = awaiting } else { awaited = nil }
    }

    /// Mac: a moment that placed the chat. `top`: where the chat goes for the row, if measured.
    func placed(
        _ moment: ConversationOpening.Moment, row: Int?, top: CGFloat?, move: CGFloat?, followsEnd: Bool,
        viewport: ConversationViewport?
    ) {
        let done: String
        if !followsEnd {
            done = "offset \(move ?? viewport?.offset ?? 0)"
        } else if row == nil {
            done = "end (no row)"
        } else if top == nil {
            done = "end (top unknown)"
        } else {
            done = "end (fits)"
        }
        let name = Self.name(moment)
        Self.print("\(name): row \(Self.text(row)), top \(Self.text(top)), end \(Self.end(viewport)), \(done)")
    }

    /// A moment with nothing to open at: the chat is left as it is.
    func left(_ moment: ConversationOpening.Moment) {
        Self.print(moment == .shownAgain ? "return: kept" : "\(Self.name(moment)): end (no line)")
    }

    /// Mac: the first layout of the opening's own load was reported. `top`: the row's, measured
    /// in that layout.
    mutating func landed(
        _ load: Int, row: Int?, top: CGFloat?, held: Bool, shown: Bool, viewport: ConversationViewport?
    ) {
        awaited = nil
        let done = held && shown ? "offset \(viewport?.offset ?? 0) (held)" : shown ? "end (not held)" : "end (hidden)"
        Self.print("load \(load): row \(Self.text(row)), top \(Self.text(top)), end \(Self.end(viewport)), \(done)")
    }

    /// iPhone: asked the scroll view to put `row` at the top by its ID.
    mutating func asked(_ moment: ConversationOpening.Moment, row: Int) {
        asked = moment
        Self.print("\(Self.name(moment)): row \(row), scroll to it by id")
    }

    /// iPhone: the report after a move by ID.
    mutating func movedByID(followsEnd: Bool, viewport: ConversationViewport?) {
        let moment = asked.map(Self.name) ?? "?"
        asked = nil
        let done = followsEnd ? "end" : "offset \(viewport?.offset ?? 0)"
        Self.print("\(moment): row at the top, end \(Self.end(viewport)), \(done) (by id)")
    }

    /// A load came. The one the opening waited for, no longer awaited before its layout: touched.
    mutating func reloaded(_ load: Int, stillAwaited: Bool) {
        guard load == awaited, !stillAwaited else { return }
        awaited = nil
        Self.print("load \(load): end (touched)")
    }

    private static func name(_ moment: ConversationOpening.Moment) -> String {
        switch moment {
        case .first: "first"
        case .load: "load"
        case .shownAgain: "return"
        }
    }

    private static func text(_ value: (some CustomStringConvertible)?) -> String {
        value.map(\.description) ?? "none"
    }

    private static func end(_ viewport: ConversationViewport?) -> String { text(viewport?.end) }

    private static func print(_ text: String) {
        guard enabled else { return }
        Swift.print("[new-line] \(Date.now.timeIntervalSince1970) \(text)")
    }

    #if DEBUG
        private static let enabled = ProcessInfo.processInfo.arguments.contains("--log-new-line")
    #else
        private static let enabled = false
    #endif
}
