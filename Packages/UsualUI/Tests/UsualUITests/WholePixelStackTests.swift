import Foundation
import Testing

@testable import UsualUI

struct WholePixelStackTests {
    @Test func everyRowStartsOnAWholePixel() {
        // A picture 143.6 points tall: the rows under it sat 0.6 of a pixel down, and moved a
        // pixel against the rest when earlier messages added another fraction above them.
        let placed = WholePixelStack.place([40, 143.6, 22.25, 60], spacing: 12, scale: 1)
        #expect(placed.tops == [0, 52, 208, 243])
        #expect(placed.height == 303)
    }

    @Test func aRetinaDisplayHasHalfPoints() {
        let placed = WholePixelStack.place([10.3, 20.6, 5.5], spacing: 12, scale: 2)
        #expect(placed.tops == [0, 22.5, 55.5])
        #expect(placed.height == 61)
    }

    @Test func noRowsTakeNoRoom() {
        #expect(WholePixelStack.place([], spacing: 12, scale: 2).height == 0)
        #expect(WholePixelStack.place([30], spacing: 12, scale: 2).height == 30)
    }

    @Test func aRowGrowingInMovesTheRowsAboveByItsHeightAlone() {
        // A call's line grew from nothing under the chat, and its 12-point gap came in whole in
        // the first frame: the rows above jumped 13 points before the message box gave up any room.
        let grows = [false, false, true]
        for height: CGFloat in [0, 0.5, 6, 12, 20] {
            let placed = WholePixelStack.place([40, 30, height], spacing: 12, scale: 2, grows: grows)
            let rest = WholePixelStack.place([40, 30], spacing: 12, scale: 2).height
            #expect(placed.height - rest == (height < 12 ? 2 * height : height + 12))
        }
        // Other rows keep their whole gap, however short.
        #expect(WholePixelStack.place([40, 0], spacing: 12, scale: 2).height == 52)
    }
}
