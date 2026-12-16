import Foundation
import HermesKit

/// Where a chat with new messages opens: at the row the NEW line is drawn above, so a long reply
/// reads from its start. Decided at fixed moments, from the line the chat found as it opened
/// (`ChatThread.openingLine`), each from the layout it's about. After a moment the chat rests at
/// that row or at the end, and stays there until you move it.
struct ConversationOpening {
    enum Moment: Equatable {
        /// The conversation's first layout, at the scroll view's first report.
        case first
        /// The first layout of the opening's own load: the chat opened on its saved copy while it
        /// was loading the gateway's. Only if nothing was touched since.
        case load
        /// Mac: a kept chat shown again, at the report that shows it.
        case shownAgain
    }

    /// What the conversation opens at, as the chat or room says at a moment: the row the NEW line
    /// is drawn above, in the copy shown now; `nil` when the line's message isn't in it.
    struct Spot: Equatable {
        var row: Int?
        /// You typed since the chat opened, so its load goes to the end.
        var typed = false
    }

    /// iPhone opens at the line, by the row's ID. Off, iPhone opens as it did before this: at the end.
    static let onPhone = true
    #if os(iOS)
        static let isOn = onPhone
    #else
        static let isOn = true

        /// The room left above the row, so its NEW label sits clear of what covers the top of the
        /// conversation: the header's fade (`fadeEnd`), or the bars pinned under the header when
        /// they reach past it (`barsEnd`, where the conversation starts). Both from its top.
        static func margin(fadeEnd: CGFloat?, barsEnd: CGFloat) -> CGFloat {
            max((fadeEnd ?? barsEnd + HeaderGlass.fade) - barsEnd, 0)
        }
    #endif

    /// iPhone: how long a move by ID has to land before the chat reads where it went (`settledByID`).
    static let byIDLands = Duration.milliseconds(500)

    /// The moment for the scroll view's next report: the first, or a kept chat shown again.
    private(set) var due: Moment? = .first
    /// The load the opening waits for, the one the chat was loading as it opened: until its first
    /// layout, a touch, or another load.
    private(set) var awaited: Int?
    /// Mac: that load's layout was reported before the conversation heard of the load.
    private var landed: Int?
    /// Mac: the row is pinned where the opening put it (`RowAnchor.pin`), until you move the chat.
    private(set) var keepsRow = false
    /// iPhone: the scroll view was asked to put the row at the top by its ID, and the move hasn't
    /// had its time yet (`byIDLands`).
    private(set) var byID = false
    /// Temporary: `--log-new-line` (Debug).
    var log = NewLineLog()
    /// iPhone: counts the moves by ID asked for, so a move's time is its own.
    private(set) var byIDAsks = 0

    /// The scroll view reported: the moment due, taken once.
    mutating func take() -> Moment? {
        defer { due = nil }
        return due
    }

    /// A moment found a line to open at. Only the first waits for a load.
    mutating func found(at moment: Moment, awaiting load: Int?) {
        awaited = moment == .first ? load : nil
    }

    /// Mac: the first layout of `load` held the opening's row, or didn't (`RowAnchor.Landing`).
    /// `true` when it's the load the opening waits for.
    mutating func landed(in load: Int) -> Bool {
        guard awaited == load else { return false }
        awaited = nil
        landed = load
        return true
    }

    /// The transcript was loaded again. `true` for the opening's own load: its first layout places
    /// the chat (Mac), or the scroll view puts it at the row by ID (iPhone), not the end.
    mutating func reloaded(_ load: Int) -> Bool {
        defer { landed = nil }
        if load == landed || load == awaited { return true }
        awaited = nil
        keepsRow = false
        return false
    }

    /// iPhone: the opening's own load came, taken once.
    mutating func takeLoad(_ load: Int) -> Bool {
        guard awaited == load else { return false }
        awaited = nil
        return true
    }

    /// The chat stopped loading, at load `load`: one the opening waited for that hasn't come won't.
    mutating func stoppedLoading(at load: Int) {
        if let awaited, awaited > load { self.awaited = nil }
    }

    /// Mac: the row is pinned, or not.
    mutating func keeps(_ row: Bool) { keepsRow = row }

    /// iPhone: asked for a move by ID, or its time is up.
    mutating func movesByID(_ asked: Bool) {
        byID = asked
        if asked { byIDAsks += 1 }
    }

    /// You scrolled, by hand or with the keys, sent or held a message, or went to the end: the
    /// opening's load goes to the end, as any does, and the row isn't kept where it was put.
    mutating func touched() {
        awaited = nil
        landed = nil
        keepsRow = false
        byID = false
    }

    /// A jump to a named message wins over every moment of the opening.
    mutating func jumped() {
        touched()
        due = nil
    }

    /// Mac: shown again, which a load still to come doesn't move. A conversation not yet
    /// reported keeps its first moment.
    mutating func shownAgain() {
        awaited = nil
        if due != .first { due = .shownAgain }
    }
}

