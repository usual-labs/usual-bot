import Foundation

/// Where a chat with new messages opens: at the row the NEW line is drawn above, at its top, so a
/// long reply reads from its start. Decided at fixed moments, each at the first report of the
/// scroll view after it, from the line the chat captured as it opened (`ChatThread.openingLine`).
/// Nothing later undoes it, and at every other moment the conversation scrolls as it always has.
struct ConversationOpening {
    enum Moment: Equatable {
        /// The conversation's first layout.
        case first
        /// The first layout of the opening's own load: the chat opened on its saved copy, and the
        /// gateway's came. Only if nothing was touched since.
        case load
        /// Mac: a kept chat shown again.
        case shownAgain
    }

    /// What the conversation opens at, as the chat or room says at a moment.
    struct Spot: Equatable {
        /// The row the NEW line is drawn above, in the copy shown now; `nil` without one.
        var row: Int?
        /// The load to open at the line again, when the chat opened on its saved copy.
        var awaits: Int? = nil
    }

    /// iPhone opens at the line by the row's ID (`ScrollPosition`). Off, it opens as it did before
    /// this, at the end; the Mac is unchanged either way.
    static let onPhone = true

    /// iPhone: the scroll view was asked to put the row at the top itself, for the next report.
    var byID = false
    /// The moment waiting for the scroll view's next report.
    private(set) var due: Moment? = .first
    /// The load the opening waits for (`Moment.load`).
    private(set) var awaited: Int?
    /// That load, when a report made in it came before the conversation heard of the load: a
    /// switch's first layout comes before `onChange`, and a load's may too.
    private var loadOpened: Int?

    /// The scroll view reported, in transcript load `load`: the moment due, taken once.
    mutating func take(in load: Int) -> Moment? {
        if let awaited, awaited == load {
            due = .load
            self.awaited = nil
            loadOpened = load
        }
        defer { due = nil }
        return due
    }

    /// iPhone: the moment's move was asked for by ID, and the next report says where it went.
    mutating func again(_ moment: Moment) { due = moment }

    /// What the first moment found. Only the first waits for a load.
    mutating func found(_ spot: Spot?, at moment: Moment) {
        awaited = moment == .first ? spot?.awaits : nil
    }

    /// The transcript was loaded again: `true` when it's the load the opening waits for, or one a
    /// report placed the chat in already.
    mutating func reloaded(_ load: Int) -> Bool {
        defer {
            awaited = nil
            loadOpened = nil
        }
        if load == loadOpened { return true }
        guard load == awaited else { return false }
        due = .load
        return true
    }

    /// You scrolled, sent, jumped or went to the end: the opening's load goes to the end, as any.
    mutating func touched() {
        awaited = nil
        loadOpened = nil
        if due == .load { due = nil }
    }

    /// A jump to a named message wins over every moment of the opening.
    mutating func jumped() {
        awaited = nil
        loadOpened = nil
        due = nil
    }

    /// Mac: shown again. A conversation not yet reported keeps its first moment.
    mutating func shownAgain() {
        if due != .first { due = .shownAgain }
    }
}

extension ConversationScrollState {
    /// The moment's spot, at `top` from the content's top when the scroll view measured it. At the
    /// row's top while that's above the end; otherwise at the end, following it. `byID`: the
    /// scroll view put the row there itself (iPhone), so it follows the end only if it's there.
    mutating func open(at top: CGFloat?, byID: Bool = false) -> CGFloat? {
        guard let viewport else { return nil }
        if byID { return placeOpening(followsEnd: viewport.offset >= viewport.end - 1) }
        guard let top, top < viewport.end - 0.5 else { return placeOpening(followsEnd: true) }
        _ = placeOpening(followsEnd: false)
        return abs(top - viewport.offset) > 0.1 ? top : nil
    }
}
