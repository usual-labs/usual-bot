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

    /// Read a little way up, the line at the bottom of the screen goes up with the keyboard too.
    @Test func theBottomLineGoesUpWithTheKeyboard() {
        var state = phone()
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_300))
        _ = state.scrollingByHand(true)
        _ = state.update(.init(contentHeight: 3_000, height: 700, offset: 2_000))
        _ = state.scrollingByHand(false)
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_000)) == 2_367)
        #expect(state.takeMotion() == .resize)
        #expect(state.update(.init(contentHeight: 3_000, height: 333, offset: 2_200)) == nil)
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
    /// it: the glide goes on to the new end instead of jumping there.
    @Test func aMessageSentAsTheKeyboardGoesDownJoinsTheGlide() {
        var state = phone()
        _ = state.sent(.init(load: 1, count: 3))
        state.arrived(atReload: 1)
        _ = state.update(.init(contentHeight: 3_000, height: 333, offset: 2_667))
        #expect(state.update(.init(contentHeight: 3_000, height: 700, offset: 2_667)) == 2_300)
        #expect(state.takeMotion() == .resize)
        state.arrived(atReload: 1)
        #expect(state.sent(.init(load: 1, count: 4)) == nil)
        #expect(state.update(.init(contentHeight: 3_060, height: 700, offset: 2_600)) == 2_360)
        #expect(state.takeMotion() == .resize)
        #expect(state.update(.init(contentHeight: 3_060, height: 700, offset: 2_450)) == nil)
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
}

/// Send empties the box before the message goes, so the emptied box is drawn first.
@MainActor struct SendHandOffTests {
    @Test func theBoxEmptiesBeforeTheMessageGoes() {
        var drawn: [@MainActor () -> Void] = []
        var events: [String] = []
        let handOff = SendHandOff(afterDrawing: { drawn.append($0) })
        handOff.send("Hello", clear: { events.append("cleared") }, to: { events.append("sent \($0)") })
        #expect(events == ["cleared"])
        for work in drawn { work() }
        #expect(events == ["cleared", "sent Hello"])
    }
}
