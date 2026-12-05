import Foundation
import Testing

@testable import UsualUI

/// Which kept chat is on screen. A switch changes what two sights say, and nothing SwiftUI would
/// tell the kept conversations about.
@MainActor struct ConversationSightTests {
    @Test func aChatKeepsItsSightForAsLongAsItsKept() {
        let sights = KeptSights()
        let forge = sights.sight(of: "forge", shown: true)
        #expect(forge.shown)
        // Asked for again while another chat is shown, as the pane's body does before the switch.
        #expect(sights.sight(of: "forge", shown: false) === forge)
        #expect(forge.shown)
    }

    @Test func showingAChatHidesTheRest() {
        let sights = KeptSights()
        let forge = sights.sight(of: "forge", shown: true)
        let ops = sights.sight(of: "ops", shown: false)
        let tutor = sights.sight(of: "tutor", shown: false)
        sights.show("ops", of: ["forge", "ops", "tutor"])
        #expect([forge.shown, ops.shown, tutor.shown] == [false, true, false])
        sights.show("tutor", of: ["forge", "ops", "tutor"])
        #expect([forge.shown, ops.shown, tutor.shown] == [false, false, true])
    }

    @Test func aChatNoLongerKeptStartsAfreshWhenItsKeptAgain() {
        let sights = KeptSights()
        let forge = sights.sight(of: "forge", shown: true)
        _ = sights.sight(of: "ops", shown: false)
        sights.show("ops", of: ["ops"])
        let again = sights.sight(of: "forge", shown: true)
        #expect(again !== forge)
        #expect(again.shown)
    }

    @Test func itsScrollViewHearsOnlyOfAChange() {
        let sight = ConversationSight(shown: true)
        var heard: [Bool] = []
        sight.heard = { heard.append($0) }
        sight.show(true)
        sight.show(false)
        sight.show(false)
        sight.show(true)
        #expect(heard == [false, true])
    }

    #if os(macOS)
        /// AppKit hides it: hidden by SwiftUI, both chats' scroll views went into the window
        /// again on every switch.
        @Test func aScrollViewHidesWhileItsChatIsOutOfSight() {
            let view = TranscriptScrollView()
            view.frame = CGRect(x: 0, y: 0, width: 400, height: 300)
            let sight = ConversationSight(shown: false)
            view.follow(sight)
            #expect(view.isHidden)
            #expect(view.hitTest(CGPoint(x: 200, y: 150)) == nil)
            #expect(view.accessibilityChildren()?.isEmpty == true)
            sight.show(true)
            #expect(!view.isHidden)
            #expect(view.hitTest(CGPoint(x: 200, y: 150)) != nil)
            sight.show(false)
            #expect(view.isHidden)
        }

        @Test func aScrollViewOutsideAKeptChatIsAlwaysShown() {
            let view = TranscriptScrollView()
            view.follow(nil)
            #expect(!view.isHidden)
        }
    #endif
}
