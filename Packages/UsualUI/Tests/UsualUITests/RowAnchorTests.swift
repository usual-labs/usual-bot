import Foundation
import Testing

@testable import UsualUI

/// Which of a conversation's rows stays where it is as the others change (`RowAnchor`).
struct RowAnchorTests {
    private let anchor = RowAnchor()
    private let start = RowAnchor.headroom

    /// Three rows of 100 points, placed for the first time.
    private func placeThree() {
        _ = anchor.place([1, 2, 3], at: [0, 100, 200], padding: 16)
    }

    @Test func theFirstRowsStartALongWayDown() {
        #expect(anchor.place([1, 2, 3], at: [0, 100, 200], padding: 16) == start)
    }

    @Test func rowsAddedAboveLeaveTheOthersWhereTheyWere() {
        placeThree()
        #expect(anchor.place([8, 9, 1, 2, 3], at: [0, 100, 200, 300, 400], padding: 16) == start - 200)
    }

    @Test func theRowAtTheTopOfWhatsInSightStaysAsOneAboveItGrows() {
        placeThree()
        anchor.see(start + 150)
        // Row 1 is 50 points taller: it goes up, and rows 2 and 3 stay.
        #expect(anchor.place([1, 2, 3], at: [0, 150, 250], padding: 16) == start - 50)
    }

    /// SwiftUI asks the stack its size and places its rows later. A conversation following its end
    /// moves in between, as soon as it hears the new height. Placed for the row then at the top,
    /// the rows landed off the space SwiftUI had measured for them, and the conversation's end sat
    /// under the message box.
    @Test func rowsGoWhereTheyWereMeasuredThoughTheConversationMovedSince() {
        placeThree()
        anchor.see(start + 150)
        let measured = anchor.top(of: [1, 2, 3], at: [0, 150, 250], padding: 16)
        anchor.see(start + 10)
        #expect(anchor.place([1, 2, 3], at: [0, 150, 250], padding: 16) == measured)
    }

    @Test func aMoveMadeSinceCountsFromTheNextLayout() {
        placeThree()
        anchor.see(start + 150)
        _ = anchor.top(of: [1, 2, 3], at: [0, 150, 250], padding: 16)
        // Row 1, now 50 points higher, is at the top of what's in sight.
        anchor.see(start + 10)
        _ = anchor.place([1, 2, 3], at: [0, 150, 250], padding: 16)
        // It grows again and stays, and the rows under it go down.
        #expect(anchor.place([1, 2, 3], at: [0, 160, 260], padding: 16) == start - 50)
    }
}