extension ConversationScrollState {
    /// Mac: the scroll view reported. Where the opening puts the chat; `nil` when it does nothing.
    /// `anchor` says what the layout of the load the opening waits for did, whether the row
    /// pinned could be kept, and where the rows of this report's layout are; `spot` asks the chat
    /// where it opens at a moment; `awaiting` is the load the chat is loading, if it is.
    mutating func openingReport(
        shown: Bool, anchor: RowAnchor, scale: CGFloat, margin: CGFloat, awaiting: Int?,
        spot: (ConversationOpening.Moment) -> ConversationOpening.Spot?
    ) -> CGFloat?? {
        // A layout left too little below the row pinned to keep it at the top: the end.
        if anchor.takeLost() {
            opening.log.lost()
            opening.keeps(false)
            return .some(placeOpening(followsEnd: true))
        }
        if let landing = anchor.takeLanding(), opening.landed(in: landing.load) {
            let typed = spot(.load)?.typed ?? false
            opening.log.landed(landing.load, row: landing.row, shown: shown, typed: typed)
            // Its row held at the top in that layout, or the end, as any load.
            guard let row = landing.row, shown else {
                opening.keeps(false)
                return .some(placeOpening(followsEnd: true))
            }
            anchor.pin(row, margin: margin)
            opening.keeps(true)
            _ = placeOpening(followsEnd: false)
            return .some(nil)
        }
        guard shown, let moment = opening.take() else { return nil }
        guard let found = spot(moment) else {
            opening.log.left(moment)
            return nil
        }
        opening.found(at: moment, awaiting: awaiting)
        opening.log.found(moment, awaiting: awaiting)
        let top = found.row.flatMap(anchor.top(of:)).map { max((($0 - margin) * scale).rounded(.up) / scale, 0) }
        let move = open(at: top)
        if !followsEnd, let row = found.row { anchor.pin(row, margin: margin) }
        opening.keeps(!followsEnd)
        let follows = followsEnd
        opening.log.placed(moment, row: found.row, measured: top != nil, followsEnd: follows)
        return .some(move)
    }

    /// Mac: after any change. Moved, or sent to the end, the opening's row is no longer kept where
    /// it was put.
    func unpinUnlessKept(_ anchor: RowAnchor) {
        if !opening.keepsRow || followsEnd { anchor.unpin() }
    }

    /// iPhone: the scroll view reported. Where the opening puts the chat, and the row to scroll
    /// to by its ID: the scroll view finds the row's place itself.
    mutating func openingReportByID(
        awaiting: Int?, spot: (ConversationOpening.Moment) -> ConversationOpening.Spot?
    ) -> (move: CGFloat??, row: Int?) {
        // Asking for the move decided where the chat is. A report from before it lands still
        // shows the end: it moves nothing, and doesn't make the chat follow the end.
        if opening.byID {
            let seen = viewport
            opening.log.reportedByID(seen)
            return (.some(nil), nil)
        }
        guard let moment = opening.take() else { return (nil, nil) }
        guard let found = spot(moment) else {
            opening.log.left(moment)
            return (nil, nil)
        }
        opening.found(at: moment, awaiting: awaiting)
        opening.log.found(moment, awaiting: awaiting)
        return byID(found, at: moment)
    }

    /// iPhone: the transcript was loaded again; for the opening's own load, the same as a report.
    mutating func openingLoadByID(
        _ load: Int, spot: (ConversationOpening.Moment) -> ConversationOpening.Spot?
    ) -> (move: CGFloat??, row: Int?) {
        guard opening.takeLoad(load) else { return (nil, nil) }
        return byID(spot(.load) ?? .init(row: nil), at: .load)
    }

    private mutating func byID(
        _ spot: ConversationOpening.Spot, at moment: ConversationOpening.Moment
    ) -> (move: CGFloat??, row: Int?) {
        guard let row = spot.row else {
            let seen = viewport
            opening.log.atEnd(moment, typed: spot.typed, viewport: seen)
            return (.some(placeOpening(followsEnd: true)), nil)
        }
        opening.log.asked(moment, row: row)
        opening.movesByID(true)
        _ = placeOpening(followsEnd: false)
        return (.some(nil), row)
    }

    /// iPhone: move `ask` by ID has had its time (`ConversationOpening.byIDLands`). At the end, the
    /// row couldn't come to the top: the chat follows the end, where it already is, as before.
    mutating func settledByID(_ ask: Int) -> CGFloat? {
        guard opening.byID, ask == opening.byIDAsks else { return nil }
        opening.movesByID(false)
        let seen = viewport
        guard let viewport, viewport.offset >= viewport.end - 1 else {
            opening.log.settledByID(followsEnd: false, viewport: seen)
            return nil
        }
        opening.log.settledByID(followsEnd: true, viewport: seen)
        return placeOpening(followsEnd: true)
    }

    /// The moment's spot, `top` from the content's top in this report's layout: there while it's
    /// above the end; otherwise the end, following it.
    mutating func open(at top: CGFloat?) -> CGFloat? {
        guard let viewport else { return nil }
        guard let top, top < viewport.end - 0.5 else { return placeOpening(followsEnd: true) }
        _ = placeOpening(followsEnd: false)
        return abs(top - viewport.offset) > 0.1 ? top : nil
    }
}

/// What a chat's view keeps of its opening (`TranscriptView`): the line it opened at, and how
/// often the draft had been edited by then. A reference, set as the scroll view reports, which
/// SwiftUI doesn't watch.
final class OpeningLine {
    private(set) var line: NewLine?
    private var edits = 0

    /// The line to open at, at `moment`: at the opening's own load, the one found before, unless
    /// the draft was edited since, even back to the same words; at the others, the chat's now.
    func line(at moment: ConversationOpening.Moment, now: @autoclosure () -> NewLine?, edits: Int) -> NewLine? {
        if moment == .load { return edits == self.edits ? line : nil }
        line = now()
        self.edits = edits
        return line
    }

    /// The draft was edited since the line was found.
    func typed(since edits: Int) -> Bool { line != nil && edits != self.edits }
}
