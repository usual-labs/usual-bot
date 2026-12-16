import Foundation

/// Temporary: `--log-new-line` (Debug) prints one line for each moment of an opening at the NEW
/// line (`ConversationOpening`), with the time. One per conversation, kept with its opening. Take
/// this out, with `DemoReload`, once the openings are seen on screen.
///
/// Mac: what was done, then where the row is once the move and the layout are over, from the
/// scroll view as it is then: its top and the end from the content's top, the scroll view's
/// offset, and the row's y from the top of the window. `(held)` only with the row in sight.
/// iPhone: the move asked for by ID, the next report, and where the chat rests once the move has
/// had its time.
struct NewLineLog {
    /// The load this conversation's opening waits for, until its layout is reported or a load
    /// comes: one that comes while it's no longer awaited was touched.
    private var awaited: Int?
    /// iPhone: the moment that asked the scroll view to move by ID, until its next report.
    private var asked: String?
    /// iPhone: the moment of the move by ID under way, until it settles.
    private var settling: String?
    /// Mac: a line to finish once the move and the layout are over (`flush`).
    private var pending: (text: String, row: Int?, held: Bool)?

    /// A moment found a line; the first may wait for a load.
    mutating func found(_ moment: ConversationOpening.Moment, awaiting: Int?) {
        awaited = moment == .first ? awaiting : nil
    }

    /// A moment with nothing to open at: the chat is left as it is.
    func left(_ moment: ConversationOpening.Moment) {
        Self.say(moment == .shownAgain ? "return: kept" : "\(Self.name(moment)): end (no line)")
    }

    /// A load came. The one the opening waited for, no longer awaited before its layout: touched.
    mutating func reloaded(_ load: Int, stillAwaited: Bool) {
        guard load == awaited, !stillAwaited else { return }
        awaited = nil
        Self.say("load \(load): end (touched)")
    }

    /// Mac: a moment placed the chat at its row (`followsEnd` false), or at the end.
    mutating func placed(_ moment: ConversationOpening.Moment, row: Int?, measured: Bool, followsEnd: Bool) {
        let name = Self.name(moment)
        if !followsEnd {
            pending = (name, row, false)
        } else {
            let reason = row == nil ? "no row" : measured ? "fits" : "top unknown"
            pending = ("\(name): row \(Self.text(row)), end (\(reason))", nil, false)
        }
    }

    /// Mac: the first layout of the opening's own load was reported.
    mutating func landed(_ load: Int, row: Int?, shown: Bool, typed: Bool) {
        awaited = nil
        guard let row, shown else {
            let reason = typed ? "touched" : shown ? "not held" : "hidden"
            pending = ("load \(load): end (\(reason))", nil, false)
            return
        }
        pending = ("load \(load)", row, true)
    }

    /// Mac: the rows ended too soon below the pinned row.
    mutating func lost() { pending = ("pin lost: end", nil, false) }

    #if os(macOS)
        /// Mac: prints what's pending, once the move and the layout under way are over.
        @MainActor mutating func flush(_ link: TranscriptScrollLink) {
            guard let pending else { return }
            self.pending = nil
            Task { @MainActor [weak link] in
                guard let link, let view = link.view else { return }
                let viewport = view.viewport
                let end = "end \(viewport.end), offset \(viewport.offset)"
                guard let row = pending.row, let top = link.anchor.top(of: row) else {
                    Self.say("\(pending.text), \(end)")
                    return
                }
                let y = top - viewport.offset + view.insets.top
                let inSight = y >= view.insets.top - 0.5 && y < view.insets.top + viewport.height
                let held = pending.held ? (inSight ? " (held)" : " (not in sight)") : inSight ? "" : " (not in sight)"
                Self.say("\(pending.text): row \(row), top \(top), \(end), row at y \(y) in the window\(held)")
            }
        }
    #endif

    /// iPhone: asked the scroll view to put `row` at the top by its ID.
    mutating func asked(_ moment: ConversationOpening.Moment, row: Int) {
        asked = Self.name(moment)
        settling = asked
        Self.say("\(Self.name(moment)): row \(row), scroll to it by id")
    }

    /// iPhone: nothing to move to by ID at a moment: the end.
    func atEnd(_ moment: ConversationOpening.Moment, typed: Bool, viewport: ConversationViewport?) {
        let reason = typed ? "touched" : "no row"
        Self.say("\(Self.name(moment)): row none, end \(Self.text(viewport?.end)), end (\(reason))")
    }

    /// iPhone: a report while the move by ID lands; the first after asking is printed.
    mutating func reportedByID(_ viewport: ConversationViewport?) {
        guard let moment = asked else { return }
        asked = nil
        Self.say("\(moment): next report offset \(Self.text(viewport?.offset)), end \(Self.text(viewport?.end))")
    }

    /// iPhone: the move by ID had its time.
    mutating func settledByID(followsEnd: Bool, viewport: ConversationViewport?) {
        let moment = settling ?? "?"
        settling = nil
        let rest = followsEnd ? "at the end, follows it" : "at the line"
        let place = "offset \(Self.text(viewport?.offset)), end \(Self.text(viewport?.end))"
        Self.say("\(moment): rests at \(place) (\(rest))")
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

    static func say(_ text: String) {
        guard enabled else { return }
        Swift.print("[new-line] \(Date.now.timeIntervalSince1970) \(text)")
    }

    #if DEBUG
        private static let enabled = ProcessInfo.processInfo.arguments.contains("--log-new-line")
    #else
        private static let enabled = false
    #endif
}
