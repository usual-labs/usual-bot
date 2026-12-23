import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

struct DateLabelTests {
    private let calendar = Calendar.current
    private var now: Date {
        // Mid-afternoon, so an hour either way stays on the same day.
        calendar.date(bySettingHour: 15, minute: 0, second: 0, of: .now) ?? .now
    }

    private func item(_ id: Int, _ date: Date?) -> TranscriptItem {
        var item = TranscriptItem(id: id, content: .assistant("\(id)"))
        item.date = date
        return item
    }

    @Test func aLabelStartsTheChatAndFollowsAQuietHourOrANewDay() {
        let yesterday = now.addingTimeInterval(-86_400)
        let items = [
            item(0, yesterday),
            item(1, yesterday.addingTimeInterval(5 * 60)),
            item(2, nil),
            item(3, now.addingTimeInterval(-2 * 3600)),
            item(4, now.addingTimeInterval(-2 * 3600 + 59 * 60)),
            item(5, now),
        ]
        let labels = DateLabels.labels(for: items, now: now, calendar: calendar)

        #expect(labels.keys.sorted() == [0, 3, 5])
        #expect(labels[0]?.hasPrefix("Yesterday") == true)
        #expect(labels[3]?.hasPrefix("Today") == true)
    }

    @Test func itemsWithoutDatesGetNoLabels() {
        let labels = DateLabels.labels(for: [item(0, nil), item(1, nil)], now: now, calendar: calendar)
        #expect(labels.isEmpty)
    }

    // The owner's rule: anything older than yesterday shows its date, with the weekday, and the
    // year once it isn't this year's. A fixed Friday evening in a fixed zone, so the words are
    // the same on any Mac.
    private static let zone = TimeZone(identifier: "America/Los_Angeles")!
    private static func fixed(_ locale: String) -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        calendar.locale = Locale(identifier: locale)
        return calendar
    }
    private static func date(_ year: Int, _ month: Int, _ day: Int, _ hour: Int, _ minute: Int) -> Date {
        fixed("en_US").date(
            from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))!
    }
    /// Monday, Dec 21 2026, 10 AM.
    private static let monday = date(2026, 12, 21, 10, 0)

    private func words(_ date: Date, _ locale: String) -> String {
        let calendar = Self.fixed(locale)
        return DateLabels.text(for: date, now: Self.monday, calendar: calendar, locale: calendar.locale!)
            .replacingOccurrences(of: "\u{202F}", with: " ")
    }

    @Test func todayAndYesterdayKeepTheirWords() {
        #expect(words(Self.date(2026, 12, 21, 9, 5), "en_US") == "Today 9:05 AM")
        #expect(words(Self.date(2026, 12, 20, 16, 10), "en_US") == "Yesterday 4:10 PM")
        #expect(words(Self.date(2026, 12, 20, 16, 10), "en_GB") == "Yesterday 16:10")
    }

    @Test func thisWeekShowsTheDateNotABareWeekday() {
        #expect(words(Self.date(2026, 12, 18, 18, 51), "en_US") == "Fri, Dec 18, 6:51 PM")
        #expect(words(Self.date(2026, 12, 18, 18, 51), "en_GB") == "Fri 18 Dec, 18:51")
    }

    @Test func thisYearShowsTheDate() {
        #expect(words(Self.date(2026, 10, 12, 16, 10), "en_US") == "Mon, Oct 12, 4:10 PM")
        #expect(words(Self.date(2026, 10, 12, 16, 10), "en_GB") == "Mon 12 Oct, 16:10")
    }

    @Test func lastYearAddsTheYear() {
        #expect(words(Self.date(2025, 12, 18, 18, 51), "en_US") == "Thu, Dec 18, 2025, 6:51 PM")
        #expect(words(Self.date(2025, 12, 18, 18, 51), "en_GB") == "Thu, 18 Dec 2025, 18:51")
    }
}
