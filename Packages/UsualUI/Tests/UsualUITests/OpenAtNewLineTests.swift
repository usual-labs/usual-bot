import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

/// A chat with new messages opens at the first one, with the NEW line just under the top bar,
/// unless all that's new fits on screen with the end.
struct OpenAtNewLineTests {
    /// 5,000 pt of messages in a 700 pt conversation, drawn at its end, as a chat is first drawn.
    /// `reloadAt`: opened on the saved copy, with the gateway's to come as that load.
    private func opened(
        lineTop: CGFloat?, running: Bool = false, reloadAt: Int? = nil
    ) -> (ConversationScrollState, CGFloat?) {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        state.lineTop = lineTop
        let move = state.seekLine(running: running, reloadAt: reloadAt)
        return (state, move)
    }

    /// (a) A long new part: the NEW line goes just under the top bar, and the chat stops following
    /// the end, so Jump to latest shows.
    @Test func aLongNewPartOpensAtItsTop() {
        let (state, move) = opened(lineTop: 3_000)
        #expect(move == 3_000 - LineSeek.margin)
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
        var (state, _) = opened(lineTop: 3_000, reloadAt: 1)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 2_992))
        // The reloaded rows are new views: the line isn't measured yet.
        state.lineTop = nil
        #expect(state.reload(1, hasLine: true) == nil)
        #expect(state.update(.init(contentHeight: 6_000, height: 700, offset: 2_992)) == nil)
        state.lineTop = 4_000
        #expect(state.lineMoved() == 3_992)
    }

    /// The bars over the message box take their room after the chat opened at its NEW line: the
    /// chat does what main does (iPhone keeps the bottom line), and that move lets the line go.
    @Test func lessRoomAfterLandingIsAsOnMain() {
        var (state, _) = opened(lineTop: 3_000)
        state.keepsBottomOnResize = true
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 2_992))
        #expect(state.update(.init(contentHeight: 5_000, height: 580, offset: 2_992)) == 3_112)
        _ = state.update(.init(contentHeight: 5_000, height: 580, offset: 3_112))
        #expect(!state.restsAtLine)
    }

    /// Opened at its NEW line, a chat builds its earlier messages a moment later, as one opened at
    /// its end does: drawing the chat comes first.
    @Test func earlierMessagesWaitWhileAtTheLine() {
        var (state, _) = opened(lineTop: 300)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 292))
        #expect(state.nearsTop)
        #expect(state.earlierCanWait)
    }

    // MARK: Round 2: in every other moment, as on main.

    /// (1) A move the app made elsewhere (a fold scrolled into sight, VoiceOver, the status bar)
    /// lets the line go: nothing puts the chat back.
    @Test func aMoveMadeElsewhereLetsTheLineGo() {
        var (state, _) = opened(lineTop: 3_000)
        // Still where it was before the move shows: still on its way.
        #expect(state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300)) == nil)
        #expect(state.restsAtLine)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 2_992))
        #expect(state.restsAtLine)
        #expect(state.update(.init(contentHeight: 5_000, height: 700, offset: 3_300)) == nil)
        #expect(!state.restsAtLine)
        // A later change of size doesn't take it back to the line.
        #expect(state.update(.init(contentHeight: 5_000, height: 640, offset: 3_300)) == nil)
        // Nor does a reload: the end, as on main.
        #expect(state.reload(1, hasLine: true) == 4_360)
    }

    /// Earlier messages coming in above keep the same spot on screen: still at the line, on the
    /// Mac (its scroll view keeps the place) and on iPhone (a move keeps it).
    @Test func earlierMessagesAboveDontLetTheLineGo() {
        var mac = opened(lineTop: 300).0
        _ = mac.update(.init(contentHeight: 5_000, height: 700, offset: 292))
        mac.addingAbove(keepsPlace: true)
        _ = mac.update(.init(contentHeight: 6_000, height: 700, offset: 1_292))
        #expect(mac.restsAtLine)

        var phone = opened(lineTop: 300).0
        _ = phone.update(.init(contentHeight: 5_000, height: 700, offset: 292))
        phone.addingAbove()
        #expect(phone.update(.init(contentHeight: 6_000, height: 700, offset: 292)) == 1_292)
        _ = phone.update(.init(contentHeight: 6_000, height: 700, offset: 1_292))
        #expect(phone.restsAtLine)
    }

    /// (2) Opened at the end because the new part fits: from then on exactly main. The keyboard
    /// taking room glides to the end, and the line is never looked at again.
    @Test func aChatThatOpenedAtTheEndStaysAsOnMain() {
        var (state, _) = opened(lineTop: 4_500)
        state.glides = true
        #expect(!state.restsAtLine)
        #expect(!state.seeksLine)
        state.lineTop = 4_500
        #expect(state.lineMoved() == nil)
        #expect(state.update(.init(contentHeight: 5_000, height: 400, offset: 4_300)) == 4_600)
        #expect(state.takeMotion() == .resize)
        #expect(state.followsEnd)
    }

    /// (3) A line placed while the chat stayed in sight asks nothing: only an opening does.
    @MainActor @Test func aNewLineAloneDoesntOpen() {
        let opening = LineOpening()
        var asked = 0
        opening.listen { _ in asked += 1 }
        #expect(asked == 0)
        opening.open(LineOpening.Ask())
        #expect(asked == 1)
        // Asked before the conversation listens, as both appear in one update: once.
        let early = LineOpening()
        early.open(LineOpening.Ask(running: true))
        var running: Bool?
        early.listen { running = $0.running }
        #expect(running == true)
    }

    /// (4) Two copies of a chat (the main window's, kept out of sight, and a pop-out): only the
    /// one opened goes to the line. Shown later, the other reads it again and the line is gone.
    @MainActor @Test func aHiddenSecondCopyDoesntMove() {
        let thread = ChatThread.sample(
            "atlas",
            state: ThreadState(history: [HistoryMessage(role: "assistant", text: "New")], running: false))
        thread.unreadCount = 1
        thread.isVisible = true
        let popOut = thread.opened()
        #expect(LineOpening.opens(at: thread.newLine, returningTo: popOut))
        // The main window shows it later: opening it again with nothing new clears the line.
        let mainWindow = thread.opened()
        #expect(!LineOpening.opens(at: thread.newLine, returningTo: mainWindow))
        // A jump that comes with the opening wins.
        let line = NewLine.unread(count: 1, since: nil)
        #expect(!LineOpening.opens(at: line, jump: MessageJump(contactID: "atlas", itemID: 0)))
    }

    /// (5) The line goes while the chat rests at it: from there, main's rules.
    @Test func whenTheLineGoesSoDoesItsHold() {
        var (state, _) = opened(lineTop: 3_000)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 2_992))
        state.lineGone()
        #expect(!state.restsAtLine)
        #expect(state.reload(1, hasLine: false) == 4_300)
        #expect(state.followsEnd)

        // A reload without the line ends a wait for it, too.
        var waiting = ConversationScrollState()
        _ = waiting.seekLine(running: false)
        _ = waiting.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = waiting.reload(1, hasLine: false)
        #expect(!waiting.seeksLine)
        waiting.lineTop = 1_000
        #expect(waiting.lineMoved() == nil)
    }

    /// A wait for a line that isn't drawn yet ends when something arrives live: that's a message
    /// arriving in an open chat, as on main.
    @Test func aLiveArrivalEndsTheWait() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = state.seekLine(running: false)
        state.arrived(atReload: 0)
        state.arrived(atReload: 0)
        state.lineTop = 1_000
        #expect(state.lineMoved() == nil)
        #expect(state.followsEnd)
    }

    /// (6) A reload while resting at the line goes back to it, and what it brought below is
    /// announced like a live arrival: the pill with its count.
    @Test func aReloadAnnouncesWhatItAdded() {
        var (state, _) = opened(lineTop: 3_000, reloadAt: 1)
        state.lineNews(MessageCount(load: 0, count: 1))
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 2_992))
        _ = state.reload(1, hasLine: true)
        state.lineNews(MessageCount(load: 1, count: 3))
        _ = state.update(.init(contentHeight: 5_800, height: 700, offset: 2_992))
        state.lineTop = 3_000
        #expect(state.lineMoved() == nil)
        #expect(state.chrome.isAwayFromEnd)
        #expect(state.chrome.newMessagesBelow == 2)
        #expect(state.hasNewBelow)
        // Within one load, counts are live arrivals, which `received` counts.
        state.lineNews(MessageCount(load: 1, count: 4))
        #expect(state.chrome.newMessagesBelow == 2)
        // Only the opening's first reload: a later one, as after the app was away, goes to the end.
        _ = state.update(.init(contentHeight: 5_800, height: 700, offset: 2_992))
        #expect(state.reload(2, hasLine: true) == 5_100)
    }

    /// (7) iPhone keeps the first frame back while a move to the line hasn't shown, and no longer.
    @Test func theFirstFrameWaitsOnlyForTheMove() {
        var state = ConversationScrollState()
        _ = state.seekLine(running: false)
        #expect(state.isLandingAtLine)
        #expect(state.update(.init(contentHeight: 5_000, height: 700, offset: 0)) == 4_300)
        state.lineTop = 1_000
        #expect(state.lineMoved() == 992)
        #expect(state.isLandingAtLine)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 992))
        #expect(!state.isLandingAtLine)

        var fits = ConversationScrollState()
        _ = fits.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        fits.lineTop = 4_500
        _ = fits.seekLine(running: false)
        #expect(!fits.isLandingAtLine)
    }

    // MARK: Round 3: the reload path.

    /// (A) The gateway's copy lays the rows above the line out taller: the chat lands where the
    /// line is now, not where it was in the saved copy.
    @Test func aReloadLandsWhereTheLineIsNow() {
        var (state, _) = opened(lineTop: 3_000, reloadAt: 1)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 2_992))
        // Asked as the reload comes, before its layout: the line's top is still the old one.
        #expect(state.reload(1, hasLine: true) == nil)
        _ = state.update(.init(contentHeight: 5_400, height: 700, offset: 2_992))
        state.lineTop = 3_400
        #expect(state.lineMoved() == 3_392)
    }

    /// (A) The line's place in an earlier load doesn't count: it waits for the line to report in
    /// the load shown, which it does as it's drawn afresh. The old line going doesn't wipe it.
    @MainActor @Test func theLinesOldPlaceDoesntCount() {
        let spot = NewLineSpot()
        var moves = 0
        spot.moved = { moves += 1 }
        spot.laidOut(row: 5, load: 0, top: 3_000)
        #expect(spot.top(above: 5) == 3_000)
        spot.load = 1
        #expect(spot.top(above: 5) == nil)
        // The same place, reported again for the new load, still counts as news.
        spot.laidOut(row: 5, load: 1, top: 3_000)
        #expect(moves == 2)
        spot.gone(row: 5, load: 0)
        #expect(spot.top(above: 5) == 3_000)
    }

    /// (B) A chat opened on a saved copy without the new reply: nothing is hidden or held, and the
    /// gateway's copy that brings the line goes to it, once.
    @Test func theGatewaysCopyBringsTheLine() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        #expect(state.seekLine(running: false, hasLine: false, reloadAt: 1) == nil)
        #expect(!state.isLandingAtLine)
        #expect(state.followsEnd)
        #expect(state.reload(1, hasLine: true) == nil)
        _ = state.update(.init(contentHeight: 5_600, height: 700, offset: 4_300))
        state.lineTop = 4_000
        #expect(state.lineMoved() == 3_992)
        _ = state.update(.init(contentHeight: 5_600, height: 700, offset: 3_992))
        #expect(state.reload(2, hasLine: true) == 4_900)
    }

    /// (B) Whatever you did first wins over that late move: the keyboard up (a tap in the box),
    /// typing, or a scroll.
    @Test func whatYouDoFirstWinsOverTheReload() {
        var keyboard = ConversationScrollState()
        keyboard.keepsBottomOnResize = true
        _ = keyboard.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = keyboard.seekLine(running: false, hasLine: false, reloadAt: 1)
        #expect(keyboard.update(.init(contentHeight: 5_000, height: 400, offset: 4_300)) == 4_600)
        _ = keyboard.update(.init(contentHeight: 5_000, height: 400, offset: 4_600))
        #expect(keyboard.reload(1, hasLine: true) == nil)
        keyboard.lineTop = 4_000
        #expect(keyboard.lineMoved() == nil)
        #expect(keyboard.followsEnd)

        var typed = opened(lineTop: 3_000, reloadAt: 1).0
        _ = typed.update(.init(contentHeight: 5_000, height: 700, offset: 2_992))
        #expect(typed.reload(1, hasLine: true, untouched: false) == 4_300)

        var scrolled = ConversationScrollState()
        _ = scrolled.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = scrolled.seekLine(running: false, hasLine: false, reloadAt: 1)
        _ = scrolled.scrollingByHand(true)
        _ = scrolled.update(.init(contentHeight: 5_000, height: 700, offset: 3_000))
        _ = scrolled.scrollingByHand(false)
        _ = scrolled.reload(1, hasLine: true)
        #expect(!scrolled.seeksLine)
    }

    /// (C) The hold is the opening's own: a reload of a chat that was already attached as it
    /// opened isn't the one it waits for, so it goes to the end, as on main.
    @Test func onlyTheOpeningsOwnReloadGoesBack() {
        var (state, _) = opened(lineTop: 3_000)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 2_992))
        #expect(state.reload(1, hasLine: true) == 4_300)
        #expect(state.followsEnd)
        #expect(!state.restsAtLine)
    }

    /// (C) Out of sight, the opening holds nothing: its reload, when it comes, is as on main.
    @Test func outOfSightHoldsNothing() {
        var (state, _) = opened(lineTop: 3_000, reloadAt: 1)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 2_992))
        state.lineGone()
        #expect(state.reload(1, hasLine: true) == 4_300)
    }

    /// (D) A move to the line the scroll view didn't take is let go: the chat is as on main from
    /// where it is, following the end it's at.
    @Test func aMoveThatDoesntShowIsLetGo() {
        var (state, move) = opened(lineTop: 3_000)
        #expect(move == 2_992)
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        #expect(state.isLandingAtLine)
        #expect(state.landingOverdue(at: 2_992) == nil)
        #expect(!state.isLandingAtLine)
        #expect(!state.restsAtLine)
        #expect(state.followsEnd)
        // A move that showed isn't touched.
        var landed = opened(lineTop: 3_000).0
        _ = landed.update(.init(contentHeight: 5_000, height: 700, offset: 2_992))
        #expect(landed.landingOverdue(at: 2_992) == nil)
        #expect(landed.restsAtLine)
    }

    /// (E) No row to land on, as a line over a last tool step Simple view hides: no wait at all.
    @Test func nothingToLandOnMeansNoSeek() {
        var state = ConversationScrollState()
        _ = state.update(.init(contentHeight: 5_000, height: 700, offset: 4_300))
        _ = state.seekLine(running: false, hasLine: false)
        #expect(!state.seeksLine)
        #expect(!state.isLandingAtLine)
        // Its row going mid-wait ends it too.
        var waiting = ConversationScrollState()
        _ = waiting.seekLine(running: false)
        waiting.lineRowGone()
        #expect(!waiting.isLandingAtLine)
        // What the opening is told for such a line: no row, in a chat or a room.
        let items = [TranscriptItem(id: 0, content: .user("Hi")), TranscriptItem(id: 1, content: .activity([]))]
        let rows = TranscriptView.rows(of: items, cardsAt: 2, showingTools: false)
        #expect(TranscriptView.newLineRow(in: rows, items: items, line: 1) == nil)
        #expect(RoomPane.newLineRow(in: items, from: 0, showingTools: false, line: 1) == nil)
    }
}
