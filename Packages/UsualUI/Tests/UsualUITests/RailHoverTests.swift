#if os(macOS)
    import CoreGraphics
    import Foundation
    import Testing

    @testable import UsualUI

    struct RailHoverTests {
        private let start = Date(timeIntervalSinceReferenceDate: 0)

        @Test func theFirstCardWaitsThenShows() {
            var hover = RailHover()
            let waits = hover.enter("forge", at: start)
            #expect(waits)
            #expect(hover.shown == nil)
            #expect(hover.isActive)
            hover.fire("forge")
            #expect(hover.shown == "forge")
        }

        @Test func leavingBeforeTheWaitIsOverShowsNothing() {
            var hover = RailHover()
            _ = hover.enter("forge", at: start)
            hover.leave("forge", at: start)
            hover.fire("forge")
            #expect(hover.shown == nil)
            #expect(!hover.isActive)
        }

        @Test func aWaitForAnotherChatDoesntShowThisOne() {
            var hover = RailHover()
            _ = hover.enter("forge", at: start)
            hover.leave("forge", at: start)
            let waits = hover.enter("scout", at: start)
            #expect(waits)
            hover.fire("forge")
            #expect(hover.shown == nil)
            hover.fire("scout")
            #expect(hover.shown == "scout")
        }

        @Test func theNextAvatarShowsAtOnceAcrossTheGap() {
            var hover = shown("forge")
            hover.leave("forge", at: start)
            #expect(hover.shown == nil)
            let waits = hover.enter("scout", at: start.addingTimeInterval(0.1))
            #expect(!waits)
            #expect(hover.shown == "scout")
        }

        @Test func theNextAvatarShowsAtOnceWhenItsEnterComesFirst() {
            var hover = shown("forge")
            let waits = hover.enter("scout", at: start)
            #expect(!waits)
            hover.leave("forge", at: start)
            #expect(hover.shown == "scout")
        }

        @Test func aLongPauseOffTheRailWaitsAgain() {
            var hover = shown("forge")
            hover.leave("forge", at: start)
            let waits = hover.enter("scout", at: start.addingTimeInterval(1))
            #expect(waits)
            #expect(hover.shown == nil)
        }

        @Test func aClickPutsItAwayUntilThePointerGoesToAnotherChat() {
            var hover = shown("forge")
            hover.dismiss()
            #expect(hover.shown == nil)
            #expect(!hover.isActive)
            // Still on the same chat: it stays away.
            let waits = hover.enter("forge", at: start)
            #expect(!waits)
            hover.fire("forge")
            #expect(hover.shown == nil)
            // Another chat waits again, not at once.
            hover.leave("forge", at: start)
            let waitsAgain = hover.enter("scout", at: start)
            #expect(waitsAgain)
            #expect(hover.shown == nil)
        }

        @Test func aDismissalWhileWaitingCancelsTheWait() {
            var hover = RailHover()
            _ = hover.enter("forge", at: start)
            hover.dismiss()
            hover.fire("forge")
            #expect(hover.shown == nil)
        }

        @Test func anotherChatLeavingLeavesTheCardShown() {
            var hover = shown("forge")
            hover.leave("scout", at: start)
            #expect(hover.shown == "forge")
        }

        // Window space, y down. A 66 pt tile in the 78 pt rail; the window is 800 × 600.
        private let bounds = CGRect(x: 0, y: 0, width: 800, height: 600)
        private let card = CGSize(width: 286, height: 64)

        @Test func theCardSitsRightOfTheTileCentredOnIt() {
            let tile = CGRect(x: 6, y: 200, width: 66, height: 60)
            let origin = RailHoverPlacement.origin(card: card, tile: tile, in: bounds)
            #expect(origin.x == 72 + RailHoverPlacement.gap)
            #expect(origin.y + card.height / 2 == tile.midY)
        }

        @Test func nearTheTopOrBottomItMovesInsteadOfBeingCut() {
            let top = CGRect(x: 6, y: -10, width: 66, height: 60)
            #expect(RailHoverPlacement.origin(card: card, tile: top, in: bounds).y == RailHoverPlacement.margin)
            let bottom = CGRect(x: 6, y: 570, width: 66, height: 60)
            let low = RailHoverPlacement.origin(card: card, tile: bottom, in: bounds)
            #expect(low.y + card.height == 600 - RailHoverPlacement.margin)
        }

        @Test func aNarrowWindowKeepsTheCardInside() {
            let narrow = CGRect(x: 0, y: 0, width: 360, height: 600)
            let tile = CGRect(x: 6, y: 200, width: 66, height: 60)
            let origin = RailHoverPlacement.origin(card: card, tile: tile, in: narrow)
            #expect(origin.x + card.width == 360 - RailHoverPlacement.margin)
        }

        private func shown(_ id: String) -> RailHover {
            var hover = RailHover()
            _ = hover.enter(id, at: start)
            hover.fire(id)
            return hover
        }
    }
#endif
