import Foundation
import Testing

@testable import UsualUI

/// iPhone: a chat with new messages opens with its NEW line just under the bar, decided once both
/// the scroll view and the line have reported, in one move, and held there until you move the
/// chat. These call what `ConversationScroll` calls on iPhone.
struct PhoneOpeningTests {
    /// 3,000 pt of messages in a 700 pt scroll view: the end is at 2,300.
    private func viewport(_ offset: CGFloat, height: CGFloat = 3_000) -> ConversationViewport {
        ConversationViewport(contentHeight: height, height: 700, offset: offset)
    }

    private let row: (ConversationOpening.Moment) -> ConversationOpening.Spot? = { _ in .init(row: 10) }
    private let none: (ConversationOpening.Moment) -> ConversationOpening.Spot? = { _ in nil }

    /// One scroll report, as `ConversationScroll.viewportChanged` makes it on iPhone.
    private func report(
        _ state: inout ConversationScrollState, _ viewport: ConversationViewport,
        spot: (ConversationOpening.Moment) -> ConversationOpening.Spot?
    ) -> CGFloat? {
        let move = state.update(viewport)
        state.heldLineReport()
        return state.phoneOpening(spot: spot) ?? move
    }

    /// Opened at a line at 300, landed at 296.
    private func landed() -> ConversationScrollState {
        var state = ConversationScrollState()
        _ = report(&state, viewport(2_300), spot: row)
        _ = state.newLineLaidOut(at: 300, spot: row)
        _ = report(&state, viewport(296), spot: row)
        return state
    }

    @Test func opensAtTheLineOnceBothHaveReported() {
        var state = ConversationScrollState()
        // The scroll view starts at the end; the line hasn't said where it is.
        #expect(report(&state, viewport(2_300), spot: row) == nil)
        #expect(state.followsEnd)
        #expect(state.newLineLaidOut(at: 1_000, spot: row) == nil)
        #expect(state.opening.held == 1_000 - ConversationOpening.phoneGap)
        #expect(!state.followsEnd)
        #expect(state.opening.isAsking)
    }

    @Test func theLineMayReportFirst() {
        var state = ConversationScrollState()
        #expect(state.newLineLaidOut(at: 1_000, spot: row) == nil)
        #expect(report(&state, viewport(2_300), spot: row) == nil)
        #expect(state.opening.held == 1_000 - ConversationOpening.phoneGap)
    }

    /// A report from before the move lands still shows the end: it moves nothing, doesn't make the
    /// chat follow the end, and adds nothing above. The landing's report ends the ask, and the
    /// chat stays there.
    @Test func reportsBeforeTheLandingChangeNothing() {
        var state = ConversationScrollState()
        _ = report(&state, viewport(2_300), spot: row)
        _ = state.newLineLaidOut(at: 300, spot: row)
        #expect(report(&state, viewport(2_300), spot: row) == nil)
        #expect(!state.followsEnd)
        #expect(!state.nearsTop)
        #expect(state.opening.isAsking)

        #expect(report(&state, viewport(296), spot: row) == nil)
        #expect(!state.opening.isAsking)
        #expect(!state.followsEnd)
        // Below the line is on screen now; more replies come at the end and it stays.
        #expect(report(&state, viewport(296, height: 3_400), spot: row) == nil)
        #expect(!state.followsEnd)
    }

    /// The scroll view dropped the move: it's made again until a report shows it landed, but not
    /// under a finger, and given up after `maxAsks`: the end, as main, with the line out of sight.
    @Test func aMoveThatDidntLandIsMadeAgainThenGivenUp() {
        var state = ConversationScrollState()
        _ = report(&state, viewport(2_300), spot: row)
        _ = state.newLineLaidOut(at: 1_000, spot: row)
        for _ in 0..<ConversationOpening.maxAsks {
            #expect(state.lineMove() == 996)
            _ = report(&state, viewport(2_100), spot: row)
        }
        #expect(state.lineMove() == 2_300)
        #expect(state.followsEnd)
        #expect(state.opening.held == nil)

        var landing = ConversationScrollState()
        _ = report(&landing, viewport(2_300), spot: row)
        _ = landing.newLineLaidOut(at: 1_000, spot: row)
        _ = landing.scrollingByHand(true, touching: true)
        #expect(landing.lineMove() == nil)
    }

