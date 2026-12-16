import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

/// A chat with new messages opens at the row the NEW line is drawn above, at its top, unless that
/// is at or past the end. Decided at fixed moments, each at the first report after it
/// (`ConversationOpening`); otherwise the conversation scrolls as it always has.
struct OpenAtNewLineTests {
    /// 5,000 pt of messages in a 700 pt conversation, drawn at its end, as a chat is first drawn.
    private let drawn = ConversationViewport(contentHeight: 5_000, height: 700, offset: 4_300)

    /// What `ConversationScroll` does at a report: the usual correction, unless a moment is due.
    private func report(
        _ state: inout ConversationScrollState, _ viewport: ConversationViewport, top: CGFloat?,
        spot: ConversationOpening.Spot? = .init(row: 1), load: Int = 0
    ) -> CGFloat? {
        let move = state.update(viewport)
        guard let moment = state.opening.take(in: load) else { return move }
        guard spot != nil || moment == .load else { return move }
        state.opening.found(spot, at: moment)
        return state.open(at: spot?.row == nil ? nil : top)
    }

    @Test func theFirstReportOpensAtTheRowsTop() {
        var state = ConversationScrollState()
        #expect(report(&state, drawn, top: 3_000) == 3_000)
        #expect(!state.followsEnd)
        // A second report with the row elsewhere changes nothing: that moment is over.
        let landed = ConversationViewport(contentHeight: 5_000, height: 700, offset: 3_000)
        #expect(report(&state, landed, top: 3_400) == nil)
        #expect(!state.followsEnd)
        #expect(state.isAwayFromEnd)
        // From here, as always: an arrival offers the way back, Jump to latest goes to the end.
        state.arrived(atReload: 0)
        state.arrived(atReload: 0)
        #expect(state.chrome.hasNewBelow)
        #expect(state.jumpToEnd() == 4_300)
        #expect(state.followsEnd)
    }

    @Test func aTopAtOrPastTheEndOpensAtTheEndAndFollowsIt() {
        var state = ConversationScrollState()
        let top = ConversationViewport(contentHeight: 5_000, height: 700, offset: 0)
        #expect(report(&state, top, top: 4_300) == 4_300)
        #expect(state.followsEnd)
        // All that's new fits: the end, as before.
        var fits = ConversationScrollState()
        #expect(report(&fits, .init(contentHeight: 600, height: 700, offset: 0), top: 200) == nil)
        #expect(fits.followsEnd)
    }

    @Test func anUnknownTopOpensAtTheEnd() {
        var state = ConversationScrollState()
        #expect(report(&state, .init(contentHeight: 5_000, height: 700, offset: 0), top: nil) == 4_300)
        #expect(state.followsEnd)
    }

    /// Nothing to open at (no line, or a jump): the first report is as it always was.
    @Test func nothingToOpenAtIsAsBefore() {
        var state = ConversationScrollState()
        #expect(report(&state, .init(contentHeight: 5_000, height: 700, offset: 0), top: 3_000, spot: nil) == 4_300)
        #expect(state.followsEnd)
        var jumped = ConversationScrollState()
        jumped.leaveEnd(atReload: 0)
        #expect(report(&jumped, drawn, top: 3_000) == nil)
        #expect(!jumped.followsEnd)
    }

    /// The opening's own load: untouched, the row's top in the new copy is used once, taller rows
    /// above included; any later report or load is as always.
    @Test func theOpeningsOwnLoadUsesTheRowsNewTopOnce() {
        var state = ConversationScrollState()
        _ = report(&state, drawn, top: 3_000, spot: .init(row: 1, awaits: 1))
        let landed = ConversationViewport(contentHeight: 5_000, height: 700, offset: 3_000)
        _ = report(&state, landed, top: 3_000)
        #expect(state.reload(1) == nil)
        let taller = ConversationViewport(contentHeight: 5_300, height: 700, offset: 3_000)
        #expect(report(&state, taller, top: 3_300, load: 1) == 3_300)
        #expect(!state.followsEnd)
        #expect(report(&state, .init(contentHeight: 5_300, height: 700, offset: 3_300), top: 3_500, load: 1) == nil)
        #expect(state.reload(2) == 4_600)
        #expect(state.followsEnd)
    }

