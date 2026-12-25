import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

/// A chat with new messages opens at the row the NEW line is drawn above, unless that's at or past
/// the end. Decided at fixed moments, each from the layout it's about (`ConversationOpening`);
/// otherwise the conversation scrolls as it always has. These call what `ConversationScroll` calls
/// at each report: the scroll state's `openingReport` with a real `RowAnchor`.
struct OpenAtNewLineTests {
    private let anchor = RowAnchor()
    /// The first row's top in the stack's space, and the content's top (above its padding).
    private let first = RowAnchor.headroom
    private var contentTop: CGFloat { first - 16 }

    /// Rows `ids`, each 300 pt, placed as a layout does. `taller` grows the row at that index.
    @discardableResult private func place(
        _ ids: [Int], taller: (index: Int, by: CGFloat)? = nil, hold: RowAnchor.Hold? = nil
    ) -> CGFloat {
        let extra = taller?.by ?? 0
        let offsets: [CGFloat] = ids.indices.map { index in
            let below = taller.map { index > $0.index } ?? false
            return CGFloat(index * 300) + (below ? extra : 0)
        }
        let height = CGFloat(ids.count * 300) + extra
        _ = anchor.top(of: ids, at: offsets, height: height, padding: 16, hold: hold)
        return anchor.place(ids, at: offsets, height: height, padding: 16, hold: hold)
    }

    /// The scroll view at `offset` from the content's top, 700 pt tall, as `TranscriptScrollView`
    /// tells the anchor and the conversation.
    private func viewport(_ offset: CGFloat, rows: Int) -> ConversationViewport {
        anchor.see(contentTop + offset, height: 700)
        return ConversationViewport(contentHeight: CGFloat(rows * 300) + 32, height: 700, offset: offset)
    }

    /// One report, as `ConversationScroll.viewportChanged` makes it.
    private func report(
        _ state: inout ConversationScrollState, _ viewport: ConversationViewport, shown: Bool = true,
        awaiting: Int? = nil, spot: ConversationOpening.Spot? = .init(row: 10)
    ) -> CGFloat? {
        let move = state.update(viewport)
        let opened =
            state.openingReport(
                shown: shown, anchor: anchor, scale: 2, margin: 24, awaiting: awaiting, spot: { _ in spot }) ?? move
        state.unpinUnlessKept(anchor)
        return opened
    }

    private let twenty = Array(1...20)

    /// The NEW label clears the header's fade, or the bars pinned under the header when they
    /// reach past it.
    #if os(macOS)
        @Test func theRoomAboveTheRowClearsWhatCoversTheTop() {
            #expect(ConversationOpening.margin(fadeEnd: 76, barsEnd: 52) == 24)
            #expect(ConversationOpening.margin(fadeEnd: 76, barsEnd: 98) == 0)
            #expect(ConversationOpening.margin(fadeEnd: 76, barsEnd: 66) == 10)
            #expect(ConversationOpening.margin(fadeEnd: nil, barsEnd: 52) == 24)
        }
    #endif

    @Test func theFirstReportOpensWithTheRowClearOfTheHeadersFade() {
        place(twenty)
        var state = ConversationScrollState()
        // Row 10 starts 2,716 pt down the content; the chat goes 24 pt above that.
        #expect(report(&state, viewport(5_332, rows: 20)) == 2_692)
        #expect(!state.followsEnd)
        // A second report changes nothing: that moment is over.
        #expect(report(&state, viewport(2_692, rows: 20)) == nil)
        #expect(state.isAwayFromEnd)
        // From here, as always: Jump to latest goes to the end.
        #expect(state.jumpToEnd() == 5_332)
        #expect(state.followsEnd)
    }

