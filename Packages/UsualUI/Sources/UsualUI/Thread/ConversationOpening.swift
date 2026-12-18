import Foundation
import HermesKit

/// Where a chat with new messages opens: at the row the NEW line is drawn above, so a long reply
/// reads from its start. Decided at fixed moments, from the line the chat found as it opened
/// (`ChatThread.openingLine`), each from the layout it's about. After a moment the chat rests at
/// that row or at the end, and stays there until you move it. The Mac places the row from its
/// scroll view's layout (`openingReport`); iPhone from where the NEW line reports it's laid out
/// (`phoneOpening`).
struct ConversationOpening {
    enum Moment: Equatable {
        /// The conversation's first layout, at the scroll view's first report.
        case first
        /// The first layout of the opening's own load: the chat opened on its saved copy while it
        /// was loading the gateway's. Only if nothing was touched since.
        case load
        /// Mac: a kept chat shown again, at the report that shows it.
        case shownAgain
        /// iPhone: a load left the chat on screen with a NEW line (`ChatThread.lineLoads`): the
        /// replies it brought, or the line it found, before you moved the chat.
        case lineLoad
    }

    /// What the conversation opens at, as the chat or room says at a moment: the row the NEW line
    /// is drawn above, in the copy shown now; `nil` when the line's message isn't in it.
    struct Spot: Equatable {
        var row: Int?
    }

    /// The item a chat's page holds before its NEW line is placed: the one it opens at.
    static func opensAt(_ line: @autoclosure () -> NewLine?, in items: [TranscriptItem]) -> Int? {
        line()?.itemID(in: items)
    }

    /// iPhone: the room left between the bar and the NEW line's top, whatever sits at the top of
    /// the conversation (the navigation bar, the call bar): the line's own padding sets its rule
    /// a little lower.
    static let phoneGap: CGFloat = 4

    #if os(macOS)
        /// The room left above the row, so its NEW label sits clear of what covers the top of the
        /// conversation: the header's fade (`fadeEnd`), or the bars pinned under the header when
        /// they reach past it (`barsEnd`, where the conversation starts). Both in the chat's pane,
        /// as they are when the row is placed, so a bar that comes or goes keeps the rule.
        static func margin(fadeEnd: CGFloat?, barsEnd: CGFloat) -> CGFloat {
            max((fadeEnd ?? barsEnd + HeaderGlass.fade) - barsEnd, 0)
        }
    #endif

    /// The moment for the scroll view's next report: the first, or a kept chat shown again.
    private(set) var due: Moment? = .first
    /// The load the opening waits for, the one the chat was loading as it opened: until its first
    /// layout, a touch, or another load.
    private(set) var awaited: Int?
    /// That load's layout was reported before the conversation heard of the load.
    private var landed: Int?
    /// The row is pinned where the opening put it (`RowAnchor.pin`), until you move the chat.
    private(set) var keepsRow = false

    /// iPhone: a move to the NEW line, asked for by `phoneOpening`, until a report shows it landed.
    struct Ask: Equatable {
        /// Tells this ask from an earlier one.
        var token: Int
        /// Where the scroll view goes, from the content's top.
        var offset: CGFloat
    }

    /// iPhone: what the opening does at a moment.
    enum Step: Equatable {
        /// The end, following it: nothing to open at, or what's new fits on screen. The
        /// correction there, if any.
        case end(CGFloat?)
        /// The NEW line just under the bar, in one move without animation.
        case line(Ask)

        var offset: CGFloat? {
            switch self {
            case .end(let offset): offset
            case .line(let ask): ask.offset
            }
        }
    }

    /// iPhone: the move asked for that hasn't landed. Until it does, no report moves the chat, makes
    /// it follow the end, or adds earlier messages above it.
    private(set) var asking: Ask?
    private var asks = 0
    /// iPhone: the NEW line's top in the content, as last laid out; forgotten when a load asks
    /// for it again.
    private(set) var lineTop: CGFloat?
    /// iPhone: touched, sent from, or taken to the end since it opened: a load no longer moves it.
    private(set) var moved = false

