import Foundation
import Testing

@testable import UsualUI

/// iPhone: what the screen asks the conversation to move for glides instead of landing in one frame.
struct ConversationGlideTests {
    private func phone() -> ConversationScrollState {
        var state = ConversationScrollState()
        state.keepsBottomOnResize = true
        state.glides = true
        return state
    }

    /// ✕ ends a take in one frame, the box's height with it: the conversation lands with the box,
    /// as after Send, and drops the glide the words growing the box had under way. Once: the keys'
    /// next change glides. Gliding, the rows went on for 12 frames after the box (622 → 660 pt).
    @Test func aCancelledTakeLandsWithTheBox() {
        var state = phone()
        _ = state.update(.init(contentHeight: 3_000, height: 355, offset: 2_645))
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_645)) == 2_667)
        #expect(state.takeMotion() == .resize)
        state.boxResizesAtOnce()
        #expect(state.update(.init(contentHeight: 3_000, height: 371, offset: 2_650)) == 2_629)
        #expect(state.takeMotion() == .jump)
        #expect(state.update(.init(contentHeight: 3_000, height: 371, offset: 2_629)) == nil)
        #expect(state.update(.init(contentHeight: 3_000, height: 300, offset: 2_629)) == 2_700)
        #expect(state.takeMotion() == .resize)
    }

    /// The keyboard comes up under a chat that follows its end. The conversation goes up with it,
    /// and the frames on the way, which still report where it has got to, don't snap it there.
    @Test func theKeyboardTakesTheConversationUpWithIt() {
        var state = phone()
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_300)) == 2_667)
        #expect(state.takeMotion() == .resize)
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_420)) == nil)
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_600)) == nil)
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_667)) == nil)
        // Arrived: the next correction is a plain one again.
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_500)) == 2_667)
        #expect(state.takeMotion() == .jump)
    }

    /// The call's tray takes its room in one step. The height comes a report before the scroll
    /// view has the inset, so the glide asked for then can't move (and the scroll view stays
    /// `.animating`); the inset landing, while the tray's room is awaited, goes to the end at once.
    /// Numbers from the Simulator's trace.
    @Test func theTraysRoomIsMadeWhenTheInsetLands() {
        var state = phone()
        _ = state.update(.init(contentHeight: 2_069, height: 544, offset: 1_525))
        _ = state.roomComesInOneStep()
        #expect(state.update(.init(contentHeight: 2_069, height: 498, offset: 1_525)) == 1_571)
        #expect(state.takeMotion() == .resize)
        _ = state.scrollingByHand(false, animating: true)
        #expect(state.oneStepRoomLanded() == 1_571)
        #expect(state.takeMotion() == .jump)
        // Once: the next inset change is the keyboard's, or the box's own.
        #expect(!state.waitsForOneStepRoom)
        #expect(state.oneStepRoomLanded() == nil)
    }

    /// With no tray coming, an inset that changes (the keys, a box growing) asks for nothing here:
    /// the conversation moves as it always did. On `0703353e` the inset was part of every report,
    /// and the same glide held short of its end jumped there: keys up, a growing draft and a short
    /// chat stopped moving as on `main`.
    @Test func withNoTrayComingTheInsetAsksForNothing() {
        var state = phone()
        _ = state.update(.init(contentHeight: 2_069, height: 544, offset: 1_525))
        #expect(state.update(.init(contentHeight: 2_069, height: 498, offset: 1_525)) == 1_571)
        _ = state.takeMotion()
        _ = state.scrollingByHand(false, animating: true)
        #expect(!state.waitsForOneStepRoom)
        #expect(state.oneStepRoomLanded() == nil)
    }

    /// Scrolled up, the tray takes its height from the bottom of the visible area: the lines
    /// being read stay where they are when it comes and when it goes. Without this, the bottom
    /// line was kept and the chat moved up by the tray's 46 pt, and stayed there after the call.
    @Test func theTrayLeavesAScrolledUpReaderWhereTheyAre() {
        var state = phone()
        _ = state.update(.init(contentHeight: 3_000, height: 544, offset: 2_456))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 3_000, height: 544, offset: 1_800))
        _ = state.scrollingByHand(false)
        _ = state.roomComesInOneStep()
        #expect(state.update(.init(contentHeight: 3_000, height: 498, offset: 1_800)) == nil)
        // The scroll view can already have moved before the report: the reading goes back.
        #expect(state.update(.init(contentHeight: 3_000, height: 498, offset: 1_846)) == 1_800)
        _ = state.update(.init(contentHeight: 3_000, height: 498, offset: 1_800))
        _ = state.oneStepRoomLanded()
        _ = state.roomComesInOneStep()
        #expect(state.update(.init(contentHeight: 3_000, height: 544, offset: 1_800)) == nil)
        #expect(state.update(.init(contentHeight: 3_000, height: 544, offset: 1_754)) == 1_800)
    }

    /// A mark whose inset never came goes when it's overdue; a later mark isn't dropped by an
    /// earlier one's timeout. At the end already, nothing is asked.
    @Test func theTraysMarkHasAWayOut() {
        var state = phone()
        _ = state.update(.init(contentHeight: 2_069, height: 498, offset: 1_571))
        let first = state.roomComesInOneStep()
        let second = state.roomComesInOneStep()
        state.oneStepRoomOverdue(first)
        #expect(state.waitsForOneStepRoom)
        state.oneStepRoomOverdue(second)
        #expect(!state.waitsForOneStepRoom)
        _ = state.roomComesInOneStep()
        #expect(state.oneStepRoomLanded() == nil)
        #expect(!state.waitsForOneStepRoom)
    }

    /// Read a little way up, the line at the bottom of the screen stays there as the keyboard
    /// comes up, in one frame as before: only following the end glides.
    @Test func theBottomLineJumpsWithTheKeyboard() {
        var state = phone()
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_000))
        _ = state.scrollingByHand(false)
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_000)) == 2_367)
        #expect(state.takeMotion() == .jump)
    }

    /// The glide puts the scroll view in `.animating` and then `.idle`, which isn't a hand on it:
    /// that mustn't ask for the glide's target again without animation while it's drawn.
    @Test func theGlidesOwnPhasesDontJumpIt() {
        var state = phone()
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_300)) == 2_667)
        #expect(state.takeMotion() == .resize)
        // An `.idle` before the scroll view starts it, as the run logged.
        #expect(state.scrollingByHand(false) == nil)
        #expect(state.scrollingByHand(false, animating: true) == nil)
        #expect(state.takeMotion() == .jump)
        #expect(state.followsEnd)
    }

    /// The glide's own completion came 2–19 ms after `.animating`, with the conversation a few
    /// points from where it started. Neither that nor the position then ends the glide or jumps
    /// it; the return to `.idle` does, and a jump then only goes where the glide went.
    @Test func aGlideEndsWhenTheScrollViewStopsAnimating() {
        var state = phone()
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_300)) == 2_667)
        _ = state.takeMotion()
        #expect(state.scrollingByHand(false, animating: true) == nil)
        let dropped = state.glideOverdue(at: 2_667)
        #expect(!dropped)
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_303)) == nil)
        #expect(state.scrollingByHand(false) == 2_667)
        #expect(state.takeMotion() == .jump)
        // Over: a later report short of the end is corrected at once.
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_667)) == nil)
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_600)) == 2_667)
        #expect(state.takeMotion() == .jump)
    }

    /// A glide the scroll view never starts drawing, as one asked for while the keyboard came up
    /// in a short chat, is dropped when its time is up, not landed then: landed, it moved the chat
    /// half a second after the keys settled. Later reports are corrected as usual.
    @Test func aGlideNeverDrawnIsDroppedWhenOverdue() {
        var state = phone()
        _ = state.update(.init(contentHeight: 369, height: 670, offset: 0))
        #expect(state.update(.init(contentHeight: 369, height: 347, offset: 0)) == 22)
        #expect(state.takeMotion() == .resize)
        let dropped = state.glideOverdue(at: 22)
        #expect(dropped)
        #expect(state.takeMotion() == .jump)
        #expect(state.update(.init(contentHeight: 369, height: 347, offset: 10)) == 22)
        #expect(state.takeMotion() == .jump)
    }

    /// Two glides asked for as the keyboard comes up, before the scroll view has its room: it goes
    /// as far as it can, in one frame, and the next position it reports is corrected to the end,
    /// rather than waited on as the glide under way.
    @Test func aGlideNotDrawnIsCorrectedByTheNextPosition() {
        var state = phone()
        _ = state.update(.init(contentHeight: 1_700, height: 700, offset: 1_000))
        #expect(state.update(.init(contentHeight: 1_700, height: 345, offset: 1_000)) == 1_355)
        #expect(state.takeMotion() == .resize)
        #expect(state.update(.init(contentHeight: 1_700, height: 327, offset: 1_000)) == 1_373)
        #expect(state.takeMotion() == .resize)
        state.glideCompleted(at: 1_355)
        state.glideCompleted(at: 1_373)
        #expect(state.update(.init(contentHeight: 1_700, height: 327, offset: 1_355)) == 1_373)
        #expect(state.takeMotion() == .jump)
    }

    /// A glide the scroll view draws is `.animating` when its completion comes: it's left alone.
    @Test func aGlideBeingDrawnIsNotCorrected() {
        var state = phone()
        _ = state.update(.init(contentHeight: 1_700, height: 700, offset: 1_000))
        #expect(state.update(.init(contentHeight: 1_700, height: 327, offset: 1_000)) == 1_373)
        _ = state.scrollingByHand(false, animating: true)
        state.glideCompleted(at: 1_373)
        #expect(state.update(.init(contentHeight: 1_700, height: 327, offset: 1_200)) == nil)
    }

    /// A chat opened at its NEW line takes its room as it opens: it keeps its place in one frame.
    @Test func aChatAwayFromItsEndKeepsItsPlaceAtOnce() {
        var state = phone()
        state.leaveEnd(atReload: 0)
        _ = state.update(.init(contentHeight: 1_500, height: 820, offset: 0))
        #expect(state.update(.init(contentHeight: 1_500, height: 670, offset: 0)) == 150)
        #expect(state.takeMotion() == .jump)
    }

    /// A reply lands while you follow the end: the conversation glides up to it.
    @Test func aReplyLandingGlidesUp() {
        var state = phone()
        state.arrived(atReload: 1)
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        state.arrived(atReload: 1)
        #expect(state.update(.init(contentHeight: 3_400, height: 700, offset: 2_300)) == 2_700)
        #expect(state.takeMotion() == .arrival)
        #expect(state.update(.init(contentHeight: 3_400, height: 700, offset: 2_500)) == nil)
        #expect(state.update(.init(contentHeight: 3_400, height: 700, offset: 2_700)) == nil)
    }

    /// A call's line lands while you read further up: it's no news, so no "New messages".
    @Test func aCallsLineIsNoNews() {
        var state = phone()
        state.arrived(atReload: 1)
        state.leaveEnd(atReload: 1)
        state.arrived(atReload: 1, quietly: true)
        #expect(!state.hasNewBelow)
        state.arrived(atReload: 1)
        #expect(state.hasNewBelow)
    }

    /// Your own message shows at once, as the answer to Send.
    @Test func yourOwnMessageShowsAtOnce() {
        var state = phone()
        _ = state.sent(.init(load: 1, count: 3))
        state.arrived(atReload: 1)
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        state.arrived(atReload: 1)
        _ = state.sent(.init(load: 1, count: 4))
        #expect(state.update(.init(contentHeight: 3_060, height: 700, offset: 2_300)) == 2_360)
        #expect(state.takeMotion() == .jump)
    }

    /// Send puts the keyboard away and the message lands while the conversation glides down with
    /// it: from then on, the moves land at once, as before, until something arrives. A glide asked
    /// again on each of the keyboard's frames left the newest line behind the box.
    @Test func afterSendingTheKeyboardsMovesLandAtOnce() {
        var state = phone()
        _ = state.sent(.init(load: 1, count: 3))
        state.arrived(atReload: 1)
        _ = state.update(.init(contentHeight: 3_000, height: 333, offset: 2_667))
        #expect(state.update(.init(contentHeight: 3_000, height: 500, offset: 2_667)) == 2_500)
        #expect(state.takeMotion() == .resize)
        state.arrived(atReload: 1)
        #expect(state.sent(.init(load: 1, count: 4)) == 2_500)
        #expect(state.takeMotion() == .jump)
        #expect(state.update(.init(contentHeight: 3_060, height: 500, offset: 2_600)) == 2_560)
        #expect(state.takeMotion() == .jump)
        #expect(state.update(.init(contentHeight: 3_060, height: 700, offset: 2_560)) == 2_360)
        #expect(state.takeMotion() == .jump)
        // The reply glides again.
        state.arrived(atReload: 1)
        #expect(state.update(.init(contentHeight: 3_400, height: 700, offset: 2_360)) == 2_700)
        #expect(state.takeMotion() == .arrival)
    }

    /// A reopened chat's scroll view went 330 pt the other way while a glide it never drew was
    /// under way: the correction lands at once instead of waiting for the glide to be overdue.
    @Test func aGlideGoneTheOtherWayLandsAtOnce() {
        var state = phone()
        _ = state.update(.init(contentHeight: 1_989, height: 524, offset: 1_465))
        #expect(state.update(.init(contentHeight: 1_989, height: 544, offset: 1_465)) == 1_445)
        #expect(state.takeMotion() == .resize)
        #expect(state.update(.init(contentHeight: 1_989, height: 544, offset: 1_081)) == 1_445)
        #expect(state.takeMotion() == .jump)
    }

    /// While the scroll view draws a glide, a report from before it isn't taken for a move away.
    @Test func aGlideBeingDrawnIsntTakenForAMoveAway() {
        var state = phone()
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        _ = state.update(.init(contentHeight: 3_000, height: 333, offset: 2_300))
        _ = state.takeMotion()
        _ = state.scrollingByHand(false, animating: true)
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_290)) == nil)
    }

    /// Opening a chat or loading it again lands at its end at once.
    @Test func aReloadLandsAtOnce() {
        var state = phone()
        state.arrived(atReload: 1)
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        state.arrived(atReload: 2)
        #expect(state.reload(2) == nil)
        #expect(state.update(.init(contentHeight: 9_000, height: 700, offset: 2_300)) == 8_300)
        #expect(state.takeMotion() == .jump)
    }

    /// A finger on the conversation takes it from a glide under way.
    @Test func aFingerStopsAGlide() {
        var state = phone()
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        _ = state.update(.init(contentHeight: 3_000, height: 333, offset: 2_300))
        _ = state.takeMotion()
        _ = state.scrollingByHand(true)
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_400)) == nil)
        _ = state.scrollingByHand(false)
        #expect(state.followsEnd == false)
    }

    /// A glide that ends short of where it went, or never draws, leaves the next correction to jump.
    @Test func anEndedGlideLeavesCorrectionsToJump() {
        var state = phone()
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        _ = state.update(.init(contentHeight: 3_000, height: 333, offset: 2_300))
        _ = state.takeMotion()
        state.glideEnded(at: 2_667)
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_500)) == 2_667)
        #expect(state.takeMotion() == .jump)
    }

    /// The Mac's scroll view moves at once, as before.
    @Test func theMacJumps() {
        var state = ConversationScrollState()
        state.glides = false
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_300)) == 2_667)
        #expect(state.takeMotion() == .jump)
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_420)) == 2_667)
    }

    /// Search shows a message further up while the conversation glides: what comes next isn't
    /// taken for that glide's own frames.
    @Test func findingAMessageEndsAGlide() {
        var state = phone()
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        #expect(state.update(.init(contentHeight: 3_000, height: 400, offset: 2_300)) == 2_600)
        _ = state.takeMotion()
        state.leaveEnd(atReload: 0)
        #expect(state.update(.init(contentHeight: 3_000, height: 400, offset: 2_500)) == nil)
        // The bars over the box grow by 100: the line at the bottom stays there, at 2,600.
        #expect(state.update(.init(contentHeight: 3_000, height: 300, offset: 2_500)) == 2_600)
        #expect(state.takeMotion() == .jump)
    }

    /// Earlier messages come in above while the conversation glides to its end: it goes to the new
    /// end at once, as it would without the glide, rather than gliding through what came in.
    @Test func earlierMessagesAddedMidGlideJump() {
        var state = phone()
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        _ = state.update(.init(contentHeight: 3_000, height: 400, offset: 2_300))
        #expect(state.takeMotion() == .resize)
        state.addingAbove()
        #expect(state.update(.init(contentHeight: 5_000, height: 400, offset: 2_400)) == 4_600)
        #expect(state.takeMotion() == .jump)
    }

    /// Something arrives while you read further up: nothing moves, and the way back gets its dot.
    @Test func anArrivalWhileAwayDoesntMove() {
        var state = phone()
        state.arrived(atReload: 1)
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 1_000))
        _ = state.scrollingByHand(false)
        state.arrived(atReload: 1)
        #expect(state.update(.init(contentHeight: 3_400, height: 700, offset: 1_000)) == nil)
        #expect(state.takeMotion() == .jump)
        #expect(state.chrome.hasNewBelow)
    }

    /// Only the keyboard's glide stays under Reduce Motion; corrections never glide.
    @Test func motionsUnderReduceMotion() {
        #expect(ConversationScrollState.Motion.jump.animation(reduceMotion: false) == nil)
        #expect(ConversationScrollState.Motion.resize.animation(reduceMotion: true) != nil)
        #expect(ConversationScrollState.Motion.arrival.animation(reduceMotion: false) != nil)
        #expect(ConversationScrollState.Motion.arrival.animation(reduceMotion: true) == nil)
    }
}
