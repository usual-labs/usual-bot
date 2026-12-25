import Testing

@testable import UsualUI

struct DraftExpandTests {
    @Test func fourLinesHidesAndFiveShows() {
        #expect(!DraftExpand.shows(lines: 4, taking: false))
        #expect(DraftExpand.shows(lines: 5, taking: false))
    }

    @Test func aWrappedLineCountsTowardTheFive() {
        // Two hard lines that each wrap once lay out as four; a fifth wrapped line shows the icon.
        let four = DraftExpand.lines(fieldHeight: 4 * 20, lineHeight: 20)
        let five = DraftExpand.lines(fieldHeight: 5 * 20, lineHeight: 20)
        #expect(four == 4)
        #expect(five == 5)
        #expect(!DraftExpand.shows(lines: four, taking: false))
        #expect(DraftExpand.shows(lines: five, taking: false))
    }

    @Test func backToFourHides() {
        #expect(DraftExpand.shows(lines: 5, taking: false))
        #expect(!DraftExpand.shows(lines: 4, taking: false))
    }

    @Test func hiddenDuringATake() {
        #expect(!DraftExpand.shows(lines: 8, taking: true))
        #expect(DraftExpand.shows(lines: 8, taking: false))
    }
}