    /// Given up with the line on screen, the chat stays where it is.
    @Test func givenUpWithTheLineInSightStays() {
        var state = ConversationScrollState()
        _ = report(&state, viewport(2_300), spot: row)
        _ = state.newLineLaidOut(at: 1_000, spot: row)
        _ = report(&state, viewport(900), spot: row)
        for _ in 0..<ConversationOpening.maxAsks { _ = state.lineMove() }
        #expect(state.lineMove() == nil)
        #expect(!state.followsEnd)
        #expect(state.opening.held == nil)
    }

    /// Only the timed retries count toward giving up: moves asked for by reports don't.
    @Test func onlyTimedRetriesCount() {
        var state = ConversationScrollState()
        _ = report(&state, viewport(2_300), spot: row)
        _ = state.newLineLaidOut(at: 1_000, spot: row)
        for _ in 0...ConversationOpening.maxAsks { #expect(state.lineMove(counts: false) == 996) }
        #expect(state.opening.isAsking)
    }

    /// A second load with a line, after the first reached its line: a move that never lands goes
    /// to the end, as the first would have.
    @Test func aSecondLineLoadThatNeverLandsGoesToTheEnd() {
        var state = landed()
        state.loadLeftLine()
        _ = state.reload(1)
        _ = report(&state, viewport(296, height: 3_600), spot: row)
        _ = state.newLineLaidOut(at: 1_000, spot: row)
        for _ in 0..<ConversationOpening.maxAsks { #expect(state.lineMove() == 996) }
        #expect(state.lineMove() == 2_900)
        #expect(state.followsEnd)
    }

    /// Touched before the line was laid out: the first moment is over, and the line's report
    /// doesn't move the chat under the finger.
    @Test func aTouchBeforeTheLineEndsTheFirstMoment() {
        var state = ConversationScrollState()
        _ = report(&state, viewport(2_300), spot: row)
        _ = state.scrollingByHand(true, touching: true)
        #expect(state.opening.due == nil)
        _ = state.scrollingByHand(false)
        #expect(state.newLineLaidOut(at: 1_000, spot: row) == nil)
        #expect(!state.opening.isAsking)
    }

    /// Without the late line (the Mac), a load goes to the end, as any load, from wherever the
    /// chat was.
    @Test func aLoadWithoutALineLoadGoesToTheEnd() {
        var state = ConversationScrollState()
        _ = report(&state, viewport(2_300), spot: none)
        _ = state.scrollingByHand(true, touching: true)
        _ = report(&state, viewport(1_000), spot: none)
        _ = state.scrollingByHand(false)
        #expect(!state.followsEnd)
        #expect(state.reload(1) == 2_300)
        #expect(state.followsEnd)
    }

    /// Held at the line, nothing comes in above it to move it; a touch lets earlier messages come.
    @Test func earlierMessagesWaitWhileTheLineIsHeld() {
        var state = landed()
        #expect(!state.opening.isAsking)
        #expect(!state.nearsTop)
        _ = report(&state, viewport(296, height: 3_400), spot: row)
        #expect(!state.nearsTop)
        _ = state.scrollingByHand(true, touching: true)
        _ = state.scrollingByHand(false)
        #expect(!state.nearsTop)
    }

    /// Held, the line laid out elsewhere is moved to again; a move nobody asked for (VoiceOver,
    /// the keys) ends the hold.
    @Test func aHeldLineThatMovesIsFollowedAndAnyOtherMoveEndsIt() {
        var state = landed()
        _ = state.newLineLaidOut(at: 340, spot: row)
        #expect(state.opening.held == 336)
        #expect(state.lineMove() == 336)
        _ = report(&state, viewport(336), spot: row)
        #expect(!state.nearsTop)
        _ = report(&state, viewport(500), spot: row)
        #expect(state.opening.held == nil)
        #expect(!state.nearsTop)
    }

    /// The message box tapped: the keyboard moves the chat as always, what was at the bottom staying
    /// above it, and the hold ends.
    @Test func theKeyboardMovesTheChatAsAlwaysAndEndsTheHold() {
        var state = landed()
        state.keepsBottomOnResize = true
        let up = ConversationViewport(contentHeight: 3_000, height: 400, offset: 296)
        #expect(report(&state, up, spot: row) == 596)
        _ = report(&state, ConversationViewport(contentHeight: 3_000, height: 400, offset: 596), spot: row)
        #expect(state.opening.held == nil)
    }

    /// Another load while the move hasn't landed: the end, as any load.
    @Test func aReloadEndsTheAsk() {
        var state = ConversationScrollState()
        _ = report(&state, viewport(2_300), spot: row)
        _ = state.newLineLaidOut(at: 1_000, spot: row)
        _ = report(&state, viewport(2_100), spot: row)
        #expect(state.reload(1) == 2_300)
        #expect(state.followsEnd)
        #expect(!state.opening.isAsking)
    }

    @Test func nothingNewStaysAtTheEnd() {
        var state = ConversationScrollState()
        #expect(report(&state, viewport(2_300), spot: none) == nil)
        #expect(state.followsEnd)
        // The moment is over: a line laid out later doesn't move the chat.
        #expect(state.newLineLaidOut(at: 1_000, spot: row) == nil)
        #expect(state.followsEnd)
    }

    /// What's new fits on screen: the end, as on the Mac.
    @Test func newMessagesThatFitOpenAtTheEnd() {
        var state = ConversationScrollState()
        _ = report(&state, viewport(2_300), spot: row)
        #expect(state.newLineLaidOut(at: 2_500, spot: row) == nil)
        #expect(state.followsEnd)
        #expect(!state.opening.isAsking)
    }

    /// A load that left a NEW line opens the chat there, unless you moved it: the load doesn't
    /// take it to the end meanwhile.
    @Test func aLoadThatLeftALineOpensAtIt() {
        var state = ConversationScrollState()
        _ = report(&state, viewport(2_300), spot: none)
        state.loadLeftLine()
        #expect(state.reload(1) == nil)
        #expect(!state.followsEnd)
        #expect(report(&state, viewport(2_300, height: 3_600), spot: row) == nil)
        #expect(state.newLineLaidOut(at: 2_000, spot: row) == nil)
        #expect(state.opening.held == 1_996)
    }

    /// The load left no line in what's shown: the end, as any load.
    @Test func aLoadWithoutItsLineGoesToTheEnd() {
        var state = ConversationScrollState()
        _ = report(&state, viewport(2_300), spot: none)
        state.loadLeftLine()
        _ = state.reload(1)
        #expect(report(&state, viewport(2_300, height: 3_600), spot: none) == 2_900)
        #expect(state.followsEnd)
    }

    /// Opened on the saved copy with no line, touched, then the load that settles the opening
    /// leaves one: the chat stays where your finger left it, and says so.
    @Test func aTouchBeforeTheLoadSettlesMeansNoJump() {
        var state = ConversationScrollState()
        _ = report(&state, viewport(2_300), spot: none)
        #expect(state.opening.takeLanding() == "at=end why=no_line moment=first")
        _ = state.scrollingByHand(true, touching: true)
        _ = state.update(viewport(2_000))
        _ = state.scrollingByHand(false)
        state.loadLeftLine()
        #expect(state.opening.takeLanding() == "at=kept why=moved_before_load")
        #expect(state.opening.due == nil)
        _ = state.reload(1)
        #expect(state.newLineLaidOut(at: 2_400, spot: row) == nil)
        #expect(state.opening.held == nil)
        #expect(!state.opening.isAsking)
    }

    @Test func theLandingSaysWhereTheLineLoadLeftTheChat() {
        var state = landed()
        #expect(state.opening.takeLanding() == "at=line why=landed tries=0")
        #expect(state.opening.takeLanding() == nil)
    }

    @Test func aTouchASendOrJumpToLatestEndsIt() {
        var touched = ConversationScrollState()
        _ = report(&touched, viewport(2_300), spot: row)
        _ = touched.newLineLaidOut(at: 1_000, spot: row)
        _ = touched.scrollingByHand(true, touching: true)
        #expect(!touched.opening.isAsking)
        _ = touched.scrollingByHand(false)
        touched.loadLeftLine()
        #expect(touched.opening.due == nil)

        var sent = ConversationScrollState()
        _ = sent.sent(MessageCount(load: 0, count: 1))
        _ = report(&sent, viewport(2_300), spot: row)
        _ = sent.newLineLaidOut(at: 1_000, spot: row)
        _ = report(&sent, viewport(996), spot: row)
        #expect(sent.sent(MessageCount(load: 0, count: 2)) == 2_300)
        #expect(sent.followsEnd)
        sent.loadLeftLine()
        #expect(sent.reload(1) == 2_300)
        #expect(sent.followsEnd)

        var jumped = ConversationScrollState()
        _ = report(&jumped, viewport(2_300), spot: row)
        _ = jumped.newLineLaidOut(at: 1_000, spot: row)
        _ = report(&jumped, viewport(996), spot: row)
        #expect(jumped.jumpToEnd() == 2_300)
        #expect(jumped.followsEnd)
        #expect(!jumped.opening.isAsking)
    }
}
