import Foundation
import Testing

@testable import UsualUI

/// iPhone: a chat with new messages opens with its NEW line just under the bar, decided once both
/// the scroll view and the line have reported, in one move. Asking for the move decides: reports
/// from before it lands don't undo it. These call what `ConversationScroll` calls on iPhone.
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
        _ = state.landOpening()
        return state.phoneOpening(spot: spot)?.offset ?? move
    }

    @Test func opensAtTheLineOnceBothHaveReported() {
        var state = ConversationScrollState()
        // The scroll view starts at the end; the line hasn't said where it is.
        #expect(report(&state, viewport(2_300), spot: row) == nil)
        #expect(state.followsEnd)
        let step = state.newLineLaidOut(at: 1_000, spot: row)
        #expect(step == .line(.init(token: 1, offset: 1_000 - ConversationOpening.phoneGap)))
        #expect(!state.followsEnd)
        #expect(state.opening.isAsking)
    }

    @Test func theLineMayReportFirst() {
        var state = ConversationScrollState()
        #expect(state.newLineLaidOut(at: 1_000, spot: row) == nil)
        #expect(report(&state, viewport(2_300), spot: row) == 1_000 - ConversationOpening.phoneGap)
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

    /// The scroll view dropped the move: it's asked for again until a report shows it landed, but
    /// not under a finger.
    @Test func aMoveThatDidntLandIsAskedAgain() {
        var state = ConversationScrollState()
        _ = report(&state, viewport(2_300), spot: row)
        _ = state.newLineLaidOut(at: 1_000, spot: row)
        #expect(state.openingRetry() == 996)
        _ = report(&state, viewport(2_100), spot: row)
        #expect(state.openingRetry() == 996)
        _ = state.scrollingByHand(true, touching: true)
        #expect(state.openingRetry() == nil)

        var landing = ConversationScrollState()
        _ = report(&landing, viewport(2_300), spot: row)
        _ = landing.newLineLaidOut(at: 1_000, spot: row)
        _ = report(&landing, viewport(996), spot: row)
        #expect(landing.openingRetry() == nil)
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
        #expect(state.newLineLaidOut(at: 2_500, spot: row) == .end(nil))
        #expect(state.followsEnd)
        #expect(!state.opening.isAsking)
    }

    /// Something above the line grew before the move landed: it's asked again for where the line is.
    @Test func aLineMovedBeforeTheLandingIsAskedAgain() {
        var state = ConversationScrollState()
        _ = report(&state, viewport(2_300), spot: row)
        _ = state.newLineLaidOut(at: 1_000, spot: row)
        #expect(state.newLineLaidOut(at: 1_000, spot: row) == nil)
        #expect(state.newLineLaidOut(at: 1_040, spot: row) == .line(.init(token: 2, offset: 1_036)))
        #expect(report(&state, viewport(996), spot: row) == nil)
        #expect(state.opening.isAsking)
        _ = report(&state, viewport(1_036), spot: row)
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
        #expect(state.newLineLaidOut(at: 2_000, spot: row) == .line(.init(token: 1, offset: 1_996)))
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
