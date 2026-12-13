import Foundation
import Testing

@testable import HermesKit

@Suite("Chat alerts")
struct ChatAlertsTests {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    @Test func eachLevelLetsThroughWhatItSays() {
        #expect(ChatAlerts.all.allows(needsYou: false, at: now))
        #expect(ChatAlerts(level: .needsYou).allows(needsYou: true, at: now))
        #expect(!ChatAlerts(level: .needsYou).allows(needsYou: false, at: now))
        #expect(!ChatAlerts(level: .nothing).allows(needsYou: true, at: now))
    }

    @Test func aMuteSilencesEverythingUntilItEnds() {
        let muted = ChatAlerts(muted: true, until: now.addingTimeInterval(60))
        #expect(!muted.allows(needsYou: true, at: now))
        #expect(muted.isQuiet(at: now))
        let later = now.addingTimeInterval(61)
        #expect(muted.allows(needsYou: false, at: later))
        #expect(!muted.isQuiet(at: later))
        #expect(muted.settled(at: later) == .all)
        #expect(!ChatAlerts(muted: true).allows(needsYou: true, at: now.addingTimeInterval(1e9)))
    }

    @Test func tomorrowMorningIsEightTheNextDayOrTodayBeforeDawn() throws {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = try #require(TimeZone(identifier: "Europe/Amsterdam"))
        let evening = try #require(calendar.date(from: DateComponents(year: 2026, month: 12, day: 8, hour: 22)))
        let end = try #require(ChatAlerts.MuteLength.tomorrowMorning.end(from: evening, calendar: calendar))
        #expect(calendar.dateComponents([.day, .hour], from: end) == DateComponents(day: 9, hour: 8))
        let night = try #require(calendar.date(from: DateComponents(year: 2026, month: 12, day: 9, hour: 2)))
        let dawn = try #require(ChatAlerts.MuteLength.tomorrowMorning.end(from: night, calendar: calendar))
        #expect(calendar.dateComponents([.day, .hour], from: dawn) == DateComponents(day: 9, hour: 8))
        #expect(ChatAlerts.MuteLength.untilTurnedOn.end(from: now) == nil)
    }

    @Test func readsAndWritesThePluginsJSON() throws {
        let json = #"{"level":"needs_you","muted":true,"until":1800000060}"#
        let alerts = try JSONDecoder().decode(ChatAlerts.self, from: Data(json.utf8))
        #expect(alerts == ChatAlerts(level: .needsYou, muted: true, until: now.addingTimeInterval(60)))
        let unknown = try JSONDecoder().decode(ChatAlerts.self, from: Data(#"{"level":"loud"}"#.utf8))
        #expect(unknown == .all)
        let written = String(decoding: try JSONEncoder.gateway.encode(alerts), as: UTF8.self)
        #expect(written == #"{"level":"needs_you","muted":true,"until":1800000060}"#)
    }

    @Test func theSummarySaysWhatsLeft() {
        #expect(ChatAlerts.all.summary(at: now) == nil)
        #expect(ChatAlerts(level: .nothing).summary(at: now) == "Notifications off")
        let hour = ChatAlerts(muted: true, until: now.addingTimeInterval(42 * 60))
        #expect(hour.summary(at: now) == "Muted for 42 more minutes")
        #expect(ChatAlerts(muted: true).summary(at: now) == "Muted until you turn it back on")
    }
}