    /// A move to the NEW line is under way. Never on the Mac.
    var isAsking: Bool { asking != nil }

    /// The scroll view reported: the moment due, taken once.
    mutating func take() -> Moment? {
        defer { due = nil }
        return due
    }

    /// A moment found a line to open at. Only the first waits for a load.
    mutating func found(at moment: Moment, awaiting load: Int?) {
        awaited = moment == .first ? load : nil
    }

    /// The first layout of `load` held the opening's row, or didn't (`RowAnchor.Landing`).
    /// `true` when it's the load the opening waits for.
    mutating func landed(in load: Int) -> Bool {
        guard awaited == load else { return false }
        awaited = nil
        landed = load
        return true
    }

    /// The transcript was loaded again. `true` for the opening's own load: its first layout places
    /// the chat, not the end.
    mutating func reloaded(_ load: Int) -> Bool {
        defer { landed = nil }
        if load == landed || load == awaited { return true }
        awaited = nil
        keepsRow = false
        return false
    }

    /// The chat stopped loading, at load `load`: one the opening waited for that hasn't come won't.
    mutating func stoppedLoading(at load: Int) {
        if let awaited, awaited > load { self.awaited = nil }
    }

    /// The row is pinned, or not.
    mutating func keeps(_ row: Bool) { keepsRow = row }

    /// You scrolled, by hand or with the keys, sent or held a message, or went to the end: the
    /// opening's load goes to the end, as any does, and the row isn't kept where it was put.
    mutating func touched() {
        awaited = nil
        landed = nil
        keepsRow = false
        moved = true
        asking = nil
        if due == .lineLoad { due = nil }
    }

    /// A jump to a named message wins over every moment of the opening.
    mutating func jumped() {
        touched()
        due = nil
    }

    /// Shown again, which a load still to come doesn't move. A conversation not yet
    /// reported keeps its first moment.
    mutating func shownAgain() {
        awaited = nil
        if due != .first { due = .shownAgain }
    }
}

extension ConversationOpening {
    /// iPhone: the moment due has been taken.
    fileprivate mutating func settle() { due = nil }

    fileprivate mutating func ask(at offset: CGFloat) -> Ask {
        asks += 1
        let ask = Ask(token: asks, offset: offset)
        asking = ask
        return ask
    }

    /// iPhone: a report showed `ask` where it went.
    fileprivate mutating func land(_ ask: Ask) {
        if asking == ask { asking = nil }
    }

    fileprivate mutating func laidOut(at top: CGFloat) { lineTop = top }

    /// iPhone: a load left a NEW line (`ConversationOpening.Moment.lineLoad`). `false` once you've
    /// moved the chat.
    fileprivate mutating func lineLoaded() -> Bool {
        guard !moved else { return false }
        due = .lineLoad
        lineTop = nil
        asking = nil
        return true
    }
}

extension ConversationScrollState {
    /// iPhone: where the opening puts the chat, once a moment is due and both the scroll view and
    /// the NEW line have said where they are, whichever reports last: the line just under the bar
    /// (`ConversationOpening.phoneGap`), or the end when it has nothing to open at or what's new
    /// fits on screen, as on the Mac (`open(at:)`). `nil` does nothing. Asking for the move
    /// decides: the chat stops following the end, and nothing but a touch, a send or Jump to
    /// Latest changes that. The caller makes the move once this has returned.
    mutating func phoneOpening(spot: (ConversationOpening.Moment) -> ConversationOpening.Spot?)
        -> ConversationOpening.Step?
    {
        guard let moment = opening.due, let viewport else { return nil }
        guard spot(moment)?.row != nil else {
            opening.settle()
            // Nothing to open at: the first layout leaves the chat at the end it starts at; a
            // load goes there, as any load does.
            return moment == .first ? nil : .end(placeOpening(followsEnd: true))
        }
        // The line hasn't been laid out yet: its report decides.
        guard let top = opening.lineTop else { return nil }
        opening.settle()
        let offset = max(top - ConversationOpening.phoneGap, 0)
        guard offset < viewport.end - 0.5 else { return .end(placeOpening(followsEnd: true)) }
        _ = placeOpening(followsEnd: false)
        return .line(opening.ask(at: offset))
    }

