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
    /// the conversation (the navigation bar): the line's own padding sets its rule
    /// a little lower.
    static let phoneGap: CGFloat = 4

    #if os(macOS)
        /// The room left above the row, so its NEW label sits clear of what covers the top of the
        /// conversation: the header's hairline (`fadeEnd`), or the bars pinned under the header when
        /// they reach past it (`barsEnd`, where the conversation starts). Both in the chat's pane,
        /// as they are when the row is placed, so a bar that comes or goes keeps the rule.
        static func margin(fadeEnd: CGFloat?, barsEnd: CGFloat) -> CGFloat {
            max((fadeEnd ?? barsEnd + HeaderGlass.fade) - barsEnd, 0)
        }
    #endif

    /// The moment for the scroll view's next report: the first, or a kept chat shown again.
    fileprivate(set) var due: Moment? = .first
    /// The load the opening waits for, the one the chat was loading as it opened: until its first
    /// layout, a touch, or another load.
    private(set) var awaited: Int?
    /// That load's layout was reported before the conversation heard of the load.
    private var landed: Int?
    /// The row is pinned where the opening put it (`RowAnchor.pin`), until you move the chat.
    private(set) var keepsRow = false

    /// iPhone: where the NEW line is held, just under the bar, from the content's top: from the
    /// move asked for until you move the chat. Meanwhile no earlier messages come in above it.
    fileprivate(set) var held: CGFloat? {
        didSet { atLine = false }
    }
    /// iPhone: a report has shown the chat at `held`; `sawLine` once one has since the moment.
    fileprivate var atLine = false
    fileprivate var sawLine = false
    /// iPhone: timed moves made to the line since the moment (`lineMove`), up to `maxAsks`.
    fileprivate var asks = 0
    static let maxAsks = 10
    /// iPhone: the NEW line's top in the content, as last laid out; forgotten when a load asks
    /// for it again.
    fileprivate(set) var lineTop: CGFloat?
    /// iPhone: touched, sent from, or taken to the end since it opened: a load no longer moves it.
    private var moved = false
    /// iPhone: where the opening last left the chat and why, for diagnostics (`takeLanding`).
    fileprivate var landing: String?

    /// The landing since the last asked, once.
    mutating func takeLanding() -> String? {
        defer { landing = nil }
        return landing
    }

    /// A move to the NEW line hasn't landed. Never on the Mac.
    var isAsking: Bool { held != nil && !atLine }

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
        held = nil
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
        if held != nil && !atLine || due == .lineLoad { landing = "at=kept why=touched tries=\(asks)" }
        awaited = nil
        landed = nil
        keepsRow = false
        moved = true
        held = nil
        // iPhone: a moment still waiting for the line to be laid out would move it under the finger.
        if due == .lineLoad || due == .first { due = nil }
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
    /// iPhone: a load left a NEW line (`ConversationOpening.Moment.lineLoad`). `false` once you've
    /// moved the chat.
    fileprivate mutating func lineLoaded() -> Bool {
        guard !moved else { return false }
        due = .lineLoad
        lineTop = nil
        held = nil
        asks = 0
        sawLine = false
        return true
    }
}

extension ConversationScrollState {
    /// iPhone: where the opening puts the chat, once a moment is due and both the scroll view and
    /// the NEW line have said where they are, whichever reports last: the line just under the bar
    /// (`ConversationOpening.phoneGap`), or the end when it has nothing to open at or what's new
    /// fits on screen, as on the Mac (`open(at:)`). Returns a move to the end; the move to the line
    /// is made once this pass is over (`lineMove`). Asking for it decides: the chat stops following
    /// the end.
    mutating func phoneOpening(spot: (ConversationOpening.Moment) -> ConversationOpening.Spot?) -> CGFloat? {
        guard let moment = opening.due, viewport != nil else { return nil }
        guard spot(moment)?.row != nil else {
            opening.due = nil
            opening.landing = "at=end why=no_line moment=\(moment)"
            // Nothing to open at: the first layout leaves the chat at the end it starts at; a
            // load goes there, as any load does.
            return moment == .first ? nil : placeOpening(followsEnd: true)
        }
        // The line hasn't been laid out yet: its report decides.
        guard let top = opening.lineTop else { return nil }
        opening.due = nil
        return holdLine(at: top)
    }

    /// iPhone: the NEW line was laid out with its top at `top` in the content. Held, and moved
    /// from where it was, it's moved to again; a moment waiting for it is taken.
    mutating func newLineLaidOut(
        at top: CGFloat, spot: (ConversationOpening.Moment) -> ConversationOpening.Spot?
    ) -> CGFloat? {
        opening.lineTop = top
        if let held = opening.held, abs(max(top - ConversationOpening.phoneGap, 0) - held) > 0.5 {
            return holdLine(at: top)
        }
        return phoneOpening(spot: spot)
    }

    private mutating func holdLine(at top: CGFloat) -> CGFloat? {
        guard let viewport else { return nil }
        let offset = max(top - ConversationOpening.phoneGap, 0)
        guard offset < viewport.end - 0.5 else {
            opening.held = nil
            opening.landing = "at=end why=fits"
            return placeOpening(followsEnd: true)
        }
        opening.held = offset
        _ = placeOpening(followsEnd: false)
        return nil
    }

    /// iPhone: the report just taken, while the line is held. At the line, the move landed: the
    /// replies below it are what the chat opened at, not news to point to (`dismissNew`, the
    /// pill's ×). Away from it once there, something moved the chat that wasn't the opening:
    /// VoiceOver, the keys, or the keyboard, which moves it as always (`keepingBottom`). The
    /// chat is yours then, as after a touch.
    mutating func heldLineReport() {
        guard let held = opening.held, let viewport else { return }
        if abs(viewport.offset - held) <= 1 {
            guard !opening.atLine else { return }
            opening.landing = "at=line why=landed tries=\(opening.asks)"
            opening.atLine = true
            opening.sawLine = true
            dismissNew()
        } else if opening.atLine {
            opening.touched()
        }
    }

    /// iPhone: the move to the line to make now, while it hasn't landed. The scroll view drops one
    /// asked for in its first layout, as it puts the content at its end then
    /// (`defaultScrollAnchor`), so it's made after the pass that asked, and again until a report
    /// shows it. `counts` for the timed retries only, one every 0.2 s, so after `maxAsks` of them
    /// (about 2 s) it's given up: with the line out of sight and never reached since the moment,
    /// the chat goes to the end, as a load always did; otherwise it stays.
    mutating func lineMove(counts: Bool = true) -> CGFloat? {
        guard let held = opening.held, !opening.atLine, !isScrollingByHand, let viewport else { return nil }
        if counts { opening.asks += 1 }
        guard opening.asks > ConversationOpening.maxAsks else { return held }
        let shown = opening.lineTop.map { $0 >= viewport.offset && $0 < viewport.offset + viewport.height } ?? false
        opening.held = nil
        opening.landing = "at=\(shown || opening.sawLine ? "kept" : "end") why=gave_up tries=\(opening.asks)"
        return shown || opening.sawLine ? nil : placeOpening(followsEnd: true)
    }

    /// iPhone: a load left the chat on screen with a NEW line (`ChatThread.lineLoads`). Unless you've
    /// moved the chat since it opened, it opens there once the line is laid out, and the load
    /// doesn't take it to the end meanwhile (`reload`).
    mutating func loadLeftLine() {
        guard opening.lineLoaded() else {
            opening.landing = "at=kept why=moved_before_load"
            return
        }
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