    /// A layout after the load can still change what's above the row, and the scroll view can be
    /// moved by what it hears in between (round 6: the line went off screen, the log said held).
    /// The row stays pinned, and the scroll view goes back to it, until you move the chat.
    @Test func thePinnedRowStaysUntilYouMoveTheChat() {
        place(twenty)
        var state = ConversationScrollState()
        _ = report(&state, viewport(5_332, rows: 20), awaiting: 1)
        _ = viewport(2_692, rows: 20)
        #expect(state.reload(1) == nil)
        let top = place(twenty, taller: (8, 180), hold: .init(load: 1, row: 10, margin: 24))
        let landed = ConversationViewport(contentHeight: 6_212, height: 700, offset: 2_872)
        #expect(report(&state, landed) == nil)
        #expect(state.opening.keepsRow)
        // The message above grows again, in a layout of its own: the row stays.
        #expect(place(twenty, taller: (8, 594)) == top - 414)
        // Moved away by the scroll view itself: it's sent back.
        let row = contentTop + 2_716
        #expect(anchor.pinned(sight: row - 500, height: 700, margin: 24, end: 0) == .move(row - 24))
        #expect(anchor.pinned(sight: row - 24, height: 700, margin: 24, end: 0) == nil)
        // A bar that comes over the top of the conversation changes the room above the row.
        #expect(anchor.pinned(sight: row - 24, height: 700, margin: 0, end: 0) == .move(row))
        _ = viewport(1_000, rows: 20)
        #expect(place(twenty, taller: (8, 594)) == top - 414)
        // Scrolled by hand: no longer.
        _ = state.scrollingByHand(true)
        state.unpinUnlessKept(anchor)
        #expect(anchor.pinned(sight: row - 500, height: 700, margin: 24, end: 0) == nil)
    }

    /// The rows end too soon below the pinned row for it to be at the top: the end, following it.
    /// Judged with the space the conversation keeps under them (`GrowsOnly`): a card answered
    /// leaves that, and the chat stays at the line over it.
    @Test func aPinThatCantBeKeptGoesToTheEnd() {
        place(twenty)
        var state = ConversationScrollState()
        #expect(report(&state, viewport(5_332, rows: 20)) == 2_692)
        _ = viewport(2_692, rows: 20)
        place(Array(1...11))
        let kept = contentTop + 2_692 + 700
        #expect(anchor.pinned(sight: contentTop + 2_692, height: 700, margin: 24, end: kept) == nil)
        #expect(anchor.pinned(sight: contentTop + 2_692, height: 700, margin: 24, end: kept - 10) == .lost)
        #expect(report(&state, viewport(2_400, rows: 11)) == 2_632)
        #expect(state.followsEnd)
        #expect(!state.opening.keepsRow)
    }

    @Test func aRowAtOrPastTheEndOpensAtTheEndAndFollowsIt() {
        place(twenty)
        var state = ConversationScrollState()
        #expect(report(&state, viewport(0, rows: 20), spot: .init(row: 19)) == 5_332)
        #expect(state.followsEnd)
        var unknown = ConversationScrollState()
        #expect(report(&unknown, viewport(0, rows: 20), spot: .init(row: 99)) == 5_332)
        #expect(unknown.followsEnd)
    }

    /// Nothing to open at (no line, or a jump): the first report is as it always was.
    @Test func nothingToOpenAtIsAsBefore() {
        place(twenty)
        var state = ConversationScrollState()
        #expect(report(&state, viewport(0, rows: 20), spot: nil) == 5_332)
        #expect(state.followsEnd)
        var jumped = ConversationScrollState()
        jumped.leaveEnd(atReload: 0)
        #expect(report(&jumped, viewport(5_332, rows: 20)) == nil)
        #expect(!jumped.followsEnd)
    }

