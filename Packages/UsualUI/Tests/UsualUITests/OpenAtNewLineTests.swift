import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

/// A chat with new messages opens at the first one, with the NEW line just under the top bar,
/// unless all that's new fits on screen with the end.
struct OpenAtNewLineTests {
    /// 5,000 pt of messages in a 700 pt conversation, drawn at its end, as a chat is first drawn.
    private func opened(lineTop: CGFloat?, running: Bool = false) -> (ConversationScrollState, CGFloat?) {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        state.lineTop = lineTop
        let move = state.seekLine(running: running)
        return (state, move)
    }

    /// (a) A long new part: the NEW line goes just under the top bar, and the chat stops following
    /// the end, so Jump to latest shows.
    @Test func aLongNewPartOpensAtItsTop() {
        let (state, move) = opened(lineTop: 3_000)
        #expect(move == 3_000 - ConversationScrollState.lineMargin)
        #expect(!state.followsEnd)
        var landed = state
        _ = landed.update(.init(contentHeight: 5_000, height: 700, offset: 2_992))
        #expect(landed.isAwayFromEnd)
    }

    /// (b) A short new part that fits with the end: the end, as before, and still followed.
    @Test func aShortNewPartThatFitsOpensAtTheEnd() {
        var (state, move) = opened(lineTop: 4_500)
        #expect(move == nil)
        #expect(state.followsEnd)
        // A reply that arrives is followed, as in any chat open at its end.
        state.arrived(atReload: 0)
        state.arrived(atReload: 0)
        #expect(state.update(.init(contentHeight: 5_400, height: 700, offset: 4_300)) == 4_700)
    }

    /// Just past the end's reach: as much of the new part as fits, from its top, never past the end.
    @Test func neverPastTheEnd() {
        let (state, move) = opened(lineTop: 4_200)
        #expect(move == 4_192)
        #expect(!state.followsEnd)
    }

    /// (c) No NEW line: the chat opens at its end and follows it, as before.
    @Test func noNewMessagesOpensAtTheEnd() {
        var state = ConversationScrollState()
        #expect(state.update(.init(contentHeight: 5_000, height: 700, offset: 0)) == 4_300)
        #expect(state.followsEnd)
        #expect(!state.seeksLine)
    }

    /// The first frame: asked for before anything is measured, the chat lands in the first layout
    /// that has both the line and the viewport, in whichever order they come.
    @Test func landsOnceTheLineAndTheViewportAreMeasured() {
        var state = ConversationScrollState()
        #expect(state.seekLine(running: false) == nil)
        #expect(state.seeksLine)
        // The viewport first: the end, for now.
        #expect(state.update(.init(contentHeight: 5_000, height: 700, offset: 0)) == 4_300)
        state.lineTop = 1_000
        #expect(state.lineMoved() == 992)
        #expect(!state.seeksLine)

        var other = ConversationScrollState()
        _ = other.seekLine(running: false)
        other.lineTop = 1_000
        #expect(other.lineMoved() == nil)
        // The line first: the viewport's own report lands it.
        #expect(other.update(.init(contentHeight: 5_000, height: 700, offset: 4_300)) == 992)
    }

    /// (d) Mark as Unread goes back to its message with a jump, which wins over the NEW line.
    @MainActor @Test func aJumpWinsOverTheNewLine() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = state.seekLine(running: false)
        state.leaveEnd(atReload: 0)
        state.lineTop = 1_000
        #expect(state.lineMoved() == nil)
        #expect(!state.seeksLine)

        // The line Mark as Unread leaves is one the conversation doesn't open at.
        let thread = ChatThread.sample(
            "atlas",
            state: ThreadState(
                history: [
                    HistoryMessage(role: "assistant", text: "Earlier"),
                    HistoryMessage(role: "assistant", text: "Newest"),
                ], running: false))
        thread.markUnread(from: thread.state.items.first)
        _ = thread.opened()
        #expect(thread.newLine?.isReturnPoint == true)

        let unread = ChatThread.sample("forge", state: ThreadState(history: [], running: false))
        unread.unreadCount = 1
        unread.isVisible = true
        #expect(unread.newLine?.isReturnPoint == false)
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

    /// A reply still being written: open at the first new message and stay, even where the new part
    /// fits, until the reader goes to the end.
    @Test func aRunningReplyIsntFollowedUntilYouGoToTheEnd() {
        var (state, move) = opened(lineTop: 4_500, running: true)
        #expect(move == nil)
        #expect(!state.followsEnd)
        state.arrived(atReload: 0)
        state.arrived(atReload: 0)
        // The reply grows below: nothing moves, and the way back says something new is there.
        #expect(state.update(.init(contentHeight: 5_600, height: 700, offset: 4_300)) == nil)
        #expect(state.isAwayFromEnd)
        #expect(state.hasNewBelow)
        #expect(state.jumpToEnd() == 4_900)
        #expect(state.followsEnd)
    }

    /// Scrolling by hand ends it: the line no longer decides where the chat is.
    @Test func scrollingByHandLetsGo() {
        var (state, _) = opened(lineTop: 3_000)
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 2_500))
        _ = state.scrollingByHand(false)
        #expect(!state.restsAtLine)
        // A reload then goes to the end, as before.
        #expect(state.reload(1) == 4_300)
    }

    /// iPhone: a chat opened from a notification shows what it had, then the gateway's load. Not
    /// moved since, it goes back to the NEW line, not to the end.
    @Test func aReloadGoesBackToTheLine() {
        var (state, _) = opened(lineTop: 3_000)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 2_992))
        // The reloaded rows are new views: the line isn't measured yet.
        state.lineTop = nil
        #expect(state.reload(1) == nil)
        #expect(state.update(.init(contentHeight: 6_000, height: 700, offset: 2_992)) == nil)
        state.lineTop = 4_000
        #expect(state.lineMoved() == 3_992)
    }

    /// The bars over the message box take their room after the chat opened at its NEW line: the
    /// line stays under the top bar rather than the bottom line staying put.
    @Test func lessRoomKeepsTheLineAtTheTop() {
        var (state, _) = opened(lineTop: 3_000)
        state.keepsBottomOnResize = true
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 2_992))
        #expect(state.update(.init(contentHeight: 5_000, height: 580, offset: 2_992)) == nil)
    }

    /// Opened at its NEW line, a chat builds its earlier messages a moment later, as one opened at
    /// its end does: drawing the chat comes first.
    @Test func earlierMessagesWaitWhileAtTheLine() {
        var (state, _) = opened(lineTop: 300)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 292))
        #expect(state.nearsTop)
        #expect(state.earlierCanWait)
    }
}
