import CoreGraphics
import Testing

@testable import UsualUI

/// The Mac's two-finger swipe for the times (`SidewaysSwipe`).
struct SidewaysSwipeTests {
    private func swipe(overSidewaysContent: Bool = false) -> SidewaysSwipe {
        var swipe = SidewaysSwipe(cap: 64)
        swipe.began(contentTakesLeft: overSidewaysContent)
        return swipe
    }

    @Test func aSwipeToTheLeftRevealsWithTheFingersUpToTheCap() {
        var swipe = swipe()
        #expect(swipe.moved(x: -5, y: 1) == .reveal(5))
        #expect(swipe.moved(x: -20, y: 0) == .reveal(25))
        #expect(swipe.moved(x: -100, y: 0) == .reveal(64))
        // Back the other way, it follows once the fingers are back under the cap, and stops at nothing.
        #expect(swipe.moved(x: 50, y: 0) == .reveal(64))
        #expect(swipe.moved(x: 40, y: 0) == .reveal(35))
        #expect(swipe.moved(x: 60, y: 0) == .reveal(0))
    }

    @Test func itWaitsForAFewPointsBeforeDeciding() {
        var swipe = swipe()
        #expect(swipe.moved(x: -2, y: 0) == .hold)
        #expect(swipe.moved(x: -1, y: 0) == .hold)
        #expect(swipe.moved(x: -1, y: 0) == .reveal(4))
    }

    @Test func sidewaysMeansOneAndAHalfTimesTheVerticalAtTheStart() {
        var enough = swipe()
        #expect(enough.moved(x: -6, y: 4) == .reveal(6))
        var short = swipe()
        #expect(short.moved(x: -5.9, y: 4) == .pass)
        var down = swipe()
        #expect(down.moved(x: -6, y: -4) == .reveal(6))
    }

    @Test func aVerticalScrollWithSomeDriftStaysVertical() {
        var swipe = swipe()
        #expect(swipe.moved(x: -1, y: -6) == .pass)
        #expect(swipe.phase == .scrolling)
        // Drifting well sideways later changes nothing.
        #expect(swipe.moved(x: -80, y: 0) == .pass)
        #expect(swipe.ended() == .pass)
        #expect(swipe.coasting() == .pass)
    }

    @Test func onceRevealingVerticalMovementDoesntScroll() {
        var swipe = swipe()
        #expect(swipe.moved(x: -10, y: 0) == .reveal(10))
        #expect(swipe.moved(x: 0, y: -40) == .reveal(10))
        #expect(swipe.moved(x: -2, y: 30) == .reveal(12))
    }

    @Test func aSwipeToTheRightDoesNothing() {
        var swipe = swipe()
        #expect(swipe.moved(x: 10, y: 0) == .pass)
        #expect(swipe.moved(x: -60, y: 0) == .pass)
        #expect(swipe.ended() == .pass)
    }

    @Test func aSwipeToTheRightOverAReplyableMessageFollowsTheFingers() {
        var swipe = SidewaysSwipe(cap: 64)
        swipe.began(contentTakesLeft: false, canReply: true)
        #expect(swipe.moved(x: 5, y: 1) == .reply(5))
        #expect(swipe.moved(x: 20, y: 0) == .reply(25))
        #expect(swipe.moved(x: 40, y: 0) == .reply(SwipeToReplyLook.resisted(65, limit: 56)))
        #expect(swipe.ended() == .finishReply)
        #expect(swipe.coasting() == .swallow)
    }

    @Test func aVerticalFirstGestureNeverReplies() {
        var swipe = SidewaysSwipe(cap: 64)
        swipe.began(contentTakesLeft: false, canReply: true)
        #expect(swipe.moved(x: 1, y: -6) == .pass)
        #expect(swipe.moved(x: 80, y: 0) == .pass)
        #expect(swipe.ended() == .pass)
    }

    @Test func sidewaysContentWithRoomToTheRightKeepsTheSwipe() {
        var swipe = SidewaysSwipe(cap: 64)
        swipe.began(contentTakesLeft: false, contentTakesRight: true, canReply: true)
        #expect(swipe.moved(x: 10, y: 0) == .pass)
    }

    @Test func sidewaysContentUnderTheFingersKeepsItsSwipe() {
        var swipe = swipe(overSidewaysContent: true)
        #expect(swipe.moved(x: -10, y: 0) == .pass)
        #expect(swipe.moved(x: -30, y: 0) == .pass)
    }

    @Test func liftingSpringsBackAndItsCoastingIsSwallowed() {
        var swipe = swipe()
        #expect(swipe.moved(x: -30, y: 0) == .reveal(30))
        #expect(swipe.ended() == .release)
        #expect(swipe.coasting() == .swallow)
        // The next swipe starts afresh.
        swipe.began(contentTakesLeft: false)
        #expect(swipe.coasting() == .pass)
        #expect(swipe.moved(x: 0, y: 8) == .pass)
    }

    @Test func aSwipeTooShortToDecideIsTheConversations() {
        var swipe = swipe()
        #expect(swipe.moved(x: -1, y: 0) == .hold)
        #expect(swipe.ended() == .pass)
        #expect(swipe.coasting() == .pass)
    }

    @Test func goingOutOfSightLetsTheRevealGo() {
        var swipe = swipe()
        #expect(swipe.moved(x: -30, y: 0) == .reveal(30))
        #expect(swipe.cancel() == .release)
        #expect(swipe.phase == .idle)
        #expect(swipe.moved(x: -30, y: 0) == .pass)
    }
}