    /// Opened on a saved copy without the reply, at the end. The gateway's copy brings it, and the
    /// layout that places it holds it at the top, in either order with the conversation hearing
    /// of the load.
    @Test(arguments: [true, false]) func theOpeningsOwnLoadHoldsItsRowInItsFirstLayout(reloadFirst: Bool) {
        place(twenty)
        var state = ConversationScrollState()
        #expect(report(&state, viewport(0, rows: 20), awaiting: 1, spot: .init(row: nil)) == 5_332)
        let sight = viewport(5_332, rows: 20)
        _ = state.update(sight)
        #expect(state.opening.awaited == 1)
        if reloadFirst { #expect(state.reload(1) == nil) }
        let copy = Array(101...125)
        let top = place(copy, hold: .init(load: 1, row: 121, margin: 24))
        // Row 121 is 24 pt below the top of what's in sight, which didn't move.
        #expect(top + 6_000 == contentTop + 5_332 + 24)
        let held = ConversationViewport(contentHeight: 7_532, height: 700, offset: 5_332 + first - 16 - (top - 16))
        #expect(report(&state, held, spot: nil) == nil)
        #expect(!state.followsEnd)
        if !reloadFirst { #expect(state.reload(1) == nil) }
        #expect(state.opening.awaited == nil)
        // Its later layouts keep the row there; nothing waits for another load.
        #expect(place(copy, taller: (19, 40), hold: .init(load: 1, row: 121, margin: 24)) == top - 40)
        #expect(report(&state, held, spot: nil) == nil)
        #expect(state.reload(2) == 6_832)
        #expect(state.followsEnd)
    }

    /// The load ends too soon below the row for it to be at the top, or the chat has nothing to
    /// open at by then: the end, as any load.
    @Test(arguments: [121, 125]) func aLoadThatCantHoldTheRowGoesToTheEnd(row: Int?) {
        place(twenty)
        var state = ConversationScrollState()
        _ = report(&state, viewport(0, rows: 20), awaiting: 1, spot: .init(row: nil))
        _ = state.update(viewport(5_332, rows: 20))
        let hold = RowAnchor.Hold(load: 1, row: row == 125 ? 125 : nil, margin: 24)
        let top = place(Array(101...125), hold: hold)
        #expect(top + 6_000 != contentTop + 5_332 + 24)
        let moved = ConversationViewport(contentHeight: 7_532, height: 700, offset: 5_332 + contentTop - (top - 16))
        #expect(report(&state, moved, spot: nil) == 6_832)
        #expect(state.followsEnd)
    }

    /// Anything you do before the load ends the wait: the load goes to the end, as any does, and
    /// a layout already told to hold the row is ignored.
    @Test func aTouchEndsTheWait() {
        let touches: [(inout ConversationScrollState) -> Void] = [
            { _ = $0.scrollingByHand(true) },
            { $0.opening.touched() },  // the keys or VoiceOver (`TranscriptScrollView.movedByOthers`)
            { _ = $0.sent(MessageCount(count: 1)) },
            { _ = $0.held(1) },
            { _ = $0.jumpToEnd() },
            { _ = $0.reload(2) },
            { $0.opening.stoppedLoading(at: 0) },
            { $0.opening.shownAgain() },
        ]
        for touch in touches {
            place(twenty)
            var state = ConversationScrollState()
            _ = state.sent(MessageCount())
            _ = state.held(0)
            _ = report(&state, viewport(5_332, rows: 20), awaiting: 1)
            touch(&state)
            _ = state.scrollingByHand(false)
            #expect(state.opening.awaited == nil)
            _ = state.update(viewport(2_692, rows: 20))
            #expect(state.reload(1) == 5_332)
            #expect(state.followsEnd)
        }
    }

    /// A send held while the chat catches up shows the end, as one sent does.
    @Test func aHeldSendShowsTheEnd() {
        place(twenty)
        var state = ConversationScrollState()
        _ = state.held(0)
        _ = report(&state, viewport(5_332, rows: 20))
        _ = state.update(viewport(2_692, rows: 20))
        #expect(state.held(1) == 5_332)
        // One going from the outbox isn't yours to see.
        _ = state.update(viewport(1_000, rows: 20))
        _ = state.scrollingByHand(true)
        _ = state.scrollingByHand(false)
        #expect(state.held(0) == nil)
    }

    /// Hidden as its load comes (a kept Mac chat): the load goes to the end, as any.
    @Test func aLoadLaidOutOutOfSightGoesToTheEnd() {
        place(twenty)
        var state = ConversationScrollState()
        _ = report(&state, viewport(5_332, rows: 20), awaiting: 1)
        _ = state.update(viewport(2_692, rows: 20))
        place(twenty, hold: .init(load: 1, row: 10, margin: 24))
        #expect(report(&state, viewport(2_692, rows: 20), shown: false) == 5_332)
        #expect(state.followsEnd)
    }

    /// Mac: a kept chat shown again is a moment of its own; one not reported yet keeps its first.
    @Test func shownAgainIsAMoment() {
        place(twenty)
        var state = ConversationScrollState()
        state.opening.shownAgain()
        #expect(state.opening.due == .first)
        _ = report(&state, viewport(5_332, rows: 20), spot: nil)
        state.opening.shownAgain()
        #expect(state.opening.due == .shownAgain)
        // Nothing new while it was hidden: left where it was.
        _ = state.scrollingByHand(true)
        _ = state.update(viewport(2_000, rows: 20))
        _ = state.scrollingByHand(false)
        #expect(report(&state, viewport(2_000, rows: 20), spot: nil) == nil)
        #expect(state.viewport?.offset == 2_000)
    }

    #if os(macOS)
        /// Row 10 pinned in a scroll view and laid out: it goes to the row, 24 pt under the top.
        @MainActor private func pinnedScroll(above words: SelectableTextView? = nil)
            -> (TranscriptScrollView, () -> Int)
        {
            let view = TranscriptScrollView()
            view.frame = CGRect(x: 0, y: 0, width: 400, height: 700)
            view.anchor = anchor
            var moved = 0
            view.movedByOthers = { moved += 1 }
            if let words { view.documentView?.addSubview(words) }
            place(twenty)
            anchor.pin(10)
            view.measured(contentTop + 6_032)
            view.used(CGRect(x: 0, y: contentTop, width: 400, height: 6_032))
            #expect(view.viewport.offset == 2_692)
            return (view, { moved })
        }

        /// The keys, VoiceOver or a selection dragged past the edge move the scroll view itself:
        /// the move stands, and the row isn't put back (round 7: undone until a wheel scroll).
        @MainActor @Test func theKeysMoveAPinnedChat() {
            let (view, moved) = pinnedScroll()
            // Page Down.
            view.contentView.scroll(to: CGPoint(x: 0, y: contentTop + 3_400))
            #expect(view.viewport.offset == 3_400)
            #expect(moved() == 1)
            #expect(anchor.pinned(sight: contentTop + 3_400, height: 700, margin: 24, end: 0) == nil)
        }

        /// A message above the pinned row grows, as when the gateway's copy is longer. AppKit
        /// scrolls to keep its words' first line in sight as they're resized, before the scroll
        /// view hears why (not off screen, so this asks as AppKit does). The row stays at the top.
        @MainActor @Test func aMessageGrowingAboveKeepsThePin() {
            let words = SelectableTextView()
            words.frame = CGRect(x: 0, y: contentTop + 2_416, width: 400, height: 300)
            let (view, moved) = pinnedScroll(above: words)
            // The stack keeps the rows below the message where they were and starts higher.
            #expect(place(twenty, taller: (8, 476)) == RowAnchor.headroom - 476)
            words.rewrapping {
                words.setFrameSize(CGSize(width: 400, height: 776))
                _ = words.scrollToVisible(CGRect(x: 0, y: 0, width: 400, height: 20))
            }
            view.used(CGRect(x: 0, y: contentTop - 476, width: 400, height: 6_508))
            #expect(view.viewport.offset == 3_168)
            // A shorter window keeps it there too.
            view.setFrameSize(CGSize(width: 400, height: 500))
            #expect(view.viewport.offset == 3_168)
            #expect(moved() == 0)
        }
    #endif

    /// The line found at the first moment is the one the load opens at, unless the draft was
    /// edited since, even back to the same words.
    @Test func theLoadOpensAtTheLineFoundFirstUnlessYouTyped() {
        let found = NewLine.unread(count: 1, since: nil)
        let later = NewLine.unread(count: 2, since: nil)
        let opening = OpeningLine()
        #expect(opening.line(at: .first, now: found, edits: 3) == found)
        #expect(opening.line(at: .load, now: later, edits: 3) == found)
        #expect(opening.line(at: .load, now: later, edits: 5) == nil)
        #expect(opening.line(at: .shownAgain, now: later, edits: 5) == later)
    }

    /// Mark as Unread goes back to its message with a jump: its line isn't one to open at.
    @MainActor @Test func markAsUnreadsLineIsntOpenedAt() {
        let thread = ChatThread.sample(
            "atlas",
            state: ThreadState(
                history: [
                    HistoryMessage(role: "assistant", text: "Earlier"),
                    HistoryMessage(role: "assistant", text: "Newest"),
                ], running: false))
        thread.markUnread(from: thread.state.items.first)
        #expect(thread.openingLine == nil)
        _ = thread.opened()
        #expect(thread.newLine?.isReturnPoint == true)
        #expect(thread.openingLine == nil)
    }

    /// (e) In Simple view a tool line gets no row, so the NEW line goes above the next one shown.
    @Test func theLineGoesAboveTheFirstRowShown() {
        let items = [
            TranscriptItem(id: 0, content: .user("Hi")),
            TranscriptItem(id: 1, content: .activity([])),
            TranscriptItem(id: 2, content: .assistant("Found it")),
        ]
        let simple = TranscriptView.rows(of: items, cardsAt: 3, showingTools: false)
        #expect(TranscriptView.newLineRow(in: simple, items: items, line: 1) == 2)
        let advanced = TranscriptView.rows(of: items, cardsAt: 3, showingTools: true)
        #expect(TranscriptView.newLineRow(in: advanced, items: items, line: 1) == 1)
        #expect(TranscriptView.newLineRow(in: simple, items: items, line: nil) == nil)
        // A line inside an exchange with another Bot goes above the exchange's one row.
        var folded = items
        folded[0].content = .botMessage(from: "Atlas", text: "Check this.", isNote: false)
        let exchanges = BotExchange.all(in: folded)
        let rows = TranscriptView.rows(of: folded, cardsAt: 3, folding: exchanges)
        #expect(TranscriptView.newLineRow(in: rows, items: folded, line: 2) == 0)
    }

    /// Simple view hides a background command's notice too (#191): a line on one (Mark as Unread's
    /// message, chosen in Advanced) goes above the reply after it.
    @Test func aLineOnAHiddenCommandNoticeGoesToTheNextRowShown() throws {
        let notice =
            "[IMPORTANT: Background process proc_1 completed normally (exit code 0).\nCommand: make\nOutput:\nok]"
        let items = [
            TranscriptItem(id: 0, content: .user("Build it")),
            TranscriptItem(
                id: 1, content: try #require(GatewayTurn.content(text: notice, kind: "process_complete", title: nil))),
            TranscriptItem(id: 2, content: .assistant("It built.")),
        ]
        try #require(items[1].isToolActivity)
        let simple = TranscriptView.rows(of: items, cardsAt: 3, showingTools: false)
        #expect(TranscriptView.newLineRow(in: simple, items: items, line: 1) == 2)
        let advanced = TranscriptView.rows(of: items, cardsAt: 3, showingTools: true)
        #expect(TranscriptView.newLineRow(in: advanced, items: items, line: 1) == 1)
    }

    /// (f) A room: the same, by message.
    @Test func aRoomsLineGoesAboveTheFirstMessageShown() {
        let items = [
            TranscriptItem(id: 0, content: .user("Hi")),
            TranscriptItem(id: 1, content: .activity([])),
            TranscriptItem(id: 2, content: .assistant("Done")),
        ]
        #expect(RoomPane.newLineRow(in: items, from: 0, showingTools: false, line: 1) == 2)
        #expect(RoomPane.newLineRow(in: items, from: 0, showingTools: true, line: 1) == 1)
        #expect(RoomPane.newLineRow(in: items, from: 0, showingTools: true, line: nil) == nil)
        #expect(RoomPane.newLineRow(in: items, from: 0, showingTools: true, line: 9) == nil)
    }

    /// The line's message has left what's built: the divider is not drawn above a later message.
    /// Mac only: iPhone keeps `main`'s placement.
    #if os(macOS)
        @Test func aDroppedNewLineIsNotDrawnAboveAnotherMessage() {
            let items = [
                TranscriptItem(id: 0, content: .user("Hi")),
                TranscriptItem(id: 1, content: .assistant("Earlier")),
                TranscriptItem(id: 2, content: .assistant("Later")),
            ]
            let rows = TranscriptView.rows(of: items, cardsAt: 3, from: 2, showingTools: true)
            #expect(TranscriptView.newLineRow(in: rows, items: items, line: 1, from: 2) == nil)
            #expect(TranscriptView.newLineRow(in: rows, items: items, line: 2, from: 2) == 2)
            #expect(RoomPane.newLineRow(in: items, from: 2, showingTools: true, line: 1, dropped: true) == nil)
            #expect(RoomPane.newLineRow(in: items, from: 2, showingTools: true, line: 2, dropped: true) == 2)
        }
    #endif
}
