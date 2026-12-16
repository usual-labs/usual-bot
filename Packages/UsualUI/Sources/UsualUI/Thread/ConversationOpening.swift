import Foundation
import HermesKit

/// Where a chat with new messages opens: at the row the NEW line is drawn above, so a long reply
/// reads from its start. Decided at fixed moments, from the line the chat found as it opened
/// (`ChatThread.openingLine`), each from the layout it's about. Nothing later undoes it, and at
/// every other moment the conversation scrolls as it always has.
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
    }

    /// iPhone opens at the line, by the row's ID. Off, iPhone opens as it did before this: at the end.
    static let onPhone = true
    #if os(iOS)
        static let isOn = onPhone
        static let margin: CGFloat = 0
    #else
        static let isOn = true
        /// Room above the row, so the NEW line is clear of the header's fade where no bar is
        /// pinned under the header.
        static let margin = HeaderGlass.fade
    #endif

    /// The moment for the scroll view's next report: the first, or a kept chat shown again.
    private(set) var due: Moment? = .first
    /// The load the opening waits for, the one the chat was loading as it opened: until its first
    /// layout, a touch, or another load.
    private(set) var awaited: Int?
    /// Mac: that load's layout was reported before the conversation heard of the load.
    private var landed: Int?
    /// iPhone: the scroll view was asked to put the row at the top by its ID; its next report
    /// says where it went.
    private(set) var byID = false
    /// Temporary: `--log-new-line` (Debug).
    var log = NewLineLog()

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

    /// iPhone: asked for a move by ID, or told where it went.
    mutating func movesByID(_ asked: Bool) { byID = asked }

    /// You scrolled, by hand or with the keys, sent or held a message, or went to the end: the
    /// opening's load goes to the end, as any does.
    mutating func touched() {
        awaited = nil
        landed = nil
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
    /// `anchor` says what the layout of the load the opening waits for did, and where the rows
    /// of this report's layout are; `spot` asks the chat where it opens at a moment; `awaiting`
    /// is the load the chat is loading, if it is.
    mutating func openingReport(
        shown: Bool, anchor: RowAnchor, scale: CGFloat, awaiting: Int?,
        spot: (ConversationOpening.Moment) -> ConversationOpening.Spot?
    ) -> CGFloat?? {
        if let landing = anchor.takeLanding(), opening.landed(in: landing.load) {
            let row = spot(.load)?.row
            let (top, seen) = (row.flatMap(anchor.top(of:)), viewport)
            opening.log.landed(landing.load, row: row, top: top, held: landing.placed, shown: shown, viewport: seen)
            // Its row held at the top in that layout, or the end, as any load.
            guard landing.placed, shown else { return .some(placeOpening(followsEnd: true)) }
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
        let margin = ConversationOpening.margin
        let top = found.row.flatMap(anchor.top(of:)).map { max((($0 - margin) * scale).rounded(.up) / scale, 0) }
        let move = open(at: top)
        // The row is the one held, so nothing above it moves it.
        if !followsEnd, let row = found.row { anchor.hold(row, margin: margin) }
        let (rowTop, follows, seen) = (found.row.flatMap(anchor.top(of:)), followsEnd, viewport)
        opening.log.placed(moment, row: found.row, top: rowTop, move: move, followsEnd: follows, viewport: seen)
        return .some(move)
    }

    /// iPhone: the scroll view reported. Where the opening puts the chat, and the row to scroll
    /// to by its ID: the scroll view finds the row's place itself, and its next report says where
    /// that is.
    mutating func openingReportByID(
        awaiting: Int?, spot: (ConversationOpening.Moment) -> ConversationOpening.Spot?
    ) -> (move: CGFloat??, row: Int?) {
        if opening.byID {
            opening.movesByID(false)
            guard let viewport else { return (nil, nil) }
            let move = placeOpening(followsEnd: viewport.offset >= viewport.end - 1)
            let follows = followsEnd
            opening.log.movedByID(followsEnd: follows, viewport: viewport)
            return (.some(move), nil)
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
            let move = placeOpening(followsEnd: true)
            let seen = viewport
            opening.log.placed(moment, row: nil, top: nil, move: move, followsEnd: true, viewport: seen)
            return (.some(move), nil)
        }
        opening.movesByID(true)
        opening.log.asked(moment, row: row)
        return (.some(nil), row)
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
}
