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
}
