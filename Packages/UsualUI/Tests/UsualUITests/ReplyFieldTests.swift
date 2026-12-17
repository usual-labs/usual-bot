import CoreGraphics
import Testing

@testable import UsualUI

/// The Mac Reply popover's text: how tall it grows, and where the popover sits in its window.
struct ReplyFieldTests {
    /// TextKit's numbers for 15 pt system text with 3 pt between lines, measured on the Mac, and
    /// 3 pt above and below.
    private let height = GrowingTextHeight(lineHeight: 18, lineSpacing: 3, maxLines: 10, inset: 3)

    @Test func linesAre21PointsApartWithNoSpacingAfterTheLast() {
        #expect(height.lines(1) == 24)
        #expect(height.lines(2) == 45)
        #expect(height.lines(10) == 213)
    }

    @Test func itGrowsWithItsLinesUpToTenThenScrolls() {
        #expect(height.height(content: 24) == 24)
        #expect(height.height(content: 66) == 66)
        #expect(height.height(content: 213) == 213)
        #expect(!height.scrolls(content: 213))
        // An eleventh line: the editor stays ten lines tall and scrolls.
        #expect(height.height(content: 234) == 213)
        #expect(height.scrolls(content: 234))
    }

    /// One line fills the 24 pt the buttons are, so it sits on their centre.
    @Test func emptyTextIsOneLineTall() {
        #expect(height.height(content: 0) == 24)
    }

    /// A fraction of a point would cut the last line's descenders.
    @Test func aFractionRoundsUp() {
        #expect(height.height(content: 45.25) == 46)
    }

    @Test func aWideWindowKeepsTheFullWidthAndTheArrowOnTheWords() {
        let words = CGRect(x: 100, y: 40, width: 120, height: 20)
        let placement = ReplyPopoverPlacement(anchor: words, room: -300...900)
        #expect(placement.width == 400)
        #expect(placement.anchor == words)
    }

    /// The narrowest window is 448 pt, the rail's 88 and the chat's 360: room for 400 pt, moved in
    /// off the sidebar's side.
    @Test func theNarrowestWindowMovesItInside() {
        let words = CGRect(x: 20, y: 40, width: 80, height: 20)
        // The text view starts 104 pt into the window.
        let placement = ReplyPopoverPlacement(anchor: words, room: -104...344)
        #expect(placement.width == 400)
        #expect(placement.anchor.midX - 200 - 21 == -104)
        #expect(placement.anchor.minY == words.minY)
        #expect(placement.anchor.height == words.height)
    }

    @Test func aWindowNarrowerThanItNarrowsIt() {
        let placement = ReplyPopoverPlacement(anchor: CGRect(x: 20, y: 0, width: 80, height: 20), room: 0...300)
        #expect(placement.width == CGFloat(300 - 2 * 21))
        #expect(placement.anchor.midX == 150)
    }

    @Test func wordsNearAnEdgeMoveTheArrowInSoThePopoverStaysInside() {
        let room: ClosedRange<CGFloat> = -104...700
        let left = ReplyPopoverPlacement(anchor: CGRect(x: 0, y: 0, width: 40, height: 20), room: room)
        #expect(left.width == 400)
        #expect(left.anchor.midX - 200 - 21 == room.lowerBound)
        let right = ReplyPopoverPlacement(anchor: CGRect(x: 760, y: 0, width: 40, height: 20), room: room)
        #expect(right.anchor.midX + 200 + 21 == room.upperBound)
    }

    @Test func withoutAWindowItKeepsItsWidth() {
        let words = CGRect(x: 0, y: 0, width: 40, height: 20)
        #expect(ReplyPopoverPlacement(anchor: words, room: nil) == ReplyPopoverPlacement(anchor: words, room: nil))
        #expect(ReplyPopoverPlacement(anchor: words, room: nil).width == 400)
        #expect(ReplyPopoverPlacement(anchor: words, room: nil).anchor == words)
    }
}