    /// A saved copy without the new reply opens at the end; the gateway's copy brings the row, and
    /// the chat moves to it once.
    @Test func aCopyThatGainsTheRowMovesToItOnce() {
        var state = ConversationScrollState()
        #expect(
            report(&state, .init(contentHeight: 4_000, height: 700, offset: 0), top: nil, spot: .init(awaits: 1))
                == 3_300)
        #expect(state.followsEnd)
        _ = state.update(.init(contentHeight: 4_000, height: 700, offset: 3_300))
        #expect(state.reload(1) == nil)
        #expect(report(&state, .init(contentHeight: 5_000, height: 700, offset: 3_300), top: 3_900, load: 1) == 3_900)
        #expect(!state.followsEnd)
    }

    /// The load's layout may be reported before the conversation hears of the load: the report
    /// takes the moment, and the load that follows doesn't send the chat to the end.
    @Test func theLoadsReportMayComeFirst() {
        var state = ConversationScrollState()
        _ = report(&state, drawn, top: 3_000, spot: .init(row: 1, awaits: 1))
        _ = report(&state, .init(contentHeight: 5_000, height: 700, offset: 3_000), top: 3_000)
        let taller = ConversationViewport(contentHeight: 5_300, height: 700, offset: 3_000)
        #expect(report(&state, taller, top: 3_300, load: 1) == 3_300)
        _ = state.update(.init(contentHeight: 5_300, height: 700, offset: 3_300))
        #expect(state.reload(1) == nil)
        #expect(!state.followsEnd)
        #expect(state.reload(2) == 4_600)
    }

    /// Touched since the opening (a scroll, Send, Jump to latest), or any other load: the end.
    @Test func aTouchedOrOtherLoadGoesToTheEnd() {
        let touches: [(inout ConversationScrollState) -> Void] = [
            { _ = $0.scrollingByHand(true) },
            { _ = $0.sent(MessageCount(count: 1)) },
            { _ = $0.jumpToEnd() },
        ]
        for touch in touches {
            var state = ConversationScrollState()
            _ = state.sent(MessageCount())
            _ = report(&state, drawn, top: 3_000, spot: .init(row: 1, awaits: 1))
            touch(&state)
            _ = state.scrollingByHand(false)
            _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 3_000))
            #expect(state.reload(1) == 4_300)
            #expect(state.followsEnd)
            #expect(state.opening.due == nil)
        }
        var other = ConversationScrollState()
        _ = report(&other, drawn, top: 3_000, spot: .init(row: 1, awaits: 1))
        _ = other.update(.init(contentHeight: 5_000, height: 700, offset: 3_000))
        #expect(other.reload(2) == 4_300)
        _ = other.update(.init(contentHeight: 5_000, height: 700, offset: 3_000))
        #expect(other.reload(1) == 4_300)
        #expect(other.opening.due == nil)
    }

    /// Mac: a kept chat shown again is a moment of its own; one not reported yet keeps its first.
    @Test func shownAgainIsAMoment() {
        var state = ConversationScrollState()
        state.opening.shownAgain()
        #expect(state.opening.due == .first)
        _ = report(&state, drawn, top: nil, spot: nil)
        state.opening.shownAgain()
        #expect(state.opening.due == .shownAgain)
        // Nothing new while it was hidden: left where it was.
        let left = ConversationViewport(contentHeight: 5_000, height: 700, offset: 2_000)
        _ = state.scrollingByHand(true)
        _ = state.update(left)
        _ = state.scrollingByHand(false)
        state.opening.shownAgain()
        #expect(report(&state, left, top: 4_000, spot: nil) == nil)
        #expect(state.viewport?.offset == 2_000)
    }

    /// iPhone: the scroll view put the row at the top by its ID; the chat follows the end only if
    /// that's where it is.
    @Test func byIDFollowsTheEndOnlyAtTheEnd() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 3_000))
        #expect(state.open(at: nil, byID: true) == nil)
        #expect(!state.followsEnd)
        var atEnd = ConversationScrollState()
        _ = atEnd.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        #expect(atEnd.open(at: nil, byID: true) == nil)
        #expect(atEnd.followsEnd)
    }

    /// The row held at the top stays there when a row above grows or shrinks (`RowAnchor`).
    @Test func theOpeningRowKeepsItsPlace() {
        let anchor = RowAnchor()
        let first = anchor.place([1, 2, 3], at: [0, 100, 200], padding: 16)
        #expect(anchor.top(of: 2) == 116)
        #expect(anchor.top(of: 9) == nil)
        // At the row's top: it's the row held.
        anchor.see(first + 100)
        for heights in [[0, 150, 250], [0, 60, 160]] {
            let top = anchor.place([1, 2, 3], at: heights.map(CGFloat.init), padding: 16)
            #expect(top + CGFloat(heights[1]) == first + 100)
            #expect(anchor.top(of: 2) == CGFloat(heights[1]) + 16)
        }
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
}
