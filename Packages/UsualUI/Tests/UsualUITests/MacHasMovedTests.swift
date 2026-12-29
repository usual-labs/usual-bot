#if os(macOS)
    import Foundation
    import Testing

    @testable import UsualUI

    struct MacHasMovedTests {
        private var utc: Calendar {
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = TimeZone(identifier: "UTC")!
            return calendar
        }

        @Test func stopsOpeningNinetyDaysAfterTheBuild() throws {
            let day = try #require(MacHasMoved.lastDay(build: "202612291130"))
            #expect(MacHasMoved.day(day, calendar: utc) == "2027-3-29")
        }

        @Test(arguments: [nil, "", "1", "202613451130", "not a number"])
        func aBuildMadeByHandHasNoLastDay(build: String?) {
            #expect(MacHasMoved.lastDay(build: build) == nil)
        }

        @Test func asksAgainTheNextDay() throws {
            let tonight = try #require(MacHasMoved.lastDay(build: "202610010000"))
            #expect(
                MacHasMoved.day(tonight, calendar: utc)
                    != MacHasMoved.day(tonight.addingTimeInterval(86_400), calendar: utc))
        }
    }
#endif