    /// iPhone: the NEW line was laid out with its top at `top` in the content. A move under way
    /// that it moved from is asked again; a moment waiting for it is taken.
    mutating func newLineLaidOut(
        at top: CGFloat, spot: (ConversationOpening.Moment) -> ConversationOpening.Spot?
    ) -> ConversationOpening.Step? {
        opening.laidOut(at: top)
        if let ask = opening.asking, let viewport {
            let offset = min(max(top - ConversationOpening.phoneGap, 0), viewport.end)
            return abs(offset - ask.offset) > 0.5 ? .line(opening.ask(at: offset)) : nil
        }
        return phoneOpening(spot: spot)
    }

    /// iPhone: the report just taken shows the move asked for, so it landed. What's below the line
    /// is on screen, so it isn't counted as new below.
    mutating func landOpening() -> ConversationOpening.Ask? {
        guard let ask = opening.asking, let viewport, abs(viewport.offset - min(ask.offset, viewport.end)) <= 1
        else { return nil }
        opening.land(ask)
        dismissNew()
        return ask
    }

    /// iPhone: a report while the move hasn't landed, not by hand: the move to ask for again. The
    /// scroll view drops a move asked for in its first layout, as it puts the content at its end
    /// then (`defaultScrollAnchor`), so the move is made after the report that asked for it, and
    /// again after any report that shows it didn't happen.
    func openingRetry() -> CGFloat? {
        guard let ask = opening.asking, !isScrollingByHand else { return nil }
        return ask.offset
    }

    /// iPhone: a load left the chat on screen with a NEW line (`ChatThread.lineLoads`). Unless you've
    /// moved the chat since it opened, it opens there once the line is laid out, and the load
    /// doesn't take it to the end meanwhile (`reload`).
    mutating func loadLeftLine() {
        guard opening.lineLoaded() else { return }
        _ = placeOpening(followsEnd: false)
    }

    /// The scroll view reported. Where the opening puts the chat; `nil` when it does nothing.
    /// `anchor` says what the layout of the load the opening waits for did, whether the row
    /// pinned could be kept, and where the rows of this report's layout are; `spot` asks the chat
    /// where it opens at a moment; `awaiting` is the load the chat is loading, if it is.
    mutating func openingReport(
        shown: Bool, anchor: RowAnchor, scale: CGFloat, margin: CGFloat, awaiting: Int?,
        spot: (ConversationOpening.Moment) -> ConversationOpening.Spot?
    ) -> CGFloat?? {
        // A layout left too little below the row pinned to keep it at the top: the end.
        if anchor.takeLost() {
            opening.keeps(false)
            return .some(placeOpening(followsEnd: true))
        }
        if let landing = anchor.takeLanding(), opening.landed(in: landing.load) {
            // Its row held at the top in that layout, or the end, as any load.
            guard let row = landing.row, shown else {
                opening.keeps(false)
                return .some(placeOpening(followsEnd: true))
            }
            anchor.pin(row)
            opening.keeps(true)
            _ = placeOpening(followsEnd: false)
            return .some(nil)
        }
        guard shown, let moment = opening.take(), let found = spot(moment) else { return nil }
        opening.found(at: moment, awaiting: awaiting)
        let top = found.row.flatMap(anchor.top(of:)).map { max((($0 - margin) * scale).rounded(.up) / scale, 0) }
        let move = open(at: top)
        if !followsEnd, let row = found.row { anchor.pin(row) }
        opening.keeps(!followsEnd)
        return .some(move)
    }

    /// After any change. Moved, or sent to the end, the opening's row is no longer kept where
    /// it was put.
    func unpinUnlessKept(_ anchor: RowAnchor) {
        if !opening.keepsRow || followsEnd { anchor.unpin() }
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
        // iPhone: the line as the load left it.
        if moment == .lineLoad { return edits == self.edits ? now() : nil }
        line = now()
        self.edits = edits
        return line
    }
}
