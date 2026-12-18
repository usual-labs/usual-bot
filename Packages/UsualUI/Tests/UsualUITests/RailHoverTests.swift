#if os(macOS)
    import CoreGraphics
    import Foundation
    import Testing

    @testable import UsualUI

    /// What `RailHoverModel` does with each move of the pointer on a rail row: `on` while it's on a
    /// row in sight, `off` when it leaves or goes under something floating over the rail.
    struct RailHoverTests {
        private let start = Date(timeIntervalSinceReferenceDate: 0)

        @Test func theFirstCardWaitsThenFadesIn() {
            var hover = RailHover()
            #expect(on(&hover, "forge"))
            #expect(hover.shown == nil)
            #expect(hover.isActive)
            hover.fire("forge")
            #expect(hover.shown == "forge")
            #expect(hover.fadesIn)
        }

        @Test func movingOnTheSameRowDoesntStartAgain() {
            var hover = RailHover()
            #expect(on(&hover, "forge"))
            #expect(!on(&hover, "forge"))
            hover.fire("forge")
            let before = hover
            #expect(!on(&hover, "forge"))
            #expect(hover == before)
        }

        @Test func leavingBeforeTheWaitIsOverShowsNothing() {
            var hover = RailHover()
            _ = on(&hover, "forge")
            off(&hover, "forge")
            hover.fire("forge")
            #expect(hover.shown == nil)
            #expect(!hover.isActive)
        }

        @Test func aWaitForAnotherChatDoesntShowThisOne() {
            var hover = RailHover()
            _ = on(&hover, "forge")
            off(&hover, "forge")
            #expect(on(&hover, "scout"))
            hover.fire("forge")
            #expect(hover.shown == nil)
            hover.fire("scout")
            #expect(hover.shown == "scout")
        }

        @Test func theNextAvatarShowsAtOnceAcrossTheGapWithoutFading() {
            var hover = shown("forge")
            off(&hover, "forge")
            #expect(hover.shown == nil)
            #expect(!on(&hover, "scout", after: 0.1))
            #expect(hover.shown == "scout")
            #expect(!hover.fadesIn)
        }

        @Test func theNextAvatarShowsAtOnceWhenItsMoveComesFirst() {
            var hover = shown("forge")
            #expect(!on(&hover, "scout"))
            off(&hover, "forge")
            #expect(hover.shown == "scout")
            #expect(!hover.fadesIn)
        }

        @Test func aLongPauseOffTheRailWaitsAndFadesAgain() {
            var hover = shown("forge")
            off(&hover, "forge")
            #expect(on(&hover, "scout", after: 1))
            #expect(hover.shown == nil)
            hover.fire("scout")
            #expect(hover.fadesIn)
        }

        @Test func aClickPutsItAwayUntilThePointerGoesToAnotherChat() {
            var hover = shown("forge")
            hover.dismiss()
            #expect(hover.shown == nil)
            #expect(!hover.isActive)
            // Still moving on the same chat: it stays away.
            #expect(!on(&hover, "forge"))
            hover.fire("forge")
            #expect(hover.shown == nil)
            // Another chat waits again, not at once.
            #expect(on(&hover, "scout"))
            #expect(hover.shown == nil)
        }

        @Test func aClickedChatShowsAgainOnceThePointerLeftAndCameBack() {
            var hover = shown("forge")
            hover.dismiss()
            off(&hover, "forge")
            #expect(on(&hover, "forge", after: 2))
        }

        @Test func aDismissalWhileWaitingCancelsTheWait() {
            var hover = RailHover()
            _ = on(&hover, "forge")
            hover.dismiss()
            hover.fire("forge")
            #expect(hover.shown == nil)
        }

        @Test func anotherRowLeavingLeavesTheCardShown() {
            var hover = shown("forge")
            off(&hover, "scout")
            #expect(hover.shown == "forge")
        }

        // Window space, y down: a list from 52 to 540 with nothing over it, the pill at its bottom.
        private let region = RailHoverRegion(
            visible: CGRect(x: 0, y: 52, width: 78, height: 488), pill: CGRect(x: 20, y: 500, width: 38, height: 26))

        @Test func aPointerUnderTheTopStripTheFooterOrThePillIsOnNoChat() {
            #expect(region.contains(CGPoint(x: 39, y: 200)))
            #expect(!region.contains(CGPoint(x: 39, y: 40)))  // the window's top strip
            #expect(!region.contains(CGPoint(x: 39, y: 560)))  // the footer
            #expect(!region.contains(CGPoint(x: 39, y: 510)))  // the pill
            #expect(region.contains(CGPoint(x: 10, y: 510)))  // beside it
            #expect(!RailHoverRegion().contains(CGPoint(x: 39, y: 200)))  // no rail
        }

        @Test func goingUnderTheFooterPutsTheCardAway() {
            var hover = shown("forge")
            // The row's own events go on: the pointer is still on it, but under the footer.
            off(&hover, "forge")
            #expect(hover.shown == nil)
            #expect(on(&hover, "forge", after: 1))
        }

        // A 66 pt tile in the 78 pt rail; the window is 800 × 600.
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

        @Test func theCardIsAtMostItsWidthOrWhatTheWindowLeaves() {
            #expect(RailHoverPlacement.width(most: 286, in: bounds) == 286)
            let narrow = CGRect(x: 0, y: 0, width: 200, height: 600)
            #expect(RailHoverPlacement.width(most: 286, in: narrow) == 200 - 2 * RailHoverPlacement.margin)
        }

        private func on(_ hover: inout RailHover, _ id: String, after seconds: TimeInterval = 0) -> Bool {
            hover.pointer(on: id, inside: true, at: start.addingTimeInterval(seconds))
        }

        private func off(_ hover: inout RailHover, _ id: String) {
            _ = hover.pointer(on: id, inside: false, at: start)
        }

        private func shown(_ id: String) -> RailHover {
            var hover = RailHover()
            _ = on(&hover, id)
            hover.fire(id)
            return hover
        }
    }
#endif
